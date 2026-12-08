/**
 * Groww-style Live Market Indices Bar Component (NIFTY 50 & SENSEX)
 * Renders compact side-by-side live index cards pinned near the top of the popup,
 * updates in place on every live tick without flicker, and opens the index quote & chart on click.
 */

const FEATURED_INDICES = [
  {
    key: 'NIFTY',
    symbol: '^NSEI',
    exchange: 'NSE',
    label: 'NIFTY 50',
    name: 'NIFTY 50'
  },
  {
    key: 'SENSEX',
    symbol: '^BSESN',
    exchange: 'BSE',
    label: 'SENSEX',
    name: 'BSE SENSEX'
  }
];

export class MarketIndicesComponent {
  /**
   * @param {HTMLElement} container
   * @param {object} [options]
   * @param {(stock: object) => void} [options.onSelect]
   */
  constructor(container, options = {}) {
    this.container = container;
    this.onSelect = options.onSelect || (() => {});
    this.quotes = new Map();
    this.errors = new Map();
    this.activeSymbol = null;
    this.render();
  }

  setActiveSymbol(symbol) {
    this.activeSymbol = (symbol || '').toUpperCase();
    if (!this.container) return;
    this.container.querySelectorAll('.index-card').forEach((card) => {
      const sym = (card.getAttribute('data-symbol') || '').toUpperCase();
      card.classList.toggle('active', sym === this.activeSymbol);
    });
  }

  /**
   * Updates NIFTY 50 & SENSEX cards smoothly in place without wiping hover/focus state.
   *
   * @param {Record<string, object>} updates Map of symbol -> normalized quote
   * @param {Record<string, string>} [errors] Map of symbol -> error string
   */
  update(updates = {}, errors = {}) {
    let anyChanged = false;

    for (const cfg of FEATURED_INDICES) {
      const nextQuote = updates[cfg.symbol];
      const nextErr = errors[cfg.symbol];
      if (nextQuote) {
        const prevQuote = this.quotes.get(cfg.symbol);
        this.quotes.set(cfg.symbol, nextQuote);
        this.errors.delete(cfg.symbol);
        if (!this.updateCardInPlace(cfg, nextQuote, prevQuote)) {
          anyChanged = true;
        }
      } else if (nextErr && !this.quotes.has(cfg.symbol)) {
        this.errors.set(cfg.symbol, nextErr);
        anyChanged = true;
      }
    }

    if (anyChanged) {
      this.render();
    }
  }

  render() {
    if (!this.container) return;

    this.container.innerHTML = `
      <div class="indices-bar" role="region" aria-label="Live Market Indices">
        ${FEATURED_INDICES.map((cfg) => this.renderCard(cfg)).join('')}
      </div>
    `;

    this.bindEvents();
  }

  renderCard(cfg) {
    const q = this.quotes.get(cfg.symbol);
    const err = this.errors.get(cfg.symbol);
    const isActive = this.activeSymbol === cfg.symbol.toUpperCase();
    const exchClass = cfg.exchange === 'BSE' ? 'badge-bse' : 'badge-nse';

    if (!q) {
      return `
        <button
          type="button"
          class="index-card ${isActive ? 'active' : ''} ${err ? 'is-error' : 'is-loading'}"
          data-symbol="${cfg.symbol}"
          data-exchange="${cfg.exchange}"
          data-name="${cfg.name}"
          title="${err ? this.escapeHtml(err) : `Loading live ${cfg.label}`}"
        >
          <div class="index-card-top">
            <span class="index-name">${cfg.label}</span>
            <span class="index-exch ${exchClass}">${cfg.exchange}</span>
          </div>
          <div class="index-value">${err ? 'Unavailable' : 'Loading...'}</div>
          <div class="index-change price-neutral">${err ? 'Live feed error' : 'Fetching live'}</div>
        </button>
      `;
    }

    const dir = q.priceChange?.direction || 'neutral';
    const chgClass = dir === 'up' ? 'up' : dir === 'down' ? 'down' : 'neutral';
    const changeSummary = `${q.priceChange?.changeText || '0.00'} (${q.priceChange?.percentText || '0.00%'})`;

    return `
      <button
        type="button"
        class="index-card ${isActive ? 'active' : ''}"
        data-symbol="${cfg.symbol}"
        data-exchange="${cfg.exchange}"
        data-name="${cfg.name}"
        title="Click to inspect live ${cfg.label} details & chart"
      >
        <div class="index-card-top">
          <span class="index-name">${cfg.label}</span>
          <span class="index-exch ${exchClass}">${cfg.exchange}</span>
        </div>
        <div class="index-value" data-index-price="${cfg.symbol}">${this.escapeHtml(q.formattedPrice)}</div>
        <div class="index-change ${chgClass}" data-index-change="${cfg.symbol}">${this.escapeHtml(changeSummary)}</div>
      </button>
    `;
  }

  updateCardInPlace(cfg, quote, prevQuote) {
    if (!this.container) return false;
    const card = this.container.querySelector(`.index-card[data-symbol="${cfg.symbol}"]`);
    const priceEl = this.container.querySelector(`[data-index-price="${cfg.symbol}"]`);
    const changeEl = this.container.querySelector(`[data-index-change="${cfg.symbol}"]`);

    if (!card || !priceEl || !changeEl) return false;

    card.classList.remove('is-loading', 'is-error');
    card.classList.toggle('active', this.activeSymbol === cfg.symbol.toUpperCase());

    if (priceEl.textContent !== quote.formattedPrice) {
      priceEl.textContent = quote.formattedPrice;
      if (prevQuote && prevQuote.price !== quote.price) {
        priceEl.classList.remove('tick-up', 'tick-down');
        void priceEl.offsetWidth;
        priceEl.classList.add(quote.price > prevQuote.price ? 'tick-up' : 'tick-down');
      }
    }

    const dir = quote.priceChange?.direction || 'neutral';
    const chgClass = dir === 'up' ? 'up' : dir === 'down' ? 'down' : 'neutral';
    changeEl.className = `index-change ${chgClass}`;
    changeEl.textContent = `${quote.priceChange?.changeText || '0.00'} (${quote.priceChange?.percentText || '0.00%'})`;

    return true;
  }

  bindEvents() {
    if (!this.container) return;
    this.container.querySelectorAll('.index-card').forEach((card) => {
      card.addEventListener('click', () => {
        const symbol = card.getAttribute('data-symbol');
        const exchange = card.getAttribute('data-exchange') || 'NSE';
        const name = card.getAttribute('data-name') || symbol;
        if (symbol) {
          this.onSelect({ symbol, exchange, name });
        }
      });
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

export { FEATURED_INDICES };
