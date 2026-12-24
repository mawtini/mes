/**
 * ApexWMS sync (runs inside the MES server, not the browser).
 *
 * When a lot passes QC, the MES creates a row in `finished_goods`. This worker sends
 * every new or changed lot to ApexWMS:
 *   POST {WMS_BASE_URL}/api/integration/mes/finished-goods   (header X-API-Key)
 *
 * - Runs right after a QC decision, and again every WMS_SYNC_INTERVAL_MS as a retry.
 * - A lot counts as sent once ApexWMS accepts it; `wms_synced_hash` then holds a
 *   fingerprint of what was sent, so any later change (new quantity, QC hold) is sent again.
 * - The cost is not in the fingerprint. When a late invoice price changes it, the MES clears
 *   the hash of just that lot (applyLotUnitCost), so other lots are not sent again.
 * - ApexWMS only applies differences, so sending the same lot twice is harmless.
 * - If ApexWMS is offline, nothing is lost: the lots are retried on the next round.
 *
 * Settings (.env):
 *   WMS_SYNC_ENABLED=true
 *   WMS_BASE_URL=http://WMS-SERVER:3000
 *   WMS_API_KEY=wms_live_...            (ApexWMS > AI Agent API key)
 *   WMS_SYNC_START_DATE=2026-12-01      (lots created before this are never sent)
 *   WMS_SYNC_INTERVAL_MS=60000          (optional, default 60 s)
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { batches, finishedGoods } from '../db/schema.ts';

const BATCH_SIZE = 50;

interface SyncConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  ownerId: string;
  startDate: Date | null;
  intervalMs: number;
  timeoutMs: number;
}

function readConfig(): SyncConfig {
  const env = process.env;
  const start = (env.WMS_SYNC_START_DATE || '').trim();
  const startDate = start ? new Date(`${start}T00:00:00`) : null;
  return {
    enabled: (env.WMS_SYNC_ENABLED || '').toLowerCase() === 'true',
    baseUrl: (env.WMS_BASE_URL || '').trim().replace(/\/+$/, ''),
    apiKey: (env.WMS_API_KEY || '').trim(),
    ownerId: (env.WMS_SYNC_OWNER_ID || '').trim() || 'plant-main', // the shared plant workspace
    startDate: startDate && !Number.isNaN(startDate.getTime()) ? startDate : null,
    intervalMs: Math.max(10_000, Number(env.WMS_SYNC_INTERVAL_MS) || 60_000),
    timeoutMs: Math.max(2_000, Number(env.WMS_SYNC_TIMEOUT_MS) || 15_000),
  };
}

let running = false;
let rerun = false;
let lastRunAt = '';
let lastResult = 'Not run yet';

export function getApexWmsSyncStatus() {
  const c = readConfig();
  return { enabled: c.enabled, baseUrl: c.baseUrl, lastRunAt, lastResult };
}

/** Ask for a sync now (e.g. right after QC Pass). Never throws. */
export function kickApexWmsSync(): void {
  void runApexWmsSync().catch((err) => console.error('[ApexWMS sync] unexpected error:', err));
}

export async function runApexWmsSync(): Promise<void> {
  const cfg = readConfig();
  if (!cfg.enabled) return;
  if (running) {
    rerun = true; // a change came in while we were sending; go again afterwards
    return;
  }
  running = true;
  try {
    do {
      rerun = false;
      await syncOnce(cfg);
    } while (rerun);
  } finally {
    running = false;
  }
}

async function syncOnce(cfg: SyncConfig): Promise<void> {
  lastRunAt = new Date().toISOString();
  // What ApexWMS would see for this lot. A QC Hold/Fail on the batch means "Quarantined".
  const qcFlag = sql<string>`CASE WHEN ${finishedGoods.qcStatus} = 'Quarantined' OR ${batches.qcStatus} IN ('Hold', 'Failed') THEN 'Quarantined' ELSE 'Released' END`;
  // Fingerprint of the fields ApexWMS uses. A lot is (re)sent whenever this differs from
  // what ApexWMS last accepted. (Not based on updated_at: the MES writes those in mixed
  // time zones, which can hide a change for hours.)
  const fingerprint = sql<string>`md5(concat_ws('|', ${finishedGoods.lotNumber}, ${finishedGoods.sku}, ${finishedGoods.quantityProduced}::text, ${finishedGoods.expiryDate}, ${finishedGoods.productionDate}, ${qcFlag}))`;

  const filters = [
    eq(finishedGoods.ownerId, cfg.ownerId),
    sql`${finishedGoods.wmsSyncedHash} IS DISTINCT FROM ${fingerprint}`,
  ];
  if (cfg.startDate) filters.push(gte(finishedGoods.createdAt, cfg.startDate));

  const rows = await db
    .select({
      id: finishedGoods.id,
      lotNumber: finishedGoods.lotNumber,
      batchNumber: finishedGoods.batchNumber,
      sku: finishedGoods.sku,
      productName: finishedGoods.productName,
      quantityProduced: finishedGoods.quantityProduced,
      quantityAvailable: finishedGoods.quantityAvailable,
      unit: finishedGoods.unit,
      productionDate: finishedGoods.productionDate,
      expiryDate: finishedGoods.expiryDate,
      qcStatus: qcFlag,
      warehouseZone: finishedGoods.warehouseZone,
      unitCost: finishedGoods.unitCost,
      fingerprint,
    })
    .from(finishedGoods)
    .innerJoin(batches, eq(batches.id, finishedGoods.batchId))
    .where(and(...filters))
    .orderBy(finishedGoods.createdAt)
    .limit(500);

  if (rows.length === 0) {
    lastResult = 'Up to date';
    return;
  }

  let sent = 0;
  let failed = 0;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const payload = {
      schemaVersion: 'mayralab-wms-v1',
      exportedAt: new Date().toISOString(),
      recordType: 'finished_goods_lots',
      items: chunk.map((r) => ({
        lotNumber: r.lotNumber,
        batchNumber: r.batchNumber,
        sku: r.sku,
        productName: r.productName,
        quantityProduced: r.quantityProduced,
        quantityAvailable: r.quantityAvailable,
        unit: r.unit,
        productionDate: r.productionDate,
        expiryDate: r.expiryDate,
        qcStatus: r.qcStatus,
        warehouseZone: r.warehouseZone,
        unitCost: r.unitCost,
      })),
    };

    let results: Array<{ lotNumber: string; status: string; message: string }> = [];
    try {
      results = await postToWms(cfg, payload);
    } catch (err) {
      // ApexWMS unreachable or refused the whole request: keep everything for the next round.
      const message = err instanceof Error ? err.message : String(err);
      lastResult = `ApexWMS not reachable: ${message}`;
      console.warn(`[ApexWMS sync] ${lastResult}`);
      for (const r of chunk) await markError(r.id, message);
      return;
    }

    const byLot = new Map(results.map((r) => [String(r.lotNumber).toUpperCase(), r]));
    for (const r of chunk) {
      const res = byLot.get(r.lotNumber.toUpperCase());
      if (res && res.status !== 'ERROR') {
        await db
          .update(finishedGoods)
          .set({ wmsSyncedHash: r.fingerprint, wmsSyncedAt: new Date(), wmsSyncError: '' })
          // If the cost changed while we were sending, leave the lot for the next round.
          .where(and(eq(finishedGoods.id, r.id), eq(finishedGoods.unitCost, r.unitCost)));
        sent++;
      } else {
        failed++;
        const message = res?.message || 'No answer from ApexWMS for this lot.';
        console.warn(`[ApexWMS sync] ${r.lotNumber}: ${message}`);
        await markError(r.id, message);
      }
    }
  }
  lastResult = `Sent ${sent} lot(s)${failed ? `, ${failed} failed (will retry)` : ''}`;
  console.log(`[ApexWMS sync] ${lastResult}`);
}

async function markError(id: string, message: string) {
  await db
    .update(finishedGoods)
    .set({ wmsSyncError: message.slice(0, 500) })
    .where(eq(finishedGoods.id, id));
}

async function postToWms(cfg: SyncConfig, payload: unknown) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}/api/integration/mes/finished-goods`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-API-Key': cfg.apiKey },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as { results?: any[]; error?: string } | null;
    if (!res.ok) throw new Error(`HTTP ${res.status}${body?.error ? ` - ${body.error}` : ''}`);
    return Array.isArray(body?.results) ? body!.results : [];
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error(`timed out after ${cfg.timeoutMs} ms`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Start the background retry loop. Call once when the server starts. */
export function startApexWmsSync(): void {
  const cfg = readConfig();
  if (!cfg.enabled) {
    console.log('[ApexWMS sync] off (set WMS_SYNC_ENABLED=true to turn on)');
    return;
  }
  const missing = [
    !cfg.baseUrl && 'WMS_BASE_URL',
    !cfg.apiKey && 'WMS_API_KEY',
  ].filter(Boolean);
  if (missing.length) {
    console.error(`[ApexWMS sync] NOT started - missing ${missing.join(', ')} in .env`);
    process.env.WMS_SYNC_ENABLED = 'false';
    return;
  }
  if (!cfg.startDate) {
    console.warn('[ApexWMS sync] WMS_SYNC_START_DATE is not set: ALL past lots in this workspace will be sent.');
  }
  console.log(`[ApexWMS sync] on -> ${cfg.baseUrl} every ${cfg.intervalMs / 1000}s`);
  kickApexWmsSync();
  setInterval(kickApexWmsSync, cfg.intervalMs).unref();
}
