/**
 * Stock Quote Card Component
 * Renders complete financial overview, OHLV stats, watchlist toggle, and refresh button.
 */

import { isInWatchlist, addToWatchlist, removeFromWatchlist } from '../services/storage.js';

export class StockQuoteComponent {
  /**
   * @param {HTMLElement} container
   * @param {object} options
   * @param {() => void} options.onRefresh
   * @param {() => void} options.onWatchlistChange
   */
  constructor(container, options = {}) {
    this.container = container;
    this.onRefresh = options.onRefresh || (() => {});
    this.onWatchlistChange = options.onWatchlistChange || (() => {});
    this.currentQuote = null;
    this.isRefreshing = false;
  }

  showSkeleton() {
    this.container.innerHTML = `
      <div class="quote-card skeleton-card">
        <div class="skeleton-header">
          <div class="skeleton-line skeleton-title"></div>
          <div class="skeleton-line skeleton-subtitle"></div>
        </div>
        <div class="skeleton-price-section">
          <div class="skeleton-line skeleton-big-price"></div>
          <div class="skeleton-line skeleton-badge"></div>
        </div>
        <div class="skeleton-grid">
          <div class="skeleton-stat"></div>
          <div class="skeleton-stat"></div>
          <div class="skeleton-stat"></div>
          <div class="skeleton-stat"></div>
          <div class="skeleton-stat"></div>
          <div class="skeleton-stat"></div>
        </div>
        <div class="skeleton-footer">
          <div class="skeleton-line skeleton-timestamp"></div>
        </div>
      </div>
    `;
  }

  showError(errorMessage, retryCallback) {
    this.container.innerHTML = `
      <div class="quote-card error-card">
        <div class="error-icon">⚠️</div>
        <div class="error-title">Unable to fetch market data</div>
        <div class="error-message">${this.escapeHtml(errorMessage)}</div>
        <button id="quote-retry-btn" class="retry-btn">
          <span>↻</span> Try Again
        </button>
      </div>
    `;

    const retryBtn = this.container.querySelector('#quote-retry-btn');
    if (retryBtn && retryCallback) {
      retryBtn.addEventListener('click', retryCallback);
    }
  }

  async render(quote) {
    if (!quote) return;
    const prevQuote = this.currentQuote;

    // Fast in-place DOM update for same-symbol live 1-second ticks (avoids flicker and keeps button hover intact)
    if (prevQuote && prevQuote.symbol === quote.symbol && this.updateInPlace(quote, prevQuote)) {
      this.currentQuote = quote;
      return;
    }

    this.currentQuote = quote;

    const inWatchlist = await isInWatchlist(quote.symbol);
    const exchClass = quote.exchange === 'BSE' ? 'badge-bse' : 'badge-nse';
    const ticker = quote.ticker || quote.symbol.replace(/\.(NS|BO)$/i, '');

    const delayBadge = quote.isDelayed
      ? `<span class="feed-badge delayed-badge" title="Public market feed is ~15 min delayed during trading hours">⏱ Delayed Data</span>`
      : `<span class="feed-badge realtime-badge" title="Live market stream">⚡ Real-time</span>`;

    this.container.innerHTML = `
      <div class="quote-card ${quote.priceChange.direction}">
        <!-- Header -->
        <div class="quote-header">
          <div class="quote-title-group">
            <h2 class="company-name" title="${this.escapeHtml(quote.companyName)}">${this.escapeHtml(quote.companyName)}</h2>
            <div class="quote-identifiers">
              <span class="exchange-badge ${exchClass}">${quote.exchange}</span>
              <span class="symbol-code">${quote.exchange}: ${this.escapeHtml(ticker)}</span>
              ${delayBadge}
            </div>
          </div>
          <button id="watchlist-toggle-btn" class="watchlist-star-btn ${inWatchlist ? 'starred' : ''}" title="${inWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'}">
            ${inWatchlist ? '★' : '☆'}
          </button>
        </div>

        <!-- Main LTP Section -->
        <div class="quote-price-section">
          <div class="ltp-value" id="quote-ltp">${quote.formattedPrice}</div>
          <div class="price-change-badge ${quote.priceChange.badgeClass}">
            <span class="change-dir-icon">${quote.priceChange.direction === 'up' ? '▲' : (quote.priceChange.direction === 'down' ? '▼' : '●')}</span>
            <span class="change-text">${quote.priceChange.changeText}</span>
            <span class="percent-text">(${quote.priceChange.percentText})</span>
          </div>
        </div>

        <!-- Market Status Inline -->
        <div class="quote-market-status">
          <span class="status-indicator-dot ${quote.marketPillClass}"></span>
          <span class="market-status-label">${quote.marketStatusText}</span>
        </div>

        <!-- Key Financial Stats Grid (OHLV) -->
        <div class="stats-grid">
          <div class="stat-item">
            <span class="stat-label">Open</span>
            <span class="stat-val" data-stat="open">${quote.formattedOpen}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">Day High</span>
            <span class="stat-val stat-high" data-stat="high">${quote.formattedHigh}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">Day Low</span>
            <span class="stat-val stat-low" data-stat="low">${quote.formattedLow}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">Prev Close</span>
            <span class="stat-val" data-stat="prevClose">${quote.formattedPreviousClose}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">Volume</span>
            <span class="stat-val" data-stat="volume" title="${quote.formattedVolume} shares">${quote.compactVolume}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">52W H / L</span>
            <span class="stat-val font-sm" data-stat="52w">${quote.formatted52WHigh} / ${quote.formatted52WLow}</span>
          </div>
        </div>

        <!-- Footer: Last updated + Refresh Button -->
        <div class="quote-footer">
          <div class="update-meta">
            <span class="meta-label">Last updated:</span>
            <span class="meta-time" id="quote-timestamp">${quote.lastUpdatedFormatted}</span>
          </div>
          <button id="manual-refresh-btn" class="manual-refresh-btn ${this.isRefreshing ? 'updating' : ''}" title="Refresh quote">
            <span class="refresh-icon ${this.isRefreshing ? 'spinning' : ''}">↻</span>
            <span class="refresh-label">${this.isRefreshing ? 'Updating...' : 'Refresh'}</span>
          </button>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  updateInPlace(quote, prevQuote) {
    const card = this.container.querySelector('.quote-card');
    const ltpEl = this.container.querySelector('#quote-ltp');
    if (!card || !ltpEl) return false;

    card.className = `quote-card ${quote.priceChange.direction}`;

    const nameEl = this.container.querySelector('.company-name');
    if (nameEl && quote.companyName) {
      nameEl.textContent = quote.companyName;
      nameEl.title = quote.companyName;
    }

    if (ltpEl.textContent !== quote.formattedPrice) {
      ltpEl.textContent = quote.formattedPrice;
      if (prevQuote.price !== quote.price) {
        ltpEl.classList.remove('tick-up', 'tick-down');
        void ltpEl.offsetWidth;
        ltpEl.classList.add(quote.price > prevQuote.price ? 'tick-up' : 'tick-down');
      }
    }

    const changeBadge = this.container.querySelector('.price-change-badge');
    if (changeBadge) {
      changeBadge.className = `price-change-badge ${quote.priceChange.badgeClass}`;
      const dirIcon = changeBadge.querySelector('.change-dir-icon');
      const chgText = changeBadge.querySelector('.change-text');
      const pctText = changeBadge.querySelector('.percent-text');
      if (dirIcon) {
        dirIcon.textContent =
          quote.priceChange.direction === 'up' ? '▲' : quote.priceChange.direction === 'down' ? '▼' : '●';
      }
      if (chgText) chgText.textContent = quote.priceChange.changeText;
      if (pctText) pctText.textContent = `(${quote.priceChange.percentText})`;
    }

    const dotEl = this.container.querySelector('.status-indicator-dot');
    const statusLabel = this.container.querySelector('.market-status-label');
    if (dotEl) dotEl.className = `status-indicator-dot ${quote.marketPillClass}`;
    if (statusLabel) statusLabel.textContent = quote.marketStatusText;

    const setStat = (key, text, title) => {
      const el = this.container.querySelector(`[data-stat="${key}"]`);
      if (el) {
        el.textContent = text;
        if (title !== undefined) el.title = title;
      }
    };
    setStat('open', quote.formattedOpen);
    setStat('high', quote.formattedHigh);
    setStat('low', quote.formattedLow);
    setStat('prevClose', quote.formattedPreviousClose);
    setStat('volume', quote.compactVolume, `${quote.formattedVolume} shares`);
    setStat('52w', `${quote.formatted52WHigh} / ${quote.formatted52WLow}`);

    const timeEl = this.container.querySelector('#quote-timestamp');
    if (timeEl) timeEl.textContent = quote.lastUpdatedFormatted;

    return true;
  }

  bindEvents() {
    const starBtn = this.container.querySelector('#watchlist-toggle-btn');
    if (starBtn && this.currentQuote) {
      starBtn.addEventListener('click', async () => {
        const isStarred = starBtn.classList.contains('starred');
        if (isStarred) {
          await removeFromWatchlist(this.currentQuote.symbol);
          starBtn.classList.remove('starred');
          starBtn.textContent = '☆';
          starBtn.title = 'Add to Watchlist';
        } else {
          await addToWatchlist(this.currentQuote);
          starBtn.classList.add('starred');
          starBtn.textContent = '★';
          starBtn.title = 'Remove from Watchlist';
        }
        this.onWatchlistChange();
      });
    }

    const refreshBtn = this.container.querySelector('#manual-refresh-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        if (!this.isRefreshing) {
          this.setRefreshing(true);
          this.onRefresh();
        }
      });
    }
  }

  setRefreshing(state) {
    this.isRefreshing = state;
    const refreshBtn = this.container.querySelector('#manual-refresh-btn');
    if (refreshBtn) {
      if (state) {
        refreshBtn.classList.add('updating');
        const icon = refreshBtn.querySelector('.refresh-icon');
        const label = refreshBtn.querySelector('.refresh-label');
        if (icon) icon.classList.add('spinning');
        if (label) label.textContent = 'Updating...';
      } else {
        refreshBtn.classList.remove('updating');
        const icon = refreshBtn.querySelector('.refresh-icon');
        const label = refreshBtn.querySelector('.refresh-label');
        if (icon) icon.classList.remove('spinning');
        if (label) label.textContent = 'Refresh';
      }
    }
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
