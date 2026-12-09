/**
 * SIP & Mutual Funds View Component
 * Live SIP-eligible Mutual Funds browser with Groww-style filters,
 * Filtered Top-Funds Returns Graph, Live Scheme Details with interactive NAV Chart
 * (1M, 6M, 1Y, 3Y, 5Y, All), and interactive SIP Calculator with Wealth Growth Graph.
 */

import {
  sipService,
  calculateSipProjection,
  calculateLumpsumProjection,
  buildSipYearlySeries,
} from "../services/sip-service.js";
import { formatINR, formatISTTime } from "../utils/formatting.js";
import { getSipSettings, saveSipSettings } from "../services/storage.js";
import { debounce } from "../utils/debounce.js";

const PAGE_SIZE = 30;
const NAV_RANGES = [
  { label: "1M", months: 1 },
  { label: "6M", months: 6 },
  { label: "1Y", months: 12 },
  { label: "3Y", months: 36 },
  { label: "5Y", months: 60 },
  { label: "All", months: 300 },
];

export class SipViewComponent {
  constructor(container) {
    this.container = container;
    this.funds = [];
    this.loading = false;
    this.hasLoaded = false;
    this.error = "";
    this.activeTab = "explore"; // 'explore' | 'calc'
    this.showMoreFilters = false;
    this.showFilterGraph = true;
    this.filterGraphMetric = "return3y"; // 'return1y' | 'return3y' | 'return5y'
    this.visibleLimit = PAGE_SIZE;

    this.filters = {
      search: "",
      category: "all",
      subCategory: "all",
      risk: "all",
      minRating: "all",
      fundHouse: "all",
      maxMinSip: "all",
      indexOnly: false,
      sortBy: "return3y",
    };

    this.calc = {
      mode: "sip", // 'sip' | 'lumpsum'
      monthlyAmount: 5000,
      lumpsumAmount: 100000,
      annualRate: 12,
      years: 10,
      stepUpPct: 0,
      linkedFundName: "",
    };

    this.selectedFund = null;
    this.detailState = null; // { loading, error, data }
    this.navMonths = 12;
    this.navGraphState = null; // { loading, error, points, periodChangePct }
    this.navHoverIndex = null;
    this.growthHoverIndex = null;

    this.debouncedSearchSave = debounce((val) => {
      saveSipSettings({ search: val });
    }, 300);

    this.readyPromise = this.init();
  }

  async init() {
    try {
      const saved = await getSipSettings();
      if (saved) {
        if (saved.activeTab) this.activeTab = saved.activeTab;
        this.filters = {
          search: saved.search || "",
          category: saved.category || "all",
          subCategory: saved.subCategory || "all",
          risk: saved.risk || "all",
          minRating: saved.minRating || "all",
          fundHouse: saved.fundHouse || "all",
          maxMinSip: saved.maxMinSip || "all",
          indexOnly: Boolean(saved.indexOnly),
          sortBy: saved.sortBy || "return3y",
        };
        this.calc = {
          ...this.calc,
          mode: saved.calcMode || "sip",
          monthlyAmount: Number(saved.monthlyAmount) || 5000,
          lumpsumAmount: Number(saved.lumpsumAmount) || 100000,
          annualRate: 12,
          years: Number(saved.years) || 10,
          stepUpPct: 0,
        };
      }
    } catch (e) {
      console.warn("Failed to load SIP settings:", e);
    }

    this.render();
  }

  async load(forceRefresh = false) {
    await this.readyPromise;
    this.loading = true;
    this.error = "";
    this.render();

    try {
      this.funds = await sipService.getSipFunds({ forceRefresh });
      this.hasLoaded = true;
      this.error = "";
    } catch (err) {
      this.error = err.message || "Failed to fetch live SIP mutual funds.";
    } finally {
      this.loading = false;
      this.render();
    }
  }

  async openFundDetail(scheme) {
    if (!scheme?.searchId) return;
    this.selectedFund = scheme;
    this.detailState = { loading: true, error: "", data: null };
    this.navGraphState = { loading: true, error: "", points: [], periodChangePct: null };
    this.navHoverIndex = null;
    this.render();

    try {
      const data = await sipService.getSipDetails(scheme.searchId, {
        fallbackScheme: scheme,
      });
      if (this.selectedFund?.searchId !== scheme.searchId) return;

      this.detailState = { loading: false, error: "", data };
      this.render();

      const schemeCode = data?.schemeCode || scheme.schemeCode;
      if (schemeCode) {
        await this.loadNavGraph(schemeCode, this.navMonths);
      } else {
        this.navGraphState = { loading: false, error: "NAV history unavailable", points: [], periodChangePct: null };
        this.renderNavGraphSection();
      }
    } catch (err) {
      if (this.selectedFund?.searchId === scheme.searchId) {
        this.detailState = {
          loading: false,
          error: err.message || "Unable to fetch fund details.",
          data: null,
        };
        this.render();
      }
    }
  }

  async loadNavGraph(schemeCode, months = 12) {
    this.navMonths = months;
    this.navHoverIndex = null;
    this.navGraphState = { loading: true, error: "", points: [], periodChangePct: null };
    this.renderNavGraphSection();

    try {
      const res = await sipService.getSipNavGraph(schemeCode, months);
      if (this.selectedFund && (this.detailState?.data?.schemeCode || this.selectedFund.schemeCode) === schemeCode) {
        this.navGraphState = {
          loading: false,
          error: "",
          points: res.points,
          periodChangePct: res.periodChangePct,
        };
        this.renderNavGraphSection();
      }
    } catch (err) {
      this.navGraphState = {
        loading: false,
        error: err.message || "NAV chart unavailable",
        points: [],
        periodChangePct: null,
      };
      this.renderNavGraphSection();
    }
  }

  openCalculatorForFund({ name, rate, minSip }) {
    const cleanRate = Number(rate);
    this.calc.annualRate =
      Number.isFinite(cleanRate) && cleanRate > 0
        ? Math.min(40, Number(cleanRate.toFixed(1)))
        : 12;
    if (minSip && this.calc.monthlyAmount < minSip) {
      this.calc.monthlyAmount = minSip;
    }
    this.calc.linkedFundName = name || "";
    this.calc.mode = "sip";
    this.selectedFund = null;
    this.detailState = null;
    this.navGraphState = null;
    this.activeTab = "calc";
    saveSipSettings({
      activeTab: "calc",
      calcMode: "sip",
      annualRate: this.calc.annualRate,
      monthlyAmount: this.calc.monthlyAmount,
    });
    this.render();
  }

  getFilteredFunds() {
    return sipService.filterAndSortFunds(this.funds, this.filters);
  }

  render() {
    if (!this.container) return;

    if (this.selectedFund) {
      this.renderDetailView();
      return;
    }

    this.container.innerHTML = `
      <div class="sip-panel">
        <div class="sip-header">
          <div>
            <div class="sip-title-row">
              <span class="sip-icon">💰</span>
              <h2 class="sip-title">SIP & Mutual Funds</h2>
              <span class="sip-badge-live">LIVE · GROWW</span>
            </div>
            <p class="sip-subtitle">All Live SIP Schemes · Groww Filters · NAV &amp; Growth Graphs</p>
          </div>
          <button type="button" class="sip-refresh-btn" title="Refresh live SIP data">↻ Refresh</button>
        </div>

        <div class="sip-mode-tabs" role="tablist">
          <button type="button" class="sip-mode-btn ${this.activeTab === "explore" ? "active" : ""}" data-sip-tab="explore">
            📋 Explore SIPs ${this.funds.length ? `(${this.funds.length})` : ""}
          </button>
          <button type="button" class="sip-mode-btn ${this.activeTab === "calc" ? "active" : ""}" data-sip-tab="calc">
            🧮 SIP Calculator
          </button>
        </div>

        ${this.activeTab === "calc" ? this.renderCalculatorView() : this.renderExploreView()}
      </div>
    `;

    this.bindMainEvents();
    if (this.activeTab === "calc") {
      this.drawGrowthChart();
    }
  }

  renderExploreView() {
    if (this.error && this.funds.length === 0) {
      return `
        <div class="sip-error-card">
          <span class="sip-error-icon">⚠️</span>
          <div class="sip-error-title">Error Loading SIP Data</div>
          <div class="sip-error-detail">${this.escapeHtml(this.error)}</div>
          <button type="button" class="primary-btn sip-retry-btn">↻ Try Again</button>
        </div>
      `;
    }

    if ((this.loading || !this.hasLoaded) && this.funds.length === 0) {
      return `
        <div class="sip-empty">
          <div class="sip-spinner"></div>
          <span>Fetching live SIP mutual funds from Groww...</span>
        </div>
      `;
    }

    const opts = sipService.getFilterOptions(this.funds, this.filters.category);
    const filtered = this.getFilteredFunds();
    const visible = filtered.slice(0, this.visibleLimit);
    const activeFilterCount = this.countActiveFilters();

    return `
      <div class="sip-explore">
        <!-- Search -->
        <div class="sip-search-wrap">
          <span class="sip-search-icon">🔍</span>
          <input
            type="text"
            id="sip-search-input"
            class="sip-search-input"
            placeholder="Search SIP fund, AMC, manager (e.g. Parag Parikh, Nifty)..."
            value="${this.escapeHtml(this.filters.search)}"
            autocomplete="off"
          />
          ${this.filters.search ? `<button type="button" id="sip-search-clear" class="sip-search-clear" title="Clear">✕</button>` : ""}
        </div>

        <!-- Category Pills -->
        <div class="sip-cat-pills">
          <button type="button" class="sip-cat-pill ${this.filters.category === "all" ? "active" : ""}" data-sip-cat="all">All</button>
          ${opts.categories
            .map(
              (c) => `
              <button type="button" class="sip-cat-pill ${this.filters.category.toLowerCase() === c.toLowerCase() ? "active" : ""}" data-sip-cat="${this.escapeHtml(c)}">
                ${this.escapeHtml(c)}
              </button>`,
            )
            .join("")}
          <button type="button" class="sip-cat-pill index-pill ${this.filters.indexOnly ? "active" : ""}" id="sip-index-toggle" title="Show Index Funds only">
            Index Only
          </button>
        </div>

        <!-- Sub-category, Sort, Graph Toggle & More Filters -->
        <div class="sip-controls-row">
          <select id="sip-subcat-select" class="sip-select" title="Sub-Category">
            <option value="all">All Sub-Categories</option>
            ${opts.subCategories
              .map(
                (sc) => `
                <option value="${this.escapeHtml(sc)}" ${this.filters.subCategory === sc ? "selected" : ""}>
                  ${this.escapeHtml(sc)}
                </option>`,
              )
              .join("")}
          </select>

          <select id="sip-sort-select" class="sip-select" title="Sort By">
            <option value="return3y" ${this.filters.sortBy === "return3y" ? "selected" : ""}>Sort: 3Y Returns</option>
            <option value="return5y" ${this.filters.sortBy === "return5y" ? "selected" : ""}>Sort: 5Y Returns</option>
            <option value="return1y" ${this.filters.sortBy === "return1y" ? "selected" : ""}>Sort: 1Y Returns</option>
            <option value="aum" ${this.filters.sortBy === "aum" ? "selected" : ""}>Sort: Fund Size</option>
            <option value="rating" ${this.filters.sortBy === "rating" ? "selected" : ""}>Sort: Rating</option>
            <option value="minSip" ${this.filters.sortBy === "minSip" ? "selected" : ""}>Sort: Min SIP</option>
            <option value="popularity" ${this.filters.sortBy === "popularity" ? "selected" : ""}>Sort: Popularity</option>
          </select>

          <button type="button" id="sip-toggle-filter-graph" class="sip-more-btn ${this.showFilterGraph ? "active" : ""}" title="Toggle Filtered Returns Graph">
            📊
          </button>
          <button type="button" id="sip-more-filters-btn" class="sip-more-btn ${this.showMoreFilters || activeFilterCount > 0 ? "active" : ""}" title="More Filters">
            ⚙${activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
        </div>

        <!-- Expandable Groww Advanced Filters -->
        ${
          this.showMoreFilters
            ? `
            <div class="sip-advanced-filters">
              <div class="sip-adv-grid">
                <div class="sip-adv-field">
                  <label>Risk</label>
                  <select id="sip-risk-select" class="sip-select">
                    <option value="all">All Risk</option>
                    ${opts.risks
                      .map(
                        (r) =>
                          `<option value="${this.escapeHtml(r)}" ${this.filters.risk === r ? "selected" : ""}>${this.escapeHtml(r)}</option>`,
                      )
                      .join("")}
                  </select>
                </div>

                <div class="sip-adv-field">
                  <label>Rating</label>
                  <select id="sip-rating-select" class="sip-select">
                    <option value="all" ${this.filters.minRating === "all" ? "selected" : ""}>Any Rating</option>
                    <option value="5" ${this.filters.minRating === "5" ? "selected" : ""}>★ 5 Only</option>
                    <option value="4" ${this.filters.minRating === "4" ? "selected" : ""}>★ 4 &amp; Above</option>
                    <option value="3" ${this.filters.minRating === "3" ? "selected" : ""}>★ 3 &amp; Above</option>
                    <option value="2" ${this.filters.minRating === "2" ? "selected" : ""}>★ 2 &amp; Above</option>
                  </select>
                </div>

                <div class="sip-adv-field">
                  <label>Min SIP</label>
                  <select id="sip-minsip-select" class="sip-select">
                    <option value="all" ${this.filters.maxMinSip === "all" ? "selected" : ""}>Any Amount</option>
                    <option value="100" ${this.filters.maxMinSip === "100" ? "selected" : ""}>Up to ₹100</option>
                    <option value="500" ${this.filters.maxMinSip === "500" ? "selected" : ""}>Up to ₹500</option>
                    <option value="1000" ${this.filters.maxMinSip === "1000" ? "selected" : ""}>Up to ₹1,000</option>
                  </select>
                </div>

                <div class="sip-adv-field">
                  <label>Fund House (AMC)</label>
                  <select id="sip-amc-select" class="sip-select">
                    <option value="all">All AMCs (${opts.fundHouses.length})</option>
                    ${opts.fundHouses
                      .map(
                        (amc) =>
                          `<option value="${this.escapeHtml(amc)}" ${this.filters.fundHouse === amc ? "selected" : ""}>${this.escapeHtml(amc)}</option>`,
                      )
                      .join("")}
                  </select>
                </div>
              </div>
              <div class="sip-adv-actions">
                <button type="button" id="sip-clear-filters-btn" class="sip-clear-all-btn">Reset All Filters</button>
              </div>
            </div>
          `
            : ""
        }

        <!-- Filtered Returns Comparison Graph -->
        <div id="sip-filter-chart-root">
          ${this.showFilterGraph ? this.renderFilteredChartHtml(filtered) : ""}
        </div>

        <!-- Results Summary -->
        <div class="sip-results-meta">
          <span>Showing <strong>${visible.length}</strong> of <strong>${filtered.length}</strong> SIP funds</span>
          ${activeFilterCount > 0 ? `<button type="button" id="sip-inline-reset" class="sip-inline-reset">Clear filters</button>` : ""}
        </div>

        <!-- Funds List -->
        <div id="sip-funds-list" class="sip-funds-list">
          ${this.renderFundsListHtml(visible, filtered.length)}
        </div>
      </div>
    `;
  }

  renderFilteredChartHtml(filtered) {
    const metric = this.filterGraphMetric;
    const topFunds = filtered
      .filter((f) => f[metric] !== null && Number.isFinite(Number(f[metric])))
      .slice(0, 5);

    const maxAbs = Math.max(1, ...topFunds.map((f) => Math.abs(Number(f[metric]) || 0)));

    return `
      <div class="sip-filter-chart-card">
        <div class="sip-chart-hdr">
          <span class="sip-chart-title">Top Filtered SIP Returns</span>
          <div class="sip-chart-pills">
            <button type="button" class="sip-chart-pill ${metric === "return1y" ? "active" : ""}" data-graph-metric="return1y">1Y</button>
            <button type="button" class="sip-chart-pill ${metric === "return3y" ? "active" : ""}" data-graph-metric="return3y">3Y</button>
            <button type="button" class="sip-chart-pill ${metric === "return5y" ? "active" : ""}" data-graph-metric="return5y">5Y</button>
          </div>
        </div>
        ${
          topFunds.length === 0
            ? `<div class="sip-chart-empty-mini">No return data for current filter selection.</div>`
            : `<div class="sip-bars-list">
                ${topFunds
                  .map((f) => {
                    const val = Number(f[metric]);
                    const widthPct = Math.max(6, Math.round((Math.abs(val) / maxAbs) * 100));
                    const isNeg = val < 0;
                    const shortName = f.schemeName.replace(/\s+(Direct|Regular)\s+(Plan\s+)?Growth$/i, "");
                    return `
                      <button type="button" class="sip-bar-row" data-chart-fund="${this.escapeHtml(f.searchId)}" title="${this.escapeHtml(f.schemeName)} — click for live NAV graph & details">
                        <span class="sip-bar-label">${this.escapeHtml(shortName)}</span>
                        <span class="sip-bar-track">
                          <span class="sip-bar-fill ${isNeg ? "neg" : "pos"}" style="width: ${widthPct}%"></span>
                        </span>
                        <span class="sip-bar-val ${isNeg ? "price-down-txt" : "price-up-txt"}">${val >= 0 ? "+" : ""}${val.toFixed(1)}%</span>
                      </button>`;
                  })
                  .join("")}
              </div>`
        }
      </div>
    `;
  }

  renderFundsListHtml(visible, totalCount) {
    if (visible.length === 0) {
      return `
        <div class="sip-empty-filter">
          <span>No matching SIP mutual funds found.</span>
          <button type="button" id="sip-empty-reset" class="sip-clear-all-btn">Reset Filters</button>
        </div>
      `;
    }

    const cards = visible
      .map((f) => {
        const ret3y = this.formatRet(f.return3y);
        const ret1y = this.formatRet(f.return1y);
        const ret5y = this.formatRet(f.return5y);
        const starBadge = f.rating ? `<span class="sip-star-tag">★${f.rating}</span>` : "";

        return `
          <div class="sip-fund-card" data-search-id="${this.escapeHtml(f.searchId)}">
            <div class="sip-fund-top">
              <div class="sip-fund-info">
                <div class="sip-fund-name">${this.escapeHtml(f.schemeName)}</div>
                <div class="sip-fund-tags">
                  <span class="sip-tag-cat">${this.escapeHtml(f.category)}</span>
                  <span class="sip-tag-sub">${this.escapeHtml(f.subCategory)}</span>
                  ${f.risk ? `<span class="sip-tag-risk">${this.escapeHtml(f.risk)}</span>` : ""}
                  ${starBadge}
                </div>
              </div>
              <div class="sip-fund-main-ret ${ret3y.cls}">
                <span class="ret-val">${ret3y.text}</span>
                <span class="ret-lbl">3Y p.a.</span>
              </div>
            </div>

            <div class="sip-fund-bottom">
              <div class="sip-fund-metrics">
                <span>1Y: <strong class="${ret1y.cls}">${ret1y.text}</strong></span>
                <span>5Y: <strong class="${ret5y.cls}">${ret5y.text}</strong></span>
                <span>Min SIP: <strong>₹${f.minSip}</strong></span>
                <span>AUM: <strong>${this.formatAum(f.aum)}</strong></span>
              </div>
              <button type="button" class="sip-mini-calc-btn" data-calc-fund="${this.escapeHtml(f.searchId)}" title="Simulate SIP with this fund's return">
                🧮 Calc
              </button>
            </div>
          </div>
        `;
      })
      .join("");

    const loadMoreBtn =
      visible.length < totalCount
        ? `<button type="button" id="sip-load-more-btn" class="sip-load-more-btn">Load More (${totalCount - visible.length} remaining)</button>`
        : "";

    return `${cards}${loadMoreBtn}`;
  }

  renderDetailView() {
    const scheme = this.selectedFund;
    const state = this.detailState || { loading: true, error: "", data: null };
    const d = state.data;

    const rateForCalc =
      d?.sipReturns?.return3y ??
      d?.returns?.return3y ??
      d?.returns?.return5y ??
      scheme.return3y ??
      scheme.return1y ??
      12;

    this.container.innerHTML = `
      <div class="sip-detail-view">
        <div class="sip-detail-nav">
          <button type="button" id="sip-detail-back" class="sip-back-btn">← Back to SIPs</button>
          <button type="button" id="sip-detail-calc-btn" class="sip-detail-calc-cta">🧮 SIP Calculator</button>
        </div>

        <div class="sip-detail-hero">
          <h3 class="sip-detail-title">${this.escapeHtml(d?.schemeName || scheme.schemeName)}</h3>
          <div class="sip-detail-badges">
            <span class="sip-tag-cat">${this.escapeHtml(d?.category || scheme.category)}</span>
            <span class="sip-tag-sub">${this.escapeHtml(d?.subCategory || scheme.subCategory)}</span>
            ${d?.risk || scheme.risk ? `<span class="sip-tag-risk">${this.escapeHtml(d?.risk || scheme.risk)}</span>` : ""}
            ${d?.rating || scheme.rating ? `<span class="sip-star-tag">★${d?.rating || scheme.rating}</span>` : ""}
          </div>
          ${d?.fundHouse || scheme.fundHouse ? `<div class="sip-detail-amc">${this.escapeHtml(d?.fundHouse || scheme.fundHouse)}</div>` : ""}
        </div>

        ${
          state.loading
            ? `
            <div class="sip-empty">
              <div class="sip-spinner"></div>
              <span>Loading live NAV, graph, SIP XIRR returns &amp; holdings...</span>
            </div>`
            : state.error
              ? `
              <div class="sip-error-card">
                <span class="sip-error-icon">⚠️</span>
                <div class="sip-error-title">Could not load live fund details</div>
                <div class="sip-error-detail">${this.escapeHtml(state.error)}</div>
                <button type="button" id="sip-detail-retry" class="primary-btn">↻ Retry</button>
              </div>`
              : this.renderDetailBody(d, rateForCalc)
        }
      </div>
    `;

    this.bindDetailEvents(d, scheme, rateForCalc);
    if (d) {
      this.renderNavGraphSection();
    }
  }

  renderDetailBody(d, rateForCalc) {
    const r1d = this.formatRet(d.returns.return1d);
    const navStr = d.nav !== null ? formatINR(d.nav, { decimals: 4 }) : "—";

    const returnGrid = [
      { label: "1Y Return", val: d.returns.return1y },
      { label: "3Y CAGR", val: d.returns.return3y },
      { label: "5Y CAGR", val: d.returns.return5y },
      { label: "All Time", val: d.returns.sinceLaunch },
      { label: "1Y SIP XIRR", val: d.sipReturns.return1y },
      { label: "3Y SIP XIRR", val: d.sipReturns.return3y },
      { label: "5Y SIP XIRR", val: d.sipReturns.return5y },
      { label: "All SIP XIRR", val: d.sipReturns.sinceLaunch },
    ];

    return `
      <!-- Live NAV Bar -->
      <div class="sip-nav-card">
        <div>
          <span class="sip-nav-label">Live NAV ${d.navDate ? `(${this.escapeHtml(d.navDate)})` : ""}</span>
          <div class="sip-nav-val">${navStr}</div>
        </div>
        <div class="sip-nav-chg ${r1d.cls}">
          <span>1D Change</span>
          <strong>${r1d.text}</strong>
        </div>
      </div>

      <!-- Live NAV Chart with Timeframe Filters -->
      <div id="sip-nav-chart-root" class="sip-detail-section sip-nav-chart-card"></div>

      <!-- Returns & SIP XIRR Grid -->
      <div class="sip-detail-section">
        <div class="sip-section-hdr">Trailing &amp; Live SIP Returns (p.a.)</div>
        <div class="sip-returns-grid">
          ${returnGrid
            .map((item) => {
              const fmt = this.formatRet(item.val);
              return `
                <div class="sip-ret-cell">
                  <span class="ret-cell-lbl">${item.label}</span>
                  <strong class="${fmt.cls}">${fmt.text}</strong>
                </div>`;
            })
            .join("")}
        </div>
      </div>

      <!-- Key Fund Metrics -->
      <div class="sip-detail-section">
        <div class="sip-section-hdr">Fund Fundamentals &amp; Costs</div>
        <div class="sip-metrics-grid">
          <div class="sip-metric-item"><span>Min SIP</span><strong>${formatINR(d.minSip, { decimals: 0 })}</strong></div>
          <div class="sip-metric-item"><span>Min Lumpsum</span><strong>${formatINR(d.minLumpsum, { decimals: 0 })}</strong></div>
          <div class="sip-metric-item"><span>Fund Size (AUM)</span><strong>${this.formatAum(d.aum)}</strong></div>
          <div class="sip-metric-item"><span>Expense Ratio</span><strong>${d.expenseRatio !== null ? `${d.expenseRatio}%` : "—"}</strong></div>
          <div class="sip-metric-item"><span>Lock-in</span><strong>${this.escapeHtml(d.lockInText)}</strong></div>
          <div class="sip-metric-item"><span>Sharpe / Alpha</span><strong>${d.riskStats.sharpe ?? "—"} / ${d.riskStats.alpha ?? "—"}</strong></div>
        </div>
        ${d.benchmarkName ? `<div class="sip-detail-subline"><strong>Benchmark:</strong> ${this.escapeHtml(d.benchmarkName)}</div>` : ""}
        ${d.fundManager ? `<div class="sip-detail-subline"><strong>Fund Manager:</strong> ${this.escapeHtml(d.fundManager)}</div>` : ""}
        ${d.exitLoad ? `<div class="sip-detail-subline"><strong>Exit Load:</strong> ${this.escapeHtml(d.exitLoad)}</div>` : ""}
      </div>

      <!-- Top Portfolio Holdings -->
      ${
        d.holdings?.length > 0
          ? `
          <div class="sip-detail-section">
            <div class="sip-section-hdr">Top Holdings (${d.holdings.length})</div>
            <div class="sip-holdings-list">
              ${d.holdings
                .slice(0, 8)
                .map(
                  (h) => `
                  <div class="sip-holding-row">
                    <div class="holding-info">
                      <span class="holding-name">${this.escapeHtml(h.companyName)}</span>
                      ${h.sector ? `<span class="holding-sector">${this.escapeHtml(h.sector)}</span>` : ""}
                    </div>
                    <strong class="holding-pct">${h.corpusPer !== null ? `${h.corpusPer.toFixed(2)}%` : "—"}</strong>
                  </div>`,
                )
                .join("")}
            </div>
          </div>`
          : ""
      }

      <button type="button" id="sip-detail-bottom-calc" class="primary-btn sip-full-calc-btn">
        🧮 Calculate SIP with ${rateForCalc > 0 ? `${Number(rateForCalc).toFixed(1)}%` : "12%"} Return
      </button>
    `;
  }

  renderNavGraphSection() {
    const root = this.container?.querySelector("#sip-nav-chart-root");
    if (!root) return;

    const g = this.navGraphState || { loading: false, error: "", points: [], periodChangePct: null };
    const pctFmt = this.formatRet(g.periodChangePct);

    root.innerHTML = `
      <div class="sip-chart-hdr">
        <div class="sip-nav-chart-title">
          <span class="sip-section-hdr">NAV Graph</span>
          ${g.periodChangePct !== null ? `<span class="sip-period-ret ${pctFmt.cls}">${pctFmt.text}</span>` : ""}
        </div>
        <div class="sip-chart-pills">
          ${NAV_RANGES.map(
            (r) => `
              <button type="button" class="sip-chart-pill ${this.navMonths === r.months ? "active" : ""}" data-nav-months="${r.months}">
                ${r.label}
              </button>`,
          ).join("")}
        </div>
      </div>

      <div class="sip-nav-chart-wrap" style="position: relative;">
        <canvas id="sip-nav-canvas" width="336" height="125"></canvas>
        <div id="sip-nav-tooltip" class="chart-tooltip" style="display: none;"></div>
        ${
          g.loading
            ? `<div class="chart-loading-overlay"><span class="spinner-small"></span> Loading NAV graph...</div>`
            : g.error
              ? `<div class="chart-loading-overlay">${this.escapeHtml(g.error)}</div>`
              : ""
        }
      </div>
    `;

    root.querySelectorAll("[data-nav-months]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const months = Number(btn.dataset.navMonths) || 12;
        const code = this.detailState?.data?.schemeCode || this.selectedFund?.schemeCode;
        if (code && months !== this.navMonths) {
          this.loadNavGraph(code, months);
        }
      });
    });

    const canvas = root.querySelector("#sip-nav-canvas");
    const tooltip = root.querySelector("#sip-nav-tooltip");
    if (canvas && g.points?.length >= 2) {
      this.drawNavCanvas(canvas, g.points);

      const handleMove = (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
        const mouseX = clientX - rect.left;
        const padLeft = 8;
        const chartW = Math.max(1, rect.width - 16);
        const ratio = Math.max(0, Math.min(1, (mouseX - padLeft) / chartW));
        const idx = Math.round(ratio * (g.points.length - 1));
        const pt = g.points[idx];
        if (!pt) return;

        this.navHoverIndex = idx;
        this.drawNavCanvas(canvas, g.points);

        if (tooltip) {
          const dateStr = formatISTTime(pt.timestamp, { includeDate: true, includeSeconds: false });
          tooltip.innerHTML = `
            <div class="tt-price">${formatINR(pt.price, { decimals: 4 })}</div>
            <div class="tt-time">${dateStr}</div>
          `;
          const ttW = 104;
          const ttLeft = Math.max(4, Math.min(rect.width - ttW - 4, mouseX - ttW / 2));
          tooltip.style.left = `${ttLeft}px`;
          tooltip.style.top = `4px`;
          tooltip.style.display = "block";
        }
      };

      const handleLeave = () => {
        this.navHoverIndex = null;
        if (tooltip) tooltip.style.display = "none";
        this.drawNavCanvas(canvas, g.points);
      };

      canvas.addEventListener("mousemove", handleMove);
      canvas.addEventListener("mouseleave", handleLeave);
      canvas.addEventListener("touchmove", handleMove, { passive: true });
      canvas.addEventListener("touchend", handleLeave);

      const navWrap = canvas.parentElement;
      if (navWrap && typeof ResizeObserver !== "undefined") {
        this.navResizeObserver?.disconnect();
        this.navResizeObserver = new ResizeObserver(() => {
          if (this.navGraphState?.points?.length >= 2) {
            this.drawNavCanvas(canvas, this.navGraphState.points);
          }
        });
        this.navResizeObserver.observe(navWrap);
      }
    }
  }

  drawNavCanvas(canvas, points) {
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || 336;
    const height = rect.height || 125;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!points || points.length < 2) return;

    const pad = { top: 10, right: 8, bottom: 10, left: 8 };
    const cw = width - pad.left - pad.right;
    const ch = height - pad.top - pad.bottom;

    const prices = points.map((p) => p.price);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const range = maxP - minP || minP * 0.01 || 1;
    const isUp = prices[prices.length - 1] >= prices[0];

    const strokeColor = isUp ? "#10b981" : "#ef4444";
    const gradTop = isUp ? "rgba(16, 185, 129, 0.32)" : "rgba(239, 68, 68, 0.32)";
    const gradBot = isUp ? "rgba(16, 185, 129, 0.0)" : "rgba(239, 68, 68, 0.0)";

    const getX = (i) => pad.left + (i / (points.length - 1)) * cw;
    const getY = (p) => pad.top + ch - ((p - minP) / range) * ch;

    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(width - pad.right, pad.top);
    ctx.moveTo(pad.left, pad.top + ch / 2);
    ctx.lineTo(width - pad.right, pad.top + ch / 2);
    ctx.moveTo(pad.left, pad.top + ch);
    ctx.lineTo(width - pad.right, pad.top + ch);
    ctx.stroke();

    const fillPath = new Path2D();
    points.forEach((pt, i) => {
      const x = getX(i);
      const y = getY(pt.price);
      if (i === 0) fillPath.moveTo(x, y);
      else fillPath.lineTo(x, y);
    });
    fillPath.lineTo(getX(points.length - 1), pad.top + ch);
    fillPath.lineTo(getX(0), pad.top + ch);
    fillPath.closePath();

    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + ch);
    grad.addColorStop(0, gradTop);
    grad.addColorStop(1, gradBot);
    ctx.fillStyle = grad;
    ctx.fill(fillPath);

    ctx.beginPath();
    points.forEach((pt, i) => {
      const x = getX(i);
      const y = getY(pt.price);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = "round";
    ctx.stroke();

    if (this.navHoverIndex !== null && points[this.navHoverIndex]) {
      const hx = getX(this.navHoverIndex);
      const hy = getY(points[this.navHoverIndex].price);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(255,255,255,0.4)";
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + ch);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(hx, hy, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    }
  }

  renderCalculatorView() {
    const isSip = this.calc.mode === "sip";
    const proj = isSip
      ? calculateSipProjection({
          monthlyAmount: this.calc.monthlyAmount,
          annualRate: this.calc.annualRate,
          years: this.calc.years,
          stepUpPct: this.calc.stepUpPct,
        })
      : calculateLumpsumProjection({
          amount: this.calc.lumpsumAmount,
          annualRate: this.calc.annualRate,
          years: this.calc.years,
        });

    const investedShare =
      proj.totalValue > 0 ? Math.round((proj.investedAmount / proj.totalValue) * 100) : 50;
    const returnsShare = Math.max(0, 100 - investedShare);

    return `
      <div class="sip-calc-view">
        ${
          this.calc.linkedFundName
            ? `<div class="sip-linked-banner">
                 <span>Using return from: <strong>${this.escapeHtml(this.calc.linkedFundName)}</strong></span>
                 <button type="button" id="sip-unlink-fund" title="Clear">✕</button>
               </div>`
            : ""
        }

        <div class="sip-calc-mode-pills">
          <button type="button" class="calc-pill ${isSip ? "active" : ""}" data-calc-mode="sip">Monthly SIP</button>
          <button type="button" class="calc-pill ${!isSip ? "active" : ""}" data-calc-mode="lumpsum">Lumpsum (One-time)</button>
        </div>

        <div class="sip-calc-box">
          ${
            isSip
              ? `
              <div class="sip-calc-field">
                <div class="calc-field-top">
                  <label for="sip-calc-monthly">Monthly Investment (₹)</label>
                  <input id="sip-calc-monthly" type="number" min="100" step="500" value="${this.calc.monthlyAmount}" class="sip-calc-num" />
                </div>
                <input id="sip-calc-monthly-range" type="range" min="500" max="100000" step="500" value="${Math.min(100000, this.calc.monthlyAmount)}" class="sip-range" />
                <div class="sip-calc-presets">
                  ${[1000, 2500, 5000, 10000, 25000]
                    .map(
                      (amt) =>
                        `<button type="button" class="calc-preset-btn ${this.calc.monthlyAmount === amt ? "active" : ""}" data-monthly-preset="${amt}">₹${amt >= 1000 ? `${amt / 1000}K` : amt}</button>`,
                    )
                    .join("")}
                </div>
              </div>`
              : `
              <div class="sip-calc-field">
                <div class="calc-field-top">
                  <label for="sip-calc-lumpsum">Total Investment (₹)</label>
                  <input id="sip-calc-lumpsum" type="number" min="500" step="5000" value="${this.calc.lumpsumAmount}" class="sip-calc-num" />
                </div>
                <input id="sip-calc-lumpsum-range" type="range" min="5000" max="2000000" step="5000" value="${Math.min(2000000, this.calc.lumpsumAmount)}" class="sip-range" />
                <div class="sip-calc-presets">
                  ${[25000, 50000, 100000, 500000, 1000000]
                    .map(
                      (amt) =>
                        `<button type="button" class="calc-preset-btn ${this.calc.lumpsumAmount === amt ? "active" : ""}" data-lumpsum-preset="${amt}">${amt >= 100000 ? `₹${amt / 100000}L` : `₹${amt / 1000}K`}</button>`,
                    )
                    .join("")}
                </div>
              </div>`
          }

          <div class="sip-calc-field">
            <div class="calc-field-top">
              <label for="sip-calc-years">Time Period (Years)</label>
              <input id="sip-calc-years" type="number" min="1" max="40" step="1" value="${this.calc.years}" class="sip-calc-num" />
            </div>
            <input id="sip-calc-years-range" type="range" min="1" max="40" step="1" value="${Math.min(40, this.calc.years)}" class="sip-range" />
            <div class="sip-calc-presets">
              ${[3, 5, 10, 15, 20]
                .map(
                  (y) =>
                    `<button type="button" class="calc-preset-btn ${this.calc.years === y ? "active" : ""}" data-years-preset="${y}">${y}Y</button>`,
                )
                .join("")}
            </div>
          </div>
        </div>

        <!-- Projection Summary + Growth Graph Card -->
        <div class="sip-calc-result-card" id="sip-calc-result-card">
          <div class="sip-split-bar" title="Invested (${investedShare}%) vs Est. Returns (${returnsShare}%)">
            <div class="split-invested" style="width: ${investedShare}%"></div>
            <div class="split-returns" style="width: ${returnsShare}%"></div>
          </div>
          <div class="sip-split-legend">
            <span><i class="dot-inv"></i> Invested (${investedShare}%)</span>
            <span><i class="dot-ret"></i> Est. Returns (${returnsShare}%)</span>
          </div>

          <div class="sip-growth-chart-wrap" style="position: relative;">
            <canvas id="sip-growth-canvas" width="336" height="120"></canvas>
            <div id="sip-growth-tooltip" class="chart-tooltip" style="display: none;"></div>
          </div>

          <div class="result-breakdown-list">
            <div class="breakdown-item">
              <span>Invested Amount</span>
              <strong id="sip-res-invested">${formatINR(proj.investedAmount, { decimals: 0 })}</strong>
            </div>
            <div class="breakdown-item">
              <span>Est. Returns (${proj.returnPct}%)</span>
              <strong id="sip-res-returns" class="price-up-txt">+${formatINR(proj.estimatedReturns, { decimals: 0 })}</strong>
            </div>
            <div class="breakdown-divider"></div>
            <div class="breakdown-item total">
              <span>Total Value (${this.calc.years} Years)</span>
              <strong id="sip-res-total" class="grand-total-val">${formatINR(proj.totalValue, { decimals: 0 })}</strong>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  drawGrowthChart() {
    const canvas = this.container?.querySelector("#sip-growth-canvas");
    if (!canvas) return;

    const series = buildSipYearlySeries({
      mode: this.calc.mode,
      monthlyAmount: this.calc.monthlyAmount,
      lumpsumAmount: this.calc.lumpsumAmount,
      annualRate: this.calc.annualRate,
      years: this.calc.years,
      stepUpPct: this.calc.stepUpPct,
    });

    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || 336;
    const height = rect.height || 120;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (series.length < 2) return;

    const pad = { top: 10, right: 8, bottom: 16, left: 8 };
    const cw = width - pad.left - pad.right;
    const ch = height - pad.top - pad.bottom;

    const maxV = Math.max(1, ...series.map((s) => s.total));
    const getX = (i) => pad.left + (i / (series.length - 1)) * cw;
    const getY = (v) => pad.top + ch - (v / maxV) * ch;

    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(width - pad.right, pad.top);
    ctx.moveTo(pad.left, pad.top + ch / 2);
    ctx.lineTo(width - pad.right, pad.top + ch / 2);
    ctx.moveTo(pad.left, pad.top + ch);
    ctx.lineTo(width - pad.right, pad.top + ch);
    ctx.stroke();

    // Total Value green fill + line
    const totFill = new Path2D();
    series.forEach((pt, i) => {
      const x = getX(i);
      const y = getY(pt.total);
      if (i === 0) totFill.moveTo(x, y);
      else totFill.lineTo(x, y);
    });
    totFill.lineTo(getX(series.length - 1), pad.top + ch);
    totFill.lineTo(getX(0), pad.top + ch);
    totFill.closePath();

    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + ch);
    grad.addColorStop(0, "rgba(16, 185, 129, 0.3)");
    grad.addColorStop(1, "rgba(16, 185, 129, 0.0)");
    ctx.fillStyle = grad;
    ctx.fill(totFill);

    ctx.beginPath();
    series.forEach((pt, i) => {
      const x = getX(i);
      const y = getY(pt.total);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Invested blue line
    ctx.beginPath();
    series.forEach((pt, i) => {
      const x = getX(i);
      const y = getY(pt.invested);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // X-axis year labels
    ctx.fillStyle = "rgba(148, 163, 184, 0.8)";
    ctx.font = "9px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("Y0", pad.left, height - 3);
    ctx.textAlign = "center";
    ctx.fillText(`Y${Math.round(this.calc.years / 2)}`, pad.left + cw / 2, height - 3);
    ctx.textAlign = "right";
    ctx.fillText(`Y${this.calc.years}`, width - pad.right, height - 3);

    if (this.growthHoverIndex !== null && series[this.growthHoverIndex]) {
      const pt = series[this.growthHoverIndex];
      const hx = getX(this.growthHoverIndex);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(255,255,255,0.4)";
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + ch);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(hx, getY(pt.total), 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#10b981";
      ctx.fill();
    }
  }

  bindMainEvents() {
    this.container
      .querySelector(".sip-refresh-btn")
      ?.addEventListener("click", () => this.load(true));

    this.container
      .querySelector(".sip-retry-btn")
      ?.addEventListener("click", () => this.load(true));

    this.container.querySelectorAll("[data-sip-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.sipTab;
        if (next && next !== this.activeTab) {
          this.activeTab = next;
          saveSipSettings({ activeTab: next });
          this.render();
          if (next === "explore" && !this.hasLoaded && !this.loading) {
            this.load();
          }
        }
      });
    });

    if (this.activeTab === "explore") {
      this.bindExploreEvents();
    } else {
      this.bindCalculatorEvents();
    }
  }

  bindExploreEvents() {
    const searchInput = this.container.querySelector("#sip-search-input");
    searchInput?.addEventListener("input", (e) => {
      this.filters.search = e.target.value;
      this.visibleLimit = PAGE_SIZE;
      this.debouncedSearchSave(this.filters.search);
      this.updateExploreListOnly();
    });

    this.container.querySelector("#sip-search-clear")?.addEventListener("click", () => {
      this.filters.search = "";
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ search: "" });
      this.render();
      this.container.querySelector("#sip-search-input")?.focus();
    });

    this.container.querySelectorAll("[data-sip-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.filters.category = btn.dataset.sipCat;
        this.filters.subCategory = "all";
        this.visibleLimit = PAGE_SIZE;
        saveSipSettings({ category: this.filters.category, subCategory: "all" });
        this.render();
      });
    });

    this.container.querySelector("#sip-index-toggle")?.addEventListener("click", () => {
      this.filters.indexOnly = !this.filters.indexOnly;
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ indexOnly: this.filters.indexOnly });
      this.render();
    });

    this.container.querySelector("#sip-subcat-select")?.addEventListener("change", (e) => {
      this.filters.subCategory = e.target.value;
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ subCategory: this.filters.subCategory });
      this.render();
    });

    this.container.querySelector("#sip-sort-select")?.addEventListener("change", (e) => {
      this.filters.sortBy = e.target.value;
      if (["return1y", "return3y", "return5y"].includes(this.filters.sortBy)) {
        this.filterGraphMetric = this.filters.sortBy;
      }
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ sortBy: this.filters.sortBy });
      this.render();
    });

    this.container.querySelector("#sip-toggle-filter-graph")?.addEventListener("click", () => {
      this.showFilterGraph = !this.showFilterGraph;
      this.render();
    });

    this.container.querySelector("#sip-more-filters-btn")?.addEventListener("click", () => {
      this.showMoreFilters = !this.showMoreFilters;
      this.render();
    });

    this.container.querySelector("#sip-risk-select")?.addEventListener("change", (e) => {
      this.filters.risk = e.target.value;
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ risk: this.filters.risk });
      this.render();
    });

    this.container.querySelector("#sip-rating-select")?.addEventListener("change", (e) => {
      this.filters.minRating = e.target.value;
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ minRating: this.filters.minRating });
      this.render();
    });

    this.container.querySelector("#sip-minsip-select")?.addEventListener("change", (e) => {
      this.filters.maxMinSip = e.target.value;
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ maxMinSip: this.filters.maxMinSip });
      this.render();
    });

    this.container.querySelector("#sip-amc-select")?.addEventListener("change", (e) => {
      this.filters.fundHouse = e.target.value;
      this.visibleLimit = PAGE_SIZE;
      saveSipSettings({ fundHouse: this.filters.fundHouse });
      this.render();
    });

    ["#sip-clear-filters-btn", "#sip-inline-reset", "#sip-empty-reset"].forEach((sel) => {
      this.container.querySelector(sel)?.addEventListener("click", () => this.resetAllFilters());
    });

    this.bindFilterChartEvents();
    this.bindListCardEvents();
  }

  bindFilterChartEvents() {
    const chartRoot = this.container.querySelector("#sip-filter-chart-root");
    if (!chartRoot) return;

    chartRoot.querySelectorAll("[data-graph-metric]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.filterGraphMetric = btn.dataset.graphMetric;
        this.updateExploreListOnly();
      });
    });

    chartRoot.querySelectorAll("[data-chart-fund]").forEach((row) => {
      row.addEventListener("click", () => {
        const sid = row.dataset.chartFund;
        const fund = this.funds.find((f) => f.searchId === sid);
        if (fund) this.openFundDetail(fund);
      });
    });
  }

  bindListCardEvents() {
    this.container.querySelectorAll(".sip-fund-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-calc-fund]")) return;
        const sid = card.dataset.searchId;
        const fund = this.funds.find((f) => f.searchId === sid);
        if (fund) this.openFundDetail(fund);
      });
    });

    this.container.querySelectorAll("[data-calc-fund]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const sid = btn.dataset.calcFund;
        const fund = this.funds.find((f) => f.searchId === sid);
        if (fund) {
          this.openCalculatorForFund({
            name: fund.schemeName,
            rate: fund.return3y ?? fund.return5y ?? fund.return1y ?? 12,
            minSip: fund.minSip,
          });
        }
      });
    });

    this.container.querySelector("#sip-load-more-btn")?.addEventListener("click", () => {
      this.visibleLimit += PAGE_SIZE;
      this.updateExploreListOnly();
    });

    this.container.querySelector("#sip-empty-reset")?.addEventListener("click", () => {
      this.resetAllFilters();
    });
  }

  updateExploreListOnly() {
    const filtered = this.getFilteredFunds();
    const visible = filtered.slice(0, this.visibleLimit);
    const chartRoot = this.container.querySelector("#sip-filter-chart-root");
    const listEl = this.container.querySelector("#sip-funds-list");
    const metaEl = this.container.querySelector(".sip-results-meta");

    if (chartRoot) {
      chartRoot.innerHTML = this.showFilterGraph ? this.renderFilteredChartHtml(filtered) : "";
      this.bindFilterChartEvents();
    }
    if (listEl) {
      listEl.innerHTML = this.renderFundsListHtml(visible, filtered.length);
      this.bindListCardEvents();
    }
    if (metaEl) {
      const activeCount = this.countActiveFilters();
      metaEl.innerHTML = `
        <span>Showing <strong>${visible.length}</strong> of <strong>${filtered.length}</strong> SIP funds</span>
        ${activeCount > 0 ? `<button type="button" id="sip-inline-reset" class="sip-inline-reset">Clear filters</button>` : ""}
      `;
      metaEl.querySelector("#sip-inline-reset")?.addEventListener("click", () => {
        this.resetAllFilters();
      });
    }
  }

  bindDetailEvents(detailData, scheme, rateForCalc) {
    this.container.querySelector("#sip-detail-back")?.addEventListener("click", () => {
      this.selectedFund = null;
      this.detailState = null;
      this.navGraphState = null;
      this.render();
    });

    this.container.querySelector("#sip-detail-retry")?.addEventListener("click", () => {
      this.openFundDetail(scheme);
    });

    const launchCalc = () => {
      this.openCalculatorForFund({
        name: detailData?.schemeName || scheme.schemeName,
        rate: rateForCalc,
        minSip: detailData?.minSip || scheme.minSip,
      });
    };

    this.container.querySelector("#sip-detail-calc-btn")?.addEventListener("click", launchCalc);
    this.container.querySelector("#sip-detail-bottom-calc")?.addEventListener("click", launchCalc);
  }

  bindCalculatorEvents() {
    this.container.querySelector("#sip-unlink-fund")?.addEventListener("click", () => {
      this.calc.linkedFundName = "";
      this.calc.annualRate = 12;
      saveSipSettings({ annualRate: 12 });
      this.render();
    });

    this.container.querySelectorAll("[data-calc-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.calc.mode = btn.dataset.calcMode;
        saveSipSettings({ calcMode: this.calc.mode });
        this.render();
      });
    });

    const syncResult = () => {
      const isSip = this.calc.mode === "sip";
      const proj = isSip
        ? calculateSipProjection({
            monthlyAmount: this.calc.monthlyAmount,
            annualRate: this.calc.annualRate,
            years: this.calc.years,
            stepUpPct: this.calc.stepUpPct,
          })
        : calculateLumpsumProjection({
            amount: this.calc.lumpsumAmount,
            annualRate: this.calc.annualRate,
            years: this.calc.years,
          });

      const invPct =
        proj.totalValue > 0 ? Math.round((proj.investedAmount / proj.totalValue) * 100) : 50;
      const retPct = Math.max(0, 100 - invPct);

      const card = this.container.querySelector("#sip-calc-result-card");
      if (card) {
        const invBar = card.querySelector(".split-invested");
        const retBar = card.querySelector(".split-returns");
        if (invBar) invBar.style.width = `${invPct}%`;
        if (retBar) retBar.style.width = `${retPct}%`;

        const legendSpans = card.querySelectorAll(".sip-split-legend span");
        if (legendSpans.length >= 2) {
          legendSpans[0].innerHTML = `<i class="dot-inv"></i> Invested (${invPct}%)`;
          legendSpans[1].innerHTML = `<i class="dot-ret"></i> Est. Returns (${retPct}%)`;
        }

        const invEl = card.querySelector("#sip-res-invested");
        const retEl = card.querySelector("#sip-res-returns");
        const totEl = card.querySelector("#sip-res-total");
        if (invEl) invEl.textContent = formatINR(proj.investedAmount, { decimals: 0 });
        if (retEl) retEl.textContent = `+${formatINR(proj.estimatedReturns, { decimals: 0 })}`;
        if (totEl) totEl.textContent = formatINR(proj.totalValue, { decimals: 0 });
      }

      this.drawGrowthChart();
    };

    const growthCanvas = this.container.querySelector("#sip-growth-canvas");
    const growthTip = this.container.querySelector("#sip-growth-tooltip");
    if (growthCanvas) {
      const handleMove = (e) => {
        const series = buildSipYearlySeries({
          mode: this.calc.mode,
          monthlyAmount: this.calc.monthlyAmount,
          lumpsumAmount: this.calc.lumpsumAmount,
          annualRate: this.calc.annualRate,
          years: this.calc.years,
          stepUpPct: this.calc.stepUpPct,
        });
        const rect = growthCanvas.getBoundingClientRect();
        const clientX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
        const mouseX = clientX - rect.left;
        const ratio = Math.max(0, Math.min(1, (mouseX - 8) / Math.max(1, rect.width - 16)));
        const idx = Math.round(ratio * (series.length - 1));
        const pt = series[idx];
        if (!pt) return;

        this.growthHoverIndex = idx;
        this.drawGrowthChart();
        if (growthTip) {
          growthTip.innerHTML = `
            <div class="tt-price">Yr ${pt.year}: ${formatINR(pt.total, { decimals: 0 })}</div>
            <div class="tt-time">Inv: ${formatINR(pt.invested, { decimals: 0 })}</div>
          `;
          const ttW = 128;
          growthTip.style.left = `${Math.max(4, Math.min(rect.width - ttW - 4, mouseX - ttW / 2))}px`;
          growthTip.style.top = `4px`;
          growthTip.style.display = "block";
        }
      };

      const handleLeave = () => {
        this.growthHoverIndex = null;
        if (growthTip) growthTip.style.display = "none";
        this.drawGrowthChart();
      };

      growthCanvas.addEventListener("mousemove", handleMove);
      growthCanvas.addEventListener("mouseleave", handleLeave);
      growthCanvas.addEventListener("touchmove", handleMove, { passive: true });
      growthCanvas.addEventListener("touchend", handleLeave);

      const growthWrap = growthCanvas.parentElement;
      if (growthWrap && typeof ResizeObserver !== "undefined") {
        this.growthResizeObserver?.disconnect();
        this.growthResizeObserver = new ResizeObserver(() => {
          this.drawGrowthChart();
        });
        this.growthResizeObserver.observe(growthWrap);
      }
    }

    const bindPair = (numId, rangeId, key, minVal) => {
      const numEl = this.container.querySelector(numId);
      const rangeEl = this.container.querySelector(rangeId);

      numEl?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        if (!Number.isNaN(v) && v >= minVal) {
          this.calc[key] = v;
          if (rangeEl) rangeEl.value = String(Math.min(Number(rangeEl.max), v));
          saveSipSettings({ [key]: v });
          syncResult();
        }
      });

      rangeEl?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        if (!Number.isNaN(v)) {
          this.calc[key] = v;
          if (numEl) numEl.value = String(v);
          saveSipSettings({ [key]: v });
          syncResult();
        }
      });
    };

    bindPair("#sip-calc-monthly", "#sip-calc-monthly-range", "monthlyAmount", 100);
    bindPair("#sip-calc-lumpsum", "#sip-calc-lumpsum-range", "lumpsumAmount", 500);
    bindPair("#sip-calc-years", "#sip-calc-years-range", "years", 1);

    this.container.querySelectorAll("[data-monthly-preset]").forEach((b) => {
      b.addEventListener("click", () => {
        this.calc.monthlyAmount = Number(b.dataset.monthlyPreset) || 5000;
        saveSipSettings({ monthlyAmount: this.calc.monthlyAmount });
        this.render();
      });
    });

    this.container.querySelectorAll("[data-lumpsum-preset]").forEach((b) => {
      b.addEventListener("click", () => {
        this.calc.lumpsumAmount = Number(b.dataset.lumpsumPreset) || 100000;
        saveSipSettings({ lumpsumAmount: this.calc.lumpsumAmount });
        this.render();
      });
    });

    this.container.querySelectorAll("[data-years-preset]").forEach((b) => {
      b.addEventListener("click", () => {
        this.calc.years = Number(b.dataset.yearsPreset) || 10;
        saveSipSettings({ years: this.calc.years });
        this.render();
      });
    });
  }

  resetAllFilters() {
    this.filters = {
      search: "",
      category: "all",
      subCategory: "all",
      risk: "all",
      minRating: "all",
      fundHouse: "all",
      maxMinSip: "all",
      indexOnly: false,
      sortBy: "return3y",
    };
    this.visibleLimit = PAGE_SIZE;
    saveSipSettings(this.filters);
    this.render();
  }

  countActiveFilters() {
    let count = 0;
    if (this.filters.search) count++;
    if (this.filters.category !== "all") count++;
    if (this.filters.subCategory !== "all") count++;
    if (this.filters.risk !== "all") count++;
    if (this.filters.minRating !== "all") count++;
    if (this.filters.fundHouse !== "all") count++;
    if (this.filters.maxMinSip !== "all") count++;
    if (this.filters.indexOnly) count++;
    return count;
  }

  formatRet(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) {
      return { text: "—", cls: "price-neutral-txt" };
    }
    const n = Number(val);
    const sign = n > 0 ? "+" : "";
    const cls = n > 0 ? "price-up-txt" : n < 0 ? "price-down-txt" : "price-neutral-txt";
    return { text: `${sign}${n.toFixed(2)}%`, cls };
  }

  formatAum(aumCr) {
    if (aumCr === null || aumCr === undefined || !Number.isFinite(Number(aumCr))) {
      return "—";
    }
    const n = Number(aumCr);
    return `₹${Math.round(n).toLocaleString("en-IN")} Cr`;
  }

  escapeHtml(value) {
    return String(value ?? "").replace(
      /[&<>"']/g,
      (ch) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[ch],
    );
  }
}
