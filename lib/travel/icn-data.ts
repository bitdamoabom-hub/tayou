// Verified 2026 Incheon Airport & Korea Travel reference data (offline-first, zero-API-cost fallback).
// All user-facing localized copy lives in lib/i18n/dict/travel.ts (keeps scripts/check-i18n.mjs strict-clean).
import type { TerminalId } from './geo-zone.ts';

export const TRAVEL_DATA_VERIFIED_AT = '2026-12';

export type CurrencyCode = 'USD' | 'JPY' | 'TWD' | 'CNY' | 'EUR';
export const CURRENCIES: readonly CurrencyCode[] = ['USD', 'JPY', 'TWD', 'CNY', 'EUR'];

// Fallback reference rates (KRW per 1 foreign unit; JPY per 100 yen handled via unit=100).
export const FX_FALLBACK: Record<CurrencyCode, { symbol: string; krwPerUnit: number; unit: number; label: string }> = {
  USD: { symbol: '$', krwPerUnit: 1380, unit: 1, label: 'USD' },
  JPY: { symbol: '¥', krwPerUnit: 920, unit: 100, label: 'JPY' },
  TWD: { symbol: 'NT$', krwPerUnit: 43, unit: 1, label: 'TWD' },
  CNY: { symbol: '¥', krwPerUnit: 190, unit: 1, label: 'CNY' },
  EUR: { symbol: '€', krwPerUnit: 1490, unit: 1, label: 'EUR' },
};

export function formatKrw(krw: number): string {
  if (!Number.isFinite(krw) || krw < 0) return '₩0';
  return `₩${Math.round(Math.min(krw, 999_999_999_999)).toLocaleString('en-US')}`;
}

export function convertFromKrw(krw: number, currency: CurrencyCode, rates = FX_FALLBACK): string {
  const r = rates[currency];
  if (!Number.isFinite(krw) || krw < 0) return `${r.symbol}0`;
  const safe = Math.min(krw, 999_999_999_999);
  const val = (safe / r.krwPerUnit) * r.unit;
  if (currency === 'JPY' || currency === 'TWD') return `${r.symbol}${Math.round(val).toLocaleString('en-US')}`;
  return `${r.symbol}${val >= 100 ? Math.round(val).toLocaleString('en-US') : val.toFixed(1)}`;
}

export function fxRateLabel(currency: CurrencyCode, rates = FX_FALLBACK): string {
  const r = rates[currency];
  return `₩${r.krwPerUnit.toLocaleString('en-US')} = ${r.symbol}${r.unit}`;
}

export type AirlineInfo = {
  code: string;
  name: string;
  terminal: TerminalId;
  concourse?: boolean;
  note2026?: boolean; // Highlight 2026 relocation (Asiana OZ -> T2)
};

// 2026 terminal allocation: Asiana (OZ), Jin Air (LJ), Air Busan (BX), Air Seoul (RS), Korean Air (KE), SkyTeam -> T2.
export const AIRLINES_2026: readonly AirlineInfo[] = [
  { code: 'KE', name: 'Korean Air', terminal: 'T2' },
  { code: 'OZ', name: 'Asiana Airlines', terminal: 'T2', note2026: true },
  { code: 'LJ', name: 'Jin Air', terminal: 'T2' },
  { code: 'BX', name: 'Air Busan', terminal: 'T2' },
  { code: 'RS', name: 'Air Seoul', terminal: 'T2' },
  { code: 'DL', name: 'Delta Air Lines', terminal: 'T2' },
  { code: 'AF', name: 'Air France', terminal: 'T2' },
  { code: 'KL', name: 'KLM', terminal: 'T2' },
  { code: 'CI', name: 'China Airlines', terminal: 'T2' },
  { code: 'MF', name: 'XiamenAir', terminal: 'T2' },
  { code: 'GA', name: 'Garuda Indonesia', terminal: 'T2' },
  { code: '7C', name: 'Jeju Air', terminal: 'T1' },
  { code: 'TW', name: "T'way Air", terminal: 'T1' },
  { code: 'ZE', name: 'Eastar Jet', terminal: 'T1' },
  { code: 'YP', name: 'Air Premia', terminal: 'T1' },
  { code: 'RF', name: 'Aero K', terminal: 'T1' },
  { code: 'UA', name: 'United Airlines', terminal: 'T1', concourse: true },
  { code: 'AC', name: 'Air Canada', terminal: 'T1', concourse: true },
  { code: 'LH', name: 'Lufthansa', terminal: 'T1', concourse: true },
  { code: 'SQ', name: 'Singapore Airlines', terminal: 'T1', concourse: true },
  { code: 'CX', name: 'Cathay Pacific', terminal: 'T1', concourse: true },
  { code: 'BR', name: 'EVA Air', terminal: 'T1', concourse: true },
  { code: 'JL', name: 'Japan Airlines', terminal: 'T1', concourse: true },
  { code: 'NH', name: 'ANA', terminal: 'T1', concourse: true },
  { code: 'MM', name: 'Peach Aviation', terminal: 'T1', concourse: true },
  { code: 'TR', name: 'Scoot', terminal: 'T1', concourse: true },
  { code: 'AK', name: 'AirAsia', terminal: 'T1', concourse: true },
  { code: 'EK', name: 'Emirates', terminal: 'T1', concourse: true },
  { code: 'QR', name: 'Qatar Airways', terminal: 'T1', concourse: true },
];

export function matchAirline(query: string): AirlineInfo | null {
  const q = query.trim().toUpperCase();
  if (!q) return null;
  // Strictly match 2-char IATA code alone or followed by flight number (e.g. "OZ", "OZ201", "7C 1102").
  const codeMatch = q.match(/^([A-Z0-9]{2})(?:\s*\d{1,4})?$/);
  if (codeMatch) {
    const exact = AIRLINES_2026.find(a => a.code === codeMatch[1]);
    if (exact) return exact;
  }
  const low = query.trim().toLowerCase();
  // Avoid false positives on 1-2 char fragments or generic "air" / "airline" alone.
  if (low.length < 3 || low === 'air' || low === 'airline' || low === 'airlines') return null;
  return AIRLINES_2026.find(a => a.name.toLowerCase().startsWith(low))
    ?? AIRLINES_2026.find(a => a.name.toLowerCase().includes(low))
    ?? null;
}

export type AirportRouteKey = 'express' | 'allstop' | 'bus' | 'taxi';

export type StaticRouteSpec = {
  key: AirportRouteKey;
  durationMin: Record<TerminalId, number>;
  fareKrw: Record<TerminalId, number>;
  fareMaxKrw?: number;
  gate: Record<TerminalId, string>;
  colorVar: string;
  firstBus: Record<TerminalId, string>;
  lastBus: Record<TerminalId, string>;
  headwayMin: number;
};

export const DAY_ROUTES: Record<AirportRouteKey, StaticRouteSpec> = {
  express: {
    key: 'express',
    durationMin: { T1: 43, T2: 51 },
    fareKrw: { T1: 13000, T2: 13000 },
    gate: { T1: 'B1 Orange Gate', T2: 'B1 Orange Gate' },
    colorVar: '#ff7a2f',
    firstBus: { T1: '05:23', T2: '05:15' },
    lastBus: { T1: '22:48', T2: '22:40' },
    headwayMin: 40,
  },
  allstop: {
    key: 'allstop',
    durationMin: { T1: 59, T2: 66 },
    fareKrw: { T1: 4750, T2: 5350 },
    gate: { T1: 'B1 Blue Gate', T2: 'B1 Blue Gate' },
    colorVar: '#2f7cf6',
    firstBus: { T1: '05:24', T2: '05:18' },
    lastBus: { T1: '23:56', T2: '23:50' },
    headwayMin: 10,
  },
  bus: {
    key: 'bus',
    durationMin: { T1: 70, T2: 80 },
    fareKrw: { T1: 17000, T2: 17000 },
    gate: { T1: '1F Gate 5B', T2: 'B1 Gate 29' },
    colorVar: '#22b567',
    firstBus: { T1: '05:55', T2: '05:35' },
    lastBus: { T1: '22:55', T2: '22:35' },
    headwayMin: 20,
  },
  taxi: {
    key: 'taxi',
    durationMin: { T1: 60, T2: 68 },
    fareKrw: { T1: 72000, T2: 75000 },
    fareMaxKrw: 85000,
    gate: { T1: '1F Gate 5C / 6C', T2: '1F Gate 7C' },
    colorVar: '#d99018',
    firstBus: { T1: '00:00', T2: '00:00' },
    lastBus: { T1: '23:59', T2: '23:59' },
    headwayMin: 1,
  },
};

// Verified 2026 N6701 Night Bus departures (sole direct night limousine serving Seoul Station; N6001 closed, N6002 skips Seoul Stn).
export const N6701_TIMES: Record<TerminalId, readonly string[]> = {
  T2: ['23:30', '01:35', '03:15', '04:20'],
  T1: ['23:50', '01:55', '03:35', '04:40'],
};

export const N6701_SPEC = {
  routeNo: 'N6701',
  fareKrw: 18000,
  durationMin: { T1: 65, T2: 75 } as Record<TerminalId, number>,
  gate: { T1: '1F Gate 3B / 4A', T2: 'B1 Gate 18' } as Record<TerminalId, string>,
};

export const BUS_6702_SPEC = {
  routeNo: '6702',
  fareKrw: 18000,
  durationMin: { T1: 70, T2: 85 } as Record<TerminalId, number>,
  gate: { T1: '1F Gate 3B / 4A', T2: 'B1 Gate 20' } as Record<TerminalId, string>,
  firstBus: { T1: '06:05', T2: '05:45' } as Record<TerminalId, string>,
  lastBus: { T1: '23:05', T2: '22:45' } as Record<TerminalId, string>,
};

export type AirportEssential = {
  id: 'sim' | 'atm' | 'card' | 'bag' | 'store' | 'help';
  icon: string;
  open24h: boolean;
  location: Record<TerminalId, string>;
  hours: string;
  warn?: boolean;
};

export const AIRPORT_ESSENTIALS: readonly AirportEssential[] = [
  {
    id: 'sim',
    icon: '📶',
    open24h: true,
    location: { T1: '1F West F Gate 10–11 (24h)', T2: '1F Gate 4 & 7 (24h)' },
    hours: '24h (Roaming Center)',
  },
  {
    id: 'atm',
    icon: '💵',
    open24h: true,
    location: { T1: '1F Gate 6 & 11 (24h Woori)', T2: '1F Gate 7 (24h Woori)' },
    hours: '24h',
  },
  {
    id: 'card',
    icon: '💳',
    open24h: true,
    location: { T1: 'B1 AREX Station (Foreign Card ₩15k) · CU/GS25', T2: 'B1 AREX Station (Foreign Card ₩15k) · CU/GS25' },
    hours: '05:00–24:00 (AREX) · 24h (CU/GS25)',
    warn: true,
  },
  {
    id: 'bag',
    icon: '🧳',
    open24h: false,
    location: { T1: '1F/3F Hanjin · Zimcarry', T2: '3F Gate 1 (24h Hanjin) · B1' },
    hours: '07:00–21:00 (Same-day cutoff)',
  },
  {
    id: 'store',
    icon: '🏪',
    open24h: true,
    location: { T1: '1F Gate 2 & 13 (24h CU/GS25)', T2: 'B1 & 1F (24h CU/GS25)' },
    hours: '24h',
  },
  {
    id: 'help',
    icon: '🆘',
    open24h: true,
    location: { T1: '1F Hall B/E · Call 1330', T2: '1F Gate 3 · Call 1330' },
    hours: '24h (Phone/Chat)',
  },
];

// Official free links (prevent phishing sites charging 5-10x)
export const OFFICIAL_LINKS = {
  eArrival: 'https://www.e-arrivalcard.go.kr',
  kEta: 'https://www.k-eta.go.kr',
  qCode: 'https://qcode.kdca.go.kr',
  tel1330: 'tel:1330',
  tel112: 'tel:112',
  tel119: 'tel:119',
};
