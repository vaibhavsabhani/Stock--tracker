/**
 * NSE India Market Data Provider (Strict Live · No Fallback)
 * Live (non-delayed) NSE equity quotes from the public nseindia.com quote API.
 * Strictly never falls back to delayed Yahoo Finance quotes.
 */

import { MarketDataProvider } from './base-provider.js';
import { YahooFinanceProvider } from './yahoo-provider.js';
import { PROVIDERS } from '../../utils/constants.js';

const NSE_BASE_URL = 'https://www.nseindia.com';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Shared across provider instances (a new one is created whenever settings change)
let sessionPromise = null;

/**
 * Parses NSE's "03-Nov-2026 15:30:00" (IST) timestamps into ISO strings
 *
 * @param {string} text
 * @returns {string|null}
 */
export function parseNseTimestamp(text) {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec((text || '').trim());
  if (!match) return null;

  const [, day, monthName, year, hh, mm, ss] = match;
  const month = MONTHS.indexOf(monthName.toLowerCase()) + 1;
  if (!month) return null;

  const pad = (n) => String(n).padStart(2, '0');
  return new Date(`${year}-${pad(month)}-${pad(day)}T${hh}:${mm}:${ss}+05:30`).toISOString();
}

function toNumber(value) {
  if (typeof value === 'number') return value;
  const parsed = parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export class NseIndiaProvider extends MarketDataProvider {
  constructor(config = {}) {
    super(config);
    this.fallback = new YahooFinanceProvider(config);
  }

  getId() {
    return PROVIDERS.NSE;
  }

  getName() {
    return 'NSE India (Live)';
  }

  isConfigured() {
    return true; // Public website API, no key required
  }

  /**
   * Only plain NSE equities are served live; everything else goes to Yahoo
   */
  isNseEquity(symbol, exchange = 'NSE') {
    const clean = (symbol || '').trim().toUpperCase();
    if (clean.startsWith('^') || clean.endsWith('.BO') || /^\d{6}$/.test(clean)) return false;
    return exchange.toUpperCase() !== 'BSE' || clean.endsWith('.NS');
  }

  formatSymbol(symbol) {
    return (symbol || '').trim().toUpperCase().replace(/\.NS$/i, '');
  }

  async getQuote(symbol, exchange = 'NSE') {
    if (!this.isNseEquity(symbol, exchange)) {
      throw new Error(
        `NSE India Direct only supports live NSE equities ("${symbol}" is not an NSE equity). Switch to "Live Market Feed (NSE & BSE · No Key)" in Settings for live BSE & index quotes.`
      );
    }

    const ticker = this.formatSymbol(symbol);
    const data = await this.fetchNseQuote(ticker);
    return this.normalizeQuote(data);
  }

  async fetchNseQuote(ticker) {
    const url = `${NSE_BASE_URL}/api/quote-equity?symbol=${encodeURIComponent(ticker)}`;

    let response = await this.nseFetch(url);
    if (response.status === 401 || response.status === 403) {
      await this.openSession();
      response = await this.nseFetch(url);
    }

    if (!response.ok) {
      throw new Error(`NSE live quote unavailable (HTTP ${response.status}). No delayed fallback used.`);
    }

    const data = await response.json();
    if (!data?.priceInfo || !data.priceInfo.lastPrice) {
      throw new Error(`Stock "${ticker}" not found on NSE`);
    }
    return data;
  }

  nseFetch(url) {
    return fetch(url, {
      credentials: 'include',
      cache: 'no-store',
      headers: { accept: 'application/json, text/plain, */*' }
    });
  }

  /**
   * NSE's API rejects requests without the cookies its website sets on a page
   * visit, so load the homepage once to obtain them (deduplicated across calls).
   */
  async openSession() {
    if (!sessionPromise) {
      sessionPromise = fetch(`${NSE_BASE_URL}/`, { credentials: 'include', cache: 'no-store' })
        .catch(() => null)
        .finally(() => {
          sessionPromise = null;
        });
    }
    await sessionPromise;
  }

  /**
   * Maps NSE's quote-equity payload to the normalized quote model
   *
   * @param {object} data NSE quote-equity response
   * @param {object|null} yahooQuote Same stock from Yahoo, for fields NSE lacks
   */
  normalizeQuote(data, yahooQuote = null) {
    const priceInfo = data.priceInfo || {};
    const info = data.info || {};
    const metadata = data.metadata || {};
    const ticker = info.symbol || metadata.symbol;

    const price = toNumber(priceInfo.lastPrice);
    const weekHighLow = priceInfo.weekHighLow || {};
    const dayHighLow = priceInfo.intraDayHighLow || {};

    return {
      symbol: `${ticker}.NS`,
      ticker,
      exchange: 'NSE',
      companyName: info.companyName || yahooQuote?.companyName || ticker,
      currency: 'INR',
      price,
      change: Number(toNumber(priceInfo.change).toFixed(2)),
      changePercent: Number(toNumber(priceInfo.pChange).toFixed(2)),
      open: toNumber(priceInfo.open) || price,
      high: toNumber(dayHighLow.max) || price,
      low: toNumber(dayHighLow.min) || price,
      previousClose: toNumber(priceInfo.previousClose) || price,
      volume:
        toNumber(data.securityWiseDP?.quantityTraded) ||
        toNumber(data.preOpenMarket?.totalTradedVolume) ||
        yahooQuote?.volume ||
        0,
      fiftyTwoWeekHigh: toNumber(weekHighLow.max) || yahooQuote?.fiftyTwoWeekHigh,
      fiftyTwoWeekLow: toNumber(weekHighLow.min) || yahooQuote?.fiftyTwoWeekLow,
      isDelayed: false,
      delayMinutes: 0,
      provider: this.getName(),
      timestamp: parseNseTimestamp(metadata.lastUpdateTime) || new Date().toISOString()
    };
  }

  async searchStocks(query, limit = 10) {
    return this.fallback.searchStocks(query, limit);
  }

  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D', interval = '5m') {
    return this.fallback.getHistoricalPrices(symbol, exchange, range, interval);
  }
}
