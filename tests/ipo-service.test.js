import test from "node:test";
import assert from "node:assert";
import { IpoService } from "../src/services/ipo-service.js";

test("IPO Service - Normalization of Mainboard IPO with positive GMP", () => {
  const service = new IpoService();
  const rawRow = {
    id: 1416,
    name: "HD Fire Protect Ltd (MAINBOARD)",
    type: "EQ",
    is_new_sme: 0,
    lot_size: 55,
    min_price: 258,
    max_price: 271,
    open: "2026-10-13",
    close: "2026-10-15",
    premium: 86,
    issue_size: "712.13",
    current_status: "upcoming",
    slug: "hd-fire-protect-ltd",
    icon_url: "https://assets.ipopremium.in/images/ipo/1416.png",
  };

  const today = "2026-10-12";
  const normalized = service.normalizeIpoPremium(rawRow, "upcoming", today, null);

  assert.strictEqual(normalized.name, "HD Fire Protect Ltd");
  assert.strictEqual(normalized.board, "Mainboard");
  assert.strictEqual(normalized.status, "upcoming");
  assert.strictEqual(normalized.price, "₹258–₹271");
  assert.strictEqual(normalized.lotSize, 55);
  assert.strictEqual(normalized.issueSize, "₹712.13 Cr");
  assert.strictEqual(normalized.gmp, "₹86 (+31.7%)");
  assert.strictEqual(normalized.rawGmp, 86);
  assert.strictEqual(normalized.symbol, "HDFIRE");
  assert.strictEqual(normalized.iconUrl, "https://assets.ipopremium.in/images/ipo/1416.png");
});

test("IPO Service - Normalization of SME IPO with 0 GMP", () => {
  const service = new IpoService();
  const rawRow = {
    id: 1419,
    name: "Vaibhav Vyapaar  Ltd (NSE SME)",
    type: "SME",
    is_new_sme: 1,
    lot_size: 2000,
    min_price: 51,
    max_price: 54,
    open: "2026-10-13",
    close: "2026-10-15",
    premium: 0,
    issue_size: "42.09",
    current_status: "upcoming",
    slug: "vaibhav-vyapaar-ltd",
  };

  const today = "2026-10-12";
  const normalized = service.normalizeIpoPremium(rawRow, "upcoming", today, null);

  assert.strictEqual(normalized.name, "Vaibhav Vyapaar Ltd");
  assert.strictEqual(normalized.board, "SME");
  assert.strictEqual(normalized.price, "₹51–₹54");
  assert.strictEqual(normalized.gmp, "₹0 (0%)");
  assert.strictEqual(normalized.rawGmp, 0);
  assert.strictEqual(normalized.lotSize, 2000);
});

test("IPO Service - Status determination across dates", () => {
  const service = new IpoService();
  const today = "2026-10-14";

  // Case 1: Open today (open 13th, closes 15th)
  const openRow = {
    name: "Open Company",
    open: "2026-10-13",
    close: "2026-10-15",
    current_status: "upcoming", // even if upstream says upcoming, date means open
  };
  const normOpen = service.normalizeIpoPremium(openRow, "upcoming", today, null);
  assert.strictEqual(normOpen.status, "open");

  // Case 2: Upcoming (opens 15th)
  const upRow = {
    name: "Future Company",
    open: "2026-10-15",
    close: "2026-10-18",
    current_status: "upcoming",
  };
  const normUp = service.normalizeIpoPremium(upRow, "upcoming", today, null);
  assert.strictEqual(normUp.status, "upcoming");

  // Case 3: Closed (closed 10th)
  const closedRow = {
    name: "Past Company",
    open: "2026-10-06",
    close: "2026-10-10",
    current_status: "closed",
  };
  const normClosed = service.normalizeIpoPremium(closedRow, "closed", today, null);
  assert.strictEqual(normClosed.status, "closed");
});

test("IPO Service - Symbol derivation from market link and slug", () => {
  const service = new IpoService();

  // From market_link
  const symbolFromMarket = service.deriveSymbol(
    { market_link: "https://dash.ipopremium.in/live/RKFAL-ST" },
    "R.K. Fashion",
  );
  assert.strictEqual(symbolFromMarket, "RKFAL");

  // From slug
  const symbolFromSlug = service.deriveSymbol(
    { slug: "paras-healthcare-limited" },
    "Paras Healthcare",
  );
  assert.strictEqual(symbolFromSlug, "PARASHEALT");

  // From clean name fallback
  const symbolFromName = service.deriveSymbol({}, "Milestone Technologies");
  assert.strictEqual(symbolFromName, "MILESTONET");
});

test("IPO Service - GMP mapping from standalone GMP endpoint", () => {
  const service = new IpoService();
  const rawRow = {
    id: 999,
    name: "Sample IPO",
    max_price: 100,
    premium: 0, // row has stale premium 0
  };

  const gmpMap = new Map();
  gmpMap.set(999, { id: 999, premium: 25 }); // fresh premium is 25

  const normalized = service.normalizeIpoPremium(rawRow, "upcoming", "2026-10-12", gmpMap);
  assert.strictEqual(normalized.gmp, "₹25 (+25.0%)");
  assert.strictEqual(normalized.rawGmp, 25);
});

test("IPO Service - Sorting: Open first, then upcoming, then closed", () => {
  const service = new IpoService();
  const list = [
    { name: "Closed B", status: "closed", closeDate: "2026-10-05" },
    { name: "Upcoming Late", status: "upcoming", openDate: "2026-10-20" },
    { name: "Open A", status: "open", openDate: "2026-10-12", closeDate: "2026-10-14" },
    { name: "Closed A", status: "closed", closeDate: "2026-10-09" },
    { name: "Upcoming Early", status: "upcoming", openDate: "2026-10-14" },
  ];

  const sorted = service.sortIpos(list);
  assert.strictEqual(sorted[0].name, "Open A");
  assert.strictEqual(sorted[1].name, "Upcoming Early");
  assert.strictEqual(sorted[2].name, "Upcoming Late");
  assert.strictEqual(sorted[3].name, "Closed A"); // more recent close date first
  assert.strictEqual(sorted[4].name, "Closed B");
});

test("IPO Service - Handles missing/tentative fields cleanly", () => {
  const service = new IpoService();
  const rawRow = {
    id: 1001,
    name: "Tentative IPO (MAINBOARD)",
    lot_size: 0,
    min_price: 0,
    max_price: 0,
    open: null,
    close: null,
    issue_size: "0.00",
    premium: null,
    subscription: "Please update your app",
  };

  const normalized = service.normalizeIpoPremium(rawRow, "upcoming", "2026-10-12", null);
  assert.strictEqual(normalized.price, "—");
  assert.strictEqual(normalized.lotSize, 0);
  assert.strictEqual(normalized.issueSize, "—");
  assert.strictEqual(normalized.gmp, "—");
  assert.strictEqual(normalized.subscription, "—");
  assert.strictEqual(normalized.openDate, "");
  assert.strictEqual(normalized.closeDate, "");
});

test("IPO Service - Retains detail fields and calculations for detail view", () => {
  const service = new IpoService();
  const rawRow = {
    id: 1406,
    name: "R.K.Fashion Accessories Ltd. (NSE SME)",
    type: "SME",
    is_new_sme: 1,
    lot_size: 1600,
    min_price: 77,
    max_price: 82,
    open: "2026-10-05",
    close: "2026-10-07",
    start_time: "10:00:00",
    end_time: "17:00:00",
    allotment_date: "2026-10-08",
    listing_date: "2026-10-12",
    nse_listing_price: "80.00",
    nse_ltp: 76,
    allotment_link: "Https://ipo.cameoindia.com/",
    market_link: "https://dash.ipopremium.in/live/RKFAL-ST",
    premium: 1.5,
    issue_size: "34.99",
    current_status: "closed",
    listing_price: "80.00",
    slug: "rkfashion-accessories-ltd",
  };

  const normalized = service.normalizeIpoPremium(rawRow, "closed", "2026-10-12", null);
  assert.strictEqual(normalized.allotmentDate, "2026-10-08");
  assert.strictEqual(normalized.listingDate, "2026-10-12");
  assert.strictEqual(normalized.listingPrice, "₹80.00");
  assert.strictEqual(normalized.nseListingPrice, "80.00");
  assert.strictEqual(normalized.nseLtp, 76);
  assert.strictEqual(normalized.allotmentLink, "Https://ipo.cameoindia.com/");
  assert.strictEqual(normalized.marketLink, "https://dash.ipopremium.in/live/RKFAL-ST");
  assert.strictEqual(normalized.startTime, "10:00:00");
  assert.strictEqual(normalized.endTime, "17:00:00");
  assert.ok(normalized.rawRow);

  // Financial calculations
  const minInv = normalized.lotSize * normalized.maxPrice;
  assert.strictEqual(minInv, 131200); // 1600 * 82 = ₹1,31,200
  const maxLots = Math.max(1, Math.floor(200000 / minInv));
  assert.strictEqual(maxLots, 1); // 1 lot max under ₹2L
});

test("IPO Service - Persists and restores IPO filters", async () => {
  const { getIpoFilters, saveIpoFilters } = await import("../src/services/storage.js");

  // Save Mainboard filter
  await saveIpoFilters({ board: "Mainboard" });
  let filters = await getIpoFilters();
  assert.strictEqual(filters.board, "Mainboard");
  assert.strictEqual(filters.status, "all");

  // Save status filter
  await saveIpoFilters({ status: "open" });
  filters = await getIpoFilters();
  assert.strictEqual(filters.board, "Mainboard");
  assert.strictEqual(filters.status, "open");

  // Switch to SME
  await saveIpoFilters({ board: "SME" });
  filters = await getIpoFilters();
  assert.strictEqual(filters.board, "SME");
  assert.strictEqual(filters.status, "open");

  // Reset to default
  await saveIpoFilters({ board: "all", status: "all" });
  filters = await getIpoFilters();
  assert.strictEqual(filters.board, "all");
  assert.strictEqual(filters.status, "all");
});



test("IPO Service - Matches NSE issue by company name and fills subscription", () => {
  const service = new IpoService();
  const ipo = service.normalizeIpoPremium(
    {
      id: 1407,
      name: "EAAA India Alternatives Ltd (MAINBOARD)",
      max_price: 1665,
      open: "2026-10-26",
      close: "2026-10-28",
      subscription: "Please update your app",
      slug: "eaaa-india-alternatives-ltd",
    },
    "upcoming",
    "2026-10-26",
    null,
  );
  const nseIssues = [
    { companyName: "Some Other Company Limited", symbol: "OTHER", noOfTime: "3.1" },
    {
      companyName: "EAAA India Alternatives Limited",
      symbol: "EDELALTS",
      series: "EQ",
      category: "Total",
      noOfTime: "0.0797651331664303",
    },
  ];

  service.applyNseIssue(ipo, nseIssues);
  assert.strictEqual(ipo.nseSymbol, "EDELALTS");
  assert.strictEqual(ipo.subscription, "0.08x");
});

test("IPO Service - Normalizes NSE category-wise subscription", () => {
  const service = new IpoService();
  const payload = {
    updateTime: "26-Oct-2026 17:00:00",
    dataList: [
      { srNo: "1", category: "Qualified Institutional Buyers(QIBs)", noOfShareOffered: "1,000,000", noOfSharesBid: "2,500,000", noOfTotalMeant: "2.50" },
      { srNo: "2", category: "Non Institutional Investors(NIIs)", noOfShareOffered: "750000", noOfSharesBid: "750000", noOfTotalMeant: "1.00" },
      { srNo: "2(a)", category: "Bid amount of more than Ten Lakh Rupees", noOfShareOffered: "500000", noOfSharesBid: "400000" },
      { srNo: "2(b)", category: "Bid amount of more than Two Lakh Rupees upto Ten Lakh Rupees", noOfShareOffered: "250000", noOfSharesBid: "350000", noOfTotalMeant: "1.40" },
      { srNo: "3", category: "Retail Individual Investors(RIIs)", noOfShareOffered: "1750000", noOfSharesBid: "875000", noOfTotalMeant: "0.50" },
      { srNo: null, category: "Total", noOfShareOffered: "3500000", noOfSharesBid: "4125000", noOfTotalMeant: "1.18" },
    ],
  };

  const result = service.normalizeNseSubscription(payload, "TEST");
  assert.strictEqual(result.symbol, "TEST");
  assert.strictEqual(result.updatedAt, "26-Oct-2026 17:00:00");
  assert.strictEqual(result.categories.length, 5);
  assert.strictEqual(result.total.times, 1.18);
  assert.strictEqual(result.hasApplications, false);

  const [qib, nii, bnii, snii, retail] = result.categories;
  assert.strictEqual(qib.label, "QIB");
  assert.strictEqual(qib.offered, 1000000);
  assert.strictEqual(qib.times, 2.5);
  assert.strictEqual(nii.label, "NII (HNI)");
  assert.strictEqual(nii.isSub, false);
  assert.strictEqual(bnii.label, "bNII (> ₹10L)");
  assert.strictEqual(bnii.isSub, true);
  assert.strictEqual(bnii.times, 0.8); // derived from bid / offered
  assert.strictEqual(snii.label, "sNII (₹2L–₹10L)");
  assert.strictEqual(retail.label, "Retail (RII)");
});
