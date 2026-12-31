# Polish Treasury Bonds — Wealthfolio addon

Created by **Szymon Kaczmarek** · [GitHub repository](https://github.com/xEska1337/Polish-treasury-bonds-tracking-addon) · [Releases](https://github.com/xEska1337/Polish-treasury-bonds-tracking-addon/releases) · [Issues](https://github.com/xEska1337/Polish-treasury-bonds-tracking-addon/issues)

Track Polish treasury bonds in Wealthfolio — **retail** (OTS, ROR, DOR, TOS, COI, EDO, ROS, ROD)
and **wholesale inflation-indexed IZ** bonds. The addon shows current interest rates, accrued
interest, inflation indexation, coupons, position valuation and redemption scenarios.

## What it does

- **Portfolio** — finds bond positions by series symbol in your Wealthfolio accounts
  (`EDO1236`, `COI1130`, `TOS0929`, `IZ0831`, …), values every lot separately and shows value,
  accrued interest, paid coupons, gain, current rate and the next event.
- **Offer** — current monthly retail offer (first-period rate, margin, capitalisation, sale
  window, early-redemption fee) plus a searchable archive of bundled series.
- **Calculator** — value any series/date/quantity/price. Every input carries a short explanation
  (what to enter and why), and results show position value, accrued interest, scenarios, chart and
  interest schedule.
- **Data** — source status and refresh, inflation/NBP assumptions, IZ clean prices (automatic from
  Catalyst or manual override), bundled-data age, diagnostics.

## Valuation rules

The engine reproduces the rules from the issue letters and MF regulations:

| Type | Periods | Capitalisation | Interest payment | Indexation |
| --- | --- | --- | --- | --- |
| OTS | 3 months, 1 period | none | at redemption | — |
| ROR | 12 monthly | none | monthly | NBP rate + margin |
| DOR | 24 monthly | none | monthly | NBP rate + margin |
| TOS | 3 annual | annual | at redemption | fixed |
| COI | 4 annual | none | annual | CPI + margin |
| EDO | 10 annual | annual | at redemption | CPI + margin |
| ROS | 6 annual | annual | at redemption | CPI + margin |
| ROD | 12 annual | annual | at redemption | CPI + margin |
| IZ | annual | indexed nominal | at redemption | CPI (indexation factor) |

- Accrued interest in the current period: ACT/ACT (days elapsed / days in period).
- OTS: simple interest ACT/365.
- ROR/DOR: monthly coupon = 100 PLN × rate / 12; accrual proportional to days in the month.
- 19% tax on interest income; on early redemption the issue-letter fee is deducted before tax.
- Early redemption fees: OTS 0, ROR 0.50, DOR 0.70, TOS 0.70/1.00, COI 0.70/2.00, EDO 2.00/3.00,
  ROS 0.70/2.00, ROD 2.00/3.00 PLN (higher rate for bonds bought from 1 Sep 2024).
- Future periods not yet set by MF use the inflation and NBP assumptions from the Data tab and are
  marked “est.”.

## Data sources

- **Retail series archive** — the MF file “Dane dotyczące obligacji detalicznych”
  (`gov.pl/web/finanse/obligacje-detaliczne1`), downloaded and parsed **at build time** by
  `scripts/build-data.mjs` (SheetJS) into `src/lib/data/retail-series.json`. The optional online
  feed refreshes rates and margins for bundled series as well as adding newly issued series.
- **Current offer** — product pages on `obligacjeskarbowe.pl`, fetched through Wealthfolio's
  brokered network API, so new series and rates appear without rebuilding.
- **IZ indexation** — daily “Współczynniki indeksacji” table on
  `gov.pl/web/finanse/wspolczynniki-indeksacji2` (indexation factor and accrued interest) plus
  bundled monthly price indices for offline calculation.
- **IZ prices** — Catalyst/GPW quotes page (last transaction, GPW RR) or a manual override.

## Smooth price chart: backfill daily valuation history

A single “Write valuations” quote gives Wealthfolio one price point, so its chart jumps from nothing to
today. Bond interest accrues every day, so the addon can also write a **daily quote series**:

- **Portfolio → Backfill daily valuation history** writes one `MANUAL` quote per day, from each lot's
  purchase date to today, using the engine's dirty value for that day.
- Existing days are read first and skipped, so manual prices and previous quotes are preserved and it
  is safe to run again; only missing days are added.
- **Data → Wealthfolio integration → Backfill daily valuation history automatically when the addon
  opens** (opt-in) runs the same backfill whenever you open the addon, still skipping existing days.
- Up to 2000 points per bond; for longer holdings older points are sampled (one every *n* days).

## Does Wealthfolio update automatically?

**Only when the addon is open.** Wealthfolio does not run add-ons in the background, so there is no
scheduled job that refreshes bond prices on the server. Two modes are available:

- **Manual (default):** press **Portfolio → Write valuations to Wealthfolio**. That writes one
  timestamped `MANUAL` quote per bond and recalculates the portfolio. The value then stays at that
  quote until you press it again (or the provider sync overwrites it).
- **Automatic while open (opt-in):** enable **Data → Wealthfolio integration → Update Wealthfolio
  automatically while the addon is open**. Whenever you open the addon or refresh its data, it writes
  fresh valuations, throttled to **at most once every 12 hours**. It cannot run while the addon is
  closed.

Consequences:

- Between pushes, Wealthfolio's own totals keep the **last written value** — accrued interest is not
  re-accrued inside Wealthfolio, because it has no bond formula. Open the addon (or press the button)
  to refresh.
- Every push adds a new quote at the current timestamp, so Wealthfolio's price history grows.
- Manual quotes can be overwritten by a later market-data sync for the asset; write again afterwards.

## How the numbers are calculated

**Value per bond** = capitalised base + accrued interest in the current period.

**Accrued interest** (shown with its formula in the position sheet):

```
accrued = capitalised base × current rate × elapsed days / days in period
```

Example `EDO1034` (bought 28.10.2024, 20 bonds, valued 14.12.2026):

| Step | Value |
|---|---|
| Period 1 (28.10.2024–28.10.2025) | 6.55% → base 106.55 |
| Period 2 (28.10.2025–28.10.2026) | 4.90% → base 111.77 |
| Current period (from 28.10.2026) | 5.40%, 47 of 365 days |
| Accrued per bond | 111.77 × 5.40% × 47/365 = **0.78 PLN** |
| Accrued for 20 bonds | **15.60 PLN** |
| Value per bond | 111.77 + 0.78 = **112.55 PLN** |
| Position value | **2,251.00 PLN** |

**Scenario values** (whole position, not per bond):

| Field | Meaning |
|---|---|
| Value today (gross) | position value incl. accrued interest |
| Early redemption today | capitalised value + accrued − early-redemption fee − 19% tax on (interest − fee) |
| Redemption gross | capitalised value at maturity (all periods compounded) |
| 19% tax (est.) | 19% of total interest income (gross redemption − nominal cost) |
| Redemption net | redemption gross − 19% tax |
| Coupons paid | cash coupons already received (COI, ROR/DOR); EDO/ROS/ROD capitalise them |
| Next event | the next coupon date or the redemption date, with its amount |

## Installation

Requirements: Wealthfolio 3.13+ (SDK 3.13), Node.js 20.19+ / 22.12+.

```bash
npm install
npm run build
npm test
npm run bundle
```

The ZIP contains `manifest.json`, `dist/addon.js`, `dist/addon.css` and `README.md`. Download the latest ZIP from
[GitHub Releases](https://github.com/xEska1337/Polish-treasury-bonds-tracking-addon/releases) and use
**Settings → Addons → Install addon** in Wealthfolio. A “Treasury Bonds” item then appears in the
sidebar.

## Adding bonds in Wealthfolio

1. **Create an investment account**
   `Settings → Accounts → Add account`
   - Account type: **Securities**
   - Currency: **PLN**
   - Tracking mode: **Transactions** (needed for purchase dates and lots; Holdings mode only stores a
     snapshot and interest may start at the snapshot date)

2. **Create the security**
   `Settings → Securities → Add Security`
   - Search for the series symbol (e.g. `EDO0536`). If it is not found, enter it manually:
   - Symbol: `EDO0536`
   - Name: e.g. `EDO0536`
   - Type: **Bond**
   - Currency: **PLN**
   - Pricing: **Manual** (no market provider quotes Polish retail bonds)
   - Save.

3. **Record the purchase**
   `Activities → Add Activity → BUY`
   - Account: the securities account from step 1
   - Date: the **actual purchase date** (interest is counted from it)
   - Symbol: the bond from step 2
   - Quantity: **number of bonds** (not PLN)
   - Unit price: **100 PLN per bond** (or **99.90 PLN** when bought with the exchange price)
   - Currency: PLN, fee/tax: 0
   - Save.

4. **Check in the addon**
   Open Treasury Bonds → **Portfolio → Refresh portfolio**. The row should show the series, quantity,
   purchase date, current rate, accrued interest and value. If it shows “could not value”, refresh the
   Data sources (the series may be newer than the addon build) or check the symbol pattern.

Notes:
- Quantity is bonds: 10 × EDO = 10 bonds = 1000 PLN nominal. IZ: 20 bonds = 20 000 PLN nominal.
- Enter the price per bond in PLN (100 for a new retail issue). Do **not** enter 0.98 for 98% — value
  is quantity × price.
- The same security can be held in several accounts; the addon values each lot separately.
- For IZ bought on Catalyst, use the actual market price per bond in step 3; the addon separately
  values it at the current indexed nominal + accrued interest.