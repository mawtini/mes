import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Search, Upload, X } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MaterialPriceRow, MonthPrice, PriceImportResult, RecostResult } from '../types';
import {
  fetchMaterialPrices,
  importMonthPrices,
  notifyWorkspaceChanged,
  setMonthPrice,
} from '../services/mesService';
import { triggerBrowserDownload } from '../services/wmsConnector';
import {
  buildPriceCsv,
  MONTH_NAMES,
  readPriceCsvFile,
  type ParsedPriceCsv,
} from '../utils/monthPriceCsv';
import { formatCurrency, formatUnitCost } from '../utils/units';
import { Pager, usePaged } from './Pager';

const fieldClass =
  'px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600';
const secondaryButton =
  'inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:border-teal-600 rounded-md whitespace-nowrap disabled:opacity-45';
const primaryButton =
  'px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md disabled:opacity-45';
const errorBox = 'text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2';

const SOURCE_LABELS: Record<MonthPrice['source'], string> = {
  manual: 'Corrected by Admin',
  invoice: 'Invoice',
  import: 'Imported price list',
};

const monthKey = (year: number, index: number) => `${year}-${String(index + 1).padStart(2, '0')}`;
const monthLabel = (key: string) => `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;
const message = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

/** First price of the year (or of last December) against the latest one, in %. */
function yearChange(row: MaterialPriceRow): number | null {
  const prices = [row.previous, ...row.months].filter((m): m is MonthPrice => m !== null);
  if (prices.length < 2) return null;
  return (prices[prices.length - 1].price / prices[0].price - 1) * 100;
}

function Change({ percent }: { percent: number }) {
  if (Math.abs(percent) < 0.05) return <span className="text-slate-600">0%</span>;
  const up = percent > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-semibold ${up ? 'text-red-700' : 'text-emerald-700'}`}
    >
      <Icon className="w-3.5 h-3.5" aria-label={up ? 'Up' : 'Down'} />
      {Math.abs(percent).toFixed(1)}%
    </span>
  );
}

/** Admin only: the price of every raw material and packaging in every month. */
export function MaterialPricesView({
  refreshKey,
  onNotify,
}: {
  refreshKey: unknown;
  onNotify: (msg: string) => void;
}) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [firstYear, setFirstYear] = useState(thisYear);
  const [rows, setRows] = useState<MaterialPriceRow[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [sort, setSort] = useState<'code' | 'up'>('code');
  const [openCode, setOpenCode] = useState<{ code: string; month: number | null } | null>(null);
  const [showImport, setShowImport] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchMaterialPrices(year);
      setRows(data.rows);
      setFirstYear(Math.min(data.firstYear, thisYear));
      setError('');
    } catch (err) {
      setError(message(err, 'Unable to load the monthly prices.'));
    }
  }, [year, thisYear]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const visible = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const list = (rows ?? []).filter((r) => {
      if (category !== 'All' && r.category !== category) return false;
      const text = `${r.code} ${r.name} ${r.materialType}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    if (sort === 'up') {
      const by = new Map(list.map((r) => [r.code, yearChange(r) ?? -Infinity]));
      list.sort((a, b) => by.get(b.code)! - by.get(a.code)! || a.code.localeCompare(b.code));
    }
    return list;
  }, [rows, search, category, sort]);
  const paged = usePaged(visible, `${year}|${search}|${category}|${sort}`);
  const opened = openCode && rows?.find((r) => r.code === openCode.code);
  const years = Array.from({ length: thisYear - firstYear + 2 }, (_, i) => thisYear + 1 - i);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3 text-sm text-slate-700">
          <label className="block">
            <span className="block mb-1 font-medium">Year</span>
            <select
              value={year}
              onChange={(e) => {
                setRows(null);
                setYear(Number(e.target.value));
              }}
              className={fieldClass}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block mb-1 font-medium">Search</span>
            <span className="relative block">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Code, name or type"
                className={`${fieldClass} pl-9 w-64`}
              />
            </span>
          </label>
          <label className="block">
            <span className="block mb-1 font-medium">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={fieldClass}
            >
              <option value="All">All</option>
              <option value="Ingredient">Raw Material</option>
              <option value="Packaging">Packaging</option>
            </select>
          </label>
          <label className="block">
            <span className="block mb-1 font-medium">Sort by</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              className={fieldClass}
            >
              <option value="code">Code</option>
              <option value="up">Biggest increase</option>
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={visible.length === 0}
            onClick={() => {
              triggerBrowserDownload(
                buildPriceCsv(visible),
                `material-prices-${year}.csv`,
                'text/csv;charset=utf-8'
              );
              onNotify(`Exported the ${year} prices of ${visible.length} materials.`);
            }}
            className={secondaryButton}
          >
            <Download className="w-4 h-4 text-teal-700" />
            Export for Excel
          </button>
          <button type="button" onClick={() => setShowImport(true)} className={secondaryButton}>
            <Upload className="w-4 h-4 text-teal-700" />
            Import {year} prices
          </button>
        </div>
      </div>

      <p className="text-sm text-slate-700">
        Price of 1 kg (raw material) or 1 pcs (packaging). Click a price to see where it comes from
        or to correct it. Prices in <span className="italic text-slate-600">grey italics</span> are
        carried over from an earlier month.
      </p>

      {error && (
        <p role="alert" className={errorBox}>
          {error}
        </p>
      )}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F7F8FA] border-b border-slate-200 text-sm font-semibold text-slate-700 whitespace-nowrap">
                <th className="py-3 px-3 sticky left-0 bg-[#F7F8FA]">Material</th>
                {MONTH_NAMES.map((m) => (
                  <th key={m} className="py-3 px-2 text-right">
                    {m}
                  </th>
                ))}
                <th className="py-3 px-3 text-right">Year</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm text-slate-900">
              {paged.total === 0 && (
                <tr>
                  <td colSpan={14} className="py-10 text-center text-slate-600">
                    {!rows
                      ? error
                        ? '—'
                        : 'Loading prices...'
                      : rows.length === 0
                        ? 'Add your materials in Raw Materials & Packaging first.'
                        : 'No materials found. Change the search or category.'}
                  </td>
                </tr>
              )}
              {paged.pageRows.map((row) => {
                const change = yearChange(row);
                return (
                  <tr key={row.code} className="group hover:bg-slate-50">
                    <td className="py-2 px-3 sticky left-0 bg-white group-hover:bg-slate-50 min-w-[170px] max-w-[220px]">
                      <button
                        type="button"
                        onClick={() => setOpenCode({ code: row.code, month: null })}
                        className="text-left hover:underline"
                      >
                        <span className="block font-medium leading-snug">{row.name}</span>
                        <span className="block font-mono text-xs text-slate-600">
                          {row.code} · {row.unit}
                        </span>
                      </button>
                    </td>
                    {row.months.map((cell, i) => (
                      <PriceCell
                        key={i}
                        cell={cell}
                        month={monthKey(year, i)}
                        before={i === 0 ? row.previous : row.months[i - 1]}
                        label={`${row.code} ${MONTH_NAMES[i]}`}
                        onOpen={() => setOpenCode({ code: row.code, month: i })}
                      />
                    ))}
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {change === null ? '—' : <Change percent={change} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pager page={paged.page} total={paged.total} onPage={paged.setPage} />
      </div>

      {opened && (
        <MaterialPriceModal
          key={opened.code}
          row={opened}
          year={year}
          initialMonth={openCode!.month}
          onClose={() => setOpenCode(null)}
          onSaved={(msg) => {
            onNotify(msg);
            notifyWorkspaceChanged();
          }}
        />
      )}
      {showImport && (
        <ImportPricesModal
          year={year}
          onClose={() => setShowImport(false)}
          onImported={(msg) => {
            setShowImport(false);
            onNotify(msg);
            notifyWorkspaceChanged();
          }}
        />
      )}
    </div>
  );
}

function PriceCell({
  cell,
  month,
  before,
  label,
  onOpen,
}: {
  cell: MonthPrice | null;
  month: string;
  before: MonthPrice | null;
  label: string;
  onOpen: () => void;
}) {
  const own = cell?.month === month;
  const diff = cell && before ? cell.price - before.price : 0;
  const up = diff > 1e-9;
  const down = diff < -1e-9;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <td className={`p-0 text-right ${up ? 'bg-red-50' : down ? 'bg-emerald-50' : ''}`}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${label}: ${cell ? cell.price : 'no price'}`}
        title={
          !cell
            ? 'No price. Click to enter one.'
            : own
              ? `${SOURCE_LABELS[cell.source]}: ${cell.note}`
              : `Carried over from ${monthLabel(cell.month)}`
        }
        className={`w-full px-2 py-3 whitespace-nowrap tabular-nums text-right hover:underline ${
          !cell ? 'text-slate-500' : own ? 'text-slate-900' : 'italic text-slate-600'
        }`}
      >
        {(up || down) && (
          <Icon
            className={`inline w-3.5 h-3.5 mr-0.5 ${up ? 'text-red-700' : 'text-emerald-700'}`}
            aria-hidden="true"
          />
        )}
        {cell ? formatPrice(cell.price) : '—'}
        {own && cell.source === 'manual' && (
          <span className="text-teal-800 font-bold" aria-hidden="true">
            *
          </span>
        )}
      </button>
    </td>
  );
}

function formatPrice(price: number): string {
  return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function Modal({
  title,
  subtitle,
  wide,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  wide?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-label={title}
        className={`bg-white border border-slate-200 rounded-lg w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto ${
          wide ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
            <p className="text-sm text-slate-600">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-600 hover:text-slate-900"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Shown before saving: what the new prices do to batches that are already made. */
function RecostPreview({ result }: { result: RecostResult }) {
  return (
    <div className="text-sm text-slate-900 bg-amber-50 border border-amber-300 rounded px-3 py-2">
      {result.updatedBatches === 0 ? (
        'No batch cost changes.'
      ) : (
        <>
          <p>
            This changes the cost of <strong>{result.updatedBatches.toLocaleString()} batch(es)</strong>
            . Their material cost goes from {formatCurrency(result.costBefore)} to{' '}
            <strong>{formatCurrency(result.costAfter)}</strong>.
          </p>
          <p className="mt-1">
            {result.updatedLots.toLocaleString()} finished-goods lot(s) get a new unit cost, which is
            sent to ApexWMS too.
          </p>
        </>
      )}
    </div>
  );
}

function savedMessage(what: string, result: RecostResult): string {
  return result.updatedBatches > 0
    ? `${what} Cost of ${result.updatedBatches.toLocaleString()} batch(es) updated.`
    : what;
}

function MaterialPriceModal({
  row,
  year,
  initialMonth,
  onClose,
  onSaved,
}: {
  row: MaterialPriceRow;
  year: number;
  initialMonth: number | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [month, setMonth] = useState<number | null>(initialMonth);
  const cell = month === null ? null : row.months[month];
  const own = month !== null && cell?.month === monthKey(year, month) ? cell : null;
  const [price, setPrice] = useState(own ? String(own.price) : '');
  const [preview, setPreview] = useState<(RecostResult & { price: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chart = row.months.map((m, i) => ({ month: MONTH_NAMES[i], price: m?.price ?? null }));

  function selectMonth(index: number) {
    const next = row.months[index];
    setMonth(index);
    setPrice(next?.month === monthKey(year, index) ? String(next.price) : '');
    setPreview(null);
    setError('');
  }

  async function submit(value: string, confirmed: boolean) {
    if (month === null) return;
    setBusy(true);
    setError('');
    try {
      const input = { code: row.code, month: monthKey(year, month), price: value };
      const result = await setMonthPrice({ ...input, confirmed });
      if (!confirmed) {
        setPreview({ ...result, price: value });
        return;
      }
      const label = `${row.code} ${monthLabel(input.month)}`;
      onSaved(savedMessage(value ? `Price of ${label} saved.` : `Correction of ${label} removed.`, result));
      onClose();
    } catch (err) {
      setPreview(null);
      setError(message(err, 'Unable to save the price.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      wide
      title={row.name}
      subtitle={`${row.code} · price per ${row.unit} in ${year}`}
      onClose={onClose}
    >
      {chart.some((p) => p.price !== null) && (
        <div className="h-56" role="img" aria-label={`Price of ${row.name} per month in ${year}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
              <CartesianGrid stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 13, fill: '#475569' }}
                tickLine={false}
                axisLine={{ stroke: '#CBD5E1' }}
              />
              <YAxis
                domain={['auto', 'auto']}
                width={64}
                tick={{ fontSize: 13, fill: '#475569' }}
                tickFormatter={(v: number) => `$${Number(v.toFixed(4))}`}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                formatter={(v) => [`${formatUnitCost(Number(v))} / ${row.unit}`, 'Price']}
                contentStyle={{ fontSize: '13px', borderRadius: 6 }}
                labelStyle={{ color: '#0F172A', fontWeight: 600 }}
                itemStyle={{ color: '#0F172A' }}
              />
              <Line
                type="linear"
                dataKey="price"
                stroke="#0F766E"
                strokeWidth={2}
                dot={{ r: 4, fill: '#0F766E', stroke: '#fff', strokeWidth: 1 }}
                activeDot={{ r: 6 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-sm font-medium text-slate-700">Choose a month to correct its price</p>
        <div className="grid grid-cols-6 gap-1.5">
          {MONTH_NAMES.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={month === i}
              onClick={() => selectMonth(i)}
              className={`px-2 py-1.5 text-sm rounded-md border ${
                month === i
                  ? 'bg-teal-700 border-teal-700 text-white font-semibold'
                  : 'bg-white border-slate-300 text-slate-800 hover:border-teal-600'
              }`}
            >
              {name}
              <span className="block text-xs tabular-nums">
                {row.months[i] ? formatPrice(row.months[i]!.price) : '—'}
              </span>
            </button>
          ))}
        </div>
      </div>

      {month !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(price.trim(), preview !== null && preview.price === price.trim());
          }}
          className="space-y-3 border-t border-slate-200 pt-4"
        >
          <p className="text-sm text-slate-800">
            <strong>{monthLabel(monthKey(year, month))}:</strong>{' '}
            {!cell
              ? 'no price yet.'
              : own
                ? `${formatUnitCost(cell.price)} / ${row.unit}. ${SOURCE_LABELS[cell.source]}: ${cell.note}.`
                : `${formatUnitCost(cell.price)} / ${row.unit}, carried over from ${monthLabel(cell.month)}.`}
          </p>
          <label className="block text-sm">
            <span className="block mb-1 font-medium text-slate-700">Correct price ($ per {row.unit})</span>
            <input
              type="number"
              step="any"
              min={0}
              required
              value={price}
              onChange={(e) => {
                setPrice(e.target.value);
                setPreview(null);
              }}
              className={`${fieldClass} w-48 tabular-nums`}
            />
          </label>
          {error && (
            <p role="alert" className={errorBox}>
              {error}
            </p>
          )}
          {preview && <RecostPreview result={preview} />}
          <div className="flex flex-wrap justify-end gap-2">
            {own?.source === 'manual' && !preview && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit('', false)}
                className={secondaryButton}
              >
                Remove correction
              </button>
            )}
            {preview ? (
              <>
                <button type="button" onClick={() => setPreview(null)} className={secondaryButton}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit(preview.price, true)}
                  className={primaryButton}
                >
                  {preview.price ? 'Save price' : 'Remove correction'}
                </button>
              </>
            ) : (
              <button type="submit" disabled={busy || !price.trim()} className={primaryButton}>
                {busy ? 'Checking...' : 'Continue'}
              </button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
}

function ImportPricesModal({
  year,
  onClose,
  onImported,
}: {
  year: number;
  onClose: () => void;
  onImported: (msg: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [parsed, setParsed] = useState<ParsedPriceCsv | null>(null);
  const [preview, setPreview] = useState<PriceImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      const next = await readPriceCsvFile(file, year);
      setParsed(next);
      if (next.fileError) setError(next.fileError);
      else setPreview(await importMonthPrices({ rows: next.rows, confirmed: false }));
    } catch (err) {
      setError(message(err, 'Unable to read this file.'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function save() {
    if (!parsed) return;
    setBusy(true);
    setError('');
    try {
      const result = await importMonthPrices({ rows: parsed.rows, confirmed: true });
      onImported(savedMessage(`Imported ${year} prices of ${result.materials} materials.`, result));
    } catch (err) {
      setError(message(err, 'Unable to import the prices.'));
      setBusy(false);
    }
  }

  const leftOut = [
    ...(preview?.unknownCodes ?? []).map((c) => `${c}: not in Raw Materials & Packaging.`),
    ...(parsed?.skipped ?? []),
  ];

  return (
    <Modal title={`Import ${year} prices`} subtitle="The RAWMATERIAL sheet, saved as CSV" onClose={onClose}>
      <ol className="list-decimal pl-5 text-sm text-slate-800 space-y-1">
        <li>In Excel, open the RAWMATERIAL sheet and use Save As → CSV UTF-8.</li>
        <li>Choose that file here. The columns Jan to Dec become the prices of {year}.</li>
      </ol>
      <p className="text-sm text-slate-700">
        Months that have an invoice price or a correction keep it. Empty, 0 and &ldquo;-&rdquo; cells
        are left out.
      </p>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        aria-label="CSV file"
        disabled={busy}
        onChange={(e) => void chooseFile(e.target.files?.[0])}
        className="block w-full text-sm file:mr-3 file:px-3 file:py-2 file:border file:border-slate-300 file:rounded-md file:bg-white file:font-medium"
      />
      {busy && (
        <p role="status" className="text-sm text-slate-700">
          Working...
        </p>
      )}
      {error && (
        <p role="alert" className={errorBox}>
          {error}
        </p>
      )}
      {preview && (
        <>
          <p className="text-sm text-slate-900">
            <strong>{preview.prices.toLocaleString()} prices</strong> for {preview.materials} materials.
          </p>
          <RecostPreview result={preview} />
          {leftOut.length > 0 && (
            <details className="text-sm text-slate-800">
              <summary className="cursor-pointer font-medium">{leftOut.length} left out</summary>
              <ul className="mt-1 max-h-40 overflow-y-auto list-disc pl-5">
                {leftOut.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondaryButton}>
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !preview}
          onClick={() => void save()}
          className={primaryButton}
        >
          Import prices
        </button>
      </div>
    </Modal>
  );
}
