/**
 * Background Service Worker (Manifest V3)
 * Handles background caching, message passing, alarm management, and initial install setup.
 */

import {
  DEFAULT_SETTINGS,
  DEFAULT_WATCHLIST,
  STORAGE_KEYS
} from '../utils/constants.js';
import { getIndianMarketStatus, syncMarketHolidays } from '../services/market-hours.js';
import { marketService } from '../services/market-service.js';

const STATUS_ALARM_NAME = 'market-status-check';

function ensureStatusAlarm() {
  try {
    chrome.alarms.get(STATUS_ALARM_NAME, (existing) => {
      if (!existing || existing.periodInMinutes !== 1) {
        chrome.alarms.create(STATUS_ALARM_NAME, { periodInMinutes: 1 });
      }
    });
  } catch {
    chrome.alarms.create(STATUS_ALARM_NAME, { periodInMinutes: 1 });
  }
}

// Setup default storage on installation
chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('Indian Stock Tracker Extension installed:', details.reason);

  const existingSettings = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  if (!existingSettings[STORAGE_KEYS.SETTINGS]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: DEFAULT_SETTINGS });
  }

  const existingWatchlist = await chrome.storage.local.get(STORAGE_KEYS.WATCHLIST);
  if (!existingWatchlist[STORAGE_KEYS.WATCHLIST]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.WATCHLIST]: DEFAULT_WATCHLIST });
  }

  ensureStatusAlarm();
  await syncMarketHolidays();
  await updateActionBadge();
});

// Restore badge and alarm when Chrome starts up
chrome.runtime.onStartup.addListener(async () => {
  ensureStatusAlarm();
  await syncMarketHolidays();
  await updateActionBadge();
});

// Sync badge & alarm whenever the service worker wakes up
ensureStatusAlarm();
syncMarketHolidays().then(() => updateActionBadge());
updateActionBadge();

// Alarm Listener
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === STATUS_ALARM_NAME) {
    await syncMarketHolidays();
    await updateActionBadge();
  }
});

function buildIconPaths(variant) {
  const prefix = variant ? `icons/icon-${variant}` : 'icons/icon';
  return {
    16: chrome.runtime.getURL(`${prefix}-16.png`),
    32: chrome.runtime.getURL(`${prefix}-32.png`),
    48: chrome.runtime.getURL(`${prefix}-48.png`),
    128: chrome.runtime.getURL(`${prefix}-128.png`),
  };
}

/**
 * Updates extension toolbar icon status dot (green = open, amber = pre-market, red = closed)
 */
async function updateActionBadge() {
  try {
    const market = getIndianMarketStatus();

    await chrome.action.setBadgeText({ text: '' });

    if (market.isOpen) {
      await chrome.action.setIcon({ path: buildIconPaths('open') });
      await chrome.action.setTitle?.({ title: 'Indian Stock Tracker — Market Open (NSE/BSE)' });
    } else if (market.isPreMarket) {
      await chrome.action.setIcon({ path: buildIconPaths('pre') });
      await chrome.action.setTitle?.({ title: 'Indian Stock Tracker — Pre-Market Session' });
    } else {
      await chrome.action.setIcon({ path: buildIconPaths('closed') });
      await chrome.action.setTitle?.({ title: `Indian Stock Tracker — ${market.statusText}` });
    }
  } catch (err) {
    console.warn('Failed to update action icon:', err);
  }
}

// Runtime Message Passing Dispatcher
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'GET_MARKET_STATUS') {
    const status = getIndianMarketStatus();
    sendResponse({ status });
    return false;
  }

  if (request.type === 'SYNC_BADGE') {
    (async () => {
      await updateActionBadge();
      sendResponse({ success: true });
    })();
    return true; // Keep channel open for async response
  }

  // Quotes for the on-page floating widget (content scripts can't fetch cross-origin)
  if (request.type === 'GET_QUOTE') {
    (async () => {
      try {
        const quote = await marketService.getQuote(request.symbol, request.exchange, !!request.force);
        sendResponse({ quote });
      } catch (err) {
        sendResponse({ error: err.message || 'Unable to fetch quote' });
      }
    })();
    return true;
  }

  return false;
});
