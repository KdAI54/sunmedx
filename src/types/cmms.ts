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
