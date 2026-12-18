import type { Timestamp } from 'firebase/firestore';
import { PASS_PREFIX } from '../config';
import type { EventConfig } from '../types';

const DAY = 24 * 60 * 60 * 1000;

function safeDate(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function zoneParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    weekday: get('weekday'),
    day: get('day'),
    month: get('month'),
    year: get('year'),
    hour: get('hour'),
    minute: get('minute'),
  };
}

export function formatDateRange(startISO: string, endISO: string, timezone: string): string {
  const start = safeDate(startISO);
  const end = safeDate(endISO) ?? start;
  if (!start || !end) return 'Date to be announced';
  const a = zoneParts(start, timezone);
  const b = zoneParts(end, timezone);

  if (a.day === b.day && a.month === b.month && a.year === b.year) {
    return `${a.weekday}, ${a.day} ${a.month} ${a.year}`;
  }
  if (a.month === b.month && a.year === b.year) {
    return `${a.weekday} ${a.day} — ${b.weekday} ${b.day} ${a.month} ${a.year}`;
  }
  return `${a.day} ${a.month} ${a.year} — ${b.day} ${b.month} ${b.year}`;
}

export function formatDateLong(startISO: string, timezone: string): string {
  const start = safeDate(startISO);
  if (!start) return 'Date to be announced';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(start);
}

export function formatTime(isoOrTimestamp: string | Date | Timestamp, timezone: string): string {
  let date: Date;
  if (typeof isoOrTimestamp === 'string') {
    const parsed = safeDate(isoOrTimestamp);
    if (!parsed) return '—';
    date = parsed;
  } else if (isoOrTimestamp instanceof Date) {
    date = isoOrTimestamp;
  } else {
    date = isoOrTimestamp.toDate();
  }
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatTimeRange(event: EventConfig): string {
  const start = safeDate(event.start);
  const end = safeDate(event.end);
  if (!start) return 'Time to be announced';
  const startLabel = formatTime(start, event.timezone);
  const endLabel = end ? formatTime(end, event.timezone) : '';
  return endLabel
    ? `${startLabel} – ${endLabel} ${event.timezoneLabel}`
    : `${startLabel} ${event.timezoneLabel}`;
}

export function formatDayStamp(startISO: string, timezone: string): string {
  const start = safeDate(startISO);
  if (!start) return 'TBA';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    day: '2-digit',
    month: 'short',
  })
    .format(start)
    .toUpperCase();
}

export function formatTimestamp(
  timestamp: Timestamp | null,
  timezone: string,
  fallback = '—',
): string {
  if (!timestamp) return fallback;
  const date = timestamp.toDate();
  const now = new Date();
  const sameDay = zoneParts(date, timezone).day === zoneParts(now, timezone).day &&
    zoneParts(date, timezone).month === zoneParts(now, timezone).month &&
    zoneParts(date, timezone).year === zoneParts(now, timezone).year;
  if (sameDay) return formatTime(date, timezone);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatRegisteredOn(timestamp: Timestamp | null, timezone: string): string {
  if (!timestamp) return 'Just now';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(timestamp.toDate());
}

export function isToday(timestamp: Timestamp | null, timezone: string): boolean {
  if (!timestamp) return false;
  const date = timestamp.toDate();
  const now = new Date();
  const a = zoneParts(date, timezone);
  const b = zoneParts(now, timezone);
  return a.day === b.day && a.month === b.month && a.year === b.year;
}

export function countdown(startISO: string) {
  const start = safeDate(startISO);
  if (!start) return { past: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  const diff = start.getTime() - Date.now();
  if (diff <= 0) return { past: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  return {
    past: false,
    days: Math.floor(diff / DAY),
    hours: Math.floor((diff % DAY) / (60 * 60 * 1000)),
    minutes: Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000)),
    seconds: Math.floor((diff % (60 * 1000)) / 1000),
  };
}

export function countdownLabel(startISO: string): string {
  const value = countdown(startISO);
  if (value.past) return 'Doors are open';
  if (value.days > 0) {
    return `${String(value.days).padStart(2, '0')}d ${String(value.hours).padStart(2, '0')}h ${String(value.minutes).padStart(2, '0')}m`;
  }
  return `${String(value.hours).padStart(2, '0')}h ${String(value.minutes).padStart(2, '0')}m ${String(value.seconds).padStart(2, '0')}s`;
}

export function greeting(timezone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: 'numeric', hour12: false }).format(
      new Date(),
    ),
  );
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

export function formatInZone(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

export function toLocalInput(iso: string, timezone: string): string {
  const date = safeDate(iso);
  if (!date) return '';
  return formatInZone(date, timezone);
}

export function fromLocalInput(value: string, utcOffset: string): string {
  if (!value) return '';
  return `${value.length === 16 ? value : value.slice(0, 16)}:00${utcOffset}`;
}

export function passIdFor(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length < 6) return `${PASS_PREFIX}-PASS-001`;
  return `${PASS_PREFIX}-${clean.slice(0, 3)}-${clean.slice(-3)}`;
}

export function normalizeRoll(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function isValidRoll(value: string): boolean {
  return /^[A-Z0-9][A-Z0-9_-]{2,19}$/.test(value);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'there';
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-IN').format(value);
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function csvEscape(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function downloadBlob(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function icsDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function buildCalendarFile(event: EventConfig, passId: string): string {
  const escape = (value: string) =>
    value.replaceAll('\\', '\\\\').replaceAll(',', '\\,').replaceAll(';', '\\;');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HORIZON 26//Student Pass//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${passId}@horizon26`,
    `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(event.start)}`,
    `DTEND:${icsDate(event.end)}`,
    `SUMMARY:${escape(event.name)}`,
    `LOCATION:${escape(event.venue)}`,
    `DESCRIPTION:${escape(`${event.tagline} Show your student pass at the entrance. Pass ${passId}.`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
