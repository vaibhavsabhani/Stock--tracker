/**
 * Custom Endpoint Provider
 * Allows users or developers to connect their own internal market proxy or microservice.
 */

import { MarketDataProvider } from './base-provider.js';
import { PROVIDERS } from '../../utils/constants.js';

export class CustomEndpointProvider extends MarketDataProvider {
  constructor(config = {}) {
    super(config);
    this.customEndpoint = config?.customEndpoint || '';
    this.apiKey = config?.apiKey || '';
  }

  getId() {
    return PROVIDERS.CUSTOM;
  }

  getName() {
    return 'Custom API Endpoint';
  }

  isConfigured() {
    return Boolean(this.customEndpoint && this.customEndpoint.trim().startsWith('http'));
  }

  async getQuote(symbol, exchange = 'NSE') {
    if (!this.isConfigured()) {
      throw new Error('Custom API endpoint is not configured. Please specify a valid URL in Settings.');
    }

    const url = new URL(this.customEndpoint);
    url.searchParams.set('symbol', symbol);
    url.searchParams.set('exchange', exchange);

    const headers = { 'Accept': 'application/json' };
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
      headers['x-api-key'] = this.apiKey;
    }

    const response = await fetch(url.toString(), { headers });
    if (!response.ok) {
      throw new Error(`Custom API returned error (HTTP ${response.status})`);
    }

    const data = await response.json();
    return {
      symbol: data.symbol || symbol,
      ticker: data.ticker || symbol.replace(/\.(NS|BO)$/i, ''),
      exchange: data.exchange || exchange,
      companyName: data.companyName || data.name || symbol,
      currency: data.currency || 'INR',
      price: Number(data.price || data.lastTradedPrice || 0),
      change: Number(data.change || 0),
      changePercent: Number(data.changePercent || 0),
      open: Number(data.open || 0),
      high: Number(data.high || 0),
      low: Number(data.low || 0),
      previousClose: Number(data.previousClose || 0),
      volume: Number(data.volume || 0),
      isDelayed: Boolean(data.isDelayed),
      delayMinutes: data.delayMinutes || 0,
      provider: this.getName(),
      timestamp: data.timestamp || new Date().toISOString()
    };
  }

  async searchStocks(query, limit = 10) {
    if (!this.isConfigured()) return [];
    try {
      const url = new URL(this.customEndpoint);
      url.searchParams.set('search', query);
      url.searchParams.set('limit', String(limit));

      const headers = { 'Accept': 'application/json' };
      if (this.apiKey) headers['x-api-key'] = this.apiKey;

      const res = await fetch(url.toString(), { headers });
      if (!res.ok) return [];
      const json = await res.json();
      return Array.isArray(json) ? json : (json.results || []);
    } catch {
      return [];
    }
  }

  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D') {
    if (!this.isConfigured()) return [];
    try {
      const url = new URL(this.customEndpoint);
      url.searchParams.set('history', symbol);
      url.searchParams.set('range', range);

      const headers = { 'Accept': 'application/json' };
      if (this.apiKey) headers['x-api-key'] = this.apiKey;

      const res = await fetch(url.toString(), { headers });
      if (!res.ok) return [];
      const json = await res.json();
      return Array.isArray(json) ? json : (json.data || []);
    } catch {
      return [];
    }
  }
}
