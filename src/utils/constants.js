/**
 * Constants and configuration defaults for Indian Stock Tracker Extension
 */

export const PROVIDERS = {
  LIVE: "live",
  NSE: "nse",
  YAHOO: "yahoo",
  ALPHA_VANTAGE: "alphavantage",
  TWELVE_DATA: "twelvedata",
  GROWW: "groww",
  CUSTOM: "custom",
};

export const EXCHANGES = {
  NSE: "NSE",
  BSE: "BSE",
};

export const DEFAULT_SETTINGS = {
  provider: PROVIDERS.LIVE,
  apiKey: "",
  customEndpoint: "",
  refreshInterval: 0.5, // seconds (0 = disabled)
  numberFormat: "indian", // 'indian' (Lakhs/Crores) or 'standard' (M/B)
  defaultExchange: EXCHANGES.NSE,
  theme: "dark",
  defaultBullionCity: "Rajkot",
};

export const BULLION_CITIES = [
  "Rajkot",
  "Ahmedabad",
  "Surat",
  "Vadodara",
  "Mumbai",
  "Delhi",
  "Bengaluru",
  "Chennai",
  "Kolkata",
  "Hyderabad",
  "Pune",
  "Jaipur",
  "Lucknow",
  "Kanpur",
  "Patna",
  "Indore",
  "Bhopal",
  "Nagpur",
  "Chandigarh",
  "Coimbatore",
  "Visakhapatnam",
  "Agra",
  "Varanasi",
  "Nashik",
  "Ludhiana",
  "Amritsar",
  "Kochi",
  "Madurai",
  "Meerut",
  "India",
];

export const DEFAULT_WATCHLIST = [
  {
    symbol: "RELIANCE.NS",
    ticker: "RELIANCE",
    exchange: "NSE",
    name: "Reliance Industries Ltd",
  },
  {
    symbol: "TCS.NS",
    ticker: "TCS",
    exchange: "NSE",
    name: "Tata Consultancy Services Ltd",
  },
  { symbol: "INFY.NS", ticker: "INFY", exchange: "NSE", name: "Infosys Ltd" },
  {
    symbol: "HDFCBANK.NS",
    ticker: "HDFCBANK",
    exchange: "NSE",
    name: "HDFC Bank Ltd",
  },
  {
    symbol: "SBIN.NS",
    ticker: "SBIN",
    exchange: "NSE",
    name: "State Bank of India",
  },
  { symbol: "ITC.NS", ticker: "ITC", exchange: "NSE", name: "ITC Ltd" },
  {
    symbol: "ICICIBANK.NS",
    ticker: "ICICIBANK",
    exchange: "NSE",
    name: "ICICI Bank Ltd",
  },
];

export const CACHE_TTLS = {
  QUOTE_MS: 300, // 300ms coalescing for 0.5-second live quotes
  SEARCH_MS: 5 * 60 * 1000, // 5 minutes for search queries
  CHART_INTRADAY_MS: 60 * 1000, // 1 minute for intraday charts
  CHART_HISTORICAL_MS: 15 * 60 * 1000, // 15 minutes for historical
  STATUS_MS: 30 * 1000, // 30 seconds for market status
  IPO_MS: 5 * 60 * 1000, // 5 minutes for IPO data
  BULLION_MS: 30 * 1000, // 30 seconds for free live Gold & Silver rates
  SIP_MS: 5 * 60 * 1000, // 5 minutes for live Groww Mutual Fund / SIP data
};

export const MARKET_STATUS = {
  OPEN: "OPEN",
  CLOSED: "CLOSED",
  PRE_MARKET: "PRE_MARKET",
  POST_MARKET: "POST_MARKET",
  WEEKEND: "WEEKEND",
  HOLIDAY: "HOLIDAY",
};

export const IST_TIMEZONE = "Asia/Kolkata";

// Official Indian Equity Trading Sessions in IST (Asia/Kolkata)
export const MARKET_HOURS = {
  PRE_MARKET_START: { hour: 9, minute: 0 },
  PRE_MARKET_END: { hour: 9, minute: 8 },
  NORMAL_OPEN: { hour: 9, minute: 15 },
  NORMAL_CLOSE: { hour: 15, minute: 30 },
  POST_MARKET_START: { hour: 15, minute: 40 },
  POST_MARKET_END: { hour: 16, minute: 0 },
};

// Known NSE/BSE Trading Holidays (YYYY-MM-DD format in IST)
export const INDIAN_MARKET_HOLIDAYS = [
  // 2025 Holidays
  "2025-01-26", // Republic Day
  "2025-02-26", // Mahashivratri
  "2025-03-14", // Holi
  "2025-03-31", // Id-Ul-Fitr (Ramzan Id)
  "2025-04-10", // Shri Mahavir Jayanti
  "2025-04-14", // Dr. Baba Saheb Ambedkar Jayanti
  "2025-04-18", // Good Friday
  "2025-05-01", // Maharashtra Day
  "2025-06-07", // Bakri Id
  "2025-08-15", // Independence Day
  "2025-08-27", // Ganesh Chaturthi
  "2025-10-02", // Mahatma Gandhi Jayanti
  "2025-10-21", // Diwali Laxmi Pujan (Muhurat trading may apply in evening)
  "2025-10-22", // Diwali-Balipratipada
  "2025-11-05", // Prakash Gurpurab Sri Guru Nanak Dev
  "2025-12-25", // Christmas

  // 2026 Holidays
  "2026-01-26", // Republic Day
  "2026-02-17", // Mahashivratri
  "2026-03-03", // Holi
  "2026-03-20", // Id-Ul-Fitr
  "2026-04-03", // Good Friday
  "2026-04-14", // Dr. Ambedkar Jayanti
  "2026-05-01", // Maharashtra Day
  "2026-05-27", // Bakri Id
  "2026-08-15", // Independence Day
  "2026-09-14", // Ganesh Chaturthi
  "2026-10-02", // Mahatma Gandhi Jayanti
  "2026-10-19", // Dussehra
  "2026-11-08", // Diwali Laxmi Pujan
  "2026-11-09", // Diwali Balipratipada
  "2026-11-24", // Guru Nanak Jayanti
  "2026-12-25", // Christmas
];

export const STORAGE_KEYS = {
  SETTINGS: "ist_settings",
  WATCHLIST: "ist_watchlist",
  RECENT_SEARCHES: "ist_recent_searches",
  LAST_SELECTED_STOCK: "ist_last_selected_stock",
  IPO_FILTERS: "ist_ipo_filters",
  BULLION_SETTINGS: "ist_bullion_settings",
  SIP_SETTINGS: "ist_sip_settings",
  FLOATING_WIDGET: "ist_floating_widget", // mirrored in src/content/floating-widget.js
  CACHE_PREFIX: "ist_cache_",
};
