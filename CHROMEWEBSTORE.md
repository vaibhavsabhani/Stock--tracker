# Chrome Web Store Listing — Indian Stock Tracker

Single source of truth for Chrome Web Store publishing metadata, permissions justifications, and privacy disclosures (compliant with Chrome Web Store Metadata / Keyword Spam policies).

---

## Store Listing Metadata

- **Extension Name** (max 45 chars): `Indian Stock Tracker - Live NSE/BSE Prices`
- **Short Name**: `Stock Tracker`
- **Category**: `Tools` *(under **Productivity**)*
- **Language**: `English`
- **Summary** (max 132 chars):
  `Track live Indian stock prices, interactive candlestick charts, IPO schedules, bullion rates, and SIP mutual funds in Chrome.`
- **Detailed Description** *(Keyword-Spam Safe — no third-party brand lists or ticker lists)*:
```text
Indian Stock Tracker helps you monitor Indian equity markets, benchmark indices, IPO calendars, bullion prices, and mutual fund SIP data directly in Chrome—available as a compact toolbar popup, an optional floating ticker on web pages, or a full-page dashboard.

What You Can Do:
• Stock Quotes & Market Indices: View current prices, day high/low, open, previous close, trading volume, and 52-week ranges with configurable auto-refresh intervals. Pin NIFTY 50 and SENSEX cards at the top of the Tracker tab.
• Interactive Price Charts: Switch between Line and OHLC Candlestick charts across 1D, 1W, 1M, 1Y, and All-Time timeframes with zoom controls, drag-to-pan, and hover tooltips.
• IST Trading Hours Indicator: Displays current Indian Standard Time (Asia/Kolkata) market session status (Pre-Market, Open, Post-Market, Weekend, and Holiday) along with a color-coded status dot on the extension toolbar icon.
• Personal Watchlist & Search: Search for stocks by company name or symbol and save your favorites to a local watchlist for quick tracking.
• IPO Calendar & Subscription View: Browse open, upcoming, and closed IPOs with issue dates, price bands, estimated premiums, and category subscription breakdowns.
• City Bullion Rates: Check current 24K Gold, 22K Gold, and Silver prices across Indian cities with weight breakdowns, optional GST calculation, and a custom weight calculator.
• Mutual Funds & SIP Calculator: Filter mutual funds supporting monthly SIPs, inspect NAV history charts, compare fund performance, and estimate future SIP or lumpsum projections.
• Full-Page & Floating Views: Open the full-screen multi-column dashboard for wider charts, or toggle the optional floating widget to keep a compact, draggable price card visible while browsing.
• Flexible Data Sources: Works immediately out of the box without configuration, and allows switching data providers or entering custom API credentials inside Settings if desired.

Privacy & Data Handling:
All watchlists, recent searches, preferences, and floating ticker positions are stored locally in your browser via Chrome storage. No personal information or browsing history is collected or transmitted.
```

---

## Single Purpose Description
```text
Provides a single-purpose Indian financial market viewer enabling users to check equity quotes, index levels, price charts, IPO schedules, bullion rates, and SIP mutual fund projections from the extension popup, full-page tab, or an optional floating ticker.
```

---

## Permissions & Host Justification

| Permission / Host | Justification for Chrome Web Store Reviewers |
| :--- | :--- |
| `storage` | Used exclusively with chrome.storage.local to persist the user's watchlist, recent searches, preferences, optional API keys, cached market holiday calendar, and floating widget state locally on the device. |
| `alarms` | Used solely to schedule 1-minute background checks that update the toolbar icon market-status dot (open/pre-market/closed) and refresh the trading holiday calendar once per day. |
| `activeTab` | Used only when the user clicks the Float button in the popup to check and reach the currently active tab for displaying the optional floating price widget. |
| `scripting` | Used together with activeTab when the user activates the floating ticker on a pre-existing tab that does not yet have the widget script loaded. |
| Host Permissions & Content Script | API host permissions let the extension retrieve live public equity quotes, charts, IPO schedules, bullion rates, and mutual fund NAV data without CORS blocks. The optional content script (`http://*/*`, `https://*/*`) runs strictly to display the user-toggled Shadow-DOM floating ticker across tabs and never reads or transmits webpage content. |

---

## Privacy Policy & Data Use Disclosure

- **Privacy Policy URL**: `https://github.com/vaibhavsabhani/Stock--tracker/blob/main/PRIVACY.md`
- **Data Collection**: This extension does NOT collect, transmit, or sell any personally identifiable information, financial credentials, browsing history, or analytics.
