/**
 * Twelve Data Market Data Provider
 * Supports Indian Equities on NSE and BSE
 */

import { MarketDataProvider } from './base-provider.js';
import { PROVIDERS } from '../../utils/constants.js';

export class TwelveDataProvider extends MarketDataProvider {
  constructor(config = {}) {
    super(config);
    this.baseUrl = 'https://api.twelvedata.com';
  }

  getId() {
    return PROVIDERS.TWELVE_DATA;
  }

  getName() {
    return 'Twelve Data (NSE / BSE)';
  }

  isConfigured() {
    return Boolean(this.config?.apiKey && this.config.apiKey.trim().length > 0);
  }

  formatSymbol(symbol, exchange = 'NSE') {
    const clean = (symbol || '').trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
    const exch = exchange.toUpperCase() === 'BSE' ? 'BSE' : 'NSE';
    return `${clean}:${exch}`;
  }

  async getQuote(symbol, exchange = 'NSE') {
    if (!this.isConfigured()) {
      throw new Error('Twelve Data API key is not configured. Please enter your API key in Settings.');
    }

    const twelveSymbol = this.formatSymbol(symbol, exchange);
    const url = `${this.baseUrl}/quote?symbol=${encodeURIComponent(twelveSymbol)}&apikey=${encodeURIComponent(this.config.apiKey)}`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Twelve Data API error (HTTP ${response.status})`);
    }

    const data = await response.json();
    if (data.code || data.status === 'error') {
      throw new Error(data.message || 'Unable to fetch Twelve Data quote');
    }

    const price = parseFloat(data.close) || 0;
    const change = parseFloat(data.change) || 0;
    const changePercent = parseFloat(data.percent_change) || 0;
    const open = parseFloat(data.open) || price;
    const high = parseFloat(data.high) || price;
    const low = parseFloat(data.low) || price;
    const prevClose = parseFloat(data.previous_close) || price;
    const volume = parseInt(data.volume, 10) || 0;
    const cleanTicker = data.symbol || symbol;

    return {
      symbol: `${cleanTicker}.${exchange === 'BSE' ? 'BO' : 'NS'}`,
      ticker: cleanTicker,
      exchange: data.exchange || exchange,
      companyName: data.name || cleanTicker,
      currency: data.currency || 'INR',
      price,
      change,
      changePercent,
      open,
      high,
      low,
      previousClose: prevClose,
      volume,
      fiftyTwoWeekHigh: parseFloat(data.fifty_two_week?.high),
      fiftyTwoWeekLow: parseFloat(data.fifty_two_week?.low),
      isDelayed: data.is_market_open ? false : true,
      delayMinutes: 0,
      provider: this.getName(),
      timestamp: data.datetime ? new Date(data.datetime).toISOString() : new Date().toISOString()
    };
  }

  async searchStocks(query, limit = 10) {
    if (!this.isConfigured()) return [];
    const url = `${this.baseUrl}/symbol_search?symbol=${encodeURIComponent(query)}&country=India&apikey=${encodeURIComponent(this.config.apiKey)}`;

    try {
      const response = await fetch(url);
      const data = await response.json();
      const list = data.data || [];

      return list.map(item => {
        const isBse = item.exchange === 'BSE';
        return {
          symbol: `${item.symbol}.${isBse ? 'BO' : 'NS'}`,
          ticker: item.symbol,
          exchange: isBse ? 'BSE' : 'NSE',
          name: item.instrument_name || item.symbol,
          sector: item.type || ''
        };
      }).slice(0, limit);
    } catch {
      return [];
    }
  }

  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D') {
    if (!this.isConfigured()) return [];
    const twelveSymbol = this.formatSymbol(symbol, exchange);
    const interval = range === '1D' ? '5min' : range === '1W' ? '15min' : range === 'ALL' ? '1month' : '1day';
    const outputsize = range === '1D' ? 78 : range === 'ALL' ? 5000 : 100;
    const url = `${this.baseUrl}/time_series?symbol=${encodeURIComponent(twelveSymbol)}&interval=${interval}&outputsize=${outputsize}&apikey=${encodeURIComponent(this.config.apiKey)}`;

    try {
      const response = await fetch(url);
      const data = await response.json();
      const values = data.values || [];

      const points = values.map(v => ({
        timestamp: new Date(v.datetime).getTime(),
        price: parseFloat(v.close),
        open: parseFloat(v.open),
        high: parseFloat(v.high),
        low: parseFloat(v.low),
        volume: parseInt(v.volume, 10) || 0
      }));

      points.sort((a, b) => a.timestamp - b.timestamp);
      return points;
    } catch {
      return [];
    }
  }
}
