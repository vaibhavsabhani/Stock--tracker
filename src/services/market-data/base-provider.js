/**
 * Market Data Provider Base Interface
 * Defines the contract that all market data providers must implement.
 */

export class MarketDataProvider {
  /**
   * @param {object} [config] Provider configuration (API key, base URL, etc.)
   */
  constructor(config = {}) {
    this.config = config;
  }

  /**
   * Provider identifier
   * @returns {string}
   */
  getId() {
    throw new Error('getId() must be implemented by subclass');
  }

  /**
   * Provider display name
   * @returns {string}
   */
  getName() {
    throw new Error('getName() must be implemented by subclass');
  }

  /**
   * Check if provider has required configuration (e.g. API key)
   * @returns {boolean}
   */
  isConfigured() {
    return true;
  }

  /**
   * Fetch current/latest quote for an Indian stock
   *
   * @param {string} symbol Symbol/Ticker (e.g., 'RELIANCE.NS' or 'RELIANCE')
   * @param {'NSE'|'BSE'} [exchange='NSE']
   * @returns {Promise<NormalizedQuote>}
   */
  async getQuote(symbol, exchange = 'NSE') {
    throw new Error('getQuote() must be implemented by subclass');
  }

  /**
   * Search Indian stocks by company name, ticker or code
   *
   * @param {string} query Search query (e.g. 'Reliance', 'TCS', '500325')
   * @param {number} [limit=10]
   * @returns {Promise<Array<NormalizedSearchResult>>}
   */
  async searchStocks(query, limit = 10) {
    throw new Error('searchStocks() must be implemented by subclass');
  }

  /**
   * Fetch historical or intraday price points for charts
   *
   * @param {string} symbol
   * @param {'NSE'|'BSE'} [exchange='NSE']
   * @param {'1D'|'1W'|'1M'|'1Y'|'ALL'} [range='1D']
   * @param {string} [interval='5m']
   * @returns {Promise<Array<{ timestamp: number, price: number, volume?: number }>>}
   */
  async getHistoricalPrices(symbol, exchange = 'NSE', range = '1D', interval = '5m') {
    throw new Error('getHistoricalPrices() must be implemented by subclass');
  }

  /**
   * Check market status if provider has direct endpoint (optional fallback to local engine)
   *
   * @returns {Promise<object|null>}
   */
  async getMarketStatus() {
    return null;
  }
}
