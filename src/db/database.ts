import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const DB_PATH = path.join(DATA_DIR, 'sunmedx.sqlite');

export const db = new DatabaseSync(DB_PATH);

export function hashPassword(password: string, saltHex?: string): string {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function initSchemaAndSeed() {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hospitals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      city TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      hospital_id TEXT NOT NULL REFERENCES hospitals(id),
      name TEXT NOT NULL,
      floor TEXT NOT NULL,
      head_name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      performance_score REAL NOT NULL DEFAULT 90,
      avg_response_time REAL NOT NULL DEFAULT 2.5,
      first_time_fix_rate REAL NOT NULL DEFAULT 88,
      sla_compliance_rate REAL NOT NULL DEFAULT 94,
      portal_access INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL DEFAULT '',
      department_id TEXT,
      vendor_id TEXT REFERENCES vendors(id),
      active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      hospital_id TEXT NOT NULL REFERENCES hospitals(id),
      department_id TEXT NOT NULL REFERENCES departments(id),
      name TEXT NOT NULL,
      make TEXT NOT NULL,
      model TEXT NOT NULL,
      serial_number TEXT NOT NULL UNIQUE,
      umdns_code TEXT NOT NULL,
      ecri_code TEXT NOT NULL,
      criticality TEXT NOT NULL,
      purchase_date TEXT NOT NULL,
      installation_date TEXT NOT NULL,
      warranty_expiry TEXT NOT NULL,
      expected_lifespan_years INTEGER NOT NULL,
      purchase_cost REAL NOT NULL,
      current_location TEXT NOT NULL,
      firmware_version TEXT NOT NULL,
      status TEXT NOT NULL,
      qr_code_url TEXT NOT NULL,
      rfid_tag TEXT,
      risk_score INTEGER NOT NULL DEFAULT 15,
      run_hours REAL NOT NULL DEFAULT 0,
      use_cycles INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS capa_records (
      id TEXT PRIMARY KEY,
      work_order_id TEXT NOT NULL UNIQUE,
      root_cause_why1 TEXT NOT NULL,
      root_cause_why2 TEXT,
      root_cause_why3 TEXT,
      root_cause_why4 TEXT,
      root_cause_why5 TEXT,
      corrective_action TEXT NOT NULL,
      action_owner TEXT NOT NULL,
      action_due_date TEXT NOT NULL,
      action_status TEXT NOT NULL,
      effectiveness_check_due TEXT NOT NULL,
      effectiveness_verified_at TEXT,
      effectiveness_result TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_orders (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id),
      hospital_id TEXT NOT NULL REFERENCES hospitals(id),
      type TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      reported_by TEXT NOT NULL,
      assigned_to TEXT NOT NULL,
      reported_at TEXT NOT NULL,
      acknowledged_at TEXT,
      closed_at TEXT,
      fault_description TEXT NOT NULL,
      findings TEXT,
      parts_used TEXT,
      labor_hours REAL NOT NULL DEFAULT 0,
      sla_deadline TEXT NOT NULL,
      escalation_level INTEGER NOT NULL DEFAULT 0,
      capa_required INTEGER NOT NULL DEFAULT 0,
      capa_id TEXT REFERENCES capa_records(id),
      vendor_id TEXT REFERENCES vendors(id),
      signed_off_by TEXT,
      signed_off_at TEXT,
      supervisor_approved_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_order_activity (
      id TEXT PRIMARY KEY,
      work_order_id TEXT NOT NULL REFERENCES work_orders(id),
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      note TEXT NOT NULL,
      performed_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_order_photos (
      id TEXT PRIMARY KEY,
      work_order_id TEXT NOT NULL REFERENCES work_orders(id),
      caption TEXT NOT NULL,
      image_url TEXT NOT NULL,
      uploaded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS preventive_maintenance_schedules (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id),
      trigger_type TEXT NOT NULL,
      logic_operator TEXT NOT NULL DEFAULT 'OR',
      interval_days INTEGER,
      interval_hours INTEGER,
      interval_cycles INTEGER,
      threshold_value REAL,
      threshold_operator TEXT,
      last_completed_at TEXT,
      next_due_at TEXT NOT NULL,
      standard_clause TEXT NOT NULL,
      checklist_template_id TEXT NOT NULL,
      assigned_to TEXT NOT NULL,
      status TEXT NOT NULL,
      overdue_block_days INTEGER NOT NULL DEFAULT 14,
      last_checklist_notes TEXT
    );

    CREATE TABLE IF NOT EXISTS pm_executions (
      id TEXT PRIMARY KEY,
      pm_schedule_id TEXT NOT NULL REFERENCES preventive_maintenance_schedules(id),
      asset_id TEXT NOT NULL REFERENCES assets(id),
      checklist_template_id TEXT NOT NULL,
      performed_by TEXT NOT NULL,
      performed_at TEXT NOT NULL,
      checklist_passed INTEGER NOT NULL DEFAULT 1,
      step_results TEXT NOT NULL DEFAULT '[]',
      notes TEXT,
      signature_data_url TEXT,
      certificate_url TEXT,
      certificate_file_name TEXT,
      next_due_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calibrations (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id),
      protocol_id TEXT NOT NULL,
      performed_by TEXT NOT NULL,
      performed_at TEXT NOT NULL,
      next_due_at TEXT NOT NULL,
      pre_reading REAL NOT NULL,
      post_reading REAL NOT NULL,
      tolerance_min REAL NOT NULL,
      tolerance_max REAL NOT NULL,
      unit TEXT NOT NULL,
      result TEXT NOT NULL,
      reference_standard TEXT NOT NULL,
      certificate_url TEXT,
      external_lab_id TEXT,
      external_lab_name TEXT,
      lab_accreditation_no TEXT,
      lab_certificate_no TEXT,
      certificate_file_name TEXT,
      is_clinically_blocked INTEGER NOT NULL DEFAULT 0,
      blocked_at TEXT,
      unblocked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS contracts (
      id TEXT PRIMARY KEY,
      vendor_id TEXT NOT NULL REFERENCES vendors(id),
      hospital_id TEXT NOT NULL REFERENCES hospitals(id),
      contract_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      response_time_hours INTEGER NOT NULL,
      visit_frequency TEXT NOT NULL,
      covered_asset_ids TEXT NOT NULL,
      contract_value REAL NOT NULL,
      payment_terms TEXT NOT NULL,
      status TEXT NOT NULL,
      renewal_reminder_sent_at TEXT,
      visit_log TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS compliance_records (
      id TEXT PRIMARY KEY,
      hospital_id TEXT NOT NULL REFERENCES hospitals(id),
      standard TEXT NOT NULL,
      clause_id TEXT NOT NULL,
      clause_name TEXT NOT NULL,
      required_evidence TEXT NOT NULL DEFAULT '',
      evidence_linked TEXT NOT NULL DEFAULT '',
      gap_summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      evidence_work_order_ids TEXT NOT NULL DEFAULT '[]',
      evidence_calibration_ids TEXT NOT NULL DEFAULT '[]',
      last_checked_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL,
      channel TEXT NOT NULL,
      target_role TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduled_reports (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      module TEXT NOT NULL,
      frequency TEXT NOT NULL,
      recipients TEXT NOT NULL,
      format TEXT NOT NULL,
      last_run_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS demo_requests (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      work_email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      organization TEXT NOT NULL,
      role TEXT NOT NULL,
      fleet_size TEXT NOT NULL,
      preferred_contact TEXT NOT NULL,
      selected_options TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      source_path TEXT NOT NULL DEFAULT '/',
      status TEXT NOT NULL DEFAULT 'NEW',
      assigned_to TEXT NOT NULL DEFAULT '',
      email_status TEXT NOT NULL DEFAULT 'PENDING',
      email_error TEXT NOT NULL DEFAULT '',
      converted_client_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS demo_request_notes (
      id TEXT PRIMARY KEY,
      demo_request_id TEXT NOT NULL REFERENCES demo_requests(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      note_type TEXT NOT NULL DEFAULT 'NOTE',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      monthly_price_inr INTEGER NOT NULL,
      monthly_price_usd INTEGER NOT NULL,
      max_assets INTEGER NOT NULL,
      max_users INTEGER NOT NULL,
      white_label_enabled INTEGER NOT NULL DEFAULT 0,
      features TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS saas_clients (
      id TEXT PRIMARY KEY,
      hospital_id TEXT NOT NULL REFERENCES hospitals(id),
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      custom_domain TEXT NOT NULL DEFAULT '',
      brand_name TEXT NOT NULL,
      brand_subtitle TEXT NOT NULL DEFAULT 'Biomedical Engineering CMMS',
      logo_url TEXT NOT NULL DEFAULT '',
      primary_color TEXT NOT NULL DEFAULT '#211D70',
      accent_color TEXT NOT NULL DEFAULT '#D9232E',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
      max_assets INTEGER NOT NULL DEFAULT 500,
      max_users INTEGER NOT NULL DEFAULT 25,
      enabled_modules TEXT NOT NULL DEFAULT '[]',
      allowed_roles TEXT NOT NULL DEFAULT '[]',
      converted_from_lead_id TEXT NOT NULL DEFAULT '',
      billing_email TEXT NOT NULL DEFAULT '',
      renewal_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_gateway_config (
      id TEXT PRIMARY KEY,
      active_provider TEXT NOT NULL DEFAULT 'BOTH',
      mode TEXT NOT NULL DEFAULT 'TEST',
      default_currency TEXT NOT NULL DEFAULT 'INR',
      razorpay_enabled INTEGER NOT NULL DEFAULT 1,
      stripe_enabled INTEGER NOT NULL DEFAULT 1,
      razorpay_upi_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saas_invoices (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL REFERENCES saas_clients(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
      gateway TEXT NOT NULL,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      gateway_order_id TEXT NOT NULL DEFAULT '',
      checkout_url TEXT NOT NULL DEFAULT '',
      paid_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS call_logs (
      id TEXT PRIMARY KEY,
      received_at TEXT NOT NULL,
      logged_by TEXT NOT NULL,
      caller_name TEXT NOT NULL,
      caller_department TEXT NOT NULL,
      caller_phone TEXT,
      channel TEXT NOT NULL,
      asset_id TEXT REFERENCES assets(id),
      asset_free_text TEXT,
      complaint_category TEXT NOT NULL,
      complaint_description TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      acknowledged_at TEXT,
      acknowledged_by TEXT,
      linked_work_order_id TEXT REFERENCES work_orders(id),
      resolution_note TEXT,
      closed_at TEXT,
      escalation_level INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS call_log_activity (
      id TEXT PRIMARY KEY,
      call_log_id TEXT NOT NULL REFERENCES call_logs(id),
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      note TEXT NOT NULL,
      performed_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_call_logs_status ON call_logs(status);
    CREATE INDEX IF NOT EXISTS idx_call_logs_asset_id ON call_logs(asset_id);
    CREATE INDEX IF NOT EXISTS idx_call_logs_received_at ON call_logs(received_at DESC);
    CREATE INDEX IF NOT EXISTS idx_call_log_activity_call_id ON call_log_activity(call_log_id);

    DROP TABLE IF EXISTS campaign_leads;
  `);

  const woCols = db.prepare(`PRAGMA table_info(work_orders)`).all() as Array<{ name: string }>;
  if (!woCols.some((c) => c.name === 'signed_off_by')) {
    db.exec(`ALTER TABLE work_orders ADD COLUMN signed_off_by TEXT`);
  }
  if (!woCols.some((c) => c.name === 'signed_off_at')) {
    db.exec(`ALTER TABLE work_orders ADD COLUMN signed_off_at TEXT`);
  }
  if (!woCols.some((c) => c.name === 'supervisor_approved_by')) {
    db.exec(`ALTER TABLE work_orders ADD COLUMN supervisor_approved_by TEXT`);
  }

  const calCols = db.prepare(`PRAGMA table_info(calibrations)`).all() as Array<{ name: string }>;
  if (!calCols.some((c) => c.name === 'external_lab_name')) {
    db.exec(`ALTER TABLE calibrations ADD COLUMN external_lab_name TEXT`);
  }
  if (!calCols.some((c) => c.name === 'lab_accreditation_no')) {
    db.exec(`ALTER TABLE calibrations ADD COLUMN lab_accreditation_no TEXT`);
  }
  if (!calCols.some((c) => c.name === 'lab_certificate_no')) {
    db.exec(`ALTER TABLE calibrations ADD COLUMN lab_certificate_no TEXT`);
  }
  if (!calCols.some((c) => c.name === 'certificate_file_name')) {
    db.exec(`ALTER TABLE calibrations ADD COLUMN certificate_file_name TEXT`);
  }

  const compCols = db.prepare(`PRAGMA table_info(compliance_records)`).all() as Array<{ name: string }>;
  if (!compCols.some((c) => c.name === 'required_evidence')) {
    db.exec(`ALTER TABLE compliance_records ADD COLUMN required_evidence TEXT NOT NULL DEFAULT ''`);
  }
  if (!compCols.some((c) => c.name === 'evidence_linked')) {
    db.exec(`ALTER TABLE compliance_records ADD COLUMN evidence_linked TEXT NOT NULL DEFAULT ''`);
  }
  if (!compCols.some((c) => c.name === 'gap_summary')) {
    db.exec(`ALTER TABLE compliance_records ADD COLUMN gap_summary TEXT NOT NULL DEFAULT ''`);
  }

  const pmExecCols = db.prepare(`PRAGMA table_info(pm_executions)`).all() as Array<{ name: string }>;
  if (!pmExecCols.some((c) => c.name === 'certificate_url')) {
    db.exec(`ALTER TABLE pm_executions ADD COLUMN certificate_url TEXT`);
  }
  if (!pmExecCols.some((c) => c.name === 'certificate_file_name')) {
    db.exec(`ALTER TABLE pm_executions ADD COLUMN certificate_file_name TEXT`);
  }

  const demoCols = db.prepare(`PRAGMA table_info(demo_requests)`).all() as Array<{ name: string }>;
  if (!demoCols.some((c) => c.name === 'status')) {
    db.exec(`ALTER TABLE demo_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'NEW'`);
  }
  if (!demoCols.some((c) => c.name === 'assigned_to')) {
    db.exec(`ALTER TABLE demo_requests ADD COLUMN assigned_to TEXT NOT NULL DEFAULT ''`);
  }
  if (!demoCols.some((c) => c.name === 'email_status')) {
    db.exec(`ALTER TABLE demo_requests ADD COLUMN email_status TEXT NOT NULL DEFAULT 'PENDING'`);
  }
  if (!demoCols.some((c) => c.name === 'email_error')) {
    db.exec(`ALTER TABLE demo_requests ADD COLUMN email_error TEXT NOT NULL DEFAULT ''`);
  }
  if (!demoCols.some((c) => c.name === 'updated_at')) {
    db.exec(`ALTER TABLE demo_requests ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''`);
  }
  if (!demoCols.some((c) => c.name === 'converted_client_id')) {
    db.exec(`ALTER TABLE demo_requests ADD COLUMN converted_client_id TEXT NOT NULL DEFAULT ''`);
  }
  if (!demoCols.some((c) => c.name === 'demo_account_email')) {
    db.exec(`ALTER TABLE demo_requests ADD COLUMN demo_account_email TEXT NOT NULL DEFAULT ''`);
  }

  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'is_demo')) {
    db.exec(`ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0`);
  }

  const ensureSaasSeedData = () => {
    const nowIso = new Date().toISOString();
    const existingPlans = db.prepare(`SELECT COUNT(*) as cnt FROM subscription_plans`).get() as { cnt: number };
    if (existingPlans.cnt === 0) {
      const insertPlan = db.prepare(
        `INSERT INTO subscription_plans (id, code, name, monthly_price_inr, monthly_price_usd, max_assets, max_users, white_label_enabled, features, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      );
      const plans: Array<[string, string, string, number, number, number, number, number, string]> = [
        [
          'plan-starter',
          'STARTER_CLINIC',
          'Starter Clinic',
          12500,
          149,
          150,
          10,
          0,
          JSON.stringify(['UMDNS Asset Registry', 'Work Orders & QR Tags', 'Calendar PM Schedules']),
        ],
        [
          'plan-pro',
          'HOSPITAL_PRO',
          'Tertiary Hospital Pro',
          39000,
          449,
          750,
          40,
          1,
          JSON.stringify(['NABL Calibration Lockout', '5-Why CAPA Gates', 'NABH / JCI Audit Binder', 'Custom Logo & Colors']),
        ],
        [
          'plan-enterprise',
          'ENTERPRISE_NETWORK',
          'Multi-Hospital Enterprise',
          85000,
          999,
          3500,
          150,
          1,
          JSON.stringify(['All Compliance Standards', 'Vendor AMC/CMC SLA Portal', 'OpenAPI & HL7 Sync', 'Custom Domain White-Label']),
        ],
        [
          'plan-whitelabel',
          'WHITE_LABEL_OEM',
          'White-Label Partner',
          145000,
          1799,
          10000,
          500,
          1,
          JSON.stringify(['Full White-Label Domain', 'Unlimited Role Policies', 'Dedicated Gateway Billing', 'Priority Engineering SLA']),
        ],
      ];
      for (const p of plans) insertPlan.run(...p);
    }

    const existingGateway = db.prepare(`SELECT id FROM payment_gateway_config WHERE id = 'default'`).get();
    if (!existingGateway) {
      db.prepare(
        `INSERT INTO payment_gateway_config (id, active_provider, mode, default_currency, razorpay_enabled, stripe_enabled, razorpay_upi_enabled, updated_at)
         VALUES ('default', 'BOTH', 'TEST', 'INR', 1, 1, 1, ?)`
      ).run(nowIso);
    }

    const existingHospitalForSaas = db.prepare('SELECT id, name FROM hospitals LIMIT 1').get() as
      | { id: string; name: string }
      | undefined;
    const existingClientCount = db.prepare(`SELECT COUNT(*) as cnt FROM saas_clients`).get() as { cnt: number };
    if (existingHospitalForSaas && existingClientCount.cnt === 0) {
      const renewalIso = new Date(Date.now() + 300 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO saas_clients (
          id, hospital_id, name, slug, custom_domain, brand_name, brand_subtitle, logo_url,
          primary_color, accent_color, status, plan_id, max_assets, max_users,
          enabled_modules, allowed_roles, converted_from_lead_id, billing_email, renewal_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', '#211D70', '#D9232E', 'ACTIVE', 'plan-enterprise', 3500, 150, ?, ?, '', 'bme.head@sunmedx.org', ?, ?, ?)`
      ).run(
        'client-flagship',
        existingHospitalForSaas.id,
        existingHospitalForSaas.name,
        'flagship-mumbai',
        'cmms.sunmedx-flagship.org',
        'SunMedX Flagship',
        'Biomedical Engineering CMMS',
        JSON.stringify(['ASSETS', 'WORK_ORDERS', 'PM', 'CALIBRATION', 'CONTRACTS', 'COMPLIANCE', 'API_DOCS']),
        JSON.stringify(['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'VENDOR', 'CALIBRATION_LAB']),
        renewalIso,
        nowIso,
        nowIso
      );

      db.prepare(
        `INSERT INTO saas_invoices (id, client_id, plan_id, gateway, amount, currency, status, gateway_order_id, checkout_url, paid_at, created_at)
         VALUES ('inv-1001', 'client-flagship', 'plan-enterprise', 'RAZORPAY', 85000, 'INR', 'PAID', 'order_rzp_flagship01', '', ?, ?)`
      ).run(nowIso, nowIso);
    }
  };

  const ensureCallLogSeedData = () => {
    const existingCalls = db.prepare(`SELECT COUNT(*) as cnt FROM call_logs`).get() as { cnt: number };
    if (existingCalls.cnt > 0) return;

    const liveNow = Date.now();
    const relMinutes = (mins: number) => new Date(liveNow + mins * 60_000).toISOString();
    const relHours = (hrs: number) => new Date(liveNow + hrs * 3_600_000).toISOString();
    const relDays = (days: number) => new Date(liveNow + days * 86_400_000).toISOString();

    const insertCall = db.prepare(`
      INSERT OR IGNORE INTO call_logs (
        id, received_at, logged_by, caller_name, caller_department, caller_phone,
        channel, asset_id, asset_free_text, complaint_category, complaint_description,
        priority, status, acknowledged_at, acknowledged_by, linked_work_order_id,
        resolution_note, closed_at, escalation_level, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seededCalls: Array<Array<string | number | null>> = [
      [
        'CL-0001',
        relMinutes(-330),
        'Rajesh Patel (Sr. BME Tech)',
        'Dr. Kavita Rao',
        'ICU',
        '+91 98201 44102',
        'Phone',
        'ast-002',
        null,
        'Safety Concern',
        'O2 proportional valve pressure drift alarm during pre-use ventilation check; patient shifted to backup unit.',
        'Critical',
        'New',
        null,
        null,
        null,
        null,
        null,
        1,
        relMinutes(-330),
        relMinutes(-330),
      ],
      [
        'CL-0002',
        relMinutes(-42),
        'Ananya Sharma (BME Head)',
        'Nurse Rekha Menon',
        'ICU',
        '+91 98204 77810',
        'WhatsApp',
        'ast-004',
        null,
        'Alarm/Error',
        'Crash cart biphasic defibrillator reports slow capacitor charge warning (>8s) on morning 30J test.',
        'Critical',
        'New',
        null,
        null,
        null,
        null,
        null,
        0,
        relMinutes(-42),
        relMinutes(-42),
      ],
      [
        'CL-0003',
        relDays(-9),
        'Rajesh Patel (Sr. BME Tech)',
        'Dr. Kavita Rao',
        'ICU',
        '+91 98201 44102',
        'Phone',
        'ast-001',
        null,
        'Breakdown',
        'High expiratory resistance alert triggered during weaning trial at ICU Bed 01.',
        'Critical',
        'Converted to WO',
        new Date(new Date(relDays(-9)).getTime() + 12 * 60_000).toISOString(),
        'Rajesh Patel (Sr. BME Tech)',
        'wo-009',
        'Converted to corrective WO-009; expiratory diaphragm replaced and verified.',
        null,
        0,
        relDays(-9),
        relDays(-8),
      ],
      [
        'CL-0004',
        relMinutes(-110),
        'Ananya Sharma (BME Head)',
        'Sr. Nurse Priya Nair',
        'ICU',
        '+91 98205 12990',
        'QR Scan',
        'ast-001',
        null,
        'Alarm/Error',
        'Intermittent proximal flow sensor occlusion alert during nebulization cycle.',
        'High',
        'Acknowledged',
        relMinutes(-92),
        'Rajesh Patel (Sr. BME Tech)',
        null,
        null,
        null,
        0,
        relMinutes(-110),
        relMinutes(-92),
      ],
      [
        'CL-0005',
        relDays(-24),
        'Rajesh Patel (Sr. BME Tech)',
        'Dr. Sameer Kulkarni',
        'ICU',
        '+91 98208 33140',
        'Walk-in',
        'ast-001',
        null,
        'Performance Issue',
        'Inspiratory tidal volume reading fluctuating +/- 8% compared to clinical monitor spirometry.',
        'High',
        'Closed',
        new Date(new Date(relDays(-24)).getTime() + 18 * 60_000).toISOString(),
        'Rajesh Patel (Sr. BME Tech)',
        null,
        'Flow sensor water trap drained and zero-calibrated at bedside; verified 500mL within +/-2%.',
        new Date(new Date(relDays(-24)).getTime() + 55 * 60_000).toISOString(),
        0,
        relDays(-24),
        new Date(new Date(relDays(-24)).getTime() + 55 * 60_000).toISOString(),
      ],
      [
        'CL-0006',
        relMinutes(-380),
        'Ananya Sharma (BME Head)',
        'Dr. Meera Iyer',
        'OT',
        '+91 98203 90011',
        'Email',
        'ast-015',
        null,
        'Safety Concern',
        'Pre-OT leak check detected 65 mL/min fresh-gas circuit leak in Modular OT-1 before morning list.',
        'High',
        'Converted to WO',
        relMinutes(-365),
        'Ananya Sharma (BME Head)',
        'wo-006',
        'Escalated to inspection WO-006 with Dräger AMC engineer.',
        null,
        0,
        relMinutes(-380),
        relMinutes(-360),
      ],
      [
        'CL-0007',
        relHours(-10),
        'Rajesh Patel (Sr. BME Tech)',
        'Dr. Arjun Deshmukh',
        'Radiology',
        '+91 98207 51204',
        'Phone',
        'ast-011',
        null,
        'Performance Issue',
        'Phased-array cardiac probe showing 20-degree sector dropout during cardiology echo clinic.',
        'High',
        'Converted to WO',
        relMinutes(-585),
        'Rajesh Patel (Sr. BME Tech)',
        'wo-004',
        'Converted to WO-004 for transducer strain-relief repair with GE Precision Care.',
        null,
        0,
        relHours(-10),
        relHours(-8),
      ],
      [
        'CL-0008',
        relHours(-26),
        'Rajesh Patel (Sr. BME Tech)',
        'ER Lab Lead Vikas Joshi',
        'ER',
        '+91 98206 44321',
        'Walk-in',
        'ast-014',
        null,
        'Consumable/Accessory',
        'ER blood gas analyzer paper thermal printer jammed during shift change; requested thermal roll & cleaning.',
        'Medium',
        'Resolved at Call',
        relMinutes(-1550),
        'Rajesh Patel (Sr. BME Tech)',
        null,
        'Cleared paper feed roller debris and loaded fresh thermal roll; test slip verified.',
        relMinutes(-1535),
        0,
        relHours(-26),
        relMinutes(-1535),
      ],
      [
        'CL-0009',
        relMinutes(-210),
        'Ananya Sharma (BME Head)',
        'Nurse Sunita Verma',
        'NICU',
        '+91 98209 61882',
        'WhatsApp',
        'ast-007',
        null,
        'Request for Service',
        'Skin temperature probe adhesive sensor replacement requested for Giraffe Omnibed at Step-Down 2.',
        'Low',
        'Resolved at Call',
        relMinutes(-198),
        'Rajesh Patel (Sr. BME Tech)',
        null,
        'Supplied sealed OEM reusable skin probe and verified 36.5°C reference reading with NICU charge nurse.',
        relMinutes(-180),
        0,
        relMinutes(-210),
        relMinutes(-180),
      ],
      [
        'CL-0010',
        relDays(-3),
        'Ananya Sharma (BME Head)',
        'Tech Imran Khan',
        'Radiology',
        '+91 98202 11904',
        'Email',
        'ast-008',
        null,
        'Performance Issue',
        'CT gantry table longitudinal laser alignment drift of ~1.5mm noted during phantom QA check.',
        'Medium',
        'Acknowledged',
        new Date(new Date(relDays(-3)).getTime() + 28 * 60_000).toISOString(),
        'Ananya Sharma (BME Head)',
        null,
        null,
        null,
        0,
        relDays(-3),
        new Date(new Date(relDays(-3)).getTime() + 28 * 60_000).toISOString(),
      ],
      [
        'CL-0011',
        relDays(-14),
        'Rajesh Patel (Sr. BME Tech)',
        'OT Scrub Lead Asha Rao',
        'OT',
        '+91 98203 74220',
        'QR Scan',
        'ast-016',
        null,
        'Alarm/Error',
        'Return electrode REM impedance alert triggered when using disposable dispersive pad in Modular OT-2.',
        'Medium',
        'Closed',
        new Date(new Date(relDays(-14)).getTime() + 15 * 60_000).toISOString(),
        'Rajesh Patel (Sr. BME Tech)',
        null,
        'Inspected patient return cable pin continuity and replaced faulty disposable pad lot; unit passed self-test.',
        new Date(new Date(relDays(-14)).getTime() + 45 * 60_000).toISOString(),
        0,
        relDays(-14),
        new Date(new Date(relDays(-14)).getTime() + 45 * 60_000).toISOString(),
      ],
      [
        'CL-0012',
        relDays(-45),
        'Rajesh Patel (Sr. BME Tech)',
        'Dr. Kavita Rao',
        'ICU',
        '+91 98201 44102',
        'WhatsApp',
        'ast-001',
        null,
        'Alarm/Error',
        'Repeated O2 sensor calibration prompt after overnight humidifier run at ICU Bed 01.',
        'High',
        'Closed',
        new Date(new Date(relDays(-45)).getTime() + 20 * 60_000).toISOString(),
        'Rajesh Patel (Sr. BME Tech)',
        null,
        'Performed 21%/100% O2 cell calibration and checked paramagnetic sensor zero offset.',
        new Date(new Date(relDays(-45)).getTime() + 65 * 60_000).toISOString(),
        0,
        relDays(-45),
        new Date(new Date(relDays(-45)).getTime() + 65 * 60_000).toISOString(),
      ],
    ];
    for (const c of seededCalls) insertCall.run(...c);

    const insertAct = db.prepare(`
      INSERT OR IGNORE INTO call_log_activity (
        id, call_log_id, action, from_status, to_status, note, performed_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const seededActs: Array<Array<string | null>> = [
      ['clact-001', 'CL-0001', 'LOGGED', null, 'New', 'Critical breakdown call logged via Phone from ICU (Dr. Kavita Rao).', 'Rajesh Patel (Sr. BME Tech)', relMinutes(-330)],
      ['clact-002', 'CL-0002', 'LOGGED', null, 'New', 'Critical alarm report logged via WhatsApp from ICU (Nurse Rekha Menon).', 'Ananya Sharma (BME Head)', relMinutes(-42)],
      ['clact-003', 'CL-0003', 'LOGGED', null, 'New', 'Ventilator high expiratory resistance call logged.', 'Rajesh Patel (Sr. BME Tech)', relDays(-9)],
      ['clact-004', 'CL-0003', 'ACKNOWLEDGED', 'New', 'Acknowledged', 'Dispatched to ICU Bed 01 within 12 minutes.', 'Rajesh Patel (Sr. BME Tech)', new Date(new Date(relDays(-9)).getTime() + 12 * 60_000).toISOString()],
      ['clact-005', 'CL-0003', 'CONVERTED_TO_WO', 'Acknowledged', 'Converted to WO', 'Converted into Work Order WO-009 (CAPA required for Life Support).', 'Rajesh Patel (Sr. BME Tech)', new Date(new Date(relDays(-9)).getTime() + 15 * 60_000).toISOString()],
      ['clact-006', 'CL-0004', 'LOGGED', null, 'New', 'QR Scan call logged for ICU Mechanical Ventilator #1.', 'Ananya Sharma (BME Head)', relMinutes(-110)],
      ['clact-007', 'CL-0004', 'ACKNOWLEDGED', 'New', 'Acknowledged', 'Assigned bedside flow-sensor check; technician en route.', 'Rajesh Patel (Sr. BME Tech)', relMinutes(-92)],
      ['clact-008', 'CL-0005', 'LOGGED', null, 'New', 'Walk-in complaint logged for ICU Mechanical Ventilator #1.', 'Rajesh Patel (Sr. BME Tech)', relDays(-24)],
      ['clact-009', 'CL-0005', 'CLOSED', 'Acknowledged', 'Closed', 'Flow sensor water trap drained and zero-calibrated; closed.', 'Rajesh Patel (Sr. BME Tech)', new Date(new Date(relDays(-24)).getTime() + 55 * 60_000).toISOString()],
      ['clact-010', 'CL-0006', 'CONVERTED_TO_WO', 'Acknowledged', 'Converted to WO', 'Converted to inspection Work Order WO-006.', 'Ananya Sharma (BME Head)', relMinutes(-360)],
      ['clact-011', 'CL-0007', 'CONVERTED_TO_WO', 'Acknowledged', 'Converted to WO', 'Converted to corrective Work Order WO-004.', 'Rajesh Patel (Sr. BME Tech)', relMinutes(-580)],
      ['clact-012', 'CL-0008', 'RESOLVED_AT_CALL', 'Acknowledged', 'Resolved at Call', 'Thermal paper jam cleared at ER Stat Lab without WO.', 'Rajesh Patel (Sr. BME Tech)', relMinutes(-1535)],
      ['clact-013', 'CL-0009', 'RESOLVED_AT_CALL', 'Acknowledged', 'Resolved at Call', 'Replacement skin temperature probe delivered and verified.', 'Rajesh Patel (Sr. BME Tech)', relMinutes(-180)],
    ];
    for (const a of seededActs) insertAct.run(...a);
  };

  const existingHospital = db.prepare('SELECT id FROM hospitals LIMIT 1').get();
  if (existingHospital) {
    ensureSaasSeedData();
    ensureCallLogSeedData();
    return;
  }

  const now = new Date('2026-12-02T10:00:00.000Z');
  const isoOffsetDays = (days: number) =>
    new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  const isoOffsetHours = (hours: number) =>
    new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();

  // 1 Hospital
  db.prepare(`INSERT INTO hospitals (id, name, code, city) VALUES (?, ?, ?, ?)`).run(
    'hosp-01',
    'SunMedX Flagship Medical Center',
    'SMX-MUM-01',
    'Mumbai'
  );

  // 3 Departments
  const depts = [
    ['dept-icu', 'hosp-01', 'ICU & Critical Care', 'Floor 4, East Wing', 'Dr. Kavita Rao'],
    ['dept-img', 'hosp-01', 'Diagnostic Imaging', 'Floor 1, West Wing', 'Dr. Arjun Deshmukh'],
    ['dept-ot', 'hosp-01', 'Operating Theatre Complex', 'Floor 3, Central Block', 'Dr. Meera Iyer'],
  ];
  const insertDept = db.prepare(
    `INSERT INTO departments (id, hospital_id, name, floor, head_name) VALUES (?, ?, ?, ?, ?)`
  );
  for (const d of depts) insertDept.run(...d);

  // 2 Vendors
  const vendors = [
    [
      'vend-01',
      'Dräger MedTech India Services',
      'Rohan Kulkarni',
      'service@draeger-amc.com',
      '+91 22 4092 1800',
      'Andheri East, Mumbai 400093',
      94.2,
      1.8,
      91.5,
      96.0,
      1,
    ],
    [
      'vend-02',
      'GE Healthcare Precision Care',
      'Sneha Nair',
      'support@ge-precision.in',
      '+91 22 6120 4400',
      'BKC Tower B, Mumbai 400051',
      87.6,
      3.4,
      84.0,
      89.5,
      1,
    ],
  ];
  const insertVendor = db.prepare(
    `INSERT INTO vendors (id, name, contact_name, email, phone, address, performance_score, avg_response_time, first_time_fix_rate, sla_compliance_rate, portal_access) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const v of vendors) insertVendor.run(...v);

  // 6 Role Users (password_hash left empty until workspace claim/bootstrap or admin creation)
  const users = [
    ['usr-super', 'admin@sunmedx.org', 'Workspace Super Admin', 'SUPER_ADMIN', null, null],
    ['usr-head', 'bme.head@sunmedx.org', 'Ananya Sharma (BME Head)', 'BME_HEAD', null, null],
    ['usr-tech', 'tech@sunmedx.org', 'Rajesh Patel (Sr. BME Tech)', 'BME_TECHNICIAN', 'dept-icu', null],
    ['usr-admin', 'admin.exec@sunmedx.org', 'Dr. Suresh Menon (Medical Dir.)', 'HOSPITAL_ADMIN', null, null],
    ['usr-vendor', 'service@draeger-amc.com', 'Rohan Kulkarni (Dräger AMC)', 'VENDOR', null, 'vend-01'],
    ['usr-lab', 'lab@nabl-cal.org', 'Priya Iyer (NABL Calibration Lab)', 'CALIBRATION_LAB', null, null],
  ];
  const insertUser = db.prepare(
    `INSERT INTO users (id, email, name, role, password_hash, department_id, vendor_id, active, created_at) VALUES (?, ?, ?, ?, '', ?, ?, 1, ?)`
  );
  for (const u of users) insertUser.run(...u, now.toISOString());

  // 20 Sample Assets across all criticality classes
  const assetsData: Array<[
    string, string, string, string, string, string, string, string,
    'LIFE_SUPPORT' | 'DIAGNOSTIC' | 'THERAPEUTIC',
    string, string, string, number, number, string, string, string, number, number, number
  ]> = [
    ['ast-001', 'dept-icu', 'ICU Mechanical Ventilator #1', 'Dräger', 'Evita V800', 'SN-EV8-4401', '14-361', 'ECRI-14361', 'LIFE_SUPPORT', '2022-03-15', '2022-04-01', '2025-04-01', 10, 2850000, 'ICU Bed 01', 'v2.4.1', 'ACTIVE', 44, 6820, 412],
    ['ast-002', 'dept-icu', 'ICU Mechanical Ventilator #2', 'Dräger', 'Evita V800', 'SN-EV8-4402', '14-361', 'ECRI-14361', 'LIFE_SUPPORT', '2017-01-10', '2017-02-01', '2020-02-01', 8, 2650000, 'ICU Bed 02', 'v2.1.0', 'CLINICALLY_BLOCKED', 88, 18400, 1290],
    ['ast-003', 'dept-icu', 'Multiparameter Patient Monitor #1', 'Philips', 'IntelliVue MX800', 'SN-MX8-9012', '12-636', 'ECRI-12636', 'LIFE_SUPPORT', '2023-05-10', '2023-06-01', '2026-06-01', 8, 920000, 'ICU Bed 03', 'v4.0.3', 'ACTIVE', 22, 5400, 610],
    ['ast-004', 'dept-icu', 'Biphasic Defibrillator & AED', 'Zoll', 'R Series ALS', 'SN-ZRS-3310', '11-134', 'ECRI-11134', 'LIFE_SUPPORT', '2021-07-12', '2021-08-01', '2024-08-01', 8, 640000, 'ICU Crash Cart A', 'v3.2.0', 'UNDER_MAINTENANCE', 74, 1950, 285],
    ['ast-005', 'dept-icu', 'Syringe Infusion Pump #1', 'B. Braun', 'Perfusor Space', 'SN-BBP-7711', '13-217', 'ECRI-13217', 'LIFE_SUPPORT', '2024-01-05', '2024-01-20', '2027-01-20', 7, 135000, 'ICU Bed 04', 'v1.9.4', 'ACTIVE', 18, 4120, 890],
    ['ast-006', 'dept-icu', 'Continuous Renal Replacement Unit', 'Baxter', 'PrisMax v2', 'SN-BXP-1109', '11-218', 'ECRI-11218', 'LIFE_SUPPORT', '2020-09-14', '2020-10-01', '2023-10-01', 7, 1950000, 'ICU Isolation Bay 1', 'v2.8.0', 'ACTIVE', 56, 7300, 320],
    ['ast-007', 'dept-icu', 'Neonatal Radiant Warmer', 'GE Healthcare', 'Giraffe Omnibed', 'SN-GEG-6610', '12-084', 'ECRI-12084', 'LIFE_SUPPORT', '2022-11-11', '2022-12-01', '2025-12-01', 9, 1180000, 'NICU Step-Down 2', 'v3.0.1', 'ACTIVE', 26, 6100, 240],
    ['ast-008', 'dept-img', '64-Slice CT Scanner', 'GE Healthcare', 'Revolution EVO', 'SN-GCT-8820', '13-469', 'ECRI-13469', 'DIAGNOSTIC', '2019-04-01', '2019-05-15', '2022-05-15', 10, 38500000, 'Radiology CT Bay 1', 'v5.4.2', 'ACTIVE', 62, 11200, 14500],
    ['ast-009', 'dept-img', '1.5T MRI Imaging System', 'Siemens Healthineers', 'MAGNETOM Altea', 'SN-SMR-2041', '16-260', 'ECRI-16260', 'DIAGNOSTIC', '2021-02-18', '2021-04-10', '2024-04-10', 12, 72000000, 'MRI Suite 01', 'v6.1.0', 'ACTIVE', 39, 9800, 8400],
    ['ast-010', 'dept-img', 'Portable Digital X-Ray C-Arm', 'Siemens Healthineers', 'Cios Select', 'SN-SCS-5530', '14-490', 'ECRI-14490', 'DIAGNOSTIC', '2023-08-01', '2023-08-22', '2026-08-22', 10, 4800000, 'Imaging Bay 3', 'v2.2.1', 'ACTIVE', 21, 2100, 980],
    ['ast-011', 'dept-img', 'Echocardiography Ultrasound', 'Philips', 'EPIQ CVx', 'SN-PEC-9120', '14-278', 'ECRI-14278', 'DIAGNOSTIC', '2022-06-15', '2022-07-01', '2025-07-01', 8, 6200000, 'Cardiology Echo Room', 'v7.0.2', 'UNDER_MAINTENANCE', 58, 5200, 3100],
    ['ast-012', 'dept-img', '12-Lead Diagnostic ECG Cart', 'GE Healthcare', 'MAC 5500 HD', 'SN-GMC-3112', '11-407', 'ECRI-11407', 'DIAGNOSTIC', '2016-05-01', '2016-05-20', '2019-05-20', 8, 380000, 'Cardiology OPD', 'v1.4.0', 'ACTIVE', 67, 8900, 9200],
    ['ast-013', 'dept-img', 'Automated Hematology Analyzer', 'Sysmex', 'XN-1000', 'SN-SXN-4490', '15-104', 'ECRI-15104', 'DIAGNOSTIC', '2023-01-12', '2023-02-01', '2026-02-01', 8, 3200000, 'Central Pathology Lab', 'v3.5.0', 'ACTIVE', 24, 6500, 22400],
    ['ast-014', 'dept-img', 'Point-of-Care Blood Gas Analyzer', 'Radiometer', 'ABL90 FLEX', 'SN-RAB-7021', '15-051', 'ECRI-15051', 'DIAGNOSTIC', '2020-03-10', '2020-04-01', '2023-04-01', 7, 1450000, 'ER Stat Lab', 'v2.9.8', 'CLINICALLY_BLOCKED', 81, 10200, 15800],
    ['ast-015', 'dept-ot', 'Anaesthesia Workstation #1', 'Dräger', 'Perseus A500', 'SN-DPA-1088', '10-134', 'ECRI-10134', 'LIFE_SUPPORT', '2022-09-01', '2022-09-25', '2025-09-25', 10, 4200000, 'Modular OT-1', 'v2.0.5', 'ACTIVE', 34, 4900, 1180],
    ['ast-016', 'dept-ot', 'Electrosurgical Unit (Diathermy)', 'Medtronic', 'Valleylab FT10', 'SN-MVF-8841', '11-490', 'ECRI-11490', 'THERAPEUTIC', '2021-11-15', '2021-12-01', '2024-12-01', 8, 980000, 'Modular OT-2', 'v4.0.1', 'ACTIVE', 29, 3150, 2100],
    ['ast-017', 'dept-ot', 'LED Surgical Shadowless Light', 'Maquet', 'PowerLED II 700', 'SN-MPL-3092', '12-276', 'ECRI-12276', 'THERAPEUTIC', '2023-04-10', '2023-05-01', '2026-05-01', 12, 1650000, 'Modular OT-1', 'v1.2.0', 'ACTIVE', 12, 4200, 900],
    ['ast-018', 'dept-ot', 'Laparoscopic 4K Video Tower', 'Karl Storz', 'IMAGE1 S 4U', 'SN-KSI-6199', '11-620', 'ECRI-11620', 'DIAGNOSTIC', '2022-02-01', '2022-02-20', '2025-02-20', 8, 3900000, 'Modular OT-3', 'v3.1.2', 'ACTIVE', 25, 2900, 740],
    ['ast-019', 'dept-ot', 'High-Speed Steam Autoclave', 'Getinge', 'GSS67H', 'SN-GTG-5008', '13-740', 'ECRI-13740', 'THERAPEUTIC', '2016-08-01', '2016-09-01', '2019-09-01', 9, 4400000, 'CSSD Sterile Core', 'v2.5.4', 'ACTIVE', 72, 14800, 9600],
    ['ast-020', 'dept-ot', 'Patient Forced-Air Warming Unit', '3M', 'Bair Hugger 775', 'SN-MBH-9914', '14-410', 'ECRI-14410', 'THERAPEUTIC', '2024-03-01', '2024-03-15', '2027-03-15', 7, 190000, 'PACU Recovery Bay 4', 'v1.1.0', 'ACTIVE', 14, 1850, 520],
  ];

  const insertAsset = db.prepare(`
    INSERT INTO assets (
      id, hospital_id, department_id, name, make, model, serial_number, umdns_code, ecri_code,
      criticality, purchase_date, installation_date, warranty_expiry, expected_lifespan_years,
      purchase_cost, current_location, firmware_version, status, qr_code_url, rfid_tag,
      risk_score, run_hours, use_cycles, created_at, updated_at
    ) VALUES (?, 'hosp-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const a of assetsData) {
    insertAsset.run(
      a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8],
      a[9], a[10], a[11], a[12], a[13], a[14], a[15], a[16],
      `/assets/${a[0]}/qr`, `RFID-${a[0].toUpperCase()}`,
      a[17], a[18], a[19], now.toISOString(), now.toISOString()
    );
  }

  // 2 CAPA Records (for closed & pending CAPA work orders)
  db.prepare(`
    INSERT INTO capa_records (
      id, work_order_id, root_cause_why1, root_cause_why2, root_cause_why3, root_cause_why4, root_cause_why5,
      corrective_action, action_owner, action_due_date, action_status,
      effectiveness_check_due, effectiveness_verified_at, effectiveness_result, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'capa-001',
    'wo-009',
    'Expiratory flow sensor diaphragm accumulated moisture condensation.',
    'Heated humidifier trap was overdue for cartridge replacement.',
    'Shift handover checklist missed water-trap inspection step.',
    'ICU nursing intake card lacked visual moisture alert.',
    'Standard operating protocol required automated PM cycle reminder.',
    'Replaced heated expiratory valve assembly and updated ICU daily ventilator pre-check sheet.',
    'Rajesh Patel',
    isoOffsetDays(-3),
    'VERIFIED',
    isoOffsetDays(10),
    isoOffsetDays(-1),
    'Zero recurrence across 140 ventilator run-hours',
    isoOffsetDays(-8),
    isoOffsetDays(-1)
  );

  db.prepare(`
    INSERT INTO capa_records (
      id, work_order_id, root_cause_why1, root_cause_why2, root_cause_why3, root_cause_why4, root_cause_why5,
      corrective_action, action_owner, action_due_date, action_status,
      effectiveness_check_due, effectiveness_verified_at, effectiveness_result, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'capa-002',
    'wo-010',
    'High-pressure steam door gasket hardened after 9,500 thermal cycles.',
    'Annual gasket durometer check was deferred during CSSD expansion.',
    'CSSD thermal log did not flag cumulative cycle count threshold.',
    'PM trigger relied solely on calendar interval instead of cycle counter.',
    'Equipment lifecycle SOP lacked automated dual-trigger PM alerts.',
    'Installed OEM silicone door seal kit and validated Bowie-Dick vacuum leak test.',
    'Ananya Sharma',
    isoOffsetDays(-2),
    'COMPLETED',
    isoOffsetDays(5),
    null,
    null,
    isoOffsetDays(-6),
    isoOffsetDays(-2)
  );

  // 10 Work Orders across all statuses
  const wos: Array<[
    string, string, string, string, string, string, string,
    string, string | null, string | null, string, string | null, string | null,
    number, string, number, number, string | null, string | null, string | null, string | null, string | null
  ]> = [
    ['wo-001', 'ast-002', 'CORRECTIVE', 'CRITICAL', 'OPEN', 'Dr. Kavita Rao', 'Rajesh Patel', isoOffsetHours(-5), null, null, 'O2 proportional valve pressure drift alarm during self-test; unit isolated from ICU Bed 02.', null, null, 0, isoOffsetHours(-1), 2, 1, null, 'vend-01', null, null, null],
    ['wo-002', 'ast-004', 'CORRECTIVE', 'CRITICAL', 'IN_PROGRESS', 'ICU Charge Nurse', 'Rajesh Patel', isoOffsetHours(-3), isoOffsetHours(-2.5), null, 'Defibrillator capacitor charge cycle exceeded 8 seconds during daily crash cart check.', 'Testing high-voltage energy discharge board and battery pack impedance.', JSON.stringify([{ name: 'Zoll 10.8V Li-Ion Battery Pack', qty: 1, cost: 18500 }]), 1.5, isoOffsetHours(1), 1, 1, null, null, null, null, null],
    ['wo-003', 'ast-014', 'CALIBRATION', 'HIGH', 'PENDING_CAPA', 'ER Lab Lead', 'Priya Iyer', isoOffsetDays(-2), isoOffsetDays(-1.9), null, 'Blood gas pO2 channel failed 2-point linearity check (+6.2% bias above tolerance).', 'Electrode membrane fouled; unit clinically locked out pending CAPA sign-off.', JSON.stringify([{ name: 'Radiometer pO2 Sensor Cassette Kit', qty: 1, cost: 14200 }]), 2.0, isoOffsetDays(-1), 1, 1, null, null, null, null, null],
    ['wo-004', 'ast-011', 'CORRECTIVE', 'HIGH', 'IN_PROGRESS', 'Dr. Arjun Deshmukh', 'Sneha Nair', isoOffsetHours(-10), isoOffsetHours(-8), null, 'Phased-array cardiac probe sector dropout on lower 20 degrees of sector.', 'Transducer cable strain relief intermittent; vendor diagnostic active.', null, 2.5, isoOffsetHours(14), 0, 0, null, 'vend-02', null, null, null],
    ['wo-005', 'ast-008', 'PREVENTIVE', 'MEDIUM', 'ACKNOWLEDGED', 'BME Scheduler', 'Sneha Nair', isoOffsetDays(-1), isoOffsetHours(-18), null, 'Quarterly CT gantry slip-ring cleaning, cooling oil check, and tube mAs verification.', null, null, 0, isoOffsetDays(2), 0, 0, null, 'vend-02', null, null, null],
    ['wo-006', 'ast-015', 'INSPECTION', 'HIGH', 'OPEN', 'Dr. Meera Iyer', 'Rohan Kulkarni', isoOffsetHours(-6), null, null, 'Pre-OT safety inspection: low-flow breathing circuit leak rate 65 mL/min.', null, null, 0, isoOffsetHours(6), 0, 0, null, 'vend-01', null, null, null],
    ['wo-007', 'ast-006', 'CORRECTIVE', 'MEDIUM', 'OPEN', 'ICU Dialysis Nurse', 'Rajesh Patel', isoOffsetHours(-4), null, null, 'Effluent scale drift warning on CRRT scale #2 during priming sequence.', null, null, 0, isoOffsetHours(22), 0, 0, null, null, null, null, null],
    ['wo-008', 'ast-012', 'PREVENTIVE', 'LOW', 'PENDING_CAPA', 'Cardiology Tech', 'Rajesh Patel', isoOffsetDays(-4), isoOffsetDays(-3.8), null, 'Annual electrical safety & leakage current check exceeded 95 uA chassis limit.', 'Replaced frayed mains hospital-grade plug; awaiting CAPA documentation.', JSON.stringify([{ name: 'Hospital-Grade IEC C13 Power Cord', qty: 1, cost: 2400 }]), 1.0, isoOffsetDays(-1), 1, 1, null, null, null, null, null],
    ['wo-009', 'ast-001', 'CORRECTIVE', 'CRITICAL', 'CLOSED', 'Dr. Kavita Rao', 'Rohan Kulkarni', isoOffsetDays(-9), isoOffsetDays(-8.9), isoOffsetDays(-8.2), 'High expiratory resistance alert during weaning mode.', 'Replaced expiratory valve diaphragm & recalibrated flow sensor.', JSON.stringify([{ name: 'Dräger Expiratory Valve Diaphragm Kit', qty: 1, cost: 9800 }]), 3.5, isoOffsetDays(-8.5), 0, 1, 'capa-001', 'vend-01', 'Rohan Kulkarni', isoOffsetDays(-8.1), 'Ananya Sharma (BME Head)'],
    ['wo-010', 'ast-019', 'CORRECTIVE', 'HIGH', 'CLOSED', 'CSSD Supervisor', 'Rajesh Patel', isoOffsetDays(-7), isoOffsetDays(-6.8), isoOffsetDays(-5.5), 'Chamber vacuum leak test failed at -0.82 bar.', 'Replaced chamber door silicone gasket and verified 3 biological spore runs.', JSON.stringify([{ name: 'Getinge Silicone Door Seal Gasket', qty: 1, cost: 16500 }, { name: 'Bowie-Dick Test Pack', qty: 3, cost: 450 }]), 4.0, isoOffsetDays(-6), 0, 1, 'capa-002', null, 'Rajesh Patel', isoOffsetDays(-5.4), 'Ananya Sharma (BME Head)'],
  ];

  const insertWo = db.prepare(`
    INSERT INTO work_orders (
      id, asset_id, hospital_id, type, priority, status, reported_by, assigned_to,
      reported_at, acknowledged_at, closed_at, fault_description, findings, parts_used,
      labor_hours, sla_deadline, escalation_level, capa_required, capa_id, vendor_id,
      signed_off_by, signed_off_at, supervisor_approved_by, created_at, updated_at
    ) VALUES (?, ?, 'hosp-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const w of wos) {
    insertWo.run(
      w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7], w[8], w[9],
      w[10], w[11], w[12], w[13], w[14], w[15], w[16], w[17], w[18],
      w[19], w[20], w[21], w[7], now.toISOString()
    );
  }

  // Activity Log Seed
  const insertActivity = db.prepare(`
    INSERT INTO work_order_activity (id, work_order_id, action, from_status, to_status, note, performed_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const seededActivities: Array<[string, string, string, string | null, string | null, string, string, string]> = [
    ['act-001', 'wo-001', 'CREATED', null, 'OPEN', 'Work order logged after O2 valve pressure drift alarm.', 'Dr. Kavita Rao', isoOffsetHours(-5)],
    ['act-002', 'wo-002', 'CREATED', null, 'OPEN', 'Crash cart check detected slow capacitor charge time.', 'ICU Charge Nurse', isoOffsetHours(-3)],
    ['act-003', 'wo-002', 'STATUS_CHANGE', 'OPEN', 'ACKNOWLEDGED', 'Dispatched to ICU Crash Cart A.', 'Rajesh Patel', isoOffsetHours(-2.5)],
    ['act-004', 'wo-002', 'STATUS_CHANGE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'Impedance & discharge board diagnostics underway.', 'Rajesh Patel', isoOffsetHours(-2)],
    ['act-005', 'wo-003', 'CREATED', null, 'OPEN', 'Failed pO2 calibration linearity check.', 'ER Lab Lead', isoOffsetDays(-2)],
    ['act-006', 'wo-003', 'STATUS_CHANGE', 'OPEN', 'PENDING_CAPA', 'Unit clinically locked out; awaiting 5-Why CAPA sign-off.', 'Priya Iyer', isoOffsetDays(-1.9)],
    ['act-007', 'wo-005', 'CREATED', null, 'OPEN', 'Quarterly CT PM schedule generated.', 'BME Scheduler', isoOffsetDays(-1)],
    ['act-008', 'wo-005', 'STATUS_CHANGE', 'OPEN', 'ACKNOWLEDGED', 'Vendor engineer confirmed PM window.', 'Sneha Nair', isoOffsetHours(-18)],
    ['act-009', 'wo-009', 'CREATED', null, 'OPEN', 'High expiratory resistance alert reported in ICU Bed 01.', 'Dr. Kavita Rao', isoOffsetDays(-9)],
    ['act-010', 'wo-009', 'STATUS_CHANGE', 'OPEN', 'IN_PROGRESS', 'Disassembled expiratory block for valve inspection.', 'Rohan Kulkarni', isoOffsetDays(-8.8)],
    ['act-011', 'wo-009', 'CAPA_SAVED', 'IN_PROGRESS', 'PENDING_CAPA', '5-Why CAPA CAPA-001 documented and linked.', 'Rajesh Patel', isoOffsetDays(-8.4)],
    ['act-012', 'wo-009', 'STATUS_CHANGE', 'PENDING_CAPA', 'CLOSED', 'Verified flow sensor calibration and closed work order.', 'Rohan Kulkarni', isoOffsetDays(-8.2)],
    ['act-013', 'wo-009', 'SIGNED_OFF', 'CLOSED', 'CLOSED', 'Digital BME Head clinical release sign-off recorded.', 'Ananya Sharma (BME Head)', isoOffsetDays(-8.1)],
  ];
  for (const act of seededActivities) insertActivity.run(...act);

  // Clinical SVG Evidence Thumbnails for Photo Grid
  const makeEvidenceSvg = (title: string, code: string, metric: string, accent: string) =>
    `data:image/svg+xml;utf8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320">
        <rect width="480" height="320" fill="#0F1E2E"/>
        <rect x="20" y="20" width="440" height="280" rx="12" fill="#16293D" stroke="${accent}" stroke-width="2"/>
        <text x="40" y="58" fill="#94A3B8" font-family="monospace" font-size="14">${code}</text>
        <text x="40" y="96" fill="#F8FAFC" font-family="sans-serif" font-size="20" font-weight="bold">${title}</text>
        <path d="M40 190 L110 190 L135 140 L165 230 L195 160 L220 190 L440 190" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="40" y="242" width="400" height="36" rx="6" fill="#0F1E2E"/>
        <text x="56" y="265" fill="#E2E8F0" font-family="monospace" font-size="13">${metric}</text>
      </svg>`
    )}`;

  const insertPhoto = db.prepare(`
    INSERT INTO work_order_photos (id, work_order_id, caption, image_url, uploaded_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const seededPhotos: Array<[string, string, string, string, string, string]> = [
    ['pho-001', 'wo-001', 'O2 proportional valve pressure trace (+14% drift)', makeEvidenceSvg('O2 Valve Drift Waveform', 'WO-001 · SN-EV8-4402', 'Peak Drift: +14.2 cmH2O · Self-Test Fail', '#E11D48'), 'Rajesh Patel', isoOffsetHours(-4.5)],
    ['pho-002', 'wo-001', 'Clinical Lockout Tag applied at ICU Bed 02', makeEvidenceSvg('ICU Bed 02 Isolation Tag', 'LOCKOUT · NABH FMS.8.1', 'Device Isolated · Tagged Out of Service', '#F59E0B'), 'Dr. Kavita Rao', isoOffsetHours(-4.2)],
    ['pho-003', 'wo-002', 'Defibrillator 200J discharge waveform capture', makeEvidenceSvg('200J Capacitor Charge Curve', 'WO-002 · SN-ZRS-3310', 'Charge Time: 8.6s (Threshold <= 7.0s)', '#F97316'), 'Rajesh Patel', isoOffsetHours(-2.1)],
    ['pho-004', 'wo-009', 'Post-repair expiratory flow verification pass', makeEvidenceSvg('Flow Sensor Post-Repair Pass', 'WO-009 · SN-EV8-4401', 'Resistance: 1.8 cmH2O/L/s · PASS', '#1D9E75'), 'Rohan Kulkarni', isoOffsetDays(-8.2)],
  ];
  for (const ph of seededPhotos) insertPhoto.run(...ph);

  // 8 PM Schedules spanning overdue, due this week, and upcoming in Dec 2026+
  const pms = [
    ['pm-001', 'ast-001', 'MULTI_CONDITION', 'OR', 180, 2000, null, 45, '>', isoOffsetDays(-175), isoOffsetDays(5), 'NABH', 'CHK-VENT-800', 'Rajesh Patel', 'DUE_SOON', 14],
    ['pm-002', 'ast-002', 'CALENDAR', 'OR', 90, null, null, null, null, isoOffsetDays(-110), isoOffsetDays(-20), 'JCI', 'CHK-VENT-800', 'Rohan Kulkarni', 'OVERDUE', 14],
    ['pm-003', 'ast-008', 'USE_CYCLES', 'OR', 90, null, 5000, null, null, isoOffsetDays(-82), isoOffsetDays(8), 'NABH', 'CHK-CT-64', 'Sneha Nair', 'SCHEDULED', 21],
    ['pm-004', 'ast-015', 'MULTI_CONDITION', 'AND', 180, 1500, 600, null, null, isoOffsetDays(-120), isoOffsetDays(60), 'TJC', 'CHK-ANAES-500', 'Rohan Kulkarni', 'SCHEDULED', 14],
    ['pm-005', 'ast-004', 'CALENDAR', 'OR', 30, null, null, null, null, isoOffsetDays(-28), isoOffsetDays(2), 'NFPA99', 'CHK-DEFIB-ALS', 'Rajesh Patel', 'DUE_SOON', 7],
    ['pm-006', 'ast-005', 'RUN_HOURS', 'OR', 90, 2000, null, null, null, isoOffsetDays(-91), isoOffsetDays(-1), 'NABH', 'CHK-STD-GEN', 'Rajesh Patel', 'OVERDUE', 14],
    ['pm-007', 'ast-007', 'CALENDAR', 'OR', 180, null, null, null, null, isoOffsetDays(-164), isoOffsetDays(16), 'JCI', 'CHK-STD-GEN', 'Sneha Nair', 'SCHEDULED', 14],
    ['pm-008', 'ast-019', 'USE_CYCLES', 'OR', 90, null, 1000, null, null, isoOffsetDays(-68), isoOffsetDays(22), 'CDSCO', 'CHK-STD-GEN', 'Rajesh Patel', 'SCHEDULED', 14],
  ];
  const insertPm = db.prepare(`
    INSERT INTO preventive_maintenance_schedules (
      id, asset_id, trigger_type, logic_operator, interval_days, interval_hours, interval_cycles,
      threshold_value, threshold_operator, last_completed_at, next_due_at, standard_clause,
      checklist_template_id, assigned_to, status, overdue_block_days
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const p of pms) insertPm.run(...p);

  // 4 Calibration Records
  const cals = [
    ['cal-001', 'ast-001', 'PROTO-VENT-FLOW', 'Priya Iyer (NABL)', isoOffsetDays(-120), isoOffsetDays(245), 500.0, 501.2, 485.0, 515.0, 'mL', 'PASS', 'Fluke Biomedical VT900A Gas Flow Analyzer', '/api/v1/calibrations/cal-001/certificate-doc', 'lab-nabl-01', 'MedMetro NABL Calibration Labs', 'CC-2948-NABL', 'NABL-2026-0814', 'cal-001-vent-flow.pdf', 0, null, null],
    ['cal-002', 'ast-014', 'PROTO-BGA-PO2', 'Priya Iyer (NABL)', isoOffsetDays(-2), isoOffsetDays(180), 106.4, 106.2, 95.0, 105.0, 'mmHg', 'FAIL', 'NIST SRM 186g Gas Reference Standard', '/api/v1/calibrations/cal-002/certificate-doc', 'lab-nabl-01', 'MedMetro NABL Calibration Labs', 'CC-2948-NABL', 'NABL-2026-1192', 'cal-002-bga-po2-fail.pdf', 1, isoOffsetDays(-2), null],
    ['cal-003', 'ast-003', 'PROTO-NIBP-SIM', 'Rajesh Patel', isoOffsetDays(-355), isoOffsetDays(10), 120.0, 120.5, 117.0, 123.0, 'mmHg', 'PASS', 'Fluke ProSim 8 Vital Signs Simulator', '/api/v1/calibrations/cal-003/certificate-doc', null, null, null, null, 'cal-003-nibp-cert.pdf', 0, null, null],
    ['cal-004', 'ast-005', 'PROTO-INF-RATE', 'Priya Iyer (NABL)', isoOffsetDays(-359), isoOffsetDays(6), 100.0, 100.4, 98.0, 102.0, 'mL/hr', 'PASS', 'Fluke IDA-5 Infusion Device Analyzer', '/api/v1/calibrations/cal-004/certificate-doc', 'lab-nabl-01', 'MedMetro NABL Calibration Labs', 'CC-2948-NABL', 'NABL-2025-4410', 'cal-004-infusion-cert.pdf', 0, null, null],
  ];
  const insertCal = db.prepare(`
    INSERT INTO calibrations (
      id, asset_id, protocol_id, performed_by, performed_at, next_due_at,
      pre_reading, post_reading, tolerance_min, tolerance_max, unit, result,
      reference_standard, certificate_url, external_lab_id, external_lab_name,
      lab_accreditation_no, lab_certificate_no, certificate_file_name,
      is_clinically_blocked, blocked_at, unblocked_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const c of cals) insertCal.run(...c);

  // 2 Contracts (AMC/CMC)
  const contracts = [
    [
      'ctr-001',
      'vend-01',
      'hosp-01',
      'CMC',
      '2025-12-15T00:00:00.000Z',
      isoOffsetDays(24),
      4,
      'Quarterly Preventive + Unlimited Breakdown',
      JSON.stringify(['ast-001', 'ast-002', 'ast-015']),
      1450000,
      'Quarterly in arrears',
      'EXPIRING',
      isoOffsetDays(-6),
      JSON.stringify([
        { date: '2026-09-14', engineer: 'Rohan Kulkarni', notes: 'Q3 ventilator PM & O2 cell replacement completed' },
        { date: '2026-11-23', engineer: 'Rohan Kulkarni', notes: 'Emergency valve inspection on Evita V800 #1' },
      ]),
    ],
    [
      'ctr-002',
      'vend-02',
      'hosp-01',
      'AMC',
      '2026-03-01T00:00:00.000Z',
      isoOffsetDays(240),
      6,
      'Bi-Annual Comprehensive Inspection',
      JSON.stringify(['ast-007', 'ast-008', 'ast-011', 'ast-012']),
      3680000,
      'Annual advance 50% / 50% mid-term',
      'ACTIVE',
      null,
      JSON.stringify([
        { date: '2026-08-20', engineer: 'Sneha Nair', notes: 'Revolution EVO CT tube heat exchanger service' },
      ]),
    ],
  ];
  const insertContract = db.prepare(`
    INSERT INTO contracts (
      id, vendor_id, hospital_id, contract_type, start_date, end_date, response_time_hours,
      visit_frequency, covered_asset_ids, contract_value, payment_terms, status, renewal_reminder_sent_at, visit_log
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const ct of contracts) insertContract.run(...ct);

  // 8 Compliance Records across NABH, JCI, TJC, CDSCO
  const compliance = [
    ['comp-001', 'NABH', '3.7', 'Medical Equipment PM', 'PM records last 12 months', '15 of 20 linked', '2 overdue schedules (Ventilator #2 & Syringe Pump #1)', 'PENDING', JSON.stringify(['wo-001', 'wo-005']), JSON.stringify([])],
    ['comp-002', 'NABH', '3.8', 'Calibration Traceability', 'Calibration certs', '2 devices blocked', 'ast-014 pO2 linearity fail & ast-002 lockout active', 'GAP', JSON.stringify(['wo-003']), JSON.stringify(['cal-002'])],
    ['comp-003', 'NABH', 'FMS.4.a', 'Life-support equipment inventory & risk scoring', 'UMDNS/ECRI risk scores & closed WOs', '20 of 20 scored', 'None — 100% life-support fleet scored', 'COMPLIANT', JSON.stringify(['wo-009']), JSON.stringify(['cal-001'])],
    ['comp-004', 'JCI', 'FMS.4', 'Life Safety Maintenance', 'Life support PM evidence', 'All linked', 'None — inspection & PM cadence verified', 'COMPLIANT', JSON.stringify(['wo-005', 'wo-009']), JSON.stringify(['cal-001'])],
    ['comp-005', 'JCI', 'FMS.8.1', 'Clinical lockout of failed or overdue calibration equipment', 'Automated lockout tagout & BME Head alerts', 'All linked', 'None — automated lockout verified on ast-014 & ast-002', 'COMPLIANT', JSON.stringify(['wo-003']), JSON.stringify(['cal-002'])],
    ['comp-006', 'TJC', 'EC.02.04.03', 'High-risk life-support 100% completion rate verification', '100% high-risk PM sign-offs & 200J check', '14 of 16 verified', 'Defibrillator WO-002 CAPA & repair awaiting closure', 'PENDING', JSON.stringify(['wo-002']), JSON.stringify(['cal-003'])],
    ['comp-007', 'CDSCO', 'MDR 2017', 'Device Register', 'UMDNS/ECRI reg.', '20 devices', 'None — 20 active devices registered with UMDNS/ECRI', 'COMPLIANT', JSON.stringify(['wo-009', 'wo-010']), JSON.stringify([])],
    ['comp-008', 'CDSCO', 'MD-Rule-41', 'Electrical safety & leakage current verification', 'IEC 60601 leakage current test logs (<100 uA)', '18 of 20 verified', 'ECG Cart WO-008 CAPA closure pending final sign-off', 'PENDING', JSON.stringify(['wo-008']), JSON.stringify([])],
  ];
  const insertComp = db.prepare(`
    INSERT INTO compliance_records (
      id, hospital_id, standard, clause_id, clause_name, required_evidence, evidence_linked, gap_summary, status, evidence_work_order_ids, evidence_calibration_ids, last_checked_at
    ) VALUES (?, 'hosp-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const cp of compliance) insertComp.run(...cp, now.toISOString());

  // Initial Notifications
  const notifications = [
    ['notif-001', 'SLA Breached — Level 2 Escalation', 'WO-001 (ICU Mechanical Ventilator #2) exceeded SLA window by 1h. Escalated to BME Head.', 'CRITICAL', 'IN_APP', 'ALL', 'work_order', 'wo-001', 0, isoOffsetHours(-1)],
    ['notif-002', 'Clinical Lockout Triggered', 'Point-of-Care Blood Gas Analyzer (SN-RAB-7021) failed pO2 calibration and has been clinically blocked.', 'CRITICAL', 'WHATSAPP', 'ALL', 'calibration', 'cal-002', 0, isoOffsetDays(-2)],
    ['notif-003', 'PM Due in 5 Days', 'ICU Mechanical Ventilator #1 multi-condition PM is due in 5 days.', 'WARNING', 'EMAIL', 'ALL', 'pm', 'pm-001', 0, isoOffsetHours(-4)],
    ['notif-004', 'Contract Expiring in 24 Days', 'Dräger MedTech CMC (CTR-001) expires in 24 days. Renewal workflow pending.', 'WARNING', 'EMAIL', 'BME_HEAD', 'contract', 'ctr-001', 0, isoOffsetDays(-1)],
    ['notif-005', 'Calibration Due in 10 Days', 'Multiparameter Patient Monitor #1 calibration due in 10 days.', 'INFO', 'PUSH', 'ALL', 'calibration', 'cal-003', 1, isoOffsetDays(-1)],
  ];
  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, title, message, severity, channel, target_role, entity_type, entity_id, read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const n of notifications) insertNotif.run(...n);

  // Initial Scheduled Reports
  db.prepare(`
    INSERT INTO scheduled_reports (id, name, module, frequency, recipients, format, last_run_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'rep-001',
    'Monthly NABH Biomedical Compliance & MTTR Executive Summary',
    'COMPLIANCE_AUDIT',
    'MONTHLY',
    'bme.head@sunmedx.org, admin.exec@sunmedx.org',
    'PDF',
    isoOffsetDays(-15),
    isoOffsetDays(-45)
  );
  db.prepare(`
    INSERT INTO scheduled_reports (id, name, module, frequency, recipients, format, last_run_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'rep-002',
    'Weekly Vendor SLA & Open Critical Work Orders Digest',
    'VENDOR_SLA',
    'WEEKLY',
    'bme.head@sunmedx.org',
    'CSV',
    isoOffsetDays(-3),
    isoOffsetDays(-30)
  );

  ensureSaasSeedData();
  ensureCallLogSeedData();
}
