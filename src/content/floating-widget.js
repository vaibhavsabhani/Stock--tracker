/**
 * Floating Price Widget (Content Script)
 * Draggable on-page ticker for the currently selected stock. Can be collapsed
 * into a compact pill that only shows the live price. State (enabled, collapsed,
 * position) is shared across tabs via chrome.storage.local.
 *
 * Content scripts cannot be ES modules, so storage keys are mirrored from
 * src/utils/constants.js (STORAGE_KEYS) below.
 */

(() => {
  if (window.__istFloatingWidgetLoaded) return;
  window.__istFloatingWidgetLoaded = true;

  const KEYS = {
    WIDGET: 'ist_floating_widget',
    LAST_SELECTED_STOCK: 'ist_last_selected_stock',
    SETTINGS: 'ist_settings'
  };

  const DEFAULT_STOCK = { symbol: 'RELIANCE.NS', exchange: 'NSE', name: 'Reliance Industries Ltd' };
  const DEFAULT_REFRESH_SEC = 0.5;
  const MIN_REFRESH_SEC = 0.5;
  const EDGE_GAP = 12;

  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .widget {
      position: fixed;
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      color: #f8fafc;
      background: rgba(13, 19, 33, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(10px);
      user-select: none;
      -webkit-user-select: none;
      line-height: 1.3;
    }
    .widget.dragging { opacity: 0.88; cursor: grabbing; }
    .drag-handle { cursor: grab; touch-action: none; }
    .widget.dragging .drag-handle { cursor: grabbing; }

    .icon-btn {
      flex: none;
      width: 20px;
      height: 20px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: #94a3b8;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      line-height: 1;
      cursor: pointer;
    }
    .icon-btn:hover { background: rgba(255, 255, 255, 0.1); color: #f8fafc; }

    .up { color: #10b981; }
    .down { color: #ef4444; }
    .neutral { color: #94a3b8; }

    @keyframes flash-up { from { background: rgba(16, 185, 129, 0.35); } to { background: transparent; } }
    @keyframes flash-down { from { background: rgba(239, 68, 68, 0.35); } to { background: transparent; } }
    .flash-up { animation: flash-up 0.9s ease-out; border-radius: 4px; }
    .flash-down { animation: flash-down 0.9s ease-out; border-radius: 4px; }

    /* Expanded card */
    .card { width: 236px; padding: 10px 12px 10px; }
    .card-head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
    .card-title { flex: 1; min-width: 0; }
    .ticker { font-size: 13px; font-weight: 700; letter-spacing: 0.02em; }
    .exch {
      display: inline-block;
      margin-left: 4px;
      padding: 1px 4px;
      border-radius: 4px;
      font-size: 9px;
      font-weight: 700;
      vertical-align: 1px;
      background: rgba(59, 130, 246, 0.18);
      color: #60a5fa;
    }
    .exch.bse { background: rgba(139, 92, 246, 0.18); color: #a78bfa; }
    .feed {
      display: inline-block;
      margin-left: 4px;
      padding: 1px 4px;
      border-radius: 4px;
      font-size: 9px;
      font-weight: 700;
      vertical-align: 1px;
    }
    .feed.live { background: rgba(16, 185, 129, 0.16); color: #34d399; }
    .feed.delayed { background: rgba(245, 158, 11, 0.16); color: #fbbf24; }
    .company {
      font-size: 10px;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .price-row { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
    .price { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; padding: 0 2px; margin-left: -2px; }
    .change { font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .meta {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin-top: 6px;
      font-size: 10px;
      color: #64748b;
      font-variant-numeric: tabular-nums;
    }
    .status { display: inline-flex; align-items: center; gap: 4px; }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: #64748b; }
    .dot.status-open { background: #10b981; box-shadow: 0 0 6px #10b981; }
    .dot.status-pre-market, .dot.status-post-market { background: #f59e0b; }
    .dot.status-closed, .dot.status-holiday { background: #ef4444; }
    .error { font-size: 11px; color: #fca5a5; margin-top: 4px; }

    /* Collapsed pill */
    .pill {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 6px 5px 10px;
      border-radius: 999px;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .pill .ticker { font-size: 12px; }
    .pill .price { font-size: 13px; font-weight: 700; }
    .pill .change { font-size: 11px; }
    .pill-btns { display: inline-flex; gap: 2px; margin-left: 2px; }
  `;

  const state = {
    widget: { enabled: false, minimized: false, x: null, y: null },
    stock: DEFAULT_STOCK,
    quote: null,
    error: null,
    refreshSec: DEFAULT_REFRESH_SEC,
    isFetching: false,
    pollGen: 0,
    timer: null
  };

  let host = null;
  let root = null;
  let box = null;

  // ---------------------------------------------------------------------------
  // Storage
  // ---------------------------------------------------------------------------

  async function loadState() {
    const data = await chrome.storage.local.get([KEYS.WIDGET, KEYS.LAST_SELECTED_STOCK, KEYS.SETTINGS]);
    state.widget = { ...state.widget, ...(data[KEYS.WIDGET] || {}) };
    state.stock = data[KEYS.LAST_SELECTED_STOCK] || DEFAULT_STOCK;
    state.refreshSec = readRefreshSec(data[KEYS.SETTINGS]);
  }

  function readRefreshSec(settings) {
    const raw = settings?.refreshInterval ?? DEFAULT_REFRESH_SEC;
    const sec = parseFloat(raw);
    if (!Number.isFinite(sec)) return DEFAULT_REFRESH_SEC;
    // 0 means auto refresh is disabled in settings; the widget still fetches once on show
    if (sec <= 0) return 0;
    return Math.max(sec, MIN_REFRESH_SEC);
  }

  function saveWidget(patch) {
    state.widget = { ...state.widget, ...patch };
    chrome.storage.local.set({ [KEYS.WIDGET]: state.widget });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;

    if (changes[KEYS.WIDGET]) {
      // Use the stored old value: saveWidget() already updated state.widget in this tab
      const prevEnabled = !!changes[KEYS.WIDGET].oldValue?.enabled;
      state.widget ={ ...state.widget, ...(changes[KEYS.WIDGET].newValue || {}) };
      if (state.widget.enabled && !prevEnabled) {
        show();
      } else if (!state.widget.enabled && prevEnabled) {
        hide();
      } else if (state.widget.enabled) {
        render();
      }
    }

    if (changes[KEYS.LAST_SELECTED_STOCK]?.newValue) {
      state.stock = changes[KEYS.LAST_SELECTED_STOCK].newValue;
      state.quote = null;
      state.error = null;
      if (state.widget.enabled) {
        render();
        fetchQuote(false);
      }
    }

    if (changes[KEYS.SETTINGS]) {
      state.refreshSec = readRefreshSec(changes[KEYS.SETTINGS].newValue);
      if (state.widget.enabled) startPolling();
    }
  });

  // Lets the popup check whether this script is already injected
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'IST_WIDGET_PING') {
      sendResponse({ ok: true });
    }
    return false;
  });

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------

  async function fetchQuote(force) {
    if (state.isFetching && !force) return;
    if (state.isFetching) return;
    state.isFetching = true;
    const stock = state.stock;
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'GET_QUOTE',
        symbol: stock.symbol,
        exchange: stock.exchange || 'NSE',
        force
      });
      // Ignore stale responses if the selected stock changed mid-flight
      if (stock !== state.stock) return;
      if (res?.error) throw new Error(res.error);

      const prevPrice = state.quote?.price;
      state.quote = res.quote;
      state.error = null;
      render();
      flashPrice(prevPrice, res.quote.price);
    } catch (err) {
      if (/Extension context invalidated/i.test(err.message)) {
        // Extension was reloaded/updated; this orphaned script can no longer talk to it
        stopPolling();
        hide();
        return;
      }
      state.error = err.message || 'Unable to fetch price';
      render();
    } finally {
      state.isFetching = false;
    }
  }

  function startPolling() {
    stopPolling();
    if (!state.refreshSec) return;
    const gen = ++state.pollGen;
    const intervalMs = state.refreshSec * 1000;
    const scheduleNext = (delayMs) => {
      if (state.pollGen !== gen) return;
      state.timer = setTimeout(async () => {
        if (state.pollGen !== gen) return;
        const startedAt = Date.now();
        try {
          if (!document.hidden) await fetchQuote(true);
        } finally {
          if (state.pollGen === gen && state.timer !== null) {
            const elapsed = Date.now() - startedAt;
            scheduleNext(Math.max(50, intervalMs - elapsed));
          }
        }
      }, delayMs);
    };
    scheduleNext(intervalMs);
  }

  function stopPolling() {
    state.pollGen++;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.widget.enabled) fetchQuote(false);
  });

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function ensureHost() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'ist-floating-widget-host';
    root = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = STYLES;
    box = document.createElement('div');
    box.className = 'widget';
    root.append(style, box);

    box.addEventListener('click', onClick);
    box.addEventListener('pointerdown', onPointerDown);
    box.addEventListener('dblclick', (e) => {
      if (e.target.closest('.drag-handle') && !e.target.closest('button')) {
        saveWidget({ minimized: !state.widget.minimized });
      }
    });
  }

  function show() {
    ensureHost();
    if (!host.isConnected) {
      (document.body || document.documentElement).appendChild(host);
    }
    render();
    fetchQuote(false);
    startPolling();
  }

  function hide() {
    stopPolling();
    if (host?.isConnected) host.remove();
  }

  function render() {
    if (!box) return;
    box.innerHTML = state.widget.minimized ? renderPill() : renderCard();
    applyPosition();
  }

  function view() {
    const q = state.quote;
    const stock = state.stock;
    const ticker = q?.ticker || (stock.symbol || '').replace(/\.(NS|BO)$/i, '');
    const exchange = q?.exchange || stock.exchange || 'NSE';
    const dir = q?.priceChange?.direction || 'neutral';
    const arrow = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '';
    return {
      ticker: escapeHtml(ticker),
      exchange: escapeHtml(exchange),
      company: escapeHtml(q?.companyName || stock.name || ''),
      price: q ? escapeHtml(q.formattedPrice) : '—',
      change: q ? `${arrow} ${escapeHtml(q.priceChange.changeText)} (${escapeHtml(q.priceChange.percentText)})` : '',
      percent: q ? `${arrow} ${escapeHtml(q.priceChange.percentText)}` : '',
      feed: q ? renderFeedTag(q) : '',
      dir
    };
  }

  function renderCard() {
    const v = view();
    const q = state.quote;
    const meta = q
      ? `<div class="meta">
           <span class="status"><span class="dot ${escapeHtml(q.marketPillClass)}"></span>${escapeHtml(q.marketStatusText)}</span>
           <span>${escapeHtml(q.lastUpdatedFormatted)}</span>
         </div>
         <div class="meta">
           <span>H <span class="up">${escapeHtml(q.formattedHigh)}</span></span>
           <span>L <span class="down">${escapeHtml(q.formattedLow)}</span></span>
         </div>`
      : '';

    return `
      <div class="card drag-handle" title="Drag to move · double-click to collapse">
        <div class="card-head">
          <div class="card-title">
            <div class="ticker">${v.ticker}<span class="exch ${v.exchange === 'BSE' ? 'bse' : ''}">${v.exchange}</span>${v.feed}</div>
            <div class="company">${v.company}</div>
          </div>
          <button class="icon-btn" data-action="refresh" title="Refresh">↻</button>
          <button class="icon-btn" data-action="minimize" title="Show price only">–</button>
          <button class="icon-btn" data-action="close" title="Close">×</button>
        </div>
        <div class="price-row">
          <span class="price" data-role="price">${v.price}</span>
          <span class="change ${v.dir}">${v.change}</span>
        </div>
        ${meta}
        ${state.error ? `<div class="error">${escapeHtml(state.error)}</div>` : ''}
      </div>
    `;
  }

  function renderPill() {
    const v = view();
    const title = state.error ? escapeHtml(state.error) : `${v.company} · drag to move · double-click to expand`;
    return `
      <div class="pill drag-handle" title="${title}">
        <span class="ticker">${v.ticker}</span>
        <span class="price" data-role="price">${v.price}</span>
        <span class="change ${v.dir}">${v.percent}</span>
        ${state.quote?.isDelayed ? v.feed : ''}
        <span class="pill-btns">
          <button class="icon-btn" data-action="expand" title="Show details">▢</button>
          <button class="icon-btn" data-action="close" title="Close">×</button>
        </span>
      </div>
    `;
  }

  function renderFeedTag(quote) {
    if (!quote.isDelayed) {
      return '<span class="feed live" title="Live exchange price">LIVE</span>';
    }
    const mins = quote.delayMinutes || 15;
    return `<span class="feed delayed" title="Price is ~${mins} minutes delayed">${mins}m</span>`;
  }

  function flashPrice(prev, next) {
    if (prev == null || next == null || prev === next) return;
    const el = box?.querySelector('[data-role="price"]');
    if (!el) return;
    el.classList.add(next > prev ? 'flash-up' : 'flash-down');
  }

  function onClick(e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'close') saveWidget({ enabled: false });
    else if (action === 'minimize') saveWidget({ minimized: true });
    else if (action === 'expand') saveWidget({ minimized: false });
    else if (action === 'refresh') fetchQuote(true);
  }

  // ---------------------------------------------------------------------------
  // Dragging & positioning
  // ---------------------------------------------------------------------------

  function clampPosition(x, y) {
    const rect = box.getBoundingClientRect();
    const maxX = Math.max(EDGE_GAP, window.innerWidth - rect.width - EDGE_GAP);
    const maxY = Math.max(EDGE_GAP, window.innerHeight - rect.height - EDGE_GAP);
    return {
      x: Math.min(Math.max(x, EDGE_GAP), maxX),
      y: Math.min(Math.max(y, EDGE_GAP), maxY)
    };
  }

  function applyPosition() {
    const rect = box.getBoundingClientRect();
    const x = state.widget.x ?? window.innerWidth - rect.width - 24;
    const y = state.widget.y ?? 24;
    const pos = clampPosition(x, y);
    box.style.left = `${pos.x}px`;
    box.style.top = `${pos.y}px`;
  }

  function onPointerDown(e) {
    if (e.button !== 0 || e.target.closest('button') || !e.target.closest('.drag-handle')) return;
    e.preventDefault();

    const rect = box.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    let moved = false;

    box.setPointerCapture(e.pointerId);
    box.classList.add('dragging');

    const onMove = (ev) => {
      moved = true;
      const pos = clampPosition(ev.clientX - offsetX, ev.clientY - offsetY);
      box.style.left = `${pos.x}px`;
      box.style.top = `${pos.y}px`;
    };

    const onUp = () => {
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', onUp);
      box.removeEventListener('pointercancel', onUp);
      box.classList.remove('dragging');
      if (moved) {
        saveWidget({ x: parseFloat(box.style.left), y: parseFloat(box.style.top) });
      }
    };

    box.addEventListener('pointermove', onMove);
    box.addEventListener('pointerup', onUp);
    box.addEventListener('pointercancel', onUp);
  }

  window.addEventListener('resize', () => {
    if (host?.isConnected) applyPosition();
  });

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------

  loadState().then(() => {
    if (state.widget.enabled) show();
  });
})();
