import type { EmailAlertStatus, WorkOrderStatus } from '../types/cmms.ts';
import {
  evaluateCalibrationStatus,
  evaluateContractStatus,
  evaluatePmTrigger,
  evaluateSlaStatus,
} from '../utils/cmmsRules.ts';
import { randomId } from './crypto.ts';
import type { DbClient, RuntimeEnv } from './types.ts';

export interface LeadEmailPayload {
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
  createdAt: string;
}

export interface LeadEmailResult {
  status: EmailAlertStatus;
  error: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatReadableLabel(code: string): string {
  return code
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function parseEmailAddress(raw: string, fallbackName: string): { name: string; email: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(.+?)\s*<([^<>@\s]+@[^<>@\s]+\.[^<>@\s]+)>$/);
  if (match) {
    return {
      name: match[1].replace(/^["']|["']$/g, '').trim() || fallbackName,
      email: match[2].trim(),
    };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { name: fallbackName, email: trimmed };
  }
  return null;
}

export function isLeadEmailConfiguredEnv(env: RuntimeEnv): boolean {
  const brevoKey = env.BREVO_API_KEY?.trim();
  const resendKey = env.RESEND_API_KEY?.trim();
  const toEmail = (env.LEAD_ALERT_TO_EMAIL || env.LEAD_ALERT_TO_EMAI)?.trim();
  if (!toEmail || !toEmail.includes('@')) return false;
  if (brevoKey) {
    const parsedFrom = parseEmailAddress(env.LEAD_ALERT_FROM_EMAIL || '', 'SunMedX Lead Alerts');
    return Boolean(parsedFrom);
  }
  return Boolean(resendKey);
}

export async function sendLeadAlertEmailEnv(
  lead: LeadEmailPayload,
  env: RuntimeEnv
): Promise<LeadEmailResult> {
  const brevoKey = env.BREVO_API_KEY?.trim();
  const resendKey = env.RESEND_API_KEY?.trim();
  const toEmail = (env.LEAD_ALERT_TO_EMAIL || env.LEAD_ALERT_TO_EMAI)?.trim();
  const rawFrom = env.LEAD_ALERT_FROM_EMAIL?.trim() || '';

  if (!toEmail || !toEmail.includes('@') || (!brevoKey && !resendKey)) {
    return {
      status: 'SKIPPED_UNCONFIGURED',
      error:
        'Set BREVO_API_KEY (with verified LEAD_ALERT_FROM_EMAIL) or RESEND_API_KEY, plus LEAD_ALERT_TO_EMAIL, on the server to enable instant email alerts.',
    };
  }

  const parsedBrevoFrom = parseEmailAddress(rawFrom, 'SunMedX Lead Alerts');
  if (brevoKey && !parsedBrevoFrom) {
    return {
      status: 'SKIPPED_UNCONFIGURED',
      error:
        'Set LEAD_ALERT_FROM_EMAIL to a verified Brevo sender email address (e.g. SunMedX Alerts <krishnadigitalai@gmail.com>).',
    };
  }

  const fromEmail = rawFrom || 'SunMedX Lead Alerts <onboarding@resend.dev>';
  const refCode = lead.id.toUpperCase();
  const modulesText =
    lead.selectedOptions.length > 0
      ? lead.selectedOptions.map(formatReadableLabel).join(', ')
      : 'None specified';
  const appUrl = env.APP_URL?.trim();
  const safeInboxUrl =
    appUrl && /^https?:\/\//i.test(appUrl) ? `${appUrl.replace(/\/+$/, '')}/leads` : '';

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #E1E3EA; border-radius: 10px; overflow: hidden; background: #FFFFFF; color: #1A1759;">
      <div style="background: #211D70; padding: 20px 24px; color: #FFFFFF;">
        <p style="margin: 0; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #FBBF24; font-weight: 700;">SunMedX Inbound Demo Lead</p>
        <h2 style="margin: 6px 0 0; font-size: 20px;">${escapeHtml(lead.organization)}</h2>
      </div>
      <div style="padding: 22px 24px; font-size: 14px; line-height: 1.55;">
        <table style="width: 100%; border-collapse: collapse;">
          <tr><td style="padding: 6px 0; color: #64748B; width: 150px;">Reference ID</td><td style="padding: 6px 0; font-family: monospace; font-weight: 700;">${escapeHtml(refCode)}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748B;">Contact Name</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(lead.fullName)}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748B;">Work Email</td><td style="padding: 6px 0;">${escapeHtml(lead.workEmail)}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748B;">Phone</td><td style="padding: 6px 0;">${escapeHtml(lead.phone || 'Not provided')}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748B;">Role</td><td style="padding: 6px 0;">${escapeHtml(formatReadableLabel(lead.role))}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748B;">Fleet Size</td><td style="padding: 6px 0;">${escapeHtml(formatReadableLabel(lead.fleetSize))}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748B;">Consultation</td><td style="padding: 6px 0; font-weight: 600; color: #D9232E;">${escapeHtml(formatReadableLabel(lead.preferredContact))}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748B;">Modules</td><td style="padding: 6px 0;">${escapeHtml(modulesText)}</td></tr>
        </table>
        ${
          lead.notes
            ? `<div style="margin-top: 16px; padding: 12px 14px; background: #F7F8FC; border: 1px solid #E1E3EA; border-radius: 6px;">
                 <div style="font-size: 11px; font-weight: 700; color: #64748B; text-transform: uppercase; margin-bottom: 4px;">Visitor Notes</div>
                 <div>${escapeHtml(lead.notes)}</div>
               </div>`
            : ''
        }
        ${
          safeInboxUrl
            ? `<div style="margin-top: 20px;">
                 <a href="${escapeHtml(safeInboxUrl)}" style="display: inline-block; background: #D9232E; color: #FFFFFF; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 13px; font-weight: 600;">Open in Lead Inbox</a>
               </div>`
            : ''
        }
      </div>
    </div>
  `;

  const text = [
    `SunMedX Inbound Demo Lead (${refCode})`,
    `Organization: ${lead.organization}`,
    `Contact: ${lead.fullName} <${lead.workEmail}>`,
    `Phone: ${lead.phone || 'Not provided'}`,
    `Role: ${formatReadableLabel(lead.role)}`,
    `Fleet Size: ${formatReadableLabel(lead.fleetSize)}`,
    `Track: ${formatReadableLabel(lead.preferredContact)}`,
    `Modules: ${modulesText}`,
    lead.notes ? `Notes: ${lead.notes}` : '',
    safeInboxUrl ? `Lead Inbox: ${safeInboxUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const subject = `[SunMedX Demo] ${lead.organization} — ${lead.fullName}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const response = brevoKey && parsedBrevoFrom
      ? await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': brevoKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender: parsedBrevoFrom,
            to: [{ email: toEmail }],
            replyTo: { email: lead.workEmail, name: lead.fullName },
            subject,
            htmlContent: html,
            textContent: text,
          }),
          signal: controller.signal,
        })
      : await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey!}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [toEmail],
            reply_to: lead.workEmail,
            subject,
            html,
            text,
          }),
          signal: controller.signal,
        });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return {
        status: 'FAILED',
        error: `Mail provider HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 180)}` : ''}`,
      };
    }
    return { status: 'SENT', error: '' };
  } catch (err) {
    return {
      status: 'FAILED',
      error: err instanceof Error ? err.message.slice(0, 180) : 'Network error sending email alert',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function isRazorpayConfiguredEnv(env: RuntimeEnv): boolean {
  return Boolean(env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim());
}

export function isStripeConfiguredEnv(env: RuntimeEnv): boolean {
  return Boolean(env.STRIPE_SECRET_KEY?.trim());
}

export function getPublicGatewayKeysEnv(env: RuntimeEnv) {
  return {
    razorpayPublishableId: env.RAZORPAY_KEY_ID?.trim() || '',
    stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY?.trim() || '',
  };
}

export interface GatewayCheckoutRequest {
  invoiceId: string;
  clientId: string;
  clientName: string;
  billingEmail: string;
  planName: string;
  gateway: 'RAZORPAY' | 'STRIPE';
  amount: number;
  currency: 'INR' | 'USD';
  mode: 'TEST' | 'LIVE';
  successUrl?: string;
  cancelUrl?: string;
}

export interface GatewayCheckoutResult {
  orderId: string;
  checkoutUrl: string;
  providerMode: 'LIVE_API' | 'SANDBOX_SIMULATED';
}

export async function createGatewayCheckoutSessionEnv(
  input: GatewayCheckoutRequest,
  env: RuntimeEnv
): Promise<GatewayCheckoutResult> {
  if (input.gateway === 'RAZORPAY' && isRazorpayConfiguredEnv(env)) {
    const keyId = env.RAZORPAY_KEY_ID!.trim();
    const keySecret = env.RAZORPAY_KEY_SECRET!.trim();
    const authToken = btoa(`${keyId}:${keySecret}`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(input.amount * 100),
          currency: input.currency,
          receipt: input.invoiceId,
          notes: {
            clientId: input.clientId,
            clientName: input.clientName,
            planName: input.planName,
          },
        }),
        signal: controller.signal,
      });

      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        if (data.id) {
          return { orderId: data.id, checkoutUrl: '', providerMode: 'LIVE_API' };
        }
      }
    } catch {
      if (input.mode === 'LIVE') {
        throw new Error('Unable to create Razorpay live order. Verify Razorpay credentials.');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (input.gateway === 'STRIPE' && isStripeConfiguredEnv(env)) {
    const stripeSecret = env.STRIPE_SECRET_KEY!.trim();
    const baseAppUrl = (env.APP_URL || 'https://demo.sunmedx.sbs').replace(/\/+$/, '');
    const params = new URLSearchParams();
    params.append('mode', 'payment');
    params.append('success_url', input.successUrl || `${baseAppUrl}/super-admin/gateways?paid=1`);
    params.append('cancel_url', input.cancelUrl || `${baseAppUrl}/super-admin/gateways?canceled=1`);
    if (input.billingEmail) params.append('customer_email', input.billingEmail);
    params.append('client_reference_id', input.invoiceId);
    params.append('line_items[0][quantity]', '1');
    params.append('line_items[0][price_data][currency]', input.currency.toLowerCase());
    params.append('line_items[0][price_data][unit_amount]', String(Math.round(input.amount * 100)));
    params.append('line_items[0][price_data][product_data][name]', `${input.planName} — ${input.clientName}`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string; url?: string };
        if (data.id) {
          return { orderId: data.id, checkoutUrl: data.url || '', providerMode: 'LIVE_API' };
        }
      }
    } catch {
      if (input.mode === 'LIVE') {
        throw new Error('Unable to create Stripe checkout session. Verify Stripe credentials.');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (input.mode === 'LIVE') {
    throw new Error(`Configure ${input.gateway} server environment secrets before creating live checkout sessions.`);
  }

  const prefix = input.gateway === 'RAZORPAY' ? 'order_rzp_test_' : 'cs_test_';
  return {
    orderId: `${prefix}${crypto.randomUUID().slice(0, 10)}`,
    checkoutUrl: '',
    providerMode: 'SANDBOX_SIMULATED',
  };
}

async function ensureNotificationAsync(
  db: DbClient,
  id: string,
  title: string,
  message: string,
  severity: 'INFO' | 'WARNING' | 'CRITICAL',
  channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'PUSH',
  targetRole: string,
  entityType: string,
  entityId: string
) {
  const existing = await db.get(`SELECT id FROM notifications WHERE id = ?`, [id]);
  if (existing) return;
  await db.run(
    `INSERT INTO notifications (id, title, message, severity, channel, target_role, entity_type, entity_id, read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [id, title, message, severity, channel, targetRole, entityType, entityId, new Date().toISOString()]
  );
}

export async function createNotificationAsync(
  db: DbClient,
  input: {
    title: string;
    message: string;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'PUSH';
    targetRole: string;
    entityType: string;
    entityId: string;
  }
) {
  const id = randomId('notif', 8);
  await db.run(
    `INSERT INTO notifications (id, title, message, severity, channel, target_role, entity_type, entity_id, read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      id,
      input.title,
      input.message,
      input.severity,
      input.channel,
      input.targetRole,
      input.entityType,
      input.entityId,
      new Date().toISOString(),
    ]
  );
}

export async function runBackgroundChecksAsync(db: DbClient): Promise<{
  escalatedWorkOrders: number;
  clinicallyBlockedAssets: number;
  contractAlerts: number;
  escalatedCalls: number;
}> {
  const nowMs = Date.now();
  let escalatedWorkOrders = 0;
  let clinicallyBlockedAssets = 0;
  let contractAlerts = 0;

  const activeWos = await db.all<{
    id: string;
    reported_at: string;
    sla_deadline: string;
    status: WorkOrderStatus;
    escalation_level: number;
    asset_name: string;
  }>(
    `SELECT wo.id, wo.reported_at, wo.sla_deadline, wo.status, wo.escalation_level, a.name as asset_name
     FROM work_orders wo
     JOIN assets a ON a.id = wo.asset_id
     WHERE wo.status != 'CLOSED'`
  );

  for (const wo of activeWos) {
    const evalRes = evaluateSlaStatus(wo.reported_at, wo.sla_deadline, wo.status, nowMs);
    if (evalRes.status === 'WARNING_50') {
      await ensureNotificationAsync(
        db,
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
      await ensureNotificationAsync(
        db,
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
      await db.run(`UPDATE work_orders SET escalation_level = ?, updated_at = ? WHERE id = ?`, [
        evalRes.recommendedEscalation,
        new Date(nowMs).toISOString(),
        wo.id,
      ]);
      escalatedWorkOrders += 1;
      await ensureNotificationAsync(
        db,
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

  const pms = await db.all<{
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
  }>(
    `SELECT pm.*, a.name as asset_name, a.run_hours, a.use_cycles, a.status as asset_status
     FROM preventive_maintenance_schedules pm
     JOIN assets a ON a.id = pm.asset_id`
  );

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
      await db.run(`UPDATE assets SET status = 'CLINICALLY_BLOCKED', updated_at = ? WHERE id = ?`, [
        new Date(nowMs).toISOString(),
        pm.asset_id,
      ]);
      await db.run(`UPDATE preventive_maintenance_schedules SET status = 'OVERDUE' WHERE id = ?`, [pm.id]);
      clinicallyBlockedAssets += 1;
      await ensureNotificationAsync(
        db,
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

  const cals = await db.all<{
    id: string;
    asset_id: string;
    post_reading: number;
    tolerance_min: number;
    tolerance_max: number;
    next_due_at: string;
    asset_name: string;
    asset_status: string;
  }>(
    `SELECT c.id, c.asset_id, c.post_reading, c.tolerance_min, c.tolerance_max, c.next_due_at, a.name as asset_name, a.status as asset_status
     FROM calibrations c
     JOIN assets a ON a.id = c.asset_id`
  );

  for (const cal of cals) {
    const calEval = evaluateCalibrationStatus(
      cal.post_reading,
      cal.tolerance_min,
      cal.tolerance_max,
      cal.next_due_at,
      nowMs
    );
    if (calEval.daysUntilDue <= 14 && calEval.daysUntilDue > 0) {
      await ensureNotificationAsync(
        db,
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
      await db.run(
        `UPDATE calibrations SET is_clinically_blocked = 1, blocked_at = COALESCE(blocked_at, ?) WHERE id = ?`,
        [new Date(nowMs).toISOString(), cal.id]
      );
      await db.run(`UPDATE assets SET status = 'CLINICALLY_BLOCKED', updated_at = ? WHERE id = ?`, [
        new Date(nowMs).toISOString(),
        cal.asset_id,
      ]);
      clinicallyBlockedAssets += 1;
    }
  }

  const contracts = await db.all<{
    id: string;
    end_date: string;
    status: string;
    vendor_name: string;
  }>(
    `SELECT c.id, c.end_date, c.status, v.name as vendor_name
     FROM contracts c
     JOIN vendors v ON v.id = c.vendor_id`
  );

  for (const ctr of contracts) {
    const evalCtr = evaluateContractStatus(ctr.end_date, nowMs);
    if (evalCtr.status !== ctr.status) {
      await db.run(`UPDATE contracts SET status = ? WHERE id = ?`, [evalCtr.status, ctr.id]);
    }
    const milestones = [60, 30, 7];
    for (const m of milestones) {
      if (evalCtr.daysRemaining <= m && evalCtr.daysRemaining >= 0) {
        const nid = `ctr-renew-${ctr.id}-${m}d`;
        const before = await db.get(`SELECT id FROM notifications WHERE id = ?`, [nid]);
        if (!before) {
          await ensureNotificationAsync(
            db,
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

  const escalatedCalls = await checkCallLogEscalationsAsync(db, nowMs);

  return { escalatedWorkOrders, clinicallyBlockedAssets, contractAlerts, escalatedCalls };
}

export async function checkCallLogEscalationsAsync(
  db: DbClient,
  nowMs: number = Date.now()
): Promise<number> {
  let escalatedCalls = 0;
  const openCriticalCalls = await db.all<{
    id: string;
    received_at: string;
    caller_department: string;
    escalation_level: number;
    asset_name: string | null;
    asset_free_text: string | null;
  }>(
    `SELECT cl.id, cl.received_at, cl.caller_department, cl.escalation_level, a.name as asset_name, cl.asset_free_text
     FROM call_logs cl
     LEFT JOIN assets a ON a.id = cl.asset_id
     WHERE cl.status = 'New' AND cl.priority = 'Critical'`
  ).catch(() => []);

  for (const call of openCriticalCalls) {
    const ageMinutes = (nowMs - new Date(call.received_at).getTime()) / 60_000;
    const deviceLabel = call.asset_name || call.asset_free_text || 'Unregistered Device';
    if (ageMinutes >= 30) {
      await ensureNotificationAsync(
        db,
        `cl-alert-30m-${call.id}`,
        `Unacknowledged Critical Call (${call.id})`,
        `${call.id} from ${call.caller_department} (${deviceLabel}) has been awaiting acknowledgement for over 30 minutes.`,
        'CRITICAL',
        'IN_APP',
        'BME_HEAD',
        'call_log',
        call.id
      );
    }
    if (ageMinutes >= 60) {
      if ((call.escalation_level ?? 0) < 1) {
        await db.run(`UPDATE call_logs SET escalation_level = 1, updated_at = ? WHERE id = ?`, [
          new Date(nowMs).toISOString(),
          call.id,
        ]);
        escalatedCalls += 1;
      }
      await ensureNotificationAsync(
        db,
        `cl-esc-60m-${call.id}`,
        `Call Escalation Level 1 (${call.id})`,
        `${call.id} (${call.caller_department} · ${deviceLabel}) exceeded 60m unacknowledged Critical threshold. Escalated to BME Head.`,
        'CRITICAL',
        'EMAIL',
        'BME_HEAD',
        'call_log',
        call.id
      );
    }
  }
  return escalatedCalls;
}

