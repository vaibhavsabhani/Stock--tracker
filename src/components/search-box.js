/**
 * Search Box Component
 * Supports debounced searching, keyboard navigation, instant suggestions, and recent searches.
 */

import { debounce } from '../utils/debounce.js';
import { marketService } from '../services/market-service.js';
import { getRecentSearches, addRecentSearch } from '../services/storage.js';

export class SearchBoxComponent {
  /**
   * @param {HTMLElement} container
   * @param {object} options
   * @param {(stock: object) => void} options.onSelect
   */
  constructor(container, options = {}) {
    this.container = container;
    this.onSelect = options.onSelect || (() => {});
    this.selectedIndex = -1;
    this.results = [];
    this.isDropdownOpen = false;

    this.debouncedSearch = debounce(this.performSearch.bind(this), 350);
    this.render();
  }

  render() {
    this.container.innerHTML = `
      <div class="search-box-wrapper">
        <div class="search-input-container">
          <span class="search-icon">🔍</span>
          <input
            type="text"
            id="stock-search-input"
            class="search-input"
            placeholder="Search company, NSE/BSE symbol (e.g. Reliance, TCS, INFY)..."
            autocomplete="off"
            spellcheck="false"
          />
          <button id="search-clear-btn" class="search-clear-btn" style="display: none;" title="Clear search">✕</button>
        </div>
        <div id="search-dropdown" class="search-dropdown" style="display: none;"></div>
      </div>
    `;

    this.inputEl = this.container.querySelector('#stock-search-input');
    this.clearBtn = this.container.querySelector('#search-clear-btn');
    this.dropdownEl = this.container.querySelector('#search-dropdown');

    this.bindEvents();
  }

  bindEvents() {
    this.inputEl.addEventListener('input', (e) => {
      const query = e.target.value;
      if (query.trim()) {
        this.clearBtn.style.display = 'block';
        this.showLoadingDropdown();
        this.debouncedSearch(query);
      } else {
        this.clearBtn.style.display = 'none';
        this.showRecentSearches();
      }
    });

    this.inputEl.addEventListener('focus', () => {
      if (!this.inputEl.value.trim()) {
        this.showRecentSearches();
      } else if (this.results.length > 0) {
        this.openDropdown();
      }
    });

    this.clearBtn.addEventListener('click', () => {
      this.inputEl.value = '';
      this.clearBtn.style.display = 'none';
      this.results = [];
      this.closeDropdown();
      this.inputEl.focus();
    });

    this.inputEl.addEventListener('keydown', (e) => {
      if (!this.isDropdownOpen) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.selectedIndex = Math.min(this.selectedIndex + 1, this.results.length - 1);
        this.updateActiveItem();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.selectedIndex = Math.max(this.selectedIndex - 1, 0);
        this.updateActiveItem();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (this.selectedIndex >= 0 && this.results[this.selectedIndex]) {
          this.selectItem(this.results[this.selectedIndex]);
        } else if (this.results.length > 0) {
          this.selectItem(this.results[0]);
        }
      } else if (e.key === 'Escape') {
        this.closeDropdown();
      }
    });

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
      if (!this.container.contains(e.target)) {
        this.closeDropdown();
      }
    });
  }

  showLoadingDropdown() {
    this.dropdownEl.innerHTML = `
      <div class="search-loading-item">
        <span class="spinner-small"></span> Searching Indian stocks...
      </div>
    `;
    this.openDropdown();
  }

  async showRecentSearches() {
    const recents = await getRecentSearches();
    if (!recents || recents.length === 0) {
      this.closeDropdown();
      return;
    }

    this.results = recents;
    this.selectedIndex = -1;

    let html = `<div class="dropdown-section-title"><span>🕒 Recent Searches</span></div>`;
    recents.forEach((item, idx) => {
      html += this.renderResultItem(item, idx, true);
    });

    this.dropdownEl.innerHTML = html;
    this.attachItemClickListeners();
    this.openDropdown();
  }

  async performSearch(query) {
    if (!query.trim()) return;

    try {
      const results = await marketService.searchStocks(query, 12);
      this.results = results;
      this.selectedIndex = -1;

      if (results.length === 0) {
        const cleanTicker = query.trim().toUpperCase().replace(/\s+/g, '');
        const directNse = { symbol: `${cleanTicker}.NS`, ticker: cleanTicker, exchange: 'NSE', name: `${cleanTicker} (NSE) — Direct Lookup`, source: 'direct' };
        const directBse = { symbol: `${cleanTicker}.BO`, ticker: cleanTicker, exchange: 'BSE', name: `${cleanTicker} (BSE) — Direct Lookup`, source: 'direct' };
        this.results = [directNse, directBse];

        let html = `
          <div class="search-empty-state">
            <span>No match found for "<strong>${this.escapeHtml(query)}</strong>"</span>
            <small>Showing direct symbol lookups below — tap to try the live price.</small>
          </div>
          <div class="dropdown-section-title"><span>Try Direct Symbol</span></div>
        `;
        [directNse, directBse].forEach((item, idx) => {
          html += this.renderResultItem(item, idx, false);
        });
        this.dropdownEl.innerHTML = html;
        this.attachItemClickListeners();
      } else {
        let html = `<div class="dropdown-section-title"><span>Search Results</span></div>`;
        results.forEach((item, idx) => {
          html += this.renderResultItem(item, idx, false);
        });
        this.dropdownEl.innerHTML = html;
        this.attachItemClickListeners();
      }

      this.openDropdown();
    } catch (err) {
      this.dropdownEl.innerHTML = `
        <div class="search-error-item">
          <span>Search error: ${err.message}</span>
        </div>
      `;
      this.openDropdown();
    }
  }


  renderResultItem(item, index, isRecent = false) {
    const exchange = item.exchange || 'NSE';
    const exchClass = exchange === 'BSE' ? 'badge-bse' : 'badge-nse';
    const ticker = item.ticker || item.symbol.replace(/\.(NS|BO)$/i, '');

    let tagHtml = '';
    if (isRecent) {
      tagHtml = '<span class="recent-tag">Recent</span>';
    } else if (item.source === 'direct') {
      tagHtml = '<span class="sector-tag" style="background:rgba(245,158,11,0.15);color:#f59e0b;">Direct</span>';
    } else if (item.sector) {
      tagHtml = `<span class="sector-tag">${this.escapeHtml(item.sector)}</span>`;
    }

    return `
      <div class="search-result-item" data-index="${index}">
        <div class="result-info">
          <div class="result-main-line">
            <span class="result-ticker">${this.escapeHtml(ticker)}</span>
            <span class="exchange-badge ${exchClass}">${exchange}</span>
          </div>
          <div class="result-name">${this.escapeHtml(item.name || item.companyName || ticker)}</div>
        </div>
        ${tagHtml}
      </div>
    `;
  }


  attachItemClickListeners() {
    const items = this.dropdownEl.querySelectorAll('.search-result-item');
    items.forEach(el => {
      el.addEventListener('click', () => {
        const index = parseInt(el.getAttribute('data-index'), 10);
        if (this.results[index]) {
          this.selectItem(this.results[index]);
        }
      });
    });
  }

  updateActiveItem() {
    const items = this.dropdownEl.querySelectorAll('.search-result-item');
    items.forEach((el, idx) => {
      if (idx === this.selectedIndex) {
        el.classList.add('active');
        el.scrollIntoView({ block: 'nearest' });
      } else {
        el.classList.remove('active');
      }
    });
  }

  async selectItem(stock) {
    this.inputEl.value = '';
    this.clearBtn.style.display = 'none';
    this.closeDropdown();
    await addRecentSearch(stock);
    this.onSelect(stock);
  }

  openDropdown() {
    this.dropdownEl.style.display = 'block';
    this.isDropdownOpen = true;
  }

  closeDropdown() {
    this.dropdownEl.style.display = 'none';
    this.isDropdownOpen = false;
    this.selectedIndex = -1;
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
