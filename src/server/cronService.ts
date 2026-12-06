import crypto from 'node:crypto';
import { db } from '../db/database.ts';
import {
  evaluateCalibrationStatus,
  evaluateContractStatus,
  evaluatePmTrigger,
  evaluateSlaStatus,
} from '../utils/cmmsRules.ts';
import type { WorkOrderStatus } from '../types/cmms.ts';

function ensureNotification(
  id: string,
  title: string,
  message: string,
  severity: 'INFO' | 'WARNING' | 'CRITICAL',
  channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'PUSH',
  targetRole: string,
  entityType: string,
  entityId: string
) {
  const existing = db.prepare(`SELECT id FROM notifications WHERE id = ?`).get(id);
  if (existing) return;
  db.prepare(
    `INSERT INTO notifications (id, title, message, severity, channel, target_role, entity_type, entity_id, read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, title, message, severity, channel, targetRole, entityType, entityId, new Date().toISOString());
}

export function runBackgroundChecks(): {
  escalatedWorkOrders: number;
  clinicallyBlockedAssets: number;
  contractAlerts: number;
} {
  const nowMs = Date.now();
  let escalatedWorkOrders = 0;
  let clinicallyBlockedAssets = 0;
  let contractAlerts = 0;

  // 1. SLA Escalation Check on active Work Orders
  const activeWos = db
    .prepare(
      `SELECT wo.id, wo.reported_at, wo.sla_deadline, wo.status, wo.escalation_level, a.name as asset_name
       FROM work_orders wo
       JOIN assets a ON a.id = wo.asset_id
       WHERE wo.status != 'CLOSED'`
    )
    .all() as Array<{
    id: string;
    reported_at: string;
    sla_deadline: string;
    status: WorkOrderStatus;
    escalation_level: number;
    asset_name: string;
  }>;

  for (const wo of activeWos) {
    const evalRes = evaluateSlaStatus(wo.reported_at, wo.sla_deadline, wo.status, nowMs);
    if (evalRes.status === 'WARNING_50') {
      ensureNotification(
        `sla-50-${wo.id}`,
        'SLA 50% Window Elapsed',
        `Work Order ${wo.id.toUpperCase()} (${wo.asset_name}) has reached 50% of its SLA window.`,
        'WARNING',
        'IN_APP',
        'ALL',
        'work_order',
        wo.id
      );
    }
    if (evalRes.status === 'CRITICAL_80') {
      ensureNotification(
        `sla-80-${wo.id}`,
        'SLA Critical — <20% Time Remaining',
        `Work Order ${wo.id.toUpperCase()} (${wo.asset_name}) has less than 20% SLA time remaining.`,
        'CRITICAL',
        'PUSH',
        'ALL',
        'work_order',
        wo.id
      );
    }
    if (evalRes.recommendedEscalation > wo.escalation_level) {
      db.prepare(`UPDATE work_orders SET escalation_level = ?, updated_at = ? WHERE id = ?`).run(
        evalRes.recommendedEscalation,
        new Date(nowMs).toISOString(),
        wo.id
      );
      escalatedWorkOrders += 1;
      ensureNotification(
        `sla-esc-${wo.id}-lvl${evalRes.recommendedEscalation}`,
        `SLA Escalation Level ${evalRes.recommendedEscalation}`,
        `Work Order ${wo.id.toUpperCase()} (${wo.asset_name}) escalated to level ${evalRes.recommendedEscalation}.`,
        'CRITICAL',
        'EMAIL',
        'BME_HEAD',
        'work_order',
        wo.id
      );
    }
  }

  // 2. PM Schedule Due & Overdue Clinical Block Check
  const pms = db
    .prepare(
      `SELECT pm.*, a.name as asset_name, a.run_hours, a.use_cycles, a.status as asset_status
       FROM preventive_maintenance_schedules pm
       JOIN assets a ON a.id = pm.asset_id`
    )
    .all() as Array<{
    id: string;
    asset_id: string;
    asset_name: string;
    run_hours: number;
    use_cycles: number;
    asset_status: string;
    trigger_type: 'CALENDAR' | 'RUN_HOURS' | 'USE_CYCLES' | 'SENSOR_THRESHOLD' | 'MULTI_CONDITION';
    logic_operator: 'AND' | 'OR';
    next_due_at: string;
    interval_hours: number | null;
    interval_cycles: number | null;
    threshold_value: number | null;
    threshold_operator: '>' | '<' | '>=' | '<=' | null;
    overdue_block_days: number;
  }>;

  for (const pm of pms) {
    const pmEval = evaluatePmTrigger(
      {
        triggerType: pm.trigger_type,
        logicOperator: pm.logic_operator,
        nextDueAt: pm.next_due_at,
        intervalHours: pm.interval_hours,
        intervalCycles: pm.interval_cycles,
        thresholdValue: pm.threshold_value,
        thresholdOperator: pm.threshold_operator,
        overdueBlockDays: pm.overdue_block_days,
      },
      {
        nowMs,
        currentRunHours: pm.run_hours,
        currentCycles: pm.use_cycles,
      }
    );

    if (pmEval.shouldClinicallyBlock && pm.asset_status !== 'CLINICALLY_BLOCKED') {
      db.prepare(`UPDATE assets SET status = 'CLINICALLY_BLOCKED', updated_at = ? WHERE id = ?`).run(
        new Date(nowMs).toISOString(),
        pm.asset_id
      );
      db.prepare(`UPDATE preventive_maintenance_schedules SET status = 'OVERDUE' WHERE id = ?`).run(pm.id);
      clinicallyBlockedAssets += 1;
      ensureNotification(
        `pm-block-${pm.id}`,
        'PM Overdue — Clinical Block Triggered',
        `${pm.asset_name} PM is overdue by ${pmEval.daysOverdue} days and has been clinically blocked.`,
        'CRITICAL',
        'WHATSAPP',
        'ALL',
        'pm',
        pm.id
      );
    }
  }

  // 3. Calibration Overdue / Failure Check
  const cals = db
    .prepare(
      `SELECT c.id, c.asset_id, c.post_reading, c.tolerance_min, c.tolerance_max, c.next_due_at, a.name as asset_name, a.status as asset_status
       FROM calibrations c
       JOIN assets a ON a.id = c.asset_id`
    )
    .all() as Array<{
    id: string;
    asset_id: string;
    post_reading: number;
    tolerance_min: number;
    tolerance_max: number;
    next_due_at: string;
    asset_name: string;
    asset_status: string;
  }>;

  for (const cal of cals) {
    const calEval = evaluateCalibrationStatus(
      cal.post_reading,
      cal.tolerance_min,
      cal.tolerance_max,
      cal.next_due_at,
      nowMs
    );
    if (calEval.daysUntilDue <= 14 && calEval.daysUntilDue > 0) {
      ensureNotification(
        `cal-due-${cal.id}`,
        `Calibration Due in ${calEval.daysUntilDue} Days`,
        `${cal.asset_name} requires scheduled calibration within ${calEval.daysUntilDue} days.`,
        'INFO',
        'EMAIL',
        'ALL',
        'calibration',
        cal.id
      );
    }
    if (calEval.isClinicallyBlocked && cal.asset_status !== 'CLINICALLY_BLOCKED') {
      db.prepare(`UPDATE calibrations SET is_clinically_blocked = 1, blocked_at = COALESCE(blocked_at, ?) WHERE id = ?`).run(
        new Date(nowMs).toISOString(),
        cal.id
      );
      db.prepare(`UPDATE assets SET status = 'CLINICALLY_BLOCKED', updated_at = ? WHERE id = ?`).run(
        new Date(nowMs).toISOString(),
        cal.asset_id
      );
      clinicallyBlockedAssets += 1;
    }
  }

  // 4. Contract Renewal Alert Check (60 / 30 / 7 days)
  const contracts = db
    .prepare(
      `SELECT c.id, c.end_date, c.status, v.name as vendor_name
       FROM contracts c
       JOIN vendors v ON v.id = c.vendor_id`
    )
    .all() as Array<{
    id: string;
    end_date: string;
    status: string;
    vendor_name: string;
  }>;

  for (const ctr of contracts) {
    const evalCtr = evaluateContractStatus(ctr.end_date, nowMs);
    if (evalCtr.status !== ctr.status) {
      db.prepare(`UPDATE contracts SET status = ? WHERE id = ?`).run(evalCtr.status, ctr.id);
    }
    const milestones = [60, 30, 7];
    for (const m of milestones) {
      if (evalCtr.daysRemaining <= m && evalCtr.daysRemaining >= 0) {
        const nid = `ctr-renew-${ctr.id}-${m}d`;
        const before = db.prepare(`SELECT id FROM notifications WHERE id = ?`).get(nid);
        if (!before) {
          ensureNotification(
            nid,
            `Contract Renewal Alert (<=${m}d)`,
            `${ctr.vendor_name} contract (${ctr.id.toUpperCase()}) expires in ${evalCtr.daysRemaining} days.`,
            evalCtr.daysRemaining <= 7 ? 'CRITICAL' : 'WARNING',
            'EMAIL',
            'BME_HEAD',
            'contract',
            ctr.id
          );
          contractAlerts += 1;
        }
        break;
      }
    }
  }

  return { escalatedWorkOrders, clinicallyBlockedAssets, contractAlerts };
}

export function createNotification(input: {
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'PUSH';
  targetRole: string;
  entityType: string;
  entityId: string;
}) {
  const id = `notif-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO notifications (id, title, message, severity, channel, target_role, entity_type, entity_id, read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    input.title,
    input.message,
    input.severity,
    input.channel,
    input.targetRole,
    input.entityType,
    input.entityId,
    new Date().toISOString()
  );
}
