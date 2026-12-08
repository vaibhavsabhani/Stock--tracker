/**
 * Market Status Component
 * Displays live Indian Market status pill and clock in Asia/Kolkata (IST)
 */

import { getIndianMarketStatus, getISTComponents } from '../services/market-hours.js';

export class MarketStatusComponent {
  /**
   * @param {HTMLElement} container
   */
  constructor(container) {
    this.container = container;
    this.intervalId = null;
  }

  render() {
    const status = getIndianMarketStatus();
    const ist = getISTComponents();

    this.container.innerHTML = `
      <div class="market-status-bar">
        <div class="status-pill ${status.pillClass}" title="${status.details}">
          <span class="status-dot"></span>
          <span class="status-text">${status.statusText}</span>
        </div>
        <div class="ist-clock" title="Indian Standard Time (Asia/Kolkata)">
          <span class="clock-icon">🕒</span>
          <span class="clock-time">${ist.formattedISTTime}</span>
        </div>
      </div>
    `;
  }

  startClock() {
    this.render();
    if (this.intervalId) clearInterval(this.intervalId);
    this.intervalId = setInterval(() => this.render(), 1000);
  }

  destroy() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}
