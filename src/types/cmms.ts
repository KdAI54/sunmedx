export type UserRole =
  | 'BME_HEAD'
  | 'BME_TECHNICIAN'
  | 'HOSPITAL_ADMIN'
  | 'VENDOR'
  | 'CALIBRATION_LAB'
  | 'SUPER_ADMIN';

export type AssetCriticality = 'LIFE_SUPPORT' | 'DIAGNOSTIC' | 'THERAPEUTIC';
export type AssetStatus = 'ACTIVE' | 'UNDER_MAINTENANCE' | 'CLINICALLY_BLOCKED' | 'DECOMMISSIONED';

export type WorkOrderType = 'CORRECTIVE' | 'PREVENTIVE' | 'CALIBRATION' | 'INSPECTION';
export type WorkOrderPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type WorkOrderStatus = 'OPEN' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'PENDING_CAPA' | 'CLOSED';

export type PmTriggerType = 'CALENDAR' | 'RUN_HOURS' | 'USE_CYCLES' | 'SENSOR_THRESHOLD' | 'MULTI_CONDITION';
export type AccreditationStandard = 'NABH' | 'JCI' | 'TJC' | 'NFPA99' | 'CDSCO';
export type CalibrationResult = 'PASS' | 'FAIL';
export type ContractType = 'AMC' | 'CMC';
export type ContractStatus = 'ACTIVE' | 'EXPIRING' | 'EXPIRED';
export type ComplianceStatus = 'COMPLIANT' | 'GAP' | 'PENDING';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  departmentId: string | null;
  vendorId: string | null;
  isDemo?: boolean;
}

export interface Hospital {
  id: string;
  name: string;
  code: string;
  city: string;
}

export interface Department {
  id: string;
  hospitalId: string;
  name: string;
  floor: string;
  headName: string;
}

export interface Asset {
  id: string;
  hospitalId: string;
  departmentId: string;
  departmentName?: string;
  name: string;
  make: string;
  model: string;
  serialNumber: string;
  umdnsCode: string;
  ecriCode: string;
  criticality: AssetCriticality;
  purchaseDate: string;
  installationDate: string;
  warrantyExpiry: string;
  expectedLifespanYears: number;
  purchaseCost: number;
  currentLocation: string;
  firmwareVersion: string;
  status: AssetStatus;
  qrCodeUrl: string;
  rfidTag: string | null;
  riskScore: number;
  runHours: number;
  useCycles: number;
  lastPmDate?: string | null;
  calibrationDueDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PartLineItem {
  name: string;
  qty: number;
  cost: number;
}

export interface WorkOrder {
  id: string;
  assetId: string;
  assetName?: string;
  assetSerial?: string;
  assetCriticality?: AssetCriticality;
  assetRiskScore?: number;
  assetStatus?: AssetStatus;
  assetMakeModel?: string;
  assetLocation?: string;
  departmentName?: string;
  hospitalId: string;
  type: WorkOrderType;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  reportedBy: string;
  assignedTo: string;
  reportedAt: string;
  acknowledgedAt: string | null;
  closedAt: string | null;
  faultDescription: string;
  findings: string | null;
  partsUsed: string | null;
  laborHours: number;
  slaDeadline: string;
  escalationLevel: number;
  capaRequired: boolean;
  capaId: string | null;
  vendorId: string | null;
  signedOffBy?: string | null;
  signedOffAt?: string | null;
  supervisorApprovedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkOrderActivity {
  id: string;
  workOrderId: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string;
  performedBy: string;
  createdAt: string;
}

export interface WorkOrderPhoto {
  id: string;
  workOrderId: string;
  caption: string;
  imageUrl: string;
  uploadedBy: string;
  createdAt: string;
}

export interface CapaRecord {
  id: string;
  workOrderId: string;
  rootCauseWhy1: string;
  rootCauseWhy2: string | null;
  rootCauseWhy3: string | null;
  rootCauseWhy4: string | null;
  rootCauseWhy5: string | null;
  correctiveAction: string;
  actionOwner: string;
  actionDueDate: string;
  actionStatus: string;
  effectivenessCheckDue: string;
  effectivenessVerifiedAt: string | null;
  effectivenessResult: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PreventiveMaintenanceSchedule {
  id: string;
  assetId: string;
  assetName?: string;
  assetSerial?: string;
  departmentName?: string;
  assetCriticality?: AssetCriticality;
  triggerType: PmTriggerType;
  logicOperator: 'AND' | 'OR';
  intervalDays: number | null;
  intervalHours: number | null;
  intervalCycles: number | null;
  thresholdValue: number | null;
  thresholdOperator: '>' | '<' | '>=' | '<=' | null;
  lastCompletedAt: string | null;
  nextDueAt: string;
  standardClause: AccreditationStandard;
  checklistTemplateId: string;
  assignedTo: string;
  status: string;
  overdueBlockDays: number;
  lastChecklistNotes?: string | null;
}

export interface PmExecutionRecord {
  id: string;
  pmScheduleId: string;
  assetId: string;
  checklistTemplateId: string;
  performedBy: string;
  performedAt: string;
  checklistPassed: boolean;
  stepResults: Array<{
    stepId: string;
    value: string;
    photoDataUrl?: string;
    photoName?: string;
  }>;
  notes: string | null;
  signatureDataUrl: string | null;
  certificateUrl?: string | null;
  certificateFileName?: string | null;
  nextDueAt: string;
}

export interface Calibration {
  id: string;
  assetId: string;
  assetName?: string;
  assetSerial?: string;
  assetStatus?: AssetStatus;
  departmentName?: string;
  protocolId: string;
  performedBy: string;
  performedAt: string;
  nextDueAt: string;
  preReading: number;
  postReading: number;
  toleranceMin: number;
  toleranceMax: number;
  unit: string;
  result: CalibrationResult;
  referenceStandard: string;
  certificateUrl: string | null;
  externalLabId: string | null;
  externalLabName?: string | null;
  labAccreditationNo?: string | null;
  labCertificateNo?: string | null;
  certificateFileName?: string | null;
  isClinicallyBlocked: boolean;
  blockedAt: string | null;
  unblockedAt: string | null;
}

export interface Vendor {
  id: string;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  performanceScore: number;
  avgResponseTime: number;
  firstTimeFixRate: number;
  slaComplianceRate: number;
  portalAccess: boolean;
}

export interface Contract {
  id: string;
  vendorId: string;
  vendorName?: string;
  hospitalId: string;
  contractType: ContractType;
  startDate: string;
  endDate: string;
  responseTimeHours: number;
  visitFrequency: string;
  coveredAssetIds: string[];
  contractValue: number;
  paymentTerms: string;
  status: ContractStatus;
  renewalReminderSentAt: string | null;
  visitLog?: Array<{ date: string; engineer: string; notes: string }>;
}

export interface ComplianceRecord {
  id: string;
  hospitalId: string;
  standard: AccreditationStandard;
  clauseId: string;
  clauseName: string;
  requiredEvidence?: string;
  evidenceLinked?: string;
  gapSummary?: string;
  status: ComplianceStatus;
  evidenceWorkOrderIds: string[];
  evidenceCalibrationIds: string[];
  lastCheckedAt: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  departmentId: string | null;
  qualification?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'PUSH';
  targetRole: UserRole | 'ALL';
  entityType: string;
  entityId: string;
  read: boolean;
  createdAt: string;
}

export interface ScheduledReport {
  id: string;
  name: string;
  module: 'KPI_SUMMARY' | 'COMPLIANCE_AUDIT' | 'AGEING_FLEET' | 'VENDOR_SLA';
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  recipients: string;
  format: 'PDF' | 'CSV';
  lastRunAt: string | null;
  createdAt: string;
}

export type LeadStatus =
  | 'NEW'
  | 'CONTACTED'
  | 'QUALIFIED'
  | 'DEMO_SCHEDULED'
  | 'CLOSED_WON'
  | 'ARCHIVED';

export type EmailAlertStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED';

export type LeadNoteType = 'CREATED' | 'NOTE' | 'STATUS_CHANGE' | 'ASSIGNMENT' | 'EMAIL_RETRY';

export interface LeadNote {
  id: string;
  demoRequestId: string;
  authorName: string;
  authorRole: string;
  noteType: LeadNoteType;
  body: string;
  createdAt: string;
}

export interface AuthUserTenantBranding {
  clientId: string;
  brandName: string;
  brandSubtitle: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  customDomain: string;
  enabledModules: string[];
  allowedRoles: UserRole[];
}

export interface DemoLead {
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
  status: LeadStatus;
  assignedTo: string;
  emailStatus: EmailAlertStatus;
  emailError: string;
  convertedClientId?: string;
  noteCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LeadsSummary {
  total: number;
  newCount: number;
  qualifiedOrScheduledCount: number;
  emailsSentCount: number;
  emailConfigured: boolean;
}

export interface LeadsListResponse {
  items: DemoLead[];
  summary: LeadsSummary;
}

export interface LeadDetailResponse {
  lead: DemoLead;
  timeline: LeadNote[];
  emailConfigured: boolean;
}

export type SaasClientStatus = 'TRIAL' | 'ACTIVE' | 'SUSPENDED';

export type CmmsModuleKey =
  | 'ASSETS'
  | 'WORK_ORDERS'
  | 'CALL_LOG'
  | 'PM'
  | 'CALIBRATION'
  | 'CONTRACTS'
  | 'COMPLIANCE'
  | 'API_DOCS';

export interface SaasClient {
  id: string;
  hospitalId: string;
  name: string;
  slug: string;
  customDomain: string;
  brandName: string;
  brandSubtitle: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  status: SaasClientStatus;
  planId: string;
  planName?: string;
  maxAssets: number;
  maxUsers: number;
  enabledModules: CmmsModuleKey[];
  allowedRoles: UserRole[];
  convertedFromLeadId: string;
  billingEmail: string;
  renewalDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  monthlyPriceInr: number;
  monthlyPriceUsd: number;
  maxAssets: number;
  maxUsers: number;
  whiteLabelEnabled: boolean;
  features: string[];
  active: boolean;
}

export type PaymentGatewayProvider = 'RAZORPAY' | 'STRIPE' | 'BOTH';
export type PaymentGatewayMode = 'TEST' | 'LIVE';
export type InvoiceStatus = 'PENDING' | 'PAID' | 'FAILED';

export interface PaymentGatewayConfig {
  activeProvider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  defaultCurrency: 'INR' | 'USD';
  razorpayEnabled: boolean;
  stripeEnabled: boolean;
  razorpayUpiEnabled: boolean;
  razorpayConfigured: boolean;
  stripeConfigured: boolean;
  razorpayPublishableId: string;
  stripePublishableKey: string;
  updatedAt: string;
}

export interface SaasInvoice {
  id: string;
  clientId: string;
  clientName?: string;
  planId: string;
  planName?: string;
  gateway: 'RAZORPAY' | 'STRIPE';
  amount: number;
  currency: 'INR' | 'USD';
  status: InvoiceStatus;
  gatewayOrderId: string;
  checkoutUrl: string;
  paidAt: string | null;
  createdAt: string;
}

export interface PlatformOverviewResponse {
  metrics: {
    totalClients: number;
    activeClients: number;
    trialClients: number;
    mrrInr: number;
    mrrUsd: number;
    openLeads: number;
    paidInvoicesCount: number;
  };
  clients: SaasClient[];
  plans: SubscriptionPlan[];
  invoices: SaasInvoice[];
  gatewayConfig: PaymentGatewayConfig;
}

export type CallChannel = 'Phone' | 'WhatsApp' | 'Walk-in' | 'QR Scan' | 'Email';

export type ComplaintCategory =
  | 'Breakdown'
  | 'Alarm/Error'
  | 'Performance Issue'
  | 'Safety Concern'
  | 'Consumable/Accessory'
  | 'Request for Service'
  | 'Other';

export type CallPriority = 'Critical' | 'High' | 'Medium' | 'Low';

export type CallLogStatus =
  | 'New'
  | 'Acknowledged'
  | 'Converted to WO'
  | 'Resolved at Call'
  | 'Closed';

export interface CallLog {
  id: string;
  receivedAt: string;
  loggedBy: string;
  callerName: string;
  callerDepartment: string;
  callerPhone: string | null;
  channel: CallChannel;
  assetId: string | null;
  assetFreeText: string | null;
  assetName?: string | null;
  assetSerial?: string | null;
  assetCriticality?: AssetCriticality | null;
  assetRiskScore?: number | null;
  assetStatus?: AssetStatus | null;
  assetLocation?: string | null;
  complaintCategory: ComplaintCategory;
  complaintDescription: string;
  priority: CallPriority;
  status: CallLogStatus;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  responseTimeMinutes?: number | null;
  linkedWorkOrderId: string | null;
  linkedWorkOrderStatus?: WorkOrderStatus | null;
  resolutionNote: string | null;
  closedAt: string | null;
  escalationLevel: number;
  createdAt: string;
  updatedAt: string;
}

export interface CallLogActivity {
  id: string;
  callLogId: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string;
  performedBy: string;
  createdAt: string;
}

export interface CallLogsSummary {
  totalCalls: number;
  openCalls: number;
  unacknowledgedCount: number;
  avgResponseMinutes: number | null;
  callsToday: number;
  convertedToWoPct: number;
}

export interface CallLogListResponse {
  items: CallLog[];
  summary: CallLogsSummary;
}

export interface CallLogDetailPayload {
  callLog: CallLog;
  asset: Asset | null;
  assetBlockReason: string | null;
  openWorkOrdersOnAsset: WorkOrder[];
  timeline: CallLogActivity[];
  repeatComplaints: CallLog[];
  repeatCount90d: number;
}
