import type { CallLog } from '../types/cmms';
import { formatCallResponseDuration } from './cmmsRules';

export async function buildCallLogRegisterPdf(
  calls: CallLog[],
  hospitalName = 'SunMedX Flagship Medical Center (SMX-MUM-01)'
): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 32;
  const contentWidth = pageWidth - margin * 2;
  const todayStr = new Date().toISOString().slice(0, 10);

  let pageNumber = 1;
  const addFooter = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `NABH 5th Ed. Breakdown & Complaint Register · ${hospitalName} · Generated ${todayStr}`,
      margin,
      pageHeight - 18
    );
    doc.text(`Page ${pageNumber}`, pageWidth - margin, pageHeight - 18, { align: 'right' });
  };

  // Top Header Banner
  doc.setFillColor(33, 29, 112); // #211D70
  doc.rect(0, 0, pageWidth, 72, 'F');
  doc.setFillColor(217, 35, 46); // #D9232E
  doc.rect(0, 72, pageWidth, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(251, 191, 36);
  doc.text('SUNMEDX CLINICAL ASSET GOVERNANCE · NABH FMS.4 COMPLAINT REGISTER', margin, 26);

  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text('Biomedical Equipment Call Log & Breakdown Complaint Register', margin, 48);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(224, 231, 255);
  doc.text(`${hospitalName}  ·  Export Date: ${todayStr}  ·  Records: ${calls.length}`, margin, 64);

  // Summary strip
  const acked = calls.filter((c) => c.responseTimeMinutes != null);
  const avgResp =
    acked.length > 0
      ? Math.round(acked.reduce((s, c) => s + (c.responseTimeMinutes ?? 0), 0) / acked.length)
      : null;
  const openCount = calls.filter((c) => c.status === 'New' || c.status === 'Acknowledged').length;
  const woCount = calls.filter((c) => c.status === 'Converted to WO').length;

  let y = 90;
  doc.setFillColor(247, 248, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 30, 4, 4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(26, 23, 89);
  doc.text(
    `Total Complaints: ${calls.length}    |    Open / Active: ${openCount}    |    Converted to WO: ${woCount}    |    Avg Response Time: ${formatCallResponseDuration(avgResp)}`,
    margin + 12,
    y + 18
  );

  y += 42;

  const headers = [
    'CL ID',
    'Date & Time',
    'Caller',
    'Dept',
    'Device & Serial',
    'Complaint',
    'Action Taken',
    'WO Ref',
    'Closure Date',
  ];
  // Total = 777pt (A4 landscape = 841.89pt - 64pt margins = 777.89pt)
  const colWidths = [52, 74, 78, 52, 126, 152, 134, 52, 57];

  const drawHeaderRow = () => {
    doc.setFillColor(33, 29, 112);
    doc.rect(margin, y, contentWidth, 22, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    let x = margin + 4;
    headers.forEach((h, idx) => {
      doc.text(h, x, y + 14);
      x += colWidths[idx];
    });
    y += 22;
  };

  drawHeaderRow();

  if (calls.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('No complaint records match the selected register filters.', margin + 8, y + 18);
  } else {
    calls.forEach((cl, rowIdx) => {
      const receivedDate = new Date(cl.receivedAt);
      const dateText = Number.isNaN(receivedDate.getTime())
        ? cl.receivedAt.slice(0, 16)
        : `${receivedDate.toISOString().slice(0, 10)}\n${receivedDate.toTimeString().slice(0, 5)}`;

      const deviceText = cl.assetName
        ? `${cl.assetName}${cl.assetSerial ? `\nSN: ${cl.assetSerial}` : ''}`
        : cl.assetFreeText || 'Unregistered Device';

      const actionText =
        cl.resolutionNote ||
        (cl.status === 'Converted to WO' && cl.linkedWorkOrderId
          ? `Converted to ${cl.linkedWorkOrderId.toUpperCase()}`
          : cl.status === 'Acknowledged'
            ? `Ack by ${cl.acknowledgedBy || 'BME'} (${formatCallResponseDuration(cl.responseTimeMinutes)})`
            : 'Pending BME triage');

      const row = [
        cl.id,
        dateText,
        `${cl.callerName}\n(${cl.channel})`,
        cl.callerDepartment,
        deviceText,
        `[${cl.priority} · ${cl.complaintCategory}]\n${cl.complaintDescription}`,
        actionText,
        cl.linkedWorkOrderId ? cl.linkedWorkOrderId.toUpperCase() : '—',
        cl.closedAt ? cl.closedAt.slice(0, 10) : cl.status === 'Closed' ? cl.updatedAt.slice(0, 10) : 'Open',
      ];

      const wrappedCells = row.map((cell, idx) =>
        doc.splitTextToSize(cell || '—', Math.max(20, colWidths[idx] - 7)) as string[]
      );
      const maxLines = Math.max(...wrappedCells.map((c) => c.length));
      const rowHeight = Math.max(20, maxLines * 9.5 + 8);

      if (y + rowHeight > pageHeight - 36) {
        addFooter();
        doc.addPage();
        pageNumber += 1;
        y = margin;
        drawHeaderRow();
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(247, 248, 252);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowHeight, margin + contentWidth, y + rowHeight);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(30, 41, 59);
      let x = margin + 4;
      wrappedCells.forEach((lines, idx) => {
        if (idx === 0) doc.setFont('helvetica', 'bold');
        else doc.setFont('helvetica', 'normal');
        doc.text(lines, x, y + 11);
        x += colWidths[idx];
      });

      y += rowHeight;
    });
  }

  addFooter();

  const fileName = `SunMedX_NABH_Call_Complaint_Register_${todayStr}.pdf`;
  doc.save(fileName);
  return fileName;
}
