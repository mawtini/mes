import type { MaterialCategory, MaterialInput } from '../types';
import { readCsvText } from './formulaCsv';
import { splitDelimitedCsvRows } from './rawMaterialCsv';

/** Reads the RAWMATERIAL sheet saved as CSV: CATEGORY (RM/PM), TYPE, SKU CODE, DESCRIPTION. */
export interface ParsedMaterialCsv {
  items: MaterialInput[];
  /** Rows that are left out, and why. */
  skipped: string[];
  /** Set when the whole file can't be used. */
  fileError: string;
}

export const MATERIAL_CSV_TEMPLATE = [
  'CATEGORY,TYPE,SKU CODE,DESCRIPTION',
  'RM,Sugar,LOIGCX,White Sugar',
  'PM,Bottle,BTLPE2L,2.0Ltr Bottle',
].join('\r\n');

const headerKey = (raw: string | undefined) => (raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function parseMaterialCsv(text: string): ParsedMaterialCsv {
  const fail = (fileError: string): ParsedMaterialCsv => ({ items: [], skipped: [], fileError });
  const table = splitDelimitedCsvRows(text, true);
  const headerAt = table.findIndex((row) => row.some((c) => headerKey(c) === 'skucode'));
  if (headerAt === -1) {
    return fail('The headings CATEGORY, TYPE, SKU CODE and DESCRIPTION were not found.');
  }
  const header = table[headerAt].map(headerKey);
  const categoryCol = header.indexOf('category');
  const typeCol = header.indexOf('type');
  const codeCol = header.indexOf('skucode');
  const nameCol = header.indexOf('description');
  if (categoryCol === -1 || nameCol === -1) {
    return fail('The CATEGORY or DESCRIPTION heading is missing.');
  }

  const items: MaterialInput[] = [];
  const skipped: string[] = [];
  const rowOfCode = new Map<string, number>();
  for (let i = headerAt + 1; i < table.length; i++) {
    const cell = (col: number) => (col === -1 ? '' : (table[i][col] ?? '').trim());
    const code = cell(codeCol);
    const name = cell(nameCol);
    if (!code && !name) continue;
    const rowNo = i + 1;
    const label = `Row ${rowNo} (${code || name})`;
    const type = cell(categoryCol).toUpperCase();
    const category: MaterialCategory | null =
      type === 'RM' ? 'Ingredient' : type === 'PM' ? 'Packaging' : null;
    if (!code) skipped.push(`${label}: no SKU CODE.`);
    else if (!name) skipped.push(`${label}: no DESCRIPTION.`);
    else if (code.length > 40) skipped.push(`${label}: the SKU CODE is longer than 40 characters.`);
    else if (!category) skipped.push(`${label}: CATEGORY must be RM or PM.`);
    else if (rowOfCode.has(code.toLowerCase())) {
      skipped.push(`${label}: same SKU CODE as row ${rowOfCode.get(code.toLowerCase())}.`);
    } else {
      rowOfCode.set(code.toLowerCase(), rowNo);
      items.push({ code, name, category, materialType: cell(typeCol), packSizes: [] });
    }
  }
  if (items.length === 0 && skipped.length === 0) return fail('There are no materials in this file.');
  return { items, skipped, fileError: '' };
}

export async function readMaterialCsvFile(file: File): Promise<ParsedMaterialCsv> {
  const text = await readCsvText(file);
  if (text === null) {
    return {
      items: [],
      skipped: [],
      fileError: 'This is an Excel workbook. Open the RAWMATERIAL sheet and save it as CSV first.',
    };
  }
  return parseMaterialCsv(text);
}
