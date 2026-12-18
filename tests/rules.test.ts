import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/*
 * Firestore security-rules tests.
 *
 * Run against the local emulator:  npm run test:rules
 * (Expects the Firestore emulator on 127.0.0.1:8080, e.g. `npm run emulators`.)
 */

const RULES = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

const ORG = { uid: 'org-uid-001', email: 'org@campus.edu' };
const CO = { uid: 'co-uid-002', email: 'co@campus.edu' };
const STU1 = { uid: 'stu-uid-001', email: 'aarav@campus.edu' };
const STU2 = { uid: 'stu-uid-002', email: 'diya@campus.edu' };
const UNVERIFIED = { uid: 'unv-uid-001', email: 'unverified@campus.edu' };

const claimed = (user: { uid: string; email: string }, verified = true) => ({
  email: user.email,
  email_verified: verified,
});

const EVENT = {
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

const REG_FIELDS = {
  branch: 'Computer Science & Engineering',
  photoURL: null,
  status: 'registered',
  checkedInAt: null,
  checkedInBy: null,
};

let env: RulesTestEnvironment;

function dbFor(user?: { uid: string; email: string }, verified = true): Firestore {
  if (!user) return env.unauthenticatedContext().firestore() as unknown as Firestore;
  return env.authenticatedContext(user.uid, claimed(user, verified)).firestore() as unknown as Firestore;
}

async function seedBase(options: { emails?: string[]; event?: Record<string, unknown> | null } = {}) {
  const emails = options.emails ?? [ORG.email];
  const event = options.event === undefined ? EVENT : options.event;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    await setDoc(doc(db, 'config', 'organizers'), {
      emails,
      createdAt: Timestamp.now(),
      createdBy: 'seed',
    });
    if (event) {
      await setDoc(doc(db, 'config', 'event'), { ...event, updatedAt: Timestamp.now() });
    }
  });
}

/** Writes the two documents the app writes in one transaction. */
function registrationBatch(
  db: Firestore,
  uid: string,
  data: { name: string; rollNumber: string; email: string; [key: string]: unknown },
) {
  const batch = writeBatch(db);
  const { name, rollNumber, email, ...overrides } = data;
  batch.set(doc(db, 'registrations', uid), {
    name,
    rollNumber,
    email,
    ...REG_FIELDS,
    createdAt: serverTimestamp(),
    ...overrides,
  });
  batch.set(doc(db, 'rollNumbers', rollNumber), { uid, createdAt: serverTimestamp() });
  return batch.commit();
}

beforeAll(async () => {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  env = await initializeTestEnvironment({
    projectId: 'demo-horizon',
    firestore: { host: '127.0.0.1', port: 8080, rules: RULES },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

/* ====================================================================== */

describe('config/organizers — one-time bootstrap + organizer maintenance', () => {
  it('rejects an unauthenticated claim', async () => {
    const db = dbFor();
    await assertFails(
      setDoc(doc(db, 'config', 'organizers'), {
        emails: [ORG.email],
        createdAt: serverTimestamp(),
        createdBy: ORG.uid,
      }),
    );
  });

  it('rejects a claim from an account whose email is not verified', async () => {
    const db = dbFor(UNVERIFIED, false);
    await assertFails(
      setDoc(doc(db, 'config', 'organizers'), {
        emails: [UNVERIFIED.email],
        createdAt: serverTimestamp(),
        createdBy: UNVERIFIED.uid,
      }),
    );
  });

  it('rejects claiming the desk on behalf of someone else', async () => {
    const db = dbFor(STU1);
    await assertFails(
      setDoc(doc(db, 'config', 'organizers'), {
        emails: [ORG.email],
        createdAt: serverTimestamp(),
        createdBy: STU1.uid,
      }),
    );
  });

  it('rejects a claim that includes additional emails', async () => {
    const db = dbFor(STU1);
    await assertFails(
      setDoc(doc(db, 'config', 'organizers'), {
        emails: [STU1.email, ORG.email],
        createdAt: serverTimestamp(),
        createdBy: STU1.uid,
      }),
    );
  });

  it('rejects a claim with a client timestamp or wrong createdBy', async () => {
    const db = dbFor(STU1);
    await assertFails(
      setDoc(doc(db, 'config', 'organizers'), {
        emails: [STU1.email],
        createdAt: Timestamp.now(),
        createdBy: STU1.uid,
      }),
    );
    await assertFails(
      setDoc(doc(db, 'config', 'organizers'), {
        emails: [STU1.email],
        createdAt: serverTimestamp(),
        createdBy: 'someone-else',
      }),
    );
    await assertFails(
      setDoc(doc(db, 'config', 'organizers'), {
        emails: [STU1.email],
        createdAt: serverTimestamp(),
        createdBy: STU1.uid,
        extra: true,
      }),
    );
  });

  it('lets a verified user claim once, for their own email, then locks the bootstrap', async () => {
    const orgDb = dbFor(ORG);
    await assertSucceeds(
      setDoc(doc(orgDb, 'config', 'organizers'), {
        emails: [ORG.email],
        createdAt: serverTimestamp(),
        createdBy: ORG.uid,
      }),
    );
    const snap = await assertSucceeds(getDoc(doc(orgDb, 'config', 'organizers')));
    expect(snap.data()?.emails).toEqual([ORG.email]);
    expect(snap.data()?.createdBy).toBe(ORG.uid);

    // Second claim — by a different user or the same organizer — must be rejected.
    for (const user of [CO, ORG]) {
      await assertFails(
        setDoc(doc(dbFor(user), 'config', 'organizers'), {
          emails: [user.email],
          createdAt: serverTimestamp(),
          createdBy: user.uid,
        }),
      );
    }
    // No one can delete the allow-list to re-open the bootstrap.
    await assertFails(deleteDoc(doc(orgDb, 'config', 'organizers')));
  });

  it('requires authentication to read the allow-list', async () => {
    await seedBase();
    await assertSucceeds(getDoc(doc(dbFor(STU1), 'config', 'organizers')));
    await assertFails(getDoc(doc(dbFor(), 'config', 'organizers')));
  });

  it('allows organizers to add and remove co-organizers but keeps the list valid', async () => {
    await seedBase();
    const orgDb = dbFor(ORG);

    await updateDoc(doc(orgDb, 'config', 'organizers'), {
      emails: [ORG.email, CO.email],
      updatedAt: serverTimestamp(),
    });
    const added = await assertSucceeds(getDoc(doc(orgDb, 'config', 'organizers')));
    expect(added.data()?.emails).toEqual([ORG.email, CO.email]);

    // New co-organizer can manage the list too.
    const coDb = dbFor(CO);
    await assertSucceeds(
      updateDoc(doc(coDb, 'config', 'organizers'), {
        emails: [ORG.email],
        updatedAt: serverTimestamp(),
      }),
    );
    // Removed co-organizer loses write access.
    const coDbAfterRemoval = dbFor(CO);
    await assertFails(
      updateDoc(doc(coDbAfterRemoval, 'config', 'organizers'), {
        emails: [ORG.email, CO.email],
        updatedAt: serverTimestamp(),
      }),
    );

    // Students cannot edit the list.
    await assertFails(
      updateDoc(doc(dbFor(STU1), 'config', 'organizers'), {
        emails: [STU1.email],
        updatedAt: serverTimestamp(),
      }),
    );
    // Validation: not empty, at most 8, server timestamp only, no other fields touched.
    await assertFails(
      updateDoc(doc(orgDb, 'config', 'organizers'), { emails: [], updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(doc(orgDb, 'config', 'organizers'), {
        emails: Array.from({ length: 9 }, (_, i) => `person${i}@campus.edu`),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(orgDb, 'config', 'organizers'), {
        emails: [ORG.email, CO.email],
        updatedAt: Timestamp.now(),
      }),
    );
    await assertFails(
      updateDoc(doc(orgDb, 'config', 'organizers'), {
        emails: [ORG.email, CO.email],
        createdBy: 'tampered',
        updatedAt: serverTimestamp(),
      }),
    );
  });
});

/* ====================================================================== */

describe('config/event — public read, organizer-only writes', () => {
  it('is readable without signing in but rejects anonymous writes', async () => {
    await seedBase();
    const anon = dbFor();
    const snap = await assertSucceeds(getDoc(doc(anon, 'config', 'event')));
    expect(snap.data()?.name).toBe(EVENT.name);
    await assertFails(setDoc(doc(anon, 'config', 'event'), { ...EVENT, updatedAt: serverTimestamp() }));
  });

  it('rejects students and validates organizer saves', async () => {
    await seedBase();
    await assertFails(
      setDoc(doc(dbFor(STU1), 'config', 'event'), { ...EVENT, updatedAt: serverTimestamp() }),
    );

    const orgDb = dbFor(ORG);
    await assertFails(
      setDoc(doc(orgDb, 'config', 'event'), {
        ...EVENT,
        utcOffset: 'IST',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(orgDb, 'config', 'event'), { ...EVENT, registrationOpen: 'yes', updatedAt: serverTimestamp() }),
    );
    await assertFails(
      setDoc(doc(orgDb, 'config', 'event'), { ...EVENT, updatedAt: Timestamp.now() }),
    );
    await assertFails(
      setDoc(doc(orgDb, 'config', 'event'), {
        ...EVENT,
        updatedAt: serverTimestamp(),
        unexpected: 1,
      }),
    );

    const updated = {
      ...EVENT,
      venue: 'Open Air Theatre · East Campus',
      registrationOpen: false,
      updatedAt: serverTimestamp(),
    };
    await assertSucceeds(setDoc(doc(orgDb, 'config', 'event'), updated));
    const snap = await assertSucceeds(getDoc(doc(dbFor(), 'config', 'event')));
    expect(snap.data()?.venue).toBe('Open Air Theatre · East Campus');
    expect(snap.data()?.registrationOpen).toBe(false);

    await assertFails(deleteDoc(doc(orgDb, 'config', 'event')));
  });
});

/* ====================================================================== */

describe('registrations + rollNumbers', () => {
  it('accepts a valid atomic registration and rejects duplicate roll numbers', async () => {
    await seedBase();
    const s1 = dbFor(STU1);
    await assertSucceeds(
      registrationBatch(s1, STU1.uid, {
        name: 'Aarav Sharma',
        rollNumber: '22CS1042',
        branch: 'Computer Science & Engineering',
        email: STU1.email,
      }),
    );

    const own = await assertSucceeds(getDoc(doc(s1, 'registrations', STU1.uid)));
    expect(own.data()?.rollNumber).toBe('22CS1042');
    expect(own.data()?.status).toBe('registered');

    // Second student with the same roll number is blocked by the index doc inside the batch.
    const s2 = dbFor(STU2);
    await assertFails(
      registrationBatch(s2, STU2.uid, {
        name: 'Diya Patel',
        rollNumber: '22CS1042',
        branch: 'Information Technology',
        email: STU2.email,
      }),
    );
    // The failed batch left nothing behind (the student can still read their own slot).
    const leftover = await assertSucceeds(getDoc(doc(s2, 'registrations', STU2.uid)));
    expect(leftover.exists()).toBe(false);
    const rollIndex = await assertSucceeds(getDoc(doc(s2, 'rollNumbers', '22CS1042')));
    expect(rollIndex.data()?.uid).toBe(STU1.uid);
  });

  it('rejects standalone roll index writes and forged registration fields', async () => {
    await seedBase();
    const s2 = dbFor(STU2);

    // Cannot squat a roll number without registering.
    await assertFails(
      setDoc(doc(s2, 'rollNumbers', '22ZZ9999'), { uid: STU2.uid, createdAt: serverTimestamp() }),
    );
    // Cannot claim a roll index that does not match the registration in the same batch.
    const mismatch = writeBatch(s2);
    mismatch.set(doc(s2, 'registrations', STU2.uid), {
      name: 'Diya Patel',
      rollNumber: '22IT2045',
      email: STU2.email,
      ...REG_FIELDS,
      createdAt: serverTimestamp(),
    });
    mismatch.set(doc(s2, 'rollNumbers', '22IT2046'), { uid: STU2.uid, createdAt: serverTimestamp() });
    await assertFails(mismatch.commit());

    const base = { name: 'Diya Patel', rollNumber: '22IT2045', branch: 'IT', email: STU2.email };
    const badCases: Array<Record<string, unknown>> = [
      { ...base, rollNumber: '22it2045' }, // must be normalised uppercase
      { ...base, rollNumber: 'x' }, // too short
      { ...base, email: ORG.email }, // must match the signed-in account
      { ...base, name: 'D' }, // too short
      { ...base, status: 'checkedIn' }, // must start as registered
      { ...base, checkedInAt: Timestamp.now() },
      { ...base, checkedInBy: ORG.email },
      { ...base, createdAt: Timestamp.now() }, // server timestamp required
      { ...base, photoURL: 'x'.repeat(501) },
      { ...base, passId: 'HZ26-FAKE-ID' }, // derived client-side, never stored
    ];
    for (const bad of badCases) {
      await assertFails(registrationBatch(dbFor(STU2), STU2.uid, bad as never));
    }

    // Sanity: the clean version still works afterwards.
    await assertSucceeds(registrationBatch(s2, STU2.uid, base));
  });

  it('rejects unverified and unauthenticated registrations', async () => {
    await seedBase();
    await assertFails(
      registrationBatch(dbFor(UNVERIFIED, false), UNVERIFIED.uid, {
        name: 'Unverified User',
        rollNumber: '22UN0001',
        branch: 'Architecture',
        email: UNVERIFIED.email,
      }),
    );
    await assertFails(
      registrationBatch(dbFor(), UNVERIFIED.uid, {
        name: 'Anonymous User',
        rollNumber: '22AN0001',
        branch: 'Architecture',
        email: 'anon@campus.edu',
      }),
    );
  });

  it("enforces who can read registrations (own doc, or organizer)", async () => {
    await seedBase();
    await assertSucceeds(
      registrationBatch(dbFor(STU1), STU1.uid, {
        name: 'Aarav Sharma',
        rollNumber: '22CS1042',
        branch: 'Computer Science & Engineering',
        email: STU1.email,
      }),
    );

    await assertSucceeds(getDoc(doc(dbFor(STU1), 'registrations', STU1.uid)));
    await assertFails(getDoc(doc(dbFor(STU2), 'registrations', STU1.uid)));
    await assertFails(getDoc(doc(dbFor(), 'registrations', STU1.uid)));
    await assertFails(getDocs(collection(dbFor(STU2), 'registrations')));
    await assertFails(getDocs(collection(dbFor(), 'registrations')));

    const all = await assertSucceeds(getDocs(collection(dbFor(ORG), 'registrations')));
    expect(all.size).toBe(1);
    await assertSucceeds(getDoc(doc(dbFor(ORG), 'registrations', STU1.uid)));

    // An organizer whose email is not on the current list loses access.
    await assertFails(getDocs(collection(dbFor(CO), 'registrations')));
  });

  it('respects the registrationOpen switch', async () => {
    await seedBase();
    const orgDb = dbFor(ORG);
    await assertSucceeds(
      setDoc(doc(orgDb, 'config', 'event'), {
        ...EVENT,
        registrationOpen: false,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      registrationBatch(dbFor(STU1), STU1.uid, {
        name: 'Aarav Sharma',
        rollNumber: '22CS1042',
        branch: 'Computer Science & Engineering',
        email: STU1.email,
      }),
    );

    await assertSucceeds(
      setDoc(doc(orgDb, 'config', 'event'), { ...EVENT, updatedAt: serverTimestamp() }),
    );
    await assertSucceeds(
      registrationBatch(dbFor(STU1), STU1.uid, {
        name: 'Aarav Sharma',
        rollNumber: '22CS1042',
        branch: 'Computer Science & Engineering',
        email: STU1.email,
      }),
    );
  });

  it('allows only organizers to flip attendance fields, and only attendance fields', async () => {
    await seedBase();
    await assertSucceeds(
      registrationBatch(dbFor(STU1), STU1.uid, {
        name: 'Aarav Sharma',
        rollNumber: '22CS1042',
        branch: 'Computer Science & Engineering',
        email: STU1.email,
      }),
    );
    const orgDb = dbFor(ORG);

    // Students cannot edit their own pass (or check themselves in).
    await assertFails(updateDoc(doc(dbFor(STU1), 'registrations', STU1.uid), { name: 'Someone Else' }));
    await assertFails(
      updateDoc(doc(dbFor(STU1), 'registrations', STU1.uid), {
        status: 'checkedIn',
        checkedInAt: serverTimestamp(),
        checkedInBy: STU1.email,
      }),
    );
    // Non-organizers cannot check anyone in.
    await assertFails(
      updateDoc(doc(dbFor(STU2), 'registrations', STU1.uid), {
        status: 'checkedIn',
        checkedInAt: serverTimestamp(),
        checkedInBy: STU2.email,
      }),
    );
    // Organizers cannot rewrite identity fields.
    await assertFails(updateDoc(doc(orgDb, 'registrations', STU1.uid), { name: 'Renamed' }));
    await assertFails(
      updateDoc(doc(orgDb, 'registrations', STU1.uid), {
        status: 'checkedIn',
        checkedInAt: serverTimestamp(),
        checkedInBy: ORG.email,
        branch: 'Architecture',
      }),
    );
    // checkedInBy must be the acting organizer's email, timestamp must be server time.
    await assertFails(
      updateDoc(doc(orgDb, 'registrations', STU1.uid), {
        status: 'checkedIn',
        checkedInAt: serverTimestamp(),
        checkedInBy: CO.email,
      }),
    );
    await assertFails(
      updateDoc(doc(orgDb, 'registrations', STU1.uid), {
        status: 'checkedIn',
        checkedInAt: Timestamp.now(),
        checkedInBy: ORG.email,
      }),
    );

    // Valid check-in.
    await assertSucceeds(
      updateDoc(doc(orgDb, 'registrations', STU1.uid), {
        status: 'checkedIn',
        checkedInAt: serverTimestamp(),
        checkedInBy: ORG.email,
      }),
    );
    const checked = await assertSucceeds(getDoc(doc(dbFor(STU1), 'registrations', STU1.uid)));
    expect(checked.data()?.status).toBe('checkedIn');
    expect(checked.data()?.checkedInBy).toBe(ORG.email);
    expect(checked.data()?.checkedInAt).toBeTruthy();

    // Add a co-organizer and let them undo the check-in.
    await assertSucceeds(
      updateDoc(doc(orgDb, 'config', 'organizers'), {
        emails: [ORG.email, CO.email],
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(doc(dbFor(CO), 'registrations', STU1.uid), {
        status: 'registered',
        checkedInAt: null,
        checkedInBy: null,
      }),
    );
    const undone = await assertSucceeds(getDoc(doc(dbFor(STU1), 'registrations', STU1.uid)));
    expect(undone.data()?.status).toBe('registered');
    expect(undone.data()?.checkedInAt).toBeNull();
    expect(undone.data()?.checkedInBy).toBeNull();

    // Partial / inconsistent updates are rejected.
    await assertFails(
      updateDoc(doc(orgDb, 'registrations', STU1.uid), {
        status: 'checkedIn',
        checkedInAt: null,
        checkedInBy: null,
      }),
    );
    await assertFails(
      updateDoc(doc(orgDb, 'registrations', STU1.uid), {
        status: 'registered',
        checkedInAt: serverTimestamp(),
        checkedInBy: ORG.email,
      }),
    );

    // Nobody can delete registrations.
    await assertFails(deleteDoc(doc(orgDb, 'registrations', STU1.uid)));
    await assertFails(deleteDoc(doc(dbFor(STU1), 'registrations', STU1.uid)));
  });

  it('keeps roll numbers readable by signed-in users, listable by organizers, and immutable', async () => {
    await seedBase();
    await assertSucceeds(
      registrationBatch(dbFor(STU1), STU1.uid, {
        name: 'Aarav Sharma',
        rollNumber: '22CS1042',
        branch: 'Computer Science & Engineering',
        email: STU1.email,
      }),
    );

    await assertSucceeds(getDoc(doc(dbFor(STU2), 'rollNumbers', '22CS1042')));
    await assertFails(getDoc(doc(dbFor(), 'rollNumbers', '22CS1042')));
    await assertFails(getDocs(collection(dbFor(STU2), 'rollNumbers')));
    const list = await assertSucceeds(getDocs(collection(dbFor(ORG), 'rollNumbers')));
    expect(list.size).toBe(1);

    await assertFails(updateDoc(doc(dbFor(ORG), 'rollNumbers', '22CS1042'), { uid: STU2.uid }));
    await assertFails(deleteDoc(doc(dbFor(ORG), 'rollNumbers', '22CS1042')));
    // Even the owner cannot move their roll number index to another key.
    await assertFails(
      setDoc(doc(dbFor(STU1), 'rollNumbers', '22CS9999'), {
        uid: STU1.uid,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('denies access to any other collection', async () => {
    const orgDb = dbFor(ORG);
    await assertFails(setDoc(doc(orgDb, 'scratch', 'note'), { hello: 'world' }));
    await assertFails(getDoc(doc(orgDb, 'scratch', 'note')));
    await assertFails(getDoc(doc(dbFor(), 'admins', ORG.uid)));
  });
});
