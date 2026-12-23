import {
  MAX_BOM_LINES,
  normalizeUnit,
  type BomIngredient,
  type MaterialCategory,
} from '../types';
import { splitDelimitedCsvRows } from './rawMaterialCsv';

/**
 * Reads one product from a CSV saved from the "Product BOM Template" sheet:
 *
 *   Finished Good SKU: | ML221101 |      |  | Finished Good Name: | ...
 *   Batch Size:        | 450      | btls |  | Total Batch Cost:   | ...
 *   Component SKU | Component Name | (RM/PM) | Ratio (%) | Batch Qty | UOM | Unit Cost | Total Cost
 *
 * Ratio and the cost columns are not imported: the MES takes costs from the raw material lots.
 */
export interface ParsedFormulaCsv {
  fileName: string;
  sku: string;
  productName: string;
  batchSize: number;
  /** Kept as written (e.g. "btls"): it must match the ApexWMS SKU unit. */
  outputUnit: string;
  ingredients: BomIngredient[];
  /** Must be fixed before saving. */
  problems: string[];
  /** Worth checking, but can be saved. */
  warnings: string[];
}

export const FORMULA_CSV_TEMPLATE = [
  'Product BOM Template,,,,,,,',
  ',,,,,,,',
  'Finished Good SKU:,ML000000,,,Finished Good Name:,Example Sauce 2.0Ltr,,',
  'Batch Size:,450,btls,,Total Batch Cost:,,,',
  ',,,,,,,',
  'Component SKU,Component Name,,Ratio (%),Batch Qty,UOM,Unit Cost,Total Cost',
  'LOIGCX,White Sugar,RM,,361.6,kg,,',
  'ROW,R/O Water,RM,,250,kg,,',
  'BTLPE2L,2.0Ltr Bottle,PM,,450,pcs,,',
].join('\r\n');

const labelKey = (raw: string | undefined) => (raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** "1,120.96" -> 1120.96. Returns null when it isn't clearly a number (e.g. "0,05"). */
function parseQuantity(raw: string): number | null {
  const text = raw.trim();
  const plain = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text) ? text.replace(/,/g, '') : text;
  return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
}

/** The first filled cell to the right of a label, stopping at the next label ("...:"). */
function valueAfterLabel(table: string[][], label: string): { value: string; next: string } {
  for (const row of table) {
    const at = row.findIndex((cell) => labelKey(cell) === label);
    if (at === -1) continue;
    for (let i = at + 1; i < row.length && !row[i].endsWith(':'); i++) {
      if (row[i]) {
        const next = row[i + 1] ?? '';
        return { value: row[i], next: next.endsWith(':') ? '' : next };
      }
    }
    break;
  }
  return { value: '', next: '' };
}

function parseMaterialType(raw: string): MaterialCategory | null {
  const type = raw.trim().toUpperCase();
  if (type === 'RM') return 'Ingredient';
  if (type === 'PM') return 'Packaging';
  return null;
}

export function parseFormulaCsv(text: string, fileName: string): ParsedFormulaCsv {
  const problems: string[] = [];
  const warnings: string[] = [];
  const table = splitDelimitedCsvRows(text, true);

  const sku = valueAfterLabel(table, 'finishedgoodsku').value;
  const productName = valueAfterLabel(table, 'finishedgoodname').value;
  const batch = valueAfterLabel(table, 'batchsize');
  const batchSize = parseQuantity(batch.value) ?? 0;

  if (!sku) problems.push('"Finished Good SKU:" is missing.');
  else if (sku.length > 40) problems.push('The Finished Good SKU is longer than 40 characters.');
  if (!productName) problems.push('"Finished Good Name:" is missing.');
  if (!(batchSize > 0)) problems.push('"Batch Size:" must be a number above 0.');
  if (!batch.next) problems.push('The batch size unit (e.g. btls) is missing.');
  if (table.filter((row) => row.some((c) => labelKey(c) === 'finishedgoodsku')).length > 1) {
    problems.push('This file has more than one product. Save each BOM sheet as its own CSV.');
  }

  const ingredients: BomIngredient[] = [];
  const headerAt = table.findIndex((row) => row.some((c) => labelKey(c) === 'componentsku'));
  const header = headerAt === -1 ? [] : table[headerAt].map(labelKey);
  const codeCol = header.indexOf('componentsku');
  const nameCol = header.indexOf('componentname');
  const qtyCol = header.indexOf('batchqty');
  const unitCol = header.indexOf('uom');
  // The RM/PM column has no heading in the template: it is the one after Component Name.
  const typeCol = header.includes('type') ? header.indexOf('type') : nameCol + 1;

  if (codeCol === -1 || nameCol === -1 || qtyCol === -1 || unitCol === -1) {
    problems.push(
      'The headings Component SKU, Component Name, Batch Qty and UOM were not found. Use the Product BOM Template sheet.'
    );
  } else {
    const firstRowOfCode = new Map<string, number>();
    for (let i = headerAt + 1; i < table.length; i++) {
      const cell = (col: number) => table[i][col] ?? '';
      const code = cell(codeCol);
      const name = cell(nameCol);
      const qtyText = cell(qtyCol);
      if (!code && !name && !qtyText) continue;

      const rowNo = i + 1;
      const label = `Row ${rowNo}${code || name ? ` (${code || name})` : ''}`;
      const quantity = parseQuantity(qtyText);
      const unit = normalizeUnit(cell(unitCol));
      const category = parseMaterialType(cell(typeCol));

      if (!code) problems.push(`${label}: no Component SKU.`);
      if (!name) problems.push(`${label}: no Component Name.`);
      if (quantity === null || quantity <= 0) {
        problems.push(`${label}: Batch Qty "${qtyText}" must be a number above 0.`);
      }
      if (!unit) problems.push(`${label}: no UOM.`);
      if (code && !category) {
        warnings.push(`${label}: not marked RM or PM, so it is imported as an ingredient.`);
      }
      if (code) {
        const earlier = firstRowOfCode.get(code.toLowerCase());
        if (earlier) warnings.push(`${label}: the same Component SKU is also on row ${earlier}.`);
        else firstRowOfCode.set(code.toLowerCase(), rowNo);
      }

      ingredients.push({
        materialCode: code,
        materialName: name,
        anonymizedCode: `COMP-${String(ingredients.length + 1).padStart(2, '0')}`,
        category: category ?? 'Ingredient',
        quantityPerBatch: quantity ?? 0,
        unit,
        tolerancePct: 1.5,
      });
    }
    if (ingredients.length === 0) problems.push('No BOM lines were found under the headings.');
    if (ingredients.length > MAX_BOM_LINES) {
      problems.push(`${ingredients.length} BOM lines; the most allowed is ${MAX_BOM_LINES}.`);
    }
  }

  return {
    fileName,
    sku,
    productName,
    batchSize,
    outputUnit: batch.next,
    ingredients,
    problems,
    warnings,
  };
}

/** The text of a CSV file, or null for an Excel workbook. */
export async function readCsvText(file: File): Promise<string | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Excel workbooks are ZIP files, which start with "PK".
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Excel's plain "CSV" isn't UTF-8, so "Crème" needs this.
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export async function readFormulaCsvFile(file: File): Promise<ParsedFormulaCsv> {
  const text = await readCsvText(file);
  if (text === null) {
    return {
      ...parseFormulaCsv('', file.name),
      problems: ['This is an Excel workbook. Open the BOM sheet and save it as CSV first.'],
    };
  }
  return parseFormulaCsv(text, file.name);
}
