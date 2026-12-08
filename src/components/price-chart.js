/**
 * Lightweight Canvas Price Chart Component
 * Supports Line (Area) and Candlestick (OHLC) views across 1D, 1W, 1M, 1Y, and All-time
 * with interactive crosshair, OHLC tooltips, Zoom In/Out (+/-/wheel), drag-to-pan, and Reset.
 */

import { formatINR, formatISTTime } from '../utils/formatting.js';
import { marketService } from '../services/market-service.js';

const CHART_TYPE_KEY = 'ist_chart_type';
const MIN_VISIBLE_POINTS = 6;

export class PriceChartComponent {
  /**
   * @param {HTMLElement} container
   */
  constructor(container) {
    this.container = container;
    this.activeRange = '1D';
    this.chartType = this.loadChartType(); // 'line' | 'candle'
    this.currentStock = null;
    this.points = [];
    this.viewStart = 0;
    this.viewEnd = 0;
    this.canvas = null;
    this.ctx = null;
    this.hoverPoint = null;
    this.isDragging = false;
    this.dragStartX = 0;
    this.dragStartViewStart = 0;
    this.dragStartViewEnd = 0;
    this.render();
  }

  loadChartType() {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(CHART_TYPE_KEY) : null;
      return saved === 'candle' ? 'candle' : 'line';
    } catch {
      return 'line';
    }
  }

  saveChartType(type) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CHART_TYPE_KEY, type);
      }
    } catch {
      // Ignore storage failures
    }
  }

  render() {
    this.container.innerHTML = `
      <div class="chart-container">
        <div class="chart-header">
          <div class="chart-header-row">
            <span class="chart-title">Price Performance</span>
            <div class="chart-type-selector" role="group" aria-label="Chart Type">
              <button type="button" class="chart-type-btn ${this.chartType === 'line' ? 'active' : ''}" data-chart-type="line" title="Line Chart">Line</button>
              <button type="button" class="chart-type-btn ${this.chartType === 'candle' ? 'active' : ''}" data-chart-type="candle" title="Candlestick Chart (OHLC)">Candle</button>
            </div>
          </div>
          <div class="chart-header-row">
            <div class="timeframe-selector">
              <button type="button" class="timeframe-btn active" data-range="1D">1D</button>
              <button type="button" class="timeframe-btn" data-range="1W">1W</button>
              <button type="button" class="timeframe-btn" data-range="1M">1M</button>
              <button type="button" class="timeframe-btn" data-range="1Y">1Y</button>
              <button type="button" class="timeframe-btn" data-range="ALL">All</button>
            </div>
            <div class="chart-zoom-controls" role="group" aria-label="Zoom Controls">
              <button type="button" id="chart-zoom-out" class="zoom-btn" title="Zoom Out (or scroll down)">−</button>
              <button type="button" id="chart-zoom-in" class="zoom-btn" title="Zoom In (or scroll up)">+</button>
              <button type="button" id="chart-zoom-reset" class="zoom-btn zoom-reset-btn" title="Reset Zoom (or double-click chart)" disabled>↺</button>
            </div>
          </div>
        </div>
        <div class="chart-canvas-wrapper" style="position: relative;">
          <canvas id="stock-chart-canvas" width="360" height="150"></canvas>
          <div id="chart-tooltip" class="chart-tooltip" style="display: none;"></div>
          <div id="chart-loading" class="chart-loading-overlay" style="display: none;">
            <span class="spinner-small"></span> Loading chart...
          </div>
        </div>
      </div>
    `;

    this.canvas = this.container.querySelector('#stock-chart-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.tooltipEl = this.container.querySelector('#chart-tooltip');
    this.loadingEl = this.container.querySelector('#chart-loading');
    this.zoomInBtn = this.container.querySelector('#chart-zoom-in');
    this.zoomOutBtn = this.container.querySelector('#chart-zoom-out');
    this.zoomResetBtn = this.container.querySelector('#chart-zoom-reset');

    this.bindEvents();
  }

  bindEvents() {
    const chartTypeButtons = this.container.querySelectorAll('.chart-type-btn');
    chartTypeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextType = btn.getAttribute('data-chart-type');
        if (!nextType || nextType === this.chartType) return;
        this.chartType = nextType;
        this.saveChartType(nextType);
        chartTypeButtons.forEach((b) => b.classList.toggle('active', b === btn));
        this.hoverPoint = null;
        this.tooltipEl.style.display = 'none';
        this.triggerReveal();
        this.drawChart();
      });
    });

    const buttons = this.container.querySelectorAll('.timeframe-btn');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        buttons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeRange = btn.getAttribute('data-range');
        if (this.currentStock) {
          this.animateNextDraw = true;
          this.loadChart(this.currentStock, false);
        }
      });
    });

    this.zoomInBtn?.addEventListener('click', () => this.zoomBy(0.7, 0.5));
    this.zoomOutBtn?.addEventListener('click', () => this.zoomBy(1.4, 0.5));
    this.zoomResetBtn?.addEventListener('click', () => this.resetZoom());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.points || this.points.length < 2) return;
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const paddingLeft = 10;
        const chartWidth = Math.max(1, rect.width - 20);
        const anchorRatio = Math.max(
          0,
          Math.min(1, (e.clientX - rect.left - paddingLeft) / chartWidth),
        );
        const factor = e.deltaY < 0 ? 0.8 : 1.25;
        this.zoomBy(factor, anchorRatio);
      },
      { passive: false },
    );

    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.isZoomed()) return;
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartViewStart = this.viewStart;
      this.dragStartViewEnd = this.viewEnd;
      this.canvas.classList.add('is-panning');
      this.tooltipEl.style.display = 'none';
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isDragging) return;
      const rect = this.canvas.getBoundingClientRect();
      const chartWidth = Math.max(1, rect.width - 20);
      const visibleCount = this.dragStartViewEnd - this.dragStartViewStart;
      const dx = e.clientX - this.dragStartX;
      const shift = Math.round((-dx / chartWidth) * visibleCount);
      const maxStart = Math.max(0, this.points.length - visibleCount);
      const nextStart = Math.max(0, Math.min(maxStart, this.dragStartViewStart + shift));
      this.viewStart = nextStart;
      this.viewEnd = nextStart + visibleCount;
      this.hoverPoint = null;
      this.drawChart();
    });

    window.addEventListener('mouseup', () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.canvas.classList.remove('is-panning');
    });

    this.canvas.addEventListener('dblclick', () => this.resetZoom());
    this.canvas.addEventListener('mousemove', (e) => {
      if (!this.isDragging) this.handlePointerMove(e);
    });
    this.canvas.addEventListener('mouseleave', () => {
      if (!this.isDragging) this.handlePointerLeave();
    });
    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length > 0) {
          this.handlePointerMove(e.touches[0]);
        }
      },
      { passive: true },
    );
    this.canvas.addEventListener('touchend', () => this.handlePointerLeave());

    const wrapper = this.container.querySelector('.chart-canvas-wrapper');
    if (wrapper && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver?.disconnect();
      this.resizeObserver = new ResizeObserver(() => {
        if (this.points && this.points.length >= 2) {
          this.drawChart();
        }
      });
      this.resizeObserver.observe(wrapper);
    }
  }

  isZoomed() {
    return (
      this.points &&
      this.points.length > 0 &&
      (this.viewStart > 0 || this.viewEnd < this.points.length)
    );
  }

  getVisiblePoints() {
    if (!this.points || this.points.length === 0) return [];
    const start = Math.max(0, Math.min(this.viewStart, this.points.length));
    const end = Math.max(start, Math.min(this.viewEnd, this.points.length));
    return this.points.slice(start, end);
  }

  zoomBy(factor, anchorRatio = 0.5) {
    const total = this.points?.length || 0;
    if (total < 2) return;

    const currentLen = Math.max(2, this.viewEnd - this.viewStart);
    const minLen = Math.min(MIN_VISIBLE_POINTS, total);
    const targetLen = Math.max(minLen, Math.min(total, Math.round(currentLen * factor)));

    if (targetLen === currentLen) return;

    const anchorIndex = this.viewStart + currentLen * anchorRatio;
    let nextStart = Math.round(anchorIndex - targetLen * anchorRatio);
    nextStart = Math.max(0, Math.min(total - targetLen, nextStart));

    this.viewStart = nextStart;
    this.viewEnd = nextStart + targetLen;
    this.hoverPoint = null;
    this.tooltipEl.style.display = 'none';
    this.updateZoomButtons();
    this.drawChart();
  }

  resetZoom() {
    if (!this.points) return;
    this.viewStart = 0;
    this.viewEnd = this.points.length;
    this.hoverPoint = null;
    this.tooltipEl.style.display = 'none';
    this.updateZoomButtons();
    this.drawChart();
  }

  updateZoomButtons() {
    const total = this.points?.length || 0;
    const visibleCount = this.viewEnd - this.viewStart;
    const minLen = Math.min(MIN_VISIBLE_POINTS, total);
    const zoomed = this.isZoomed();

    if (this.zoomInBtn) {
      this.zoomInBtn.disabled = total < 2 || visibleCount <= minLen;
    }
    if (this.zoomOutBtn) {
      this.zoomOutBtn.disabled = total < 2 || !zoomed;
    }
    if (this.zoomResetBtn) {
      this.zoomResetBtn.disabled = !zoomed;
    }
    if (this.canvas) {
      this.canvas.classList.toggle('is-zoomed', zoomed);
    }
  }

  async loadChart(stock, showSkeleton = true) {
    this.currentStock = stock;
    if (showSkeleton) {
      this.loadingEl.style.display = 'flex';
    }

    try {
      const points = await marketService.getHistoricalPrices(
        stock.symbol,
        stock.exchange || 'NSE',
        this.activeRange,
      );
      this.points = points;
      this.viewStart = 0;
      this.viewEnd = points.length;
      this.hoverPoint = null;
      this.tooltipEl.style.display = 'none';
      this.loadingEl.style.display = 'none';
      this.updateZoomButtons();
      this.drawChart();
      if (showSkeleton || this.animateNextDraw) {
        this.animateNextDraw = false;
        this.triggerReveal();
      }
    } catch (err) {
      console.warn('Failed to load chart points:', err);
      this.points = [];
      this.viewStart = 0;
      this.viewEnd = 0;
      this.loadingEl.style.display = 'none';
      this.updateZoomButtons();
      this.drawEmptyChart('Chart data temporarily unavailable');
    }
  }

  triggerReveal() {
    if (!this.canvas) return;
    this.canvas.classList.remove('chart-reveal');
    void this.canvas.offsetWidth;
    this.canvas.classList.add('chart-reveal');
  }

  drawChart() {
    const canvas = this.canvas;
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;

    const rect = canvas.getBoundingClientRect();
    const width = rect.width || 360;
    const height = rect.height || 150;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const visiblePoints = this.getVisiblePoints();
    if (!visiblePoints || visiblePoints.length < 2) {
      this.drawEmptyChart('Insufficient chart data');
      return;
    }

    const padding = { top: 14, right: 10, bottom: 16, left: 10 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    // 1. Draw subtle horizontal grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top);
    ctx.lineTo(width - padding.right, padding.top);
    ctx.moveTo(padding.left, padding.top + chartHeight / 2);
    ctx.lineTo(width - padding.right, padding.top + chartHeight / 2);
    ctx.moveTo(padding.left, padding.top + chartHeight);
    ctx.lineTo(width - padding.right, padding.top + chartHeight);
    ctx.stroke();

    if (this.chartType === 'candle') {
      this.drawCandlesticks(ctx, visiblePoints, padding, chartWidth, chartHeight);
    } else {
      this.drawLineArea(ctx, visiblePoints, padding, chartWidth, chartHeight);
    }
  }

  drawLineArea(ctx, visiblePoints, padding, chartWidth, chartHeight) {
    const prices = visiblePoints.map((p) => p.price);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const priceRange = maxPrice - minPrice || minPrice * 0.01 || 1;

    const firstPrice = prices[0];
    const lastPrice = prices[prices.length - 1];
    const isUp = lastPrice >= firstPrice;

    const strokeColor = isUp ? '#10b981' : '#ef4444';
    const gradientTop = isUp ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)';
    const gradientBottom = isUp ? 'rgba(16, 185, 129, 0.0)' : 'rgba(239, 68, 68, 0.0)';

    const getX = (index) => padding.left + (index / (visiblePoints.length - 1)) * chartWidth;
    const getY = (price) =>
      padding.top + chartHeight - ((price - minPrice) / priceRange) * chartHeight;

    ctx.beginPath();
    visiblePoints.forEach((point, i) => {
      const x = getX(i);
      const y = getY(point.price);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });

    const fillPath = new Path2D();
    visiblePoints.forEach((point, i) => {
      const x = getX(i);
      const y = getY(point.price);
      if (i === 0) fillPath.moveTo(x, y);
      else fillPath.lineTo(x, y);
    });
    fillPath.lineTo(getX(visiblePoints.length - 1), padding.top + chartHeight);
    fillPath.lineTo(getX(0), padding.top + chartHeight);
    fillPath.closePath();

    const gradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + chartHeight);
    gradient.addColorStop(0, gradientTop);
    gradient.addColorStop(1, gradientBottom);
    ctx.fillStyle = gradient;
    ctx.fill(fillPath);

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    if (this.hoverPoint) {
      const hoverX = getX(this.hoverPoint.index);
      const hoverY = getY(this.hoverPoint.price);
      this.drawCrosshair(ctx, hoverX, padding, chartHeight);

      ctx.beginPath();
      ctx.arc(hoverX, hoverY, 6, 0, Math.PI * 2);
      ctx.fillStyle = isUp ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(hoverX, hoverY, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  }

  drawCandlesticks(ctx, visiblePoints, padding, chartWidth, chartHeight) {
    const lows = visiblePoints.map((p) => p.low ?? p.price);
    const highs = visiblePoints.map((p) => p.high ?? p.price);
    const minPrice = Math.min(...lows);
    const maxPrice = Math.max(...highs);
    const priceRange = maxPrice - minPrice || minPrice * 0.01 || 1;

    const count = visiblePoints.length;
    const step = chartWidth / count;
    const candleWidth = Math.max(2, Math.min(18, step * 0.68));
    const getX = (index) => padding.left + (index + 0.5) * step;
    const getY = (price) =>
      padding.top + chartHeight - ((price - minPrice) / priceRange) * chartHeight;

    if (this.hoverPoint) {
      const hoverX = getX(this.hoverPoint.index);
      this.drawCrosshair(ctx, hoverX, padding, chartHeight);
    }

    visiblePoints.forEach((p, i) => {
      const open = p.open ?? p.price;
      const high = p.high ?? p.price;
      const low = p.low ?? p.price;
      const close = p.close ?? p.price;
      const isBullish = close >= open;
      const isHovered = this.hoverPoint && this.hoverPoint.index === i;

      const color = isBullish ? '#10b981' : '#ef4444';
      const x = getX(i);
      const yHigh = getY(high);
      const yLow = getY(low);
      const yOpen = getY(open);
      const yClose = getY(close);

      // Wick
      ctx.strokeStyle = isHovered ? '#ffffff' : color;
      ctx.lineWidth = isHovered ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yHigh);
      ctx.lineTo(Math.round(x) + 0.5, yLow);
      ctx.stroke();

      // Body
      const top = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - candleWidth / 2, top, candleWidth, bodyHeight);

      if (isHovered) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(x - candleWidth / 2 - 0.5, top - 0.5, candleWidth + 1, bodyHeight + 1);
      }
    });
  }

  drawCrosshair(ctx, hoverX, padding, chartHeight) {
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hoverX, padding.top);
    ctx.lineTo(hoverX, padding.top + chartHeight);
    ctx.stroke();
    ctx.restore();
  }

  handlePointerMove(e) {
    const visiblePoints = this.getVisiblePoints();
    if (!visiblePoints || visiblePoints.length < 2) return;

    const rect = this.canvas.getBoundingClientRect();
    const mouseX = (e.clientX || e.pageX) - rect.left;
    const padding = { left: 10, right: 10 };
    const chartWidth = rect.width - padding.left - padding.right;

    const ratio = Math.max(0, Math.min(1, (mouseX - padding.left) / chartWidth));
    const index =
      this.chartType === 'candle'
        ? Math.min(visiblePoints.length - 1, Math.floor(ratio * visiblePoints.length))
        : Math.round(ratio * (visiblePoints.length - 1));
    const point = visiblePoints[index];

    if (!point) return;

    this.hoverPoint = { ...point, index };
    this.drawChart();

    const isIntraday = this.activeRange === '1D' || this.activeRange === '1W';
    const timeFormatted = formatISTTime(point.timestamp, {
      includeDate: !isIntraday || this.activeRange === '1W',
      includeSeconds: false,
    });

    const isIndex = /^\^|^(NIFTY|SENSEX|BANKNIFTY|FINNIFTY|INDIAVIX)/i.test(
      this.currentStock?.symbol || '',
    );
    const fmt = (val) => formatINR(val, { showSymbol: !isIndex });

    if (this.chartType === 'candle' && point.open !== undefined) {
      const bull = (point.close ?? point.price) >= point.open;
      this.tooltipEl.innerHTML = `
        <div class="tt-ohlc ${bull ? 'up' : 'down'}">
          <span>O ${fmt(point.open)}</span>
          <span>H ${fmt(point.high)}</span>
          <span>L ${fmt(point.low)}</span>
          <span>C ${fmt(point.close)}</span>
        </div>
        <div class="tt-time">${timeFormatted}</div>
      `;
    } else {
      this.tooltipEl.innerHTML = `
        <div class="tt-price">${fmt(point.price)}</div>
        <div class="tt-time">${timeFormatted}</div>
      `;
    }

    const tooltipWidth = this.chartType === 'candle' ? 168 : 96;
    let ttLeft = mouseX - tooltipWidth / 2;
    ttLeft = Math.max(4, Math.min(rect.width - tooltipWidth - 4, ttLeft));

    this.tooltipEl.style.left = `${ttLeft}px`;
    this.tooltipEl.style.top = `4px`;
    this.tooltipEl.style.display = 'block';
  }

  handlePointerLeave() {
    this.hoverPoint = null;
    this.tooltipEl.style.display = 'none';
    this.drawChart();
  }

  drawEmptyChart(msg) {
    const width = this.canvas.width;
    const height = this.canvas.height;
    this.ctx.clearRect(0, 0, width, height);
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
    this.ctx.font = '12px sans-serif';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(msg, width / 2, height / 2);
  }
}
