# Chrome Web Store Listing — Indian Stock Tracker

Single source of truth for Chrome Web Store publishing metadata, permissions justifications, and privacy disclosures.

---

## Store Listing Metadata

- **Extension Name** (max 45 chars): `Indian Stock Tracker - Live NSE/BSE Prices`
- **Short Name**: `Stock Tracker`
- **Short Description / Summary** (max 132 chars):
  `Live NSE/BSE stocks, NIFTY 50 & SENSEX, candlestick charts, IPO GMP, city Gold/Silver rates, and live SIP mutual funds.`
- **Detailed Description**:
  Track real-time Indian financial markets directly from Chrome — in a compact terminal popup, a draggable floating ticker, or a full-page browser dashboard.

  Key Features:
  - **Live NSE & BSE Equities + Benchmark Strip**: Real-time stock prices, NIFTY 50, SENSEX, OHLV stats, volume, and 52-week ranges with configurable auto-refresh (down to 0.5s).
  - **Interactive Line & Candlestick Charts**: Switch between Line and OHLC Candlestick views across 1D, 1W, 1M, 1Y, and All-Time with zoom, pan, and hover tooltips.
  - **IST Market Hours & Live Status Dot**: Tracks Pre-market, Regular Trading, Post-market, weekends, and dynamically synced NSE trading holidays with green/amber/red toolbar dots.
  - **IPO Calendar & Live GMP**: Monitor Open, Upcoming, and Closed IPOs with price bands, listing gains, and live NSE category-wise subscription data.
  - **Live Bullion Rates**: Check 24K/22K/18K Gold and 999 Silver across live Indian cities with 3% GST toggle and custom weight breakdown.
  - **Live SIP & Mutual Funds**: Filter SIP mutual funds, view NAV history graphs (1M–All), inspect scheme details, and model SIP/Lumpsum growth with interactive charts.
  - **Maximize & Floating Mode**: Expand into a multi-column website dashboard or pin a compact floating stock pill onto any page.

- **Category**: Finance / Productivity
- **Language**: English

---

## Permissions & Host Justification

| Permission / Host | Justification for Chrome Web Store Reviewers |
| :--- | :--- |
| `storage` | Stores user watchlists, recent searches, preferences, synced holiday calendar cache, and floating widget state locally in `chrome.storage.local`. |
| `alarms` | Schedules 1-minute market session checks to update the toolbar status icon (green/amber/red dot) and sync NSE holiday calendars. |
| `activeTab`, `scripting` | Injects `src/content/floating-widget.js` on demand when the user clicks **Float** on a tab opened prior to installation/reload. |
| Content Script (`http://*/*`, `https://*/*`) | Displays the optional draggable stock ticker only when explicitly toggled ON (`enabled: true`). Reads no website content or DOM data. |
| `https://groww.in/*`, `https://api.groww.in/*` | Fetches live NSE/BSE quotes, indices, charts, live city bullion rates, and SIP mutual fund details/NAV history. |
| `https://www.nseindia.com/*` | Fetches live NSE equity quotes (optional NSE Direct mode), live IPO subscription bids, and trading holiday master schedules. |
| `https://www.ipopremium.in/*`, `https://assets.ipopremium.in/*` | Fetches IPO calendar listings, GMP estimates, and IPO company logos. |
| `https://query1.finance.yahoo.com/*`, `https://query2.finance.yahoo.com/*`, `https://www.alphavantage.co/*`, `https://api.twelvedata.com/*` | Optional user-selectable stock data providers in Settings. |

---

## Privacy & Data Use Disclosure

- **Single Purpose**: Provide live Indian stock market, IPO, bullion, and mutual fund (SIP) tracking tools for retail investors.
- **No Data Collection or Tracking**: No personal information, analytics, browsing history, or telemetry leaves the user's browser.
- **Local-Only Persistence**: All watchlists, filters, optional API keys, and widget positions remain strictly on-device in `chrome.storage.local`.
