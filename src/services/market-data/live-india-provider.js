/**
 * Live India Market Data Provider (No Key · Zero Delayed Fallback)
 * Fetches real-time NSE & BSE equity quotes, indices, search results, and charts
 * from Groww's public market endpoints without requiring an API key.
 * Strictly never falls back to delayed data providers.
 */

import { MarketDataProvider } from './base-provider.js';
import { buildSearchCandidates } from './yahoo-provider.js';
import { PROVIDERS } from '../../utils/constants.js';

const GROWW_WEB_BASE = 'https://groww.in/v1/api';

const INDEX_SYMBOL_MAP = {
  '^NSEI': { exchange: 'NSE', growwSymbol: 'NIFTY', name: 'NIFTY 50' },
  NIFTY: { exchange: 'NSE', growwSymbol: 'NIFTY', name: 'NIFTY 50' },
  NIFTY50: { exchange: 'NSE', growwSymbol: 'NIFTY', name: 'NIFTY 50' },
  '^NSEBANK': { exchange: 'NSE', growwSymbol: 'BANKNIFTY', name: 'NIFTY Bank' },
  BANKNIFTY: { exchange: 'NSE', growwSymbol: 'BANKNIFTY', name: 'NIFTY Bank' },
  '^BSESN': { exchange: 'BSE', growwSymbol: 'SENSEX', name: 'BSE SENSEX' },
  SENSEX: { exchange: 'BSE', growwSymbol: 'SENSEX', name: 'BSE SENSEX' },
  '^CNXIT': { exchange: 'NSE', growwSymbol: 'NIFTYIT', name: 'NIFTY IT' },
  NIFTYIT: { exchange: 'NSE', growwSymbol: 'NIFTYIT', name: 'NIFTY IT' },
  '^INDIAVIX': { exchange: 'NSE', growwSymbol: 'INDIAVIX', name: 'India VIX' },
  INDIAVIX: { exchange: 'NSE', growwSymbol: 'INDIAVIX', name: 'India VIX' },
  FINNIFTY: { exchange: 'NSE', growwSymbol: 'FINNIFTY', name: 'NIFTY Financial Services' },
  '^NSEMDCP50': { exchange: 'NSE', growwSymbol: 'NIFTYMIDCAP150', name: 'NIFTY Midcap 150' },
  NIFTYMIDCAP150: { exchange: 'NSE', growwSymbol: 'NIFTYMIDCAP150', name: 'NIFTY Midcap 150' }
};

const VALID_SEARCH_TYPES = new Set(['STOCK', 'STOCKS', 'INDEX', 'ETF']);

function toNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeEpochToMs(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num > 1e12 ? num : num * 1000;
}

function toIsoTimestamp(ts) {
  const ms = normalizeEpochToMs(ts);
  return ms ? new Date(ms).toISOString() : new Date().toISOString();
}

export class LiveIndiaProvider extends MarketDataProvider {
  constructor(config = {}) {
    super(config);
    this.baseUrl = GROWW_WEB_BASE;
    this.metadataCache = new Map();
  }

  getId() {
    return PROVIDERS.LIVE;
  }

  getName() {
    return 'Live India Market (NSE & BSE)';
  }

  isConfigured() {
    return true; // Public market endpoints, no key required
  }

  /**
   * Resolves a symbol + exchange into either an index descriptor or NSE/BSE cash equity
   */
  resolveTarget(symbol, exchange = 'NSE') {
    const clean = (symbol || '').trim().toUpperCase();
    if (!clean) {
      throw new Error('Stock symbol is required');
    }

    const indexMeta = INDEX_SYMBOL_MAP[clean];
    if (indexMeta) {
      return {
        isIndex: true,
        exchange: indexMeta.exchange,
        growwSymbol: indexMeta.growwSymbol,
        displaySymbol: clean.startsWith('^') ? clean : clean,
        ticker: indexMeta.growwSymbol,
        companyName: indexMeta.name
      };
    }

    const isBse =
      clean.endsWith('.BO') ||
      (exchange || '').toUpperCase() === 'BSE' ||
      /^\d{6}$/.test(clean);

    const targetExchange = isBse ? 'BSE' : 'NSE';
    const ticker = clean.replace(/\.(NS|BO)$/i, '');

    return {
      isIndex: false,
      exchange: targetExchange,
      ticker,
      displaySymbol: `${ticker}.${targetExchange === 'BSE' ? 'BO' : 'NS'}`
    };
  }

  /**
   * Fetches and caches metadata (company name + BSE scrip code) via public search
   */
  async resolveCompanyMetadata(ticker) {
    const key = ticker.toUpperCase();
    if (this.metadataCache.has(key)) {
      return this.metadataCache.get(key);
    }

    try {
      const url = `${this.baseUrl}/search/v3/query/global/st_p_query?page=0&query=${encodeURIComponent(key)}&size=8&web=true`;
      const response = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) return null;

      const data = await response.json();
      const items = data?.data?.content || [];
      const match =
        items.find(
          (item) =>
            (item.nse_scrip_code || '').toUpperCase() === key ||
            (item.bse_scrip_code || '').toUpperCase() === key
        ) || items[0];

      if (!match) return null;

      const meta = {
        companyName: match.title || match.company_short_name || key,
        nseSymbol: (match.nse_scrip_code || '').toUpperCase() || null,
        bseCode: match.bse_scrip_code ? String(match.bse_scrip_code).trim() : null
      };

      this.metadataCache.set(key, meta);
      if (meta.nseSymbol) this.metadataCache.set(meta.nseSymbol, meta);
      if (meta.bseCode) this.metadataCache.set(meta.bseCode, meta);
      return meta;
    } catch {
      return null;
    }
  }

  async fetchJson(url, notFoundMessage) {
    const sep = url.includes('?') ? '&' : '?';
    const bustUrl = `${url}${sep}_t=${Date.now()}`;
    const response = await fetch(bustUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    });

    if (response.status === 404) {
      throw new Error(notFoundMessage);
    }
    if (!response.ok) {
      throw new Error(`Live market feed error (HTTP ${response.status})`);
    }

    return await response.json();
  }

  async getQuote(symbol, exchange = 'NSE') {
    const target = this.resolveTarget(symbol, exchange);

    if (target.isIndex) {
      const url = `${this.baseUrl}/stocks_data/v1/tr_live_indices/exchange/${target.exchange}/segment/CASH/${encodeURIComponent(target.growwSymbol)}/latest`;
      const data = await this.fetchJson(url, `Live index "${symbol}" unavailable`);
      const price = toNumber(data?.value, NaN);
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error(`Live price unavailable for index "${symbol}"`);
      }

      const previousClose = toNumber(data.close, price);
      const change = toNumber(data.dayChange, Number((price - previousClose).toFixed(2)));
      const changePercent = toNumber(
        data.dayChangePerc,
        previousClose ? Number(((change / previousClose) * 100).toFixed(2)) : 0
      );

      return {
        symbol: target.displaySymbol,
        ticker: target.ticker,
        exchange: target.exchange,
        companyName: target.companyName,
        currency: 'INR',
        price,
        change: Number(change.toFixed(2)),
        changePercent: Number(changePercent.toFixed(2)),
        open: toNumber(data.open, price),
        high: toNumber(data.high, price),
        low: toNumber(data.low, price),
        previousClose,
        volume: 0,
        fiftyTwoWeekHigh: toNumber(data.yearHighPrice) || undefined,
        fiftyTwoWeekLow: toNumber(data.yearLowPrice) || undefined,
        isIndex: true,
        isDelayed: false,
        delayMinutes: 0,
        provider: this.getName(),
        timestamp: toIsoTimestamp(data.tsInMillis)
      };
    }

    // Equity lookup (NSE or BSE)
    let growwEquityCode = target.ticker;
    let cachedMeta = this.metadataCache.get(target.ticker.toUpperCase()) || null;

    if (target.exchange === 'BSE' && !/^\d{5,6}$/.test(target.ticker)) {
      cachedMeta = cachedMeta || (await this.resolveCompanyMetadata(target.ticker));
      if (!cachedMeta?.bseCode) {
        throw new Error(`Live BSE scrip code not found for "${symbol}"`);
      }
      growwEquityCode = cachedMeta.bseCode;
    }

    const priceUrl = `${this.baseUrl}/stocks_data/v1/tr_live_prices/exchange/${target.exchange}/segment/CASH/${encodeURIComponent(growwEquityCode)}/latest`;

    // Fetch live tick + cached company display name (non-blocking if metadata lookup fails)
    const [data, meta] = await Promise.all([
      this.fetchJson(priceUrl, `Stock "${symbol}" not found on live ${target.exchange} feed`),
      cachedMeta ? Promise.resolve(cachedMeta) : this.resolveCompanyMetadata(target.ticker)
    ]);

    const price = toNumber(data?.ltp, NaN);
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error(`Live price unavailable for "${symbol}"`);
    }

    const previousClose = toNumber(data.close, price);
    const change = toNumber(data.dayChange, Number((price - previousClose).toFixed(2)));
    const changePercent = toNumber(
      data.dayChangePerc,
      previousClose ? Number(((change / previousClose) * 100).toFixed(2)) : 0
    );

    return {
      symbol: target.displaySymbol,
      ticker: target.ticker,
      exchange: target.exchange,
      companyName: meta?.companyName || target.ticker,
      currency: 'INR',
      price,
      change: Number(change.toFixed(2)),
      changePercent: Number(changePercent.toFixed(2)),
      open: toNumber(data.open, price),
      high: toNumber(data.high, price),
      low: toNumber(data.low, price),
      previousClose,
      volume: toNumber(data.volume, 0),
      fiftyTwoWeekHigh: toNumber(data.yearHighPrice) || undefined,
      fiftyTwoWeekLow: toNumber(data.yearLowPrice) || undefined,
      isDelayed: false,
      delayMinutes: 0,
      provider: this.getName(),
      timestamp: toIsoTimestamp(data.lastTradeTime || data.tsInMillis)
    };
  }

  async searchStocks(query, limit = 10) {
    if (!query || typeof query !== 'string') return [];
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    try {
      for (const candidate of buildSearchCandidates(cleanQuery)) {
        const results = await this.fetchSearchResults(candidate, limit);
        if (results.length > 0) return results;
      }
    } catch (err) {
      console.warn('Live stock search failed:', err.message);
    }
    return [];
  }

  async fetchSearchResults(cleanQuery, limit) {
    const url = `${this.baseUrl}/search/v3/query/global/st_p_query?page=0&query=${encodeURIComponent(cleanQuery)}&size=${Math.max(limit, 10)}&web=true`;
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    });

    if (!response.ok) return [];

    const data = await response.json();
    const items = data?.data?.content || [];
    const results = [];

    for (const item of items) {
      const entityType = (item.entity_type || '').toUpperCase();
      if (!VALID_SEARCH_TYPES.has(entityType)) continue;

      const name = item.title || item.company_short_name || '';
      const nseCode = (item.nse_scrip_code || '').trim().toUpperCase();
      const bseCode = (item.bse_scrip_code || '').trim();
      const isIndex = entityType === 'INDEX';

      if (isIndex) {
        if (nseCode) {
          const mappedSymbol =
            nseCode === 'NIFTY' ? '^NSEI' : nseCode === 'BANKNIFTY' ? '^NSEBANK' : nseCode;
          results.push({
            symbol: mappedSymbol,
            ticker: nseCode,
            exchange: 'NSE',
            name: name || nseCode,
            sector: 'Index'
          });
        } else if (bseCode === '1' || (item.isin || '').toUpperCase() === 'SENSEX') {
          results.push({
            symbol: '^BSESN',
            ticker: 'SENSEX',
            exchange: 'BSE',
            name: name || 'BSE SENSEX',
            sector: 'Index'
          });
        }
        continue;
      }

      if (nseCode) {
        this.metadataCache.set(nseCode, {
          companyName: name || nseCode,
          nseSymbol: nseCode,
          bseCode: /^\d{5,6}$/.test(bseCode) ? bseCode : null
        });
        results.push({
          symbol: `${nseCode}.NS`,
          ticker: nseCode,
          exchange: 'NSE',
          name: name || nseCode,
          sector: entityType === 'ETF' ? 'ETF' : ''
        });
      }

      if (/^\d{5,6}$/.test(bseCode)) {
        this.metadataCache.set(bseCode, {
          companyName: name || bseCode,
          nseSymbol: nseCode || null,
          bseCode
        });
        results.push({
          symbol: `${bseCode}.BO`,
          ticker: bseCode,
          exchange: 'BSE',
          name: name || bseCode,
          sector: entityType === 'ETF' ? 'ETF' : ''
        });
      }
    }

    return results.slice(0, limit);
  }

  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D') {
    const target = this.resolveTarget(symbol, exchange);
    let chartSymbol = target.isIndex ? target.growwSymbol : target.ticker;

    if (!target.isIndex && target.exchange === 'BSE' && !/^\d{5,6}$/.test(target.ticker)) {
      const meta = await this.resolveCompanyMetadata(target.ticker);
      if (meta?.bseCode) {
        chartSymbol = meta.bseCode;
      }
    }

    let rangePath = 'daily';
    let intervalQuery = 'intervalInMinutes=5';

    switch (range) {
      case '1D':
        rangePath = 'daily';
        intervalQuery = 'intervalInMinutes=5';
        break;
      case '1W':
        rangePath = 'weekly';
        intervalQuery = 'intervalInMinutes=60';
        break;
      case '1M':
        rangePath = 'monthly';
        intervalQuery = 'intervalInMinutes=240';
        break;
      case '1Y':
        rangePath = '1y';
        intervalQuery = 'intervalInDays=1';
        break;
      case 'ALL':
        rangePath = 'all';
        intervalQuery = 'intervalInDays=7';
        break;
      default:
        rangePath = 'daily';
        intervalQuery = 'intervalInMinutes=5';
    }

    const url = `${this.baseUrl}/charting_service/v2/chart/exchange/${target.exchange}/segment/CASH/${encodeURIComponent(chartSymbol)}/${rangePath}?${intervalQuery}`;

    try {
      const response = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) return [];

      const data = await response.json();
      const candles = data?.candles || [];

      return candles
        .filter((c) => Array.isArray(c) && c.length >= 2)
        .map((c) => {
          const timestamp = normalizeEpochToMs(c[0]) || 0;
          if (c.length >= 5) {
            const open = Number(c[1]);
            const high = Number(c[2]);
            const low = Number(c[3]);
            const close = Number(c[4]);
            if (
              !Number.isFinite(open) ||
              !Number.isFinite(high) ||
              !Number.isFinite(low) ||
              !Number.isFinite(close)
            ) {
              return null;
            }
            const volume = c[5] != null && Number.isFinite(Number(c[5])) ? Number(c[5]) : 0;
            return {
              timestamp,
              price: Number(close.toFixed(2)),
              open: Number(open.toFixed(2)),
              high: Number(high.toFixed(2)),
              low: Number(low.toFixed(2)),
              close: Number(close.toFixed(2)),
              volume
            };
          }

          const price = Number(c[1]);
          if (!Number.isFinite(price)) return null;
          return {
            timestamp,
            price: Number(price.toFixed(2))
          };
        })
        .filter((p) => p && p.timestamp > 0);
    } catch (err) {
      console.warn(`Failed to fetch live chart data for ${symbol}:`, err.message);
      return [];
    }
  }
}
