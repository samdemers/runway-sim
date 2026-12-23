import type { IsoDate } from "../types.js";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

export function parseIsoDate(value: IsoDate): Ymd {
  const match = ISO_DATE.exec(value);
  if (!match) {
    throw new Error(`Invalid ISO date: ${value}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error(`Invalid ISO date: ${value}`);
  }
  return { year, month, day };
}

export function formatIsoDate(year: number, month: number, day: number): IsoDate {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isIsoDate(value: string): boolean {
  try {
    parseIsoDate(value);
    return true;
  } catch {
    return false;
  }
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampDay(year: number, month: number, day: number): number {
  return Math.min(Math.max(1, day), daysInMonth(year, month));
}

export function compareIso(a: IsoDate, b: IsoDate): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function minIso(a: IsoDate, b: IsoDate): IsoDate {
  return a <= b ? a : b;
}

export function maxIso(a: IsoDate, b: IsoDate): IsoDate {
  return a >= b ? a : b;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const { year, month, day } = parseIsoDate(date);
  const utc = Date.UTC(year, month - 1, day + days);
  const next = new Date(utc);
  return formatIsoDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

export function addMonths(date: IsoDate, months: number): IsoDate {
  const { year, month, day } = parseIsoDate(date);
  const total = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return formatIsoDate(nextYear, nextMonth, clampDay(nextYear, nextMonth, day));
}

export function endOfMonth(date: IsoDate): IsoDate {
  const { year, month } = parseIsoDate(date);
  return formatIsoDate(year, month, daysInMonth(year, month));
}

export function monthKey(date: IsoDate): string {
  return date.slice(0, 7);
}

export function dateOnDay(year: number, month: number, day: number): IsoDate {
  return formatIsoDate(year, month, clampDay(year, month, day));
}

export function* eachDay(start: IsoDate, end: IsoDate): Generator<IsoDate> {
  let cursor = start;
  while (compareIso(cursor, end) <= 0) {
    yield cursor;
    cursor = addDays(cursor, 1);
  }
}

export function horizonEndDate(start: IsoDate, months: number): IsoDate {
  if (!Number.isInteger(months) || months < 1) {
    throw new Error(`Horizon months must be a positive integer, got ${months}`);
  }
  return addDays(addMonths(start, months), -1);
}

export function monthsBetweenInclusive(start: IsoDate, end: IsoDate): string[] {
  const keys: string[] = [];
  let cursor = formatIsoDate(parseIsoDate(start).year, parseIsoDate(start).month, 1);
  const last = formatIsoDate(parseIsoDate(end).year, parseIsoDate(end).month, 1);
  while (compareIso(cursor, last) <= 0) {
    keys.push(monthKey(cursor));
    cursor = addMonths(cursor, 1);
  }
  return keys;
}

export function inclusiveDayCount(start: IsoDate, end: IsoDate): number {
  const a = parseIsoDate(start);
  const b = parseIsoDate(end);
  const ms = Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day);
  return Math.round(ms / 86_400_000) + 1;
}
