import { describe, expect, it } from 'vitest';
import { parsePassPayload, passPayload, qrDataUrl } from '../../src/lib/qr';
import type { Registration } from '../../src/types';

const registration = (overrides: Partial<Registration> = {}): Registration => ({
  uid: 'abc123XYZ',
  name: 'Aarav Sharma',
  rollNumber: '22CS1042',
  branch: 'Computer Science & Engineering',
  email: 'aarav@campus.edu',
  photoURL: null,
  status: 'registered',
  passId: 'HZ26-ABC-XYZ',
  createdAt: null,
  checkedInAt: null,
  checkedInBy: null,
  ...overrides,
});

describe('pass QR payloads', () => {
  it('encodes roll number and pass ID', () => {
    expect(passPayload(registration())).toBe('HZ26:22CS1042:HZ26-ABC-XYZ');
  });

  it('parses colon payloads, case-insensitively and with whitespace', () => {
    expect(parsePassPayload('HZ26:22CS1042:HZ26-ABC-XYZ')).toEqual({
      roll: '22CS1042',
      passId: 'HZ26-ABC-XYZ',
    });
    expect(parsePassPayload('  hz26 : 22cs1042 : hz26-abc-xyz ')).toEqual({
      roll: '22CS1042',
      passId: 'HZ26-ABC-XYZ',
    });
    expect(parsePassPayload('HZ26:22CS1042')).toEqual({ roll: '22CS1042', passId: undefined });
  });

  it('parses pipe payloads and the long event prefix', () => {
    expect(parsePassPayload('HZ26|22IT2045|HZ26-DEF-456')).toEqual({
      roll: '22IT2045',
      passId: 'HZ26-DEF-456',
    });
    expect(parsePassPayload('HORIZON26:22CS1042:HZ26-ABC-XYZ')).toEqual({
      roll: '22CS1042',
      passId: 'HZ26-ABC-XYZ',
    });
  });

  it('accepts a bare pass ID', () => {
    expect(parsePassPayload('hz26-abc-xyz')).toEqual({ passId: 'HZ26-ABC-XYZ' });
    expect(parsePassPayload('HZ26-ABC-999')).toEqual({ passId: 'HZ26-ABC-999' });
  });

  it('treats a bare roll number as a roll lookup', () => {
    expect(parsePassPayload('22cs1042')).toEqual({ roll: '22CS1042' });
    expect(parsePassPayload(' 22-CS_1042 ')).toEqual({ roll: '22-CS_1042' });
  });

  it('returns an empty lookup for blank input', () => {
    expect(parsePassPayload('')).toEqual({});
    expect(parsePassPayload('   ')).toEqual({});
  });
});

describe('QR image generation', () => {
  it('renders a PNG data URL', async () => {
    const url = await qrDataUrl('HZ26:22CS1042:HZ26-ABC-XYZ', 240);
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    expect(url.length).toBeGreaterThan(500);
  });

  it('returns the same cached image for identical input', async () => {
    const a = await qrDataUrl('HZ26:22CS1042:HZ26-ABC-XYZ', 240);
    const b = await qrDataUrl('HZ26:22CS1042:HZ26-ABC-XYZ', 240);
    expect(a).toBe(b);
  });
});
