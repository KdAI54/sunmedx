CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_blobs (
  key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  updated_at TEXT NOT NULL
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
  demo_account_email TEXT NOT NULL DEFAULT '',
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

-- Seed Hospital, Departments, Vendors, Users
INSERT OR IGNORE INTO hospitals (id, name, code, city)
VALUES ('hosp-01', 'SunMedX Flagship Medical Center', 'SMX-MUM-01', 'Mumbai');

INSERT OR IGNORE INTO departments (id, hospital_id, name, floor, head_name) VALUES
  ('dept-icu', 'hosp-01', 'ICU & Critical Care', 'Floor 4, East Wing', 'Dr. Kavita Rao'),
  ('dept-img', 'hosp-01', 'Diagnostic Imaging', 'Floor 1, West Wing', 'Dr. Arjun Deshmukh'),
  ('dept-ot', 'hosp-01', 'Operating Theatre Complex', 'Floor 3, Central Block', 'Dr. Meera Iyer');

INSERT OR IGNORE INTO vendors (id, name, contact_name, email, phone, address, performance_score, avg_response_time, first_time_fix_rate, sla_compliance_rate, portal_access) VALUES
  ('vend-01', 'Dräger MedTech India Services', 'Rohan Kulkarni', 'service@draeger-amc.com', '+91 22 4092 1800', 'Andheri East, Mumbai 400093', 94.2, 1.8, 91.5, 96.0, 1),
  ('vend-02', 'GE Healthcare Precision Care', 'Sneha Nair', 'support@ge-precision.in', '+91 22 6120 4400', 'BKC Tower B, Mumbai 400051', 87.6, 3.4, 84.0, 89.5, 1);

INSERT OR IGNORE INTO users (id, email, name, role, password_hash, department_id, vendor_id, active, is_demo, created_at) VALUES
  ('usr-super', 'krishnadigitalai@gmail.com', 'Krishna (Super Admin)', 'SUPER_ADMIN', 'pbkdf2$100000$0805caa11045047eb60260a2aa5e49e2$9cbead987c7e0aa20cd229258c30d98bea1252ad8cbe0398f5d3045b1565ff82', NULL, NULL, 1, 0, '2026-12-02T10:00:00.000Z'),
  ('usr-super-alias', 'admin@sunmedx.org', 'Workspace Super Admin', 'SUPER_ADMIN', 'pbkdf2$100000$0805caa11045047eb60260a2aa5e49e2$9cbead987c7e0aa20cd229258c30d98bea1252ad8cbe0398f5d3045b1565ff82', NULL, NULL, 1, 0, '2026-12-02T10:00:00.000Z'),
  ('usr-head', 'bme.head@sunmedx.org', 'Ananya Sharma (BME Head)', 'BME_HEAD', 'pbkdf2$100000$0805caa11045047eb60260a2aa5e49e2$9cbead987c7e0aa20cd229258c30d98bea1252ad8cbe0398f5d3045b1565ff82', NULL, NULL, 1, 0, '2026-12-02T10:00:00.000Z'),
  ('usr-tech', 'tech@sunmedx.org', 'Rajesh Patel (Sr. BME Tech)', 'BME_TECHNICIAN', 'pbkdf2$100000$0805caa11045047eb60260a2aa5e49e2$9cbead987c7e0aa20cd229258c30d98bea1252ad8cbe0398f5d3045b1565ff82', 'dept-icu', NULL, 1, 0, '2026-12-02T10:00:00.000Z'),
  ('usr-admin', 'admin.exec@sunmedx.org', 'Dr. Suresh Menon (Medical Dir.)', 'HOSPITAL_ADMIN', 'pbkdf2$100000$0805caa11045047eb60260a2aa5e49e2$9cbead987c7e0aa20cd229258c30d98bea1252ad8cbe0398f5d3045b1565ff82', NULL, NULL, 1, 0, '2026-12-02T10:00:00.000Z'),
  ('usr-vendor', 'service@draeger-amc.com', 'Rohan Kulkarni (Dräger AMC)', 'VENDOR', 'pbkdf2$100000$0805caa11045047eb60260a2aa5e49e2$9cbead987c7e0aa20cd229258c30d98bea1252ad8cbe0398f5d3045b1565ff82', NULL, 'vend-01', 1, 0, '2026-12-02T10:00:00.000Z'),
  ('usr-lab', 'lab@nabl-cal.org', 'Priya Iyer (NABL Calibration Lab)', 'CALIBRATION_LAB', 'pbkdf2$100000$0805caa11045047eb60260a2aa5e49e2$9cbead987c7e0aa20cd229258c30d98bea1252ad8cbe0398f5d3045b1565ff82', NULL, NULL, 1, 0, '2026-12-02T10:00:00.000Z');

INSERT OR IGNORE INTO app_config (key, value) VALUES ('workspace_claimed', '1');

-- Seed 20 Medical Equipment Assets
INSERT OR IGNORE INTO assets (
  id, hospital_id, department_id, name, make, model, serial_number, umdns_code, ecri_code,
  criticality, purchase_date, installation_date, warranty_expiry, expected_lifespan_years,
  purchase_cost, current_location, firmware_version, status, qr_code_url, rfid_tag,
  risk_score, run_hours, use_cycles, created_at, updated_at
) VALUES
  ('ast-001', 'hosp-01', 'dept-icu', 'ICU Mechanical Ventilator #1', 'Dräger', 'Evita V800', 'SN-EV8-4401', '14-361', 'ECRI-14361', 'LIFE_SUPPORT', '2022-03-15', '2022-04-01', '2025-04-01', 10, 2850000, 'ICU Bed 01', 'v2.4.1', 'ACTIVE', '/assets/ast-001/qr', 'RFID-AST-001', 44, 6820, 412, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-002', 'hosp-01', 'dept-icu', 'ICU Mechanical Ventilator #2', 'Dräger', 'Evita V800', 'SN-EV8-4402', '14-361', 'ECRI-14361', 'LIFE_SUPPORT', '2017-01-10', '2017-02-01', '2020-02-01', 8, 2650000, 'ICU Bed 02', 'v2.1.0', 'CLINICALLY_BLOCKED', '/assets/ast-002/qr', 'RFID-AST-002', 88, 18400, 1290, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-003', 'hosp-01', 'dept-icu', 'Multiparameter Patient Monitor #1', 'Philips', 'IntelliVue MX800', 'SN-MX8-9012', '12-636', 'ECRI-12636', 'LIFE_SUPPORT', '2023-05-10', '2023-06-01', '2026-06-01', 8, 920000, 'ICU Bed 03', 'v4.0.3', 'ACTIVE', '/assets/ast-003/qr', 'RFID-AST-003', 22, 5400, 610, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-004', 'hosp-01', 'dept-icu', 'Biphasic Defibrillator & AED', 'Zoll', 'R Series ALS', 'SN-ZRS-3310', '11-134', 'ECRI-11134', 'LIFE_SUPPORT', '2021-07-12', '2021-08-01', '2024-08-01', 8, 640000, 'ICU Crash Cart A', 'v3.2.0', 'UNDER_MAINTENANCE', '/assets/ast-004/qr', 'RFID-AST-004', 74, 1950, 285, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-005', 'hosp-01', 'dept-icu', 'Syringe Infusion Pump #1', 'B. Braun', 'Perfusor Space', 'SN-BBP-7711', '13-217', 'ECRI-13217', 'LIFE_SUPPORT', '2024-01-05', '2024-01-20', '2027-01-20', 7, 135000, 'ICU Bed 04', 'v1.9.4', 'ACTIVE', '/assets/ast-005/qr', 'RFID-AST-005', 18, 4120, 890, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-006', 'hosp-01', 'dept-icu', 'Continuous Renal Replacement Unit', 'Baxter', 'PrisMax v2', 'SN-BXP-1109', '11-218', 'ECRI-11218', 'LIFE_SUPPORT', '2020-09-14', '2020-10-01', '2023-10-01', 7, 1950000, 'ICU Isolation Bay 1', 'v2.8.0', 'ACTIVE', '/assets/ast-006/qr', 'RFID-AST-006', 56, 7300, 320, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-007', 'hosp-01', 'dept-icu', 'Neonatal Radiant Warmer', 'GE Healthcare', 'Giraffe Omnibed', 'SN-GEG-6610', '12-084', 'ECRI-12084', 'LIFE_SUPPORT', '2022-11-11', '2022-12-01', '2025-12-01', 9, 1180000, 'NICU Step-Down 2', 'v3.0.1', 'ACTIVE', '/assets/ast-007/qr', 'RFID-AST-007', 26, 6100, 240, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-008', 'hosp-01', 'dept-img', '64-Slice CT Scanner', 'GE Healthcare', 'Revolution EVO', 'SN-GCT-8820', '13-469', 'ECRI-13469', 'DIAGNOSTIC', '2019-04-01', '2019-05-15', '2022-05-15', 10, 38500000, 'Radiology CT Bay 1', 'v5.4.2', 'ACTIVE', '/assets/ast-008/qr', 'RFID-AST-008', 62, 11200, 14500, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-009', 'hosp-01', 'dept-img', '1.5T MRI Imaging System', 'Siemens Healthineers', 'MAGNETOM Altea', 'SN-SMR-2041', '16-260', 'ECRI-16260', 'DIAGNOSTIC', '2021-02-18', '2021-04-10', '2024-04-10', 12, 72000000, 'MRI Suite 01', 'v6.1.0', 'ACTIVE', '/assets/ast-009/qr', 'RFID-AST-009', 39, 9800, 8400, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-010', 'hosp-01', 'dept-img', 'Portable Digital X-Ray C-Arm', 'Siemens Healthineers', 'Cios Select', 'SN-SCS-5530', '14-490', 'ECRI-14490', 'DIAGNOSTIC', '2023-08-01', '2023-08-22', '2026-08-22', 10, 4800000, 'Imaging Bay 3', 'v2.2.1', 'ACTIVE', '/assets/ast-010/qr', 'RFID-AST-010', 21, 2100, 980, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-011', 'hosp-01', 'dept-img', 'Echocardiography Ultrasound', 'Philips', 'EPIQ CVx', 'SN-PEC-9120', '14-278', 'ECRI-14278', 'DIAGNOSTIC', '2022-06-15', '2022-07-01', '2025-07-01', 8, 6200000, 'Cardiology Echo Room', 'v7.0.2', 'UNDER_MAINTENANCE', '/assets/ast-011/qr', 'RFID-AST-011', 58, 5200, 3100, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-012', 'hosp-01', 'dept-img', '12-Lead Diagnostic ECG Cart', 'GE Healthcare', 'MAC 5500 HD', 'SN-GMC-3112', '11-407', 'ECRI-11407', 'DIAGNOSTIC', '2016-05-01', '2016-05-20', '2019-05-20', 8, 380000, 'Cardiology OPD', 'v1.4.0', 'ACTIVE', '/assets/ast-012/qr', 'RFID-AST-012', 67, 8900, 9200, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-013', 'hosp-01', 'dept-img', 'Automated Hematology Analyzer', 'Sysmex', 'XN-1000', 'SN-SXN-4490', '15-104', 'ECRI-15104', 'DIAGNOSTIC', '2023-01-12', '2023-02-01', '2026-02-01', 8, 3200000, 'Central Pathology Lab', 'v3.5.0', 'ACTIVE', '/assets/ast-013/qr', 'RFID-AST-013', 24, 6500, 22400, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-014', 'hosp-01', 'dept-img', 'Point-of-Care Blood Gas Analyzer', 'Radiometer', 'ABL90 FLEX', 'SN-RAB-7021', '15-051', 'ECRI-15051', 'DIAGNOSTIC', '2020-03-10', '2020-04-01', '2023-04-01', 7, 1450000, 'ER Stat Lab', 'v2.9.8', 'CLINICALLY_BLOCKED', '/assets/ast-014/qr', 'RFID-AST-014', 81, 10200, 15800, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-015', 'hosp-01', 'dept-ot', 'Anaesthesia Workstation #1', 'Dräger', 'Perseus A500', 'SN-DPA-1088', '10-134', 'ECRI-10134', 'LIFE_SUPPORT', '2022-09-01', '2022-09-25', '2025-09-25', 10, 4200000, 'Modular OT-1', 'v2.0.5', 'ACTIVE', '/assets/ast-015/qr', 'RFID-AST-015', 34, 4900, 1180, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-016', 'hosp-01', 'dept-ot', 'Electrosurgical Unit (Diathermy)', 'Medtronic', 'Valleylab FT10', 'SN-MVF-8841', '11-490', 'ECRI-11490', 'THERAPEUTIC', '2021-11-15', '2021-12-01', '2024-12-01', 8, 980000, 'Modular OT-2', 'v4.0.1', 'ACTIVE', '/assets/ast-016/qr', 'RFID-AST-016', 29, 3150, 2100, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-017', 'hosp-01', 'dept-ot', 'LED Surgical Shadowless Light', 'Maquet', 'PowerLED II 700', 'SN-MPL-3092', '12-276', 'ECRI-12276', 'THERAPEUTIC', '2023-04-10', '2023-05-01', '2026-05-01', 12, 1650000, 'Modular OT-1', 'v1.2.0', 'ACTIVE', '/assets/ast-017/qr', 'RFID-AST-017', 12, 4200, 900, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-018', 'hosp-01', 'dept-ot', 'Laparoscopic 4K Video Tower', 'Karl Storz', 'IMAGE1 S 4U', 'SN-KSI-6199', '11-620', 'ECRI-11620', 'DIAGNOSTIC', '2022-02-01', '2022-02-20', '2025-02-20', 8, 3900000, 'Modular OT-3', 'v3.1.2', 'ACTIVE', '/assets/ast-018/qr', 'RFID-AST-018', 25, 2900, 740, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-019', 'hosp-01', 'dept-ot', 'High-Speed Steam Autoclave', 'Getinge', 'GSS67H', 'SN-GTG-5008', '13-740', 'ECRI-13740', 'THERAPEUTIC', '2016-08-01', '2016-09-01', '2019-09-01', 9, 4400000, 'CSSD Sterile Core', 'v2.5.4', 'ACTIVE', '/assets/ast-019/qr', 'RFID-AST-019', 72, 14800, 9600, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('ast-020', 'hosp-01', 'dept-ot', 'Patient Forced-Air Warming Unit', '3M', 'Bair Hugger 775', 'SN-MBH-9914', '14-410', 'ECRI-14410', 'THERAPEUTIC', '2024-03-01', '2024-03-15', '2027-03-15', 7, 190000, 'PACU Recovery Bay 4', 'v1.1.0', 'ACTIVE', '/assets/ast-020/qr', 'RFID-AST-020', 14, 1850, 520, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z');

INSERT OR IGNORE INTO capa_records (
  id, work_order_id, root_cause_why1, root_cause_why2, root_cause_why3, root_cause_why4, root_cause_why5,
  corrective_action, action_owner, action_due_date, action_status,
  effectiveness_check_due, effectiveness_verified_at, effectiveness_result, created_at, updated_at
) VALUES
  ('capa-001', 'wo-009', 'Expiratory flow sensor diaphragm accumulated moisture condensation.', 'Heated humidifier trap was overdue for cartridge replacement.', 'Shift handover checklist missed water-trap inspection step.', 'ICU nursing intake card lacked visual moisture alert.', 'Standard operating protocol required automated PM cycle reminder.', 'Replaced heated expiratory valve assembly and updated ICU daily ventilator pre-check sheet.', 'Rajesh Patel', '2026-11-29T10:00:00.000Z', 'VERIFIED', '2026-12-12T10:00:00.000Z', '2026-12-01T10:00:00.000Z', 'Zero recurrence across 140 ventilator run-hours', '2026-11-24T10:00:00.000Z', '2026-12-01T10:00:00.000Z'),
  ('capa-002', 'wo-010', 'High-pressure steam door gasket hardened after 9,500 thermal cycles.', 'Annual gasket durometer check was deferred during CSSD expansion.', 'CSSD thermal log did not flag cumulative cycle count threshold.', 'PM trigger relied solely on calendar interval instead of cycle counter.', 'Equipment lifecycle SOP lacked automated dual-trigger PM alerts.', 'Installed OEM silicone door seal kit and validated Bowie-Dick vacuum leak test.', 'Ananya Sharma', '2026-11-30T10:00:00.000Z', 'COMPLETED', '2026-12-07T10:00:00.000Z', NULL, NULL, '2026-11-26T10:00:00.000Z', '2026-11-30T10:00:00.000Z');

INSERT OR IGNORE INTO work_orders (
  id, asset_id, hospital_id, type, priority, status, reported_by, assigned_to,
  reported_at, acknowledged_at, closed_at, fault_description, findings, parts_used,
  labor_hours, sla_deadline, escalation_level, capa_required, capa_id, vendor_id,
  signed_off_by, signed_off_at, supervisor_approved_by, created_at, updated_at
) VALUES
  ('wo-001', 'ast-002', 'hosp-01', 'CORRECTIVE', 'CRITICAL', 'OPEN', 'Dr. Kavita Rao', 'Rajesh Patel', '2026-12-02T05:00:00.000Z', NULL, NULL, 'O2 proportional valve pressure drift alarm during self-test; unit isolated from ICU Bed 02.', NULL, NULL, 0, '2026-12-02T09:00:00.000Z', 2, 1, NULL, 'vend-01', NULL, NULL, NULL, '2026-12-02T05:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-002', 'ast-004', 'hosp-01', 'CORRECTIVE', 'CRITICAL', 'IN_PROGRESS', 'ICU Charge Nurse', 'Rajesh Patel', '2026-12-02T07:00:00.000Z', '2026-12-02T07:30:00.000Z', NULL, 'Defibrillator capacitor charge cycle exceeded 8 seconds during daily crash cart check.', 'Testing high-voltage energy discharge board and battery pack impedance.', '[{"name":"Zoll 10.8V Li-Ion Battery Pack","qty":1,"cost":18500}]', 1.5, '2026-12-02T11:00:00.000Z', 1, 1, NULL, NULL, NULL, NULL, NULL, '2026-12-02T07:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-003', 'ast-014', 'hosp-01', 'CALIBRATION', 'HIGH', 'PENDING_CAPA', 'ER Lab Lead', 'Priya Iyer', '2026-11-30T10:00:00.000Z', '2026-11-30T12:24:00.000Z', NULL, 'Blood gas pO2 channel failed 2-point linearity check (+6.2% bias above tolerance).', 'Electrode membrane fouled; unit clinically locked out pending CAPA sign-off.', '[{"name":"Radiometer pO2 Sensor Cassette Kit","qty":1,"cost":14200}]', 2.0, '2026-12-01T10:00:00.000Z', 1, 1, NULL, NULL, NULL, NULL, NULL, '2026-11-30T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-004', 'ast-011', 'hosp-01', 'CORRECTIVE', 'HIGH', 'IN_PROGRESS', 'Dr. Arjun Deshmukh', 'Sneha Nair', '2026-12-02T00:00:00.000Z', '2026-12-02T02:00:00.000Z', NULL, 'Phased-array cardiac probe sector dropout on lower 20 degrees of sector.', 'Transducer cable strain relief intermittent; vendor diagnostic active.', NULL, 2.5, '2026-12-03T00:00:00.000Z', 0, 0, NULL, 'vend-02', NULL, NULL, NULL, '2026-12-02T00:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-005', 'ast-008', 'hosp-01', 'PREVENTIVE', 'MEDIUM', 'ACKNOWLEDGED', 'BME Scheduler', 'Sneha Nair', '2026-12-01T10:00:00.000Z', '2026-12-01T16:00:00.000Z', NULL, 'Quarterly CT gantry slip-ring cleaning, cooling oil check, and tube mAs verification.', NULL, NULL, 0, '2026-12-04T10:00:00.000Z', 0, 0, NULL, 'vend-02', NULL, NULL, NULL, '2026-12-01T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-006', 'ast-015', 'hosp-01', 'INSPECTION', 'HIGH', 'OPEN', 'Dr. Meera Iyer', 'Rohan Kulkarni', '2026-12-02T04:00:00.000Z', NULL, NULL, 'Pre-OT safety inspection: low-flow breathing circuit leak rate 65 mL/min.', NULL, NULL, 0, '2026-12-02T16:00:00.000Z', 0, 0, NULL, 'vend-01', NULL, NULL, NULL, '2026-12-02T04:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-007', 'ast-006', 'hosp-01', 'CORRECTIVE', 'MEDIUM', 'OPEN', 'ICU Dialysis Nurse', 'Rajesh Patel', '2026-12-02T06:00:00.000Z', NULL, NULL, 'Effluent scale drift warning on CRRT scale #2 during priming sequence.', NULL, NULL, 0, '2026-12-03T08:00:00.000Z', 0, 0, NULL, NULL, NULL, NULL, NULL, '2026-12-02T06:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-008', 'ast-012', 'hosp-01', 'PREVENTIVE', 'LOW', 'PENDING_CAPA', 'Cardiology Tech', 'Rajesh Patel', '2026-11-28T10:00:00.000Z', '2026-11-28T14:48:00.000Z', NULL, 'Annual electrical safety & leakage current check exceeded 95 uA chassis limit.', 'Replaced frayed mains hospital-grade plug; awaiting CAPA documentation.', '[{"name":"Hospital-Grade IEC C13 Power Cord","qty":1,"cost":2400}]', 1.0, '2026-12-01T10:00:00.000Z', 1, 1, NULL, NULL, NULL, NULL, NULL, '2026-11-28T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-009', 'ast-001', 'hosp-01', 'CORRECTIVE', 'CRITICAL', 'CLOSED', 'Dr. Kavita Rao', 'Rohan Kulkarni', '2026-11-23T10:00:00.000Z', '2026-11-23T12:24:00.000Z', '2026-11-24T05:12:00.000Z', 'High expiratory resistance alert during weaning mode.', 'Replaced expiratory valve diaphragm & recalibrated flow sensor.', '[{"name":"Dräger Expiratory Valve Diaphragm Kit","qty":1,"cost":9800}]', 3.5, '2026-11-23T22:00:00.000Z', 0, 1, 'capa-001', 'vend-01', 'Rohan Kulkarni', '2026-11-24T07:36:00.000Z', 'Ananya Sharma (BME Head)', '2026-11-23T10:00:00.000Z', '2026-12-02T10:00:00.000Z'),
  ('wo-010', 'ast-019', 'hosp-01', 'CORRECTIVE', 'HIGH', 'CLOSED', 'CSSD Supervisor', 'Rajesh Patel', '2026-11-25T10:00:00.000Z', '2026-11-25T14:48:00.000Z', '2026-11-26T22:00:00.000Z', 'Chamber vacuum leak test failed at -0.82 bar.', 'Replaced chamber door silicone gasket and verified 3 biological spore runs.', '[{"name":"Getinge Silicone Door Seal Gasket","qty":1,"cost":16500},{"name":"Bowie-Dick Test Pack","qty":3,"cost":450}]', 4.0, '2026-11-26T10:00:00.000Z', 0, 1, 'capa-002', NULL, 'Rajesh Patel', '2026-11-27T00:24:00.000Z', 'Ananya Sharma (BME Head)', '2026-11-25T10:00:00.000Z', '2026-12-02T10:00:00.000Z');

INSERT OR IGNORE INTO work_order_activity (id, work_order_id, action, from_status, to_status, note, performed_by, created_at) VALUES
  ('act-001', 'wo-001', 'CREATED', NULL, 'OPEN', 'Work order logged after O2 valve pressure drift alarm.', 'Dr. Kavita Rao', '2026-12-02T05:00:00.000Z'),
  ('act-002', 'wo-002', 'CREATED', NULL, 'OPEN', 'Crash cart check detected slow capacitor charge time.', 'ICU Charge Nurse', '2026-12-02T07:00:00.000Z'),
  ('act-003', 'wo-002', 'STATUS_CHANGE', 'OPEN', 'ACKNOWLEDGED', 'Dispatched to ICU Crash Cart A.', 'Rajesh Patel', '2026-12-02T07:30:00.000Z'),
  ('act-004', 'wo-002', 'STATUS_CHANGE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'Impedance & discharge board diagnostics underway.', 'Rajesh Patel', '2026-12-02T08:00:00.000Z'),
  ('act-005', 'wo-003', 'CREATED', NULL, 'OPEN', 'Failed pO2 calibration linearity check.', 'ER Lab Lead', '2026-11-30T10:00:00.000Z'),
  ('act-006', 'wo-003', 'STATUS_CHANGE', 'OPEN', 'PENDING_CAPA', 'Unit clinically locked out; awaiting 5-Why CAPA sign-off.', 'Priya Iyer', '2026-11-30T12:24:00.000Z'),
  ('act-007', 'wo-005', 'CREATED', NULL, 'OPEN', 'Quarterly CT PM schedule generated.', 'BME Scheduler', '2026-12-01T10:00:00.000Z'),
  ('act-008', 'wo-005', 'STATUS_CHANGE', 'OPEN', 'ACKNOWLEDGED', 'Vendor engineer confirmed PM window.', 'Sneha Nair', '2026-12-01T16:00:00.000Z'),
  ('act-009', 'wo-009', 'CREATED', NULL, 'OPEN', 'High expiratory resistance alert reported in ICU Bed 01.', 'Dr. Kavita Rao', '2026-11-23T10:00:00.000Z'),
  ('act-010', 'wo-009', 'STATUS_CHANGE', 'OPEN', 'IN_PROGRESS', 'Disassembled expiratory block for valve inspection.', 'Rohan Kulkarni', '2026-11-23T14:48:00.000Z'),
  ('act-011', 'wo-009', 'CAPA_SAVED', 'IN_PROGRESS', 'PENDING_CAPA', '5-Why CAPA CAPA-001 documented and linked.', 'Rajesh Patel', '2026-11-24T00:24:00.000Z'),
  ('act-012', 'wo-009', 'STATUS_CHANGE', 'PENDING_CAPA', 'CLOSED', 'Verified flow sensor calibration and closed work order.', 'Rohan Kulkarni', '2026-11-24T05:12:00.000Z'),
  ('act-013', 'wo-009', 'SIGNED_OFF', 'CLOSED', 'CLOSED', 'Digital BME Head clinical release sign-off recorded.', 'Ananya Sharma (BME Head)', '2026-11-24T07:36:00.000Z');

INSERT OR IGNORE INTO preventive_maintenance_schedules (
  id, asset_id, trigger_type, logic_operator, interval_days, interval_hours, interval_cycles,
  threshold_value, threshold_operator, last_completed_at, next_due_at, standard_clause,
  checklist_template_id, assigned_to, status, overdue_block_days
) VALUES
  ('pm-001', 'ast-001', 'MULTI_CONDITION', 'OR', 180, 2000, NULL, 45, '>', '2026-06-10T10:00:00.000Z', '2026-12-07T10:00:00.000Z', 'NABH', 'CHK-VENT-800', 'Rajesh Patel', 'DUE_SOON', 14),
  ('pm-002', 'ast-002', 'CALENDAR', 'OR', 90, NULL, NULL, NULL, NULL, '2026-08-14T10:00:00.000Z', '2026-11-12T10:00:00.000Z', 'JCI', 'CHK-VENT-800', 'Rohan Kulkarni', 'OVERDUE', 14),
  ('pm-003', 'ast-008', 'USE_CYCLES', 'OR', 90, NULL, 5000, NULL, NULL, '2026-09-11T10:00:00.000Z', '2026-12-10T10:00:00.000Z', 'NABH', 'CHK-CT-64', 'Sneha Nair', 'SCHEDULED', 21),
  ('pm-004', 'ast-015', 'MULTI_CONDITION', 'AND', 180, 1500, 600, NULL, NULL, '2026-08-04T10:00:00.000Z', '2027-01-31T10:00:00.000Z', 'TJC', 'CHK-ANAES-500', 'Rohan Kulkarni', 'SCHEDULED', 14),
  ('pm-005', 'ast-004', 'CALENDAR', 'OR', 30, NULL, NULL, NULL, NULL, '2026-11-04T10:00:00.000Z', '2026-12-04T10:00:00.000Z', 'NFPA99', 'CHK-DEFIB-ALS', 'Rajesh Patel', 'DUE_SOON', 7),
  ('pm-006', 'ast-005', 'RUN_HOURS', 'OR', 90, 2000, NULL, NULL, NULL, '2026-09-02T10:00:00.000Z', '2026-12-01T10:00:00.000Z', 'NABH', 'CHK-STD-GEN', 'Rajesh Patel', 'OVERDUE', 14),
  ('pm-007', 'ast-007', 'CALENDAR', 'OR', 180, NULL, NULL, NULL, NULL, '2026-06-21T10:00:00.000Z', '2026-12-18T10:00:00.000Z', 'JCI', 'CHK-STD-GEN', 'Sneha Nair', 'SCHEDULED', 14),
  ('pm-008', 'ast-019', 'USE_CYCLES', 'OR', 90, NULL, 1000, NULL, NULL, '2026-09-25T10:00:00.000Z', '2026-12-24T10:00:00.000Z', 'CDSCO', 'CHK-STD-GEN', 'Rajesh Patel', 'SCHEDULED', 14);

INSERT OR IGNORE INTO calibrations (
  id, asset_id, protocol_id, performed_by, performed_at, next_due_at,
  pre_reading, post_reading, tolerance_min, tolerance_max, unit, result,
  reference_standard, certificate_url, external_lab_id, external_lab_name,
  lab_accreditation_no, lab_certificate_no, certificate_file_name,
  is_clinically_blocked, blocked_at, unblocked_at
) VALUES
  ('cal-001', 'ast-001', 'PROTO-VENT-FLOW', 'Priya Iyer (NABL)', '2026-08-04T10:00:00.000Z', '2027-08-04T10:00:00.000Z', 500.0, 501.2, 485.0, 515.0, 'mL', 'PASS', 'Fluke Biomedical VT900A Gas Flow Analyzer', '/api/v1/calibrations/cal-001/certificate-doc', 'lab-nabl-01', 'MedMetro NABL Calibration Labs', 'CC-2948-NABL', 'NABL-2026-0814', 'cal-001-vent-flow.pdf', 0, NULL, NULL),
  ('cal-002', 'ast-014', 'PROTO-BGA-PO2', 'Priya Iyer (NABL)', '2026-11-30T10:00:00.000Z', '2027-05-31T10:00:00.000Z', 106.4, 106.2, 95.0, 105.0, 'mmHg', 'FAIL', 'NIST SRM 186g Gas Reference Standard', '/api/v1/calibrations/cal-002/certificate-doc', 'lab-nabl-01', 'MedMetro NABL Calibration Labs', 'CC-2948-NABL', 'NABL-2026-1192', 'cal-002-bga-po2-fail.pdf', 1, '2026-11-30T10:00:00.000Z', NULL),
  ('cal-003', 'ast-003', 'PROTO-NIBP-SIM', 'Rajesh Patel', '2025-12-12T10:00:00.000Z', '2026-12-12T10:00:00.000Z', 120.0, 120.5, 117.0, 123.0, 'mmHg', 'PASS', 'Fluke ProSim 8 Vital Signs Simulator', '/api/v1/calibrations/cal-003/certificate-doc', NULL, NULL, NULL, NULL, 'cal-003-nibp-cert.pdf', 0, NULL, NULL),
  ('cal-004', 'ast-005', 'PROTO-INF-RATE', 'Priya Iyer (NABL)', '2025-12-08T10:00:00.000Z', '2026-12-08T10:00:00.000Z', 100.0, 100.4, 98.0, 102.0, 'mL/hr', 'PASS', 'Fluke IDA-5 Infusion Device Analyzer', '/api/v1/calibrations/cal-004/certificate-doc', 'lab-nabl-01', 'MedMetro NABL Calibration Labs', 'CC-2948-NABL', 'NABL-2025-4410', 'cal-004-infusion-cert.pdf', 0, NULL, NULL);

INSERT OR IGNORE INTO contracts (
  id, vendor_id, hospital_id, contract_type, start_date, end_date, response_time_hours,
  visit_frequency, covered_asset_ids, contract_value, payment_terms, status, renewal_reminder_sent_at, visit_log
) VALUES
  ('ctr-001', 'vend-01', 'hosp-01', 'CMC', '2025-12-15T00:00:00.000Z', '2026-12-26T10:00:00.000Z', 4, 'Quarterly Preventive + Unlimited Breakdown', '["ast-001","ast-002","ast-015"]', 1450000, 'Quarterly in arrears', 'EXPIRING', '2026-11-26T10:00:00.000Z', '[{"date":"2026-09-14","engineer":"Rohan Kulkarni","notes":"Q3 ventilator PM & O2 cell replacement completed"},{"date":"2026-11-23","engineer":"Rohan Kulkarni","notes":"Emergency valve inspection on Evita V800 #1"}]'),
  ('ctr-002', 'vend-02', 'hosp-01', 'AMC', '2026-03-01T00:00:00.000Z', '2027-07-30T10:00:00.000Z', 6, 'Bi-Annual Comprehensive Inspection', '["ast-007","ast-008","ast-011","ast-012"]', 3680000, 'Annual advance 50% / 50% mid-term', 'ACTIVE', NULL, '[{"date":"2026-08-20","engineer":"Sneha Nair","notes":"Revolution EVO CT tube heat exchanger service"}]');

INSERT OR IGNORE INTO compliance_records (
  id, hospital_id, standard, clause_id, clause_name, required_evidence, evidence_linked, gap_summary, status, evidence_work_order_ids, evidence_calibration_ids, last_checked_at
) VALUES
  ('comp-001', 'hosp-01', 'NABH', '3.7', 'Medical Equipment PM', 'PM records last 12 months', '15 of 20 linked', '2 overdue schedules (Ventilator #2 & Syringe Pump #1)', 'PENDING', '["wo-001","wo-005"]', '[]', '2026-12-02T10:00:00.000Z'),
  ('comp-002', 'hosp-01', 'NABH', '3.8', 'Calibration Traceability', 'Calibration certs', '2 devices blocked', 'ast-014 pO2 linearity fail & ast-002 lockout active', 'GAP', '["wo-003"]', '["cal-002"]', '2026-12-02T10:00:00.000Z'),
  ('comp-003', 'hosp-01', 'NABH', 'FMS.4.a', 'Life-support equipment inventory & risk scoring', 'UMDNS/ECRI risk scores & closed WOs', '20 of 20 scored', 'None — 100% life-support fleet scored', 'COMPLIANT', '["wo-009"]', '["cal-001"]', '2026-12-02T10:00:00.000Z'),
  ('comp-004', 'hosp-01', 'JCI', 'FMS.4', 'Life Safety Maintenance', 'Life support PM evidence', 'All linked', 'None — inspection & PM cadence verified', 'COMPLIANT', '["wo-005","wo-009"]', '["cal-001"]', '2026-12-02T10:00:00.000Z'),
  ('comp-005', 'hosp-01', 'JCI', 'FMS.8.1', 'Clinical lockout of failed or overdue calibration equipment', 'Automated lockout tagout & BME Head alerts', 'All linked', 'None — automated lockout verified on ast-014 & ast-002', 'COMPLIANT', '["wo-003"]', '["cal-002"]', '2026-12-02T10:00:00.000Z'),
  ('comp-006', 'hosp-01', 'TJC', 'EC.02.04.03', 'High-risk life-support 100% completion rate verification', '100% high-risk PM sign-offs & 200J check', '14 of 16 verified', 'Defibrillator WO-002 CAPA & repair awaiting closure', 'PENDING', '["wo-002"]', '["cal-003"]', '2026-12-02T10:00:00.000Z'),
  ('comp-007', 'hosp-01', 'CDSCO', 'MDR 2017', 'Device Register', 'UMDNS/ECRI reg.', '20 devices', 'None — 20 active devices registered with UMDNS/ECRI', 'COMPLIANT', '["wo-009","wo-010"]', '[]', '2026-12-02T10:00:00.000Z'),
  ('comp-008', 'hosp-01', 'CDSCO', 'MD-Rule-41', 'Electrical safety & leakage current verification', 'IEC 60601 leakage current test logs (<100 uA)', '18 of 20 verified', 'ECG Cart WO-008 CAPA closure pending final sign-off', 'PENDING', '["wo-008"]', '[]', '2026-12-02T10:00:00.000Z');

INSERT OR IGNORE INTO notifications (id, title, message, severity, channel, target_role, entity_type, entity_id, read, created_at) VALUES
  ('notif-001', 'SLA Breached — Level 2 Escalation', 'WO-001 (ICU Mechanical Ventilator #2) exceeded SLA window by 1h. Escalated to BME Head.', 'CRITICAL', 'IN_APP', 'ALL', 'work_order', 'wo-001', 0, '2026-12-02T09:00:00.000Z'),
  ('notif-002', 'Clinical Lockout Triggered', 'Point-of-Care Blood Gas Analyzer (SN-RAB-7021) failed pO2 calibration and has been clinically blocked.', 'CRITICAL', 'WHATSAPP', 'ALL', 'calibration', 'cal-002', 0, '2026-11-30T10:00:00.000Z'),
  ('notif-003', 'PM Due in 5 Days', 'ICU Mechanical Ventilator #1 multi-condition PM is due in 5 days.', 'WARNING', 'EMAIL', 'ALL', 'pm', 'pm-001', 0, '2026-12-02T06:00:00.000Z'),
  ('notif-004', 'Contract Expiring in 24 Days', 'Dräger MedTech CMC (CTR-001) expires in 24 days. Renewal workflow pending.', 'WARNING', 'EMAIL', 'BME_HEAD', 'contract', 'ctr-001', 0, '2026-12-01T10:00:00.000Z'),
  ('notif-005', 'Calibration Due in 10 Days', 'Multiparameter Patient Monitor #1 calibration due in 10 days.', 'INFO', 'PUSH', 'ALL', 'calibration', 'cal-003', 1, '2026-12-01T10:00:00.000Z');

INSERT OR IGNORE INTO scheduled_reports (id, name, module, frequency, recipients, format, last_run_at, created_at) VALUES
  ('rep-001', 'Monthly NABH Biomedical Compliance & MTTR Executive Summary', 'COMPLIANCE_AUDIT', 'MONTHLY', 'bme.head@sunmedx.org, admin.exec@sunmedx.org', 'PDF', '2026-11-17T10:00:00.000Z', '2026-10-18T10:00:00.000Z'),
  ('rep-002', 'Weekly Vendor SLA & Open Critical Work Orders Digest', 'VENDOR_SLA', 'WEEKLY', 'bme.head@sunmedx.org', 'CSV', '2026-11-29T10:00:00.000Z', '2026-11-02T10:00:00.000Z');

INSERT OR IGNORE INTO subscription_plans (id, code, name, monthly_price_inr, monthly_price_usd, max_assets, max_users, white_label_enabled, features, active) VALUES
  ('plan-starter', 'STARTER_CLINIC', 'Starter Clinic', 12500, 149, 150, 10, 0, '["UMDNS Asset Registry","Work Orders & QR Tags","Calendar PM Schedules"]', 1),
  ('plan-pro', 'HOSPITAL_PRO', 'Tertiary Hospital Pro', 39000, 449, 750, 40, 1, '["NABL Calibration Lockout","5-Why CAPA Gates","NABH / JCI Audit Binder","Custom Logo & Colors"]', 1),
  ('plan-enterprise', 'ENTERPRISE_NETWORK', 'Multi-Hospital Enterprise', 85000, 999, 3500, 150, 1, '["All Compliance Standards","Vendor AMC/CMC SLA Portal","OpenAPI & HL7 Sync","Custom Domain White-Label"]', 1),
  ('plan-whitelabel', 'WHITE_LABEL_OEM', 'White-Label Partner', 145000, 1799, 10000, 500, 1, '["Full White-Label Domain","Unlimited Role Policies","Dedicated Gateway Billing","Priority Engineering SLA"]', 1);

INSERT OR IGNORE INTO payment_gateway_config (id, active_provider, mode, default_currency, razorpay_enabled, stripe_enabled, razorpay_upi_enabled, updated_at)
VALUES ('default', 'BOTH', 'TEST', 'INR', 1, 1, 1, '2026-12-02T10:00:00.000Z');

INSERT OR IGNORE INTO saas_clients (
  id, hospital_id, name, slug, custom_domain, brand_name, brand_subtitle, logo_url,
  primary_color, accent_color, status, plan_id, max_assets, max_users,
  enabled_modules, allowed_roles, converted_from_lead_id, billing_email, renewal_date, created_at, updated_at
) VALUES (
  'client-flagship', 'hosp-01', 'SunMedX Flagship Medical Center', 'flagship-mumbai', 'cmms.sunmedx-flagship.org',
  'SunMedX Flagship', 'Biomedical Engineering CMMS', '', '#211D70', '#D9232E', 'ACTIVE', 'plan-enterprise',
  3500, 150,
  '["ASSETS","WORK_ORDERS","PM","CALIBRATION","CONTRACTS","COMPLIANCE","API_DOCS"]',
  '["BME_HEAD","BME_TECHNICIAN","HOSPITAL_ADMIN","VENDOR","CALIBRATION_LAB"]',
  '', 'bme.head@sunmedx.org', '2027-09-28T10:00:00.000Z', '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z'
);

INSERT OR IGNORE INTO saas_invoices (id, client_id, plan_id, gateway, amount, currency, status, gateway_order_id, checkout_url, paid_at, created_at)
VALUES ('inv-1001', 'client-flagship', 'plan-enterprise', 'RAZORPAY', 85000, 'INR', 'PAID', 'order_rzp_flagship01', '', '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z');
