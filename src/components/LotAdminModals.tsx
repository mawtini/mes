import { useState } from 'react';
import { X } from 'lucide-react';
import { baseUnitFor, normalizeUnit, type Material, type RawMaterialLot } from '../types';
import { convertLotToBaseUnit, setLotPrice } from '../services/mesService';
import { areUnitsCompatible, convertQuantity, formatCurrency, formatUnitCost } from '../utils/units';

interface LotModalProps {
  lot: RawMaterialLot;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

function ModalFrame({
  title,
  lot,
  onClose,
  children,
}: {
  title: string;
  lot: RawMaterialLot;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {lot.materialName} · DO {lot.lotNumber}
            </p>
          </div>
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

const errorBox = 'text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2';
const primaryButton =
  'px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 rounded-md';

/** Admin enters the price from the invoice. */
export function LotPriceModal({ lot, onClose, onNotify }: LotModalProps) {
  const hasPack = Boolean(lot.packSize && lot.receivedUnit && lot.receivedUnit !== lot.unit);
  const [basis, setBasis] = useState<'unit' | 'pack' | 'total'>(
    lot.pricePending && hasPack ? 'pack' : 'unit'
  );
  const [amount, setAmount] = useState(lot.pricePending ? '' : String(lot.unitCost));
  const [invoiceNumber, setInvoiceNumber] = useState(lot.invoiceNumber ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const divisor = basis === 'pack' ? (lot.packSize ?? 1) : basis === 'total' ? lot.quantityInitial : 1;
  const value = Number(amount);
  const valid = amount.trim() !== '' && Number.isFinite(value) && value >= 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) {
      setError('Price must be 0 or more.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await setLotPrice(lot.id, { amount: value, basis, invoiceNumber });
      onNotify(
        `Price saved: ${formatUnitCost(res.lot.unitCost)}/${lot.unit}.` +
          (res.updatedBatches > 0 ? ` Cost of ${res.updatedBatches} batch(es) updated.` : '')
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the price.');
      setBusy(false);
    }
  }

  return (
    <ModalFrame title="Price from Invoice" lot={lot} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <p className="text-xs text-slate-600">
          Received{' '}
          {hasPack
            ? `${lot.receivedQty?.toLocaleString()} ${lot.receivedUnit} × ${lot.packSize} ${lot.unit} = `
            : ''}
          <span className="font-semibold">
            {lot.quantityInitial.toLocaleString()} {lot.unit}
          </span>
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="lot-price" className="block text-xs font-medium text-slate-700 mb-1">
              Price ($)
            </label>
            <input
              id="lot-price"
              type="number"
              step="any"
              min={0}
              required
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="lot-price-basis" className="block text-xs font-medium text-slate-700 mb-1">
              This price is for
            </label>
            <select
              id="lot-price-basis"
              value={basis}
              onChange={(e) => setBasis(e.target.value as typeof basis)}
              className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-sm bg-white"
            >
              <option value="unit">1 {lot.unit}</option>
              {hasPack && (
                <option value="pack">
                  1 {lot.receivedUnit} ({lot.packSize} {lot.unit})
                </option>
              )}
              <option value="total">
                Whole lot ({lot.quantityInitial.toLocaleString()} {lot.unit})
              </option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="lot-invoice" className="block text-xs font-medium text-slate-700 mb-1">
            Invoice Number
          </label>
          <input
            id="lot-invoice"
            type="text"
            maxLength={64}
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
            placeholder="Optional"
            className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-sm font-mono"
          />
        </div>
        {valid && divisor > 0 && (
          <div className="bg-[#F7F8FA] border border-slate-200 rounded-md px-3.5 py-2.5 text-xs text-slate-700">
            Saved as{' '}
            <span className="font-semibold text-teal-800">
              {formatUnitCost(value / divisor)} per {lot.unit}
            </span>{' '}
            · whole lot {formatCurrency((value / divisor) * lot.quantityInitial)}
          </div>
        )}
        <p className="text-[11px] text-slate-500">
          Batches that already used this lot are recalculated with this price.
        </p>
        {error && <div className={errorBox}>{error}</div>}
        <div className="pt-2 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600"
          >
            Cancel
          </button>
          <button type="submit" disabled={busy} className={primaryButton}>
            {busy ? 'Saving…' : 'Save Price'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/** Admin converts a lot received before the materials list existed to kg / pcs. */
export function ConvertLotModal({
  lot,
  material,
  onClose,
  onNotify,
}: LotModalProps & { material: Material | null }) {
  const base = baseUnitFor((material ?? lot).category);
  const packs = (material?.packSizes ?? []).filter((p) => p.unit === normalizeUnit(lot.unit));
  const [packSize, setPackSize] = useState(packs.length === 1 ? String(packs[0].quantity) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const automatic = areUnitsCompatible(lot.unit, base);
  const factor = automatic ? convertQuantity(1, lot.unit, base) : Number(packSize);

  async function handleConvert() {
    setBusy(true);
    setError('');
    try {
      const updated = await convertLotToBaseUnit(lot.id, automatic ? null : factor);
      onNotify(`Lot ${lot.lotNumber} is now ${updated.quantityAvailable.toLocaleString()} ${updated.unit}.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert the lot.');
      setBusy(false);
    }
  }

  const qty = (n: number) => Number((n * factor).toFixed(3)).toLocaleString();
  const blocked = !material
    ? `${lot.materialCode} is not in Raw Materials & Packaging. Add it there first.`
    : !automatic && packs.length === 0
      ? `Open Raw Materials & Packaging, edit ${material.code}, and add how many ${base} are in 1 ${lot.unit}. Then come back here.`
      : '';

  return (
    <ModalFrame title={`Convert to ${base}`} lot={lot} onClose={onClose}>
      {blocked ? (
        <p className="text-sm text-slate-700">{blocked}</p>
      ) : (
        <>
          {!automatic && (
            <div>
              <label htmlFor="convert-pack" className="block text-xs font-medium text-slate-700 mb-1">
                Pack size of this lot
              </label>
              <select
                id="convert-pack"
                value={packSize}
                onChange={(e) => setPackSize(e.target.value)}
                className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-sm bg-white"
              >
                <option value="">Select…</option>
                {packs.map((p) => (
                  <option key={p.quantity} value={p.quantity}>
                    1 {p.unit} = {p.quantity} {base}
                  </option>
                ))}
              </select>
            </div>
          )}
          {factor > 0 && (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-1.5 font-medium"> </th>
                  <th className="py-1.5 font-medium text-right">Now</th>
                  <th className="py-1.5 font-medium text-right">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                <tr>
                  <td className="py-1.5 font-sans">Available</td>
                  <td className="text-right">
                    {lot.quantityAvailable.toLocaleString()} {lot.unit}
                  </td>
                  <td className="text-right font-semibold text-teal-800">
                    {qty(lot.quantityAvailable)} {base}
                  </td>
                </tr>
                <tr>
                  <td className="py-1.5 font-sans">Reorder at</td>
                  <td className="text-right">
                    {lot.reorderLevel.toLocaleString()} {lot.unit}
                  </td>
                  <td className="text-right font-semibold text-teal-800">
                    {qty(lot.reorderLevel)} {base}
                  </td>
                </tr>
                <tr>
                  <td className="py-1.5 font-sans">Unit cost</td>
                  <td className="text-right">
                    {formatUnitCost(lot.unitCost)}/{lot.unit}
                  </td>
                  <td className="text-right font-semibold text-teal-800">
                    {formatUnitCost(lot.unitCost / factor)}/{base}
                  </td>
                </tr>
                <tr>
                  <td className="py-1.5 font-sans">Stock value</td>
                  <td className="text-right">
                    {formatCurrency(lot.quantityAvailable * lot.unitCost)}
                  </td>
                  <td className="text-right">Same</td>
                </tr>
              </tbody>
            </table>
          )}
          <p className="text-[11px] text-slate-500">
            Check the numbers against the DO: this can&apos;t be undone with a button.
          </p>
        </>
      )}
      {error && <div className={errorBox}>{error}</div>}
      <div className="flex justify-end gap-3">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium text-slate-600"
        >
          {blocked ? 'Close' : 'Cancel'}
        </button>
        {!blocked && (
          <button
            type="button"
            disabled={busy || !(factor > 0)}
            onClick={() => void handleConvert()}
            className={primaryButton}
          >
            {busy ? 'Converting…' : `Convert to ${base}`}
          </button>
        )}
      </div>
    </ModalFrame>
  );
}
