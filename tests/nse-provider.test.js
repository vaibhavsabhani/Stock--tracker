import test from "node:test";
import assert from "node:assert";
import {
  NseIndiaProvider,
  parseNseTimestamp,
} from "../src/services/market-data/nse-provider.js";

const NSE_PAYLOAD = {
  info: { symbol: "JPL", companyName: "Jio Platforms Limited" },
  metadata: { symbol: "JPL", lastUpdateTime: "03-Nov-2026 15:30:00" },
  priceInfo: {
    lastPrice: 1437.4,
    change: 16.7,
    pChange: 1.1758,
    previousClose: 1420.7,
    open: 1431.4,
    intraDayHighLow: { min: 1405, max: 1442 },
    weekHighLow: { min: 1357, max: 1489.7 },
  },
  securityWiseDP: {
    quantityTraded: 10300000,
  },
};

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

async function withFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("NSE Provider - Parses NSE IST timestamps", () => {
  assert.strictEqual(
    parseNseTimestamp("03-Nov-2026 15:30:00"),
    "2026-11-03T10:00:00.000Z",
  );
  assert.strictEqual(parseNseTimestamp("garbage"), null);
  assert.strictEqual(parseNseTimestamp(undefined), null);
});

test("NSE Provider - Only plain NSE equities are served live", () => {
  const provider = new NseIndiaProvider();
  assert.strictEqual(provider.isNseEquity("RELIANCE.NS", "NSE"), true);
  assert.strictEqual(provider.isNseEquity("M&M", "NSE"), true);
  assert.strictEqual(provider.isNseEquity("RELIANCE.BO", "BSE"), false);
  assert.strictEqual(provider.isNseEquity("500325", "BSE"), false);
  assert.strictEqual(provider.isNseEquity("^NSEI", "NSE"), false);
});

test("NSE Provider - Returns a strict live quote without calling Yahoo", async () => {
  const urls = [];
  await withFetch(
    async (url) => {
      urls.push(String(url));
      return jsonResponse(200, NSE_PAYLOAD);
    },
    async () => {
      const quote = await new NseIndiaProvider().getQuote("JPL.NS", "NSE");

      assert.ok(urls.every((u) => u.includes("nseindia.com")));
      assert.ok(urls.some((u) => u.endsWith("/api/quote-equity?symbol=JPL")));
      assert.strictEqual(quote.symbol, "JPL.NS");
      assert.strictEqual(quote.price, 1437.4);
      assert.strictEqual(quote.changePercent, 1.18);
      assert.strictEqual(quote.high, 1442);
      assert.strictEqual(quote.low, 1405);
      assert.strictEqual(quote.fiftyTwoWeekHigh, 1489.7);
      assert.strictEqual(quote.volume, 10300000);
      assert.strictEqual(quote.isDelayed, false);
      assert.strictEqual(quote.delayMinutes, 0);
      assert.strictEqual(quote.timestamp, "2026-11-03T10:00:00.000Z");
    },
  );
});

test("NSE Provider - Opens a session and retries when NSE rejects the request", async () => {
  let quoteCalls = 0;
  let homepageCalls = 0;
  await withFetch(
    async (url) => {
      const u = String(url);
      if (u === "https://www.nseindia.com/") {
        homepageCalls++;
        return jsonResponse(200, {});
      }
      if (u.includes("nseindia.com")) {
        quoteCalls++;
        return quoteCalls === 1
          ? jsonResponse(401, {})
          : jsonResponse(200, NSE_PAYLOAD);
      }
      throw new Error(`Unexpected fallback call to ${u}`);
    },
    async () => {
      const quote = await new NseIndiaProvider().getQuote("JPL", "NSE");
      assert.strictEqual(homepageCalls, 1);
      assert.strictEqual(quoteCalls, 2);
      assert.strictEqual(quote.isDelayed, false);
    },
  );
});

test("NSE Provider - Throws explicit error when NSE fails (no delayed fallback)", async () => {
  const urls = [];
  await withFetch(
    async (url) => {
      urls.push(String(url));
      return jsonResponse(403, {});
    },
    async () => {
      await assert.rejects(
        async () => {
          await new NseIndiaProvider().getQuote("JPL.NS", "NSE");
        },
        (err) => {
          assert.match(err.message, /HTTP 403/i);
          assert.match(err.message, /No delayed fallback/i);
          return true;
        },
      );
      assert.ok(urls.every((u) => u.includes("nseindia.com")));
    },
  );
});

test("NSE Provider - Rejects BSE/Index symbols rather than falling back to delayed Yahoo", async () => {
  await assert.rejects(
    async () => {
      await new NseIndiaProvider().getQuote("RELIANCE.BO", "BSE");
    },
    (err) => {
      assert.match(err.message, /only supports live NSE equities/i);
      return true;
    },
  );
});
