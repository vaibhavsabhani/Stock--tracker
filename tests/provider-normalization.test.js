import test from 'node:test';
import assert from 'node:assert';
import { YahooFinanceProvider } from '../src/services/market-data/yahoo-provider.js';
import { marketService } from '../src/services/market-service.js';

test('Yahoo Provider - Symbol formatting', () => {
  const provider = new YahooFinanceProvider();

  // NSE symbols
  assert.strictEqual(provider.formatSymbol('RELIANCE', 'NSE'), 'RELIANCE.NS');
  assert.strictEqual(provider.formatSymbol('RELIANCE.NS', 'NSE'), 'RELIANCE.NS');
  assert.strictEqual(provider.formatSymbol('TCS', 'NSE'), 'TCS.NS');

  // BSE symbols & security codes
  assert.strictEqual(provider.formatSymbol('500325', 'BSE'), '500325.BO');
  assert.strictEqual(provider.formatSymbol('RELIANCE', 'BSE'), 'RELIANCE.BO');
  assert.strictEqual(provider.formatSymbol('RELIANCE.BO', 'BSE'), 'RELIANCE.BO');
});

test('Market Service - Normalizes raw quote for UI presentation', () => {
  const rawQuote = {
    symbol: 'RELIANCE.NS',
    ticker: 'RELIANCE',
    exchange: 'NSE',
    companyName: 'Reliance Industries Ltd',
    currency: 'INR',
    price: 1420.50,
    change: 12.30,
    changePercent: 0.87,
    open: 1405.00,
    high: 1435.00,
    low: 1398.20,
    previousClose: 1408.20,
    volume: 12345678,
    fiftyTwoWeekHigh: 1600.00,
    fiftyTwoWeekLow: 1200.00,
    isDelayed: true,
    delayMinutes: 15,
    timestamp: '2026-09-24T05:12:31.000Z'
  };

  const normalized = marketService.normalizeQuoteForUI(rawQuote);

  assert.strictEqual(normalized.formattedPrice, '₹1,420.50');
  assert.strictEqual(normalized.formattedOpen, '₹1,405.00');
  assert.strictEqual(normalized.formattedHigh, '₹1,435.00');
  assert.strictEqual(normalized.formattedLow, '₹1,398.20');
  assert.strictEqual(normalized.formattedPreviousClose, '₹1,408.20');
  assert.strictEqual(normalized.formattedVolume, '1,23,45,678');
  assert.strictEqual(normalized.compactVolume, '1.23 Cr');
  assert.strictEqual(normalized.formatted52WHigh, '₹1,600.00');
  assert.strictEqual(normalized.formatted52WLow, '₹1,200.00');

  assert.strictEqual(normalized.priceChange.direction, 'up');
  assert.strictEqual(normalized.priceChange.sign, '+');
  assert.strictEqual(normalized.priceChange.changeText, '+₹12.30');
  assert.strictEqual(normalized.priceChange.percentText, '+0.87%');
  assert.ok(normalized.marketStatus);
  assert.ok(normalized.marketStatusText);
});

test('Market Service - Formats index quotes as points without rupee symbol', () => {
  const indexRaw = {
    symbol: '^NSEI',
    ticker: 'NIFTY',
    exchange: 'NSE',
    companyName: 'NIFTY 50',
    currency: 'INR',
    price: 25596.9,
    change: -296.35,
    changePercent: -1.14,
    open: 25800.7,
    high: 25813.85,
    low: 25536.8,
    previousClose: 25893.25,
    volume: 0,
    isIndex: true,
    isDelayed: false,
    timestamp: '2026-12-02T09:00:00.000Z'
  };

  const normalized = marketService.normalizeQuoteForUI(indexRaw);
  assert.strictEqual(normalized.isIndex, true);
  assert.strictEqual(normalized.formattedPrice, '25,596.90');
  assert.strictEqual(normalized.priceChange.changeText, '-296.35');
  assert.strictEqual(normalized.priceChange.percentText, '-1.14%');
});
