import type { EmailAlertStatus } from '../types/cmms.ts';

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

export function isLeadEmailConfigured(): boolean {
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const toEmail = process.env.LEAD_ALERT_TO_EMAIL?.trim();
  if (!toEmail || !toEmail.includes('@')) return false;
  if (brevoKey) {
    const parsedFrom = parseEmailAddress(process.env.LEAD_ALERT_FROM_EMAIL || '', 'SunMedX Lead Alerts');
    return Boolean(parsedFrom);
  }
  return Boolean(resendKey);
}

export async function sendLeadAlertEmail(lead: LeadEmailPayload): Promise<LeadEmailResult> {
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const toEmail = process.env.LEAD_ALERT_TO_EMAIL?.trim();
  const rawFrom = process.env.LEAD_ALERT_FROM_EMAIL?.trim() || '';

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
      error: 'Set LEAD_ALERT_FROM_EMAIL to a verified Brevo sender email address (e.g. SunMedX Alerts <alerts@yourdomain.com>).',
    };
  }

  const fromEmail = rawFrom || 'SunMedX Lead Alerts <onboarding@resend.dev>';

  const refCode = lead.id.toUpperCase();
  const modulesText =
    lead.selectedOptions.length > 0
      ? lead.selectedOptions.map(formatReadableLabel).join(', ')
      : 'None specified';
  const appUrl = process.env.APP_URL?.trim();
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
