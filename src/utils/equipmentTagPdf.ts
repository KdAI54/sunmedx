import type { Asset } from '../types/cmms';

export async function buildEquipmentTagPdf(asset: Asset, qrDataUrl: string, triggerDownload = true): Promise<string> {
  // Compact 100mm x 140mm clinical equipment label PDF (printable on thermal label or A4)
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: [320, 440] });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 20;
  const cardW = pageW - margin * 2;

  // Outer Tag Border
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.5);
  doc.roundedRect(margin, margin, cardW, 400, 10, 10, 'FD');

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(29, 158, 117);
  doc.text('SunMedX', margin + 16, margin + 28);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Biomedical Asset Tag', margin + 16, margin + 41);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(asset.id.toUpperCase(), pageW - margin - 16, margin + 32, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.8);
  doc.line(margin + 14, margin + 52, pageW - margin - 14, margin + 52);

  // QR Code Image
  const qrSize = 172;
  const qrX = (pageW - qrSize) / 2;
  const qrY = margin + 68;
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12, 6, 6, 'D');
  if (qrDataUrl && qrDataUrl.startsWith('data:image/')) {
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
  }

  // Divider above metadata
  const metaTop = qrY + qrSize + 22;
  doc.line(margin + 14, metaTop, pageW - margin - 14, metaTop);

  let y = metaTop + 20;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  const nameLines = doc.splitTextToSize(asset.name, cardW - 32) as string[];
  doc.text(nameLines, margin + 16, y);
  y += nameLines.length * 14 + 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(`${asset.make} ${asset.model} · SN: ${asset.serialNumber}`, margin + 16, y);
  y += 14;

  doc.setTextColor(71, 85, 105);
  doc.text(`Dept: ${asset.departmentName || asset.departmentId} · ${asset.currentLocation}`, margin + 16, y);
  y += 14;

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `UMDNS ${asset.umdnsCode} · ${asset.criticality} · RFID: ${asset.rfidTag || 'N/A'}`,
    margin + 16,
    y
  );

  const safeSlug = (asset.serialNumber || asset.id || 'ASSET').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `SunMedX_Equipment_Tag_${safeSlug}.pdf`;
  if (triggerDownload) {
    doc.save(fileName);
  }
  return fileName;
}
