/**
 * IPO Data Service backed by IPO Premium (https://www.ipopremium.in/ipo).
 * Provides live IPO tracking, price bands, issue sizes, allotment dates,
 * and real-time Grey Market Premium (GMP) with estimated listing gains.
 * Includes NSE endpoints as an exchange fallback.
 */

import { cache } from "./cache.js";
import { CACHE_TTLS } from "../utils/constants.js";

const IPO_PREMIUM_ENDPOINTS = {
  list: "https://www.ipopremium.in/api/ipo/list",
  closed: "https://www.ipopremium.in/api/ipo/closed",
  gmp: "https://www.ipopremium.in/api/gmp",
};

const NSE_IPO_ENDPOINTS = {
  open: "https://www.nseindia.com/api/ipo-current-issue",
  upcoming: "https://www.nseindia.com/api/ipo-upcoming-issue",
  closed: "https://www.nseindia.com/api/ipo-history",
};

// Category-wise bid details (QIB / NII / Retail ...) for a single NSE symbol
const NSE_SUBSCRIPTION_ENDPOINT = "https://www.nseindia.com/api/ipo-active-category";

const IPO_CACHE_KEY = "ipo_premium_data";
const IPO_CACHE_TTL = CACHE_TTLS?.IPO_MS ?? 5 * 60 * 1000;
const SUBSCRIPTION_CACHE_TTL = 2 * 60 * 1000;

export class IpoService {
  /**
   * Fetches normalized IPOs from IPO Premium (or fallback exchange).
   * @param {Object} [options]
   * @param {boolean} [options.forceRefresh=false]
   * @returns {Promise<Array<Object>>}
   */
  async getIpos({ forceRefresh = false } = {}) {
    if (forceRefresh) {
      cache.delete(IPO_CACHE_KEY);
    }

    return cache.getOrFetch(IPO_CACHE_KEY, IPO_CACHE_TTL, async () => {
      try {
        return await this.fetchFromIpoPremium();
      } catch (err) {
        console.warn("IPO Premium fetch failed, attempting NSE fallback:", err);
        return await this.fetchFromNse();
      }
    });
  }

  /**
   * Primary fetcher using IPO Premium REST APIs
   */
  async fetchFromIpoPremium() {
    const [listRes, closedRes, gmpRes, nseRes] = await Promise.allSettled([
      fetch(IPO_PREMIUM_ENDPOINTS.list, {
        headers: { accept: "application/json" },
      }),
      fetch(IPO_PREMIUM_ENDPOINTS.closed, {
        headers: { accept: "application/json" },
      }),
      fetch(IPO_PREMIUM_ENDPOINTS.gmp, {
        headers: { accept: "application/json" },
      }),
      // IPO Premium hides subscription data ("Please update your app"), so
      // live subscription totals come from NSE instead.
      this.getNseIssues("open"),
    ]);
    const nseIssues = nseRes.status === "fulfilled" ? nseRes.value : [];

    const gmpMap = new Map();
    if (gmpRes.status === "fulfilled" && gmpRes.value.ok) {
      try {
        const gmps = await gmpRes.value.json();
        if (Array.isArray(gmps)) {
          gmps.forEach((g) => {
            if (g && g.id != null) gmpMap.set(Number(g.id), g);
          });
        }
      } catch (e) {
        console.warn("Failed to parse GMP data:", e);
      }
    }

    let activeItems = [];
    if (listRes.status === "fulfilled" && listRes.value.ok) {
      try {
        const json = await listRes.value.json();
        activeItems = Array.isArray(json) ? json : json?.data || [];
      } catch (e) {
        console.warn("Failed to parse IPO active list:", e);
      }
    }

    let closedItems = [];
    if (closedRes.status === "fulfilled" && closedRes.value.ok) {
      try {
        const json = await closedRes.value.json();
        closedItems = Array.isArray(json) ? json : json?.data || [];
      } catch (e) {
        console.warn("Failed to parse IPO closed list:", e);
      }
    }

    if (activeItems.length === 0 && closedItems.length === 0) {
      throw new Error("IPO Premium data is temporarily unavailable");
    }

    const today = this.getTodayIst();
    const rows = [
      ...activeItems.map((r) => this.normalizeIpoPremium(r, "upcoming", today, gmpMap)),
      ...closedItems.map((r) => this.normalizeIpoPremium(r, "closed", today, gmpMap)),
    ];

    // Deduplicate by ID or symbol
    const unique = new Map();
    for (const ipo of rows) {
      const key = ipo.id != null ? `id-${ipo.id}` : `${ipo.symbol}-${ipo.status}`;
      if (!unique.has(key)) {
        unique.set(key, ipo);
      }
    }

    unique.forEach((ipo) => this.applyNseIssue(ipo, nseIssues));

    return this.sortIpos(Array.from(unique.values()));
  }

  /**
   * Normalizes an IPO Premium row to unified schema
   */
  normalizeIpoPremium(row, defaultStatus, today, gmpMap) {
    const rawName = String(row.name || "Unnamed IPO").trim();
    // Clean "(MAINBOARD)", "(NSE SME)", "(BSE SME)", "(SME)" from title
    const name = rawName
      .replace(/\s*\((?:MAINBOARD|BSE\s+SME|NSE\s+SME|SME)\)/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    // Board classification
    const boardType = String(row.type || "").toUpperCase();
    const isSme =
      row.is_new_sme === 1 ||
      boardType.includes("SME") ||
      /\bSME\b/i.test(rawName);
    const board = isSme ? "SME" : "Mainboard";

    const openDate = row.open || "";
    const closeDate = row.close || "";
    const allotmentDate = row.allotment_date || "";
    const listingDate = row.listing_date || "";

    // Status: upcoming, open, closed
    let status = defaultStatus || row.current_status || "upcoming";
    if (row.current_status === "closed" || (closeDate && closeDate < today)) {
      status = "closed";
    } else if (
      row.current_status === "open" ||
      (openDate && openDate <= today && (!closeDate || closeDate >= today))
    ) {
      status = "open";
    } else if (openDate && openDate > today) {
      status = "upcoming";
    }

    // Symbol derivation
    const symbol = this.deriveSymbol(row, name);

    // Price band
    const minPrice = Number(row.min_price) || 0;
    const maxPrice = Number(row.max_price) || 0;
    let price = "—";
    if (minPrice > 0 && maxPrice > 0) {
      price = minPrice === maxPrice ? `₹${minPrice}` : `₹${minPrice}–₹${maxPrice}`;
    } else if (maxPrice > 0) {
      price = `₹${maxPrice}`;
    } else if (minPrice > 0) {
      price = `₹${minPrice}`;
    }

    const lotSize = Number(row.lot_size) || 0;

    // Issue size
    let issueSize = "—";
    const rawIssueSize = parseFloat(row.issue_size);
    if (!Number.isNaN(rawIssueSize) && rawIssueSize > 0) {
      issueSize = `₹${rawIssueSize.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} Cr`;
    }

    // GMP and estimated listing gain calculation
    const gmpInfo = gmpMap?.get(Number(row.id));
    const premiumVal =
      gmpInfo && typeof gmpInfo.premium === "number" ? gmpInfo.premium : row.premium;
    const premium =
      typeof premiumVal === "number" ? premiumVal : parseFloat(premiumVal);

    let gmp = "—";
    let rawGmp = null;
    if (Number.isFinite(premium)) {
      rawGmp = premium;
      if (maxPrice > 0 && premium > 0) {
        const gainPercent = ((premium / maxPrice) * 100).toFixed(1);
        gmp = `₹${premium} (+${gainPercent}%)`;
      } else if (maxPrice > 0 && premium < 0) {
        const lossPercent = ((premium / maxPrice) * 100).toFixed(1);
        gmp = `₹${premium} (${lossPercent}%)`;
      } else if (premium !== 0) {
        gmp = `₹${premium}`;
      } else {
        gmp = "₹0 (0%)";
      }
    }

    // Subscription
    let subscription = "—";
    if (
      row.subscription &&
      !String(row.subscription).toLowerCase().includes("please update")
    ) {
      const numericSub = parseFloat(row.subscription);
      if (Number.isFinite(numericSub)) {
        subscription = `${numericSub.toFixed(2)}x`;
      } else {
        subscription = String(row.subscription);
      }
    }

    return {
      id: row.id,
      name,
      fullName: rawName,
      symbol,
      board,
      status,
      openDate,
      closeDate,
      allotmentDate,
      listingDate,
      listingPrice: row.listing_price ? `₹${row.listing_price}` : null,
      price,
      minPrice,
      maxPrice,
      lotSize,
      issueSize,
      gmp,
      rawGmp,
      subscription,
      iconUrl: row.icon_url || null,
      allotmentLink: row.allotment_link || null,
      marketLink: row.market_link || null,
      gmpUpdatedAt: row.premium_last_updated_at || null,
      startTime: row.start_time || "10:00:00",
      endTime: row.end_time || "17:00:00",
      nseListingPrice: row.nse_listing_price || null,
      bseListingPrice: row.bse_listing_price || null,
      nseLtp: row.nse_ltp != null ? Number(row.nse_ltp) : null,
      bseLtp: row.bse_ltp != null ? Number(row.bse_ltp) : null,
      isPreApply: Boolean(row.is_pre_apply),
      slug: row.slug || "",
      rawRow: row,
    };
  }

  /**
   * Derives a clean exchange symbol / ticker
   */
  deriveSymbol(row, cleanName) {
    if (row.market_link) {
      const match = String(row.market_link).match(/\/live\/([A-Za-z0-9_-]+)/);
      if (match) {
        return match[1].replace(/-(?:ST|SM|EQ|BE)$/i, "");
      }
    }

    if (row.slug) {
      const cleanSlug = row.slug
        .replace(/-(?:limited|ltd)$/i, "")
        .replace(/[^a-zA-Z0-9-]/g, "");
      const parts = cleanSlug.split("-").filter(Boolean);
      if (parts.length === 1) {
        return parts[0].toUpperCase();
      }
      if (parts.length >= 2) {
        // e.g. hd-fire-protect -> HDFIRE
        return (parts[0] + parts[1]).slice(0, 10).toUpperCase();
      }
    }

    return cleanName
      .replace(/[^A-Z0-9]+/gi, "")
      .slice(0, 10)
      .toUpperCase();
  }

  /**
   * Sorts IPOs: Open first, then upcoming (by open date asc), then closed (by close date desc)
   */
  sortIpos(ipos) {
    return ipos.sort((a, b) => {
      const statusOrder = { open: 0, upcoming: 1, closed: 2 };
      const orderA = statusOrder[a.status] ?? 3;
      const orderB = statusOrder[b.status] ?? 3;
      if (orderA !== orderB) return orderA - orderB;

      if (a.status === "upcoming") {
        if (!a.openDate) return 1;
        if (!b.openDate) return -1;
        return a.openDate.localeCompare(b.openDate);
      }
      if (a.status === "closed") {
        return (b.closeDate || "").localeCompare(a.closeDate || "");
      }
      return (a.closeDate || "").localeCompare(b.closeDate || "");
    });
  }

  /**
   * Returns current date in IST (Asia/Kolkata) as YYYY-MM-DD
   */
  getTodayIst() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }

  /* ========================================================================
     NSE subscription data (overall + category-wise)
     ======================================================================== */

  /**
   * Raw NSE issue rows ("open" = ipo-current-issue, "closed" = ipo-history).
   * Errors resolve to an empty list so callers can treat NSE as optional.
   */
  async getNseIssues(kind) {
    return cache.getOrFetch(`nse_ipo_issues_${kind}`, SUBSCRIPTION_CACHE_TTL, async () => {
      try {
        const response = await fetch(NSE_IPO_ENDPOINTS[kind], {
          cache: "no-store",
          headers: { accept: "application/json, text/plain, */*" },
          referrer: "https://www.nseindia.com/",
        });
        if (!response.ok) return [];
        return this.extractNseRows(await response.json());
      } catch (err) {
        console.warn(`NSE ${kind} IPO list unavailable:`, err);
        return [];
      }
    });
  }

  /**
   * Strips legal suffixes/punctuation so "EAAA India Alternatives Ltd" and
   * "EAAA India Alternatives Limited" compare equal.
   */
  normalizeCompanyName(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/\([^)]*\)/g, " ")
      .replace(/\b(?:limited|ltd|private|pvt)\b\.?/g, " ")
      .replace(/[^a-z0-9]+/g, "");
  }

  matchNseIssue(ipo, issues) {
    const target = this.normalizeCompanyName(ipo.name);
    if (!target) return null;
    return (
      issues.find((row) => {
        const candidate = this.normalizeCompanyName(
          this.pick(row, ["companyName", "company_name", "name", "issuerName"]),
        );
        if (!candidate) return false;
        if (candidate === target) return true;
        const [shorter, longer] =
          candidate.length < target.length ? [candidate, target] : [target, candidate];
        return shorter.length >= 6 && longer.startsWith(shorter);
      }) || null
    );
  }

  /**
   * Attaches the NSE symbol and overall subscription (x times) to an IPO.
   */
  applyNseIssue(ipo, issues) {
    const match = this.matchNseIssue(ipo, issues);
    if (!match) return ipo;
    ipo.nseSymbol = this.pick(match, ["symbol", "companySymbol"]) || null;
    ipo.nseSeries = match.series || null;
    const times = this.parseNumber(match.noOfTime);
    if (ipo.subscription === "—" && times != null) {
      ipo.subscription = `${times.toFixed(2)}x`;
    }
    return ipo;
  }

  async resolveNseSymbol(ipo) {
    if (ipo.nseSymbol) return ipo.nseSymbol;
    for (const kind of ["open", "closed"]) {
      const match = this.matchNseIssue(ipo, await this.getNseIssues(kind));
      if (match) return this.pick(match, ["symbol", "companySymbol"]) || null;
    }
    return null;
  }

  /**
   * Category-wise subscription for one IPO from NSE.
   * @returns {Promise<Object|null>} null when the issue is not listed on NSE
   */
  async getSubscriptionDetails(ipo, { forceRefresh = false } = {}) {
    const symbol = await this.resolveNseSymbol(ipo);
    if (!symbol) return null;

    const key = `nse_ipo_subscription_${symbol}`;
    if (forceRefresh) cache.delete(key);

    return cache.getOrFetch(key, SUBSCRIPTION_CACHE_TTL, async () => {
      const response = await fetch(
        `${NSE_SUBSCRIPTION_ENDPOINT}?symbol=${encodeURIComponent(symbol)}`,
        {
          cache: "no-store",
          headers: { accept: "application/json, text/plain, */*" },
          referrer: "https://www.nseindia.com/",
        },
      );
      if (!response.ok) {
        throw new Error(`NSE subscription request failed (${response.status})`);
      }
      return this.normalizeNseSubscription(await response.json(), symbol);
    });
  }

  normalizeNseSubscription(payload, symbol) {
    const rows = Array.isArray(payload)
      ? payload
      : payload?.dataList || this.extractNseRows(payload);

    const parsed = rows
      .map((row) => {
        const category = String(row?.category || "").trim();
        if (!category) return null;
        const offered = this.parseNumber(
          this.pick(row, ["noOfShareOffered", "noOfSharesOffered", "noOfShareReserved"]),
        );
        const bid = this.parseNumber(
          this.pick(row, ["noOfSharesBid", "noOfsharesBid", "noOfShareBid"]),
        );
        let times = this.parseNumber(
          this.pick(row, ["noOfTotalMeant", "noOfTime", "noOfTimes", "subscription"]),
        );
        if (times == null && offered > 0 && bid != null) times = bid / offered;
        const applications = this.parseNumber(
          this.pick(row, [
            "noOfApplications",
            "noOfApplication",
            "noOfApplicationsReceived",
            "applications",
          ]),
        );
        return {
          category,
          label: this.shortCategoryLabel(category),
          // Rows like "2(a)" / "2(b)" are NII sub-categories (sNII / bNII)
          isSub: /[a-z]/i.test(String(row.srNo || "")) || /^bid amount/i.test(category),
          isTotal: /^total/i.test(category),
          offered,
          bid,
          times,
          applications,
        };
      })
      .filter(Boolean);

    return {
      symbol,
      updatedAt: payload?.updateTime || payload?.timestamp || null,
      total: parsed.find((row) => row.isTotal) || null,
      categories: parsed.filter((row) => !row.isTotal),
      hasApplications: parsed.some((row) => row.applications != null),
    };
  }

  shortCategoryLabel(category) {
    if (/qualified|\bqib/i.test(category)) return "QIB";
    if (/two lakh.*ten lakh|2\s*lakh.*10\s*lakh/i.test(category)) return "sNII (₹2L–₹10L)";
    if (/(?:more than|above).*(?:ten|10)\s*lakh/i.test(category)) return "bNII (> ₹10L)";
    if (/non.?institutional|\bnii|\bhni/i.test(category)) return "NII (HNI)";
    if (/retail|\brii/i.test(category)) return "Retail (RII)";
    if (/employee/i.test(category)) return "Employee";
    if (/share\s*holder/i.test(category)) return "Shareholder";
    if (/policy\s*holder/i.test(category)) return "Policyholder";
    if (/anchor/i.test(category)) return "Anchor";
    if (/market maker/i.test(category)) return "Market Maker";
    if (/^total/i.test(category)) return "Total";
    return category;
  }

  parseNumber(value) {
    if (value === undefined || value === null || value === "") return null;
    const number = Number.parseFloat(String(value).replace(/,/g, ""));
    return Number.isFinite(number) ? number : null;
  }

  /**
   * Fallback fetcher for NSE endpoints
   */
  async fetchFromNse() {
    const results = await Promise.allSettled(
      Object.entries(NSE_IPO_ENDPOINTS).map(async ([status, endpoint]) => {
        const response = await fetch(endpoint, {
          cache: "no-store",
          headers: { accept: "application/json, text/plain, */*" },
          referrer: "https://www.nseindia.com/",
        });
        if (!response.ok) {
          throw new Error(`NSE IPO request failed (${response.status})`);
        }
        const payload = await response.json();
        return this.extractNseRows(payload).map((row) =>
          this.normalizeNse(row, status),
        );
      }),
    );

    const rows = results
      .filter((result) => result.status === "fulfilled")
      .flatMap((result) => result.value);
    if (rows.length === 0) {
      throw new Error("IPO data is temporarily unavailable. Please retry shortly.");
    }

    const unique = new Map();
    rows.forEach((ipo) => unique.set(`${ipo.symbol}-${ipo.status}`, ipo));
    return this.sortIpos(Array.from(unique.values()));
  }

  extractNseRows(payload) {
    if (Array.isArray(payload)) return payload;
    for (const key of ["data", "records", "ipoData", "items"]) {
      if (Array.isArray(payload?.[key])) return payload[key];
    }
    return [];
  }

  normalizeNse(row, status) {
    const name =
      this.pick(row, ["companyName", "company_name", "name", "issuerName"]) ||
      "Unnamed IPO";
    const symbol =
      this.pick(row, ["symbol", "companySymbol", "securityName"]) ||
      name.replace(/[^A-Z0-9]+/gi, "").toUpperCase();
    const boardValue = String(
      this.pick(row, [
        "marketType",
        "ipoType",
        "series",
        "category",
        "board",
      ]) || "",
    ).toUpperCase();
    const board =
      boardValue.includes("SME") || boardValue.includes("EMERGE")
        ? "SME"
        : "Mainboard";
    const openDate = this.formatNseDate(
      this.pick(row, [
        "issueStartDate",
        "issue_start_date",
        "openDate",
        "startDate",
      ]),
    );
    const closeDate = this.formatNseDate(
      this.pick(row, [
        "issueEndDate",
        "issue_end_date",
        "closeDate",
        "endDate",
      ]),
    );
    const lower = this.pick(row, [
      "priceFrom",
      "price_from",
      "floorPrice",
      "minPrice",
    ]);
    const upper = this.pick(row, [
      "priceTo",
      "price_to",
      "capPrice",
      "maxPrice",
    ]);
    const rawPrice = this.pick(row, [
      "issuePrice",
      "issue_price",
      "price",
      "priceBand",
    ]);
    const price = this.formatNsePrice(lower, upper, rawPrice);
    const subscription =
      this.pick(row, [
        "subscription",
        "subscriptionRate",
        "subscribed",
        "noOfTime",
      ]) || "—";

    return {
      name,
      symbol,
      nseSymbol: symbol,
      board,
      status,
      openDate,
      closeDate,
      price,
      lotSize: Number(
        this.pick(row, ["lotSize", "lot_size", "marketLot"]) || 0,
      ),
      issueSize: this.formatNseIssueSize(row, lower, upper, rawPrice),
      gmp: "—",
      rawGmp: null,
      subscription: this.formatNseSubscription(subscription),
    };
  }

  pick(row, keys) {
    return keys
      .map((key) => row?.[key])
      .find((value) => value !== undefined && value !== null && value !== "");
  }

  formatNsePrice(lower, upper, rawPrice) {
    if (lower && upper && String(lower) !== String(upper))
      return `₹${lower}–₹${upper}`;
    if (!rawPrice) return "—";
    const values = String(rawPrice).match(/[\d,]+(?:\.\d+)?/g);
    if (!values) return "—";
    const cleanValues = values.map((value) => value.replace(/,/g, ""));
    return cleanValues.length > 1
      ? `₹${cleanValues[0]}–₹${cleanValues[1]}`
      : `₹${cleanValues[0]}`;
  }

  formatNseIssueSize(row, lower, upper, rawPrice) {
    const rawIssueSize = this.pick(row, [
      "issueSize",
      "issue_size",
      "issueAmount",
      "totalIssueSize",
    ]);
    if (!rawIssueSize) return "—";
    if (/[₹]|\b(?:cr|crore)\b/i.test(String(rawIssueSize)))
      return String(rawIssueSize);

    const shares = Number(String(rawIssueSize).replace(/,/g, ""));
    const priceValues = String(lower || upper || rawPrice || "").match(
      /[\d,]+(?:\.\d+)?/g,
    );
    const prices =
      priceValues
        ?.map((value) => Number(value.replace(/,/g, "")))
        .filter(Number.isFinite) || [];
    if (Number.isFinite(shares) && shares > 0 && prices.length > 0) {
      const averagePrice =
        prices.reduce((sum, price) => sum + price, 0) / prices.length;
      return `₹${((shares * averagePrice) / 10000000).toFixed(2)} Cr`;
    }
    return "—";
  }

  formatNseDate(value) {
    if (!value) return "";
    const nseDate = String(value).match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
    if (nseDate) {
      const months = {
        jan: 0,
        feb: 1,
        mar: 2,
        apr: 3,
        may: 4,
        jun: 5,
        jul: 6,
        aug: 7,
        sep: 8,
        oct: 9,
        nov: 10,
        dec: 11,
      };
      const month = months[nseDate[2].toLowerCase()];
      if (month !== undefined)
        return `${nseDate[3]}-${String(month + 1).padStart(2, "0")}-${String(nseDate[1]).padStart(2, "0")}`;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? String(value)
      : parsed.toISOString().slice(0, 10);
  }

  formatNseSubscription(value) {
    if (value === "—") return "—";
    const numericValue = Number.parseFloat(value);
    if (Number.isFinite(numericValue)) return `${numericValue.toFixed(2)}x`;
    return String(value).includes("x") ? String(value) : `${value}x`;
  }
}

export const ipoService = new IpoService();
