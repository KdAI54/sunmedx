import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALIBRATION_PROTOCOLS,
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
  formatPartsSummary,
  getCalibrationRowStatus,
  getComplianceScoreTone,
  getTechnicianInitials,
  parsePartsUsed,
  serializePartsUsed,
} from './cmmsRules';
import type { ComplianceRecord } from '../types/cmms';

test('calculateAssetRiskScore weights life support, age, failures, and blocks', () => {
  const lowRisk = calculateAssetRiskScore({
    criticality: 'THERAPEUTIC',
    ageYears: 1,
    expectedLifespanYears: 10,
    openWorkOrdersCount: 0,
    recentFailuresCount: 0,
    isCalibrationOverdueOrFailed: false,
    isPmOverdue: false,
  });
  const highRisk = calculateAssetRiskScore({
    criticality: 'LIFE_SUPPORT',
    ageYears: 11,
    expectedLifespanYears: 10,
    openWorkOrdersCount: 2,
    recentFailuresCount: 3,
    isCalibrationOverdueOrFailed: true,
    isPmOverdue: true,
  });

  assert.ok(lowRisk < 30, `Expected low risk < 30, got ${lowRisk}`);
  assert.ok(highRisk > 70, `Expected high risk > 70, got ${highRisk}`);
  assert.ok(highRisk <= 100);
});

test('evaluateSlaStatus detects 50% warning, <20% critical, and breached escalation', () => {
  const start = new Date('2026-12-01T00:00:00Z').getTime();
  const deadline = new Date('2026-12-01T10:00:00Z').getTime();

  const onTrack = evaluateSlaStatus(
    new Date(start).toISOString(),
    new Date(deadline).toISOString(),
    'OPEN',
    start + 2 * 3600 * 1000
  );
  assert.equal(onTrack.status, 'ON_TRACK');

  const warn50 = evaluateSlaStatus(
    new Date(start).toISOString(),
    new Date(deadline).toISOString(),
    'IN_PROGRESS',
    start + 6 * 3600 * 1000
  );
  assert.equal(warn50.status, 'WARNING_50');

  const crit80 = evaluateSlaStatus(
    new Date(start).toISOString(),
    new Date(deadline).toISOString(),
    'IN_PROGRESS',
    start + 8.5 * 3600 * 1000
  );
  assert.equal(crit80.status, 'CRITICAL_80');
  assert.equal(crit80.recommendedEscalation, 1);

  const breached = evaluateSlaStatus(
    new Date(start).toISOString(),
    new Date(deadline).toISOString(),
    'OPEN',
    deadline + 6 * 3600 * 1000
  );
  assert.equal(breached.status, 'BREACHED');
  assert.equal(breached.recommendedEscalation, 2);
});

test('canCloseWorkOrder enforces CAPA gate when capaRequired is true', () => {
  assert.equal(canCloseWorkOrder({ capaRequired: false, capaId: null }, null).allowed, true);
  assert.equal(canCloseWorkOrder({ capaRequired: true, capaId: null }, null).allowed, false);
  assert.equal(
    canCloseWorkOrder(
      { capaRequired: true, capaId: 'capa-1' },
      {
        id: 'capa-1',
        rootCauseWhy1: 'Valve diaphragm fatigue',
        rootCauseWhy2: 'Moisture ingress',
        rootCauseWhy3: '',
        rootCauseWhy4: 'Filter overdue',
        rootCauseWhy5: 'PM schedule gap',
        correctiveAction: 'Replace O2 proportional valve',
        actionOwner: 'Rajesh Patel',
        actionDueDate: '2026-12-10',
        effectivenessCheckDue: '2026-12-20',
      }
    ).allowed,
    false
  );
  assert.equal(
    canCloseWorkOrder(
      { capaRequired: true, capaId: 'capa-1' },
      {
        id: 'capa-1',
        rootCauseWhy1: 'Valve diaphragm fatigue',
        rootCauseWhy2: 'Moisture ingress from humidifier',
        rootCauseWhy3: 'Water trap not drained on shift handover',
        rootCauseWhy4: 'Handover card lacked moisture alert',
        rootCauseWhy5: 'SOP lacked automated trap-drain check',
        correctiveAction: 'Replace O2 proportional valve',
        actionOwner: 'Rajesh Patel',
        actionDueDate: '2026-12-10',
        effectivenessCheckDue: '2026-12-20',
      }
    ).allowed,
    true
  );
});

test('evaluatePmTrigger supports AND/OR multi-condition and clinical block threshold', () => {
  const now = new Date('2026-12-20T00:00:00Z').getTime();
  const overdueSchedule = {
    triggerType: 'MULTI_CONDITION' as const,
    logicOperator: 'OR' as const,
    nextDueAt: '2026-12-01T00:00:00Z',
    intervalHours: 1000,
    intervalCycles: 500,
    thresholdValue: 40,
    thresholdOperator: '>' as const,
    overdueBlockDays: 14,
  };

  const evalOr = evaluatePmTrigger(overdueSchedule, {
    nowMs: now,
    currentRunHours: 400,
    lastPmRunHours: 0,
    currentCycles: 100,
    lastPmCycles: 0,
    sensorValue: 35,
  });
  assert.equal(evalOr.isDue, true);
  assert.equal(evalOr.daysOverdue, 19);
  assert.equal(evalOr.shouldClinicallyBlock, true);

  const evalAnd = evaluatePmTrigger(
    { ...overdueSchedule, logicOperator: 'AND' },
    {
      nowMs: now,
      currentRunHours: 400,
      lastPmRunHours: 0,
      currentCycles: 100,
      lastPmCycles: 0,
      sensorValue: 35,
    }
  );
  assert.equal(evalAnd.isDue, false);
});

test('evaluateCalibrationStatus blocks out-of-tolerance or overdue calibrations', () => {
  const now = new Date('2026-12-02T00:00:00Z').getTime();
  const passCal = evaluateCalibrationStatus(5.0, 4.8, 5.2, '2027-06-01T00:00:00Z', now);
  assert.equal(passCal.result, 'PASS');
  assert.equal(passCal.isClinicallyBlocked, false);

  const failCal = evaluateCalibrationStatus(5.45, 4.8, 5.2, '2027-06-01T00:00:00Z', now);
  assert.equal(failCal.result, 'FAIL');
  assert.equal(failCal.isClinicallyBlocked, true);

  const expiredCal = evaluateCalibrationStatus(5.0, 4.8, 5.2, '2026-11-15T00:00:00Z', now);
  assert.equal(expiredCal.isOverdue, true);
  assert.equal(expiredCal.isClinicallyBlocked, true);
});

test('calculateComplianceReadiness computes clause readiness percentage by standard', () => {
  const records: ComplianceRecord[] = [
    {
      id: 'c1',
      hospitalId: 'h1',
      standard: 'NABH',
      clauseId: 'FMS.4.a',
      clauseName: 'Life support PM compliance',
      status: 'COMPLIANT',
      evidenceWorkOrderIds: [],
      evidenceCalibrationIds: [],
      lastCheckedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'c2',
      hospitalId: 'h1',
      standard: 'NABH',
      clauseId: 'FMS.4.b',
      clauseName: 'Calibration traceability',
      status: 'GAP',
      evidenceWorkOrderIds: [],
      evidenceCalibrationIds: [],
      lastCheckedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'c3',
      hospitalId: 'h1',
      standard: 'JCI',
      clauseId: 'FMS.8',
      clauseName: 'Medical equipment inspection',
      status: 'COMPLIANT',
      evidenceWorkOrderIds: [],
      evidenceCalibrationIds: [],
      lastCheckedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const summary = calculateComplianceReadiness(records);
  assert.equal(summary.overallScore, 67);
  assert.equal(summary.compliantClauses, 2);
  assert.equal(summary.gapClauses, 1);
  assert.equal(summary.byStandard.find((s) => s.standard === 'NABH')?.score, 50);
  assert.equal(summary.byStandard.find((s) => s.standard === 'JCI')?.score, 100);
});

test('calculateMtbfAndMttr, calculateVendorScore, and contract/priority helpers', () => {
  const kpis = calculateMtbfAndMttr(
    [
      { id: 'a1', runHours: 2400 },
      { id: 'a2', runHours: 1600 },
    ],
    [
      {
        type: 'CORRECTIVE',
        status: 'CLOSED',
        reportedAt: '2026-12-01T08:00:00Z',
        closedAt: '2026-12-01T12:00:00Z',
      },
      {
        type: 'CORRECTIVE',
        status: 'OPEN',
        reportedAt: '2026-12-02T08:00:00Z',
        closedAt: null,
      },
    ]
  );
  assert.equal(kpis.mtbfHours, 2000);
  assert.equal(kpis.mttrHours, 4);

  const vendorScore = calculateVendorScore(2.0, 92, 95);
  assert.ok(vendorScore > 90);

  assert.equal(derivePriorityFromCriticality('LIFE_SUPPORT'), 'CRITICAL');
  assert.equal(
    evaluateContractStatus('2026-12-20T00:00:00Z', new Date('2026-12-02T00:00:00Z').getTime()).status,
    'EXPIRING'
  );
});

test('parsePartsUsed, calibration row statuses, compliance tone, and initials', () => {
  const structured = serializePartsUsed([
    { name: 'O2 Valve Kit', qty: 2, cost: 4500 },
    { name: '   ', qty: 1, cost: 0 },
  ]);
  const parsed = parsePartsUsed(structured);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'O2 Valve Kit');
  assert.equal(parsed[0].qty, 2);
  assert.equal(parsed[0].cost, 4500);

  const legacy = parsePartsUsed('Replacement 10.8V Li-Ion pack');
  assert.equal(legacy[0].name, 'Replacement 10.8V Li-Ion pack');
  assert.equal(formatPartsSummary(structured), 'O2 Valve Kit (x2)');

  const now = new Date('2026-12-03T00:00:00Z').getTime();
  assert.equal(
    getCalibrationRowStatus({ result: 'PASS', nextDueAt: '2027-03-01T00:00:00Z', isClinicallyBlocked: false }, now).status,
    'CURRENT'
  );
  assert.equal(
    getCalibrationRowStatus({ result: 'PASS', nextDueAt: '2026-12-10T00:00:00Z', isClinicallyBlocked: false }, now).status,
    'EXPIRING'
  );
  assert.equal(
    getCalibrationRowStatus({ result: 'PASS', nextDueAt: '2026-11-28T00:00:00Z', isClinicallyBlocked: false }, now).status,
    'OVERDUE'
  );
  assert.equal(
    getCalibrationRowStatus({ result: 'FAIL', nextDueAt: '2027-03-01T00:00:00Z', isClinicallyBlocked: true }, now).status,
    'CLINICALLY_BLOCKED'
  );

  assert.equal(getComplianceScoreTone(33), 'red');
  assert.equal(getComplianceScoreTone(75), 'amber');
  assert.equal(getComplianceScoreTone(85), 'green');

  assert.equal(getTechnicianInitials('Rajesh Patel (Sr. BME Tech)'), 'RP');
  assert.ok(CALIBRATION_PROTOCOLS.length >= 6);
});

