import { openApiSpec } from '../server/openapi';
import type {
  AccreditationStandard,
  Asset,
  AssetCriticality,
  AssetStatus,
  AuthUser,
  AuthUserTenantBranding,
  Calibration,
  CallChannel,
  CallLog,
  CallLogActivity,
  CallLogStatus,
  CallPriority,
  CapaRecord,
  CmmsModuleKey,
  ComplaintCategory,
  ComplianceRecord,
  ComplianceStatus,
  Contract,
  Department,
  EmailAlertStatus,
  Hospital,
  LeadNote,
  LeadStatus,
  NotificationItem,
  PaymentGatewayConfig,
  PaymentGatewayMode,
  PaymentGatewayProvider,
  PmExecutionRecord,
  PreventiveMaintenanceSchedule,
  SaasClient,
  SaasClientStatus,
  SaasInvoice,
  ScheduledReport,
  SubscriptionPlan,
  UserRole,
  Vendor,
  WorkOrder,
  WorkOrderActivity,
  WorkOrderPhoto,
  WorkOrderStatus,
} from '../types/cmms';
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
  evaluateSlaStatus,
  mapCallPriorityToWoPriority,
} from './cmmsRules';
import { getChecklistStepsForTemplate, isStepOutOfTolerance } from './pmChecklists';

const STORAGE_KEY = 'sunmedx_static_store_v1';

interface StoredUser extends AuthUser {
  passwordHash: string;
  active: boolean;
  createdAt: string;
}

interface DemoRequestRecord {
  id: string;
  fullName: string;
  workEmail: string;
  phone: string;
  organization: string;
  role: string;
  fleetSize: string;
  preferredContact: string;
  selectedOptions: string[];
  notes: string;
  status?: LeadStatus;
  assignedTo?: string;
  emailStatus?: EmailAlertStatus;
  emailError?: string;
  convertedClientId?: string;
  demoAccountEmail?: string;
  createdAt: string;
  updatedAt?: string;
}

interface StaticStore {
  version: number;
  workspaceClaimed: boolean;
  hospital: Hospital;
  departments: Department[];
  vendors: Vendor[];
  users: StoredUser[];
  assets: Asset[];
  capas: CapaRecord[];
  workOrders: WorkOrder[];
  activities: WorkOrderActivity[];
  photos: WorkOrderPhoto[];
  pmSchedules: PreventiveMaintenanceSchedule[];
  pmExecutions: PmExecutionRecord[];
  calibrations: Calibration[];
  contracts: Contract[];
  complianceRecords: ComplianceRecord[];
  notifications: NotificationItem[];
  scheduledReports: ScheduledReport[];
  demoRequests: DemoRequestRecord[];
  demoRequestNotes: LeadNote[];
  subscriptionPlans: SubscriptionPlan[];
  saasClients: SaasClient[];
  paymentGatewayConfig: PaymentGatewayConfig;
  saasInvoices: SaasInvoice[];
  callLogs: CallLog[];
  callLogActivities: CallLogActivity[];
}

export class StaticApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let memoryStore: StaticStore | null = null;

function randomId(prefix: string): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}-${hex.slice(0, 6)}`;
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Synchronous fallback only for insecure non-HTTPS environments lacking SubtleCrypto
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomId('salt');
  const digest = await sha256Hex(`${salt}:${password}`);
  return `${salt}:${digest}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.includes(':')) return false;
  const idx = storedHash.indexOf(':');
  const salt = storedHash.slice(0, idx);
  const expected = storedHash.slice(idx + 1);
  if (!salt || !expected) return false;
  const actual = await sha256Hex(`${salt}:${password}`);
  return actual === expected;
}

function encodeToken(user: StoredUser): string {
  const payload = JSON.stringify({ id: user.id, role: user.role, iat: Date.now() });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `static.${btoa(binary)}`;
}

function decodeToken(token: string | null): { id: string; role: UserRole } | null {
  if (!token || !token.startsWith('static.')) return null;
  try {
    const b64 = token.slice('static.'.length);
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as { id?: string; role?: UserRole };
    if (!parsed.id || !parsed.role) return null;
    return { id: parsed.id, role: parsed.role };
  } catch {
    return null;
  }
}

function makeEvidenceSvg(title: string, code: string, metric: string, accent: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(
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
}

function createInitialStore(): StaticStore {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const isoOffsetDays = (days: number) => new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
  const isoOffsetHours = (hours: number) => new Date(nowMs + hours * 60 * 60 * 1000).toISOString();

  const hospital: Hospital = {
    id: 'hosp-01',
    name: 'SunMedX Flagship Medical Center',
    code: 'SMX-MUM-01',
    city: 'Mumbai',
  };

  const departments: Department[] = [
    { id: 'dept-icu', hospitalId: 'hosp-01', name: 'ICU & Critical Care', floor: 'Floor 4, East Wing', headName: 'Dr. Kavita Rao' },
    { id: 'dept-img', hospitalId: 'hosp-01', name: 'Diagnostic Imaging', floor: 'Floor 1, West Wing', headName: 'Dr. Arjun Deshmukh' },
    { id: 'dept-ot', hospitalId: 'hosp-01', name: 'Operating Theatre Complex', floor: 'Floor 3, Central Block', headName: 'Dr. Meera Iyer' },
  ];

  const vendors: Vendor[] = [
    {
      id: 'vend-01',
      name: 'Dräger MedTech India Services',
      contactName: 'Rohan Kulkarni',
      email: 'service@draeger-amc.com',
      phone: '+91 22 4092 1800',
      address: 'Andheri East, Mumbai 400093',
      performanceScore: 94.2,
      avgResponseTime: 1.8,
      firstTimeFixRate: 91.5,
      slaComplianceRate: 96.0,
      portalAccess: true,
    },
    {
      id: 'vend-02',
      name: 'GE Healthcare Precision Care',
      contactName: 'Sneha Nair',
      email: 'support@ge-precision.in',
      phone: '+91 22 6120 4400',
      address: 'BKC Tower B, Mumbai 400051',
      performanceScore: 87.6,
      avgResponseTime: 3.4,
      firstTimeFixRate: 84.0,
      slaComplianceRate: 89.5,
      portalAccess: true,
    },
  ];

  const users: StoredUser[] = [
    { id: 'usr-super', email: 'admin@sunmedx.org', name: 'Workspace Super Admin', role: 'SUPER_ADMIN', departmentId: null, vendorId: null, passwordHash: '', active: true, createdAt: nowIso },
    { id: 'usr-head', email: 'bme.head@sunmedx.org', name: 'Ananya Sharma (BME Head)', role: 'BME_HEAD', departmentId: null, vendorId: null, passwordHash: '', active: true, createdAt: nowIso },
    { id: 'usr-tech', email: 'tech@sunmedx.org', name: 'Rajesh Patel (Sr. BME Tech)', role: 'BME_TECHNICIAN', departmentId: 'dept-icu', vendorId: null, passwordHash: '', active: true, createdAt: nowIso },
    { id: 'usr-admin', email: 'admin.exec@sunmedx.org', name: 'Dr. Suresh Menon (Medical Dir.)', role: 'HOSPITAL_ADMIN', departmentId: null, vendorId: null, passwordHash: '', active: true, createdAt: nowIso },
    { id: 'usr-vendor', email: 'service@draeger-amc.com', name: 'Rohan Kulkarni (Dräger AMC)', role: 'VENDOR', departmentId: null, vendorId: 'vend-01', passwordHash: '', active: true, createdAt: nowIso },
    { id: 'usr-lab', email: 'lab@nabl-cal.org', name: 'Priya Iyer (NABL Calibration Lab)', role: 'CALIBRATION_LAB', departmentId: null, vendorId: null, passwordHash: '', active: true, createdAt: nowIso },
  ];

  const rawAssets: Array<[
    string, string, string, string, string, string, string, string,
    AssetCriticality, string, string, string, number, number, string, string, AssetStatus, number, number, number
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

  const assets: Asset[] = rawAssets.map((a) => ({
    id: a[0],
    hospitalId: 'hosp-01',
    departmentId: a[1],
    name: a[2],
    make: a[3],
    model: a[4],
    serialNumber: a[5],
    umdnsCode: a[6],
    ecriCode: a[7],
    criticality: a[8],
    purchaseDate: a[9],
    installationDate: a[10],
    warrantyExpiry: a[11],
    expectedLifespanYears: a[12],
    purchaseCost: a[13],
    currentLocation: a[14],
    firmwareVersion: a[15],
    status: a[16],
    qrCodeUrl: `/assets/${a[0]}/qr`,
    rfidTag: `RFID-${a[0].toUpperCase()}`,
    riskScore: a[17],
    runHours: a[18],
    useCycles: a[19],
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  const capas: CapaRecord[] = [
    {
      id: 'capa-001',
      workOrderId: 'wo-009',
      rootCauseWhy1: 'Expiratory flow sensor diaphragm accumulated moisture condensation.',
      rootCauseWhy2: 'Heated humidifier trap was overdue for cartridge replacement.',
      rootCauseWhy3: 'Shift handover checklist missed water-trap inspection step.',
      rootCauseWhy4: 'ICU nursing intake card lacked visual moisture alert.',
      rootCauseWhy5: 'Standard operating protocol required automated PM cycle reminder.',
      correctiveAction: 'Replaced heated expiratory valve assembly and updated ICU daily ventilator pre-check sheet.',
      actionOwner: 'Rajesh Patel',
      actionDueDate: isoOffsetDays(-3),
      actionStatus: 'VERIFIED',
      effectivenessCheckDue: isoOffsetDays(10),
      effectivenessVerifiedAt: isoOffsetDays(-1),
      effectivenessResult: 'Zero recurrence across 140 ventilator run-hours',
      createdAt: isoOffsetDays(-8),
      updatedAt: isoOffsetDays(-1),
    },
    {
      id: 'capa-002',
      workOrderId: 'wo-010',
      rootCauseWhy1: 'High-pressure steam door gasket hardened after 9,500 thermal cycles.',
      rootCauseWhy2: 'Annual gasket durometer check was deferred during CSSD expansion.',
      rootCauseWhy3: 'CSSD thermal log did not flag cumulative cycle count threshold.',
      rootCauseWhy4: 'PM trigger relied solely on calendar interval instead of cycle counter.',
      rootCauseWhy5: 'Equipment lifecycle SOP lacked automated dual-trigger PM alerts.',
      correctiveAction: 'Installed OEM silicone door seal kit and validated Bowie-Dick vacuum leak test.',
      actionOwner: 'Ananya Sharma',
      actionDueDate: isoOffsetDays(-2),
      actionStatus: 'COMPLETED',
      effectivenessCheckDue: isoOffsetDays(5),
      effectivenessVerifiedAt: null,
      effectivenessResult: null,
      createdAt: isoOffsetDays(-6),
      updatedAt: isoOffsetDays(-2),
    },
  ];

  const workOrders: WorkOrder[] = [
    {
      id: 'wo-001', assetId: 'ast-002', hospitalId: 'hosp-01', type: 'CORRECTIVE', priority: 'CRITICAL', status: 'OPEN',
      reportedBy: 'Dr. Kavita Rao', assignedTo: 'Rajesh Patel', reportedAt: isoOffsetHours(-5), acknowledgedAt: null, closedAt: null,
      faultDescription: 'O2 proportional valve pressure drift alarm during self-test; unit isolated from ICU Bed 02.',
      findings: null, partsUsed: null, laborHours: 0, slaDeadline: isoOffsetHours(-1), escalationLevel: 2,
      capaRequired: true, capaId: null, vendorId: 'vend-01', signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetHours(-5), updatedAt: nowIso,
    },
    {
      id: 'wo-002', assetId: 'ast-004', hospitalId: 'hosp-01', type: 'CORRECTIVE', priority: 'CRITICAL', status: 'IN_PROGRESS',
      reportedBy: 'ICU Charge Nurse', assignedTo: 'Rajesh Patel', reportedAt: isoOffsetHours(-3), acknowledgedAt: isoOffsetHours(-2.5), closedAt: null,
      faultDescription: 'Defibrillator capacitor charge cycle exceeded 8 seconds during daily crash cart check.',
      findings: 'Testing high-voltage energy discharge board and battery pack impedance.',
      partsUsed: JSON.stringify([{ name: 'Zoll 10.8V Li-Ion Battery Pack', qty: 1, cost: 18500 }]),
      laborHours: 1.5, slaDeadline: isoOffsetHours(1), escalationLevel: 1,
      capaRequired: true, capaId: null, vendorId: null, signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetHours(-3), updatedAt: nowIso,
    },
    {
      id: 'wo-003', assetId: 'ast-014', hospitalId: 'hosp-01', type: 'CALIBRATION', priority: 'HIGH', status: 'PENDING_CAPA',
      reportedBy: 'ER Lab Lead', assignedTo: 'Priya Iyer', reportedAt: isoOffsetDays(-2), acknowledgedAt: isoOffsetDays(-1.9), closedAt: null,
      faultDescription: 'Blood gas pO2 channel failed 2-point linearity check (+6.2% bias above tolerance).',
      findings: 'Electrode membrane fouled; unit clinically locked out pending CAPA sign-off.',
      partsUsed: JSON.stringify([{ name: 'Radiometer pO2 Sensor Cassette Kit', qty: 1, cost: 14200 }]),
      laborHours: 2.0, slaDeadline: isoOffsetDays(-1), escalationLevel: 1,
      capaRequired: true, capaId: null, vendorId: null, signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetDays(-2), updatedAt: nowIso,
    },
    {
      id: 'wo-004', assetId: 'ast-011', hospitalId: 'hosp-01', type: 'CORRECTIVE', priority: 'HIGH', status: 'IN_PROGRESS',
      reportedBy: 'Dr. Arjun Deshmukh', assignedTo: 'Sneha Nair', reportedAt: isoOffsetHours(-10), acknowledgedAt: isoOffsetHours(-8), closedAt: null,
      faultDescription: 'Phased-array cardiac probe sector dropout on lower 20 degrees of sector.',
      findings: 'Transducer cable strain relief intermittent; vendor diagnostic active.', partsUsed: null,
      laborHours: 2.5, slaDeadline: isoOffsetHours(14), escalationLevel: 0,
      capaRequired: false, capaId: null, vendorId: 'vend-02', signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetHours(-10), updatedAt: nowIso,
    },
    {
      id: 'wo-005', assetId: 'ast-008', hospitalId: 'hosp-01', type: 'PREVENTIVE', priority: 'MEDIUM', status: 'ACKNOWLEDGED',
      reportedBy: 'BME Scheduler', assignedTo: 'Sneha Nair', reportedAt: isoOffsetDays(-1), acknowledgedAt: isoOffsetHours(-18), closedAt: null,
      faultDescription: 'Quarterly CT gantry slip-ring cleaning, cooling oil check, and tube mAs verification.',
      findings: null, partsUsed: null, laborHours: 0, slaDeadline: isoOffsetDays(2), escalationLevel: 0,
      capaRequired: false, capaId: null, vendorId: 'vend-02', signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetDays(-1), updatedAt: nowIso,
    },
    {
      id: 'wo-006', assetId: 'ast-015', hospitalId: 'hosp-01', type: 'INSPECTION', priority: 'HIGH', status: 'OPEN',
      reportedBy: 'Dr. Meera Iyer', assignedTo: 'Rohan Kulkarni', reportedAt: isoOffsetHours(-6), acknowledgedAt: null, closedAt: null,
      faultDescription: 'Pre-OT safety inspection: low-flow breathing circuit leak rate 65 mL/min.',
      findings: null, partsUsed: null, laborHours: 0, slaDeadline: isoOffsetHours(6), escalationLevel: 0,
      capaRequired: false, capaId: null, vendorId: 'vend-01', signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetHours(-6), updatedAt: nowIso,
    },
    {
      id: 'wo-007', assetId: 'ast-006', hospitalId: 'hosp-01', type: 'CORRECTIVE', priority: 'MEDIUM', status: 'OPEN',
      reportedBy: 'ICU Dialysis Nurse', assignedTo: 'Rajesh Patel', reportedAt: isoOffsetHours(-4), acknowledgedAt: null, closedAt: null,
      faultDescription: 'Effluent scale drift warning on CRRT scale #2 during priming sequence.',
      findings: null, partsUsed: null, laborHours: 0, slaDeadline: isoOffsetHours(22), escalationLevel: 0,
      capaRequired: false, capaId: null, vendorId: null, signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetHours(-4), updatedAt: nowIso,
    },
    {
      id: 'wo-008', assetId: 'ast-012', hospitalId: 'hosp-01', type: 'PREVENTIVE', priority: 'LOW', status: 'PENDING_CAPA',
      reportedBy: 'Cardiology Tech', assignedTo: 'Rajesh Patel', reportedAt: isoOffsetDays(-4), acknowledgedAt: isoOffsetDays(-3.8), closedAt: null,
      faultDescription: 'Annual electrical safety & leakage current check exceeded 95 uA chassis limit.',
      findings: 'Replaced frayed mains hospital-grade plug; awaiting CAPA documentation.',
      partsUsed: JSON.stringify([{ name: 'Hospital-Grade IEC C13 Power Cord', qty: 1, cost: 2400 }]),
      laborHours: 1.0, slaDeadline: isoOffsetDays(-1), escalationLevel: 1,
      capaRequired: true, capaId: null, vendorId: null, signedOffBy: null, signedOffAt: null, supervisorApprovedBy: null,
      createdAt: isoOffsetDays(-4), updatedAt: nowIso,
    },
    {
      id: 'wo-009', assetId: 'ast-001', hospitalId: 'hosp-01', type: 'CORRECTIVE', priority: 'CRITICAL', status: 'CLOSED',
      reportedBy: 'Dr. Kavita Rao', assignedTo: 'Rohan Kulkarni', reportedAt: isoOffsetDays(-9), acknowledgedAt: isoOffsetDays(-8.9), closedAt: isoOffsetDays(-8.2),
      faultDescription: 'High expiratory resistance alert during weaning mode.',
      findings: 'Replaced expiratory valve diaphragm & recalibrated flow sensor.',
      partsUsed: JSON.stringify([{ name: 'Dräger Expiratory Valve Diaphragm Kit', qty: 1, cost: 9800 }]),
      laborHours: 3.5, slaDeadline: isoOffsetDays(-8.5), escalationLevel: 0,
      capaRequired: true, capaId: 'capa-001', vendorId: 'vend-01', signedOffBy: 'Rohan Kulkarni', signedOffAt: isoOffsetDays(-8.1), supervisorApprovedBy: 'Ananya Sharma (BME Head)',
      createdAt: isoOffsetDays(-9), updatedAt: nowIso,
    },
    {
      id: 'wo-010', assetId: 'ast-019', hospitalId: 'hosp-01', type: 'CORRECTIVE', priority: 'HIGH', status: 'CLOSED',
      reportedBy: 'CSSD Supervisor', assignedTo: 'Rajesh Patel', reportedAt: isoOffsetDays(-7), acknowledgedAt: isoOffsetDays(-6.8), closedAt: isoOffsetDays(-5.5),
      faultDescription: 'Chamber vacuum leak test failed at -0.82 bar.',
      findings: 'Replaced chamber door silicone gasket and verified 3 biological spore runs.',
      partsUsed: JSON.stringify([
        { name: 'Getinge Silicone Door Seal Gasket', qty: 1, cost: 16500 },
        { name: 'Bowie-Dick Test Pack', qty: 3, cost: 450 },
      ]),
      laborHours: 4.0, slaDeadline: isoOffsetDays(-6), escalationLevel: 0,
      capaRequired: true, capaId: 'capa-002', vendorId: null, signedOffBy: 'Rajesh Patel', signedOffAt: isoOffsetDays(-5.4), supervisorApprovedBy: 'Ananya Sharma (BME Head)',
      createdAt: isoOffsetDays(-7), updatedAt: nowIso,
    },
  ];

  const activities: WorkOrderActivity[] = [
    { id: 'act-001', workOrderId: 'wo-001', action: 'CREATED', fromStatus: null, toStatus: 'OPEN', note: 'Work order logged after O2 valve pressure drift alarm.', performedBy: 'Dr. Kavita Rao', createdAt: isoOffsetHours(-5) },
    { id: 'act-002', workOrderId: 'wo-002', action: 'CREATED', fromStatus: null, toStatus: 'OPEN', note: 'Crash cart check detected slow capacitor charge time.', performedBy: 'ICU Charge Nurse', createdAt: isoOffsetHours(-3) },
    { id: 'act-003', workOrderId: 'wo-002', action: 'STATUS_CHANGE', fromStatus: 'OPEN', toStatus: 'ACKNOWLEDGED', note: 'Dispatched to ICU Crash Cart A.', performedBy: 'Rajesh Patel', createdAt: isoOffsetHours(-2.5) },
    { id: 'act-004', workOrderId: 'wo-002', action: 'STATUS_CHANGE', fromStatus: 'ACKNOWLEDGED', toStatus: 'IN_PROGRESS', note: 'Impedance & discharge board diagnostics underway.', performedBy: 'Rajesh Patel', createdAt: isoOffsetHours(-2) },
    { id: 'act-005', workOrderId: 'wo-003', action: 'CREATED', fromStatus: null, toStatus: 'OPEN', note: 'Failed pO2 calibration linearity check.', performedBy: 'ER Lab Lead', createdAt: isoOffsetDays(-2) },
    { id: 'act-006', workOrderId: 'wo-003', action: 'STATUS_CHANGE', fromStatus: 'OPEN', toStatus: 'PENDING_CAPA', note: 'Unit clinically locked out; awaiting 5-Why CAPA sign-off.', performedBy: 'Priya Iyer', createdAt: isoOffsetDays(-1.9) },
    { id: 'act-007', workOrderId: 'wo-005', action: 'CREATED', fromStatus: null, toStatus: 'OPEN', note: 'Quarterly CT PM schedule generated.', performedBy: 'BME Scheduler', createdAt: isoOffsetDays(-1) },
    { id: 'act-008', workOrderId: 'wo-005', action: 'STATUS_CHANGE', fromStatus: 'OPEN', toStatus: 'ACKNOWLEDGED', note: 'Vendor engineer confirmed PM window.', performedBy: 'Sneha Nair', createdAt: isoOffsetHours(-18) },
    { id: 'act-009', workOrderId: 'wo-009', action: 'CREATED', fromStatus: null, toStatus: 'OPEN', note: 'High expiratory resistance alert reported in ICU Bed 01.', performedBy: 'Dr. Kavita Rao', createdAt: isoOffsetDays(-9) },
    { id: 'act-010', workOrderId: 'wo-009', action: 'STATUS_CHANGE', fromStatus: 'OPEN', toStatus: 'IN_PROGRESS', note: 'Disassembled expiratory block for valve inspection.', performedBy: 'Rohan Kulkarni', createdAt: isoOffsetDays(-8.8) },
    { id: 'act-011', workOrderId: 'wo-009', action: 'CAPA_SAVED', fromStatus: 'IN_PROGRESS', toStatus: 'PENDING_CAPA', note: '5-Why CAPA CAPA-001 documented and linked.', performedBy: 'Rajesh Patel', createdAt: isoOffsetDays(-8.4) },
    { id: 'act-012', workOrderId: 'wo-009', action: 'STATUS_CHANGE', fromStatus: 'PENDING_CAPA', toStatus: 'CLOSED', note: 'Verified flow sensor calibration and closed work order.', performedBy: 'Rohan Kulkarni', createdAt: isoOffsetDays(-8.2) },
    { id: 'act-013', workOrderId: 'wo-009', action: 'SIGNED_OFF', fromStatus: 'CLOSED', toStatus: 'CLOSED', note: 'Digital BME Head clinical release sign-off recorded.', performedBy: 'Ananya Sharma (BME Head)', createdAt: isoOffsetDays(-8.1) },
  ];

  const photos: WorkOrderPhoto[] = [
    { id: 'pho-001', workOrderId: 'wo-001', caption: 'O2 proportional valve pressure trace (+14% drift)', imageUrl: makeEvidenceSvg('O2 Valve Drift Waveform', 'WO-001 · SN-EV8-4402', 'Peak Drift: +14.2 cmH2O · Self-Test Fail', '#E11D48'), uploadedBy: 'Rajesh Patel', createdAt: isoOffsetHours(-4.5) },
    { id: 'pho-002', workOrderId: 'wo-001', caption: 'Clinical Lockout Tag applied at ICU Bed 02', imageUrl: makeEvidenceSvg('ICU Bed 02 Isolation Tag', 'LOCKOUT · NABH FMS.8.1', 'Device Isolated · Tagged Out of Service', '#F59E0B'), uploadedBy: 'Dr. Kavita Rao', createdAt: isoOffsetHours(-4.2) },
    { id: 'pho-003', workOrderId: 'wo-002', caption: 'Defibrillator 200J discharge waveform capture', imageUrl: makeEvidenceSvg('200J Capacitor Charge Curve', 'WO-002 · SN-ZRS-3310', 'Charge Time: 8.6s (Threshold <= 7.0s)', '#F97316'), uploadedBy: 'Rajesh Patel', createdAt: isoOffsetHours(-2.1) },
    { id: 'pho-004', workOrderId: 'wo-009', caption: 'Post-repair expiratory flow verification pass', imageUrl: makeEvidenceSvg('Flow Sensor Post-Repair Pass', 'WO-009 · SN-EV8-4401', 'Resistance: 1.8 cmH2O/L/s · PASS', '#1D9E75'), uploadedBy: 'Rohan Kulkarni', createdAt: isoOffsetDays(-8.2) },
  ];

  const pmSchedules: PreventiveMaintenanceSchedule[] = [
    { id: 'pm-001', assetId: 'ast-001', triggerType: 'MULTI_CONDITION', logicOperator: 'OR', intervalDays: 180, intervalHours: 2000, intervalCycles: null, thresholdValue: 45, thresholdOperator: '>', lastCompletedAt: isoOffsetDays(-175), nextDueAt: isoOffsetDays(5), standardClause: 'NABH', checklistTemplateId: 'CHK-VENT-800', assignedTo: 'Rajesh Patel', status: 'DUE_SOON', overdueBlockDays: 14, lastChecklistNotes: null },
    { id: 'pm-002', assetId: 'ast-002', triggerType: 'CALENDAR', logicOperator: 'OR', intervalDays: 90, intervalHours: null, intervalCycles: null, thresholdValue: null, thresholdOperator: null, lastCompletedAt: isoOffsetDays(-110), nextDueAt: isoOffsetDays(-20), standardClause: 'JCI', checklistTemplateId: 'CHK-VENT-800', assignedTo: 'Rohan Kulkarni', status: 'OVERDUE', overdueBlockDays: 14, lastChecklistNotes: null },
    { id: 'pm-003', assetId: 'ast-008', triggerType: 'USE_CYCLES', logicOperator: 'OR', intervalDays: 90, intervalHours: null, intervalCycles: 5000, thresholdValue: null, thresholdOperator: null, lastCompletedAt: isoOffsetDays(-82), nextDueAt: isoOffsetDays(8), standardClause: 'NABH', checklistTemplateId: 'CHK-CT-64', assignedTo: 'Sneha Nair', status: 'SCHEDULED', overdueBlockDays: 21, lastChecklistNotes: null },
    { id: 'pm-004', assetId: 'ast-015', triggerType: 'MULTI_CONDITION', logicOperator: 'AND', intervalDays: 180, intervalHours: 1500, intervalCycles: 600, thresholdValue: null, thresholdOperator: null, lastCompletedAt: isoOffsetDays(-120), nextDueAt: isoOffsetDays(60), standardClause: 'TJC', checklistTemplateId: 'CHK-ANAES-500', assignedTo: 'Rohan Kulkarni', status: 'SCHEDULED', overdueBlockDays: 14, lastChecklistNotes: null },
    { id: 'pm-005', assetId: 'ast-004', triggerType: 'CALENDAR', logicOperator: 'OR', intervalDays: 30, intervalHours: null, intervalCycles: null, thresholdValue: null, thresholdOperator: null, lastCompletedAt: isoOffsetDays(-28), nextDueAt: isoOffsetDays(2), standardClause: 'NFPA99', checklistTemplateId: 'CHK-DEFIB-ALS', assignedTo: 'Rajesh Patel', status: 'DUE_SOON', overdueBlockDays: 7, lastChecklistNotes: null },
    { id: 'pm-006', assetId: 'ast-005', triggerType: 'RUN_HOURS', logicOperator: 'OR', intervalDays: 90, intervalHours: 2000, intervalCycles: null, thresholdValue: null, thresholdOperator: null, lastCompletedAt: isoOffsetDays(-91), nextDueAt: isoOffsetDays(-1), standardClause: 'NABH', checklistTemplateId: 'CHK-STD-GEN', assignedTo: 'Rajesh Patel', status: 'OVERDUE', overdueBlockDays: 14, lastChecklistNotes: null },
    { id: 'pm-007', assetId: 'ast-007', triggerType: 'CALENDAR', logicOperator: 'OR', intervalDays: 180, intervalHours: null, intervalCycles: null, thresholdValue: null, thresholdOperator: null, lastCompletedAt: isoOffsetDays(-164), nextDueAt: isoOffsetDays(16), standardClause: 'JCI', checklistTemplateId: 'CHK-STD-GEN', assignedTo: 'Sneha Nair', status: 'SCHEDULED', overdueBlockDays: 14, lastChecklistNotes: null },
    { id: 'pm-008', assetId: 'ast-019', triggerType: 'USE_CYCLES', logicOperator: 'OR', intervalDays: 90, intervalHours: null, intervalCycles: 1000, thresholdValue: null, thresholdOperator: null, lastCompletedAt: isoOffsetDays(-68), nextDueAt: isoOffsetDays(22), standardClause: 'CDSCO', checklistTemplateId: 'CHK-STD-GEN', assignedTo: 'Rajesh Patel', status: 'SCHEDULED', overdueBlockDays: 14, lastChecklistNotes: null },
  ];

  const calibrations: Calibration[] = [
    { id: 'cal-001', assetId: 'ast-001', protocolId: 'PROTO-VENT-FLOW', performedBy: 'Priya Iyer (NABL)', performedAt: isoOffsetDays(-120), nextDueAt: isoOffsetDays(245), preReading: 500.0, postReading: 501.2, toleranceMin: 485.0, toleranceMax: 515.0, unit: 'mL', result: 'PASS', referenceStandard: 'Fluke Biomedical VT900A Gas Flow Analyzer', certificateUrl: '/api/v1/calibrations/cal-001/certificate-doc', externalLabId: 'lab-nabl-01', externalLabName: 'MedMetro NABL Calibration Labs', labAccreditationNo: 'CC-2948-NABL', labCertificateNo: 'NABL-2026-0814', certificateFileName: 'cal-001-vent-flow.pdf', isClinicallyBlocked: false, blockedAt: null, unblockedAt: null },
    { id: 'cal-002', assetId: 'ast-014', protocolId: 'PROTO-BGA-PO2', performedBy: 'Priya Iyer (NABL)', performedAt: isoOffsetDays(-2), nextDueAt: isoOffsetDays(180), preReading: 106.4, postReading: 106.2, toleranceMin: 95.0, toleranceMax: 105.0, unit: 'mmHg', result: 'FAIL', referenceStandard: 'NIST SRM 186g Gas Reference Standard', certificateUrl: '/api/v1/calibrations/cal-002/certificate-doc', externalLabId: 'lab-nabl-01', externalLabName: 'MedMetro NABL Calibration Labs', labAccreditationNo: 'CC-2948-NABL', labCertificateNo: 'NABL-2026-1192', certificateFileName: 'cal-002-bga-po2-fail.pdf', isClinicallyBlocked: true, blockedAt: isoOffsetDays(-2), unblockedAt: null },
    { id: 'cal-003', assetId: 'ast-003', protocolId: 'PROTO-NIBP-SIM', performedBy: 'Rajesh Patel', performedAt: isoOffsetDays(-355), nextDueAt: isoOffsetDays(10), preReading: 120.0, postReading: 120.5, toleranceMin: 117.0, toleranceMax: 123.0, unit: 'mmHg', result: 'PASS', referenceStandard: 'Fluke ProSim 8 Vital Signs Simulator', certificateUrl: '/api/v1/calibrations/cal-003/certificate-doc', externalLabId: null, externalLabName: null, labAccreditationNo: null, labCertificateNo: null, certificateFileName: 'cal-003-nibp-cert.pdf', isClinicallyBlocked: false, blockedAt: null, unblockedAt: null },
    { id: 'cal-004', assetId: 'ast-005', protocolId: 'PROTO-INF-RATE', performedBy: 'Priya Iyer (NABL)', performedAt: isoOffsetDays(-359), nextDueAt: isoOffsetDays(6), preReading: 100.0, postReading: 100.4, toleranceMin: 98.0, toleranceMax: 102.0, unit: 'mL/hr', result: 'PASS', referenceStandard: 'Fluke IDA-5 Infusion Device Analyzer', certificateUrl: '/api/v1/calibrations/cal-004/certificate-doc', externalLabId: 'lab-nabl-01', externalLabName: 'MedMetro NABL Calibration Labs', labAccreditationNo: 'CC-2948-NABL', labCertificateNo: 'NABL-2025-4410', certificateFileName: 'cal-004-infusion-cert.pdf', isClinicallyBlocked: false, blockedAt: null, unblockedAt: null },
  ];

  const contracts: Contract[] = [
    {
      id: 'ctr-001',
      vendorId: 'vend-01',
      hospitalId: 'hosp-01',
      contractType: 'CMC',
      startDate: '2025-12-15T00:00:00.000Z',
      endDate: isoOffsetDays(24),
      responseTimeHours: 4,
      visitFrequency: 'Quarterly Preventive + Unlimited Breakdown',
      coveredAssetIds: ['ast-001', 'ast-002', 'ast-015'],
      contractValue: 1450000,
      paymentTerms: 'Quarterly in arrears',
      status: 'EXPIRING',
      renewalReminderSentAt: isoOffsetDays(-6),
      visitLog: [
        { date: '2026-09-14', engineer: 'Rohan Kulkarni', notes: 'Q3 ventilator PM & O2 cell replacement completed' },
        { date: '2026-11-23', engineer: 'Rohan Kulkarni', notes: 'Emergency valve inspection on Evita V800 #1' },
      ],
    },
    {
      id: 'ctr-002',
      vendorId: 'vend-02',
      hospitalId: 'hosp-01',
      contractType: 'AMC',
      startDate: '2026-03-01T00:00:00.000Z',
      endDate: isoOffsetDays(240),
      responseTimeHours: 6,
      visitFrequency: 'Bi-Annual Comprehensive Inspection',
      coveredAssetIds: ['ast-007', 'ast-008', 'ast-011', 'ast-012'],
      contractValue: 3680000,
      paymentTerms: 'Annual advance 50% / 50% mid-term',
      status: 'ACTIVE',
      renewalReminderSentAt: null,
      visitLog: [
        { date: '2026-08-20', engineer: 'Sneha Nair', notes: 'Revolution EVO CT tube heat exchanger service' },
      ],
    },
  ];

  const complianceRecords: ComplianceRecord[] = [
    { id: 'comp-001', hospitalId: 'hosp-01', standard: 'NABH', clauseId: '3.7', clauseName: 'Medical Equipment PM', requiredEvidence: 'PM records last 12 months', evidenceLinked: '15 of 20 linked', gapSummary: '2 overdue schedules (Ventilator #2 & Syringe Pump #1)', status: 'PENDING', evidenceWorkOrderIds: ['wo-001', 'wo-005'], evidenceCalibrationIds: [], lastCheckedAt: nowIso },
    { id: 'comp-002', hospitalId: 'hosp-01', standard: 'NABH', clauseId: '3.8', clauseName: 'Calibration Traceability', requiredEvidence: 'Calibration certs', evidenceLinked: '2 devices blocked', gapSummary: 'ast-014 pO2 linearity fail & ast-002 lockout active', status: 'GAP', evidenceWorkOrderIds: ['wo-003'], evidenceCalibrationIds: ['cal-002'], lastCheckedAt: nowIso },
    { id: 'comp-003', hospitalId: 'hosp-01', standard: 'NABH', clauseId: 'FMS.4.a', clauseName: 'Life-support equipment inventory & risk scoring', requiredEvidence: 'UMDNS/ECRI risk scores & closed WOs', evidenceLinked: '20 of 20 scored', gapSummary: 'None — 100% life-support fleet scored', status: 'COMPLIANT', evidenceWorkOrderIds: ['wo-009'], evidenceCalibrationIds: ['cal-001'], lastCheckedAt: nowIso },
    { id: 'comp-004', hospitalId: 'hosp-01', standard: 'JCI', clauseId: 'FMS.4', clauseName: 'Life Safety Maintenance', requiredEvidence: 'Life support PM evidence', evidenceLinked: 'All linked', gapSummary: 'None — inspection & PM cadence verified', status: 'COMPLIANT', evidenceWorkOrderIds: ['wo-005', 'wo-009'], evidenceCalibrationIds: ['cal-001'], lastCheckedAt: nowIso },
    { id: 'comp-005', hospitalId: 'hosp-01', standard: 'JCI', clauseId: 'FMS.8.1', clauseName: 'Clinical lockout of failed or overdue calibration equipment', requiredEvidence: 'Automated lockout tagout & BME Head alerts', evidenceLinked: 'All linked', gapSummary: 'None — automated lockout verified on ast-014 & ast-002', status: 'COMPLIANT', evidenceWorkOrderIds: ['wo-003'], evidenceCalibrationIds: ['cal-002'], lastCheckedAt: nowIso },
    { id: 'comp-006', hospitalId: 'hosp-01', standard: 'TJC', clauseId: 'EC.02.04.03', clauseName: 'High-risk life-support 100% completion rate verification', requiredEvidence: '100% high-risk PM sign-offs & 200J check', evidenceLinked: '14 of 16 verified', gapSummary: 'Defibrillator WO-002 CAPA & repair awaiting closure', status: 'PENDING', evidenceWorkOrderIds: ['wo-002'], evidenceCalibrationIds: ['cal-003'], lastCheckedAt: nowIso },
    { id: 'comp-007', hospitalId: 'hosp-01', standard: 'CDSCO', clauseId: 'MDR 2017', clauseName: 'Device Register', requiredEvidence: 'UMDNS/ECRI reg.', evidenceLinked: '20 devices', gapSummary: 'None — 20 active devices registered with UMDNS/ECRI', status: 'COMPLIANT', evidenceWorkOrderIds: ['wo-009', 'wo-010'], evidenceCalibrationIds: [], lastCheckedAt: nowIso },
    { id: 'comp-008', hospitalId: 'hosp-01', standard: 'CDSCO', clauseId: 'MD-Rule-41', clauseName: 'Electrical safety & leakage current verification', requiredEvidence: 'IEC 60601 leakage current test logs (<100 uA)', evidenceLinked: '18 of 20 verified', gapSummary: 'ECG Cart WO-008 CAPA closure pending final sign-off', status: 'PENDING', evidenceWorkOrderIds: ['wo-008'], evidenceCalibrationIds: [], lastCheckedAt: nowIso },
  ];

  const notifications: NotificationItem[] = [
    { id: 'notif-001', title: 'SLA Breached — Level 2 Escalation', message: 'WO-001 (ICU Mechanical Ventilator #2) exceeded SLA window by 1h. Escalated to BME Head.', severity: 'CRITICAL', channel: 'IN_APP', targetRole: 'ALL', entityType: 'work_order', entityId: 'wo-001', read: false, createdAt: isoOffsetHours(-1) },
    { id: 'notif-002', title: 'Clinical Lockout Triggered', message: 'Point-of-Care Blood Gas Analyzer (SN-RAB-7021) failed pO2 calibration and has been clinically blocked.', severity: 'CRITICAL', channel: 'WHATSAPP', targetRole: 'ALL', entityType: 'calibration', entityId: 'cal-002', read: false, createdAt: isoOffsetDays(-2) },
    { id: 'notif-003', title: 'PM Due in 5 Days', message: 'ICU Mechanical Ventilator #1 multi-condition PM is due in 5 days.', severity: 'WARNING', channel: 'EMAIL', targetRole: 'ALL', entityType: 'pm', entityId: 'pm-001', read: false, createdAt: isoOffsetHours(-4) },
    { id: 'notif-004', title: 'Contract Expiring in 24 Days', message: 'Dräger MedTech CMC (CTR-001) expires in 24 days. Renewal workflow pending.', severity: 'WARNING', channel: 'EMAIL', targetRole: 'BME_HEAD', entityType: 'contract', entityId: 'ctr-001', read: false, createdAt: isoOffsetDays(-1) },
    { id: 'notif-005', title: 'Calibration Due in 10 Days', message: 'Multiparameter Patient Monitor #1 calibration due in 10 days.', severity: 'INFO', channel: 'PUSH', targetRole: 'ALL', entityType: 'calibration', entityId: 'cal-003', read: true, createdAt: isoOffsetDays(-1) },
  ];

  const scheduledReports: ScheduledReport[] = [
    { id: 'rep-001', name: 'Monthly NABH Biomedical Compliance & MTTR Executive Summary', module: 'COMPLIANCE_AUDIT', frequency: 'MONTHLY', recipients: 'bme.head@sunmedx.org, admin.exec@sunmedx.org', format: 'PDF', lastRunAt: isoOffsetDays(-15), createdAt: isoOffsetDays(-45) },
    { id: 'rep-002', name: 'Weekly Vendor SLA & Open Critical Work Orders Digest', module: 'VENDOR_SLA', frequency: 'WEEKLY', recipients: 'bme.head@sunmedx.org', format: 'CSV', lastRunAt: isoOffsetDays(-3), createdAt: isoOffsetDays(-30) },
  ];

  const defaultPlans: SubscriptionPlan[] = [
    {
      id: 'plan-starter',
      code: 'STARTER',
      name: 'Clinical Starter',
      monthlyPriceInr: 14900,
      monthlyPriceUsd: 199,
      maxAssets: 150,
      maxUsers: 10,
      whiteLabelEnabled: false,
      features: ['Asset & UMDNS Registry', 'Corrective Work Orders', 'Basic PM Calendar'],
      active: true,
    },
    {
      id: 'plan-pro',
      code: 'PRO',
      name: 'Biomedical Pro',
      monthlyPriceInr: 34900,
      monthlyPriceUsd: 449,
      maxAssets: 750,
      maxUsers: 40,
      whiteLabelEnabled: false,
      features: ['5-Why CAPA Enforcement', 'Calibration Clinical Lockout', 'NABH & JCI Compliance Binder'],
      active: true,
    },
    {
      id: 'plan-enterprise',
      code: 'ENTERPRISE',
      name: 'Enterprise Network',
      monthlyPriceInr: 69900,
      monthlyPriceUsd: 899,
      maxAssets: 3000,
      maxUsers: 150,
      whiteLabelEnabled: true,
      features: ['Multi-Hospital Fleet', 'AMC/CMC Vendor Portal', 'Custom Domain + RBAC Policies', 'HL7 / REST API Access'],
      active: true,
    },
    {
      id: 'plan-whitelabel',
      code: 'WHITELABEL',
      name: 'White-Label Partner',
      monthlyPriceInr: 119000,
      monthlyPriceUsd: 1499,
      maxAssets: 10000,
      maxUsers: 500,
      whiteLabelEnabled: true,
      features: ['Full Brand & Logo Override', 'Custom Colors & Domain', 'Dedicated RBAC & SLA Engine', 'Priority Support'],
      active: true,
    },
  ];

  const defaultClients: SaasClient[] = [
    {
      id: 'client-flagship',
      hospitalId: 'hosp-01',
      name: 'SunMedX Flagship Medical Center',
      slug: 'sunmedx-flagship',
      customDomain: 'cmms.sunmedx.org',
      brandName: 'SunMedX Flagship CMMS',
      brandSubtitle: 'Biomedical Engineering Control',
      logoUrl: '',
      primaryColor: '#211D70',
      accentColor: '#D9232E',
      status: 'ACTIVE',
      planId: 'plan-whitelabel',
      planName: 'White-Label Partner',
      maxAssets: 2500,
      maxUsers: 120,
      enabledModules: ['ASSETS', 'WORK_ORDERS', 'PM', 'CALIBRATION', 'CONTRACTS', 'COMPLIANCE', 'API_DOCS'],
      allowedRoles: ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'VENDOR', 'CALIBRATION_LAB'],
      convertedFromLeadId: '',
      billingEmail: 'finance@sunmedx.org',
      renewalDate: isoOffsetDays(26),
      createdAt: isoOffsetDays(-60),
      updatedAt: nowIso,
    },
  ];

  const defaultGatewayConfig: PaymentGatewayConfig = {
    activeProvider: 'BOTH',
    mode: 'TEST',
    defaultCurrency: 'INR',
    razorpayEnabled: true,
    stripeEnabled: true,
    razorpayUpiEnabled: true,
    razorpayConfigured: false,
    stripeConfigured: false,
    razorpayPublishableId: '',
    stripePublishableKey: '',
    updatedAt: nowIso,
  };

  const defaultInvoices: SaasInvoice[] = [
    {
      id: 'inv-1001',
      clientId: 'client-flagship',
      clientName: 'SunMedX Flagship Medical Center',
      planId: 'plan-whitelabel',
      planName: 'White-Label Partner',
      gateway: 'RAZORPAY',
      amount: 119000,
      currency: 'INR',
      status: 'PAID',
      gatewayOrderId: 'order_rzp_seed_1001',
      checkoutUrl: '',
      paidAt: isoOffsetDays(-4),
      createdAt: isoOffsetDays(-4),
    },
  ];

  return {
    version: 1,
    workspaceClaimed: false,
    hospital,
    departments,
    vendors,
    users,
    assets,
    capas,
    workOrders,
    activities,
    photos,
    pmSchedules,
    pmExecutions: [],
    calibrations,
    contracts,
    complianceRecords,
    notifications,
    scheduledReports,
    demoRequests: [],
    demoRequestNotes: [],
    subscriptionPlans: defaultPlans,
    saasClients: defaultClients,
    paymentGatewayConfig: defaultGatewayConfig,
    saasInvoices: defaultInvoices,
    ...createSeedCallLogsAndActivities(),
  };
}

function createSeedCallLogsAndActivities(): {
  callLogs: CallLog[];
  callLogActivities: CallLogActivity[];
} {
  const liveNow = Date.now();
  const relMinutes = (mins: number) => new Date(liveNow + mins * 60_000).toISOString();
  const relHours = (hrs: number) => new Date(liveNow + hrs * 3_600_000).toISOString();
  const relDays = (days: number) => new Date(liveNow + days * 86_400_000).toISOString();

  const callLogs: CallLog[] = [
    {
      id: 'CL-0001',
      receivedAt: relMinutes(-330),
      loggedBy: 'Rajesh Patel (Sr. BME Tech)',
      callerName: 'Dr. Kavita Rao',
      callerDepartment: 'ICU',
      callerPhone: '+91 98201 44102',
      channel: 'Phone',
      assetId: 'ast-002',
      assetFreeText: null,
      complaintCategory: 'Safety Concern',
      complaintDescription:
        'O2 proportional valve pressure drift alarm during pre-use ventilation check; patient shifted to backup unit.',
      priority: 'Critical',
      status: 'New',
      acknowledgedAt: null,
      acknowledgedBy: null,
      linkedWorkOrderId: null,
      resolutionNote: null,
      closedAt: null,
      escalationLevel: 1,
      createdAt: relMinutes(-330),
      updatedAt: relMinutes(-330),
    },
    {
      id: 'CL-0002',
      receivedAt: relMinutes(-42),
      loggedBy: 'Ananya Sharma (BME Head)',
      callerName: 'Nurse Rekha Menon',
      callerDepartment: 'ICU',
      callerPhone: '+91 98204 77810',
      channel: 'WhatsApp',
      assetId: 'ast-004',
      assetFreeText: null,
      complaintCategory: 'Alarm/Error',
      complaintDescription:
        'Crash cart biphasic defibrillator reports slow capacitor charge warning (>8s) on morning 30J test.',
      priority: 'Critical',
      status: 'New',
      acknowledgedAt: null,
      acknowledgedBy: null,
      linkedWorkOrderId: null,
      resolutionNote: null,
      closedAt: null,
      escalationLevel: 0,
      createdAt: relMinutes(-42),
      updatedAt: relMinutes(-42),
    },
    {
      id: 'CL-0003',
      receivedAt: relDays(-9),
      loggedBy: 'Rajesh Patel (Sr. BME Tech)',
      callerName: 'Dr. Kavita Rao',
      callerDepartment: 'ICU',
      callerPhone: '+91 98201 44102',
      channel: 'Phone',
      assetId: 'ast-001',
      assetFreeText: null,
      complaintCategory: 'Breakdown',
      complaintDescription:
        'High expiratory resistance alert triggered during weaning trial at ICU Bed 01.',
      priority: 'Critical',
      status: 'Converted to WO',
      acknowledgedAt: new Date(new Date(relDays(-9)).getTime() + 12 * 60_000).toISOString(),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: 'wo-009',
      resolutionNote: 'Converted to corrective WO-009; expiratory diaphragm replaced and verified.',
      closedAt: null,
      escalationLevel: 0,
      createdAt: relDays(-9),
      updatedAt: relDays(-8),
    },
    {
      id: 'CL-0004',
      receivedAt: relMinutes(-110),
      loggedBy: 'Ananya Sharma (BME Head)',
      callerName: 'Sr. Nurse Priya Nair',
      callerDepartment: 'ICU',
      callerPhone: '+91 98205 12990',
      channel: 'QR Scan',
      assetId: 'ast-001',
      assetFreeText: null,
      complaintCategory: 'Alarm/Error',
      complaintDescription:
        'Intermittent proximal flow sensor occlusion alert during nebulization cycle.',
      priority: 'High',
      status: 'Acknowledged',
      acknowledgedAt: relMinutes(-92),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: null,
      resolutionNote: null,
      closedAt: null,
      escalationLevel: 0,
      createdAt: relMinutes(-110),
      updatedAt: relMinutes(-92),
    },
    {
      id: 'CL-0005',
      receivedAt: relDays(-24),
      loggedBy: 'Rajesh Patel (Sr. BME Tech)',
      callerName: 'Dr. Sameer Kulkarni',
      callerDepartment: 'ICU',
      callerPhone: '+91 98208 33140',
      channel: 'Walk-in',
      assetId: 'ast-001',
      assetFreeText: null,
      complaintCategory: 'Performance Issue',
      complaintDescription:
        'Inspiratory tidal volume reading fluctuating +/- 8% compared to clinical monitor spirometry.',
      priority: 'High',
      status: 'Closed',
      acknowledgedAt: new Date(new Date(relDays(-24)).getTime() + 18 * 60_000).toISOString(),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: null,
      resolutionNote:
        'Flow sensor water trap drained and zero-calibrated at bedside; verified 500mL within +/-2%.',
      closedAt: new Date(new Date(relDays(-24)).getTime() + 55 * 60_000).toISOString(),
      escalationLevel: 0,
      createdAt: relDays(-24),
      updatedAt: new Date(new Date(relDays(-24)).getTime() + 55 * 60_000).toISOString(),
    },
    {
      id: 'CL-0006',
      receivedAt: relMinutes(-380),
      loggedBy: 'Ananya Sharma (BME Head)',
      callerName: 'Dr. Meera Iyer',
      callerDepartment: 'OT',
      callerPhone: '+91 98203 90011',
      channel: 'Email',
      assetId: 'ast-015',
      assetFreeText: null,
      complaintCategory: 'Safety Concern',
      complaintDescription:
        'Pre-OT leak check detected 65 mL/min fresh-gas circuit leak in Modular OT-1 before morning list.',
      priority: 'High',
      status: 'Converted to WO',
      acknowledgedAt: relMinutes(-365),
      acknowledgedBy: 'Ananya Sharma (BME Head)',
      linkedWorkOrderId: 'wo-006',
      resolutionNote: 'Escalated to inspection WO-006 with Dräger AMC engineer.',
      closedAt: null,
      escalationLevel: 0,
      createdAt: relMinutes(-380),
      updatedAt: relMinutes(-360),
    },
    {
      id: 'CL-0007',
      receivedAt: relHours(-10),
      loggedBy: 'Rajesh Patel (Sr. BME Tech)',
      callerName: 'Dr. Arjun Deshmukh',
      callerDepartment: 'Radiology',
      callerPhone: '+91 98207 51204',
      channel: 'Phone',
      assetId: 'ast-011',
      assetFreeText: null,
      complaintCategory: 'Performance Issue',
      complaintDescription:
        'Phased-array cardiac probe showing 20-degree sector dropout during cardiology echo clinic.',
      priority: 'High',
      status: 'Converted to WO',
      acknowledgedAt: relMinutes(-585),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: 'wo-004',
      resolutionNote: 'Converted to WO-004 for transducer strain-relief repair with GE Precision Care.',
      closedAt: null,
      escalationLevel: 0,
      createdAt: relHours(-10),
      updatedAt: relHours(-8),
    },
    {
      id: 'CL-0008',
      receivedAt: relHours(-26),
      loggedBy: 'Rajesh Patel (Sr. BME Tech)',
      callerName: 'ER Lab Lead Vikas Joshi',
      callerDepartment: 'ER',
      callerPhone: '+91 98206 44321',
      channel: 'Walk-in',
      assetId: 'ast-014',
      assetFreeText: null,
      complaintCategory: 'Consumable/Accessory',
      complaintDescription:
        'ER blood gas analyzer paper thermal printer jammed during shift change; requested thermal roll & cleaning.',
      priority: 'Medium',
      status: 'Resolved at Call',
      acknowledgedAt: relMinutes(-1550),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: null,
      resolutionNote: 'Cleared paper feed roller debris and loaded fresh thermal roll; test slip verified.',
      closedAt: relMinutes(-1535),
      escalationLevel: 0,
      createdAt: relHours(-26),
      updatedAt: relMinutes(-1535),
    },
    {
      id: 'CL-0009',
      receivedAt: relMinutes(-210),
      loggedBy: 'Ananya Sharma (BME Head)',
      callerName: 'Nurse Sunita Verma',
      callerDepartment: 'NICU',
      callerPhone: '+91 98209 61882',
      channel: 'WhatsApp',
      assetId: 'ast-007',
      assetFreeText: null,
      complaintCategory: 'Request for Service',
      complaintDescription:
        'Skin temperature probe adhesive sensor replacement requested for Giraffe Omnibed at Step-Down 2.',
      priority: 'Low',
      status: 'Resolved at Call',
      acknowledgedAt: relMinutes(-198),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: null,
      resolutionNote:
        'Supplied sealed OEM reusable skin probe and verified 36.5°C reference reading with NICU charge nurse.',
      closedAt: relMinutes(-180),
      escalationLevel: 0,
      createdAt: relMinutes(-210),
      updatedAt: relMinutes(-180),
    },
    {
      id: 'CL-0010',
      receivedAt: relDays(-3),
      loggedBy: 'Ananya Sharma (BME Head)',
      callerName: 'Tech Imran Khan',
      callerDepartment: 'Radiology',
      callerPhone: '+91 98202 11904',
      channel: 'Email',
      assetId: 'ast-008',
      assetFreeText: null,
      complaintCategory: 'Performance Issue',
      complaintDescription:
        'CT gantry table longitudinal laser alignment drift of ~1.5mm noted during phantom QA check.',
      priority: 'Medium',
      status: 'Acknowledged',
      acknowledgedAt: new Date(new Date(relDays(-3)).getTime() + 28 * 60_000).toISOString(),
      acknowledgedBy: 'Ananya Sharma (BME Head)',
      linkedWorkOrderId: null,
      resolutionNote: null,
      closedAt: null,
      escalationLevel: 0,
      createdAt: relDays(-3),
      updatedAt: new Date(new Date(relDays(-3)).getTime() + 28 * 60_000).toISOString(),
    },
    {
      id: 'CL-0011',
      receivedAt: relDays(-14),
      loggedBy: 'Rajesh Patel (Sr. BME Tech)',
      callerName: 'OT Scrub Lead Asha Rao',
      callerDepartment: 'OT',
      callerPhone: '+91 98203 74220',
      channel: 'QR Scan',
      assetId: 'ast-016',
      assetFreeText: null,
      complaintCategory: 'Alarm/Error',
      complaintDescription:
        'Return electrode REM impedance alert triggered when using disposable dispersive pad in Modular OT-2.',
      priority: 'Medium',
      status: 'Closed',
      acknowledgedAt: new Date(new Date(relDays(-14)).getTime() + 15 * 60_000).toISOString(),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: null,
      resolutionNote:
        'Inspected patient return cable pin continuity and replaced faulty disposable pad lot; unit passed self-test.',
      closedAt: new Date(new Date(relDays(-14)).getTime() + 45 * 60_000).toISOString(),
      escalationLevel: 0,
      createdAt: relDays(-14),
      updatedAt: new Date(new Date(relDays(-14)).getTime() + 45 * 60_000).toISOString(),
    },
    {
      id: 'CL-0012',
      receivedAt: relDays(-45),
      loggedBy: 'Rajesh Patel (Sr. BME Tech)',
      callerName: 'Dr. Kavita Rao',
      callerDepartment: 'ICU',
      callerPhone: '+91 98201 44102',
      channel: 'WhatsApp',
      assetId: 'ast-001',
      assetFreeText: null,
      complaintCategory: 'Alarm/Error',
      complaintDescription:
        'Repeated O2 sensor calibration prompt after overnight humidifier run at ICU Bed 01.',
      priority: 'High',
      status: 'Closed',
      acknowledgedAt: new Date(new Date(relDays(-45)).getTime() + 20 * 60_000).toISOString(),
      acknowledgedBy: 'Rajesh Patel (Sr. BME Tech)',
      linkedWorkOrderId: null,
      resolutionNote: 'Performed 21%/100% O2 cell calibration and checked paramagnetic sensor zero offset.',
      closedAt: new Date(new Date(relDays(-45)).getTime() + 65 * 60_000).toISOString(),
      escalationLevel: 0,
      createdAt: relDays(-45),
      updatedAt: new Date(new Date(relDays(-45)).getTime() + 65 * 60_000).toISOString(),
    },
  ];

  const callLogActivities: CallLogActivity[] = [
    { id: 'clact-001', callLogId: 'CL-0001', action: 'LOGGED', fromStatus: null, toStatus: 'New', note: 'Critical breakdown call logged via Phone from ICU (Dr. Kavita Rao).', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: relMinutes(-330) },
    { id: 'clact-002', callLogId: 'CL-0002', action: 'LOGGED', fromStatus: null, toStatus: 'New', note: 'Critical alarm report logged via WhatsApp from ICU (Nurse Rekha Menon).', performedBy: 'Ananya Sharma (BME Head)', createdAt: relMinutes(-42) },
    { id: 'clact-003', callLogId: 'CL-0003', action: 'LOGGED', fromStatus: null, toStatus: 'New', note: 'Ventilator high expiratory resistance call logged.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: relDays(-9) },
    { id: 'clact-004', callLogId: 'CL-0003', action: 'ACKNOWLEDGED', fromStatus: 'New', toStatus: 'Acknowledged', note: 'Dispatched to ICU Bed 01 within 12 minutes.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: new Date(new Date(relDays(-9)).getTime() + 12 * 60_000).toISOString() },
    { id: 'clact-005', callLogId: 'CL-0003', action: 'CONVERTED_TO_WO', fromStatus: 'Acknowledged', toStatus: 'Converted to WO', note: 'Converted into Work Order WO-009 (CAPA required for Life Support).', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: new Date(new Date(relDays(-9)).getTime() + 15 * 60_000).toISOString() },
    { id: 'clact-006', callLogId: 'CL-0004', action: 'LOGGED', fromStatus: null, toStatus: 'New', note: 'QR Scan call logged for ICU Mechanical Ventilator #1.', performedBy: 'Ananya Sharma (BME Head)', createdAt: relMinutes(-110) },
    { id: 'clact-007', callLogId: 'CL-0004', action: 'ACKNOWLEDGED', fromStatus: 'New', toStatus: 'Acknowledged', note: 'Assigned bedside flow-sensor check; technician en route.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: relMinutes(-92) },
    { id: 'clact-008', callLogId: 'CL-0005', action: 'LOGGED', fromStatus: null, toStatus: 'New', note: 'Walk-in complaint logged for ICU Mechanical Ventilator #1.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: relDays(-24) },
    { id: 'clact-009', callLogId: 'CL-0005', action: 'CLOSED', fromStatus: 'Acknowledged', toStatus: 'Closed', note: 'Flow sensor water trap drained and zero-calibrated; closed.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: new Date(new Date(relDays(-24)).getTime() + 55 * 60_000).toISOString() },
    { id: 'clact-010', callLogId: 'CL-0006', action: 'CONVERTED_TO_WO', fromStatus: 'Acknowledged', toStatus: 'Converted to WO', note: 'Converted to inspection Work Order WO-006.', performedBy: 'Ananya Sharma (BME Head)', createdAt: relMinutes(-360) },
    { id: 'clact-011', callLogId: 'CL-0007', action: 'CONVERTED_TO_WO', fromStatus: 'Acknowledged', toStatus: 'Converted to WO', note: 'Converted to corrective Work Order WO-004.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: relMinutes(-580) },
    { id: 'clact-012', callLogId: 'CL-0008', action: 'RESOLVED_AT_CALL', fromStatus: 'Acknowledged', toStatus: 'Resolved at Call', note: 'Thermal paper jam cleared at ER Stat Lab without WO.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: relMinutes(-1535) },
    { id: 'clact-013', callLogId: 'CL-0009', action: 'RESOLVED_AT_CALL', fromStatus: 'Acknowledged', toStatus: 'Resolved at Call', note: 'Replacement skin temperature probe delivered and verified.', performedBy: 'Rajesh Patel (Sr. BME Tech)', createdAt: relMinutes(-180) },
  ];

  return { callLogs, callLogActivities };
}

function loadStore(): StaticStore {
  if (memoryStore) return memoryStore;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StaticStore;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.assets)) {
          if (!Array.isArray(parsed.demoRequests)) {
            parsed.demoRequests = [];
          }
          if (!Array.isArray(parsed.demoRequestNotes)) {
            parsed.demoRequestNotes = [];
          }
          if (!Array.isArray(parsed.subscriptionPlans) || parsed.subscriptionPlans.length === 0) {
            const fresh = createInitialStore();
            parsed.subscriptionPlans = fresh.subscriptionPlans;
          }
          if (!Array.isArray(parsed.saasClients) || parsed.saasClients.length === 0) {
            const fresh = createInitialStore();
            parsed.saasClients = fresh.saasClients;
          }
          if (!parsed.paymentGatewayConfig) {
            const fresh = createInitialStore();
            parsed.paymentGatewayConfig = fresh.paymentGatewayConfig;
          }
          if (!Array.isArray(parsed.saasInvoices)) {
            const fresh = createInitialStore();
            parsed.saasInvoices = fresh.saasInvoices;
          }
          if (!Array.isArray(parsed.callLogs) || parsed.callLogs.length === 0) {
            const seededCalls = createSeedCallLogsAndActivities();
            parsed.callLogs = seededCalls.callLogs;
            parsed.callLogActivities = seededCalls.callLogActivities;
          }
          if (!Array.isArray(parsed.callLogActivities)) {
            parsed.callLogActivities = createSeedCallLogsAndActivities().callLogActivities;
          }
          memoryStore = parsed;
          return memoryStore;
        }
      }
    } catch {
      // Corrupt local storage falls back to fresh seed
    }
  }
  memoryStore = createInitialStore();
  saveStore(memoryStore);
  return memoryStore;
}

function saveStore(store: StaticStore) {
  memoryStore = store;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore quota errors cleanly
    }
  }
}

function enrichAsset(store: StaticStore, asset: Asset): Asset {
  const dept = store.departments.find((d) => d.id === asset.departmentId);
  const pms = store.pmSchedules
    .filter((pm) => pm.assetId === asset.id && pm.lastCompletedAt)
    .sort((a, b) => (b.lastCompletedAt || '').localeCompare(a.lastCompletedAt || ''));
  const cals = store.calibrations
    .filter((c) => c.assetId === asset.id)
    .sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt));
  return {
    ...asset,
    departmentName: dept?.name,
    lastPmDate: pms[0]?.lastCompletedAt ?? null,
    calibrationDueDate: cals[0]?.nextDueAt ?? null,
  };
}

function enrichWorkOrder(store: StaticStore, wo: WorkOrder): WorkOrder {
  const asset = store.assets.find((a) => a.id === wo.assetId);
  const dept = asset ? store.departments.find((d) => d.id === asset.departmentId) : undefined;
  return {
    ...wo,
    assetName: asset?.name,
    assetSerial: asset?.serialNumber,
    assetCriticality: asset?.criticality,
    assetRiskScore: asset?.riskScore,
    assetStatus: asset?.status,
    assetMakeModel: asset ? `${asset.make} ${asset.model}` : undefined,
    assetLocation: asset?.currentLocation,
    departmentName: dept?.name,
  };
}

function enrichPm(store: StaticStore, pm: PreventiveMaintenanceSchedule): PreventiveMaintenanceSchedule {
  const asset = store.assets.find((a) => a.id === pm.assetId);
  const dept = asset ? store.departments.find((d) => d.id === asset.departmentId) : undefined;
  return {
    ...pm,
    assetName: asset?.name,
    assetSerial: asset?.serialNumber,
    assetCriticality: asset?.criticality,
    departmentName: dept?.name,
  };
}

function enrichCalibration(store: StaticStore, cal: Calibration): Calibration {
  const asset = store.assets.find((a) => a.id === cal.assetId);
  const dept = asset ? store.departments.find((d) => d.id === asset.departmentId) : undefined;
  return {
    ...cal,
    assetName: asset?.name,
    assetSerial: asset?.serialNumber,
    assetStatus: asset?.status,
    departmentName: dept?.name,
  };
}

function enrichContract(store: StaticStore, ctr: Contract): Contract & { daysRemaining: number } {
  const vendor = store.vendors.find((v) => v.id === ctr.vendorId);
  const evalCtr = evaluateContractStatus(ctr.endDate);
  return {
    ...ctr,
    vendorName: vendor?.name,
    status: evalCtr.status,
    daysRemaining: evalCtr.daysRemaining,
  };
}

function addNotification(
  store: StaticStore,
  input: Omit<NotificationItem, 'id' | 'read' | 'createdAt'>
) {
  store.notifications.unshift({
    id: randomId('notif'),
    read: false,
    createdAt: new Date().toISOString(),
    ...input,
  });
}

function ensureNotificationById(
  store: StaticStore,
  id: string,
  input: Omit<NotificationItem, 'id' | 'read' | 'createdAt'>
): boolean {
  if (store.notifications.some((n) => n.id === id)) return false;
  store.notifications.unshift({
    id,
    read: false,
    createdAt: new Date().toISOString(),
    ...input,
  });
  return true;
}

function recordActivity(
  store: StaticStore,
  workOrderId: string,
  action: string,
  fromStatus: string | null,
  toStatus: string | null,
  note: string,
  performedBy: string
) {
  store.activities.unshift({
    id: randomId('act'),
    workOrderId,
    action,
    fromStatus,
    toStatus,
    note,
    performedBy,
    createdAt: new Date().toISOString(),
  });
}

function enrichCallLog(store: StaticStore, cl: CallLog): CallLog {
  const asset = cl.assetId ? store.assets.find((a) => a.id === cl.assetId) : undefined;
  const wo = cl.linkedWorkOrderId ? store.workOrders.find((w) => w.id === cl.linkedWorkOrderId) : undefined;
  const responseTimeMinutes = cl.acknowledgedAt
    ? Math.max(0, Math.round((new Date(cl.acknowledgedAt).getTime() - new Date(cl.receivedAt).getTime()) / 60_000))
    : null;
  return {
    ...cl,
    assetName: asset?.name ?? null,
    assetSerial: asset?.serialNumber ?? null,
    assetCriticality: asset?.criticality ?? null,
    assetRiskScore: asset?.riskScore ?? null,
    assetStatus: asset?.status ?? null,
    assetLocation: asset?.currentLocation ?? null,
    responseTimeMinutes,
    linkedWorkOrderStatus: wo?.status ?? null,
  };
}

function recordCallLogActivity(
  store: StaticStore,
  callLogId: string,
  action: string,
  fromStatus: string | null,
  toStatus: string | null,
  note: string,
  performedBy: string
) {
  store.callLogActivities.push({
    id: randomId('clact'),
    callLogId,
    action,
    fromStatus,
    toStatus,
    note,
    performedBy,
    createdAt: new Date().toISOString(),
  });
}

function checkCallLogEscalationsOnStore(store: StaticStore, nowMs: number = Date.now()): number {
  let escalated = 0;
  for (const cl of store.callLogs) {
    if (cl.status !== 'New' || cl.priority !== 'Critical') continue;
    const elapsedMins = (nowMs - new Date(cl.receivedAt).getTime()) / 60_000;
    const asset = cl.assetId ? store.assets.find((a) => a.id === cl.assetId) : undefined;
    const deviceLabel = asset?.name || cl.assetFreeText || 'Clinical Device';
    if (elapsedMins >= 30) {
      ensureNotificationById(store, `call-unack-30-${cl.id}`, {
        title: `Unacknowledged Critical Call (${cl.id})`,
        message: `${cl.callerDepartment} call for ${deviceLabel} has waited ${Math.round(elapsedMins)} min without acknowledgment.`,
        severity: 'CRITICAL',
        channel: 'IN_APP',
        targetRole: 'BME_HEAD',
        entityType: 'call_log',
        entityId: cl.id,
      });
    }
    if (elapsedMins >= 60 && cl.escalationLevel < 1) {
      cl.escalationLevel = 1;
      cl.updatedAt = new Date(nowMs).toISOString();
      escalated += 1;
      ensureNotificationById(store, `call-esc-60-${cl.id}`, {
        title: `Call Escalation Level 1 (${cl.id})`,
        message: `Critical call ${cl.id} (${deviceLabel}) exceeded 60 minutes unacknowledged and escalated to Level 1.`,
        severity: 'CRITICAL',
        channel: 'IN_APP',
        targetRole: 'BME_HEAD',
        entityType: 'call_log',
        entityId: cl.id,
      });
    }
  }
  return escalated;
}

function runChecksOnStore(store: StaticStore) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let escalatedWorkOrders = 0;
  let clinicallyBlockedAssets = 0;
  let contractAlerts = 0;

  for (const wo of store.workOrders) {
    if (wo.status === 'CLOSED') continue;
    const asset = store.assets.find((a) => a.id === wo.assetId);
    const assetName = asset?.name || wo.assetId;
    const evalRes = evaluateSlaStatus(wo.reportedAt, wo.slaDeadline, wo.status, nowMs);
    if (evalRes.status === 'WARNING_50') {
      ensureNotificationById(store, `sla-50-${wo.id}`, {
        title: 'SLA 50% Window Elapsed',
        message: `Work Order ${wo.id.toUpperCase()} (${assetName}) has reached 50% of its SLA window.`,
        severity: 'WARNING',
        channel: 'IN_APP',
        targetRole: 'ALL',
        entityType: 'work_order',
        entityId: wo.id,
      });
    }
    if (evalRes.status === 'CRITICAL_80') {
      ensureNotificationById(store, `sla-80-${wo.id}`, {
        title: 'SLA Critical — <20% Time Remaining',
        message: `Work Order ${wo.id.toUpperCase()} (${assetName}) has less than 20% SLA time remaining.`,
        severity: 'CRITICAL',
        channel: 'PUSH',
        targetRole: 'ALL',
        entityType: 'work_order',
        entityId: wo.id,
      });
    }
    if (evalRes.recommendedEscalation > wo.escalationLevel) {
      wo.escalationLevel = evalRes.recommendedEscalation;
      wo.updatedAt = nowIso;
      escalatedWorkOrders += 1;
      ensureNotificationById(store, `sla-esc-${wo.id}-lvl${evalRes.recommendedEscalation}`, {
        title: `SLA Escalation Level ${evalRes.recommendedEscalation}`,
        message: `Work Order ${wo.id.toUpperCase()} (${assetName}) escalated to level ${evalRes.recommendedEscalation}.`,
        severity: 'CRITICAL',
        channel: 'EMAIL',
        targetRole: 'BME_HEAD',
        entityType: 'work_order',
        entityId: wo.id,
      });
    }
  }

  for (const pm of store.pmSchedules) {
    const asset = store.assets.find((a) => a.id === pm.assetId);
    if (!asset) continue;
    const pmEval = evaluatePmTrigger(pm, {
      nowMs,
      currentRunHours: asset.runHours,
      currentCycles: asset.useCycles,
    });
    if (pmEval.shouldClinicallyBlock && asset.status !== 'CLINICALLY_BLOCKED') {
      asset.status = 'CLINICALLY_BLOCKED';
      asset.updatedAt = nowIso;
      pm.status = 'OVERDUE';
      clinicallyBlockedAssets += 1;
      ensureNotificationById(store, `pm-block-${pm.id}`, {
        title: 'PM Overdue — Clinical Block Triggered',
        message: `${asset.name} PM is overdue by ${pmEval.daysOverdue} days and has been clinically blocked.`,
        severity: 'CRITICAL',
        channel: 'WHATSAPP',
        targetRole: 'ALL',
        entityType: 'pm',
        entityId: pm.id,
      });
    }
  }

  for (const cal of store.calibrations) {
    const asset = store.assets.find((a) => a.id === cal.assetId);
    if (!asset) continue;
    const calEval = evaluateCalibrationStatus(cal.postReading, cal.toleranceMin, cal.toleranceMax, cal.nextDueAt, nowMs);
    if (calEval.daysUntilDue <= 14 && calEval.daysUntilDue > 0) {
      ensureNotificationById(store, `cal-due-${cal.id}`, {
        title: `Calibration Due in ${calEval.daysUntilDue} Days`,
        message: `${asset.name} requires scheduled calibration within ${calEval.daysUntilDue} days.`,
        severity: 'INFO',
        channel: 'EMAIL',
        targetRole: 'ALL',
        entityType: 'calibration',
        entityId: cal.id,
      });
    }
    if (calEval.isClinicallyBlocked && asset.status !== 'CLINICALLY_BLOCKED') {
      cal.isClinicallyBlocked = true;
      cal.blockedAt = cal.blockedAt || nowIso;
      asset.status = 'CLINICALLY_BLOCKED';
      asset.updatedAt = nowIso;
      clinicallyBlockedAssets += 1;
    }
  }

  for (const ctr of store.contracts) {
    const vendor = store.vendors.find((v) => v.id === ctr.vendorId);
    const evalCtr = evaluateContractStatus(ctr.endDate, nowMs);
    ctr.status = evalCtr.status;
    for (const m of [60, 30, 7]) {
      if (evalCtr.daysRemaining <= m && evalCtr.daysRemaining >= 0) {
        const created = ensureNotificationById(store, `ctr-renew-${ctr.id}-${m}d`, {
          title: `Contract Renewal Alert (<=${m}d)`,
          message: `${vendor?.name || ctr.vendorId} contract (${ctr.id.toUpperCase()}) expires in ${evalCtr.daysRemaining} days.`,
          severity: evalCtr.daysRemaining <= 7 ? 'CRITICAL' : 'WARNING',
          channel: 'EMAIL',
          targetRole: 'BME_HEAD',
          entityType: 'contract',
          entityId: ctr.id,
        });
        if (created) contractAlerts += 1;
        break;
      }
    }
  }

  const callEscalations = checkCallLogEscalationsOnStore(store, nowMs);
  return { escalatedWorkOrders, clinicallyBlockedAssets, contractAlerts, callEscalations };
}

function requireAuthUser(store: StaticStore, token: string | null): StoredUser {
  const decoded = decodeToken(token);
  if (!decoded) {
    throw new StaticApiError(401, 'Authentication required');
  }
  const user = store.users.find((u) => u.id === decoded.id && u.active);
  if (!user) {
    throw new StaticApiError(401, 'Invalid or inactive user session');
  }
  return user;
}

function requireRole(user: AuthUser, ...roles: UserRole[]) {
  if (!roles.includes(user.role)) {
    throw new StaticApiError(403, `Access denied for role ${user.role}`);
  }
}

export async function handleStaticApiRequest<T = unknown>(
  relUrl: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body: unknown,
  token: string | null
): Promise<T> {
  const parsedUrl = new URL(relUrl, 'https://sunmedx.local');
  const apiPath = parsedUrl.pathname.replace(/^\/api\/v1/, '') || '/';
  const query = parsedUrl.searchParams;
  const store = loadStore();

  // Public routes
  if (method === 'GET' && apiPath === '/openapi.json') {
    return openApiSpec as T;
  }

  if (method === 'GET' && apiPath === '/auth/status') {
    return {
      bootstrapped: store.workspaceClaimed,
      envPasscodeConfigured: false,
    } as T;
  }

  if (method === 'POST' && apiPath === '/auth/bootstrap') {
    if (store.workspaceClaimed) {
      throw new StaticApiError(409, 'Workspace has already been claimed. Please sign in.');
    }
    const b = (body || {}) as { password?: string; email?: string };
    const cleanEmail = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanEmail || !emailPattern.test(cleanEmail) || cleanEmail.length > 160) {
      throw new StaticApiError(400, 'Enter a valid administrator email address.');
    }
    if (
      typeof b.password !== 'string' ||
      b.password.length < 8 ||
      b.password.length > 128 ||
      !/[A-Za-z]/.test(b.password) ||
      !/\d/.test(b.password)
    ) {
      throw new StaticApiError(
        400,
        'Passcode must be 8-128 characters and include at least one letter and one number.'
      );
    }
    const hash = await hashPassword(b.password);
    let user = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (user) {
      user.passwordHash = hash;
      user.role = 'SUPER_ADMIN';
      user.active = true;
    } else {
      const derivedName = cleanEmail.split('@')[0].slice(0, 40) || 'Workspace Admin';
      user = {
        id: randomId('usr'),
        email: cleanEmail,
        name: `${derivedName} (Super Admin)`,
        role: 'SUPER_ADMIN',
        departmentId: null,
        vendorId: null,
        passwordHash: hash,
        active: true,
        createdAt: new Date().toISOString(),
      };
      store.users.push(user);
    }
    store.workspaceClaimed = true;
    saveStore(store);

    const resolveUserBranding = (userObj: AuthUser): AuthUserTenantBranding | null => {
      if (userObj.role === 'SUPER_ADMIN') return null;
      const client = store.saasClients[0];
      if (!client) return null;
      return {
        clientId: client.id,
        brandName: client.brandName,
        brandSubtitle: client.brandSubtitle,
        logoUrl: client.logoUrl,
        primaryColor: client.primaryColor,
        accentColor: client.accentColor,
        customDomain: client.customDomain,
        enabledModules: client.enabledModules,
        allowedRoles: client.allowedRoles,
      };
    };

    const newToken = encodeToken(user);
    const userPayload: AuthUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      departmentId: user.departmentId,
      vendorId: user.vendorId,
      isDemo: Boolean(user.isDemo),
    };
    return {
      token: newToken,
      user: userPayload,
      tenantBranding: resolveUserBranding(userPayload),
    } as T;
  }

  if (method === 'POST' && apiPath === '/auth/login') {
    const b = (body || {}) as { email?: string; password?: string };
    if (typeof b.email !== 'string' || typeof b.password !== 'string' || !b.email.trim() || !b.password) {
      throw new StaticApiError(400, 'Email and password are required.');
    }
    const cleanEmail = b.email.trim().toLowerCase();
    const user = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user || !user.active) {
      throw new StaticApiError(401, 'Invalid email or password.');
    }
    const valid = await verifyPassword(b.password, user.passwordHash);
    if (!valid) {
      throw new StaticApiError(401, 'Invalid email or password.');
    }
    const client = user.role === 'SUPER_ADMIN' ? undefined : store.saasClients[0];
    const tenantBranding: AuthUserTenantBranding | null = client
      ? {
          clientId: client.id,
          brandName: client.brandName,
          brandSubtitle: client.brandSubtitle,
          logoUrl: client.logoUrl,
          primaryColor: client.primaryColor,
          accentColor: client.accentColor,
          customDomain: client.customDomain,
          enabledModules: client.enabledModules,
          allowedRoles: client.allowedRoles,
        }
      : null;
    const newToken = encodeToken(user);
    return {
      token: newToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        departmentId: user.departmentId,
        vendorId: user.vendorId,
        isDemo: Boolean(user.isDemo),
      },
      tenantBranding,
    } as T;
  }

  if (method === 'GET' && apiPath === '/branding/resolve') {
    const rawHost = (query.get('host') || '').trim().toLowerCase().split(':')[0];
    const client = rawHost
      ? store.saasClients.find((c) => c.customDomain.toLowerCase() === rawHost && c.status !== 'SUSPENDED')
      : undefined;
    return {
      branding: client
        ? {
            clientId: client.id,
            brandName: client.brandName,
            brandSubtitle: client.brandSubtitle,
            logoUrl: client.logoUrl,
            primaryColor: client.primaryColor,
            accentColor: client.accentColor,
            customDomain: client.customDomain,
            enabledModules: client.enabledModules,
            allowedRoles: client.allowedRoles,
          }
        : null,
    } as T;
  }

  if (method === 'POST' && apiPath === '/demo-requests') {
    const b = (body || {}) as Record<string, unknown>;
    if (typeof b.website === 'string' && b.website.trim().length > 0) {
      return {
        ok: true,
        referenceId: `DEMO-${randomId('req').toUpperCase()}`,
        submittedAt: new Date().toISOString(),
      } as T;
    }

    const allowedRoles = new Set([
      'BME_HEAD',
      'BIOMEDICAL_ENGINEER',
      'HOSPITAL_ADMIN',
      'QUALITY_COMPLIANCE',
      'CLINICAL_OPS',
      'VENDOR_PARTNER',
      'IT_SECURITY',
    ]);
    const allowedFleet = new Set(['UNDER_100', '100_500', '500_2000', '2000_PLUS']);
    const allowedContact = new Set(['LIVE_DEMO', 'AUDIT_WALKTHROUGH', 'SECURITY_REVIEW', 'ENTERPRISE_QUOTE']);
    const allowedOptions = new Set([
      'NABH_JCI_AUDIT',
      'PREDICTIVE_PM',
      'CALIBRATION_LOCKOUT',
      'CAPA_WORK_ORDERS',
      'VENDOR_AMC_PORTAL',
      'API_HL7_INTEGRATION',
    ]);

    const fullName = typeof b.fullName === 'string' ? b.fullName.trim() : '';
    const workEmail = typeof b.workEmail === 'string' ? b.workEmail.trim().toLowerCase() : '';
    const phone = typeof b.phone === 'string' ? b.phone.trim() : '';
    const organization = typeof b.organization === 'string' ? b.organization.trim() : '';
    const role = typeof b.role === 'string' ? b.role.trim() : '';
    const fleetSize = typeof b.fleetSize === 'string' ? b.fleetSize.trim() : '100_500';
    const preferredContact = typeof b.preferredContact === 'string' ? b.preferredContact.trim() : 'LIVE_DEMO';
    const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 1000) : '';
    const selectedOptions = Array.isArray(b.selectedOptions)
      ? b.selectedOptions
          .filter((opt): opt is string => typeof opt === 'string' && allowedOptions.has(opt))
          .slice(0, 6)
      : [];

    if (fullName.length < 2 || fullName.length > 120) {
      throw new StaticApiError(400, 'Please enter your full name (2-120 characters).');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail) || workEmail.length > 160) {
      throw new StaticApiError(400, 'Please enter a valid work or institutional email address.');
    }
    if (organization.length < 2 || organization.length > 160) {
      throw new StaticApiError(400, 'Please enter your hospital or organization name.');
    }
    if (!allowedRoles.has(role)) {
      throw new StaticApiError(400, 'Please select your clinical or engineering role.');
    }
    if (!allowedFleet.has(fleetSize)) {
      throw new StaticApiError(400, 'Please select an asset fleet size range.');
    }
    if (!allowedContact.has(preferredContact)) {
      throw new StaticApiError(400, 'Please select a consultation option.');
    }
    if (phone && (phone.length > 32 || !/^[+\d()\s.-]{6,32}$/.test(phone))) {
      throw new StaticApiError(400, 'Please provide a valid phone number or leave it blank.');
    }

    const id = randomId('demo');
    const createdAt = new Date().toISOString();

    let demoCredentials: { email: string; password: string; role: UserRole } | undefined;
    if (preferredContact === 'LIVE_DEMO') {
      const demoRole: UserRole =
        role === 'BIOMEDICAL_ENGINEER'
          ? 'BME_TECHNICIAN'
          : role === 'VENDOR_PARTNER'
          ? 'VENDOR'
          : role === 'BME_HEAD'
          ? 'BME_HEAD'
          : 'HOSPITAL_ADMIN';
      const demoEmail = `demo-${id.slice(5)}@demo.sunmedx.org`;
      const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      const lower = 'abcdefghijkmnpqrstuvwxyz';
      const digits = '23456789';
      const symbols = '!@#$%';
      const allChars = upper + lower + digits + symbols;
      const randInt = (max: number) => {
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
          const buf = new Uint32Array(1);
          crypto.getRandomValues(buf);
          return buf[0] % max;
        }
        return Math.floor(Math.random() * max);
      };
      const pick = (pool: string) => pool[randInt(pool.length)];
      const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
      for (let i = 0; i < 8; i += 1) chars.push(pick(allChars));
      for (let i = chars.length - 1; i > 0; i -= 1) {
        const j = randInt(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
      }
      const demoPassword = chars.join('');
      const demoHash = await hashPassword(demoPassword);

      store.users.push({
        id: randomId('usr'),
        email: demoEmail,
        name: `${fullName} (Demo Visitor)`,
        role: demoRole,
        departmentId: demoRole === 'BME_TECHNICIAN' ? 'dept-icu' : null,
        vendorId: demoRole === 'VENDOR' ? 'vend-01' : null,
        passwordHash: demoHash,
        active: true,
        isDemo: true,
        createdAt,
      });
      demoCredentials = { email: demoEmail, password: demoPassword, role: demoRole };
    }

    store.demoRequests.unshift({
      id,
      fullName,
      workEmail,
      phone,
      organization,
      role,
      fleetSize,
      preferredContact,
      selectedOptions,
      notes,
      status: 'NEW',
      assignedTo: '',
      emailStatus: 'SKIPPED_UNCONFIGURED',
      emailError: 'Static browser preview mode — connect Node server with email secrets for live alerts.',
      demoAccountEmail: demoCredentials?.email || '',
      createdAt,
      updatedAt: createdAt,
    });
    store.demoRequestNotes.unshift({
      id: randomId('dnote'),
      demoRequestId: id,
      authorName: fullName,
      authorRole: 'VISITOR',
      noteType: 'CREATED',
      body: demoCredentials
        ? `Submitted live demo request and generated scoped demo account ${demoCredentials.email} (${demoCredentials.role}).`
        : `Submitted ${preferredContact.replace(/_/g, ' ').toLowerCase()} inquiry from landing page.`,
      createdAt,
    });
    addNotification(store, {
      title: 'New SaaS Purchase / Demo Lead',
      message: `${fullName} (${role}) from ${organization} requested ${preferredContact.replace(/_/g, ' ')}.`,
      severity: 'INFO',
      channel: 'EMAIL',
      targetRole: 'SUPER_ADMIN',
      entityType: 'demo_request',
      entityId: id,
    });
    saveStore(store);
    return {
      ok: true,
      referenceId: id.toUpperCase(),
      submittedAt: createdAt,
      ...(demoCredentials ? { demoCredentials } : {}),
    } as T;
  }

  // Protected routes
  const authUser = requireAuthUser(store, token);

  const normalizeLead = (r: DemoRequestRecord) => ({
    ...r,
    status: r.status || 'NEW',
    assignedTo: r.assignedTo || '',
    emailStatus: r.emailStatus || 'SKIPPED_UNCONFIGURED',
    emailError: r.emailError || '',
    convertedClientId: r.convertedClientId || '',
    noteCount: store.demoRequestNotes.filter((n) => n.demoRequestId === r.id).length,
    updatedAt: r.updatedAt || r.createdAt,
  });

  if (method === 'GET' && apiPath === '/demo-requests') {
    requireRole(authUser, 'SUPER_ADMIN');
    const statusFilter = query.get('status');
    const roleFilter = query.get('role');
    const search = query.get('search')?.trim().toLowerCase();

    const allNormalized = store.demoRequests.map(normalizeLead);
    let list = [...allNormalized];
    if (statusFilter && statusFilter !== 'ALL') {
      list = list.filter((l) => l.status === statusFilter);
    }
    if (roleFilter && roleFilter !== 'ALL') {
      list = list.filter((l) => l.role === roleFilter);
    }
    if (search) {
      list = list.filter(
        (l) =>
          l.fullName.toLowerCase().includes(search) ||
          l.workEmail.toLowerCase().includes(search) ||
          l.organization.toLowerCase().includes(search) ||
          l.id.toLowerCase().includes(search)
      );
    }
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      items: list,
      summary: {
        total: allNormalized.length,
        newCount: allNormalized.filter((l) => l.status === 'NEW').length,
        qualifiedOrScheduledCount: allNormalized.filter(
          (l) => l.status === 'QUALIFIED' || l.status === 'DEMO_SCHEDULED'
        ).length,
        emailsSentCount: allNormalized.filter((l) => l.emailStatus === 'SENT').length,
        emailConfigured: false,
      },
    } as T;
  }

  const demoDetailMatch = apiPath.match(/^\/demo-requests\/([^/]+)$/);
  if (method === 'GET' && demoDetailMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const id = decodeURIComponent(demoDetailMatch[1]);
    const rec = store.demoRequests.find((r) => r.id === id);
    if (!rec) throw new StaticApiError(404, 'Lead record not found.');
    const timeline = store.demoRequestNotes
      .filter((n) => n.demoRequestId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { lead: normalizeLead(rec), timeline, emailConfigured: false } as T;
  }

  if (method === 'PATCH' && demoDetailMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const id = decodeURIComponent(demoDetailMatch[1]);
    const rec = store.demoRequests.find((r) => r.id === id);
    if (!rec) throw new StaticApiError(404, 'Lead record not found.');
    const b = (body || {}) as { status?: LeadStatus; assignedTo?: string };
    const allowedStatuses = new Set<LeadStatus>([
      'NEW',
      'CONTACTED',
      'QUALIFIED',
      'DEMO_SCHEDULED',
      'CLOSED_WON',
      'ARCHIVED',
    ]);
    const prevStatus = rec.status || 'NEW';
    const prevAssigned = rec.assignedTo || '';
    const nextStatus = b.status !== undefined ? b.status : prevStatus;
    if (!allowedStatuses.has(nextStatus)) {
      throw new StaticApiError(400, 'Invalid lead pipeline status.');
    }
    const nextAssigned = typeof b.assignedTo === 'string' ? b.assignedTo.trim().slice(0, 120) : prevAssigned;
    const nowIso = new Date().toISOString();
    rec.status = nextStatus;
    rec.assignedTo = nextAssigned;
    rec.updatedAt = nowIso;

    if (nextStatus !== prevStatus) {
      store.demoRequestNotes.unshift({
        id: randomId('dnote'),
        demoRequestId: id,
        authorName: authUser.name,
        authorRole: authUser.role,
        noteType: 'STATUS_CHANGE',
        body: `Moved pipeline stage from ${prevStatus.replace(/_/g, ' ')} to ${nextStatus.replace(/_/g, ' ')}.`,
        createdAt: nowIso,
      });
    }
    if (nextAssigned !== prevAssigned) {
      store.demoRequestNotes.unshift({
        id: randomId('dnote'),
        demoRequestId: id,
        authorName: authUser.name,
        authorRole: authUser.role,
        noteType: 'ASSIGNMENT',
        body: nextAssigned ? `Assigned lead owner to ${nextAssigned}.` : 'Cleared assigned lead owner.',
        createdAt: nowIso,
      });
    }
    saveStore(store);
    const timeline = store.demoRequestNotes
      .filter((n) => n.demoRequestId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { lead: normalizeLead(rec), timeline, emailConfigured: false } as T;
  }

  const demoNoteMatch = apiPath.match(/^\/demo-requests\/([^/]+)\/notes$/);
  if (method === 'POST' && demoNoteMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const id = decodeURIComponent(demoNoteMatch[1]);
    const rec = store.demoRequests.find((r) => r.id === id);
    if (!rec) throw new StaticApiError(404, 'Lead record not found.');
    const noteBody = typeof (body as { body?: string })?.body === 'string'
      ? (body as { body: string }).body.trim()
      : '';
    if (!noteBody || noteBody.length > 2000) {
      throw new StaticApiError(400, 'Follow-up note must be 1 to 2,000 characters.');
    }
    const nowIso = new Date().toISOString();
    const note: LeadNote = {
      id: randomId('dnote'),
      demoRequestId: id,
      authorName: authUser.name,
      authorRole: authUser.role,
      noteType: 'NOTE',
      body: noteBody,
      createdAt: nowIso,
    };
    store.demoRequestNotes.unshift(note);
    rec.updatedAt = nowIso;
    saveStore(store);
    return note as T;
  }

  const demoRetryMatch = apiPath.match(/^\/demo-requests\/([^/]+)\/resend-alert$/);
  if (method === 'POST' && demoRetryMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const id = decodeURIComponent(demoRetryMatch[1]);
    const rec = store.demoRequests.find((r) => r.id === id);
    if (!rec) throw new StaticApiError(404, 'Lead record not found.');
    const nowIso = new Date().toISOString();
    rec.emailStatus = 'SKIPPED_UNCONFIGURED';
    rec.emailError = 'Static browser preview mode — deploy the Node server with email secrets to send email alerts.';
    rec.updatedAt = nowIso;
    store.demoRequestNotes.unshift({
      id: randomId('dnote'),
      demoRequestId: id,
      authorName: authUser.name,
      authorRole: authUser.role,
      noteType: 'EMAIL_RETRY',
      body: 'Email alert attempt status: SKIPPED_UNCONFIGURED (Static preview mode).',
      createdAt: nowIso,
    });
    saveStore(store);
    const timeline = store.demoRequestNotes
      .filter((n) => n.demoRequestId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { lead: normalizeLead(rec), timeline, emailConfigured: false } as T;
  }

  // SaaS Super Admin Control Plane endpoints
  const ALL_MODULES: CmmsModuleKey[] = ['ASSETS', 'WORK_ORDERS', 'PM', 'CALIBRATION', 'CONTRACTS', 'COMPLIANCE', 'API_DOCS'];

  if (method === 'GET' && apiPath === '/platform/overview') {
    requireRole(authUser, 'SUPER_ADMIN');
    const planMap = new Map(store.subscriptionPlans.map((p) => [p.id, p]));
    let mrrInr = 0;
    let mrrUsd = 0;
    const clients = store.saasClients.map((c) => {
      const p = planMap.get(c.planId);
      if (c.status === 'ACTIVE' && p) {
        mrrInr += p.monthlyPriceInr;
        mrrUsd += p.monthlyPriceUsd;
      }
      return { ...c, planName: p?.name || c.planName };
    });
    const invoices = store.saasInvoices.map((inv) => ({
      ...inv,
      clientName: store.saasClients.find((c) => c.id === inv.clientId)?.name || inv.clientName,
      planName: planMap.get(inv.planId)?.name || inv.planName,
    }));
    const openLeads = store.demoRequests.filter((r) =>
      ['NEW', 'CONTACTED', 'QUALIFIED', 'DEMO_SCHEDULED'].includes(r.status || 'NEW')
    ).length;

    return {
      metrics: {
        totalClients: clients.length,
        activeClients: clients.filter((c) => c.status === 'ACTIVE').length,
        trialClients: clients.filter((c) => c.status === 'TRIAL').length,
        mrrInr,
        mrrUsd,
        openLeads,
        paidInvoicesCount: invoices.filter((i) => i.status === 'PAID').length,
      },
      clients,
      plans: store.subscriptionPlans,
      invoices,
      gatewayConfig: store.paymentGatewayConfig,
    } as T;
  }

  if (method === 'POST' && apiPath === '/platform/clients') {
    requireRole(authUser, 'SUPER_ADMIN');
    const b = (body || {}) as {
      name?: string;
      brandName?: string;
      brandSubtitle?: string;
      customDomain?: string;
      planId?: string;
      billingEmail?: string;
      status?: SaasClientStatus;
      primaryColor?: string;
      accentColor?: string;
    };
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (name.length < 2) throw new StaticApiError(400, 'Client organization name is required.');
    const plan = store.subscriptionPlans.find((p) => p.id === (b.planId || 'plan-whitelabel')) || store.subscriptionPlans[0];
    const nowIso = new Date().toISOString();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || randomId('tenant');
    const newClient: SaasClient = {
      id: randomId('client'),
      hospitalId: 'hosp-01',
      name,
      slug,
      customDomain: b.customDomain?.trim().toLowerCase() || `${slug}.sunmedx.io`,
      brandName: b.brandName?.trim() || name,
      brandSubtitle: b.brandSubtitle?.trim() || 'Biomedical Engineering CMMS',
      logoUrl: '',
      primaryColor: b.primaryColor && /^#[0-9A-Fa-f]{6}$/.test(b.primaryColor) ? b.primaryColor : '#211D70',
      accentColor: b.accentColor && /^#[0-9A-Fa-f]{6}$/.test(b.accentColor) ? b.accentColor : '#D9232E',
      status: b.status || 'TRIAL',
      planId: plan.id,
      planName: plan.name,
      maxAssets: plan.maxAssets,
      maxUsers: plan.maxUsers,
      enabledModules: [...ALL_MODULES],
      allowedRoles: ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'VENDOR', 'CALIBRATION_LAB'],
      convertedFromLeadId: '',
      billingEmail: b.billingEmail?.trim().toLowerCase() || '',
      renewalDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.saasClients.unshift(newClient);
    saveStore(store);
    return newClient as T;
  }

  const convertLeadMatch = apiPath.match(/^\/platform\/leads\/([^/]+)\/convert$/);
  if (method === 'POST' && convertLeadMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const leadId = decodeURIComponent(convertLeadMatch[1]);
    const rec = store.demoRequests.find((r) => r.id === leadId);
    if (!rec) throw new StaticApiError(404, 'Lead record not found.');
    const b = (body || {}) as {
      planId?: string;
      brandName?: string;
      customDomain?: string;
      primaryColor?: string;
      accentColor?: string;
    };
    const plan = store.subscriptionPlans.find((p) => p.id === (b.planId || 'plan-whitelabel')) || store.subscriptionPlans[0];
    const nowIso = new Date().toISOString();
    const brandName = b.brandName?.trim() || rec.organization;
    const slug = brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || randomId('tenant');
    const client: SaasClient = {
      id: randomId('client'),
      hospitalId: 'hosp-01',
      name: rec.organization,
      slug,
      customDomain: b.customDomain?.trim().toLowerCase() || `${slug}.sunmedx.io`,
      brandName,
      brandSubtitle: 'Biomedical Engineering CMMS',
      logoUrl: '',
      primaryColor: b.primaryColor && /^#[0-9A-Fa-f]{6}$/.test(b.primaryColor) ? b.primaryColor : '#211D70',
      accentColor: b.accentColor && /^#[0-9A-Fa-f]{6}$/.test(b.accentColor) ? b.accentColor : '#D9232E',
      status: 'TRIAL',
      planId: plan.id,
      planName: plan.name,
      maxAssets: plan.maxAssets,
      maxUsers: plan.maxUsers,
      enabledModules: [...ALL_MODULES],
      allowedRoles: ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'VENDOR', 'CALIBRATION_LAB'],
      convertedFromLeadId: rec.id,
      billingEmail: rec.workEmail,
      renewalDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.saasClients.unshift(client);
    rec.status = 'DEMO_SCHEDULED';
    rec.convertedClientId = client.id;
    rec.updatedAt = nowIso;
    store.demoRequestNotes.unshift({
      id: randomId('dnote'),
      demoRequestId: rec.id,
      authorName: authUser.name,
      authorRole: authUser.role,
      noteType: 'STATUS_CHANGE',
      body: `Converted lead into SaaS client "${brandName}" (${plan.name}, ${client.customDomain}).`,
      createdAt: nowIso,
    });
    saveStore(store);
    const timeline = store.demoRequestNotes
      .filter((n) => n.demoRequestId === rec.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { client, lead: normalizeLead(rec), timeline } as T;
  }

  const clientBrandingMatch = apiPath.match(/^\/platform\/clients\/([^/]+)\/branding$/);
  if (method === 'PUT' && clientBrandingMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const cid = decodeURIComponent(clientBrandingMatch[1]);
    const client = store.saasClients.find((c) => c.id === cid);
    if (!client) throw new StaticApiError(404, 'SaaS client not found.');
    const b = (body || {}) as Partial<SaasClient>;
    if (b.brandName !== undefined) client.brandName = b.brandName.trim() || client.brandName;
    if (b.brandSubtitle !== undefined) client.brandSubtitle = b.brandSubtitle.trim();
    if (b.logoUrl !== undefined) client.logoUrl = b.logoUrl.trim();
    if (b.primaryColor && /^#[0-9A-Fa-f]{6}$/.test(b.primaryColor)) client.primaryColor = b.primaryColor;
    if (b.accentColor && /^#[0-9A-Fa-f]{6}$/.test(b.accentColor)) client.accentColor = b.accentColor;
    if (b.customDomain !== undefined) client.customDomain = b.customDomain.trim().toLowerCase();
    client.updatedAt = new Date().toISOString();
    saveStore(store);
    return client as T;
  }

  const clientRbacMatch = apiPath.match(/^\/platform\/clients\/([^/]+)\/rbac$/);
  if (method === 'PUT' && clientRbacMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const cid = decodeURIComponent(clientRbacMatch[1]);
    const client = store.saasClients.find((c) => c.id === cid);
    if (!client) throw new StaticApiError(404, 'SaaS client not found.');
    const b = (body || {}) as {
      allowedRoles?: UserRole[];
      enabledModules?: CmmsModuleKey[];
      maxAssets?: number;
      maxUsers?: number;
      status?: SaasClientStatus;
      planId?: string;
    };
    if (Array.isArray(b.allowedRoles)) client.allowedRoles = b.allowedRoles;
    if (Array.isArray(b.enabledModules)) client.enabledModules = b.enabledModules;
    if (b.maxAssets !== undefined) client.maxAssets = Number(b.maxAssets);
    if (b.maxUsers !== undefined) client.maxUsers = Number(b.maxUsers);
    if (b.status) client.status = b.status;
    if (b.planId) {
      const plan = store.subscriptionPlans.find((p) => p.id === b.planId);
      if (plan) {
        client.planId = plan.id;
        client.planName = plan.name;
      }
    }
    client.updatedAt = new Date().toISOString();
    saveStore(store);
    return client as T;
  }

  if (method === 'POST' && apiPath === '/platform/plans') {
    requireRole(authUser, 'SUPER_ADMIN');
    const b = (body || {}) as Partial<SubscriptionPlan>;
    const code = (b.code || '').trim().toUpperCase();
    const name = (b.name || '').trim();
    if (!code || !name) throw new StaticApiError(400, 'Plan code and name are required.');
    const plan: SubscriptionPlan = {
      id: `plan-${code.toLowerCase()}`,
      code,
      name,
      monthlyPriceInr: Number(b.monthlyPriceInr ?? 0),
      monthlyPriceUsd: Number(b.monthlyPriceUsd ?? 0),
      maxAssets: Number(b.maxAssets ?? 500),
      maxUsers: Number(b.maxUsers ?? 25),
      whiteLabelEnabled: Boolean(b.whiteLabelEnabled),
      features: Array.isArray(b.features) ? b.features : [],
      active: true,
    };
    store.subscriptionPlans.push(plan);
    saveStore(store);
    return plan as T;
  }

  const planEditMatch = apiPath.match(/^\/platform\/plans\/([^/]+)$/);
  if (method === 'PUT' && planEditMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const pid = decodeURIComponent(planEditMatch[1]);
    const plan = store.subscriptionPlans.find((p) => p.id === pid);
    if (!plan) throw new StaticApiError(404, 'Subscription plan not found.');
    const b = (body || {}) as Partial<SubscriptionPlan>;
    if (b.name !== undefined) plan.name = b.name.trim() || plan.name;
    if (b.monthlyPriceInr !== undefined) plan.monthlyPriceInr = Number(b.monthlyPriceInr);
    if (b.monthlyPriceUsd !== undefined) plan.monthlyPriceUsd = Number(b.monthlyPriceUsd);
    if (b.maxAssets !== undefined) plan.maxAssets = Number(b.maxAssets);
    if (b.maxUsers !== undefined) plan.maxUsers = Number(b.maxUsers);
    if (b.whiteLabelEnabled !== undefined) plan.whiteLabelEnabled = Boolean(b.whiteLabelEnabled);
    if (Array.isArray(b.features)) plan.features = b.features;
    if (b.active !== undefined) plan.active = Boolean(b.active);
    saveStore(store);
    return plan as T;
  }

  if (method === 'PUT' && apiPath === '/platform/gateways') {
    requireRole(authUser, 'SUPER_ADMIN');
    const b = (body || {}) as Partial<PaymentGatewayConfig>;
    store.paymentGatewayConfig = {
      ...store.paymentGatewayConfig,
      activeProvider: (b.activeProvider as PaymentGatewayProvider) || store.paymentGatewayConfig.activeProvider,
      mode: (b.mode as PaymentGatewayMode) || store.paymentGatewayConfig.mode,
      defaultCurrency: b.defaultCurrency || store.paymentGatewayConfig.defaultCurrency,
      razorpayEnabled: b.razorpayEnabled ?? store.paymentGatewayConfig.razorpayEnabled,
      stripeEnabled: b.stripeEnabled ?? store.paymentGatewayConfig.stripeEnabled,
      razorpayUpiEnabled: b.razorpayUpiEnabled ?? store.paymentGatewayConfig.razorpayUpiEnabled,
      updatedAt: new Date().toISOString(),
    };
    saveStore(store);
    return store.paymentGatewayConfig as T;
  }

  if (method === 'POST' && apiPath === '/platform/billing/checkout') {
    requireRole(authUser, 'SUPER_ADMIN');
    const b = (body || {}) as { clientId?: string; planId?: string; gateway?: 'RAZORPAY' | 'STRIPE'; currency?: 'INR' | 'USD' };
    const client = store.saasClients.find((c) => c.id === b.clientId);
    if (!client) throw new StaticApiError(404, 'Selected client tenant not found.');
    const plan = store.subscriptionPlans.find((p) => p.id === (b.planId || client.planId));
    if (!plan) throw new StaticApiError(404, 'Selected subscription plan not found.');
    const gateway: 'RAZORPAY' | 'STRIPE' = b.gateway === 'STRIPE' ? 'STRIPE' : 'RAZORPAY';
    const currency: 'INR' | 'USD' = b.currency === 'USD' ? 'USD' : b.currency === 'INR' ? 'INR' : gateway === 'STRIPE' ? 'USD' : 'INR';
    const invoice: SaasInvoice = {
      id: randomId('inv'),
      clientId: client.id,
      clientName: client.name,
      planId: plan.id,
      planName: plan.name,
      gateway,
      amount: currency === 'USD' ? plan.monthlyPriceUsd : plan.monthlyPriceInr,
      currency,
      status: 'PENDING',
      gatewayOrderId: gateway === 'RAZORPAY' ? `order_rzp_test_${randomId('ord')}` : `cs_test_${randomId('ses')}`,
      checkoutUrl: '',
      paidAt: null,
      createdAt: new Date().toISOString(),
    };
    store.saasInvoices.unshift(invoice);
    saveStore(store);
    return { invoice, providerMode: 'SANDBOX_SIMULATED' } as T;
  }

  const markPaidMatch = apiPath.match(/^\/platform\/billing\/invoices\/([^/]+)\/mark-paid$/);
  if (method === 'POST' && markPaidMatch) {
    requireRole(authUser, 'SUPER_ADMIN');
    const iid = decodeURIComponent(markPaidMatch[1]);
    const inv = store.saasInvoices.find((i) => i.id === iid);
    if (!inv) throw new StaticApiError(404, 'Invoice not found.');
    const nowIso = new Date().toISOString();
    inv.status = 'PAID';
    inv.paidAt = nowIso;
    const client = store.saasClients.find((c) => c.id === inv.clientId);
    if (client) {
      client.status = 'ACTIVE';
      client.planId = inv.planId;
      client.renewalDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      client.updatedAt = nowIso;
    }
    saveStore(store);
    return inv as T;
  }

  if (method === 'GET' && apiPath === '/auth/me') {
    const client = authUser.role === 'SUPER_ADMIN' ? undefined : store.saasClients[0];
    return {
      user: {
        id: authUser.id,
        email: authUser.email,
        name: authUser.name,
        role: authUser.role,
        departmentId: authUser.departmentId,
        vendorId: authUser.vendorId,
        isDemo: Boolean(authUser.isDemo),
      },
      tenantBranding: client
        ? {
            clientId: client.id,
            brandName: client.brandName,
            brandSubtitle: client.brandSubtitle,
            logoUrl: client.logoUrl,
            primaryColor: client.primaryColor,
            accentColor: client.accentColor,
            customDomain: client.customDomain,
            enabledModules: client.enabledModules,
            allowedRoles: client.allowedRoles,
          }
        : null,
    } as T;
  }

  if (method === 'GET' && apiPath === '/departments') {
    return [...store.departments].sort((a, b) => a.name.localeCompare(b.name)) as T;
  }

  // Assets
  if (method === 'GET' && apiPath === '/assets') {
    const search = query.get('search')?.trim().toLowerCase();
    const departmentId = query.get('departmentId');
    const criticality = query.get('criticality');
    const status = query.get('status');

    let list = [...store.assets];
    if (authUser.role === 'VENDOR' && authUser.vendorId) {
      const allowed = new Set<string>();
      store.contracts
        .filter((c) => c.vendorId === authUser.vendorId)
        .forEach((c) => c.coveredAssetIds.forEach((id) => allowed.add(id)));
      list = list.filter((a) => allowed.has(a.id));
    }
    if (departmentId && departmentId !== 'ALL') list = list.filter((a) => a.departmentId === departmentId);
    if (criticality && criticality !== 'ALL') list = list.filter((a) => a.criticality === criticality);
    if (status && status !== 'ALL') list = list.filter((a) => a.status === status);
    if (search) {
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(search) ||
          a.make.toLowerCase().includes(search) ||
          a.model.toLowerCase().includes(search) ||
          a.serialNumber.toLowerCase().includes(search) ||
          a.umdnsCode.toLowerCase().includes(search)
      );
    }
    list.sort((a, b) => b.riskScore - a.riskScore || a.name.localeCompare(b.name));
    return list.map((a) => enrichAsset(store, a)) as T;
  }

  if (method === 'POST' && apiPath === '/assets') {
    requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
    const b = (body || {}) as Record<string, unknown>;
    const required = ['name', 'make', 'model', 'serialNumber', 'departmentId', 'criticality'];
    for (const field of required) {
      if (typeof b[field] !== 'string' || !String(b[field]).trim()) {
        throw new StaticApiError(400, `Field '${field}' is required.`);
      }
    }
    const serial = String(b.serialNumber).trim();
    if (store.assets.some((a) => a.serialNumber === serial)) {
      throw new StaticApiError(409, 'An asset with this serial number already exists.');
    }

    const id = randomId('ast');
    const nowIso = new Date().toISOString();
    const criticality = String(b.criticality) as AssetCriticality;
    const expectedLifespanYears = Number(b.expectedLifespanYears) || 8;
    const purchaseDate = String(b.purchaseDate || nowIso.slice(0, 10));
    const ageYears = Math.max(0, (Date.now() - new Date(purchaseDate).getTime()) / (1000 * 60 * 60 * 24 * 365));
    const riskScore = calculateAssetRiskScore({
      criticality,
      ageYears,
      expectedLifespanYears,
      openWorkOrdersCount: 0,
      recentFailuresCount: 0,
      isCalibrationOverdueOrFailed: false,
      isPmOverdue: false,
    });

    const newAsset: Asset = {
      id,
      hospitalId: 'hosp-01',
      departmentId: String(b.departmentId),
      name: String(b.name).trim(),
      make: String(b.make).trim(),
      model: String(b.model).trim(),
      serialNumber: serial,
      umdnsCode: String(b.umdnsCode || '10-000').trim(),
      ecriCode: String(b.ecriCode || 'ECRI-00000').trim(),
      criticality,
      purchaseDate,
      installationDate: String(b.installationDate || purchaseDate),
      warrantyExpiry: String(b.warrantyExpiry || nowIso.slice(0, 10)),
      expectedLifespanYears,
      purchaseCost: Number(b.purchaseCost) || 0,
      currentLocation: String(b.currentLocation || 'Clinical Receiving Bay').trim(),
      firmwareVersion: String(b.firmwareVersion || 'v1.0.0').trim(),
      status: 'ACTIVE',
      qrCodeUrl: `/assets/${id}/qr`,
      rfidTag: b.rfidTag ? String(b.rfidTag).trim() : `RFID-${id.toUpperCase()}`,
      riskScore,
      runHours: Number(b.runHours) || 0,
      useCycles: Number(b.useCycles) || 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.assets.push(newAsset);
    saveStore(store);
    return enrichAsset(store, newAsset) as T;
  }

  const assetMatch = apiPath.match(/^\/assets\/([^/]+)$/);
  if (assetMatch) {
    const assetId = decodeURIComponent(assetMatch[1]);
    const asset = store.assets.find((a) => a.id === assetId);
    if (!asset) throw new StaticApiError(404, 'Asset not found');

    if (method === 'GET') {
      const workOrders = store.workOrders
        .filter((w) => w.assetId === assetId)
        .sort((a, b) => b.reportedAt.localeCompare(a.reportedAt))
        .map((w) => enrichWorkOrder(store, w));
      const calibrations = store.calibrations
        .filter((c) => c.assetId === assetId)
        .sort((a, b) => b.performedAt.localeCompare(a.performedAt))
        .map((c) => enrichCalibration(store, c));
      const pmSchedules = store.pmSchedules
        .filter((pm) => pm.assetId === assetId)
        .sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt))
        .map((pm) => enrichPm(store, pm));
      const pmExecutions = store.pmExecutions
        .filter((ex) => ex.assetId === assetId)
        .sort((a, b) => b.performedAt.localeCompare(a.performedAt));
      const contract = store.contracts.find((c) => c.coveredAssetIds.includes(assetId));
      const callLogs = ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(authUser.role)
        ? store.callLogs
            .filter((cl) => cl.assetId === assetId)
            .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
            .map((cl) => enrichCallLog(store, cl))
        : [];
      return {
        asset: enrichAsset(store, asset),
        workOrders,
        calibrations,
        pmSchedules,
        pmExecutions,
        contract: contract ? enrichContract(store, contract) : null,
        callLogs,
      } as T;
    }

    if (method === 'PUT') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
      const b = (body || {}) as Record<string, unknown>;
      if (b.name != null) asset.name = String(b.name);
      if (b.currentLocation != null) asset.currentLocation = String(b.currentLocation);
      if (b.firmwareVersion != null) asset.firmwareVersion = String(b.firmwareVersion);
      if (b.status != null) asset.status = String(b.status) as AssetStatus;
      if (b.runHours != null) asset.runHours = Number(b.runHours);
      if (b.useCycles != null) asset.useCycles = Number(b.useCycles);
      asset.updatedAt = new Date().toISOString();
      saveStore(store);
      return enrichAsset(store, asset) as T;
    }

    if (method === 'DELETE') {
      requireRole(authUser, 'BME_HEAD', 'SUPER_ADMIN');
      asset.status = 'DECOMMISSIONED';
      asset.updatedAt = new Date().toISOString();
      saveStore(store);
      return { ok: true, id: asset.id, status: 'DECOMMISSIONED' } as T;
    }
  }

  // Work Orders
  if (method === 'GET' && apiPath === '/work-orders') {
    const status = query.get('status');
    const priority = query.get('priority');
    const search = query.get('search')?.trim().toLowerCase();

    let list = [...store.workOrders];
    if (authUser.role === 'VENDOR' && authUser.vendorId) {
      list = list.filter((w) => w.vendorId === authUser.vendorId);
    }
    if (status && status !== 'ALL') list = list.filter((w) => w.status === status);
    if (priority && priority !== 'ALL') list = list.filter((w) => w.priority === priority);
    let enriched = list.map((w) => enrichWorkOrder(store, w));
    if (search) {
      enriched = enriched.filter(
        (w) =>
          w.id.toLowerCase().includes(search) ||
          (w.assetName || '').toLowerCase().includes(search) ||
          (w.assetSerial || '').toLowerCase().includes(search) ||
          w.faultDescription.toLowerCase().includes(search) ||
          w.assignedTo.toLowerCase().includes(search)
      );
    }
    enriched.sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
    return enriched as T;
  }

  if (method === 'POST' && apiPath === '/work-orders') {
    requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN');
    const b = (body || {}) as Record<string, unknown>;
    if (!b.assetId || !b.faultDescription || !String(b.faultDescription).trim()) {
      throw new StaticApiError(400, 'Asset and fault description are required.');
    }
    const asset = store.assets.find((a) => a.id === String(b.assetId));
    if (!asset) throw new StaticApiError(404, 'Referenced asset not found.');

    const priority = (b.priority ? String(b.priority) : derivePriorityFromCriticality(asset.criticality)) as WorkOrder['priority'];
    const type = String(b.type || 'CORRECTIVE') as WorkOrder['type'];
    const slaHours = priority === 'CRITICAL' ? 4 : priority === 'HIGH' ? 12 : priority === 'MEDIUM' ? 24 : 72;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const slaDeadline = new Date(nowMs + slaHours * 3600_000).toISOString();
    const capaRequired =
      b.capaRequired !== undefined
        ? Boolean(b.capaRequired)
        : asset.criticality === 'LIFE_SUPPORT' || priority === 'CRITICAL';

    const id = randomId('wo');
    const assignedTo = String(b.assignedTo || 'Rajesh Patel').trim();
    const actor = authUser.name || String(b.reportedBy || 'BME Staff');

    const newWo: WorkOrder = {
      id,
      assetId: asset.id,
      hospitalId: 'hosp-01',
      type,
      priority,
      status: 'OPEN',
      reportedBy: actor,
      assignedTo,
      reportedAt: nowIso,
      acknowledgedAt: null,
      closedAt: null,
      faultDescription: String(b.faultDescription).trim(),
      findings: null,
      partsUsed: null,
      laborHours: 0,
      slaDeadline,
      escalationLevel: 0,
      capaRequired,
      capaId: null,
      vendorId: b.vendorId ? String(b.vendorId) : null,
      signedOffBy: null,
      signedOffAt: null,
      supervisorApprovedBy: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.workOrders.push(newWo);
    recordActivity(store, id, 'CREATED', null, 'OPEN', `Work order created (${priority} · ${type})`, actor);

    if (type === 'CORRECTIVE' && asset.status === 'ACTIVE') {
      asset.status = 'UNDER_MAINTENANCE';
      asset.updatedAt = nowIso;
    }

    addNotification(store, {
      title: `Work Order Assigned (${priority})`,
      message: `${id.toUpperCase()} assigned to ${assignedTo} for ${asset.name}.`,
      severity: priority === 'CRITICAL' ? 'CRITICAL' : 'INFO',
      channel: 'IN_APP',
      targetRole: 'ALL',
      entityType: 'work_order',
      entityId: id,
    });
    saveStore(store);
    return enrichWorkOrder(store, newWo) as T;
  }

  const woMatch = apiPath.match(/^\/work-orders\/([^/]+)(?:\/(capa|photos|signoff|close))?$/);
  if (woMatch) {
    const woId = decodeURIComponent(woMatch[1]);
    const subAction = woMatch[2];
    const wo = store.workOrders.find((w) => w.id === woId);
    if (!wo) throw new StaticApiError(404, 'Work order not found');

    if (!subAction && method === 'GET') {
      if (authUser.role === 'VENDOR' && wo.vendorId !== authUser.vendorId) {
        throw new StaticApiError(403, 'Vendors can only access their assigned work orders.');
      }
      const capa = store.capas.find((c) => c.workOrderId === woId) ?? null;
      const activities = store.activities
        .filter((a) => a.workOrderId === woId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const photos = store.photos
        .filter((p) => p.workOrderId === woId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        workOrder: enrichWorkOrder(store, wo),
        capa,
        activities,
        photos,
      } as T;
    }

    if (!subAction && method === 'PUT') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN');
      if (authUser.role === 'VENDOR' && wo.vendorId !== authUser.vendorId) {
        throw new StaticApiError(403, 'Access denied to this work order.');
      }
      const b = (body || {}) as Record<string, unknown>;
      const prevStatus = wo.status;
      const targetStatus = b.status ? (String(b.status) as WorkOrderStatus) : prevStatus;

      if (targetStatus === 'CLOSED') {
        const capa = store.capas.find((c) => c.workOrderId === woId) ?? null;
        const gate = canCloseWorkOrder(wo, capa);
        if (!gate.allowed) {
          throw new StaticApiError(422, gate.reason || 'CAPA gate failed', 'CAPA_ENFORCEMENT_GATE');
        }
      }

      const nowIso = new Date().toISOString();
      if (targetStatus !== 'OPEN' && !wo.acknowledgedAt) {
        wo.acknowledgedAt = nowIso;
      }
      wo.closedAt = targetStatus === 'CLOSED' ? wo.closedAt || nowIso : null;
      wo.status = targetStatus;
      if (b.findings !== undefined) wo.findings = String(b.findings);
      if (b.partsUsed !== undefined) wo.partsUsed = String(b.partsUsed);
      if (b.laborHours !== undefined) wo.laborHours = Number(b.laborHours);
      if (b.assignedTo !== undefined) wo.assignedTo = String(b.assignedTo);
      wo.updatedAt = nowIso;

      const actor = authUser.name || 'BME Engineer';
      if (targetStatus !== prevStatus) {
        recordActivity(
          store,
          wo.id,
          'STATUS_CHANGE',
          prevStatus,
          targetStatus,
          `Status transitioned from ${prevStatus} to ${targetStatus}`,
          actor
        );
      } else if (b.findings !== undefined || b.partsUsed !== undefined || b.laborHours !== undefined) {
        recordActivity(
          store,
          wo.id,
          'NOTES_UPDATED',
          prevStatus,
          targetStatus,
          'Updated diagnostic findings, spare parts, and labor hours.',
          actor
        );
      }
      saveStore(store);
      return enrichWorkOrder(store, wo) as T;
    }

    if (subAction === 'capa' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
      const b = (body || {}) as Record<string, unknown>;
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
        throw new StaticApiError(
          400,
          'All 5-Whys (Why 1 through Why 5), corrective action, action owner, due date, and effectiveness verification date are required.'
        );
      }

      const nowIso = new Date().toISOString();
      let existing = store.capas.find((c) => c.workOrderId === woId);
      if (existing) {
        existing.rootCauseWhy1 = String(b.rootCauseWhy1).trim();
        existing.rootCauseWhy2 = String(b.rootCauseWhy2).trim();
        existing.rootCauseWhy3 = String(b.rootCauseWhy3).trim();
        existing.rootCauseWhy4 = String(b.rootCauseWhy4).trim();
        existing.rootCauseWhy5 = String(b.rootCauseWhy5).trim();
        existing.correctiveAction = String(b.correctiveAction).trim();
        existing.actionOwner = String(b.actionOwner).trim();
        existing.actionDueDate = String(b.actionDueDate).trim();
        existing.actionStatus = String(b.actionStatus || 'COMPLETED');
        existing.effectivenessCheckDue = String(b.effectivenessCheckDue).trim();
        existing.effectivenessResult = b.effectivenessResult ? String(b.effectivenessResult).trim() : null;
        existing.effectivenessVerifiedAt = b.effectivenessResult ? nowIso : null;
        existing.updatedAt = nowIso;
      } else {
        existing = {
          id: randomId('capa'),
          workOrderId: woId,
          rootCauseWhy1: String(b.rootCauseWhy1).trim(),
          rootCauseWhy2: String(b.rootCauseWhy2).trim(),
          rootCauseWhy3: String(b.rootCauseWhy3).trim(),
          rootCauseWhy4: String(b.rootCauseWhy4).trim(),
          rootCauseWhy5: String(b.rootCauseWhy5).trim(),
          correctiveAction: String(b.correctiveAction).trim(),
          actionOwner: String(b.actionOwner).trim(),
          actionDueDate: String(b.actionDueDate).trim(),
          actionStatus: String(b.actionStatus || 'COMPLETED'),
          effectivenessCheckDue: String(b.effectivenessCheckDue).trim(),
          effectivenessResult: b.effectivenessResult ? String(b.effectivenessResult).trim() : null,
          effectivenessVerifiedAt: b.effectivenessResult ? nowIso : null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.capas.push(existing);
      }
      wo.capaId = existing.id;
      wo.updatedAt = nowIso;
      recordActivity(
        store,
        wo.id,
        'CAPA_SAVED',
        wo.status,
        wo.status,
        `5-Why CAPA (${existing.id.toUpperCase()}) completed and linked by ${authUser.name || 'BME Staff'}.`,
        authUser.name || 'BME Staff'
      );
      saveStore(store);
      return existing as T;
    }

    if (subAction === 'photos' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN');
      const b = (body || {}) as { caption?: string; imageUrl?: string };
      if (!b.caption?.trim() || !b.imageUrl?.startsWith('data:image/')) {
        throw new StaticApiError(400, 'Photo caption and valid image payload are required.');
      }
      if (b.imageUrl.length > 2_000_000) {
        throw new StaticApiError(400, 'Image attachment exceeds 2MB limit.');
      }
      const nowIso = new Date().toISOString();
      const photo: WorkOrderPhoto = {
        id: randomId('pho'),
        workOrderId: wo.id,
        caption: b.caption.trim(),
        imageUrl: b.imageUrl,
        uploadedBy: authUser.name || 'BME Engineer',
        createdAt: nowIso,
      };
      store.photos.unshift(photo);
      recordActivity(
        store,
        wo.id,
        'PHOTO_ADDED',
        wo.status,
        wo.status,
        `Uploaded inspection photo: ${photo.caption}`,
        photo.uploadedBy
      );
      saveStore(store);
      return photo as T;
    }

    if (subAction === 'signoff' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN');
      const b = (body || {}) as { technicianName?: string; supervisorApprovedBy?: string };
      const nowIso = new Date().toISOString();
      const signer = b.technicianName?.trim() || authUser.name || 'BME Technician';
      const supervisor = b.supervisorApprovedBy?.trim() || null;
      wo.signedOffBy = signer;
      wo.signedOffAt = nowIso;
      if (supervisor) wo.supervisorApprovedBy = supervisor;
      wo.updatedAt = nowIso;
      recordActivity(
        store,
        wo.id,
        'SIGNED_OFF',
        wo.status,
        wo.status,
        `Digital sign-off by ${signer}${supervisor ? ` · Supervisor approved: ${supervisor}` : ''}.`,
        signer
      );
      saveStore(store);
      return enrichWorkOrder(store, wo) as T;
    }

    if (subAction === 'close' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN');
      if (authUser.role === 'VENDOR' && wo.vendorId !== authUser.vendorId) {
        throw new StaticApiError(403, 'Access denied');
      }
      const capa = store.capas.find((c) => c.workOrderId === woId) ?? null;
      const gate = canCloseWorkOrder(wo, capa);
      if (!gate.allowed) {
        throw new StaticApiError(422, gate.reason || 'CAPA gate failed', 'CAPA_ENFORCEMENT_GATE');
      }

      const nowIso = new Date().toISOString();
      const prevStatus = wo.status;
      const b = (body || {}) as Record<string, unknown>;
      const signer = b.technicianName
        ? String(b.technicianName).trim()
        : wo.signedOffBy || authUser.name || 'BME Engineer';
      const supervisor = b.supervisorApprovedBy
        ? String(b.supervisorApprovedBy).trim()
        : wo.supervisorApprovedBy || null;

      wo.status = 'CLOSED';
      if (b.findings !== undefined) wo.findings = String(b.findings);
      if (b.partsUsed !== undefined) wo.partsUsed = String(b.partsUsed);
      if (b.laborHours != null) wo.laborHours = Number(b.laborHours);
      wo.signedOffBy = signer;
      wo.signedOffAt = wo.signedOffAt || nowIso;
      if (supervisor) wo.supervisorApprovedBy = supervisor;
      wo.closedAt = nowIso;
      wo.updatedAt = nowIso;

      recordActivity(
        store,
        wo.id,
        'STATUS_CHANGE',
        prevStatus,
        'CLOSED',
        `Work order closed after verification${wo.capaRequired ? ' (CAPA Gate Passed)' : ''}${supervisor ? ` · Supervisor: ${supervisor}` : ''}.`,
        signer
      );

      const hasCalBlock = store.calibrations.some((c) => c.assetId === wo.assetId && c.isClinicallyBlocked);
      const asset = store.assets.find((a) => a.id === wo.assetId);
      if (!hasCalBlock && asset && asset.status === 'UNDER_MAINTENANCE') {
        asset.status = 'ACTIVE';
        asset.updatedAt = nowIso;
      }

      if (wo.vendorId) {
        const vendor = store.vendors.find((v) => v.id === wo.vendorId);
        if (vendor) {
          vendor.slaComplianceRate = Math.min(100, vendor.slaComplianceRate + (wo.escalationLevel === 0 ? 0.5 : -1.0));
          vendor.performanceScore = calculateVendorScore(
            vendor.avgResponseTime,
            vendor.firstTimeFixRate,
            vendor.slaComplianceRate
          );
        }
      }
      saveStore(store);
      return enrichWorkOrder(store, wo) as T;
    }
  }

  // Preventive Maintenance
  if (method === 'GET' && apiPath === '/pm-schedules') {
    const sorted = [...store.pmSchedules].sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt));
    return sorted.map((pm) => {
      const asset = store.assets.find((a) => a.id === pm.assetId);
      const mapped = enrichPm(store, pm);
      const evaluation = evaluatePmTrigger(mapped, {
        currentRunHours: asset?.runHours || 0,
        currentCycles: asset?.useCycles || 0,
      });
      return { ...mapped, evaluation };
    }) as T;
  }

  if (method === 'POST' && apiPath === '/pm-schedules') {
    requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
    const b = (body || {}) as Record<string, unknown>;
    if (!b.assetId || !b.nextDueAt) {
      throw new StaticApiError(400, 'Asset and next due date are required.');
    }
    const pm: PreventiveMaintenanceSchedule = {
      id: randomId('pm'),
      assetId: String(b.assetId),
      triggerType: String(b.triggerType || 'CALENDAR') as PreventiveMaintenanceSchedule['triggerType'],
      logicOperator: String(b.logicOperator || 'OR') as 'AND' | 'OR',
      intervalDays: b.intervalDays ? Number(b.intervalDays) : 90,
      intervalHours: b.intervalHours ? Number(b.intervalHours) : null,
      intervalCycles: b.intervalCycles ? Number(b.intervalCycles) : null,
      thresholdValue: b.thresholdValue ? Number(b.thresholdValue) : null,
      thresholdOperator: b.thresholdOperator ? (String(b.thresholdOperator) as '>' | '<' | '>=' | '<=') : null,
      lastCompletedAt: null,
      nextDueAt: String(b.nextDueAt),
      standardClause: String(b.standardClause || 'NABH') as AccreditationStandard,
      checklistTemplateId: String(b.checklistTemplateId || 'CHK-STD-GEN'),
      assignedTo: String(b.assignedTo || 'Rajesh Patel'),
      status: 'SCHEDULED',
      overdueBlockDays: b.overdueBlockDays ? Number(b.overdueBlockDays) : 14,
      lastChecklistNotes: null,
    };
    store.pmSchedules.push(pm);
    saveStore(store);
    return enrichPm(store, pm) as T;
  }

  const pmMatch = apiPath.match(/^\/pm-schedules\/([^/]+)(?:\/(execute))?$/);
  if (pmMatch) {
    const pmId = decodeURIComponent(pmMatch[1]);
    const action = pmMatch[2];
    const pm = store.pmSchedules.find((p) => p.id === pmId);
    if (!pm) throw new StaticApiError(404, 'PM schedule not found');

    if (!action && method === 'GET') {
      const asset = store.assets.find((a) => a.id === pm.assetId);
      const mapped = enrichPm(store, pm);
      const evaluation = evaluatePmTrigger(mapped, {
        currentRunHours: asset?.runHours || 0,
        currentCycles: asset?.useCycles || 0,
      });
      const executions = store.pmExecutions
        .filter((ex) => ex.pmScheduleId === pmId)
        .sort((a, b) => b.performedAt.localeCompare(a.performedAt));
      return { ...mapped, evaluation, executions } as T;
    }

    if (action === 'execute' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN');
      const asset = store.assets.find((a) => a.id === pm.assetId);
      if (!asset) throw new StaticApiError(404, 'Asset not found for PM schedule');

      const b = (body || {}) as {
        signedBy?: string;
        signatureDataUrl?: string;
        stepResults?: Array<{ stepId: string; value: string; comment?: string; photoDataUrl?: string; photoName?: string }>;
        notes?: string;
        checklistPassed?: boolean;
      };
      if (!b.signedBy || !b.signedBy.trim()) {
        throw new StaticApiError(400, 'Digital technician sign-off name is required.');
      }
      if (b.signatureDataUrl && !b.signatureDataUrl.startsWith('data:image/')) {
        throw new StaticApiError(400, 'Invalid digital signature format.');
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const intervalDays = Number(pm.intervalDays || 90);
      const nextDue = new Date(nowMs + intervalDays * 24 * 60 * 60 * 1000).toISOString();
      const stepResults = Array.isArray(b.stepResults) ? b.stepResults : [];
      const templateSteps = getChecklistStepsForTemplate(pm.checklistTemplateId);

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
      const execId = randomId('pmx');
      const signer = b.signedBy.trim();
      const certFileName = `SunMedX_PM_Certificate_${asset.serialNumber}_${nowIso.slice(0, 10)}.pdf`;
      const certUrl = `/api/v1/pm-executions/${execId}/certificate`;

      store.pmExecutions.unshift({
        id: execId,
        pmScheduleId: pm.id,
        assetId: asset.id,
        checklistTemplateId: pm.checklistTemplateId,
        performedBy: signer,
        performedAt: nowIso,
        checklistPassed: passed,
        stepResults,
        notes: b.notes ? String(b.notes).trim() : null,
        signatureDataUrl: b.signatureDataUrl ?? null,
        certificateUrl: certUrl,
        certificateFileName: certFileName,
        nextDueAt: nextDue,
      });

      pm.lastCompletedAt = nowIso;
      pm.nextDueAt = nextDue;
      pm.status = passed ? 'COMPLETED' : 'FLAGGED';
      pm.lastChecklistNotes = `Signed by ${signer} (${nowIso.slice(0, 10)}): ${
        passed ? b.notes?.trim() || 'All checklist steps verified.' : `FAILED: ${failedDetails.join('; ')}`
      }`;

      let blockLifted = false;
      let autoCreatedWorkOrder: WorkOrder | null = null;

      if (passed) {
        const hasCalBlock = store.calibrations.some((c) => c.assetId === asset.id && c.isClinicallyBlocked);
        if (!hasCalBlock && asset.status === 'CLINICALLY_BLOCKED') {
          asset.status = 'ACTIVE';
          asset.updatedAt = nowIso;
          blockLifted = true;
        }
      } else {
        if (asset.status !== 'CLINICALLY_BLOCKED') {
          asset.status = 'UNDER_MAINTENANCE';
          asset.updatedAt = nowIso;
        }
        const priority = derivePriorityFromCriticality(asset.criticality);
        const slaHours = priority === 'CRITICAL' ? 4 : priority === 'HIGH' ? 24 : 48;
        const slaDeadline = new Date(nowMs + slaHours * 3600_000).toISOString();
        const woId = randomId('wo');
        const newWo: WorkOrder = {
          id: woId,
          assetId: asset.id,
          hospitalId: asset.hospitalId,
          type: 'CORRECTIVE',
          priority,
          status: 'OPEN',
          reportedBy: signer,
          assignedTo: pm.assignedTo || signer,
          reportedAt: nowIso,
          acknowledgedAt: null,
          closedAt: null,
          faultDescription: `PM Checklist ${pm.checklistTemplateId} failure detected by ${signer}: ${failedDetails.join(' · ')}`,
          findings: b.notes ? String(b.notes).trim() : null,
          partsUsed: null,
          laborHours: 0,
          slaDeadline,
          escalationLevel: 0,
          capaRequired: asset.criticality === 'LIFE_SUPPORT' || priority === 'CRITICAL',
          capaId: null,
          vendorId: null,
          signedOffBy: null,
          signedOffAt: null,
          supervisorApprovedBy: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.workOrders.push(newWo);
        recordActivity(
          store,
          woId,
          'CREATED_FROM_PM_FAILURE',
          null,
          'OPEN',
          `Auto-generated corrective WO after failed PM execution ${execId.toUpperCase()}.`,
          signer
        );
        addNotification(store, {
          title: 'PM Inspection Failed — Corrective WO Created',
          message: `${asset.name} (${asset.serialNumber}) failed ${pm.checklistTemplateId}. Device flagged for review and ${woId.toUpperCase()} opened.`,
          severity: 'CRITICAL',
          channel: 'IN_APP',
          targetRole: 'BME_HEAD',
          entityType: 'work_order',
          entityId: woId,
        });
        autoCreatedWorkOrder = enrichWorkOrder(store, newWo);
      }

      saveStore(store);
      return {
        ...enrichPm(store, pm),
        executionId: execId,
        checklistPassed: passed,
        clinicalBlockLifted: blockLifted,
        certificateUrl: certUrl,
        certificateFileName: certFileName,
        autoCreatedWorkOrder,
      } as T;
    }
  }

  const pmCertMatch = apiPath.match(/^\/pm-executions\/([^/]+)\/certificate$/);
  if (method === 'GET' && pmCertMatch) {
    const execId = decodeURIComponent(pmCertMatch[1]);
    const ex = store.pmExecutions.find((e) => e.id === execId);
    if (!ex) throw new StaticApiError(404, 'PM certificate not found');
    const asset = store.assets.find((a) => a.id === ex.assetId);
    const pm = store.pmSchedules.find((p) => p.id === ex.pmScheduleId);
    return {
      executionId: ex.id,
      pmScheduleId: ex.pmScheduleId,
      assetId: ex.assetId,
      assetName: asset?.name,
      assetSerial: asset?.serialNumber,
      checklistTemplateId: ex.checklistTemplateId,
      standardClause: pm?.standardClause || 'NABH',
      performedBy: ex.performedBy,
      performedAt: ex.performedAt,
      nextDueAt: ex.nextDueAt,
      passed: ex.checklistPassed,
      fileName: ex.certificateFileName || `${execId}.pdf`,
    } as T;
  }

  // Calibrations
  if (method === 'GET' && apiPath === '/calibrations') {
    const sorted = [...store.calibrations].sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt));
    return sorted.map((c) => enrichCalibration(store, c)) as T;
  }

  if (method === 'POST' && apiPath === '/calibrations') {
    requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN');
    const b = (body || {}) as Record<string, unknown>;
    if (!b.assetId || b.postReading === undefined || b.toleranceMin === undefined || b.toleranceMax === undefined) {
      throw new StaticApiError(400, 'Asset, post-reading, and tolerance bounds are required.');
    }
    const asset = store.assets.find((a) => a.id === String(b.assetId));
    if (!asset) throw new StaticApiError(404, 'Referenced asset not found.');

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
      throw new StaticApiError(400, 'Calibration readings and tolerance bounds must be valid numbers.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const nextDueAt = String(b.nextDueAt || new Date(nowMs + 180 * 24 * 60 * 60 * 1000).toISOString());
    const calEval = evaluateCalibrationStatus(postReading, toleranceMin, toleranceMax, nextDueAt, nowMs);
    const id = randomId('cal');
    const isExternal = Boolean(b.isExternalLab) || authUser.role === 'CALIBRATION_LAB';

    const newCal: Calibration = {
      id,
      assetId: asset.id,
      protocolId: String(b.protocolId || 'PROTO-NABL-STD'),
      performedBy: String(b.performedBy || authUser.name || 'NABL Lab'),
      performedAt: nowIso,
      nextDueAt,
      preReading,
      postReading,
      toleranceMin,
      toleranceMax,
      unit: String(b.unit || 'units'),
      result: calEval.result,
      referenceStandard: String(b.referenceStandard || 'Fluke Biomedical Traceable Standard'),
      certificateUrl: `/api/v1/calibrations/${id}/certificate-doc`,
      externalLabId: isExternal ? authUser.id || 'ext-lab' : null,
      externalLabName: isExternal && b.externalLabName ? String(b.externalLabName).trim() : null,
      labAccreditationNo: isExternal && b.labAccreditationNo ? String(b.labAccreditationNo).trim() : null,
      labCertificateNo: isExternal && b.labCertificateNo ? String(b.labCertificateNo).trim() : null,
      certificateFileName: b.certificateFileName ? String(b.certificateFileName).trim() : null,
      isClinicallyBlocked: calEval.isClinicallyBlocked,
      blockedAt: calEval.isClinicallyBlocked ? nowIso : null,
      unblockedAt: null,
    };

    store.calibrations.push(newCal);
    if (calEval.isClinicallyBlocked) {
      asset.status = 'CLINICALLY_BLOCKED';
      asset.updatedAt = nowIso;
      addNotification(store, {
        title: 'Calibration Failed — Clinical Lockout',
        message: `${asset.name} (${asset.serialNumber}) failed ${newCal.protocolId} (${postReading} vs [${toleranceMin}..${toleranceMax}] ${newCal.unit}). Asset clinically blocked.`,
        severity: 'CRITICAL',
        channel: 'WHATSAPP',
        targetRole: 'BME_HEAD',
        entityType: 'calibration',
        entityId: id,
      });
    } else {
      store.calibrations.forEach((c) => {
        if (c.assetId === asset.id && c.id !== id) {
          c.isClinicallyBlocked = false;
          c.unblockedAt = nowIso;
        }
      });
      if (asset.status === 'CLINICALLY_BLOCKED') {
        asset.status = 'ACTIVE';
        asset.updatedAt = nowIso;
      }
    }
    saveStore(store);
    return enrichCalibration(store, newCal) as T;
  }

  const calUploadMatch = apiPath.match(/^\/calibrations\/([^/]+)\/upload-certificate$/);
  if (method === 'POST' && calUploadMatch) {
    requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN');
    const calId = decodeURIComponent(calUploadMatch[1]);
    const cal = store.calibrations.find((c) => c.id === calId);
    if (!cal) throw new StaticApiError(404, 'Calibration record not found');
    const b = (body || {}) as { fileName?: string };
    const cleanName = (b.fileName || `${calId}-certificate.pdf`).trim();
    const url = `/api/v1/calibrations/${calId}/certificate-doc`;
    cal.certificateUrl = url;
    cal.certificateFileName = cleanName;
    saveStore(store);
    return { ok: true, certificateUrl: url, fileName: cleanName } as T;
  }

  const calDocMatch = apiPath.match(/^\/calibrations\/([^/]+)\/certificate-doc$/);
  if (method === 'GET' && calDocMatch) {
    const calId = decodeURIComponent(calDocMatch[1]);
    const cal = store.calibrations.find((c) => c.id === calId);
    if (!cal) throw new StaticApiError(404, 'Certificate not found');
    const asset = store.assets.find((a) => a.id === cal.assetId);
    return {
      calibration: enrichCalibration(store, cal),
      make: asset?.make,
      model: asset?.model,
      hospital: store.hospital.name,
      accreditationTrace: 'ISO/IEC 17025 · NABL Traceable Certificate',
    } as T;
  }

  // Vendors & Contracts
  if (method === 'GET' && apiPath === '/vendors') {
    return [...store.vendors].sort((a, b) => b.performanceScore - a.performanceScore) as T;
  }

  if (method === 'GET' && apiPath === '/contracts') {
    return [...store.contracts]
      .sort((a, b) => a.endDate.localeCompare(b.endDate))
      .map((c) => enrichContract(store, c)) as T;
  }

  if (method === 'POST' && apiPath === '/contracts') {
    requireRole(authUser, 'BME_HEAD', 'SUPER_ADMIN');
    const b = (body || {}) as Record<string, unknown>;
    if (!b.vendorId || !b.startDate || !b.endDate) {
      throw new StaticApiError(400, 'Vendor, start date, and end date are required.');
    }
    const evalCtr = evaluateContractStatus(String(b.endDate));
    const ctr: Contract = {
      id: randomId('ctr'),
      vendorId: String(b.vendorId),
      hospitalId: 'hosp-01',
      contractType: String(b.contractType || 'AMC') as Contract['contractType'],
      startDate: String(b.startDate),
      endDate: String(b.endDate),
      responseTimeHours: Number(b.responseTimeHours) || 4,
      visitFrequency: String(b.visitFrequency || 'Quarterly'),
      coveredAssetIds: Array.isArray(b.coveredAssetIds) ? b.coveredAssetIds.map(String) : [],
      contractValue: Number(b.contractValue) || 0,
      paymentTerms: String(b.paymentTerms || 'Quarterly'),
      status: evalCtr.status,
      renewalReminderSentAt: null,
      visitLog: [],
    };
    store.contracts.push(ctr);
    saveStore(store);
    return enrichContract(store, ctr) as T;
  }

  const ctrMatch = apiPath.match(/^\/contracts\/([^/]+)(?:\/(visits))?$/);
  if (ctrMatch) {
    const ctrId = decodeURIComponent(ctrMatch[1]);
    const sub = ctrMatch[2];
    const ctr = store.contracts.find((c) => c.id === ctrId);
    if (!ctr) throw new StaticApiError(404, 'Contract not found');

    if (!sub && method === 'GET') {
      const coveredAssets = store.assets
        .filter((a) => ctr.coveredAssetIds.includes(a.id))
        .map((a) => enrichAsset(store, a));
      return {
        contract: enrichContract(store, ctr),
        coveredAssets,
      } as T;
    }

    if (sub === 'visits' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'VENDOR', 'SUPER_ADMIN');
      const b = (body || {}) as { engineer?: string; notes?: string };
      if (!b.notes?.trim()) throw new StaticApiError(400, 'Visit notes are required.');
      const logs = ctr.visitLog ? [...ctr.visitLog] : [];
      logs.unshift({
        date: new Date().toISOString().slice(0, 10),
        engineer: b.engineer?.trim() || 'Vendor Service Engineer',
        notes: b.notes.trim(),
      });
      ctr.visitLog = logs;
      saveStore(store);
      return { visitLog: logs } as T;
    }
  }

  if (method === 'GET' && apiPath === '/vendor-portal/work-orders') {
    const isVendor = authUser.role === 'VENDOR';
    const vendorId = isVendor ? authUser.vendorId : query.get('vendorId') || 'vend-01';
    if (isVendor && !vendorId) {
      return { workOrders: [], assets: [], vendor: null } as T;
    }
    const vendor = store.vendors.find((v) => v.id === vendorId) ?? null;
    const wos = store.workOrders
      .filter((w) => w.vendorId === vendorId)
      .sort((a, b) => b.reportedAt.localeCompare(a.reportedAt))
      .map((w) => enrichWorkOrder(store, w));
    const coveredIds = new Set<string>();
    store.contracts
      .filter((c) => c.vendorId === vendorId)
      .forEach((c) => c.coveredAssetIds.forEach((id) => coveredIds.add(id)));
    const assets = store.assets.filter((a) => coveredIds.has(a.id)).map((a) => enrichAsset(store, a));
    return { vendor, workOrders: wos, assets } as T;
  }

  // Compliance
  if (method === 'GET' && apiPath === '/compliance/score') {
    const records = [...store.complianceRecords].sort(
      (a, b) => a.standard.localeCompare(b.standard) || a.clauseId.localeCompare(b.clauseId)
    );
    const summary = calculateComplianceReadiness(records);
    return { summary, records } as T;
  }

  const clauseMatch = apiPath.match(/^\/compliance\/clauses\/([^/]+)$/);
  if (method === 'PUT' && clauseMatch) {
    requireRole(authUser, 'BME_HEAD', 'SUPER_ADMIN');
    const clauseId = decodeURIComponent(clauseMatch[1]);
    const rec = store.complianceRecords.find((r) => r.id === clauseId);
    if (!rec) throw new StaticApiError(404, 'Compliance clause not found');
    const b = (body || {}) as { status?: ComplianceStatus };
    if (!b.status || !['COMPLIANT', 'GAP', 'PENDING'].includes(b.status)) {
      throw new StaticApiError(400, 'Valid compliance status required.');
    }
    rec.status = b.status;
    rec.lastCheckedAt = new Date().toISOString();
    rec.gapSummary =
      b.status === 'COMPLIANT'
        ? 'None'
        : b.status === 'PENDING'
        ? 'Awaiting final QA verification & closure evidence'
        : 'Corrective action / calibration evidence missing';
    saveStore(store);
    return rec as T;
  }

  if (method === 'GET' && apiPath === '/compliance/binder') {
    const requestedStandard = (query.get('standard') || 'NABH').toUpperCase();
    const allRecords = [...store.complianceRecords].sort(
      (a, b) => a.standard.localeCompare(b.standard) || a.clauseId.localeCompare(b.clauseId)
    );
    const summary = calculateComplianceReadiness(allRecords);
    const records =
      requestedStandard && requestedStandard !== 'ALL'
        ? allRecords.filter((r) => r.standard === requestedStandard)
        : allRecords;

    const closedWorkOrders = store.workOrders
      .filter((w) => w.status === 'CLOSED')
      .sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''))
      .map((w) => enrichWorkOrder(store, w));

    const correctiveWorkOrders = store.workOrders
      .filter((w) => w.type === 'CORRECTIVE')
      .sort((a, b) => b.reportedAt.localeCompare(a.reportedAt))
      .map((w) => enrichWorkOrder(store, w));

    const pmEvidence = [...store.pmSchedules]
      .sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt))
      .map((pm) => enrichPm(store, pm));

    const calibrations = [...store.calibrations]
      .sort((a, b) => b.performedAt.localeCompare(a.performedAt))
      .map((c) => enrichCalibration(store, c));

    const capaRecords = [...store.capas]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => {
        const wo = store.workOrders.find((w) => w.id === c.workOrderId);
        const asset = wo ? store.assets.find((a) => a.id === wo.assetId) : undefined;
        return {
          ...c,
          assetName: asset?.name || '',
          assetSerial: asset?.serialNumber || '',
          woStatus: wo?.status || 'OPEN',
        };
      });

    const qualificationMap: Record<UserRole, string> = {
      SUPER_ADMIN: 'Certified Clinical Engineering Systems Lead (CCESL)',
      BME_HEAD: 'M.Tech Biomedical Eng. · NABH/JCI Lead Assessor',
      BME_TECHNICIAN: 'B.E. Biomedical · OEM Ventilator & Defib Certified',
      CALIBRATION_LAB: 'ISO/IEC 17025 NABL Accredited Metrologist',
      VENDOR: 'OEM Factory-Trained Field Service Engineer',
      HOSPITAL_ADMIN: 'MHA Healthcare Operations & Quality Governance',
    };

    const technicians = store.users
      .filter((u) => u.active && ['BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'VENDOR', 'SUPER_ADMIN'].includes(u.role))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((u) => {
        const cleanName = u.name.replace(/\(.*?\)/g, '').trim().toLowerCase();
        const assignedWos = store.workOrders.filter((w) => {
          const wName = w.assignedTo.toLowerCase();
          return cleanName.includes(wName) || wName.includes(cleanName.split(' ')[0] || '');
        });
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          qualification: qualificationMap[u.role] || 'Biomedical Engineering Specialist',
          totalWorkOrders: assignedWos.length,
          closedWorkOrders: assignedWos.filter((w) => w.status === 'CLOSED').length,
          validUntil: '2027-12-31',
        };
      });

    return {
      generatedAt: new Date().toISOString(),
      hospital: `${store.hospital.name} (${store.hospital.code})`,
      standard: requestedStandard,
      summary,
      records,
      allRecords,
      pmEvidence,
      closedWorkOrders,
      correctiveWorkOrders,
      calibrations,
      capaRecords,
      technicians,
      callLogSummary: (() => {
        const mappedCalls = [...store.callLogs]
          .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
          .map((cl) => enrichCallLog(store, cl));
        const ackedCalls = mappedCalls.filter((cl) => cl.responseTimeMinutes != null);
        const avgResponseMinutes =
          ackedCalls.length > 0
            ? Math.round(ackedCalls.reduce((sum, cl) => sum + (cl.responseTimeMinutes ?? 0), 0) / ackedCalls.length)
            : null;
        const cutoff90d = Date.now() - 90 * 24 * 60 * 60 * 1000;
        const deviceMap = new Map<string, { assetId: string; assetName: string; assetSerial: string; calls90d: number }>();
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
        return {
          totalCalls: mappedCalls.length,
          openCalls: mappedCalls.filter((cl) => cl.status === 'New' || cl.status === 'Acknowledged').length,
          unacknowledgedCount: mappedCalls.filter((cl) => cl.status === 'New').length,
          avgResponseMinutes,
          convertedToWoCount: mappedCalls.filter((cl) => cl.status === 'Converted to WO').length,
          resolvedAtCallCount: mappedCalls.filter((cl) => cl.status === 'Resolved at Call').length,
          closedCount: mappedCalls.filter((cl) => cl.status === 'Closed').length,
          repeatFailureDevices: Array.from(deviceMap.values())
            .filter((d) => d.calls90d >= 3)
            .sort((a, b) => b.calls90d - a.calls90d),
          recentCalls: mappedCalls.slice(0, 20),
        };
      })(),
    } as T;
  }

  // Quick Search
  if (method === 'GET' && apiPath === '/search') {
    const q = (query.get('q') || '').trim().toLowerCase();
    if (!q) return { assets: [], workOrders: [], vendors: [], callLogs: [] } as T;
    const assets = store.assets
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.serialNumber.toLowerCase().includes(q) ||
          a.make.toLowerCase().includes(q) ||
          a.model.toLowerCase().includes(q) ||
          a.id.toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map((a) => ({
        id: a.id,
        name: a.name,
        make: a.make,
        model: a.model,
        serialNumber: a.serialNumber,
        status: a.status,
        criticality: a.criticality,
        departmentName: store.departments.find((d) => d.id === a.departmentId)?.name,
      }));
    const workOrders = store.workOrders
      .map((w) => enrichWorkOrder(store, w))
      .filter(
        (w) =>
          w.id.toLowerCase().includes(q) ||
          w.faultDescription.toLowerCase().includes(q) ||
          (w.assetName || '').toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map((w) => ({
        id: w.id,
        status: w.status,
        priority: w.priority,
        type: w.type,
        faultDescription: w.faultDescription,
        assetName: w.assetName || w.assetId,
      }));
    const vendors = store.vendors
      .filter((v) => v.name.toLowerCase().includes(q) || v.contactName.toLowerCase().includes(q))
      .slice(0, 4)
      .map((v) => ({
        id: v.id,
        name: v.name,
        contactName: v.contactName,
        performanceScore: v.performanceScore,
      }));
    const canViewCalls = ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(authUser.role);
    const callLogs = canViewCalls
      ? store.callLogs
          .map((cl) => enrichCallLog(store, cl))
          .filter(
            (cl) =>
              cl.id.toLowerCase().includes(q) ||
              cl.callerName.toLowerCase().includes(q) ||
              cl.callerDepartment.toLowerCase().includes(q) ||
              (cl.assetName || '').toLowerCase().includes(q) ||
              (cl.assetSerial || '').toLowerCase().includes(q) ||
              cl.complaintDescription.toLowerCase().includes(q)
          )
          .slice(0, 5)
          .map((cl) => ({
            id: cl.id,
            callerName: cl.callerName,
            callerDepartment: cl.callerDepartment,
            priority: cl.priority,
            status: cl.status,
            assetName: cl.assetName || cl.assetFreeText || 'Unregistered Device',
          }))
      : [];
    return { assets, workOrders, vendors, callLogs } as T;
  }

  // Dashboard KPIs
  if (method === 'GET' && apiPath === '/dashboard/kpis') {
    const assets = store.assets.map((a) => enrichAsset(store, a));
    const workOrders = store.workOrders.map((w) => enrichWorkOrder(store, w));
    const completedOrOnTimePms = store.pmSchedules.filter((p) => p.status !== 'OVERDUE').length;
    const overduePmCount = store.pmSchedules.filter((p) => p.status === 'OVERDUE').length;
    const pmComplianceRate =
      store.pmSchedules.length > 0 ? Math.round((completedOrOnTimePms / store.pmSchedules.length) * 100) : 100;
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
    const pmDueThisWeek = [...store.pmSchedules]
      .sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt))
      .map((pm) => enrichPm(store, pm))
      .filter((pm) => pm.status !== 'COMPLETED' && new Date(pm.nextDueAt).getTime() <= weekCutoffMs)
      .map((pm) => ({
        ...pm,
        daysUntilDue: Math.ceil((new Date(pm.nextDueAt).getTime() - nowMs) / (1000 * 60 * 60 * 24)),
      }));

    const mappedCals = [...store.calibrations]
      .sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt))
      .map((c) => enrichCalibration(store, c));
    const fourteenDayCutoffMs = nowMs + 14 * 24 * 60 * 60 * 1000;
    const calibrationsExpiringSoon = mappedCals
      .filter((cal) => new Date(cal.nextDueAt).getTime() <= fourteenDayCutoffMs)
      .map((cal) => ({
        ...cal,
        daysUntilDue: Math.ceil((new Date(cal.nextDueAt).getTime() - nowMs) / (1000 * 60 * 60 * 24)),
      }));

    const complianceSummary = calculateComplianceReadiness(store.complianceRecords);

    const departmentSummary = [...store.departments]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((dept) => {
        const deptAssets = assets.filter((a) => a.departmentId === dept.id);
        return {
          ...dept,
          totalAssets: deptAssets.length,
          activeCount: deptAssets.filter((a) => a.status === 'ACTIVE').length,
          blockedCount: deptAssets.filter((a) => a.status === 'CLINICALLY_BLOCKED').length,
          maintenanceCount: deptAssets.filter((a) => a.status === 'UNDER_MAINTENANCE').length,
          avgRiskScore:
            deptAssets.length > 0
              ? Math.round(deptAssets.reduce((sum, a) => sum + a.riskScore, 0) / deptAssets.length)
              : 0,
          totalAssetValue: deptAssets.reduce((sum, a) => sum + a.purchaseCost, 0),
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

    const enrichedContracts = store.contracts.map((c) => enrichContract(store, c));
    const warrantyCutoffMs = nowMs + 90 * 24 * 60 * 60 * 1000;
    const fleetFinancials = {
      totalFleetValue: assets.reduce((sum, a) => sum + a.purchaseCost, 0),
      underWarrantyCount: assets.filter((a) => new Date(a.warrantyExpiry).getTime() > nowMs).length,
      expiringWarrantyCount: assets.filter((a) => {
        const exp = new Date(a.warrantyExpiry).getTime();
        return exp > nowMs && exp <= warrantyCutoffMs;
      }).length,
      activeContractsCount: enrichedContracts.filter((c) => c.status === 'ACTIVE').length,
      expiringContractsCount: enrichedContracts.filter((c) => c.status === 'EXPIRING').length,
      totalContractValue: enrichedContracts.reduce((sum, c) => sum + c.contractValue, 0),
    };

    const recentActivity = [...store.activities]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 8)
      .map((act) => {
        const wo = store.workOrders.find((w) => w.id === act.workOrderId);
        const asset = wo ? store.assets.find((a) => a.id === wo.assetId) : undefined;
        return {
          ...act,
          assetId: wo?.assetId || '',
          assetName: asset?.name || '',
          priority: wo?.priority || 'MEDIUM',
        };
      });

    const vendorSummary = [...store.vendors]
      .sort((a, b) => b.performanceScore - a.performanceScore)
      .map((v) => ({
        id: v.id,
        name: v.name,
        contactName: v.contactName,
        performanceScore: v.performanceScore,
        avgResponseTime: v.avgResponseTime,
        firstTimeFixRate: v.firstTimeFixRate,
        slaComplianceRate: v.slaComplianceRate,
      }));

    return {
      hospital: store.hospital,
      totalAssets: assets.length,
      clinicallyBlockedCount: statusBreakdown.CLINICALLY_BLOCKED,
      mtbfHours,
      mttrHours,
      pmComplianceRate,
      totalPmSchedules: store.pmSchedules.length,
      overduePmCount,
      totalCalibrations: mappedCals.length,
      failedCalibrationsCount: mappedCals.filter((c) => c.result === 'FAIL').length,
      openWorkOrdersCount: openWos.length,
      pendingCapaCount: openWos.filter((w) => w.status === 'PENDING_CAPA').length,
      closedWorkOrdersCount: workOrders.filter((w) => w.status === 'CLOSED').length,
      totalWorkOrdersCount: workOrders.length,
      capaStats: {
        totalCapaCount: store.capas.length,
        verifiedCapaCount: store.capas.filter((c) => c.actionStatus === 'VERIFIED').length,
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
      openCallsCount: store.callLogs.filter((cl) => cl.status === 'New' || cl.status === 'Acknowledged').length,
      unacknowledgedCallsCount: store.callLogs.filter((cl) => cl.status === 'New').length,
    } as T;
  }

  // Scheduled Reports
  if (method === 'GET' && apiPath === '/reports') {
    return [...store.scheduledReports].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) as T;
  }

  if (method === 'POST' && apiPath === '/reports') {
    requireRole(authUser, 'BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN');
    const b = (body || {}) as { name?: string; module?: string; frequency?: string; recipients?: string; format?: string };
    if (!b.name?.trim() || !b.recipients?.trim()) {
      throw new StaticApiError(400, 'Report name and recipients are required.');
    }
    const report: ScheduledReport = {
      id: randomId('rep'),
      name: b.name.trim(),
      module: (b.module || 'KPI_SUMMARY') as ScheduledReport['module'],
      frequency: (b.frequency || 'WEEKLY') as ScheduledReport['frequency'],
      recipients: b.recipients.trim(),
      format: (b.format || 'PDF') as ScheduledReport['format'],
      lastRunAt: null,
      createdAt: new Date().toISOString(),
    };
    store.scheduledReports.unshift(report);
    saveStore(store);
    return report as T;
  }

  // Notifications
  if (method === 'GET' && apiPath === '/notifications') {
    if (checkCallLogEscalationsOnStore(store) > 0) saveStore(store);
    const isSuper = authUser.role === 'SUPER_ADMIN';
    return [...store.notifications]
      .filter((n) => isSuper || n.targetRole === 'ALL' || n.targetRole === authUser.role)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30) as T;
  }

  const notifReadMatch = apiPath.match(/^\/notifications\/([^/]+)\/read$/);
  if (method === 'POST' && notifReadMatch) {
    const nid = decodeURIComponent(notifReadMatch[1]);
    const item = store.notifications.find((n) => n.id === nid);
    if (item) {
      item.read = true;
      saveStore(store);
    }
    return { ok: true } as T;
  }

  if (method === 'POST' && apiPath === '/notifications/read-all') {
    store.notifications.forEach((n) => {
      n.read = true;
    });
    saveStore(store);
    return { ok: true } as T;
  }

  // Users (exclude Super Admin & foreign demo visitor accounts in demo/tenant context)
  if (method === 'GET' && apiPath === '/users/directory') {
    const tenantOnly = authUser.role !== 'SUPER_ADMIN' || query.get('tenantOnly') === '1';
    return store.users
      .filter((u) => {
        if (!u.active) return false;
        if (!tenantOnly) return true;
        return u.role !== 'SUPER_ADMIN' && (!u.isDemo || u.id === authUser.id);
      })
      .sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name))
      .map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        departmentId: u.departmentId,
      })) as T;
  }

  if (method === 'GET' && apiPath === '/users') {
    requireRole(authUser, 'SUPER_ADMIN', 'BME_HEAD');
    const tenantOnly = authUser.role !== 'SUPER_ADMIN' || query.get('tenantOnly') === '1';
    return store.users
      .filter((u) => {
        if (!tenantOnly) return true;
        return u.role !== 'SUPER_ADMIN' && (!u.isDemo || u.id === authUser.id);
      })
      .slice()
      .sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name))
      .map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        departmentId: u.departmentId,
        vendorId: u.vendorId,
        active: u.active,
        isDemo: Boolean(u.isDemo),
        createdAt: u.createdAt,
      })) as T;
  }

  if (method === 'POST' && apiPath === '/users') {
    requireRole(authUser, 'SUPER_ADMIN');
    const b = (body || {}) as { email?: string; name?: string; role?: UserRole; password?: string; vendorId?: string };
    if (!b.email?.includes('@') || !b.name?.trim() || !b.role || !b.password || b.password.length < 8) {
      throw new StaticApiError(400, 'Valid email, name, role, and password (8+ chars) are required.');
    }
    const cleanEmail = b.email.trim().toLowerCase();
    if (store.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      throw new StaticApiError(409, 'User with this email already exists.');
    }
    const newUser: StoredUser = {
      id: randomId('usr'),
      email: cleanEmail,
      name: b.name.trim(),
      role: b.role,
      departmentId: null,
      vendorId: b.vendorId || null,
      passwordHash: await hashPassword(b.password),
      active: true,
      createdAt: new Date().toISOString(),
    };
    store.users.push(newUser);
    saveStore(store);
    return {
      id: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role,
      vendorId: newUser.vendorId,
      active: true,
    } as T;
  }

  if (method === 'POST' && apiPath === '/system/run-checks') {
    requireRole(authUser, 'BME_HEAD', 'SUPER_ADMIN');
    const summary = runChecksOnStore(store);
    saveStore(store);
    return summary as T;
  }

  // Call Log & Complaint Register
  if (method === 'GET' && apiPath === '/call-logs') {
    requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN');
    if (checkCallLogEscalationsOnStore(store) > 0) saveStore(store);

    const statusFilter = query.get('status');
    const priorityFilter = query.get('priority');
    const departmentFilter = query.get('department');
    const channelFilter = query.get('channel');
    const assetIdFilter = query.get('assetId');
    const fromDate = query.get('from');
    const toDate = query.get('to');
    const search = (query.get('search') || '').trim().toLowerCase();

    const allEnriched = [...store.callLogs]
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .map((cl) => enrichCallLog(store, cl));

    const items = allEnriched.filter((cl) => {
      if (statusFilter && statusFilter !== 'ALL' && cl.status !== statusFilter) return false;
      if (priorityFilter && priorityFilter !== 'ALL' && cl.priority !== priorityFilter) return false;
      if (departmentFilter && departmentFilter !== 'ALL' && cl.callerDepartment !== departmentFilter) return false;
      if (channelFilter && channelFilter !== 'ALL' && cl.channel !== channelFilter) return false;
      if (assetIdFilter && cl.assetId !== assetIdFilter) return false;
      if (fromDate && cl.receivedAt.slice(0, 10) < fromDate) return false;
      if (toDate && cl.receivedAt.slice(0, 10) > toDate) return false;
      if (search) {
        const hay = `${cl.id} ${cl.callerName} ${cl.callerDepartment} ${cl.assetName || ''} ${cl.assetSerial || ''} ${cl.assetFreeText || ''} ${cl.complaintDescription}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const todayPrefix = new Date().toISOString().slice(0, 10);
    const acked = allEnriched.filter((cl) => cl.responseTimeMinutes != null);
    const avgResponseMinutes =
      acked.length > 0
        ? Math.round(acked.reduce((sum, cl) => sum + (cl.responseTimeMinutes ?? 0), 0) / acked.length)
        : null;
    const convertedCount = allEnriched.filter((cl) => cl.status === 'Converted to WO').length;

    return {
      items,
      summary: {
        totalCalls: allEnriched.length,
        openCalls: allEnriched.filter((cl) => cl.status === 'New' || cl.status === 'Acknowledged').length,
        unacknowledgedCount: allEnriched.filter((cl) => cl.status === 'New').length,
        avgResponseMinutes,
        callsToday: allEnriched.filter((cl) => cl.receivedAt.slice(0, 10) === todayPrefix).length,
        convertedToWoPct: allEnriched.length > 0 ? Math.round((convertedCount / allEnriched.length) * 100) : 0,
      },
    } as T;
  }

  if (method === 'POST' && apiPath === '/call-logs') {
    requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
    const b = (body || {}) as Record<string, unknown>;
    const callerName = String(b.callerName ?? '').trim();
    const callerDepartment = String(b.callerDepartment ?? '').trim();
    const callerPhone = b.callerPhone ? String(b.callerPhone).trim() : null;
    const channel = String(b.channel ?? '') as CallChannel;
    const complaintCategory = String(b.complaintCategory ?? '') as ComplaintCategory;
    const complaintDescription = String(b.complaintDescription ?? '').trim();
    const rawAssetId = b.assetId ? String(b.assetId).trim() : null;
    const assetFreeText = b.assetFreeText ? String(b.assetFreeText).trim() : null;

    if (!callerName || !callerDepartment || !complaintDescription) {
      throw new StaticApiError(400, 'Caller name, department, and complaint description are required.');
    }
    if (!['Phone', 'WhatsApp', 'Walk-in', 'QR Scan', 'Email'].includes(channel)) {
      throw new StaticApiError(400, 'Invalid intake channel.');
    }
    if (
      ![
        'Breakdown',
        'Alarm/Error',
        'Performance Issue',
        'Safety Concern',
        'Consumable/Accessory',
        'Request for Service',
        'Other',
      ].includes(complaintCategory)
    ) {
      throw new StaticApiError(400, 'Invalid complaint category.');
    }
    if (!rawAssetId && !assetFreeText) {
      throw new StaticApiError(400, 'Select a registered device or enter free-text device details.');
    }
    const asset = rawAssetId ? store.assets.find((a) => a.id === rawAssetId) : undefined;
    if (rawAssetId && !asset) {
      throw new StaticApiError(404, 'Selected equipment asset was not found.');
    }

    const priority: CallPriority =
      b.priority && ['Critical', 'High', 'Medium', 'Low'].includes(String(b.priority))
        ? (String(b.priority) as CallPriority)
        : asset?.criticality === 'LIFE_SUPPORT'
          ? 'Critical'
          : asset?.criticality === 'DIAGNOSTIC'
            ? 'High'
            : 'Medium';

    let maxNum = 0;
    for (const r of store.callLogs) {
      const m = r.id.match(/^CL-(\d+)$/i);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    const nextId = `CL-${String(maxNum + 1).padStart(4, '0')}`;
    const nowIso = new Date().toISOString();
    const actor = authUser.name || 'BME Staff';

    const newCall: CallLog = {
      id: nextId,
      receivedAt: nowIso,
      loggedBy: actor,
      callerName,
      callerDepartment,
      callerPhone,
      channel,
      assetId: rawAssetId,
      assetFreeText: rawAssetId ? null : assetFreeText,
      complaintCategory,
      complaintDescription,
      priority,
      status: 'New',
      acknowledgedAt: null,
      acknowledgedBy: null,
      linkedWorkOrderId: null,
      resolutionNote: null,
      closedAt: null,
      escalationLevel: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.callLogs.unshift(newCall);
    const deviceLabel = asset ? asset.name : assetFreeText || 'Unregistered Device';
    recordCallLogActivity(
      store,
      nextId,
      'LOGGED',
      null,
      'New',
      `${priority} call logged via ${channel} from ${callerDepartment} (${callerName}) for ${deviceLabel}.`,
      actor
    );
    if (priority === 'Critical') {
      addNotification(store, {
        title: `New Critical Call Logged (${nextId})`,
        message: `${callerDepartment} reported ${complaintCategory} on ${deviceLabel} via ${channel}.`,
        severity: 'CRITICAL',
        channel: 'IN_APP',
        targetRole: 'BME_HEAD',
        entityType: 'call_log',
        entityId: nextId,
      });
    }
    saveStore(store);
    return enrichCallLog(store, newCall) as T;
  }

  const callMatch = apiPath.match(/^\/call-logs\/([^/]+)(?:\/(acknowledge|convert))?$/);
  if (callMatch) {
    const callId = decodeURIComponent(callMatch[1]);
    const subAction = callMatch[2];
    const cl = store.callLogs.find((c) => c.id === callId);
    if (!cl) throw new StaticApiError(404, 'Call log record not found.');

    if (!subAction && method === 'GET') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN');
      if (checkCallLogEscalationsOnStore(store) > 0) saveStore(store);
      const asset = cl.assetId ? store.assets.find((a) => a.id === cl.assetId) : undefined;
      const openWorkOrdersOnAsset = cl.assetId
        ? store.workOrders
            .filter((w) => w.assetId === cl.assetId && w.status !== 'CLOSED')
            .sort((a, b) => b.reportedAt.localeCompare(a.reportedAt))
            .map((w) => enrichWorkOrder(store, w))
        : [];
      let assetBlockReason: string | null = null;
      if (asset?.status === 'CLINICALLY_BLOCKED') {
        const calFail = store.calibrations.find((c) => c.assetId === asset.id && c.isClinicallyBlocked);
        const pmOverdue = store.pmSchedules.find((p) => p.assetId === asset.id && p.status === 'OVERDUE');
        if (calFail) {
          assetBlockReason = `Calibration failed (${calFail.protocolId} on ${calFail.performedAt.slice(0, 10)})`;
        } else if (pmOverdue) {
          assetBlockReason = `Overdue PM (${pmOverdue.checklistTemplateId} due ${pmOverdue.nextDueAt.slice(0, 10)})`;
        } else {
          assetBlockReason = 'Device is flagged Clinically Blocked out of clinical service.';
        }
      }
      const cutoff90dMs = Date.now() - 90 * 24 * 60 * 60 * 1000;
      const repeatComplaints = cl.assetId
        ? store.callLogs
            .filter((o) => o.assetId === cl.assetId && o.id !== cl.id && new Date(o.receivedAt).getTime() >= cutoff90dMs)
            .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
            .map((o) => enrichCallLog(store, o))
        : [];
      const repeatCount90d = cl.assetId
        ? repeatComplaints.length + (new Date(cl.receivedAt).getTime() >= cutoff90dMs ? 1 : 0)
        : 0;
      const timeline = store.callLogActivities
        .filter((t) => t.callLogId === cl.id)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      return {
        callLog: enrichCallLog(store, cl),
        asset: asset ? enrichAsset(store, asset) : null,
        assetBlockReason,
        openWorkOrdersOnAsset,
        timeline,
        repeatComplaints,
        repeatCount90d,
      } as T;
    }

    if (!subAction && method === 'PUT') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
      if (cl.status === 'Closed') {
        throw new StaticApiError(409, 'A closed call log cannot be edited.');
      }
      const b = (body || {}) as Record<string, unknown>;
      const actor = authUser.name || 'BME Staff';
      const nowIso = new Date().toISOString();
      const action = b.action ? String(b.action).toUpperCase() : '';
      const prevStatus = cl.status;

      if (action === 'ADD_NOTE') {
        const note = String(b.note ?? '').trim();
        if (!note) throw new StaticApiError(400, 'Note text is required.');
        cl.updatedAt = nowIso;
        recordCallLogActivity(store, cl.id, 'NOTE_ADDED', prevStatus, prevStatus, note, actor);
        saveStore(store);
        return enrichCallLog(store, cl) as T;
      }

      if (action === 'RESOLVE_AT_CALL') {
        const resolutionNote = String(b.resolutionNote ?? '').trim();
        if (!resolutionNote) {
          throw new StaticApiError(400, 'A resolution note is required to resolve a call without a Work Order.');
        }
        const nextStatus: CallLogStatus = b.closeImmediately ? 'Closed' : 'Resolved at Call';
        cl.status = nextStatus;
        cl.resolutionNote = resolutionNote;
        cl.acknowledgedAt = cl.acknowledgedAt || nowIso;
        cl.acknowledgedBy = cl.acknowledgedBy || actor;
        cl.closedAt = nowIso;
        cl.updatedAt = nowIso;
        recordCallLogActivity(store, cl.id, 'RESOLVED_AT_CALL', prevStatus, nextStatus, `Resolved at call: ${resolutionNote}`, actor);
        saveStore(store);
        return enrichCallLog(store, cl) as T;
      }

      if (action === 'CLOSE') {
        const resolutionNote = String(b.resolutionNote ?? cl.resolutionNote ?? '').trim();
        if (!resolutionNote && !cl.linkedWorkOrderId) {
          throw new StaticApiError(400, 'Provide a resolution summary before closing this call.');
        }
        cl.status = 'Closed';
        if (resolutionNote) cl.resolutionNote = resolutionNote;
        cl.acknowledgedAt = cl.acknowledgedAt || nowIso;
        cl.acknowledgedBy = cl.acknowledgedBy || actor;
        cl.closedAt = cl.closedAt || nowIso;
        cl.updatedAt = nowIso;
        recordCallLogActivity(store, cl.id, 'CLOSED', prevStatus, 'Closed', resolutionNote ? `Call closed: ${resolutionNote}` : 'Call marked Closed.', actor);
        saveStore(store);
        return enrichCallLog(store, cl) as T;
      }

      if (b.callerName != null) cl.callerName = String(b.callerName).trim();
      if (b.callerDepartment != null) cl.callerDepartment = String(b.callerDepartment).trim();
      if (b.callerPhone !== undefined) cl.callerPhone = b.callerPhone ? String(b.callerPhone).trim() : null;
      if (b.complaintCategory != null) cl.complaintCategory = String(b.complaintCategory) as ComplaintCategory;
      if (b.complaintDescription != null) cl.complaintDescription = String(b.complaintDescription).trim();
      if (b.priority != null) cl.priority = String(b.priority) as CallPriority;
      if (b.status != null) cl.status = String(b.status) as CallLogStatus;
      if (b.resolutionNote != null) cl.resolutionNote = String(b.resolutionNote).trim();
      if (cl.status === 'Closed' || cl.status === 'Resolved at Call') {
        cl.closedAt = cl.closedAt || nowIso;
      }
      cl.updatedAt = nowIso;
      recordCallLogActivity(store, cl.id, 'UPDATED', prevStatus, cl.status, b.note ? String(b.note).trim() : 'Call log fields updated.', actor);
      saveStore(store);
      return enrichCallLog(store, cl) as T;
    }

    if (subAction === 'acknowledge' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
      if (cl.status === 'Closed' || cl.status === 'Resolved at Call') {
        throw new StaticApiError(409, 'Cannot acknowledge a resolved or closed call.');
      }
      const b = (body || {}) as { note?: string };
      const nowIso = new Date().toISOString();
      const actor = authUser.name || 'BME Staff';
      const prevStatus = cl.status;
      cl.acknowledgedAt = cl.acknowledgedAt || nowIso;
      cl.acknowledgedBy = cl.acknowledgedBy || actor;
      if (cl.status === 'New') cl.status = 'Acknowledged';
      cl.updatedAt = nowIso;
      const respMins = Math.max(0, Math.round((new Date(cl.acknowledgedAt).getTime() - new Date(cl.receivedAt).getTime()) / 60_000));
      recordCallLogActivity(
        store,
        cl.id,
        'ACKNOWLEDGED',
        prevStatus,
        cl.status,
        b.note?.trim() ? `${b.note.trim()} (Response time: ${respMins}m)` : `Call acknowledged by ${actor} (Response time: ${respMins}m).`,
        actor
      );
      saveStore(store);
      return enrichCallLog(store, cl) as T;
    }

    if (subAction === 'convert' && method === 'POST') {
      requireRole(authUser, 'BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN');
      if (cl.status === 'Closed' || cl.status === 'Resolved at Call') {
        throw new StaticApiError(409, 'Closed or resolved calls cannot be converted to a Work Order.');
      }
      if (cl.linkedWorkOrderId) {
        throw new StaticApiError(409, `Call is already converted to Work Order ${cl.linkedWorkOrderId.toUpperCase()}.`);
      }
      const b = (body || {}) as Record<string, unknown>;
      const targetAssetId = String(b.assetId || cl.assetId || '').trim();
      if (!targetAssetId) {
        throw new StaticApiError(400, 'Please select a registered equipment asset before converting to a Work Order.');
      }
      const asset = store.assets.find((a) => a.id === targetAssetId);
      if (!asset) throw new StaticApiError(404, 'Referenced asset not found.');

      const callPriority = (b.priority ? String(b.priority) : cl.priority) as CallPriority;
      const woPriority = (b.woPriority ? String(b.woPriority).toUpperCase() : mapCallPriorityToWoPriority(callPriority)) as WorkOrder['priority'];
      const woType = String(b.type || 'CORRECTIVE').toUpperCase() as WorkOrder['type'];
      const slaHours = woPriority === 'CRITICAL' ? 4 : woPriority === 'HIGH' ? 12 : woPriority === 'MEDIUM' ? 24 : 72;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const slaDeadline = new Date(nowMs + slaHours * 3600_000).toISOString();
      const capaRequired =
        asset.criticality === 'LIFE_SUPPORT' || asset.criticality === 'DIAGNOSTIC' || woPriority === 'CRITICAL'
          ? true
          : Boolean(b.capaRequired);

      const woId = randomId('wo');
      const assignedTo = String(b.assignedTo || 'Rajesh Patel').trim();
      const actor = authUser.name || 'BME Staff';
      const faultDescription = String(b.faultDescription || `[${cl.id}] ${cl.complaintDescription}`).trim();

      const newWo: WorkOrder = {
        id: woId,
        assetId: asset.id,
        hospitalId: 'hosp-01',
        type: woType,
        priority: woPriority,
        status: 'OPEN',
        reportedBy: `${cl.callerName} (${cl.callerDepartment})`,
        assignedTo,
        reportedAt: nowIso,
        acknowledgedAt: null,
        closedAt: null,
        faultDescription,
        findings: null,
        partsUsed: null,
        laborHours: 0,
        slaDeadline,
        escalationLevel: 0,
        capaRequired,
        capaId: null,
        vendorId: b.vendorId ? String(b.vendorId) : null,
        signedOffBy: null,
        signedOffAt: null,
        supervisorApprovedBy: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      store.workOrders.push(newWo);
      recordActivity(store, woId, 'CREATED', null, 'OPEN', `Converted from Call Log ${cl.id} (${woPriority} · ${woType}${capaRequired ? ' · CAPA Gate Active' : ''})`, actor);
      if (woType === 'CORRECTIVE' && asset.status === 'ACTIVE') {
        asset.status = 'UNDER_MAINTENANCE';
        asset.updatedAt = nowIso;
      }

      const prevStatus = cl.status;
      cl.assetId = targetAssetId;
      cl.status = 'Converted to WO';
      cl.linkedWorkOrderId = woId;
      cl.acknowledgedAt = cl.acknowledgedAt || nowIso;
      cl.acknowledgedBy = cl.acknowledgedBy || actor;
      cl.updatedAt = nowIso;
      recordCallLogActivity(store, cl.id, 'CONVERTED_TO_WO', prevStatus, 'Converted to WO', `Converted to Work Order ${woId.toUpperCase()} (${woPriority} · Assigned to ${assignedTo}).`, actor);
      addNotification(store, {
        title: `Call ${cl.id} Converted to ${woId.toUpperCase()}`,
        message: `Work Order ${woId.toUpperCase()} (${woPriority}) created for ${asset.name} and assigned to ${assignedTo}.`,
        severity: woPriority === 'CRITICAL' ? 'CRITICAL' : 'INFO',
        channel: 'IN_APP',
        targetRole: 'ALL',
        entityType: 'work_order',
        entityId: woId,
      });
      saveStore(store);
      return {
        callLog: enrichCallLog(store, cl),
        workOrder: enrichWorkOrder(store, newWo),
      } as T;
    }
  }

  throw new StaticApiError(404, 'API endpoint not found');
}
