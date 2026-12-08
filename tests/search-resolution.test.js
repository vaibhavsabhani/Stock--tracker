import test from 'node:test';
import assert from 'node:assert';
import { cleanSearchQuery } from '../src/utils/search-query.js';
import { buildSearchCandidates } from '../src/services/market-data/yahoo-provider.js';

test('Search Resolution - Cleans markdown links, citations & emojis from queries', () => {
  const rawQuery = '[National Stock Exchange of India](https://www.nseindia.com/). [[1](https://groww.in/p/national-stock-exchange), [2](https://www.smctradeonline.com/blog/share-market/what-is-nse)]\n📊';
  assert.strictEqual(cleanSearchQuery(rawQuery), 'National Stock Exchange of India');
  assert.strictEqual(cleanSearchQuery('  Reliance   Industries '), 'Reliance Industries');
});

test('Search Resolution - Handles empty/null queries safely', () => {
  assert.strictEqual(cleanSearchQuery(''), '');
  assert.strictEqual(cleanSearchQuery(null), '');
  assert.strictEqual(cleanSearchQuery(undefined), '');
});

test('Search Resolution - Builds Yahoo fallback queries for typos & filler words', () => {
  assert.deepStrictEqual(buildSearchCandidates('jio plateform share'), ['jio plateform share', 'jio plateform', 'jio plat']);
  assert.deepStrictEqual(buildSearchCandidates('TCS'), ['TCS']);
});
