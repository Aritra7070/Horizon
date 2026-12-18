import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { DEFAULT_EVENT, MAX_ORGANIZERS } from '../config';
import { db } from '../firebase';
import { isValidEmail, normalizeEmail } from '../lib/format';
import type { EventConfig } from '../types';

const EVENT_REF = doc(db, 'config', 'event');
const ORGANIZERS_REF = doc(db, 'config', 'organizers');

function cleanString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

export function normalizeEvent(data: Partial<EventConfig> | undefined | null): EventConfig {
  if (!data) return { ...DEFAULT_EVENT };
  return {
    name: cleanString(data.name, DEFAULT_EVENT.name),
    tagline: cleanString(data.tagline, DEFAULT_EVENT.tagline),
    start: cleanString(data.start, DEFAULT_EVENT.start),
    end: cleanString(data.end, DEFAULT_EVENT.end),
    venue: cleanString(data.venue, DEFAULT_EVENT.venue),
    timezone: cleanString(data.timezone, DEFAULT_EVENT.timezone),
    timezoneLabel: cleanString(data.timezoneLabel, DEFAULT_EVENT.timezoneLabel),
    utcOffset: cleanString(data.utcOffset, DEFAULT_EVENT.utcOffset),
    registrationOpen: data.registrationOpen !== false,
  };
}

export function validateEventConfig(event: EventConfig): string | null {
  if (event.name.length < 2 || event.name.length > 60) {
    return 'Event name should be between 2 and 60 characters.';
  }
  if (event.tagline.length < 2 || event.tagline.length > 140) {
    return 'Tagline should be between 2 and 140 characters.';
  }
  if (event.venue.length < 2 || event.venue.length > 100) {
    return 'Venue should be between 2 and 100 characters.';
  }
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 'Enter a valid start and end time.';
  }
  if (end.getTime() <= start.getTime()) return 'The event must end after it starts.';
  if (!/^[+-]\d{2}:\d{2}$/.test(event.utcOffset)) return 'Invalid timezone offset.';
  return null;
}

export function validateOrganizerList(emails: string[]): string | null {
  if (emails.length === 0) return 'Keep at least one organizer.';
  if (emails.length > MAX_ORGANIZERS) return `You can add up to ${MAX_ORGANIZERS} organizers.`;
  if (emails.some((email) => !isValidEmail(email))) return 'One of the email addresses is invalid.';
  if (new Set(emails).size !== emails.length) return 'That email is already an organizer.';
  return null;
}

export function subscribeEventConfig(
  onData: (event: EventConfig, exists: boolean) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    EVENT_REF,
    (snap) => {
      if (snap.exists()) {
        onData(normalizeEvent(snap.data() as Partial<EventConfig>), true);
      } else {
        onData({ ...DEFAULT_EVENT }, false);
      }
    },
    (error) => onError?.(error),
  );
}

export async function eventConfigExists(): Promise<boolean> {
  try {
    const snap = await getDoc(EVENT_REF);
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchOrganizerEmails(): Promise<string[] | null> {
  try {
    const snap = await getDoc(ORGANIZERS_REF);
    if (!snap.exists()) return null;
    const raw = snap.data()?.emails;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((value): value is string => typeof value === 'string')
      .map((value) => normalizeEmail(value));
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'permission-denied') return null;
    throw error;
  }
}

export function isOrganizerEmail(email: string | null | undefined, emails: string[] | null): boolean {
  if (!email || !emails) return false;
  return emails.includes(normalizeEmail(email));
}

/**
 * One-time bootstrap for a brand-new Firebase project. Security rules only allow
 * this while config/organizers does not exist yet, and only for the caller's own email.
 */
export async function claimOrganizer(user: User): Promise<void> {
  if (!user.email) throw new Error('Your Google account has no email address.');
  const email = normalizeEmail(user.email);
  await setDoc(ORGANIZERS_REF, {
    emails: [email],
    createdAt: serverTimestamp(),
    createdBy: user.uid,
  });
  const eventSnap = await getDoc(EVENT_REF);
  if (!eventSnap.exists()) {
    await setDoc(EVENT_REF, {
      ...DEFAULT_EVENT,
      updatedAt: serverTimestamp(),
    });
  }
}

export async function saveEventConfig(event: EventConfig): Promise<void> {
  const problem = validateEventConfig(event);
  if (problem) throw new Error(problem);
  await setDoc(EVENT_REF, {
    name: event.name.trim(),
    tagline: event.tagline.trim(),
    start: event.start,
    end: event.end,
    venue: event.venue.trim(),
    timezone: event.timezone,
    timezoneLabel: event.timezoneLabel,
    utcOffset: event.utcOffset,
    registrationOpen: Boolean(event.registrationOpen),
    updatedAt: serverTimestamp(),
  });
}

export async function saveOrganizerEmails(emails: string[]): Promise<void> {
  const clean = Array.from(new Set(emails.map((email) => normalizeEmail(email)).filter(Boolean)));
  const problem = validateOrganizerList(clean);
  if (problem) throw new Error(problem);
  await updateDoc(ORGANIZERS_REF, {
    emails: clean,
    updatedAt: serverTimestamp(),
  });
}
