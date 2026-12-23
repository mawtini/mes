import { useMemo, useRef, useState } from 'react';
import { Download, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import {
  baseUnitFor,
  normalizeUnit,
  type Material,
  type MaterialCategory,
  type RawMaterialLot,
} from '../types';
import { deleteMaterial, importMaterials, saveMaterial } from '../services/mesService';
import { triggerBrowserDownload } from '../services/wmsConnector';
import {
  MATERIAL_CSV_TEMPLATE,
  readMaterialCsvFile,
  type ParsedMaterialCsv,
} from '../utils/materialCsv';

interface MaterialsViewProps {
  materials: Material[];
  rawMaterials: RawMaterialLot[];
  onNotify: (msg: string) => void;
}

const CATEGORY_LABELS: Record<MaterialCategory, string> = {
  Ingredient: 'Raw Material',
  Packaging: 'Packaging',
};

const inputClass = 'w-full border border-slate-200 rounded px-2.5 py-1.5 text-sm';
const errorBox = 'text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2';

/** Admin only: the list Operations chooses from when receiving, with its pack sizes. */
export function MaterialsView({ materials, rawMaterials, onNotify }: MaterialsViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | MaterialCategory>('All');
  const [editing, setEditing] = useState<Material | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Material | null>(null);
  const [showImport, setShowImport] = useState(false);

  const stockByCode = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const lot of rawMaterials) {
      if (lot.quantityAvailable <= 0) continue;
      const key = lot.materialCode.toLowerCase();
      const units = map.get(key) ?? new Map<string, number>();
      units.set(lot.unit, (units.get(lot.unit) ?? 0) + lot.quantityAvailable);
      map.set(key, units);
    }
    return map;
  }, [rawMaterials]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter(
      (m) =>
        (category === 'All' || m.category === category) &&
        (!q || `${m.code} ${m.name} ${m.materialType}`.toLowerCase().includes(q))
    );
  }, [materials, search, category]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(['All', 'Ingredient', 'Packaging'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                aria-pressed={category === c}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  category === c
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {c === 'All' ? 'All' : CATEGORY_LABELS[c]} (
                {c === 'All' ? materials.length : materials.filter((m) => m.category === c).length})
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, name, type…"
              className="pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-md w-56"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowImport(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:border-teal-600 rounded-md whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-teal-700" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Material
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#F7F8FA] border-b border-slate-200 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4">Material Code</th>
              <th className="py-2.5 px-4">Name</th>
              <th className="py-2.5 px-4">Category</th>
              <th className="py-2.5 px-4">Pack sizes on DO</th>
              <th className="py-2.5 px-4 text-right">In stock</th>
              <th className="py-2.5 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filtered.map((m) => (
              <tr key={m.id} className="hover:bg-slate-50">
                <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900">{m.code}</td>
                <td className="py-2.5 px-4">
                  <div className="text-slate-900">{m.name}</div>
                  {m.materialType && <div className="text-xs text-slate-500">{m.materialType}</div>}
                </td>
                <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                  {CATEGORY_LABELS[m.category]} ({baseUnitFor(m.category)})
                </td>
                <td className="py-2.5 px-4 text-xs text-slate-700">
                  {m.packSizes.length === 0 ? (
                    <span className="text-slate-400">Only {baseUnitFor(m.category)}</span>
                  ) : (
                    m.packSizes.map((p) => (
                      <div key={`${p.unit}-${p.quantity}`} className="whitespace-nowrap">
                        1 {p.unit} = {p.quantity.toLocaleString()} {baseUnitFor(m.category)}
                      </div>
                    ))
                  )}
                </td>
                <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                  {[...(stockByCode.get(m.code.toLowerCase()) ?? [])].map(([unit, qty]) => (
                    <div key={unit}>
                      {Number(qty.toFixed(3)).toLocaleString()} {unit}
                    </div>
                  ))}
                </td>
                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setEditing(m)}
                    aria-label={`Edit ${m.code}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(m)}
                    aria-label={`Delete ${m.code}`}
                    className="ml-4 inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">
                  {materials.length === 0
                    ? 'No materials yet. Add one, or import the RAWMATERIAL sheet as CSV.'
                    : 'No materials match.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <MaterialFormModal
          material={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onNotify={onNotify}
        />
      )}
      {deleting && (
        <DeleteMaterialModal
          material={deleting}
          onClose={() => setDeleting(null)}
          onNotify={onNotify}
        />
      )}
      {showImport && (
        <ImportMaterialsModal
          materials={materials}
          onClose={() => setShowImport(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

function ModalFrame({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface ModalProps {
  onClose: () => void;
  onNotify: (msg: string) => void;
}

function MaterialFormModal({ material, onClose, onNotify }: ModalProps & { material: Material | null }) {
  const [code, setCode] = useState(material?.code ?? '');
  const [name, setName] = useState(material?.name ?? '');
  const [category, setCategory] = useState<MaterialCategory>(material?.category ?? 'Ingredient');
  const [materialType, setMaterialType] = useState(material?.materialType ?? '');
  const [packs, setPacks] = useState(
    (material?.packSizes ?? []).map((p) => ({ unit: p.unit, quantity: String(p.quantity) }))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const base = baseUnitFor(category);

  const patchPack = (idx: number, patch: Partial<{ unit: string; quantity: string }>) =>
    setPacks((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = await saveMaterial(
        {
          code,
          name,
          category,
          materialType,
          packSizes: packs.map((p) => ({
            unit: normalizeUnit(p.unit),
            quantity: Number(p.quantity),
          })),
        },
        material?.id
      );
      onNotify(`${saved.code} saved.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the material.');
      setBusy(false);
    }
  }

  return (
    <ModalFrame title={material ? `Edit ${material.code}` : 'Add Material'} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <span className="block text-xs font-medium text-slate-700 mb-1">Category</span>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
            {(['Ingredient', 'Packaging'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                aria-pressed={category === c}
                className={`px-3 py-1 text-xs font-medium rounded ${
                  category === c ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {CATEGORY_LABELS[c]} (counted in {baseUnitFor(c)})
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="mat-code" className="block text-xs font-medium text-slate-700 mb-1">
              Material Code
            </label>
            <input
              id="mat-code"
              type="text"
              required
              maxLength={40}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </div>
          <div className="col-span-2">
            <label htmlFor="mat-name" className="block text-xs font-medium text-slate-700 mb-1">
              Name
            </label>
            <input
              id="mat-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        <div>
          <label htmlFor="mat-type" className="block text-xs font-medium text-slate-700 mb-1">
            Type <span className="font-normal text-slate-400">(optional, e.g. Sugar, Bottle)</span>
          </label>
          <input
            id="mat-type"
            type="text"
            maxLength={60}
            value={materialType}
            onChange={(e) => setMaterialType(e.target.value)}
            className={inputClass}
          />
        </div>

        <div className="space-y-2 pt-3 border-t border-slate-100">
          <div className="text-xs font-semibold text-slate-800">Pack sizes on the DO</div>
          <p className="text-[11px] text-slate-500">
            How the supplier delivers it. {base} always works, so it doesn&apos;t need a line. Changing
            a size only affects lots received from now on.
          </p>
          {packs.map((p, idx) => (
            <div key={idx} className="flex items-center gap-2 text-sm">
              <span className="text-slate-600">1</span>
              <input
                type="text"
                required
                maxLength={16}
                value={p.unit}
                onChange={(e) => patchPack(idx, { unit: e.target.value })}
                onBlur={(e) => patchPack(idx, { unit: normalizeUnit(e.target.value) })}
                placeholder="BOX"
                aria-label={`Pack ${idx + 1} unit`}
                className="w-28 border border-slate-200 rounded px-2.5 py-1.5 text-sm font-mono"
              />
              <span className="text-slate-600">=</span>
              <input
                type="number"
                step="any"
                min={0}
                required
                value={p.quantity}
                onChange={(e) => patchPack(idx, { quantity: e.target.value })}
                placeholder="9"
                aria-label={`Pack ${idx + 1} quantity`}
                className="w-28 border border-slate-200 rounded px-2.5 py-1.5 text-sm font-mono"
              />
              <span className="text-slate-600">{base}</span>
              <button
                type="button"
                onClick={() => setPacks((prev) => prev.filter((_, i) => i !== idx))}
                aria-label={`Remove pack ${idx + 1}`}
                className="p-1 text-slate-400 hover:text-red-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setPacks((prev) => [...prev, { unit: '', quantity: '' }])}
            className="text-xs font-medium text-teal-700 hover:text-teal-800"
          >
            + Add pack size
          </button>
        </div>

        {error && <div className={errorBox}>{error}</div>}
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 rounded-md"
          >
            {busy ? 'Saving…' : 'Save Material'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

function DeleteMaterialModal({ material, onClose, onNotify }: ModalProps & { material: Material }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleDelete() {
    setBusy(true);
    setError('');
    try {
      await deleteMaterial(material.id);
      onNotify(`${material.code} deleted.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete the material.');
      setBusy(false);
    }
  }

  return (
    <ModalFrame title={`Delete ${material.code}?`} onClose={onClose}>
      <p className="text-sm text-slate-700">
        {material.name} will no longer be in the list when receiving. Old lots and records stay.
      </p>
      {error && <div className={errorBox}>{error}</div>}
      <div className="flex justify-end gap-3">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium text-slate-600"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleDelete()}
          className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-45 rounded-md"
        >
          Delete Material
        </button>
      </div>
    </ModalFrame>
  );
}

function ImportMaterialsModal({ materials, onClose, onNotify }: ModalProps & { materials: Material[] }) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedMaterialCsv | null>(null);
  const [notImported, setNotImported] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const existingCodes = useMemo(() => new Set(materials.map((m) => m.code.toLowerCase())), [materials]);
  const updates = parsed?.items.filter((i) => existingCodes.has(i.code.toLowerCase())).length ?? 0;

  async function handleFile(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    setError('');
    setNotImported([]);
    setFileName(file.name);
    setParsed(await readMaterialCsvFile(file));
  }

  async function handleImport() {
    if (!parsed) return;
    setBusy(true);
    setError('');
    try {
      const res = await importMaterials(parsed.items);
      onNotify(`Materials imported: ${res.createdCount} added, ${res.updatedCount} updated.`);
      if (res.errors.length === 0) {
        onClose();
        return;
      }
      setNotImported(res.errors);
      setParsed(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import the materials.');
    }
    setBusy(false);
  }

  const problems = notImported.length > 0 ? notImported : (parsed?.skipped ?? []);

  return (
    <ModalFrame title="Import Materials from CSV" onClose={onClose}>
      <p className="text-xs text-slate-600">
        In Excel, open the RAWMATERIAL sheet and choose Save As &gt; CSV. The columns used are
        CATEGORY (RM or PM), TYPE, SKU CODE and DESCRIPTION. Prices are not imported.
      </p>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:border-teal-600 rounded-md"
        >
          <Upload className="w-3.5 h-3.5 text-teal-700" />
          Choose CSV File
        </button>
        <button
          type="button"
          onClick={() =>
            triggerBrowserDownload(
              MATERIAL_CSV_TEMPLATE,
              'materials-template.csv',
              'text/csv;charset=utf-8'
            )
          }
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800"
        >
          <Download className="w-3.5 h-3.5" />
          Template
        </button>
        <span className="text-xs text-slate-500">{fileName}</span>
      </div>
      {parsed?.fileError && <div className={errorBox}>{parsed.fileError}</div>}
      {parsed && !parsed.fileError && (
        <div className="text-sm text-slate-800">
          {parsed.items.length - updates} new, {updates} already in the list (name and type are
          updated, pack sizes are kept)
        </div>
      )}
      {problems.length > 0 && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
          <div className="font-semibold">
            {problems.length} {notImported.length > 0 ? 'not imported' : 'will be left out'}:
          </div>
          <ul className="mt-1 max-h-40 overflow-y-auto space-y-0.5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {error && <div className={errorBox}>{error}</div>}
      <div className="flex justify-end gap-3">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium text-slate-600"
        >
          {notImported.length > 0 ? 'Close' : 'Cancel'}
        </button>
        <button
          type="button"
          disabled={busy || !parsed?.items.length}
          onClick={() => void handleImport()}
          className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 rounded-md"
        >
          {busy ? 'Importing…' : `Import ${parsed?.items.length ?? 0} Materials`}
        </button>
      </div>
    </ModalFrame>
  );
}
