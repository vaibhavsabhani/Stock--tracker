import test from 'node:test';
import assert from 'node:assert';
import {
  getIndianMarketStatus,
  getISTComponents,
  parseNseHolidayDate,
  syncMarketHolidays
} from '../src/services/market-hours.js';
import { MARKET_STATUS } from '../src/utils/constants.js';

test('Market Hours - Extract IST Components correctly', () => {
  // UTC: 2026-09-24T05:45:00.000Z -> IST is 11:15 AM on Thursday (2026-09-24)
  const refDate = new Date('2026-09-24T05:45:00.000Z');
  const ist = getISTComponents(refDate);

  assert.strictEqual(ist.year, 2026);
  assert.strictEqual(ist.month, 9);
  assert.strictEqual(ist.day, 24);
  assert.strictEqual(ist.dayOfWeek, 4); // Thursday
  assert.strictEqual(ist.hours, 11);
  assert.strictEqual(ist.minutes, 15);
  assert.strictEqual(ist.isoDateString, '2026-09-24');
});

test('Market Hours - Regular Market Open (Wednesday 11:30 AM IST)', () => {
  // 2026-09-23 is Wednesday (not holiday). 06:00 UTC = 11:30 AM IST
  const refDate = new Date('2026-09-23T06:00:00.000Z');
  const status = getIndianMarketStatus(refDate);

  assert.strictEqual(status.status, MARKET_STATUS.OPEN);
  assert.strictEqual(status.isOpen, true);
  assert.strictEqual(status.statusText, 'Market Open');
  assert.strictEqual(status.pillClass, 'status-open');
});

test('Market Hours - Pre-Market Session (Wednesday 09:05 AM IST)', () => {
  // 03:35 UTC = 09:05 AM IST
  const refDate = new Date('2026-09-23T03:35:00.000Z');
  const status = getIndianMarketStatus(refDate);

  assert.strictEqual(status.status, MARKET_STATUS.PRE_MARKET);
  assert.strictEqual(status.isOpen, false);
  assert.strictEqual(status.isPreMarket, true);
  assert.strictEqual(status.statusText, 'Pre-Market Open');
  assert.strictEqual(status.pillClass, 'status-pre-market');
});

test('Market Hours - Post-Market Session (Wednesday 15:45 IST)', () => {
  // 10:15 UTC = 15:45 IST
  const refDate = new Date('2026-09-23T10:15:00.000Z');
  const status = getIndianMarketStatus(refDate);

  assert.strictEqual(status.status, MARKET_STATUS.POST_MARKET);
  assert.strictEqual(status.isOpen, false);
  assert.strictEqual(status.isPostMarket, true);
  assert.strictEqual(status.statusText, 'Post-Market Session');
});

test('Market Hours - Market Closed Evening (Wednesday 17:00 IST)', () => {
  // 11:30 UTC = 17:00 IST
  const refDate = new Date('2026-09-23T11:30:00.000Z');
  const status = getIndianMarketStatus(refDate);

  assert.strictEqual(status.status, MARKET_STATUS.CLOSED);
  assert.strictEqual(status.isOpen, false);
  assert.strictEqual(status.statusText, 'Market Closed');
});

test('Market Hours - Weekend Closed (Saturday 11:00 AM IST)', () => {
  // 2026-09-26 is Saturday. 05:30 UTC = 11:00 AM IST
  const refDate = new Date('2026-09-26T05:30:00.000Z');
  const status = getIndianMarketStatus(refDate);

  assert.strictEqual(status.status, MARKET_STATUS.WEEKEND);
  assert.strictEqual(status.isOpen, false);
  assert.strictEqual(status.statusText, 'Market Closed');
  assert.ok(status.details.includes('Weekend'));
});

test('Market Hours - Trading Holiday (Independence Day 2025-08-15)', () => {
  // 2025-08-15 (Friday, 11:00 AM IST) -> Holiday
  const refDate = new Date('2025-08-15T05:30:00.000Z');
  const status = getIndianMarketStatus(refDate);

  assert.strictEqual(status.status, MARKET_STATUS.HOLIDAY);
  assert.strictEqual(status.isOpen, false);
  assert.strictEqual(status.statusText, 'Market Closed (Holiday)');
  assert.strictEqual(status.pillClass, 'status-holiday');
});

test('Market Hours - Parses NSE holiday dates and syncs dynamic holiday calendar', async () => {
  assert.strictEqual(parseNseHolidayDate('15-Jan-2026'), '2026-01-15');
  assert.strictEqual(parseNseHolidayDate('2-Oct-2027'), '2027-10-02');
  assert.strictEqual(parseNseHolidayDate('invalid'), null);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      CM: [
        { tradingDate: '19-Feb-2027', weekDay: 'Friday', description: 'Chhatrapati Shivaji Maharaj Jayanti' }
      ]
    })
  });

  try {
    await syncMarketHolidays();
    const status = getIndianMarketStatus(new Date('2027-02-19T06:00:00.000Z'));
    assert.strictEqual(status.status, MARKET_STATUS.HOLIDAY);
    assert.ok(status.details.includes('Chhatrapati Shivaji Maharaj Jayanti'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
