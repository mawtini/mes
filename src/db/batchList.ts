/**
 * Reading many job orders. The workspace (loaded again after every save) only holds the
 * open ones and the latest finished ones; everything else is loaded when it is needed.
 */
import { and, count, desc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { db } from './index.ts';
import { auditLogs, batches, finishedGoods } from './schema.ts';
import { ValidationError } from './repository.ts';
import type {
  AuditLogEntry,
  BatchDetail,
  BatchListPage,
  FinishedGoodLot,
  ProductionBatch,
} from '../types.ts';

const PAGE_SIZE = 50; // same as PAGE_SIZE in src/components/Pager.tsx
const RECENT_FINISHED = 300;

/** Finished = closed, or passed QC and posted (some plants never press Close). */
const isFinished = sql`(${batches.status} = 'Closed' or (${batches.qcStatus} = 'Passed' and ${batches.postedToInventory}))`;

/** The production date once it is known, otherwise the planned date. */
const batchDate = sql<string>`coalesce(nullif(${batches.productionDate}, ''), ${batches.plannedDate})`;

export async function loadRecentBatches(ownerId: string) {
  const [open, finished, [totals], [stock]] = await Promise.all([
    db.select().from(batches).where(and(eq(batches.ownerId, ownerId), sql`not ${isFinished}`)),
    db
      .select()
      .from(batches)
      .where(and(eq(batches.ownerId, ownerId), isFinished))
      .orderBy(desc(batches.createdAt), desc(batches.batchNumber))
      .limit(RECENT_FINISHED),
    db
      .select({
        total: count(),
        avgYieldPct: sql<number>`coalesce(round(avg(${batches.yieldPct}) filter (where ${batches.yieldPct} > 0)::numeric, 1), 0)::float8`,
      })
      .from(batches)
      .where(eq(batches.ownerId, ownerId)),
    db
      .select({
        fgLots: count(),
        fgUnits: sql<number>`coalesce(sum(${finishedGoods.quantityAvailable}), 0)::float8`,
      })
      .from(finishedGoods)
      .where(eq(finishedGoods.ownerId, ownerId)),
  ]);
  const rows = [...open, ...finished].sort(
    (a, b) =>
      b.createdAt.getTime() - a.createdAt.getTime() || b.batchNumber.localeCompare(a.batchNumber)
  );
  const lots = rows.length
    ? await db
        .select()
        .from(finishedGoods)
        .where(
          and(
            eq(finishedGoods.ownerId, ownerId),
            inArray(
              finishedGoods.batchId,
              rows.map((b) => b.id)
            )
          )
        )
        .orderBy(desc(finishedGoods.productionDate))
    : [];
  return { rows, lots, totals: { ...totals, ...stock } };
}

export async function listBatchesDb(
  ownerId: string,
  query: Record<string, unknown>
): Promise<BatchListPage> {
  const text = (key: string) => String(query[key] ?? '').trim().slice(0, 100);
  const filters: (SQL | undefined)[] = [eq(batches.ownerId, ownerId)];
  if (text('status')) filters.push(eq(batches.status, text('status')));
  for (const key of ['from', 'to']) {
    if (text(key) && !/^\d{4}-\d{2}-\d{2}$/.test(text(key))) {
      throw new ValidationError('Use a valid date.');
    }
  }
  if (text('from')) filters.push(gte(batchDate, text('from')));
  if (text('to')) filters.push(lte(batchDate, text('to')));
  // Every word must be found somewhere, e.g. "caramel 2612".
  for (const word of text('search').split(/\s+/).filter(Boolean)) {
    const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
    filters.push(
      sql`concat_ws(' ', ${batches.batchNumber}, ${batches.lotNumber}, ${batches.sku}, ${batches.productName}, ${batches.lineName}, ${batches.sourceRef}) ilike ${like}`
    );
  }
  const where = and(...filters);
  const [{ total }] = await db.select({ total: count() }).from(batches).where(where);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(query.page)) || 1));
  const rows = await db
    .select({
      id: batches.id,
      batchNumber: batches.batchNumber,
      lotNumber: batches.lotNumber,
      sku: batches.sku,
      productName: batches.productName,
      lineName: batches.lineName,
      date: batchDate,
      plannedQty: batches.plannedQty,
      goodQty: batches.goodQty,
      outputUnit: batches.outputUnit,
      status: batches.status,
    })
    .from(batches)
    .where(where)
    .orderBy(desc(batches.createdAt), desc(batches.batchNumber))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  return { rows, total, page };
}

export async function getBatchDetailDb(ownerId: string, batchId: string): Promise<BatchDetail> {
  const [[batch], lots, logs] = await Promise.all([
    db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.ownerId, ownerId))),
    db
      .select()
      .from(finishedGoods)
      .where(and(eq(finishedGoods.batchId, batchId), eq(finishedGoods.ownerId, ownerId))),
    db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.batchId, batchId), eq(auditLogs.ownerId, ownerId)))
      .orderBy(desc(auditLogs.createdAt)),
  ]);
  if (!batch) throw new ValidationError('Job order not found.');
  return {
    batch: batch as unknown as ProductionBatch,
    finishedGoods: lots as unknown as FinishedGoodLot[],
    auditLogs: logs as unknown as AuditLogEntry[],
  };
}

/** Everything, for the monthly report, traceability, stock and the JSON backup. */
export async function getFullHistoryDb(ownerId: string) {
  const [batchRows, lotRows] = await Promise.all([
    db
      .select()
      .from(batches)
      .where(eq(batches.ownerId, ownerId))
      .orderBy(desc(batches.createdAt), desc(batches.batchNumber)),
    getAllFinishedGoodsDb(ownerId),
  ]);
  return { batches: batchRows as unknown as ProductionBatch[], finishedGoods: lotRows };
}

export async function getAllFinishedGoodsDb(ownerId: string): Promise<FinishedGoodLot[]> {
  const rows = await db
    .select()
    .from(finishedGoods)
    .where(eq(finishedGoods.ownerId, ownerId))
    .orderBy(desc(finishedGoods.productionDate));
  return rows as unknown as FinishedGoodLot[];
}
