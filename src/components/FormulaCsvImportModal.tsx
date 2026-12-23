import { useState } from 'react';
import { X } from 'lucide-react';
import type { FormulaBOM, RecipeProcessParameter, RoutingStep } from '../types';
import { createFormulaVersion } from '../services/mesService';
import type { ParsedFormulaCsv } from '../utils/formulaCsv';

interface FormulaCsvImportModalProps {
  files: ParsedFormulaCsv[];
  ownerId: string;
  categories: string[];
  defaultCategory: string;
  findLatest: (sku: string) => FormulaBOM | undefined;
  nextVersion: (version: string) => string;
  getParamsForCategory: (category: string) => RecipeProcessParameter[];
  defaultRouting: RoutingStep[];
  onNotify: (msg: string) => void;
  onClose: () => void;
}

/** The details that are not in the BOM template. */
interface Details {
  category: string;
  packSize: string;
  shelfLifeDays: string;
  laborCost: string;
  overheadCost: string;
}

interface ImportRow extends Details {
  parsed: ParsedFormulaCsv;
  /** Highest version already in the MES, if any. */
  previous: FormulaBOM | undefined;
  version: string;
  problems: string[];
  include: boolean;
  saved: boolean;
  saveError: string;
}

export function isValidShelfLife(value: string): boolean {
  const days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= 3650;
}

const isValidCost = (value: string) => value.trim() !== '' && Number(value) >= 0;

function missingDetails(row: ImportRow): string[] {
  const missing: string[] = [];
  if (!row.packSize.trim()) missing.push('pack size');
  if (!isValidShelfLife(row.shelfLifeDays)) missing.push('shelf life (1 to 3650 days)');
  if (!isValidCost(row.laborCost)) missing.push('labor');
  if (!isValidCost(row.overheadCost)) missing.push('overhead');
  return missing;
}

const inputClass = 'w-full border border-slate-200 rounded px-2 py-1 text-xs bg-white';

/** Reviews several BOM CSV files and saves each product as a Draft formula. */
export function FormulaCsvImportModal({
  files,
  ownerId,
  categories,
  defaultCategory,
  findLatest,
  nextVersion,
  getParamsForCategory,
  defaultRouting,
  onNotify,
  onClose,
}: FormulaCsvImportModalProps) {
  const [rows, setRows] = useState<ImportRow[]>(() =>
    files.map((parsed, idx) => {
      const previous = parsed.sku ? findLatest(parsed.sku) : undefined;
      const problems = [...parsed.problems];
      const sameSku = files.find(
        (f, i) => i < idx && f.sku && f.sku.toLowerCase() === parsed.sku.toLowerCase()
      );
      if (sameSku) problems.push(`Same SKU as ${sameSku.fileName}.`);
      return {
        parsed,
        previous,
        version: previous ? nextVersion(previous.version) : 'v1.0',
        problems,
        include: problems.length === 0,
        saved: false,
        saveError: '',
        category: previous?.category || defaultCategory,
        packSize: previous?.packSize ?? '',
        shelfLifeDays: previous ? String(previous.shelfLifeDays) : '',
        laborCost: String(previous?.laborCostPerBatch ?? 0),
        overheadCost: String(previous?.overheadCostPerBatch ?? 0),
      };
    })
  );
  const [shared, setShared] = useState<Details>({
    category: '',
    packSize: '',
    shelfLifeDays: '',
    laborCost: '',
    overheadCost: '',
  });
  const [busy, setBusy] = useState(false);

  const selected = rows.filter((r) => r.include && !r.saved);
  const incomplete = selected.filter((r) => missingDetails(r).length > 0);
  const savedCount = rows.filter((r) => r.saved).length;

  function patchRow(idx: number, patch: Partial<ImportRow>) {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  /** Copies the filled-in shared values to every ticked product. Blank ones are left alone. */
  function applyToSelected() {
    const filled = Object.fromEntries(
      Object.entries(shared).filter(([, value]) => value.trim() !== '')
    ) as Partial<Details>;
    setRows((prev) => prev.map((r) => (r.include && !r.saved ? { ...r, ...filled } : r)));
  }

  async function handleImport() {
    setBusy(true);
    let done = 0;
    let failed = 0;
    // One at a time, so that a failure only affects that product.
    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row.include || row.saved) continue;
      const { parsed, previous } = row;
      const keepParams =
        previous?.processParameters?.length && previous.category === row.category
          ? previous.processParameters
          : getParamsForCategory(row.category);
      try {
        await createFormulaVersion(ownerId, {
          sku: previous?.sku ?? parsed.sku,
          productName: parsed.productName,
          category: row.category,
          packSize: row.packSize,
          shelfLifeDays: Number(row.shelfLifeDays),
          standardBatchSize: parsed.batchSize,
          outputUnit: parsed.outputUnit,
          version: row.version,
          approvalStatus: 'Draft',
          isConfidentialOem: previous?.isConfidentialOem ?? false,
          oemCustomer: previous?.oemCustomer ?? '',
          laborCostPerBatch: Number(row.laborCost),
          overheadCostPerBatch: Number(row.overheadCost),
          ingredients: parsed.ingredients,
          routingSteps: previous?.routingSteps ?? defaultRouting,
          processParameters: keepParams,
        });
        done++;
        patchRow(idx, { saved: true, saveError: '' });
      } catch (error) {
        failed++;
        patchRow(idx, {
          saveError: error instanceof Error ? error.message : 'Unable to save.',
        });
      }
    }
    setBusy(false);
    onNotify(
      `Imported ${done} formula(s) as Draft.${failed ? ` ${failed} failed; see the list.` : ''}`
    );
  }

  function renderDetailInputs(
    value: Details,
    onChange: (patch: Partial<Details>) => void,
    label: string,
    disabled: boolean
  ) {
    const field = (key: keyof Details, name: string, type: 'text' | 'number', width: string) => (
      <td className={`py-1.5 px-1.5 ${width}`}>
        <input
          type={type}
          min={type === 'number' ? 0 : undefined}
          value={value[key]}
          disabled={disabled}
          aria-label={`${label} ${name}`}
          onChange={(e) => onChange({ [key]: e.target.value })}
          className={inputClass}
        />
      </td>
    );
    return (
      <>
        <td className="py-1.5 px-1.5 min-w-[100px]">
          <select
            value={value.category}
            disabled={disabled}
            aria-label={`${label} category`}
            onChange={(e) => onChange({ category: e.target.value })}
            className={inputClass}
          >
            {!value.category && <option value="">No change</option>}
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </td>
        {field('packSize', 'pack size', 'text', 'min-w-[130px]')}
        {field('shelfLifeDays', 'shelf life', 'number', 'min-w-[80px]')}
        {field('laborCost', 'labor', 'number', 'min-w-[80px]')}
        {field('overheadCost', 'overhead', 'number', 'min-w-[80px]')}
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg max-w-6xl w-full max-h-[92vh] flex flex-col p-6 gap-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Import {files.length} Product Formulas from CSV
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Each ticked product is saved as a Draft for approval. Pack size, shelf life, labor and
              overhead are not in the CSV: fill them in once in the top row, then change any product
              that is different.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-auto border border-slate-200 rounded-md min-h-0">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F7F8FA] border-b border-slate-200 text-slate-500 font-medium">
                <th className="py-2 px-2 w-8" />
                <th className="py-2 px-2 min-w-[220px]">Product</th>
                <th className="py-2 px-2">Batch</th>
                <th className="py-2 px-2">Lines</th>
                <th className="py-2 px-2">Version</th>
                <th className="py-2 px-1.5">Category</th>
                <th className="py-2 px-1.5">Pack Size</th>
                <th className="py-2 px-1.5">Shelf Life (d)</th>
                <th className="py-2 px-1.5">Labor ($)</th>
                <th className="py-2 px-1.5">Overhead ($)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="bg-teal-50/60">
                <td colSpan={5} className="py-1.5 px-2 text-right">
                  <button
                    type="button"
                    disabled={busy || selected.length === 0}
                    onClick={applyToSelected}
                    className="px-2.5 py-1 font-semibold text-teal-800 bg-white border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-50"
                  >
                    Apply to all ticked products
                  </button>
                </td>
                {renderDetailInputs(
                  shared,
                  (patch) => setShared((prev) => ({ ...prev, ...patch })),
                  'All products',
                  busy
                )}
              </tr>
              {rows.map((row, idx) => {
                const blocked = row.problems.length > 0;
                const missing = row.include && !row.saved ? missingDetails(row) : [];
                return (
                  <tr key={idx} className={row.saved ? 'bg-emerald-50/60' : undefined}>
                    <td className="py-1.5 px-2 align-top">
                      <input
                        type="checkbox"
                        checked={row.include}
                        disabled={busy || blocked || row.saved}
                        aria-label={`Import ${row.parsed.sku || row.parsed.fileName}`}
                        onChange={(e) => patchRow(idx, { include: e.target.checked })}
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="font-mono font-semibold text-slate-900">
                        {row.parsed.sku || row.parsed.fileName}
                      </div>
                      <div className="text-slate-600">{row.parsed.productName}</div>
                      {row.saved && <div className="font-medium text-emerald-700">Saved as Draft</div>}
                      {row.problems.map((p) => (
                        <div key={p} className="text-red-700">
                          {p}
                        </div>
                      ))}
                      {row.parsed.warnings.map((w) => (
                        <div key={w} className="text-amber-700">
                          Check: {w}
                        </div>
                      ))}
                      {missing.length > 0 && (
                        <div className="text-amber-700">Needs {missing.join(', ')}</div>
                      )}
                      {row.saveError && (
                        <div className="text-red-700">Not saved: {row.saveError}</div>
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                      {row.parsed.batchSize} {row.parsed.outputUnit}
                    </td>
                    <td className="py-1.5 px-2 font-mono">{row.parsed.ingredients.length}</td>
                    <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                      {row.version}
                      {row.previous && (
                        <div className="font-sans text-slate-500">was {row.previous.version}</div>
                      )}
                    </td>
                    {renderDetailInputs(
                      row,
                      (patch) => patchRow(idx, patch),
                      row.parsed.sku || row.parsed.fileName,
                      busy || blocked || row.saved
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {incomplete.length > 0 && (
            <span className="text-xs text-amber-700">
              {incomplete.length} ticked product(s) still need details.
            </span>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600"
          >
            {savedCount > 0 ? 'Close' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={busy || selected.length === 0 || incomplete.length > 0}
            onClick={() => void handleImport()}
            className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md disabled:opacity-50"
          >
            {busy ? 'Saving…' : `Save ${selected.length} as Draft`}
          </button>
        </div>
      </div>
    </div>
  );
}
