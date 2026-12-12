import type {
  Asset,
  AssetCriticality,
  Calibration,
  CallChannel,
  CallLog,
  CallLogStatus,
  CallPriority,
  CapaRecord,
  CmmsModuleKey,
  ComplaintCategory,
  ComplianceRecord,
  Contract,
  DemoLead,
  EmailAlertStatus,
  InvoiceStatus,
  LeadNote,
  LeadStatus,
  PaymentGatewayConfig,
  PaymentGatewayMode,
  PaymentGatewayProvider,
  PreventiveMaintenanceSchedule,
  SaasClient,
  SaasClientStatus,
  SaasInvoice,
  SubscriptionPlan,
  UserRole,
  WorkOrder,
  WorkOrderStatus,
} from '../types/cmms.ts';
import { randomId } from './crypto.ts';
import { isRazorpayConfiguredEnv, isStripeConfiguredEnv, getPublicGatewayKeysEnv } from './services.ts';
import type { DbClient, ObjectStore, RuntimeEnv } from './types.ts';

export const ALL_MODULE_KEYS: CmmsModuleKey[] = [
  'ASSETS',
  'WORK_ORDERS',
  'PM',
  'CALIBRATION',
  'CONTRACTS',
  'COMPLIANCE',
  'API_DOCS',
];

export const ALLOWED_MODULE_SET = new Set<CmmsModuleKey>(ALL_MODULE_KEYS);
export const ALLOWED_CLIENT_STATUSES = new Set<SaasClientStatus>(['TRIAL', 'ACTIVE', 'SUSPENDED']);
export const ALLOWED_CLIENT_ROLES = new Set<UserRole>([
  'BME_HEAD',
  'BME_TECHNICIAN',
  'HOSPITAL_ADMIN',
  'VENDOR',
  'CALIBRATION_LAB',
]);
export const ALLOWED_GATEWAY_PROVIDERS = new Set<PaymentGatewayProvider>(['RAZORPAY', 'STRIPE', 'BOTH']);
export const ALLOWED_GATEWAY_MODES = new Set<PaymentGatewayMode>(['TEST', 'LIVE']);

export const ALLOWED_DEMO_ROLES = new Set([
  'BME_HEAD',
  'BIOMEDICAL_ENGINEER',
  'HOSPITAL_ADMIN',
  'QUALITY_COMPLIANCE',
  'CLINICAL_OPS',
  'VENDOR_PARTNER',
  'IT_SECURITY',
]);
export const ALLOWED_FLEET_SIZES = new Set(['UNDER_100', '100_500', '500_2000', '2000_PLUS']);
export const ALLOWED_CONTACT_MODES = new Set([
  'LIVE_DEMO',
  'AUDIT_WALKTHROUGH',
  'SECURITY_REVIEW',
  'ENTERPRISE_QUOTE',
]);
export const ALLOWED_DEMO_OPTIONS = new Set([
  'NABH_JCI_AUDIT',
  'PREDICTIVE_PM',
  'CALIBRATION_LOCKOUT',
  'CAPA_WORK_ORDERS',
  'VENDOR_AMC_PORTAL',
  'API_HL7_INTEGRATION',
]);
export const ALLOWED_LEAD_STATUSES = new Set<LeadStatus>([
  'NEW',
  'CONTACTED',
  'QUALIFIED',
  'DEMO_SCHEDULED',
  'CLOSED_WON',
  'ARCHIVED',
]);

export const ALLOWED_CALL_CHANNELS = new Set<CallChannel>([
  'Phone',
  'WhatsApp',
  'Walk-in',
  'QR Scan',
  'Email',
]);

export const ALLOWED_COMPLAINT_CATEGORIES = new Set<ComplaintCategory>([
  'Breakdown',
  'Alarm/Error',
  'Performance Issue',
  'Safety Concern',
  'Consumable/Accessory',
  'Request for Service',
  'Other',
]);

export const ALLOWED_CALL_PRIORITIES = new Set<CallPriority>([
  'Critical',
  'High',
  'Medium',
  'Low',
]);

export const ALLOWED_CALL_STATUSES = new Set<CallLogStatus>([
  'New',
  'Acknowledged',
  'Converted to WO',
  'Resolved at Call',
  'Closed',
]);

export const CALL_LOG_SELECT_BASE = `
  SELECT cl.*,
    a.name as asset_name,
    a.serial_number as asset_serial,
    a.criticality as asset_criticality,
    a.risk_score as asset_risk_score,
    a.status as asset_status,
    a.current_location as asset_location,
    wo.status as linked_work_order_status
  FROM call_logs cl
  LEFT JOIN assets a ON a.id = cl.asset_id
  LEFT JOIN work_orders wo ON wo.id = cl.linked_work_order_id
`;

export const WO_SELECT_BASE = `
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

export function safeParseJsonArray<T>(raw: unknown, fallback: T[]): T[] {
  try {
    const parsed = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function slugifyBrand(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || `tenant-${crypto.randomUUID().slice(0, 4)}`
  );
}

export function isValidLogoUrl(raw: string): boolean {
  if (!raw) return true;
  if (raw.length > 250_000) return false;
  if (/^\/api\/v1\/media\/[a-z0-9_-]+\/[a-zA-Z0-9._-]+$/i.test(raw)) {
    return true;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return true;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
  'application/json': 'json',
};

export function decodeBase64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function maybeOffloadDataUrlToStore(
  store: ObjectStore,
  folder: 'logos' | 'photos' | 'certs',
  prefix: string,
  rawUrl: string
): Promise<string> {
  if (!store.isConfigured || !rawUrl.startsWith('data:')) {
    return rawUrl;
  }
  const match = rawUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return rawUrl;
  const contentType = match[1].toLowerCase();
  const base64 = match[2];
  const ext = MIME_EXT[contentType] || 'bin';
  const fileName = `${prefix}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const key = `${folder}/${fileName}`;
  await store.put(key, decodeBase64ToBytes(base64), contentType);
  return `/api/v1/media/${folder}/${fileName}`;
}

export function mapAssetRow(r: Record<string, unknown>): Asset {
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

export function mapWorkOrderRow(r: Record<string, unknown>): WorkOrder {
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

export function mapCapaRow(r: Record<string, unknown>): CapaRecord {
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

export function mapPmRow(r: Record<string, unknown>): PreventiveMaintenanceSchedule {
  return {
    id: String(r.id),
    assetId: String(r.asset_id),
    assetName: r.asset_name ? String(r.asset_name) : undefined,
    assetSerial: r.asset_serial ? String(r.asset_serial) : undefined,
    departmentName: r.department_name ? String(r.department_name) : undefined,
    assetCriticality: r.asset_criticality as AssetCriticality | undefined,
    triggerType: r.trigger_type as PreventiveMaintenanceSchedule['triggerType'],
    logicOperator: r.logic_operator === 'AND' ? 'AND' : 'OR',
    intervalDays: r.interval_days != null ? Number(r.interval_days) : null,
    intervalHours: r.interval_hours != null ? Number(r.interval_hours) : null,
    intervalCycles: r.interval_cycles != null ? Number(r.interval_cycles) : null,
    thresholdValue: r.threshold_value != null ? Number(r.threshold_value) : null,
    thresholdOperator: r.threshold_operator
      ? (String(r.threshold_operator) as PreventiveMaintenanceSchedule['thresholdOperator'])
      : null,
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

export function mapCalibrationRow(r: Record<string, unknown>): Calibration {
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

export function mapContractRow(r: Record<string, unknown>): Contract {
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

export function mapComplianceRow(r: Record<string, unknown>): ComplianceRecord {
  const status = r.status as ComplianceRecord['status'];
  const woIds = JSON.parse(String(r.evidence_work_order_ids || '[]')) as string[];
  const calIds = JSON.parse(String(r.evidence_calibration_ids || '[]')) as string[];
  return {
    id: String(r.id),
    hospitalId: String(r.hospital_id),
    standard: r.standard as ComplianceRecord['standard'],
    clauseId: String(r.clause_id),
    clauseName: String(r.clause_name),
    requiredEvidence: r.required_evidence
      ? String(r.required_evidence)
      : 'Verified PM checklists, calibration certificates, and signed WO records',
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

export function mapPlanRow(r: Record<string, unknown>): SubscriptionPlan {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    monthlyPriceInr: Number(r.monthly_price_inr ?? 0),
    monthlyPriceUsd: Number(r.monthly_price_usd ?? 0),
    maxAssets: Number(r.max_assets ?? 200),
    maxUsers: Number(r.max_users ?? 15),
    whiteLabelEnabled: Boolean(r.white_label_enabled),
    features: safeParseJsonArray<string>(r.features, []),
    active: Boolean(r.active ?? 1),
  };
}

export function mapClientRow(r: Record<string, unknown>): SaasClient {
  return {
    id: String(r.id),
    hospitalId: String(r.hospital_id),
    name: String(r.name),
    slug: String(r.slug),
    customDomain: String(r.custom_domain || ''),
    brandName: String(r.brand_name),
    brandSubtitle: String(r.brand_subtitle || 'Biomedical Engineering CMMS'),
    logoUrl: String(r.logo_url || ''),
    primaryColor: String(r.primary_color || '#211D70'),
    accentColor: String(r.accent_color || '#D9232E'),
    status: String(r.status || 'ACTIVE') as SaasClientStatus,
    planId: String(r.plan_id),
    planName: r.plan_name ? String(r.plan_name) : undefined,
    maxAssets: Number(r.max_assets ?? 500),
    maxUsers: Number(r.max_users ?? 25),
    enabledModules: safeParseJsonArray<CmmsModuleKey>(r.enabled_modules, ALL_MODULE_KEYS),
    allowedRoles: safeParseJsonArray<UserRole>(r.allowed_roles, [
      'BME_HEAD',
      'BME_TECHNICIAN',
      'HOSPITAL_ADMIN',
      'VENDOR',
      'CALIBRATION_LAB',
    ]),
    convertedFromLeadId: String(r.converted_from_lead_id || ''),
    billingEmail: String(r.billing_email || ''),
    renewalDate: String(r.renewal_date || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || r.created_at || ''),
  };
}

export function mapInvoiceRow(r: Record<string, unknown>): SaasInvoice {
  return {
    id: String(r.id),
    clientId: String(r.client_id),
    clientName: r.client_name ? String(r.client_name) : undefined,
    planId: String(r.plan_id),
    planName: r.plan_name ? String(r.plan_name) : undefined,
    gateway: String(r.gateway || 'RAZORPAY') as 'RAZORPAY' | 'STRIPE',
    amount: Number(r.amount ?? 0),
    currency: String(r.currency || 'INR') as 'INR' | 'USD',
    status: String(r.status || 'PENDING') as InvoiceStatus,
    gatewayOrderId: String(r.gateway_order_id || ''),
    checkoutUrl: String(r.checkout_url || ''),
    paidAt: r.paid_at ? String(r.paid_at) : null,
    createdAt: String(r.created_at || ''),
  };
}

export function mapLeadRow(r: Record<string, unknown>): DemoLead {
  let options: string[] = [];
  try {
    options = JSON.parse(String(r.selected_options || r.selectedOptions || '[]'));
  } catch {
    options = [];
  }
  return {
    id: String(r.id),
    fullName: String(r.full_name ?? r.fullName ?? ''),
    workEmail: String(r.work_email ?? r.workEmail ?? ''),
    phone: String(r.phone ?? ''),
    organization: String(r.organization ?? ''),
    role: String(r.role ?? ''),
    fleetSize: String(r.fleet_size ?? r.fleetSize ?? ''),
    preferredContact: String(r.preferred_contact ?? r.preferredContact ?? ''),
    selectedOptions: Array.isArray(options) ? options : [],
    notes: String(r.notes ?? ''),
    status: String(r.status || 'NEW') as LeadStatus,
    assignedTo: String(r.assigned_to ?? r.assignedTo ?? ''),
    emailStatus: String(r.email_status ?? r.emailStatus ?? 'PENDING') as EmailAlertStatus,
    emailError: String(r.email_error ?? r.emailError ?? ''),
    convertedClientId: String(r.converted_client_id ?? r.convertedClientId ?? ''),
    noteCount: Number(r.note_count ?? r.noteCount ?? 0),
    createdAt: String(r.created_at ?? r.createdAt ?? ''),
    updatedAt: String(r.updated_at || r.created_at || ''),
  };
}

export async function getGatewayConfigAsync(db: DbClient, env: RuntimeEnv): Promise<PaymentGatewayConfig> {
  const row = await db.get<Record<string, unknown>>(
    `SELECT * FROM payment_gateway_config WHERE id = 'default' LIMIT 1`
  );
  const keys = getPublicGatewayKeysEnv(env);
  return {
    activeProvider: String(row?.active_provider || 'BOTH') as PaymentGatewayProvider,
    mode: String(row?.mode || 'TEST') as PaymentGatewayMode,
    defaultCurrency: String(row?.default_currency || 'INR') as 'INR' | 'USD',
    razorpayEnabled: row ? Boolean(row.razorpay_enabled) : true,
    stripeEnabled: row ? Boolean(row.stripe_enabled) : true,
    razorpayUpiEnabled: row ? Boolean(row.razorpay_upi_enabled) : true,
    razorpayConfigured: isRazorpayConfiguredEnv(env),
    stripeConfigured: isStripeConfiguredEnv(env),
    razorpayPublishableId: keys.razorpayPublishableId,
    stripePublishableKey: keys.stripePublishableKey,
    updatedAt: String(row?.updated_at || new Date().toISOString()),
  };
}

export async function getLeadTimelineAsync(db: DbClient, leadId: string): Promise<LeadNote[]> {
  const rows = await db.all<Record<string, unknown>>(
    `SELECT id, demo_request_id as demoRequestId, author_name as authorName, author_role as authorRole,
            note_type as noteType, body, created_at as createdAt
     FROM demo_request_notes
     WHERE demo_request_id = ?
     ORDER BY created_at DESC`,
    [leadId]
  );
  return rows.map((r) => ({
    id: String(r.id),
    demoRequestId: String(r.demoRequestId),
    authorName: String(r.authorName),
    authorRole: String(r.authorRole),
    noteType: String(r.noteType) as LeadNote['noteType'],
    body: String(r.body),
    createdAt: String(r.createdAt),
  }));
}

export async function recordWoActivityAsync(
  db: DbClient,
  workOrderId: string,
  action: string,
  fromStatus: string | null,
  toStatus: string | null,
  note: string,
  performedBy: string
) {
  await db.run(
    `INSERT INTO work_order_activity (id, work_order_id, action, from_status, to_status, note, performed_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('act', 8), workOrderId, action, fromStatus, toStatus, note, performedBy, new Date().toISOString()]
  );
}

export function mapCallLogRow(r: Record<string, unknown>): CallLog {
  const receivedAt = String(r.received_at);
  const acknowledgedAt = r.acknowledged_at ? String(r.acknowledged_at) : null;
  let responseTimeMinutes: number | null = null;
  if (acknowledgedAt) {
    const diffMs = new Date(acknowledgedAt).getTime() - new Date(receivedAt).getTime();
    if (Number.isFinite(diffMs)) {
      responseTimeMinutes = Math.max(0, Math.round(diffMs / 60_000));
    }
  }
  return {
    id: String(r.id),
    receivedAt,
    loggedBy: String(r.logged_by),
    callerName: String(r.caller_name),
    callerDepartment: String(r.caller_department),
    callerPhone: r.caller_phone ? String(r.caller_phone) : null,
    channel: String(r.channel) as CallChannel,
    assetId: r.asset_id ? String(r.asset_id) : null,
    assetFreeText: r.asset_free_text ? String(r.asset_free_text) : null,
    assetName: r.asset_name ? String(r.asset_name) : null,
    assetSerial: r.asset_serial ? String(r.asset_serial) : null,
    assetCriticality: r.asset_criticality ? (String(r.asset_criticality) as AssetCriticality) : null,
    assetRiskScore: r.asset_risk_score != null ? Number(r.asset_risk_score) : null,
    assetStatus: r.asset_status ? (String(r.asset_status) as Asset['status']) : null,
    assetLocation: r.asset_location ? String(r.asset_location) : null,
    complaintCategory: String(r.complaint_category) as ComplaintCategory,
    complaintDescription: String(r.complaint_description),
    priority: String(r.priority) as CallPriority,
    status: String(r.status) as CallLogStatus,
    acknowledgedAt,
    acknowledgedBy: r.acknowledged_by ? String(r.acknowledged_by) : null,
    responseTimeMinutes,
    linkedWorkOrderId: r.linked_work_order_id ? String(r.linked_work_order_id) : null,
    linkedWorkOrderStatus: r.linked_work_order_status
      ? (String(r.linked_work_order_status) as WorkOrderStatus)
      : null,
    resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
    closedAt: r.closed_at ? String(r.closed_at) : null,
    escalationLevel: Number(r.escalation_level ?? 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at || r.created_at),
  };
}

export async function recordCallLogActivityAsync(
  db: DbClient,
  callLogId: string,
  action: string,
  fromStatus: string | null,
  toStatus: string | null,
  note: string,
  performedBy: string
) {
  await db.run(
    `INSERT INTO call_log_activity (id, call_log_id, action, from_status, to_status, note, performed_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('clact', 8), callLogId, action, fromStatus, toStatus, note, performedBy, new Date().toISOString()]
  );
}

