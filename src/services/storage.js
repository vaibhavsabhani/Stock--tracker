/**
 * Persistent Storage Management
 * Uses chrome.storage.local with automatic fallback for mock/test environments
 */

import {
  STORAGE_KEYS,
  DEFAULT_SETTINGS,
  DEFAULT_WATCHLIST,
  PROVIDERS
} from '../utils/constants.js';

// Detect whether chrome.storage.local is available
const isChromeStorageAvailable = () => {
  return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
};

// Memory fallback store for testing
const memoryStore = new Map();

/**
 * Generic get item
 */
export async function getStorageItem(key, defaultValue = null) {
  try {
    if (isChromeStorageAvailable()) {
      const result = await chrome.storage.local.get(key);
      return result[key] !== undefined ? result[key] : defaultValue;
    } else if (typeof localStorage !== 'undefined') {
      const item = localStorage.getItem(key);
      return item !== null ? JSON.parse(item) : defaultValue;
    } else {
      return memoryStore.has(key) ? memoryStore.get(key) : defaultValue;
    }
  } catch (err) {
    console.error(`Storage get error for key "${key}":`, err);
    return defaultValue;
  }
}

/**
 * Generic set item
 */
export async function setStorageItem(key, value) {
  try {
    if (isChromeStorageAvailable()) {
      await chrome.storage.local.set({ [key]: value });
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(value));
    } else {
      memoryStore.set(key, value);
    }
  } catch (err) {
    console.error(`Storage set error for key "${key}":`, err);
  }
}

/**
 * Generic remove item
 */
export async function removeStorageItem(key) {
  try {
    if (isChromeStorageAvailable()) {
      await chrome.storage.local.remove(key);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    } else {
      memoryStore.delete(key);
    }
  } catch (err) {
    console.error(`Storage remove error for key "${key}":`, err);
  }
}

/**
 * Get extension settings
 */
export async function getSettings() {
  const saved = await getStorageItem(STORAGE_KEYS.SETTINGS, {});
  const merged = { ...DEFAULT_SETTINGS, ...saved };

  // One-time upgrades from legacy defaults ('nse' -> 'live', older intervals -> 0.5s ultra-live ticker)
  let changed = false;
  if (saved && saved.provider === PROVIDERS.NSE && !saved._liveMigrated) {
    merged.provider = PROVIDERS.LIVE;
    merged._liveMigrated = true;
    changed = true;
  }
  if (saved && !saved._refresh500msMigrated) {
    merged.refreshInterval = 0.5;
    merged._refresh2sMigrated = true;
    merged._refresh500msMigrated = true;
    changed = true;
  }

  if (changed) {
    await setStorageItem(STORAGE_KEYS.SETTINGS, merged);
  }

  return merged;
}

/**
 * Save extension settings
 */
export async function saveSettings(settings) {
  const current = await getSettings();
  const updated = {
    ...current,
    ...settings,
    _liveMigrated: true,
    _refresh2sMigrated: true,
    _refresh500msMigrated: true,
  };
  await setStorageItem(STORAGE_KEYS.SETTINGS, updated);
  return updated;
}

/**
 * Get user watchlist
 */
export async function getWatchlist() {
  const watchlist = await getStorageItem(STORAGE_KEYS.WATCHLIST, null);
  if (!watchlist) {
    // Initialize with default Indian stocks
    await setStorageItem(STORAGE_KEYS.WATCHLIST, DEFAULT_WATCHLIST);
    return DEFAULT_WATCHLIST;
  }
  return watchlist;
}

/**
 * Check if a symbol is in the watchlist
 */
export async function isInWatchlist(symbol) {
  const list = await getWatchlist();
  const normSym = normalizeSymbol(symbol);
  return list.some(item => normalizeSymbol(item.symbol) === normSym || normalizeSymbol(item.ticker) === normSym);
}

/**
 * Add stock to watchlist
 */
export async function addToWatchlist(stock) {
  const list = await getWatchlist();
  const normSym = normalizeSymbol(stock.symbol);

  if (list.some(item => normalizeSymbol(item.symbol) === normSym)) {
    return list;
  }

  const updated = [
    {
      symbol: stock.symbol,
      ticker: stock.ticker || extractTicker(stock.symbol),
      exchange: stock.exchange || (stock.symbol.endsWith('.BO') ? 'BSE' : 'NSE'),
      name: stock.name || stock.companyName || stock.symbol
    },
    ...list
  ];

  await setStorageItem(STORAGE_KEYS.WATCHLIST, updated);
  return updated;
}

/**
 * Remove stock from watchlist
 */
export async function removeFromWatchlist(symbol) {
  const list = await getWatchlist();
  const normSym = normalizeSymbol(symbol);
  const updated = list.filter(item => normalizeSymbol(item.symbol) !== normSym && normalizeSymbol(item.ticker) !== normSym);
  await setStorageItem(STORAGE_KEYS.WATCHLIST, updated);
  return updated;
}

/**
 * Get recent searches (limited to max 10)
 */
export async function getRecentSearches() {
  return await getStorageItem(STORAGE_KEYS.RECENT_SEARCHES, []);
}

/**
 * Add stock to recent searches
 */
export async function addRecentSearch(stock) {
  const recents = await getRecentSearches();
  const normSym = normalizeSymbol(stock.symbol);

  const filtered = recents.filter(item => normalizeSymbol(item.symbol) !== normSym);
  const updated = [
    {
      symbol: stock.symbol,
      ticker: stock.ticker || extractTicker(stock.symbol),
      exchange: stock.exchange || (stock.symbol.endsWith('.BO') ? 'BSE' : 'NSE'),
      name: stock.name || stock.companyName || stock.symbol,
      searchedAt: new Date().toISOString()
    },
    ...filtered
  ].slice(0, 10); // Limit to top 10

  await setStorageItem(STORAGE_KEYS.RECENT_SEARCHES, updated);
  return updated;
}

/**
 * Clear all recent searches
 */
export async function clearRecentSearches() {
  await setStorageItem(STORAGE_KEYS.RECENT_SEARCHES, []);
  return [];
}

/**
 * Get last selected stock
 */
export async function getLastSelectedStock() {
  return await getStorageItem(STORAGE_KEYS.LAST_SELECTED_STOCK, {
    symbol: 'RELIANCE.NS',
    ticker: 'RELIANCE',
    exchange: 'NSE',
    name: 'Reliance Industries Ltd'
  });
}

/**
 * Save last selected stock
 */
export async function setLastSelectedStock(stock) {
  await setStorageItem(STORAGE_KEYS.LAST_SELECTED_STOCK, stock);
}

/**
 * Get persisted IPO filters (status & board)
 */
export async function getIpoFilters() {
  return await getStorageItem(STORAGE_KEYS.IPO_FILTERS, {
    status: 'all',
    board: 'all'
  });
}

/**
 * Save persisted IPO filters (status & board)
 */
export async function saveIpoFilters(filters) {
  const current = await getIpoFilters();
  const updated = { ...current, ...filters };
  await setStorageItem(STORAGE_KEYS.IPO_FILTERS, updated);
  return updated;
}

/**
 * Get on-page floating widget state ({ enabled, minimized, x, y })
 */
export async function getFloatingWidgetState() {
  return await getStorageItem(STORAGE_KEYS.FLOATING_WIDGET, {
    enabled: false,
    minimized: false,
    x: null,
    y: null
  });
}

/**
 * Merge and save on-page floating widget state
 */
export async function saveFloatingWidgetState(patch) {
  const current = await getFloatingWidgetState();
  const updated = { ...current, ...patch };
  await setStorageItem(STORAGE_KEYS.FLOATING_WIDGET, updated);
  return updated;
}

/**
 * Get persisted Bullion (Gold & Silver) settings
 */
export async function getBullionSettings() {
  return await getStorageItem(STORAGE_KEYS.BULLION_SETTINGS, {
    activeMetal: "24k", // '24k', '22k', 'silver', 'calc'
    includeGst: false,
    calcGrams: 10,
    calcMetal: "24k",
    city: "Rajkot",
  });
}

/**
 * Save persisted Bullion settings
 */
export async function saveBullionSettings(patch) {
  const current = await getBullionSettings();
  const updated = { ...current, ...patch };
  await setStorageItem(STORAGE_KEYS.BULLION_SETTINGS, updated);
  return updated;
}

/**
 * Get persisted SIP / Mutual Fund view settings
 */
export async function getSipSettings() {
  return await getStorageItem(STORAGE_KEYS.SIP_SETTINGS, {
    activeTab: "explore", // 'explore' | 'calc'
    search: "",
    category: "all",
    subCategory: "all",
    risk: "all",
    minRating: "all",
    fundHouse: "all",
    maxMinSip: "all",
    indexOnly: false,
    sortBy: "return3y",
    calcMode: "sip", // 'sip' | 'lumpsum'
    monthlyAmount: 5000,
    lumpsumAmount: 100000,
    annualRate: 12,
    years: 10,
    stepUpPct: 0,
  });
}

/**
 * Save persisted SIP / Mutual Fund settings
 */
export async function saveSipSettings(patch) {
  const current = await getSipSettings();
  const updated = { ...current, ...patch };
  await setStorageItem(STORAGE_KEYS.SIP_SETTINGS, updated);
  return updated;
}

// Helpers
function normalizeSymbol(sym) {
  return (sym || '').toUpperCase().trim();
}

function extractTicker(sym) {
  return (sym || '').replace(/\.(NS|BO)$/i, '').toUpperCase();
}
