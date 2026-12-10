# Privacy Policy — Indian Stock Tracker

Last updated: December 10, 2026

Indian Stock Tracker is a Manifest V3 browser extension designed to help users monitor Indian financial markets, including stock prices, market indices, IPO information, gold and silver rates, and mutual fund performance.

## 1. Data Collection and Usage

Indian Stock Tracker does not require users to create an account.

The extension processes user-selected preferences, market search queries, calculator settings, and optional authentication credentials necessary to provide its functionality.

The extension does not collect personal identity information, financial account details, payment information, personal communications, or browsing history for analytics or advertising purposes.

## 2. Local Storage

The extension uses Chrome's `chrome.storage.local` API to store:

- Saved stock watchlists and recent stock searches.
- Last selected stock and refresh interval preferences.
- Selected market data provider.
- Optional user-provided API keys.
- IPO filter preferences.
- Gold and silver calculator settings.
- Mutual fund filters and investment calculator settings.
- Cached market holiday information.
- Floating price widget preferences and position.

These settings are stored locally on the user's device. API credentials and market query parameters may be transmitted to the selected data provider as necessary to retrieve market information.

## 3. Market Data and Third-Party Services

The extension connects to external market data services to retrieve financial information.

Supported services include:

- Groww
- IPO Premium
- NSE India
- Yahoo Finance
- Alpha Vantage
- Twelve Data
- Groww Trade API
- User-configured custom data endpoints

Depending on the requested feature, network requests may include stock symbols, mutual fund scheme codes, selected cities, and other necessary market query parameters.

External service providers may also receive standard network information, such as the requesting device's IP address, as part of normal internet communication.

Third-party services are subject to their respective privacy policies and terms of service.

## 4. Authentication Information

Users may optionally configure API keys or credentials for supported market data services.

These credentials are stored locally and used to authenticate requests to the corresponding configured provider.

Authentication credentials are not sold, publicly disclosed, or used for advertising purposes.

## 5. Browser Permissions

The extension requests browser permissions to support its disclosed functionality:

- **storage:** Saves user preferences, watchlists, provider settings, and cached market information.
- **alarms:** Schedules market status updates and trading holiday refresh tasks.
- **activeTab:** Provides access to the active browser tab for user-initiated floating widget functionality.
- **scripting:** Loads the packaged floating price widget into supported webpages.
- **Host permissions:** Enables market data requests and the optional floating widget across supported websites.

The floating widget is designed to display financial market information without collecting webpage content, form inputs, cookies, or personal communications.

## 6. Data Sharing

User data is not sold or shared for advertising, marketing, creditworthiness assessment, or lending purposes.

Information necessary to retrieve market data may be transmitted to the selected external data provider solely to support the requested functionality.

## 7. Data Retention and Deletion

Locally stored preferences and settings remain on the user's device until they are removed, reset, or the extension is uninstalled.

Users can remove saved credentials and preferences through the available extension settings or by removing the extension from Chrome.

Data retained by external service providers is subject to their respective privacy policies.

## 8. Chrome Web Store User Data Policy

Indian Stock Tracker's use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## 9. Changes to This Privacy Policy

This privacy policy may be updated when the extension's functionality or data handling practices change.

The latest version will remain available in the extension's public GitHub repository.

## 10. Contact

For privacy questions, feedback, or bug reports, please contact:

Email: vaibhavsabhani.prolix@gmail.com

GitHub: https://github.com/vaibhavsabhani/Stock--tracker