// Suggested Weekly Logs: suggest entries for a day from the same weekday in the weeks before it.
import { addDays } from './time.js';

export const QUARTER_HOUR = 900;

/** Seconds rounded to the nearest quarter hour (halves round up). */
export const roundQuarter = (seconds) => Math.round(seconds / QUARTER_HOUR) * QUARTER_HOUR;

/**
 * The median of a non-empty list, always one of its own values so a suggestion is a time that was really logged.
 * With an even count the two middle values tie; the one that occurs more often in the list wins, then the larger.
 */
export function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2) return s[mid];
  const [lo, hi] = [s[mid - 1], s[mid]];
  const count = (v) => s.filter((x) => x === v).length;
  return count(lo) > count(hi) ? lo : hi;
}

/**
 * Suggested entries for `date`: every card logged on the same weekday in any of the `weeks` weeks before it,
 * with the median of that card's daily total over the days it was logged, rounded to the quarter hour.
 * Cards already logged on `date` itself are left out. Largest first, then by card id.
 * records: [{date, seconds, cardId}]. Returns [{cardId, seconds, days}], days being how many of those days it appeared on.
 */
export function suggestDay(records, date, weeks = 3) {
  const sources = new Set(Array.from({ length: weeks }, (_, i) => addDays(date, -7 * (i + 1))));
  const already = new Set();
  const perCard = new Map(); // cardId -> Map(date -> seconds)
  for (const r of records) {
    if (r.date === date) already.add(r.cardId);
    if (!sources.has(r.date) || !(r.seconds > 0)) continue;
    let byDate = perCard.get(r.cardId);
    if (!byDate) perCard.set(r.cardId, (byDate = new Map()));
    byDate.set(r.date, (byDate.get(r.date) ?? 0) + r.seconds);
  }
  return [...perCard]
    .filter(([cardId]) => !already.has(cardId))
    .map(([cardId, byDate]) => ({ cardId, seconds: roundQuarter(median([...byDate.values()])), days: byDate.size }))
    .sort((a, b) => b.seconds - a.seconds || String(a.cardId).localeCompare(String(b.cardId)));
}
