const DAY_MS = 86_400_000;

function safeTimezone(timezone) {
  const tz = typeof timezone === 'string' && timezone.trim() ? timezone.trim() : 'UTC';
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

/** Returns YYYY-MM-DD in the learner's IANA timezone. */
function studyDay(at = new Date(), timezone = 'UTC') {
  const date = at instanceof Date ? at : new Date(at);
  const tz = safeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/** Returns integer day difference (laterDay - earlierDay) between two YYYY-MM-DD keys. */
function studyDayDiff(earlierDay, laterDay) {
  if (!earlierDay || !laterDay) return NaN;
  const a = Date.parse(`${earlierDay}T00:00:00.000Z`);
  const b = Date.parse(`${laterDay}T00:00:00.000Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  return Math.round((b - a) / DAY_MS);
}

/** Shifts a YYYY-MM-DD key by deltaDays (negative for past days). */
function shiftStudyDay(dayKey, deltaDays) {
  const ms = Date.parse(`${dayKey}T00:00:00.000Z`) + deltaDays * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

module.exports = {
  safeTimezone,
  studyDay,
  studyDayDiff,
  shiftStudyDay,
};
