import QRCode from 'qrcode';
import type { Registration } from '../types';
import { normalizeRoll } from './format';

const cache = new Map<string, string>();

export const QR_COLOR_OPTIONS = [
  { name: 'Ink', value: '#131311' },
  { name: 'Orange', value: '#c2410c' },
  { name: 'Green', value: '#166534' },
  { name: 'Violet', value: '#5b21b6' },
  { name: 'Blue', value: '#1d4ed8' },
] as const;

export const DEFAULT_QR_COLOR = QR_COLOR_OPTIONS[0].value;

export function isQrColor(value: string | null | undefined): value is string {
  return !!value && QR_COLOR_OPTIONS.some((option) => option.value === value);
}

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

export async function qrDataUrl(
  text: string,
  width = 480,
  dark: string = DEFAULT_QR_COLOR,
): Promise<string> {
  const color = isQrColor(dark) ? dark : DEFAULT_QR_COLOR;
  const key = `${width}:${color}:${text}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const url = await QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width,
    color: {
      dark: color,
      light: '#ffffff',
    },
  });
  cache.set(key, url);
  return url;
}
