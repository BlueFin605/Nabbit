import type { Timer } from './timer.model';

/** `m:ss` under an hour, `h:mm:ss` from an hour up. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

/** The countdown for the exact milliseconds left, rounded up so a running timer never shows 0:00 early (NFR3.1). */
export function formatCountdown(remainingMs: number): string {
  return formatClock(Math.ceil(Math.max(0, remainingMs) / 1000));
}

function parts(totalSeconds: number): { n: number; unit: string }[] {
  const s = Math.max(0, Math.round(totalSeconds));
  const out = [
    { n: Math.floor(s / 3600), unit: 'hour' },
    { n: Math.floor((s % 3600) / 60), unit: 'minute' },
    { n: s % 60, unit: 'second' },
  ];
  return out.filter((p) => p.n > 0);
}

/** "18 minutes 42 seconds", "1 hour 15 minutes": for names and announcements. */
export function spokenDuration(totalSeconds: number): string {
  return parts(totalSeconds)
    .map((p) => `${p.n} ${p.unit}${p.n === 1 ? '' : 's'}`)
    .join(' ');
}

const RANGE_UNITS: Record<string, string> = { sec: 'second', min: 'minute', hr: 'hour' };

/** "25–30 min" reads "25 to 30 minutes"; "45 min–1 hr" reads "45 minutes to 1 hour". */
export function spokenRange(label: string): string {
  const [lowText = '', highText = ''] = label.split('–');
  const high = /^(\S+)\s+(\S+)$/.exec(highText.trim());
  if (!high) return label;
  const word = (value: string, abbr: string): string => {
    const unit = RANGE_UNITS[abbr] ?? abbr;
    return `${value} ${unit}${value === '1' ? '' : 's'}`;
  };
  const low = /^(\S+)\s+(\S+)$/.exec(lowText.trim());
  const lowSpoken = low ? word(low[1], low[2]) : lowText.trim();
  return `${lowSpoken} to ${word(high[1], high[2])}`;
}

/** "less than a minute ago", "1 minute ago", "7 minutes ago", "1 hour ago", "25 hours ago" (whole units, rounded down). */
export function agoText(elapsedMs: number): string {
  const minutes = Math.floor(Math.max(0, elapsedMs) / 60_000);
  if (minutes < 1) return 'less than a minute ago';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'} ago`;
}

/** The length as an adjective for a name: "20 minute", "1 hour 15 minute". */
export function timerWord(durationSeconds: number): string {
  return parts(durationSeconds)
    .map((p) => `${p.n} ${p.unit}`)
    .join(' ');
}

/** The accessible name of an offered chip. */
export function startName(durationSeconds: number, rangeLabel?: string): string {
  const base = `Start ${timerWord(durationSeconds)} timer`;
  return rangeLabel ? `${base}, recipe says ${spokenRange(rangeLabel)}` : base;
}

/** The accessible name of a tray or banner row. `elapsedMs` is only used for a finished timer. */
export function rowLabel(timer: Timer, remainingMs: number, elapsedMs = 0): string {
  const what = `${timer.recipeTitle}: ${timer.stepText}`;
  if (timer.status === 'finished') return `${what}, finished ${agoText(elapsedMs)}`;
  const left = `${spokenDuration(Math.ceil(Math.max(0, remainingMs) / 1000))} left`;
  return timer.status === 'paused' ? `${what}, paused, ${left}` : `${what}, ${left}`;
}

/** A finished timer found more than this long after it finished counts as found late (A6). */
const LATE_AFTER_MS = 2000;

/**
 * The text of a banner row (A1, A6): "<recipe>: <step> — done" while it is fresh, and "— finished <ago>" for a
 * timer found late, or once a minute has passed.
 */
export function finishedRowText(timer: Timer, now: number): string {
  const what = `${timer.recipeTitle}: ${timer.stepText}`;
  const finishedAt = timer.finishedAt ?? now;
  const elapsed = Math.max(0, now - finishedAt);
  const late = (timer.alertedAt ?? now) - finishedAt > LATE_AFTER_MS;
  if (!late && elapsed < 60_000) return `${what} — done`;
  return `${what} — finished ${agoText(elapsed)}`;
}

/** The only place a link to a step is built (SEC-2). Rows pass it to `routerLink`, so the router encodes each part. */
export function deepLink(recipeId: string, stepPath: readonly number[]): { commands: string[]; queryParams: { tab: string; step: string } } {
  return { commands: ['/recipes', recipeId], queryParams: { tab: 'instructions', step: stepPath.join('-') } };
}
