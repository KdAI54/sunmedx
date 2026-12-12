import { Hono } from 'hono';
import type {
  AssetCriticality,
  CallChannel,
  CallLogStatus,
  CallPriority,
  ComplaintCategory,
  UserRole,
  WorkOrder,
  WorkOrderStatus,
} from '../types/cmms.ts';
import {
  calculateAssetRiskScore,
  calculateComplianceReadiness,
  calculateMtbfAndMttr,
  calculateVendorScore,
  canCloseWorkOrder,
  derivePriorityFromCriticality,
  evaluateCalibrationStatus,
  evaluateContractStatus,
  evaluatePmTrigger,
  mapCallPriorityToWoPriority,
} from '../utils/cmmsRules.ts';
import { getChecklistStepsForTemplate, isStepOutOfTolerance } from '../utils/pmChecklists.ts';
import { hashPasswordPortable, randomId } from './crypto.ts';
import {
  ALLOWED_CALL_CHANNELS,
  ALLOWED_CALL_PRIORITIES,
  ALLOWED_CALL_STATUSES,
  ALLOWED_COMPLAINT_CATEGORIES,
  CALL_LOG_SELECT_BASE,
  WO_SELECT_BASE,
  decodeBase64ToBytes,
  mapAssetRow,
  mapCalibrationRow,
  mapCallLogRow,
  mapCapaRow,
  mapComplianceRow,
  mapContractRow,
  mapPmRow,
  mapWorkOrderRow,
  maybeOffloadDataUrlToStore,
  recordCallLogActivityAsync,
  recordWoActivityAsync,
} from './mappers.ts';
import { requireAuthMiddleware, requireRoleMiddleware } from './middleware.ts';
import {
  checkCallLogEscalationsAsync,
  createNotificationAsync,
  runBackgroundChecksAsync,
} from './services.ts';
import type { ApiContextVars } from './types.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function registerCmmsRoutes(api: Hono<{ Variables: ApiContextVars }>) {
  // Reference Data
  api.get('/departments', requireAuthMiddleware, async (c) => {
    const rows = await c
      .get('db')
      .all(`SELECT id, hospital_id as hospitalId, name, floor, head_name as headName FROM departments ORDER BY name`);
    return c.json(rows);
  });

  // Assets (Module 1)
  api.get('/assets', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const departmentId = c.req.query('departmentId');
    const criticality = c.req.query('criticality');
    const status = c.req.query('status');
    const search = c.req.query('search');

    let query = `
      SELECT a.*, d.name as department_name,
        (SELECT MAX(pm.last_completed_at) FROM preventive_maintenance_schedules pm WHERE pm.asset_id = a.id) as last_pm_date,
        (SELECT MIN(c.next_due_at) FROM calibrations c WHERE c.asset_id = a.id) as calibration_due_date
      FROM assets a
      LEFT JOIN departments d ON d.id = a.department_id
      WHERE 1=1
    `;
    const params: string[] = [];

    if (user?.role === 'VENDOR' && user.vendorId) {
      const contracts = await db.all<{ covered_asset_ids: string }>(
        `SELECT covered_asset_ids FROM contracts WHERE vendor_id = ?`,
        [user.vendorId]
      );
      const allowedIds = new Set<string>();
      for (const ct of contracts) {
        const ids = JSON.parse(ct.covered_asset_ids || '[]') as string[];
        ids.forEach((id) => allowedIds.add(id));
      }
      if (allowedIds.size === 0) return c.json([]);
      const placeholders = Array.from(allowedIds)
        .map(() => '?')
        .join(',');
      query += ` AND a.id IN (${placeholders})`;
      params.push(...Array.from(allowedIds));
    }

    if (departmentId && departmentId !== 'ALL') {
      query += ` AND a.department_id = ?`;
      params.push(departmentId);
    }
    if (criticality && criticality !== 'ALL') {
      query += ` AND a.criticality = ?`;
      params.push(criticality);
    }
    if (status && status !== 'ALL') {
      query += ` AND a.status = ?`;
      params.push(status);
    }
    if (search && search.trim()) {
      const term = `%${search.trim().toLowerCase()}%`;
      query += ` AND (lower(a.name) LIKE ? OR lower(a.make) LIKE ? OR lower(a.model) LIKE ? OR lower(a.serial_number) LIKE ? OR lower(a.umdns_code) LIKE ?)`;
      params.push(term, term, term, term, term);
    }

    query += ` ORDER BY a.risk_score DESC, a.name ASC`;
    const rows = await db.all<Record<string, unknown>>(query, params);
    return c.json(rows.map(mapAssetRow));
  });

  api.post(
    '/assets',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const required = ['name', 'make', 'model', 'serialNumber', 'departmentId', 'criticality'];
      for (const field of required) {
        if (typeof b[field] !== 'string' || !String(b[field]).trim()) {
          return c.json({ error: `Field '${field}' is required.` }, 400);
        }
      }

      const existingSn = await db.get(`SELECT id FROM assets WHERE serial_number = ?`, [
        String(b.serialNumber).trim(),
      ]);
      if (existingSn) {
        return c.json({ error: 'An asset with this serial number already exists.' }, 409);
      }

      const id = randomId('ast', 6);
      const nowIso = new Date().toISOString();
      const criticality = String(b.criticality) as AssetCriticality;
      const expectedLifespanYears = Number(b.expectedLifespanYears) || 8;
      const purchaseDate = String(b.purchaseDate || nowIso.slice(0, 10));
      const ageYears = Math.max(
        0,
        (Date.now() - new Date(purchaseDate).getTime()) / (1000 * 60 * 60 * 24 * 365)
      );
      const riskScore = calculateAssetRiskScore({
        criticality,
        ageYears,
        expectedLifespanYears,
        openWorkOrdersCount: 0,
        recentFailuresCount: 0,
        isCalibrationOverdueOrFailed: false,
        isPmOverdue: false,
      });

      await db.run(
        `INSERT INTO assets (
          id, hospital_id, department_id, name, make, model, serial_number, umdns_code, ecri_code,
          criticality, purchase_date, installation_date, warranty_expiry, expected_lifespan_years,
          purchase_cost, current_location, firmware_version, status, qr_code_url, rfid_tag,
          risk_score, run_hours, use_cycles, created_at, updated_at
        ) VALUES (?, 'hosp-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          String(b.departmentId),
          String(b.name).trim(),
          String(b.make).trim(),
          String(b.model).trim(),
          String(b.serialNumber).trim(),
          String(b.umdnsCode || '10-000').trim(),
          String(b.ecriCode || 'ECRI-00000').trim(),
          criticality,
          purchaseDate,
          String(b.installationDate || purchaseDate),
          String(b.warrantyExpiry || nowIso.slice(0, 10)),
          expectedLifespanYears,
          Number(b.purchaseCost) || 0,
          String(b.currentLocation || 'Clinical Receiving Bay').trim(),
          String(b.firmwareVersion || 'v1.0.0').trim(),
          `/assets/${id}/qr`,
          b.rfidTag ? String(b.rfidTag).trim() : `RFID-${id.toUpperCase()}`,
          riskScore,
          Number(b.runHours) || 0,
          Number(b.useCycles) || 0,
          nowIso,
          nowIso,
        ]
      );

      const created = await db.get<Record<string, unknown>>(
        `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ?`,
        [id]
      );
      return c.json(mapAssetRow(created!), 201);
    }
  );

  api.get('/assets/:id', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const id = c.req.param('id') || '';
    const assetRow = await db.get<Record<string, unknown>>(
      `SELECT a.*, d.name as department_name,
        (SELECT MAX(pm.last_completed_at) FROM preventive_maintenance_schedules pm WHERE pm.asset_id = a.id) as last_pm_date,
        (SELECT MIN(c.next_due_at) FROM calibrations c WHERE c.asset_id = a.id) as calibration_due_date
       FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ?`,
      [id]
    );
    if (!assetRow) {
      return c.json({ error: 'Asset not found' }, 404);
    }

    const [workOrders, calibrations, pmSchedules, pmExecutionsRows, allContracts, callLogRows] =
      await Promise.all([
        db.all<Record<string, unknown>>(
          `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality
           FROM work_orders wo JOIN assets a ON a.id = wo.asset_id
           WHERE wo.asset_id = ? ORDER BY wo.reported_at DESC`,
          [id]
        ),
        db.all<Record<string, unknown>>(
          `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
           FROM calibrations c
           JOIN assets a ON a.id = c.asset_id
           LEFT JOIN departments d ON d.id = a.department_id
           WHERE c.asset_id = ? ORDER BY c.performed_at DESC`,
          [id]
        ),
        db.all<Record<string, unknown>>(
          `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial FROM preventive_maintenance_schedules pm JOIN assets a ON a.id = pm.asset_id
           WHERE pm.asset_id = ? ORDER BY pm.next_due_at ASC`,
          [id]
        ),
        db.all<Record<string, unknown>>(
          `SELECT * FROM pm_executions WHERE asset_id = ? ORDER BY performed_at DESC`,
          [id]
        ),
        db.all<Record<string, unknown>>(
          `SELECT c.*, v.name as vendor_name FROM contracts c JOIN vendors v ON v.id = c.vendor_id`
        ),
        db
          .all<Record<string, unknown>>(
            `${CALL_LOG_SELECT_BASE} WHERE cl.asset_id = ? ORDER BY cl.received_at DESC`,
            [id]
          )
          .catch(() => []),
      ]);
    const activeContractRow = allContracts.find((ct) => {
      const covered = JSON.parse(String(ct.covered_asset_ids || '[]')) as string[];
      return covered.includes(id);
    });

    return c.json({
      asset: mapAssetRow(assetRow),
      workOrders: workOrders.map(mapWorkOrderRow),
      calibrations: calibrations.map(mapCalibrationRow),
      pmSchedules: pmSchedules.map(mapPmRow),
      pmExecutions: pmExecutionsRows.map((ex) => ({
        id: String(ex.id),
        pmScheduleId: String(ex.pm_schedule_id),
        assetId: String(ex.asset_id),
        checklistTemplateId: String(ex.checklist_template_id),
        performedBy: String(ex.performed_by),
        performedAt: String(ex.performed_at),
        checklistPassed: Boolean(ex.checklist_passed),
        stepResults: JSON.parse(String(ex.step_results || '[]')),
        notes: ex.notes ? String(ex.notes) : null,
        signatureDataUrl: ex.signature_data_url ? String(ex.signature_data_url) : null,
        certificateUrl: ex.certificate_url ? String(ex.certificate_url) : null,
        certificateFileName: ex.certificate_file_name ? String(ex.certificate_file_name) : null,
        nextDueAt: String(ex.next_due_at),
      })),
      contract: activeContractRow ? mapContractRow(activeContractRow) : null,
      callLogs: callLogRows.map(mapCallLogRow),
    });
  });

  api.put(
    '/assets/:id',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const id = c.req.param('id');
      const existing = await db.get<Record<string, unknown>>(`SELECT * FROM assets WHERE id = ?`, [id]);
      if (!existing) return c.json({ error: 'Asset not found' }, 404);

      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      await db.run(
        `UPDATE assets SET
          name = COALESCE(?, name),
          current_location = COALESCE(?, current_location),
          firmware_version = COALESCE(?, firmware_version),
          status = COALESCE(?, status),
          run_hours = COALESCE(?, run_hours),
          use_cycles = COALESCE(?, use_cycles),
          updated_at = ?
        WHERE id = ?`,
        [
          b.name != null ? String(b.name) : null,
          b.currentLocation != null ? String(b.currentLocation) : null,
          b.firmwareVersion != null ? String(b.firmwareVersion) : null,
          b.status != null ? String(b.status) : null,
          b.runHours != null ? Number(b.runHours) : null,
          b.useCycles != null ? Number(b.useCycles) : null,
          nowIso,
          id,
        ]
      );

      const updated = await db.get<Record<string, unknown>>(
        `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ?`,
        [id]
      );
      return c.json(mapAssetRow(updated!));
    }
  );

  api.delete(
    '/assets/:id',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const id = c.req.param('id');
      const existing = await db.get(`SELECT id FROM assets WHERE id = ?`, [id]);
      if (!existing) return c.json({ error: 'Asset not found' }, 404);
      await db.run(`UPDATE assets SET status = 'DECOMMISSIONED', updated_at = ? WHERE id = ?`, [
        new Date().toISOString(),
        id,
      ]);
      return c.json({ ok: true, id, status: 'DECOMMISSIONED' });
    }
  );

  // Work Orders (Module 2)
  api.get('/work-orders', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const status = c.req.query('status');
    const priority = c.req.query('priority');
    const search = c.req.query('search');

    let query = `${WO_SELECT_BASE} WHERE 1=1`;
    const params: string[] = [];

    if (user?.role === 'VENDOR' && user.vendorId) {
      query += ` AND wo.vendor_id = ?`;
      params.push(user.vendorId);
    }
    if (status && status !== 'ALL') {
      query += ` AND wo.status = ?`;
      params.push(status);
    }
    if (priority && priority !== 'ALL') {
      query += ` AND wo.priority = ?`;
      params.push(priority);
    }
    if (search && search.trim()) {
      const term = `%${search.trim().toLowerCase()}%`;
      query += ` AND (lower(wo.id) LIKE ? OR lower(a.name) LIKE ? OR lower(a.serial_number) LIKE ? OR lower(wo.fault_description) LIKE ? OR lower(wo.assigned_to) LIKE ?)`;
      params.push(term, term, term, term, term);
    }

    query += ` ORDER BY wo.reported_at DESC`;
    const rows = await db.all<Record<string, unknown>>(query, params);
    return c.json(rows.map(mapWorkOrderRow));
  });

  api.post(
    '/work-orders',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (!b.assetId || !b.faultDescription || !String(b.faultDescription).trim()) {
        return c.json({ error: 'Asset and fault description are required.' }, 400);
      }

      const asset = await db.get<Record<string, unknown>>(`SELECT * FROM assets WHERE id = ?`, [
        String(b.assetId),
      ]);
      if (!asset) {
        return c.json({ error: 'Referenced asset not found.' }, 404);
      }

      const criticality = asset.criticality as AssetCriticality;
      const priority = (
        b.priority ? String(b.priority) : derivePriorityFromCriticality(criticality)
      ) as WorkOrder['priority'];
      const type = String(b.type || 'CORRECTIVE') as WorkOrder['type'];
      const slaHours =
        priority === 'CRITICAL' ? 4 : priority === 'HIGH' ? 12 : priority === 'MEDIUM' ? 24 : 72;
      const now = new Date();
      const slaDeadline = new Date(now.getTime() + slaHours * 60 * 60 * 1000).toISOString();
      const capaRequired =
        b.capaRequired !== undefined
          ? Boolean(b.capaRequired)
          : criticality === 'LIFE_SUPPORT' || priority === 'CRITICAL';

      const id = randomId('wo', 6);
      const assignedTo = String(b.assignedTo || 'Rajesh Patel').trim();
      const actor = user?.name || String(b.reportedBy || 'BME Staff');

      await db.run(
        `INSERT INTO work_orders (
          id, asset_id, hospital_id, type, priority, status, reported_by, assigned_to,
          reported_at, fault_description, labor_hours, sla_deadline, escalation_level,
          capa_required, vendor_id, created_at, updated_at
        ) VALUES (?, ?, 'hosp-01', ?, ?, 'OPEN', ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
        [
          id,
          String(b.assetId),
          type,
          priority,
          actor,
          assignedTo,
          now.toISOString(),
          String(b.faultDescription).trim(),
          slaDeadline,
          capaRequired ? 1 : 0,
          b.vendorId ? String(b.vendorId) : null,
          now.toISOString(),
          now.toISOString(),
        ]
      );

      await recordWoActivityAsync(db, id, 'CREATED', null, 'OPEN', `Work order created (${priority} · ${type})`, actor);

      if (type === 'CORRECTIVE' && asset.status === 'ACTIVE') {
        await db.run(`UPDATE assets SET status = 'UNDER_MAINTENANCE', updated_at = ? WHERE id = ?`, [
          now.toISOString(),
          String(b.assetId),
        ]);
      }

      await createNotificationAsync(db, {
        title: `Work Order Assigned (${priority})`,
        message: `${id.toUpperCase()} assigned to ${assignedTo} for ${String(asset.name)}.`,
        severity: priority === 'CRITICAL' ? 'CRITICAL' : 'INFO',
        channel: 'IN_APP',
        targetRole: 'ALL',
        entityType: 'work_order',
        entityId: id,
      });

      const created = await db.get<Record<string, unknown>>(`${WO_SELECT_BASE} WHERE wo.id = ?`, [id]);
      return c.json(mapWorkOrderRow(created!), 201);
    }
  );

  api.get('/work-orders/:id', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const id = c.req.param('id');
    const row = await db.get<Record<string, unknown>>(`${WO_SELECT_BASE} WHERE wo.id = ?`, [id]);
    if (!row) return c.json({ error: 'Work order not found' }, 404);

    if (user?.role === 'VENDOR' && row.vendor_id !== user.vendorId) {
      return c.json({ error: 'Vendors can only access their assigned work orders.' }, 403);
    }

    const [capaRow, activities, photos] = await Promise.all([
      db.get<Record<string, unknown>>(`SELECT * FROM capa_records WHERE work_order_id = ?`, [id]),
      db.all(
        `SELECT id, work_order_id as workOrderId, action, from_status as fromStatus, to_status as toStatus,
                note, performed_by as performedBy, created_at as createdAt
         FROM work_order_activity WHERE work_order_id = ? ORDER BY created_at DESC`,
        [id]
      ),
      db.all(
        `SELECT id, work_order_id as workOrderId, caption, image_url as imageUrl,
                uploaded_by as uploadedBy, created_at as createdAt
         FROM work_order_photos WHERE work_order_id = ? ORDER BY created_at DESC`,
        [id]
      ),
    ]);

    return c.json({
      workOrder: mapWorkOrderRow(row),
      capa: capaRow ? mapCapaRow(capaRow) : null,
      activities,
      photos,
    });
  });

  api.put(
    '/work-orders/:id',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const id = c.req.param('id') || '';
      const row = await db.get<Record<string, unknown>>(`SELECT * FROM work_orders WHERE id = ?`, [id]);
      if (!row) return c.json({ error: 'Work order not found' }, 404);
      if (user?.role === 'VENDOR' && row.vendor_id !== user.vendorId) {
        return c.json({ error: 'Access denied to this work order.' }, 403);
      }

      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const prevStatus = row.status as WorkOrderStatus;
      const targetStatus = b.status ? (String(b.status) as WorkOrderStatus) : prevStatus;

      if (targetStatus === 'CLOSED') {
        const capaRow = await db.get<Record<string, unknown>>(
          `SELECT * FROM capa_records WHERE work_order_id = ?`,
          [id]
        );
        const gate = canCloseWorkOrder(
          { capaRequired: Boolean(row.capa_required), capaId: row.capa_id ? String(row.capa_id) : null },
          capaRow ? mapCapaRow(capaRow) : null
        );
        if (!gate.allowed) {
          return c.json({ error: gate.reason, code: 'CAPA_ENFORCEMENT_GATE' }, 422);
        }
      }

      const nowIso = new Date().toISOString();
      const acknowledgedAt =
        targetStatus !== 'OPEN' && !row.acknowledged_at ? nowIso : (row.acknowledged_at as string | null);
      const closedAt = targetStatus === 'CLOSED' ? (row.closed_at as string | null) || nowIso : null;

      await db.run(
        `UPDATE work_orders SET
          status = ?,
          findings = COALESCE(?, findings),
          parts_used = COALESCE(?, parts_used),
          labor_hours = COALESCE(?, labor_hours),
          assigned_to = COALESCE(?, assigned_to),
          acknowledged_at = ?,
          closed_at = ?,
          updated_at = ?
        WHERE id = ?`,
        [
          targetStatus,
          b.findings !== undefined ? String(b.findings) : null,
          b.partsUsed !== undefined ? String(b.partsUsed) : null,
          b.laborHours !== undefined ? Number(b.laborHours) : null,
          b.assignedTo !== undefined ? String(b.assignedTo) : null,
          acknowledgedAt,
          closedAt,
          nowIso,
          id,
        ]
      );

      const actor = user?.name || 'BME Engineer';
      if (targetStatus !== prevStatus) {
        await recordWoActivityAsync(
          db,
          id,
          'STATUS_CHANGE',
          prevStatus,
          targetStatus,
          `Status transitioned from ${prevStatus} to ${targetStatus}`,
          actor
        );
      } else if (b.findings !== undefined || b.partsUsed !== undefined || b.laborHours !== undefined) {
        await recordWoActivityAsync(
          db,
          id,
          'NOTES_UPDATED',
          prevStatus,
          targetStatus,
          'Updated diagnostic findings, spare parts, and labor hours.',
          actor
        );
      }

      const updated = await db.get<Record<string, unknown>>(`${WO_SELECT_BASE} WHERE wo.id = ?`, [id]);
      return c.json(mapWorkOrderRow(updated!));
    }
  );

  api.post(
    '/work-orders/:id/capa',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const id = c.req.param('id') || '';
      const wo = await db.get<Record<string, unknown>>(`SELECT * FROM work_orders WHERE id = ?`, [id]);
      if (!wo) return c.json({ error: 'Work order not found' }, 404);

      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const whys = [b.rootCauseWhy1, b.rootCauseWhy2, b.rootCauseWhy3, b.rootCauseWhy4, b.rootCauseWhy5];
      if (
        whys.some((w) => !w || !String(w).trim()) ||
        !b.correctiveAction ||
        !String(b.correctiveAction).trim() ||
        !b.actionOwner ||
        !String(b.actionOwner).trim() ||
        !b.actionDueDate ||
        !String(b.actionDueDate).trim() ||
        !b.effectivenessCheckDue ||
        !String(b.effectivenessCheckDue).trim()
      ) {
        return c.json(
          {
            error:
              'All 5-Whys (Why 1 through Why 5), corrective action, action owner, due date, and effectiveness verification date are required.',
          },
          400
        );
      }

      const nowIso = new Date().toISOString();
      const existing = await db.get<{ id: string }>(`SELECT id FROM capa_records WHERE work_order_id = ?`, [id]);
      const capaId = existing?.id || randomId('capa', 6);
      const actionDue = String(b.actionDueDate).trim();
      const effectivenessDue = String(b.effectivenessCheckDue).trim();

      if (existing) {
        await db.run(
          `UPDATE capa_records SET
            root_cause_why1 = ?, root_cause_why2 = ?, root_cause_why3 = ?, root_cause_why4 = ?, root_cause_why5 = ?,
            corrective_action = ?, action_owner = ?, action_due_date = ?, action_status = ?,
            effectiveness_check_due = ?, effectiveness_result = ?, effectiveness_verified_at = ?, updated_at = ?
          WHERE id = ?`,
          [
            String(b.rootCauseWhy1).trim(),
            String(b.rootCauseWhy2).trim(),
            String(b.rootCauseWhy3).trim(),
            String(b.rootCauseWhy4).trim(),
            String(b.rootCauseWhy5).trim(),
            String(b.correctiveAction).trim(),
            String(b.actionOwner).trim(),
            actionDue,
            String(b.actionStatus || 'COMPLETED'),
            effectivenessDue,
            b.effectivenessResult ? String(b.effectivenessResult).trim() : null,
            b.effectivenessResult ? nowIso : null,
            nowIso,
            capaId,
          ]
        );
      } else {
        await db.run(
          `INSERT INTO capa_records (
            id, work_order_id, root_cause_why1, root_cause_why2, root_cause_why3, root_cause_why4, root_cause_why5,
            corrective_action, action_owner, action_due_date, action_status, effectiveness_check_due,
            effectiveness_result, effectiveness_verified_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            capaId,
            id,
            String(b.rootCauseWhy1).trim(),
            String(b.rootCauseWhy2).trim(),
            String(b.rootCauseWhy3).trim(),
            String(b.rootCauseWhy4).trim(),
            String(b.rootCauseWhy5).trim(),
            String(b.correctiveAction).trim(),
            String(b.actionOwner).trim(),
            actionDue,
            String(b.actionStatus || 'COMPLETED'),
            effectivenessDue,
            b.effectivenessResult ? String(b.effectivenessResult).trim() : null,
            b.effectivenessResult ? nowIso : null,
            nowIso,
            nowIso,
          ]
        );
      }

      await db.run(`UPDATE work_orders SET capa_id = ?, updated_at = ? WHERE id = ?`, [capaId, nowIso, id]);
      await recordWoActivityAsync(
        db,
        id,
        'CAPA_SAVED',
        String(wo.status),
        String(wo.status),
        `5-Why CAPA (${capaId.toUpperCase()}) completed and linked by ${user?.name || 'BME Staff'}.`,
        user?.name || 'BME Staff'
      );

      const saved = await db.get<Record<string, unknown>>(`SELECT * FROM capa_records WHERE id = ?`, [capaId]);
      return c.json(mapCapaRow(saved!));
    }
  );

  api.post(
    '/work-orders/:id/photos',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const store = c.get('store');
      const user = c.get('user');
      const id = c.req.param('id') || '';
      const wo = await db.get<{ id: string; status: string }>(
        `SELECT id, status FROM work_orders WHERE id = ?`,
        [id]
      );
      if (!wo) return c.json({ error: 'Work order not found' }, 404);

      const b = (await c.req.json().catch(() => ({}))) as { caption?: string; imageUrl?: string };
      if (!b.caption?.trim() || !b.imageUrl?.startsWith('data:image/')) {
        return c.json({ error: 'Photo caption and valid image payload are required.' }, 400);
      }
      if (b.imageUrl.length > 2_000_000) {
        return c.json({ error: 'Image attachment exceeds 2MB limit.' }, 400);
      }

      const photoId = randomId('pho', 6);
      const storedUrl = await maybeOffloadDataUrlToStore(store, 'photos', `${id}-${photoId}`, b.imageUrl);
      const nowIso = new Date().toISOString();
      const actor = user?.name || 'BME Engineer';
      await db.run(
        `INSERT INTO work_order_photos (id, work_order_id, caption, image_url, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [photoId, id, b.caption.trim(), storedUrl, actor, nowIso]
      );

      await recordWoActivityAsync(
        db,
        id,
        'PHOTO_ADDED',
        wo.status,
        wo.status,
        `Uploaded inspection photo: ${b.caption.trim()}`,
        actor
      );

      return c.json(
        {
          id: photoId,
          workOrderId: id,
          caption: b.caption.trim(),
          imageUrl: storedUrl,
          uploadedBy: actor,
          createdAt: nowIso,
        },
        201
      );
    }
  );

  api.post(
    '/work-orders/:id/signoff',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const id = c.req.param('id') || '';
      const row = await db.get<Record<string, unknown>>(`SELECT * FROM work_orders WHERE id = ?`, [id]);
      if (!row) return c.json({ error: 'Work order not found' }, 404);

      const b = (await c.req.json().catch(() => ({}))) as {
        technicianName?: string;
        supervisorApprovedBy?: string;
      };
      const nowIso = new Date().toISOString();
      const signer = b.technicianName?.trim() || user?.name || 'BME Technician';
      const supervisor = b.supervisorApprovedBy?.trim() || null;

      await db.run(
        `UPDATE work_orders SET signed_off_by = ?, signed_off_at = ?, supervisor_approved_by = COALESCE(?, supervisor_approved_by), updated_at = ? WHERE id = ?`,
        [signer, nowIso, supervisor, nowIso, id]
      );

      await recordWoActivityAsync(
        db,
        id,
        'SIGNED_OFF',
        String(row.status),
        String(row.status),
        `Digital sign-off by ${signer}${supervisor ? ` · Supervisor approved: ${supervisor}` : ''}.`,
        signer
      );

      const updated = await db.get<Record<string, unknown>>(`${WO_SELECT_BASE} WHERE wo.id = ?`, [id]);
      return c.json(mapWorkOrderRow(updated!));
    }
  );

  api.post(
    '/work-orders/:id/close',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const id = c.req.param('id') || '';
      const row = await db.get<Record<string, unknown>>(`SELECT * FROM work_orders WHERE id = ?`, [id]);
      if (!row) return c.json({ error: 'Work order not found' }, 404);
      if (user?.role === 'VENDOR' && row.vendor_id !== user.vendorId) {
        return c.json({ error: 'Access denied' }, 403);
      }

      const capaRow = await db.get<Record<string, unknown>>(
        `SELECT * FROM capa_records WHERE work_order_id = ?`,
        [id]
      );
      const gate = canCloseWorkOrder(
        { capaRequired: Boolean(row.capa_required), capaId: row.capa_id ? String(row.capa_id) : null },
        capaRow ? mapCapaRow(capaRow) : null
      );
      if (!gate.allowed) {
        return c.json({ error: gate.reason, code: 'CAPA_ENFORCEMENT_GATE' }, 422);
      }

      const nowIso = new Date().toISOString();
      const prevStatus = String(row.status);
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const signer = b.technicianName
        ? String(b.technicianName).trim()
        : row.signed_off_by
        ? String(row.signed_off_by)
        : user?.name || 'BME Engineer';
      const supervisor = b.supervisorApprovedBy
        ? String(b.supervisorApprovedBy).trim()
        : row.supervisor_approved_by
        ? String(row.supervisor_approved_by)
        : null;

      await db.run(
        `UPDATE work_orders SET
          status = 'CLOSED',
          findings = COALESCE(?, findings),
          parts_used = COALESCE(?, parts_used),
          labor_hours = COALESCE(?, labor_hours),
          signed_off_by = COALESCE(?, signed_off_by),
          signed_off_at = COALESCE(signed_off_at, ?),
          supervisor_approved_by = COALESCE(?, supervisor_approved_by),
          closed_at = ?,
          updated_at = ?
        WHERE id = ?`,
        [
          b?.findings !== undefined ? String(b.findings) : null,
          b?.partsUsed !== undefined ? String(b.partsUsed) : null,
          b?.laborHours != null ? Number(b.laborHours) : null,
          signer,
          nowIso,
          supervisor,
          nowIso,
          nowIso,
          id,
        ]
      );

      await recordWoActivityAsync(
        db,
        id,
        'STATUS_CHANGE',
        prevStatus,
        'CLOSED',
        `Work order closed after verification${row.capa_required ? ' (CAPA Gate Passed)' : ''}${
          supervisor ? ` · Supervisor: ${supervisor}` : ''
        }.`,
        signer
      );

      const hasCalBlock = await db.get(
        `SELECT id FROM calibrations WHERE asset_id = ? AND is_clinically_blocked = 1`,
        [String(row.asset_id)]
      );
      if (!hasCalBlock) {
        await db.run(
          `UPDATE assets SET status = 'ACTIVE', updated_at = ? WHERE id = ? AND status = 'UNDER_MAINTENANCE'`,
          [nowIso, String(row.asset_id)]
        );
      }

      if (row.vendor_id) {
        const vendor = await db.get<Record<string, unknown>>(`SELECT * FROM vendors WHERE id = ?`, [
          String(row.vendor_id),
        ]);
        if (vendor) {
          const newSla = Math.min(
            100,
            Number(vendor.sla_compliance_rate) + (Number(row.escalation_level) === 0 ? 0.5 : -1.0)
          );
          const newScore = calculateVendorScore(
            Number(vendor.avg_response_time),
            Number(vendor.first_time_fix_rate),
            newSla
          );
          await db.run(`UPDATE vendors SET sla_compliance_rate = ?, performance_score = ? WHERE id = ?`, [
            newSla,
            newScore,
            String(row.vendor_id),
          ]);
        }
      }

      const updated = await db.get<Record<string, unknown>>(`${WO_SELECT_BASE} WHERE wo.id = ?`, [id]);
      return c.json(mapWorkOrderRow(updated!));
    }
  );

  // Preventive Maintenance (Module 3)
  api.get('/pm-schedules', requireAuthMiddleware, async (c) => {
    const rows = await c.get('db').all<Record<string, unknown>>(
      `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, a.run_hours, a.use_cycles, d.name as department_name
       FROM preventive_maintenance_schedules pm
       JOIN assets a ON a.id = pm.asset_id
       LEFT JOIN departments d ON d.id = a.department_id
       ORDER BY pm.next_due_at ASC`
    );
    const enriched = rows.map((r) => {
      const mapped = mapPmRow(r);
      const evaluation = evaluatePmTrigger(mapped, {
        currentRunHours: Number(r.run_hours || 0),
        currentCycles: Number(r.use_cycles || 0),
      });
      return { ...mapped, evaluation };
    });
    return c.json(enriched);
  });

  api.get('/pm-schedules/:id', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const id = c.req.param('id');
    const [row, execRows] = await Promise.all([
      db.get<Record<string, unknown>>(
        `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, a.run_hours, a.use_cycles, d.name as department_name
         FROM preventive_maintenance_schedules pm
         JOIN assets a ON a.id = pm.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         WHERE pm.id = ?`,
        [id]
      ),
      db.all<Record<string, unknown>>(
        `SELECT * FROM pm_executions WHERE pm_schedule_id = ? ORDER BY performed_at DESC`,
        [id]
      ),
    ]);
    if (!row) return c.json({ error: 'PM schedule not found' }, 404);

    const mapped = mapPmRow(row);
    const evaluation = evaluatePmTrigger(mapped, {
      currentRunHours: Number(row.run_hours || 0),
      currentCycles: Number(row.use_cycles || 0),
    });

    return c.json({
      ...mapped,
      evaluation,
      executions: execRows.map((ex) => ({
        id: String(ex.id),
        pmScheduleId: String(ex.pm_schedule_id),
        assetId: String(ex.asset_id),
        checklistTemplateId: String(ex.checklist_template_id),
        performedBy: String(ex.performed_by),
        performedAt: String(ex.performed_at),
        checklistPassed: Boolean(ex.checklist_passed),
        stepResults: JSON.parse(String(ex.step_results || '[]')),
        notes: ex.notes ? String(ex.notes) : null,
        signatureDataUrl: ex.signature_data_url ? String(ex.signature_data_url) : null,
        certificateUrl: ex.certificate_url ? String(ex.certificate_url) : null,
        certificateFileName: ex.certificate_file_name ? String(ex.certificate_file_name) : null,
        nextDueAt: String(ex.next_due_at),
      })),
    });
  });

  api.post(
    '/pm-schedules',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (!b.assetId || !b.nextDueAt) {
        return c.json({ error: 'Asset and next due date are required.' }, 400);
      }
      const id = randomId('pm', 6);
      await db.run(
        `INSERT INTO preventive_maintenance_schedules (
          id, asset_id, trigger_type, logic_operator, interval_days, interval_hours, interval_cycles,
          threshold_value, threshold_operator, next_due_at, standard_clause, checklist_template_id,
          assigned_to, status, overdue_block_days
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?)`,
        [
          id,
          String(b.assetId),
          String(b.triggerType || 'CALENDAR'),
          String(b.logicOperator || 'OR'),
          b.intervalDays ? Number(b.intervalDays) : 90,
          b.intervalHours ? Number(b.intervalHours) : null,
          b.intervalCycles ? Number(b.intervalCycles) : null,
          b.thresholdValue ? Number(b.thresholdValue) : null,
          b.thresholdOperator ? String(b.thresholdOperator) : null,
          String(b.nextDueAt),
          String(b.standardClause || 'NABH'),
          String(b.checklistTemplateId || 'CHK-STD-GEN'),
          String(b.assignedTo || 'Rajesh Patel'),
          b.overdueBlockDays ? Number(b.overdueBlockDays) : 14,
        ]
      );
      const created = await db.get<Record<string, unknown>>(
        `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, d.name as department_name
         FROM preventive_maintenance_schedules pm JOIN assets a ON a.id = pm.asset_id LEFT JOIN departments d ON d.id = a.department_id WHERE pm.id = ?`,
        [id]
      );
      return c.json(mapPmRow(created!), 201);
    }
  );

  api.post(
    '/pm-schedules/:id/execute',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const store = c.get('store');
      const id = c.req.param('id');
      const pm = await db.get<Record<string, unknown>>(
        `SELECT * FROM preventive_maintenance_schedules WHERE id = ?`,
        [id]
      );
      if (!pm) return c.json({ error: 'PM schedule not found' }, 404);

      const assetRow = await db.get<{
        id: string;
        hospital_id: string;
        name: string;
        serial_number: string;
        criticality: AssetCriticality;
        status: string;
      }>(`SELECT id, hospital_id, name, serial_number, criticality, status FROM assets WHERE id = ?`, [
        String(pm.asset_id),
      ]);
      if (!assetRow) return c.json({ error: 'Asset not found for PM schedule' }, 404);

      const b = (await c.req.json().catch(() => ({}))) as {
        signedBy?: string;
        signatureDataUrl?: string;
        stepResults?: Array<{ stepId: string; value: string; comment?: string; photoDataUrl?: string; photoName?: string }>;
        notes?: string;
        checklistPassed?: boolean;
      };
      if (!b.signedBy || !b.signedBy.trim()) {
        return c.json({ error: 'Digital technician sign-off name is required.' }, 400);
      }
      if (b.signatureDataUrl && !b.signatureDataUrl.startsWith('data:image/')) {
        return c.json({ error: 'Invalid digital signature format.' }, 400);
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const intervalDays = Number(pm.interval_days || 90);
      const nextDue = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000).toISOString();
      const stepResults = Array.isArray(b.stepResults) ? b.stepResults : [];
      const templateSteps = getChecklistStepsForTemplate(String(pm.checklist_template_id));

      const failedDetails: string[] = [];
      for (const sr of stepResults) {
        const def = templateSteps.find((s) => s.id === sr.stepId);
        if (!def) continue;
        if (def.type === 'pass_fail' && sr.value === 'FAIL') {
          failedDetails.push(`${def.title}: FAIL${sr.comment ? ` (${sr.comment.trim()})` : ''}`);
        } else if (def.type === 'number' && isStepOutOfTolerance(def, String(sr.value || ''))) {
          failedDetails.push(
            `${def.title}: ${sr.value} ${def.unit || ''} outside [${def.toleranceMin}–${def.toleranceMax}]`
          );
        }
      }

      const passed = b.checklistPassed !== false && failedDetails.length === 0;
      const execId = randomId('pmx', 8);
      const signer = b.signedBy.trim();
      const safeExecId = execId.replace(/[^a-zA-Z0-9_-]/g, '');
      const certFileName = `SunMedX_PM_Certificate_${assetRow.serial_number}_${nowIso.slice(0, 10)}.pdf`;
      const certUrl = `/api/v1/pm-executions/${safeExecId}/certificate`;

      if (store.isConfigured) {
        const certJson = JSON.stringify({
          executionId: execId,
          pmScheduleId: id,
          assetId: assetRow.id,
          assetName: assetRow.name,
          assetSerial: assetRow.serial_number,
          checklistTemplateId: String(pm.checklist_template_id),
          standardClause: String(pm.standard_clause),
          performedBy: signer,
          performedAt: nowIso,
          nextDueAt: nextDue,
          passed,
          failedDetails,
          fileName: certFileName,
        });
        await store.put(`certs/${safeExecId}.json`, encoder.encode(certJson), 'application/json');
      }

      await db.run(
        `INSERT INTO pm_executions (
          id, pm_schedule_id, asset_id, checklist_template_id, performed_by, performed_at,
          checklist_passed, step_results, notes, signature_data_url, certificate_url, certificate_file_name, next_due_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          execId,
          id,
          assetRow.id,
          String(pm.checklist_template_id),
          signer,
          nowIso,
          passed ? 1 : 0,
          JSON.stringify(stepResults),
          b.notes ? String(b.notes).trim() : null,
          b.signatureDataUrl ?? null,
          certUrl,
          certFileName,
          nextDue,
        ]
      );

      await db.run(
        `UPDATE preventive_maintenance_schedules SET
          last_completed_at = ?,
          next_due_at = ?,
          status = ?,
          last_checklist_notes = ?
        WHERE id = ?`,
        [
          nowIso,
          nextDue,
          passed ? 'COMPLETED' : 'FLAGGED',
          `Signed by ${signer} (${nowIso.slice(0, 10)}): ${
            passed ? b.notes?.trim() || 'All checklist steps verified.' : `FAILED: ${failedDetails.join('; ')}`
          }`,
          id,
        ]
      );

      let blockLifted = false;
      let autoCreatedWorkOrder: WorkOrder | null = null;

      if (passed) {
        const hasCalBlock = await db.get(
          `SELECT id FROM calibrations WHERE asset_id = ? AND is_clinically_blocked = 1`,
          [assetRow.id]
        );
        if (!hasCalBlock) {
          const updateRes = await db.run(
            `UPDATE assets SET status = 'ACTIVE', updated_at = ? WHERE id = ? AND status = 'CLINICALLY_BLOCKED'`,
            [nowIso, assetRow.id]
          );
          blockLifted = Number(updateRes.changes || 0) > 0;
        }
      } else {
        if (assetRow.status !== 'CLINICALLY_BLOCKED') {
          await db.run(`UPDATE assets SET status = 'UNDER_MAINTENANCE', updated_at = ? WHERE id = ?`, [
            nowIso,
            assetRow.id,
          ]);
        }

        const priority = derivePriorityFromCriticality(assetRow.criticality);
        const slaHours = priority === 'CRITICAL' ? 4 : priority === 'HIGH' ? 24 : 48;
        const slaDeadline = new Date(now.getTime() + slaHours * 3600_000).toISOString();
        const woId = randomId('wo', 6);
        const faultSummary = `PM Checklist ${String(pm.checklist_template_id)} failure detected by ${signer}: ${failedDetails.join(' · ')}`;
        const capaRequired = assetRow.criticality === 'LIFE_SUPPORT' || priority === 'CRITICAL' ? 1 : 0;

        await db.run(
          `INSERT INTO work_orders (
            id, asset_id, hospital_id, type, priority, status, reported_by, assigned_to,
            reported_at, fault_description, findings, labor_hours, sla_deadline,
            escalation_level, capa_required, created_at, updated_at
          ) VALUES (?, ?, ?, 'CORRECTIVE', ?, 'OPEN', ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)`,
          [
            woId,
            assetRow.id,
            assetRow.hospital_id,
            priority,
            signer,
            String(pm.assigned_to || signer),
            nowIso,
            faultSummary,
            b.notes ? String(b.notes).trim() : null,
            slaDeadline,
            capaRequired,
            nowIso,
            nowIso,
          ]
        );

        await recordWoActivityAsync(
          db,
          woId,
          'CREATED_FROM_PM_FAILURE',
          null,
          'OPEN',
          `Auto-generated corrective WO after failed PM execution ${execId.toUpperCase()}.`,
          signer
        );

        await createNotificationAsync(db, {
          title: 'PM Inspection Failed — Corrective WO Created',
          message: `${assetRow.name} (${assetRow.serial_number}) failed ${String(
            pm.checklist_template_id
          )}. Device flagged for review and ${woId.toUpperCase()} opened.`,
          severity: 'CRITICAL',
          channel: 'IN_APP',
          targetRole: 'BME_HEAD',
          entityType: 'work_order',
          entityId: woId,
        });

        const woRow = await db.get<Record<string, unknown>>(
          `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality,
                  a.risk_score as asset_risk_score, a.status as asset_status, d.name as department_name
           FROM work_orders wo JOIN assets a ON a.id = wo.asset_id LEFT JOIN departments d ON d.id = a.department_id
           WHERE wo.id = ?`,
          [woId]
        );
        if (woRow) autoCreatedWorkOrder = mapWorkOrderRow(woRow);
      }

      const updated = await db.get<Record<string, unknown>>(
        `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, d.name as department_name
         FROM preventive_maintenance_schedules pm JOIN assets a ON a.id = pm.asset_id LEFT JOIN departments d ON d.id = a.department_id WHERE pm.id = ?`,
        [id]
      );
      return c.json({
        ...mapPmRow(updated!),
        executionId: execId,
        checklistPassed: passed,
        clinicalBlockLifted: blockLifted,
        certificateUrl: certUrl,
        certificateFileName: certFileName,
        autoCreatedWorkOrder,
      });
    }
  );

  api.get('/pm-executions/:id/certificate', requireAuthMiddleware, async (c) => {
    const safeId = (c.req.param('id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const store = c.get('store');
    if (store.isConfigured) {
      const obj = await store.get(`certs/${safeId}.json`);
      if (obj) {
        return c.json(JSON.parse(decoder.decode(obj.data)));
      }
    }
    const row = await c.get('db').get<Record<string, unknown>>(
      `SELECT id, asset_id, checklist_template_id, performed_by, performed_at, checklist_passed, certificate_file_name, next_due_at FROM pm_executions WHERE id = ?`,
      [c.req.param('id')]
    );
    if (!row) return c.json({ error: 'PM certificate not found' }, 404);
    return c.json({
      executionId: String(row.id),
      assetId: String(row.asset_id),
      checklistTemplateId: String(row.checklist_template_id),
      performedBy: String(row.performed_by),
      performedAt: String(row.performed_at),
      passed: Boolean(row.checklist_passed),
      fileName: row.certificate_file_name ? String(row.certificate_file_name) : `${safeId}.pdf`,
      nextDueAt: String(row.next_due_at),
    });
  });

  // Calibrations (Module 4)
  api.get('/calibrations', requireAuthMiddleware, async (c) => {
    const rows = await c.get('db').all<Record<string, unknown>>(
      `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
       FROM calibrations c
       JOIN assets a ON a.id = c.asset_id
       LEFT JOIN departments d ON d.id = a.department_id
       ORDER BY c.next_due_at ASC`
    );
    return c.json(rows.map(mapCalibrationRow));
  });

  api.post(
    '/calibrations',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const store = c.get('store');
      const user = c.get('user');
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (!b.assetId || b.postReading === undefined || b.toleranceMin === undefined || b.toleranceMax === undefined) {
        return c.json({ error: 'Asset, post-reading, and tolerance bounds are required.' }, 400);
      }

      const asset = await db.get<{ id: string; name: string; serial_number: string }>(
        `SELECT id, name, serial_number FROM assets WHERE id = ?`,
        [String(b.assetId)]
      );
      if (!asset) {
        return c.json({ error: 'Referenced asset not found.' }, 404);
      }

      const postReading = Number(b.postReading);
      const toleranceMin = Number(b.toleranceMin);
      const toleranceMax = Number(b.toleranceMax);
      const preReading = Number(b.preReading ?? postReading);
      if (
        !Number.isFinite(postReading) ||
        !Number.isFinite(toleranceMin) ||
        !Number.isFinite(toleranceMax) ||
        !Number.isFinite(preReading)
      ) {
        return c.json({ error: 'Calibration readings and tolerance bounds must be valid numbers.' }, 400);
      }

      const now = new Date();
      const nextDueAt = String(
        b.nextDueAt || new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString()
      );
      const calEval = evaluateCalibrationStatus(postReading, toleranceMin, toleranceMax, nextDueAt, now.getTime());
      const id = randomId('cal', 6);

      const isExternal = Boolean(b.isExternalLab) || user?.role === 'CALIBRATION_LAB';
      const externalLabName = isExternal && b.externalLabName ? String(b.externalLabName).trim() : null;
      const labAccreditationNo = isExternal && b.labAccreditationNo ? String(b.labAccreditationNo).trim() : null;
      const labCertificateNo = isExternal && b.labCertificateNo ? String(b.labCertificateNo).trim() : null;
      const certFileName = b.certificateFileName ? String(b.certificateFileName).trim() : null;

      if (store.isConfigured && certFileName && typeof b.certificateContentBase64 === 'string' && b.certificateContentBase64) {
        const cleanB64 = b.certificateContentBase64.replace(/^data:[^;]+;base64,/, '');
        if (cleanB64.length <= 3_000_000) {
          await store.put(
            `certs/${id}.pdf`,
            decodeBase64ToBytes(cleanB64),
            'application/pdf'
          );
        }
      }

      await db.run(
        `INSERT INTO calibrations (
          id, asset_id, protocol_id, performed_by, performed_at, next_due_at,
          pre_reading, post_reading, tolerance_min, tolerance_max, unit, result,
          reference_standard, certificate_url, external_lab_id, external_lab_name,
          lab_accreditation_no, lab_certificate_no, certificate_file_name,
          is_clinically_blocked, blocked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          String(b.assetId),
          String(b.protocolId || 'PROTO-NABL-STD'),
          String(b.performedBy || user?.name || 'NABL Lab'),
          now.toISOString(),
          nextDueAt,
          preReading,
          postReading,
          toleranceMin,
          toleranceMax,
          String(b.unit || 'units'),
          calEval.result,
          String(b.referenceStandard || 'Fluke Biomedical Traceable Standard'),
          `/api/v1/calibrations/${id}/certificate-doc`,
          isExternal ? user?.id || 'ext-lab' : null,
          externalLabName,
          labAccreditationNo,
          labCertificateNo,
          certFileName,
          calEval.isClinicallyBlocked ? 1 : 0,
          calEval.isClinicallyBlocked ? now.toISOString() : null,
        ]
      );

      if (calEval.isClinicallyBlocked) {
        await db.run(`UPDATE assets SET status = 'CLINICALLY_BLOCKED', updated_at = ? WHERE id = ?`, [
          now.toISOString(),
          String(b.assetId),
        ]);
        await createNotificationAsync(db, {
          title: 'Calibration Failed — Clinical Lockout',
          message: `${asset.name} (${asset.serial_number}) failed ${String(
            b.protocolId || 'calibration'
          )} (${postReading} vs [${toleranceMin}..${toleranceMax}] ${String(b.unit || '')}). Asset clinically blocked.`,
          severity: 'CRITICAL',
          channel: 'WHATSAPP',
          targetRole: 'BME_HEAD',
          entityType: 'calibration',
          entityId: id,
        });
      } else {
        await db.run(
          `UPDATE calibrations SET is_clinically_blocked = 0, unblocked_at = ? WHERE asset_id = ? AND id != ?`,
          [now.toISOString(), String(b.assetId), id]
        );
        await db.run(
          `UPDATE assets SET status = 'ACTIVE', updated_at = ? WHERE id = ? AND status = 'CLINICALLY_BLOCKED'`,
          [now.toISOString(), String(b.assetId)]
        );
      }

      const created = await db.get<Record<string, unknown>>(
        `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
         FROM calibrations c JOIN assets a ON a.id = c.asset_id LEFT JOIN departments d ON d.id = a.department_id WHERE c.id = ?`,
        [id]
      );
      return c.json(mapCalibrationRow(created!), 201);
    }
  );

  api.post(
    '/calibrations/:id/upload-certificate',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const store = c.get('store');
      const id = c.req.param('id') || '';
      const cal = await db.get(`SELECT id FROM calibrations WHERE id = ?`, [id]);
      if (!cal) return c.json({ error: 'Calibration record not found' }, 404);

      const { fileName, contentBase64 } = (await c.req.json().catch(() => ({}))) as {
        fileName?: string;
        contentBase64?: string;
      };
      const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
      const cleanName = (fileName || `${safeId}-certificate.pdf`).trim();

      if (store.isConfigured) {
        if (contentBase64) {
          const cleanB64 = contentBase64.replace(/^data:[^;]+;base64,/, '');
          await store.put(`certs/${safeId}.pdf`, decodeBase64ToBytes(cleanB64), 'application/pdf');
        } else {
          await store.put(
            `certs/${safeId}.json`,
            encoder.encode(
              JSON.stringify({ fileName: cleanName, uploadedAt: new Date().toISOString(), hasBinary: false })
            ),
            'application/json'
          );
        }
      }

      const url = `/api/v1/calibrations/${safeId}/certificate-doc`;
      await db.run(`UPDATE calibrations SET certificate_url = ?, certificate_file_name = ? WHERE id = ?`, [
        url,
        cleanName,
        id,
      ]);
      return c.json({ ok: true, certificateUrl: url, fileName: cleanName });
    }
  );

  api.get('/calibrations/:id/certificate-doc', requireAuthMiddleware, async (c) => {
    const row = await c.get('db').get<Record<string, unknown>>(
      `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, a.make, a.model, d.name as department_name
       FROM calibrations c
       JOIN assets a ON a.id = c.asset_id
       LEFT JOIN departments d ON d.id = a.department_id
       WHERE c.id = ?`,
      [c.req.param('id')]
    );
    if (!row) return c.json({ error: 'Certificate not found' }, 404);
    return c.json({
      calibration: mapCalibrationRow(row),
      make: row.make,
      model: row.model,
      hospital: 'SunMedX Flagship Medical Center',
      accreditationTrace: 'ISO/IEC 17025 · NABL Traceable Certificate',
    });
  });

  // Contracts & Vendors (Module 5)
  api.get('/vendors', requireAuthMiddleware, async (c) => {
    const rows = await c.get('db').all(
      `SELECT id, name, contact_name as contactName, email, phone, address,
              performance_score as performanceScore, avg_response_time as avgResponseTime,
              first_time_fix_rate as firstTimeFixRate, sla_compliance_rate as slaComplianceRate,
              portal_access as portalAccess
       FROM vendors ORDER BY performance_score DESC`
    );
    return c.json(rows);
  });

  api.get('/contracts', requireAuthMiddleware, async (c) => {
    const rows = await c.get('db').all<Record<string, unknown>>(
      `SELECT c.*, v.name as vendor_name
       FROM contracts c JOIN vendors v ON v.id = c.vendor_id
       ORDER BY c.end_date ASC`
    );
    return c.json(
      rows.map((r) => {
        const mapped = mapContractRow(r);
        const evalCtr = evaluateContractStatus(mapped.endDate);
        return { ...mapped, status: evalCtr.status, daysRemaining: evalCtr.daysRemaining };
      })
    );
  });

  api.get('/contracts/:id', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const id = c.req.param('id');
    const row = await db.get<Record<string, unknown>>(
      `SELECT c.*, v.name as vendor_name FROM contracts c JOIN vendors v ON v.id = c.vendor_id WHERE c.id = ?`,
      [id]
    );
    if (!row) return c.json({ error: 'Contract not found' }, 404);

    const mapped = mapContractRow(row);
    const evalCtr = evaluateContractStatus(mapped.endDate);
    const coveredAssets = mapped.coveredAssetIds.length
      ? (
          await db.all<Record<string, unknown>>(
            `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id
             WHERE a.id IN (${mapped.coveredAssetIds.map(() => '?').join(',')})`,
            mapped.coveredAssetIds
          )
        ).map(mapAssetRow)
      : [];

    return c.json({
      contract: { ...mapped, status: evalCtr.status, daysRemaining: evalCtr.daysRemaining },
      coveredAssets,
    });
  });

  api.post(
    '/contracts',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (!b.vendorId || !b.startDate || !b.endDate) {
        return c.json({ error: 'Vendor, start date, and end date are required.' }, 400);
      }
      const id = randomId('ctr', 6);
      const evalCtr = evaluateContractStatus(String(b.endDate));
      await db.run(
        `INSERT INTO contracts (
          id, vendor_id, hospital_id, contract_type, start_date, end_date, response_time_hours,
          visit_frequency, covered_asset_ids, contract_value, payment_terms, status, visit_log
        ) VALUES (?, ?, 'hosp-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]')`,
        [
          id,
          String(b.vendorId),
          String(b.contractType || 'AMC'),
          String(b.startDate),
          String(b.endDate),
          Number(b.responseTimeHours) || 4,
          String(b.visitFrequency || 'Quarterly'),
          JSON.stringify(Array.isArray(b.coveredAssetIds) ? b.coveredAssetIds : []),
          Number(b.contractValue) || 0,
          String(b.paymentTerms || 'Quarterly'),
          evalCtr.status,
        ]
      );
      const created = await db.get<Record<string, unknown>>(
        `SELECT c.*, v.name as vendor_name FROM contracts c JOIN vendors v ON v.id = c.vendor_id WHERE c.id = ?`,
        [id]
      );
      return c.json(mapContractRow(created!), 201);
    }
  );

  api.post(
    '/contracts/:id/visits',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const id = c.req.param('id');
      const row = await db.get<{ visit_log: string }>(`SELECT visit_log FROM contracts WHERE id = ?`, [id]);
      if (!row) return c.json({ error: 'Contract not found' }, 404);
      const b = (await c.req.json().catch(() => ({}))) as { engineer?: string; notes?: string };
      if (!b.notes?.trim()) return c.json({ error: 'Visit notes are required.' }, 400);
      const logs = JSON.parse(row.visit_log || '[]') as Array<{ date: string; engineer: string; notes: string }>;
      logs.unshift({
        date: new Date().toISOString().slice(0, 10),
        engineer: b.engineer?.trim() || 'Vendor Service Engineer',
        notes: b.notes.trim(),
      });
      await db.run(`UPDATE contracts SET visit_log = ? WHERE id = ?`, [JSON.stringify(logs), id]);
      return c.json({ visitLog: logs });
    }
  );

  api.get('/vendor-portal/work-orders', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const isVendor = user?.role === 'VENDOR';
    const vendorId = isVendor ? user?.vendorId : c.req.query('vendorId') || 'vend-01';

    if (isVendor && !vendorId) {
      return c.json({ workOrders: [], assets: [], vendor: null });
    }

    const vendor = await db.get(
      `SELECT id, name, contact_name as contactName, email, phone, performance_score as performanceScore,
              avg_response_time as avgResponseTime, first_time_fix_rate as firstTimeFixRate, sla_compliance_rate as slaComplianceRate
       FROM vendors WHERE id = ?`,
      [vendorId!]
    );

    const wos = await db.all<Record<string, unknown>>(
      `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, d.name as department_name
       FROM work_orders wo
       JOIN assets a ON a.id = wo.asset_id
       LEFT JOIN departments d ON d.id = a.department_id
       WHERE wo.vendor_id = ?
       ORDER BY wo.reported_at DESC`,
      [vendorId!]
    );

    const contracts = await db.all<{ covered_asset_ids: string }>(
      `SELECT covered_asset_ids FROM contracts WHERE vendor_id = ?`,
      [vendorId!]
    );
    const coveredIds = new Set<string>();
    contracts.forEach((ct) => {
      (JSON.parse(ct.covered_asset_ids || '[]') as string[]).forEach((id) => coveredIds.add(id));
    });
    const assets = coveredIds.size
      ? (
          await db.all<Record<string, unknown>>(
            `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id
             WHERE a.id IN (${Array.from(coveredIds).map(() => '?').join(',')})`,
            Array.from(coveredIds)
          )
        ).map(mapAssetRow)
      : [];

    return c.json({ vendor, workOrders: wos.map(mapWorkOrderRow), assets });
  });

  // Compliance (Module 6)
  api.get('/compliance/score', requireAuthMiddleware, async (c) => {
    const rows = await c
      .get('db')
      .all<Record<string, unknown>>(`SELECT * FROM compliance_records ORDER BY standard, clause_id`);
    const records = rows.map(mapComplianceRow);
    const summary = calculateComplianceReadiness(records);
    return c.json({ summary, records });
  });

  api.put(
    '/compliance/clauses/:id',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const id = c.req.param('id');
      const { status } = (await c.req.json().catch(() => ({}))) as { status?: string };
      if (!status || !['COMPLIANT', 'GAP', 'PENDING'].includes(status)) {
        return c.json({ error: 'Valid compliance status required.' }, 400);
      }
      await db.run(`UPDATE compliance_records SET status = ?, last_checked_at = ? WHERE id = ?`, [
        status,
        new Date().toISOString(),
        id,
      ]);
      const updated = await db.get<Record<string, unknown>>(
        `SELECT * FROM compliance_records WHERE id = ?`,
        [id]
      );
      return c.json(mapComplianceRow(updated!));
    }
  );

  api.get('/compliance/binder', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const requestedStandard = (c.req.query('standard') || 'NABH').toUpperCase();
    const [
      complianceRawRows,
      closedWoRows,
      correctiveWoRows,
      pmRawRows,
      calRawRows,
      capaRecords,
      userRows,
      allWos,
    ] = await Promise.all([
      db.all<Record<string, unknown>>(`SELECT * FROM compliance_records ORDER BY standard, clause_id`),
      db.all<Record<string, unknown>>(
        `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
         FROM work_orders wo JOIN assets a ON a.id = wo.asset_id LEFT JOIN departments d ON d.id = a.department_id
         WHERE wo.status = 'CLOSED'
         ORDER BY wo.closed_at DESC`
      ),
      db.all<Record<string, unknown>>(
        `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
         FROM work_orders wo JOIN assets a ON a.id = wo.asset_id LEFT JOIN departments d ON d.id = a.department_id
         WHERE wo.type = 'CORRECTIVE'
         ORDER BY wo.reported_at DESC`
      ),
      db.all<Record<string, unknown>>(
        `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
         FROM preventive_maintenance_schedules pm
         JOIN assets a ON a.id = pm.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY pm.next_due_at ASC`
      ),
      db.all<Record<string, unknown>>(
        `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
         FROM calibrations c JOIN assets a ON a.id = c.asset_id LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY c.performed_at DESC`
      ),
      db.all<Record<string, unknown>>(
        `SELECT cr.*, wo.asset_id, wo.status as wo_status, a.name as asset_name, a.serial_number as asset_serial
         FROM capa_records cr
         JOIN work_orders wo ON wo.id = cr.work_order_id
         JOIN assets a ON a.id = wo.asset_id
         ORDER BY cr.updated_at DESC`
      ),
      db.all<{
        id: string;
        name: string;
        email: string;
        role: UserRole;
        departmentId: string | null;
      }>(`SELECT id, name, email, role, department_id as departmentId FROM users WHERE active = 1 ORDER BY name`),
      db.all<{ assigned_to: string; status: string; labor_hours: number }>(
        `SELECT assigned_to, status, labor_hours FROM work_orders`
      ),
    ]);

    const allRecords = complianceRawRows.map(mapComplianceRow);
    const summary = calculateComplianceReadiness(allRecords);
    const records =
      requestedStandard && requestedStandard !== 'ALL'
        ? allRecords.filter((r) => r.standard === requestedStandard)
        : allRecords;
    const closedWorkOrders = closedWoRows.map(mapWorkOrderRow);
    const correctiveWorkOrders = correctiveWoRows.map(mapWorkOrderRow);
    const pmEvidence = pmRawRows.map(mapPmRow);
    const calibrations = calRawRows.map(mapCalibrationRow);

    const qualificationMap: Record<UserRole, string> = {
      SUPER_ADMIN: 'Certified Clinical Engineering Systems Lead (CCESL)',
      BME_HEAD: 'M.Tech Biomedical Eng. · NABH/JCI Lead Assessor',
      BME_TECHNICIAN: 'B.E. Biomedical · OEM Ventilator & Defib Certified',
      CALIBRATION_LAB: 'ISO/IEC 17025 NABL Accredited Metrologist',
      VENDOR: 'OEM Factory-Trained Field Service Engineer',
      HOSPITAL_ADMIN: 'MHA Healthcare Operations & Quality Governance',
    };

    const technicians = userRows
      .filter((u) => ['BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'VENDOR', 'SUPER_ADMIN'].includes(u.role))
      .map((u) => {
        const cleanName = u.name.replace(/\(.*?\)/g, '').trim().toLowerCase();
        const assignedWos = allWos.filter((w) => {
          const wName = w.assigned_to.toLowerCase();
          return cleanName.includes(wName) || wName.includes(cleanName.split(' ')[0] || '');
        });
        const closedCount = assignedWos.filter((w) => w.status === 'CLOSED').length;
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          qualification: qualificationMap[u.role] || 'Biomedical Engineering Specialist',
          totalWorkOrders: assignedWos.length,
          closedWorkOrders: closedCount,
          validUntil: '2027-12-31',
        };
      });

    return c.json({
      generatedAt: new Date().toISOString(),
      hospital: 'SunMedX Flagship Medical Center (SMX-MUM-01)',
      standard: requestedStandard,
      summary,
      records,
      allRecords,
      pmEvidence,
      closedWorkOrders,
      correctiveWorkOrders,
      calibrations,
      capaRecords: capaRecords.map((cr) => ({
        ...mapCapaRow(cr),
        assetName: String(cr.asset_name),
        assetSerial: String(cr.asset_serial),
        woStatus: String(cr.wo_status),
      })),
      technicians,
      callLogSummary: await (async () => {
        const allCallsRaw = await db
          .all<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} ORDER BY cl.received_at DESC`)
          .catch(() => []);
        const mappedCalls = allCallsRaw.map(mapCallLogRow);
        const ackedCalls = mappedCalls.filter((cl) => cl.responseTimeMinutes != null);
        const avgResponseMinutes =
          ackedCalls.length > 0
            ? Math.round(
                ackedCalls.reduce((sum, cl) => sum + (cl.responseTimeMinutes ?? 0), 0) /
                  ackedCalls.length
              )
            : null;
        const cutoff90d = Date.now() - 90 * 24 * 60 * 60 * 1000;
        const deviceMap = new Map<
          string,
          { assetId: string; assetName: string; assetSerial: string; calls90d: number }
        >();
        for (const cl of mappedCalls) {
          if (!cl.assetId || new Date(cl.receivedAt).getTime() < cutoff90d) continue;
          const existing = deviceMap.get(cl.assetId) ?? {
            assetId: cl.assetId,
            assetName: cl.assetName || cl.assetId,
            assetSerial: cl.assetSerial || '—',
            calls90d: 0,
          };
          existing.calls90d += 1;
          deviceMap.set(cl.assetId, existing);
        }
        const repeatFailureDevices = Array.from(deviceMap.values())
          .filter((d) => d.calls90d >= 3)
          .sort((a, b) => b.calls90d - a.calls90d);
        return {
          totalCalls: mappedCalls.length,
          openCalls: mappedCalls.filter((cl) => cl.status === 'New' || cl.status === 'Acknowledged').length,
          unacknowledgedCount: mappedCalls.filter((cl) => cl.status === 'New').length,
          avgResponseMinutes,
          convertedToWoCount: mappedCalls.filter((cl) => cl.status === 'Converted to WO').length,
          resolvedAtCallCount: mappedCalls.filter((cl) => cl.status === 'Resolved at Call').length,
          closedCount: mappedCalls.filter((cl) => cl.status === 'Closed').length,
          repeatFailureDevices,
          recentCalls: mappedCalls.slice(0, 20),
        };
      })(),
    });
  });

  // Search
  api.get('/search', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const q = (c.req.query('q') || '').trim().toLowerCase();
    if (!q) {
      return c.json({ assets: [], workOrders: [], vendors: [], callLogs: [] });
    }
    const like = `%${q}%`;
    const canViewCallLogs =
      user != null &&
      ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(user.role);
    const [assets, workOrders, vendors, callLogs] = await Promise.all([
      db.all(
        `SELECT a.id, a.name, a.make, a.model, a.serial_number as serialNumber, a.status, a.criticality, d.name as departmentName
         FROM assets a LEFT JOIN departments d ON d.id = a.department_id
         WHERE lower(a.name) LIKE ? OR lower(a.serial_number) LIKE ? OR lower(a.make) LIKE ? OR lower(a.model) LIKE ? OR lower(a.id) LIKE ?
         LIMIT 6`,
        [like, like, like, like, like]
      ),
      db.all(
        `SELECT wo.id, wo.status, wo.priority, wo.type, wo.fault_description as faultDescription, a.name as assetName
         FROM work_orders wo JOIN assets a ON a.id = wo.asset_id
         WHERE lower(wo.id) LIKE ? OR lower(wo.fault_description) LIKE ? OR lower(a.name) LIKE ?
         LIMIT 6`,
        [like, like, like]
      ),
      db.all(
        `SELECT id, name, contact_name as contactName, performance_score as performanceScore
         FROM vendors
         WHERE lower(name) LIKE ? OR lower(contact_name) LIKE ?
         LIMIT 4`,
        [like, like]
      ),
      canViewCallLogs
        ? db
            .all(
              `SELECT cl.id, cl.caller_name as callerName, cl.caller_department as callerDepartment,
                      cl.status, cl.priority, COALESCE(a.name, cl.asset_free_text, 'Unregistered') as deviceName
               FROM call_logs cl LEFT JOIN assets a ON a.id = cl.asset_id
               WHERE lower(cl.id) LIKE ? OR lower(cl.caller_name) LIKE ? OR lower(cl.caller_department) LIKE ?
                     OR lower(COALESCE(a.name, cl.asset_free_text, '')) LIKE ? OR lower(COALESCE(a.serial_number, '')) LIKE ?
               ORDER BY cl.received_at DESC
               LIMIT 5`,
              [like, like, like, like, like]
            )
            .catch(() => [])
        : Promise.resolve([]),
    ]);
    return c.json({ assets, workOrders, vendors, callLogs });
  });

  // Dashboard & Analytics (Module 7)
  api.get('/dashboard/kpis', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const [
      hospital,
      deptRows,
      assetRows,
      woRows,
      pmScheduleRows,
      calRows,
      complianceRawRows,
      contractRawRows,
      recentActivity,
      vendorSummary,
      capaCountRow,
    ] = await Promise.all([
      db.get<{ id: string; name: string; code: string; city: string }>(
        `SELECT id, name, code, city FROM hospitals LIMIT 1`
      ),
      db.all<{ id: string; name: string; floor: string; headName: string }>(
        `SELECT id, name, floor, head_name as headName FROM departments ORDER BY name`
      ),
      db.all<Record<string, unknown>>(
        `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id`
      ),
      db.all<Record<string, unknown>>(
        `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality
         FROM work_orders wo JOIN assets a ON a.id = wo.asset_id`
      ),
      db.all<Record<string, unknown>>(
        `SELECT pm.*, a.name as asset_name, a.criticality as asset_criticality, d.name as department_name
         FROM preventive_maintenance_schedules pm
         JOIN assets a ON a.id = pm.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY pm.next_due_at ASC`
      ),
      db.all<Record<string, unknown>>(
        `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
         FROM calibrations c
         JOIN assets a ON a.id = c.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY c.next_due_at ASC`
      ),
      db.all<Record<string, unknown>>(`SELECT * FROM compliance_records`),
      db.all<Record<string, unknown>>(`SELECT * FROM contracts`),
      db.all(
        `SELECT act.id, act.work_order_id as workOrderId, act.action, act.from_status as fromStatus,
                act.to_status as toStatus, act.note, act.performed_by as performedBy, act.created_at as createdAt,
                wo.asset_id as assetId, a.name as assetName, wo.priority as priority
         FROM work_order_activity act
         JOIN work_orders wo ON wo.id = act.work_order_id
         JOIN assets a ON a.id = wo.asset_id
         ORDER BY act.created_at DESC
         LIMIT 8`
      ),
      db.all(
        `SELECT id, name, contact_name as contactName, performance_score as performanceScore,
                avg_response_time as avgResponseTime, first_time_fix_rate as firstTimeFixRate,
                sla_compliance_rate as slaComplianceRate
         FROM vendors ORDER BY performance_score DESC`
      ),
      db.get<{ total: number; verified: number | null }>(
        `SELECT COUNT(*) as total, SUM(CASE WHEN action_status = 'VERIFIED' THEN 1 ELSE 0 END) as verified FROM capa_records`
      ),
    ]);

    const assets = assetRows.map(mapAssetRow);
    const workOrders = woRows.map(mapWorkOrderRow);

    const completedOrOnTimePms = pmScheduleRows.filter((p) => p.status !== 'OVERDUE').length;
    const overduePmCount = pmScheduleRows.filter((p) => p.status === 'OVERDUE').length;
    const pmComplianceRate =
      pmScheduleRows.length > 0 ? Math.round((completedOrOnTimePms / pmScheduleRows.length) * 100) : 100;

    const { mtbfHours, mttrHours } = calculateMtbfAndMttr(assets, workOrders);
    const openWos = workOrders.filter((w) => w.status !== 'CLOSED');
    const openByPriority = {
      CRITICAL: openWos.filter((w) => w.priority === 'CRITICAL').length,
      HIGH: openWos.filter((w) => w.priority === 'HIGH').length,
      MEDIUM: openWos.filter((w) => w.priority === 'MEDIUM').length,
      LOW: openWos.filter((w) => w.priority === 'LOW').length,
    };

    const topRiskDevices = [...assets].sort((a, b) => b.riskScore - a.riskScore).slice(0, 10);
    const nowMs = Date.now();
    const ageingFleet = assets
      .map((a) => {
        const ageYears = Number(((nowMs - new Date(a.purchaseDate).getTime()) / (1000 * 60 * 60 * 24 * 365)).toFixed(1));
        const utilizationPct = Math.round((ageYears / Math.max(1, a.expectedLifespanYears)) * 100);
        return { ...a, ageYears, utilizationPct };
      })
      .filter((a) => a.utilizationPct >= 75)
      .sort((a, b) => b.utilizationPct - a.utilizationPct);

    const techMap = new Map<string, { name: string; total: number; closed: number; breached: number; laborHours: number }>();
    for (const wo of workOrders) {
      const entry = techMap.get(wo.assignedTo) ?? {
        name: wo.assignedTo,
        total: 0,
        closed: 0,
        breached: 0,
        laborHours: 0,
      };
      entry.total += 1;
      if (wo.status === 'CLOSED') entry.closed += 1;
      if (wo.escalationLevel > 0) entry.breached += 1;
      entry.laborHours += wo.laborHours;
      techMap.set(wo.assignedTo, entry);
    }

    const technicians = Array.from(techMap.values()).map((t) => ({
      ...t,
      firstTimeFixRate: t.total > 0 ? Math.round(((t.total - t.breached) / t.total) * 100) : 100,
      avgResponseHours: Number((1.4 + t.breached * 0.8).toFixed(1)),
    }));

    const weekCutoffMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    const pmDueThisWeek = pmScheduleRows
      .map(mapPmRow)
      .filter((pm) => pm.status !== 'COMPLETED' && new Date(pm.nextDueAt).getTime() <= weekCutoffMs)
      .map((pm) => ({
        ...pm,
        daysUntilDue: Math.ceil((new Date(pm.nextDueAt).getTime() - nowMs) / (1000 * 60 * 60 * 24)),
      }));

    const mappedCals = calRows.map(mapCalibrationRow);
    const fourteenDayCutoffMs = nowMs + 14 * 24 * 60 * 60 * 1000;
    const calibrationsExpiringSoon = mappedCals
      .filter((cal) => new Date(cal.nextDueAt).getTime() <= fourteenDayCutoffMs)
      .map((cal) => ({
        ...cal,
        daysUntilDue: Math.ceil((new Date(cal.nextDueAt).getTime() - nowMs) / (1000 * 60 * 60 * 24)),
      }));

    const complianceRecords = complianceRawRows.map(mapComplianceRow);
    const complianceSummary = calculateComplianceReadiness(complianceRecords);

    const departmentSummary = deptRows.map((dept) => {
      const deptAssets = assets.filter((a) => a.departmentId === dept.id);
      const activeCount = deptAssets.filter((a) => a.status === 'ACTIVE').length;
      const blockedCount = deptAssets.filter((a) => a.status === 'CLINICALLY_BLOCKED').length;
      const maintenanceCount = deptAssets.filter((a) => a.status === 'UNDER_MAINTENANCE').length;
      const avgRiskScore =
        deptAssets.length > 0
          ? Math.round(deptAssets.reduce((sum, a) => sum + a.riskScore, 0) / deptAssets.length)
          : 0;
      const totalAssetValue = deptAssets.reduce((sum, a) => sum + a.purchaseCost, 0);
      return {
        ...dept,
        totalAssets: deptAssets.length,
        activeCount,
        blockedCount,
        maintenanceCount,
        avgRiskScore,
        totalAssetValue,
      };
    });

    const criticalityBreakdown = {
      LIFE_SUPPORT: assets.filter((a) => a.criticality === 'LIFE_SUPPORT').length,
      DIAGNOSTIC: assets.filter((a) => a.criticality === 'DIAGNOSTIC').length,
      THERAPEUTIC: assets.filter((a) => a.criticality === 'THERAPEUTIC').length,
    };

    const statusBreakdown = {
      ACTIVE: assets.filter((a) => a.status === 'ACTIVE').length,
      UNDER_MAINTENANCE: assets.filter((a) => a.status === 'UNDER_MAINTENANCE').length,
      CLINICALLY_BLOCKED: assets.filter((a) => a.status === 'CLINICALLY_BLOCKED').length,
      DECOMMISSIONED: assets.filter((a) => a.status === 'DECOMMISSIONED').length,
    };

    const contractRows = contractRawRows.map(mapContractRow);
    const warrantyCutoffMs = nowMs + 90 * 24 * 60 * 60 * 1000;
    const underWarrantyCount = assets.filter((a) => new Date(a.warrantyExpiry).getTime() > nowMs).length;
    const expiringWarrantyCount = assets.filter((a) => {
      const exp = new Date(a.warrantyExpiry).getTime();
      return exp > nowMs && exp <= warrantyCutoffMs;
    }).length;

    const fleetFinancials = {
      totalFleetValue: assets.reduce((sum, a) => sum + a.purchaseCost, 0),
      underWarrantyCount,
      expiringWarrantyCount,
      activeContractsCount: contractRows.filter((ct) => ct.status === 'ACTIVE').length,
      expiringContractsCount: contractRows.filter((ct) => ct.status === 'EXPIRING').length,
      totalContractValue: contractRows.reduce((sum, ct) => sum + ct.contractValue, 0),
    };

    return c.json({
      hospital: hospital ?? { id: 'hosp-01', name: 'SunMedX Flagship Medical Center', code: 'SMX-MUM-01', city: 'Mumbai' },
      totalAssets: assets.length,
      clinicallyBlockedCount: statusBreakdown.CLINICALLY_BLOCKED,
      mtbfHours,
      mttrHours,
      pmComplianceRate,
      totalPmSchedules: pmScheduleRows.length,
      overduePmCount,
      totalCalibrations: mappedCals.length,
      failedCalibrationsCount: mappedCals.filter((cal) => cal.result === 'FAIL').length,
      openWorkOrdersCount: openWos.length,
      pendingCapaCount: openWos.filter((w) => w.status === 'PENDING_CAPA').length,
      closedWorkOrdersCount: workOrders.filter((w) => w.status === 'CLOSED').length,
      totalWorkOrdersCount: workOrders.length,
      capaStats: {
        totalCapaCount: capaCountRow?.total ?? 0,
        verifiedCapaCount: capaCountRow?.verified ?? 0,
      },
      openByPriority,
      criticalityBreakdown,
      statusBreakdown,
      departmentSummary,
      fleetFinancials,
      topRiskDevices,
      pmDueThisWeek,
      calibrationsExpiringSoon,
      ageingFleet,
      technicians,
      complianceScore: complianceSummary.overallScore,
      complianceByStandard: complianceSummary.byStandard,
      recentActivity,
      vendorSummary,
      ...(await (async () => {
        const counts = await db
          .get<{ openCount: number | null; unackCount: number | null }>(
            `SELECT
               SUM(CASE WHEN status IN ('New', 'Acknowledged') THEN 1 ELSE 0 END) as openCount,
               SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END) as unackCount
             FROM call_logs`
          )
          .catch(() => null);
        return {
          openCallsCount: Number(counts?.openCount ?? 0),
          unacknowledgedCallsCount: Number(counts?.unackCount ?? 0),
        };
      })()),
    });
  });

  // Scheduled Reports
  api.get('/reports', requireAuthMiddleware, async (c) => {
    const rows = await c.get('db').all(
      `SELECT id, name, module, frequency, recipients, format, last_run_at as lastRunAt, created_at as createdAt
       FROM scheduled_reports ORDER BY created_at DESC`
    );
    return c.json(rows);
  });

  api.post(
    '/reports',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const b = (await c.req.json().catch(() => ({}))) as {
        name?: string;
        module?: string;
        frequency?: string;
        recipients?: string;
        format?: string;
      };
      if (!b.name?.trim() || !b.recipients?.trim()) {
        return c.json({ error: 'Report name and recipients are required.' }, 400);
      }
      const id = randomId('rep', 6);
      const nowIso = new Date().toISOString();
      await db.run(
        `INSERT INTO scheduled_reports (id, name, module, frequency, recipients, format, last_run_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
        [id, b.name.trim(), b.module || 'KPI_SUMMARY', b.frequency || 'WEEKLY', b.recipients.trim(), b.format || 'PDF', nowIso]
      );
      return c.json(
        {
          id,
          name: b.name.trim(),
          module: b.module || 'KPI_SUMMARY',
          frequency: b.frequency || 'WEEKLY',
          recipients: b.recipients.trim(),
          format: b.format || 'PDF',
          lastRunAt: null,
          createdAt: nowIso,
        },
        201
      );
    }
  );

  // Notifications
  api.get('/notifications', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    await checkCallLogEscalationsAsync(db).catch(() => 0);
    const isSuper = user?.role === 'SUPER_ADMIN';
    const rows = isSuper
      ? await db.all<Record<string, unknown>>(
          `SELECT id, title, message, severity, channel, target_role as targetRole,
                  entity_type as entityType, entity_id as entityId, read, created_at as createdAt
           FROM notifications
           ORDER BY created_at DESC LIMIT 30`
        )
      : await db.all<Record<string, unknown>>(
          `SELECT id, title, message, severity, channel, target_role as targetRole,
                  entity_type as entityType, entity_id as entityId, read, created_at as createdAt
           FROM notifications
           WHERE target_role = 'ALL' OR target_role = ?
           ORDER BY created_at DESC LIMIT 30`,
          [user?.role || 'ALL']
        );
    return c.json(rows.map((r) => ({ ...r, read: Boolean(r.read) })));
  });

  api.post('/notifications/:id/read', requireAuthMiddleware, async (c) => {
    await c.get('db').run(`UPDATE notifications SET read = 1 WHERE id = ?`, [c.req.param('id')]);
    return c.json({ ok: true });
  });

  api.post('/notifications/read-all', requireAuthMiddleware, async (c) => {
    await c.get('db').run(`UPDATE notifications SET read = 1`);
    return c.json({ ok: true });
  });

  // Active Staff Directory
  api.get('/users/directory', requireAuthMiddleware, async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const tenantOnly = user?.role !== 'SUPER_ADMIN' || c.req.query('tenantOnly') === '1';
    const rows = tenantOnly
      ? await db.all<{ id: string; email: string; name: string; role: UserRole; departmentId: string | null }>(
          `SELECT id, email, name, role, department_id as departmentId
           FROM users
           WHERE active = 1 AND role != 'SUPER_ADMIN' AND (is_demo = 0 OR id = ?)
           ORDER BY role, name`,
          [user?.id || '']
        )
      : await db.all<{ id: string; email: string; name: string; role: UserRole; departmentId: string | null }>(
          `SELECT id, email, name, role, department_id as departmentId
           FROM users WHERE active = 1 ORDER BY role, name`
        );
    return c.json(rows);
  });

  // RBAC User & Role Access
  api.get('/users', requireAuthMiddleware, requireRoleMiddleware('SUPER_ADMIN', 'BME_HEAD'), async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const tenantOnly = user?.role !== 'SUPER_ADMIN' || c.req.query('tenantOnly') === '1';
    const rows = tenantOnly
      ? await db.all<Record<string, unknown>>(
          `SELECT id, email, name, role, department_id as departmentId, vendor_id as vendorId, active, is_demo as isDemo, created_at as createdAt
           FROM users
           WHERE role != 'SUPER_ADMIN' AND (is_demo = 0 OR id = ?)
           ORDER BY role, name`,
          [user?.id || '']
        )
      : await db.all<Record<string, unknown>>(
          `SELECT id, email, name, role, department_id as departmentId, vendor_id as vendorId, active, is_demo as isDemo, created_at as createdAt
           FROM users ORDER BY role, name`
        );
    return c.json(rows.map((r) => ({ ...r, active: Boolean(r.active), isDemo: Boolean(r.isDemo) })));
  });

  api.post('/users', requireAuthMiddleware, requireRoleMiddleware('SUPER_ADMIN'), async (c) => {
    const db = c.get('db');
    const b = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      name?: string;
      role?: UserRole;
      password?: string;
      vendorId?: string;
    };
    if (!b.email?.includes('@') || !b.name?.trim() || !b.role || !b.password || b.password.length < 8) {
      return c.json({ error: 'Valid email, name, role, and password (8+ chars) are required.' }, 400);
    }
    const exists = await db.get(`SELECT id FROM users WHERE lower(email) = lower(?)`, [b.email.trim()]);
    if (exists) return c.json({ error: 'User with this email already exists.' }, 409);

    const id = randomId('usr', 6);
    const hash = await hashPasswordPortable(b.password);
    await db.run(
      `INSERT INTO users (id, email, name, role, password_hash, department_id, vendor_id, active, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, 1, 0, ?)`,
      [id, b.email.trim().toLowerCase(), b.name.trim(), b.role, hash, b.vendorId || null, new Date().toISOString()]
    );

    return c.json(
      {
        id,
        email: b.email.trim().toLowerCase(),
        name: b.name.trim(),
        role: b.role,
        vendorId: b.vendorId || null,
        active: true,
      },
      201
    );
  });

  api.post(
    '/system/run-checks',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'SUPER_ADMIN'),
    async (c) => {
      const summary = await runBackgroundChecksAsync(c.get('db'));
      return c.json(summary);
    }
  );

  // ==================== CALL LOG & COMPLAINT REGISTER ====================
  api.get(
    '/call-logs',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      await checkCallLogEscalationsAsync(db).catch(() => 0);

      const status = c.req.query('status');
      const priority = c.req.query('priority');
      const department = c.req.query('department');
      const channel = c.req.query('channel');
      const from = c.req.query('from');
      const to = c.req.query('to');
      const search = c.req.query('search');

      let query = `${CALL_LOG_SELECT_BASE} WHERE 1=1`;
      const params: string[] = [];

      if (status && status !== 'ALL') {
        query += ` AND cl.status = ?`;
        params.push(status);
      }
      if (priority && priority !== 'ALL') {
        query += ` AND cl.priority = ?`;
        params.push(priority);
      }
      if (department && department !== 'ALL') {
        query += ` AND lower(cl.caller_department) = ?`;
        params.push(department.trim().toLowerCase());
      }
      if (channel && channel !== 'ALL') {
        query += ` AND cl.channel = ?`;
        params.push(channel);
      }
      if (from && from.trim()) {
        query += ` AND cl.received_at >= ?`;
        params.push(from.trim().length <= 10 ? `${from.trim()}T00:00:00.000Z` : from.trim());
      }
      if (to && to.trim()) {
        query += ` AND cl.received_at <= ?`;
        params.push(to.trim().length <= 10 ? `${to.trim()}T23:59:59.999Z` : to.trim());
      }
      if (search && search.trim()) {
        const term = `%${search.trim().toLowerCase()}%`;
        query += ` AND (
          lower(cl.id) LIKE ?
          OR lower(cl.caller_name) LIKE ?
          OR lower(cl.caller_department) LIKE ?
          OR lower(COALESCE(cl.asset_free_text, '')) LIKE ?
          OR lower(COALESCE(a.name, '')) LIKE ?
          OR lower(COALESCE(a.serial_number, '')) LIKE ?
          OR lower(cl.complaint_description) LIKE ?
        )`;
        params.push(term, term, term, term, term, term, term);
      }

      query += ` ORDER BY cl.received_at DESC`;

      const [filteredRows, allRows] = await Promise.all([
        db.all<Record<string, unknown>>(query, params),
        db.all<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} ORDER BY cl.received_at DESC`),
      ]);

      const items = filteredRows.map(mapCallLogRow);
      const allCalls = allRows.map(mapCallLogRow);

      const todayPrefix = new Date().toISOString().slice(0, 10);
      const acked = allCalls.filter((cl) => cl.responseTimeMinutes != null);
      const avgResponseMinutes =
        acked.length > 0
          ? Math.round(acked.reduce((sum, cl) => sum + (cl.responseTimeMinutes ?? 0), 0) / acked.length)
          : null;
      const convertedCount = allCalls.filter((cl) => cl.status === 'Converted to WO').length;

      return c.json({
        items,
        summary: {
          totalCalls: allCalls.length,
          openCalls: allCalls.filter((cl) => cl.status === 'New' || cl.status === 'Acknowledged').length,
          unacknowledgedCount: allCalls.filter((cl) => cl.status === 'New').length,
          avgResponseMinutes,
          callsToday: allCalls.filter((cl) => cl.receivedAt.slice(0, 10) === todayPrefix).length,
          convertedToWoPct: allCalls.length > 0 ? Math.round((convertedCount / allCalls.length) * 100) : 0,
        },
      });
    }
  );

  api.post(
    '/call-logs',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

      const callerName = String(b.callerName ?? '').trim();
      const callerDepartment = String(b.callerDepartment ?? '').trim();
      const callerPhone = b.callerPhone ? String(b.callerPhone).trim() : null;
      const channel = String(b.channel ?? '') as CallChannel;
      const complaintCategory = String(b.complaintCategory ?? '') as ComplaintCategory;
      const complaintDescription = String(b.complaintDescription ?? '').trim();
      const rawAssetId = b.assetId ? String(b.assetId).trim() : null;
      const assetFreeText = b.assetFreeText ? String(b.assetFreeText).trim() : null;

      if (!callerName || !callerDepartment || !complaintDescription) {
        return c.json(
          { error: 'Caller name, department, and complaint description are required.' },
          400
        );
      }
      if (!ALLOWED_CALL_CHANNELS.has(channel)) {
        return c.json({ error: 'Invalid intake channel.' }, 400);
      }
      if (!ALLOWED_COMPLAINT_CATEGORIES.has(complaintCategory)) {
        return c.json({ error: 'Invalid complaint category.' }, 400);
      }
      if (!rawAssetId && !assetFreeText) {
        return c.json({ error: 'Select a registered device or enter free-text device details.' }, 400);
      }

      let assetRow: Record<string, unknown> | undefined;
      if (rawAssetId) {
        assetRow = await db.get<Record<string, unknown>>(`SELECT * FROM assets WHERE id = ?`, [rawAssetId]);
        if (!assetRow) {
          return c.json({ error: 'Selected equipment asset was not found.' }, 404);
        }
      }

      let priority: CallPriority =
        b.priority && ALLOWED_CALL_PRIORITIES.has(String(b.priority) as CallPriority)
          ? (String(b.priority) as CallPriority)
          : assetRow?.criticality === 'LIFE_SUPPORT'
            ? 'Critical'
            : assetRow?.criticality === 'DIAGNOSTIC'
              ? 'High'
              : 'Medium';

      const existingIds = await db.all<{ id: string }>(
        `SELECT id FROM call_logs WHERE id LIKE 'CL-%'`
      );
      let maxNum = 0;
      for (const r of existingIds) {
        const m = String(r.id).match(/^CL-(\d+)$/i);
        if (m) {
          const n = Number(m[1]);
          if (Number.isFinite(n) && n > maxNum) maxNum = n;
        }
      }
      const nextId = `CL-${String(maxNum + 1).padStart(4, '0')}`;
      const nowIso = new Date().toISOString();
      const actor = user?.name || 'BME Staff';

      await db.run(
        `INSERT INTO call_logs (
          id, received_at, logged_by, caller_name, caller_department, caller_phone,
          channel, asset_id, asset_free_text, complaint_category, complaint_description,
          priority, status, escalation_level, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', 0, ?, ?)`,
        [
          nextId,
          nowIso,
          actor,
          callerName,
          callerDepartment,
          callerPhone,
          channel,
          rawAssetId,
          rawAssetId ? null : assetFreeText,
          complaintCategory,
          complaintDescription,
          priority,
          nowIso,
          nowIso,
        ]
      );

      const deviceLabel = assetRow ? String(assetRow.name) : assetFreeText || 'Unregistered Device';
      await recordCallLogActivityAsync(
        db,
        nextId,
        'LOGGED',
        null,
        'New',
        `${priority} call logged via ${channel} from ${callerDepartment} (${callerName}) for ${deviceLabel}.`,
        actor
      );

      if (priority === 'Critical') {
        await createNotificationAsync(db, {
          title: `New Critical Call Logged (${nextId})`,
          message: `${callerDepartment} reported ${complaintCategory} on ${deviceLabel} via ${channel}.`,
          severity: 'CRITICAL',
          channel: 'IN_APP',
          targetRole: 'BME_HEAD',
          entityType: 'call_log',
          entityId: nextId,
        });
      }

      const created = await db.get<Record<string, unknown>>(
        `${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`,
        [nextId]
      );
      return c.json(mapCallLogRow(created!), 201);
    }
  );

  api.get(
    '/call-logs/:id',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const id = c.req.param('id');
      await checkCallLogEscalationsAsync(db).catch(() => 0);

      const row = await db.get<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`, [id]);
      if (!row) {
        return c.json({ error: 'Call log record not found.' }, 404);
      }

      const callLog = mapCallLogRow(row);
      const cutoff90dIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

      const [assetRow, openWoRows, timelineRows, repeatRows, failedCalRow, overduePmRow] =
        await Promise.all([
          callLog.assetId
            ? db.get<Record<string, unknown>>(
                `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ?`,
                [callLog.assetId]
              )
            : Promise.resolve(undefined),
          callLog.assetId
            ? db.all<Record<string, unknown>>(
                `${WO_SELECT_BASE} WHERE wo.asset_id = ? AND wo.status != 'CLOSED' ORDER BY wo.reported_at DESC`,
                [callLog.assetId]
              )
            : Promise.resolve([]),
          db.all<Record<string, unknown>>(
            `SELECT id, call_log_id as callLogId, action, from_status as fromStatus, to_status as toStatus,
                    note, performed_by as performedBy, created_at as createdAt
             FROM call_log_activity
             WHERE call_log_id = ?
             ORDER BY created_at ASC`,
            [id]
          ),
          callLog.assetId
            ? db.all<Record<string, unknown>>(
                `${CALL_LOG_SELECT_BASE}
                 WHERE cl.asset_id = ? AND cl.id != ? AND cl.received_at >= ?
                 ORDER BY cl.received_at DESC`,
                [callLog.assetId, id, cutoff90dIso]
              )
            : Promise.resolve([]),
          callLog.assetId
            ? db.get<{ protocol_id: string; performed_at: string }>(
                `SELECT protocol_id, performed_at FROM calibrations WHERE asset_id = ? AND is_clinically_blocked = 1 ORDER BY performed_at DESC LIMIT 1`,
                [callLog.assetId]
              )
            : Promise.resolve(undefined),
          callLog.assetId
            ? db.get<{ checklist_template_id: string; next_due_at: string }>(
                `SELECT checklist_template_id, next_due_at FROM preventive_maintenance_schedules WHERE asset_id = ? AND status = 'OVERDUE' LIMIT 1`,
                [callLog.assetId]
              )
            : Promise.resolve(undefined),
        ]);

      let assetBlockReason: string | null = null;
      if (assetRow?.status === 'CLINICALLY_BLOCKED') {
        if (failedCalRow) {
          assetBlockReason = `Calibration failed (${failedCalRow.protocol_id} on ${failedCalRow.performed_at.slice(0, 10)})`;
        } else if (overduePmRow) {
          assetBlockReason = `Overdue PM (${overduePmRow.checklist_template_id} due ${overduePmRow.next_due_at.slice(0, 10)})`;
        } else {
          assetBlockReason = 'Device is flagged Clinically Blocked out of clinical service.';
        }
      }

      const repeatComplaints = repeatRows.map(mapCallLogRow);
      const isCurrentIn90d = new Date(callLog.receivedAt).getTime() >= new Date(cutoff90dIso).getTime();
      const repeatCount90d = callLog.assetId
        ? repeatComplaints.length + (isCurrentIn90d ? 1 : 0)
        : 0;

      return c.json({
        callLog,
        asset: assetRow ? mapAssetRow(assetRow) : null,
        assetBlockReason,
        openWorkOrdersOnAsset: openWoRows.map(mapWorkOrderRow),
        timeline: timelineRows.map((t) => ({
          id: String(t.id),
          callLogId: String(t.callLogId),
          action: String(t.action),
          fromStatus: t.fromStatus ? String(t.fromStatus) : null,
          toStatus: t.toStatus ? String(t.toStatus) : null,
          note: String(t.note),
          performedBy: String(t.performedBy),
          createdAt: String(t.createdAt),
        })),
        repeatComplaints,
        repeatCount90d,
      });
    }
  );

  api.put(
    '/call-logs/:id',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const id = c.req.param('id') || '';

      const existingRow = await db.get<Record<string, unknown>>(`SELECT * FROM call_logs WHERE id = ?`, [id]);
      if (!existingRow) {
        return c.json({ error: 'Call log record not found.' }, 404);
      }

      const currentStatus = String(existingRow.status) as CallLogStatus;
      if (currentStatus === 'Closed') {
        return c.json({ error: 'A closed call log cannot be edited.' }, 409);
      }

      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const actor = user?.name || 'BME Staff';
      const nowIso = new Date().toISOString();
      const action = b.action ? String(b.action).toUpperCase() : '';

      if (action === 'ADD_NOTE') {
        const note = String(b.note ?? '').trim();
        if (!note) {
          return c.json({ error: 'Note text is required.' }, 400);
        }
        await db.run(`UPDATE call_logs SET updated_at = ? WHERE id = ?`, [nowIso, id]);
        await recordCallLogActivityAsync(db, id, 'NOTE_ADDED', currentStatus, currentStatus, note, actor);
        const updated = await db.get<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`, [id]);
        return c.json(mapCallLogRow(updated!));
      }

      if (action === 'RESOLVE_AT_CALL') {
        const resolutionNote = String(b.resolutionNote ?? '').trim();
        if (!resolutionNote) {
          return c.json({ error: 'A resolution note is required to resolve a call without a Work Order.' }, 400);
        }
        const nextStatus: CallLogStatus = b.closeImmediately ? 'Closed' : 'Resolved at Call';
        await db.run(
          `UPDATE call_logs
           SET status = ?,
               resolution_note = ?,
               acknowledged_at = COALESCE(acknowledged_at, ?),
               acknowledged_by = COALESCE(acknowledged_by, ?),
               closed_at = ?,
               updated_at = ?
           WHERE id = ?`,
          [nextStatus, resolutionNote, nowIso, actor, nowIso, nowIso, id]
        );
        await recordCallLogActivityAsync(
          db,
          id,
          'RESOLVED_AT_CALL',
          currentStatus,
          nextStatus,
          `Resolved at call: ${resolutionNote}`,
          actor
        );
        const updated = await db.get<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`, [id]);
        return c.json(mapCallLogRow(updated!));
      }

      if (action === 'CLOSE') {
        const resolutionNote = String(b.resolutionNote ?? existingRow.resolution_note ?? '').trim();
        if (!resolutionNote && !existingRow.linked_work_order_id) {
          return c.json({ error: 'Provide a resolution summary before closing this call.' }, 400);
        }
        await db.run(
          `UPDATE call_logs
           SET status = 'Closed',
               resolution_note = COALESCE(NULLIF(?, ''), resolution_note),
               acknowledged_at = COALESCE(acknowledged_at, ?),
               acknowledged_by = COALESCE(acknowledged_by, ?),
               closed_at = COALESCE(closed_at, ?),
               updated_at = ?
           WHERE id = ?`,
          [resolutionNote, nowIso, actor, nowIso, nowIso, id]
        );
        await recordCallLogActivityAsync(
          db,
          id,
          'CLOSED',
          currentStatus,
          'Closed',
          resolutionNote ? `Call closed: ${resolutionNote}` : 'Call marked Closed.',
          actor
        );
        const updated = await db.get<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`, [id]);
        return c.json(mapCallLogRow(updated!));
      }

      // Field edits while call is not Closed
      const nextPriority = b.priority != null ? String(b.priority) : null;
      if (nextPriority && !ALLOWED_CALL_PRIORITIES.has(nextPriority as CallPriority)) {
        return c.json({ error: 'Invalid priority value.' }, 400);
      }
      const nextCategory = b.complaintCategory != null ? String(b.complaintCategory) : null;
      if (nextCategory && !ALLOWED_COMPLAINT_CATEGORIES.has(nextCategory as ComplaintCategory)) {
        return c.json({ error: 'Invalid complaint category.' }, 400);
      }
      const nextStatus = b.status != null ? String(b.status) : null;
      if (nextStatus && !ALLOWED_CALL_STATUSES.has(nextStatus as CallLogStatus)) {
        return c.json({ error: 'Invalid status value.' }, 400);
      }
      if (nextStatus === 'Resolved at Call' && !String(b.resolutionNote ?? existingRow.resolution_note ?? '').trim()) {
        return c.json({ error: 'Resolution note is required for Resolved at Call.' }, 400);
      }

      await db.run(
        `UPDATE call_logs
         SET caller_name = COALESCE(?, caller_name),
             caller_department = COALESCE(?, caller_department),
             caller_phone = COALESCE(?, caller_phone),
             complaint_category = COALESCE(?, complaint_category),
             complaint_description = COALESCE(?, complaint_description),
             priority = COALESCE(?, priority),
             status = COALESCE(?, status),
             resolution_note = COALESCE(?, resolution_note),
             closed_at = CASE WHEN ? IN ('Resolved at Call', 'Closed') THEN COALESCE(closed_at, ?) ELSE closed_at END,
             updated_at = ?
         WHERE id = ?`,
        [
          b.callerName != null ? String(b.callerName).trim() : null,
          b.callerDepartment != null ? String(b.callerDepartment).trim() : null,
          b.callerPhone !== undefined ? (b.callerPhone ? String(b.callerPhone).trim() : null) : null,
          nextCategory,
          b.complaintDescription != null ? String(b.complaintDescription).trim() : null,
          nextPriority,
          nextStatus,
          b.resolutionNote != null ? String(b.resolutionNote).trim() : null,
          nextStatus || currentStatus,
          nowIso,
          nowIso,
          id,
        ]
      );

      await recordCallLogActivityAsync(
        db,
        id,
        'UPDATED',
        currentStatus,
        nextStatus || currentStatus,
        b.note ? String(b.note).trim() : 'Call log fields updated.',
        actor
      );

      const updated = await db.get<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`, [id]);
      return c.json(mapCallLogRow(updated!));
    }
  );

  api.post(
    '/call-logs/:id/acknowledge',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const id = c.req.param('id') || '';

      const existing = await db.get<Record<string, unknown>>(`SELECT * FROM call_logs WHERE id = ?`, [id]);
      if (!existing) {
        return c.json({ error: 'Call log record not found.' }, 404);
      }
      const currentStatus = String(existing.status) as CallLogStatus;
      if (currentStatus === 'Closed' || currentStatus === 'Resolved at Call') {
        return c.json({ error: 'Cannot acknowledge a resolved or closed call.' }, 409);
      }

      const b = (await c.req.json().catch(() => ({}))) as { note?: string };
      const nowIso = new Date().toISOString();
      const actor = user?.name || 'BME Staff';

      const ackedAt = existing.acknowledged_at ? String(existing.acknowledged_at) : nowIso;
      const ackedBy = existing.acknowledged_by ? String(existing.acknowledged_by) : actor;
      const nextStatus: CallLogStatus = currentStatus === 'New' ? 'Acknowledged' : currentStatus;
      const respMins = Math.max(
        0,
        Math.round((new Date(ackedAt).getTime() - new Date(String(existing.received_at)).getTime()) / 60_000)
      );

      await db.run(
        `UPDATE call_logs
         SET status = ?,
             acknowledged_at = ?,
             acknowledged_by = ?,
             updated_at = ?
         WHERE id = ?`,
        [nextStatus, ackedAt, ackedBy, nowIso, id]
      );

      await recordCallLogActivityAsync(
        db,
        id,
        'ACKNOWLEDGED',
        currentStatus,
        nextStatus,
        b.note?.trim()
          ? `${b.note.trim()} (Response time: ${respMins}m)`
          : `Call acknowledged by ${actor} (Response time: ${respMins}m).`,
        actor
      );

      const updated = await db.get<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`, [id]);
      return c.json(mapCallLogRow(updated!));
    }
  );

  api.post(
    '/call-logs/:id/convert',
    requireAuthMiddleware,
    requireRoleMiddleware('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    async (c) => {
      const db = c.get('db');
      const user = c.get('user');
      const id = c.req.param('id') || '';

      const existing = await db.get<Record<string, unknown>>(`SELECT * FROM call_logs WHERE id = ?`, [id]);
      if (!existing) {
        return c.json({ error: 'Call log record not found.' }, 404);
      }
      const currentStatus = String(existing.status) as CallLogStatus;
      if (currentStatus === 'Closed' || currentStatus === 'Resolved at Call') {
        return c.json({ error: 'Closed or resolved calls cannot be converted to a Work Order.' }, 409);
      }
      if (existing.linked_work_order_id) {
        return c.json(
          { error: `Call is already converted to Work Order ${String(existing.linked_work_order_id).toUpperCase()}.` },
          409
        );
      }

      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const targetAssetId = String(b.assetId || existing.asset_id || '').trim();
      if (!targetAssetId) {
        return c.json(
          { error: 'Please select a registered equipment asset before converting to a Work Order.' },
          400
        );
      }

      const asset = await db.get<Record<string, unknown>>(`SELECT * FROM assets WHERE id = ?`, [targetAssetId]);
      if (!asset) {
        return c.json({ error: 'Referenced asset not found.' }, 404);
      }

      const criticality = asset.criticality as AssetCriticality;
      const callPriority = (
        b.priority && ALLOWED_CALL_PRIORITIES.has(String(b.priority) as CallPriority)
          ? String(b.priority)
          : String(existing.priority)
      ) as CallPriority;
      const woPriority: WorkOrder['priority'] =
        b.woPriority && ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(b.woPriority).toUpperCase())
          ? (String(b.woPriority).toUpperCase() as WorkOrder['priority'])
          : mapCallPriorityToWoPriority(callPriority);

      const woType = String(b.type || 'CORRECTIVE').toUpperCase() as WorkOrder['type'];
      const slaHours =
        woPriority === 'CRITICAL' ? 4 : woPriority === 'HIGH' ? 12 : woPriority === 'MEDIUM' ? 24 : 72;
      const now = new Date();
      const nowIso = now.toISOString();
      const slaDeadline = new Date(now.getTime() + slaHours * 60 * 60 * 1000).toISOString();

      // Enforce existing CAPA gate rules for LIFE_SUPPORT or DIAGNOSTIC assets (or CRITICAL)
      const capaRequired =
        criticality === 'LIFE_SUPPORT' || criticality === 'DIAGNOSTIC' || woPriority === 'CRITICAL'
          ? true
          : Boolean(b.capaRequired);

      const woId = randomId('wo', 6);
      const assignedTo = String(b.assignedTo || 'Rajesh Patel').trim();
      const actor = user?.name || 'BME Staff';
      const faultDescription = String(
        b.faultDescription || `[${id}] ${String(existing.complaint_description)}`
      ).trim();

      await db.run(
        `INSERT INTO work_orders (
          id, asset_id, hospital_id, type, priority, status, reported_by, assigned_to,
          reported_at, fault_description, labor_hours, sla_deadline, escalation_level,
          capa_required, vendor_id, created_at, updated_at
        ) VALUES (?, ?, 'hosp-01', ?, ?, 'OPEN', ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
        [
          woId,
          targetAssetId,
          woType,
          woPriority,
          `${String(existing.caller_name)} (${String(existing.caller_department)})`,
          assignedTo,
          nowIso,
          faultDescription,
          slaDeadline,
          capaRequired ? 1 : 0,
          b.vendorId ? String(b.vendorId) : null,
          nowIso,
          nowIso,
        ]
      );

      await recordWoActivityAsync(
        db,
        woId,
        'CREATED',
        null,
        'OPEN',
        `Converted from Call Log ${id} (${woPriority} · ${woType}${capaRequired ? ' · CAPA Gate Active' : ''})`,
        actor
      );

      if (woType === 'CORRECTIVE' && asset.status === 'ACTIVE') {
        await db.run(`UPDATE assets SET status = 'UNDER_MAINTENANCE', updated_at = ? WHERE id = ?`, [
          nowIso,
          targetAssetId,
        ]);
      }

      await db.run(
        `UPDATE call_logs
         SET asset_id = ?,
             status = 'Converted to WO',
             linked_work_order_id = ?,
             acknowledged_at = COALESCE(acknowledged_at, ?),
             acknowledged_by = COALESCE(acknowledged_by, ?),
             updated_at = ?
         WHERE id = ?`,
        [targetAssetId, woId, nowIso, actor, nowIso, id]
      );

      await recordCallLogActivityAsync(
        db,
        id,
        'CONVERTED_TO_WO',
        currentStatus,
        'Converted to WO',
        `Converted to Work Order ${woId.toUpperCase()} (${woPriority} · Assigned to ${assignedTo}).`,
        actor
      );

      await createNotificationAsync(db, {
        title: `Call ${id} Converted to ${woId.toUpperCase()}`,
        message: `Work Order ${woId.toUpperCase()} (${woPriority}) created for ${String(asset.name)} and assigned to ${assignedTo}.`,
        severity: woPriority === 'CRITICAL' ? 'CRITICAL' : 'INFO',
        channel: 'IN_APP',
        targetRole: 'ALL',
        entityType: 'work_order',
        entityId: woId,
      });

      const [updatedCall, createdWo] = await Promise.all([
        db.get<Record<string, unknown>>(`${CALL_LOG_SELECT_BASE} WHERE cl.id = ?`, [id]),
        db.get<Record<string, unknown>>(`${WO_SELECT_BASE} WHERE wo.id = ?`, [woId]),
      ]);

      return c.json(
        {
          callLog: mapCallLogRow(updatedCall!),
          workOrder: mapWorkOrderRow(createdWo!),
        },
        201
      );
    }
  );
}
