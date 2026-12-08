/**
 * Watchlist View Component
 * Renders user's saved Indian stocks with live quotes, quick actions, and removal.
 */

import { getWatchlist, removeFromWatchlist, addToWatchlist } from '../services/storage.js';
import { marketService } from '../services/market-service.js';
import { formatINR, formatPriceChange } from '../utils/formatting.js';

export class WatchlistViewComponent {
  /**
   * @param {HTMLElement} container
   * @param {object} options
   * @param {(stock: object) => void} options.onSelectStock
   */
  constructor(container, options = {}) {
    this.container = container;
    this.onSelectStock = options.onSelectStock || (() => {});
    this.watchlist = [];
    this.quotesMap = new Map();
    this.isLoading = false;
    this.render();
  }

  render() {
    this.container.innerHTML = `
      <div class="watchlist-panel">
        <div class="watchlist-header">
          <div class="wl-title-group">
            <span class="wl-star-icon">⭐</span>
            <h3 class="wl-title">My Watchlist</h3>
            <span id="wl-count-badge" class="wl-count-badge">0</span>
          </div>
          <button id="wl-refresh-all-btn" class="wl-refresh-btn" title="Refresh all watchlist quotes">
            <span class="refresh-icon">↻</span> Refresh
          </button>
        </div>

        <div id="wl-items-list" class="wl-items-list">
          <!-- Populated dynamically -->
        </div>
      </div>
    `;

    this.listContainer = this.container.querySelector('#wl-items-list');
    this.countBadge = this.container.querySelector('#wl-count-badge');
    this.refreshBtn = this.container.querySelector('#wl-refresh-all-btn');

    this.bindEvents();
  }

  bindEvents() {
    this.refreshBtn.addEventListener('click', () => {
      this.loadWatchlist(true);
    });
  }

  async loadWatchlist(forceRefresh = false) {
    this.watchlist = await getWatchlist();
    this.countBadge.textContent = String(this.watchlist.length);

    if (this.watchlist.length === 0) {
      this.renderEmptyState();
      return;
    }

    if (this.quotesMap.size === 0) {
      this.renderLoadingState();
    }

    try {
      const quotes = await marketService.getBatchQuotes(this.watchlist, forceRefresh);
      this.quotesMap.clear();
      quotes.forEach(q => {
        this.quotesMap.set(q.symbol, q);
      });

      this.renderList();
    } catch (err) {
      console.error('Failed to load watchlist batch quotes:', err);
      this.listContainer.innerHTML = `
        <div class="wl-error-box">
          <span>Failed to load quotes. Please try refreshing.</span>
        </div>
      `;
    }
  }

  renderLoadingState() {
    let skeletonHtml = '';
    for (let i = 0; i < Math.max(3, this.watchlist.length); i++) {
      skeletonHtml += `
        <div class="wl-item skeleton-item">
          <div class="wl-col-name">
            <div class="skeleton-line" style="width: 110px; height: 14px;"></div>
            <div class="skeleton-line" style="width: 60px; height: 10px; margin-top: 4px;"></div>
          </div>
          <div class="wl-col-price">
            <div class="skeleton-line" style="width: 70px; height: 14px;"></div>
            <div class="skeleton-line" style="width: 50px; height: 12px; margin-top: 4px;"></div>
          </div>
        </div>
      `;
    }
    this.listContainer.innerHTML = skeletonHtml;
  }

  renderEmptyState() {
    this.listContainer.innerHTML = `
      <div class="wl-empty-state">
        <div class="wl-empty-icon">☆</div>
        <div class="wl-empty-title">Your Watchlist is Empty</div>
        <div class="wl-empty-subtitle">Track your favorite Indian stocks for fast access.</div>
        <div class="quick-add-section">
          <span>Quick add top stocks:</span>
          <div class="quick-add-pills">
            <button class="quick-add-btn" data-sym="RELIANCE.NS" data-name="Reliance Industries" data-exch="NSE">+ Reliance</button>
            <button class="quick-add-btn" data-sym="TCS.NS" data-name="TCS" data-exch="NSE">+ TCS</button>
            <button class="quick-add-btn" data-sym="INFY.NS" data-name="Infosys" data-exch="NSE">+ Infosys</button>
            <button class="quick-add-btn" data-sym="HDFCBANK.NS" data-name="HDFC Bank" data-exch="NSE">+ HDFC Bank</button>
          </div>
        </div>
      </div>
    `;

    const quickBtns = this.listContainer.querySelectorAll('.quick-add-btn');
    quickBtns.forEach(btn => {
      btn.addEventListener('click', async () => {
        const symbol = btn.getAttribute('data-sym');
        const name = btn.getAttribute('data-name');
        const exchange = btn.getAttribute('data-exch');
        await addToWatchlist({ symbol, ticker: symbol.replace('.NS', ''), name, exchange });
        this.loadWatchlist(true);
      });
    });
  }

  renderList() {
    let html = '';

    this.watchlist.forEach(stock => {
      const quote = this.quotesMap.get(stock.symbol);
      const ticker = stock.ticker || stock.symbol.replace(/\.(NS|BO)$/i, '');
      const exchange = stock.exchange || (stock.symbol.endsWith('.BO') ? 'BSE' : 'NSE');
      const exchClass = exchange === 'BSE' ? 'badge-bse' : 'badge-nse';
      const companyName = stock.name || quote?.companyName || ticker;

      let priceHtml = '<span class="wl-price-loading">—</span>';
      let changeBadgeHtml = '';

      if (quote && !quote.error && quote.price) {
        const chg = formatPriceChange(quote.change, quote.changePercent);
        priceHtml = `<span class="wl-price">${formatINR(quote.price)}</span>`;
        changeBadgeHtml = `
          <span class="wl-change-badge ${chg.badgeClass}">
            ${chg.direction === 'up' ? '▲' : (chg.direction === 'down' ? '▼' : '')} ${chg.percentText}
          </span>
        `;
      }

      html += `
        <div class="wl-item" data-symbol="${stock.symbol}">
          <div class="wl-col-name" data-action="select">
            <div class="wl-ticker-row">
              <span class="wl-ticker">${this.escapeHtml(ticker)}</span>
              <span class="exchange-badge ${exchClass}">${exchange}</span>
            </div>
            <div class="wl-company-name" title="${this.escapeHtml(companyName)}">${this.escapeHtml(companyName)}</div>
          </div>
          <div class="wl-col-price" data-action="select">
            ${priceHtml}
            ${changeBadgeHtml}
          </div>
          <button class="wl-remove-btn" data-action="remove" data-symbol="${stock.symbol}" title="Remove from Watchlist">
            ✕
          </button>
        </div>
      `;
    });

    this.listContainer.innerHTML = html;
    this.attachListListeners();
  }

  attachListListeners() {
    const items = this.listContainer.querySelectorAll('.wl-item');
    items.forEach(item => {
      const symbol = item.getAttribute('data-symbol');
      const stock = this.watchlist.find(s => s.symbol === symbol);

      // Select row click
      const clickableCols = item.querySelectorAll('[data-action="select"]');
      clickableCols.forEach(col => {
        col.addEventListener('click', () => {
          if (stock) this.onSelectStock(stock);
        });
      });

      // Remove button click
      const removeBtn = item.querySelector('[data-action="remove"]');
      if (removeBtn) {
        removeBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          await removeFromWatchlist(symbol);
          await this.loadWatchlist(false);
        });
      }
    });
  }

  escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
