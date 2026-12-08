/**
 * Yahoo Finance Market Data Provider
 * Provides legitimate live and historical data for Indian Equities (NSE & BSE)
 */

import { MarketDataProvider } from './base-provider.js';
import { PROVIDERS } from '../../utils/constants.js';

// Non-equity instruments Yahoo returns under .BO/.NS that aren't tradable stocks
const EXCLUDED_QUOTE_TYPES = ['MUTUALFUND', 'CRYPTOCURRENCY', 'FUTURE', 'OPTION', 'CURRENCY'];

// Words people add to a search that Yahoo can't match ("jio platforms share price")
const SEARCH_FILLER_WORDS = ['share', 'shares', 'stock', 'stocks', 'price', 'ltd', 'limited', 'ipo', 'nse', 'bse'];

/**
 * Build fallback queries for Yahoo search, from most to least specific
 * e.g. 'jio plateform share' -> ['jio plateform share', 'jio plateform', 'jio plat']
 */
export function buildSearchCandidates(query) {
  const candidates = [query];
  const words = query.split(/\s+/).filter(w => !SEARCH_FILLER_WORDS.includes(w.toLowerCase()));

  if (words.length > 0) {
    candidates.push(words.join(' '));
  }

  // Truncate the last word to tolerate typos in it (e.g. 'plateform' -> 'plat')
  if (words.length > 1 && words[words.length - 1].length > 4) {
    candidates.push([...words.slice(0, -1), words[words.length - 1].slice(0, 4)].join(' '));
  }

  return [...new Set(candidates)];
}

export class YahooFinanceProvider extends MarketDataProvider {
  constructor(config = {}) {
    super(config);
    this.baseUrl = 'https://query1.finance.yahoo.com';
    this.searchUrl = 'https://query2.finance.yahoo.com';
  }

  getId() {
    return PROVIDERS.YAHOO;
  }

  getName() {
    return 'Yahoo Finance (NSE / BSE)';
  }

  isConfigured() {
    return true; // Zero-config public market endpoints
  }

  /**
   * Format input symbol to proper Yahoo symbol with .NS or .BO suffix
   */
  formatSymbol(symbol, exchange = 'NSE') {
    let clean = (symbol || '').trim().toUpperCase();

    // Preserve index symbols (e.g. ^NSEI, ^BSESN, ^NSEBANK) or already qualified tickers
    if (clean.startsWith('^') || clean.endsWith('.NS') || clean.endsWith('.BO')) {
      return clean;
    }

    if (exchange.toUpperCase() === 'BSE' || /^\d{6}$/.test(clean)) {
      return `${clean}.BO`;
    }

    return `${clean}.NS`;
  }

  /**
   * Fetch live/latest stock quote
   */
  async getQuote(symbol, exchange = 'NSE') {
    const formattedSymbol = this.formatSymbol(symbol, exchange);
    const url = `${this.baseUrl}/v8/finance/chart/${encodeURIComponent(formattedSymbol)}?interval=5m&range=1d&includePrePost=true`;

    try {
      const headers = {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      };
      const response = await fetch(url, { headers });

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error(`Stock "${symbol}" not found on ${exchange}`);
        }
        if (response.status === 429) {
          throw new Error('Market data rate limit reached. Please try again in a few moments.');
        }
        throw new Error(`Failed to fetch quote (HTTP ${response.status})`);
      }

      const data = await response.json();
      const result = data?.chart?.result?.[0];

      if (!result || !result.meta) {
        const errDescription = data?.chart?.error?.description || 'Symbol data unavailable';
        throw new Error(`Unable to fetch quote: ${errDescription}`);
      }

      const meta = result.meta;
      const quoteExchange = (formattedSymbol.endsWith('.BO') || meta.exchangeName === 'BSE' || meta.exchangeName === 'BOM') ? 'BSE' : 'NSE';

      const price = meta.regularMarketPrice ?? 0;
      const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? price;
      const change = meta.regularMarketPrice ? Number((price - prevClose).toFixed(2)) : 0;
      const changePercent = prevClose ? Number(((change / prevClose) * 100).toFixed(2)) : 0;

      // Extract raw indicators for high/low/open/volume if not in meta
      const indicators = result.indicators?.quote?.[0] || {};
      const opens = (indicators.open || []).filter(v => v !== null && v !== undefined);
      const highs = (indicators.high || []).filter(v => v !== null && v !== undefined);
      const lows = (indicators.low || []).filter(v => v !== null && v !== undefined);
      const volumes = (indicators.volume || []).filter(v => v !== null && v !== undefined);

      const open = meta.regularMarketOpen ?? (opens.length ? opens[0] : price);
      const high = meta.regularMarketDayHigh ?? (highs.length ? Math.max(...highs) : price);
      const low = meta.regularMarketDayLow ?? (lows.length ? Math.min(...lows) : price);
      const volume = meta.regularMarketVolume ?? (volumes.length ? volumes.reduce((a, b) => a + b, 0) : 0);

      const timestampIso = meta.regularMarketTime
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : new Date().toISOString();

      const cleanTicker = formattedSymbol.replace(/\.(NS|BO)$/i, '');
      const companyName = meta.shortName || meta.longName || cleanTicker;

      return {
        symbol: formattedSymbol,
        ticker: cleanTicker,
        exchange: quoteExchange,
        companyName,
        currency: 'INR',
        price,
        change,
        changePercent,
        open,
        high,
        low,
        previousClose: prevClose,
        volume,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow,
        isDelayed: true,
        delayMinutes: 15,
        provider: this.getName(),
        timestamp: timestampIso
      };
    } catch (err) {
      if (err.message.includes('Failed to fetch') || err.message.includes('NetworkError')) {
        throw new Error('No internet connection. Please check your network.');
      }
      throw err;
    }
  }

  /**
   * Search Indian stocks via Yahoo search endpoint
   */
  async searchStocks(query, limit = 10) {
    if (!query || typeof query !== 'string') return [];
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    // Yahoo search is strict: typos ("jio plateform") or filler words ("jio share")
    // return nothing, which hides stocks the user is clearly looking for.
    // Retry with progressively simpler queries until something matches.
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
    const url = `${this.searchUrl}/v1/finance/search?q=${encodeURIComponent(cleanQuery)}&quotesCount=15&newsCount=0&enableFuzzyQuery=true`;

    const headers = {
      'Accept': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    };

    const response = await fetch(url, { headers });

    if (!response.ok) {
      return [];
    }

    const data = await response.json();
    const quotes = data?.quotes || [];

    // Filter for Indian stocks (.NS = NSE, .BO = BSE, or Indian exchanges/indices)
    const results = quotes
      .filter(q => {
        const sym = (q.symbol || '').toUpperCase();
        const exch = (q.exchange || '').toUpperCase();
        const type = (q.quoteType || '').toUpperCase();
        if (EXCLUDED_QUOTE_TYPES.includes(type)) return false;
        return sym.startsWith('^') || sym.endsWith('.NS') || sym.endsWith('.BO') || exch === 'NSI' || exch === 'BSE' || exch === 'BOM' || exch === 'NSE' || type === 'INDEX';
      })
      .map(q => {
        const isBse = q.symbol.endsWith('.BO') || q.symbol === '^BSESN' || q.exchange === 'BSE' || q.exchange === 'BOM';
        const exchange = isBse ? 'BSE' : 'NSE';
        const cleanTicker = q.symbol.replace(/\.(NS|BO)$/i, '');

        return {
          symbol: q.symbol,
          ticker: cleanTicker,
          exchange,
          name: q.shortname || q.longname || cleanTicker,
          sector: q.sector || q.industry || (q.quoteType === 'INDEX' ? 'Index' : '')
        };
      });

    return results.slice(0, limit);
  }

  /**
   * Fetch historical or intraday price points for charts
   */
  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D', interval = '5m') {
    const formattedSymbol = this.formatSymbol(symbol, exchange);

    // Map range to Yahoo Finance parameters
    let rangeParam = '1d';
    let intervalParam = '5m';

    switch (range) {
      case '1D':
        rangeParam = '1d';
        intervalParam = '5m';
        break;
      case '1W':
        rangeParam = '5d';
        intervalParam = '15m';
        break;
      case '1M':
        rangeParam = '1mo';
        intervalParam = '1d';
        break;
      case '1Y':
        rangeParam = '1y';
        intervalParam = '1wk';
        break;
      case 'ALL':
        rangeParam = 'max';
        intervalParam = '1mo';
        break;
      default:
        rangeParam = '1d';
        intervalParam = '5m';
    }

    const url = `${this.baseUrl}/v8/finance/chart/${encodeURIComponent(formattedSymbol)}?interval=${intervalParam}&range=${rangeParam}&includePrePost=false`;

    const headers = {
      'Accept': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    };

    try {
      const response = await fetch(url, { headers });
      if (!response.ok) {
        throw new Error(`Chart fetch failed (HTTP ${response.status})`);
      }

      const data = await response.json();
      const result = data?.chart?.result?.[0];
      if (!result) return [];

      const timestamps = result.timestamp || [];
      const quote = result.indicators?.quote?.[0] || {};
      const closes = quote.close || [];
      const opens = quote.open || [];
      const highs = quote.high || [];
      const lows = quote.low || [];
      const volumes = quote.volume || [];

      const points = [];
      for (let i = 0; i < timestamps.length; i++) {
        const price = closes[i] ?? opens[i];
        if (price !== null && price !== undefined && !isNaN(price)) {
          points.push({
            timestamp: timestamps[i] * 1000,
            price: Number(price.toFixed(2)),
            open: opens[i] ? Number(opens[i].toFixed(2)) : undefined,
            high: highs[i] ? Number(highs[i].toFixed(2)) : undefined,
            low: lows[i] ? Number(lows[i].toFixed(2)) : undefined,
            volume: volumes[i] || 0
          });
        }
      }

      return points;
    } catch (err) {
      console.warn(`Failed to fetch chart data for ${symbol}:`, err.message);
      return [];
    }
  }
}
