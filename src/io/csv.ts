import type { Account, CashItem, CashItemKind, ConfidenceTier, RecurrenceRule } from "../types.js";
import { isIsoDate } from "../engine/dates.js";
import { toMinor } from "../engine/money.js";

export interface CsvParseResult<T> {
  rows: T[];
  errors: string[];
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCsv(text: string): { headers: string[]; records: Record<string, string>[] } {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    throw new Error("CSV is empty");
  }
  const headers = splitCsvLine(lines[0]!).map((header) => header.trim().toLowerCase());
  const records = lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = cells[index] ?? "";
    });
    return record;
  });
  return { headers, records };
}

function requireColumns(headers: string[], required: string[]): string[] {
  return required.filter((column) => !headers.includes(column)).map((column) => `Missing column: ${column}`);
}

/**
 * Bank balance snapshot CSV.
 * Required columns: name, currency, balance, snapshot_date
 * `balance` is a major-unit decimal (e.g. 18000.50).
 */
export function parseBalanceCsv(text: string): CsvParseResult<Omit<Account, "id"> & { id?: string }> {
  const { headers, records } = parseCsv(text);
  const errors = requireColumns(headers, ["name", "currency", "balance", "snapshot_date"]);
  const rows: Array<Omit<Account, "id"> & { id?: string }> = [];
  if (errors.length > 0) {
    return { rows, errors };
  }

  records.forEach((record, index) => {
    const line = index + 2;
    const name = record.name ?? "";
    const currency = (record.currency ?? "").toUpperCase();
    const snapshotDate = record.snapshot_date ?? "";
    const balance = Number(record.balance);
    if (!name) errors.push(`Line ${line}: name is required`);
    if (!/^[A-Z]{3}$/.test(currency)) errors.push(`Line ${line}: currency must be a 3-letter code`);
    if (!isIsoDate(snapshotDate)) errors.push(`Line ${line}: snapshot_date must be YYYY-MM-DD`);
    if (!Number.isFinite(balance)) errors.push(`Line ${line}: balance must be numeric`);
    if (errors.some((error) => error.startsWith(`Line ${line}:`))) {
      return;
    }
    const row: Omit<Account, "id"> & { id?: string } = {
      name,
      currency,
      verifiedBalanceMinor: toMinor(balance, currency),
      snapshotDate,
    };
    if (record.id) row.id = record.id;
    rows.push(row);
  });

  return { rows, errors };
}

/**
 * Cash-item / transaction CSV.
 * Required columns: name, kind, amount_net, currency, start_date
 * Optional: vat_rate, recurrence, end_date, payment_lag_days, confidence, id
 */
export function parseCashItemCsv(
  text: string,
): CsvParseResult<
  Pick<CashItem, "name" | "kind" | "currency" | "amountNetMinor" | "vatRate" | "recurrence" | "startDate" | "confidence"> &
    Partial<CashItem>
> {
  const { headers, records } = parseCsv(text);
  const errors = requireColumns(headers, ["name", "kind", "amount_net", "currency", "start_date"]);
  const rows: Array<
    Pick<CashItem, "name" | "kind" | "currency" | "amountNetMinor" | "vatRate" | "recurrence" | "startDate" | "confidence"> &
      Partial<CashItem>
  > = [];
  if (errors.length > 0) {
    return { rows, errors };
  }

  records.forEach((record, index) => {
    const line = index + 2;
    const name = record.name ?? "";
    const kind = (record.kind ?? "") as CashItemKind;
    const currency = (record.currency ?? "").toUpperCase();
    const startDate = record.start_date ?? "";
    const amount = Number(record.amount_net);
    const vatRate = record.vat_rate === undefined || record.vat_rate === "" ? 0 : Number(record.vat_rate);
    const recurrence = ((record.recurrence || "once") as RecurrenceRule);
    const confidence = ((record.confidence || "confirmed") as ConfidenceTier);
    if (!name) errors.push(`Line ${line}: name is required`);
    if (!["income", "expense", "tax"].includes(kind)) errors.push(`Line ${line}: kind must be income, expense, or tax`);
    if (!/^[A-Z]{3}$/.test(currency)) errors.push(`Line ${line}: currency must be a 3-letter code`);
    if (!isIsoDate(startDate)) errors.push(`Line ${line}: start_date must be YYYY-MM-DD`);
    if (!Number.isFinite(amount) || amount < 0) errors.push(`Line ${line}: amount_net must be a non-negative number`);
    if (!Number.isFinite(vatRate) || vatRate < 0) errors.push(`Line ${line}: vat_rate must be >= 0`);
    if (!["once", "weekly", "monthly", "quarterly", "annual"].includes(recurrence)) {
      errors.push(`Line ${line}: invalid recurrence`);
    }
    if (!["confirmed", "likely", "upside"].includes(confidence)) {
      errors.push(`Line ${line}: invalid confidence`);
    }
    if (record.end_date && !isIsoDate(record.end_date)) {
      errors.push(`Line ${line}: end_date must be YYYY-MM-DD`);
    }
    if (errors.some((error) => error.startsWith(`Line ${line}:`))) {
      return;
    }
    const row: (typeof rows)[number] = {
      name,
      kind,
      currency,
      amountNetMinor: toMinor(amount, currency),
      vatRate,
      recurrence,
      startDate,
      confidence,
      paymentLagDays: record.payment_lag_days ? Number(record.payment_lag_days) : 0,
      endDate: record.end_date ? record.end_date : null,
    };
    if (record.id) row.id = record.id;
    rows.push(row);
  });

  return { rows, errors };
}
