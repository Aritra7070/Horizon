import type { EventConfig } from './types';

export const DEFAULT_EVENT: EventConfig = {
  name: "HORIZON '26",
  tagline: 'Two days of ideas, art and adrenaline.',
  start: '2026-12-20T10:00:00+05:30',
  end: '2026-12-21T22:00:00+05:30',
  venue: 'Main Auditorium · North Campus',
  timezone: 'Asia/Kolkata',
  timezoneLabel: 'IST',
  utcOffset: '+05:30',
  registrationOpen: true,
};

export const BRANCHES = [
  'Computer Science & Engineering',
  'Information Technology',
  'Electronics & Communication',
  'Electrical & Electronics',
  'Mechanical Engineering',
  'Civil Engineering',
  'Chemical Engineering',
  'Biotechnology',
  'AI & Data Science',
  'Architecture',
  'Management Studies',
  'Other',
] as const;

export const MAX_ORGANIZERS = 8;
export const PASS_PREFIX = 'HZ26';
export const SETUP_PARAM = 'setup';
export const DEFAULT_DOC_TITLE = "HORIZON '26";

export const STORAGE_KEYS = {
  lastEmail: 'horizon.lastEmail',
  qrColor: 'horizon.qrColor',
} as const;
