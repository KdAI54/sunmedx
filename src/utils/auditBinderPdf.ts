import type {
  Calibration,
  CallLog,
  CapaRecord,
  ComplianceRecord,
  PreventiveMaintenanceSchedule,
  WorkOrder,
} from '../types/cmms';
import type { ComplianceSummary } from './cmmsRules';
import { formatCallResponseDuration, formatPartsSummary, getComplianceScoreTone } from './cmmsRules';

export interface AuditBinderPayload {
  generatedAt: string;
  hospital: string;
  standard: string;
  summary: ComplianceSummary;
  records: ComplianceRecord[];
  allRecords?: ComplianceRecord[];
  pmEvidence: PreventiveMaintenanceSchedule[];
  closedWorkOrders: WorkOrder[];
  correctiveWorkOrders: WorkOrder[];
  calibrations: Calibration[];
  capaRecords: Array<
    CapaRecord & {
      assetName: string;
      assetSerial: string;
      woStatus: string;
    }
  >;
  technicians: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
    qualification: string;
    totalWorkOrders: number;
    closedWorkOrders: number;
    validUntil: string;
  }>;
  callLogSummary?: {
    totalCalls: number;
    openCalls: number;
    unacknowledgedCount: number;
    avgResponseMinutes: number;
    convertedToWoCount: number;
    resolvedAtCallCount: number;
    closedCount: number;
    repeatFailureDevices: Array<{
      assetId: string;
      assetName: string;
      assetSerial: string;
      callCount: number;
    }>;
    recentCalls: CallLog[];
  };
}

const TONE_RGB: Record<'red' | 'amber' | 'green', [number, number, number]> = {
  red: [225, 29, 72],
  amber: [217, 119, 6],
  green: [29, 158, 117],
};

export async function buildAuditBinderPdf(data: AuditBinderPayload, targetStandard: string): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const dateStr = (data.generatedAt || new Date().toISOString()).slice(0, 10);
  const stdCode = (targetStandard || data.standard || 'NABH').toUpperCase();

  let pageNumber = 1;
  const addFooter = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(120, 130, 145);
    doc.text(
      `SunMedX Biomedical CMMS · ${data.hospital} · ${stdCode} Audit Binder · ${dateStr}`,
      margin,
      pageHeight - 22
    );
    doc.text(`Page ${pageNumber}`, pageWidth - margin, pageHeight - 22, { align: 'right' });
  };

  // Helper to start a new section page or check remaining vertical room
  let y = margin;
  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 44) {
      addFooter();
      doc.addPage();
      pageNumber += 1;
      y = margin;
    }
  };

  const drawSectionHeader = (title: string, subtitle?: string) => {
    ensureSpace(48);
    doc.setFillColor(240, 253, 249);
    doc.setDrawColor(29, 158, 117);
    doc.roundedRect(margin, y, contentWidth, subtitle ? 36 : 24, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin + 10, y + 16);
    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(subtitle, margin + 10, y + 29);
    }
    y += subtitle ? 46 : 34;
  };

  const drawTable = (
    headers: string[],
    colWidths: number[],
    rows: string[][]
  ) => {
    const drawHeaderRow = () => {
      doc.setFillColor(15, 23, 42);
      doc.rect(margin, y, contentWidth, 20, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      let x = margin + 5;
      headers.forEach((h, i) => {
        doc.text(h, x, y + 13);
        x += colWidths[i];
      });
      y += 20;
    };

    ensureSpace(44);
    drawHeaderRow();

    if (rows.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text('No records recorded for this period.', margin + 6, y + 14);
      y += 22;
      return;
    }

    rows.forEach((row, rowIdx) => {
      const wrappedCells = row.map((cell, i) =>
        doc.splitTextToSize(cell || '—', Math.max(24, colWidths[i] - 8)) as string[]
      );
      const maxLines = Math.max(...wrappedCells.map((c) => c.length));
      const rowHeight = Math.max(18, maxLines * 10 + 8);

      if (y + rowHeight > pageHeight - 44) {
        addFooter();
        doc.addPage();
        pageNumber += 1;
        y = margin;
        drawHeaderRow();
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowHeight, margin + contentWidth, y + rowHeight);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      let x = margin + 5;
      wrappedCells.forEach((lines, i) => {
        doc.text(lines, x, y + 11);
        x += colWidths[i];
      });
      y += rowHeight;
    });

    y += 12;
  };

  // ==================== COVER PAGE ====================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 145, 'F');
  doc.setFillColor(29, 158, 117);
  doc.rect(0, 140, pageWidth, 5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(29, 158, 117);
  doc.text('SUNMEDX CLINICAL SAFETY & BIOMEDICAL CMMS', margin, 46);

  doc.setFontSize(22);
  doc.setTextColor(255, 255, 255);
  doc.text('Accreditation Audit Evidence Binder', margin, 78);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(203, 213, 225);
  doc.text(`${data.hospital} · Standard Focus: ${stdCode}`, margin, 102);
  doc.text(`Generated Date: ${dateStr} · ISO/IEC 17025 & Clinical Safety Verified`, margin, 120);

  y = 175;
  const overallScore = data.summary.overallScore;
  const overallTone = TONE_RGB[getComplianceScoreTone(overallScore)];

  // Overall Score Card
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 88, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text('OVERALL ACCREDITATION READINESS SCORE', margin + 16, y + 24);

  doc.setFontSize(34);
  doc.setTextColor(overallTone[0], overallTone[1], overallTone[2]);
  doc.text(`${overallScore}%`, margin + 16, y + 66);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `${data.summary.compliantClauses} of ${data.summary.totalClauses} Audited Clauses Compliant`,
    margin + 125,
    y + 44
  );
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${data.summary.pendingClauses} Partial / Pending  ·  ${data.summary.gapClauses} Open Gap(s)`,
    margin + 125,
    y + 62
  );

  y += 108;

  // 4 Quadrant Standard Cards
  const quadrants = ['NABH', 'JCI', 'TJC', 'CDSCO'].map((std) => {
    const found = data.summary.byStandard.find((s) => s.standard === std);
    return {
      standard: std,
      score: found?.score ?? 0,
      compliant: found?.compliant ?? 0,
      total: found?.total ?? 0,
    };
  });

  const cardW = (contentWidth - 24) / 4;
  quadrants.forEach((q, idx) => {
    const cx = margin + idx * (cardW + 8);
    const tone = TONE_RGB[getComplianceScoreTone(q.score)];
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(cx, y, cardW, 64, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(q.standard, cx + 10, y + 18);
    doc.setFontSize(20);
    doc.setTextColor(tone[0], tone[1], tone[2]);
    doc.text(`${q.score}%`, cx + 10, y + 43);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${q.compliant}/${q.total} compliant`, cx + 10, y + 56);
  });

  y += 84;

  // Clause-by-Clause Table on Cover Page / Page 1+
  const clauseList = data.allRecords && data.allRecords.length > 0 ? data.allRecords : data.records;
  drawSectionHeader(
    `1. Clause-by-Clause Accreditation Matrix (${clauseList.length} Clauses)`,
    `Targeted Standard: ${stdCode} · Color thresholds: <60% Red, 60–80% Amber, >80% Green`
  );
  drawTable(
    ['Standard', 'Clause ID', 'Clause Name', 'Required Evidence', 'Status', 'Gap'],
    [48, 56, 125, 115, 56, 115],
    clauseList.map((r) => [
      r.standard,
      r.clauseId,
      r.clauseName,
      r.requiredEvidence || 'PM & Calibration Logs',
      r.status === 'COMPLIANT' ? 'Compliant' : r.status === 'PENDING' ? 'Partial' : 'Gap',
      r.gapSummary || (r.status === 'COMPLIANT' ? 'None' : 'Pending verification'),
    ])
  );

  // ==================== SECTION 2: PM COMPLETION EVIDENCE ====================
  addFooter();
  doc.addPage();
  pageNumber += 1;
  y = margin;

  drawSectionHeader(
    `2. Preventive Maintenance Completion Evidence (${data.pmEvidence.length} Schedules)`,
    'Multi-condition PM adherence (calendar, run hours, use cycles) and accreditation clauses'
  );
  drawTable(
    ['Equipment', 'Serial', 'Clause / Checklist', 'Assignee', 'Last PM', 'Next Due', 'Status'],
    [110, 62, 95, 76, 56, 56, 60],
    data.pmEvidence.map((pm) => [
      pm.assetName || pm.assetId,
      pm.assetSerial || '—',
      `${pm.standardClause} / ${pm.checklistTemplateId}`,
      pm.assignedTo,
      pm.lastCompletedAt ? pm.lastCompletedAt.slice(0, 10) : 'Pending',
      pm.nextDueAt.slice(0, 10),
      pm.status,
    ])
  );

  // ==================== SECTION 3: CALIBRATION CERTIFICATES ====================
  drawSectionHeader(
    `3. Calibration Certificates & Traceability (${data.calibrations.length} Records)`,
    'ISO/IEC 17025 & NABL traceable pre/post readings, tolerance bands, and external lab certificates'
  );
  drawTable(
    ['Cert ID', 'Device & Serial', 'Protocol', 'Reading / Tol', 'Result', 'Lab / Cert #', 'Next Due'],
    [48, 105, 76, 82, 38, 110, 56],
    data.calibrations.map((c) => [
      c.id.toUpperCase(),
      `${c.assetName || c.assetId}\n${c.assetSerial || ''}`,
      c.protocolId,
      `${c.postReading} ${c.unit}\n[${c.toleranceMin}..${c.toleranceMax}]`,
      c.result,
      c.externalLabName
        ? `${c.externalLabName}\n${c.labCertificateNo || c.labAccreditationNo || ''}`
        : `In-House (${c.performedBy})`,
      c.nextDueAt.slice(0, 10),
    ])
  );

  // ==================== SECTION 4: CAPA CLOSURE RECORDS ====================
  drawSectionHeader(
    `4. CAPA Closure & 5-Why Root Cause Records (${data.capaRecords.length} Records)`,
    'Documented systemic root cause analysis, corrective actions, and effectiveness verification'
  );
  drawTable(
    ['CAPA / WO', 'Equipment', 'Systemic Root Cause (Why 5)', 'Corrective Action', 'Owner & Eff. Date', 'Status'],
    [60, 90, 118, 125, 72, 50],
    data.capaRecords.map((cp) => [
      `${cp.id.toUpperCase()}\n(${cp.workOrderId.toUpperCase()})`,
      `${cp.assetName}\n${cp.assetSerial}`,
      cp.rootCauseWhy5 || cp.rootCauseWhy1,
      cp.correctiveAction,
      `${cp.actionOwner}\n${cp.effectivenessCheckDue.slice(0, 10)}`,
      cp.actionStatus,
    ])
  );

  // ==================== SECTION 5: CORRECTIVE WORK ORDER LOG ====================
  drawSectionHeader(
    `5. Corrective Work Order Log (${data.correctiveWorkOrders.length} Records)`,
    'Corrective breakdown repairs, parts replaced, labor hours, and supervisor sign-off'
  );
  drawTable(
    ['WO ID', 'Equipment', 'Priority / Status', 'Findings & Parts', 'Hours', 'Sign-Off'],
    [48, 98, 76, 175, 38, 80],
    data.correctiveWorkOrders.map((w) => [
      w.id.toUpperCase(),
      `${w.assetName || w.assetId}\n${w.assetSerial || ''}`,
      `${w.priority}\n${w.status}`,
      `${w.findings || w.faultDescription}\nParts: ${formatPartsSummary(w.partsUsed)}`,
      `${w.laborHours}h`,
      w.signedOffBy
        ? `${w.signedOffBy}${w.supervisorApprovedBy ? `\nSup: ${w.supervisorApprovedBy}` : ''}`
        : 'Pending',
    ])
  );

  // ==================== SECTION 6: TECHNICIAN QUALIFICATION RECORDS ====================
  drawSectionHeader(
    `6. Biomedical Technician & Metrologist Qualifications (${data.technicians.length} Staff)`,
    'Verified engineering credentials, OEM training, and audit period closure throughput'
  );
  drawTable(
    ['Engineer / Specialist', 'Role', 'Qualification & Certification', 'Closed / Total WOs', 'Valid Until'],
    [115, 78, 185, 75, 62],
    data.technicians.map((t) => [
      `${t.name}\n${t.email}`,
      t.role,
      t.qualification,
      `${t.closedWorkOrders} / ${t.totalWorkOrders}`,
      t.validUntil,
    ])
  );

  // ==================== SECTION 7: CALL LOG & NABH BREAKDOWN REGISTER ====================
  if (data.callLogSummary) {
    const cls = data.callLogSummary;
    drawSectionHeader(
      `7. Call Log & NABH Breakdown Complaint Register (${cls.totalCalls} Logged Calls)`,
      `Open: ${cls.openCalls} · Unack: ${cls.unacknowledgedCount} · Avg Response: ${formatCallResponseDuration(cls.avgResponseMinutes)} · Converted to WO: ${cls.convertedToWoCount} · Closed/Resolved: ${cls.resolvedAtCallCount + cls.closedCount}`
    );
    drawTable(
      ['CL ID', 'Received', 'Caller & Dept', 'Device', 'Category / Priority', 'Action / Status', 'WO / Closed'],
      [48, 56, 86, 95, 76, 86, 68],
      cls.recentCalls.map((cl) => [
        cl.id,
        cl.receivedAt.slice(0, 16).replace('T', ' '),
        `${cl.callerName}\n${cl.callerDepartment}`,
        `${cl.assetName || cl.assetFreeText || 'Unlisted'}\n${cl.assetSerial || ''}`,
        `${cl.complaintCategory}\n${cl.priority}`,
        cl.resolutionNote ? `${cl.status}\n${cl.resolutionNote}` : cl.status,
        `${cl.linkedWorkOrderId ? cl.linkedWorkOrderId.toUpperCase() : '—'}\n${cl.closedAt ? cl.closedAt.slice(0, 10) : 'Open'}`,
      ])
    );
  }

  addFooter();

  const fileName = `SunMedX_AuditBinder_${stdCode}_${dateStr}.pdf`;
  doc.save(fileName);
  return fileName;
}
