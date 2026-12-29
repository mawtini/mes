/**
 * Price of every raw material (per kg) and packaging (per pcs) in every month, and the
 * batch costs that follow from it. Admin only.
 *
 * The price of a month is the first one that exists:
 *   1. the Admin's correction, 2. the latest invoice of that month (raw lot price, by the date
 *   it was received), 3. the imported price list, 4. the last earlier month that has a price.
 * A material without any price up to that month keeps the price of the lot that was used.
 */
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from './index.ts';
import {
  batches,
  formulas,
  materialPrices,
  materials,
  rawMaterials,
} from './schema.ts';
import {
  ForbiddenError,
  makeSafeId,
  recordQtyInLotUnit,
  ValidationError,
  writeAuditLog,
  writeAuditLogs,
  type ActorContext,
  type DbOrTx,
} from './repository.ts';
import {
  baseUnitFor,
  type FormulaMonthCost,
  type MaterialCategory,
  type MaterialPriceRow,
  type MonthPrice,
  type PriceImportResult,
  type PriceImportRow,
  type RecostResult,
} from '../types.ts';
import { areUnitsCompatible, convertQuantity, localTodayIso } from '../utils/units.ts';

type RawLot = typeof rawMaterials.$inferSelect;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const round2 = (n: number) => Number(n.toFixed(2));

function assertAdmin(actor: ActorContext, what: string): void {
  if (actor.role !== 'admin') throw new ForbiddenError(`Only an Admin can ${what}.`);
}

/** Month of an invoice price: when the lot was received. */
export function lotPriceMonth(lot: { receivedDate: string; createdAt: Date }): string {
  const received = lot.receivedDate.slice(0, 7);
  return MONTH.test(received) ? received : lot.createdAt.toISOString().slice(0, 7);
}

/** Month a batch is costed in: when it was produced, or planned while that is not known. */
export function batchPriceMonth(batch: { productionDate: string; plannedDate: string }): string {
  return (batch.productionDate || batch.plannedDate).slice(0, 7);
}
const batchMonthSql = sql`left(coalesce(nullif(${batches.productionDate}, ''), ${batches.plannedDate}), 7)`;

/** Batches from a month on that used one of these materials. */
function usesMaterialsSince(codes: string[], month: string): SQL {
  return sql`(${batchMonthSql} >= ${month} and exists (
    select 1 from jsonb_array_elements(${batches.issuedMaterials}) m
    where lower(m->>'materialCode') in (${sql.join(
      codes.map((c) => sql`${c.toLowerCase()}`),
      sql`, `
    )})))`;
}

class PriceBook {
  private months = new Map<string, Map<string, MonthPrice>>();
  private sorted = new Map<string, string[]>();
  constructor(private categories: Map<string, MaterialCategory>) {}

  add(code: string, price: MonthPrice) {
    const key = code.toLowerCase();
    const byMonth = this.months.get(key) ?? new Map<string, MonthPrice>();
    byMonth.set(price.month, price);
    this.months.set(key, byMonth);
    this.sorted.delete(key);
  }

  own(code: string, month: string): MonthPrice | undefined {
    return this.months.get(code.toLowerCase())?.get(month);
  }

  /** Own price of the month, or the last earlier one. */
  at(code: string, month: string): MonthPrice | undefined {
    const key = code.toLowerCase();
    const byMonth = this.months.get(key);
    if (!byMonth) return undefined;
    let list = this.sorted.get(key);
    if (!list) {
      list = [...byMonth.keys()].sort();
      this.sorted.set(key, list);
    }
    const last = list.filter((m) => m <= month).at(-1);
    return last ? byMonth.get(last) : undefined;
  }

  base(code: string, fallback: string): 'kg' | 'pcs' {
    return baseUnitFor(
      this.categories.get(code.toLowerCase()) ??
        (fallback === 'Packaging' ? 'Packaging' : 'Ingredient')
    );
  }

  firstYear(): string | undefined {
    return [...this.months.values()].flatMap((m) => [...m.keys()]).sort()[0]?.slice(0, 4);
  }
}

/** Prices of the given materials, or of all of them. */
async function loadPriceBook(tx: DbOrTx, ownerId: string, codes?: string[]): Promise<PriceBook> {
  const keys = codes?.map((c) => c.toLowerCase());
  const only = (column: SQL) => (keys ? inArray(column, keys.length ? keys : ['']) : undefined);
  const list = await tx
    .select({ code: materials.code, category: materials.category })
    .from(materials)
    .where(and(eq(materials.ownerId, ownerId), only(sql`lower(${materials.code})`)));
  const lots = await tx
    .select()
    .from(rawMaterials)
    .where(
      and(
        eq(rawMaterials.ownerId, ownerId),
        eq(rawMaterials.pricePending, false),
        sql`${rawMaterials.unitCost} > 0`,
        only(sql`lower(${rawMaterials.materialCode})`)
      )
    );
  const saved = await tx
    .select()
    .from(materialPrices)
    .where(
      and(eq(materialPrices.ownerId, ownerId), only(sql`lower(${materialPrices.materialCode})`))
    );

  const book = new PriceBook(
    new Map(list.map((m) => [m.code.toLowerCase(), m.category as MaterialCategory]))
  );
  for (const row of saved) {
    if (row.importedPrice === null) continue;
    book.add(row.materialCode, {
      month: row.month,
      price: row.importedPrice,
      source: 'import',
      note: `by ${row.updatedBy}`,
    });
  }
  // Oldest first, so the latest invoice of a month is the one that stays.
  const received = (lot: RawLot) => lot.receivedDate || lot.createdAt.toISOString().slice(0, 10);
  lots.sort(
    (a, b) =>
      received(a).localeCompare(received(b)) || a.createdAt.getTime() - b.createdAt.getTime()
  );
  for (const lot of lots) {
    const base = book.base(lot.materialCode, lot.category);
    // e.g. an old lot in CTN that is not converted to kg / pcs yet.
    if (!areUnitsCompatible(lot.unit, base)) continue;
    book.add(lot.materialCode, {
      month: lotPriceMonth(lot),
      price: Number((lot.unitCost / convertQuantity(1, lot.unit, base)).toFixed(6)),
      source: 'invoice',
      note: `${lot.invoiceNumber ? `Invoice ${lot.invoiceNumber}` : `DO ${lot.lotNumber}`}, received ${received(lot)}`,
    });
  }
  for (const row of saved) {
    if (row.manualPrice === null) continue;
    book.add(row.materialCode, {
      month: row.month,
      price: row.manualPrice,
      source: 'manual',
      note: `by ${row.updatedBy}`,
    });
  }
  return book;
}

function lineCost(book: PriceBook, month: string, lot: RawLot, qtyInLotUnit: number): number {
  const base = book.base(lot.materialCode, lot.category);
  const monthPrice = areUnitsCompatible(lot.unit, base)
    ? book.at(lot.materialCode, month)
    : undefined;
  return round2(
    monthPrice
      ? qtyInLotUnit * convertQuantity(1, lot.unit, base) * monthPrice.price
      : qtyInLotUnit * lot.unitCost
  );
}

/** Cost of one issued quantity, at the price of the batch's month. */
export async function issuedMaterialCost(
  tx: DbOrTx,
  ownerId: string,
  batch: { productionDate: string; plannedDate: string },
  lot: RawLot,
  qtyInLotUnit: number
): Promise<number> {
  const book = await loadPriceBook(tx, ownerId, [lot.materialCode]);
  return lineCost(book, batchPriceMonth(batch), lot, qtyInLotUnit);
}

/**
 * Works out the cost of the chosen batches again and saves the ones that change, with their
 * finished goods. Everything that changes a price or a batch's month goes through here.
 */
export async function recostBatches(
  tx: DbOrTx,
  ownerId: string,
  actor: ActorContext,
  which: SQL,
  reason: string
): Promise<RecostResult> {
  const result: RecostResult = { updatedBatches: 0, updatedLots: 0, costBefore: 0, costAfter: 0 };
  const rows = await tx
    .select({
      id: batches.id,
      productionDate: batches.productionDate,
      plannedDate: batches.plannedDate,
      issuedMaterials: batches.issuedMaterials,
      materialCost: batches.materialCost,
      laborCost: batches.laborCost,
      overheadCost: batches.overheadCost,
      unitCost: batches.unitCost,
      goodQty: batches.goodQty,
      plannedQty: batches.plannedQty,
    })
    .from(batches)
    .where(and(eq(batches.ownerId, ownerId), which))
    .orderBy(batches.id)
    .for('update');
  const lotIds = [...new Set(rows.flatMap((b) => b.issuedMaterials.map((m) => m.lotId)))];
  if (lotIds.length === 0) return result;

  const lots = new Map<string, RawLot>();
  for (let i = 0; i < lotIds.length; i += 1000) {
    const chunk = await tx
      .select()
      .from(rawMaterials)
      .where(
        and(eq(rawMaterials.ownerId, ownerId), inArray(rawMaterials.id, lotIds.slice(i, i + 1000)))
      );
    for (const lot of chunk) lots.set(lot.id, lot);
  }
  const book = await loadPriceBook(tx, ownerId, [
    ...new Set([...lots.values()].map((l) => l.materialCode.toLowerCase())),
  ]);

  const changes: {
    id: string;
    issued: (typeof rows)[number]['issuedMaterials'];
    material_cost: number;
    unit_cost: number;
    old: { materialCost: number; unitCost: number };
  }[] = [];
  for (const batch of rows) {
    const month = batchPriceMonth(batch);
    const issuedMaterials = batch.issuedMaterials.map((m) => {
      const lot = lots.get(m.lotId);
      if (!lot) return m; // the lot no longer exists: keep the cost it had
      return { ...m, cost: lineCost(book, month, lot, recordQtyInLotUnit(m.actualQty, m.unit, lot)) };
    });
    const materialCost = round2(issuedMaterials.reduce((sum, m) => sum + m.cost, 0));
    if (materialCost === batch.materialCost) continue;
    const totalCost = materialCost + batch.laborCost + batch.overheadCost;
    const denominator = batch.goodQty > 0 ? batch.goodQty : batch.plannedQty;
    const unitCost = denominator > 0 ? round2(totalCost / denominator) : 0;

    changes.push({
      id: batch.id,
      issued: issuedMaterials,
      material_cost: materialCost,
      unit_cost: unitCost,
      old: { materialCost: batch.materialCost, unitCost: batch.unitCost },
    });
    result.updatedBatches++;
    result.costBefore = round2(result.costBefore + batch.materialCost);
    result.costAfter = round2(result.costAfter + materialCost);
  }

  // Saved in groups: one price can change thousands of batches.
  for (let i = 0; i < changes.length; i += 500) {
    const chunk = changes.slice(i, i + 500);
    const values = sql`jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb)
      as v(id text, issued jsonb, material_cost float8, unit_cost float8)`;
    await tx.execute(sql`
      update batches b
      set issued_materials = v.issued, material_cost = v.material_cost, unit_cost = v.unit_cost,
          updated_at = now()
      from ${values} where b.id = v.id`);
    // Clearing the hash makes the ApexWMS sync send the lot again with its new cost.
    const lotsChanged = await tx.execute(sql`
      update finished_goods f
      set unit_cost = v.unit_cost, wms_synced_hash = null, updated_at = now()
      from ${values}
      where f.batch_id = v.id and f.owner_id = ${ownerId} and f.unit_cost <> v.unit_cost`);
    result.updatedLots += lotsChanged.rowCount ?? 0;
    await writeAuditLogs(
      tx,
      chunk.map((c) => ({
        ownerId,
        actor,
        action: 'UPDATE_MATERIAL_PRICE',
        entityType: 'batch',
        entityId: c.id,
        batchId: c.id,
        oldValue: c.old,
        newValue: { materialCost: c.material_cost, unitCost: c.unit_cost },
        reason,
      }))
    );
  }
  return result;
}

/** After one batch got a new production or planned date. */
export async function recostBatch(
  tx: DbOrTx,
  ownerId: string,
  batchId: string,
  actor: ActorContext
): Promise<void> {
  await recostBatches(tx, ownerId, actor, eq(batches.id, batchId), 'Cost at the prices of its month');
}

/** After a raw lot's price, date, unit or existence changed. */
export async function recostForLot(
  tx: DbOrTx,
  ownerId: string,
  lot: { id: string; materialCode: string; lotNumber: string },
  fromMonth: string,
  actor: ActorContext
): Promise<RecostResult> {
  return recostBatches(
    tx,
    ownerId,
    actor,
    sql`(${batches.issuedMaterials} @> ${JSON.stringify([{ lotId: lot.id }])}::jsonb or ${usesMaterialsSince([lot.materialCode], fromMonth)})`,
    `Price of ${lot.materialCode} changed (DO ${lot.lotNumber})`
  );
}

export async function recostForMaterials(
  tx: DbOrTx,
  ownerId: string,
  codes: string[],
  fromMonth: string,
  actor: ActorContext,
  reason: string
): Promise<RecostResult> {
  if (codes.length === 0) {
    return { updatedBatches: 0, updatedLots: 0, costBefore: 0, costAfter: 0 };
  }
  return recostBatches(tx, ownerId, actor, usesMaterialsSince(codes, fromMonth), reason);
}

/** Runs a change; without `confirmed` it only reports what would happen and undoes it. */
async function previewOrSave<T>(confirmed: boolean, work: (tx: DbOrTx) => Promise<T>): Promise<T> {
  class Undo extends Error {
    constructor(readonly result: T) {
      super('preview');
    }
  }
  try {
    return await db.transaction(async (tx) => {
      const result = await work(tx);
      if (!confirmed) throw new Undo(result);
      return result;
    });
  } catch (error) {
    if (error instanceof Undo) return error.result;
    throw error;
  }
}

export async function getMaterialPricesDb(
  ownerId: string,
  yearInput: unknown,
  actor: ActorContext
): Promise<{ year: number; firstYear: number; rows: MaterialPriceRow[] }> {
  assertAdmin(actor, 'see the monthly prices');
  const thisMonth = localTodayIso().slice(0, 7);
  const year = Number(yearInput) || Number(thisMonth.slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ValidationError('Choose a valid year.');
  }
  const [list, book] = await Promise.all([
    db.select().from(materials).where(eq(materials.ownerId, ownerId)).orderBy(materials.code),
    loadPriceBook(db, ownerId),
  ]);
  return {
    year,
    firstYear: Number(book.firstYear() ?? year),
    rows: list.map((m) => ({
      code: m.code,
      name: m.name,
      category: m.category as MaterialCategory,
      materialType: m.materialType,
      unit: baseUnitFor(m.category as MaterialCategory),
      previous: book.at(m.code, `${year - 1}-12`) ?? null,
      months: Array.from({ length: 12 }, (_, i) => {
        const month = `${year}-${String(i + 1).padStart(2, '0')}`;
        // Months that have not started only show a price that was entered for them.
        return (month > thisMonth ? book.own(m.code, month) : book.at(m.code, month)) ?? null;
      }),
    })),
  };
}

/** The Admin's correction of one month. An empty price takes the correction away. */
export async function setMonthPriceDb(
  ownerId: string,
  input: { code?: unknown; month?: unknown; price?: unknown; confirmed?: unknown },
  actor: ActorContext
): Promise<RecostResult> {
  assertAdmin(actor, 'change the monthly prices');
  const month = String(input.month ?? '');
  if (!MONTH.test(month)) throw new ValidationError('Choose a valid month.');
  const empty = input.price === null || String(input.price ?? '').trim() === '';
  const price = empty ? null : Number(input.price);
  if (price !== null && !(Number.isFinite(price) && price > 0)) {
    throw new ValidationError('The price must be more than 0.');
  }
  return previewOrSave(input.confirmed === true, async (tx) => {
    const [material] = await tx
      .select()
      .from(materials)
      .where(
        and(
          eq(materials.ownerId, ownerId),
          sql`lower(${materials.code}) = ${String(input.code ?? '').trim().toLowerCase()}`
        )
      );
    if (!material) throw new ValidationError('This material is not in Raw Materials & Packaging.');
    const old = (await loadPriceBook(tx, ownerId, [material.code])).own(material.code, month);
    await savePrices(tx, ownerId, [{ code: material.code, month, manualPrice: price }], actor);
    const change = price === null ? 'correction removed' : `set to ${price}`;
    const reason = `Price of ${material.code} for ${month} ${change}`;
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'SET_MONTH_PRICE',
      entityType: 'material',
      entityId: material.id,
      oldValue: { month, price: old?.price ?? null, source: old?.source ?? null },
      newValue: { month, manualPrice: price },
      reason,
    });
    return recostForMaterials(tx, ownerId, [material.code], month, actor, reason);
  });
}

type PriceEntry = { code: string; month: string } & (
  | { manualPrice: number | null }
  | { importedPrice: number }
);

async function savePrices(
  tx: DbOrTx,
  ownerId: string,
  entries: PriceEntry[],
  actor: ActorContext
): Promise<void> {
  const updatedBy = (actor.name || 'Admin').slice(0, 100);
  for (const { code, month, ...price } of entries) {
    await tx
      .insert(materialPrices)
      .values({ id: makeSafeId('mpr'), ownerId, materialCode: code, month, updatedBy, ...price })
      .onConflictDoUpdate({
        target: [materialPrices.ownerId, materialPrices.materialCode, materialPrices.month],
        set: { ...price, updatedBy, updatedAt: new Date() },
      });
  }
}

/** Price list of a year (the RAWMATERIAL sheet). Corrections and invoice prices stay in front. */
export async function importMonthPricesDb(
  ownerId: string,
  input: { rows?: unknown; confirmed?: unknown },
  actor: ActorContext
): Promise<PriceImportResult> {
  assertAdmin(actor, 'import prices');
  const rows = (Array.isArray(input.rows) ? input.rows : []) as PriceImportRow[];
  if (rows.length === 0) throw new ValidationError('There are no prices to import.');
  if (rows.length > 3000) throw new ValidationError('Import at most 3000 materials at once.');
  return previewOrSave(input.confirmed === true, async (tx) => {
    const list = await tx.select().from(materials).where(eq(materials.ownerId, ownerId));
    const byCode = new Map(list.map((m) => [m.code.toLowerCase(), m]));
    const unknownCodes: string[] = [];
    const entries: PriceEntry[] = [];
    const codes: string[] = [];
    for (const row of rows) {
      const code = String(row?.code ?? '').trim();
      const material = byCode.get(code.toLowerCase());
      if (!material) {
        unknownCodes.push(code.slice(0, 40));
        continue;
      }
      for (const [month, value] of Object.entries(row.prices ?? {})) {
        const price = Number(value);
        if (!MONTH.test(month) || !(Number.isFinite(price) && price > 0)) {
          throw new ValidationError(`${code}: the price for ${month.slice(0, 10)} is not valid.`);
        }
        entries.push({ code: material.code, month, importedPrice: price });
      }
      codes.push(material.code);
    }
    if (entries.length === 0) {
      throw new ValidationError(
        'None of these materials are in Raw Materials & Packaging. Import the materials list first.'
      );
    }
    await savePrices(tx, ownerId, entries, actor);
    const firstMonth = entries.map((e) => e.month).sort()[0];
    const recost = await recostForMaterials(
      tx,
      ownerId,
      codes,
      firstMonth,
      actor,
      'Monthly price list imported'
    );
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'IMPORT_MONTH_PRICES',
      entityType: 'material',
      entityId: ownerId,
      newValue: { materials: codes.length, prices: entries.length, ...recost },
    });
    return { ...recost, materials: codes.length, prices: entries.length, unknownCodes };
  });
}

/** What one standard batch of a formula costs at the prices of a month. */
export async function getFormulaMonthCostDb(
  ownerId: string,
  formulaId: string,
  monthInput: unknown,
  actor: ActorContext
): Promise<FormulaMonthCost> {
  assertAdmin(actor, 'see the formula costs');
  const month = String(monthInput ?? '');
  if (!MONTH.test(month)) throw new ValidationError('Choose a valid month.');
  const [formula] = await db
    .select()
    .from(formulas)
    .where(and(eq(formulas.id, formulaId), eq(formulas.ownerId, ownerId)));
  if (!formula) throw new ValidationError('Formula not found.');
  const book = await loadPriceBook(
    db,
    ownerId,
    formula.ingredients.map((i) => i.materialCode)
  );
  const lines = formula.ingredients.map((i) => {
    const base = book.base(i.materialCode, i.category);
    const price = areUnitsCompatible(i.unit, base) ? book.at(i.materialCode, month) : undefined;
    return {
      code: i.materialCode,
      name: i.materialName,
      quantity: i.quantityPerBatch,
      unit: i.unit,
      priceUnit: base,
      price: price?.price ?? null,
      priceMonth: price?.month ?? null,
      cost: price
        ? round2(i.quantityPerBatch * convertQuantity(1, i.unit, base) * price.price)
        : null,
    };
  });
  const materialCost = round2(lines.reduce((sum, l) => sum + (l.cost ?? 0), 0));
  const cartons = formula.ingredients.filter(
    (i) => i.category === 'Packaging' && /\b(ctn|carton)/i.test(`${i.materialCode} ${i.materialName}`)
  );
  return {
    month,
    lines,
    materialCost,
    laborCost: formula.laborCostPerBatch,
    overheadCost: formula.overheadCostPerBatch,
    totalCost: round2(materialCost + formula.laborCostPerBatch + formula.overheadCostPerBatch),
    outputQty: formula.standardBatchSize,
    outputUnit: formula.outputUnit,
    // Only when it is clear which line is the carton the product ships in.
    cartonQty: cartons.length === 1 ? cartons[0].quantityPerBatch : null,
  };
}
