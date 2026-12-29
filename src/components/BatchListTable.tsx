import { useEffect, useState } from 'react';
import type { BatchListFilters, BatchListPage } from '../types';
import { fetchBatchList } from '../services/mesService';
import { Pager } from './Pager';

function statusColor(status: string): string {
  if (status === 'Closed' || status === 'Completed') return 'text-emerald-700';
  if (status === 'QC Review' || status === 'QC Hold') return 'text-amber-700';
  if (status === 'In Progress') return 'text-teal-700';
  return 'text-slate-700';
}

/** One page of job orders. The server does the searching, so it stays fast with any number. */
export function BatchListTable({
  filters,
  onPage,
  refreshKey,
  onOpen,
}: {
  filters: BatchListFilters;
  onPage: (page: number) => void;
  /** Changes whenever something was saved, so the list is loaded again. */
  refreshKey: unknown;
  onOpen: (batchId: string) => void;
}) {
  const [data, setData] = useState<BatchListPage | null>(null);
  const [error, setError] = useState('');
  const { search, status, from, to, page } = filters;

  useEffect(() => {
    let cancelled = false;
    // Wait until the user stops typing.
    const timer = window.setTimeout(() => {
      fetchBatchList({ search, status, from, to, page })
        .then((next) => {
          if (cancelled) return;
          setData(next);
          setError('');
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Unable to load the job orders.');
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, status, from, to, page, refreshKey]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {error && (
        <p role="alert" className="px-4 py-3 text-sm text-red-700 border-b border-slate-200">
          {error}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#F7F8FA] border-b border-slate-200 text-sm font-semibold text-slate-700 whitespace-nowrap">
              <th className="py-3 px-3">Job order</th>
              <th className="py-3 px-3">Batch number</th>
              <th className="py-3 px-3 w-[28%]">Product</th>
              <th className="py-3 px-3">Production line</th>
              <th className="py-3 px-3">Date</th>
              <th className="py-3 px-3 text-right">Planned</th>
              <th className="py-3 px-3 text-right">Good output</th>
              <th className="py-3 px-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm text-slate-900">
            {!data ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-600">
                  {error ? '—' : 'Loading job orders...'}
                </td>
              </tr>
            ) : data.rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-600">
                  No job orders found. Change the search, status or dates.
                </td>
              </tr>
            ) : (
              data.rows.map((b) => (
                <tr
                  key={b.id}
                  onClick={() => onOpen(b.id)}
                  className="hover:bg-teal-50/60 cursor-pointer"
                >
                  <td className="py-3 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(b.id);
                      }}
                      className="font-mono font-semibold text-teal-800 hover:underline"
                    >
                      {b.batchNumber}
                    </button>
                  </td>
                  <td className="py-3 px-3 font-mono whitespace-nowrap">{b.lotNumber || '—'}</td>
                  <td className="py-3 px-3">
                    <div className="font-medium">{b.productName}</div>
                    <div className="font-mono text-xs text-slate-600">{b.sku}</div>
                  </td>
                  <td className="py-3 px-3">{b.lineName}</td>
                  <td className="py-3 px-3 font-mono whitespace-nowrap">{b.date}</td>
                  <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                    {b.plannedQty.toLocaleString()} {b.outputUnit}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                    {b.goodQty > 0 ? b.goodQty.toLocaleString() : '—'}
                  </td>
                  <td className={`py-3 px-3 font-semibold whitespace-nowrap ${statusColor(b.status)}`}>
                    {b.status}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {data && <Pager page={data.page} total={data.total} onPage={onPage} />}
    </div>
  );
}
