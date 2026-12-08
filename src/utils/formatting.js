/**
 * Formatting Utilities for Indian Currency, Numbering, and IST Time
 */

import { IST_TIMEZONE } from './constants.js';

/**
 * Format a numeric amount into Indian Rupee currency string: e.g. ₹1,420.50
 * Uses Indian numbering grouping (lakhs & crores separation).
 *
 * @param {number|string|null|undefined} value
 * @param {object} [options]
 * @param {number} [options.decimals=2]
 * @param {boolean} [options.showSymbol=true]
 * @param {boolean} [options.showSign=false]
 * @returns {string}
 */
export function formatINR(value, options = {}) {
  const {
    decimals = 2,
    showSymbol = true,
    showSign = false
  } = options;

  if (value === null || value === undefined || isNaN(Number(value))) {
    return '—';
  }

  const num = Number(value);
  const isNegative = num < 0;
  const absNum = Math.abs(num);

  const formattedAbs = absNum.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });

  const symbol = showSymbol ? '₹' : '';
  const signPrefix = showSign ? (num > 0 ? '+' : (isNegative ? '-' : '')) : (isNegative ? '-' : '');

  return `${signPrefix}${symbol}${formattedAbs}`;
}

/**
 * Format a number using Indian comma grouping: e.g. 12,34,567
 *
 * @param {number|string|null|undefined} value
 * @param {number} [decimals=0]
 * @returns {string}
 */
export function formatIndianNumber(value, decimals = 0) {
  if (value === null || value === undefined || isNaN(Number(value))) {
    return '—';
  }

  const num = Number(value);
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

/**
 * Compact Indian number formatting (Lakhs / Crores / K) or Standard (M / B / K)
 *
 * @param {number|string|null|undefined} value
 * @param {'indian'|'standard'} [system='indian']
 * @returns {string}
 */
export function formatCompactNumber(value, system = 'indian') {
  if (value === null || value === undefined || isNaN(Number(value)) || Number(value) <= 0) {
    return '—';
  }

  const num = Number(value);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';

  if (system === 'indian') {
    if (abs >= 1e7) {
      // Crores (1 Cr = 10,000,000)
      return `${sign}${(abs / 1e7).toFixed(2)} Cr`;
    }
    if (abs >= 1e5) {
      // Lakhs (1 L = 100,000)
      return `${sign}${(abs / 1e5).toFixed(2)} L`;
    }
    if (abs >= 1e3) {
      // Thousands (1 K = 1,000)
      return `${sign}${(abs / 1e3).toFixed(1)} K`;
    }
    return formatIndianNumber(num, 0);
  } else {
    if (abs >= 1e9) {
      return `${sign}${(abs / 1e9).toFixed(2)}B`;
    }
    if (abs >= 1e6) {
      return `${sign}${(abs / 1e6).toFixed(2)}M`;
    }
    if (abs >= 1e3) {
      return `${sign}${(abs / 1e3).toFixed(1)}K`;
    }
    return Math.round(num).toString();
  }
}

/**
 * Formats price change and percentage with standard financial signs and direction
 *
 * @param {number|null|undefined} change Absolute change
 * @param {number|null|undefined} changePercent Percentage change
 * @returns {{
 *   changeText: string,
 *   percentText: string,
 *   fullText: string,
 *   direction: 'up'|'down'|'neutral',
 *   sign: string,
 *   badgeClass: string
 * }}
 */
export function formatPriceChange(change, changePercent, options = {}) {
  const { showSymbol = true } = options;
  const currency = showSymbol ? '₹' : '';
  const chg = change !== null && change !== undefined && !isNaN(Number(change)) ? Number(change) : 0;
  const pct = changePercent !== null && changePercent !== undefined && !isNaN(Number(changePercent)) ? Number(changePercent) : 0;

  let direction = 'neutral';
  let sign = '';
  let badgeClass = 'price-neutral';

  // Precision check to avoid float precision jitter like 0.0000001
  if (Math.abs(chg) < 0.0001 && Math.abs(pct) < 0.0001) {
    direction = 'neutral';
    sign = '';
    badgeClass = 'price-neutral';
  } else if (chg > 0) {
    direction = 'up';
    sign = '+';
    badgeClass = 'price-up';
  } else {
    direction = 'down';
    sign = '-';
    badgeClass = 'price-down';
  }

  const absChgStr = Math.abs(chg).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const absPctStr = Math.abs(pct).toFixed(2);

  const changeText = direction === 'neutral'
    ? `${currency}0.00`
    : `${sign}${currency}${absChgStr}`;

  const percentText = direction === 'neutral'
    ? `0.00%`
    : `${sign}${absPctStr}%`;

  const fullText = direction === 'neutral'
    ? `${currency}0.00 (0.00%)`
    : `${sign}${currency}${absChgStr} (${sign}${absPctStr}%)`;

  return {
    changeText,
    percentText,
    fullText,
    direction,
    sign,
    badgeClass
  };
}

/**
 * Formats a Date/Timestamp in Asia/Kolkata (IST) timezone
 *
 * @param {Date|number|string|null|undefined} input
 * @param {object} [options]
 * @param {boolean} [options.includeDate=false]
 * @param {boolean} [options.includeSeconds=true]
 * @returns {string}
 */
export function formatISTTime(input, options = {}) {
  if (!input) return '—';

  const date = typeof input === 'object' && input instanceof Date ? input : new Date(input);
  if (isNaN(date.getTime())) return '—';

  const { includeDate = false, includeSeconds = true } = options;

  const timeFormatOptions = {
    timeZone: IST_TIMEZONE,
    hour12: true,
    hour: 'numeric',
    minute: '2-digit'
  };

  if (includeSeconds) {
    timeFormatOptions.second = '2-digit';
  }

  if (includeDate) {
    timeFormatOptions.day = 'numeric';
    timeFormatOptions.month = 'short';
    timeFormatOptions.year = 'numeric';
  }

  const formatter = new Intl.DateTimeFormat('en-IN', timeFormatOptions);
  return `${formatter.format(date)} IST`;
}

/**
 * Format relative time (e.g., '12s ago', '3m ago')
 *
 * @param {Date|number|string} input
 * @returns {string}
 */
export function formatRelativeTime(input) {
  if (!input) return '—';
  const date = typeof input === 'object' && input instanceof Date ? input : new Date(input);
  if (isNaN(date.getTime())) return '—';

  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return formatISTTime(date, { includeDate: true, includeSeconds: false });
}
