import { useCallback, useEffect, useState } from 'react';
import type { BatchDetail, FinishedGoodLot, ProductionBatch } from '../types';
import { fetchAllFinishedGoods, fetchBatchDetail, fetchFullHistory } from '../services/mesService';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load the older records.';
}

/** One job order with its complete audit trail, loaded again after every save (`version`). */
export function useBatchDetail(batchId: string | null, version: unknown) {
  const [state, setState] = useState<{ id: string; detail?: BatchDetail; error?: string }>();
  useEffect(() => {
    if (!batchId) return;
    let cancelled = false;
    fetchBatchDetail(batchId)
      .then((detail) => {
        if (!cancelled) setState({ id: batchId, detail });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ id: batchId, error: message(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [batchId, version]);
  return state && state.id === batchId ? state : undefined;
}

export interface FullHistory {
  batches: ProductionBatch[];
  finishedGoods: FinishedGoodLot[];
}

/** All job orders and/or finished goods, loaded only while a screen that needs them is open. */
export function useFullHistory(need: 'all' | 'finishedGoods' | null, version: unknown) {
  const [history, setHistory] = useState<FullHistory & { hasBatches: boolean }>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!need) return;
    let cancelled = false;
    const load =
      need === 'all'
        ? fetchFullHistory().then((all) => ({ ...all, hasBatches: true }))
        : fetchAllFinishedGoods().then((finishedGoods) => ({
            batches: [],
            finishedGoods,
            hasBatches: false,
          }));
    load
      .then((next) => {
        if (cancelled) return;
        setHistory(next);
        setError('');
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(message(err));
      });
    return () => {
      cancelled = true;
    };
  }, [need, version, attempt]);
  const ready = history && (need !== 'all' || history.hasBatches);
  return {
    history: ready ? history : undefined,
    error,
    retry: useCallback(() => {
      setError('');
      setAttempt((n) => n + 1);
    }, []),
  };
}
