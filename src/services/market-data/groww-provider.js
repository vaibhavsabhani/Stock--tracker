/**
 * Groww Trade API Market Data Provider
 * Fetches live Indian equity quotes using a Groww access token.
 */

import { MarketDataProvider } from "./base-provider.js";
import { PROVIDERS } from "../../utils/constants.js";

export class GrowwProvider extends MarketDataProvider {
  constructor(config = {}) {
    super(config);
    this.baseUrl = "https://api.groww.in/v1";
  }

  getId() {
    return PROVIDERS.GROWW;
  }

  getName() {
    return "Groww API";
  }

  isConfigured() {
    return Boolean(this.config?.apiKey && this.config.apiKey.trim().length > 0);
  }

  formatSymbol(symbol) {
    return (symbol || "")
      .trim()
      .toUpperCase()
      .replace(/\.(NS|BO)$/i, "");
  }

  async getQuote(symbol, exchange = "NSE") {
    if (!this.isConfigured()) {
      throw new Error(
        "Groww API access token is not configured. Please enter it in Settings.",
      );
    }

    const cleanSymbol = this.formatSymbol(symbol);
    const cleanExchange = exchange.toUpperCase() === "BSE" ? "BSE" : "NSE";
    const url = new URL(`${this.baseUrl}/live-data/quote`);
    url.searchParams.set("exchange", cleanExchange);
    url.searchParams.set("segment", "CASH");
    url.searchParams.set("trading_symbol", cleanSymbol);

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${this.config.apiKey.trim()}`,
        "X-API-VERSION": "1.0",
      },
    });

    if (!response.ok) {
      throw new Error(`Groww API error (HTTP ${response.status})`);
    }

    const data = await response.json();
    const quote = data?.payload || data?.data || data;
    if (
      !quote ||
      data?.status === "FAILURE" ||
      data?.status === "ERROR" ||
      quote.ltp === undefined
    ) {
      throw new Error(data?.message || `Stock "${symbol}" not found on Groww`);
    }

    const price = this.toNumber(quote.ltp);
    const previousClose = this.toNumber(quote.close, price);
    const change = this.toNumber(quote.change, price - previousClose);
    const changePercent = this.toNumber(
      quote.change_percent,
      previousClose ? (change / previousClose) * 100 : 0,
    );

    return {
      symbol: `${cleanSymbol}.${cleanExchange === "BSE" ? "BO" : "NS"}`,
      ticker: cleanSymbol,
      exchange: cleanExchange,
      companyName: quote.company_name || quote.name || cleanSymbol,
      currency: "INR",
      price,
      change,
      changePercent,
      open: this.toNumber(quote.open, price),
      high: this.toNumber(quote.high, price),
      low: this.toNumber(quote.low, price),
      previousClose,
      volume: this.toNumber(quote.volume),
      fiftyTwoWeekHigh: this.toNumber(quote.year_high),
      fiftyTwoWeekLow: this.toNumber(quote.year_low),
      isDelayed: false,
      delayMinutes: 0,
      provider: this.getName(),
      timestamp: new Date().toISOString(),
    };
  }

  async searchStocks() {
    return [];
  }

  async getHistoricalPrices() {
    return [];
  }

  toNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }
}
