/**
 * Raw Materials & Packaging list, lot prices and unit conversion. All Admin only.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { batches, formulas, materials, rawMaterials } from './schema.ts';
import {
  applyLotUnitCost,
  cleanText,
  ForbiddenError,
  makeSafeId,
  ValidationError,
  writeAuditLog,
  type ActorContext,
  type DbOrTx,
} from './repository.ts';
import {
  baseUnitFor,
  normalizeUnit,
  type Material,
  type MaterialCategory,
  type MaterialInput,
  type MaterialPackSize,
  type RawMaterialLot,
} from '../types.ts';
import { areUnitsCompatible, convertQuantity } from '../utils/units.ts';
import { lotPriceMonth, recostForLot } from './materialPrices.ts';

function assertAdmin(actor: ActorContext, what: string): void {
  if (actor.role !== 'admin') throw new ForbiddenError(`Only an Admin can ${what}.`);
}

function cleanPackSizes(raw: unknown, category: MaterialCategory): MaterialPackSize[] {
  const base = baseUnitFor(category);
  const result: MaterialPackSize[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const unit = normalizeUnit(item?.unit);
    const quantity = Number(item?.quantity);
    if (!unit) throw new ValidationError('Every pack size needs a unit (e.g. BOX, BAG).');
    if (areUnitsCompatible(unit, base)) {
      throw new ValidationError(`${unit} can't be a pack size: ${base} is converted by itself.`);
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new ValidationError(`Enter how many ${base} are in 1 ${unit}.`);
    }
    if (!result.some((p) => p.unit === unit && p.quantity === quantity)) {
      result.push({ unit, quantity });
    }
  }
  if (result.length > 20) throw new ValidationError('A material can have up to 20 pack sizes.');
  return result;
}

function cleanMaterial(input: MaterialInput) {
  const code = cleanText(input.code, 40);
  const name = cleanText(input.name, 120);
  if (!code) throw new ValidationError('Material Code is required.');
  if (!name) throw new ValidationError('Name is required.');
  if (input.category !== 'Ingredient' && input.category !== 'Packaging') {
    throw new ValidationError('Choose Raw Material or Packaging.');
  }
  return {
    code,
    name,
    category: input.category,
    materialType: cleanText(input.materialType, 60),
    packSizes: cleanPackSizes(input.packSizes, input.category),
  };
}

async function findByCode(tx: DbOrTx, ownerId: string, code: string) {
  const [row] = await tx
    .select()
    .from(materials)
    .where(and(eq(materials.ownerId, ownerId), sql`lower(${materials.code}) = ${code.toLowerCase()}`));
  return row;
}

/** Lots and formulas that use a material code. */
async function findUsage(tx: DbOrTx, ownerId: string, code: string) {
  const lots = await tx
    .select({ lotNumber: rawMaterials.lotNumber, available: rawMaterials.quantityAvailable })
    .from(rawMaterials)
    .where(
      and(
        eq(rawMaterials.ownerId, ownerId),
        sql`lower(${rawMaterials.materialCode}) = ${code.toLowerCase()}`
      )
    );
  const boms = (
    await tx
      .select({
        sku: formulas.sku,
        version: formulas.version,
        status: formulas.approvalStatus,
        ingredients: formulas.ingredients,
      })
      .from(formulas)
      .where(eq(formulas.ownerId, ownerId))
  ).filter((f) => f.ingredients.some((i) => i.materialCode.toLowerCase() === code.toLowerCase()));
  return { lots, boms };
}

export async function createMaterialDb(
  ownerId: string,
  input: MaterialInput,
  actor: ActorContext
): Promise<Material> {
  assertAdmin(actor, 'add materials');
  const values = cleanMaterial(input);
  return db.transaction(async (tx) => {
    if (await findByCode(tx, ownerId, values.code)) {
      throw new ValidationError(`${values.code} is already in the list.`);
    }
    const [created] = await tx
      .insert(materials)
      .values({ id: makeSafeId('mat'), ownerId, ...values })
      .returning();
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'CREATE_MATERIAL',
      entityType: 'material',
      entityId: created.id,
      newValue: values,
    });
    return created as unknown as Material;
  });
}

export async function updateMaterialDb(
  ownerId: string,
  materialId: string,
  input: MaterialInput,
  actor: ActorContext
): Promise<Material> {
  assertAdmin(actor, 'edit materials');
  const values = cleanMaterial(input);
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(materials)
      .where(and(eq(materials.id, materialId), eq(materials.ownerId, ownerId)))
      .for('update');
    if (!existing) throw new ValidationError('Material not found. It may have been deleted.');

    if (values.code !== existing.code || values.category !== existing.category) {
      const { lots, boms } = await findUsage(tx, ownerId, existing.code);
      if (lots.length > 0 || boms.length > 0) {
        throw new ValidationError(
          `${existing.code} is used by ${lots.length} lot(s) and ${boms.length} formula version(s), so its code and category can't change.`
        );
      }
      const clash = await findByCode(tx, ownerId, values.code);
      if (clash && clash.id !== materialId) {
        throw new ValidationError(`${values.code} is already in the list.`);
      }
    }
    const [updated] = await tx
      .update(materials)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(materials.id, materialId))
      .returning();
    if (values.name !== existing.name) {
      // Lots show the corrected name too. Pack size changes never touch lots already received.
      await tx
        .update(rawMaterials)
        .set({ materialName: values.name, updatedAt: new Date() })
        .where(and(eq(rawMaterials.ownerId, ownerId), eq(rawMaterials.materialCode, existing.code)));
    }
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'UPDATE_MATERIAL',
      entityType: 'material',
      entityId: materialId,
      oldValue: {
        code: existing.code,
        name: existing.name,
        category: existing.category,
        materialType: existing.materialType,
        packSizes: existing.packSizes,
      },
      newValue: values,
    });
    return updated as unknown as Material;
  });
}

export async function deleteMaterialDb(
  ownerId: string,
  materialId: string,
  actor: ActorContext
): Promise<void> {
  assertAdmin(actor, 'delete materials');
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(materials)
      .where(and(eq(materials.id, materialId), eq(materials.ownerId, ownerId)))
      .for('update');
    if (!existing) throw new ValidationError('Material not found. It may already be deleted.');
    const { lots, boms } = await findUsage(tx, ownerId, existing.code);
    const inStock = lots.filter((l) => l.available > 0);
    const activeBoms = boms.filter((b) => b.status !== 'Archived');
    if (inStock.length > 0) {
      throw new ValidationError(
        `Cannot delete ${existing.code}: ${inStock.length} lot(s) still have stock.`
      );
    }
    if (activeBoms.length > 0) {
      const list = activeBoms.slice(0, 5).map((b) => `${b.sku} ${b.version}`).join(', ');
      throw new ValidationError(
        `Cannot delete ${existing.code}: used in ${activeBoms.length} formula(s) (${list}${
          activeBoms.length > 5 ? ', …' : ''
        }).`
      );
    }
    await tx.delete(materials).where(eq(materials.id, materialId));
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'DELETE_MATERIAL',
      entityType: 'material',
      entityId: materialId,
      oldValue: existing,
      newValue: null,
    });
  });
}

/** Adds new materials; for codes already in the list, updates the name and adds pack sizes. */
export async function importMaterialsDb(
  ownerId: string,
  items: MaterialInput[],
  actor: ActorContext
): Promise<{ createdCount: number; updatedCount: number; errors: string[] }> {
  assertAdmin(actor, 'import materials');
  if (!Array.isArray(items) || items.length === 0) {
    throw new ValidationError('There are no materials to import.');
  }
  if (items.length > 2000) throw new ValidationError('Import at most 2000 materials at once.');
  return db.transaction(async (tx) => {
    const existingRows = await tx.select().from(materials).where(eq(materials.ownerId, ownerId));
    const byCode = new Map(existingRows.map((m) => [m.code.toLowerCase(), m]));
    let createdCount = 0;
    let updatedCount = 0;
    const errors: string[] = [];
    for (const item of items) {
      let values: ReturnType<typeof cleanMaterial>;
      try {
        values = cleanMaterial(item);
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        errors.push(`${cleanText(item?.code, 40) || '(no code)'}: ${error.message}`);
        continue;
      }
      const existing = byCode.get(values.code.toLowerCase());
      if (!existing) {
        const [created] = await tx
          .insert(materials)
          .values({ id: makeSafeId('mat'), ownerId, ...values })
          .returning();
        byCode.set(values.code.toLowerCase(), created);
        createdCount++;
        continue;
      }
      if (existing.category !== values.category) {
        errors.push(`${existing.code}: already in the list with a different category.`);
        continue;
      }
      const packSizes = cleanPackSizes(
        [...existing.packSizes, ...values.packSizes],
        values.category
      );
      await tx
        .update(materials)
        .set({
          name: values.name,
          materialType: values.materialType || existing.materialType,
          packSizes,
          updatedAt: new Date(),
        })
        .where(eq(materials.id, existing.id));
      if (values.name !== existing.name) {
        await tx
          .update(rawMaterials)
          .set({ materialName: values.name, updatedAt: new Date() })
          .where(
            and(eq(rawMaterials.ownerId, ownerId), eq(rawMaterials.materialCode, existing.code))
          );
      }
      updatedCount++;
    }
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'IMPORT_MATERIALS',
      entityType: 'material',
      entityId: ownerId,
      newValue: { createdCount, updatedCount, errorCount: errors.length },
    });
    return { createdCount, updatedCount, errors };
  });
}

async function lockLot(tx: DbOrTx, ownerId: string, lotId: string) {
  const [lot] = await tx
    .select()
    .from(rawMaterials)
    .where(and(eq(rawMaterials.id, lotId), eq(rawMaterials.ownerId, ownerId)))
    .for('update');
  if (!lot) throw new ValidationError('Raw material lot not found.');
  return lot;
}

/** Saves the price from the invoice, and recalculates batches that already used the lot. */
export async function setLotPriceDb(
  ownerId: string,
  lotId: string,
  input: { amount: number; basis: 'unit' | 'pack' | 'total'; invoiceNumber?: string },
  actor: ActorContext
): Promise<{ lot: RawMaterialLot; updatedBatches: number }> {
  assertAdmin(actor, 'enter prices');
  const amount = Number(input.amount);
  if (String(input.amount ?? '').trim() === '' || !Number.isFinite(amount) || amount < 0) {
    throw new ValidationError('Price must be 0 or more.');
  }
  return db.transaction(async (tx) => {
    const lot = await lockLot(tx, ownerId, lotId);
    let divisor = 1;
    if (input.basis === 'pack') divisor = lot.packSize ?? 0;
    else if (input.basis === 'total') divisor = lot.quantityInitial;
    else if (input.basis !== 'unit') throw new ValidationError('Choose what the price is for.');
    if (!(divisor > 0)) throw new ValidationError('This lot has no pack size to divide by.');
    const unitCost = Number((amount / divisor).toFixed(6));
    const invoiceNumber = cleanText(input.invoiceNumber, 64);

    await tx.update(rawMaterials).set({ invoiceNumber }).where(eq(rawMaterials.id, lotId));
    const updatedBatches = await applyLotUnitCost(tx, ownerId, lot, unitCost, actor);
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'SET_LOT_PRICE',
      entityType: 'raw_material',
      entityId: lotId,
      oldValue: {
        unitCost: lot.unitCost,
        pricePending: lot.pricePending,
        invoiceNumber: lot.invoiceNumber,
      },
      newValue: { unitCost, invoiceNumber, updatedBatches },
      reason: `Price for ${lot.materialCode} (DO ${lot.lotNumber}): ${unitCost} per ${lot.unit}`,
    });
    const [updated] = await tx.select().from(rawMaterials).where(eq(rawMaterials.id, lotId));
    return { lot: updated as unknown as RawMaterialLot, updatedBatches };
  });
}

/**
 * Converts a lot received before the materials list existed (e.g. 5 CTN) to kg / pcs.
 * The stock value stays the same.
 */
export async function convertLotToBaseUnitDb(
  ownerId: string,
  lotId: string,
  packSize: number | null,
  actor: ActorContext
): Promise<RawMaterialLot> {
  assertAdmin(actor, 'convert lots');
  return db.transaction(async (tx) => {
    const lot = await lockLot(tx, ownerId, lotId);
    const material = await findByCode(tx, ownerId, lot.materialCode);
    if (!material) {
      throw new ValidationError(`Add ${lot.materialCode} to Raw Materials & Packaging first.`);
    }
    const base = baseUnitFor(material.category as MaterialCategory);
    if (lot.unit === base && lot.materialCode === material.code) {
      throw new ValidationError(`This lot is already in ${base}.`);
    }
    const factor = areUnitsCompatible(lot.unit, base)
      ? convertQuantity(1, lot.unit, base)
      : material.packSizes.find(
          (p) => p.unit === normalizeUnit(lot.unit) && p.quantity === Number(packSize)
        )?.quantity;
    if (!factor) {
      throw new ValidationError(
        `Set how many ${base} are in 1 ${lot.unit} for ${material.code} first.`
      );
    }

    // A batch in progress counts its reserved and issued quantities in the old unit.
    const openBatches = await tx
      .select({
        batchNumber: batches.batchNumber,
        allocated: batches.allocatedMaterials,
        issued: batches.issuedMaterials,
      })
      .from(batches)
      .where(and(eq(batches.ownerId, ownerId), sql`${batches.status} <> 'Closed'`));
    const inUse = openBatches.find(
      (b) => b.allocated.some((m) => m.lotId === lotId) || b.issued.some((m) => m.lotId === lotId)
    );
    if (inUse) {
      throw new ValidationError(
        `Batch ${inUse.batchNumber} is using this lot. Close the batch first, then convert the lot.`
      );
    }

    const scale = (qty: number) => Number((qty * factor).toFixed(3));
    const next = {
      materialCode: material.code,
      materialName: material.name,
      category: material.category,
      unit: base,
      quantityInitial: scale(lot.quantityInitial),
      quantityAvailable: scale(lot.quantityAvailable),
      quantityAllocated: scale(lot.quantityAllocated),
      reorderLevel: scale(lot.reorderLevel),
      unitCost: Number((lot.unitCost / factor).toFixed(6)),
      receivedQty: lot.receivedQty ?? lot.quantityInitial,
      receivedUnit: lot.receivedUnit || normalizeUnit(lot.unit),
      packSize: lot.packSize ?? factor,
    };
    const [updated] = await tx
      .update(rawMaterials)
      .set({ ...next, updatedAt: new Date() })
      .where(eq(rawMaterials.id, lotId))
      .returning();
    await writeAuditLog(tx, {
      ownerId,
      actor,
      action: 'CONVERT_LOT_UNIT',
      entityType: 'raw_material',
      entityId: lotId,
      oldValue: {
        materialCode: lot.materialCode,
        unit: lot.unit,
        quantityAvailable: lot.quantityAvailable,
        unitCost: lot.unitCost,
      },
      newValue: {
        materialCode: next.materialCode,
        unit: next.unit,
        quantityAvailable: next.quantityAvailable,
        unitCost: next.unitCost,
      },
      reason: `Converted lot ${lot.lotNumber}: 1 ${lot.unit} = ${factor} ${base}`,
    });
    // In kg / pcs its price counts as a monthly price.
    if (!updated.pricePending && updated.unitCost > 0) {
      await recostForLot(tx, ownerId, updated, lotPriceMonth(updated), actor);
    }
    return updated as unknown as RawMaterialLot;
  });
}
