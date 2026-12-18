import { describe, expect, it } from 'vitest';
import { DEFAULT_EVENT } from '../../src/config';
import {
  buildCalendarFile,
  countdown,
  countdownLabel,
  csvEscape,
  escapeHtml,
  firstName,
  formatDateLong,
  formatDateRange,
  formatInZone,
  formatTime,
  formatTimeRange,
  formatTimestamp,
  fromLocalInput,
  icsDate,
  initials,
  isValidEmail,
  isValidRoll,
  normalizeEmail,
  normalizeRoll,
  passIdFor,
  slugify,
  toLocalInput,
} from '../../src/lib/format';

const plain = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');

describe('date and time formatting', () => {
  it('formats the default event range in IST', () => {
    expect(formatDateRange(DEFAULT_EVENT.start, DEFAULT_EVENT.end, DEFAULT_EVENT.timezone)).toBe(
      'Sun 20 — Mon 21 Dec 2026',
    );
    expect(plain(formatTimeRange(DEFAULT_EVENT))).toBe('10:00 AM – 10:00 PM IST');
    expect(formatDateLong(DEFAULT_EVENT.start, DEFAULT_EVENT.timezone)).toBe('Sunday, 20 December 2026');
  });

  it('handles single-day, cross-month, invalid and TBA fallbacks', () => {
    expect(formatDateRange('2026-12-20T10:00:00+05:30', '2026-12-20T18:00:00+05:30', 'Asia/Kolkata')).toBe(
      'Sun, 20 Dec 2026',
    );
    expect(formatDateRange('2026-12-30T10:00:00+05:30', '2027-01-02T18:00:00+05:30', 'Asia/Kolkata')).toBe(
      '30 Dec 2026 — 2 Jan 2027',
    );
    expect(formatDateRange('not-a-date', 'also-bad', 'Asia/Kolkata')).toBe('Date to be announced');
    expect(formatDateLong('nope', 'Asia/Kolkata')).toBe('Date to be announced');
    expect(formatTime('nope', 'Asia/Kolkata')).toBe('—');
    expect(formatTimeRange({ ...DEFAULT_EVENT, start: 'bad', end: 'bad' })).toBe('Time to be announced');
  });

  it('converts between UTC and the event timezone', () => {
    expect(plain(formatTime('2026-12-20T04:30:00Z', 'Asia/Kolkata'))).toBe('10:00 AM');
    expect(formatInZone(new Date('2026-12-20T04:30:00Z'), 'Asia/Kolkata')).toBe('2026-12-20T10:00');
    expect(toLocalInput(DEFAULT_EVENT.start, 'Asia/Kolkata')).toBe('2026-12-20T10:00');
    expect(toLocalInput('garbage', 'Asia/Kolkata')).toBe('');
    expect(fromLocalInput('2026-12-20T10:00', '+05:30')).toBe('2026-12-20T10:00:00+05:30');
    expect(fromLocalInput('', '+05:30')).toBe('');
    expect(icsDate('2026-12-20T04:30:00.000Z')).toBe('20261220T043000Z');
    expect(icsDate('nope')).toBe('');
  });

  it('formats timestamps relative to today', () => {
    const now = new Date();
    const today = { toDate: () => now } as never;
    expect(plain(formatTimestamp(today, 'Asia/Kolkata'))).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
    const old = { toDate: () => new Date('2025-03-04T06:07:00Z') } as never;
    expect(formatTimestamp(old, 'Asia/Kolkata')).toMatch(/Mar/);
    expect(formatTimestamp(null, 'Asia/Kolkata')).toBe('—');
    expect(formatTimestamp(null, 'Asia/Kolkata', 'Waiting')).toBe('Waiting');
  });

  it('counts down to a future date and reports open doors for past ones', () => {
    expect(countdown('2000-01-01T00:00:00Z').past).toBe(true);
    expect(countdown('not-a-date').past).toBe(true);
    expect(countdownLabel('2000-01-01T00:00:00Z')).toBe('Doors are open');
    expect(countdownLabel('2099-01-01T00:00:00Z')).toMatch(/^\d{2,}d \d{2}h \d{2}m$/);
    const soon = new Date(Date.now() + 90 * 60 * 1000).toISOString();
    expect(countdownLabel(soon)).toMatch(/^\d{2}h \d{2}m \d{2}s$/);
  });
});

describe('roll numbers, emails and pass identity', () => {
  it('derives a stable pass ID from the uid', () => {
    expect(passIdFor('abc123XYZ')).toBe('HZ26-ABC-XYZ');
    expect(passIdFor('X9f2-k_77Qz')).toBe('HZ26-X9F-7QZ');
    expect(passIdFor('short1')).toBe('HZ26-SHO-RT1');
    expect(passIdFor('abc')).toBe('HZ26-PASS-001');
    expect(passIdFor('')).toBe('HZ26-PASS-001');
  });

  it('normalises and validates roll numbers', () => {
    expect(normalizeRoll(' 22cs 1042 ')).toBe('22CS1042');
    expect(isValidRoll('22CS1042')).toBe(true);
    expect(isValidRoll('22-CS_1042')).toBe(true);
    expect(isValidRoll('x')).toBe(false);
    expect(isValidRoll('22CS1042!')).toBe(false);
    expect(isValidRoll('A'.repeat(21))).toBe(false);
    expect(isValidRoll('A'.repeat(20))).toBe(true);
  });

  it('normalises and validates emails', () => {
    expect(normalizeEmail('  Aarav.Sharma@Campus.EDU ')).toBe('aarav.sharma@campus.edu');
    expect(isValidEmail('aarav@campus.edu')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('a b@c.com')).toBe(false);
  });
});

describe('display helpers', () => {
  it('derives initials and first names', () => {
    expect(initials('Aarav Sharma')).toBe('AS');
    expect(initials('Meera')).toBe('ME');
    expect(initials('  ')).toBe('?');
    expect(initials('Ananya  Devi   Rao')).toBe('AR');
    expect(firstName('Aarav Sharma')).toBe('Aarav');
    expect(firstName('  ')).toBe('there');
  });

  it('slugifies event names', () => {
    expect(slugify("HORIZON '26")).toBe('horizon-26');
    expect(slugify('  Campus Fest 2026!! ')).toBe('campus-fest-2026');
    expect(slugify('!!!')).toBe('');
  });

  it('escapes HTML and CSV values', () => {
    expect(escapeHtml(`<img src="x" onerror='a&b'>`)).toBe(
      '&lt;img src=&quot;x&quot; onerror=&#39;a&amp;b&#39;&gt;',
    );
    expect(csvEscape('plain')).toBe('"plain"');
    expect(csvEscape('He said "hi", then left')).toBe('"He said ""hi"", then left"');
  });
});

describe('calendar export', () => {
  it('builds a valid .ics file for the event', () => {
    const ics = buildCalendarFile(DEFAULT_EVENT, 'HZ26-ABC-XYZ');
    const lines = ics.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines.at(-1)).toBe('END:VCALENDAR');
    expect(lines).toContain('UID:HZ26-ABC-XYZ@horizon26');
    expect(lines).toContain('DTSTART:20261220T043000Z');
    expect(lines).toContain('DTEND:20261221T163000Z');
    expect(lines).toContain("SUMMARY:HORIZON '26");
    expect(lines).toContain('LOCATION:Main Auditorium · North Campus');
    expect(ics).not.toContain('\n\n');
    expect(lines.some((line) => line.startsWith('DTSTAMP:'))).toBe(true);
    expect(lines.some((line) => line.startsWith('DESCRIPTION:') && line.includes('HZ26-ABC-XYZ'))).toBe(true);
  });

  it('escapes commas and semicolons in text fields', () => {
    const ics = buildCalendarFile(
      { ...DEFAULT_EVENT, name: 'Fest, Day; One', venue: 'Hall A, Block B' },
      'HZ26-ABC-XYZ',
    );
    expect(ics).toContain('SUMMARY:Fest\\, Day\\; One');
    expect(ics).toContain('LOCATION:Hall A\\, Block B');
  });
});
