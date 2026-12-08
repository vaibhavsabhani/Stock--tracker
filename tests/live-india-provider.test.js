import test from "node:test";
import assert from "node:assert";
import { LiveIndiaProvider } from "../src/services/market-data/live-india-provider.js";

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

test("LiveIndiaProvider - Fetches exact live NSE quote with company metadata", async () => {
  const urls = [];
  await withFetch(
    async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.includes("/tr_live_prices/exchange/NSE/segment/CASH/RELIANCE/latest")) {
        return jsonResponse(200, {
          ltp: 1342.7,
          open: 1362.1,
          high: 1368.0,
          low: 1341.0,
          close: 1369.1,
          dayChange: -26.4,
          dayChangePerc: -1.93,
          volume: 9840105,
          yearHighPrice: 1611.8,
          yearLowPrice: 1152.2,
          lastTradeTime: 1796200732,
          symbol: "RELIANCE",
        });
      }
      if (u.includes("/search/v3/query/global/st_p_query")) {
        return jsonResponse(200, {
          data: {
            content: [
              {
                title: "Reliance Industries",
                nse_scrip_code: "RELIANCE",
                bse_scrip_code: "500325",
                entity_type: "Stocks",
              },
            ],
          },
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    },
    async () => {
      const provider = new LiveIndiaProvider();
      const quote = await provider.getQuote("RELIANCE.NS", "NSE");

      assert.ok(urls.every((u) => u.startsWith("https://groww.in/v1/api/")));
      assert.strictEqual(quote.symbol, "RELIANCE.NS");
      assert.strictEqual(quote.exchange, "NSE");
      assert.strictEqual(quote.companyName, "Reliance Industries");
      assert.strictEqual(quote.price, 1342.7);
      assert.strictEqual(quote.volume, 9840105);
      assert.strictEqual(quote.fiftyTwoWeekHigh, 1611.8);
      assert.strictEqual(quote.fiftyTwoWeekLow, 1152.2);
      assert.strictEqual(quote.isDelayed, false);
      assert.strictEqual(quote.delayMinutes, 0);
      assert.strictEqual(quote.timestamp, new Date(1796200732 * 1000).toISOString());
    },
  );
});

test("LiveIndiaProvider - Resolves BSE ticker to scrip code and fetches live BSE quote", async () => {
  await withFetch(
    async (url) => {
      const u = String(url);
      if (u.includes("/search/v3/query/global/st_p_query")) {
        return jsonResponse(200, {
          data: {
            content: [
              {
                title: "Reliance Industries",
                nse_scrip_code: "RELIANCE",
                bse_scrip_code: "500325",
                entity_type: "Stocks",
              },
            ],
          },
        });
      }
      if (u.includes("/tr_live_prices/exchange/BSE/segment/CASH/500325/latest")) {
        return jsonResponse(200, {
          ltp: 1342.6,
          open: 1361.0,
          high: 1370.0,
          low: 1340.5,
          close: 1370.0,
          dayChange: -27.4,
          dayChangePerc: -2.0,
          volume: 666939,
          lastTradeTime: 1796200730,
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    },
    async () => {
      const quote = await new LiveIndiaProvider().getQuote("RELIANCE.BO", "BSE");
      assert.strictEqual(quote.exchange, "BSE");
      assert.strictEqual(quote.price, 1342.6);
      assert.strictEqual(quote.isDelayed, false);
      assert.strictEqual(quote.delayMinutes, 0);
    },
  );
});

test("LiveIndiaProvider - Fetches live index quotes (NIFTY 50 & SENSEX)", async () => {
  await withFetch(
    async (url) => {
      const u = String(url);
      if (u.includes("/tr_live_indices/exchange/NSE/segment/CASH/NIFTY/latest")) {
        return jsonResponse(200, {
          value: 25593.55,
          open: 25800.7,
          high: 25813.85,
          low: 25536.8,
          close: 25893.25,
          dayChange: -299.7,
          dayChangePerc: -1.16,
          tsInMillis: 1796200733,
        });
      }
      if (u.includes("/tr_live_indices/exchange/BSE/segment/CASH/SENSEX/latest")) {
        return jsonResponse(200, {
          value: 83413.72,
          open: 84075.98,
          high: 84122.1,
          low: 83215.06,
          close: 84483.08,
          dayChange: -1069.36,
          dayChangePerc: -1.27,
          tsInMillis: 1796200733,
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    },
    async () => {
      const provider = new LiveIndiaProvider();
      const nifty = await provider.getQuote("^NSEI", "NSE");
      const sensex = await provider.getQuote("^BSESN", "BSE");

      assert.strictEqual(nifty.price, 25593.55);
      assert.strictEqual(nifty.isDelayed, false);
      assert.strictEqual(sensex.price, 83413.72);
      assert.strictEqual(sensex.exchange, "BSE");
      assert.strictEqual(sensex.isDelayed, false);
    },
  );
});

test("LiveIndiaProvider - Throws explicit error on failure with zero delayed fallback", async () => {
  const urls = [];
  await withFetch(
    async (url) => {
      urls.push(String(url));
      return jsonResponse(503, {});
    },
    async () => {
      await assert.rejects(
        async () => {
          await new LiveIndiaProvider().getQuote("RELIANCE.NS", "NSE");
        },
        (err) => {
          assert.match(err.message, /HTTP 503/i);
          return true;
        },
      );
      assert.ok(urls.every((u) => !u.includes("yahoo.com")));
    },
  );
});

test("LiveIndiaProvider - Normalizes live intraday chart candles to ms timestamps", async () => {
  await withFetch(
    async () =>
      jsonResponse(200, {
        candles: [
          [1796183100, 1362.1, 1368.0, 1354.1, 1355.1, 817357],
          [1796183400, 1355.6, 1355.6, 1352.6, 1353.1, 1115343],
        ],
      }),
    async () => {
      const points = await new LiveIndiaProvider().getHistoricalPrices(
        "RELIANCE.NS",
        "NSE",
        "1D",
      );
      assert.deepStrictEqual(points, [
        {
          timestamp: 1796183100000,
          price: 1355.1,
          open: 1362.1,
          high: 1368,
          low: 1354.1,
          close: 1355.1,
          volume: 817357,
        },
        {
          timestamp: 1796183400000,
          price: 1353.1,
          open: 1355.6,
          high: 1355.6,
          low: 1352.6,
          close: 1353.1,
          volume: 1115343,
        },
      ]);
    },
  );
});
