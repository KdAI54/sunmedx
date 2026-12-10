import type { PmChecklistStep, PmStepResponse } from './pmChecklists';

export interface PmCertificatePdfPayload {
  executionId: string;
  assetName: string;
  assetSerial?: string;
  departmentName?: string;
  checklistCode: string;
  standardClause: string;
  performedBy: string;
  performedAt: string;
  nextDueAt: string;
  passed: boolean;
  notes?: string | null;
  signatureDataUrl?: string | null;
  autoCreatedWorkOrderId?: string | null;
  steps: PmChecklistStep[];
  responses: Record<string, PmStepResponse>;
}

export async function buildPmCertificatePdf(payload: PmCertificatePdfPayload, triggerDownload = true): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const dateStr = (payload.performedAt || new Date().toISOString()).slice(0, 10);

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 108, 'F');
  doc.setFillColor(payload.passed ? 29 : 225, payload.passed ? 158 : 29, payload.passed ? 117 : 72);
  doc.rect(0, 104, pageWidth, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(29, 158, 117);
  doc.text('SUNMEDX CLINICAL ENGINEERING · PREVENTIVE MAINTENANCE CERTIFICATE', margin, 36);

  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text(payload.assetName, margin, 62);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Checklist ${payload.checklistCode} · Clause ${payload.standardClause} · Serial ${payload.assetSerial || 'N/A'} · Dept ${payload.departmentName || 'Clinical'}`,
    margin,
    84
  );

  let y = 128;

  // Outcome Summary Card
  doc.setFillColor(payload.passed ? 240 : 254, payload.passed ? 253 : 242, payload.passed ? 249 : 242);
  doc.setDrawColor(payload.passed ? 29 : 225, payload.passed ? 158 : 29, payload.passed ? 117 : 72);
  doc.roundedRect(margin, y, contentWidth, 64, 5, 5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(payload.passed ? 21 : 185, payload.passed ? 117 : 28, payload.passed ? 87 : 28);
  doc.text(
    payload.passed
      ? 'PM RESULT: PASS — DEVICE CLEARED FOR CLINICAL USE'
      : `PM RESULT: FAIL — FLAGGED FOR REVIEW${payload.autoCreatedWorkOrderId ? ` (${payload.autoCreatedWorkOrderId.toUpperCase()} CREATED)` : ''}`,
    margin + 12,
    y + 22
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Execution ID: ${payload.executionId.toUpperCase()}   |   Performed: ${payload.performedAt.slice(0, 19).replace('T', ' ')} UTC   |   Next PM Due: ${payload.nextDueAt.slice(0, 10)}`,
    margin + 12,
    y + 42
  );

  y += 82;

  // Step Table Header
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 20, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('#', margin + 6, y + 13);
  doc.text('Checklist Step', margin + 28, y + 13);
  doc.text('Type', margin + 265, y + 13);
  doc.text('Recorded Result / Tolerance', margin + 335, y + 13);
  y += 20;

  payload.steps.forEach((step, idx) => {
    const resp = payload.responses[step.id];
    let resultText = resp?.value || 'Not recorded';
    if (step.type === 'number' && resp?.value) {
      resultText = `${resp.value} ${step.unit || ''} [${step.toleranceMin ?? '-'}..${step.toleranceMax ?? '-'}]`;
    } else if (step.type === 'photo') {
      resultText = resp?.photoName ? `Photo: ${resp.photoName}` : 'No photo attached';
    } else if (step.type === 'pass_fail' && resp?.comment) {
      resultText = `${resp.value} — ${resp.comment}`;
    }

    const stepLines = doc.splitTextToSize(step.title, 225) as string[];
    const resLines = doc.splitTextToSize(resultText, 165) as string[];
    const rowH = Math.max(22, Math.max(stepLines.length, resLines.length) * 11 + 8);

    if (y + rowH > pageHeight - 130) {
      doc.addPage();
      y = margin;
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(String(step.order), margin + 6, y + 13);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(stepLines, margin + 28, y + 13);
    doc.text(step.type.toUpperCase(), margin + 265, y + 13);
    doc.text(resLines, margin + 335, y + 13);

    y += rowH;
  });

  y += 18;
  if (payload.notes?.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Engineer Notes:', margin, y);
    doc.setFont('helvetica', 'normal');
    const noteLines = doc.splitTextToSize(payload.notes.trim(), contentWidth) as string[];
    doc.text(noteLines, margin, y + 13);
    y += 16 + noteLines.length * 10;
  }

  // Digital Sign-Off Footer Block
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 72, 4, 4, 'D');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('DIGITAL BIOMEDICAL ENGINEERING SIGN-OFF', margin + 12, y + 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Signed By: ${payload.performedBy}`, margin + 12, y + 38);
  doc.text(`Timestamp: ${payload.performedAt.slice(0, 19).replace('T', ' ')} UTC`, margin + 12, y + 54);

  if (payload.signatureDataUrl && payload.signatureDataUrl.startsWith('data:image/png')) {
    try {
      doc.addImage(payload.signatureDataUrl, 'PNG', margin + contentWidth - 155, y + 10, 140, 48);
    } catch {
      // Skip if image embedding is unsupported in headless environments
    }
  }

  doc.setFontSize(8);
  doc.setTextColor(120, 130, 145);
  doc.text(
    `SunMedX Biomedical CMMS · Verified Preventive Maintenance Certificate · ${dateStr}`,
    margin,
    pageHeight - 24
  );

  const safeSlug = (payload.assetSerial || payload.assetName || 'DEVICE')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 28);
  const fileName = `SunMedX_PM_Certificate_${safeSlug}_${dateStr}.pdf`;
  if (triggerDownload) {
    doc.save(fileName);
  }
  return fileName;
}
