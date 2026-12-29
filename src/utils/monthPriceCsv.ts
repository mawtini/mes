import type { MaterialPriceRow, PriceImportRow } from '../types';
import { readCsvText } from './formulaCsv';
import { splitDelimitedCsvRows } from './rawMaterialCsv';

export const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export interface ParsedPriceCsv {
  rows: PriceImportRow[];
  /** Rows or cells that are left out, and why. */
  skipped: string[];
  fileError: string;
}

/** Reads the RAWMATERIAL sheet saved as CSV: SKU CODE and the columns Jan to Dec. */
export function parsePriceCsv(text: string, year: number): ParsedPriceCsv {
  const fail = (fileError: string): ParsedPriceCsv => ({ rows: [], skipped: [], fileError });
  const table = splitDelimitedCsvRows(text, true);
  const key = (raw: string | undefined) => (raw ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const headerAt = table.findIndex((row) => row.some((c) => key(c) === 'skucode'));
  if (headerAt === -1) return fail('The heading SKU CODE was not found.');
  const header = table[headerAt].map(key);
  const codeCol = header.indexOf('skucode');
  const monthCols = MONTH_NAMES.map((name) =>
    header.findIndex((h) => h === name.toLowerCase() || (h.length > 3 && isFullMonth(h, name)))
  );
  if (monthCols.every((col) => col === -1)) {
    return fail('The month headings (Jan, Feb, ... Dec) were not found.');
  }

  const rows: PriceImportRow[] = [];
  const skipped: string[] = [];
  const rowOfCode = new Map<string, number>();
  for (let i = headerAt + 1; i < table.length; i++) {
    const code = (table[i][codeCol] ?? '').trim();
    if (!code) continue;
    const first = rowOfCode.get(code.toLowerCase());
    if (first) {
      skipped.push(`Row ${i + 1} (${code}): same SKU CODE as row ${first}.`);
      continue;
    }
    rowOfCode.set(code.toLowerCase(), i + 1);
    const prices: Record<string, number> = {};
    monthCols.forEach((col, m) => {
      const raw = col === -1 ? '' : (table[i][col] ?? '').trim();
      const cleaned = raw.replace(/^(rm|\$)\s*/i, '').replace(/,(?=\d{3}(\D|$))/g, '').trim();
      // Empty, "-" and 0 mean there is no price.
      if (!cleaned || cleaned === '-') return;
      const price = Number(cleaned);
      if (!Number.isFinite(price) || price < 0) {
        skipped.push(`Row ${i + 1} (${code}): ${MONTH_NAMES[m]} "${raw}" is not a price.`);
      } else if (price > 0) {
        prices[`${year}-${String(m + 1).padStart(2, '0')}`] = price;
      }
    });
    if (Object.keys(prices).length > 0) rows.push({ code, prices });
  }
  if (rows.length === 0) return fail('There are no prices in this file.');
  return { rows, skipped, fileError: '' };
}

const FULL_MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
  'october', 'november', 'december',
];
function isFullMonth(heading: string, name: string): boolean {
  return heading === FULL_MONTHS[MONTH_NAMES.indexOf(name)];
}

export async function readPriceCsvFile(file: File, year: number): Promise<ParsedPriceCsv> {
  const text = await readCsvText(file);
  if (text === null) {
    return {
      rows: [],
      skipped: [],
      fileError: 'This is an Excel workbook. Open the RAWMATERIAL sheet and save it as CSV first.',
    };
  }
  return parsePriceCsv(text, year);
}

/** Same layout as the RAWMATERIAL sheet. Opens in Excel and can be imported again. */
export function buildPriceCsv(rows: MaterialPriceRow[]): string {
  const cell = (value: string | number) => {
    let text = String(value);
    // Excel must not run a name that starts like a formula.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = rows.map((r) =>
    [
      r.category === 'Packaging' ? 'PM' : 'RM',
      r.materialType,
      r.code,
      r.name,
      ...r.months.map((m) => m?.price ?? ''),
    ].map(cell)
  );
  return `\uFEFF${[['CATEGORY', 'TYPE', 'SKU CODE', 'DESCRIPTION', ...MONTH_NAMES], ...lines]
    .map((l) => l.join(','))
    .join('\r\n')}`;
}
