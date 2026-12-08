# Indian Stock Tracker — Live NSE/BSE, IPO, Bullion & SIP Terminal

A Manifest V3 Chrome/Chromium browser extension delivering **zero-key live Indian equity prices (NSE & BSE)**, **NIFTY 50 & SENSEX live strips**, interactive **Line & Candlestick charts with Zoom/Pan**, **IPO Calendar & live GMP**, **city-wise Gold & Silver bullion rates**, **live SIP Mutual Funds with NAV graphs & calculator**, an **on-page Floating Ticker**, and a **Maximized Full-Page Website Dashboard**.

---

## Key Features

- **Live NSE & BSE Equities + Benchmark Strip**: Streams real-time quotes (`0.5s` default refresh interval with `300ms` cache coalescing and zero delayed fallback) via `LiveIndiaProvider`, alongside Groww-style **NIFTY 50** and **SENSEX** cards pinned to the Tracker tab.
- **Interactive Line & Candlestick Charts**: Canvas chart supporting **Line** and **Candlestick (OHLC)** modes across `1D`, `1W`, `1M`, `1Y`, and `All`, complete with `+` / `−` / mouse-wheel zoom, drag-to-pan, double-click reset, crosshair tooltips, and automatic `ResizeObserver` HiDPI redraws.
- **Dynamic IST Market Hours & Toolbar Dot**: Tracks `Asia/Kolkata` sessions (Pre-Market `09:00–09:15`, Market Open `09:15–15:30`, Post-Market `15:40–16:00`, Weekends, and Holidays) while dynamically syncing live trading holidays from NSE's holiday master API. The toolbar icon updates between green (`open`), amber (`pre`), and red (`closed`) status dots automatically.
- **IPO Calendar, Live GMP & NSE Subscription**: Tracks Open, Upcoming, and Closed Mainboard & SME IPOs with estimated listing gains, price bands, timelines, and live category-wise subscription bids (`QIB`, `NII`, `Retail`) from NSE.
- **Live City-Wise Bullion (24K, 22K Gold & 999 Silver)**: Fetches free live city rates dynamically across Indian cities returned by the feed (defaulting to Rajkot), with `24K` / `22K` / `Silver` views, denomination tables, `3% GST` toggle, and a custom weight calculator.
- **Live SIP & Mutual Funds Explorer + Calculator**: Browses live SIP-eligible funds with multi-criteria screener filters (category, sub-category, index funds, risk, rating, minimum SIP, AMC/fund house, and sorting), a filtered top-5 returns comparison bar chart, historical **NAV area graphs** (`1M`, `6M`, `1Y`, `3Y`, `5Y`, `All`), and an interactive **SIP / Lumpsum Wealth Growth Calculator** with yearly chart projections.
- **Maximize Full-Page Website Mode & Floating Widget**:
  - Click **Max** in the header to launch the extension as a multi-column responsive dashboard in a full browser tab (`?view=full`) with Fullscreen toggle support.
  - Click **Float** to pin a draggable, collapsible live stock ticker onto any webpage, synced across browser tabs via `chrome.storage.local`.
- **Replaceable Multi-Provider Architecture**: Ships zero-config with **Live India Market (`live`)** and supports switching in Settings to **NSE India Direct**, **Yahoo Finance**, **Alpha Vantage**, **Twelve Data**, **Groww Trade API**, or a **Custom REST Endpoint**.

---

## Project Structure

```
indian-stock-tracker-extension/
├── manifest.json                         # Manifest V3 extension configuration
├── package.json                          # NPM scripts & extension metadata
├── CHROMEWEBSTORE.md                     # Chrome Web Store listing, privacy & review guide
├── README.md
├── icons/                                # Toolbar icons (default, open/green, pre/amber, closed/red dots)
├── scripts/
│   ├── check.js                          # Manifest, asset, version & JS syntax validator
│   ├── dev-server.js                     # Local HTTP server for browser UI previews
│   └── generate-icons.js                 # PNG generator for default & status dot icon sets
├── src/
│   ├── background/
│   │   └── service-worker.js             # MV3 worker: alarms, status dot icon sync, holiday sync, widget quotes
│   ├── content/
│   │   └── floating-widget.js            # Shadow-DOM draggable on-page live ticker
│   ├── components/
│   │   ├── market-status.js              # Live IST clock & market status indicator
│   │   ├── market-indices.js             # Live NIFTY 50 & SENSEX index cards
│   │   ├── search-box.js                 # Debounced autocomplete search & recent history
│   │   ├── stock-quote.js                # Live LTP card, OHLV stats, 52W range, watchlist toggle
│   │   ├── price-chart.js                # Interactive Line & OHLC Candlestick canvas chart
│   │   ├── watchlist-view.js             # Persistent watchlist grid/cards with batch quotes
│   │   ├── ipo-view.js                   # IPO list, filters & detailed subscription modal/view
│   │   ├── bullion-view.js               # City Gold (24K/22K) & Silver rates + calculator
│   │   ├── sip-view.js                   # Live SIP screener, NAV graphs & SIP/Lumpsum calculator
│   │   └── settings-view.js              # Provider selection, keys, refresh interval & cache reset
│   ├── popup/
│   │   ├── popup.html                    # Popup & Full-Page dashboard shell
│   │   ├── popup.css                     # Animated dark financial terminal styles & responsive grids
│   │   └── popup.js                      # Tab router, auto-refresh loop, Float & Max orchestration
│   ├── services/
│   │   ├── market-data/                  # Provider implementations & factory
│   │   ├── bullion-service.js            # Live multi-city Gold & Silver scraper/normalizer
│   │   ├── ipo-service.js                # IPO Premium + NSE live subscription service
│   │   ├── sip-service.js                # Live Groww MF APIs, NAV graphs & wealth projections
│   │   ├── market-hours.js               # IST market hours & live NSE holiday sync engine
│   │   ├── market-service.js             # High-level quote, batch, search & chart coordinator
│   │   ├── cache.js                      # In-memory TTL cache + in-flight request coalescing
│   │   └── storage.js                    # chrome.storage.local persistence with localStorage fallback
│   └── utils/
│       ├── constants.js
│       ├── debounce.js
│       ├── formatting.js
│       └── search-query.js
└── tests/                                # Automated unit & live integration tests
```

---

## Installation & Development

1. **Verify assets & syntax**:
   ```bash
   npm run check
   ```
2. **Run offline unit tests**:
   ```bash
   npm run test:offline
   ```
3. **Run live market integration tests** (requires network access):
   ```bash
   npm run test:live
   ```
4. **Regenerate all PNG icon assets** (optional):
   ```bash
   npm run generate-icons
   ```
5. **Load Unpacked into Chrome / Chromium**:
   - Open `chrome://extensions/`
   - Enable **Developer mode**
   - Click **Load unpacked** and select this project folder (`indian-stock-tracker-extension`).

---

## Permissions Overview

| Permission / Host | Purpose |
| :--- | :--- |
| `storage` | Persists watchlist, recent searches, settings, cached holiday schedule, and floating widget coordinates locally in `chrome.storage.local`. |
| `alarms` | Triggers periodic background market session checks and live holiday syncs to update the toolbar status dot. |
| `activeTab`, `scripting` | Injects the floating live widget on demand into tabs that were already open before extension install/reload. |
| Content script (`http://*/*`, `https://*/*`) | Renders the optional floating price widget only when enabled by the user; fetches quotes via the extension background worker. |
| `host_permissions` | Strictly scoped to `groww.in`, `api.groww.in`, `www.nseindia.com`, `www.ipopremium.in`, `assets.ipopremium.in`, `query1.finance.yahoo.com`, `query2.finance.yahoo.com`, `www.alphavantage.co`, and `api.twelvedata.com`. |

---

## License

MIT
