import type { Timestamp } from 'firebase/firestore';

export type RegistrationStatus = 'registered' | 'checkedIn';

export interface Registration {
  uid: string;
  name: string;
  rollNumber: string;
  branch: string;
  email: string;
  photoURL: string | null;
  status: RegistrationStatus;
  passId: string;
  createdAt: Timestamp | null;
  checkedInAt: Timestamp | null;
  checkedInBy: string | null;
}

export interface RegistrationInput {
  name: string;
  rollNumber: string;
  branch: string;
}

export interface EventConfig {
  name: string;
  tagline: string;
  start: string;
  end: string;
  venue: string;
  timezone: string;
  timezoneLabel: string;
  utcOffset: string;
  registrationOpen: boolean;
}

export interface OrganizerConfig {
  emails: string[];
}

export type DeskFilter = 'all' | 'registered' | 'checkedIn';
export type DeskSort = 'newest' | 'recentCheckIn' | 'name';

export interface ToastOptions {
  tone?: 'default' | 'success' | 'error';
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
}
