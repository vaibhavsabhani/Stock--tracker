/**
 * Bullion View Component (Gold & Silver Market)
 * Live 24K Gold, 22K Gold & 999 Silver rates per city (default Rajkot),
 * with 24K / 22K / Silver purity filter tabs, 3% GST switch, and custom weight calculator.
 * Free live feed with zero API key and zero rate limit.
 */

import { bullionService } from "../services/bullion-service.js";
import { formatINR } from "../utils/formatting.js";
import { getBullionSettings, saveBullionSettings } from "../services/storage.js";
import { BULLION_CITIES } from "../utils/constants.js";

export class BullionViewComponent {
  constructor(container) {
    this.container = container;
    this.rates = null;
    this.loading = false;
    this.hasLoaded = false;
    this.isChangingCity = false;
    this.highlightPrices = false;
    this.error = "";
    this.city = "Rajkot";
    this.activeMetal = "24k"; // '24k' | '22k' | 'silver' | 'calc'
    this.includeGst = false;
    this.calcMetal = "24k";
    this.calcGrams = 10;

    this.readyPromise = this.init();
  }

  async init() {
    try {
      const saved = await getBullionSettings();
      if (saved) {
        if (saved.city) this.city = saved.city;
        if (saved.activeMetal) this.activeMetal = saved.activeMetal;
        if (typeof saved.includeGst === "boolean") this.includeGst = saved.includeGst;
        if (saved.calcMetal) this.calcMetal = saved.calcMetal;
        if (saved.calcGrams) this.calcGrams = Number(saved.calcGrams) || 10;
      }
    } catch (e) {
      console.warn("Failed to load bullion settings:", e);
    }

    this.render();
  }

  async load(forceRefresh = false) {
    await this.readyPromise;
    this.loading = true;
    this.error = "";
    if (forceRefresh && !this.rates) {
      this.rates = null;
    }
    this.render();

    try {
      const newRates = await bullionService.getBullionRates({
        forceRefresh,
        city: this.city,
      });
      this.rates = newRates;
      this.hasLoaded = true;
      this.error = "";
      this.highlightPrices = true;
      setTimeout(() => {
        this.highlightPrices = false;
        this.container
          ?.querySelectorAll(".rate-updated-flash")
          ?.forEach((el) => el.classList.remove("rate-updated-flash"));
      }, 1200);
    } catch (err) {
      this.rates = null;
      this.error =
        err.message || `Failed to retrieve live bullion rates for ${this.city}.`;
    } finally {
      this.loading = false;
      this.isChangingCity = false;
      this.render();
    }
  }

  renderCityOptions() {
    const cityList =
      this.rates?.availableCities?.length > 0
        ? this.rates.availableCities
        : BULLION_CITIES;

    const isCustomCity = !cityList.some(
      (c) => c.toLowerCase() === this.city.toLowerCase(),
    );

    return `
      ${cityList.map(
        (c) => `
        <option value="${this.escapeHtml(c)}" ${c.toLowerCase() === this.city.toLowerCase() ? "selected" : ""}>
          ${this.escapeHtml(c)}${c === "Rajkot" ? " (Default)" : ""}
        </option>`,
      ).join("")}
      ${isCustomCity ? `<option value="${this.escapeHtml(this.city)}" selected>${this.escapeHtml(this.city)}</option>` : ""}
    `;
  }

  render() {
    if (this.loading && !this.rates) {
      this.container.innerHTML = `
        <div class="bullion-panel">
          <div class="bullion-header">
            <div class="bullion-title-row">
              <span class="bullion-icon">🪙</span>
              <h2 class="bullion-title">Gold & Silver Rates</h2>
            </div>
            <p class="bullion-subtitle">Fetching live rates for ${this.escapeHtml(this.city)}...</p>
          </div>
          <div class="bullion-empty">
            <div class="bullion-spinner"></div>
            <span>Fetching live 24K, 22K Gold & Silver rates (${this.escapeHtml(this.city)})...</span>
          </div>
        </div>`;
      return;
    }

    if (this.error) {
      this.container.innerHTML = `
        <div class="bullion-panel">
          <div class="bullion-header">
            <div>
              <div class="bullion-title-row">
                <span class="bullion-icon">🪙</span>
                <h2 class="bullion-title">Gold & Silver Rates</h2>
              </div>
              <p class="bullion-subtitle">Live Bullion Data (${this.escapeHtml(this.city)})</p>
            </div>
            <button type="button" class="bullion-refresh-btn" title="Retry fetching live rates">↻ Refresh</button>
          </div>

          <div class="bullion-location-bar">
            <div class="location-select-wrap">
              <span class="location-icon" aria-hidden="true">📍</span>
              <label for="bullion-city-select" class="location-label">City:</label>
              <select id="bullion-city-select" class="bullion-city-select" title="Select city">
                ${this.renderCityOptions()}
              </select>
            </div>
          </div>

          <div class="bullion-error-card">
            <span class="bullion-error-icon">⚠️</span>
            <div class="bullion-error-title">Error Loading Bullion Rates</div>
            <div class="bullion-error-detail">${this.escapeHtml(this.error)}</div>
            <div class="bullion-error-actions">
              <button type="button" class="primary-btn bullion-retry-btn">↻ Try Again</button>
            </div>
          </div>
        </div>`;
      this.attachErrorListeners();
      return;
    }

    const { gold, silver, formattedTime, goldSilverRatio, source, marketZone = {} } = this.rates;
    const cityName = this.rates.city || this.city;

    const g24k10g = gold.sizes24k.find((s) => s.grams === 10) || {
      basePrice: gold.pricePerGram24k * 10,
      gstPrice: gold.pricePerGram24k * 10 * 1.03,
    };
    const g22k10g = gold.sizes22k.find((s) => s.grams === 10) || {
      basePrice: gold.pricePerGram22k * 10,
      gstPrice: gold.pricePerGram22k * 10 * 1.03,
    };
    const s1kg = silver.sizes.find((s) => s.grams === 1000) || {
      basePrice: silver.pricePerGram * 1000,
      gstPrice: silver.pricePerGram * 1000 * 1.03,
    };

    const g24ChgClass = gold.isPositive ? "price-up" : "price-down";
    const g24Sign = gold.isPositive ? "+" : "";
    const g22Pct = gold.changePct22k ?? gold.changePct;
    const g22ChgClass = (gold.isPositive22k ?? gold.isPositive) ? "price-up" : "price-down";
    const g22Sign = (gold.isPositive22k ?? gold.isPositive) ? "+" : "";
    const sChgClass = silver.isPositive ? "price-up" : "price-down";
    const sSign = silver.isPositive ? "+" : "";

    this.container.innerHTML = `
      <div class="bullion-panel">
        <!-- Top Header -->
        <div class="bullion-header">
          <div>
            <div class="bullion-title-row">
              <span class="bullion-icon">🪙</span>
              <h2 class="bullion-title">Gold & Silver Market</h2>
              <span class="bullion-badge-live">LIVE · FREE</span>
            </div>
            <p class="bullion-subtitle">${this.rates?.availableCities?.length ? `${this.rates.availableCities.length} Live Cities · ` : ""}24K, 22K Gold &amp; 999 Silver · No Rate Limit</p>
          </div>
          <button type="button" class="bullion-refresh-btn" title="Refresh live rates">↻ Refresh</button>
        </div>

        <!-- City Filter Bar -->
        <div class="bullion-location-bar">
          <div class="location-select-wrap">
            <span class="location-icon" aria-hidden="true">📍</span>
            <label for="bullion-city-select" class="location-label">City:</label>
            <select id="bullion-city-select" class="bullion-city-select" ${this.isChangingCity ? "disabled" : ""} title="Select Indian city">
              ${this.renderCityOptions()}
            </select>
          </div>
          <div class="bullion-zone-badge">
            ${this.isChangingCity ? `<span class="city-updating-spinner">⏳ Updating...</span>` : `🏛️ ${this.escapeHtml(marketZone.shortZone || "Sarafa")}`}
          </div>
        </div>

        <!-- 3 Highlight Summary Cards -->
        <div class="bullion-overview-grid">
          <!-- 24K Gold Card -->
          <div class="bullion-card ${this.activeMetal === "24k" ? "selected" : ""}" data-card-metal="24k" role="button" tabindex="0">
            <div class="bullion-card-top">
              <span class="metal-badge gold-24k">24K · ${this.escapeHtml(cityName)}</span>
              <span class="metal-change ${g24ChgClass}">${g24Sign}${gold.changePct.toFixed(2)}%</span>
            </div>
            <div class="metal-main-price ${this.highlightPrices ? "rate-updated-flash" : ""}">
              ${formatINR(this.includeGst ? g24k10g.gstPrice : g24k10g.basePrice, { decimals: 0 })}
            </div>
            <div class="metal-sub-info">
              <span>10g ${this.includeGst ? "(+3% GST)" : "(Base)"}</span>
              <span class="rate-per-gram">${formatINR(this.includeGst ? gold.pricePerGram24k * 1.03 : gold.pricePerGram24k, { decimals: 0 })}/g</span>
            </div>
          </div>

          <!-- 22K Gold Card -->
          <div class="bullion-card ${this.activeMetal === "22k" ? "selected" : ""}" data-card-metal="22k" role="button" tabindex="0">
            <div class="bullion-card-top">
              <span class="metal-badge gold-22k">22K · ${this.escapeHtml(cityName)}</span>
              <span class="metal-change ${g22ChgClass}">${g22Sign}${g22Pct.toFixed(2)}%</span>
            </div>
            <div class="metal-main-price ${this.highlightPrices ? "rate-updated-flash" : ""}">
              ${formatINR(this.includeGst ? g22k10g.gstPrice : g22k10g.basePrice, { decimals: 0 })}
            </div>
            <div class="metal-sub-info">
              <span>10g ${this.includeGst ? "(+3% GST)" : "(Base)"}</span>
              <span class="rate-per-gram">${formatINR(this.includeGst ? gold.pricePerGram22k * 1.03 : gold.pricePerGram22k, { decimals: 0 })}/g</span>
            </div>
          </div>

          <!-- Silver Card -->
          <div class="bullion-card ${this.activeMetal === "silver" ? "selected" : ""}" data-card-metal="silver" role="button" tabindex="0">
            <div class="bullion-card-top">
              <span class="metal-badge silver-999">Silver 999</span>
              <span class="metal-change ${sChgClass}">${sSign}${silver.changePct.toFixed(2)}%</span>
            </div>
            <div class="metal-main-price ${this.highlightPrices ? "rate-updated-flash" : ""}">
              ${formatINR(this.includeGst ? s1kg.gstPrice : s1kg.basePrice, { decimals: 0 })}
            </div>
            <div class="metal-sub-info">
              <span>1 kg ${this.includeGst ? "(+3% GST)" : "(Base)"}</span>
              <span class="rate-per-gram">${formatINR(this.includeGst ? silver.pricePerGram * 1.03 : silver.pricePerGram, { decimals: 1 })}/g</span>
            </div>
          </div>
        </div>

        <!-- 24K / 22K / Silver Filter Tabs & GST Toggle -->
        <div class="bullion-controls">
          <div class="bullion-subtabs" role="tablist" aria-label="Purity & Metal Filters">
            <button type="button" class="bullion-tab-btn ${this.activeMetal === "24k" ? "active" : ""}" data-metal="24k" role="tab" aria-selected="${this.activeMetal === "24k"}">
              🥇 24K Gold
            </button>
            <button type="button" class="bullion-tab-btn ${this.activeMetal === "22k" ? "active" : ""}" data-metal="22k" role="tab" aria-selected="${this.activeMetal === "22k"}">
              💍 22K Gold
            </button>
            <button type="button" class="bullion-tab-btn ${this.activeMetal === "silver" ? "active" : ""}" data-metal="silver" role="tab" aria-selected="${this.activeMetal === "silver"}">
              🥈 Silver
            </button>
            <button type="button" class="bullion-tab-btn ${this.activeMetal === "calc" ? "active" : ""}" data-metal="calc" role="tab" aria-selected="${this.activeMetal === "calc"}">
              🧮 Calc
            </button>
          </div>

          <label class="bullion-gst-toggle" title="Toggle 3% GST">
            <input type="checkbox" id="bullion-gst-checkbox" ${this.includeGst ? "checked" : ""}>
            <span class="gst-slider"></span>
            <span class="gst-label">3% GST</span>
          </label>
        </div>

        <!-- Filtered Table / Calculator -->
        <div class="bullion-tab-content">
          ${this.renderActiveSection()}
        </div>

        <!-- Footer Meta -->
        <div class="bullion-footer-meta">
          <div class="meta-row">
            <span><strong>City:</strong> ${this.escapeHtml(cityName)}</span>
            <span>•</span>
            <span><strong>Zone:</strong> ${this.escapeHtml(marketZone.zone || "Sarafa")}</span>
            <span>•</span>
            <span><strong>Gold/Silver:</strong> ${goldSilverRatio}</span>
            <span>•</span>
            <span><strong>Updated:</strong> ${formattedTime} IST</span>
          </div>
          <p class="bullion-note">
            Source: ${this.escapeHtml(source)}. Retail jewelry prices may include local jeweler making charges (5%–15%) and applicable 3% GST.
          </p>
        </div>
      </div>`;

    this.attachListeners();
  }

  renderActiveSection() {
    const cityName = this.rates.city || this.city;

    if (this.activeMetal === "24k") {
      return this.renderSizesTable({
        title: `24 Karat Pure Gold (${cityName})`,
        subtitle: `Investment-grade 999 pure gold bars & coins in ${cityName}`,
        items: this.rates.gold.sizes24k,
        ratePerGram: this.rates.gold.pricePerGram24k,
        badgeText: "999 Purity",
        badgeClass: "gold-24k",
      });
    }

    if (this.activeMetal === "22k") {
      return this.renderSizesTable({
        title: `22 Karat Jewelry Gold (${cityName})`,
        subtitle: `BIS 916 Hallmark standard jewelry rate in ${cityName}`,
        items: this.rates.gold.sizes22k,
        ratePerGram: this.rates.gold.pricePerGram22k,
        badgeText: "BIS 916",
        badgeClass: "gold-22k",
      });
    }

    if (this.activeMetal === "silver") {
      return this.renderSizesTable({
        title: `999 Pure Silver (${cityName})`,
        subtitle: `Fine silver coins & bar denominations in ${cityName}`,
        items: this.rates.silver.sizes,
        ratePerGram: this.rates.silver.pricePerGram,
        badgeText: "999 Silver",
        badgeClass: "silver-999",
      });
    }

    return this.renderCalculator();
  }

  renderSizesTable({ title, subtitle, items, ratePerGram, badgeText, badgeClass }) {
    const effectivePerGram = this.includeGst ? ratePerGram * 1.03 : ratePerGram;

    return `
      <div class="bullion-section">
        <div class="section-heading-row">
          <div>
            <div class="section-title-wrap">
              <h3 class="section-title">${this.escapeHtml(title)}</h3>
              <span class="metal-badge ${badgeClass}">${badgeText}</span>
            </div>
            <p class="section-desc">${this.escapeHtml(subtitle)}</p>
          </div>
          <div class="rate-per-gram-badge">
            <span class="label">1g:</span>
            <strong>${formatINR(effectivePerGram, { decimals: 0 })}</strong>
          </div>
        </div>

        <div class="table-wrapper" tabindex="0">
          <table class="bullion-table">
            <thead>
              <tr>
                <th>Weight</th>
                <th>Base Rate</th>
                <th class="${this.includeGst ? "active-col-head" : ""}">With 3% GST</th>
                <th>GST (3%)</th>
              </tr>
            </thead>
            <tbody>
              ${items
                .map((row) => {
                  const isBenchmark = row.grams === 10 || row.grams === 1000;
                  return `
                    <tr class="${isBenchmark ? "benchmark-row" : ""}">
                      <td class="tier-weight-cell">
                        <div class="tier-label-group">
                          <span class="tier-label">${row.label}</span>
                          <span class="tier-note">${row.note}</span>
                        </div>
                      </td>
                      <td class="tier-price-cell ${!this.includeGst ? "highlight-col" : ""}">
                        ${formatINR(row.basePrice, { decimals: 0 })}
                      </td>
                      <td class="tier-price-cell ${this.includeGst ? "highlight-col gst-active-val" : ""}">
                        ${formatINR(row.gstPrice, { decimals: 0 })}
                      </td>
                      <td class="tier-gst-amount-cell">+${formatINR(row.gstAmount, { decimals: 0 })}</td>
                    </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  renderCalculator() {
    const { gold, silver } = this.rates;
    const perGram =
      this.calcMetal === "22k"
        ? gold.pricePerGram22k
        : this.calcMetal === "18k"
          ? gold.pricePerGram18k
          : this.calcMetal === "silver"
            ? silver.pricePerGram
            : gold.pricePerGram24k;

    const metalName =
      this.calcMetal === "22k"
        ? "22K Gold (916)"
        : this.calcMetal === "18k"
          ? "18K Gold (750)"
          : this.calcMetal === "silver"
            ? "Silver (999)"
            : "24K Gold (999)";

    const g = Math.max(0.1, Number(this.calcGrams) || 10);
    const baseTotal = perGram * g;
    const gstTotal = baseTotal * 0.03;
    const grandTotal = baseTotal + gstTotal;

    return `
      <div class="bullion-section">
        <div class="section-heading-row">
          <div>
            <h3 class="section-title">Custom Weight Calculator (${this.escapeHtml(this.rates.city || this.city)})</h3>
            <p class="section-desc">Compute exact base & GST price for any custom gram weight</p>
          </div>
        </div>

        <div class="calculator-box">
          <div class="calc-form-group">
            <label class="calc-label">Select Purity / Metal</label>
            <div class="calc-metal-pills">
              <button type="button" class="calc-pill ${this.calcMetal === "24k" ? "active" : ""}" data-calc-metal="24k">24K Gold</button>
              <button type="button" class="calc-pill ${this.calcMetal === "22k" ? "active" : ""}" data-calc-metal="22k">22K Gold</button>
              <button type="button" class="calc-pill ${this.calcMetal === "18k" ? "active" : ""}" data-calc-metal="18k">18K Gold</button>
              <button type="button" class="calc-pill ${this.calcMetal === "silver" ? "active" : ""}" data-calc-metal="silver">Silver</button>
            </div>
          </div>

          <div class="calc-form-group">
            <label class="calc-label" for="calc-grams-input">Weight in Grams</label>
            <div class="calc-input-row">
              <input id="calc-grams-input" type="number" min="0.1" step="0.1" value="${g}" class="calc-number-input" />
              <span class="calc-unit-tag">grams</span>
            </div>
            <div class="calc-quick-presets">
              ${[1, 4, 8, 10, 50, 100, 1000]
                .map(
                  (preset) =>
                    `<button type="button" class="calc-preset-btn ${g === preset ? "active" : ""}" data-preset-val="${preset}">${preset === 1000 ? "1 kg" : `${preset}g`}</button>`,
                )
                .join("")}
            </div>
          </div>

          <div class="calc-result-card">
            <div class="result-header">
              <span class="result-metal">${metalName}</span>
              <span class="result-rate-tag">Rate: ${formatINR(perGram, { decimals: 2 })}/g</span>
            </div>
            <div class="result-breakdown-list">
              <div class="breakdown-item">
                <span>Base Metal (${g}g)</span>
                <strong>${formatINR(baseTotal, { decimals: 2 })}</strong>
              </div>
              <div class="breakdown-item">
                <span>3% GST</span>
                <strong class="gst-tax-val">+${formatINR(gstTotal, { decimals: 2 })}</strong>
              </div>
              <div class="breakdown-divider"></div>
              <div class="breakdown-item total">
                <span>Total (with 3% GST)</span>
                <strong class="grand-total-val">${formatINR(grandTotal, { decimals: 2 })}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }

  attachListeners() {
    this.container
      .querySelector(".bullion-refresh-btn")
      ?.addEventListener("click", () => this.load(true));

    const citySelect = this.container.querySelector("#bullion-city-select");
    citySelect?.addEventListener("change", async (e) => {
      const selected = e.target.value.trim();
      if (selected && selected !== this.city) {
        this.city = selected;
        this.isChangingCity = true;
        await saveBullionSettings({ city: this.city });
        this.render();
        await this.load(false);
      }
    });

    this.container.querySelectorAll("[data-card-metal]").forEach((card) => {
      card.addEventListener("click", () => {
        const metal = card.dataset.cardMetal;
        if (metal && metal !== this.activeMetal) {
          this.activeMetal = metal;
          saveBullionSettings({ activeMetal: this.activeMetal });
          this.render();
        }
      });
    });

    this.container.querySelectorAll("[data-metal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeMetal = btn.dataset.metal;
        saveBullionSettings({ activeMetal: this.activeMetal });
        this.render();
      });
    });

    const gstCheck = this.container.querySelector("#bullion-gst-checkbox");
    gstCheck?.addEventListener("change", (e) => {
      this.includeGst = e.target.checked;
      saveBullionSettings({ includeGst: this.includeGst });
      this.render();
    });

    this.container.querySelectorAll("[data-calc-metal]").forEach((pill) => {
      pill.addEventListener("click", () => {
        this.calcMetal = pill.dataset.calcMetal;
        saveBullionSettings({ calcMetal: this.calcMetal });
        this.render();
      });
    });

    this.container.querySelectorAll("[data-preset-val]").forEach((preset) => {
      preset.addEventListener("click", () => {
        this.calcGrams = parseFloat(preset.dataset.presetVal) || 10;
        saveBullionSettings({ calcGrams: this.calcGrams });
        this.render();
      });
    });

    const gramsInput = this.container.querySelector("#calc-grams-input");
    gramsInput?.addEventListener("input", (e) => {
      const val = parseFloat(e.target.value);
      if (!Number.isNaN(val) && val > 0) {
        this.calcGrams = val;
        saveBullionSettings({ calcGrams: this.calcGrams });

        const perGram =
          this.calcMetal === "22k"
            ? this.rates.gold.pricePerGram22k
            : this.calcMetal === "18k"
              ? this.rates.gold.pricePerGram18k
              : this.calcMetal === "silver"
                ? this.rates.silver.pricePerGram
                : this.rates.gold.pricePerGram24k;

        const baseTotal = perGram * val;
        const gstTotal = baseTotal * 0.03;
        const grandTotal = baseTotal + gstTotal;

        const resultCard = this.container.querySelector(".calc-result-card");
        if (resultCard) {
          const items = resultCard.querySelectorAll(".breakdown-item strong");
          if (items.length >= 3) {
            items[0].textContent = formatINR(baseTotal, { decimals: 2 });
            items[1].textContent = `+${formatINR(gstTotal, { decimals: 2 })}`;
            items[2].textContent = formatINR(grandTotal, { decimals: 2 });
          }
        }
      }
    });
  }

  attachErrorListeners() {
    this.container
      .querySelector(".bullion-retry-btn")
      ?.addEventListener("click", () => this.load(true));

    this.container
      .querySelector(".bullion-refresh-btn")
      ?.addEventListener("click", () => this.load(true));

    const citySelect = this.container.querySelector("#bullion-city-select");
    citySelect?.addEventListener("change", async (e) => {
      const selected = e.target.value.trim();
      if (selected && selected !== this.city) {
        this.city = selected;
        await saveBullionSettings({ city: this.city });
        this.load(false);
      }
    });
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
