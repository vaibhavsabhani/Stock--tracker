/**
 * Bullion Data Service (Free · Live · No Rate Limit · City-Specific)
 * Fetches live 24K, 22K, and 18K Gold rates and 999 Silver rates across 300+ Indian cities
 * from Groww's CDN-backed public bullion feeds (zero API key, zero rate limit, no static data).
 */

import { cache } from "./cache.js";
import { CACHE_TTLS } from "../utils/constants.js";
import { getBullionSettings } from "./storage.js";

const BULLION_FEED_CACHE_KEY = "bullion_live_feed_all_cities";
const BULLION_CACHE_TTL = CACHE_TTLS?.BULLION_MS ?? 30 * 1000;
export const TROY_OUNCE_IN_GRAMS = 31.1034768;

const CITY_SLUG_ALIASES = {
  bengaluru: "bangalore",
  bangalore: "bangalore",
  thiruvananthapuram: "thiruvananthpuram",
  trivandrum: "thiruvananthpuram",
  cochin: "kochi",
  calcutta: "kolkata",
  bombay: "mumbai",
  madras: "chennai",
  baroda: "vadodara",
  benares: "varanasi",
  mysuru: "mysore",
  mangaluru: "mangalore",
  gurugram: "gurgaon",
};

export function normalizeCitySlug(city) {
  const slug = String(city || "Rajkot")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return CITY_SLUG_ALIASES[slug] || slug || "rajkot";
}

export function getMarketZone(city) {
  const c = (city || "").toLowerCase().trim();
  if (["rajkot", "ahmedabad", "surat", "vadodara"].includes(c)) {
    return {
      zone: "Gujarat Sarafa Association",
      shortZone: "Gujarat Sarafa",
      rajkotComparison:
        c === "rajkot"
          ? "Default Reference Benchmark"
          : "Shares Gujarat Sarafa rate with Rajkot",
    };
  }
  if (
    [
      "mumbai",
      "pune",
      "bengaluru",
      "bangalore",
      "chennai",
      "kolkata",
      "hyderabad",
      "coimbatore",
      "visakhapatnam",
      "kochi",
      "madurai",
    ].includes(c)
  ) {
    return {
      zone: "Mumbai / IBJA Benchmark Zone",
      shortZone: "Mumbai / IBJA Zone",
      rajkotComparison: "Mumbai / Metro Sarafa benchmark",
    };
  }
  if (
    [
      "delhi",
      "jaipur",
      "lucknow",
      "kanpur",
      "chandigarh",
      "agra",
      "varanasi",
      "ludhiana",
      "amritsar",
      "meerut",
    ].includes(c)
  ) {
    return {
      zone: "Delhi / North India Sarafa",
      shortZone: "Delhi / North Zone",
      rajkotComparison: "North India Sarafa benchmark",
    };
  }
  return {
    zone: "Indian Regional Sarafa",
    shortZone: "Regional Sarafa",
    rajkotComparison: "Live City Sarafa Rate",
  };
}

/**
 * Extracts Next.js __NEXT_DATA__ JSON payload cleanly from Groww bullion HTML
 */
export function extractNextData(html) {
  const match = String(html || "").match(
    /<script id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match || !match[1]) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

export class BullionService {
  /**
   * Fetches latest Gold (24K, 22K, 18K) and Silver rates in INR for the selected city
   *
   * @param {Object} [options]
   * @param {boolean} [options.forceRefresh=false]
   * @param {string} [options.city]
   * @returns {Promise<Object>}
   */
  async getBullionRates({ forceRefresh = false, city } = {}) {
    let resolvedCity = city;
    if (!resolvedCity) {
      try {
        const saved = await getBullionSettings();
        resolvedCity = saved?.city || "Rajkot";
      } catch {
        resolvedCity = "Rajkot";
      }
    }

    const safeCity = (resolvedCity || "Rajkot").trim();
    const feed = await this.getLiveFeedSnapshot(forceRefresh);
    return this.buildCityRatesFromFeed(feed, safeCity);
  }

  /**
   * Fetches and caches the live all-cities Gold & Silver snapshot from Groww (CDN-backed, no rate limit)
   */
  async getLiveFeedSnapshot(forceRefresh = false) {
    if (forceRefresh) {
      cache.delete(BULLION_FEED_CACHE_KEY);
    }

    return cache.getOrFetch(BULLION_FEED_CACHE_KEY, BULLION_CACHE_TTL, async () => {
      return await this.fetchLiveFeed();
    });
  }

  async fetchLiveFeed() {
    const [goldRes, silverRes] = await Promise.allSettled([
      fetch("https://groww.in/gold-rates/gold-rate-today-in-india", {
        cache: "no-store",
        headers: { Accept: "text/html,application/xhtml+xml,*/*" },
      }).then(async (r) => {
        if (!r.ok) throw new Error(`Gold feed HTTP ${r.status}`);
        return r.text();
      }),
      fetch("https://groww.in/silver-rates", {
        cache: "no-store",
        headers: { Accept: "text/html,application/xhtml+xml,*/*" },
      }).then(async (r) => {
        if (!r.ok) throw new Error(`Silver feed HTTP ${r.status}`);
        return r.text();
      }),
    ]);

    if (goldRes.status !== "fulfilled") {
      throw new Error(
        `Failed to retrieve live gold prices (${goldRes.reason?.message || "network error"}).`,
      );
    }

    const goldHtml = goldRes.value;
    const silverHtml = silverRes.status === "fulfilled" ? silverRes.value : "";

    const goldNext = extractNextData(goldHtml);
    const physicalGoldRate =
      goldNext?.props?.pageProps?.goldRateData?.physicalGoldRate || {};

    if (Object.keys(physicalGoldRate).length === 0) {
      // Fallback regex check for national HTML if Next.js payload shape changes
      const parsedHtml = this.parseGoldHtmlFallback(goldHtml);
      if (!parsedHtml) {
        throw new Error("Could not parse live gold prices from market feed.");
      }
      physicalGoldRate.india = parsedHtml;
    }

    const silverNext = silverHtml ? extractNextData(silverHtml) : null;
    const silverPageProps = silverNext?.props?.pageProps || {};
    const silverCityRates = new Map();

    for (const row of silverPageProps.cityRates || []) {
      const slug = String(row.slug || "").toLowerCase().trim();
      if (slug && Number(row.todayPrice) > 0) {
        silverCityRates.set(slug, row);
      }
    }

    const silverItem = silverPageProps.silverItem || null;
    let nationalSilverPerGram = 0;
    let nationalSilverChangePct = 0;

    if (silverItem?.spotPrice > 0) {
      nationalSilverPerGram = Number(silverItem.spotPrice) / 1000;
      if (silverItem.lastDayClosePrice > 0) {
        nationalSilverChangePct =
          ((silverItem.spotPrice - silverItem.lastDayClosePrice) /
            silverItem.lastDayClosePrice) *
          100;
      }
    } else if (silverHtml) {
      const mSilver =
        silverHtml.match(/₹\s*([0-9,.]+)\s*<\/span>\s*per gram for silver/i) ||
        silverHtml.match(/Today(?:&#x27;|')s silver price[^<]*<span[^>]*>₹\s*([0-9,.]+)/i);
      if (mSilver?.[1]) {
        nationalSilverPerGram = parseFloat(mSilver[1].replace(/,/g, ""));
      }
      const mChg = silverHtml.match(/\(([-+]?[0-9.]+)%\)/);
      if (mChg?.[1]) {
        nationalSilverChangePct = parseFloat(mChg[1]);
      }
    }

    if (!nationalSilverPerGram || nationalSilverPerGram <= 0) {
      const firstSilver = silverCityRates.values().next().value;
      if (firstSilver?.todayPrice > 0) {
        nationalSilverPerGram = Number(firstSilver.todayPrice);
        if (firstSilver.yesterdayPrice > 0) {
          nationalSilverChangePct =
            ((firstSilver.todayPrice - firstSilver.yesterdayPrice) /
              firstSilver.yesterdayPrice) *
            100;
        }
      }
    }

    if (!nationalSilverPerGram || nationalSilverPerGram <= 0) {
      throw new Error("Could not retrieve live silver prices from market feed.");
    }

    return {
      physicalGoldRate,
      silverCityRates,
      nationalSilverPerGram,
      nationalSilverChangePct,
    };
  }

  parseGoldHtmlFallback(goldHtml) {
    const m24 = goldHtml.match(/₹\s*([0-9,.]+)\s*<\/span>\s*per gram for 24 karat/i);
    const m22 = goldHtml.match(/₹\s*([0-9,.]+)\s*<\/span>\s*per gram for 22 karat/i);
    const m18 = goldHtml.match(/₹\s*([0-9,.]+)\s*<\/span>\s*per gram for 18 karat/i);
    const chg = goldHtml.match(/\(([-+]?[0-9.]+)%\)/);

    if (!m24?.[1]) return null;
    const p24 = parseFloat(m24[1].replace(/,/g, ""));
    const p22 = m22?.[1] ? parseFloat(m22[1].replace(/,/g, "")) : p24 * (22 / 24);
    const p18 = m18?.[1] ? parseFloat(m18[1].replace(/,/g, "")) : p24 * (18 / 24);
    const pct = chg?.[1] ? parseFloat(chg[1]) : 0;

    return {
      price: { TWENTY_FOUR: p24, TWENTY_TWO: p22, EIGHTEEN: p18 },
      percentageChange: { TWENTY_FOUR: pct, TWENTY_TWO: pct, EIGHTEEN: pct },
    };
  }

  extractAvailableCities(feed) {
    const priorityOrder = [
      "Rajkot",
      "Mumbai",
      "Delhi",
      "Bengaluru",
      "Ahmedabad",
      "Surat",
      "Chennai",
      "Kolkata",
      "Hyderabad",
      "Pune",
      "Jaipur",
      "Lucknow",
      "India",
    ];
    const seen = new Map();

    for (const [slug, entry] of Object.entries(feed.physicalGoldRate || {})) {
      if (!entry?.price?.TWENTY_FOUR) continue;
      const rawName = String(entry.priceLocation || slug || "").trim();
      if (!rawName) continue;
      const displayName = rawName
        .replace(/-/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const key = displayName.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, displayName);
      }
    }

    const allCities = Array.from(seen.values());
    const priorityIdx = (name) => {
      const idx = priorityOrder.findIndex((p) => p.toLowerCase() === name.toLowerCase());
      return idx === -1 ? priorityOrder.length : idx;
    };

    return allCities.sort((a, b) => {
      const pa = priorityIdx(a);
      const pb = priorityIdx(b);
      if (pa !== pb) return pa - pb;
      return a.localeCompare(b);
    });
  }

  buildCityRatesFromFeed(feed, city = "Rajkot") {
    const slug = normalizeCitySlug(city);
    const goldEntry =
      feed.physicalGoldRate?.[slug] ||
      Object.values(feed.physicalGoldRate || {}).find(
        (item) => (item?.priceLocation || "").toLowerCase() === city.toLowerCase(),
      );

    if (!goldEntry?.price?.TWENTY_FOUR) {
      throw new Error(`Live gold rate for "${city}" is unavailable from market feed.`);
    }

    const gold24kPerGram = Number(goldEntry.price.TWENTY_FOUR);
    const gold22kPerGram =
      Number(goldEntry.price.TWENTY_TWO) || gold24kPerGram * (22 / 24);
    const gold18kPerGram =
      Number(goldEntry.price.EIGHTEEN) || gold24kPerGram * (18 / 24);

    const gold24kChangePct = Number(goldEntry.percentageChange?.TWENTY_FOUR ?? 0);
    const gold22kChangePct = Number(
      goldEntry.percentageChange?.TWENTY_TWO ?? gold24kChangePct,
    );

    const silverRow = feed.silverCityRates?.get?.(slug);
    let silverPerGram = feed.nationalSilverPerGram;
    let silverChangePct = feed.nationalSilverChangePct;

    if (silverRow?.todayPrice > 0) {
      silverPerGram = Number(silverRow.todayPrice);
      if (silverRow.yesterdayPrice > 0) {
        silverChangePct =
          ((silverRow.todayPrice - silverRow.yesterdayPrice) /
            silverRow.yesterdayPrice) *
          100;
      }
    }

    const model = this.buildBullionModel({
      gold24kPerGram,
      gold22kPerGram,
      gold18kPerGram,
      silverPerGram,
      goldChangePct: gold24kChangePct,
      gold22kChangePct,
      silverChangePct,
      city: goldEntry.priceLocation || city,
      feedDate: goldEntry.date || null,
      source: `Live Free Feed (${goldEntry.priceLocation || city})`,
      isCitySpecific: true,
    });
    model.availableCities = this.extractAvailableCities(feed);
    return model;
  }

  /**
   * Constructs normalized Bullion model with 24K, 22K, 18K Gold and Silver tiers
   */
  buildBullionModel({
    gold24kPerGram,
    silverPerGram,
    goldChangePct = 0,
    gold22kChangePct = null,
    silverChangePct = 0,
    gold22kPerGram = null,
    gold18kPerGram = null,
    city = "Rajkot",
    feedDate = null,
    source = "Live Free Feed",
    isCitySpecific = true,
  }) {
    const p24k = Number(gold24kPerGram);
    const p22k =
      gold22kPerGram !== null && gold22kPerGram > 0
        ? Number(gold22kPerGram)
        : p24k * (22 / 24);
    const p18k =
      gold18kPerGram !== null && gold18kPerGram > 0
        ? Number(gold18kPerGram)
        : p24k * (18 / 24);
    const pSilver = Number(silverPerGram);

    const chg24 = Number(goldChangePct) || 0;
    const chg22 = gold22kChangePct !== null ? Number(gold22kChangePct) : chg24;
    const chgSilver = Number(silverChangePct) || 0;

    const goldSizesConfig = [
      { key: "1g", grams: 1, label: "1 Gram", note: "Base Unit" },
      { key: "4g", grams: 4, label: "4 Grams", note: "0.5 Tola" },
      { key: "8g", grams: 8, label: "8 Grams", note: "1 Sovereign / Pavan" },
      { key: "10g", grams: 10, label: "10 Grams", note: "1 Tola (Benchmark)" },
      { key: "100g", grams: 100, label: "100 Grams", note: "10 Tolas / Bar" },
      { key: "1000g", grams: 1000, label: "1 Kilogram (1000g)", note: "Bullion Bar" },
    ];

    const silverSizesConfig = [
      { key: "1g", grams: 1, label: "1 Gram", note: "Base Unit" },
      { key: "10g", grams: 10, label: "10 Grams", note: "10 Grams" },
      { key: "100g", grams: 100, label: "100 Grams", note: "100 Grams" },
      { key: "500g", grams: 500, label: "500 Grams", note: "0.5 Kilogram" },
      { key: "1000g", grams: 1000, label: "1 Kilogram (1000g)", note: "Silver Bar Benchmark" },
    ];

    const formatTier = (ratePerGram, configList) =>
      configList.map((tier) => {
        const basePrice = ratePerGram * tier.grams;
        const gstPrice = basePrice * 1.03;
        return {
          ...tier,
          basePrice: Math.round(basePrice * 100) / 100,
          gstPrice: Math.round(gstPrice * 100) / 100,
          gstAmount: Math.round((gstPrice - basePrice) * 100) / 100,
        };
      });

    const now = new Date();
    const formattedTime = new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(now);

    return {
      timestamp: now.toISOString(),
      formattedTime,
      feedDate,
      city,
      marketZone: getMarketZone(city),
      source,
      isCitySpecific,
      gold: {
        pricePerGram24k: Math.round(p24k * 100) / 100,
        pricePerGram22k: Math.round(p22k * 100) / 100,
        pricePerGram18k: Math.round(p18k * 100) / 100,
        changePct: Math.round(chg24 * 100) / 100,
        changePct22k: Math.round(chg22 * 100) / 100,
        changeAmount24k: Math.round(p24k * (chg24 / 100) * 100) / 100,
        changeAmount22k: Math.round(p22k * (chg22 / 100) * 100) / 100,
        isPositive: chg24 >= 0,
        isPositive22k: chg22 >= 0,
        sizes24k: formatTier(p24k, goldSizesConfig),
        sizes22k: formatTier(p22k, goldSizesConfig),
        sizes18k: formatTier(p18k, [
          { key: "1g", grams: 1, label: "1 Gram", note: "Base Unit" },
          { key: "8g", grams: 8, label: "8 Grams", note: "1 Sovereign" },
          { key: "10g", grams: 10, label: "10 Grams", note: "1 Tola" },
          { key: "100g", grams: 100, label: "100 Grams", note: "100 Grams" },
        ]),
      },
      silver: {
        pricePerGram: Math.round(pSilver * 100) / 100,
        changePct: Math.round(chgSilver * 100) / 100,
        changeAmount: Math.round(pSilver * (chgSilver / 100) * 100) / 100,
        isPositive: chgSilver >= 0,
        sizes: formatTier(pSilver, silverSizesConfig),
      },
      goldSilverRatio: pSilver > 0 ? (p24k / pSilver).toFixed(2) : "0.00",
    };
  }

  calculateCustomPrice({ grams = 1, metal = "24k", rates, includeGst = false }) {
    if (!rates || !rates.gold) return 0;
    const g = Math.max(0, parseFloat(grams) || 0);

    let perGram = rates.gold.pricePerGram24k;
    if (metal === "22k") perGram = rates.gold.pricePerGram22k;
    else if (metal === "18k") perGram = rates.gold.pricePerGram18k;
    else if (metal === "silver") perGram = rates.silver.pricePerGram;

    const base = perGram * g;
    return includeGst ? base * 1.03 : base;
  }

  calculateCustomBreakdown({ grams = 1, metal = "24k", rates, makingChargePct = 0 }) {
    if (!rates || !rates.gold) return null;
    const g = Math.max(0, parseFloat(grams) || 0);

    let perGram = rates.gold.pricePerGram24k;
    if (metal === "22k") perGram = rates.gold.pricePerGram22k;
    else if (metal === "18k") perGram = rates.gold.pricePerGram18k;
    else if (metal === "silver") perGram = rates.silver.pricePerGram;

    const basePrice = perGram * g;
    const makingCharges = basePrice * (makingChargePct / 100);
    const subtotal = basePrice + makingCharges;
    const gstAmount = subtotal * 0.03;
    const totalWithGst = subtotal + gstAmount;

    return {
      metal,
      grams: g,
      pricePerGram: perGram,
      basePrice,
      makingCharges,
      subtotal,
      gstAmount,
      totalWithGst,
    };
  }
}

export const bullionService = new BullionService();
