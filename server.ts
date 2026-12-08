import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { db, hashPassword, initSchemaAndSeed, verifyPassword } from './src/db/database.ts';
import { type AuthenticatedRequest, requireAuth, requireRole, signSessionToken } from './src/server/auth.ts';
import { createNotification, runBackgroundChecks } from './src/server/cronService.ts';
import { openApiSpec } from './src/server/openapi.ts';
import type {
  Asset,
  AssetCriticality,
  Calibration,
  CapaRecord,
  ComplianceRecord,
  Contract,
  PreventiveMaintenanceSchedule,
  UserRole,
  WorkOrder,
  WorkOrderStatus,
} from './src/types/cmms.ts';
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
} from './src/utils/cmmsRules.ts';
import { getChecklistStepsForTemplate, isStepOutOfTolerance } from './src/utils/pmChecklists.ts';

const CERT_DIR = path.resolve(process.cwd(), 'data', 'certificates');
if (!fs.existsSync(CERT_DIR)) {
  fs.mkdirSync(CERT_DIR, { recursive: true });
}

function mapAssetRow(r: Record<string, unknown>): Asset {
  return {
    id: String(r.id),
    hospitalId: String(r.hospital_id),
    departmentId: String(r.department_id),
    departmentName: r.department_name ? String(r.department_name) : undefined,
    name: String(r.name),
    make: String(r.make),
    model: String(r.model),
    serialNumber: String(r.serial_number),
    umdnsCode: String(r.umdns_code),
    ecriCode: String(r.ecri_code),
    criticality: r.criticality as AssetCriticality,
    purchaseDate: String(r.purchase_date),
    installationDate: String(r.installation_date),
    warrantyExpiry: String(r.warranty_expiry),
    expectedLifespanYears: Number(r.expected_lifespan_years),
    purchaseCost: Number(r.purchase_cost),
    currentLocation: String(r.current_location),
    firmwareVersion: String(r.firmware_version),
    status: r.status as Asset['status'],
    qrCodeUrl: String(r.qr_code_url),
    rfidTag: r.rfid_tag ? String(r.rfid_tag) : null,
    riskScore: Number(r.risk_score),
    runHours: Number(r.run_hours),
    useCycles: Number(r.use_cycles),
    lastPmDate: r.last_pm_date ? String(r.last_pm_date) : null,
    calibrationDueDate: r.calibration_due_date ? String(r.calibration_due_date) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapWorkOrderRow(r: Record<string, unknown>): WorkOrder {
  return {
    id: String(r.id),
    assetId: String(r.asset_id),
    assetName: r.asset_name ? String(r.asset_name) : undefined,
    assetSerial: r.asset_serial ? String(r.asset_serial) : undefined,
    assetCriticality: r.asset_criticality as AssetCriticality | undefined,
    assetRiskScore: r.asset_risk_score != null ? Number(r.asset_risk_score) : undefined,
    assetStatus: r.asset_status ? (String(r.asset_status) as Asset['status']) : undefined,
    assetMakeModel: r.asset_make_model ? String(r.asset_make_model) : undefined,
    assetLocation: r.asset_location ? String(r.asset_location) : undefined,
    departmentName: r.department_name ? String(r.department_name) : undefined,
    hospitalId: String(r.hospital_id),
    type: r.type as WorkOrder['type'],
    priority: r.priority as WorkOrder['priority'],
    status: r.status as WorkOrderStatus,
    reportedBy: String(r.reported_by),
    assignedTo: String(r.assigned_to),
    reportedAt: String(r.reported_at),
    acknowledgedAt: r.acknowledged_at ? String(r.acknowledged_at) : null,
    closedAt: r.closed_at ? String(r.closed_at) : null,
    faultDescription: String(r.fault_description),
    findings: r.findings ? String(r.findings) : null,
    partsUsed: r.parts_used ? String(r.parts_used) : null,
    laborHours: Number(r.labor_hours),
    slaDeadline: String(r.sla_deadline),
    escalationLevel: Number(r.escalation_level),
    capaRequired: Boolean(r.capa_required),
    capaId: r.capa_id ? String(r.capa_id) : null,
    vendorId: r.vendor_id ? String(r.vendor_id) : null,
    signedOffBy: r.signed_off_by ? String(r.signed_off_by) : null,
    signedOffAt: r.signed_off_at ? String(r.signed_off_at) : null,
    supervisorApprovedBy: r.supervisor_approved_by ? String(r.supervisor_approved_by) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function recordWoActivity(
  workOrderId: string,
  action: string,
  fromStatus: string | null,
  toStatus: string | null,
  note: string,
  performedBy: string
) {
  db.prepare(
    `INSERT INTO work_order_activity (id, work_order_id, action, from_status, to_status, note, performed_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `act-${crypto.randomUUID().slice(0, 8)}`,
    workOrderId,
    action,
    fromStatus,
    toStatus,
    note,
    performedBy,
    new Date().toISOString()
  );
}

function mapCapaRow(r: Record<string, unknown>): CapaRecord {
  return {
    id: String(r.id),
    workOrderId: String(r.work_order_id),
    rootCauseWhy1: String(r.root_cause_why1),
    rootCauseWhy2: r.root_cause_why2 ? String(r.root_cause_why2) : null,
    rootCauseWhy3: r.root_cause_why3 ? String(r.root_cause_why3) : null,
    rootCauseWhy4: r.root_cause_why4 ? String(r.root_cause_why4) : null,
    rootCauseWhy5: r.root_cause_why5 ? String(r.root_cause_why5) : null,
    correctiveAction: String(r.corrective_action),
    actionOwner: String(r.action_owner),
    actionDueDate: String(r.action_due_date),
    actionStatus: String(r.action_status),
    effectivenessCheckDue: String(r.effectiveness_check_due),
    effectivenessVerifiedAt: r.effectiveness_verified_at ? String(r.effectiveness_verified_at) : null,
    effectivenessResult: r.effectiveness_result ? String(r.effectiveness_result) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapPmRow(r: Record<string, unknown>): PreventiveMaintenanceSchedule {
  return {
    id: String(r.id),
    assetId: String(r.asset_id),
    assetName: r.asset_name ? String(r.asset_name) : undefined,
    assetSerial: r.asset_serial ? String(r.asset_serial) : undefined,
    departmentName: r.department_name ? String(r.department_name) : undefined,
    assetCriticality: r.asset_criticality as AssetCriticality | undefined,
    triggerType: r.trigger_type as PreventiveMaintenanceSchedule['triggerType'],
    logicOperator: (r.logic_operator === 'AND' ? 'AND' : 'OR'),
    intervalDays: r.interval_days != null ? Number(r.interval_days) : null,
    intervalHours: r.interval_hours != null ? Number(r.interval_hours) : null,
    intervalCycles: r.interval_cycles != null ? Number(r.interval_cycles) : null,
    thresholdValue: r.threshold_value != null ? Number(r.threshold_value) : null,
    thresholdOperator: r.threshold_operator ? (String(r.threshold_operator) as PreventiveMaintenanceSchedule['thresholdOperator']) : null,
    lastCompletedAt: r.last_completed_at ? String(r.last_completed_at) : null,
    nextDueAt: String(r.next_due_at),
    standardClause: r.standard_clause as PreventiveMaintenanceSchedule['standardClause'],
    checklistTemplateId: String(r.checklist_template_id),
    assignedTo: String(r.assigned_to),
    status: String(r.status),
    overdueBlockDays: Number(r.overdue_block_days ?? 14),
    lastChecklistNotes: r.last_checklist_notes ? String(r.last_checklist_notes) : null,
  };
}

function mapCalibrationRow(r: Record<string, unknown>): Calibration {
  return {
    id: String(r.id),
    assetId: String(r.asset_id),
    assetName: r.asset_name ? String(r.asset_name) : undefined,
    assetSerial: r.asset_serial ? String(r.asset_serial) : undefined,
    assetStatus: r.asset_status ? (String(r.asset_status) as Asset['status']) : undefined,
    departmentName: r.department_name ? String(r.department_name) : undefined,
    protocolId: String(r.protocol_id),
    performedBy: String(r.performed_by),
    performedAt: String(r.performed_at),
    nextDueAt: String(r.next_due_at),
    preReading: Number(r.pre_reading),
    postReading: Number(r.post_reading),
    toleranceMin: Number(r.tolerance_min),
    toleranceMax: Number(r.tolerance_max),
    unit: String(r.unit),
    result: r.result as Calibration['result'],
    referenceStandard: String(r.reference_standard),
    certificateUrl: r.certificate_url ? String(r.certificate_url) : null,
    externalLabId: r.external_lab_id ? String(r.external_lab_id) : null,
    externalLabName: r.external_lab_name ? String(r.external_lab_name) : null,
    labAccreditationNo: r.lab_accreditation_no ? String(r.lab_accreditation_no) : null,
    labCertificateNo: r.lab_certificate_no ? String(r.lab_certificate_no) : null,
    certificateFileName: r.certificate_file_name ? String(r.certificate_file_name) : null,
    isClinicallyBlocked: Boolean(r.is_clinically_blocked),
    blockedAt: r.blocked_at ? String(r.blocked_at) : null,
    unblockedAt: r.unblocked_at ? String(r.unblocked_at) : null,
  };
}

function mapContractRow(r: Record<string, unknown>): Contract {
  return {
    id: String(r.id),
    vendorId: String(r.vendor_id),
    vendorName: r.vendor_name ? String(r.vendor_name) : undefined,
    hospitalId: String(r.hospital_id),
    contractType: r.contract_type as Contract['contractType'],
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    responseTimeHours: Number(r.response_time_hours),
    visitFrequency: String(r.visit_frequency),
    coveredAssetIds: JSON.parse(String(r.covered_asset_ids || '[]')),
    contractValue: Number(r.contract_value),
    paymentTerms: String(r.payment_terms),
    status: r.status as Contract['status'],
    renewalReminderSentAt: r.renewal_reminder_sent_at ? String(r.renewal_reminder_sent_at) : null,
    visitLog: JSON.parse(String(r.visit_log || '[]')),
  };
}

function mapComplianceRow(r: Record<string, unknown>): ComplianceRecord {
  const status = r.status as ComplianceRecord['status'];
  const woIds = JSON.parse(String(r.evidence_work_order_ids || '[]')) as string[];
  const calIds = JSON.parse(String(r.evidence_calibration_ids || '[]')) as string[];
  return {
    id: String(r.id),
    hospitalId: String(r.hospital_id),
    standard: r.standard as ComplianceRecord['standard'],
    clauseId: String(r.clause_id),
    clauseName: String(r.clause_name),
    requiredEvidence: r.required_evidence ? String(r.required_evidence) : 'Verified PM checklists, calibration certificates, and signed WO records',
    evidenceLinked:
      r.evidence_linked && String(r.evidence_linked).trim()
        ? String(r.evidence_linked)
        : `${woIds.length} WOs · ${calIds.length} Calibrations`,
    gapSummary:
      r.gap_summary && String(r.gap_summary).trim()
        ? String(r.gap_summary)
        : status === 'COMPLIANT'
        ? 'None'
        : status === 'PENDING'
        ? 'Awaiting final QA verification & closure evidence'
        : 'Corrective action / calibration evidence missing',
    status,
    evidenceWorkOrderIds: woIds,
    evidenceCalibrationIds: calIds,
    lastCheckedAt: String(r.last_checked_at),
  };
}

async function startServer() {
  initSchemaAndSeed();

  // Run SLA, PM, calibration & contract background checks at startup and every 5 minutes
  setTimeout(() => {
    try {
      runBackgroundChecks();
    } catch (err) {
      console.error('Initial background check failed:', err);
    }
  }, 800);
  setInterval(() => {
    try {
      runBackgroundChecks();
    } catch (err) {
      console.error('Periodic background check failed:', err);
    }
  }, 5 * 60 * 1000);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));

  // Baseline security headers (omit X-Frame-Options because preview runs in an iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });

  // Simple per-IP in-memory rate limiter for auth and public form endpoints
  const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
  const createRateLimiter = (bucketPrefix: string, maxRequests: number, windowMs: number) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const forwarded = req.headers['x-forwarded-for'];
      const clientIp = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.ip) || 'unknown';
      const key = `${bucketPrefix}:${clientIp}`;
      const now = Date.now();
      const entry = rateLimitBuckets.get(key);
      if (!entry || now > entry.resetAt) {
        rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
        return next();
      }
      entry.count += 1;
      if (entry.count > maxRequests) {
        const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({ error: 'Too many requests. Please wait a few minutes and try again.' });
      }
      return next();
    };
  };

  const authRateLimiter = createRateLimiter('auth', 15, 15 * 60 * 1000);
  const demoRateLimiter = createRateLimiter('demo', 10, 15 * 60 * 1000);

  const allowedCorsOrigins = new Set<string>(
    (process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (process.env.APP_URL) {
    try {
      allowedCorsOrigins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      let isAllowed = allowedCorsOrigins.has(origin);
      if (!isAllowed && req.headers.host) {
        try {
          isAllowed = new URL(origin).host === req.headers.host;
        } catch {
          isAllowed = false;
        }
      }
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  const api = express.Router();

  // OpenAPI / Swagger JSON
  api.get('/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });

  // Auth status & bootstrap (never expose user emails or staff directory publicly)
  api.get('/auth/status', (_req, res) => {
    const claimedRow = db
      .prepare(`SELECT value FROM app_config WHERE key = 'workspace_claimed'`)
      .get() as { value: string } | undefined;
    const envPasscodeConfigured = Boolean(process.env.SUNMEDX_ADMIN_PASSCODE?.trim());
    res.json({
      bootstrapped: claimedRow?.value === '1',
      envPasscodeConfigured,
    });
  });

  api.post('/auth/bootstrap', authRateLimiter, (req, res) => {
    const envPasscode = process.env.SUNMEDX_ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      return res.status(403).json({ error: 'Workspace passcode is managed via environment configuration.' });
    }
    const existingClaim = db
      .prepare(`SELECT value FROM app_config WHERE key = 'workspace_claimed'`)
      .get() as { value: string } | undefined;
    if (existingClaim?.value === '1') {
      return res.status(409).json({ error: 'Workspace has already been claimed. Please sign in.' });
    }

    const { password, email } = req.body as { password?: string; email?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanEmail || !emailPattern.test(cleanEmail) || cleanEmail.length > 160) {
      return res.status(400).json({ error: 'Enter a valid administrator email address.' });
    }
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128 ||
      !/[A-Za-z]/.test(password) ||
      !/\d/.test(password)
    ) {
      return res.status(400).json({
        error: 'Passcode must be 8-128 characters and include at least one letter and one number.',
      });
    }

    const hash = hashPassword(password);

    db.exec('BEGIN');
    try {
      const checkClaim = db
        .prepare(`SELECT value FROM app_config WHERE key = 'workspace_claimed'`)
        .get() as { value: string } | undefined;
      if (checkClaim?.value === '1') {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Workspace already claimed.' });
      }

      let userRow = db
        .prepare(`SELECT id, email, name, role, department_id, vendor_id FROM users WHERE lower(email) = lower(?)`)
        .get(cleanEmail) as
        | {
            id: string;
            email: string;
            name: string;
            role: UserRole;
            department_id: string | null;
            vendor_id: string | null;
          }
        | undefined;

      if (userRow) {
        // Claim only the matching administrator record — never overwrite unrelated seeded accounts
        db.prepare(`UPDATE users SET password_hash = ?, role = 'SUPER_ADMIN', active = 1 WHERE id = ?`).run(
          hash,
          userRow.id
        );
        userRow.role = 'SUPER_ADMIN';
      } else {
        const newId = `usr-${crypto.randomUUID().slice(0, 8)}`;
        const derivedName = cleanEmail.split('@')[0].slice(0, 40) || 'Workspace Admin';
        db.prepare(
          `INSERT INTO users (id, email, name, role, password_hash, department_id, vendor_id, active, created_at)
           VALUES (?, ?, ?, 'SUPER_ADMIN', ?, NULL, NULL, 1, ?)`
        ).run(newId, cleanEmail, `${derivedName} (Super Admin)`, hash, new Date().toISOString());
        userRow = {
          id: newId,
          email: cleanEmail,
          name: `${derivedName} (Super Admin)`,
          role: 'SUPER_ADMIN',
          department_id: null,
          vendor_id: null,
        };
      }

      db.prepare(`INSERT OR REPLACE INTO app_config (key, value) VALUES ('workspace_claimed', '1')`).run();
      db.exec('COMMIT');

      const token = signSessionToken(userRow.id, userRow.role);
      return res.status(201).json({
        token,
        user: {
          id: userRow.id,
          email: userRow.email,
          name: userRow.name,
          role: userRow.role,
          departmentId: userRow.department_id,
          vendorId: userRow.vendor_id,
        },
      });
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Bootstrap error:', err);
      return res.status(500).json({ error: 'Failed to initialize workspace credentials.' });
    }
  });

  api.post('/auth/login', authRateLimiter, (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const row = db
      .prepare(
        `SELECT id, email, name, role, password_hash, department_id, vendor_id, active
         FROM users WHERE lower(email) = lower(?)`
      )
      .get(email.trim()) as
      | {
          id: string;
          email: string;
          name: string;
          role: UserRole;
          password_hash: string;
          department_id: string | null;
          vendor_id: string | null;
          active: number;
        }
      | undefined;

    if (!row || row.active !== 1) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const envPasscode = process.env.SUNMEDX_ADMIN_PASSCODE?.trim();
    let valid = false;
    if (envPasscode && (row.role === 'SUPER_ADMIN' || row.role === 'BME_HEAD')) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        valid = true;
      }
    }
    if (!valid && row.password_hash) {
      valid = verifyPassword(password, row.password_hash);
    }

    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signSessionToken(row.id, row.role);
    return res.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
        departmentId: row.department_id,
        vendorId: row.vendor_id,
      },
    });
  });

  api.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Public Medical-Grade Demo & Contact Request Endpoint (rate-limited + validated + honeypot-protected)
  const ALLOWED_DEMO_ROLES = new Set([
    'BME_HEAD',
    'BIOMEDICAL_ENGINEER',
    'HOSPITAL_ADMIN',
    'QUALITY_COMPLIANCE',
    'CLINICAL_OPS',
    'VENDOR_PARTNER',
    'IT_SECURITY',
  ]);
  const ALLOWED_FLEET_SIZES = new Set(['UNDER_100', '100_500', '500_2000', '2000_PLUS']);
  const ALLOWED_CONTACT_MODES = new Set([
    'LIVE_DEMO',
    'AUDIT_WALKTHROUGH',
    'SECURITY_REVIEW',
    'ENTERPRISE_QUOTE',
  ]);
  const ALLOWED_DEMO_OPTIONS = new Set([
    'NABH_JCI_AUDIT',
    'PREDICTIVE_PM',
    'CALIBRATION_LOCKOUT',
    'CAPA_WORK_ORDERS',
    'VENDOR_AMC_PORTAL',
    'API_HL7_INTEGRATION',
  ]);

  api.post('/demo-requests', demoRateLimiter, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    // Silent bot trap
    if (typeof body.website === 'string' && body.website.trim().length > 0) {
      return res.status(201).json({
        ok: true,
        referenceId: `DEMO-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        submittedAt: new Date().toISOString(),
      });
    }

    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const workEmail = typeof body.workEmail === 'string' ? body.workEmail.trim().toLowerCase() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const organization = typeof body.organization === 'string' ? body.organization.trim() : '';
    const role = typeof body.role === 'string' ? body.role.trim() : '';
    const fleetSize = typeof body.fleetSize === 'string' ? body.fleetSize.trim() : '100_500';
    const preferredContact = typeof body.preferredContact === 'string' ? body.preferredContact.trim() : 'LIVE_DEMO';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';
    const rawOptions = Array.isArray(body.selectedOptions) ? body.selectedOptions : [];
    const selectedOptions = rawOptions
      .filter((opt): opt is string => typeof opt === 'string' && ALLOWED_DEMO_OPTIONS.has(opt))
      .slice(0, 6);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({ error: 'Please enter your full name (2-120 characters).' });
    }
    if (!emailRegex.test(workEmail) || workEmail.length > 160) {
      return res.status(400).json({ error: 'Please enter a valid work or institutional email address.' });
    }
    if (organization.length < 2 || organization.length > 160) {
      return res.status(400).json({ error: 'Please enter your hospital or organization name.' });
    }
    if (!ALLOWED_DEMO_ROLES.has(role)) {
      return res.status(400).json({ error: 'Please select your clinical or engineering role.' });
    }
    if (!ALLOWED_FLEET_SIZES.has(fleetSize)) {
      return res.status(400).json({ error: 'Please select an asset fleet size range.' });
    }
    if (!ALLOWED_CONTACT_MODES.has(preferredContact)) {
      return res.status(400).json({ error: 'Please select a consultation option.' });
    }
    if (phone && (phone.length > 32 || !/^[+\d()\s.-]{6,32}$/.test(phone))) {
      return res.status(400).json({ error: 'Please provide a valid phone number or leave it blank.' });
    }

    const id = `demo-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO demo_requests (id, full_name, work_email, phone, organization, role, fleet_size, preferred_contact, selected_options, notes, source_path, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      fullName,
      workEmail,
      phone,
      organization,
      role,
      fleetSize,
      preferredContact,
      JSON.stringify(selectedOptions),
      notes,
      '/',
      nowIso
    );

    createNotification({
      title: 'New Demo Consultation Requested',
      message: `${fullName} (${role}) from ${organization} requested ${preferredContact.replace(/_/g, ' ')}.`,
      severity: 'INFO',
      channel: 'EMAIL',
      targetRole: 'BME_HEAD',
      entityType: 'demo_request',
      entityId: id,
    });

    return res.status(201).json({
      ok: true,
      referenceId: id.toUpperCase(),
      submittedAt: nowIso,
    });
  });

  api.get('/demo-requests', requireAuth, requireRole('SUPER_ADMIN', 'BME_HEAD'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, full_name as fullName, work_email as workEmail, phone, organization, role,
                fleet_size as fleetSize, preferred_contact as preferredContact,
                selected_options as selectedOptions, notes, created_at as createdAt
         FROM demo_requests ORDER BY created_at DESC LIMIT 100`
      )
      .all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        selectedOptions: JSON.parse(String(r.selectedOptions || '[]')),
      }))
    );
  });

  // Reference Data
  api.get('/departments', requireAuth, (_req, res) => {
    const rows = db.prepare(`SELECT id, hospital_id as hospitalId, name, floor, head_name as headName FROM departments ORDER BY name`).all();
    res.json(rows);
  });

  // Assets (Module 1)
  api.get('/assets', requireAuth, (req: AuthenticatedRequest, res) => {
    const { search, departmentId, criticality, status } = req.query as Record<string, string | undefined>;
    let query = `
      SELECT a.*, d.name as department_name,
        (SELECT MAX(pm.last_completed_at) FROM preventive_maintenance_schedules pm WHERE pm.asset_id = a.id) as last_pm_date,
        (SELECT MIN(c.next_due_at) FROM calibrations c WHERE c.asset_id = a.id) as calibration_due_date
      FROM assets a
      LEFT JOIN departments d ON d.id = a.department_id
      WHERE 1=1
    `;
    const params: string[] = [];

    if (req.user?.role === 'VENDOR' && req.user.vendorId) {
      const contracts = db
        .prepare(`SELECT covered_asset_ids FROM contracts WHERE vendor_id = ?`)
        .all(req.user.vendorId) as Array<{ covered_asset_ids: string }>;
      const allowedIds = new Set<string>();
      for (const c of contracts) {
        const ids = JSON.parse(c.covered_asset_ids || '[]') as string[];
        ids.forEach((id) => allowedIds.add(id));
      }
      if (allowedIds.size === 0) return res.json([]);
      const placeholders = Array.from(allowedIds).map(() => '?').join(',');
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
    const rows = db.prepare(query).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(mapAssetRow));
  });

  api.post(
    '/assets',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    (req, res) => {
      const b = req.body as Record<string, unknown>;
      const required = ['name', 'make', 'model', 'serialNumber', 'departmentId', 'criticality'];
      for (const field of required) {
        if (typeof b[field] !== 'string' || !String(b[field]).trim()) {
          return res.status(400).json({ error: `Field '${field}' is required.` });
        }
      }

      const existingSn = db
        .prepare(`SELECT id FROM assets WHERE serial_number = ?`)
        .get(String(b.serialNumber).trim());
      if (existingSn) {
        return res.status(409).json({ error: 'An asset with this serial number already exists.' });
      }

      const id = `ast-${crypto.randomUUID().slice(0, 6)}`;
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

      db.prepare(`
        INSERT INTO assets (
          id, hospital_id, department_id, name, make, model, serial_number, umdns_code, ecri_code,
          criticality, purchase_date, installation_date, warranty_expiry, expected_lifespan_years,
          purchase_cost, current_location, firmware_version, status, qr_code_url, rfid_tag,
          risk_score, run_hours, use_cycles, created_at, updated_at
        ) VALUES (?, 'hosp-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?)
      `).run(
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
        nowIso
      );

      const created = db
        .prepare(
          `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ?`
        )
        .get(id) as Record<string, unknown>;
      res.status(201).json(mapAssetRow(created));
    }
  );

  api.get('/assets/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const assetRow = db
      .prepare(
        `SELECT a.*, d.name as department_name,
          (SELECT MAX(pm.last_completed_at) FROM preventive_maintenance_schedules pm WHERE pm.asset_id = a.id) as last_pm_date,
          (SELECT MIN(c.next_due_at) FROM calibrations c WHERE c.asset_id = a.id) as calibration_due_date
         FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!assetRow) {
      return res.status(404).json({ error: 'Asset not found' });
    }

    const workOrders = db
      .prepare(
        `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality
         FROM work_orders wo JOIN assets a ON a.id = wo.asset_id
         WHERE wo.asset_id = ? ORDER BY wo.reported_at DESC`
      )
      .all(req.params.id) as Array<Record<string, unknown>>;

    const calibrations = db
      .prepare(
        `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
         FROM calibrations c
         JOIN assets a ON a.id = c.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         WHERE c.asset_id = ? ORDER BY c.performed_at DESC`
      )
      .all(req.params.id) as Array<Record<string, unknown>>;

    const pmSchedules = db
      .prepare(
        `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial FROM preventive_maintenance_schedules pm JOIN assets a ON a.id = pm.asset_id
         WHERE pm.asset_id = ? ORDER BY pm.next_due_at ASC`
      )
      .all(req.params.id) as Array<Record<string, unknown>>;

    const pmExecutionsRows = db
      .prepare(
        `SELECT * FROM pm_executions WHERE asset_id = ? ORDER BY performed_at DESC`
      )
      .all(req.params.id) as Array<Record<string, unknown>>;

    const allContracts = db
      .prepare(
        `SELECT c.*, v.name as vendor_name FROM contracts c JOIN vendors v ON v.id = c.vendor_id`
      )
      .all() as Array<Record<string, unknown>>;
    const activeContractRow = allContracts.find((c) => {
      const covered = JSON.parse(String(c.covered_asset_ids || '[]')) as string[];
      return covered.includes(req.params.id);
    });

    res.json({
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
    });
  });

  api.put(
    '/assets/:id',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    (req, res) => {
      const existing = db.prepare(`SELECT * FROM assets WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({ error: 'Asset not found' });

      const b = req.body as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      db.prepare(`
        UPDATE assets SET
          name = COALESCE(?, name),
          current_location = COALESCE(?, current_location),
          firmware_version = COALESCE(?, firmware_version),
          status = COALESCE(?, status),
          run_hours = COALESCE(?, run_hours),
          use_cycles = COALESCE(?, use_cycles),
          updated_at = ?
        WHERE id = ?
      `).run(
        b.name != null ? String(b.name) : null,
        b.currentLocation != null ? String(b.currentLocation) : null,
        b.firmwareVersion != null ? String(b.firmwareVersion) : null,
        b.status != null ? String(b.status) : null,
        b.runHours != null ? Number(b.runHours) : null,
        b.useCycles != null ? Number(b.useCycles) : null,
        nowIso,
        req.params.id
      );

      const updated = db
        .prepare(
          `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ?`
        )
        .get(req.params.id) as Record<string, unknown>;
      res.json(mapAssetRow(updated));
    }
  );

  api.delete(
    '/assets/:id',
    requireAuth,
    requireRole('BME_HEAD', 'SUPER_ADMIN'),
    (req, res) => {
      const existing = db.prepare(`SELECT id FROM assets WHERE id = ?`).get(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Asset not found' });
      db.prepare(`UPDATE assets SET status = 'DECOMMISSIONED', updated_at = ? WHERE id = ?`).run(
        new Date().toISOString(),
        req.params.id
      );
      res.json({ ok: true, id: req.params.id, status: 'DECOMMISSIONED' });
    }
  );

  // Work Orders (Module 2)
  const WO_SELECT_BASE = `
    SELECT wo.*,
      a.name as asset_name,
      a.serial_number as asset_serial,
      a.criticality as asset_criticality,
      a.risk_score as asset_risk_score,
      a.status as asset_status,
      (a.make || ' ' || a.model) as asset_make_model,
      a.current_location as asset_location,
      d.name as department_name
    FROM work_orders wo
    JOIN assets a ON a.id = wo.asset_id
    LEFT JOIN departments d ON d.id = a.department_id
  `;

  api.get('/work-orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const { status, priority, search } = req.query as Record<string, string | undefined>;
    let query = `${WO_SELECT_BASE} WHERE 1=1`;
    const params: string[] = [];

    if (req.user?.role === 'VENDOR' && req.user.vendorId) {
      query += ` AND wo.vendor_id = ?`;
      params.push(req.user.vendorId);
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
    const rows = db.prepare(query).all(...params) as Array<Record<string, unknown>>;
    res.json(rows.map(mapWorkOrderRow));
  });

  api.post(
    '/work-orders',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const b = req.body as Record<string, unknown>;
      if (!b.assetId || !b.faultDescription || !String(b.faultDescription).trim()) {
        return res.status(400).json({ error: 'Asset and fault description are required.' });
      }

      const asset = db.prepare(`SELECT * FROM assets WHERE id = ?`).get(String(b.assetId)) as
        | Record<string, unknown>
        | undefined;
      if (!asset) {
        return res.status(404).json({ error: 'Referenced asset not found.' });
      }

      const criticality = asset.criticality as AssetCriticality;
      const priority = (b.priority ? String(b.priority) : derivePriorityFromCriticality(criticality)) as WorkOrder['priority'];
      const type = String(b.type || 'CORRECTIVE') as WorkOrder['type'];
      const slaHours = priority === 'CRITICAL' ? 4 : priority === 'HIGH' ? 12 : priority === 'MEDIUM' ? 24 : 72;
      const now = new Date();
      const slaDeadline = new Date(now.getTime() + slaHours * 60 * 60 * 1000).toISOString();
      const capaRequired =
        b.capaRequired !== undefined
          ? Boolean(b.capaRequired)
          : criticality === 'LIFE_SUPPORT' || priority === 'CRITICAL';

      const id = `wo-${crypto.randomUUID().slice(0, 6)}`;
      const assignedTo = String(b.assignedTo || 'Rajesh Patel').trim();
      const actor = req.user?.name || String(b.reportedBy || 'BME Staff');

      db.prepare(`
        INSERT INTO work_orders (
          id, asset_id, hospital_id, type, priority, status, reported_by, assigned_to,
          reported_at, fault_description, labor_hours, sla_deadline, escalation_level,
          capa_required, vendor_id, created_at, updated_at
        ) VALUES (?, ?, 'hosp-01', ?, ?, 'OPEN', ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)
      `).run(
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
        now.toISOString()
      );

      recordWoActivity(id, 'CREATED', null, 'OPEN', `Work order created (${priority} · ${type})`, actor);

      if (type === 'CORRECTIVE' && asset.status === 'ACTIVE') {
        db.prepare(`UPDATE assets SET status = 'UNDER_MAINTENANCE', updated_at = ? WHERE id = ?`).run(
          now.toISOString(),
          String(b.assetId)
        );
      }

      createNotification({
        title: `Work Order Assigned (${priority})`,
        message: `${id.toUpperCase()} assigned to ${assignedTo} for ${String(asset.name)}.`,
        severity: priority === 'CRITICAL' ? 'CRITICAL' : 'INFO',
        channel: 'IN_APP',
        targetRole: 'ALL',
        entityType: 'work_order',
        entityId: id,
      });

      const created = db
        .prepare(`${WO_SELECT_BASE} WHERE wo.id = ?`)
        .get(id) as Record<string, unknown>;
      res.status(201).json(mapWorkOrderRow(created));
    }
  );

  api.get('/work-orders/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare(`${WO_SELECT_BASE} WHERE wo.id = ?`)
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!row) return res.status(404).json({ error: 'Work order not found' });

    if (req.user?.role === 'VENDOR' && row.vendor_id !== req.user.vendorId) {
      return res.status(403).json({ error: 'Vendors can only access their assigned work orders.' });
    }

    const capaRow = db
      .prepare(`SELECT * FROM capa_records WHERE work_order_id = ?`)
      .get(req.params.id) as Record<string, unknown> | undefined;

    const activities = db
      .prepare(
        `SELECT id, work_order_id as workOrderId, action, from_status as fromStatus, to_status as toStatus,
                note, performed_by as performedBy, created_at as createdAt
         FROM work_order_activity WHERE work_order_id = ? ORDER BY created_at DESC`
      )
      .all(req.params.id);

    const photos = db
      .prepare(
        `SELECT id, work_order_id as workOrderId, caption, image_url as imageUrl,
                uploaded_by as uploadedBy, created_at as createdAt
         FROM work_order_photos WHERE work_order_id = ? ORDER BY created_at DESC`
      )
      .all(req.params.id);

    res.json({
      workOrder: mapWorkOrderRow(row),
      capa: capaRow ? mapCapaRow(capaRow) : null,
      activities,
      photos,
    });
  });

  api.put(
    '/work-orders/:id',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const row = db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!row) return res.status(404).json({ error: 'Work order not found' });
      if (req.user?.role === 'VENDOR' && row.vendor_id !== req.user.vendorId) {
        return res.status(403).json({ error: 'Access denied to this work order.' });
      }

      const b = req.body as Record<string, unknown>;
      const prevStatus = row.status as WorkOrderStatus;
      const targetStatus = b.status ? (String(b.status) as WorkOrderStatus) : prevStatus;

      // Server-side CAPA gate also enforced on PUT if attempting to move to CLOSED
      if (targetStatus === 'CLOSED') {
        const capaRow = db
          .prepare(`SELECT * FROM capa_records WHERE work_order_id = ?`)
          .get(req.params.id) as Record<string, unknown> | undefined;
        const gate = canCloseWorkOrder(
          { capaRequired: Boolean(row.capa_required), capaId: row.capa_id ? String(row.capa_id) : null },
          capaRow ? mapCapaRow(capaRow) : null
        );
        if (!gate.allowed) {
          return res.status(422).json({ error: gate.reason, code: 'CAPA_ENFORCEMENT_GATE' });
        }
      }

      const nowIso = new Date().toISOString();
      const acknowledgedAt =
        targetStatus !== 'OPEN' && !row.acknowledged_at ? nowIso : (row.acknowledged_at as string | null);
      const closedAt = targetStatus === 'CLOSED' ? (row.closed_at as string | null) || nowIso : null;

      db.prepare(`
        UPDATE work_orders SET
          status = ?,
          findings = COALESCE(?, findings),
          parts_used = COALESCE(?, parts_used),
          labor_hours = COALESCE(?, labor_hours),
          assigned_to = COALESCE(?, assigned_to),
          acknowledged_at = ?,
          closed_at = ?,
          updated_at = ?
        WHERE id = ?
      `).run(
        targetStatus,
        b.findings !== undefined ? String(b.findings) : null,
        b.partsUsed !== undefined ? String(b.partsUsed) : null,
        b.laborHours !== undefined ? Number(b.laborHours) : null,
        b.assignedTo !== undefined ? String(b.assignedTo) : null,
        acknowledgedAt,
        closedAt,
        nowIso,
        req.params.id
      );

      const actor = req.user?.name || 'BME Engineer';
      if (targetStatus !== prevStatus) {
        recordWoActivity(
          req.params.id,
          'STATUS_CHANGE',
          prevStatus,
          targetStatus,
          `Status transitioned from ${prevStatus} to ${targetStatus}`,
          actor
        );
      } else if (b.findings !== undefined || b.partsUsed !== undefined || b.laborHours !== undefined) {
        recordWoActivity(
          req.params.id,
          'NOTES_UPDATED',
          prevStatus,
          targetStatus,
          'Updated diagnostic findings, spare parts, and labor hours.',
          actor
        );
      }

      const updated = db
        .prepare(`${WO_SELECT_BASE} WHERE wo.id = ?`)
        .get(req.params.id) as Record<string, unknown>;
      res.json(mapWorkOrderRow(updated));
    }
  );

  api.post(
    '/work-orders/:id/capa',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const wo = db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!wo) return res.status(404).json({ error: 'Work order not found' });

      const b = req.body as Record<string, unknown>;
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
        return res.status(400).json({
          error:
            'All 5-Whys (Why 1 through Why 5), corrective action, action owner, due date, and effectiveness verification date are required.',
        });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const existing = db.prepare(`SELECT id FROM capa_records WHERE work_order_id = ?`).get(req.params.id) as
        | { id: string }
        | undefined;

      const capaId = existing?.id || `capa-${crypto.randomUUID().slice(0, 6)}`;
      const actionDue = String(b.actionDueDate).trim();
      const effectivenessDue = String(b.effectivenessCheckDue).trim();

      if (existing) {
        db.prepare(`
          UPDATE capa_records SET
            root_cause_why1 = ?, root_cause_why2 = ?, root_cause_why3 = ?, root_cause_why4 = ?, root_cause_why5 = ?,
            corrective_action = ?, action_owner = ?, action_due_date = ?, action_status = ?,
            effectiveness_check_due = ?, effectiveness_result = ?, effectiveness_verified_at = ?, updated_at = ?
          WHERE id = ?
        `).run(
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
          capaId
        );
      } else {
        db.prepare(`
          INSERT INTO capa_records (
            id, work_order_id, root_cause_why1, root_cause_why2, root_cause_why3, root_cause_why4, root_cause_why5,
            corrective_action, action_owner, action_due_date, action_status, effectiveness_check_due,
            effectiveness_result, effectiveness_verified_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          capaId,
          req.params.id,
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
          nowIso
        );
      }

      db.prepare(`UPDATE work_orders SET capa_id = ?, updated_at = ? WHERE id = ?`).run(
        capaId,
        nowIso,
        req.params.id
      );

      recordWoActivity(
        req.params.id,
        'CAPA_SAVED',
        String(wo.status),
        String(wo.status),
        `5-Why CAPA (${capaId.toUpperCase()}) completed and linked by ${req.user?.name || 'BME Staff'}.`,
        req.user?.name || 'BME Staff'
      );

      const saved = db.prepare(`SELECT * FROM capa_records WHERE id = ?`).get(capaId) as Record<string, unknown>;
      res.json(mapCapaRow(saved));
    }
  );

  api.post(
    '/work-orders/:id/photos',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const wo = db.prepare(`SELECT id, status FROM work_orders WHERE id = ?`).get(req.params.id) as
        | { id: string; status: string }
        | undefined;
      if (!wo) return res.status(404).json({ error: 'Work order not found' });

      const b = req.body as { caption?: string; imageUrl?: string };
      if (!b.caption?.trim() || !b.imageUrl?.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Photo caption and valid image payload are required.' });
      }
      if (b.imageUrl.length > 2_000_000) {
        return res.status(400).json({ error: 'Image attachment exceeds 2MB limit.' });
      }

      const id = `pho-${crypto.randomUUID().slice(0, 6)}`;
      const nowIso = new Date().toISOString();
      const actor = req.user?.name || 'BME Engineer';
      db.prepare(
        `INSERT INTO work_order_photos (id, work_order_id, caption, image_url, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(id, req.params.id, b.caption.trim(), b.imageUrl, actor, nowIso);

      recordWoActivity(
        req.params.id,
        'PHOTO_ADDED',
        wo.status,
        wo.status,
        `Uploaded inspection photo: ${b.caption.trim()}`,
        actor
      );

      res.status(201).json({
        id,
        workOrderId: req.params.id,
        caption: b.caption.trim(),
        imageUrl: b.imageUrl,
        uploadedBy: actor,
        createdAt: nowIso,
      });
    }
  );

  api.post(
    '/work-orders/:id/signoff',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const row = db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!row) return res.status(404).json({ error: 'Work order not found' });

      const b = (req.body || {}) as { technicianName?: string; supervisorApprovedBy?: string };
      const nowIso = new Date().toISOString();
      const signer = b.technicianName?.trim() || req.user?.name || 'BME Technician';
      const supervisor = b.supervisorApprovedBy?.trim() || null;

      db.prepare(
        `UPDATE work_orders SET signed_off_by = ?, signed_off_at = ?, supervisor_approved_by = COALESCE(?, supervisor_approved_by), updated_at = ? WHERE id = ?`
      ).run(signer, nowIso, supervisor, nowIso, req.params.id);

      recordWoActivity(
        req.params.id,
        'SIGNED_OFF',
        String(row.status),
        String(row.status),
        `Digital sign-off by ${signer}${supervisor ? ` · Supervisor approved: ${supervisor}` : ''}.`,
        signer
      );

      const updated = db.prepare(`${WO_SELECT_BASE} WHERE wo.id = ?`).get(req.params.id) as Record<string, unknown>;
      res.json(mapWorkOrderRow(updated));
    }
  );

  api.post(
    '/work-orders/:id/close',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const row = db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!row) return res.status(404).json({ error: 'Work order not found' });
      if (req.user?.role === 'VENDOR' && row.vendor_id !== req.user.vendorId) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const capaRow = db
        .prepare(`SELECT * FROM capa_records WHERE work_order_id = ?`)
        .get(req.params.id) as Record<string, unknown> | undefined;

      const gate = canCloseWorkOrder(
        { capaRequired: Boolean(row.capa_required), capaId: row.capa_id ? String(row.capa_id) : null },
        capaRow ? mapCapaRow(capaRow) : null
      );

      if (!gate.allowed) {
        return res.status(422).json({
          error: gate.reason,
          code: 'CAPA_ENFORCEMENT_GATE',
        });
      }

      const nowIso = new Date().toISOString();
      const prevStatus = String(row.status);
      const b = (req.body || {}) as Record<string, unknown>;
      const signer = b.technicianName ? String(b.technicianName).trim() : row.signed_off_by ? String(row.signed_off_by) : req.user?.name || 'BME Engineer';
      const supervisor = b.supervisorApprovedBy ? String(b.supervisorApprovedBy).trim() : row.supervisor_approved_by ? String(row.supervisor_approved_by) : null;

      db.prepare(`
        UPDATE work_orders SET
          status = 'CLOSED',
          findings = COALESCE(?, findings),
          parts_used = COALESCE(?, parts_used),
          labor_hours = COALESCE(?, labor_hours),
          signed_off_by = COALESCE(?, signed_off_by),
          signed_off_at = COALESCE(signed_off_at, ?),
          supervisor_approved_by = COALESCE(?, supervisor_approved_by),
          closed_at = ?,
          updated_at = ?
        WHERE id = ?
      `).run(
        b?.findings !== undefined ? String(b.findings) : null,
        b?.partsUsed !== undefined ? String(b.partsUsed) : null,
        b?.laborHours != null ? Number(b.laborHours) : null,
        signer,
        nowIso,
        supervisor,
        nowIso,
        nowIso,
        req.params.id
      );

      recordWoActivity(
        req.params.id,
        'STATUS_CHANGE',
        prevStatus,
        'CLOSED',
        `Work order closed after verification${row.capa_required ? ' (CAPA Gate Passed)' : ''}${supervisor ? ` · Supervisor: ${supervisor}` : ''}.`,
        signer
      );

      // Restore asset to ACTIVE if no failed calibrations or overdue PM blocks exist
      const hasCalBlock = db
        .prepare(`SELECT id FROM calibrations WHERE asset_id = ? AND is_clinically_blocked = 1`)
        .get(String(row.asset_id));
      if (!hasCalBlock) {
        db.prepare(`UPDATE assets SET status = 'ACTIVE', updated_at = ? WHERE id = ? AND status = 'UNDER_MAINTENANCE'`).run(
          nowIso,
          String(row.asset_id)
        );
      }

      // Recalculate vendor performance score if vendor assigned
      if (row.vendor_id) {
        const vendor = db.prepare(`SELECT * FROM vendors WHERE id = ?`).get(String(row.vendor_id)) as
          | Record<string, unknown>
          | undefined;
        if (vendor) {
          const newSla = Math.min(100, Number(vendor.sla_compliance_rate) + (Number(row.escalation_level) === 0 ? 0.5 : -1.0));
          const newScore = calculateVendorScore(
            Number(vendor.avg_response_time),
            Number(vendor.first_time_fix_rate),
            newSla
          );
          db.prepare(`UPDATE vendors SET sla_compliance_rate = ?, performance_score = ? WHERE id = ?`).run(
            newSla,
            newScore,
            String(row.vendor_id)
          );
        }
      }

      const updated = db
        .prepare(`${WO_SELECT_BASE} WHERE wo.id = ?`)
        .get(req.params.id) as Record<string, unknown>;
      res.json(mapWorkOrderRow(updated));
    }
  );

  // Preventive Maintenance (Module 3)
  api.get('/pm-schedules', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, a.run_hours, a.use_cycles, d.name as department_name
         FROM preventive_maintenance_schedules pm
         JOIN assets a ON a.id = pm.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY pm.next_due_at ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const enriched = rows.map((r) => {
      const mapped = mapPmRow(r);
      const evaluation = evaluatePmTrigger(mapped, {
        currentRunHours: Number(r.run_hours || 0),
        currentCycles: Number(r.use_cycles || 0),
      });
      return { ...mapped, evaluation };
    });
    res.json(enriched);
  });

  api.get('/pm-schedules/:id', requireAuth, (req, res) => {
    const row = db
      .prepare(
        `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, a.run_hours, a.use_cycles, d.name as department_name
         FROM preventive_maintenance_schedules pm
         JOIN assets a ON a.id = pm.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         WHERE pm.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: 'PM schedule not found' });

    const mapped = mapPmRow(row);
    const evaluation = evaluatePmTrigger(mapped, {
      currentRunHours: Number(row.run_hours || 0),
      currentCycles: Number(row.use_cycles || 0),
    });

    const execRows = db
      .prepare(`SELECT * FROM pm_executions WHERE pm_schedule_id = ? ORDER BY performed_at DESC`)
      .all(req.params.id) as Array<Record<string, unknown>>;

    res.json({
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
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'),
    (req, res) => {
      const b = req.body as Record<string, unknown>;
      if (!b.assetId || !b.nextDueAt) {
        return res.status(400).json({ error: 'Asset and next due date are required.' });
      }
      const id = `pm-${crypto.randomUUID().slice(0, 6)}`;
      db.prepare(`
        INSERT INTO preventive_maintenance_schedules (
          id, asset_id, trigger_type, logic_operator, interval_days, interval_hours, interval_cycles,
          threshold_value, threshold_operator, next_due_at, standard_clause, checklist_template_id,
          assigned_to, status, overdue_block_days
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?)
      `).run(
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
        b.overdueBlockDays ? Number(b.overdueBlockDays) : 14
      );
      const created = db
        .prepare(
          `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, d.name as department_name
           FROM preventive_maintenance_schedules pm JOIN assets a ON a.id = pm.asset_id LEFT JOIN departments d ON d.id = a.department_id WHERE pm.id = ?`
        )
        .get(id) as Record<string, unknown>;
      res.status(201).json(mapPmRow(created));
    }
  );

  api.post(
    '/pm-schedules/:id/execute',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const pm = db.prepare(`SELECT * FROM preventive_maintenance_schedules WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!pm) return res.status(404).json({ error: 'PM schedule not found' });

      const assetRow = db
        .prepare(`SELECT id, hospital_id, name, serial_number, criticality, status FROM assets WHERE id = ?`)
        .get(String(pm.asset_id)) as
        | {
            id: string;
            hospital_id: string;
            name: string;
            serial_number: string;
            criticality: AssetCriticality;
            status: string;
          }
        | undefined;
      if (!assetRow) return res.status(404).json({ error: 'Asset not found for PM schedule' });

      const b = req.body as {
        signedBy?: string;
        signatureDataUrl?: string;
        stepResults?: Array<{ stepId: string; value: string; comment?: string; photoDataUrl?: string; photoName?: string }>;
        notes?: string;
        checklistPassed?: boolean;
      };
      if (!b.signedBy || !b.signedBy.trim()) {
        return res.status(400).json({ error: 'Digital technician sign-off name is required.' });
      }
      if (b.signatureDataUrl && !b.signatureDataUrl.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Invalid digital signature format.' });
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
      const execId = `pmx-${crypto.randomUUID().slice(0, 8)}`;
      const signer = b.signedBy.trim();
      const safeExecId = execId.replace(/[^a-zA-Z0-9_-]/g, '');
      const certFileName = `SunMedX_PM_Certificate_${assetRow.serial_number}_${nowIso.slice(0, 10)}.pdf`;
      const certUrl = `/api/v1/pm-executions/${safeExecId}/certificate`;

      const certTargetPath = path.resolve(CERT_DIR, `${safeExecId}.json`);
      if (certTargetPath.startsWith(CERT_DIR + path.sep)) {
        fs.writeFileSync(
          certTargetPath,
          JSON.stringify({
            executionId: execId,
            pmScheduleId: req.params.id,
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
          })
        );
      }

      db.prepare(`
        INSERT INTO pm_executions (
          id, pm_schedule_id, asset_id, checklist_template_id, performed_by, performed_at,
          checklist_passed, step_results, notes, signature_data_url, certificate_url, certificate_file_name, next_due_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        execId,
        req.params.id,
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
        nextDue
      );

      db.prepare(`
        UPDATE preventive_maintenance_schedules SET
          last_completed_at = ?,
          next_due_at = ?,
          status = ?,
          last_checklist_notes = ?
        WHERE id = ?
      `).run(
        nowIso,
        nextDue,
        passed ? 'COMPLETED' : 'FLAGGED',
        `Signed by ${signer} (${nowIso.slice(0, 10)}): ${passed ? b.notes?.trim() || 'All checklist steps verified.' : `FAILED: ${failedDetails.join('; ')}`}`,
        req.params.id
      );

      let blockLifted = false;
      let autoCreatedWorkOrder: WorkOrder | null = null;

      if (passed) {
        const hasCalBlock = db
          .prepare(`SELECT id FROM calibrations WHERE asset_id = ? AND is_clinically_blocked = 1`)
          .get(assetRow.id);
        if (!hasCalBlock) {
          const updateRes = db
            .prepare(`UPDATE assets SET status = 'ACTIVE', updated_at = ? WHERE id = ? AND status = 'CLINICALLY_BLOCKED'`)
            .run(nowIso, assetRow.id);
          blockLifted = Number(updateRes.changes || 0) > 0;
        }
      } else {
        // Flag device for engineering review (keep CLINICALLY_BLOCKED if already blocked)
        if (assetRow.status !== 'CLINICALLY_BLOCKED') {
          db.prepare(`UPDATE assets SET status = 'UNDER_MAINTENANCE', updated_at = ? WHERE id = ?`).run(
            nowIso,
            assetRow.id
          );
        }

        const priority = derivePriorityFromCriticality(assetRow.criticality);
        const slaHours = priority === 'CRITICAL' ? 4 : priority === 'HIGH' ? 24 : 48;
        const slaDeadline = new Date(now.getTime() + slaHours * 3600_000).toISOString();
        const woId = `wo-${crypto.randomUUID().slice(0, 6)}`;
        const faultSummary = `PM Checklist ${String(pm.checklist_template_id)} failure detected by ${signer}: ${failedDetails.join(' · ')}`;
        const capaRequired = assetRow.criticality === 'LIFE_SUPPORT' || priority === 'CRITICAL' ? 1 : 0;

        db.prepare(`
          INSERT INTO work_orders (
            id, asset_id, hospital_id, type, priority, status, reported_by, assigned_to,
            reported_at, fault_description, findings, labor_hours, sla_deadline,
            escalation_level, capa_required, created_at, updated_at
          ) VALUES (?, ?, ?, 'CORRECTIVE', ?, 'OPEN', ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)
        `).run(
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
          nowIso
        );

        recordWoActivity(
          woId,
          'CREATED_FROM_PM_FAILURE',
          null,
          'OPEN',
          `Auto-generated corrective WO after failed PM execution ${execId.toUpperCase()}.`,
          signer
        );

        createNotification({
          title: 'PM Inspection Failed — Corrective WO Created',
          message: `${assetRow.name} (${assetRow.serial_number}) failed ${String(pm.checklist_template_id)}. Device flagged for review and ${woId.toUpperCase()} opened.`,
          severity: 'CRITICAL',
          channel: 'IN_APP',
          targetRole: 'BME_HEAD',
          entityType: 'work_order',
          entityId: woId,
        });

        const woRow = db
          .prepare(
            `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality,
                    a.risk_score as asset_risk_score, a.status as asset_status, d.name as department_name
             FROM work_orders wo JOIN assets a ON a.id = wo.asset_id LEFT JOIN departments d ON d.id = a.department_id
             WHERE wo.id = ?`
          )
          .get(woId) as Record<string, unknown> | undefined;
        if (woRow) autoCreatedWorkOrder = mapWorkOrderRow(woRow);
      }

      const updated = db
        .prepare(
          `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, d.name as department_name
           FROM preventive_maintenance_schedules pm JOIN assets a ON a.id = pm.asset_id LEFT JOIN departments d ON d.id = a.department_id WHERE pm.id = ?`
        )
        .get(req.params.id) as Record<string, unknown>;
      res.json({
        ...mapPmRow(updated),
        executionId: execId,
        checklistPassed: passed,
        clinicalBlockLifted: blockLifted,
        certificateUrl: certUrl,
        certificateFileName: certFileName,
        autoCreatedWorkOrder,
      });
    }
  );

  api.get('/pm-executions/:id/certificate', requireAuth, (req, res) => {
    const safeId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const targetPath = path.resolve(CERT_DIR, `${safeId}.json`);
    if (!targetPath.startsWith(CERT_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid certificate identifier' });
    }
    if (fs.existsSync(targetPath)) {
      const data = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      return res.json(data);
    }
    const row = db
      .prepare(`SELECT id, asset_id, checklist_template_id, performed_by, performed_at, checklist_passed, certificate_file_name, next_due_at FROM pm_executions WHERE id = ?`)
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: 'PM certificate not found' });
    return res.json({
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
  api.get('/calibrations', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
         FROM calibrations c
         JOIN assets a ON a.id = c.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY c.next_due_at ASC`
      )
      .all() as Array<Record<string, unknown>>;
    res.json(rows.map(mapCalibrationRow));
  });

  api.post(
    '/calibrations',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN'),
    (req: AuthenticatedRequest, res) => {
      const b = req.body as Record<string, unknown>;
      if (!b.assetId || b.postReading === undefined || b.toleranceMin === undefined || b.toleranceMax === undefined) {
        return res.status(400).json({ error: 'Asset, post-reading, and tolerance bounds are required.' });
      }

      const asset = db.prepare(`SELECT id, name, serial_number FROM assets WHERE id = ?`).get(String(b.assetId)) as
        | { id: string; name: string; serial_number: string }
        | undefined;
      if (!asset) {
        return res.status(404).json({ error: 'Referenced asset not found.' });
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
        return res.status(400).json({ error: 'Calibration readings and tolerance bounds must be valid numbers.' });
      }

      const now = new Date();
      const nextDueAt = String(
        b.nextDueAt || new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString()
      );
      const calEval = evaluateCalibrationStatus(postReading, toleranceMin, toleranceMax, nextDueAt, now.getTime());
      const id = `cal-${crypto.randomUUID().slice(0, 6)}`;

      const isExternal = Boolean(b.isExternalLab) || req.user?.role === 'CALIBRATION_LAB';
      const externalLabName = isExternal && b.externalLabName ? String(b.externalLabName).trim() : null;
      const labAccreditationNo = isExternal && b.labAccreditationNo ? String(b.labAccreditationNo).trim() : null;
      const labCertificateNo = isExternal && b.labCertificateNo ? String(b.labCertificateNo).trim() : null;
      const certFileName = b.certificateFileName ? String(b.certificateFileName).trim() : null;

      if (certFileName && b.certificateContentBase64) {
        const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
        const targetPath = path.resolve(CERT_DIR, `${safeId}.json`);
        if (targetPath.startsWith(CERT_DIR + path.sep)) {
          fs.writeFileSync(
            targetPath,
            JSON.stringify({
              fileName: certFileName,
              uploadedAt: now.toISOString(),
              hasBinary: true,
            })
          );
        }
      }

      db.prepare(`
        INSERT INTO calibrations (
          id, asset_id, protocol_id, performed_by, performed_at, next_due_at,
          pre_reading, post_reading, tolerance_min, tolerance_max, unit, result,
          reference_standard, certificate_url, external_lab_id, external_lab_name,
          lab_accreditation_no, lab_certificate_no, certificate_file_name,
          is_clinically_blocked, blocked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        String(b.assetId),
        String(b.protocolId || 'PROTO-NABL-STD'),
        String(b.performedBy || req.user?.name || 'NABL Lab'),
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
        isExternal ? req.user?.id || 'ext-lab' : null,
        externalLabName,
        labAccreditationNo,
        labCertificateNo,
        certFileName,
        calEval.isClinicallyBlocked ? 1 : 0,
        calEval.isClinicallyBlocked ? now.toISOString() : null
      );

      if (calEval.isClinicallyBlocked) {
        db.prepare(`UPDATE assets SET status = 'CLINICALLY_BLOCKED', updated_at = ? WHERE id = ?`).run(
          now.toISOString(),
          String(b.assetId)
        );
        createNotification({
          title: 'Calibration Failed — Clinical Lockout',
          message: `${asset.name} (${asset.serial_number}) failed ${String(b.protocolId || 'calibration')} (${postReading} vs [${toleranceMin}..${toleranceMax}] ${String(b.unit || '')}). Asset clinically blocked.`,
          severity: 'CRITICAL',
          channel: 'WHATSAPP',
          targetRole: 'BME_HEAD',
          entityType: 'calibration',
          entityId: id,
        });
      } else {
        db.prepare(`UPDATE calibrations SET is_clinically_blocked = 0, unblocked_at = ? WHERE asset_id = ? AND id != ?`).run(
          now.toISOString(),
          String(b.assetId),
          id
        );
        db.prepare(`UPDATE assets SET status = 'ACTIVE', updated_at = ? WHERE id = ? AND status = 'CLINICALLY_BLOCKED'`).run(
          now.toISOString(),
          String(b.assetId)
        );
      }

      const created = db
        .prepare(
          `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
           FROM calibrations c JOIN assets a ON a.id = c.asset_id LEFT JOIN departments d ON d.id = a.department_id WHERE c.id = ?`
        )
        .get(id) as Record<string, unknown>;
      res.status(201).json(mapCalibrationRow(created));
    }
  );

  api.post(
    '/calibrations/:id/upload-certificate',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN'),
    (req, res) => {
      const cal = db.prepare(`SELECT id FROM calibrations WHERE id = ?`).get(req.params.id);
      if (!cal) return res.status(404).json({ error: 'Calibration record not found' });

      const { fileName, contentBase64 } = req.body as { fileName?: string; contentBase64?: string };
      const safeId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
      const targetPath = path.resolve(CERT_DIR, `${safeId}.json`);
      if (!targetPath.startsWith(CERT_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid certificate path' });
      }

      const cleanName = (fileName || `${safeId}-certificate.pdf`).trim();
      fs.writeFileSync(
        targetPath,
        JSON.stringify({
          fileName: cleanName,
          uploadedAt: new Date().toISOString(),
          hasBinary: Boolean(contentBase64),
        })
      );

      const url = `/api/v1/calibrations/${safeId}/certificate-doc`;
      db.prepare(`UPDATE calibrations SET certificate_url = ?, certificate_file_name = ? WHERE id = ?`).run(
        url,
        cleanName,
        req.params.id
      );
      res.json({ ok: true, certificateUrl: url, fileName: cleanName });
    }
  );

  api.get('/calibrations/:id/certificate-doc', requireAuth, (req, res) => {
    const row = db
      .prepare(
        `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, a.make, a.model, d.name as department_name
         FROM calibrations c
         JOIN assets a ON a.id = c.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         WHERE c.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!row) return res.status(404).json({ error: 'Certificate not found' });
    res.json({
      calibration: mapCalibrationRow(row),
      make: row.make,
      model: row.model,
      hospital: 'SunMedX Flagship Medical Center',
      accreditationTrace: 'ISO/IEC 17025 · NABL Traceable Certificate',
    });
  });

  // Contracts & Vendors (Module 5)
  api.get('/vendors', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, name, contact_name as contactName, email, phone, address,
                performance_score as performanceScore, avg_response_time as avgResponseTime,
                first_time_fix_rate as firstTimeFixRate, sla_compliance_rate as slaComplianceRate,
                portal_access as portalAccess
         FROM vendors ORDER BY performance_score DESC`
      )
      .all();
    res.json(rows);
  });

  api.get('/contracts', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, v.name as vendor_name
         FROM contracts c JOIN vendors v ON v.id = c.vendor_id
         ORDER BY c.end_date ASC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json(
      rows.map((r) => {
        const mapped = mapContractRow(r);
        const evalCtr = evaluateContractStatus(mapped.endDate);
        return { ...mapped, status: evalCtr.status, daysRemaining: evalCtr.daysRemaining };
      })
    );
  });

  api.get('/contracts/:id', requireAuth, (req, res) => {
    const row = db
      .prepare(
        `SELECT c.*, v.name as vendor_name FROM contracts c JOIN vendors v ON v.id = c.vendor_id WHERE c.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: 'Contract not found' });

    const mapped = mapContractRow(row);
    const evalCtr = evaluateContractStatus(mapped.endDate);
    const coveredAssets = mapped.coveredAssetIds.length
      ? (db
          .prepare(
            `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id
             WHERE a.id IN (${mapped.coveredAssetIds.map(() => '?').join(',')})`
          )
          .all(...mapped.coveredAssetIds) as Array<Record<string, unknown>>).map(mapAssetRow)
      : [];

    res.json({
      contract: { ...mapped, status: evalCtr.status, daysRemaining: evalCtr.daysRemaining },
      coveredAssets,
    });
  });

  api.post(
    '/contracts',
    requireAuth,
    requireRole('BME_HEAD', 'SUPER_ADMIN'),
    (req, res) => {
      const b = req.body as Record<string, unknown>;
      if (!b.vendorId || !b.startDate || !b.endDate) {
        return res.status(400).json({ error: 'Vendor, start date, and end date are required.' });
      }
      const id = `ctr-${crypto.randomUUID().slice(0, 6)}`;
      const evalCtr = evaluateContractStatus(String(b.endDate));
      db.prepare(`
        INSERT INTO contracts (
          id, vendor_id, hospital_id, contract_type, start_date, end_date, response_time_hours,
          visit_frequency, covered_asset_ids, contract_value, payment_terms, status, visit_log
        ) VALUES (?, ?, 'hosp-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]')
      `).run(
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
        evalCtr.status
      );
      const created = db
        .prepare(`SELECT c.*, v.name as vendor_name FROM contracts c JOIN vendors v ON v.id = c.vendor_id WHERE c.id = ?`)
        .get(id) as Record<string, unknown>;
      res.status(201).json(mapContractRow(created));
    }
  );

  api.post(
    '/contracts/:id/visits',
    requireAuth,
    requireRole('BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN'),
    (req, res) => {
      const row = db.prepare(`SELECT visit_log FROM contracts WHERE id = ?`).get(req.params.id) as
        | { visit_log: string }
        | undefined;
      if (!row) return res.status(404).json({ error: 'Contract not found' });
      const b = req.body as { engineer?: string; notes?: string };
      if (!b.notes?.trim()) return res.status(400).json({ error: 'Visit notes are required.' });
      const logs = JSON.parse(row.visit_log || '[]') as Array<{ date: string; engineer: string; notes: string }>;
      logs.unshift({
        date: new Date().toISOString().slice(0, 10),
        engineer: b.engineer?.trim() || 'Vendor Service Engineer',
        notes: b.notes.trim(),
      });
      db.prepare(`UPDATE contracts SET visit_log = ? WHERE id = ?`).run(JSON.stringify(logs), req.params.id);
      res.json({ visitLog: logs });
    }
  );

  api.get('/vendor-portal/work-orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const isVendor = req.user?.role === 'VENDOR';
    const vendorId = isVendor ? req.user?.vendorId : (req.query.vendorId as string | undefined) || 'vend-01';

    if (isVendor && !vendorId) {
      return res.json({ workOrders: [], assets: [], vendor: null });
    }

    const vendor = db
      .prepare(
        `SELECT id, name, contact_name as contactName, email, phone, performance_score as performanceScore,
                avg_response_time as avgResponseTime, first_time_fix_rate as firstTimeFixRate, sla_compliance_rate as slaComplianceRate
         FROM vendors WHERE id = ?`
      )
      .get(vendorId!);

    const wos = db
      .prepare(
        `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality, d.name as department_name
         FROM work_orders wo
         JOIN assets a ON a.id = wo.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         WHERE wo.vendor_id = ?
         ORDER BY wo.reported_at DESC`
      )
      .all(vendorId!) as Array<Record<string, unknown>>;

    const contracts = db
      .prepare(`SELECT covered_asset_ids FROM contracts WHERE vendor_id = ?`)
      .all(vendorId!) as Array<{ covered_asset_ids: string }>;
    const coveredIds = new Set<string>();
    contracts.forEach((c) => {
      (JSON.parse(c.covered_asset_ids || '[]') as string[]).forEach((id) => coveredIds.add(id));
    });
    const assets = coveredIds.size
      ? (db
          .prepare(
            `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id
             WHERE a.id IN (${Array.from(coveredIds).map(() => '?').join(',')})`
          )
          .all(...Array.from(coveredIds)) as Array<Record<string, unknown>>).map(mapAssetRow)
      : [];

    res.json({ vendor, workOrders: wos.map(mapWorkOrderRow), assets });
  });

  // Compliance (Module 6)
  api.get('/compliance/score', requireAuth, (_req, res) => {
    const rows = db.prepare(`SELECT * FROM compliance_records ORDER BY standard, clause_id`).all() as Array<
      Record<string, unknown>
    >;
    const records = rows.map(mapComplianceRow);
    const summary = calculateComplianceReadiness(records);
    res.json({ summary, records });
  });

  api.put(
    '/compliance/clauses/:id',
    requireAuth,
    requireRole('BME_HEAD', 'SUPER_ADMIN'),
    (req, res) => {
      const { status } = req.body as { status?: string };
      if (!status || !['COMPLIANT', 'GAP', 'PENDING'].includes(status)) {
        return res.status(400).json({ error: 'Valid compliance status required.' });
      }
      db.prepare(`UPDATE compliance_records SET status = ?, last_checked_at = ? WHERE id = ?`).run(
        status,
        new Date().toISOString(),
        req.params.id
      );
      const updated = db.prepare(`SELECT * FROM compliance_records WHERE id = ?`).get(req.params.id) as Record<
        string,
        unknown
      >;
      res.json(mapComplianceRow(updated));
    }
  );

  api.get('/compliance/binder', requireAuth, (req, res) => {
    const requestedStandard = typeof req.query.standard === 'string' ? req.query.standard.toUpperCase() : 'NABH';
    const allRecords = (
      db.prepare(`SELECT * FROM compliance_records ORDER BY standard, clause_id`).all() as Array<Record<string, unknown>>
    ).map(mapComplianceRow);
    const summary = calculateComplianceReadiness(allRecords);
    const records =
      requestedStandard && requestedStandard !== 'ALL'
        ? allRecords.filter((r) => r.standard === requestedStandard)
        : allRecords;

    const closedWorkOrders = (
      db
        .prepare(
          `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
           FROM work_orders wo JOIN assets a ON a.id = wo.asset_id LEFT JOIN departments d ON d.id = a.department_id
           WHERE wo.status = 'CLOSED'
           ORDER BY wo.closed_at DESC`
        )
        .all() as Array<Record<string, unknown>>
    ).map(mapWorkOrderRow);

    const correctiveWorkOrders = (
      db
        .prepare(
          `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
           FROM work_orders wo JOIN assets a ON a.id = wo.asset_id LEFT JOIN departments d ON d.id = a.department_id
           WHERE wo.type = 'CORRECTIVE'
           ORDER BY wo.reported_at DESC`
        )
        .all() as Array<Record<string, unknown>>
    ).map(mapWorkOrderRow);

    const pmEvidence = (
      db
        .prepare(
          `SELECT pm.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
           FROM preventive_maintenance_schedules pm
           JOIN assets a ON a.id = pm.asset_id
           LEFT JOIN departments d ON d.id = a.department_id
           ORDER BY pm.next_due_at ASC`
        )
        .all() as Array<Record<string, unknown>>
    ).map(mapPmRow);

    const calibrations = (
      db
        .prepare(
          `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, a.status as asset_status, d.name as department_name
           FROM calibrations c JOIN assets a ON a.id = c.asset_id LEFT JOIN departments d ON d.id = a.department_id
           ORDER BY c.performed_at DESC`
        )
        .all() as Array<Record<string, unknown>>
    ).map(mapCalibrationRow);

    const capaRecords = db
      .prepare(
        `SELECT cr.*, wo.asset_id, wo.status as wo_status, a.name as asset_name, a.serial_number as asset_serial
         FROM capa_records cr
         JOIN work_orders wo ON wo.id = cr.work_order_id
         JOIN assets a ON a.id = wo.asset_id
         ORDER BY cr.updated_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const userRows = db
      .prepare(`SELECT id, name, email, role, department_id as departmentId FROM users WHERE active = 1 ORDER BY name`)
      .all() as Array<{ id: string; name: string; email: string; role: UserRole; departmentId: string | null }>;

    const allWos = db
      .prepare(`SELECT assigned_to, status, labor_hours FROM work_orders`)
      .all() as Array<{ assigned_to: string; status: string; labor_hours: number }>;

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

    res.json({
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
      capaRecords: capaRecords.map((c) => ({
        ...mapCapaRow(c),
        assetName: String(c.asset_name),
        assetSerial: String(c.asset_serial),
        woStatus: String(c.wo_status),
      })),
      technicians,
    });
  });

  // Global Quick Search for Console Command Bar
  api.get('/search', requireAuth, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    if (!q) {
      return res.json({ assets: [], workOrders: [], vendors: [] });
    }
    const like = `%${q}%`;
    const assets = db
      .prepare(
        `SELECT a.id, a.name, a.make, a.model, a.serial_number as serialNumber, a.status, a.criticality, d.name as departmentName
         FROM assets a LEFT JOIN departments d ON d.id = a.department_id
         WHERE lower(a.name) LIKE ? OR lower(a.serial_number) LIKE ? OR lower(a.make) LIKE ? OR lower(a.model) LIKE ? OR lower(a.id) LIKE ?
         LIMIT 6`
      )
      .all(like, like, like, like, like);
    const workOrders = db
      .prepare(
        `SELECT wo.id, wo.status, wo.priority, wo.type, wo.fault_description as faultDescription, a.name as assetName
         FROM work_orders wo JOIN assets a ON a.id = wo.asset_id
         WHERE lower(wo.id) LIKE ? OR lower(wo.fault_description) LIKE ? OR lower(a.name) LIKE ?
         LIMIT 6`
      )
      .all(like, like, like);
    const vendors = db
      .prepare(
        `SELECT id, name, contact_name as contactName, performance_score as performanceScore
         FROM vendors
         WHERE lower(name) LIKE ? OR lower(contact_name) LIKE ?
         LIMIT 4`
      )
      .all(like, like);
    res.json({ assets, workOrders, vendors });
  });

  // Dashboard & Analytics (Module 7)
  api.get('/dashboard/kpis', requireAuth, (_req, res) => {
    const hospital = db
      .prepare(`SELECT id, name, code, city FROM hospitals LIMIT 1`)
      .get() as { id: string; name: string; code: string; city: string } | undefined;

    const deptRows = db
      .prepare(`SELECT id, name, floor, head_name as headName FROM departments ORDER BY name`)
      .all() as Array<{ id: string; name: string; floor: string; headName: string }>;

    const assetRows = db
      .prepare(
        `SELECT a.*, d.name as department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id`
      )
      .all() as Array<Record<string, unknown>>;
    const assets = assetRows.map(mapAssetRow);

    const woRows = db
      .prepare(
        `SELECT wo.*, a.name as asset_name, a.serial_number as asset_serial, a.criticality as asset_criticality
         FROM work_orders wo JOIN assets a ON a.id = wo.asset_id`
      )
      .all() as Array<Record<string, unknown>>;
    const workOrders = woRows.map(mapWorkOrderRow);

    const pmRows = db.prepare(`SELECT * FROM preventive_maintenance_schedules`).all() as Array<Record<string, unknown>>;
    const completedOrOnTimePms = pmRows.filter((p) => p.status !== 'OVERDUE').length;
    const overduePmCount = pmRows.filter((p) => p.status === 'OVERDUE').length;
    const pmComplianceRate = pmRows.length > 0 ? Math.round((completedOrOnTimePms / pmRows.length) * 100) : 100;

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
        const ageYears = Number(
          ((nowMs - new Date(a.purchaseDate).getTime()) / (1000 * 60 * 60 * 24 * 365)).toFixed(1)
        );
        const utilizationPct = Math.round((ageYears / Math.max(1, a.expectedLifespanYears)) * 100);
        return { ...a, ageYears, utilizationPct };
      })
      .filter((a) => a.utilizationPct >= 75)
      .sort((a, b) => b.utilizationPct - a.utilizationPct);

    // Technician leaderboard from WOs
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

    const pmScheduleRows = db
      .prepare(
        `SELECT pm.*, a.name as asset_name, a.criticality as asset_criticality, d.name as department_name
         FROM preventive_maintenance_schedules pm
         JOIN assets a ON a.id = pm.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY pm.next_due_at ASC`
      )
      .all() as Array<Record<string, unknown>>;
    const weekCutoffMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    const pmDueThisWeek = pmScheduleRows
      .map(mapPmRow)
      .filter((pm) => pm.status !== 'COMPLETED' && new Date(pm.nextDueAt).getTime() <= weekCutoffMs)
      .map((pm) => ({
        ...pm,
        daysUntilDue: Math.ceil((new Date(pm.nextDueAt).getTime() - nowMs) / (1000 * 60 * 60 * 24)),
      }));

    const calRows = db
      .prepare(
        `SELECT c.*, a.name as asset_name, a.serial_number as asset_serial, d.name as department_name
         FROM calibrations c
         JOIN assets a ON a.id = c.asset_id
         LEFT JOIN departments d ON d.id = a.department_id
         ORDER BY c.next_due_at ASC`
      )
      .all() as Array<Record<string, unknown>>;
    const mappedCals = calRows.map(mapCalibrationRow);
    const fourteenDayCutoffMs = nowMs + 14 * 24 * 60 * 60 * 1000;
    const calibrationsExpiringSoon = mappedCals
      .filter((cal) => new Date(cal.nextDueAt).getTime() <= fourteenDayCutoffMs)
      .map((cal) => ({
        ...cal,
        daysUntilDue: Math.ceil((new Date(cal.nextDueAt).getTime() - nowMs) / (1000 * 60 * 60 * 24)),
      }));

    const complianceRecords = (
      db.prepare(`SELECT * FROM compliance_records`).all() as Array<Record<string, unknown>>
    ).map(mapComplianceRow);
    const complianceSummary = calculateComplianceReadiness(complianceRecords);

    // Department health summary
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

    // Criticality & asset status distribution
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

    // Fleet financial & contract summary
    const contractRows = (
      db.prepare(`SELECT * FROM contracts`).all() as Array<Record<string, unknown>>
    ).map(mapContractRow);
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
      activeContractsCount: contractRows.filter((c) => c.status === 'ACTIVE').length,
      expiringContractsCount: contractRows.filter((c) => c.status === 'EXPIRING').length,
      totalContractValue: contractRows.reduce((sum, c) => sum + c.contractValue, 0),
    };

    // Recent clinical activity stream
    const recentActivity = db
      .prepare(
        `SELECT act.id, act.work_order_id as workOrderId, act.action, act.from_status as fromStatus,
                act.to_status as toStatus, act.note, act.performed_by as performedBy, act.created_at as createdAt,
                wo.asset_id as assetId, a.name as assetName, wo.priority as priority
         FROM work_order_activity act
         JOIN work_orders wo ON wo.id = act.work_order_id
         JOIN assets a ON a.id = wo.asset_id
         ORDER BY act.created_at DESC
         LIMIT 8`
      )
      .all();

    // Vendor SLA summary
    const vendorSummary = db
      .prepare(
        `SELECT id, name, contact_name as contactName, performance_score as performanceScore,
                avg_response_time as avgResponseTime, first_time_fix_rate as firstTimeFixRate,
                sla_compliance_rate as slaComplianceRate
         FROM vendors ORDER BY performance_score DESC`
      )
      .all();

    const capaCountRow = db
      .prepare(`SELECT COUNT(*) as total, SUM(CASE WHEN action_status = 'VERIFIED' THEN 1 ELSE 0 END) as verified FROM capa_records`)
      .get() as { total: number; verified: number | null };

    res.json({
      hospital: hospital ?? { id: 'hosp-01', name: 'SunMedX Flagship Medical Center', code: 'SMX-MUM-01', city: 'Mumbai' },
      totalAssets: assets.length,
      clinicallyBlockedCount: statusBreakdown.CLINICALLY_BLOCKED,
      mtbfHours,
      mttrHours,
      pmComplianceRate,
      totalPmSchedules: pmRows.length,
      overduePmCount,
      totalCalibrations: mappedCals.length,
      failedCalibrationsCount: mappedCals.filter((c) => c.result === 'FAIL').length,
      openWorkOrdersCount: openWos.length,
      pendingCapaCount: openWos.filter((w) => w.status === 'PENDING_CAPA').length,
      closedWorkOrdersCount: workOrders.filter((w) => w.status === 'CLOSED').length,
      totalWorkOrdersCount: workOrders.length,
      capaStats: {
        totalCapaCount: capaCountRow.total ?? 0,
        verifiedCapaCount: capaCountRow.verified ?? 0,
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
    });
  });

  // Scheduled Reports
  api.get('/reports', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, name, module, frequency, recipients, format, last_run_at as lastRunAt, created_at as createdAt
         FROM scheduled_reports ORDER BY created_at DESC`
      )
      .all();
    res.json(rows);
  });

  api.post(
    '/reports',
    requireAuth,
    requireRole('BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'),
    (req, res) => {
      const b = req.body as { name?: string; module?: string; frequency?: string; recipients?: string; format?: string };
      if (!b.name?.trim() || !b.recipients?.trim()) {
        return res.status(400).json({ error: 'Report name and recipients are required.' });
      }
      const id = `rep-${crypto.randomUUID().slice(0, 6)}`;
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO scheduled_reports (id, name, module, frequency, recipients, format, last_run_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
      ).run(
        id,
        b.name.trim(),
        b.module || 'KPI_SUMMARY',
        b.frequency || 'WEEKLY',
        b.recipients.trim(),
        b.format || 'PDF',
        nowIso
      );
      res.status(201).json({
        id,
        name: b.name.trim(),
        module: b.module || 'KPI_SUMMARY',
        frequency: b.frequency || 'WEEKLY',
        recipients: b.recipients.trim(),
        format: b.format || 'PDF',
        lastRunAt: null,
        createdAt: nowIso,
      });
    }
  );

  // Notifications
  api.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const isSuper = req.user?.role === 'SUPER_ADMIN';
    const rows = (
      isSuper
        ? db
            .prepare(
              `SELECT id, title, message, severity, channel, target_role as targetRole,
                      entity_type as entityType, entity_id as entityId, read, created_at as createdAt
               FROM notifications
               ORDER BY created_at DESC LIMIT 30`
            )
            .all()
        : db
            .prepare(
              `SELECT id, title, message, severity, channel, target_role as targetRole,
                      entity_type as entityType, entity_id as entityId, read, created_at as createdAt
               FROM notifications
               WHERE target_role = 'ALL' OR target_role = ?
               ORDER BY created_at DESC LIMIT 30`
            )
            .all(req.user?.role || 'ALL')
    ) as Array<Record<string, unknown>>;
    res.json(rows.map((r) => ({ ...r, read: Boolean(r.read) })));
  });

  api.post('/notifications/:id/read', requireAuth, (req, res) => {
    db.prepare(`UPDATE notifications SET read = 1 WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  api.post('/notifications/read-all', requireAuth, (_req, res) => {
    db.prepare(`UPDATE notifications SET read = 1`).run();
    res.json({ ok: true });
  });

  // Active Staff Directory (accessible to authenticated users for CAPA Action Owner & Supervisor Approval dropdowns)
  api.get('/users/directory', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, email, name, role, department_id as departmentId
         FROM users WHERE active = 1 ORDER BY role, name`
      )
      .all() as Array<{ id: string; email: string; name: string; role: UserRole; departmentId: string | null }>;
    res.json(rows);
  });

  // Super Admin Users Management
  api.get('/users', requireAuth, requireRole('SUPER_ADMIN', 'BME_HEAD'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, email, name, role, department_id as departmentId, vendor_id as vendorId, active, created_at as createdAt
         FROM users ORDER BY role, name`
      )
      .all() as Array<Record<string, unknown>>;
    res.json(rows.map((r) => ({ ...r, active: Boolean(r.active) })));
  });

  api.post('/users', requireAuth, requireRole('SUPER_ADMIN'), (req, res) => {
    const b = req.body as { email?: string; name?: string; role?: UserRole; password?: string; vendorId?: string };
    if (!b.email?.includes('@') || !b.name?.trim() || !b.role || !b.password || b.password.length < 8) {
      return res.status(400).json({ error: 'Valid email, name, role, and password (8+ chars) are required.' });
    }
    const exists = db.prepare(`SELECT id FROM users WHERE lower(email) = lower(?)`).get(b.email.trim());
    if (exists) return res.status(409).json({ error: 'User with this email already exists.' });

    const id = `usr-${crypto.randomUUID().slice(0, 6)}`;
    const hash = hashPassword(b.password);
    db.prepare(
      `INSERT INTO users (id, email, name, role, password_hash, department_id, vendor_id, active, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?)`
    ).run(id, b.email.trim().toLowerCase(), b.name.trim(), b.role, hash, b.vendorId || null, new Date().toISOString());

    res.status(201).json({
      id,
      email: b.email.trim().toLowerCase(),
      name: b.name.trim(),
      role: b.role,
      vendorId: b.vendorId || null,
      active: true,
    });
  });

  api.post('/system/run-checks', requireAuth, requireRole('BME_HEAD', 'SUPER_ADMIN'), (_req, res) => {
    const summary = runBackgroundChecks();
    res.json(summary);
  });

  app.use('/api/v1', api);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const httpServer = http.createServer(app);

  // Vite middleware in dev, static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const hmrEnabled = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrEnabled ? { server: httpServer } : false,
        ws: hmrEnabled ? { server: httpServer } : false,
        watch: hmrEnabled ? {} : null,
      },
      appType: 'spa',
    });
    if (!hmrEnabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) return next();
          const code = transformed.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
          );
          res.setHeader('Content-Type', 'application/javascript');
          res.setHeader('Cache-Control', 'no-cache');
          return res.send(code);
        } catch (err) {
          return next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SunMedX CMMS server listening on http://localhost:${PORT}`);
  });
}

startServer();
