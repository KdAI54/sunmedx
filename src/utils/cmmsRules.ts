import type {
  AccreditationStandard,
  Asset,
  AssetCriticality,
  Calibration,
  CalibrationResult,
  CallLogStatus,
  CallPriority,
  CapaRecord,
  ComplianceRecord,
  ContractStatus,
  PreventiveMaintenanceSchedule,
  WorkOrder,
  WorkOrderPriority,
} from '../types/cmms';

export interface RiskInput {
  criticality: AssetCriticality;
  ageYears: number;
  expectedLifespanYears: number;
  openWorkOrdersCount: number;
  recentFailuresCount: number;
  isCalibrationOverdueOrFailed: boolean;
  isPmOverdue: boolean;
}

export function calculateAssetRiskScore(input: RiskInput): number {
  const criticalityBase: Record<AssetCriticality, number> = {
    LIFE_SUPPORT: 32,
    DIAGNOSTIC: 18,
    THERAPEUTIC: 14,
  };
  let score = criticalityBase[input.criticality] ?? 15;

  const lifespan = Math.max(1, input.expectedLifespanYears);
  const ageRatio = Math.min(1.5, Math.max(0, input.ageYears / lifespan));
  score += Math.round(ageRatio * 22);

  score += Math.min(20, input.openWorkOrdersCount * 8);
  score += Math.min(16, input.recentFailuresCount * 5);

  if (input.isCalibrationOverdueOrFailed) score += 16;
  if (input.isPmOverdue) score += 12;

  return Math.max(0, Math.min(100, score));
}

export interface SlaEvaluation {
  status: 'ON_TRACK' | 'WARNING_50' | 'CRITICAL_80' | 'BREACHED' | 'CLOSED';
  remainingMs: number;
  remainingPercent: number;
  elapsedPercent: number;
  recommendedEscalation: 0 | 1 | 2;
  label: string;
}

export function evaluateSlaStatus(
  reportedAtIso: string,
  slaDeadlineIso: string,
  woStatus: WorkOrder['status'],
  nowMs: number = Date.now()
): SlaEvaluation {
  if (woStatus === 'CLOSED') {
    return {
      status: 'CLOSED',
      remainingMs: 0,
      remainingPercent: 100,
      elapsedPercent: 0,
      recommendedEscalation: 0,
      label: 'Completed',
    };
  }

  const start = new Date(reportedAtIso).getTime();
  const end = new Date(slaDeadlineIso).getTime();
  const total = Math.max(60_000, end - start);
  const remainingMs = end - nowMs;
  const elapsed = nowMs - start;
  const elapsedPercent = Math.max(0, Math.min(200, Math.round((elapsed / total) * 100)));
  const remainingPercent = Math.max(0, Math.min(100, Math.round((remainingMs / total) * 100)));

  if (remainingMs <= 0) {
    const overdueRatio = Math.abs(remainingMs) / total;
    const recommendedEscalation: 1 | 2 = overdueRatio >= 0.5 ? 2 : 1;
    return {
      status: 'BREACHED',
      remainingMs,
      remainingPercent: 0,
      elapsedPercent,
      recommendedEscalation,
      label: `SLA Breached (${formatDurationMs(Math.abs(remainingMs))} over)`,
    };
  }

  if (remainingPercent <= 20) {
    return {
      status: 'CRITICAL_80',
      remainingMs,
      remainingPercent,
      elapsedPercent,
      recommendedEscalation: 1,
      label: `${formatDurationMs(remainingMs)} left (<20%)`,
    };
  }

  if (elapsedPercent >= 50) {
    return {
      status: 'WARNING_50',
      remainingMs,
      remainingPercent,
      elapsedPercent,
      recommendedEscalation: 0,
      label: `${formatDurationMs(remainingMs)} left`,
    };
  }

  return {
    status: 'ON_TRACK',
    remainingMs,
    remainingPercent,
    elapsedPercent,
    recommendedEscalation: 0,
    label: `${formatDurationMs(remainingMs)} left`,
  };
}

export function formatDurationMs(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export interface CapaGateResult {
  allowed: boolean;
  reason?: string;
}

export function isCapaComplete(
  capaRecord:
    | Pick<
        CapaRecord,
        | 'rootCauseWhy1'
        | 'rootCauseWhy2'
        | 'rootCauseWhy3'
        | 'rootCauseWhy4'
        | 'rootCauseWhy5'
        | 'correctiveAction'
        | 'actionOwner'
        | 'actionDueDate'
        | 'effectivenessCheckDue'
      >
    | null
    | undefined
): boolean {
  if (!capaRecord) return false;
  return Boolean(
    capaRecord.rootCauseWhy1?.trim() &&
      capaRecord.rootCauseWhy2?.trim() &&
      capaRecord.rootCauseWhy3?.trim() &&
      capaRecord.rootCauseWhy4?.trim() &&
      capaRecord.rootCauseWhy5?.trim() &&
      capaRecord.correctiveAction?.trim() &&
      capaRecord.actionOwner?.trim() &&
      capaRecord.actionDueDate?.trim() &&
      capaRecord.effectivenessCheckDue?.trim()
  );
}

export function canCloseWorkOrder(
  workOrder: Pick<WorkOrder, 'capaRequired' | 'capaId'>,
  capaRecord:
    | Pick<
        CapaRecord,
        | 'id'
        | 'rootCauseWhy1'
        | 'rootCauseWhy2'
        | 'rootCauseWhy3'
        | 'rootCauseWhy4'
        | 'rootCauseWhy5'
        | 'correctiveAction'
        | 'actionOwner'
        | 'actionDueDate'
        | 'effectivenessCheckDue'
      >
    | null
    | undefined
): CapaGateResult {
  if (!workOrder.capaRequired) {
    return { allowed: true };
  }
  if (!workOrder.capaId || !capaRecord) {
    return {
      allowed: false,
      reason: 'CAPA closure required before this work order can be closed. Complete root cause analysis first.',
    };
  }
  if (!isCapaComplete(capaRecord)) {
    return {
      allowed: false,
      reason:
        'All 5-Whys, corrective action, action owner, due date, and effectiveness verification date must be completed before closure.',
    };
  }
  return { allowed: true };
}

export interface PmConditionContext {
  nowMs?: number;
  currentRunHours: number;
  lastPmRunHours?: number;
  currentCycles: number;
  lastPmCycles?: number;
  sensorValue?: number;
}

export interface PmEvaluation {
  isDue: boolean;
  isOverdue: boolean;
  daysOverdue: number;
  shouldClinicallyBlock: boolean;
  triggeredReasons: string[];
}

export function evaluatePmTrigger(
  schedule: Pick<
    PreventiveMaintenanceSchedule,
    | 'triggerType'
    | 'logicOperator'
    | 'nextDueAt'
    | 'intervalHours'
    | 'intervalCycles'
    | 'thresholdValue'
    | 'thresholdOperator'
    | 'overdueBlockDays'
  >,
  ctx: PmConditionContext
): PmEvaluation {
  const now = ctx.nowMs ?? Date.now();
  const dueTime = new Date(schedule.nextDueAt).getTime();
  const diffDays = (now - dueTime) / (1000 * 60 * 60 * 24);
  const calendarDue = now >= dueTime;
  const daysOverdue = diffDays > 0 ? Math.floor(diffDays) : 0;

  const hoursDelta = ctx.currentRunHours - (ctx.lastPmRunHours ?? 0);
  const hoursDue =
    schedule.intervalHours != null && schedule.intervalHours > 0
      ? hoursDelta >= schedule.intervalHours
      : false;

  const cyclesDelta = ctx.currentCycles - (ctx.lastPmCycles ?? 0);
  const cyclesDue =
    schedule.intervalCycles != null && schedule.intervalCycles > 0
      ? cyclesDelta >= schedule.intervalCycles
      : false;

  let sensorDue = false;
  if (
    schedule.thresholdValue != null &&
    schedule.thresholdOperator &&
    typeof ctx.sensorValue === 'number'
  ) {
    switch (schedule.thresholdOperator) {
      case '>':
        sensorDue = ctx.sensorValue > schedule.thresholdValue;
        break;
      case '>=':
        sensorDue = ctx.sensorValue >= schedule.thresholdValue;
        break;
      case '<':
        sensorDue = ctx.sensorValue < schedule.thresholdValue;
        break;
      case '<=':
        sensorDue = ctx.sensorValue <= schedule.thresholdValue;
        break;
    }
  }

  const triggeredReasons: string[] = [];
  if (calendarDue) triggeredReasons.push('Calendar schedule due');
  if (hoursDue) triggeredReasons.push(`Run hours (${hoursDelta}h) reached interval`);
  if (cyclesDue) triggeredReasons.push(`Use cycles (${cyclesDelta}) reached interval`);
  if (sensorDue) triggeredReasons.push(`Sensor threshold (${ctx.sensorValue}) triggered`);

  let isDue = false;
  if (schedule.triggerType === 'CALENDAR') isDue = calendarDue;
  else if (schedule.triggerType === 'RUN_HOURS') isDue = hoursDue;
  else if (schedule.triggerType === 'USE_CYCLES') isDue = cyclesDue;
  else if (schedule.triggerType === 'SENSOR_THRESHOLD') isDue = sensorDue;
  else {
    const activeChecks: boolean[] = [calendarDue];
    if (schedule.intervalHours != null) activeChecks.push(hoursDue);
    if (schedule.intervalCycles != null) activeChecks.push(cyclesDue);
    if (schedule.thresholdValue != null && typeof ctx.sensorValue === 'number') {
      activeChecks.push(sensorDue);
    }
    isDue =
      schedule.logicOperator === 'AND'
        ? activeChecks.every(Boolean)
        : activeChecks.some(Boolean);
  }

  const isOverdue = daysOverdue > 0;
  const shouldClinicallyBlock = daysOverdue > (schedule.overdueBlockDays ?? 14);

  return {
    isDue,
    isOverdue,
    daysOverdue,
    shouldClinicallyBlock,
    triggeredReasons,
  };
}

export interface CalibrationEvaluation {
  result: CalibrationResult;
  isOverdue: boolean;
  isClinicallyBlocked: boolean;
  daysUntilDue: number;
}

export function evaluateCalibrationStatus(
  postReading: number,
  toleranceMin: number,
  toleranceMax: number,
  nextDueAtIso: string,
  nowMs: number = Date.now()
): CalibrationEvaluation {
  const inTolerance = postReading >= toleranceMin && postReading <= toleranceMax;
  const result: CalibrationResult = inTolerance ? 'PASS' : 'FAIL';
  const dueMs = new Date(nextDueAtIso).getTime();
  const daysUntilDue = Math.ceil((dueMs - nowMs) / (1000 * 60 * 60 * 24));
  const isOverdue = dueMs < nowMs;
  const isClinicallyBlocked = result === 'FAIL' || isOverdue;

  return {
    result,
    isOverdue,
    isClinicallyBlocked,
    daysUntilDue,
  };
}

export function evaluateContractStatus(endDateIso: string, nowMs: number = Date.now()): {
  status: ContractStatus;
  daysRemaining: number;
} {
  const endMs = new Date(endDateIso).getTime();
  const daysRemaining = Math.ceil((endMs - nowMs) / (1000 * 60 * 60 * 24));
  if (daysRemaining < 0) return { status: 'EXPIRED', daysRemaining };
  if (daysRemaining <= 60) return { status: 'EXPIRING', daysRemaining };
  return { status: 'ACTIVE', daysRemaining };
}

export interface ComplianceSummary {
  overallScore: number;
  totalClauses: number;
  compliantClauses: number;
  gapClauses: number;
  pendingClauses: number;
  byStandard: Array<{
    standard: AccreditationStandard;
    score: number;
    compliant: number;
    total: number;
  }>;
}

export function calculateComplianceReadiness(records: ComplianceRecord[]): ComplianceSummary {
  const totalClauses = records.length;
  if (totalClauses === 0) {
    return {
      overallScore: 0,
      totalClauses: 0,
      compliantClauses: 0,
      gapClauses: 0,
      pendingClauses: 0,
      byStandard: [],
    };
  }

  const compliantClauses = records.filter((r) => r.status === 'COMPLIANT').length;
  const gapClauses = records.filter((r) => r.status === 'GAP').length;
  const pendingClauses = records.filter((r) => r.status === 'PENDING').length;
  const overallScore = Math.round((compliantClauses / totalClauses) * 100);

  const grouped = new Map<AccreditationStandard, { compliant: number; total: number }>();
  for (const r of records) {
    const entry = grouped.get(r.standard) ?? { compliant: 0, total: 0 };
    entry.total += 1;
    if (r.status === 'COMPLIANT') entry.compliant += 1;
    grouped.set(r.standard, entry);
  }

  const byStandard = Array.from(grouped.entries()).map(([standard, stats]) => ({
    standard,
    score: Math.round((stats.compliant / stats.total) * 100),
    compliant: stats.compliant,
    total: stats.total,
  }));

  return {
    overallScore,
    totalClauses,
    compliantClauses,
    gapClauses,
    pendingClauses,
    byStandard,
  };
}

export function calculateMtbfAndMttr(
  assets: Pick<Asset, 'id' | 'runHours'>[],
  workOrders: Pick<WorkOrder, 'type' | 'status' | 'reportedAt' | 'closedAt'>[]
): { mtbfHours: number; mttrHours: number } {
  const correctiveOrders = workOrders.filter((w) => w.type === 'CORRECTIVE');
  const closedCorrective = correctiveOrders.filter((w) => w.status === 'CLOSED' && w.closedAt);

  const totalRunHours = assets.reduce((sum, a) => sum + (a.runHours || 0), 0);
  const failureCount = Math.max(1, correctiveOrders.length);
  const mtbfHours = Math.round(totalRunHours / failureCount);

  if (closedCorrective.length === 0) {
    return { mtbfHours, mttrHours: 0 };
  }

  const totalRepairHours = closedCorrective.reduce((sum, w) => {
    const start = new Date(w.reportedAt).getTime();
    const end = new Date(w.closedAt!).getTime();
    const hours = Math.max(0.25, (end - start) / (1000 * 60 * 60));
    return sum + hours;
  }, 0);

  const mttrHours = Number((totalRepairHours / closedCorrective.length).toFixed(1));
  return { mtbfHours, mttrHours };
}

export function calculateVendorScore(
  avgResponseTimeHours: number,
  firstTimeFixRate: number,
  slaComplianceRate: number
): number {
  const responseScore = Math.max(0, Math.min(100, 100 - (avgResponseTimeHours - 1) * 10));
  const weighted = responseScore * 0.25 + firstTimeFixRate * 0.35 + slaComplianceRate * 0.4;
  return Number(Math.max(0, Math.min(100, weighted)).toFixed(1));
}

export function derivePriorityFromCriticality(criticality: AssetCriticality): WorkOrderPriority {
  if (criticality === 'LIFE_SUPPORT') return 'CRITICAL';
  if (criticality === 'DIAGNOSTIC') return 'HIGH';
  return 'MEDIUM';
}

export function parsePartsUsed(raw: string | null | undefined): Array<{ name: string; qty: number; cost: number }> {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => item && typeof item.name === 'string' && item.name.trim())
          .map((item) => ({
            name: String(item.name).trim(),
            qty: Math.max(1, Number(item.qty) || 1),
            cost: Math.max(0, Number(item.cost) || 0),
          }));
      }
    } catch {
      // Fallback to plain text parsing below
    }
  }
  return [{ name: trimmed, qty: 1, cost: 0 }];
}

export function serializePartsUsed(items: Array<{ name: string; qty: number; cost: number }>): string {
  const clean = items
    .filter((i) => i.name.trim())
    .map((i) => ({
      name: i.name.trim(),
      qty: Math.max(1, Number(i.qty) || 1),
      cost: Math.max(0, Number(i.cost) || 0),
    }));
  return clean.length > 0 ? JSON.stringify(clean) : '';
}

export function formatPartsSummary(raw: string | null | undefined): string {
  const items = parsePartsUsed(raw);
  if (items.length === 0) return 'None';
  return items.map((i) => `${i.name} (x${i.qty})`).join(', ');
}

export interface CalibrationProtocolPreset {
  id: string;
  label: string;
  toleranceMin: number;
  toleranceMax: number;
  unit: string;
  referenceStandard: string;
  intervalDays: number;
}

export const CALIBRATION_PROTOCOLS: CalibrationProtocolPreset[] = [
  {
    id: 'PROTO-VENT-FLOW',
    label: 'Ventilator Tidal Volume & Flow (485–515 mL)',
    toleranceMin: 485.0,
    toleranceMax: 515.0,
    unit: 'mL',
    referenceStandard: 'Fluke Biomedical VT900A Gas Flow Analyzer',
    intervalDays: 180,
  },
  {
    id: 'PROTO-BGA-PO2',
    label: 'Blood Gas pO2 Linearity (95–105 mmHg)',
    toleranceMin: 95.0,
    toleranceMax: 105.0,
    unit: 'mmHg',
    referenceStandard: 'NIST SRM 186g Gas Reference Standard',
    intervalDays: 180,
  },
  {
    id: 'PROTO-NIBP-SIM',
    label: 'NIBP & Vital Signs Simulator (117–123 mmHg)',
    toleranceMin: 117.0,
    toleranceMax: 123.0,
    unit: 'mmHg',
    referenceStandard: 'Fluke ProSim 8 Vital Signs Simulator',
    intervalDays: 365,
  },
  {
    id: 'PROTO-INF-RATE',
    label: 'Infusion Flow Rate Accuracy (98–102 mL/hr)',
    toleranceMin: 98.0,
    toleranceMax: 102.0,
    unit: 'mL/hr',
    referenceStandard: 'Fluke IDA-5 Infusion Device Analyzer',
    intervalDays: 365,
  },
  {
    id: 'PROTO-DEFIB-200J',
    label: 'Biphasic Defibrillator 200J Energy (190–210 J)',
    toleranceMin: 190.0,
    toleranceMax: 210.0,
    unit: 'J',
    referenceStandard: 'Fluke Impulse 7000DP Defibrillator Analyzer',
    intervalDays: 180,
  },
  {
    id: 'PROTO-AUTOCLAVE-TEMP',
    label: 'Steam Sterilizer Thermal Validation (133.5–135.5 °C)',
    toleranceMin: 133.5,
    toleranceMax: 135.5,
    unit: '°C',
    referenceStandard: 'Ellab TrackSense Pro Wireless Data Logger',
    intervalDays: 180,
  },
  {
    id: 'PROTO-ECG-AMP',
    label: 'Diagnostic ECG 1mV Amplitude (0.95–1.05 mV)',
    toleranceMin: 0.95,
    toleranceMax: 1.05,
    unit: 'mV',
    referenceStandard: 'Fluke ProSim 4 Patient Simulator',
    intervalDays: 365,
  },
];

export type CalibrationRowStatus = 'CURRENT' | 'EXPIRING' | 'OVERDUE' | 'CLINICALLY_BLOCKED';

export function getCalibrationRowStatus(
  cal: Pick<Calibration, 'result' | 'nextDueAt' | 'isClinicallyBlocked' | 'assetStatus'>,
  nowMs: number = Date.now()
): { status: CalibrationRowStatus; daysRemaining: number } {
  const daysRemaining = Math.ceil((new Date(cal.nextDueAt).getTime() - nowMs) / (1000 * 60 * 60 * 24));
  if (cal.isClinicallyBlocked || cal.result === 'FAIL' || cal.assetStatus === 'CLINICALLY_BLOCKED') {
    return { status: 'CLINICALLY_BLOCKED', daysRemaining };
  }
  if (daysRemaining < 0) {
    return { status: 'OVERDUE', daysRemaining };
  }
  if (daysRemaining <= 14) {
    return { status: 'EXPIRING', daysRemaining };
  }
  return { status: 'CURRENT', daysRemaining };
}

export function getComplianceScoreTone(score: number): 'red' | 'amber' | 'green' {
  if (score < 60) return 'red';
  if (score <= 80) return 'amber';
  return 'green';
}

export function getTechnicianInitials(name: string): string {
  const clean = name.replace(/\(.*?\)/g, '').trim();
  if (!clean) return 'BM';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const CALL_SLA_HOURS: Record<CallPriority, number> = {
  Critical: 4,
  High: 12,
  Medium: 24,
  Low: 72,
};

export interface CallLogSlaEvaluation {
  tier: 'ON_TRACK' | 'WARNING_50' | 'BREACHED' | 'ACKNOWLEDGED' | 'CLOSED';
  elapsedMs: number;
  slaHours: number;
  elapsedPercent: number;
  breached: boolean;
  label: string;
}

export function formatCallResponseDuration(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  const rounded = Math.max(0, Math.round(minutes));
  if (rounded < 60) return `${rounded}m`;
  const days = Math.floor(rounded / (60 * 24));
  const hours = Math.floor((rounded % (60 * 24)) / 60);
  const mins = rounded % 60;
  if (days > 0) return `${days}d ${hours}h`;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function evaluateCallLogSla(
  receivedAtIso: string,
  priority: CallPriority,
  status: CallLogStatus,
  acknowledgedAtIso?: string | null,
  nowMs: number = Date.now()
): CallLogSlaEvaluation {
  const slaHours = CALL_SLA_HOURS[priority] ?? 24;
  const slaMs = slaHours * 60 * 60 * 1000;
  const startMs = new Date(receivedAtIso).getTime();

  if (status !== 'New') {
    const endMs = acknowledgedAtIso ? new Date(acknowledgedAtIso).getTime() : startMs;
    const respMs = Math.max(0, endMs - startMs);
    const respMins = Math.max(1, Math.round(respMs / 60_000));
    const breached = Boolean(acknowledgedAtIso && respMs > slaMs);
    const label = acknowledgedAtIso
      ? `${formatCallResponseDuration(respMins)}`
      : status === 'Resolved at Call' || status === 'Closed'
        ? 'Closed'
        : 'Logged';
    return {
      tier: breached ? 'BREACHED' : status === 'Closed' || status === 'Resolved at Call' ? 'CLOSED' : 'ACKNOWLEDGED',
      elapsedMs: respMs,
      slaHours,
      elapsedPercent: Math.min(200, Math.round((respMs / slaMs) * 100)),
      breached,
      label,
    };
  }

  const elapsedMs = Math.max(0, nowMs - startMs);
  const elapsedPercent = Math.round((elapsedMs / slaMs) * 100);
  const breached = elapsedMs >= slaMs;

  if (breached) {
    return {
      tier: 'BREACHED',
      elapsedMs,
      slaHours,
      elapsedPercent,
      breached: true,
      label: `${formatDurationMs(elapsedMs)} · SLA Breached`,
    };
  }

  if (elapsedPercent >= 50) {
    return {
      tier: 'WARNING_50',
      elapsedMs,
      slaHours,
      elapsedPercent,
      breached: false,
      label: `${formatDurationMs(elapsedMs)} / ${slaHours}h`,
    };
  }

  return {
    tier: 'ON_TRACK',
    elapsedMs,
    slaHours,
    elapsedPercent,
    breached: false,
    label: `${formatDurationMs(elapsedMs)} / ${slaHours}h`,
  };
}

export function mapCallPriorityToWoPriority(priority: CallPriority): WorkOrderPriority {
  switch (priority) {
    case 'Critical':
      return 'CRITICAL';
    case 'High':
      return 'HIGH';
    case 'Medium':
      return 'MEDIUM';
    case 'Low':
      return 'LOW';
  }
}

export function deriveCallPriorityFromCriticality(
  criticality?: AssetCriticality | null
): CallPriority {
  if (criticality === 'LIFE_SUPPORT') return 'Critical';
  if (criticality === 'DIAGNOSTIC') return 'High';
  return 'Medium';
}
