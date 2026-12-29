import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CircleDollarSign,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  FileSpreadsheet,
  GitBranch,
  LayoutDashboard,
  Package,
  LogOut,
  KeyRound,
  Users,
  RotateCcw,
  Settings,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import {
  currentUser,
  ROLE_LABELS,
  signOut,
  SIGNED_OUT_EVENT,
  type SessionUser,
} from './services/authClient';
import { ChangePasswordForm } from './components/ChangePasswordForm';
import type {
  ActiveTab,
  AuditLogEntry,
  BatchDetail,
  BatchTotals,
  BatchCheckRecord,
  BatchCheckSpec,
  CategoryParameterPresetMap,
  FinishedGoodLot,
  FormulaBOM,
  Material,
  ProductionBatch,
  ProductionLineMachine,
  RawMaterialLot,
  RolePermissionMatrix,
  SensorAdapterConfig,
  TelemetryHistoryPoint,
  ThermalSensor,
  UserRole,
  WmsConnectorConfig,
} from './types';
import { computeYieldOptimizations } from './utils/units';
import {
  countEnabledFeatures,
  DEFAULT_ROLE_PERMISSIONS,
  hasFeaturePermission,
  MES_FEATURE_DEFINITIONS,
} from './services/permissions';
import { DEFAULT_SENSOR_ADAPTER_CONFIG } from './services/sensorAdapter';
import { DEFAULT_WMS_CONNECTOR_CONFIG } from './services/wmsConnector';
import {
  fetchSensorsFromSql,
  fetchWorkspaceSnapshot,
  updateThermalSensor,
  WORKSPACE_SYNC_EVENT,
} from './services/mesService';
import { useBatchDetail, useFullHistory } from './hooks/useBatchHistory';
import { SensorSettingsModal } from './components/SensorSettingsModal';
import { AdminSettingsModal, type AdminTab } from './components/AdminSettingsModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { OverviewView } from './components/OverviewView';
import { BatchesView, EMPTY_BATCH_FILTERS } from './components/BatchesView';
import { InventoryView } from './components/InventoryView';
import { FormulasView } from './components/FormulasView';
import { BatchCheckView } from './components/BatchCheckView';
import { LinesMachinesView } from './components/LinesMachinesView';
import { TraceabilityView } from './components/TraceabilityView';
import { MaterialPricesView } from './components/MaterialPricesView';
import { MaterialsView } from './components/MaterialsView';
import { MonthlyProductionReport } from './components/MonthlyProductionReport';
import { BatchReportModal } from './components/BatchReportModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Plant Overview', icon: LayoutDashboard },
  { id: 'batches', label: 'Batch Execution', icon: ClipboardList },
  { id: 'inventory', label: 'Lot Inventory', icon: Boxes },
  { id: 'materials', label: 'Raw Materials & Packaging', icon: Package },
  { id: 'prices', label: 'Material Prices', icon: CircleDollarSign },
  { id: 'batch-check', label: 'Batch Check', icon: ClipboardCheck },
  { id: 'lines-machines', label: 'Line & Machine', icon: Settings2 },
  { id: 'formulas', label: 'Formulas & BOM', icon: FileSpreadsheet },
  { id: 'traceability', label: 'Traceability', icon: GitBranch },
  { id: 'reports', label: 'Monthly Reports', icon: BarChart3 },
];

const TAB_TITLES: Record<ActiveTab, string> = {
  overview: 'Plant Floor Overview',
  batches: 'Batch Manufacturing & 9-Step Execution',
  inventory: 'Raw Materials & Finished Goods Inventory',
  materials: 'Raw Materials & Packaging List',
  prices: 'Material Prices per Month',
  'batch-check': 'Batch Check — Sauce, Syrup & Powder Condition Records',
  'lines-machines': 'Production Line & Machine Settings',
  formulas: 'Product Master & Versioned Formulas',
  traceability: 'Forward & Backward Lot Traceability',
  reports: 'Monthly KPI Yield & Production Output Report',
};

function formatTelemetryTime(isoOrDate?: string | Date): string {
  if (!isoOrDate) return new Date().toTimeString().slice(0, 8);
  const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toTimeString().slice(0, 8);
  }
  return String(isoOrDate).slice(0, 8);
}

function buildRealTelemetryHistory(
  sensors: ThermalSensor[],
  batches: ProductionBatch[]
): TelemetryHistoryPoint[] {
  const bucketMap = new Map<string, TelemetryHistoryPoint>();

  const recordedChecks = batches
    .flatMap((batch) => batch.processChecks || [])
    .filter((chk) => typeof chk.recordedTempC === 'number' && Number.isFinite(chk.recordedTempC))
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())
    .slice(-24);

  for (const chk of recordedChecks) {
    const label = formatTelemetryTime(chk.recordedAt);
    const point = bucketMap.get(label) || { time: label };
    const code = chk.sensorCode || sensors.find((s) => s.name === chk.stepName)?.sensorCode;
    if (code && chk.recordedTempC !== null) {
      point[code] = Number(chk.recordedTempC.toFixed(1));
      bucketMap.set(label, point);
    }
  }

  if (sensors.length > 0) {
    const latestTs = sensors
      .map((s) => (s.updatedAt ? new Date(s.updatedAt).getTime() : 0))
      .filter((t) => Number.isFinite(t) && t > 0)
      .sort((a, b) => a - b)
      .pop();
    const currentLabel = formatTelemetryTime(latestTs ? new Date(latestTs) : undefined);
    const currentPoint = bucketMap.get(currentLabel) || { time: currentLabel };
    for (const s of sensors) {
      currentPoint[s.sensorCode] = Number(s.currentTempC.toFixed(1));
    }
    bucketMap.set(currentLabel, currentPoint);
  }

  return Array.from(bucketMap.values()).slice(-16);
}

/** Adds a job order loaded on its own to the lists the screens already use. */
function withDetail(
  batches: ProductionBatch[],
  finishedGoods: FinishedGoodLot[],
  auditLogs: AuditLogEntry[],
  detail: BatchDetail | undefined
) {
  if (!detail) return { batches, finishedGoods, auditLogs };
  const { batch } = detail;
  return {
    batches: batches.some((b) => b.id === batch.id) ? batches : [batch, ...batches],
    finishedGoods: [
      ...detail.finishedGoods,
      ...finishedGoods.filter((lot) => lot.batchId !== batch.id),
    ],
    auditLogs: [...detail.auditLogs, ...auditLogs.filter((log) => log.batchId !== batch.id)],
  };
}

function LoadingHistory({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-700">
      {error ? (
        <>
          <p role="alert" className="text-red-700">
            {error}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 px-3 py-2 font-medium border border-slate-300 rounded-md hover:bg-slate-50"
          >
            Try again
          </button>
        </>
      ) : (
        <p role="status">Loading all records...</p>
      )}
    </div>
  );
}

function MesWorkspace({
  user,
  onUserChange,
}: {
  user: SessionUser;
  onUserChange: (user: SessionUser) => void;
}) {
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [userRole, setUserRole] = useState<UserRole>('manager');
  const [formulas, setFormulas] = useState<FormulaBOM[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterialLot[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [finishedGoods, setFinishedGoods] = useState<FinishedGoodLot[]>([]);
  const [batchTotals, setBatchTotals] = useState<BatchTotals>({
    total: 0,
    avgYieldPct: 0,
    fgLots: 0,
    fgUnits: 0,
  });
  const [sensors, setSensors] = useState<ThermalSensor[]>([]);
  const [liveSensors, setLiveSensors] = useState<ThermalSensor[]>([]);
  const [batchCheckSpecs, setBatchCheckSpecs] = useState<BatchCheckSpec[]>([]);
  const [batchCheckRecords, setBatchCheckRecords] = useState<BatchCheckRecord[]>([]);
  const [productionLines, setProductionLines] = useState<ProductionLineMachine[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [productCategories, setProductCategories] = useState<string[]>([
    'Sauce',
    'Syrup',
    'Powder',
  ]);
  const [operationalStatuses, setOperationalStatuses] = useState<string[]>([
    'Active',
    'Standby',
    'CIP Cleaning',
    'Maintenance',
  ]);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetryHistoryPoint[]>([]);
  const [sensorConfig, setSensorConfig] = useState<SensorAdapterConfig>(
    DEFAULT_SENSOR_ADAPTER_CONFIG
  );
  const [wmsConfig, setWmsConfig] = useState<WmsConnectorConfig>(
    DEFAULT_WMS_CONNECTOR_CONFIG
  );
  const [rolePermissions, setRolePermissions] = useState<RolePermissionMatrix>(
    DEFAULT_ROLE_PERMISSIONS
  );
  const [categoryParameterPresets, setCategoryParameterPresets] =
    useState<CategoryParameterPresetMap>({});
  const [showSensorSettings, setShowSensorSettings] = useState(false);
  const [showAdminSettings, setShowAdminSettings] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>('roles');
  const [isStreaming, setIsStreaming] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [batchFilters, setBatchFilters] = useState(EMPTY_BATCH_FILTERS);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [reportBatchId, setReportBatchId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
  }

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const loadWorkspace = useCallback(async (isInitial = false) => {
    try {
      if (isInitial) setLoadingWorkspace(true);
      const snapshot = await fetchWorkspaceSnapshot();
      setUserRole(snapshot.profile.role);
      setFormulas(snapshot.formulas);
      setRawMaterials(snapshot.rawMaterials);
      setMaterials(snapshot.materials);
      setBatches(snapshot.batches);
      setFinishedGoods(snapshot.finishedGoods);
      setBatchTotals(snapshot.batchTotals);
      setSensors(snapshot.sensors);
      setLiveSensors(snapshot.sensors);
      setBatchCheckSpecs(snapshot.batchCheckSpecs || []);
      setBatchCheckRecords(snapshot.batchCheckRecords || []);
      setProductionLines(snapshot.productionLines || []);
      setAuditLogs(snapshot.auditLogs || []);
      if (snapshot.profile.productCategories?.length) {
        setProductCategories(snapshot.profile.productCategories);
      }
      if (snapshot.profile.operationalStatuses?.length) {
        setOperationalStatuses(snapshot.profile.operationalStatuses);
      }
      if (snapshot.profile.sensorConfig) {
        setSensorConfig({
          ...DEFAULT_SENSOR_ADAPTER_CONFIG,
          ...snapshot.profile.sensorConfig,
        });
        setIsStreaming(Boolean(snapshot.profile.sensorConfig.masterEnabled));
      }
      if (snapshot.profile.wmsConfig) {
        setWmsConfig({
          ...DEFAULT_WMS_CONNECTOR_CONFIG,
          ...snapshot.profile.wmsConfig,
        });
      }
      if (snapshot.profile.rolePermissions) {
        setRolePermissions(snapshot.profile.rolePermissions);
      }
      if (snapshot.profile.categoryParameterPresets) {
        setCategoryParameterPresets(snapshot.profile.categoryParameterPresets);
      }
      setTelemetryHistory(buildRealTelemetryHistory(snapshot.sensors, snapshot.batches));
      setLastSavedAt(new Date().toTimeString().slice(0, 8));
      setWorkspaceError(null);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Unable to load plant workspace data right now.';
      setWorkspaceError(msg);
    } finally {
      if (isInitial) setLoadingWorkspace(false);
    }
  }, []);

  // Load workspace on sign-in and re-sync whenever a mutation completes
  useEffect(() => {
    void loadWorkspace(true);

    const handleSync = () => {
      void loadWorkspace(false);
    };
    window.addEventListener(WORKSPACE_SYNC_EVENT, handleSync);
    return () => {
      window.removeEventListener(WORKSPACE_SYNC_EVENT, handleSync);
    };
  }, [user, loadWorkspace]);

  // Live sensor readings polled from the MES database (only active when Master Sensor Switch is ON & streaming)
  useEffect(() => {
    if (!sensorConfig.masterEnabled || !isStreaming) return;

    const intervalMs = Math.max(3000, (sensorConfig.pollingIntervalSec || 5) * 1000);
    let cancelled = false;

    const timer = window.setInterval(() => {
      void fetchSensorsFromSql()
        .then((latestSensors) => {
          if (cancelled) return;
          setSensors(latestSensors);
          setLiveSensors(latestSensors);
          const label = new Date().toTimeString().slice(0, 8);
          setTelemetryHistory((prev) => {
            const point: TelemetryHistoryPoint = { time: label };
            for (const s of latestSensors) {
              point[s.sensorCode] = Number(s.currentTempC.toFixed(1));
            }
            return [...prev.slice(-15), point];
          });
        })
        .catch(() => {
          // Keep last verified PostgreSQL readings if a single poll fails
        });
    }, intervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sensorConfig.masterEnabled, sensorConfig.pollingIntervalSec, isStreaming]);

  const recommendations = useMemo(
    () => computeYieldOptimizations(liveSensors, batches, rawMaterials),
    [liveSensors, batches, rawMaterials]
  );

  async function handleOptimizeSensorById(sensorId: string, targetTempC: number) {
    const sensor = sensors.find((s) => s.id === sensorId);
    if (!sensor) return;
    try {
      await updateThermalSensor(sensor, {
        currentTempC: targetTempC,
        targetTempC,
      });
      showToast(`${sensor.name} PID stabilized at ${targetTempC.toFixed(1)}°C.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to update sensor setpoint.');
    }
  }

  // Only Admin manages the materials list and the prices (also checked on the server).
  const navItems = NAV_ITEMS.filter((item) => !['materials', 'prices'].includes(item.id) || userRole === 'admin');

  function handleOpenBatch(batchId: string) {
    setSelectedBatchId(batchId);
    setActiveTab('batches');
  }

  const outOfSpecBatchCheckCount = batchCheckRecords.filter(
    (r) => r.conditionStatus !== 'In Spec'
  ).length;
  const qcPendingCount = batches.filter(
    (b) => b.status === 'QC Hold' || b.status === 'QC Review'
  ).length;
  // `batches` holds the open and recent job orders. The opened one is loaded with its complete
  // audit trail, however old it is; reports and traceability load everything while they are open.
  const openedDetail = useBatchDetail(activeTab === 'batches' ? selectedBatchId : null, batches);
  const reportDetail = useBatchDetail(reportBatchId, batches);
  const opened = useMemo(
    () => withDetail(batches, finishedGoods, auditLogs, openedDetail?.detail),
    [batches, finishedGoods, auditLogs, openedDetail]
  );
  const reported = useMemo(
    () => withDetail(batches, finishedGoods, auditLogs, reportDetail?.detail),
    [batches, finishedGoods, auditLogs, reportDetail]
  );
  const reportBatch = reportBatchId
    ? reported.batches.find((b) => b.id === reportBatchId) || null
    : null;
  const {
    history,
    error: historyError,
    retry: retryHistory,
  } = useFullHistory(
    showAdminSettings || activeTab === 'traceability' || activeTab === 'reports'
      ? 'all'
      : activeTab === 'inventory'
        ? 'finishedGoods'
        : null,
    batches
  );
  const loadingHistory = <LoadingHistory error={historyError} onRetry={retryHistory} />;

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex">
      {/* Left Sidebar Navigation (248px) */}
      <aside
        data-print-hide="true"
        className="hidden lg:flex w-[248px] shrink-0 bg-white border-r border-slate-200 flex-col justify-between"
      >
        <div>
          <div className="h-16 px-6 border-b border-slate-200 flex items-center">
            <span
              className="font-display text-base font-bold tracking-tight leading-tight text-slate-900"
              title="Manufacturing Execution System"
            >
              Manufacturing
              <br />
              Execution System
            </span>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm rounded-md transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-teal-50 text-teal-800 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="whitespace-normal text-left">{item.label}</span>
                  </span>
                  {item.id === 'batches' && qcPendingCount > 0 && (
                    <span className="font-mono text-xs text-amber-700 tabular-nums">
                      {qcPendingCount}
                    </span>
                  )}
                  {item.id === 'batch-check' && outOfSpecBatchCheckCount > 0 && (
                    <span className="font-mono text-xs text-red-700 tabular-nums">
                      {outOfSpecBatchCheckCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Active Role View & Tick Feature Control */}
          <div className="mx-3 mt-4 p-3.5 bg-[#F7F8FA] border border-slate-200 rounded-md space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                <span>Active Role View</span>
              </div>
              <span className="font-mono text-xs font-semibold px-1.5 py-0.5 rounded bg-teal-100 text-teal-800">
                {countEnabledFeatures(rolePermissions, userRole)}/
                {MES_FEATURE_DEFINITIONS.length} ticks
              </span>
            </div>
            <div
              className="w-full border border-slate-200 bg-white rounded px-2.5 py-1.5 text-xs font-medium text-slate-800"
              title="Your role is set by an Admin"
            >
              {ROLE_LABELS[userRole]}
            </div>
            <div className="flex flex-wrap gap-1 text-xs font-mono">
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  hasFeaturePermission(rolePermissions, userRole, 'viewConfidentialOem')
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {hasFeaturePermission(rolePermissions, userRole, 'viewConfidentialOem')
                  ? 'OEM Full'
                  : 'OEM Mask'}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  hasFeaturePermission(rolePermissions, userRole, 'manageFormulasBom')
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                BOM
              </span>
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  hasFeaturePermission(rolePermissions, userRole, 'planReleaseJobOrders')
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                Plan
              </span>
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  hasFeaturePermission(rolePermissions, userRole, 'qcSignOff')
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                QC
              </span>
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  hasFeaturePermission(rolePermissions, userRole, 'overrideClosedBatch')
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                Override
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setAdminInitialTab('roles');
                setShowAdminSettings(true);
              }}
              className="w-full text-left px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded transition-colors"
            >
              Role Permissions (Tick Control) →
            </button>
            {userRole === 'admin' && (
              <button
                type="button"
                onClick={() => {
                  setAdminInitialTab('users');
                  setShowAdminSettings(true);
                }}
                className="w-full flex items-center gap-1.5 text-left px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded transition-colors"
              >
                <Users className="w-3.5 h-3.5" /> User Accounts →
              </button>
            )}
          </div>

          <div className="mx-3 mt-3 space-y-1.5">
            <button
              type="button"
              onClick={() => setShowSensorSettings(true)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 bg-white hover:border-teal-600 text-slate-700"
            >
              <span className="flex items-center gap-2">
                <Cpu className="w-3.5 h-3.5 text-teal-700" />
                <span>Sensor Adapter</span>
              </span>
              <span
                className={`font-mono text-xs font-semibold px-1.5 py-0.5 rounded ${
                  sensorConfig.masterEnabled
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {sensorConfig.masterEnabled ? 'ON' : 'OFF'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminInitialTab('rest');
                setShowAdminSettings(true);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 bg-white hover:border-teal-600 text-slate-700"
            >
              <span className="flex items-center gap-2">
                <Settings className="w-3.5 h-3.5 text-teal-700" />
                <span>Admin &amp; WMS</span>
              </span>
              <span
                className={`font-mono text-xs font-semibold px-1.5 py-0.5 rounded ${
                  wmsConfig.enabled
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {wmsConfig.enabled ? 'REST' : 'FILE'}
              </span>
            </button>
          </div>

          <div className="mx-3 mt-3">
            <PWAInstallButton />
          </div>
        </div>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {user.name || 'Plant Operator'}
            </div>
            <div className="text-xs text-slate-600 truncate">
              {user.username} · {ROLE_LABELS[user.role]}
            </div>
          </div>
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setShowChangePassword(true)}
              title="Change password"
              aria-label="Change password"
              className="p-2 text-slate-500 hover:text-slate-800 rounded-md transition-colors"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 text-slate-500 hover:text-slate-800 rounded-md transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Right Workspace Column */}
      <div
        data-print-hide={reportBatch ? 'true' : undefined}
        className="flex-1 min-w-0 flex flex-col"
      >
        {/* Top Bar Contract: Breadcrumb on Left, Last Saved Indicator on Right */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
              Plant 01
            </span>
            <span className="text-slate-500 hidden sm:inline">/</span>
            <h1 className="font-display text-base font-semibold text-slate-900 truncate">
              {TAB_TITLES[activeTab]}
            </h1>
          </div>
          {lastSavedAt && (
            <div className="text-xs font-mono text-slate-600 whitespace-nowrap shrink-0 tabular-nums">
              Last saved: {lastSavedAt}
            </div>
          )}
        </header>

        {/* Mobile Navigation Bar */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Main Viewport */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto p-6">
          {workspaceError && (
            <div className="mb-4 bg-white border border-amber-300 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-800">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>{workspaceError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadWorkspace(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Sync
              </button>
            </div>
          )}
          {loadingWorkspace ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse"
                  />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  batches={batches}
                  totals={batchTotals}
                  rawMaterials={rawMaterials}
                  sensors={liveSensors}
                  telemetryHistory={telemetryHistory}
                  isStreaming={isStreaming}
                  sensorMasterEnabled={sensorConfig.masterEnabled}
                  onToggleStreaming={() => setIsStreaming((v) => !v)}
                  onOpenSensorSettings={() => setShowSensorSettings(true)}
                  recommendations={recommendations}
                  onApplySensorOptimization={handleOptimizeSensorById}
                  onOpenBatch={handleOpenBatch}
                  onOpenBatchReport={setReportBatchId}
                  onNavigate={setActiveTab}
                />
              )}

              {activeTab === 'batches' && (
                <BatchesView
                  ownerId={user.uid}
                  operatorName={user.name || user.email || 'Operator'}
                  userRole={userRole}
                  rolePermissions={rolePermissions}
                  batches={opened.batches}
                  openError={openedDetail?.error}
                  refreshKey={batches}
                  listFilters={batchFilters}
                  onListFiltersChange={setBatchFilters}
                  formulas={formulas}
                  rawMaterials={rawMaterials}
                  finishedGoods={opened.finishedGoods}
                  sensors={liveSensors}
                  productionLines={productionLines}
                  batchCheckSpecs={batchCheckSpecs}
                  categoryParameterPresets={categoryParameterPresets}
                  auditLogs={opened.auditLogs}
                  sensorConfig={sensorConfig}
                  onOpenSensorSettings={() => setShowSensorSettings(true)}
                  selectedBatchId={selectedBatchId}
                  onSelectBatch={setSelectedBatchId}
                  onOpenBatchReport={setReportBatchId}
                  onNavigate={setActiveTab}
                  openCreateSignal={0}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'inventory' && (history ? (
                <InventoryView
                  ownerId={user.uid}
                  userRole={userRole}
                  materials={materials}
                  rawMaterials={rawMaterials}
                  finishedGoods={history.finishedGoods}
                  wmsConfig={wmsConfig}
                  onOpenAdminSettings={() => {
                    setAdminInitialTab('rest');
                    setShowAdminSettings(true);
                  }}
                  onNotify={showToast}
                />
              ) : (
                loadingHistory
              ))}

              {activeTab === 'materials' && userRole === 'admin' && (
                <MaterialsView
                  materials={materials}
                  rawMaterials={rawMaterials}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'prices' && userRole === 'admin' && (
                <MaterialPricesView refreshKey={batches} onNotify={showToast} />
              )}

              {activeTab === 'batch-check' && (
                <BatchCheckView
                  specs={batchCheckSpecs}
                  records={batchCheckRecords}
                  batches={batches}
                  productCategories={productCategories}
                  categoryParameterPresets={categoryParameterPresets}
                  operatorName={user.name || user.email || 'Plant Operator'}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'lines-machines' && (
                <LinesMachinesView
                  lines={productionLines}
                  sensors={liveSensors}
                  batches={batches}
                  productCategories={productCategories}
                  operationalStatuses={operationalStatuses}
                  sensorMasterEnabled={sensorConfig.masterEnabled}
                  onOpenSensorSettings={() => setShowSensorSettings(true)}
                  onOpenBatch={handleOpenBatch}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'formulas' && (
                <FormulasView
                  ownerId={user.uid}
                  userRole={userRole}
                  rolePermissions={rolePermissions}
                  formulas={formulas}
                  materials={materials}
                  rawMaterials={rawMaterials}
                  productCategories={productCategories}
                  categoryParameterPresets={categoryParameterPresets}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'traceability' && (history ? (
                <TraceabilityView
                  batches={history.batches}
                  rawMaterials={rawMaterials}
                  finishedGoods={history.finishedGoods}
                  onOpenBatch={handleOpenBatch}
                  onOpenBatchReport={setReportBatchId}
                />
              ) : (
                loadingHistory
              ))}

              {activeTab === 'reports' && (history ? (
                <MonthlyProductionReport
                  batches={history.batches}
                  formulas={formulas}
                  productCategories={productCategories}
                  productionLines={productionLines}
                  batchCheckSpecs={batchCheckSpecs}
                  preparedBy={user.name || user.email || 'Plant Operations Manager'}
                  userRole={userRole}
                  onOpenBatch={handleOpenBatch}
                  onOpenBatchReport={setReportBatchId}
                  onNotify={showToast}
                />
              ) : (
                loadingHistory
              ))}
            </>
          )}
        </main>
      </div>

      {/* Printable & Downloadable Batch Compliance PDF Modal */}
      {reportBatch && (
        <BatchReportModal
          batch={reportBatch}
          allBatches={reported.batches}
          onSwitchBatch={setReportBatchId}
          formulas={formulas}
          rawMaterials={rawMaterials}
          finishedGoods={reported.finishedGoods}
          sensors={liveSensors}
          batchCheckSpecs={batchCheckSpecs}
          auditLogs={reported.auditLogs}
          telemetryHistory={telemetryHistory}
          preparedBy={user.name || user.email || 'Plant Operator'}
          userRole={userRole}
          rolePermissions={rolePermissions}
          onClose={() => setReportBatchId(null)}
          onDownloaded={(filename) => showToast(`Downloaded ${filename}`)}
        />
      )}

      {showSensorSettings && (
        <SensorSettingsModal
          config={sensorConfig}
          lines={productionLines}
          userRole={userRole}
          rolePermissions={rolePermissions}
          onClose={() => setShowSensorSettings(false)}
          onNotify={showToast}
        />
      )}

      {showAdminSettings && (
        <AdminSettingsModal
          userRole={userRole}
          rolePermissions={rolePermissions}
          initialTab={adminInitialTab}
          currentAccountId={user.accountId}
          wmsConfig={wmsConfig}
          rawMaterials={rawMaterials}
          historyError={historyError}
          finishedGoods={history?.finishedGoods}
          workspaceBackup={
            history && {
            schemaVersion: 'mayralab-mes-backup-v1',
            exportedAt: new Date().toISOString(),
            plantOwnerUid: user.uid,
            userRole,
            productCategories,
            operationalStatuses,
            rolePermissions,
            categoryParameterPresets,
            sensorConfig,
            wmsConfig,
            formulas,
            materials,
            rawMaterials,
            batches: history.batches,
            finishedGoods: history.finishedGoods,
            batchCheckSpecs,
            batchCheckRecords,
            productionLines,
            sensors,
            auditLogs,
          }
          }
          onOpenSensorSettings={() => setShowSensorSettings(true)}
          onClose={() => setShowAdminSettings(false)}
          onNotify={showToast}
        />
      )}

      {/* Action Feedback Toast */}
      {toast && (
        <div
          data-print-hide="true"
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-md bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-md shadow-lg"
        >
          {toast}
        </div>
      )}

      {/* Offline Status Banner */}
      <OfflineIndicator />

      {showChangePassword && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <ChangePasswordForm
            user={user}
            onCancel={() => setShowChangePassword(false)}
            onDone={(next) => {
              setShowChangePassword(false);
              onUserChange(next);
              showToast('Password changed.');
            }}
          />
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [connectError, setConnectError] = useState('');

  const checkSession = useCallback(async () => {
    setConnectError('');
    try {
      setUser(await currentUser());
    } catch (error) {
      setConnectError(error instanceof Error ? error.message : 'Cannot reach the MES server.');
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void checkSession();
    const onSignedOut = () => setUser(null);
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [checkSession]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center text-sm text-slate-600">
        Connecting to Manufacturing Execution System...
      </div>
    );
  }

  if (connectError) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex flex-col items-center justify-center gap-3 text-sm text-slate-600 p-6 text-center">
        <p>{connectError}</p>
        <button
          type="button"
          onClick={() => void checkSession()}
          className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      {!user ? (
        <AuthGate onSignedIn={setUser} />
      ) : user.mustChangePassword ? (
        <div className="min-h-screen bg-[#F7F8FA] flex flex-col items-center justify-center gap-4 p-6">
          <ChangePasswordForm user={user} forced onDone={setUser} />
          <button
            type="button"
            onClick={() => void signOut()}
            className="text-xs text-slate-600 hover:text-slate-800 underline"
          >
            Sign out
          </button>
        </div>
      ) : (
        <MesWorkspace user={user} onUserChange={setUser} />
      )}
    </ErrorBoundary>
  );
}
