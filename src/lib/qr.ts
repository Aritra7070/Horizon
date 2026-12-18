import QRCode from 'qrcode';
import type { Registration } from '../types';
import { normalizeRoll } from './format';

const cache = new Map<string, string>();

export function passPayload(registration: Registration): string {
  return `HZ26:${registration.rollNumber}:${registration.passId}`;
}

export interface ParsedPass {
  roll?: string;
  passId?: string;
}

export function parsePassPayload(raw: string): ParsedPass {
  const value = raw.trim();
  if (!value) return {};

  const separator = value.includes(':') ? ':' : value.includes('|') ? '|' : null;
  if (separator) {
    const parts = value.split(separator).map((part) => part.trim());
    const head = parts[0]?.toUpperCase();
    if (head === 'HZ26' || head === 'HORIZON26') {
      return {
        roll: parts[1] ? normalizeRoll(parts[1]) : undefined,
        passId: parts[2] ? parts[2].toUpperCase() : undefined,
      };
    }
  }

  if (/^HZ26-[A-Z0-9]{3}-[A-Z0-9]{3}$/i.test(value)) {
    return { passId: value.toUpperCase() };
  }

  return { roll: normalizeRoll(value) };
}

export async function qrDataUrl(text: string, width = 480): Promise<string> {
  const key = `${width}:${text}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const url = await QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width,
    color: {
      dark: '#131311',
      light: '#ffffff',
    },
  });
  cache.set(key, url);
  return url;
}
