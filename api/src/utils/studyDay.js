const formats = new Map();
function studyDay(at, timezone = 'UTC') {
  if (!formats.has(timezone)) {
    formats.set(timezone, new Intl.DateTimeFormat('sv-SE', {
      year: 'numeric', month: '2-digit', day: '2-digit', timeZone: timezone,
    }));
  }
  return formats.get(timezone).format(at);
}
function offsetDay(day, days) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0,10);
}
module.exports = { studyDay, offsetDay };
