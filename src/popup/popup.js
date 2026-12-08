/**
 * Popup Controller
 * Orchestrates components, tab routing, storage state, and auto-refresh cycles.
 */

import { MarketStatusComponent } from "../components/market-status.js";
import {
  MarketIndicesComponent,
  FEATURED_INDICES,
} from "../components/market-indices.js";
import { SearchBoxComponent } from "../components/search-box.js";
import { StockQuoteComponent } from "../components/stock-quote.js";
import { PriceChartComponent } from "../components/price-chart.js";
import { WatchlistViewComponent } from "../components/watchlist-view.js";
import { IpoViewComponent } from "../components/ipo-view.js";
import { BullionViewComponent } from "../components/bullion-view.js";
import { SipViewComponent } from "../components/sip-view.js";
import { SettingsViewComponent } from "../components/settings-view.js";
import { marketService } from "../services/market-service.js";
import { syncMarketHolidays } from "../services/market-hours.js";
import {
  getSettings,
  getLastSelectedStock,
  setLastSelectedStock,
  getFloatingWidgetState,
  saveFloatingWidgetState,
} from "../services/storage.js";

class PopupController {
  constructor() {
    this.currentStock = null;
    this.activeTab = "tracker";
    this.autoRefreshTimer = null;
    this.isRefreshingQuote = false;
    this.refreshGeneration = 0;
    this.selectGeneration = 0;
    this.lastWatchlistRefreshAt = 0;
    this.lastIpoRefreshAt = 0;
    this.lastBullionRefreshAt = 0;
    this.components = {};
  }

  async init() {
    this.isFullPage = this.detectFullPageMode();
    if (this.isFullPage) {
      document.documentElement.classList.add("fullpage-html");
      document.body.classList.add("fullpage-mode");
    }

    this.setupTabs();
    this.initFloatButton();
    this.initMaximizeButton();
    this.initMarketStatus();
    this.initMarketIndices();
    this.initSearchBox();
    this.initStockQuote();
    this.initPriceChart();
    this.initWatchlist();
    this.initIpo();
    this.initBullion();
    this.initSip();
    this.initSettings();

    // Ensure toolbar badge reflects current market status immediately on popup open
    try {
      chrome.runtime?.sendMessage?.({ type: "SYNC_BADGE" })?.catch?.(() => {});
    } catch {
      // Ignore outside extension context
    }

    // Check URL params for deep-linked tab when opening maximized website view
    const params = new URLSearchParams(window.location.search);
    const requestedTab = params.get("tab");
    const validTabs = ["tracker", "watchlist", "ipo", "bullion", "sip", "settings"];

    // Dynamically sync live NSE trading holidays (re-renders status bar if updated)
    syncMarketHolidays().then((count) => {
      if (count > 0) this.components.marketStatus?.render();
    });

    // Load last viewed or default stock + start live indices & auto refresh
    this.refreshMarketIndices();
    const lastStock = await getLastSelectedStock();
    await this.selectStock(
      lastStock || {
        symbol: "RELIANCE.NS",
        exchange: "NSE",
        name: "Reliance Industries Ltd",
      },
    );

    if (requestedTab && validTabs.includes(requestedTab) && requestedTab !== "tracker") {
      await this.switchTab(requestedTab);
    } else {
      requestAnimationFrame(() => this.updateTabIndicator());
    }

    // Start auto refresh
    await this.startAutoRefresh();
  }

  detectFullPageMode() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "full") return true;
    return typeof window !== "undefined" && window.innerWidth >= 560;
  }

  setupTabs() {
    const tabList = document.querySelector(".nav-tabs");
    const tabButtons = Array.from(document.querySelectorAll(".nav-tab-btn"));

    tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetTab = btn.getAttribute("data-tab");
        if (targetTab) this.switchTab(targetTab);
      });
    });

    tabList?.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const currentIdx = tabButtons.indexOf(document.activeElement);
      if (currentIdx === -1) return;
      e.preventDefault();

      let nextIdx = currentIdx;
      if (e.key === "ArrowRight") nextIdx = (currentIdx + 1) % tabButtons.length;
      else if (e.key === "ArrowLeft")
        nextIdx = (currentIdx - 1 + tabButtons.length) % tabButtons.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = tabButtons.length - 1;

      const nextBtn = tabButtons[nextIdx];
      if (nextBtn) {
        nextBtn.focus();
        const targetTab = nextBtn.getAttribute("data-tab");
        if (targetTab) this.switchTab(targetTab);
      }
    });

    requestAnimationFrame(() => this.updateTabIndicator());
    window.addEventListener("resize", () => {
      requestAnimationFrame(() => this.updateTabIndicator());
    });
  }

  updateTabIndicator() {
    const tabList = document.querySelector(".nav-tabs");
    const indicator = tabList?.querySelector(".nav-tab-indicator");
    const activeBtn = tabList?.querySelector(".nav-tab-btn.active");
    if (!tabList || !indicator || !activeBtn || !activeBtn.offsetWidth) return;

    indicator.style.width = `${activeBtn.offsetWidth}px`;
    indicator.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
  }

  async switchTab(targetTab) {
    this.activeTab = targetTab;

    const tabButtons = document.querySelectorAll(".nav-tab-btn");
    const tabContents = document.querySelectorAll(".tab-content");

    tabButtons.forEach((b) => {
      const isSelected = b.getAttribute("data-tab") === targetTab;
      b.classList.toggle("active", isSelected);
      b.setAttribute("aria-selected", isSelected ? "true" : "false");
      b.setAttribute("tabindex", isSelected ? "0" : "-1");
      if (isSelected) {
        b.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });

    this.updateTabIndicator();

    tabContents.forEach((c) => {
      const isPanel = c.id === `tab-${targetTab}`;
      c.classList.toggle("active", isPanel);
      c.hidden = !isPanel;
      if (isPanel) {
        c.setAttribute("tabindex", "0");
      } else {
        c.removeAttribute("tabindex");
      }
    });

    const mainEl = document.querySelector(".app-main");
    if (mainEl) mainEl.scrollTop = 0;

    if (targetTab === "tracker") {
      this.refreshMarketIndices();
    } else if (targetTab === "watchlist" && this.components.watchlist) {
      await this.components.watchlist.loadWatchlist(false);
    } else if (targetTab === "ipo" && this.components.ipo) {
      if (!this.components.ipo.hasLoaded && !this.components.ipo.loading) {
        await this.components.ipo.load();
      }
    } else if (targetTab === "bullion" && this.components.bullion) {
      if (!this.components.bullion.hasLoaded && !this.components.bullion.loading) {
        await this.components.bullion.load();
      }
    } else if (targetTab === "sip" && this.components.sip) {
      if (this.components.sip.funds.length === 0 && !this.components.sip.loading) {
        await this.components.sip.load();
      }
    } else if (targetTab === "settings" && this.components.settings) {
      await this.components.settings.render();
    }
  }

  async initFloatButton() {
    const btn = document.getElementById("float-widget-btn");
    const label = btn.querySelector(".float-label");
    const hint = document.getElementById("float-hint");

    const sync = (enabled) => {
      btn.classList.toggle("active", enabled);
      label.textContent = enabled ? "Floating" : "Float";
      hint.hidden = true;
    };

    sync((await getFloatingWidgetState()).enabled);

    btn.addEventListener("click", async () => {
      const { enabled } = await getFloatingWidgetState();
      if (enabled) {
        await saveFloatingWidgetState({ enabled: false });
        sync(false);
        return;
      }

      await saveFloatingWidgetState({ enabled: true });
      sync(true);

      if (await this.ensureWidgetInActiveTab()) {
        // Close the popup so the floating widget on the page is visible
        window.close();
      } else {
        hint.textContent =
          "Floating is on, but browser pages like this one can't show it. Switch to any website to see it.";
        hint.hidden = false;
      }
    });
  }

  initMaximizeButton() {
    const btn = document.getElementById("maximize-view-btn");
    if (!btn) return;
    const label = btn.querySelector(".max-label");

    if (this.isFullPage) {
      btn.title = "Toggle browser fullscreen";
      if (label) label.textContent = "Fullscreen";

      const syncFs = () => {
        const fs = Boolean(document.fullscreenElement);
        btn.classList.toggle("active", fs);
        if (label) label.textContent = fs ? "Exit Full" : "Fullscreen";
      };

      document.addEventListener("fullscreenchange", syncFs);
      btn.addEventListener("click", async () => {
        try {
          if (document.fullscreenElement) {
            await document.exitFullscreen();
          } else {
            await document.documentElement.requestFullscreen();
          }
        } catch {
          // Ignore fullscreen API rejections
        }
      });
      return;
    }

    btn.addEventListener("click", async () => {
      const targetTab = encodeURIComponent(this.activeTab || "tracker");
      const relativeUrl = `src/popup/popup.html?view=full&tab=${targetTab}`;
      try {
        if (chrome.tabs?.create && chrome.runtime?.getURL) {
          await chrome.tabs.create({ url: chrome.runtime.getURL(relativeUrl) });
          window.close();
          return;
        }
      } catch {
        // Fallback outside chrome.tabs context
      }
      window.open(`popup.html?view=full&tab=${targetTab}`, "_blank", "noopener");
    });
  }

  /**
   * Tabs opened before the extension was installed/reloaded don't have the
   * content script yet, so inject it on demand (activeTab grants access).
   *
   * @returns {Promise<boolean>} whether the widget can show on the active tab
   */
  async ensureWidgetInActiveTab() {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab?.id || !isWidgetAllowedUrl(tab.url)) return false;

    try {
      await chrome.tabs.sendMessage(tab.id, { type: "IST_WIDGET_PING" });
      return true;
    } catch {
      // No content script listening yet — inject it
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["src/content/floating-widget.js"],
      });
      return true;
    } catch {
      // Page blocks extension scripts (e.g. other extensions' pages, PDF viewer)
      return false;
    }
  }

  initMarketStatus() {
    const root = document.getElementById("market-status-root");
    this.components.marketStatus = new MarketStatusComponent(root);
    this.components.marketStatus.startClock();
  }

  initMarketIndices() {
    const root = document.getElementById("market-indices-root");
    if (!root) return;
    this.components.marketIndices = new MarketIndicesComponent(root, {
      onSelect: async (indexStock) => {
        if (this.activeTab !== "tracker") {
          await this.switchTab("tracker");
        }
        await this.selectStock(indexStock);
      },
    });
  }

  initSearchBox() {
    const root = document.getElementById("search-box-root");
    this.components.searchBox = new SearchBoxComponent(root, {
      onSelect: (stock) => {
        this.selectStock(stock);
      },
    });
  }

  initStockQuote() {
    const root = document.getElementById("stock-quote-root");
    this.components.stockQuote = new StockQuoteComponent(root, {
      onRefresh: () => {
        this.refreshCurrentQuote(true);
      },
      onWatchlistChange: () => {
        if (this.components.watchlist) {
          this.components.watchlist.loadWatchlist(false);
        }
      },
    });
  }

  initPriceChart() {
    const root = document.getElementById("price-chart-root");
    this.components.priceChart = new PriceChartComponent(root);
  }

  initWatchlist() {
    const root = document.getElementById("watchlist-root");
    this.components.watchlist = new WatchlistViewComponent(root, {
      onSelectStock: (stock) => {
        this.selectStock(stock);
        this.switchTab("tracker");
      },
    });
  }

  initSettings() {
    const root = document.getElementById("settings-root");
    this.components.settings = new SettingsViewComponent(root, {
      onSettingsSaved: async () => {
        await this.startAutoRefresh();
        if (this.currentStock) {
          await this.refreshCurrentQuote(true);
        }
      },
    });
  }

  initIpo() {
    const root = document.getElementById("ipo-root");
    this.components.ipo = new IpoViewComponent(root);
  }

  initBullion() {
    const root = document.getElementById("bullion-root");
    if (root) {
      this.components.bullion = new BullionViewComponent(root);
    }
  }

  initSip() {
    const root = document.getElementById("sip-root");
    if (root) {
      this.components.sip = new SipViewComponent(root);
    }
  }

  async selectStock(stock) {
    if (!stock || !stock.symbol) return;
    const selGen = ++this.selectGeneration;
    this.currentStock = stock;
    this.components.marketIndices?.setActiveSymbol(stock.symbol);
    await setLastSelectedStock(stock);
    if (selGen !== this.selectGeneration) return;

    // 1. Show skeleton loader
    this.components.stockQuote.showSkeleton();

    // 2. Fetch quote and update
    try {
      const quote = await marketService.getQuote(
        stock.symbol,
        stock.exchange || "NSE",
        true,
      );
      if (selGen !== this.selectGeneration) return;
      await this.components.stockQuote.render(quote);

      // 3. Load chart
      await this.components.priceChart.loadChart(stock, true);
    } catch (err) {
      if (selGen !== this.selectGeneration) return;
      console.error("Error fetching stock quote:", err);
      this.components.stockQuote.showError(err.message, () => {
        this.selectStock(stock);
      });
    }
  }

  async refreshMarketIndices() {
    if (!this.components.marketIndices) return;

    const updates = {};
    const errors = {};

    await Promise.all(
      FEATURED_INDICES.map(async (cfg) => {
        try {
          const quote = await marketService.getQuote(cfg.symbol, cfg.exchange, true);
          updates[cfg.symbol] = quote;
        } catch (err) {
          errors[cfg.symbol] = err.message || "Unavailable";
        }
      }),
    );

    this.components.marketIndices.update(updates, errors);

    // If user is currently viewing NIFTY 50 or SENSEX on Tracker, keep quote card synced without extra fetch
    const curSym = (this.currentStock?.symbol || "").toUpperCase();
    if (this.activeTab === "tracker" && updates[curSym]) {
      await this.components.stockQuote.render(updates[curSym]);
    }
  }

  async refreshCurrentQuote(force = false) {
    if (!this.currentStock) return;
    if (this.isRefreshingQuote) {
      this.components.stockQuote.setRefreshing(false);
      return;
    }

    this.isRefreshingQuote = true;
    try {
      const quote = await marketService.getQuote(
        this.currentStock.symbol,
        this.currentStock.exchange || "NSE",
        force,
      );
      await this.components.stockQuote.render(quote);
    } catch (err) {
      console.warn("Auto refresh failed for current quote:", err);
    } finally {
      this.isRefreshingQuote = false;
      this.components.stockQuote.setRefreshing(false);
    }
  }

  async startAutoRefresh() {
    this.refreshGeneration++;
    const gen = this.refreshGeneration;

    if (this.autoRefreshTimer) {
      clearTimeout(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }

    const settings = await getSettings();
    if (this.refreshGeneration !== gen) return;

    const intervalSec = parseFloat(settings.refreshInterval);
    const resolvedInterval = Number.isFinite(intervalSec) ? intervalSec : 0.5;

    if (resolvedInterval <= 0) return;

    const intervalMs = Math.max(200, Math.round(resolvedInterval * 1000));
    const scheduleNext = (delayMs) => {
      if (this.refreshGeneration !== gen) return;
      this.autoRefreshTimer = setTimeout(async () => {
        if (this.refreshGeneration !== gen) return;
        const startedAt = Date.now();
        try {
          const tasks = [];
          const curSym = (this.currentStock?.symbol || "").toUpperCase();
          const curIsFeaturedIndex = FEATURED_INDICES.some(
            (idx) => idx.symbol === curSym,
          );

          if (this.activeTab === "tracker") {
            tasks.push(this.refreshMarketIndices());
            if (!curIsFeaturedIndex) {
              tasks.push(this.refreshCurrentQuote(true));
            }
          } else if (
            this.activeTab === "watchlist" &&
            this.components.watchlist &&
            startedAt - this.lastWatchlistRefreshAt >= Math.max(intervalMs, 5000)
          ) {
            this.lastWatchlistRefreshAt = startedAt;
            tasks.push(this.components.watchlist.loadWatchlist(true));
          } else if (
            this.activeTab === "ipo" &&
            this.components.ipo &&
            startedAt - this.lastIpoRefreshAt >= Math.max(intervalMs, 60000)
          ) {
            this.lastIpoRefreshAt = startedAt;
            tasks.push(this.components.ipo.load());
          } else if (
            this.activeTab === "bullion" &&
            this.components.bullion &&
            startedAt - this.lastBullionRefreshAt >= Math.max(intervalMs, 30000)
          ) {
            this.lastBullionRefreshAt = startedAt;
            tasks.push(this.components.bullion.load(false));
          }

          await Promise.allSettled(tasks);
        } finally {
          if (this.refreshGeneration === gen && this.autoRefreshTimer !== null) {
            const elapsed = Date.now() - startedAt;
            scheduleNext(Math.max(50, intervalMs - elapsed));
          }
        }
      }, delayMs);
    };

    scheduleNext(intervalMs);
  }

  destroy() {
    this.refreshGeneration++;
    if (this.autoRefreshTimer) {
      clearTimeout(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }
    if (this.components.marketStatus) {
      this.components.marketStatus.destroy();
    }
  }
}

/**
 * Chrome blocks extensions from injecting into its own pages and the Web Store
 */
function isWidgetAllowedUrl(url) {
  // Without a readable URL we can't tell; let injection decide
  if (!url) return true;
  if (!/^https?:\/\//i.test(url)) return false;
  return !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(
    url,
  );
}

// Bootstrap on DOM Ready
document.addEventListener("DOMContentLoaded", () => {
  const app = new PopupController();
  app.init();

  window.addEventListener("unload", () => {
    app.destroy();
  });
});
