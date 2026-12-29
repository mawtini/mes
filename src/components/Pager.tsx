import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const PAGE_SIZE = 50;

/** Splits a list that is already in memory into pages. `resetKey` goes back to page 1. */
export function usePaged<T>(rows: T[], resetKey: string) {
  const [state, setState] = useState({ key: resetKey, page: 1 });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = state.key === resetKey ? Math.min(state.page, pages) : 1;
  const pageRows = useMemo(
    () => rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [rows, page]
  );
  return {
    pageRows,
    page,
    total: rows.length,
    setPage: (next: number) => setState({ key: resetKey, page: next }),
  };
}

export function Pager({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(total, page * PAGE_SIZE);
  const button =
    'inline-flex items-center gap-1 px-3 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-700">
      <span>
        {first.toLocaleString()}–{last.toLocaleString()} of {total.toLocaleString()}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>
          <span className="px-1">
            Page {page.toLocaleString()} of {pages.toLocaleString()}
          </span>
          <button
            type="button"
            className={button}
            disabled={page >= pages}
            onClick={() => onPage(page + 1)}
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
