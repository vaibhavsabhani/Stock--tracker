import test from "node:test";
import assert from "node:assert";
import { GrowwProvider } from "../src/services/market-data/groww-provider.js";

test("Groww Provider - Requests and normalizes a live quote", async () => {
  const originalFetch = globalThis.fetch;
  let request;

  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    return {
      ok: true,
      async json() {
        return {
          status: "SUCCESS",
          payload: {
            ltp: 1420.5,
            change: 12.3,
            change_percent: 0.87,
            open: 1405,
            high: 1435,
            low: 1398.2,
            close: 1408.2,
            volume: 12345678,
            company_name: "Reliance Industries Ltd",
          },
        };
      },
    };
  };

  try {
    const quote = await new GrowwProvider({ apiKey: "test-token" }).getQuote(
      "RELIANCE.NS",
      "NSE",
    );
    const params = new URL(request.url).searchParams;

    assert.strictEqual(params.get("exchange"), "NSE");
    assert.strictEqual(params.get("segment"), "CASH");
    assert.strictEqual(params.get("trading_symbol"), "RELIANCE");
    assert.strictEqual(
      request.options.headers.Authorization,
      "Bearer test-token",
    );
    assert.strictEqual(quote.symbol, "RELIANCE.NS");
    assert.strictEqual(quote.price, 1420.5);
    assert.strictEqual(quote.changePercent, 0.87);
    assert.strictEqual(quote.companyName, "Reliance Industries Ltd");
    assert.strictEqual(quote.isDelayed, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
