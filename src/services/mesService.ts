import { endSession, getSessionToken } from './authClient';
import type {
  AuditLogEntry,
  BackwardGenealogyResponse,
  BatchCheckAdditionalParam,
  BatchCheckAdditionalReading,
  BatchCheckConditionStatus,
  BatchCheckProductCategory,
  BatchCheckRecord,
  BatchCheckSpec,
  BatchDetail,
  BatchListFilters,
  BatchListPage,
  BatchCategoryCompletionResponse,
  BatchLossRecord,
  BatchSourceType,
  BatchYieldTrendsResponse,
  BomIngredient,
  CalibrationResult,
  CategoryParameterPresetMap,
  FinishedGoodLot,
  FinishedGoodShipment,
  FormulaBOM,
  FormulaMonthCost,
  MaterialPriceRow,
  PriceImportResult,
  PriceImportRow,
  RecostResult,
  LineOperationalStatus,
  MachineParameterSetting,
  MaintenanceType,
  MaterialCategory,
  NormalizedSensorReading,
  ProcessCheckRecord,
  ProductionBatch,
  ProductionLineMachine,
  Material,
  MaterialInput,
  RawMaterialLot,
  RawLotDocType,
  RawLotDocument,
  ReceivingInspectionInput,
  RecipeProcessParameter,
  RolePermissionMatrix,
  RoutingStep,
  SensorAdapterConfig,
  SensorIngestResult,
  SensorMaintenanceLog,
  ThermalSensor,
  UnitOfMeasure,
  UserProfile,
  UserRole,
  WmsConnectorConfig,
  WmsImportResult,
  WorkspaceSnapshot,
} from '../types';

export interface ClosedBatchOverrideInput {
  authorizedOverride?: boolean;
  overrideReason?: string;
}

export const WORKSPACE_SYNC_EVENT = 'kettler:workspace-sync';

export function notifyWorkspaceChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WORKSPACE_SYNC_EVENT));
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSessionToken();
  if (!token) {
    endSession();
    throw new Error('Please sign in again.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  if (res.status === 401) {
    endSession(); // session expired or account disabled: back to the sign-in screen
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = String(data.error);
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function fetchWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
  return apiRequest<WorkspaceSnapshot>('/api/workspace', { method: 'GET' });
}

export async function fetchBatchList(filters: BatchListFilters): Promise<BatchListPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, String(value));
  return apiRequest<BatchListPage>(`/api/batches?${params}`);
}

/** One job order with its complete audit trail, however old it is. */
export async function fetchBatchDetail(batchId: string): Promise<BatchDetail> {
  return apiRequest<BatchDetail>(`/api/batches/${encodeURIComponent(batchId)}`);
}

/** Every job order and finished-goods lot. Large: only for reports, traceability and backup. */
export async function fetchFullHistory(): Promise<{
  batches: ProductionBatch[];
  finishedGoods: FinishedGoodLot[];
}> {
  return apiRequest('/api/history');
}

export async function fetchAllFinishedGoods(): Promise<FinishedGoodLot[]> {
  return (await apiRequest<{ finishedGoods: FinishedGoodLot[] }>('/api/history/finished-goods'))
    .finishedGoods;
}

export async function fetchBatchYieldTrends(
  lineName?: string
): Promise<BatchYieldTrendsResponse> {
  const params =
    lineName && lineName !== 'ALL' ? `?line=${encodeURIComponent(lineName)}` : '';
  return apiRequest<BatchYieldTrendsResponse>(`/api/analytics/yield-trends${params}`, {
    method: 'GET',
  });
}

export async function fetchBatchCategoryCompletion(): Promise<BatchCategoryCompletionResponse> {
  return apiRequest<BatchCategoryCompletionResponse>(
    '/api/analytics/category-completion',
    {
      method: 'GET',
    }
  );
}

export async function updatePlantOptions(payload: {
  productCategories?: string[];
  operationalStatuses?: string[];
}): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/profile/plant-options', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  notifyWorkspaceChanged();
  return res.profile;
}

/** Deletes a preset category (Admin only; not while a formula uses it). */
export async function deleteProductCategory(name: string): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>(
    `/api/profile/product-categories/${encodeURIComponent(name)}`,
    { method: 'DELETE' }
  );
  notifyWorkspaceChanged();
  return res.profile;
}

export async function updateRolePermissions(
  rolePermissions: RolePermissionMatrix
): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/profile/role-permissions', {
    method: 'PATCH',
    body: JSON.stringify({ rolePermissions }),
  });
  notifyWorkspaceChanged();
  return res.profile;
}

export async function updateCategoryParameterPresets(
  categoryParameterPresets: CategoryParameterPresetMap
): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>(
    '/api/profile/category-parameter-presets',
    {
      method: 'PATCH',
      body: JSON.stringify({ categoryParameterPresets }),
    }
  );
  notifyWorkspaceChanged();
  return res.profile;
}

export async function createFormulaVersion(
  _ownerId: string,
  payload: {
    sku: string;
    productName: string;
    category?: string;
    packSize: string;
    shelfLifeDays: number;
    standardBatchSize: number;
    outputUnit: string;
    version: string;
    approvalStatus: 'Draft' | 'Approved';
    isConfidentialOem: boolean;
    oemCustomer: string;
    laborCostPerBatch: number;
    overheadCostPerBatch: number;
    ingredients: BomIngredient[];
    routingSteps: RoutingStep[];
    processParameters?: RecipeProcessParameter[];
  },
  archiveFormulaId?: string
): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/formulas', {
    method: 'POST',
    body: JSON.stringify({ ...payload, archiveFormulaId }),
  });
  notifyWorkspaceChanged();
  return res.id;
}

export async function updateFormulaProcessParameters(
  formulaId: string,
  processParameters: RecipeProcessParameter[],
  category?: string
): Promise<FormulaBOM> {
  const res = await apiRequest<{ formula: FormulaBOM }>(
    `/api/formulas/${encodeURIComponent(formulaId)}/process-parameters`,
    {
      method: 'PATCH',
      body: JSON.stringify({ processParameters, category }),
    }
  );
  notifyWorkspaceChanged();
  return res.formula;
}

/** Deletes one formula version (Admin only; not while a Job Order uses it). */
export async function deleteFormulaVersion(formulaId: string): Promise<void> {
  await apiRequest(`/api/formulas/${encodeURIComponent(formulaId)}`, { method: 'DELETE' });
  notifyWorkspaceChanged();
}

export async function approveFormulaVersion(
  formulaId: string,
  previousApprovedId?: string
): Promise<void> {
  await apiRequest(`/api/formulas/${encodeURIComponent(formulaId)}/approve`, {
    method: 'POST',
    body: JSON.stringify({ previousApprovedId }),
  });
  notifyWorkspaceChanged();
}

/** Uploads one Delivery Order / Invoice / COA file (PDF, PNG or JPEG, max 10 MB) to a raw lot. */
export async function uploadRawLotDocument(
  lotId: string,
  docType: RawLotDocType,
  file: File,
  options: { notify?: boolean } = {}
): Promise<RawLotDocument> {
  const params = new URLSearchParams({ type: docType, name: file.name });
  const res = await apiRequest<{ document: RawLotDocument }>(
    `/api/raw-materials/${encodeURIComponent(lotId)}/documents?${params.toString()}`,
    {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    }
  );
  if (options.notify !== false) notifyWorkspaceChanged();
  return res.document;
}

/** Downloads a lot document so it can be shown or saved. */
export async function fetchRawLotDocumentBlob(docId: string): Promise<Blob> {
  const token = getSessionToken();
  if (!token) {
    endSession();
    throw new Error('Please sign in again.');
  }
  const res = await fetch(`/api/raw-lot-documents/${encodeURIComponent(docId)}/file`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) endSession();
  if (!res.ok) {
    let message = `Could not open the document (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = String(data.error);
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.blob();
}

export async function deleteRawLotDocument(docId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/raw-lot-documents/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export function notifyRawLotDocumentsChanged() {
  notifyWorkspaceChanged();
}

/** Deletes a Job Order (Admin only, before any material is issued). */
export async function deleteJobOrder(batchId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/batches/${encodeURIComponent(batchId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export async function receiveRawMaterialLot(
  _ownerId: string,
  input: {
    /** DO Number. */
    lotNumber: string;
    materialId: string;
    /** As written on the DO; the server converts it to kg / pcs. */
    receivedQty: number;
    receivedUnit: UnitOfMeasure;
    packSize: number | null;
    supplier: string;
    /** Expired date; '' = none. */
    expiryDate: string;
  } & ReceivingInspectionInput
): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/raw-materials', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifyWorkspaceChanged();
  return res.id;
}

export async function replenishRawMaterialLot(
  lot: RawMaterialLot,
  addQty: number
): Promise<void> {
  await apiRequest(`/api/raw-materials/${encodeURIComponent(lot.id)}/replenish`, {
    method: 'POST',
    body: JSON.stringify({ addQty }),
  });
  notifyWorkspaceChanged();
}

export async function adjustRawMaterialLot(
  lotId: string,
  payload: {
    mode: 'add' | 'deduct' | 'set';
    quantity: number;
    lotNumber?: string;
    reorderLevel?: number;
    supplier?: string;
    expiryDate?: string;
    storageZone?: string;
  } & Partial<ReceivingInspectionInput>
): Promise<RawMaterialLot> {
  const res = await apiRequest<{ lot: RawMaterialLot }>(
    `/api/raw-materials/${encodeURIComponent(lotId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  notifyWorkspaceChanged();
  return res.lot;
}

/** Saves the invoice price of a lot (Admin only). Batches that used it are recalculated. */
export async function setLotPrice(
  lotId: string,
  payload: { amount: number; basis: 'unit' | 'pack' | 'total'; invoiceNumber: string }
): Promise<{ lot: RawMaterialLot; updatedBatches: number }> {
  const res = await apiRequest<{ lot: RawMaterialLot; updatedBatches: number }>(
    `/api/raw-materials/${encodeURIComponent(lotId)}/price`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  );
  notifyWorkspaceChanged();
  return res;
}

/** Converts an older lot (e.g. in CTN) to kg / pcs (Admin only). */
export async function convertLotToBaseUnit(
  lotId: string,
  packSize: number | null
): Promise<RawMaterialLot> {
  const res = await apiRequest<{ lot: RawMaterialLot }>(
    `/api/raw-materials/${encodeURIComponent(lotId)}/convert`,
    { method: 'POST', body: JSON.stringify({ packSize }) }
  );
  notifyWorkspaceChanged();
  return res.lot;
}

/** Adds (no id) or updates a material in the Raw Materials & Packaging list (Admin only). */
export async function saveMaterial(input: MaterialInput, materialId?: string): Promise<Material> {
  const res = await apiRequest<{ material: Material }>(
    materialId ? `/api/materials/${encodeURIComponent(materialId)}` : '/api/materials',
    { method: materialId ? 'PATCH' : 'POST', body: JSON.stringify(input) }
  );
  notifyWorkspaceChanged();
  return res.material;
}

export async function deleteMaterial(materialId: string): Promise<void> {
  await apiRequest(`/api/materials/${encodeURIComponent(materialId)}`, { method: 'DELETE' });
  notifyWorkspaceChanged();
}

export async function fetchMaterialPrices(
  year: number
): Promise<{ year: number; firstYear: number; rows: MaterialPriceRow[] }> {
  return apiRequest(`/api/material-prices?year=${year}`);
}

/** Without `confirmed` nothing is saved: the answer says which batches would change. */
export async function setMonthPrice(input: {
  code: string;
  month: string;
  /** Empty = remove the correction. */
  price: string;
  confirmed: boolean;
}): Promise<RecostResult> {
  return apiRequest('/api/material-prices', { method: 'PUT', body: JSON.stringify(input) });
}

export async function importMonthPrices(input: {
  rows: PriceImportRow[];
  confirmed: boolean;
}): Promise<PriceImportResult> {
  return apiRequest('/api/material-prices/import', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchFormulaMonthCost(
  formulaId: string,
  month: string
): Promise<FormulaMonthCost> {
  return apiRequest(`/api/formulas/${encodeURIComponent(formulaId)}/cost?month=${month}`);
}

export async function importMaterials(
  items: MaterialInput[]
): Promise<{ createdCount: number; updatedCount: number; errors: string[] }> {
  const res = await apiRequest<{ createdCount: number; updatedCount: number; errors: string[] }>(
    '/api/materials/import',
    { method: 'POST', body: JSON.stringify({ items }) }
  );
  notifyWorkspaceChanged();
  return res;
}

export async function deleteRawMaterialLot(lotId: string): Promise<void> {
  await apiRequest(`/api/raw-materials/${encodeURIComponent(lotId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export async function createWorkOrder(
  _ownerId: string,
  input: {
    formula: FormulaBOM;
    plannedQty: number;
    plannedDate: string;
    lineName: string;
    equipmentName?: string;
    assignedTeam: string;
    shift?: string;
    plannedStartAt?: string;
    plannedEndAt?: string;
    operators?: string[];
    sourceType: BatchSourceType;
    sourceRef: string;
    existingBatchCount: number;
    batchCheckSpecId?: string;
  }
): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/batches', {
    method: 'POST',
    body: JSON.stringify({
      formulaId: input.formula.id,
      plannedQty: input.plannedQty,
      plannedDate: input.plannedDate,
      lineName: input.lineName,
      equipmentName: input.equipmentName,
      assignedTeam: input.assignedTeam,
      shift: input.shift,
      plannedStartAt: input.plannedStartAt,
      plannedEndAt: input.plannedEndAt,
      operators: input.operators,
      sourceType: input.sourceType,
      sourceRef: input.sourceRef,
      batchCheckSpecId: input.batchCheckSpecId || undefined,
    }),
  });
  notifyWorkspaceChanged();
  return res.id;
}

export async function updateBatchHeader(
  batchId: string,
  input: {
    plannedQty?: number;
    plannedDate?: string;
    sourceType?: BatchSourceType;
    sourceRef?: string;
    lineName?: string;
    equipmentName?: string;
    assignedTeam?: string;
    shift?: string;
    plannedStartAt?: string;
    plannedEndAt?: string;
    actualStartAt?: string;
    actualEndAt?: string;
    operators?: string[];
    packSize?: string;
  } & ClosedBatchOverrideInput
): Promise<ProductionBatch> {
  const res = await apiRequest<{ batch: ProductionBatch }>(
    `/api/batches/${encodeURIComponent(batchId)}/header`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
  notifyWorkspaceChanged();
  return res.batch;
}

export async function runAvailabilityCheck(
  batch: ProductionBatch,
  _formula: FormulaBOM,
  _rawMaterials: RawMaterialLot[]
): Promise<number> {
  const res = await apiRequest<{ shortageCount: number }>(
    `/api/batches/${encodeURIComponent(batch.id)}/check-availability`,
    { method: 'POST' }
  );
  notifyWorkspaceChanged();
  return res.shortageCount;
}

export async function releaseWorkOrder(
  batch: ProductionBatch,
  _existingBatchCount: number
): Promise<void> {
  await apiRequest(`/api/batches/${encodeURIComponent(batch.id)}/release`, { method: 'POST' });
  notifyWorkspaceChanged();
}

export async function allocateMaterialLotToBatch(
  batchId: string,
  payload: {
    rawLotId: string;
    materialCode: string;
    allocatedQtyInBomUnit: number;
    bomUnit: UnitOfMeasure;
  } & ClosedBatchOverrideInput
): Promise<void> {
  await apiRequest(`/api/batches/${encodeURIComponent(batchId)}/allocate-material`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  notifyWorkspaceChanged();
}

export async function issueMaterialLotToBatch(
  batch: ProductionBatch,
  rawLot: RawMaterialLot,
  actualQtyInBomUnit: number,
  requiredQtyInBomUnit: number,
  bomUnit: UnitOfMeasure,
  tolerancePct: number,
  operatorName: string,
  override?: ClosedBatchOverrideInput
): Promise<void> {
  await apiRequest(`/api/batches/${encodeURIComponent(batch.id)}/issue-material`, {
    method: 'POST',
    body: JSON.stringify({
      rawLotId: rawLot.id,
      actualQtyInBomUnit,
      requiredQtyInBomUnit,
      bomUnit,
      tolerancePct,
      operatorName,
      ...(override || {}),
    }),
  });
  notifyWorkspaceChanged();
}

export async function updateIssuedMaterialLotInBatch(
  batchId: string,
  materialCode: string,
  payload: {
    rawLotId: string;
    actualQtyInBomUnit: number;
    requiredQtyInBomUnit: number;
    bomUnit: UnitOfMeasure;
    tolerancePct: number;
    operatorName: string;
  } & ClosedBatchOverrideInput
): Promise<void> {
  await apiRequest(
    `/api/batches/${encodeURIComponent(batchId)}/issued-materials/${encodeURIComponent(materialCode)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  notifyWorkspaceChanged();
}

export async function recordBatchProcessCheck(
  batch: ProductionBatch,
  checkOrList: ProcessCheckRecord | ProcessCheckRecord[],
  override?: ClosedBatchOverrideInput
): Promise<void> {
  const payload = Array.isArray(checkOrList)
    ? { checks: checkOrList, ...(override || {}) }
    : { ...checkOrList, ...(override || {}) };
  await apiRequest(`/api/batches/${encodeURIComponent(batch.id)}/process-checks`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  notifyWorkspaceChanged();
}

export async function updateBatchProcessCheck(
  batchId: string,
  checkId: string,
  check: ProcessCheckRecord,
  override?: ClosedBatchOverrideInput
): Promise<void> {
  await apiRequest(
    `/api/batches/${encodeURIComponent(batchId)}/process-checks/${encodeURIComponent(checkId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ ...check, ...(override || {}) }),
    }
  );
  notifyWorkspaceChanged();
}

export async function deleteBatchProcessCheck(
  batchId: string,
  checkId: string,
  override?: ClosedBatchOverrideInput
): Promise<void> {
  await apiRequest(
    `/api/batches/${encodeURIComponent(batchId)}/process-checks/${encodeURIComponent(checkId)}`,
    {
      method: 'DELETE',
      body: override ? JSON.stringify(override) : undefined,
    }
  );
  notifyWorkspaceChanged();
}

export async function reportBatchOutput(
  batch: ProductionBatch,
  output: {
    lotNumber: string;
    productionDate: string;
    goodQty: number;
    outputMassQty?: number;
    outputMassUnit?: string;
    packSize?: string;
    rejectedQty: number;
    sampleQty: number;
    reworkQty: number;
    byProductQty?: number;
    wasteKg: number;
    lossReasonCodes?: BatchLossRecord[];
    actualEndAt?: string;
  } & ClosedBatchOverrideInput
): Promise<void> {
  await apiRequest(`/api/batches/${encodeURIComponent(batch.id)}/report-output`, {
    method: 'POST',
    body: JSON.stringify(output),
  });
  notifyWorkspaceChanged();
}

export async function startBatchQcReview(batchId: string): Promise<void> {
  await apiRequest(`/api/batches/${encodeURIComponent(batchId)}/qc-review`, {
    method: 'POST',
  });
  notifyWorkspaceChanged();
}

export async function executeQcDecisionAndPostInventory(
  _ownerId: string,
  batch: ProductionBatch,
  _formula: FormulaBOM | undefined,
  decision: 'Passed' | 'Hold' | 'Failed',
  inspector: string,
  notes: string,
  warehouseZone: string,
  ebrQc?: {
    retainedSampleQty?: number;
    retainedSampleCode?: string;
    retainedSampleLocation?: string;
    qcInProcessSummary?: string;
    qcFinalResults?: string;
  } & ClosedBatchOverrideInput
): Promise<string | null> {
  const res = await apiRequest<{ finishedGoodId: string | null }>(
    `/api/batches/${encodeURIComponent(batch.id)}/qc-decision`,
    {
      method: 'POST',
      body: JSON.stringify({
        decision,
        inspector,
        notes,
        warehouseZone,
        ...(ebrQc || {}),
      }),
    }
  );
  notifyWorkspaceChanged();
  return res.finishedGoodId;
}

export async function closeProductionBatch(batchId: string): Promise<void> {
  await apiRequest(`/api/batches/${encodeURIComponent(batchId)}/close`, {
    method: 'POST',
  });
  notifyWorkspaceChanged();
}

export async function fetchBatchAuditLogs(batchId: string): Promise<AuditLogEntry[]> {
  const res = await apiRequest<{ logs: AuditLogEntry[] }>(
    `/api/batches/${encodeURIComponent(batchId)}/audit-logs`,
    { method: 'GET' }
  );
  return res.logs;
}

export async function fetchFinishedGoodGenealogy(
  fgIdOrLotNumber: string
): Promise<BackwardGenealogyResponse> {
  return apiRequest<BackwardGenealogyResponse>(
    `/api/finished-goods/${encodeURIComponent(fgIdOrLotNumber)}/genealogy`,
    { method: 'GET' }
  );
}

export async function recordCustomerShipment(
  fgLot: FinishedGoodLot,
  shipment: FinishedGoodShipment
): Promise<void> {
  await apiRequest(`/api/finished-goods/${encodeURIComponent(fgLot.id)}/shipments`, {
    method: 'POST',
    body: JSON.stringify(shipment),
  });
  notifyWorkspaceChanged();
}

export async function updateThermalSensor(
  sensor: ThermalSensor,
  updates: {
    currentTempC?: number;
    targetTempC?: number;
    minSafeTempC?: number;
    maxSafeTempC?: number;
    humidityPct?: number;
    yieldImpactNote?: string;
  }
): Promise<void> {
  await apiRequest(`/api/sensors/${encodeURIComponent(sensor.id)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  notifyWorkspaceChanged();
}

export async function saveThermalSensor(payload: {
  id?: string;
  sensorCode: string;
  name: string;
  zone: string;
  equipmentType: string;
  linkedLine: string;
  currentTempC: number;
  targetTempC: number;
  minSafeTempC: number;
  maxSafeTempC: number;
  humidityPct?: number;
  yieldImpactNote?: string;
}): Promise<ThermalSensor> {
  const res = await apiRequest<{ sensor: ThermalSensor }>('/api/sensors', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  notifyWorkspaceChanged();
  return res.sensor;
}

export async function deleteThermalSensor(sensorId: string): Promise<void> {
  await apiRequest(`/api/sensors/${encodeURIComponent(sensorId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export async function createSensorMaintenanceLog(
  sensorId: string,
  payload: {
    maintenanceType: MaintenanceType;
    calibrationDate: string;
    nextCalibrationDue: string;
    offsetAdjustmentC: number;
    asFoundTempC: number | null;
    asLeftTempC: number | null;
    verificationResult: CalibrationResult;
    technicianName: string;
    notes: string;
    syncProbeReading?: boolean;
  }
): Promise<SensorMaintenanceLog> {
  const res = await apiRequest<{ log: SensorMaintenanceLog }>(
    `/api/sensors/${encodeURIComponent(sensorId)}/maintenance-logs`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  notifyWorkspaceChanged();
  return res.log;
}

export async function deleteSensorMaintenanceLog(logId: string): Promise<void> {
  await apiRequest(`/api/sensors/maintenance-logs/${encodeURIComponent(logId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export async function saveBatchCheckSpec(payload: {
  id?: string;
  batchId?: string;
  batchNumber: string;
  productName: string;
  productCategory: BatchCheckProductCategory;
  phMin: number | null;
  phMax: number | null;
  awMin: number | null;
  awMax: number | null;
  brixMin: number | null;
  brixMax: number | null;
  additionalParams: BatchCheckAdditionalParam[];
  requirementNotes: string;
}): Promise<BatchCheckSpec> {
  const res = await apiRequest<{ spec: BatchCheckSpec }>('/api/batch-checks/specs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  notifyWorkspaceChanged();
  return res.spec;
}

export async function deleteBatchCheckSpec(specId: string): Promise<void> {
  await apiRequest(`/api/batch-checks/specs/${encodeURIComponent(specId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export async function createBatchCheckRecord(
  specId: string,
  payload: {
    samplingStage: string;
    measuredPh: number | null;
    measuredAw: number | null;
    measuredBrix: number | null;
    phReadings?: number[];
    awReadings?: number[];
    brixReadings?: number[];
    additionalReadings: BatchCheckAdditionalReading[];
    conditionStatus?: BatchCheckConditionStatus | 'Auto';
    inspectorName: string;
    recordedAt?: string;
    notes: string;
  }
): Promise<BatchCheckRecord> {
  const res = await apiRequest<{ record: BatchCheckRecord }>(
    `/api/batch-checks/specs/${encodeURIComponent(specId)}/records`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  notifyWorkspaceChanged();
  return res.record;
}

export async function updateBatchCheckRecord(
  recordId: string,
  payload: {
    specId?: string;
    samplingStage: string;
    measuredPh: number | null;
    measuredAw: number | null;
    measuredBrix: number | null;
    phReadings?: number[];
    awReadings?: number[];
    brixReadings?: number[];
    additionalReadings: BatchCheckAdditionalReading[];
    conditionStatus?: BatchCheckConditionStatus | 'Auto';
    inspectorName: string;
    notes: string;
  }
): Promise<BatchCheckRecord> {
  const res = await apiRequest<{ record: BatchCheckRecord }>(
    `/api/batch-checks/records/${encodeURIComponent(recordId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  notifyWorkspaceChanged();
  return res.record;
}

export async function deleteBatchCheckRecord(recordId: string): Promise<void> {
  await apiRequest(`/api/batch-checks/records/${encodeURIComponent(recordId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export async function saveProductionLine(payload: {
  id?: string;
  lineCode: string;
  lineName: string;
  machineName: string;
  machineModel: string;
  category: string;
  supportedProductTypes: BatchCheckProductCategory[];
  status: LineOperationalStatus;
  batchCapacity: number;
  capacityUnit: string;
  targetTempC: number | null;
  agitatorRpm: number | null;
  pressureBar: number | null;
  fillerSpeedUnitsPerMin: number | null;
  cleaningIntervalHours: number;
  defaultCrew: string;
  linkedSensorCode: string;
  customSettings: MachineParameterSetting[];
  notes: string;
}): Promise<ProductionLineMachine> {
  const res = await apiRequest<{ line: ProductionLineMachine }>(
    '/api/production-lines',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  notifyWorkspaceChanged();
  return res.line;
}

export async function updateProductionLineStatus(
  lineId: string,
  status: LineOperationalStatus
): Promise<ProductionLineMachine> {
  const res = await apiRequest<{ line: ProductionLineMachine }>(
    `/api/production-lines/${encodeURIComponent(lineId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
  notifyWorkspaceChanged();
  return res.line;
}

export async function deleteProductionLine(lineId: string): Promise<void> {
  await apiRequest(`/api/production-lines/${encodeURIComponent(lineId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceChanged();
}

export async function updateSensorAdapterConfig(
  payload: Partial<SensorAdapterConfig>
): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/sensors/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  notifyWorkspaceChanged();
  return res.profile;
}

export async function ingestBatchSensorReadings(
  batchId: string,
  payload: {
    readings: NormalizedSensorReading[];
    mode?: 'auto-save' | 'backfill' | 'file-import' | 'snapshot';
    authorizedOverride?: boolean;
    overrideReason?: string;
  }
): Promise<SensorIngestResult> {
  const res = await apiRequest<SensorIngestResult>(
    `/api/batches/${encodeURIComponent(batchId)}/sensor-readings`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  notifyWorkspaceChanged();
  return res;
}

export async function updateWmsConnectorConfig(
  payload: Partial<WmsConnectorConfig>
): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/profile/wms-config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  notifyWorkspaceChanged();
  return res.profile;
}

export async function importWmsRawMaterials(
  items: Array<Record<string, unknown>>,
  mode: 'set' | 'add' = 'set'
): Promise<WmsImportResult> {
  const res = await apiRequest<WmsImportResult>('/api/wms/import-raw-materials', {
    method: 'POST',
    body: JSON.stringify({ items, mode }),
  });
  notifyWorkspaceChanged();
  return res;
}

export async function importWmsFinishedGoods(
  items: Array<Record<string, unknown>>
): Promise<WmsImportResult> {
  const res = await apiRequest<WmsImportResult>('/api/wms/import-finished-goods', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
  notifyWorkspaceChanged();
  return res;
}

/** Latest saved sensor readings (real values from the database, no simulation). */
export async function fetchSensorsFromSql(): Promise<ThermalSensor[]> {
  const res = await apiRequest<{ sensors: ThermalSensor[] }>('/api/sensors', { method: 'GET' });
  return res.sensors;
}
