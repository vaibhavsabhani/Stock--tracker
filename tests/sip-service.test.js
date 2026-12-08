import test from "node:test";
import assert from "node:assert";
import {
  SipService,
  normalizeSipScheme,
  normalizeSipDetail,
  calculateSipProjection,
  calculateLumpsumProjection,
  buildSipYearlySeries,
} from "../src/services/sip-service.js";
import { getSipSettings, saveSipSettings } from "../src/services/storage.js";

const SAMPLE_SCHEMES = [
  {
    search_id: "parag-parikh-long-term-value-fund-direct-growth",
    scheme_code: "122639",
    scheme_name: "Parag Parikh Flexi Cap Fund Direct Growth",
    fund_house: "PPFAS Mutual Fund",
    category: "Equity",
    sub_category: "Flexi Cap",
    risk: "Very High",
    groww_rating: 5,
    min_sip_investment: 1000,
    min_investment_amount: 1000,
    aum: 146784.5,
    return1y: 1.49,
    return3y: 12.32,
    return5y: 12.51,
    index: false,
    sip_allowed: true,
    fund_manager: "Rajeev Thakkar",
  },
  {
    search_id: "uti-nifty-index-fund-direct-growth",
    scheme_code: "120716",
    scheme_name: "UTI Nifty 50 Index Fund Direct Growth",
    fund_house: "UTI Mutual Fund",
    category: "Equity",
    sub_category: "Large Cap",
    risk: "Very High",
    groww_rating: 4,
    min_sip_investment: 500,
    min_investment_amount: 5000,
    aum: 21000,
    return1y: 10.5,
    return3y: 14.2,
    return5y: 15.1,
    index: true,
    sip_allowed: true,
    fund_manager: "Sharwan Kumar Goyal",
  },
  {
    search_id: "hdfc-liquid-fund-direct-growth",
    scheme_code: "119091",
    scheme_name: "HDFC Liquid Fund Direct Growth",
    fund_house: "HDFC Mutual Fund",
    category: "Debt",
    sub_category: "Liquid",
    risk: "Low",
    groww_rating: 4,
    min_sip_investment: 100,
    min_investment_amount: 100,
    aum: 72000,
    return1y: 7.2,
    return3y: 6.9,
    return5y: 5.8,
    index: false,
    sip_allowed: true,
    fund_manager: "Anupam Joshi",
  },
];

test("SIP Service - Normalizes Groww scheme and detail payloads", () => {
  const normalized = normalizeSipScheme(SAMPLE_SCHEMES[0]);
  assert.strictEqual(normalized.schemeCode, "122639");
  assert.strictEqual(normalized.category, "Equity");
  assert.strictEqual(normalized.subCategory, "Flexi Cap");
  assert.strictEqual(normalized.minSip, 1000);
  assert.strictEqual(normalized.return3y, 12.32);

  const detail = normalizeSipDetail({
    scheme_name: "Parag Parikh Flexi Cap Fund Direct Growth",
    nav: 96.3596,
    nav_date: "04-Dec-2026",
    expense_ratio: "0.68",
    exit_load: "2% within 365 days",
    return_stats: [{ return1d: 0.22, return1y: 1.49, return3y: 12.32, alpha: 3.65, sharpe_ratio: 0.72 }],
    sip_return: { return1y: 12.11, return3y: 7.28, return5y: 13.13 },
    holdings: [{ company_name: "HDFC Bank Ltd", sector_name: "Financial", corpus_per: 7.49 }],
  });

  assert.strictEqual(detail.nav, 96.3596);
  assert.strictEqual(detail.expenseRatio, 0.68);
  assert.strictEqual(detail.sipReturns.return5y, 13.13);
  assert.strictEqual(detail.holdings[0].companyName, "HDFC Bank Ltd");
});

test("SIP Service - Applies Groww filters and sorting accurately", () => {
  const service = new SipService();
  const list = SAMPLE_SCHEMES.map(normalizeSipScheme);

  // Category + Index Only
  const indexOnly = service.filterAndSortFunds(list, { indexOnly: true });
  assert.strictEqual(indexOnly.length, 1);
  assert.strictEqual(indexOnly[0].schemeCode, "120716");

  // Risk & Min SIP <= 500
  const lowRisk = service.filterAndSortFunds(list, { risk: "Low", maxMinSip: "500" });
  assert.strictEqual(lowRisk.length, 1);
  assert.strictEqual(lowRisk[0].schemeCode, "119091");

  // Rating >= 5
  const topRated = service.filterAndSortFunds(list, { minRating: "5" });
  assert.strictEqual(topRated.length, 1);
  assert.strictEqual(topRated[0].schemeCode, "122639");

  // Sort by AUM desc
  const byAum = service.filterAndSortFunds(list, { sortBy: "aum" });
  assert.strictEqual(byAum[0].schemeCode, "122639");

  // Filter options match live dataset
  const opts = service.getFilterOptions(list, "Equity");
  assert.deepStrictEqual(opts.subCategories, ["Flexi Cap", "Large Cap"]);
});

test("SIP Service - Calculates SIP, Step-Up SIP, and Lumpsum projections", () => {
  const sip = calculateSipProjection({
    monthlyAmount: 5000,
    annualRate: 12,
    years: 10,
    stepUpPct: 0,
  });
  assert.strictEqual(sip.investedAmount, 600000);
  // Standard Groww beginning-of-month SIP formula for 5000/mo @ 12% for 10y ≈ 11,61,695
  assert.ok(sip.totalValue >= 1161600 && sip.totalValue <= 1161800);
  assert.strictEqual(sip.estimatedReturns, sip.totalValue - sip.investedAmount);

  const stepSip = calculateSipProjection({
    monthlyAmount: 5000,
    annualRate: 12,
    years: 10,
    stepUpPct: 10,
  });
  assert.ok(stepSip.investedAmount > sip.investedAmount);
  assert.ok(stepSip.totalValue > sip.totalValue);

  const lump = calculateLumpsumProjection({
    amount: 100000,
    annualRate: 12,
    years: 10,
  });
  assert.strictEqual(lump.investedAmount, 100000);
  assert.strictEqual(lump.totalValue, 310585);
});

test("SIP Service - Fetches live list and resolves 308 redirected details via HTML fallback", async () => {
  const service = new SipService();
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/search/v1/derived/scheme")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ content: SAMPLE_SCHEMES, total_results: 3 }),
      };
    }
    if (u.includes("/data/mf/web/v4/scheme/search/")) {
      return { ok: true, status: 308, json: async () => ({ scheme_name: null }) };
    }
    if (u.includes("/mutual-funds/")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
            props: {
              pageProps: {
                mfServerSideData: {
                  scheme_name: "Resolved Live Fund",
                  nav: 54.03,
                  nav_date: "04-Dec-2026",
                  expense_ratio: "1.01",
                },
              },
            },
          })}</script>`,
      };
    }
    throw new Error(`Unexpected URL ${u}`);
  };

  try {
    const funds = await service.getSipFunds({ forceRefresh: true });
    assert.strictEqual(funds.length, 3);

    const detail = await service.getSipDetails("old-slug", { forceRefresh: true });
    assert.strictEqual(detail.schemeName, "Resolved Live Fund");
    assert.strictEqual(detail.nav, 54.03);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SIP Service - Persists filter and calculator preferences", async () => {
  const saved = await saveSipSettings({
    category: "Equity",
    subCategory: "Small Cap",
    monthlyAmount: 10000,
    years: 15,
  });
  assert.strictEqual(saved.category, "Equity");
  assert.strictEqual(saved.subCategory, "Small Cap");
  assert.strictEqual(saved.monthlyAmount, 10000);

  const retrieved = await getSipSettings();
  assert.strictEqual(retrieved.category, "Equity");
  assert.strictEqual(retrieved.years, 15);
});

test("SIP Service - Fetches NAV graph with month filters and builds yearly growth series", async () => {
  const service = new SipService();
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes("/scheme/122639/graph?benchmark=false&months=36"));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        folio: {
          name: "Parag Parikh Flexi Cap Fund Direct Growth",
          data: [
            [1700000000000, 60.0],
            [1730000000000, 75.0],
            [1760000000000, 90.0],
          ],
        },
      }),
    };
  };

  try {
    const graph = await service.getSipNavGraph("122639", 36, { forceRefresh: true });
    assert.strictEqual(graph.points.length, 3);
    assert.strictEqual(graph.points[0].price, 60);
    assert.strictEqual(graph.periodChangePct, 50);
  } finally {
    globalThis.fetch = originalFetch;
  }

  const series = buildSipYearlySeries({
    mode: "sip",
    monthlyAmount: 5000,
    annualRate: 12,
    years: 5,
    stepUpPct: 0,
  });
  assert.strictEqual(series.length, 6);
  assert.strictEqual(series[0].total, 0);
  assert.strictEqual(series[5].invested, 300000);
  assert.ok(series[5].total > series[5].invested);
});
