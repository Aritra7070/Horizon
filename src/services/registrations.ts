import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type DocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  csvEscape,
  formatInZone,
  normalizeEmail,
  normalizeRoll,
  passIdFor,
  slugify,
} from '../lib/format';
import type { ParsedPass } from '../lib/qr';
import type { EventConfig, Registration, RegistrationInput } from '../types';

export type RegistrationErrorCode =
  | 'already'
  | 'roll-taken'
  | 'invalid'
  | 'offline'
  | 'permission'
  | 'unknown';

export class RegistrationError extends Error {
  code: RegistrationErrorCode;

  constructor(code: RegistrationErrorCode, message: string) {
    super(message);
    this.name = 'RegistrationError';
    this.code = code;
  }
}

const registrationsRef = collection(db, 'registrations');

export function registrationDoc(uid: string) {
  return doc(db, 'registrations', uid);
}

export function rollDoc(rollNumber: string) {
  return doc(db, 'rollNumbers', normalizeRoll(rollNumber));
}

export function toRegistration(snap: DocumentSnapshot): Registration {
  const data = snap.data() ?? {};
  const uid = snap.id;
  return {
    uid,
    name: typeof data.name === 'string' ? data.name : 'Unnamed attendee',
    rollNumber: typeof data.rollNumber === 'string' ? data.rollNumber : '',
    branch: typeof data.branch === 'string' ? data.branch : '',
    email: typeof data.email === 'string' ? data.email : '',
    photoURL: typeof data.photoURL === 'string' && data.photoURL ? data.photoURL : null,
    status: data.status === 'checkedIn' ? 'checkedIn' : 'registered',
    passId: passIdFor(uid),
    createdAt: data.createdAt ?? null,
    checkedInAt: data.checkedInAt ?? null,
    checkedInBy: typeof data.checkedInBy === 'string' ? data.checkedInBy : null,
  };
}

function mapRegistrationError(error: unknown): RegistrationError {
  if (error instanceof RegistrationError) return error;
  const code = (error as { code?: string })?.code ?? '';
  if (code === 'permission-denied') {
    return new RegistrationError(
      'permission',
      'Registration could not be completed. It may be closed, or these details did not pass verification.',
    );
  }
  if (code === 'unavailable' || code === 'failed-precondition' || !navigator.onLine) {
    return new RegistrationError('offline', 'You seem to be offline. Reconnect and try again.');
  }
  return new RegistrationError('unknown', 'Something went wrong while saving your pass. Try again.');
}

export async function registerStudent(user: User, input: RegistrationInput): Promise<void> {
  if (!user.email) {
    throw new RegistrationError('invalid', 'Your Google account does not have an email address.');
  }
  const name = input.name.trim().replace(/\s+/g, ' ');
  const rollNumber = normalizeRoll(input.rollNumber);
  const branch = input.branch.trim();
  const email = normalizeEmail(user.email);

  if (name.length < 2 || name.length > 80) {
    throw new RegistrationError('invalid', 'Enter your full name.');
  }
  if (!/^[A-Z0-9][A-Z0-9_-]{2,19}$/.test(rollNumber)) {
    throw new RegistrationError('invalid', 'Enter a valid roll number.');
  }
  if (branch.length < 2 || branch.length > 80) {
    throw new RegistrationError('invalid', 'Select your branch.');
  }

  const userRef = registrationDoc(user.uid);
  const rollRef = rollDoc(rollNumber);

  try {
    await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(userRef);
      if (existing.exists()) {
        throw new RegistrationError('already', 'You are already registered for this event.');
      }
      const rollSnap = await transaction.get(rollRef);
      if (rollSnap.exists()) {
        throw new RegistrationError(
          'roll-taken',
          'That roll number has already been registered. Visit the organizer desk if this is a mistake.',
        );
      }
      transaction.set(userRef, {
        name,
        rollNumber,
        branch,
        email,
        photoURL: user.photoURL ?? null,
        status: 'registered',
        createdAt: serverTimestamp(),
        checkedInAt: null,
        checkedInBy: null,
      });
      transaction.set(rollRef, {
        uid: user.uid,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    throw mapRegistrationError(error);
  }
}

export async function getRegistration(uid: string): Promise<Registration | null> {
  const snap = await getDoc(registrationDoc(uid));
  return snap.exists() ? toRegistration(snap) : null;
}

export function subscribeOwnRegistration(
  uid: string,
  onData: (registration: Registration | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    registrationDoc(uid),
    (snap) => onData(snap.exists() ? toRegistration(snap) : null),
    (error) => onError?.(error),
  );
}

export function subscribeAllRegistrations(
  onData: (registrations: Registration[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const q = query(registrationsRef, orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((docSnap) => toRegistration(docSnap));
      list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      onData(list);
    },
    (error) => onError?.(error),
  );
}

export async function setAttendance(
  uid: string,
  checkedIn: boolean,
  organizerEmail: string,
): Promise<void> {
  try {
    await updateDoc(registrationDoc(uid), {
      status: checkedIn ? 'checkedIn' : 'registered',
      checkedInAt: checkedIn ? serverTimestamp() : null,
      checkedInBy: checkedIn ? normalizeEmail(organizerEmail) : null,
    });
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (code === 'permission-denied') {
      throw new Error('Your organizer access is not allowed to change attendance.');
    }
    if (code === 'unavailable' || !navigator.onLine) {
      throw new Error('You are offline. This change will sync when you reconnect.');
    }
    throw new Error('Could not update attendance. Try again.');
  }
}

export function findAttendeeForPass(
  registrations: Registration[],
  parsed: ParsedPass,
): Registration | null {
  const { roll, passId } = parsed;
  if (roll) {
    const byRoll = registrations.find((reg) => reg.rollNumber.toUpperCase() === roll.toUpperCase());
    if (byRoll) {
      if (passId && byRoll.passId !== passId) return null;
      return byRoll;
    }
  }
  if (passId) {
    return registrations.find((reg) => reg.passId === passId) ?? null;
  }
  return null;
}

function csvDateTime(registration: Registration, key: 'createdAt' | 'checkedInAt', timezone: string) {
  const value = registration[key];
  if (!value) return '';
  return formatInZone(value.toDate(), timezone).replace('T', ' ');
}

export function buildAttendeeCsv(registrations: Registration[], event: EventConfig): string {
  const header = [
    'Name',
    'Roll number',
    'Branch',
    'Email',
    'Status',
    'Pass ID',
    'Registered at',
    'Checked in at',
    'Checked in by',
  ];
  const rows = registrations.map((reg) => [
    reg.name,
    reg.rollNumber,
    reg.branch,
    reg.email,
    reg.status === 'checkedIn' ? 'Checked in' : 'Registered',
    reg.passId,
    csvDateTime(reg, 'createdAt', event.timezone),
    csvDateTime(reg, 'checkedInAt', event.timezone),
    reg.checkedInBy ?? '',
  ]);
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => csvEscape(String(cell))).join(','))
    .join('\r\n');
  return `\ufeff${csv}\r\n`;
}

export function csvFilename(event: EventConfig): string {
  const date = new Date().toISOString().slice(0, 10);
  return `${slugify(event.name) || 'event'}-attendees-${date}.csv`;
}
