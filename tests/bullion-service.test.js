import test from "node:test";
import assert from "node:assert";
import {
  BullionService,
  TROY_OUNCE_IN_GRAMS,
  normalizeCitySlug,
  extractNextData,
} from "../src/services/bullion-service.js";
import {
  getBullionSettings,
  saveBullionSettings,
} from "../src/services/storage.js";

const MOCK_GOLD_HTML = `<!doctype html><html><head></head><body>
<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      goldRateData: {
        physicalGoldRate: {
          rajkot: {
            date: "2026-12-02",
            priceLocation: "Rajkot",
            price: { TWENTY_FOUR: 12540, TWENTY_TWO: 11495, EIGHTEEN: 9405 },
            percentageChange: { TWENTY_FOUR: -1.54, TWENTY_TWO: -1.54, EIGHTEEN: -1.54 },
          },
          mumbai: {
            date: "2026-12-02",
            priceLocation: "Mumbai",
            price: { TWENTY_FOUR: 12535, TWENTY_TWO: 11490, EIGHTEEN: 9401 },
            percentageChange: { TWENTY_FOUR: -1.54, TWENTY_TWO: -1.54, EIGHTEEN: -1.54 },
          },
          delhi: {
            date: "2026-12-02",
            priceLocation: "Delhi",
            price: { TWENTY_FOUR: 12550, TWENTY_TWO: 11504, EIGHTEEN: 9413 },
            percentageChange: { TWENTY_FOUR: -1.53, TWENTY_TWO: -1.54, EIGHTEEN: -1.54 },
          },
          bangalore: {
            date: "2026-12-02",
            priceLocation: "Bangalore",
            price: { TWENTY_FOUR: 12535, TWENTY_TWO: 11490, EIGHTEEN: 9401 },
            percentageChange: { TWENTY_FOUR: -1.54, TWENTY_TWO: -1.54, EIGHTEEN: -1.54 },
          },
        },
      },
    },
  },
})}</script></body></html>`;

const MOCK_SILVER_HTML = `<!doctype html><html><head></head><body>
<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      silverItem: { spotPrice: 170000, lastDayClosePrice: 175000 },
      cityRates: [
        { city: "Rajkot", slug: "rajkot", todayPrice: 170, yesterdayPrice: 175 },
        { city: "Mumbai", slug: "mumbai", todayPrice: 170, yesterdayPrice: 175 },
        { city: "Delhi", slug: "delhi", todayPrice: 170, yesterdayPrice: 175 },
      ],
    },
  },
})}</script></body></html>`;

test("Bullion Service - Constants and city slug normalization", () => {
  assert.strictEqual(TROY_OUNCE_IN_GRAMS, 31.1034768);
  assert.strictEqual(normalizeCitySlug("Rajkot"), "rajkot");
  assert.strictEqual(normalizeCitySlug("Bengaluru"), "bangalore");
  assert.ok(extractNextData(MOCK_GOLD_HTML));
});

test("Bullion Service - Fetches live city-specific 24K, 22K & Silver from multi-city feed", async () => {
  const service = new BullionService();
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    const u = String(url);
    return {
      ok: true,
      status: 200,
      text: async () => (u.includes("silver-rates") ? MOCK_SILVER_HTML : MOCK_GOLD_HTML),
    };
  };

  try {
    const rajkot = await service.getBullionRates({ forceRefresh: true, city: "Rajkot" });
    assert.strictEqual(rajkot.city, "Rajkot");
    assert.strictEqual(rajkot.gold.pricePerGram24k, 12540);
    assert.strictEqual(rajkot.gold.pricePerGram22k, 11495);
    assert.strictEqual(rajkot.gold.changePct, -1.54);
    assert.strictEqual(rajkot.silver.pricePerGram, 170);
    assert.strictEqual(rajkot.silver.changePct, -2.86);
    assert.ok(Array.isArray(rajkot.availableCities));
    assert.strictEqual(rajkot.availableCities[0], "Rajkot");
    assert.ok(rajkot.availableCities.includes("Mumbai"));
    assert.ok(rajkot.availableCities.includes("Delhi"));

    const mumbai = await service.getBullionRates({ forceRefresh: false, city: "Mumbai" });
    assert.strictEqual(mumbai.city, "Mumbai");
    assert.strictEqual(mumbai.gold.pricePerGram24k, 12535);
    assert.strictEqual(mumbai.gold.pricePerGram22k, 11490);

    const delhi = await service.getBullionRates({ forceRefresh: false, city: "Delhi" });
    assert.strictEqual(delhi.city, "Delhi");
    assert.strictEqual(delhi.gold.pricePerGram24k, 12550);
    assert.strictEqual(delhi.gold.pricePerGram22k, 11504);

    // Alias Bengaluru -> Bangalore
    const blr = await service.getBullionRates({ forceRefresh: false, city: "Bengaluru" });
    assert.strictEqual(blr.gold.pricePerGram24k, 12535);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Bullion Service - Gold purity & denomination calculations", () => {
  const service = new BullionService();
  const model = service.buildBullionModel({
    gold24kPerGram: 12540,
    gold22kPerGram: 11495,
    silverPerGram: 170,
    goldChangePct: -1.54,
    silverChangePct: -2.86,
    city: "Rajkot",
  });

  const tenGram24k = model.gold.sizes24k.find((s) => s.grams === 10);
  assert.strictEqual(tenGram24k.basePrice, 125400);
  assert.strictEqual(tenGram24k.gstPrice, 129162);

  const tenGram22k = model.gold.sizes22k.find((s) => s.grams === 10);
  assert.strictEqual(tenGram22k.basePrice, 114950);

  const silver1kg = model.silver.sizes.find((s) => s.grams === 1000);
  assert.strictEqual(silver1kg.basePrice, 170000);
  assert.strictEqual(silver1kg.gstPrice, 175100);
});

test("Bullion Service - Custom weight calculator calculations", () => {
  const service = new BullionService();
  const mockRates = {
    gold: { pricePerGram24k: 12540, pricePerGram22k: 11495, pricePerGram18k: 9405 },
    silver: { pricePerGram: 170 },
  };

  const calc22k = service.calculateCustomBreakdown({
    rates: mockRates,
    metal: "22k",
    grams: 8,
  });
  assert.strictEqual(calc22k.basePrice, 11495 * 8);
  assert.strictEqual(calc22k.totalWithGst, Math.round(11495 * 8 * 1.03 * 100) / 100);
});

test("Bullion Service - Settings storage persistence", async () => {
  const saved = await saveBullionSettings({
    activeMetal: "22k",
    includeGst: true,
    city: "Rajkot",
  });
  assert.strictEqual(saved.activeMetal, "22k");
  assert.strictEqual(saved.includeGst, true);
  assert.strictEqual(saved.city, "Rajkot");

  const retrieved = await getBullionSettings();
  assert.strictEqual(retrieved.activeMetal, "22k");
  assert.strictEqual(retrieved.city, "Rajkot");
});

test("Bullion Service - Throws explicit error when remote feeds fail (no static fallback)", async () => {
  const service = new BullionService();
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async () => ({ ok: false, status: 500, statusText: "Server Error" });

  try {
    await assert.rejects(
      async () => {
        await service.getBullionRates({ forceRefresh: true, city: "Rajkot" });
      },
      (err) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /Failed to retrieve live gold prices/i);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
