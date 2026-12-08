/**
 * Indian Equity Market Hours and Holiday Engine (Asia/Kolkata)
 */

import {
  IST_TIMEZONE,
  MARKET_STATUS,
  MARKET_HOURS,
  INDIAN_MARKET_HOLIDAYS
} from '../utils/constants.js';

const NSE_HOLIDAY_MASTER_URL = 'https://www.nseindia.com/api/holiday-master?type=trading';
const HOLIDAY_STORAGE_KEY = 'ist_dynamic_holidays';
const HOLIDAY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MONTH_INDEX = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
};

const dynamicHolidaysMap = new Map(); // YYYY-MM-DD -> description
let holidaySyncPromise = null;

/**
 * Converts NSE "DD-Mon-YYYY" string (e.g. "26-Jan-2026") to "YYYY-MM-DD"
 */
export function parseNseHolidayDate(text) {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(text || '').trim());
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = MONTH_INDEX[m[2].toLowerCase()];
  if (!month) return null;
  return `${m[3]}-${month}-${day}`;
}

export function isIndianMarketHoliday(isoDateString) {
  return (
    dynamicHolidaysMap.has(isoDateString) ||
    INDIAN_MARKET_HOLIDAYS.includes(isoDateString)
  );
}

/**
 * Loads previously cached holidays & refreshes live NSE CM holiday master once per 24h
 */
export async function syncMarketHolidays() {
  if (holidaySyncPromise) return holidaySyncPromise;

  holidaySyncPromise = (async () => {
    try {
      const hasChromeStorage =
        typeof chrome !== 'undefined' && Boolean(chrome?.storage?.local);

      if (hasChromeStorage) {
        const stored = await chrome.storage.local.get(HOLIDAY_STORAGE_KEY);
        const cached = stored?.[HOLIDAY_STORAGE_KEY];
        if (cached?.holidays && Array.isArray(cached.holidays)) {
          for (const h of cached.holidays) {
            if (h?.date) dynamicHolidaysMap.set(h.date, h.description || 'Trading Holiday');
          }
          if (cached.updatedAt && Date.now() - cached.updatedAt < HOLIDAY_CACHE_TTL_MS) {
            return dynamicHolidaysMap.size;
          }
        }
      }

      if (typeof fetch !== 'function') return dynamicHolidaysMap.size;

      const res = await fetch(NSE_HOLIDAY_MASTER_URL, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0'
        }
      });
      if (!res.ok) return dynamicHolidaysMap.size;

      const data = await res.json();
      const cmList = Array.isArray(data?.CM) ? data.CM : [];
      const holidays = [];

      for (const item of cmList) {
        const isoDate = parseNseHolidayDate(item?.tradingDate);
        if (!isoDate) continue;
        // Skip weekend holidays (Saturday/Sunday) so weekday holiday details stay clean
        const wd = String(item?.weekDay || '').toLowerCase();
        if (wd === 'saturday' || wd === 'sunday') continue;
        const description = String(item?.description || 'Trading Holiday').trim();
        dynamicHolidaysMap.set(isoDate, description);
        holidays.push({ date: isoDate, description });
      }

      if (hasChromeStorage && holidays.length > 0) {
        await chrome.storage.local.set({
          [HOLIDAY_STORAGE_KEY]: {
            updatedAt: Date.now(),
            holidays
          }
        });
      }
    } catch {
      // Fall back quietly to baseline holiday schedule
    } finally {
      holidaySyncPromise = null;
    }

    return dynamicHolidaysMap.size;
  })();

  return holidaySyncPromise;
}

/**
 * Extracts current IST date and time components accurately
 *
 * @param {Date} [referenceDate=new Date()]
 * @returns {{
 *   year: number,
 *   month: number,
 *   day: number,
 *   dayOfWeek: number, // 0 = Sunday, 1 = Monday, ... 6 = Saturday
 *   hours: number,
 *   minutes: number,
 *   seconds: number,
 *   isoDateString: string, // YYYY-MM-DD
 *   formattedISTTime: string
 * }}
 */
export function getISTComponents(referenceDate = new Date()) {
  const date = typeof referenceDate === 'object' && referenceDate instanceof Date ? referenceDate : new Date(referenceDate);

  // Use Intl to extract components in Asia/Kolkata timezone
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = formatter.formatToParts(date);
  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);
  const day = parseInt(map.day, 10);
  const hours = parseInt(map.hour, 10);
  const minutes = parseInt(map.minute, 10);
  const seconds = parseInt(map.second, 10);

  // Map weekday to numeric (0 = Sunday ... 6 = Saturday)
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const dayOfWeek = weekdayMap[map.weekday] ?? 0;

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const isoDateString = `${year}-${mm}-${dd}`;

  // Formatted 12-hour IST time
  const timeFormatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
  const formattedISTTime = `${timeFormatter.format(date)} IST`;

  return {
    year,
    month,
    day,
    dayOfWeek,
    hours,
    minutes,
    seconds,
    isoDateString,
    formattedISTTime
  };
}

/**
 * Calculates current Indian equity market status
 *
 * @param {Date} [referenceDate=new Date()]
 * @returns {{
 *   status: 'OPEN'|'CLOSED'|'PRE_MARKET'|'POST_MARKET'|'WEEKEND'|'HOLIDAY',
 *   statusText: string,
 *   isOpen: boolean,
 *   isPreMarket: boolean,
 *   isPostMarket: boolean,
 *   pillClass: string,
 *   currentISTTime: string,
 *   details: string
 * }}
 */
export function getIndianMarketStatus(referenceDate = new Date()) {
  const ist = getISTComponents(referenceDate);

  // 1. Check Weekend (Saturday = 6, Sunday = 0)
  if (ist.dayOfWeek === 0 || ist.dayOfWeek === 6) {
    return {
      status: MARKET_STATUS.WEEKEND,
      statusText: 'Market Closed',
      isOpen: false,
      isPreMarket: false,
      isPostMarket: false,
      pillClass: 'status-closed',
      currentISTTime: ist.formattedISTTime,
      details: 'Closed for Weekend (Reopens Mon 9:15 AM IST)'
    };
  }

  // 2. Check NSE/BSE Trading Holiday (live synced NSE master + baseline)
  if (isIndianMarketHoliday(ist.isoDateString)) {
    const holidayDesc = dynamicHolidaysMap.get(ist.isoDateString);
    return {
      status: MARKET_STATUS.HOLIDAY,
      statusText: 'Market Closed (Holiday)',
      isOpen: false,
      isPreMarket: false,
      isPostMarket: false,
      pillClass: 'status-holiday',
      currentISTTime: ist.formattedISTTime,
      details: holidayDesc
        ? `Trading Holiday: ${holidayDesc}`
        : 'Trading Holiday on NSE & BSE'
    };
  }

  const currentMinutes = ist.hours * 60 + ist.minutes;

  const preMarketStart = MARKET_HOURS.PRE_MARKET_START.hour * 60 + MARKET_HOURS.PRE_MARKET_START.minute; // 09:00 -> 540
  const normalOpen = MARKET_HOURS.NORMAL_OPEN.hour * 60 + MARKET_HOURS.NORMAL_OPEN.minute; // 09:15 -> 555
  const normalClose = MARKET_HOURS.NORMAL_CLOSE.hour * 60 + MARKET_HOURS.NORMAL_CLOSE.minute; // 15:30 -> 930
  const postMarketStart = MARKET_HOURS.POST_MARKET_START.hour * 60 + MARKET_HOURS.POST_MARKET_START.minute; // 15:40 -> 940
  const postMarketEnd = MARKET_HOURS.POST_MARKET_END.hour * 60 + MARKET_HOURS.POST_MARKET_END.minute; // 16:00 -> 960

  // 3. Pre-Market Session: 09:00 - 09:15 IST
  if (currentMinutes >= preMarketStart && currentMinutes < normalOpen) {
    return {
      status: MARKET_STATUS.PRE_MARKET,
      statusText: 'Pre-Market Open',
      isOpen: false,
      isPreMarket: true,
      isPostMarket: false,
      pillClass: 'status-pre-market',
      currentISTTime: ist.formattedISTTime,
      details: 'Pre-open session (Normal trading opens at 9:15 AM IST)'
    };
  }

  // 4. Normal Regular Trading Hours: 09:15 - 15:30 IST
  if (currentMinutes >= normalOpen && currentMinutes < normalClose) {
    return {
      status: MARKET_STATUS.OPEN,
      statusText: 'Market Open',
      isOpen: true,
      isPreMarket: false,
      isPostMarket: false,
      pillClass: 'status-open',
      currentISTTime: ist.formattedISTTime,
      details: 'Live trading active on NSE & BSE (Closes at 3:30 PM IST)'
    };
  }

  // 5. Post-Market Session: 15:40 - 16:00 IST
  if (currentMinutes >= postMarketStart && currentMinutes < postMarketEnd) {
    return {
      status: MARKET_STATUS.POST_MARKET,
      statusText: 'Post-Market Session',
      isOpen: false,
      isPreMarket: false,
      isPostMarket: true,
      pillClass: 'status-post-market',
      currentISTTime: ist.formattedISTTime,
      details: 'Post-closing closing price matching session'
    };
  }

  // 6. Otherwise Market Closed
  return {
    status: MARKET_STATUS.CLOSED,
    statusText: 'Market Closed',
    isOpen: false,
    isPreMarket: false,
    isPostMarket: false,
    pillClass: 'status-closed',
    currentISTTime: ist.formattedISTTime,
    details: currentMinutes < preMarketStart
      ? 'Opens today at 9:15 AM IST'
      : 'Closed for the day (Opens tomorrow at 9:15 AM IST)'
  };
}
