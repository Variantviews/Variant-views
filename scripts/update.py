"""
Variant Views portfolio tracker.

Buy-and-hold from the inception date, total return (dividend-adjusted
prices from Yahoo Finance), everything converted to US dollars.
Run daily by GitHub Actions; results are written to the data/ folder.

Yahoo sometimes loses prices for a few hours, most often the day that has just
finished. Each price is therefore looked for in several places, in this order:
  1. Yahoo's daily prices (asked for in three different ways)
  2. Yahoo's hourly prices: the last trade of that day
  3. data/prices.csv: every price received so far, kept by this script
     (first instead of last, if that day's closing prices had already arrived)
Official daily prices replace the others as soon as Yahoo has them again. If a day
still cannot be worked out, the results already saved stay as they are.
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
SAVED_PRICES = DATA / "prices.csv"           # every price received so far (local currency), to fill Yahoo's gaps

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


def download_recent(symbols):
    """Last couple of weeks only, requested a different way (period instead of dates).
    Used when the normal request comes back without the latest trading day."""
    df = yf.download(symbols, period="1mo", auto_adjust=True, progress=False, threads=False)
    close = df["Close"]
    if isinstance(close, pd.Series):
        close = close.to_frame(symbols[0])
    idx = pd.to_datetime(close.index)
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    close.index = idx.normalize()
    return close.groupby(level=0).last()


# US stock market holidays (NYSE), so missing data on these days isn't treated as a problem
US_HOLIDAYS = {pd.Timestamp(d) for d in [
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
    "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
    "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]}


def expected_us_day():
    """The latest US trading day that should be complete by now."""
    now_ny = pd.Timestamp.now(tz="America/New_York")
    d = pd.Timestamp(now_ny.date())
    if (now_ny.hour, now_ny.minute) < (16, 10):
        d -= pd.Timedelta(days=1)
    while d.weekday() >= 5 or d in US_HOLIDAYS:
        d -= pd.Timedelta(days=1)
    return d


def fill_from_ticker(prices, syms, want):
    """Last resort: ask for each stale symbol on its own, through a different Yahoo request,
    and fill in the days that were missing."""
    filled = []
    for sym in syms:
        try:
            h = yf.Ticker(sym).history(period="1mo", auto_adjust=True)["Close"]
            if h.empty:
                continue
            idx = pd.to_datetime(h.index)
            if idx.tz is not None:
                idx = idx.tz_localize(None)
            h.index = idx.normalize()
            h = h.groupby(level=0).last()
            prices = prices.reindex(prices.index.union(h.index))
            prices[sym] = prices[sym].combine_first(h) if sym in prices else h.reindex(prices.index)
            filled.append(sym)
        except Exception as e:
            print(f"Single-symbol fill failed for {sym}: {e}")
    return prices, filled


def fill_from_hourly(prices, syms, want):
    """Daily price still missing? Take the last trade of that day from the hourly prices,
    which Yahoo keeps separately. (In UTC, a trading day has one date on every market used here.)"""
    try:
        df = yf.download(syms, period="5d", interval="60m", auto_adjust=True, progress=False, threads=False)
        close = df["Close"]
        if isinstance(close, pd.Series):
            close = close.to_frame(syms[0])
        idx = pd.to_datetime(close.index)
        close.index = (idx.tz_convert("UTC").tz_localize(None) if idx.tz is not None else idx).normalize()
        day = close.groupby(level=0).last()
    except Exception as e:
        print(f"Hourly prices not available: {e}")
        return prices, []
    if want not in day.index:
        return prices, []
    filled = [x for x in syms if x in day and pd.notna(day.loc[want, x])]
    if filled:
        prices = prices.reindex(prices.index.union([want]))
        for x in filled:
            prices.loc[want, x] = float(day.loc[want, x])
    return prices, filled


def load_saved_prices():
    try:
        return pd.read_csv(SAVED_PRICES, index_col="date", parse_dates=["date"]).sort_index()
    except (OSError, ValueError):
        return pd.DataFrame(index=pd.DatetimeIndex([]))


def fill_from_saved(prices, saved):
    """Fill gaps with prices received earlier. A gap is filled with the change since the day before
    rather than the price itself, because Yahoo rescales older prices after a dividend or a split."""
    filled = {}
    prices = prices.reindex(prices.index.union(saved.index)).sort_index()
    for sym in [c for c in saved.columns if c in prices]:
        old, new = saved[sym].dropna(), prices[sym]
        if new.notna().sum() == 0:                       # nothing from Yahoo at all: use what was saved
            prices[sym] = old.reindex(prices.index)
            if len(old):
                filled[sym] = len(old)
            continue
        first = new.first_valid_index()
        for day in [d for d in old.index if d > first and pd.isna(new.get(d))]:
            known = prices[sym].loc[:day].dropna()
            known = known[known.index.isin(old.index)]
            if len(known):
                prices.loc[day, sym] = known.iloc[-1] * old[day] / old[known.index[-1]]
                filled[sym] = filled.get(sym, 0) + 1
    return prices, filled


def save_prices(prices):
    DATA.mkdir(exist_ok=True)
    prices.dropna(how="all").to_csv(SAVED_PRICES, index_label="date", date_format="%Y-%m-%d", float_format="%.8g")


def fx_to_usd(ccy, start, saved):
    """Series giving the USD value of one unit of `ccy`."""
    s = pd.Series(dtype=float)
    for sym, flip in ((f"{ccy}USD=X", False), (f"{ccy}=X", True)):
        try:
            s = download([sym], start).iloc[:, 0].dropna()
            s = 1 / s if flip else s
        except Exception as e:
            print(f"Exchange rate {sym} failed: {e}")
        if not s.empty:
            break
    key = f"{ccy}USD=X"
    if key in saved:
        s = s.combine_first(saved[key].dropna())
    if s.empty:
        raise SystemExit(f"No exchange rate for {ccy}, from Yahoo or saved.")
    return s


def saved_day(final=False):
    """The latest day in the results already saved, or None. final: only if they were saved after the US close."""
    try:
        d = json.loads((DATA / "latest.json").read_text())
        return None if final and d.get("live") else pd.Timestamp(d["as_of"])
    except (OSError, ValueError, KeyError):
        return None


def warn_if_behind(as_of):
    """If, by the next morning in New York, the latest US close still hasn't arrived,
    leave a marker so the workflow ends with a red cross (and GitHub emails you)."""
    now_ny = pd.Timestamp.now(tz="America/New_York")
    if as_of < expected_us_day() and 6 <= now_ny.hour < 16:
        msg = f"Data is behind: latest day {as_of.date()}, expected {expected_us_day().date()}"
        print("WARNING:", msg)
        Path("/tmp/vv_stale").write_text(msg)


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
    saved_prices = load_saved_prices()
    try:
        prices = download(symbols + renamed + benches, start)
    except Exception as e:
        print(f"Download failed: {e}")
        prices = pd.DataFrame()
    if prices.empty or not prices.notna().any().any():
        print("Yahoo sent no prices at all; the saved results stay as they are.")
        if saved_day() is not None:
            warn_if_behind(saved_day())
        return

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
    # If the latest US trading day is missing, ask Yahoo again in a different way
    want = expected_us_day()
    have = prices["SPY"].last_valid_index() if "SPY" in prices and prices["SPY"].notna().any() else None
    if have is None or have < want:
        print(f"Latest US day received is {have.date() if have is not None else None}, expected {want.date()}: retrying")
        try:
            recent = download_recent(symbols + renamed + benches)
            prices = recent.combine_first(prices)
            have = prices["SPY"].last_valid_index()
            print(f"After retry, latest US day is {have.date()}"
                  + ("" if have >= want else " (still missing: possibly a market holiday or a Yahoo delay)"))
        except Exception as e:
            print(f"Retry failed: {e}")

    # Still missing for some symbols? Ask for each of them on its own
    stale = [c for c in symbols + renamed + benches
             if c in prices and prices[c].notna().any() and prices[c].last_valid_index() < want
             and c not in RENAMES]
    own = saved_prices.drop(columns=[c for c in saved_prices if c.endswith("=X")])
    if stale and saved_day(final=True) == want:          # that day's closing prices arrived earlier: use those
        prices, filled = fill_from_saved(prices, own)
        print("Filled from saved closing prices (days per symbol):", filled)
        stale = [c for c in stale if prices[c].last_valid_index() < want]
    if stale:
        prices, filled = fill_from_ticker(prices, stale, want)
        still = [c for c in stale if prices[c].last_valid_index() < want]
        print(f"Filled {len(filled)} symbols one by one; still behind: {still or 'none'}")
        if still:
            prices, filled = fill_from_hourly(prices, still, want)
            print(f"Filled {len(filled)} from the hourly prices: {filled or 'none'}")

    # Whatever is still missing: prices received on earlier runs
    prices, filled = fill_from_saved(prices, own)
    if filled:
        print("Filled from saved prices (days per symbol):", filled)
    store = prices.copy()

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
        rate = fx_to_usd(ccy, start, saved_prices)
        store = store.reindex(store.index.union(rate.index))
        store[f"{ccy}USD=X"] = rate
        fx = rate.reindex(prices.index).ffill().bfill()
        for s in symbols:
            if currency(s) == ccy:
                prices[s] = prices[s] * fx

    # Only keep days on which the US market has closed. Without this, a run in the
    # early morning UK time (while Asian markets are trading) adds a half-finished
    # day where most prices are just copied from the day before, so daily changes
    # show as 0%.
    # A day counts once at least half of the US-listed symbols have a price for it, so one
    # missing symbol (even SPY) cannot hold back the whole portfolio.
    save_prices(store)
    prices = prices.sort_index()
    us_listed = [x for x in symbols + benches if currency(x) == "USD"]
    us_days = prices.index[prices[us_listed].notna().mean(axis=1) >= 0.5]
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

    # Never step back a day. Late in the evening New York time, Yahoo often loses the day that
    # has just finished for a few hours. The results already saved are better than going back
    # to the day before, so they stay until Yahoo has that day again.
    saved = saved_day()
    if saved is not None and hist.index[-1] < saved <= pd.Timestamp(now_ny.date()):
        print(f"Yahoo only has prices through {hist.index[-1].date()} right now; "
              f"keeping the saved results for {saved.date()}")
        warn_if_behind(saved)
        return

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

    warn_if_behind(last)
    print(f"Updated through {summary['as_of']}: portfolio "
          f"{summary['portfolio_return_pct']}% since {INCEPTION}")


if __name__ == "__main__":
    # Keep the plain-text version of the theses in index.html in step with content/ (it can never stop the tracker)
    try:
        import text_version
        text_version.write()
    except Exception as e:
        print(f"Text version not updated: {e}")
    main()
