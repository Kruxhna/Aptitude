const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * UTC midnight (00:00:00.000) for the calendar day containing `date`.
 */
function getUtcDayStart(date = new Date()) {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

/**
 * UTC midnight for the calendar day before `date`.
 */
function getUtcYesterdayStart(date = new Date()) {
  const start = getUtcDayStart(date);
  return new Date(start.getTime() - DAY_MS);
}

/**
 * "YYYY-MM-DD" UTC date key used by streak persistence.
 */
function getUtcDateKey(date = new Date()) {
  return getUtcDayStart(date).toISOString().slice(0, 10);
}

/**
 * Full UTC calendar-day difference (date2 - date1), ignoring time-of-day.
 */
function getUtcDayDiff(date1, date2) {
  const utc1 = Date.UTC(date1.getUTCFullYear(), date1.getUTCMonth(), date1.getUTCDate());
  const utc2 = Date.UTC(date2.getUTCFullYear(), date2.getUTCMonth(), date2.getUTCDate());
  return Math.floor((utc2 - utc1) / DAY_MS);
}

/**
 * Shared UTC day boundaries for daily jobs / streak logic.
 */
function getUtcDayBounds(now = new Date()) {
  const todayUtcStart = getUtcDayStart(now);
  const yesterdayUtcStart = new Date(todayUtcStart.getTime() - DAY_MS);
  return {
    todayUtcStart,
    yesterdayUtcStart,
    todayKey: getUtcDateKey(todayUtcStart),
    yesterdayKey: getUtcDateKey(yesterdayUtcStart),
  };
}

module.exports = {
  DAY_MS,
  getUtcDayStart,
  getUtcYesterdayStart,
  getUtcDateKey,
  getUtcDayDiff,
  getUtcDayBounds,
};
