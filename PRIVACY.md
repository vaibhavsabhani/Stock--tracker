# Privacy Policy — Indian Stock Tracker

Last updated: December 2026

**Indian Stock Tracker** ("the extension") is a Manifest V3 browser extension for viewing live Indian stock prices (NSE & BSE), NIFTY 50 & SENSEX indices, candlestick/line charts, IPO Calendar & GMP, city-wise Gold & Silver bullion rates, and SIP Mutual Fund data.

---

## 1. Data Collection

Indian Stock Tracker does **not** collect, transmit to developer-owned servers, sell, or share any personally identifiable information (PII), financial account details, browsing history, cookies, or usage analytics.

---

## 2. Local Storage

All user preferences and workspace state remain strictly local on your device via Chrome's `chrome.storage.local` API, including:

- Saved watchlist symbols and recent stock searches
- Last selected stock and refresh interval preferences
- Selected market data provider and optional user-entered API key (when configuring third-party providers)
- IPO filter preferences, Bullion city & weight calculator settings, and SIP filter & calculator settings
- Cached NSE trading holiday calendar (24-hour TTL)
- Optional Floating Ticker state (`enabled`, collapsed/expanded mode, and drag position)

---

## 3. Market Data & Network Requests

To provide live quotes and market schedules without CORS restrictions, requests are sent directly from the extension's popup and background service worker to public or user-selected endpoints:

- **Default live feeds**: Groww public market/bullion/mutual-fund endpoints (`groww.in`), IPO Premium (`ipopremium.in`, `assets.ipopremium.in`), and NSE India (`nseindia.com` for equity/subscription/holiday master schedules)
- **Optional user-configured providers**: Yahoo Finance (`query1.finance.yahoo.com`, `query2.finance.yahoo.com`), Alpha Vantage (`alphavantage.co`), Twelve Data (`twelvedata.com`), Groww Trade API (`api.groww.in`), or a custom REST URL entered by the user in Settings

Only the requested stock symbol, scheme code, city selection, or user-configured API key (sent strictly to the selected provider) is included in those requests.

---

## 4. Permissions & Webpage Access

- **`storage`**: Persists local preferences, watchlists, and short-lived caches on your device.
- **`alarms`**: Schedules periodic 1-minute checks so the toolbar icon status dot (green/amber/red) stays synced with IST market hours and refreshes the NSE holiday schedule once every 24 hours.
- **`activeTab` & `scripting`**: Injects the optional Floating Price Widget (`src/content/floating-widget.js`) on demand into an already-open tab when you click **Float**.
- **Optional Floating Widget (`http://*/*`, `https://*/*`)**: Renders an isolated Shadow-DOM price ticker only while enabled by you. It does not inspect, scrape, modify, or transmit any webpage content, form inputs, or cookies.

---

## 5. Contact

For questions, bug reports, or privacy inquiries, please open an issue at:  
https://github.com/vaibhavsabhani/Stock--tracker  
Email: `vaibhavsabhani.prolix@gmail.com`
