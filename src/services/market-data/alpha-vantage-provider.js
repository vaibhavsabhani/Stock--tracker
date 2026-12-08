/**
 * Alpha Vantage Market Data Provider
 * Supports Indian Equities (e.g. RELIANCE.BSE, INFY.BSE) with API key
 */

import { MarketDataProvider } from './base-provider.js';
import { PROVIDERS } from '../../utils/constants.js';

export class AlphaVantageProvider extends MarketDataProvider {
  constructor(config = {}) {
    super(config);
    this.baseUrl = 'https://www.alphavantage.co/query';
  }

  getId() {
    return PROVIDERS.ALPHA_VANTAGE;
  }

  getName() {
    return 'Alpha Vantage';
  }

  isConfigured() {
    return Boolean(this.config?.apiKey && this.config.apiKey.trim().length > 0);
  }

  formatSymbol(symbol, exchange = 'NSE') {
    let clean = (symbol || '').trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
    const exchSuffix = exchange === 'BSE' ? 'BSE' : 'BSE'; // Alpha Vantage uses BSE for Indian equities
    return `${clean}.${exchSuffix}`;
  }

  async getQuote(symbol, exchange = 'NSE') {
    if (!this.isConfigured()) {
      throw new Error('Alpha Vantage API key is not configured. Please enter your API key in Settings.');
    }

    const formattedSymbol = this.formatSymbol(symbol, exchange);
    const url = `${this.baseUrl}?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(formattedSymbol)}&apikey=${encodeURIComponent(this.config.apiKey)}`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Alpha Vantage API request failed (HTTP ${response.status})`);
    }

    const data = await response.json();

    if (data['Note'] || data['Information']) {
      throw new Error('Alpha Vantage API call frequency limit reached. Please try again later.');
    }

    const gq = data['Global Quote'];
    if (!gq || Object.keys(gq).length === 0) {
      throw new Error(`Stock "${symbol}" not found on Alpha Vantage`);
    }

    const price = parseFloat(gq['05. price']) || 0;
    const change = parseFloat(gq['09. change']) || 0;
    const changePercent = parseFloat((gq['10. change percent'] || '0').replace('%', '')) || 0;
    const open = parseFloat(gq['02. open']) || price;
    const high = parseFloat(gq['03. high']) || price;
    const low = parseFloat(gq['04. low']) || price;
    const prevClose = parseFloat(gq['08. previous close']) || price;
    const volume = parseInt(gq['06. volume'], 10) || 0;
    const cleanTicker = (gq['01. symbol'] || formattedSymbol).replace(/\.(BSE|NSE)$/i, '');

    return {
      symbol: `${cleanTicker}.${exchange === 'BSE' ? 'BO' : 'NS'}`,
      ticker: cleanTicker,
      exchange,
      companyName: cleanTicker,
      currency: 'INR',
      price,
      change,
      changePercent,
      open,
      high,
      low,
      previousClose: prevClose,
      volume,
      isDelayed: true,
      delayMinutes: 15,
      provider: this.getName(),
      timestamp: new Date().toISOString()
    };
  }

  async searchStocks(query, limit = 10) {
    if (!this.isConfigured()) return [];
    const url = `${this.baseUrl}?function=SYMBOL_SEARCH&keywords=${encodeURIComponent(query)}&apikey=${encodeURIComponent(this.config.apiKey)}`;

    try {
      const response = await fetch(url);
      const data = await response.json();
      const matches = data.bestMatches || [];

      return matches
        .filter(m => (m['4. region'] || '').toLowerCase().includes('india'))
        .map(m => {
          const sym = m['1. symbol'];
          const isBse = sym.endsWith('.BSE') || m['3. type'] === 'Equity';
          const clean = sym.replace(/\.(BSE|NSE)$/i, '');
          return {
            symbol: `${clean}.${isBse ? 'BO' : 'NS'}`,
            ticker: clean,
            exchange: isBse ? 'BSE' : 'NSE',
            name: m['2. name'] || clean,
            sector: ''
          };
        })
        .slice(0, limit);
    } catch {
      return [];
    }
  }

  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D') {
    if (!this.isConfigured()) return [];
    const formattedSymbol = this.formatSymbol(symbol, exchange);
    const fn = range === '1D' ? 'TIME_SERIES_INTRADAY&interval=5min' : range === 'ALL' ? 'TIME_SERIES_MONTHLY' : 'TIME_SERIES_DAILY';
    const url = `${this.baseUrl}?function=${fn}&symbol=${encodeURIComponent(formattedSymbol)}&apikey=${encodeURIComponent(this.config.apiKey)}`;

    try {
      const response = await fetch(url);
      const data = await response.json();
      const timeSeriesKey = Object.keys(data).find(k => k.includes('Time Series'));
      if (!timeSeriesKey) return [];

      const series = data[timeSeriesKey];
      const points = [];

      for (const [timeStr, values] of Object.entries(series)) {
        points.push({
          timestamp: new Date(timeStr).getTime(),
          price: parseFloat(values['4. close']),
          open: parseFloat(values['1. open']),
          high: parseFloat(values['2. high']),
          low: parseFloat(values['3. low']),
          volume: parseInt(values['5. volume'], 10) || 0
        });
      }

      points.sort((a, b) => a.timestamp - b.timestamp);
      return points;
    } catch {
      return [];
    }
  }
}
