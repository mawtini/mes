import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { bearerToken, requireAuth, requireSession, toSignedInUser, type AuthRequest } from './src/middleware/auth.ts';
import {
  AuthError,
  changeOwnPassword,
  createAccount,
  ensurePlantAndFirstAdmin,
  listAccounts,
  login,
  logout,
  PLANT_ID,
  resetPassword,
  updateAccount,
} from './src/services/localAuth.ts';
import {
  ForbiddenError,
  ValidationError,
  adjustRawMaterialLotDb,
  allocateMaterialLotDb,
  approveFormulaVersionDb,
  closeProductionBatchDb,
  createBatchCheckRecordDb,
  createFormulaVersionDb,
  deleteFormulaVersionDb,
  createSensorMaintenanceLogDb,
  createWorkOrderDb,
  deleteBatchCheckRecordDb,
  deleteBatchCheckSpecDb,
  deleteProcessCheckDb,
  deleteProductionLineDb,
  deleteRawMaterialLotDb,
  deleteJobOrderDb,
  addRawLotDocumentDb,
  getRawLotDocumentDb,
  deleteRawLotDocumentDb,
  deleteSensorMaintenanceLogDb,
  deleteThermalSensorDb,
  executeQcDecisionDb,
  getActorContextDb,
  writeAuditLogDb,
  listSensorsDb,
  getBatchAuditLogsDb,
  getBatchCategoryCompletionDb,
  getBatchYieldTrendsDb,
  getFinishedGoodGenealogyDb,
  getSensorMaintenanceLogsDb,
  getWorkspaceSnapshot,
  importWmsFinishedGoodsDb,
  importWmsRawMaterialsDb,
  ingestSensorReadingsDb,
  issueMaterialLotDb,
  receiveRawMaterialLotDb,
  recordCustomerShipmentDb,
  recordProcessCheckDb,
  releaseWorkOrderDb,
  replenishRawMaterialLotDb,
  reportBatchOutputDb,
  runAvailabilityCheckDb,
  startQcReviewDb,
  updateBatchCheckRecordDb,
  updateBatchHeaderDb,
  updateCategoryParameterPresetsDb,
  updateFormulaProcessParametersDb,
  updateIssuedMaterialLotDb,
  updatePlantOptionsDb,
  deleteProductCategoryDb,
  updateProcessCheckDb,
  updateProductionLineStatusDb,
  updateRolePermissionsDb,
  updateSensorConfigDb,
  updateThermalSensorDb,
  updateWmsConfigDb,
  upsertBatchCheckSpecDb,
  upsertProductionLineDb,
  upsertThermalSensorDb,
} from './src/db/repository.ts';
import {
  convertLotToBaseUnitDb,
  createMaterialDb,
  deleteMaterialDb,
  importMaterialsDb,
  setLotPriceDb,
  updateMaterialDb,
} from './src/db/materials.ts';
import {
  getFormulaMonthCostDb,
  getMaterialPricesDb,
  importMonthPricesDb,
  setMonthPriceDb,
} from './src/db/materialPrices.ts';
import {
  getAllFinishedGoodsDb,
  getBatchDetailDb,
  getFullHistoryDb,
  listBatchesDb,
} from './src/db/batchList.ts';
import { getApexWmsSyncStatus, kickApexWmsSync, startApexWmsSync } from './src/services/apexWmsSync.ts';

// The person doing the action: their own account and role, with the plant's
// permission matrix (the shared workspace holds the matrix for every role).
async function resolveActor(req: AuthRequest) {
  const plant = await getActorContextDb(PLANT_ID);
  return {
    ...plant,
    uid: req.user!.accountId,
    email: req.user!.email,
    name: req.user!.name,
    role: req.user!.role,
  };
}

function requireAdmin(req: AuthRequest, res: express.Response): boolean {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Only an Admin can manage user accounts.' });
    return false;
  }
  return true;
}

function handleRouteError(res: express.Response, error: unknown, fallback: string) {
  if (error instanceof AuthError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  if (error instanceof ForbiddenError) {
    res.status(403).json({ error: error.message });
    return;
  }
  if (error instanceof ValidationError) {
    res.status(400).json({ error: error.message });
    return;
  }
  const msg = error instanceof Error ? error.message : fallback;
  const isValidation =
    msg.includes('requires') ||
    msg.includes('required') ||
    msg.includes('must be read') ||
    msg.includes('reason code') ||
    msg.includes('Step 5') ||
    msg.includes('not found');
  res.status(isValidation ? 400 : 500).json({ error: msg });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ApexWMS already uses port 3000 on the server PC, so the MES defaults to 3100 (change with PORT in .env).
const PORT = Number(process.env.PORT) || 3100;

async function startServer() {
  try {
    await ensurePlantAndFirstAdmin();
  } catch (error) {
    console.error(
      '\nCannot reach the MES database. Check that PostgreSQL is running and the SQL_* settings in .env are right.\n',
      error instanceof Error ? error.message : error
    );
    process.exit(1);
  }

  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '2mb' }));

  // --- Sign-in (local accounts, no internet needed) ---

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { token, account } = await login(req.body?.username, req.body?.password);
      res.json({ token, user: toSignedInUser(account) });
    } catch (error) {
      handleRouteError(res, error, 'Sign-in failed');
    }
  });

  app.get('/api/auth/me', requireSession, (req: AuthRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/logout', requireSession, async (req: AuthRequest, res) => {
    await logout(bearerToken(req));
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireSession, async (req: AuthRequest, res) => {
    try {
      const account = await changeOwnPassword(
        req.user!.accountId,
        req.body?.currentPassword,
        req.body?.newPassword
      );
      res.json({ user: toSignedInUser(account) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to change password');
    }
  });

  // --- User accounts (Admin only) ---

  app.get('/api/accounts', requireAuth, async (req: AuthRequest, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      res.json({ accounts: await listAccounts() });
    } catch (error) {
      handleRouteError(res, error, 'Failed to load user accounts');
    }
  });

  app.post('/api/accounts', requireAuth, async (req: AuthRequest, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const account = await createAccount(req.body || {});
      await writeAuditLogDb({
        ownerId: PLANT_ID,
        actor: await resolveActor(req),
        action: 'CREATE_USER_ACCOUNT',
        entityType: 'user',
        entityId: account.username,
        newValue: { username: account.username, displayName: account.displayName, role: account.role },
      });
      res.status(201).json({ account });
    } catch (error) {
      handleRouteError(res, error, 'Failed to create user account');
    }
  });

  app.patch('/api/accounts/:id', requireAuth, async (req: AuthRequest, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const { displayName, role, active } = req.body || {};
      const account = await updateAccount(req.user!.accountId, String(req.params.id), {
        displayName,
        role,
        active,
      });
      await writeAuditLogDb({
        ownerId: PLANT_ID,
        actor: await resolveActor(req),
        action: 'UPDATE_USER_ACCOUNT',
        entityType: 'user',
        entityId: account.username,
        newValue: { displayName: account.displayName, role: account.role, active: account.active },
      });
      res.json({ account });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update user account');
    }
  });

  app.post('/api/accounts/:id/reset-password', requireAuth, async (req: AuthRequest, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const account = await resetPassword(String(req.params.id), req.body?.newPassword);
      await writeAuditLogDb({
        ownerId: PLANT_ID,
        actor: await resolveActor(req),
        action: 'RESET_USER_PASSWORD',
        entityType: 'user',
        entityId: account.username,
        reason: 'Temporary password set by Admin',
      });
      res.json({ account });
    } catch (error) {
      handleRouteError(res, error, 'Failed to reset password');
    }
  });

  // --- Authenticated SQL REST API Routes ---

  app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
    try {
      const snapshot = await getWorkspaceSnapshot(PLANT_ID, 'plant@mes.local', 'Plant');
      // The shared plant's data, seen as the signed-in person.
      snapshot.profile = {
        ...snapshot.profile,
        role: req.user!.role,
        displayName: req.user!.name,
        email: req.user!.email,
      };
      res.json(snapshot);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load workspace';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/analytics/yield-trends', requireAuth, async (req: AuthRequest, res) => {
    try {
      const line = typeof req.query.line === 'string' ? req.query.line : undefined;
      const trends = await getBatchYieldTrendsDb(req.user!.uid, line);
      res.json(trends);
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Failed to load yield trend analytics';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/analytics/category-completion', requireAuth, async (req: AuthRequest, res) => {
    try {
      const breakdown = await getBatchCategoryCompletionDb(req.user!.uid);
      res.json(breakdown);
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to load category completion analytics';
      res.status(500).json({ error: msg });
    }
  });

  // Roles are now fixed per account and set by an Admin (Admin Settings > User Accounts).
  app.patch('/api/profile/role', requireAuth, (_req: AuthRequest, res) => {
    res.status(403).json({ error: 'Your role is set by an Admin in Admin Settings > User Accounts.' });
  });

  app.patch('/api/profile/plant-options', requireAuth, async (req: AuthRequest, res) => {
    try {
      const profile = await updatePlantOptionsDb(req.user!.uid, req.body, req.user!.role);
      res.json({ profile });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update plant options');
    }
  });

  // Delete a preset category (Formulas & BOM > Category Parameter Presets). Admin only.
  app.delete(
    '/api/profile/product-categories/:name',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = await resolveActor(req);
        const profile = await deleteProductCategoryDb(
          req.user!.uid,
          String(req.params.name),
          actor
        );
        res.json({ profile });
      } catch (error: unknown) {
        handleRouteError(res, error, 'Failed to delete category');
      }
    }
  );

  app.patch('/api/profile/role-permissions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const profile = await updateRolePermissionsDb(
        req.user!.uid,
        req.body?.rolePermissions,
        actor
      );
      res.json({ profile });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update role permissions');
    }
  });

  app.patch('/api/profile/category-parameter-presets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const profile = await updateCategoryParameterPresetsDb(
        req.user!.uid,
        req.body?.categoryParameterPresets,
        actor
      );
      res.json({ profile });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update category parameter templates');
    }
  });

  app.patch('/api/sensors/config', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const profile = await updateSensorConfigDb(req.user!.uid, req.body, actor);
      res.json({ profile });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update sensor adapter settings');
    }
  });

  app.patch('/api/profile/wms-config', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const profile = await updateWmsConfigDb(req.user!.uid, req.body, actor);
      res.json({ profile });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update WMS connector settings');
    }
  });

  app.post('/api/wms/import-raw-materials', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const mode = req.body?.mode === 'add' ? 'add' : 'set';
      const result = await importWmsRawMaterialsDb(
        req.user!.uid,
        req.body?.items,
        actor,
        mode
      );
      res.json(result);
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to import raw material stock');
    }
  });

  app.post('/api/wms/import-finished-goods', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const result = await importWmsFinishedGoodsDb(req.user!.uid, req.body?.items, actor);
      res.json(result);
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to import finished goods lots');
    }
  });

  app.post('/api/formulas', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const { archiveFormulaId, ...payload } = req.body;
      const id = await createFormulaVersionDb(req.user!.uid, payload, archiveFormulaId, actor);
      res.status(201).json({ id });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to create formula version');
    }
  });

  app.patch('/api/formulas/:id/process-parameters', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const formula = await updateFormulaProcessParametersDb(
        req.user!.uid,
        String(req.params.id),
        req.body.processParameters,
        actor,
        req.body.category
      );
      res.json({ formula });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update recipe process parameters');
    }
  });

  // Raw Materials & Packaging list: everyone can choose from it, only Admin can change it
  // (checked in src/db/materials.ts).
  app.post('/api/materials', requireAuth, async (req: AuthRequest, res) => {
    try {
      const material = await createMaterialDb(req.user!.uid, req.body || {}, await resolveActor(req));
      res.status(201).json({ material });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to add material');
    }
  });

  app.post('/api/materials/import', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json(await importMaterialsDb(req.user!.uid, req.body?.items, await resolveActor(req)));
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to import materials');
    }
  });

  app.patch('/api/materials/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const material = await updateMaterialDb(
        req.user!.uid,
        String(req.params.id),
        req.body || {},
        await resolveActor(req)
      );
      res.json({ material });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update material');
    }
  });

  app.delete('/api/materials/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteMaterialDb(req.user!.uid, String(req.params.id), await resolveActor(req));
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to delete material');
    }
  });

  // Monthly prices and formula costs: Admin only (checked in src/db/materialPrices.ts).
  // Without `confirmed: true` a change is only tried, to show which batches it would change.
  app.get('/api/material-prices', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      res.json(await getMaterialPricesDb(req.user!.uid, req.query.year, actor));
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to load the monthly prices');
    }
  });

  app.put('/api/material-prices', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json(await setMonthPriceDb(req.user!.uid, req.body || {}, await resolveActor(req)));
      if (req.body?.confirmed === true) kickApexWmsSync();
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to save the price');
    }
  });

  app.post('/api/material-prices/import', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json(await importMonthPricesDb(req.user!.uid, req.body || {}, await resolveActor(req)));
      if (req.body?.confirmed === true) kickApexWmsSync();
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to import the prices');
    }
  });

  app.get('/api/formulas/:id/cost', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      res.json(
        await getFormulaMonthCostDb(req.user!.uid, String(req.params.id), req.query.month, actor)
      );
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to work out the formula cost');
    }
  });

  // Price from the invoice, and converting older lots to kg / pcs: Admin only.
  app.patch('/api/raw-materials/:id/price', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await setLotPriceDb(
        req.user!.uid,
        String(req.params.id),
        req.body || {},
        await resolveActor(req)
      );
      res.json(result);
      kickApexWmsSync(); // corrected finished-goods costs
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to save the price');
    }
  });

  app.post('/api/raw-materials/:id/convert', requireAuth, async (req: AuthRequest, res) => {
    try {
      const lot = await convertLotToBaseUnitDb(
        req.user!.uid,
        String(req.params.id),
        req.body?.packSize ?? null,
        await resolveActor(req)
      );
      res.json({ lot });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to convert the lot');
    }
  });

  // Delete a formula version: Admin only, and only while no Job Order uses it.
  app.delete('/api/formulas/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await deleteFormulaVersionDb(req.user!.uid, String(req.params.id), actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to delete formula');
    }
  });

  app.post('/api/formulas/:id/approve', requireAuth, async (req: AuthRequest, res) => {
    try {
      await approveFormulaVersionDb(
        req.user!.uid,
        String(req.params.id),
        req.body.previousApprovedId
      );
      res.json({ ok: true });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to approve formula';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/raw-materials', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = await receiveRawMaterialLotDb(req.user!.uid, req.body);
      res.status(201).json({ id });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to receive raw lot');
    }
  });

  app.post('/api/raw-materials/:id/replenish', requireAuth, async (req: AuthRequest, res) => {
    try {
      await replenishRawMaterialLotDb(
        req.user!.uid,
        String(req.params.id),
        Number(req.body.addQty) || 0
      );
      res.json({ ok: true });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to replenish lot';
      res.status(500).json({ error: msg });
    }
  });

  app.patch('/api/raw-materials/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const lot = await adjustRawMaterialLotDb(
        req.user!.uid,
        String(req.params.id),
        req.body,
        await resolveActor(req)
      );
      res.json({ lot });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to adjust raw lot');
    }
  });

  // --- Raw lot documents: Delivery Order, Invoice, Certificate of Analysis ---
  // The file is sent as the raw request body (PDF / PNG / JPEG, max 10 MB).
  const rawDocumentBody = express.raw({ type: () => true, limit: '10mb' });
  app.post(
    '/api/raw-materials/:id/documents',
    requireAuth,
    (req, res, next) => {
      rawDocumentBody(req, res, (err?: unknown) => {
        if (err) {
          const tooLarge = (err as { type?: string }).type === 'entity.too.large';
          res
            .status(tooLarge ? 413 : 400)
            .json({ error: tooLarge ? 'The file is larger than 10 MB.' : 'Could not read the file.' });
          return;
        }
        next();
      });
    },
    async (req: AuthRequest, res) => {
      try {
        const doc = await addRawLotDocumentDb(req.user!.uid, String(req.params.id), {
          docType: req.query.type,
          fileName: req.query.name,
          data: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
          uploadedBy: req.user!.name || req.user!.username,
        });
        res.status(201).json({ document: doc });
      } catch (error: unknown) {
        handleRouteError(res, error, 'Failed to upload document');
      }
    }
  );

  app.get('/api/raw-lot-documents/:docId/file', requireAuth, async (req: AuthRequest, res) => {
    try {
      const doc = await getRawLotDocumentDb(req.user!.uid, String(req.params.docId));
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      res.setHeader('Content-Type', doc.mimeType);
      res.setHeader('Content-Length', String(doc.data.length));
      res.setHeader(
        'Content-Disposition',
        `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.end(doc.data);
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to open document');
    }
  });

  app.delete('/api/raw-lot-documents/:docId', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteRawLotDocumentDb(req.user!.uid, String(req.params.docId));
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to delete document');
    }
  });

  app.delete('/api/raw-materials/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteRawMaterialLotDb(
        req.user!.uid,
        String(req.params.id),
        await resolveActor(req)
      );
      res.json({ ok: true });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to delete raw lot';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/batches', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const id = await createWorkOrderDb(req.user!.uid, req.body, actor);
      res.status(201).json({ id });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to create job order');
    }
  });

  // Delete a Job Order: Admin only, and only before any material is issued.
  app.delete('/api/batches/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await deleteJobOrderDb(req.user!.uid, String(req.params.id), actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to delete Job Order');
    }
  });

  app.patch('/api/batches/:id/header', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const batch = await updateBatchHeaderDb(
        req.user!.uid,
        String(req.params.id),
        req.body,
        actor
      );
      res.json({ batch });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to update batch header');
    }
  });

  app.post('/api/batches/:id/check-availability', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const shortageCount = await runAvailabilityCheckDb(
        req.user!.uid,
        String(req.params.id),
        actor
      );
      res.json({ shortageCount });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed availability check');
    }
  });

  app.post('/api/batches/:id/release', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await releaseWorkOrderDb(req.user!.uid, String(req.params.id), actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to release job order');
    }
  });

  app.post('/api/batches/:id/allocate-material', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await allocateMaterialLotDb(req.user!.uid, String(req.params.id), req.body, actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to allocate raw material lot');
    }
  });

  app.post('/api/batches/:id/issue-material', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await issueMaterialLotDb(req.user!.uid, String(req.params.id), req.body, actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to issue material lot');
    }
  });

  app.patch(
    '/api/batches/:id/issued-materials/:materialCode',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = await resolveActor(req);
        await updateIssuedMaterialLotDb(
          req.user!.uid,
          String(req.params.id),
          String(req.params.materialCode),
          req.body,
          actor
        );
        res.json({ ok: true });
      } catch (error: unknown) {
        handleRouteError(res, error, 'Failed to update issued material lot');
      }
    }
  );

  app.post('/api/batches/:id/process-checks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await recordProcessCheckDb(req.user!.uid, String(req.params.id), req.body, actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to record process check');
    }
  });

  app.post('/api/batches/:id/sensor-readings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const result = await ingestSensorReadingsDb(
        req.user!.uid,
        String(req.params.id),
        req.body,
        actor
      );
      res.json(result);
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to ingest sensor readings');
    }
  });

  app.patch(
    '/api/batches/:id/process-checks/:checkId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = await resolveActor(req);
        await updateProcessCheckDb(
          req.user!.uid,
          String(req.params.id),
          String(req.params.checkId),
          req.body,
          actor
        );
        res.json({ ok: true });
      } catch (error: unknown) {
        handleRouteError(res, error, 'Failed to update process reading');
      }
    }
  );

  app.delete(
    '/api/batches/:id/process-checks/:checkId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = await resolveActor(req);
        const override =
          req.body && typeof req.body === 'object'
            ? {
                authorizedOverride: Boolean(req.body.authorizedOverride),
                overrideReason:
                  typeof req.body.overrideReason === 'string'
                    ? req.body.overrideReason
                    : undefined,
              }
            : undefined;
        await deleteProcessCheckDb(
          req.user!.uid,
          String(req.params.id),
          String(req.params.checkId),
          override,
          actor
        );
        res.json({ ok: true });
      } catch (error: unknown) {
        handleRouteError(res, error, 'Failed to delete process reading');
      }
    }
  );

  app.post('/api/batches/:id/report-output', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await reportBatchOutputDb(req.user!.uid, String(req.params.id), req.body, actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to report batch output');
    }
  });

  app.post('/api/batches/:id/qc-review', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await startQcReviewDb(req.user!.uid, String(req.params.id), actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to move batch to QC review');
    }
  });

  app.post('/api/batches/:id/qc-decision', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const finishedGoodId = await executeQcDecisionDb(
        req.user!.uid,
        String(req.params.id),
        req.body,
        actor
      );
      res.json({ finishedGoodId });
      kickApexWmsSync(); // send the lot (or its QC hold) to ApexWMS straight away
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to record QC decision');
    }
  });

  // Latest real sensor readings from the database (Overview live chart polls this).
  app.get('/api/sensors', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json({ sensors: await listSensorsDb(req.user!.uid) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to load sensor readings');
    }
  });

  app.get('/api/apexwms-sync/status', requireAuth, (_req, res) => {
    res.json(getApexWmsSyncStatus());
  });

  app.post('/api/batches/:id/close', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      await closeProductionBatchDb(req.user!.uid, String(req.params.id), actor);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to close batch');
    }
  });

  app.get('/api/batches', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json(await listBatchesDb(req.user!.uid, req.query));
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to load job orders');
    }
  });

  app.get('/api/batches/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json(await getBatchDetailDb(req.user!.uid, String(req.params.id)));
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to load the job order');
    }
  });

  app.get('/api/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json(await getFullHistoryDb(req.user!.uid));
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to load all job orders');
    }
  });

  app.get('/api/history/finished-goods', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json({ finishedGoods: await getAllFinishedGoodsDb(req.user!.uid) });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to load all finished goods');
    }
  });

  app.get('/api/batches/:id/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const logs = await getBatchAuditLogsDb(req.user!.uid, String(req.params.id));
      res.json({ logs });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to load batch audit logs');
    }
  });

  app.get('/api/finished-goods/:id/genealogy', requireAuth, async (req: AuthRequest, res) => {
    try {
      const genealogy = await getFinishedGoodGenealogyDb(
        req.user!.uid,
        String(req.params.id)
      );
      res.json(genealogy);
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to load backward lot genealogy');
    }
  });

  app.post('/api/finished-goods/:id/shipments', requireAuth, async (req: AuthRequest, res) => {
    try {
      await recordCustomerShipmentDb(req.user!.uid, String(req.params.id), req.body);
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to record shipment');
    }
  });

  app.post('/api/sensors', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sensor = await upsertThermalSensorDb(req.user!.uid, req.body);
      res.status(201).json({ sensor });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Failed to save thermal probe';
      res.status(500).json({ error: msg });
    }
  });

  app.patch('/api/sensors/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await updateThermalSensorDb(req.user!.uid, String(req.params.id), req.body);
      res.json({ ok: true });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to update sensor';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/sensors/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteThermalSensorDb(req.user!.uid, String(req.params.id));
      res.json({ ok: true });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Failed to delete thermal probe';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/sensors/maintenance-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sensorId =
        typeof req.query.sensorId === 'string' ? req.query.sensorId : undefined;
      const logs = await getSensorMaintenanceLogsDb(req.user!.uid, sensorId);
      res.json({ logs });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Failed to load sensor maintenance logs';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/sensors/:id/maintenance-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const log = await createSensorMaintenanceLogDb(
        req.user!.uid,
        String(req.params.id),
        req.body
      );
      res.status(201).json({ log });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Failed to record sensor maintenance log';
      res.status(500).json({ error: msg });
    }
  });

  app.delete(
    '/api/sensors/maintenance-logs/:logId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        await deleteSensorMaintenanceLogDb(req.user!.uid, String(req.params.logId));
        res.json({ ok: true });
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : 'Failed to remove maintenance log';
        res.status(500).json({ error: msg });
      }
    }
  );

  app.post('/api/batch-checks/specs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await resolveActor(req);
      const spec = await upsertBatchCheckSpecDb(req.user!.uid, req.body, actor);
      res.status(201).json({ spec });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to save batch requirement');
    }
  });

  app.delete('/api/batch-checks/specs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteBatchCheckSpecDb(req.user!.uid, String(req.params.id));
      res.json({ ok: true });
    } catch (error: unknown) {
      handleRouteError(res, error, 'Failed to delete batch requirement');
    }
  });

  app.post(
    '/api/batch-checks/specs/:specId/records',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = await resolveActor(req);
        const record = await createBatchCheckRecordDb(
          req.user!.uid,
          String(req.params.specId),
          req.body,
          actor
        );
        res.status(201).json({ record });
      } catch (error: unknown) {
        handleRouteError(res, error, 'Failed to record batch condition');
      }
    }
  );

  app.patch(
    '/api/batch-checks/records/:recordId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = await resolveActor(req);
        const record = await updateBatchCheckRecordDb(
          req.user!.uid,
          String(req.params.recordId),
          req.body,
          actor
        );
        res.json({ record });
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : 'Failed to update batch record';
        const status =
          msg.includes('required') ||
          msg.includes('requires') ||
          msg.includes('Record at least') ||
          msg.includes('not found')
            ? 400
            : 500;
        res.status(status).json({ error: msg });
      }
    }
  );

  app.delete(
    '/api/batch-checks/records/:recordId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = await resolveActor(req);
        await deleteBatchCheckRecordDb(req.user!.uid, String(req.params.recordId), actor);
        res.json({ ok: true });
      } catch (error: unknown) {
        handleRouteError(res, error, 'Failed to remove batch record');
      }
    }
  );

  app.post('/api/production-lines', requireAuth, async (req: AuthRequest, res) => {
    try {
      const line = await upsertProductionLineDb(req.user!.uid, req.body);
      res.status(201).json({ line });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to save production line setting';
      res.status(500).json({ error: msg });
    }
  });

  app.patch(
    '/api/production-lines/:id/status',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const line = await updateProductionLineStatusDb(
          req.user!.uid,
          String(req.params.id),
          req.body.status
        );
        res.json({ line });
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : 'Failed to update line status';
        res.status(500).json({ error: msg });
      }
    }
  );

  app.delete(
    '/api/production-lines/:id',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        await deleteProductionLineDb(req.user!.uid, String(req.params.id));
        res.json({ ok: true });
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : 'Failed to remove production line';
        res.status(500).json({ error: msg });
      }
    }
  );

  // --- Vite Dev Middleware or Static Production Build ---
  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: hmrDisabled ? false : { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay {}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Manufacturing Execution System standalone server listening on http://0.0.0.0:${PORT}`);
    startApexWmsSync();
  });
}

void startServer();
