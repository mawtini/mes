import { useEffect, useState } from 'react';
import type { FormulaBOM, FormulaMonthCost } from '../types';
import { fetchFormulaMonthCost } from '../services/mesService';
import { formatCurrency, formatUnitCost, localTodayIso } from '../utils/units';

/** Admin only: what one standard batch costs at the material prices of a month. */
export function FormulaCostPanel({
  formula,
  refreshKey,
}: {
  formula: FormulaBOM;
  refreshKey: unknown;
}) {
  const [month, setMonth] = useState(localTodayIso().slice(0, 7));
  const [cost, setCost] = useState<FormulaMonthCost | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!month) return;
    let cancelled = false;
    fetchFormulaMonthCost(formula.id, month)
      .then((next) => {
        if (cancelled) return;
        setCost(next);
        setError('');
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load the cost.');
      });
    return () => {
      cancelled = true;
    };
  }, [formula, month, refreshKey]);

  const missing = cost?.lines.filter((l) => l.cost === null) ?? [];
  const per = (qty: number) => (cost && qty > 0 ? formatUnitCost(cost.totalCost / qty) : '—');

  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Cost of one batch</h3>
          <p className="text-sm text-slate-600">At the material prices of the chosen month.</p>
        </div>
        <label className="block text-sm text-slate-700">
          <span className="block mb-1 font-medium">Month</span>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900"
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {cost && !error && (
        <>
          {missing.length > 0 && (
            <p className="text-sm text-slate-900 bg-amber-50 border border-amber-300 rounded px-3 py-2">
              <strong>Not complete:</strong> no price for {missing.map((l) => l.code).join(', ')}. The
              real cost is higher.
            </p>
          )}
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            {[
              [`Batch (${cost.outputQty.toLocaleString()} ${cost.outputUnit})`, formatCurrency(cost.totalCost)],
              ...(cost.cartonQty
                ? [[`Per carton (${cost.cartonQty.toLocaleString()} cartons)`, per(cost.cartonQty)]]
                : []),
              [`Per unit (${cost.outputUnit})`, per(cost.outputQty)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className="text-2xl font-semibold text-slate-900 tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-900">
              <thead>
                <tr className="bg-[#F7F8FA] border-b border-slate-200 font-semibold text-slate-700">
                  <th className="py-2.5 px-3">Material</th>
                  <th className="py-2.5 px-3 text-right">Quantity</th>
                  <th className="py-2.5 px-3 text-right">Price</th>
                  <th className="py-2.5 px-3 text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {cost.lines.map((l, i) => (
                  <tr key={`${l.code}-${i}`}>
                    <td className="py-2.5 px-3">
                      {l.name} <span className="font-mono text-xs text-slate-600">{l.code}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {l.quantity.toLocaleString()} {l.unit}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {l.price === null ? (
                        <span className="font-semibold text-amber-800">No price</span>
                      ) : (
                        <>
                          {formatUnitCost(l.price)} / {l.priceUnit}
                          {l.priceMonth !== cost.month && (
                            <span className="block text-xs text-slate-600">from {l.priceMonth}</span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {l.cost === null ? '—' : formatCurrency(l.cost)}
                    </td>
                  </tr>
                ))}
                {[
                  ['Materials', cost.materialCost],
                  ['Labor', cost.laborCost],
                  ['Overhead', cost.overheadCost],
                  ['Total', cost.totalCost],
                ].map(([label, value]) => (
                  <tr key={label} className={label === 'Total' ? 'font-semibold' : ''}>
                    <td className="py-2.5 px-3" colSpan={3}>
                      {label}
                    </td>
                    <td className="py-2.5 px-3 text-right">{formatCurrency(Number(value))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
