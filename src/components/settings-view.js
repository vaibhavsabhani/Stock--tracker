/**
 * Settings View Component
 * Provider configuration, API key management, refresh intervals, and cache controls.
 */

import { getSettings, saveSettings } from "../services/storage.js";
import { marketService } from "../services/market-service.js";
import { PROVIDERS, EXCHANGES } from "../utils/constants.js";

export class SettingsViewComponent {
  /**
   * @param {HTMLElement} container
   * @param {object} options
   * @param {() => void} options.onSettingsSaved
   */
  constructor(container, options = {}) {
    this.container = container;
    this.onSettingsSaved = options.onSettingsSaved || (() => {});
    this.settings = null;
    this.render();
  }

  async render() {
    this.settings = await getSettings();

    this.container.innerHTML = `
      <div class="settings-panel">
        <div class="settings-header">
          <span class="settings-icon">⚙️</span>
          <h3 class="settings-title">Extension Settings</h3>
        </div>

        <form id="settings-form" class="settings-form">
          <!-- Market Data Provider Section -->
          <div class="form-group">
            <label class="form-label" for="setting-provider">Market Data Provider</label>
            <select id="setting-provider" class="form-select">
              <option value="${PROVIDERS.LIVE}" ${this.settings.provider === PROVIDERS.LIVE ? "selected" : ""}>
                Live Market Feed (NSE &amp; BSE · No Key)
              </option>
              <option value="${PROVIDERS.NSE}" ${this.settings.provider === PROVIDERS.NSE ? "selected" : ""}>
                NSE India Direct (Strict · No Fallback)
              </option>
              <option value="${PROVIDERS.YAHOO}" ${this.settings.provider === PROVIDERS.YAHOO ? "selected" : ""}>
                Yahoo Finance (~15 min Delayed · NSE & BSE)
              </option>
              <option value="${PROVIDERS.ALPHA_VANTAGE}" ${this.settings.provider === PROVIDERS.ALPHA_VANTAGE ? "selected" : ""}>
                Alpha Vantage (Requires API Key)
              </option>
              <option value="${PROVIDERS.TWELVE_DATA}" ${this.settings.provider === PROVIDERS.TWELVE_DATA ? "selected" : ""}>
                Twelve Data (Requires API Key)
              </option>
              <option value="${PROVIDERS.GROWW}" ${this.settings.provider === PROVIDERS.GROWW ? "selected" : ""}>
                Groww API (Requires Access Token)
              </option>
              <option value="${PROVIDERS.CUSTOM}" ${this.settings.provider === PROVIDERS.CUSTOM ? "selected" : ""}>
                Custom REST Endpoint
              </option>
            </select>
            <small class="form-hint" id="provider-hint">
              Exact real-time NSE &amp; BSE stock quotes, indices, search and intraday charts with no API key required and no delayed fallback.
            </small>
          </div>

          <!-- API Key (Visible for Alpha Vantage / Twelve Data / Groww / Custom) -->
          <div class="form-group" id="api-key-group" style="display: none;">
            <label class="form-label" for="setting-api-key">API Key</label>
            <div class="input-with-action">
              <input
                type="password"
                id="setting-api-key"
                class="form-input"
                placeholder="Enter your API key..."
                value="${this.escapeHtml(this.settings.apiKey || "")}"
                autocomplete="off"
              />
              <button type="button" id="toggle-key-visibility" class="input-action-btn" title="Toggle visibility">👁</button>
            </div>
            <small class="form-hint">Stored securely in local extension storage.</small>
          </div>

          <!-- Custom Endpoint URL (Visible for Custom Provider) -->
          <div class="form-group" id="custom-endpoint-group" style="display: none;">
            <label class="form-label" for="setting-custom-endpoint">Custom API Endpoint URL</label>
            <input
              type="url"
              id="setting-custom-endpoint"
              class="form-input"
              placeholder="https://api.yourcompany.com/stocks"
              value="${this.escapeHtml(this.settings.customEndpoint || "")}"
            />
            <small class="form-hint">Proxy URL conforming to the MarketDataProvider specification.</small>
          </div>

          <!-- Auto Refresh Interval -->
          <div class="form-group">
            <label class="form-label" for="setting-refresh-interval">Auto Refresh Interval (While Open)</label>
            <select id="setting-refresh-interval" class="form-select">
              <option value="0.5" ${Number(this.settings.refreshInterval) === 0.5 ? "selected" : ""}>Every 0.5 seconds (Ultra Live · Default)</option>
              <option value="1" ${Number(this.settings.refreshInterval) === 1 ? "selected" : ""}>Every 1 second (Fast)</option>
              <option value="2" ${Number(this.settings.refreshInterval) === 2 ? "selected" : ""}>Every 2 seconds (Live Ticker)</option>
              <option value="3" ${Number(this.settings.refreshInterval) === 3 ? "selected" : ""}>Every 3 seconds</option>
              <option value="5" ${Number(this.settings.refreshInterval) === 5 ? "selected" : ""}>Every 5 seconds</option>
              <option value="10" ${Number(this.settings.refreshInterval) === 10 ? "selected" : ""}>Every 10 seconds</option>
              <option value="15" ${Number(this.settings.refreshInterval) === 15 ? "selected" : ""}>Every 15 seconds</option>
              <option value="30" ${Number(this.settings.refreshInterval) === 30 ? "selected" : ""}>Every 30 seconds</option>
              <option value="60" ${Number(this.settings.refreshInterval) === 60 ? "selected" : ""}>Every 60 seconds</option>
              <option value="0" ${Number(this.settings.refreshInterval) === 0 ? "selected" : ""}>Manual Only (Off)</option>
            </select>
          </div>

          <!-- Number Formatting -->
          <div class="form-group">
            <label class="form-label" for="setting-number-format">Number & Volume Format</label>
            <select id="setting-number-format" class="form-select">
              <option value="indian" ${this.settings.numberFormat === "indian" ? "selected" : ""}>Indian System (₹, Lakhs, Crores)</option>
              <option value="standard" ${this.settings.numberFormat === "standard" ? "selected" : ""}>International (₹, Millions, Billions)</option>
            </select>
          </div>

          <!-- Default Exchange -->
          <div class="form-group">
            <label class="form-label" for="setting-default-exchange">Default Exchange Preference</label>
            <select id="setting-default-exchange" class="form-select">
              <option value="${EXCHANGES.NSE}" ${this.settings.defaultExchange === EXCHANGES.NSE ? "selected" : ""}>National Stock Exchange (NSE)</option>
              <option value="${EXCHANGES.BSE}" ${this.settings.defaultExchange === EXCHANGES.BSE ? "selected" : ""}>Bombay Stock Exchange (BSE)</option>
            </select>
          </div>

          <!-- Save Button & Toast Feedback -->
          <div class="settings-actions">
            <button type="submit" id="save-settings-btn" class="primary-btn">
              💾 Save Settings
            </button>
            <button type="button" id="clear-cache-btn" class="secondary-btn" title="Clear cached quotes">
              🧹 Clear Cache
            </button>
          </div>

          <div id="settings-toast" class="settings-toast" style="display: none;"></div>
        </form>
      </div>
    `;

    this.bindEvents();
    this.updateConditionalFields();
  }

  bindEvents() {
    const providerSelect = this.container.querySelector("#setting-provider");
    if (providerSelect) {
      providerSelect.addEventListener("change", () =>
        this.updateConditionalFields(),
      );
    }

    const toggleKeyBtn = this.container.querySelector("#toggle-key-visibility");
    const keyInput = this.container.querySelector("#setting-api-key");
    if (toggleKeyBtn && keyInput) {
      toggleKeyBtn.addEventListener("click", () => {
        const isPassword = keyInput.getAttribute("type") === "password";
        keyInput.setAttribute("type", isPassword ? "text" : "password");
        toggleKeyBtn.textContent = isPassword ? "🔒" : "👁";
      });
    }

    const form = this.container.querySelector("#settings-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        await this.handleSave();
      });
    }

    const clearCacheBtn = this.container.querySelector("#clear-cache-btn");
    if (clearCacheBtn) {
      clearCacheBtn.addEventListener("click", () => {
        marketService.clearCache();
        this.showToast("✓ Local cache successfully cleared!", "success");
      });
    }
  }

  updateConditionalFields() {
    const provider = this.container.querySelector("#setting-provider").value;
    const keyGroup = this.container.querySelector("#api-key-group");
    const endpointGroup = this.container.querySelector(
      "#custom-endpoint-group",
    );
    const hint = this.container.querySelector("#provider-hint");

    if (provider === PROVIDERS.LIVE) {
      keyGroup.style.display = "none";
      endpointGroup.style.display = "none";
      hint.textContent =
        "Exact real-time NSE & BSE stock quotes, indices, search and intraday charts with no API key required and no delayed fallback.";
    } else if (provider === PROVIDERS.NSE) {
      keyGroup.style.display = "none";
      endpointGroup.style.display = "none";
      hint.textContent =
        "Direct live NSE equities from nseindia.com (unofficial, no key) with zero delayed fallback. Throws an error if NSE blocks the request or for non-NSE symbols.";
    } else if (provider === PROVIDERS.YAHOO) {
      keyGroup.style.display = "none";
      endpointGroup.style.display = "none";
      hint.textContent =
        "Yahoo Finance quotes for NSE & BSE are ~15 minutes delayed. No API key required.";
    } else if (provider === PROVIDERS.ALPHA_VANTAGE) {
      keyGroup.style.display = "block";
      endpointGroup.style.display = "none";
      hint.textContent =
        "Alpha Vantage requires a free or premium API key from alphavantage.co.";
    } else if (provider === PROVIDERS.TWELVE_DATA) {
      keyGroup.style.display = "block";
      endpointGroup.style.display = "none";
      hint.textContent =
        "Twelve Data requires an API key from twelvedata.com for Indian exchange symbols.";
    } else if (provider === PROVIDERS.GROWW) {
      keyGroup.style.display = "block";
      endpointGroup.style.display = "none";
      hint.textContent =
        "Groww requires an access token from the Groww Trade API. Quotes are fetched live for NSE and BSE cash equities.";
    } else if (provider === PROVIDERS.CUSTOM) {
      keyGroup.style.display = "block";
      endpointGroup.style.display = "block";
      hint.textContent =
        "Connect your own private backend API proxy for live Indian equities.";
    }
  }

  async handleSave() {
    const provider = this.container.querySelector("#setting-provider").value;
    const apiKey = this.container
      .querySelector("#setting-api-key")
      .value.trim();
    const customEndpoint = this.container
      .querySelector("#setting-custom-endpoint")
      .value.trim();
    const parsedInterval = parseFloat(
      this.container.querySelector("#setting-refresh-interval").value,
    );
    const refreshInterval = Number.isFinite(parsedInterval) ? parsedInterval : 0.5;
    const numberFormat = this.container.querySelector(
      "#setting-number-format",
    ).value;
    const defaultExchange = this.container.querySelector(
      "#setting-default-exchange",
    ).value;

    const newSettings = {
      provider,
      apiKey,
      customEndpoint,
      refreshInterval,
      numberFormat,
      defaultExchange,
    };

    await saveSettings(newSettings);
    marketService.clearCache();
    this.settings = newSettings;
    this.showToast("✓ Settings saved successfully!", "success");
    this.onSettingsSaved();
  }

  showToast(message, type = "success") {
    const toast = this.container.querySelector("#settings-toast");
    if (!toast) return;

    toast.textContent = message;
    toast.className = `settings-toast toast-${type}`;
    toast.style.display = "block";

    setTimeout(() => {
      toast.style.display = "none";
    }, 3000);
  }

  escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
}
