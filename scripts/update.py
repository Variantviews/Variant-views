"""
Variant Views portfolio tracker.

Buy-and-hold from the inception date, total return (dividend-adjusted
prices from Yahoo Finance), everything converted to US dollars.
Run daily by GitHub Actions; results are written to the data/ folder.
"""
import json
import math
from datetime import date, timedelta
from pathlib import Path

import pandas as pd
import yfinance as yf

# ---- Settings you might change -------------------------------------------
INCEPTION = "2026-11-02"  # first day of the record (base = that day's close)

BENCHMARKS = ["SPY", "QQQ"]

# Old symbol -> new symbol after a rename (e.g. SPAC merger)
RENAMES = {"CCXI": "AGLT"}

# Stock splits Yahoo may not have applied yet: symbol -> (approximate date, ratio).
# If the price drops by the split ratio within a week of the date, the earlier
# prices are divided by the ratio. If Yahoo has already adjusted, nothing changes.
SPLITS = {"6861.T": ("2026-11-20", 5)}
# ---------------------------------------------------------------------------

ROOT = Path(__file__).resolve().parent.parent
HOLDINGS = ROOT / "portfolio" / "holdings.csv"
TRADES = ROOT / "portfolio" / "trades.csv"   # optional: dated switches between positions
DATA = ROOT / "data"

SUFFIX_CCY = {
    ".T": "JPY", ".SW": "CHF", ".L": "GBP", ".DE": "EUR", ".PA": "EUR",
    ".AS": "EUR", ".KQ": "KRW", ".KS": "KRW", ".HK": "HKD", ".SS": "CNY",
    ".SZ": "CNY", ".CO": "DKK", ".ST": "SEK",
}


def currency(symbol):
    for suffix, ccy in SUFFIX_CCY.items():
        if symbol.endswith(suffix):
            return ccy
    return "USD"


def download(symbols, start):
    end = (date.today() + timedelta(days=2)).strftime("%Y-%m-%d")   # make sure the latest day is included
    df = yf.download(symbols, start=start, end=end, auto_adjust=True,
                     progress=False, threads=False)
    close = df["Close"]
    if isinstance(close, pd.Series):
        close = close.to_frame(symbols[0])
    idx = pd.to_datetime(close.index)
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    close.index = idx.normalize()
    return close.groupby(level=0).last()


def fx_to_usd(ccy, start):
    """Series giving the USD value of one unit of `ccy`."""
    s = download([f"{ccy}USD=X"], start).iloc[:, 0].dropna()
    if s.empty:
        s = 1 / download([f"{ccy}=X"], start).iloc[:, 0].dropna()
    return s


def pct(x):
    """Index level (1.0 = start) -> percentage return, JSON-safe."""
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return None
    return round(float((x - 1) * 100), 2)


def main():
    today = pd.Timestamp(date.today())
    inception = pd.Timestamp(INCEPTION)
    if today < inception:
        print("Before inception date; nothing to do.")
        return

    h = pd.read_csv(HOLDINGS)
    h["weight"] = h["weight"].astype(float)
    total = h["weight"].sum()
    if abs(total - 100) > 0.01:
        raise SystemExit(f"Weights add up to {total}, not 100.")

    symbols = list(h["symbol"])
    weights = h.set_index("symbol")["weight"] / 100
    thesis_of = h.set_index("symbol")["thesis"]
    benches = list(BENCHMARKS)
    renamed = [RENAMES[s] for s in symbols if s in RENAMES]

    start = (inception - timedelta(days=10)).strftime("%Y-%m-%d")
    prices = download(symbols + renamed + benches, start)

    # Yahoo sometimes returns too little for a symbol in a big batch download.
    # Retry those one at a time, and log how many prices each symbol has.
    counts = prices.notna().sum()
    for sym in [x for x in symbols + benches if counts.get(x, 0) < 3]:
        try:
            single = download([sym], start)
            if single.iloc[:, 0].notna().sum() > counts.get(sym, 0):
                prices = prices.reindex(prices.index.union(single.index))
                prices[sym] = single.iloc[:, 0].reindex(prices.index)
                print(f"Re-downloaded {sym} separately")
        except Exception as e:
            print(f"Retry failed for {sym}: {e}")
    for sym in symbols + benches:
        if sym not in prices:
            prices[sym] = float("nan")
    print("Prices received per symbol:", prices.notna().sum().to_dict())
    print("Latest date per symbol:", {c: str(prices[c].last_valid_index().date()) if prices[c].notna().any() else None
                                      for c in prices.columns})

    # Join old and new price histories after a rename
    for old, new in RENAMES.items():
        if old in prices and new in prices:
            new_s = prices[new].dropna()
            if not new_s.empty:
                first = new_s.index[0]
                prices[old] = prices[old].where(prices.index < first, prices[new])

    # Correct for splits Yahoo hasn't applied yet
    for sym, (around, ratio) in SPLITS.items():
        if sym not in prices:
            continue
        ser = prices[sym].dropna()
        centre = pd.Timestamp(around)
        window = ser[(ser.index >= centre - timedelta(days=7)) & (ser.index <= centre + timedelta(days=7))]
        for day in window.index:
            pos = ser.index.get_loc(day)
            if pos == 0:
                continue
            jump = ser.iloc[pos - 1] / ser.iloc[pos]
            if abs(jump / ratio - 1) < 0.25:            # price fell by roughly the split ratio
                prices.loc[prices.index < day, sym] = prices.loc[prices.index < day, sym] / ratio
                print(f"Adjusted {sym} for a {ratio}-for-1 split on {day.date()}")
                break

    # Convert non-USD prices to USD
    for ccy in {currency(s) for s in symbols} - {"USD"}:
        fx = fx_to_usd(ccy, start).reindex(prices.index).ffill().bfill()
        for s in symbols:
            if currency(s) == ccy:
                prices[s] = prices[s] * fx

    # Only keep days on which the US market has closed. Without this, a run in the
    # early morning UK time (while Asian markets are trading) adds a half-finished
    # day where most prices are just copied from the day before, so daily changes
    # show as 0%.
    prices = prices.sort_index()
    us_days = prices.index[prices["SPY"].notna()]
    now_ny = pd.Timestamp.now(tz="America/New_York")   # handles US daylight saving
    # Today's prices are used from shortly after the US open (09:30 New York time), so the site
    # shows live values during the session; after the close (16:00) they become the final close.
    live = (9, 45) <= (now_ny.hour, now_ny.minute) < (16, 10)
    if (now_ny.hour, now_ny.minute) < (9, 45):
        us_days = us_days[us_days < pd.Timestamp(now_ny.date())]
    live = live and len(us_days) > 0 and us_days.max() == pd.Timestamp(now_ny.date())

    print("Latest complete US trading day:", str(us_days.max().date()) if len(us_days) else None,
          "| New York time now:", now_ny.strftime("%Y-%m-%d %H:%M"))

    # Keep the unfilled USD prices for the daily-change figures below
    raw = prices.copy()

    # Carry forward last price on each market's holidays
    prices = prices.ffill()
    prices = prices[prices.index.isin(us_days) & (prices.index <= today)]

    before = prices[prices.index <= inception]
    if before.empty:
        raise SystemExit("No prices on or before the inception date yet.")
    base = before.iloc[-1]
    hist = prices[prices.index >= inception]
    if hist.empty:
        hist = before.iloc[[-1]]

    # Treat a symbol as missing if it has no start price or no price since the start
    since = raw[raw.index >= inception] if len(raw) else raw
    missing = [s for s in symbols
               if s not in prices or pd.isna(base.get(s)) or s not in since or since[s].notna().sum() == 0]
    for s in missing:
        print(f"WARNING: no price data for {s}; held flat at cost.")

    rel = hist[symbols].div(base[symbols])
    for s in missing:
        rel[s] = 1.0
    rel = rel.fillna(1.0)

    pos_values = rel.mul(weights, axis=1)          # buy-and-hold value of each position

    # Apply dated trades: sell positions at that day's close and put the proceeds
    # into the new positions, so the history before the trade stays untouched.
    cost = weights.copy()                          # money put into each position (share of start value)
    trade_info = {}
    if TRADES.exists():
        tr = pd.read_csv(TRADES)
        tr["action"] = tr["action"].str.strip().str.lower()
        for d, grp in tr.groupby("date", sort=True):
            days = hist.index[hist.index >= pd.Timestamp(d)]
            if not len(days):
                print(f"Trade on {d} not applied yet: no closing prices for that day")
                continue
            D = days[0]
            sells = [x for x in grp.loc[grp["action"] == "sell", "symbol"] if x in pos_values]
            buys = grp[grp["action"] == "buy"]
            proceeds = float(pos_values.loc[D, sells].sum())
            for x in sells:
                trade_info[x] = {"status": "sold", "date": D.strftime("%Y-%m-%d"),
                                 "final_value": float(pos_values.loc[D, x]),
                                 "final_return": pct(rel.loc[D, x])}
                pos_values.loc[pos_values.index >= D, x] = 0.0
            share = buys["share"].astype(float) if "share" in buys else pd.Series(1.0, index=buys.index)
            share = share / share.sum()
            for (_, b), sh in zip(buys.iterrows(), share):
                x = b["symbol"]
                amount = proceeds * float(sh)
                growth = rel[x] / rel.loc[D, x]
                after = pos_values.index >= D
                pos_values.loc[after, x] = amount * growth[after]
                pos_values.loc[~after, x] = 0.0
                cost[x] = amount
                trade_info[x] = {"status": "held", "bought": D.strftime("%Y-%m-%d"),
                                 "bought_rel": float(rel.loc[D, x])}
            print(f"Applied trade on {D.date()}: sold {sells}, bought {list(buys['symbol'])}")

    portfolio = pos_values.sum(axis=1)
    thesis_values = pos_values.T.groupby(thesis_of).sum().T
    thesis_weights = weights.groupby(thesis_of).sum()
    bench_rel = hist[benches].div(base[benches])

    # Daily history, every series indexed to 100 at inception
    out = pd.DataFrame(index=hist.index)
    out["Portfolio"] = portfolio * 100
    for b in benches:
        out[b] = bench_rel[b] * 100
    for t in thesis_weights.index:
        out[f"Thesis: {t}"] = thesis_values[t] / thesis_weights[t] * 100

    DATA.mkdir(exist_ok=True)
    out.round(4).to_csv(DATA / "performance.csv", index_label="date",
                        date_format="%Y-%m-%d")

    # Latest snapshot for the website
    last = hist.index[-1]

    # Daily change: each stock's latest close against its own previous close,
    # whichever day each market last traded (as of the latest US close).
    raw_upto = raw[raw.index <= last]
    def latest_change(sym):
        if sym in missing or sym not in raw_upto:
            return None
        ser = raw_upto[sym].dropna()
        if len(ser) < 2:
            return None
        return float(ser.iloc[-1] / ser.iloc[-2] - 1)
    day_r = {sym: latest_change(sym) for sym in symbols}

    # A position bought on a trade date only counts moves after that date's close
    for sym, info in trade_info.items():
        if info.get("status") == "held" and "bought" in info and sym in raw_upto:
            ser = raw_upto[sym].dropna()
            if len(ser) < 2 or ser.index[-2] < pd.Timestamp(info["bought"]):
                day_r[sym] = None

    def day_pct(syms):
        """Value-weighted daily change for a group of positions, in percent."""
        gain = prev_val = 0.0
        for sym in syms:
            value = float(pos_values.loc[last, sym])
            r = day_r.get(sym) or 0.0
            g = value * (1 - 1 / (1 + r))
            gain += g
            prev_val += value - g
        return round(gain / prev_val * 100, 2) if prev_val else None
    theses = []
    for t in thesis_weights.index:
        tv = thesis_values.loc[last, t]
        tw = thesis_weights[t]
        theses.append({
            "thesis": t,
            "target_weight": round(float(tw * 100), 2),
            "current_weight": round(float(tv / portfolio.loc[last] * 100), 2),
            "return_pct": pct(tv / tw),
            "contribution_pp": round(float((tv - tw) * 100), 2),
            "day_return_pct": day_pct([x for x in symbols if thesis_of[x] == t]),
        })

    positions = []
    for _, row in h.iterrows():
        s = row["symbol"]
        info = trade_info.get(s, {})
        sold = info.get("status") == "sold"
        value = info["final_value"] if sold else float(pos_values.loc[last, s])
        if sold:
            ret = info["final_return"]
        elif "bought" in info:
            ret = pct(rel.loc[last, s] / info["bought_rel"])
        else:
            ret = pct(rel.loc[last, s])
        positions.append({
            "symbol": s,
            "name": row["name"],
            "thesis": row["thesis"],
            "target_weight": float(row["weight"]),
            "status": "sold" if sold else "held",
            "bought": info.get("bought"),
            "sold": info.get("date") if sold else None,
            "cost_pct": round(float(cost[s] * 100), 4),
            "value_pct": round(float(value * 100), 4),
            "current_weight": 0.0 if sold else round(float(pos_values.loc[last, s] / portfolio.loc[last] * 100), 2),
            "return_pct": ret,
            "contribution_pp": round(float((value - cost[s]) * 100), 2),
            "day_return_pct": None if sold else (round(day_r[s] * 100, 2) if day_r.get(s) is not None else None),
            "data_missing": s in missing,
        })

    summary = {
        "inception": INCEPTION,
        "as_of": last.strftime("%Y-%m-%d"),
        "live": bool(live),                                   # true while the US market is open
        "updated_at": now_ny.strftime("%Y-%m-%d %H:%M"),       # New York time of this run
        "portfolio_return_pct": pct(portfolio.loc[last]),
        "portfolio_day_return_pct": day_pct(symbols),
        "benchmarks": {b: pct(bench_rel.loc[last, b]) for b in BENCHMARKS},
        "theses": theses,
        "positions": positions,
        "missing_data": missing,
    }
    with open(DATA / "latest.json", "w") as f:
        json.dump(summary, f, indent=2)

    print(f"Updated through {summary['as_of']}: portfolio "
          f"{summary['portfolio_return_pct']}% since {INCEPTION}")


if __name__ == "__main__":
    main()
