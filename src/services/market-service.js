/**
 * High-Level Market Data Service
 * Coordinates provider execution, caching, live search, and data normalization.
 */

import { cache } from './cache.js';
import { getSettings } from './storage.js';
import { createProvider } from './market-data/provider-factory.js';
import { LiveIndiaProvider } from './market-data/live-india-provider.js';
import { cleanSearchQuery } from '../utils/search-query.js';
import { getIndianMarketStatus } from './market-hours.js';
import {
  formatINR,
  formatIndianNumber,
  formatCompactNumber,
  formatPriceChange,
  formatISTTime
} from '../utils/formatting.js';
import { CACHE_TTLS, PROVIDERS } from '../utils/constants.js';

class MarketDataService {
  constructor() {
    this.provider = null;
    this.currentSettings = null;
  }

  /**
   * Initializes or updates the active provider based on current settings
   */
  async getActiveProvider() {
    const settings = await getSettings();
    if (
      !this.provider ||
      !this.currentSettings ||
      this.currentSettings.provider !== settings.provider ||
      this.currentSettings.apiKey !== settings.apiKey ||
      this.currentSettings.customEndpoint !== settings.customEndpoint
    ) {
      this.currentSettings = settings;
      this.provider = createProvider(settings);
    }
    return this.provider;
  }

  /**
   * Fetch quote with caching, deduplication, and complete UI normalization
   *
   * @param {string} symbol Symbol, ticker or code (e.g. 'RELIANCE', 'RELIANCE.NS', 'TCS')
   * @param {'NSE'|'BSE'} [exchange='NSE']
   * @param {boolean} [forceRefresh=false]
   * @returns {Promise<NormalizedStockQuote>}
   */
  async getQuote(symbol, exchange = 'NSE', forceRefresh = false) {
    if (!symbol) throw new Error('Stock symbol is required');

    const cleanSymbol = symbol.trim().toUpperCase();
    const isBse = cleanSymbol.endsWith('.BO') || exchange === 'BSE' || /^\d{6}$/.test(cleanSymbol);
    const targetExchange = isBse ? 'BSE' : 'NSE';

    const provider = await this.getActiveProvider();
    const cacheKey = `quote_${provider.getId()}_${cleanSymbol}_${targetExchange}`;

    if (forceRefresh) {
      cache.delete(cacheKey);
    }

    const rawQuote = await cache.getOrFetch(cacheKey, CACHE_TTLS.QUOTE_MS, async () => {
      return await provider.getQuote(cleanSymbol, targetExchange);
    });

    // Attach market status & format stats
    return this.normalizeQuoteForUI(rawQuote);
  }

  /**
   * Search stocks dynamically via live provider search
   *
   * @param {string} query Search query
   * @param {number} [limit=10]
   * @returns {Promise<Array<NormalizedSearchResult>>}
   */
  async searchStocks(query, limit = 10) {
    if (!query || typeof query !== 'string') return [];
    const cleanQuery = cleanSearchQuery(query);
    if (!cleanQuery) return [];

    const provider = await this.getActiveProvider();
    const cacheKey = `search_${provider.getId()}_${cleanQuery.toLowerCase()}_${limit}`;

    return await cache.getOrFetch(cacheKey, CACHE_TTLS.SEARCH_MS, async () => {
      // 1. Query the active provider's live search
      let liveResults = [];
      try {
        liveResults = await provider.searchStocks(cleanQuery, limit);
      } catch (err) {
        console.warn('Live search error:', err);
      }

      // 2. Providers without search support (e.g. Groww API token) fall back
      //    to LiveIndiaProvider's public search, which needs no API key
      if (liveResults.length === 0 && provider.getId() !== PROVIDERS.LIVE) {
        try {
          liveResults = await new LiveIndiaProvider().searchStocks(cleanQuery, limit);
        } catch (err) {
          console.warn('Live India fallback search error:', err);
        }
      }

      // 3. Deduplicate by ticker + exchange
      const mergedMap = new Map();
      for (const item of liveResults) {
        const key = `${item.ticker}_${item.exchange}`.toUpperCase();
        if (!mergedMap.has(key)) {
          mergedMap.set(key, {
            symbol: item.symbol,
            ticker: item.ticker,
            exchange: item.exchange,
            name: item.name,
            sector: item.sector || '',
            source: 'live'
          });
        }
      }

      const merged = Array.from(mergedMap.values()).slice(0, limit);

      // 4. If query looks like a raw ticker (all caps, no spaces) and nothing found,
      //    attempt direct symbol addition so users can always find any stock by ticker
      if (merged.length === 0) {
        const possibleTicker = cleanQuery.trim().toUpperCase().replace(/\s+/g, '');
        if (/^[A-Z0-9&.-]{2,20}$/.test(possibleTicker)) {
          merged.push({
            symbol: `${possibleTicker}.NS`,
            ticker: possibleTicker,
            exchange: 'NSE',
            name: `${possibleTicker} (NSE) — Direct Lookup`,
            sector: '',
            source: 'direct'
          });
          merged.push({
            symbol: `${possibleTicker}.BO`,
            ticker: possibleTicker,
            exchange: 'BSE',
            name: `${possibleTicker} (BSE) — Direct Lookup`,
            sector: '',
            source: 'direct'
          });
        }
      }

      return merged;
    });
  }


  /**
   * Fetch historical or intraday chart series
   *
   * @param {string} symbol
   * @param {'NSE'|'BSE'} [exchange='NSE']
   * @param {'1D'|'1W'|'1M'|'1Y'|'ALL'} [range='1D']
   * @param {boolean} [forceRefresh=false]
   * @returns {Promise<Array<{ timestamp: number, price: number, volume?: number }>>}
   */
  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D', forceRefresh = false) {
    const provider = await this.getActiveProvider();
    const cacheKey = `chart_${provider.getId()}_${symbol}_${exchange}_${range}`;

    if (forceRefresh) {
      cache.delete(cacheKey);
    }

    const ttl = range === '1D' ? CACHE_TTLS.CHART_INTRADAY_MS : CACHE_TTLS.CHART_HISTORICAL_MS;

    return await cache.getOrFetch(cacheKey, ttl, async () => {
      return await provider.getHistoricalPrices(symbol, exchange, range);
    });
  }

  /**
   * Fetch quotes for an array of stocks (e.g. for Watchlist)
   *
   * @param {Array<{ symbol: string, exchange?: 'NSE'|'BSE' }>} stockList
   * @param {boolean} [forceRefresh=false]
   * @returns {Promise<Array<NormalizedStockQuote>>}
   */
  async getBatchQuotes(stockList, forceRefresh = false) {
    if (!Array.isArray(stockList) || stockList.length === 0) return [];

    const promises = stockList.map(async stock => {
      try {
        return await this.getQuote(stock.symbol, stock.exchange || 'NSE', forceRefresh);
      } catch (err) {
        console.error(`Failed to load watchlist quote for ${stock.symbol}:`, err);
        return {
          symbol: stock.symbol,
          ticker: stock.ticker || stock.symbol.replace(/\.(NS|BO)$/i, ''),
          exchange: stock.exchange || (stock.symbol.endsWith('.BO') ? 'BSE' : 'NSE'),
          companyName: stock.name || stock.symbol,
          price: 0,
          change: 0,
          changePercent: 0,
          error: err.message || 'Unable to fetch'
        };
      }
    });

    return await Promise.all(promises);
  }

  /**
   * Normalizes raw quote and formats for presentation
   */
  normalizeQuoteForUI(rawQuote) {
    const marketStatus = getIndianMarketStatus();
    const isIndex = Boolean(
      rawQuote.isIndex ||
      /^\^/.test(rawQuote.symbol || '') ||
      ['NIFTY', 'SENSEX', 'BANKNIFTY', 'FINNIFTY', 'INDIAVIX', 'NIFTYIT', 'NIFTYMIDCAP150'].includes(
        (rawQuote.ticker || '').toUpperCase()
      )
    );
    const changeFormatted = formatPriceChange(rawQuote.change, rawQuote.changePercent, {
      showSymbol: !isIndex
    });

    return {
      ...rawQuote,
      isIndex,
      formattedPrice: formatINR(rawQuote.price, { showSymbol: !isIndex }),
      formattedOpen: formatINR(rawQuote.open, { showSymbol: !isIndex }),
      formattedHigh: formatINR(rawQuote.high, { showSymbol: !isIndex }),
      formattedLow: formatINR(rawQuote.low, { showSymbol: !isIndex }),
      formattedPreviousClose: formatINR(rawQuote.previousClose, { showSymbol: !isIndex }),
      formattedVolume: formatIndianNumber(rawQuote.volume),
      compactVolume: formatCompactNumber(rawQuote.volume, 'indian'),
      formatted52WHigh: rawQuote.fiftyTwoWeekHigh ? formatINR(rawQuote.fiftyTwoWeekHigh, { showSymbol: !isIndex }) : '—',
      formatted52WLow: rawQuote.fiftyTwoWeekLow ? formatINR(rawQuote.fiftyTwoWeekLow, { showSymbol: !isIndex }) : '—',
      priceChange: changeFormatted,
      marketStatus: marketStatus.status,
      marketStatusText: marketStatus.statusText,
      marketPillClass: marketStatus.pillClass,
      isMarketOpen: marketStatus.isOpen,
      lastUpdatedFormatted: formatISTTime(rawQuote.timestamp, { includeSeconds: true }),
      lastUpdatedFull: formatISTTime(rawQuote.timestamp, { includeDate: true, includeSeconds: true })
    };
  }

  /**
   * Clears in-memory and local caches
   */
  clearCache() {
    cache.clear();
  }
}

export const marketService = new MarketDataService();
