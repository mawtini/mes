export type UserRole = 'operator' | 'supervisor' | 'qc' | 'manager' | 'admin';

export type MesFeatureKey =
  | 'viewConfidentialOem'
  | 'manageFormulasBom'
  | 'planReleaseJobOrders'
  | 'executeBatchSteps'
  | 'qcSignOff'
  | 'overrideClosedBatch'
  | 'manageInventoryWms'
  | 'configureSensors'
  | 'manageRolesAccess';

export type RolePermissionMatrix = Record<UserRole, Record<MesFeatureKey, boolean>>;

export type CategoryParameterPresetMap = Record<string, RecipeProcessParameter[]>;

/** Units the MES knows; mass and volume units convert (kg↔g, L↔ml). */
export type KnownUnit =
  | 'kg'
  | 'g'
  | 'L'
  | 'ml'
  | 'pcs'
  | 'CTN'
  | 'BAG'
  | 'TANK'
  | 'PKT'
  | 'PAIL'
  | 'METER';

/** Unit is typed by staff; known units are tidied by normalizeUnit(). */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export type UnitOfMeasure = KnownUnit | (string & {});

/** Units suggested in the unit textboxes (receiving form, BOM editor). */
export const UNITS_OF_MEASURE: KnownUnit[] = [
  'kg',
  'g',
  'L',
  'ml',
  'pcs',
  'CTN',
  'BAG',
  'TANK',
  'PKT',
  'PAIL',
  'METER',
];

export type FormulaApprovalStatus = 'Draft' | 'Approved' | 'Archived';

export type MaterialCategory = 'Ingredient' | 'Packaging';

export type RawLotStatus = 'Available' | 'Low' | 'Depleted' | 'Expired';

export type BatchStatus =
  | 'Planned'
  | 'Released'
  | 'In Progress'
  | 'Completed'
  | 'QC Review'
  | 'QC Hold'
  | 'Closed';

export type BatchSourceType = 'Sales Demand' | 'Low Stock Alert' | 'OEM Request';

export type QcStatus = 'Pending' | 'Passed' | 'Hold' | 'Failed';

export type ReadingSource = 'Manual' | 'Sensor';

export type SensorStatus = 'Nominal' | 'Warning' | 'Excursion';

export type ActiveTab =
  | 'overview'
  | 'batches'
  | 'inventory'
  | 'materials'
  | 'prices'
  | 'batch-check'
  | 'lines-machines'
  | 'formulas'
  | 'traceability'
  | 'reports';

export type SensorAdapterMode = 'simulator' | 'rest' | 'mqtt' | 'file';

export interface SensorAdapterConfig {
  masterEnabled: boolean;
  adapterMode: SensorAdapterMode;
  perLineEnabled: Record<string, boolean>;
  pollingIntervalSec: number;
  saveIntervalSec: number;
  gatewayUrl: string;
  backfillUrl: string;
  mqttWsUrl: string;
  mqttTopic: string;
  offlineAlarmThresholdSec: number;
  autoBackfillOnOpen: boolean;
}

export interface NormalizedSensorReading {
  id: string;
  timestamp: string; // ISO string from gateway or adapter
  readingTime: string; // HH:mm or HH:mm:ss
  lineName: string;
  sensorCode: string;
  tempC: number | null;
  brix: number | null;
  ph: number | null;
  viscosityCp: number | null;
  weightKg: number | null;
  speedRpm: number | null;
  pressureBar: number | null;
  source: 'Sensor';
  adapter: SensorAdapterMode;
}

export interface SensorIngestResult {
  insertedCount: number;
  skippedDuplicateCount: number;
  skippedManualCount: number;
  totalEvaluated: number;
}

export interface WmsConnectorConfig {
  enabled: boolean; // Switched OFF by default
  baseUrl: string;
  rawMaterialsPath: string;
  finishedGoodsPath: string;
  timeoutMs: number;
  autoPushFgOnQcPass: boolean;
  lastSyncAt?: string;
}

export interface WmsImportResult {
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errors: string[];
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  plantName: string;
  productCategories?: string[];
  operationalStatuses?: string[];
  rolePermissions?: RolePermissionMatrix;
  categoryParameterPresets?: CategoryParameterPresetMap;
  sensorConfig?: SensorAdapterConfig;
  wmsConfig?: WmsConnectorConfig;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

/** Most BOM lines one formula can have. */
export const MAX_BOM_LINES = 100;

export interface BomIngredient {
  materialCode: string;
  materialName: string;
  anonymizedCode: string;
  category: MaterialCategory;
  quantityPerBatch: number;
  unit: UnitOfMeasure;
  tolerancePct: number;
}

export interface RoutingStep {
  stepNumber: number;
  name: string;
  targetDurationMin: number;
  targetTempC: number | null;
  minTempC: number | null;
  maxTempC: number | null;
  targetBrix: number | null;
  targetPh: number | null;
  targetWeightG: number | null;
  equipment: string;
}

export interface RecipeProcessParameter {
  id: string;
  key: string;
  name: string;
  unit: string;
  target: number | null;
  min: number | null;
  max: number | null;
}

export interface FormulaBOM {
  id: string;
  ownerId: string;
  sku: string;
  productName: string;
  category?: string;
  packSize: string;
  shelfLifeDays: number;
  standardBatchSize: number;
  outputUnit: string;
  version: string;
  approvalStatus: FormulaApprovalStatus;
  isConfidentialOem: boolean;
  oemCustomer: string;
  laborCostPerBatch: number;
  overheadCostPerBatch: number;
  ingredients: BomIngredient[];
  routingSteps: RoutingStep[];
  processParameters?: RecipeProcessParameter[];
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

/** One way a material is delivered, e.g. { unit: 'BOX', quantity: 9 } = 1 BOX is 9 kg. */
export interface MaterialPackSize {
  unit: string;
  /** How many base units (kg or pcs) are in one pack. */
  quantity: number;
}

/** An item in the Raw Materials & Packaging list (managed by Admin). */
export interface Material {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  category: MaterialCategory;
  /** Optional group, e.g. Cocoa, Sugar, Bottle. */
  materialType: string;
  packSizes: MaterialPackSize[];
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export type MaterialInput = Pick<
  Material,
  'code' | 'name' | 'category' | 'materialType' | 'packSizes'
>;

/** Stock and BOMs count raw materials in kg and packaging in pcs. */
export function baseUnitFor(category: MaterialCategory): 'kg' | 'pcs' {
  return category === 'Packaging' ? 'pcs' : 'kg';
}

export interface MonthPrice {
  /** YYYY-MM the price is from; earlier than the month shown when it is carried over. */
  month: string;
  /** Per kg (raw material) or pcs (packaging). */
  price: number;
  source: 'manual' | 'invoice' | 'import';
  note: string;
}

export interface MaterialPriceRow {
  code: string;
  name: string;
  category: MaterialCategory;
  materialType: string;
  unit: 'kg' | 'pcs';
  /** Price in December of the year before. */
  previous: MonthPrice | null;
  /** January to December. */
  months: (MonthPrice | null)[];
}

/** What a price change does to batches that are already made. */
export interface RecostResult {
  updatedBatches: number;
  /** Finished-goods lots with a new unit cost: sent to ApexWMS again. */
  updatedLots: number;
  costBefore: number;
  costAfter: number;
}

export interface PriceImportRow {
  code: string;
  /** YYYY-MM -> price */
  prices: Record<string, number>;
}

export interface PriceImportResult extends RecostResult {
  materials: number;
  prices: number;
  /** Not in Raw Materials & Packaging, so left out. */
  unknownCodes: string[];
}

export interface FormulaMonthCost {
  month: string;
  lines: {
    code: string;
    name: string;
    quantity: number;
    unit: string;
    priceUnit: 'kg' | 'pcs';
    price: number | null;
    priceMonth: string | null;
    cost: number | null;
  }[];
  materialCost: number;
  laborCost: number;
  overheadCost: number;
  totalCost: number;
  outputQty: number;
  outputUnit: string;
  cartonQty: number | null;
}

export interface RawMaterialLot {
  id: string;
  ownerId: string;
  lotNumber: string;
  materialCode: string;
  materialName: string;
  category: MaterialCategory;
  unit: UnitOfMeasure;
  quantityInitial: number;
  quantityAvailable: number;
  quantityAllocated?: number;
  reorderLevel: number;
  unitCost: number;
  supplier: string;
  expiryDate: string;
  storageZone: string;
  status: RawLotStatus;
  /** What was written on the DO, before conversion (e.g. 5 BOX of 9 kg). */
  receivedQty?: number | null;
  receivedUnit?: string;
  packSize?: number | null;
  /** True until Admin enters the price from the invoice. */
  pricePending?: boolean;
  invoiceNumber?: string;
  /** Receiving Inspection Record fields (lotNumber holds the DO/Invoice Number). */
  receivedDate?: string;
  batchNumber?: string | null;
  manufacturer?: string;
  halalCert?: boolean | null;
  halalCertBody?: string;
  truckCleanliness?: boolean | null;
  exteriorPackaging?: boolean | null;
  physicalAppearance?: boolean | null;
  coa?: boolean | null;
  /** 'A' = allergen, '' = none. */
  allergenStatus?: string;
  checkedBy?: string;
  approvedBy?: string;
  lorryPlateNo?: string;
  remark?: string;
  /** Delivery Order / Invoice / COA files (details only). */
  documents?: RawLotDocument[];
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

const UNIT_ALIASES: Record<string, KnownUnit> = {
  kg: 'kg', kgs: 'kg', kilogram: 'kg', kilograms: 'kg',
  g: 'g', gm: 'g', gram: 'g', grams: 'g',
  l: 'L', ltr: 'L', liter: 'L', litre: 'L', liters: 'L', litres: 'L',
  ml: 'ml', millilitre: 'ml', milliliter: 'ml',
  pcs: 'pcs', pc: 'pcs', piece: 'pcs', pieces: 'pcs', ea: 'pcs', each: 'pcs',
  ctn: 'CTN', ctns: 'CTN', carton: 'CTN', cartons: 'CTN',
  bag: 'BAG', bags: 'BAG',
  tank: 'TANK', tanks: 'TANK',
  pkt: 'PKT', pkts: 'PKT', packet: 'PKT', packets: 'PKT',
  pail: 'PAIL', pails: 'PAIL',
  meter: 'METER', meters: 'METER', metre: 'METER', metres: 'METER', mtr: 'METER',
};

/**
 * Tidies a typed unit: known units get one spelling (e.g. "Kg" -> "kg", "ctns" -> "CTN");
 * any other unit is upper-cased so "Drum" and "DRUM" match. Max 16 characters.
 */
export function normalizeUnit(raw: unknown): string {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 16);
  if (!text) return '';
  return UNIT_ALIASES[text.toLowerCase()] ?? text.toUpperCase();
}

/** Documents that can be attached to a received raw lot. */
export type RawLotDocType = 'DO' | 'INVOICE' | 'COA';

export const RAW_LOT_DOC_TYPES: Array<{ type: RawLotDocType; label: string }> = [
  { type: 'DO', label: 'Delivery Order' },
  { type: 'INVOICE', label: 'Invoice' },
  { type: 'COA', label: 'Certificate of Analysis' },
];

/** PDF, PNG or JPEG only. */
export const RAW_LOT_DOC_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export const RAW_LOT_DOC_MAX_BYTES = 10 * 1024 * 1024;
export const RAW_LOT_DOC_MAX_PER_TYPE = 5;

/** File details (without the file itself). */
export interface RawLotDocument {
  id: string;
  lotId: string;
  docType: RawLotDocType;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt?: string | Date;
}

/** Receiving Inspection Record fields entered when a raw lot is received. */
export interface ReceivingInspectionInput {
  receivedDate: string;
  batchNumber: string | null;
  manufacturer: string;
  halalCert: boolean;
  halalCertBody: string;
  truckCleanliness: boolean;
  exteriorPackaging: boolean;
  physicalAppearance: boolean;
  coa: boolean;
  allergenStatus: string;
  checkedBy: string;
  approvedBy: string;
  lorryPlateNo: string;
  remark: string;
}

export interface IssuedMaterialRecord {
  materialCode: string;
  materialName: string;
  lotId: string;
  lotNumber: string;
  requiredQty: number;
  actualQty: number;
  unit: UnitOfMeasure;
  variancePct: number;
  withinTolerance: boolean;
  cost: number;
  operator: string;
  issuedAt: string;
}

export interface AllocatedMaterialRecord {
  materialCode: string;
  materialName: string;
  lotId: string;
  lotNumber: string;
  allocatedQty: number;
  unit: UnitOfMeasure;
  allocatedBy: string;
  allocatedAt: string;
}

export interface EbrParameterReading {
  paramId: string;
  key: string;
  name: string;
  value: number | null;
  unit: string;
  target: number | null;
  min: number | null;
  max: number | null;
  withinSpec: boolean;
  timestamp: string;
  user: string;
  source: ReadingSource;
}

export interface BatchLossRecord {
  lossType: 'Reject' | 'Rework' | 'By-Product' | 'Waste';
  quantity: number;
  unit: string;
  reasonCode: string;
  notes: string;
}

export interface ProcessCheckRecord {
  id?: string;
  readingTime?: string;
  readingSlot?: number;
  stepNumber: number;
  stepName: string;
  recordedTempC: number | null;
  recordedBrix: number | null;
  recordedPh: number | null;
  recordedWeightG: number | null;
  recordedWeightKg?: number | null;
  recordedAw?: number | null;
  recordedViscosityCp?: number | null;
  recordedSpeedRpm?: number | null;
  recordedPressureBar?: number | null;
  source?: ReadingSource;
  parameterReadings?: EbrParameterReading[];
  outOfSpecParams?: string[];
  deviationRecord?: string;
  batchCheckSpecId?: string;
  batchCheckReadings?: BatchCheckAdditionalReading[];
  durationMin: number;
  sensorCode: string;
  withinSpec: boolean;
  operator: string;
  notes: string;
  recordedAt: string;
}

export interface ProductionBatch {
  id: string;
  ownerId: string;
  /** Job order number, made by the MES. */
  batchNumber: string;
  /** Batch number typed by staff in Step 6; ApexWMS shows it as the batch number. */
  lotNumber: string;
  /** Actual production date (YYYY-MM-DD) from Step 6. Empty until it is entered. */
  productionDate?: string;
  formulaId: string;
  formulaVersion: string;
  sku: string;
  productName: string;
  packSize?: string;
  sourceType: BatchSourceType;
  sourceRef: string;
  plannedQty: number;
  outputUnit: string;
  plannedDate: string;
  lineName: string;
  equipmentName?: string;
  assignedTeam: string;
  shift?: string;
  plannedStartAt?: string;
  plannedEndAt?: string;
  actualStartAt?: string;
  actualEndAt?: string;
  operators?: string[];
  status: BatchStatus;
  availabilityChecked: boolean;
  shortageCount: number;
  allocatedMaterials?: AllocatedMaterialRecord[];
  issuedMaterials: IssuedMaterialRecord[];
  processChecks: ProcessCheckRecord[];
  goodQty: number;
  rejectedQty: number;
  sampleQty: number;
  reworkQty: number;
  byProductQty?: number;
  wasteKg: number;
  outputMassQty?: number;
  outputMassUnit?: string;
  lossReasonCodes?: BatchLossRecord[];
  yieldPct: number;
  variancePct: number;
  materialCost: number;
  laborCost: number;
  overheadCost: number;
  unitCost: number;
  qcStatus: QcStatus;
  qcNotes: string;
  qcInspector: string;
  retainedSampleQty?: number;
  retainedSampleCode?: string;
  retainedSampleLocation?: string;
  qcInProcessSummary?: string;
  qcFinalResults?: string;
  postedToInventory: boolean;
  finishedGoodId: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface FinishedGoodShipment {
  shipmentRef: string;
  customerName: string;
  quantityShipped: number;
  shippedDate: string;
  destination: string;
}

export interface FinishedGoodLot {
  id: string;
  ownerId: string;
  batchId: string;
  batchNumber: string;
  lotNumber: string;
  sku: string;
  productName: string;
  quantityProduced: number;
  quantityAvailable: number;
  unit: string;
  productionDate: string;
  expiryDate: string;
  qcStatus: 'Released' | 'Quarantined';
  warehouseZone: string;
  unitCost: number;
  shipments: FinishedGoodShipment[];
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface ThermalSensor {
  id: string;
  ownerId: string;
  sensorCode: string;
  name: string;
  zone: string;
  equipmentType: string;
  linkedLine: string;
  currentTempC: number;
  targetTempC: number;
  minSafeTempC: number;
  maxSafeTempC: number;
  humidityPct: number;
  status: SensorStatus;
  yieldImpactNote: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface TelemetryHistoryPoint {
  time: string;
  [sensorCode: string]: string | number;
}

export interface YieldOptimizationRecommendation {
  id: string;
  severity: 'High' | 'Medium' | 'Low';
  category: 'Thermal Drift' | 'Weigh Tolerance' | 'Reject Rate' | 'Inventory Risk';
  title: string;
  detail: string;
  estimatedYieldGainPct: number;
  estimatedSavingsPerBatch: number;
  sensorId?: string;
  recommendedTargetTempC?: number;
  batchId?: string;
}

export type MaintenanceType =
  | 'Calibration'
  | 'Inspection'
  | 'Probe Replacement'
  | 'Corrective Action';

export type CalibrationResult = 'Pass' | 'Adjusted & Passed' | 'Requires Service';

export interface SensorMaintenanceLog {
  id: string;
  ownerId: string;
  sensorId: string;
  sensorCode: string;
  maintenanceType: MaintenanceType;
  calibrationDate: string;
  nextCalibrationDue: string;
  offsetAdjustmentC: number;
  asFoundTempC: number | null;
  asLeftTempC: number | null;
  verificationResult: CalibrationResult;
  technicianName: string;
  notes: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export type BatchCheckProductCategory = string;

export type BatchCheckConditionStatus = 'In Spec' | 'Marginal' | 'Out of Spec';

export interface BatchCheckAdditionalParam {
  id: string;
  name: string;
  unit: string;
  minTarget: number | null;
  maxTarget: number | null;
  targetNote: string;
}

export interface BatchCheckAdditionalReading {
  paramId: string;
  name: string;
  unit: string;
  value: string;
  numericValue: number | null;
  withinSpec: boolean;
}

export interface BatchCheckSpec {
  id: string;
  ownerId: string;
  batchId: string;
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
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface BatchCheckRecord {
  id: string;
  ownerId: string;
  specId: string;
  batchNumber: string;
  productCategory: BatchCheckProductCategory;
  samplingStage: string;
  measuredPh: number | null;
  measuredAw: number | null;
  measuredBrix: number | null;
  phReadings?: number[];
  awReadings?: number[];
  brixReadings?: number[];
  additionalReadings: BatchCheckAdditionalReading[];
  conditionStatus: BatchCheckConditionStatus;
  inspectorName: string;
  recordedAt: string;
  notes: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export type LineOperationalStatus = string;

export interface MachineParameterSetting {
  id: string;
  parameterName: string;
  setpoint: string;
  minLimit: number | null;
  maxLimit: number | null;
  unit: string;
  notes: string;
}

export interface ProductionLineMachine {
  id: string;
  ownerId: string;
  lineCode: string;
  lineName: string;
  machineName: string;
  machineModel: string;
  /** Typed by the user. */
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
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface AuditLogEntry {
  id: string;
  ownerId: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  batchId: string;
  oldValue: unknown;
  newValue: unknown;
  reason: string;
  createdAt: string | Date;
}

export interface BackwardGenealogyMaterialItem {
  materialCode: string;
  materialName: string;
  lotId: string;
  lotNumber: string;
  supplier: string;
  expiryDate: string;
  storageZone: string;
  allocatedQty: number | null;
  actualUsedQty: number;
  unit: UnitOfMeasure;
  variancePct: number;
  withinTolerance: boolean;
  addedBy: string;
  addedAt: string;
}

export interface BackwardGenealogyResponse {
  finishedGood: FinishedGoodLot;
  batch: ProductionBatch;
  rawMaterialLots: BackwardGenealogyMaterialItem[];
  shipments: FinishedGoodShipment[];
}

export interface BatchTotals {
  total: number;
  avgYieldPct: number;
  fgLots: number;
  fgUnits: number;
}

export interface WorkspaceSnapshot {
  profile: UserProfile;
  formulas: FormulaBOM[];
  rawMaterials: RawMaterialLot[];
  materials: Material[];
  batches: ProductionBatch[];
  finishedGoods: FinishedGoodLot[];
  sensors: ThermalSensor[];
  maintenanceLogs: SensorMaintenanceLog[];
  batchCheckSpecs: BatchCheckSpec[];
  batchCheckRecords: BatchCheckRecord[];
  productionLines: ProductionLineMachine[];
  auditLogs?: AuditLogEntry[];
  /** `batches` only holds open and recent job orders; these numbers cover all of them. */
  batchTotals: BatchTotals;
}

/** Search box, status, dates and page of the job order list. */
export interface BatchListFilters {
  search: string;
  /** Empty = every status. */
  status: string;
  from: string;
  to: string;
  page: number;
}

export interface BatchListRow {
  id: string;
  batchNumber: string;
  lotNumber: string;
  sku: string;
  productName: string;
  lineName: string;
  /** Production date, or the planned date while that is not known. */
  date: string;
  plannedQty: number;
  goodQty: number;
  outputUnit: string;
  status: string;
}

export interface BatchListPage {
  rows: BatchListRow[];
  total: number;
  page: number;
}

/** One job order with its finished goods and complete audit trail. */
export interface BatchDetail {
  batch: ProductionBatch;
  finishedGoods: FinishedGoodLot[];
  auditLogs: AuditLogEntry[];
}

export interface BatchYieldTrendPoint {
  id: string;
  batchNumber: string;
  lotNumber: string;
  sku: string;
  productName: string;
  lineName: string;
  plannedDate: string;
  plannedQty: number;
  goodQty: number;
  rejectedQty: number;
  wasteKg: number;
  outputUnit: string;
  yieldPct: number;
  variancePct: number;
  unitCost: number;
  status: BatchStatus;
  qcStatus: QcStatus;
}

export interface BatchYieldTrendsResponse {
  points: BatchYieldTrendPoint[];
  availableLines: string[];
  avgYieldPct: number;
  targetYieldPct: number;
  totalWasteKg: number;
  bestBatchNumber: string | null;
  bestYieldPct: number | null;
}

export interface BatchCategoryCompletionItem {
  category: string;
  totalBatches: number;
  completedBatches: number;
  inProgressBatches: number;
  qcHoldBatches: number;
  plannedBatches: number;
  completionRatePct: number;
  inFlightRatePct: number;
  plannedQtyTotal: number;
  goodQtyTotal: number;
  volumeCompletionPct: number;
  avgYieldPct: number;
  latestBatchId: string | null;
  latestBatchNumber: string | null;
}

export interface BatchCategoryCompletionResponse {
  categories: BatchCategoryCompletionItem[];
  totalBatches: number;
  completedBatches: number;
  overallCompletionRatePct: number;
  leadingCategory: string | null;
  leadingCompletionRatePct: number | null;
  inFlightCount: number;
}

