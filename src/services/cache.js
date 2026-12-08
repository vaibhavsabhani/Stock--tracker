/**
 * Cache Management Service
 * Provides in-memory caching with TTL and in-flight request deduplication
 */

class MemoryCache {
  constructor() {
    this.cache = new Map();
    this.inFlight = new Map();
  }

  /**
   * Get cached item if not expired
   * @param {string} key
   * @returns {any|null}
   */
  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }

    return entry.value;
  }

  /**
   * Set item with TTL in milliseconds
   * @param {string} key
   * @param {any} value
   * @param {number} ttlMs
   */
  set(key, value, ttlMs) {
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
      cachedAt: Date.now()
    });
  }

  /**
   * Delete item
   * @param {string} key
   */
  delete(key) {
    this.cache.delete(key);
  }

  /**
   * Clear all cache
   */
  clear() {
    this.cache.clear();
    this.inFlight.clear();
  }

  /**
   * Coalesce concurrent calls for the same key to prevent duplicate fetch calls
   * @param {string} key
   * @param {number} ttlMs
   * @param {() => Promise<any>} fetchFn
   * @returns {Promise<any>}
   */
  async getOrFetch(key, ttlMs, fetchFn) {
    // 1. Check existing cache
    const cached = this.get(key);
    if (cached !== null) {
      return cached;
    }

    // 2. Check if a request for this key is already in flight
    if (this.inFlight.has(key)) {
      return await this.inFlight.get(key);
    }

    // 3. Initiate request and register in flight
    const promise = (async () => {
      try {
        const result = await fetchFn();
        if (result !== undefined && result !== null) {
          this.set(key, result, ttlMs);
        }
        return result;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return await promise;
  }
}

export const cache = new MemoryCache();
