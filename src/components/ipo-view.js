import { ipoService } from "../services/ipo-service.js";
import { getIpoFilters, saveIpoFilters } from "../services/storage.js";

const STATUS_LABELS = {
  all: "All",
  open: "Open",
  upcoming: "Upcoming",
  closed: "Closed",
};

export class IpoViewComponent {
  constructor(container) {
    this.container = container;
    this.status = "all";
    this.board = "all";
    this.ipos = [];
    this.selectedIpo = null;
    // { key, loading, error, data } for the selected IPO's category-wise subscription
    this.subscriptionState = null;
    this.loading = false;
    this.error = "";
    this.hasLoaded = false;
    this.handleKeydown = this.handleKeydown.bind(this);
    this.readyPromise = this.init();
  }

  async init() {
    try {
      const saved = await getIpoFilters();
      if (saved) {
        if (saved.status) this.status = saved.status;
        if (saved.board) this.board = saved.board;
      }
    } catch (e) {
      console.warn("Failed to load saved IPO filters:", e);
    }
    this.render();
  }

  async load(forceRefresh = false) {
    await this.readyPromise;
    this.loading = true;
    this.error = "";
    this.render();

    try {
      this.ipos = await ipoService.getIpos({ forceRefresh });
      this.hasLoaded = true;
      if (this.selectedIpo) {
        // Sync selected IPO with fresh data
        this.selectedIpo =
          this.ipos.find((item) => String(item.id) === String(this.selectedIpo.id)) ||
          this.ipos.find((item) => item.symbol === this.selectedIpo.symbol) ||
          this.selectedIpo;
      }
    } catch (error) {
      this.error = error.message;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  render() {
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.handleKeydown);
    }

    if (this.selectedIpo) {
      this.renderDetail();
      if (typeof window !== "undefined") {
        window.addEventListener("keydown", this.handleKeydown);
      }
    } else {
      this.renderList();
    }
  }

  handleKeydown(e) {
    if (e.key === "Escape" && this.selectedIpo) {
      this.selectedIpo = null;
      this.subscriptionState = null;
      this.render();
    }
  }

  /* ========================================================================
     1. IPO List View
     ======================================================================== */
  renderList() {
    const items = this.ipos.filter(
      (ipo) =>
        (this.status === "all" || ipo.status === this.status) &&
        (this.board === "all" || ipo.board === this.board),
    );
    const countFor = (value) =>
      value === "all"
        ? this.ipos.length
        : this.ipos.filter((ipo) => ipo.status === value).length;

    const listHtml = this.error
      ? `<div class="ipo-empty ipo-error">${this.escapeHtml(this.error)}<button class="ipo-retry-btn">Retry</button></div>`
      : this.loading || !this.hasLoaded
        ? '<div class="ipo-empty">Loading live IPO data from IPO Premium...</div>'
        : items.length
          ? items.map((ipo) => this.renderCard(ipo)).join("")
          : '<div class="ipo-empty">No IPOs match these filters.</div>';

    this.container.innerHTML = `
      <div class="ipo-panel">
        <div class="ipo-header">
          <div>
            <div class="ipo-title-row">
              <span class="ipo-icon">🚀</span>
              <h2 class="ipo-title">IPO Calendar</h2>
            </div>
            <p class="ipo-subtitle">Live GMP & IPO tracker (IPO Premium)</p>
          </div>
          <button class="ipo-refresh-btn" title="Refresh IPO snapshot">↻ Refresh</button>
        </div>
        <div class="ipo-status-tabs" role="tablist" aria-label="IPO status">
          ${Object.entries(STATUS_LABELS)
            .map(
              ([value, label]) =>
                `<button class="ipo-status-btn ${this.status === value ? "active" : ""}" data-status="${value}" role="tab" aria-selected="${this.status === value}">${label}<span>${countFor(value)}</span></button>`,
            )
            .join("")}
        </div>
        <div class="ipo-toolbar">
          <span class="ipo-filter-label">Board</span>
          <div class="ipo-board-filter" role="group" aria-label="Filter by board">
            ${["all", "Mainboard", "SME"]
              .map(
                (board) =>
                  `<button class="ipo-board-btn ${this.board === board ? "active" : ""}" data-board="${board}">${board === "all" ? "All" : board}</button>`,
              )
              .join("")}
          </div>
        </div>
        <div class="ipo-list">${listHtml}</div>
        <div class="ipo-disclaimer">Data provided by IPO Premium (ipopremium.in). Click any IPO for full issue details, timeline, and allotment links.</div>
      </div>`;
    this.attachListListeners();
  }

  renderCard(ipo) {
    const dateRangeStr = this.formatDateRange(ipo.openDate, ipo.closeDate);
    const listingInfo = ipo.listingDate
      ? `<span class="ipo-extra-date" title="Listing Date">• Listing: ${this.formatDate(ipo.listingDate)}</span>`
      : "";
    const gmpClass = this.getGmpClass(ipo.rawGmp);

    return `
      <article class="ipo-card" data-id="${ipo.id != null ? ipo.id : ""}" data-symbol="${this.escapeHtml(ipo.symbol)}" role="button" tabindex="0" title="Click to view full details for ${this.escapeHtml(ipo.name)}">
        <div class="ipo-card-header">
          <div class="ipo-title-group">
            ${
              ipo.iconUrl
                ? `<img class="ipo-icon-img" src="${this.escapeHtml(ipo.iconUrl)}" alt="" loading="lazy">`
                : ""
            }
            <div>
              <h3>${this.escapeHtml(ipo.name)}</h3>
              <div class="ipo-symbol-row">
                <span>${this.escapeHtml(ipo.symbol)}</span>
                <span class="ipo-board-badge ${ipo.board === "SME" ? "sme" : ""}">${ipo.board}</span>
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="ipo-status-badge ${ipo.status}">${STATUS_LABELS[ipo.status] || ipo.status}</span>
            <span class="ipo-card-arrow" aria-hidden="true">›</span>
          </div>
        </div>
        <div class="ipo-date">
          ${dateRangeStr}${listingInfo}
        </div>
        <div class="ipo-metrics">
          <div><span>Price band</span><strong>${ipo.price}</strong></div>
          <div><span>Lot size</span><strong>${ipo.lotSize ? ipo.lotSize.toLocaleString("en-IN") : "—"}</strong></div>
          <div><span>Issue size</span><strong>${ipo.issueSize}</strong></div>
          <div><span>GMP</span><strong class="ipo-gmp ${gmpClass}">${ipo.gmp}</strong></div>
          <div><span>Subscribed</span><strong>${ipo.subscription}</strong></div>
        </div>
      </article>`;
  }

  attachListListeners() {
    this.hideBrokenImages();
    this.container.querySelectorAll("[data-status]").forEach((button) =>
      button.addEventListener("click", () => {
        this.status = button.dataset.status;
        saveIpoFilters({ status: this.status });
        this.render();
      }),
    );
    this.container.querySelectorAll("[data-board]").forEach((button) =>
      button.addEventListener("click", () => {
        this.board = button.dataset.board;
        saveIpoFilters({ board: this.board });
        this.render();
      }),
    );
    this.container
      .querySelector(".ipo-refresh-btn")
      ?.addEventListener("click", () => this.load(true));
    this.container
      .querySelector(".ipo-retry-btn")
      ?.addEventListener("click", () => this.load(true));

    // Handle card clicks to open detail view
    this.container.querySelectorAll(".ipo-card").forEach((card) => {
      const openDetail = () => {
        const id = card.dataset.id;
        const symbol = card.dataset.symbol;
        const found =
          this.ipos.find((item) => id && String(item.id) === String(id)) ||
          this.ipos.find((item) => item.symbol === symbol);
        if (found) {
          this.selectedIpo = found;
          this.render();
          this.container.scrollTop = 0;
        }
      };

      card.addEventListener("click", openDetail);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDetail();
        }
      });
    });
  }

  /* ========================================================================
     2. IPO Detailed View
     ======================================================================== */
  renderDetail() {
    const ipo = this.selectedIpo;
    if (!ipo) return;

    const today = this.getTodayIst();
    const gmpClass = this.getGmpClass(ipo.rawGmp);

    // Financial calculations
    const minPrice = ipo.minPrice || 0;
    const maxPrice = ipo.maxPrice || 0;
    const lotSize = ipo.lotSize || 0;
    const effectivePrice = maxPrice || minPrice || 0;

    const minInvestment =
      lotSize > 0 && effectivePrice > 0 ? lotSize * effectivePrice : null;

    // SEBI retail limit is ₹2,00,000
    const maxRetailLots =
      lotSize > 0 && effectivePrice > 0
        ? Math.max(1, Math.floor(200000 / (lotSize * effectivePrice)))
        : null;
    const maxRetailShares = maxRetailLots ? maxRetailLots * lotSize : null;
    const maxRetailAmount =
      maxRetailLots && effectivePrice > 0
        ? maxRetailLots * lotSize * effectivePrice
        : null;

    // GMP listing return calculations
    const hasGmp = Number.isFinite(ipo.rawGmp);
    const estListingPrice =
      maxPrice > 0 && hasGmp ? maxPrice + ipo.rawGmp : null;
    const profitPerLot =
      lotSize > 0 && hasGmp ? lotSize * ipo.rawGmp : null;
    const gainPercent =
      maxPrice > 0 && hasGmp
        ? ((ipo.rawGmp / maxPrice) * 100).toFixed(1)
        : null;

    // Timeline analysis
    const timeline = this.computeTimeline(ipo, today);

    // External URLs
    const slug = ipo.slug || "";
    const ipoPremiumUrl = slug
      ? `https://www.ipopremium.in/ipo/${slug}`
      : "https://www.ipopremium.in/ipo";

    this.container.innerHTML = `
      <div class="ipo-panel">
        <div class="ipo-detail-view">
          <!-- Top Navigation -->
          <div class="ipo-detail-nav">
            <button class="ipo-back-btn" title="Back to IPO Calendar">← Back</button>
            <div class="ipo-detail-badges">
              <span class="ipo-board-badge ${ipo.board === "SME" ? "sme" : ""}">${ipo.board}</span>
              <span class="ipo-status-badge ${ipo.status}">${STATUS_LABELS[ipo.status] || ipo.status}</span>
              <button class="ipo-refresh-btn" title="Refresh live details">↻</button>
            </div>
          </div>

          <!-- Company Header -->
          <div class="ipo-detail-company">
            ${
              ipo.iconUrl
                ? `<img class="ipo-detail-logo" src="${this.escapeHtml(ipo.iconUrl)}" alt="">`
                : ""
            }
            <div class="ipo-detail-meta">
              <h3>${this.escapeHtml(ipo.fullName || ipo.name)}</h3>
              <div class="ipo-detail-submeta">
                <span><strong>Ticker:</strong> ${this.escapeHtml(ipo.symbol)}</span>
                <span>•</span>
                <span>${ipo.rawRow?.type || "Equity (EQ)"}</span>
                ${ipo.isPreApply ? '<span>•</span><span style="color:var(--color-gold);">Pre-Apply Open</span>' : ""}
              </div>
            </div>
          </div>

          <!-- Grey Market Premium (GMP) Card -->
          <div class="ipo-detail-gmp-card ${gmpClass}">
            <div class="ipo-detail-gmp-header">
              <span class="ipo-detail-gmp-title">Grey Market Premium (GMP)</span>
              ${
                gainPercent != null
                  ? `<span class="ipo-detail-gmp-gain ${gmpClass}">${ipo.rawGmp >= 0 ? "+" : ""}${gainPercent}% Est. Gain</span>`
                  : `<span class="ipo-detail-gmp-gain neutral">Indicative</span>`
              }
            </div>
            <div class="ipo-detail-gmp-grid">
              <div class="ipo-detail-gmp-item">
                <span>Current GMP</span>
                <strong class="${gmpClass}">${hasGmp ? `₹${ipo.rawGmp}` : "—"}</strong>
              </div>
              <div class="ipo-detail-gmp-item">
                <span>Est. Listing Price</span>
                <strong>${estListingPrice ? `₹${estListingPrice}` : "—"}</strong>
              </div>
              <div class="ipo-detail-gmp-item">
                <span>Est. Profit / Lot</span>
                <strong class="${gmpClass}">
                  ${
                    profitPerLot != null
                      ? `${profitPerLot >= 0 ? "+" : ""}₹${Math.abs(profitPerLot).toLocaleString("en-IN")}`
                      : "—"
                  }
                </strong>
              </div>
            </div>
            ${
              ipo.gmpUpdatedAt
                ? `<div class="ipo-detail-gmp-footer">GMP Last Updated: ${this.formatDateTime(ipo.gmpUpdatedAt)}</div>`
                : ""
            }
          </div>

          <!-- Issue & Investment Limits -->
          <div class="ipo-detail-section">
            <h4 class="ipo-detail-section-title">📊 Issue & Investment Details</h4>
            <div class="ipo-detail-grid">
              <div class="ipo-detail-grid-item">
                <span>Price Band</span>
                <strong>${ipo.price}</strong>
              </div>
              <div class="ipo-detail-grid-item">
                <span>Total Issue Size</span>
                <strong>${ipo.issueSize}</strong>
              </div>
              <div class="ipo-detail-grid-item">
                <span>Market Lot Size</span>
                <strong>${lotSize ? `${lotSize.toLocaleString("en-IN")} Shares` : "—"}</strong>
              </div>
              <div class="ipo-detail-grid-item">
                <span>Min. Investment (1 Lot)</span>
                <strong>${minInvestment ? `₹${minInvestment.toLocaleString("en-IN")}` : "—"}</strong>
              </div>
              <div class="ipo-detail-grid-item">
                <span>Max Retail Application</span>
                <strong>${maxRetailLots ? `${maxRetailLots} Lots (${maxRetailShares} Shares)` : "—"}</strong>
              </div>
              <div class="ipo-detail-grid-item">
                <span>Max Retail Amount</span>
                <strong>${maxRetailAmount ? `₹${maxRetailAmount.toLocaleString("en-IN")}` : "—"}</strong>
              </div>
            </div>
          </div>

          <!-- Timeline & Schedule -->
          <div class="ipo-detail-section">
            <h4 class="ipo-detail-section-title">🗓️ Issue Calendar & Timeline</h4>
            <div class="ipo-timeline">
              ${timeline
                .map(
                  (step) => `
                <div class="ipo-timeline-row ${step.state}">
                  <span class="ipo-timeline-label">
                    <span class="ipo-timeline-dot"></span>
                    ${step.label}
                  </span>
                  <span class="ipo-timeline-date">${step.dateStr}</span>
                </div>`,
                )
                .join("")}
            </div>
          </div>

          <!-- Subscription & Bidding Info -->
          <div class="ipo-detail-section">
            <h4 class="ipo-detail-section-title">📝 Subscription & Bidding</h4>
            ${this.renderSubscriptionBanner(ipo)}
            <div class="ipo-sub-details">${this.renderSubscriptionDetails(ipo)}</div>
            <div class="ipo-quota-list">
              <div class="ipo-quota-item">
                <div class="quota-name">Retail (RII)</div>
                <div class="quota-val">Max ₹2,00,000</div>
              </div>
              <div class="ipo-quota-item">
                <div class="quota-name">Small HNI (sHNI)</div>
                <div class="quota-val">₹2L – ₹10 Lakh</div>
              </div>
              <div class="ipo-quota-item">
                <div class="quota-name">Big HNI (bHNI)</div>
                <div class="quota-val">Above ₹10 Lakh</div>
              </div>
              <div class="ipo-quota-item">
                <div class="quota-name">Daily Bidding Window</div>
                <div class="quota-val">10:00 AM – 5:00 PM IST</div>
              </div>
            </div>
          </div>

          <!-- Listing Performance (if listed or closed) -->
          ${this.renderListingSection(ipo)}

          <!-- External Actions & Portals -->
          <div class="ipo-action-buttons">
            ${
              ipo.allotmentLink
                ? `<a href="${this.escapeHtml(ipo.allotmentLink)}" target="_blank" rel="noopener noreferrer" class="ipo-action-link primary">
                    🔍 Check Allotment Status ↗
                  </a>`
                : ""
            }
            ${
              ipo.marketLink
                ? `<a href="${this.escapeHtml(ipo.marketLink)}" target="_blank" rel="noopener noreferrer" class="ipo-action-link primary">
                    📈 Live Exchange Dashboard ↗
                  </a>`
                : ""
            }
            <a href="${this.escapeHtml(ipoPremiumUrl)}" target="_blank" rel="noopener noreferrer" class="ipo-action-link secondary">
              🌐 View Full Report on IPO Premium ↗
            </a>
          </div>

          <div class="ipo-disclaimer">
            Source: IPO Premium API (ipopremium.in). Timelines and grey market premiums are unofficial and indicative. Apply via UPI ASBA on supported broker platforms.
          </div>
        </div>
      </div>`;

    this.attachDetailListeners();

    if (ipo.status !== "upcoming" && this.subscriptionState?.key !== this.getIpoKey(ipo)) {
      this.loadSubscription(ipo);
    }
  }

  getIpoKey(ipo) {
    return String(ipo.id ?? ipo.symbol);
  }

  async loadSubscription(ipo, forceRefresh = false) {
    const key = this.getIpoKey(ipo);
    this.subscriptionState = { key, loading: true, error: "", data: null };
    this.updateSubscriptionDetails(ipo);

    let data = null;
    let error = "";
    try {
      data = await ipoService.getSubscriptionDetails(ipo, { forceRefresh });
    } catch (err) {
      error = err.message;
    }

    // Ignore late responses after the user moved to another IPO
    if (this.subscriptionState?.key !== key) return;
    this.subscriptionState = { key, loading: false, error, data };
    this.updateSubscriptionDetails(ipo);
  }

  updateSubscriptionDetails(ipo) {
    if (!this.selectedIpo || this.getIpoKey(this.selectedIpo) !== this.getIpoKey(ipo)) return;
    const target = this.container.querySelector(".ipo-sub-details");
    if (target) target.innerHTML = this.renderSubscriptionDetails(ipo);
  }

  renderSubscriptionDetails(ipo) {
    if (ipo.status === "upcoming") return "";

    const state = this.subscriptionState;
    if (!state || state.key !== this.getIpoKey(ipo) || state.loading) {
      return '<div class="ipo-sub-status">Loading category-wise subscription from NSE…</div>';
    }

    const data = state.data;
    if (!data || data.categories.length === 0) {
      const reason = state.error
        ? "NSE did not respond. Try ↻ refresh in a moment."
        : ipo.board === "SME"
          ? "This issue is not listed on NSE (BSE SME issues are not covered)."
          : "NSE has not published bid details for this issue yet.";
      return `<div class="ipo-sub-status">Category-wise subscription unavailable. ${reason}</div>`;
    }

    const overall = data.total?.times ?? null;
    const rows = data.categories
      .map(
        (row) => `
          <tr class="${row.isSub ? "sub" : ""}">
            <td title="${this.escapeHtml(row.category)}">${this.escapeHtml(row.label)}</td>
            <td>${this.formatShares(row.offered)}</td>
            <td>${this.formatShares(row.bid)}</td>
            <td class="ipo-sub-times ${this.getTimesClass(row.times)}">${this.formatTimes(row.times)}</td>
          </tr>`,
      )
      .join("");
    const totalRow = data.total
      ? `
          <tr class="total">
            <td>Total</td>
            <td>${this.formatShares(data.total.offered)}</td>
            <td>${this.formatShares(data.total.bid)}</td>
            <td class="ipo-sub-times ${this.getTimesClass(data.total.times)}">${this.formatTimes(data.total.times)}</td>
          </tr>`
      : "";

    return `
      <div class="ipo-sub-summary">
        <span>Overall subscription <small>(NSE: ${this.escapeHtml(data.symbol)})</small></span>
        <strong class="${this.getTimesClass(overall)}">${overall != null ? this.formatTimes(overall) : ipo.subscription}</strong>
      </div>
      <div class="ipo-sub-subtitle">Share-wise (by category)</div>
      <table class="ipo-sub-table">
        <thead>
          <tr><th>Category</th><th>Offered</th><th>Bid for</th><th>Subscribed</th></tr>
        </thead>
        <tbody>${rows}${totalRow}</tbody>
      </table>
      ${this.renderApplicationTable(data)}
      ${data.updatedAt ? `<div class="ipo-sub-updated">NSE bid data as of ${this.escapeHtml(data.updatedAt)}</div>` : ""}`;
  }

  renderApplicationTable(data) {
    if (!data.hasApplications) {
      return '<div class="ipo-sub-status">Application-wise counts are not published by NSE for this issue.</div>';
    }
    const rows = [...data.categories, ...(data.total ? [data.total] : [])]
      .filter((row) => row.applications != null)
      .map(
        (row) => `
          <tr class="${row.isTotal ? "total" : row.isSub ? "sub" : ""}">
            <td title="${this.escapeHtml(row.category)}">${this.escapeHtml(row.label)}</td>
            <td>${Math.round(row.applications).toLocaleString("en-IN")}</td>
          </tr>`,
      )
      .join("");
    return `
      <div class="ipo-sub-subtitle">Application-wise</div>
      <table class="ipo-sub-table">
        <thead><tr><th>Category</th><th>Applications</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  renderSubscriptionBanner(ipo) {
    if (ipo.status === "open") {
      return `
        <div class="ipo-sub-banner open">
          <strong>🟢 Bidding is currently LIVE!</strong> Applications are open from 10:00 AM to 5:00 PM IST. Apply via UPI ASBA on your broker app (Zerodha, Groww, AngelOne, Upstox).
        </div>`;
    }
    if (ipo.status === "upcoming") {
      return `
        <div class="ipo-sub-banner upcoming">
          <strong>🟡 Upcoming Issue.</strong> Bidding opens ${this.formatDate(ipo.openDate)} at 10:00 AM IST. ${ipo.isPreApply ? "Pre-bidding may be supported by select brokers." : ""}
        </div>`;
    }
    return `
      <div class="ipo-sub-banner closed">
        <strong>⚪ Bidding has closed.</strong> ${
          ipo.subscription && ipo.subscription !== "—"
            ? `Final Subscription Rate: <strong>${ipo.subscription}</strong>.`
            : "Awaiting final basis of allotment and exchange listing."
        }
      </div>`;
  }

  renderListingSection(ipo) {
    if (ipo.status !== "closed" && !ipo.listingPrice && !ipo.nseListingPrice) {
      return "";
    }

    const listingPrice = ipo.listingPrice || ipo.nseListingPrice || ipo.bseListingPrice;
    const ltp = ipo.nseLtp ?? ipo.bseLtp;

    return `
      <div class="ipo-detail-section">
        <h4 class="ipo-detail-section-title">🚀 Listing Performance</h4>
        <div class="ipo-detail-grid">
          <div class="ipo-detail-grid-item">
            <span>Issue Price</span>
            <strong>${ipo.price}</strong>
          </div>
          <div class="ipo-detail-grid-item">
            <span>Listing Price</span>
            <strong style="color:var(--color-green);">${listingPrice ? `₹${listingPrice}` : "—"}</strong>
          </div>
          ${
            ltp != null
              ? `
          <div class="ipo-detail-grid-item">
            <span>Current / Last Traded Price</span>
            <strong>₹${ltp}</strong>
          </div>`
              : ""
          }
          ${
            ipo.listingDate
              ? `
          <div class="ipo-detail-grid-item">
            <span>Listing Date</span>
            <strong>${this.formatDate(ipo.listingDate)}</strong>
          </div>`
              : ""
          }
        </div>
      </div>`;
  }

  computeTimeline(ipo, today) {
    const steps = [
      {
        label: "Issue Opens",
        date: ipo.openDate,
        dateStr: this.formatDate(ipo.openDate),
      },
      {
        label: "Issue Closes",
        date: ipo.closeDate,
        dateStr: this.formatDate(ipo.closeDate),
      },
      {
        label: "Basis of Allotment",
        date: ipo.allotmentDate,
        dateStr: this.formatDate(ipo.allotmentDate),
      },
      {
        label: "Exchange Listing",
        date: ipo.listingDate,
        dateStr: this.formatDate(ipo.listingDate),
      },
    ];

    return steps.map((s) => {
      let state = "pending";
      if (s.date) {
        if (s.date < today) state = "completed";
        else if (s.date === today) state = "active";
      }
      return { ...s, state };
    });
  }

  attachDetailListeners() {
    this.hideBrokenImages();
    this.container.querySelector(".ipo-back-btn")?.addEventListener("click", () => {
      this.selectedIpo = null;
      this.subscriptionState = null;
      this.render();
    });

    this.container.querySelector(".ipo-refresh-btn")?.addEventListener("click", () => {
      const ipo = this.selectedIpo;
      this.load(true);
      if (ipo && ipo.status !== "upcoming") this.loadSubscription(ipo, true);
    });
  }

  /**
   * Hides IPO logos that fail to load. Inline onerror attributes are blocked
   * by the extension Content Security Policy, so listeners are bound here.
   */
  hideBrokenImages() {
    this.container
      .querySelectorAll(".ipo-icon-img, .ipo-detail-logo")
      .forEach((img) => {
        const hide = () => {
          img.style.display = "none";
        };
        if (img.complete && img.naturalWidth === 0) hide();
        else img.addEventListener("error", hide, { once: true });
      });
  }

  /* ========================================================================
     Helpers
     ======================================================================== */
  formatDateRange(openDate, closeDate) {
    if (!openDate && !closeDate) return "Dates: To be announced";
    if (openDate && closeDate) {
      return `${this.formatDate(openDate)} – ${this.formatDate(closeDate)}`;
    }
    if (openDate) return `Opens: ${this.formatDate(openDate)}`;
    return `Closes: ${this.formatDate(closeDate)}`;
  }

  getTimesClass(times) {
    if (typeof times !== "number") return "neutral";
    return times >= 1 ? "positive" : "neutral";
  }

  formatTimes(times) {
    return typeof times === "number" ? `${times.toFixed(2)}x` : "—";
  }

  formatShares(count) {
    if (typeof count !== "number") return "—";
    if (count >= 10000000) return `${(count / 10000000).toFixed(2)} Cr`;
    if (count >= 100000) return `${(count / 100000).toFixed(2)} L`;
    return Math.round(count).toLocaleString("en-IN");
  }

  getGmpClass(rawGmp) {
    if (typeof rawGmp !== "number" || rawGmp === 0) return "neutral";
    return rawGmp > 0 ? "positive" : "negative";
  }

  formatDate(date) {
    if (!date) return "TBD";
    const d = new Date(`${date}T00:00:00`);
    if (Number.isNaN(d.getTime())) return String(date);
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  }

  formatDateTime(dtStr) {
    if (!dtStr) return "";
    try {
      const d = new Date(dtStr.replace(" ", "T"));
      if (Number.isNaN(d.getTime())) return String(dtStr);
      return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(d);
    } catch {
      return String(dtStr);
    }
  }

  getTodayIst() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }

  escapeHtml(value) {
    return String(value).replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#039;",
        })[character],
    );
  }
}
