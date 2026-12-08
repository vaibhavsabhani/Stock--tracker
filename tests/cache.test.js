import test from 'node:test';
import assert from 'node:assert';
import { cache } from '../src/services/cache.js';

test('Cache - get/set and expiration', async () => {
  cache.clear();

  // Set with 100ms TTL
  cache.set('test_key', { price: 1420.5 }, 100);
  assert.deepStrictEqual(cache.get('test_key'), { price: 1420.5 });

  // Wait 150ms for expiration
  await new Promise(r => setTimeout(r, 150));
  assert.strictEqual(cache.get('test_key'), null);
});

test('Cache - Request Coalescing (in-flight deduplication)', async () => {
  cache.clear();

  let fetchCount = 0;
  const mockFetch = async () => {
    fetchCount++;
    await new Promise(r => setTimeout(r, 50));
    return { symbol: 'RELIANCE.NS', price: 1420.5 };
  };

  // Run 3 concurrent requests simultaneously for the same key
  const [res1, res2, res3] = await Promise.all([
    cache.getOrFetch('rel_key', 5000, mockFetch),
    cache.getOrFetch('rel_key', 5000, mockFetch),
    cache.getOrFetch('rel_key', 5000, mockFetch)
  ]);

  assert.strictEqual(fetchCount, 1, 'Fetch function should only be invoked once for coalesced concurrent calls');
  assert.strictEqual(res1.price, 1420.5);
  assert.strictEqual(res2.price, 1420.5);
  assert.strictEqual(res3.price, 1420.5);
});
