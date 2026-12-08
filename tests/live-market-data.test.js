import test from 'node:test';
import assert from 'node:assert';
import { marketService } from '../src/services/market-service.js';

test('Live Market Data Integration - Reliance Industries (RELIANCE.NS)', async () => {
  const quote = await marketService.getQuote('RELIANCE.NS', 'NSE', true);

  assert.ok(quote.price > 0, 'Price must be positive real number');
  assert.strictEqual(quote.currency, 'INR');
  assert.strictEqual(quote.exchange, 'NSE');
  assert.ok(quote.companyName.toLowerCase().includes('reliance'));
  assert.ok(quote.formattedPrice.startsWith('₹'));
  assert.ok(quote.formattedPreviousClose.startsWith('₹'));
  assert.ok(quote.lastUpdatedFormatted.includes('IST'));
});

test('Live Market Data Integration - Tata Consultancy Services (TCS.NS)', async () => {
  const quote = await marketService.getQuote('TCS.NS', 'NSE', true);

  assert.ok(quote.price > 0);
  assert.strictEqual(quote.currency, 'INR');
  assert.ok(quote.companyName.toLowerCase().includes('tata consultancy') || quote.companyName.toLowerCase().includes('tcs'));
  assert.ok(quote.formattedPrice.startsWith('₹'));
});

test('Live Market Data Integration - Infosys (INFY.NS)', async () => {
  const quote = await marketService.getQuote('INFY.NS', 'NSE', true);

  assert.ok(quote.price > 0);
  assert.strictEqual(quote.currency, 'INR');
  assert.ok(quote.companyName.toLowerCase().includes('infosys') || quote.companyName.toLowerCase().includes('infy'));
});

test('Live Market Data Integration - HDFC Bank (HDFCBANK.NS)', async () => {
  const quote = await marketService.getQuote('HDFCBANK.NS', 'NSE', true);

  assert.ok(quote.price > 0);
  assert.strictEqual(quote.currency, 'INR');
  assert.ok(quote.companyName.toLowerCase().includes('hdfc bank') || quote.companyName.toLowerCase().includes('hdfcbank'));
});

test('Live Market Data Integration - Intraday historical chart points', async () => {
  const points = await marketService.getHistoricalPrices('RELIANCE.NS', 'NSE', '1D', true);

  assert.ok(Array.isArray(points));
  assert.ok(points.length > 0, 'Should return intraday points');
  assert.ok(points[0].timestamp > 0);
  assert.ok(points[0].price > 0);
});
