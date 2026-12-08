/**
 * SIP & Mutual Funds Data Service
 * Fetches live Indian SIP-eligible mutual funds, Groww screener attributes,
 * detailed scheme stats (NAV, XIRR SIP returns, expense ratio, exit load, holdings),
 * and calculates SIP / Step-Up SIP / Lumpsum wealth projections.
 *
 * Uses Groww's public mutual fund APIs directly with zero API key and zero static fallback.
 */

import { cache } from "./cache.js";
import { CACHE_TTLS } from "../utils/constants.js";

const GROWW_MF_LIST_URL =
  "https://groww.in/v1/api/search/v1/derived/scheme?page=0&size=1800&sip_allowed=true&available_for_investment=true&doc_type=scheme&sort_by=3";
const GROWW_MF_DETAIL_API = "https://groww.in/v1/api/data/mf/web/v4/scheme/search";
const GROWW_MF_GRAPH_API = "https://groww.in/v1/api/data/mf/web/v1/scheme";
const GROWW_MF_HTML_URL = "https://groww.in/mutual-funds";

const SIP_LIST_CACHE_KEY = "sip_funds_live_list";
const SIP_DETAIL_CACHE_PREFIX = "sip_fund_detail_";
const SIP_GRAPH_CACHE_PREFIX = "sip_fund_graph_";
const SIP_CACHE_TTL = CACHE_TTLS?.SIP_MS ?? 5 * 60 * 1000;

function toNumOrNull(val) {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function normalizeSipScheme(raw = {}) {
  const searchId = String(raw.search_id || raw.direct_search_id || raw.id || "").trim();
  const schemeName = String(
    raw.scheme_name || raw.direct_scheme_name || raw.fund_name || "Mutual Fund Scheme",
  ).trim();

  return {
    id: String(raw.id || searchId || raw.scheme_code || schemeName),
    searchId,
    directSearchId: String(raw.direct_search_id || searchId).trim(),
    schemeCode: String(raw.scheme_code || "").trim(),
    schemeName,
    fundName: String(raw.fund_name || schemeName).trim(),
    fundHouse: String(raw.fund_house || raw.direct_fund || raw.amc || "").trim(),
    amc: String(raw.amc || "").trim(),
    category: String(raw.category || "Other").trim(),
    subCategory: String(raw.sub_category || "Other").trim(),
    planType: String(raw.plan_type || "Direct").trim(),
    schemeType: String(raw.scheme_type || "Growth").trim(),
    isIndex: Boolean(raw.index),
    sipAllowed: raw.sip_allowed !== false,
    lumpsumAllowed: raw.lumpsum_allowed !== false,
    minSip: toNumOrNull(raw.min_sip_investment) ?? 500,
    minLumpsum: toNumOrNull(raw.min_investment_amount) ?? 5000,
    aum: toNumOrNull(raw.aum),
    risk: String(raw.risk || "").trim(),
    riskRating: toNumOrNull(raw.risk_rating),
    rating: toNumOrNull(raw.groww_rating),
    return1d: toNumOrNull(raw.return1d),
    return1y: toNumOrNull(raw.return1y),
    return3y: toNumOrNull(raw.return3y),
    return5y: toNumOrNull(raw.return5y),
    fundManager: String(raw.fund_manager || "").trim(),
    launchDate: raw.launch_date || null,
    logoUrl: raw.logo_url || "",
    popularity: Number(raw.term_page_view || raw.normalized_views || 0),
  };
}

export function normalizeSipDetail(raw = {}, fallbackScheme = null) {
  const stats = Array.isArray(raw.return_stats) ? raw.return_stats[0] || {} : {};
  const sipRet = raw.sip_return || {};
  const lockIn = raw.lock_in || {};

  const holdings = (Array.isArray(raw.holdings) ? raw.holdings : [])
    .slice(0, 12)
    .map((h) => ({
      companyName: String(h.company_name || h.instrument_name || "Holding").trim(),
      sector: String(h.sector_name || h.nature_name || "").trim(),
      instrument: String(h.instrument_name || "").trim(),
      corpusPer: toNumOrNull(h.corpus_per),
      marketValue: toNumOrNull(h.market_value),
      stockSearchId: h.stock_search_id || null,
    }));

  const lockInParts = [];
  if (lockIn.years) lockInParts.push(`${lockIn.years}Y`);
  if (lockIn.months) lockInParts.push(`${lockIn.months}M`);
  if (lockIn.days) lockInParts.push(`${lockIn.days}D`);

  return {
    searchId: String(raw.search_id || fallbackScheme?.searchId || "").trim(),
    schemeCode: String(raw.scheme_code || fallbackScheme?.schemeCode || "").trim(),
    schemeName: String(raw.scheme_name || fallbackScheme?.schemeName || "Mutual Fund").trim(),
    fundName: String(raw.fund_name || fallbackScheme?.fundName || "").trim(),
    fundHouse: String(raw.fund_house || fallbackScheme?.fundHouse || "").trim(),
    category: String(raw.category || fallbackScheme?.category || "").trim(),
    subCategory: String(raw.sub_category || fallbackScheme?.subCategory || "").trim(),
    planType: String(raw.plan_type || fallbackScheme?.planType || "Direct").trim(),
    schemeType: String(raw.scheme_type || fallbackScheme?.schemeType || "Growth").trim(),
    benchmarkName: String(raw.benchmark_name || "").trim(),
    fundManager: String(raw.fund_manager || fallbackScheme?.fundManager || "").trim(),
    risk: String(stats.risk || fallbackScheme?.risk || "").trim(),
    rating: toNumOrNull(raw.groww_rating) ?? fallbackScheme?.rating ?? null,
    nav: toNumOrNull(raw.nav),
    navDate: raw.nav_date || null,
    aum: toNumOrNull(raw.aum) ?? toNumOrNull(stats.aum) ?? fallbackScheme?.aum ?? null,
    expenseRatio: toNumOrNull(raw.expense_ratio),
    exitLoad: String(raw.exit_load || "").trim(),
    stampDuty: String(raw.stamp_duty || "").trim(),
    minSip: toNumOrNull(raw.min_sip_investment) ?? fallbackScheme?.minSip ?? 500,
    minLumpsum:
      toNumOrNull(raw.min_investment_amount) ?? fallbackScheme?.minLumpsum ?? 5000,
    lockInText: lockInParts.length > 0 ? lockInParts.join(" ") : "None (Open-ended)",
    launchDate: raw.launch_date || fallbackScheme?.launchDate || null,
    returns: {
      return1d: toNumOrNull(stats.return1d) ?? fallbackScheme?.return1d ?? null,
      return1m: toNumOrNull(stats.return1m),
      return3m: toNumOrNull(stats.return3m),
      return6m: toNumOrNull(stats.return6m),
      return1y: toNumOrNull(stats.return1y) ?? fallbackScheme?.return1y ?? null,
      return3y: toNumOrNull(stats.return3y) ?? fallbackScheme?.return3y ?? null,
      return5y: toNumOrNull(stats.return5y) ?? fallbackScheme?.return5y ?? null,
      return10y: toNumOrNull(stats.return10y),
      sinceLaunch: toNumOrNull(stats.return_since_created),
    },
    sipReturns: {
      return1y: toNumOrNull(sipRet.return1y),
      return3y: toNumOrNull(sipRet.return3y),
      return5y: toNumOrNull(sipRet.return5y),
      return10y: toNumOrNull(sipRet.return10y),
      sinceLaunch: toNumOrNull(sipRet.return_since_created),
    },
    riskStats: {
      alpha: toNumOrNull(stats.alpha),
      beta: toNumOrNull(stats.beta),
      sharpe: toNumOrNull(stats.sharpe_ratio),
      stdDev: toNumOrNull(stats.standard_deviation),
    },
    holdings,
    logoUrl: raw.logo_url || fallbackScheme?.logoUrl || "",
  };
}

/**
 * Computes SIP future value with optional annual step-up percentage
 */
export function calculateSipProjection({
  monthlyAmount = 5000,
  annualRate = 12,
  years = 10,
  stepUpPct = 0,
} = {}) {
  const p = Math.max(0, Number(monthlyAmount) || 0);
  const r = Math.max(0, Number(annualRate) || 0);
  const y = Math.max(1, Math.min(50, Math.round(Number(years) || 10)));
  const step = Math.max(0, Math.min(100, Number(stepUpPct) || 0));

  const monthlyRate = r / 12 / 100;
  const totalMonths = y * 12;

  let investedAmount = 0;
  let totalValue = 0;

  if (step === 0) {
    investedAmount = p * totalMonths;
    if (monthlyRate === 0) {
      totalValue = investedAmount;
    } else {
      totalValue =
        p *
        (((Math.pow(1 + monthlyRate, totalMonths) - 1) / monthlyRate) *
          (1 + monthlyRate));
    }
  } else {
    let currentMonthly = p;
    for (let month = 1; month <= totalMonths; month++) {
      investedAmount += currentMonthly;
      totalValue = (totalValue + currentMonthly) * (1 + monthlyRate);
      if (month % 12 === 0) {
        currentMonthly = currentMonthly * (1 + step / 100);
      }
    }
  }

  const roundedInvested = Math.round(investedAmount);
  const roundedTotal = Math.round(totalValue);
  const estimatedReturns = Math.max(0, roundedTotal - roundedInvested);
  const returnPct =
    roundedInvested > 0 ? Number(((estimatedReturns / roundedInvested) * 100).toFixed(1)) : 0;

  return {
    monthlyAmount: p,
    annualRate: r,
    years: y,
    stepUpPct: step,
    investedAmount: roundedInvested,
    estimatedReturns,
    totalValue: roundedTotal,
    returnPct,
  };
}

/**
 * Computes Lumpsum future value
 */
export function calculateLumpsumProjection({
  amount = 100000,
  annualRate = 12,
  years = 10,
} = {}) {
  const p = Math.max(0, Number(amount) || 0);
  const r = Math.max(0, Number(annualRate) || 0);
  const y = Math.max(1, Math.min(50, Math.round(Number(years) || 10)));

  const totalValue = Math.round(p * Math.pow(1 + r / 100, y));
  const investedAmount = Math.round(p);
  const estimatedReturns = Math.max(0, totalValue - investedAmount);
  const returnPct =
    investedAmount > 0 ? Number(((estimatedReturns / investedAmount) * 100).toFixed(1)) : 0;

  return {
    amount: p,
    annualRate: r,
    years: y,
    investedAmount,
    estimatedReturns,
    totalValue,
    returnPct,
  };
}

/**
 * Generates year-by-year SIP / Step-Up SIP / Lumpsum wealth growth points (Year 0..N)
 */
export function buildSipYearlySeries({
  mode = "sip",
  monthlyAmount = 5000,
  lumpsumAmount = 100000,
  annualRate = 12,
  years = 10,
  stepUpPct = 0,
} = {}) {
  const yCount = Math.max(1, Math.min(50, Math.round(Number(years) || 10)));
  const r = Math.max(0, Number(annualRate) || 0);

  if (mode === "lumpsum") {
    const p = Math.max(0, Number(lumpsumAmount) || 0);
    const series = [];
    for (let y = 0; y <= yCount; y++) {
      const total = Math.round(p * Math.pow(1 + r / 100, y));
      const invested = Math.round(p);
      series.push({
        year: y,
        invested,
        total,
        returns: Math.max(0, total - invested),
      });
    }
    return series;
  }

  const monthly = Math.max(0, Number(monthlyAmount) || 0);
  const step = Math.max(0, Math.min(100, Number(stepUpPct) || 0));
  const monthlyRate = r / 12 / 100;

  const series = [{ year: 0, invested: 0, total: 0, returns: 0 }];
  let invested = 0;
  let total = 0;
  let currentMonthly = monthly;

  for (let yr = 1; yr <= yCount; yr++) {
    for (let m = 1; m <= 12; m++) {
      invested += currentMonthly;
      total = (total + currentMonthly) * (1 + monthlyRate);
    }
    const rInv = Math.round(invested);
    const rTot = Math.round(total);
    series.push({
      year: yr,
      invested: rInv,
      total: rTot,
      returns: Math.max(0, rTot - rInv),
    });
    if (step > 0) {
      currentMonthly = currentMonthly * (1 + step / 100);
    }
  }

  return series;
}

export class SipService {
  async getSipFunds({ forceRefresh = false } = {}) {
    if (forceRefresh) {
      cache.delete(SIP_LIST_CACHE_KEY);
    }

    return cache.getOrFetch(SIP_LIST_CACHE_KEY, SIP_CACHE_TTL, async () => {
      const response = await fetch(GROWW_MF_LIST_URL, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch live SIP funds (HTTP ${response.status})`);
      }

      const data = await response.json();
      const rawList = Array.isArray(data?.content) ? data.content : [];
      if (rawList.length === 0) {
        throw new Error("No live SIP mutual funds returned from market feed.");
      }

      return rawList.map(normalizeSipScheme);
    });
  }

  async getSipDetails(searchId, { forceRefresh = false, fallbackScheme = null } = {}) {
    if (!searchId) throw new Error("Fund identifier is required");
    const cacheKey = `${SIP_DETAIL_CACHE_PREFIX}${searchId}`;

    if (forceRefresh) {
      cache.delete(cacheKey);
    }

    return cache.getOrFetch(cacheKey, SIP_CACHE_TTL, async () => {
      const apiUrl = `${GROWW_MF_DETAIL_API}/${encodeURIComponent(searchId)}`;
      const response = await fetch(apiUrl, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (response.ok) {
        const json = await response.json();
        if (json?.scheme_name) {
          return normalizeSipDetail(json, fallbackScheme);
        }
      }

      // Some renamed Groww funds return HTTP 308 with null body on v4 API;
      // resolve via canonical mutual-funds page __NEXT_DATA__.mfServerSideData.
      const htmlRes = await fetch(`${GROWW_MF_HTML_URL}/${encodeURIComponent(searchId)}`, {
        cache: "no-store",
        headers: { Accept: "text/html,application/xhtml+xml,*/*" },
      });

      if (!htmlRes.ok) {
        throw new Error(`Failed to fetch live SIP details (HTTP ${htmlRes.status})`);
      }

      const html = await htmlRes.text();
      const match = html.match(/<script id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
      if (!match?.[1]) {
        throw new Error("Could not parse live mutual fund details.");
      }

      const nextData = JSON.parse(match[1]);
      const detail = nextData?.props?.pageProps?.mfServerSideData;
      if (!detail?.scheme_name) {
        throw new Error(`Details unavailable for "${searchId}".`);
      }

      return normalizeSipDetail(detail, fallbackScheme);
    });
  }

  async getSipNavGraph(schemeCode, months = 12, { forceRefresh = false } = {}) {
    const code = String(schemeCode || "").trim();
    if (!code) throw new Error("Scheme code is required for NAV graph");

    const safeMonths = Math.max(1, Number(months) || 12);
    const cacheKey = `${SIP_GRAPH_CACHE_PREFIX}${code}_${safeMonths}`;

    if (forceRefresh) {
      cache.delete(cacheKey);
    }

    return cache.getOrFetch(cacheKey, SIP_CACHE_TTL, async () => {
      const url = `${GROWW_MF_GRAPH_API}/${encodeURIComponent(code)}/graph?benchmark=false&months=${safeMonths}`;
      const response = await fetch(url, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch live NAV graph (HTTP ${response.status})`);
      }

      const data = await response.json();
      const rawPoints = Array.isArray(data?.folio?.data) ? data.folio.data : [];

      const points = rawPoints
        .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[1])))
        .map((p) => ({
          timestamp: Number(p[0]),
          price: Number(Number(p[1]).toFixed(4)),
        }))
        .filter((p) => p.timestamp > 0)
        .sort((a, b) => a.timestamp - b.timestamp);

      let periodChangePct = null;
      if (points.length >= 2 && points[0].price > 0) {
        periodChangePct = Number(
          (((points[points.length - 1].price - points[0].price) / points[0].price) * 100).toFixed(2),
        );
      }

      return { points, periodChangePct, months: safeMonths };
    });
  }

  getFilterOptions(funds = [], selectedCategory = "all") {
    const categories = ["Equity", "Hybrid", "Debt", "Commodities"];
    const presentCats = new Set(funds.map((f) => f.category).filter(Boolean));
    const orderedCats = [
      ...categories.filter((c) => presentCats.has(c)),
      ...[...presentCats].filter((c) => !categories.includes(c)).sort(),
    ];

    const subCategorySet = new Set();
    const riskSet = new Set();
    const amcSet = new Set();

    for (const f of funds) {
      if (
        selectedCategory === "all" ||
        f.category.toLowerCase() === selectedCategory.toLowerCase()
      ) {
        if (f.subCategory) subCategorySet.add(f.subCategory);
      }
      if (f.risk) riskSet.add(f.risk);
      if (f.fundHouse) amcSet.add(f.fundHouse);
    }

    const riskOrder = ["Low", "Very Low", "Moderately Low", "Moderate", "Moderately High", "High", "Very High"];
    const orderedRisks = [
      ...riskOrder.filter((r) => riskSet.has(r)),
      ...[...riskSet].filter((r) => !riskOrder.includes(r)).sort(),
    ];

    return {
      categories: orderedCats,
      subCategories: [...subCategorySet].sort(),
      risks: orderedRisks,
      fundHouses: [...amcSet].sort(),
    };
  }

  filterAndSortFunds(funds = [], filters = {}) {
    const {
      search = "",
      category = "all",
      subCategory = "all",
      risk = "all",
      minRating = "all",
      fundHouse = "all",
      maxMinSip = "all",
      indexOnly = false,
      sortBy = "return3y",
    } = filters;

    const q = search.trim().toLowerCase();
    const ratingFloor = minRating !== "all" ? Number(minRating) : null;
    const sipCeil = maxMinSip !== "all" ? Number(maxMinSip) : null;

    const filtered = funds.filter((f) => {
      if (indexOnly && !f.isIndex) return false;
      if (category !== "all" && f.category.toLowerCase() !== category.toLowerCase()) {
        return false;
      }
      if (subCategory !== "all" && f.subCategory.toLowerCase() !== subCategory.toLowerCase()) {
        return false;
      }
      if (risk !== "all" && f.risk.toLowerCase() !== risk.toLowerCase()) {
        return false;
      }
      if (ratingFloor !== null && (f.rating === null || f.rating < ratingFloor)) {
        return false;
      }
      if (fundHouse !== "all" && f.fundHouse.toLowerCase() !== fundHouse.toLowerCase()) {
        return false;
      }
      if (sipCeil !== null && f.minSip > sipCeil) {
        return false;
      }
      if (q) {
        const hay = `${f.schemeName} ${f.fundHouse} ${f.subCategory} ${f.category} ${f.fundManager}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const numDesc = (a, b) => {
      const av = a ?? -Infinity;
      const bv = b ?? -Infinity;
      return bv - av;
    };

    filtered.sort((a, b) => {
      switch (sortBy) {
        case "return1y":
          return numDesc(a.return1y, b.return1y);
        case "return5y":
          return numDesc(a.return5y, b.return5y);
        case "aum":
          return numDesc(a.aum, b.aum);
        case "rating":
          return numDesc(a.rating, b.rating) || numDesc(a.return3y, b.return3y);
        case "minSip":
          return (a.minSip ?? Infinity) - (b.minSip ?? Infinity);
        case "popularity":
          return numDesc(a.popularity, b.popularity);
        case "return3y":
        default:
          return numDesc(a.return3y, b.return3y);
      }
    });

    return filtered;
  }
}

export const sipService = new SipService();
