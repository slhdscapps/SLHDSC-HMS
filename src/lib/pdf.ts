import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Appointment,
  Consultation,
  DEFAULT_BRANDING,
  Distributor,
  Doctor,
  EntityBranding,
  Expense,
  HospitalBrandingConfig,
  Invoice,
  LabOrder,
  Medicine,
  Patient,
  PharmacyPurchase,
  PharmacySale,
  Prescription,
  RxMedicineItem,
  SplitPayment,
} from './types';

let activeBranding: HospitalBrandingConfig = DEFAULT_BRANDING;

export function setActiveBranding(cfg: HospitalBrandingConfig) {
  activeBranding = cfg;
}

export function getActiveBranding(): HospitalBrandingConfig {
  return activeBranding;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#0F766E').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [15, 118, 110];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function imageFormatFromDataUrl(url: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (url.startsWith('data:image/jpeg') || url.startsWith('data:image/jpg')) return 'JPEG';
  if (url.startsWith('data:image/webp')) return 'WEBP';
  return 'PNG';
}

function tryAddLogo(doc: jsPDF, dataUrl: string | undefined, x: number, y: number, sizeMm: number): boolean {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  try {
    doc.addImage(dataUrl, imageFormatFromDataUrl(dataUrl), x, y, sizeMm, sizeMm, undefined, 'FAST');
    return true;
  } catch {
    return false;
  }
}

function contactLine(e: EntityBranding): string {
  const parts: string[] = [];
  if (e.phone) parts.push(`Tel: ${e.phone}`);
  if (e.email) parts.push(e.email);
  if (e.website) parts.push(e.website);
  return parts.join('  |  ');
}

function regLine(e: EntityBranding): string {
  const parts: string[] = [];
  if (e.regNo) parts.push(`${e.licenseLabel || 'Reg'}: ${e.regNo}`);
  if (e.gstin) parts.push(`GSTIN: ${e.gstin}`);
  return parts.join('  |  ');
}

/**
 * Renders a customizable letterhead (A4 or A5) according to entity settings.
 * Returns the recommended Y coordinate (mm) where the document body should start.
 */
function drawLetterhead(doc: jsPDF, title: string, entity: EntityBranding): number {
  const pageW = doc.internal.pageSize.getWidth();
  const isCompact = pageW <= 160;
  const margin = isCompact ? 8 : 14;
  const rightX = pageW - margin;
  const centerX = pageW / 2;
  const contentW = pageW - margin * 2;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const topOffset = Math.max(0, Math.min(90, entity.topMarginMm || 0));
  const rawLogoSize = Math.max(10, Math.min(34, entity.logoSizeMm || 18));
  const logoSize = isCompact ? Math.min(rawLogoSize, 14) : rawLogoSize;
  const rawTitlePt = Math.max(10, Math.min(20, entity.headerFontSizePt || 14));
  const titlePt = isCompact ? Math.min(rawTitlePt, 11.5) : rawTitlePt;
  const hasLogo = Boolean(entity.showLogo && entity.logoDataUrl);

  // Pre-printed stationery mode: leave exact vertical gap blank for physical letterhead pad
  if (entity.letterheadStyle === 'preprinted') {
    const startY = Math.max(isCompact ? 10 : 16, topOffset);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isCompact ? 9 : 10.5);
    doc.setTextColor(r, g, b);
    doc.text(title.toUpperCase(), rightX, startY + 2, { align: 'right' });
    if (entity.showDivider) {
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, startY + 5, rightX, startY + 5);
    }
    return startY + (isCompact ? 8 : 10);
  }

  // Modern colored full-bleed header band
  if (entity.letterheadStyle === 'modern-band') {
    const bandTop = topOffset;
    const bandHeight = Math.max(isCompact ? 22 : 28, logoSize + (isCompact ? 9 : 12));
    doc.setFillColor(r, g, b);
    doc.rect(0, bandTop, pageW, bandHeight, 'F');

    let textX = margin;
    let textAlign: 'left' | 'center' | 'right' = 'left';
    let maxW = contentW * 0.72;

    if (hasLogo && entity.logoPosition === 'left') {
      tryAddLogo(doc, entity.logoDataUrl, margin, bandTop + (bandHeight - logoSize) / 2, logoSize);
      textX = margin + logoSize + 4;
      maxW = contentW * 0.72 - logoSize;
    } else if (hasLogo && entity.logoPosition === 'right') {
      tryAddLogo(doc, entity.logoDataUrl, rightX - logoSize, bandTop + (bandHeight - logoSize) / 2, logoSize);
      maxW = contentW * 0.72 - logoSize;
    } else if (hasLogo && entity.logoPosition === 'center') {
      tryAddLogo(doc, entity.logoDataUrl, centerX - logoSize / 2, bandTop + 3, Math.min(logoSize, 12));
      textX = centerX;
      textAlign = 'center';
      maxW = contentW - 6;
    }

    const nameY =
      hasLogo && entity.logoPosition === 'center'
        ? bandTop + Math.min(logoSize, 12) + 7
        : bandTop + (isCompact ? 8.5 : 11);

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(entity.name.length > 36 ? Math.min(titlePt, 10.5) : titlePt);
    doc.text(entity.name, textX, nameY, { align: textAlign, maxWidth: maxW });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isCompact ? 6.8 : 8);
    if (entity.tagline) {
      doc.text(entity.tagline, textX, nameY + (isCompact ? 4 : 5), { align: textAlign, maxWidth: maxW });
    }
    const addrY = entity.tagline ? nameY + (isCompact ? 7.8 : 10) : nameY + (isCompact ? 4.3 : 5.5);
    if (entity.address) {
      doc.text(entity.address, textX, addrY, { align: textAlign, maxWidth: maxW });
    }
    const cLine = [contactLine(entity), regLine(entity)].filter(Boolean).join('  |  ');
    if (cLine) {
      doc.setFontSize(isCompact ? 6.2 : 7);
      doc.text(cLine, textX, addrY + (isCompact ? 3.5 : 4.5), { align: textAlign, maxWidth: contentW - 2 });
    }

    if (!(hasLogo && entity.logoPosition === 'right') && !(hasLogo && entity.logoPosition === 'center')) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isCompact ? 8 : 10);
      doc.text(title.toUpperCase(), rightX, bandTop + (isCompact ? 8.5 : 11), { align: 'right' });
    }

    const endY = bandTop + bandHeight + (isCompact ? 4.5 : 6);
    if (hasLogo && (entity.logoPosition === 'right' || entity.logoPosition === 'center')) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isCompact ? 8 : 9.5);
      doc.setTextColor(r, g, b);
      doc.text(title.toUpperCase(), rightX, endY - 1, { align: 'right' });
      return endY + 3.5;
    }
    return endY;
  }

  // Centered formal letterhead
  if (entity.letterheadStyle === 'centered') {
    let curY = topOffset;
    if (entity.showTopBar) {
      doc.setFillColor(r, g, b);
      doc.rect(0, curY, pageW, isCompact ? 2.5 : 3.5, 'F');
      curY += isCompact ? 5.5 : 7;
    } else {
      curY += isCompact ? 6 : 8;
    }

    if (hasLogo) {
      tryAddLogo(doc, entity.logoDataUrl, centerX - logoSize / 2, curY, logoSize);
      curY += logoSize + (isCompact ? 3.5 : 5);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(entity.name.length > 36 ? Math.min(titlePt, 10.8) : titlePt);
    doc.setTextColor(15, 23, 42);
    doc.text(entity.name, centerX, curY, { align: 'center', maxWidth: contentW });
    curY += isCompact ? 3.8 : 4.8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isCompact ? 7 : 8.2);
    if (entity.tagline) {
      doc.setTextColor(r, g, b);
      doc.text(entity.tagline, centerX, curY, { align: 'center', maxWidth: contentW - 4 });
      curY += isCompact ? 3.4 : 4.4;
    }
    doc.setTextColor(100, 116, 139);
    if (entity.address) {
      doc.text(entity.address, centerX, curY, { align: 'center', maxWidth: contentW - 4 });
      curY += isCompact ? 3.3 : 4.2;
    }
    const cLine = contactLine(entity);
    if (cLine) {
      doc.setFontSize(isCompact ? 6.5 : 7.6);
      doc.text(cLine, centerX, curY, { align: 'center', maxWidth: contentW });
      curY += isCompact ? 3.1 : 3.8;
    }
    const rLine = regLine(entity);
    if (rLine) {
      doc.setFontSize(isCompact ? 6.3 : 7.4);
      doc.text(rLine, centerX, curY, { align: 'center', maxWidth: contentW });
      curY += isCompact ? 3 : 3.8;
    }

    if (entity.showDivider) {
      doc.setDrawColor(r, g, b);
      doc.setLineWidth(0.5);
      doc.line(margin, curY + 0.5, rightX, curY + 0.5);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, curY + 1.6, rightX, curY + 1.6);
      curY += isCompact ? 3.5 : 4.5;
    } else {
      curY += 2;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isCompact ? 8 : 9.5);
    doc.setTextColor(r, g, b);
    doc.text(title.toUpperCase(), rightX, curY + 1.5, { align: 'right' });
    return curY + (isCompact ? 5.5 : 7);
  }

  // Classic & Minimal styles
  let curY = topOffset;
  if (entity.showTopBar && entity.letterheadStyle === 'classic') {
    doc.setFillColor(r, g, b);
    doc.rect(0, curY, pageW, isCompact ? 2.8 : 4, 'F');
    curY += isCompact ? 6.5 : 9;
  } else {
    curY += isCompact ? 7 : 10;
  }

  let textX = margin;
  let rightEdge = rightX;
  let logoBottom = curY;

  if (hasLogo) {
    if (entity.logoPosition === 'left') {
      tryAddLogo(doc, entity.logoDataUrl, margin, curY - 2, logoSize);
      textX = margin + logoSize + (isCompact ? 3.5 : 4.5);
      logoBottom = curY - 2 + logoSize;
    } else if (entity.logoPosition === 'right') {
      tryAddLogo(doc, entity.logoDataUrl, rightX - logoSize, curY - 2, logoSize);
      rightEdge = rightX - logoSize - (isCompact ? 3.5 : 4.5);
      logoBottom = curY - 2 + logoSize;
    } else {
      tryAddLogo(doc, entity.logoDataUrl, centerX - logoSize / 2, curY - 2, Math.min(logoSize, isCompact ? 12 : 16));
      curY += Math.min(logoSize, isCompact ? 12 : 16) + 2;
      logoBottom = curY;
    }
  }

  const maxNameWidth =
    entity.logoPosition === 'left'
      ? Math.max(50, contentW * 0.72 - (hasLogo ? logoSize : 0))
      : contentW * 0.72;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(entity.name.length > 34 ? Math.min(titlePt, isCompact ? 10 : 12.5) : titlePt);
  doc.setTextColor(15, 23, 42);
  doc.text(entity.name, textX, curY + (isCompact ? 3 : 4), { maxWidth: maxNameWidth });

  let metaY = curY + (isCompact ? 6.8 : 9);
  doc.setFont('helvetica', 'normal');
  if (entity.tagline) {
    doc.setFontSize(isCompact ? 6.8 : 7.8);
    doc.setTextColor(r, g, b);
    doc.text(entity.tagline, textX, metaY, { maxWidth: contentW * 0.78 });
    metaY += isCompact ? 3.4 : 4.3;
  }
  doc.setFontSize(isCompact ? 6.6 : 7.8);
  doc.setTextColor(100, 116, 139);
  if (entity.address) {
    doc.text(entity.address, textX, metaY, { maxWidth: contentW * 0.78 });
    metaY += isCompact ? 3.2 : 4.1;
  }
  const cLine = contactLine(entity);
  if (cLine) {
    doc.text(cLine, textX, metaY, { maxWidth: contentW * 0.85 });
    metaY += isCompact ? 3.1 : 3.9;
  }
  const rLine = regLine(entity);
  if (rLine) {
    doc.setFontSize(isCompact ? 6.2 : 7.3);
    doc.text(rLine, textX, metaY, { maxWidth: contentW * 0.85 });
    metaY += isCompact ? 2.9 : 3.6;
  }

  // Document title on right
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isCompact ? 8.2 : 10.5);
  doc.setTextColor(r, g, b);
  if (hasLogo && entity.logoPosition === 'right') {
    doc.text(title.toUpperCase(), rightEdge, curY + (isCompact ? 3 : 4), { align: 'right' });
  } else {
    doc.text(title.toUpperCase(), rightX, curY + (isCompact ? 3 : 4), { align: 'right' });
  }

  const lineY = Math.max(metaY + 1.2, logoBottom + 2.5);
  if (entity.showDivider) {
    doc.setDrawColor(entity.letterheadStyle === 'minimal' ? r : 226, entity.letterheadStyle === 'minimal' ? g : 232, entity.letterheadStyle === 'minimal' ? b : 240);
    doc.setLineWidth(entity.letterheadStyle === 'minimal' ? 0.45 : 0.25);
    doc.line(margin, lineY, rightX, lineY);
    doc.setLineWidth(0.2);
  }
  return lineY + (isCompact ? 4.5 : 7);
}

function drawFooter(doc: jsPDF, entity: EntityBranding, leftNote?: string) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const isCompact = pageW <= 160;
  const margin = isCompact ? 8 : 14;
  const rightX = pageW - margin;
  const centerX = pageW / 2;
  const contentW = pageW - margin * 2;
  const bottomMargin = Math.max(isCompact ? 6 : 8, Math.min(40, entity.bottomMarginMm || (isCompact ? 10 : 14)));
  const [r, g, b] = hexToRgb(entity.accentColor);
  const sigY = pageH - bottomMargin - (isCompact ? 8 : 12);

  if (entity.signatureLabel) {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isCompact ? 7.2 : 8.5);
    doc.text(entity.signatureLabel, rightX, sigY, { align: 'right' });
  }
  if (leftNote) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isCompact ? 6.8 : 8);
    doc.setTextColor(100, 116, 139);
    doc.text(leftNote, margin, sigY);
  }

  if (entity.showFooter && entity.letterheadStyle !== 'preprinted') {
    const footY = pageH - Math.max(5.5, bottomMargin * 0.55);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, footY - 3.5, rightX, footY - 3.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isCompact ? 6.4 : 7.2);
    doc.setTextColor(100, 116, 139);
    if (entity.footerText) {
      doc.text(entity.footerText, centerX, footY, { align: 'center', maxWidth: contentW });
    }
    doc.setFillColor(r, g, b);
    doc.rect(0, pageH - 1.6, pageW, 1.6, 'F');
  }
}

export function downloadSampleLetterheadPdf(
  entity: EntityBranding,
  kind: 'hospital' | 'pharmacy' | 'lab'
) {
  const doc = new jsPDF({ format: 'a4' });
  const titleMap = {
    hospital: 'Sample Prescription / Invoice',
    pharmacy: 'Sample Pharmacy Invoice',
    lab: 'Sample Laboratory Report',
  };
  const startY = drawLetterhead(doc, titleMap[kind], entity);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text('Patient: Ramesh Kumar (Sample)', 14, startY + 2);
  doc.setFont('helvetica', 'normal');
  doc.text('Patient ID: SLH-2026-001   |   Age / Gender: 48 / Male', 14, startY + 8);
  doc.text(`Date: ${new Date().toISOString().slice(0, 10)}`, 196, startY + 2, { align: 'right' });
  doc.text('Ref No: SAMPLE-001', 196, startY + 8, { align: 'right' });

  const [r, g, b] = hexToRgb(entity.accentColor);
  autoTable(doc, {
    startY: startY + 15,
    head: [['Item / Description', 'Details', 'Value / Amount']],
    body: [
      [kind === 'lab' ? 'HbA1c (Glycated Hemoglobin)' : kind === 'pharmacy' ? 'Metformin 500mg SR (Tab)' : 'Diabetology Consultation', kind === 'lab' ? 'Ref: < 5.7%' : 'Sample entry', kind === 'lab' ? '6.8 % (High)' : 'INR 500.00'],
      [kind === 'lab' ? 'Fasting Blood Glucose' : kind === 'pharmacy' ? 'Glimepiride 1mg (Tab)' : 'Follow-up Check', kind === 'lab' ? 'Ref: 70–100 mg/dL' : 'Sample entry', kind === 'lab' ? '124 mg/dL (High)' : 'INR 200.00'],
    ],
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [15, 23, 42] },
  });

  drawFooter(doc, entity, `Preview generated from Hospital Profile settings (${entity.letterheadStyle})`);
  doc.save(`Letterhead_Sample_${kind}.pdf`);
}

export function getPrescriptionPrintBrandName(
  m: Pick<RxMedicineItem, 'name' | 'brandName'>
): string {
  const rawBrand = (m.brandName || '').trim();
  const isPlaceholder = /^(nil|nill|none|na|n\/a|null|-+|--|\.)$/i.test(rawBrand);
  if (rawBrand && !isPlaceholder) return rawBrand;
  const raw = (m.name || '').trim();
  const sepIdx = raw.indexOf(' · ');
  if (sepIdx > 0) return raw.slice(0, sepIdx).trim();
  const parenIdx = raw.indexOf(' (');
  if (parenIdx > 0) return raw.slice(0, parenIdx).trim();
  return raw;
}

export function formatRxPrintInstructions(
  m: Pick<RxMedicineItem, 'foodTiming' | 'instructions'>
): string {
  const timing = (m.foodTiming || '').trim();
  const extra = (m.instructions || '').trim();
  if (!timing && !extra) return '-';
  if (!timing) return extra;
  if (!extra) return timing;
  if (timing.toLowerCase() === extra.toLowerCase()) return timing;
  if (extra.toLowerCase().includes(timing.toLowerCase())) return extra;
  return `${timing} · ${extra}`;
}

export function downloadPrescriptionPdf(
  rx: Prescription,
  patient?: Patient,
  override?: EntityBranding,
  doctor?: Doctor,
  consultation?: Consultation
) {
  const entity = override || activeBranding.hospital;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const startY = drawLetterhead(doc, 'Prescription', entity);

  const docQuals = rx.doctorQualifications || doctor?.qualifications || '';
  const docReg = rx.doctorRegNo || doctor?.regNumber || '';

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(`Patient: ${rx.patientName}`, 14, startY + 2);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Patient ID: ${rx.patientCode || patient?.patientCode || rx.patientId}${patient?.uhid ? `   |   UHID: ${patient.uhid}` : ''}`,
    14,
    startY + 8
  );
  if (patient) {
    doc.text(`Age / Gender: ${patient.age ?? '-'} / ${patient.gender}   |   Phone: ${patient.phone || '-'}`, 14, startY + 14);
  }

  doc.setFont('helvetica', 'bold');
  doc.text(`Rx No: ${rx.rxNumber}`, 196, startY + 2, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${rx.date}`, 196, startY + 8, { align: 'right' });
  doc.text(`Doctor: ${rx.doctorName}`, 196, startY + 14, { align: 'right' });
  if (docQuals || docReg) {
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${docQuals}  ${docReg ? `Reg: ${docReg}` : ''}`.trim(), 196, startY + 19, {
      align: 'right',
    });
  }

  let curY = startY + 22;
  const v = consultation?.vitals;
  const vitalsParts = v
    ? [
        v.bp ? `BP: ${v.bp}` : '',
        v.pulse ? `Pulse: ${v.pulse}` : '',
        v.temp ? `Temp: ${v.temp}` : '',
        v.spo2 ? `SpO2: ${v.spo2}` : '',
        v.weight ? `Wt: ${v.weight}` : '',
      ].filter(Boolean)
    : [];
  if (vitalsParts.length > 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(14, curY, 182, 7.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(`Vitals:   ${vitalsParts.join('   |   ')}`, 17, curY + 5);
    curY += 10.5;
  } else {
    doc.setDrawColor(203, 213, 225);
    doc.line(14, curY, 196, curY);
    curY += 4;
  }

  // Dedicated Letterhead Boxes: Complaints (Left) & Diagnosis (Right)
  const colW = 89;
  const complaintsText = (rx.symptoms || consultation?.symptoms || '-').trim() || '-';
  const diagnosisText = (rx.diagnosis || consultation?.diagnosis || '-').trim() || '-';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const compLines = doc.splitTextToSize(complaintsText, colW - 6);
  const diagLines = doc.splitTextToSize(diagnosisText, colW - 6);
  const boxH = Math.max(20, Math.max(compLines.length, diagLines.length) * 4.3 + 9.5);

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.rect(14, curY, colW, 6.2, 'FD');
  doc.rect(14, curY, colW, boxH, 'D');
  doc.rect(107, curY, colW, 6.2, 'FD');
  doc.rect(107, curY, colW, boxH, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(r, g, b);
  doc.text('COMPLAINTS', 17, curY + 4.3);
  doc.text('DIAGNOSIS', 110, curY + 4.3);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text(compLines, 17, curY + 10.8);
  doc.text(diagLines, 110, curY + 10.8);

  curY += boxH + 6;

  // Dedicated Letterhead Section: Rx Prescription
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(r, g, b);
  doc.text('Rx  PRESCRIPTION', 14, curY);

  autoTable(doc, {
    startY: curY + 3,
    margin: { left: 14, right: 14 },
    head: [['Medicine', 'Dosage', 'Frequency', 'Duration', 'Qty', 'Instructions']],
    body: rx.medicines.map((m) => [
      getPrescriptionPrintBrandName(m),
      m.dosage || '-',
      m.frequency || '-',
      m.duration || '-',
      String(m.quantity ?? '-'),
      formatRxPrintInstructions(m),
    ]),
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8.8, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 46 },
      4: { halign: 'center', cellWidth: 14 },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  let finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || curY + 30) + 8;

  if (rx.labTestsRecommended && rx.labTestsRecommended.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('Investigations Advised:', 14, finalY);
    doc.setFont('helvetica', 'normal');
    const labLines = doc.splitTextToSize(rx.labTestsRecommended.join(', '), 180);
    doc.text(labLines, 14, finalY + 5);
    finalY += 8 + labLines.length * 4.2;
  }

  if (rx.instructions) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('Advice / Special Instructions:', 14, finalY);
    doc.setFont('helvetica', 'normal');
    const instLines = doc.splitTextToSize(rx.instructions, 180);
    doc.text(instLines, 14, finalY + 5);
  }

  const leftNote = rx.followUpDate ? `Follow-up Date: ${rx.followUpDate}` : undefined;
  drawFooter(doc, { ...entity, signatureLabel: `${rx.doctorName} · ${entity.signatureLabel || 'Signature'}` }, leftNote);

  doc.save(`Prescription_${rx.rxNumber}.pdf`);
}

export function printPrescriptionPdf(
  rx: Prescription,
  patient?: Patient,
  doctor?: Doctor,
  consultation?: Consultation,
  override?: EntityBranding
): void {
  const entity = override || activeBranding.hospital;
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const patientName = patient?.fullName || rx.patientName;
  const patientCode = rx.patientCode || patient?.patientCode || rx.patientId || '-';
  const uhid = patient?.uhid || '';
  const ageGender = patient ? `${patient.age ?? '-'} / ${patient.gender}` : '-';
  const phone = patient?.phone || '-';
  const doctorName = rx.doctorName || doctor?.name || '';
  const docQuals = rx.doctorQualifications || doctor?.qualifications || '';
  const docReg = rx.doctorRegNo || doctor?.regNumber || '';
  const bottomMm = Math.max(0, Math.min(40, entity.bottomMarginMm || 0));

  const v = consultation?.vitals;
  const vitalsItems = v
    ? [
        v.bp ? `<strong>BP:</strong> ${escapeHtml(v.bp)}` : '',
        v.pulse ? `<strong>Pulse:</strong> ${escapeHtml(v.pulse)}` : '',
        v.temp ? `<strong>Temp:</strong> ${escapeHtml(v.temp)}` : '',
        v.spo2 ? `<strong>SpO2:</strong> ${escapeHtml(v.spo2)}` : '',
        v.weight ? `<strong>Wt:</strong> ${escapeHtml(v.weight)}` : '',
      ].filter(Boolean)
    : [];

  const complaintsText = (rx.symptoms || consultation?.symptoms || '').trim();
  const diagnosisText = (rx.diagnosis || consultation?.diagnosis || '').trim();

  const medRowsHtml = (rx.medicines || [])
    .map(
      (m) => `<tr>
        <td style="font-weight:700;color:#0f172a;">${escapeHtml(getPrescriptionPrintBrandName(m))}</td>
        <td>${escapeHtml(m.dosage || '-')}</td>
        <td>${escapeHtml(m.frequency || '-')}</td>
        <td>${escapeHtml(m.duration || '-')}</td>
        <td class="mono" style="text-align:center;font-weight:600;">${escapeHtml(m.quantity ?? '-')}</td>
        <td>${escapeHtml(formatRxPrintInstructions(m))}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div style="min-height:262mm;display:flex;flex-direction:column;justify-content:space-between;">
      <div style="flex:1;display:flex;flex-direction:column;">
        ${buildPrintLetterheadHtml('Prescription', entity, 'A4')}

        <div style="border:1px solid #cbd5e1;border-radius:4px;padding:8px 11px;margin-bottom:8px;background:#f8fafc;display:grid;grid-template-columns:1.25fr 1fr;gap:12px;font-size:8.8pt;line-height:1.45;">
          <div>
            <div><strong>Patient:</strong> ${escapeHtml(patientName)}</div>
            <div><strong>Patient ID:</strong> <span class="mono">${escapeHtml(patientCode)}</span>${uhid ? ` &nbsp;·&nbsp; <strong>UHID:</strong> <span class="mono">${escapeHtml(uhid)}</span>` : ''}</div>
            <div><strong>Age / Gender:</strong> ${escapeHtml(ageGender)} &nbsp;·&nbsp; <strong>Phone:</strong> <span class="mono">${escapeHtml(phone)}</span></div>
            ${patient?.bloodGroup ? `<div><strong>Blood Group:</strong> ${escapeHtml(patient.bloodGroup)}</div>` : ''}
          </div>
          <div style="text-align:right;">
            <div><strong>Rx No:</strong> <span class="mono">${escapeHtml(rx.rxNumber)}</span> &nbsp;·&nbsp; <strong>Date:</strong> <span class="mono">${escapeHtml(rx.date)}</span></div>
            <div><strong>Doctor:</strong> ${escapeHtml(doctorName)}</div>
            ${docQuals ? `<div style="font-size:7.8pt;color:#475569;">${escapeHtml(docQuals)}</div>` : ''}
            ${docReg ? `<div style="font-size:7.6pt;color:#64748b;">Reg. No: ${escapeHtml(docReg)}</div>` : ''}
          </div>
        </div>

        ${
          vitalsItems.length > 0
            ? `<div style="border:1px solid #cbd5e1;border-radius:4px;padding:5px 10px;margin-bottom:8px;background:#ffffff;display:flex;flex-wrap:wrap;gap:14px;font-size:8pt;color:#334155;">
                ${vitalsItems.map((item) => `<span class="mono">${item}</span>`).join('')}
              </div>`
            : ''
        }

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div style="border:1px solid #cbd5e1;border-radius:4px;overflow:hidden;min-height:24mm;display:flex;flex-direction:column;">
            <div style="background:#f8fafc;border-bottom:1px solid #e2e8f0;padding:4px 9px;font-size:7.6pt;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:${accent};">
              Complaints
            </div>
            <div style="padding:7px 9px;font-size:8.8pt;color:#0f172a;white-space:pre-wrap;line-height:1.4;flex:1;">${escapeHtml(complaintsText || '—')}</div>
          </div>
          <div style="border:1px solid #cbd5e1;border-radius:4px;overflow:hidden;min-height:24mm;display:flex;flex-direction:column;">
            <div style="background:#f8fafc;border-bottom:1px solid #e2e8f0;padding:4px 9px;font-size:7.6pt;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:${accent};">
              Diagnosis
            </div>
            <div style="padding:7px 9px;font-size:8.8pt;font-weight:600;color:#0f172a;white-space:pre-wrap;line-height:1.4;flex:1;">${escapeHtml(diagnosisText || '—')}</div>
          </div>
        </div>

        <div style="flex:1;border:1px solid #cbd5e1;border-radius:4px;padding:9px 10px;display:flex;flex-direction:column;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:6px;padding-bottom:4px;border-bottom:1.5px solid ${accent};">
            <div style="font-family:Georgia, 'Times New Roman', serif;font-size:15pt;font-weight:700;color:${accent};line-height:1;">
              R<sub>x</sub> <span style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:8.5pt;letter-spacing:0.06em;text-transform:uppercase;margin-left:4px;">Prescription</span>
            </div>
            <span style="font-size:7.6pt;color:#64748b;font-weight:600;">${(rx.medicines || []).length} Medicine(s)</span>
          </div>

          <table style="margin-bottom:8px;">
            <thead>
              <tr>
                <th style="width:27%;">Medicine</th>
                <th style="width:13%;">Dosage</th>
                <th style="width:13%;">Frequency</th>
                <th style="width:13%;">Duration</th>
                <th style="width:8%;text-align:center;">Qty</th>
                <th style="width:26%;">Instructions</th>
              </tr>
            </thead>
            <tbody>
              ${medRowsHtml || '<tr><td colspan="6" style="text-align:center;color:#64748b;padding:12px;">No medicines listed.</td></tr>'}
            </tbody>
          </table>

          ${
            rx.labTestsRecommended && rx.labTestsRecommended.length > 0
              ? `<div style="margin-top:6px;padding:6px 8px;border:1px solid #e2e8f0;border-radius:4px;background:#f8fafc;font-size:8.4pt;">
                  <strong>Investigations Advised:</strong> ${escapeHtml(rx.labTestsRecommended.join(', '))}
                </div>`
              : ''
          }
          ${
            rx.instructions
              ? `<div style="margin-top:6px;padding:6px 8px;border:1px solid #e2e8f0;border-radius:4px;background:#f8fafc;font-size:8.4pt;white-space:pre-wrap;">
                  <strong>Advice / Special Instructions:</strong> ${escapeHtml(rx.instructions)}
                </div>`
              : ''
          }
        </div>
      </div>

      <div style="margin-top:14px;padding-top:8px;padding-bottom:${bottomMm}mm;border-top:1px solid #cbd5e1;display:flex;align-items:flex-end;justify-content:space-between;gap:16px;font-size:8pt;color:#475569;">
        <div>
          ${rx.followUpDate ? `<div style="font-weight:600;color:#0f172a;">Follow-up Date: <span class="mono">${escapeHtml(rx.followUpDate)}</span></div>` : '<div style="font-weight:600;color:#334155;">Follow-up: As advised</div>'}
          ${entity.showFooter && entity.letterheadStyle !== 'preprinted' && entity.footerText ? `<div style="margin-top:3px;color:#64748b;">${escapeHtml(entity.footerText)}</div>` : ''}
        </div>
        <div style="text-align:center;min-width:170px;">
          <div style="border-bottom:1px solid #94a3b8;height:24px;margin-bottom:4px;"></div>
          <div style="font-weight:600;color:#0f172a;">${escapeHtml(doctorName)}</div>
          <div style="font-size:7.2pt;color:#64748b;">${escapeHtml(docReg ? `Reg: ${docReg}` : entity.signatureLabel || 'Doctor Signature')}</div>
        </div>
      </div>
    </div>
  `;

  printHtmlSection(body, entity.accentColor, () => downloadPrescriptionPdf(rx, patient, override, doctor, consultation), 'A4');
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildStandalonePrintableHtml(
  bodyHtml: string,
  accentColor?: string,
  pageSize: 'A4' | 'A5' = 'A4'
): string {
  const accent = escapeHtml(accentColor || '#0F766E');
  const isA5 = pageSize === 'A5';
  const pageSizeCss = isA5 ? 'A5 portrait' : 'A4 portrait';
  const pageMargin = isA5 ? '8mm' : '12mm';
  const previewMaxW = isA5 ? '148mm' : '210mm';
  const basePt = isA5 ? '8.2pt' : '9.5pt';
  const cellPt = isA5 ? '7.6pt' : '8.8pt';
  const headPt = isA5 ? '7.5pt' : '8.5pt';
  const cellPad = isA5 ? '4px 6px' : '5px 8px';
  const headPad = isA5 ? '5px 6px' : '6px 8px';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Shri Lakshmi Hospital - Print</title>
  <style>
    @page { size: ${pageSizeCss}; margin: ${pageMargin}; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; padding: 20px; background: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: ${basePt}; line-height: 1.35; color: #0f172a; }
    .toolbar { max-width: ${previewMaxW}; margin: 0 auto 14px; display: flex; justify-content: flex-end; gap: 8px; }
    .btn { padding: 8px 16px; border-radius: 8px; border: none; background: ${accent}; color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }
    .page { max-width: ${previewMaxW}; margin: 0 auto; background: #fff; padding: ${isA5 ? '18px 20px' : '24px 28px'}; border-radius: 8px; box-shadow: 0 4px 16px rgba(15,23,42,0.1); }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: ${isA5 ? '8px' : '12px'}; margin-bottom: ${isA5 ? '8px' : '12px'}; font-size: ${isA5 ? '7.8pt' : '9pt'}; }
    .meta-right { text-align: right; }
    .banner { background: #f1f5f9; border-left: 3px solid ${accent}; padding: 7px 10px; display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 8px; font-weight: 700; font-size: ${basePt}; }
    table { width: 100%; border-collapse: collapse; margin-bottom: ${isA5 ? '8px' : '10px'}; }
    th { background: ${accent}; color: #fff; text-align: left; padding: ${headPad}; font-size: ${headPt}; font-weight: 600; border: 1px solid ${accent}; }
    td { padding: ${cellPad}; font-size: ${cellPt}; border: 1px solid #e2e8f0; vertical-align: top; }
    tr.section td { background: #f0fdfa; color: #0f766e; font-weight: 700; font-size: ${isA5 ? '7.4pt' : '8.2pt'}; }
    td.mono, .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .remarks { margin-top: 8px; padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-size: ${isA5 ? '7.4pt' : '8.5pt'}; }
    .report-block { page-break-inside: avoid; margin-bottom: 14px; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none !important; }
      .page { max-width: none; padding: 0; border-radius: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar"><button class="btn" onclick="window.print()">Print (${pageSize})</button></div>
  <div class="page">${bodyHtml}</div>
  <script>window.addEventListener('load', function(){ setTimeout(function(){ try { window.print(); } catch(e){} }, 180); });</script>
</body>
</html>`;
}

function openStandalonePrintTab(bodyHtml: string, accentColor?: string, pageSize: 'A4' | 'A5' = 'A4'): void {
  const html = buildStandalonePrintableHtml(bodyHtml, accentColor, pageSize);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function printHtmlSection(
  bodyHtml: string,
  accentColor?: string,
  _onDownloadPdf?: () => void,
  pageSize: 'A4' | 'A5' = 'A4'
): void {
  const accent = escapeHtml(accentColor || '#0F766E');
  const isA5 = pageSize === 'A5';
  const pageSizeCss = isA5 ? 'A5 portrait' : 'A4 portrait';
  const pageMargin = isA5 ? '8mm' : '12mm';
  const basePt = isA5 ? '8.2pt' : '9.5pt';
  const cellPt = isA5 ? '7.6pt' : '8.8pt';
  const headPt = isA5 ? '7.5pt' : '8.5pt';
  const cellPad = isA5 ? '4px 6px' : '5px 8px';
  const headPad = isA5 ? '5px 6px' : '6px 8px';
  document.getElementById('hms-print-root')?.remove();
  document.getElementById('hms-print-style')?.remove();
  document.getElementById('hms-print-preview-overlay')?.remove();
  document.getElementById('hms-print-preview-style')?.remove();

  const style = document.createElement('style');
  style.id = 'hms-print-style';
  style.textContent = `
    @page { size: ${pageSizeCss}; margin: ${pageMargin}; }
    #hms-print-root { display: none; }
    @media print {
      html, body {
        height: auto !important;
        min-height: 0 !important;
        overflow: visible !important;
        background: #ffffff !important;
        background-image: none !important;
        margin: 0 !important;
        padding: 0 !important;
        color: #0f172a !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body > *:not(#hms-print-root) { display: none !important; }
      #hms-print-root {
        display: block !important;
        position: static !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
        font-size: ${basePt} !important;
        line-height: 1.35 !important;
        color: #0f172a !important;
        background: #ffffff !important;
      }
      #hms-print-root * {
        box-sizing: border-box !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      #hms-print-root .meta-grid { display: grid !important; grid-template-columns: 1fr 1fr !important; gap: ${isA5 ? '8px' : '12px'} !important; margin-bottom: ${isA5 ? '8px' : '12px'} !important; font-size: ${isA5 ? '7.8pt' : '9pt'} !important; }
      #hms-print-root .meta-right { text-align: right !important; }
      #hms-print-root .banner { background: #f1f5f9 !important; border-left: 3px solid ${accent} !important; padding: 7px 10px !important; display: flex !important; align-items: flex-start !important; justify-content: space-between !important; gap: 12px !important; margin-bottom: 8px !important; font-weight: 700 !important; font-size: ${basePt} !important; }
      #hms-print-root table { width: 100% !important; border-collapse: collapse !important; margin-bottom: ${isA5 ? '8px' : '10px'} !important; }
      #hms-print-root th { background: ${accent} !important; color: #ffffff !important; text-align: left !important; padding: ${headPad} !important; font-size: ${headPt} !important; font-weight: 600 !important; border: 1px solid ${accent} !important; }
      #hms-print-root td { padding: ${cellPad} !important; font-size: ${cellPt} !important; border: 1px solid #e2e8f0 !important; vertical-align: top !important; }
      #hms-print-root tr.section td { background: #f0fdfa !important; color: #0f766e !important; font-weight: 700 !important; font-size: ${isA5 ? '7.4pt' : '8.2pt'} !important; }
      #hms-print-root td.mono, #hms-print-root .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important; }
      #hms-print-root .remarks { margin-top: 8px !important; padding: 6px 8px !important; border: 1px solid #e2e8f0 !important; background: #f8fafc !important; font-size: ${isA5 ? '7.4pt' : '8.5pt'} !important; }
      #hms-print-root .report-block { page-break-inside: avoid !important; margin-bottom: 14px !important; }
    }
  `;

  const container = document.createElement('div');
  container.id = 'hms-print-root';
  container.innerHTML = bodyHtml;

  document.head.appendChild(style);
  document.body.prepend(container);

  let beforePrintFired = false;
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    container.remove();
    style.remove();
    window.removeEventListener('beforeprint', onBeforePrint);
    window.removeEventListener('afterprint', cleanup);
  };
  const onBeforePrint = () => {
    beforePrintFired = true;
  };
  window.addEventListener('beforeprint', onBeforePrint, { once: true });
  window.addEventListener('afterprint', cleanup, { once: true });

  // Call synchronously inside user click gesture so browsers allow the print dialog.
  try {
    window.print();
  } catch {
    beforePrintFired = false;
  }

  // If embedded inside a sandboxed iframe that blocked window.print() synchronously,
  // open a standalone print tab synchronously inside the same user click gesture (no download, no modal).
  if (!beforePrintFired && window.self !== window.top) {
    cleanup();
    openStandalonePrintTab(bodyHtml, accentColor, pageSize);
  }
}

function buildPrintLetterheadHtml(
  title: string,
  entity: EntityBranding,
  pageSize: 'A4' | 'A5' = 'A4',
  opts?: { titleBelow?: boolean }
): string {
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const isA5 = pageSize === 'A5';
  const topGapMm = Math.max(0, Math.min(90, entity.topMarginMm || 0));
  const titleBelow = Boolean(opts?.titleBelow);

  const renderTitleStrip = (label: string) =>
    `<div style="margin-top:${isA5 ? '6px' : '8px'};margin-bottom:${isA5 ? '8px' : '12px'};padding:${isA5 ? '3px 8px' : '4px 10px'};background:#f8fafc;border-top:1px solid #e2e8f0;border-bottom:1.5px solid ${accent};text-align:center;">
      <span style="font-size:${isA5 ? '8.5pt' : '10pt'};font-weight:700;letter-spacing:0.06em;color:${accent};text-transform:uppercase;">${escapeHtml(label)}</span>
    </div>`;

  if (entity.letterheadStyle === 'preprinted') {
    return `
      <div style="padding-top:${Math.max(isA5 ? 10 : 14, topGapMm)}mm;padding-bottom:${isA5 ? '5px' : '8px'};margin-bottom:${isA5 ? '8px' : '12px'};border-bottom:${entity.showDivider ? '1px solid #cbd5e1' : 'none'};text-align:${titleBelow ? 'center' : 'right'};">
        <span style="font-size:${isA5 ? '8.8pt' : '10.5pt'};font-weight:700;letter-spacing:0.06em;color:${accent};text-transform:uppercase;">${escapeHtml(title)}</span>
      </div>`;
  }

  const hasLogo = Boolean(entity.showLogo && entity.logoDataUrl && entity.logoDataUrl.startsWith('data:image/'));
  const rawLogoPx = Math.max(36, Math.min(84, Math.round((entity.logoSizeMm || 18) * 3)));
  const logoPx = isA5 ? Math.min(rawLogoPx, 52) : rawLogoPx;
  const rawTitlePt = Math.max(11, Math.min(20, entity.headerFontSizePt || 14));
  const titlePt = isA5
    ? Math.min(rawTitlePt, entity.name.length > 34 ? 10.8 : 12)
    : entity.name.length > 38
      ? Math.min(rawTitlePt, 14)
      : rawTitlePt;
  const taglinePt = isA5 ? '7.2pt' : '8.5pt';
  const addrPt = isA5 ? '6.9pt' : '8pt';
  const metaPt = isA5 ? '6.6pt' : '7.5pt';
  const isBand = entity.letterheadStyle === 'modern-band';
  const isCentered = entity.letterheadStyle === 'centered';
  const cLine = contactLine(entity);
  const rLine = regLine(entity);
  const logoHtml = hasLogo
    ? `<img src="${escapeHtml(entity.logoDataUrl)}" alt="" style="width:${logoPx}px;height:${logoPx}px;object-fit:contain;flex-shrink:0;border-radius:4px;" />`
    : '';
  const textColor = isBand ? '#ffffff' : '#0f172a';
  const mutedColor = isBand ? 'rgba(255,255,255,0.92)' : '#475569';
  const topBar = !isBand && entity.showTopBar
    ? `<div style="height:${isA5 ? '3px' : '4px'};background:${accent};margin-bottom:${isA5 ? '6px' : '10px'};"></div>`
    : '';

  if (isCentered) {
    return `
      ${topBar}
      <div style="padding-top:${topGapMm}mm;padding-bottom:${isA5 ? '6px' : '8px'};border-bottom:${!titleBelow && entity.showDivider ? `2px solid ${accent}` : 'none'};margin-bottom:${titleBelow ? '2px' : isA5 ? '8px' : '12px'};text-align:center;">
        ${logoHtml ? `<div style="margin-bottom:${isA5 ? '4px' : '6px'};">${logoHtml}</div>` : ''}
        <div style="font-size:${titlePt}pt;font-weight:700;color:${textColor};line-height:1.18;">${escapeHtml(entity.name)}</div>
        ${entity.tagline ? `<div style="font-size:${taglinePt};color:${accent};font-weight:600;margin-top:2px;">${escapeHtml(entity.tagline)}</div>` : ''}
        ${entity.address ? `<div style="font-size:${addrPt};color:${mutedColor};margin-top:2px;">${escapeHtml(entity.address)}</div>` : ''}
        ${cLine ? `<div style="font-size:${metaPt};color:${mutedColor};margin-top:1px;">${escapeHtml(cLine)}</div>` : ''}
        ${rLine ? `<div style="font-size:${metaPt};color:${mutedColor};margin-top:1px;">${escapeHtml(rLine)}</div>` : ''}
        ${!titleBelow ? `<div style="margin-top:5px;font-size:${isA5 ? '8pt' : '9.5pt'};font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:${accent};">${escapeHtml(title)}</div>` : ''}
      </div>
      ${titleBelow ? renderTitleStrip(title) : ''}`;
  }

  const bgStyle = isBand
    ? `background:${accent};padding:${isA5 ? '10px 12px' : '14px 16px'};border-radius:4px;`
    : `padding-top:${topGapMm}mm;padding-bottom:${isA5 ? '6px' : '10px'};border-bottom:${!titleBelow && entity.showDivider ? `2px solid ${accent}` : 'none'};`;

  return `
    ${topBar}
    <div style="${bgStyle}margin-bottom:${titleBelow ? '2px' : isA5 ? '10px' : '14px'};display:flex;align-items:center;justify-content:space-between;gap:${isA5 ? '10px' : '14px'};">
      <div style="display:flex;align-items:center;gap:${isA5 ? '9px' : '12px'};min-width:0;flex:1;">
        ${entity.logoPosition !== 'right' ? logoHtml : ''}
        <div style="min-width:0;flex:1;${titleBelow && !hasLogo ? 'text-align:center;' : ''}">
          <div style="font-size:${titlePt}pt;font-weight:700;color:${textColor};line-height:1.18;">${escapeHtml(entity.name)}</div>
          ${entity.tagline ? `<div style="font-size:${taglinePt};color:${isBand ? mutedColor : accent};font-weight:${isBand ? '400' : '600'};margin-top:2px;">${escapeHtml(entity.tagline)}</div>` : ''}
          ${entity.address ? `<div style="font-size:${addrPt};color:${mutedColor};margin-top:2px;line-height:1.25;">${escapeHtml(entity.address)}</div>` : ''}
          ${cLine ? `<div style="font-size:${metaPt};color:${mutedColor};margin-top:1px;">${escapeHtml(cLine)}</div>` : ''}
          ${rLine ? `<div style="font-size:${metaPt};color:${mutedColor};margin-top:1px;">${escapeHtml(rLine)}</div>` : ''}
        </div>
      </div>
      ${
        !titleBelow || entity.logoPosition === 'right'
          ? `<div style="display:flex;align-items:center;gap:8px;flex-shrink:0;text-align:right;">
              ${!titleBelow ? `<div style="font-size:${isA5 ? '8pt' : '9.5pt'};font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${isBand ? '#ffffff' : accent};max-width:${isA5 ? '110px' : '190px'};line-height:1.25;">${escapeHtml(title)}</div>` : ''}
              ${entity.logoPosition === 'right' ? logoHtml : ''}
            </div>`
          : ''
      }
    </div>
    ${titleBelow ? renderTitleStrip(title) : ''}`;
}

function buildPrintFooterHtml(entity: EntityBranding, leftNote?: string, pageSize: 'A4' | 'A5' = 'A4'): string {
  const isA5 = pageSize === 'A5';
  const bottomMm = Math.max(0, Math.min(40, entity.bottomMarginMm || 0));
  return `
    <div style="margin-top:${isA5 ? '16px' : '28px'};padding-bottom:${bottomMm}mm;border-top:1px solid #cbd5e1;padding-top:${isA5 ? '7px' : '10px'};display:flex;align-items:flex-end;justify-content:space-between;gap:14px;font-size:${isA5 ? '7pt' : '8pt'};color:#475569;">
      <div>
        ${leftNote ? `<div style="font-weight:600;color:#334155;">${escapeHtml(leftNote)}</div>` : ''}
        ${entity.showFooter && entity.footerText ? `<div style="margin-top:2px;color:#64748b;">${escapeHtml(entity.footerText)}</div>` : ''}
      </div>
      <div style="text-align:center;min-width:${isA5 ? '125px' : '160px'};">
        <div style="border-bottom:1px solid #94a3b8;height:${isA5 ? '20px' : '26px'};margin-bottom:3px;"></div>
        <div style="font-weight:600;color:#334155;">${escapeHtml(entity.signatureLabel || 'Authorized Signatory')}</div>
      </div>
    </div>`;
}

function buildLabParamsRowsHtml(order: LabOrder): string {
  const params = order.parameters || [];
  const hasSections = params.some((p) => Boolean(p.section));
  let lastSection = '';
  return params
    .map((p) => {
      let sectionRow = '';
      if (hasSections && p.section && p.section !== lastSection) {
        lastSection = p.section;
        sectionRow = `<tr class="section"><td colspan="4">${escapeHtml(p.section)}</td></tr>`;
      }
      return `${sectionRow}<tr><td>${escapeHtml(p.name)}</td><td class="mono" style="font-weight:600;">${escapeHtml(p.value || '-')}</td><td class="mono">${escapeHtml(p.unit || '-')}</td><td class="mono">${escapeHtml(p.refRange || '-')}</td></tr>`;
    })
    .join('');
}

function buildLabReportPdf(order: LabOrder, patient?: Patient, override?: EntityBranding): jsPDF {
  const entity = override || activeBranding.lab;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const doc = new jsPDF({ format: 'a4' });
  const startY = drawLetterhead(doc, 'Laboratory Report', entity);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(`Patient: ${order.patientName}`, 14, startY + 2);
  doc.setFont('helvetica', 'normal');
  doc.text(`Patient ID: ${patient?.patientCode || order.patientId}`, 14, startY + 8);
  if (patient) {
    doc.text(`Age / Gender: ${patient.age ?? '-'} / ${patient.gender}`, 14, startY + 14);
  }
  doc.text(`Referring Doctor: ${order.doctorName || 'Self / OPD'}`, 14, startY + 20);

  doc.setFont('helvetica', 'bold');
  doc.text(`Order No: ${order.orderNo}`, 196, startY + 2, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Sample Barcode: ${order.sampleBarcode || '-'}`, 196, startY + 8, { align: 'right' });
  const sampleLines = doc.splitTextToSize(`Sample Type: ${order.sampleType || '-'}`, 78);
  doc.text(sampleLines.slice(0, 2), 196, startY + 14, { align: 'right' });
  doc.text(`Report Date: ${order.orderedDate}`, 196, startY + (sampleLines.length > 1 ? 23 : 20), { align: 'right' });

  const headerTop = startY + (sampleLines.length > 1 ? 29 : 26);
  const titleLines = doc.splitTextToSize(`${order.testName}  (${order.category || 'Diagnostics'})`, 132);
  const bannerHeight = Math.max(9, titleLines.length * 4.8 + 4);
  doc.setFillColor(241, 245, 249);
  doc.rect(14, headerTop, 182, bannerHeight, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titleLines.length > 1 ? 9 : 10);
  doc.text(titleLines, 18, headerTop + 5.8);
  doc.setFontSize(9.5);
  doc.text(`Status: ${order.reportStatus}`, 192, headerTop + 5.8, { align: 'right' });

  const params = order.parameters || [];
  const hasSections = params.some((p) => Boolean(p.section));
  const tableBody: Array<Array<string | { content: string; colSpan: number; styles: Record<string, unknown> }>> = [];
  let lastSection = '';
  for (const p of params) {
    if (hasSections && p.section && p.section !== lastSection) {
      lastSection = p.section;
      tableBody.push([
        {
          content: p.section,
          colSpan: 4,
          styles: {
            fillColor: [240, 253, 250],
            textColor: [15, 118, 110],
            fontStyle: 'bold',
            fontSize: 8.5,
          },
        },
      ]);
    }
    tableBody.push([
      p.name,
      p.value || '-',
      p.unit || '-',
      p.refRange || '-',
    ]);
  }

  autoTable(doc, {
    startY: headerTop + bannerHeight + 4,
    head: [['Parameter', 'Result', 'Unit', 'Reference Range']],
    body: tableBody,
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [15, 23, 42] },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || startY + 85) + 10;
  if (order.remarks) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Clinical Remarks:', 14, finalY);
    doc.setFont('helvetica', 'normal');
    doc.text(order.remarks, 14, finalY + 6, { maxWidth: 180 });
  }

  drawFooter(
    doc,
    entity,
    `Technician: ${order.technicianName || 'Lab Desk'}   |   Verified By: ${order.verifiedBy || 'Pending'}`
  );

  return doc;
}

export function downloadLabReportPdf(order: LabOrder, patient?: Patient, override?: EntityBranding) {
  const doc = buildLabReportPdf(order, patient, override);
  doc.save(`LabReport_${order.orderNo}.pdf`);
}

export function printLabReportPdf(order: LabOrder, patient?: Patient, override?: EntityBranding) {
  const entity = override || activeBranding.lab;
  const body = `
    ${buildPrintLetterheadHtml('Laboratory Report', entity)}
    <div class="meta-grid">
      <div>
        <div><strong>Patient:</strong> ${escapeHtml(order.patientName)}</div>
        <div><strong>Patient ID:</strong> ${escapeHtml(patient?.patientCode || order.patientId)}</div>
        ${patient ? `<div><strong>Age / Gender:</strong> ${escapeHtml(patient.age ?? '-')} / ${escapeHtml(patient.gender)}</div>` : ''}
        <div><strong>Referring Doctor:</strong> ${escapeHtml(order.doctorName || 'Self / OPD')}</div>
      </div>
      <div class="meta-right">
        <div><strong>Order No:</strong> ${escapeHtml(order.orderNo)}</div>
        <div><strong>Sample Barcode:</strong> ${escapeHtml(order.sampleBarcode || '-')}</div>
        <div><strong>Sample Type:</strong> ${escapeHtml(order.sampleType || '-')}</div>
        <div><strong>Report Date:</strong> ${escapeHtml(order.orderedDate)}</div>
      </div>
    </div>
    <div class="banner">
      <span>${escapeHtml(order.testName)} (${escapeHtml(order.category || 'Diagnostics')})</span>
      <span style="white-space:nowrap;">Status: ${escapeHtml(order.reportStatus)}</span>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:40%;">Parameter</th>
          <th style="width:20%;">Result</th>
          <th style="width:15%;">Unit</th>
          <th style="width:25%;">Reference Range</th>
        </tr>
      </thead>
      <tbody>${buildLabParamsRowsHtml(order)}</tbody>
    </table>
    ${order.remarks ? `<div class="remarks"><strong>Clinical Remarks:</strong> ${escapeHtml(order.remarks)}</div>` : ''}
    ${buildPrintFooterHtml(entity, `Technician: ${order.technicianName || 'Lab Desk'}  |  Verified By: ${order.verifiedBy || 'Pending'}`)}
  `;
  printHtmlSection(body, entity.accentColor, () => downloadLabReportPdf(order, patient, override));
}

export function downloadInvoicePdf(
  inv: Invoice,
  override?: EntityBranding,
  pageSize: 'a5' | 'a4' = 'a5'
) {
  const entity = override || activeBranding.hospital;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const isA5 = pageSize === 'a5';
  const doc = new jsPDF({ format: pageSize });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = isA5 ? 8 : 14;
  const rightX = pageW - margin;
  const lineStep = isA5 ? 4.8 : 6;
  const startY = drawLetterhead(doc, 'Tax Invoice / Receipt', entity);

  doc.setFontSize(isA5 ? 8 : 9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(`Billed To: ${inv.patientName}`, margin, startY + 2);
  doc.setFont('helvetica', 'normal');
  doc.text(`Patient ID: ${inv.patientId}`, margin, startY + 2 + lineStep);
  doc.text(`Category: ${inv.category}`, margin, startY + 2 + lineStep * 2);

  doc.setFont('helvetica', 'bold');
  doc.text(`Invoice No: ${inv.invoiceNo}`, rightX, startY + 2, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${inv.date}`, rightX, startY + 2 + lineStep, { align: 'right' });
  doc.text(`Status: ${inv.paymentStatus} (${inv.paymentMode || 'Cash'})`, rightX, startY + 2 + lineStep * 2, { align: 'right' });

  autoTable(doc, {
    startY: startY + 6 + lineStep * 2.5,
    margin: { left: margin, right: margin },
    head: [['Description', 'Qty', 'Unit Price (INR)', 'GST %', 'Amount (INR)']],
    body: inv.items.map((item) => [
      item.name,
      String(item.qty),
      item.unitPrice.toFixed(2),
      `${item.gstPercent ?? 0}%`,
      item.amount.toFixed(2),
    ]),
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: isA5 ? 7.5 : 9, cellPadding: isA5 ? 2 : 3 },
    bodyStyles: { fontSize: isA5 ? 7.5 : 9, cellPadding: isA5 ? 1.8 : 2.5 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });

  const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || startY + 60) + (isA5 ? 6 : 10);
  doc.setFontSize(isA5 ? 8 : 9.5);
  const discLabel =
    inv.discountType === 'percent' && inv.discountValue
      ? `Discount (${inv.discountValue}%)`
      : 'Discount';
  doc.text(`Subtotal: INR ${(inv.subtotal ?? inv.totalAmount).toFixed(2)}`, rightX, y, { align: 'right' });
  doc.text(`${discLabel}: INR ${(inv.discount ?? 0).toFixed(2)}`, rightX, y + lineStep, { align: 'right' });
  doc.text(`GST: INR ${(inv.gstAmount ?? 0).toFixed(2)}`, rightX, y + lineStep * 2, { align: 'right' });
  let nextY = y + lineStep * 3;
  if (inv.depositApplied) {
    doc.text(`Deposit Applied: INR ${inv.depositApplied.toFixed(2)}`, rightX, nextY, { align: 'right' });
    nextY += lineStep;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 9.5 : 11);
  doc.text(`Total: INR ${inv.totalAmount.toFixed(2)}`, rightX, nextY + 2, { align: 'right' });
  doc.setFontSize(isA5 ? 8 : 9.5);
  doc.text(`Paid: INR ${inv.paidAmount.toFixed(2)}   |   Balance Due: INR ${inv.balanceDue.toFixed(2)}`, rightX, nextY + (isA5 ? 7 : 9), {
    align: 'right',
  });
  if (inv.splitPayments && inv.splitPayments.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA5 ? 6.8 : 8);
    doc.text(
      `Split: ${inv.splitPayments.map((s) => `${s.mode === 'Credit' ? 'Due' : s.mode}: INR ${s.amount.toFixed(2)}`).join(' | ')}`,
      rightX,
      nextY + (isA5 ? 11.5 : 15),
      { align: 'right' }
    );
  }

  drawFooter(
    doc,
    entity,
    `${entity.gstin ? `GSTIN: ${entity.gstin}  |  ` : ''}Cashier: ${inv.cashierName || 'Billing Desk'}`
  );

  doc.save(`Invoice_${inv.invoiceNo}.pdf`);
}

export function printInvoicePdf(
  inv: Invoice,
  override?: EntityBranding,
  pageSize: 'A5' | 'A4' = 'A5'
) {
  const entity = override || activeBranding.hospital;
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const rowsHtml = (inv.items || [])
    .map(
      (item) => `<tr>
        <td>${escapeHtml(item.name)}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(item.qty)}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(item.unitPrice))}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(`${item.gstPercent ?? 0}%`)}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(item.amount))}</td>
      </tr>`
    )
    .join('');

  const body = `
    ${buildPrintLetterheadHtml('Tax Invoice / Receipt', entity)}
    <div class="meta-grid">
      <div>
        <div><strong>Billed To:</strong> ${escapeHtml(inv.patientName)}</div>
        <div><strong>Patient ID:</strong> <span class="mono">${escapeHtml(inv.patientId)}</span></div>
        <div><strong>Category:</strong> ${escapeHtml(inv.category)}</div>
      </div>
      <div class="meta-right">
        <div><strong>Invoice No:</strong> <span class="mono">${escapeHtml(inv.invoiceNo)}</span></div>
        <div><strong>Date:</strong> <span class="mono">${escapeHtml(inv.date)}</span></div>
        <div><strong>Status:</strong> ${escapeHtml(inv.paymentStatus)} (${escapeHtml(inv.paymentMode || 'Cash')})</div>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:44%;">Description</th>
          <th style="width:10%;text-align:right;">Qty</th>
          <th style="width:18%;text-align:right;">Unit Price</th>
          <th style="width:10%;text-align:right;">GST %</th>
          <th style="width:18%;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="margin-top:8px;display:flex;justify-content:flex-end;">
      <table style="width:${pageSize === 'A5' ? '230px' : '290px'};margin-bottom:0;">
        <tbody>
          <tr><td>Subtotal</td><td class="mono" style="text-align:right;">${escapeHtml(inr(inv.subtotal ?? inv.totalAmount))}</td></tr>
          <tr><td>${escapeHtml(inv.discountType === 'percent' && inv.discountValue ? `Discount (${inv.discountValue}%)` : 'Discount')}</td><td class="mono" style="text-align:right;">${escapeHtml(inr(inv.discount ?? 0))}</td></tr>
          <tr><td>GST</td><td class="mono" style="text-align:right;">${escapeHtml(inr(inv.gstAmount ?? 0))}</td></tr>
          ${inv.depositApplied ? `<tr><td>Deposit Applied</td><td class="mono" style="text-align:right;">${escapeHtml(inr(inv.depositApplied))}</td></tr>` : ''}
          <tr><td><strong>Total Amount</strong></td><td class="mono" style="text-align:right;font-weight:700;color:${accent};">${escapeHtml(inr(inv.totalAmount))}</td></tr>
          <tr><td>Paid</td><td class="mono" style="text-align:right;">${escapeHtml(inr(inv.paidAmount))}</td></tr>
          ${inv.splitPayments && inv.splitPayments.length > 0 ? `<tr><td colspan="2" style="font-size:7pt;color:#475569;">${escapeHtml(`Split: ${inv.splitPayments.map((s) => `${s.mode === 'Credit' ? 'Due' : s.mode}: ${inr(s.amount)}`).join(' · ')}`)}</td></tr>` : ''}
          <tr><td style="font-weight:700;">Balance Due</td><td class="mono" style="text-align:right;font-weight:700;">${escapeHtml(inr(inv.balanceDue))}</td></tr>
        </tbody>
      </table>
    </div>
    ${inv.notes ? `<div class="remarks"><strong>Notes:</strong> ${escapeHtml(inv.notes)}</div>` : ''}
    ${buildPrintFooterHtml(entity, `${entity.gstin ? `GSTIN: ${entity.gstin} · ` : ''}Cashier: ${inv.cashierName || 'Billing Desk'}`)}
  `;
  printHtmlSection(body, entity.accentColor, () => downloadInvoicePdf(inv, override, pageSize.toLowerCase() as 'a5' | 'a4'), pageSize);
}

function getPharmacyBillBrandName(itemName: string): string {
  const raw = (itemName || '').trim();
  const sepIdx = raw.indexOf(' · ');
  return sepIdx > 0 ? raw.slice(0, sepIdx).trim() : raw;
}

export function buildPharmacySalePdfDoc(
  sale: PharmacySale,
  override?: EntityBranding,
  pageSize: 'a5' | 'a4' = 'a5'
) {
  const entity = override || activeBranding.pharmacy;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const isA5 = pageSize === 'a5';
  const doc = new jsPDF({ format: pageSize });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = isA5 ? 8 : 14;
  const rightX = pageW - margin;
  const lineStep = isA5 ? 4.8 : 6;
  const startY = drawLetterhead(doc, 'Pharmacy Invoice', entity);

  doc.setFontSize(isA5 ? 8 : 9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Customer / Patient: ${sale.patientName}`, margin, startY + 2);
  doc.text(`Invoice No: ${sale.invoiceNo}`, rightX, startY + 2, { align: 'right' });
  doc.text(`Date: ${sale.saleDate}`, rightX, startY + 2 + lineStep, { align: 'right' });
  doc.text(`Payment: ${sale.paymentMode} · ${sale.paymentStatus}`, rightX, startY + 2 + lineStep * 2, { align: 'right' });

  autoTable(doc, {
    startY: startY + 6 + lineStep * 2.5,
    margin: { left: margin, right: margin },
    head: [['#', 'Medicine', 'Batch', 'Expiry', 'Qty', 'Price', 'GST %', 'Amount']],
    body: sale.items.map((it, idx) => [
      String(idx + 1),
      getPharmacyBillBrandName(it.name),
      it.batchNo || '-',
      it.expiryDate || '-',
      `${it.qty}${it.saleUnit ? ` ${it.saleUnit}` : ''}`,
      it.unitPrice.toFixed(2),
      `${it.gstPercent ?? 12}%`,
      it.amount.toFixed(2),
    ]),
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: isA5 ? 7 : 8.5, cellPadding: isA5 ? 1.8 : 2.5 },
    bodyStyles: { fontSize: isA5 ? 6.8 : 8.5, cellPadding: isA5 ? 1.6 : 2.2 },
    columnStyles: {
      0: { halign: 'center', cellWidth: isA5 ? 7 : 9 },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || startY + 60) + (isA5 ? 6 : 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isA5 ? 8 : 9.5);
  const saleDiscLabel =
    sale.discountType === 'percent' && sale.discountValue
      ? `Discount (${sale.discountValue}%)`
      : 'Discount';
  doc.text(`Subtotal (incl. GST): INR ${(sale.subtotal ?? sale.totalAmount).toFixed(2)}`, rightX, y, { align: 'right' });
  doc.text(`${saleDiscLabel}: INR ${(sale.discount ?? 0).toFixed(2)}`, rightX, y + lineStep, { align: 'right' });
  doc.text(`GST (included): INR ${(sale.gstAmount ?? 0).toFixed(2)}`, rightX, y + lineStep * 2, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 9.5 : 11);
  doc.text(`Net Payable: INR ${sale.totalAmount.toFixed(2)}`, rightX, y + lineStep * 3 + 2, { align: 'right' });
  if (sale.splitPayments && sale.splitPayments.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA5 ? 6.8 : 8);
    doc.text(
      `Split: ${sale.splitPayments.map((s) => `${s.mode === 'Credit' ? 'Due' : s.mode}: INR ${s.amount.toFixed(2)}`).join(' | ')}`,
      rightX,
      y + lineStep * 4 + 2,
      { align: 'right' }
    );
  }

  drawFooter(doc, entity, `Billed By: ${sale.billingStaff || 'Pharmacy Desk'}`);
  return doc;
}

export function createPharmacySalePdfFile(
  sale: PharmacySale,
  override?: EntityBranding,
  pageSize: 'a5' | 'a4' = 'a5'
): File {
  const doc = buildPharmacySalePdfDoc(sale, override, pageSize);
  const blob = doc.output('blob');
  return new File([blob], `PharmacyBill_${sale.invoiceNo}.pdf`, { type: 'application/pdf' });
}

export function downloadPharmacySalePdf(
  sale: PharmacySale,
  override?: EntityBranding,
  pageSize: 'a5' | 'a4' = 'a5'
) {
  const doc = buildPharmacySalePdfDoc(sale, override, pageSize);
  doc.save(`PharmacyBill_${sale.invoiceNo}.pdf`);
}

export function printPharmacySalePdf(
  sale: PharmacySale,
  override?: EntityBranding,
  pageSize: 'A5' | 'A4' = 'A5'
) {
  const entity = override || activeBranding.pharmacy;
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const rowsHtml = (sale.items || [])
    .map(
      (it, idx) => `<tr>
        <td class="mono" style="text-align:center;font-weight:600;">${idx + 1}</td>
        <td>${escapeHtml(getPharmacyBillBrandName(it.name))}</td>
        <td class="mono">${escapeHtml(it.batchNo || '-')}</td>
        <td class="mono">${escapeHtml(it.expiryDate || '-')}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(`${it.qty}${it.saleUnit ? ` ${it.saleUnit}` : ''}`)}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(it.unitPrice))}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(`${it.gstPercent ?? 12}%`)}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(it.amount))}</td>
      </tr>`
    )
    .join('');
  const saleDiscLabel =
    sale.discountType === 'percent' && sale.discountValue
      ? `Discount (${sale.discountValue}%)`
      : 'Discount';
  const paidAmt = sale.paidAmount ?? (sale.paymentStatus === 'Paid' ? sale.totalAmount : 0);
  const dueAmt = Math.max(0, sale.totalAmount - paidAmt);

  const body = `
    ${buildPrintLetterheadHtml('Pharmacy Invoice', entity)}
    <div class="meta-grid">
      <div>
        <div><strong>Customer / Patient:</strong> ${escapeHtml(sale.patientName)}</div>
        ${sale.patientId ? `<div><strong>Patient ID:</strong> <span class="mono">${escapeHtml(sale.patientId)}</span></div>` : ''}
      </div>
      <div class="meta-right">
        <div><strong>Invoice No:</strong> <span class="mono">${escapeHtml(sale.invoiceNo)}</span></div>
        <div><strong>Date:</strong> <span class="mono">${escapeHtml(sale.saleDate)}</span></div>
        <div><strong>Payment:</strong> ${escapeHtml(sale.paymentMode)} · ${escapeHtml(sale.paymentStatus)}</div>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:6%;text-align:center;">#</th>
          <th style="width:28%;">Medicine</th>
          <th style="width:11%;">Batch</th>
          <th style="width:11%;">Expiry</th>
          <th style="width:10%;text-align:right;">Qty</th>
          <th style="width:11%;text-align:right;">Price</th>
          <th style="width:8%;text-align:right;">GST %</th>
          <th style="width:15%;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="margin-top:8px;display:flex;justify-content:flex-end;">
      <table style="width:${pageSize === 'A5' ? '230px' : '290px'};margin-bottom:0;">
        <tbody>
          <tr><td>Subtotal (incl. GST)</td><td class="mono" style="text-align:right;">${escapeHtml(inr(sale.subtotal ?? sale.totalAmount))}</td></tr>
          <tr><td>${escapeHtml(saleDiscLabel)}</td><td class="mono" style="text-align:right;">${escapeHtml(inr(sale.discount ?? 0))}</td></tr>
          <tr><td>GST (included)</td><td class="mono" style="text-align:right;">${escapeHtml(inr(sale.gstAmount ?? 0))}</td></tr>
          <tr><td><strong>Net Payable</strong></td><td class="mono" style="text-align:right;font-weight:700;color:${accent};">${escapeHtml(inr(sale.totalAmount))}</td></tr>
          <tr><td>Paid</td><td class="mono" style="text-align:right;">${escapeHtml(inr(paidAmt))}</td></tr>
          ${sale.splitPayments && sale.splitPayments.length > 0 ? `<tr><td colspan="2" style="font-size:7pt;color:#475569;">${escapeHtml(`Split: ${sale.splitPayments.map((s) => `${s.mode === 'Credit' ? 'Due' : s.mode}: ${inr(s.amount)}`).join(' · ')}`)}</td></tr>` : ''}
          ${dueAmt > 0 ? `<tr><td style="font-weight:700;">Balance Due</td><td class="mono" style="text-align:right;font-weight:700;">${escapeHtml(inr(dueAmt))}</td></tr>` : ''}
        </tbody>
      </table>
    </div>
    ${buildPrintFooterHtml(entity, `${entity.gstin ? `GSTIN: ${entity.gstin} · ` : ''}Billed By: ${sale.billingStaff || 'Pharmacy Desk'}`)}
  `;
  printHtmlSection(body, entity.accentColor, () => downloadPharmacySalePdf(sale, override, pageSize.toLowerCase() as 'a5' | 'a4'), pageSize);
}

interface LedgerActivityRow {
  date: string;
  order: number;
  type: 'Bill' | 'Payment' | 'Service';
  ref: string;
  details: string;
  remarks?: string;
  billAmount: number;
  paidAmount: number;
  serviceAmount: number;
  status?: string;
}

function buildDistributorLedgerActivities(
  purchases: PharmacyPurchase[],
  payments: Expense[] = [],
  services: Expense[] = []
): LedgerActivityRow[] {
  const rows: LedgerActivityRow[] = [];

  for (const p of purchases) {
    const itemsText = (p.items || []).map((i) => `${i.name} (x${i.qty})`).join(', ') || 'Bill entry';
    const paidOnBill = Number(p.paidAmount || 0);
    rows.push({
      date: p.invoiceDate || '',
      order: 1,
      type: 'Bill',
      ref: [p.invoiceNo, p.poNumber].filter(Boolean).join(' · ') || '-',
      details: `${itemsText}${p.paymentStatus ? ` [${p.paymentStatus}]` : ''}`,
      remarks: p.remarks,
      billAmount: Number(p.totalAmount || 0),
      paidAmount: payments.length === 0 ? paidOnBill : 0,
      serviceAmount: 0,
      status: p.paymentStatus,
    });
  }

  for (const e of payments) {
    rows.push({
      date: e.date || '',
      order: 2,
      type: 'Payment',
      ref: [e.voucherNo, e.referenceNo].filter(Boolean).join(' · ') || '-',
      details: [e.paymentMode, e.description].filter(Boolean).join(' · ') || 'Distributor payment',
      remarks: e.notes,
      billAmount: 0,
      paidAmount: Number(e.amount || 0),
      serviceAmount: 0,
    });
  }

  for (const s of services) {
    rows.push({
      date: s.date || '',
      order: 3,
      type: 'Service',
      ref: s.voucherNo || '-',
      details: [s.paymentMode, s.description].filter(Boolean).join(' · ') || 'Service entry',
      remarks: s.notes,
      billAmount: 0,
      paidAmount: 0,
      serviceAmount: Number(s.amount || 0),
    });
  }

  return rows.sort((a, b) => {
    const d = (a.date || '').localeCompare(b.date || '');
    if (d !== 0) return d;
    return a.order - b.order;
  });
}

export function downloadDistributorStatementPdf(
  dist: Distributor,
  purchases: PharmacyPurchase[],
  payments: Expense[] = [],
  services: Expense[] = [],
  override?: EntityBranding
) {
  const entity = override || activeBranding.pharmacy;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const doc = new jsPDF({ format: 'a4' });
  const startY = drawLetterhead(doc, 'Supplier Ledger (Date-wise)', entity);

  const activities = buildDistributorLedgerActivities(purchases, payments, services);
  const totalBilled = purchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
  const paidOnBills = purchases.reduce((s, p) => s + (p.paidAmount || 0), 0);
  const paidViaVouchers = payments.reduce((s, e) => s + (e.amount || 0), 0);
  const totalPaid = Math.max(paidOnBills, paidViaVouchers);
  const totalService = services.reduce((s, e) => s + (e.amount || 0), 0);

  doc.setFontSize(9.5);
  doc.text(`Supplier: ${dist.companyName} (${dist.distributorCode})`, 14, startY + 2);
  doc.text(`GSTIN: ${dist.gstin || '-'}   |   DL No: ${dist.drugLicenseNo || '-'}`, 14, startY + 8);
  doc.text(`Contact: ${dist.contactPerson || '-'} · ${dist.phone}`, 14, startY + 14);
  doc.text(`Total Billed: INR ${totalBilled.toFixed(2)}`, 196, startY + 2, { align: 'right' });
  doc.text(`Paid Till Now: INR ${totalPaid.toFixed(2)}`, 196, startY + 8, { align: 'right' });
  doc.text(`Due: INR ${(dist.currentBalance ?? 0).toFixed(2)}  |  Service: INR ${totalService.toFixed(2)}`, 196, startY + 14, { align: 'right' });

  autoTable(doc, {
    startY: startY + 22,
    head: [['Date', 'Activity', 'Ref / Voucher', 'Details & Remarks', 'Bill (INR)', 'Paid (INR)', 'Service (INR)']],
    body: activities.map((a) => [
      a.date || '-',
      a.type,
      a.ref,
      a.remarks ? `${a.details}\nNote: ${a.remarks}` : a.details,
      a.billAmount > 0 ? a.billAmount.toFixed(2) : '-',
      a.paidAmount > 0 ? a.paidAmount.toFixed(2) : '-',
      a.serviceAmount > 0 ? a.serviceAmount.toFixed(2) : '-',
    ]),
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 7.5 },
  });

  drawFooter(doc, entity);
  doc.save(`SupplierLedger_${dist.distributorCode}.pdf`);
}

export function printDistributorStatementPdf(
  dist: Distributor,
  purchases: PharmacyPurchase[],
  payments: Expense[] = [],
  services: Expense[] = [],
  override?: EntityBranding
) {
  const entity = override || activeBranding.pharmacy;
  const activities = buildDistributorLedgerActivities(purchases, payments, services);
  const totalBilled = purchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
  const paidOnBills = purchases.reduce((s, p) => s + (p.paidAmount || 0), 0);
  const paidViaVouchers = payments.reduce((s, e) => s + (e.amount || 0), 0);
  const totalPaid = Math.max(paidOnBills, paidViaVouchers);
  const totalService = services.reduce((s, e) => s + (e.amount || 0), 0);
  const due = Number(dist.currentBalance ?? 0);
  const fmt = (n: number) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const rowsHtml = activities.length
    ? activities
        .map((a) => {
          const badgeColor =
            a.type === 'Bill'
              ? 'background:#FEF9C3;color:#854D0E;'
              : a.type === 'Payment'
              ? 'background:#DCFCE7;color:#166534;'
              : 'background:#DBEAFE;color:#1E40AF;';
          return `<tr>
            <td class="mono" style="white-space:nowrap;">${escapeHtml(a.date || '-')}</td>
            <td><span style="display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600;${badgeColor}">${escapeHtml(a.type)}</span></td>
            <td class="mono">${escapeHtml(a.ref)}</td>
            <td>${escapeHtml(a.details)}${a.remarks ? `<div style="font-size:10px;color:#0F766E;margin-top:2px;">Note: ${escapeHtml(a.remarks)}</div>` : ''}</td>
            <td class="mono" style="text-align:right;">${a.billAmount > 0 ? fmt(a.billAmount) : '—'}</td>
            <td class="mono" style="text-align:right;color:#059669;">${a.paidAmount > 0 ? fmt(a.paidAmount) : '—'}</td>
            <td class="mono" style="text-align:right;color:#1D4ED8;">${a.serviceAmount > 0 ? fmt(a.serviceAmount) : '—'}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:#64748B;padding:18px;">No ledger activities recorded yet.</td></tr>`;

  const body = `
    <div style="margin-bottom:14px;border-bottom:2px solid ${escapeHtml(entity.accentColor)};padding-bottom:8px;">
      <div style="font-size:18px;font-weight:700;color:#0F172A;">${escapeHtml(entity.name)}</div>
      <div style="font-size:12px;color:#475569;">Supplier Ledger (All Activities · Date-wise) · ${escapeHtml(dist.companyName)} (${escapeHtml(dist.distributorCode)})</div>
      <div style="font-size:11px;color:#64748B;margin-top:4px;">GSTIN: ${escapeHtml(dist.gstin || '-')} &nbsp;|&nbsp; DL: ${escapeHtml(dist.drugLicenseNo || '-')} &nbsp;|&nbsp; Phone: ${escapeHtml(dist.phone || '-')}</div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:16px;margin-bottom:12px;font-size:12px;">
      <div><strong>Total Billed:</strong> ${fmt(totalBilled)}</div>
      <div style="color:#059669;"><strong>Paid Till Date:</strong> ${fmt(totalPaid)}</div>
      <div style="color:${due > 0 ? '#DC2626' : '#059669'};"><strong>Total Due:</strong> ${fmt(due)}</div>
      <div style="color:#1D4ED8;"><strong>Total Service:</strong> ${fmt(totalService)}</div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Activity</th>
          <th>Ref / Voucher</th>
          <th>Details &amp; Remarks</th>
          <th style="text-align:right;">Bill Amt</th>
          <th style="text-align:right;">Paid Amt</th>
          <th style="text-align:right;">Service Amt</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        ${
          activities.length > 0
            ? `<tr style="background:#F8FAFC;font-weight:700;">
                <td colspan="4">TOTAL (${activities.length} activit${activities.length === 1 ? 'y' : 'ies'})</td>
                <td class="mono" style="text-align:right;">${fmt(totalBilled)}</td>
                <td class="mono" style="text-align:right;color:#059669;">${fmt(totalPaid)}</td>
                <td class="mono" style="text-align:right;color:#1D4ED8;">${fmt(totalService)}</td>
              </tr>`
            : ''
        }
      </tbody>
    </table>
  `;
  printHtmlSection(body, entity.accentColor, () => downloadDistributorStatementPdf(dist, purchases, payments, services, override), 'A4');
}

export function printDistributorSummaryPdf(
  rows: { name: string; totalBilled: number; totalPaid: number; totalDue: number; totalService?: number }[],
  totals: { totalBilled: number; totalPaid: number; totalDue: number; totalService?: number; billsCount: number; paymentsCount: number; servicesCount?: number },
  title = 'Distributor Summary',
  override?: EntityBranding
) {
  const entity = override || activeBranding.pharmacy;
  const fmt = (n: number) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const totalServiceSum = totals.totalService ?? rows.reduce((s, r) => s + (r.totalService || 0), 0);
  const rowsHtml = rows.length
    ? rows
        .map(
          (r, i) => `<tr>
            <td class="mono" style="text-align:center;color:#64748B;">${i + 1}</td>
            <td><strong>${escapeHtml(r.name)}</strong></td>
            <td class="mono" style="text-align:right;">${fmt(r.totalBilled)}</td>
            <td class="mono" style="text-align:right;">${fmt(r.totalPaid)}</td>
            <td class="mono" style="text-align:right;color:${r.totalDue > 0 ? '#DC2626' : '#059669'};font-weight:600;">${fmt(r.totalDue)}</td>
            <td class="mono" style="text-align:right;color:#1D4ED8;">${fmt(r.totalService || 0)}</td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="6" style="text-align:center;color:#64748B;padding:18px;">No distributors found.</td></tr>`;
  const body = `
    <div style="margin-bottom:14px;border-bottom:2px solid ${escapeHtml(entity.accentColor)};padding-bottom:8px;">
      <div style="font-size:18px;font-weight:700;color:#0F172A;">${escapeHtml(entity.name)}</div>
      <div style="font-size:13px;font-weight:600;color:#334155;">${escapeHtml(title)}</div>
      <div style="font-size:11px;color:#64748B;margin-top:2px;">${rows.length} distributors · ${totals.billsCount} bills · ${totals.paymentsCount} payments${totals.servicesCount ? ` · ${totals.servicesCount} services` : ''}</div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:36px;text-align:center;background:#F1F5F9;color:#475569;">#</th>
          <th style="background:#FDE047;color:#0F172A;">DISTRIBUTOR NAME</th>
          <th style="text-align:right;background:#FDE047;color:#0F172A;">TOTAL BILLS TILL DATE</th>
          <th style="text-align:right;background:#86EFAC;color:#0F172A;">PAID TILL DATE</th>
          <th style="text-align:right;background:#EF4444;color:#FFFFFF;">TOTAL DUE</th>
          <th style="text-align:right;background:#BFDBFE;color:#1E3A8A;">TOTAL SERVICE</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr style="background:#F8FAFC;font-weight:700;">
          <td></td>
          <td>TOTAL</td>
          <td class="mono" style="text-align:right;">${fmt(totals.totalBilled)}</td>
          <td class="mono" style="text-align:right;color:#059669;">${fmt(totals.totalPaid)}</td>
          <td class="mono" style="text-align:right;color:${totals.totalDue > 0 ? '#DC2626' : '#059669'};">${fmt(totals.totalDue)}</td>
          <td class="mono" style="text-align:right;color:#1D4ED8;">${fmt(totalServiceSum)}</td>
        </tr>
      </tbody>
    </table>
  `;
  printHtmlSection(body, entity.accentColor, () => {
    const doc = new jsPDF({ format: 'a4' });
    const startY = drawLetterhead(doc, title, entity);
    autoTable(doc, {
      startY: startY + 6,
      head: [['#', 'Distributor Name', 'Total Bills', 'Paid Till Date', 'Total Due', 'Total Service']],
      body: rows.map((r, i) => [String(i + 1), r.name, fmt(r.totalBilled), fmt(r.totalPaid), fmt(r.totalDue), fmt(r.totalService || 0)]),
      headStyles: { fillColor: [15, 118, 110], textColor: 255 },
      bodyStyles: { fontSize: 8.5 },
    });
    drawFooter(doc, entity);
    doc.save('Distributor_Summary.pdf');
  }, 'A4');
}

export function downloadPharmacyThermalPdf(sale: PharmacySale, override?: EntityBranding) {
  const entity = override || activeBranding.pharmacy;
  const hasLogo = Boolean(entity.showLogo && entity.logoDataUrl);
  const logoOffset = hasLogo ? 12 : 0;
  const height = Math.max(124, 82 + logoOffset + sale.items.length * 8);
  const doc = new jsPDF({ unit: 'mm', format: [80, height] });
  let y = 5;
  if (hasLogo && tryAddLogo(doc, entity.logoDataUrl, 34, y, 11)) {
    y += 14;
  } else {
    y += 3;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(entity.name, 40, y, { align: 'center', maxWidth: 72 });
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.3);
  if (entity.phone) {
    doc.text(entity.phone, 40, y, { align: 'center' });
    y += 3.5;
  }
  if (entity.gstin) {
    doc.text(`GSTIN: ${entity.gstin}`, 40, y, { align: 'center' });
    y += 3.2;
  }
  if (entity.regNo) {
    doc.text(`${entity.licenseLabel || 'DL'}: ${entity.regNo}`, 40, y, { align: 'center', maxWidth: 72 });
    y += 3.2;
  }
  doc.line(4, y, 76, y);
  y += 4;

  doc.setFontSize(7);
  doc.text(`Inv: ${sale.invoiceNo}`, 4, y);
  doc.text(sale.saleDate, 76, y, { align: 'right' });
  y += 4;
  doc.text(`Customer: ${sale.patientName.slice(0, 28)}`, 4, y);
  y += 4;
  doc.text(`Pay: ${sale.paymentMode} (${sale.paymentStatus})`, 4, y);
  y += 2;
  doc.line(4, y, 76, y);
  y += 4;

  doc.setFont('helvetica', 'bold');
  doc.text('#  Item', 4, y);
  doc.text('Qty', 50, y, { align: 'right' });
  doc.text('Amt', 76, y, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  y += 4;
  sale.items.forEach((it, idx) => {
    const qtyText = it.saleUnit ? `${it.qty} ${it.saleUnit[0]}` : String(it.qty);
    doc.text(`${idx + 1}. ${getPharmacyBillBrandName(it.name).slice(0, 21)}`, 4, y);
    doc.text(qtyText, 50, y, { align: 'right' });
    doc.text(it.amount.toFixed(0), 76, y, { align: 'right' });
    y += 4;
    doc.setFontSize(5.8);
    doc.text(`B:${it.batchNo || '-'} Exp:${it.expiryDate || '-'}${it.saleUnit ? ` · ${it.saleUnit} @${it.unitPrice.toFixed(2)}` : ''}`, 4, y);
    doc.setFontSize(7);
    y += 4;
  });

  doc.line(4, y, 76, y);
  y += 4.5;
  doc.text(`Subtotal (incl. GST): INR ${(sale.subtotal ?? sale.totalAmount).toFixed(2)}`, 76, y, { align: 'right' });
  y += 4;
  if (sale.discount) {
    doc.text(`Discount: -INR ${sale.discount.toFixed(2)}`, 76, y, { align: 'right' });
    y += 4;
  }
  doc.text(`GST (included): INR ${(sale.gstAmount ?? 0).toFixed(2)}`, 76, y, { align: 'right' });
  y += 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`TOTAL: INR ${sale.totalAmount.toFixed(2)}`, 76, y, { align: 'right' });
  if (sale.splitPayments && sale.splitPayments.length > 0) {
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text(sale.splitPayments.map((s) => `${s.mode}: ${s.amount}`).join(' | '), 40, y, { align: 'center' });
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.text(entity.footerText || 'Thank you · Wishing you good health', 40, height - 6, { align: 'center', maxWidth: 72 });
  doc.save(`Thermal_${sale.invoiceNo}.pdf`);
}

export function downloadTokenSlipPdf(
  tokenNo: number,
  appointmentNo: string,
  patientName: string,
  doctorName: string,
  date: string,
  timeSlot: string,
  department = '',
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const hasLogo = Boolean(entity.showLogo && entity.logoDataUrl);
  const offset = hasLogo ? 11 : 0;
  const doc = new jsPDF({ unit: 'mm', format: [80, 74 + offset] });
  let y = 5;
  if (hasLogo && tryAddLogo(doc, entity.logoDataUrl, 34, y, 10)) {
    y += 13;
  } else {
    y += 3;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(entity.name, 40, y, { align: 'center', maxWidth: 70 });
  y += 5.5;
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.text('OPD APPOINTMENT TOKEN', 40, y, { align: 'center' });
  y += 3;
  doc.line(5, y, 75, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text(`#${tokenNo}`, 40, y + 13, { align: 'center' });

  doc.setFontSize(8);
  doc.text(patientName, 40, y + 21, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`${doctorName}${department ? ' · ' + department : ''}`, 40, y + 27, { align: 'center' });
  doc.text(`${date}  |  ${timeSlot}`, 40, y + 32, { align: 'center' });
  doc.text(`Ref: ${appointmentNo}`, 40, y + 37, { align: 'center' });
  doc.line(5, y + 42, 75, y + 42);
  doc.setFontSize(6);
  doc.text('Please wait near the consultation desk', 40, y + 47, { align: 'center' });
  doc.save(`Token_${appointmentNo}.pdf`);
}

export function downloadSampleLabelPdf(order: LabOrder) {
  const doc = new jsPDF({ unit: 'mm', format: [60, 34] });
  doc.setDrawColor(15, 23, 42);
  doc.rect(2, 2, 56, 30);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(order.patientName.slice(0, 24), 4, 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text(`${order.orderNo} · ${order.priority || 'Routine'}`, 4, 11.5);
  doc.text(`${order.testName} (${order.sampleType || 'Sample'})`.slice(0, 42), 4, 15.5);

  const code = order.sampleBarcode || order.orderNo;
  let x = 4;
  doc.setFillColor(15, 23, 42);
  for (let i = 0; i < Math.min(26, code.length * 2 + 6); i++) {
    const ch = code.charCodeAt(i % code.length);
    const w = (ch % 2) === 0 ? 0.9 : 1.5;
    if (i % 2 === 0 || (ch % 3) === 0) {
      doc.rect(x, 18, w, 8, 'F');
    }
    x += w + 0.65;
    if (x > 54) break;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text(code, 30, 30, { align: 'center' });
  doc.save(`Label_${code}.pdf`);
}

function summarizeCombinedLabOrders(orders: LabOrder[]) {
  const uniq = (vals: Array<string | undefined>) =>
    Array.from(new Set(vals.map((v) => (v || '').trim()).filter(Boolean)));
  const orderNos = uniq(orders.map((o) => o.orderNo));
  const barcodes = uniq(orders.map((o) => o.sampleBarcode));
  const sampleTypes = uniq(orders.map((o) => o.sampleType));
  const doctors = uniq(orders.map((o) => o.doctorName));
  const dates = uniq(orders.map((o) => o.orderedDate)).sort();
  const techs = uniq(orders.map((o) => o.technicianName));
  const verifiers = uniq(orders.map((o) => o.verifiedBy));
  const allReleased = orders.every((o) => o.reportStatus === 'Released');
  const allVerified = orders.every((o) => ['Verified', 'Approved', 'Released'].includes(o.reportStatus));
  const anyEntered = orders.some((o) =>
    (o.parameters || []).some((p) => (p.value || '').trim().length > 0)
  );
  const statusLabel = allReleased
    ? 'Released'
    : allVerified
      ? 'Verified'
      : anyEntered
        ? 'Partial / In Progress'
        : orders[0]?.reportStatus || 'Pending';
  const combinedTitle = uniq(orders.map((o) => o.testName)).join(' + ');
  const combinedRemarks = orders
    .map((o) => {
      const rem = (o.remarks || '').trim();
      if (!rem) return '';
      return orders.length > 1 ? o.testName + ': ' + rem : rem;
    })
    .filter(Boolean)
    .join(' | ');
  return {
    orderNos,
    barcodes,
    sampleTypes,
    doctors,
    dates,
    techs,
    verifiers,
    statusLabel,
    combinedTitle,
    combinedRemarks,
    dateDisplay: dates.length > 1 ? dates[0] + ' to ' + dates[dates.length - 1] : dates[0] || '-',
  };
}

function buildCombinedLabReportPdf(
  patient: Patient,
  orders: LabOrder[],
  override?: EntityBranding
): jsPDF | null {
  if (orders.length === 0) return null;
  if (orders.length === 1) {
    return buildLabReportPdf(orders[0], patient, override);
  }
  const entity = override || activeBranding.lab;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const doc = new jsPDF({ format: 'a4' });
  const startY = drawLetterhead(doc, 'Laboratory Report', entity);
  const meta = summarizeCombinedLabOrders(orders);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text('Patient: ' + patient.fullName, 14, startY + 2);
  doc.setFont('helvetica', 'normal');
  doc.text('Patient ID: ' + patient.patientCode + ' · UHID: ' + patient.uhid, 14, startY + 8);
  doc.text('Age / Gender: ' + (patient.age ?? '-') + ' / ' + patient.gender + '   |   Blood: ' + (patient.bloodGroup || '-'), 14, startY + 14);
  doc.text('Referring Doctor: ' + (meta.doctors.join(', ') || 'Self / OPD'), 14, startY + 20);

  doc.setFont('helvetica', 'bold');
  const orderNoLines = doc.splitTextToSize('Order No(s): ' + meta.orderNos.join(', '), 82);
  doc.text(orderNoLines.slice(0, 2), 196, startY + 2, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  let rightY = startY + (orderNoLines.length > 1 ? 11 : 8);
  const barcodeText = meta.barcodes.length > 0 ? meta.barcodes.join(', ') : '-';
  const barcodeLines = doc.splitTextToSize('Sample Barcode: ' + barcodeText, 82);
  doc.text(barcodeLines.slice(0, 1), 196, rightY, { align: 'right' });
  rightY += 6;
  const sampleLines = doc.splitTextToSize('Sample Type: ' + (meta.sampleTypes.join(' / ') || '-'), 82);
  doc.text(sampleLines.slice(0, 1), 196, rightY, { align: 'right' });
  rightY += 6;
  doc.text('Report Date: ' + meta.dateDisplay, 196, rightY, { align: 'right' });

  const headerTop = Math.max(startY + 26, rightY + 6);
  const bannerTitle = orders.length + ' Combined Tests · ' + meta.combinedTitle;
  const titleLines = doc.splitTextToSize(bannerTitle, 134);
  const bannerHeight = Math.max(9, titleLines.slice(0, 3).length * 4.6 + 4);
  doc.setFillColor(241, 245, 249);
  doc.rect(14, headerTop, 182, bannerHeight, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titleLines.length > 1 ? 8.5 : 9.5);
  doc.text(titleLines.slice(0, 3), 18, headerTop + 5.5);
  doc.setFontSize(9);
  doc.text('Status: ' + meta.statusLabel, 192, headerTop + 5.5, { align: 'right' });

  const tableBody: Array<Array<string | { content: string; colSpan: number; styles: Record<string, unknown> }>> = [];
  for (const order of orders) {
    const params = order.parameters || [];
    const hasSubSections = params.some((p) => Boolean(p.section));
    tableBody.push([
      {
        content: order.testName + '  (' + order.orderNo + ' · ' + order.orderedDate + ')',
        colSpan: 4,
        styles: {
          fillColor: [240, 253, 250],
          textColor: [15, 118, 110],
          fontStyle: 'bold',
          fontSize: 8.5,
        },
      },
    ]);
    let lastSection = '';
    for (const p of params) {
      if (hasSubSections && p.section && p.section !== lastSection && p.section !== order.testName) {
        lastSection = p.section;
        tableBody.push([
          {
            content: '  ' + p.section,
            colSpan: 4,
            styles: {
              fillColor: [248, 250, 252],
              textColor: [51, 65, 85],
              fontStyle: 'bold',
              fontSize: 8,
            },
          },
        ]);
      }
      const valDisplay = p.value
        ? p.flag && p.flag !== 'Normal'
          ? p.value + ' (' + p.flag + ')'
          : p.value
        : '-';
      tableBody.push([p.name, valDisplay, p.unit || '-', p.refRange || '-']);
    }
  }

  autoTable(doc, {
    startY: headerTop + bannerHeight + 4,
    head: [['Parameter', 'Result', 'Unit', 'Reference Range']],
    body: tableBody,
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [15, 23, 42] },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || headerTop + 60) + 10;
  if (meta.combinedRemarks) {
    if (finalY > 255) doc.addPage();
    const ry = finalY > 255 ? Math.max(20, (entity.topMarginMm || 0) + 10) : finalY;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Clinical Remarks:', 14, ry);
    doc.setFont('helvetica', 'normal');
    doc.text(meta.combinedRemarks, 14, ry + 6, { maxWidth: 180 });
  }

  drawFooter(
    doc,
    entity,
    'Technician: ' + (meta.techs.join(', ') || 'Lab Desk') + '   |   Verified By: ' + (meta.verifiers.join(', ') || 'Pending')
  );
  return doc;
}

export function downloadCombinedLabReportPdf(
  patient: Patient,
  orders: LabOrder[],
  override?: EntityBranding
) {
  const doc = buildCombinedLabReportPdf(patient, orders, override);
  if (!doc) return;
  const dateTag = orders[0]?.orderedDate ? '_' + orders[0].orderedDate : '';
  doc.save(
    orders.length === 1
      ? 'LabReport_' + orders[0].orderNo + '.pdf'
      : 'LabReport_' + patient.patientCode + dateTag + '.pdf'
  );
}

export function printCombinedLabReportPdf(
  patient: Patient,
  orders: LabOrder[],
  override?: EntityBranding
) {
  if (orders.length === 0) return;
  if (orders.length === 1) {
    printLabReportPdf(orders[0], patient, override);
    return;
  }
  const entity = override || activeBranding.lab;
  const meta = summarizeCombinedLabOrders(orders);

  const combinedRowsHtml = orders
    .map((order) => {
      const headerRow = '<tr class="section"><td colspan="4" style="background:#f0fdfa;color:#0f766e;font-weight:700;padding:6px 8px;">' +
        escapeHtml(order.testName) +
        ' <span style="font-weight:400;color:#475569;">(' +
        escapeHtml(order.orderNo) + ' · ' + escapeHtml(order.orderedDate) +
        ')</span></td></tr>';
      const paramRows = buildLabParamsRowsHtml(order);
      return headerRow + paramRows;
    })
    .join('');

  const body =
    buildPrintLetterheadHtml('Laboratory Report', entity) +
    '<div class="meta-grid">' +
      '<div>' +
        '<div><strong>Patient:</strong> ' + escapeHtml(patient.fullName) + '</div>' +
        '<div><strong>Patient ID:</strong> ' + escapeHtml(patient.patientCode) + ' · <strong>UHID:</strong> ' + escapeHtml(patient.uhid) + '</div>' +
        '<div><strong>Age / Gender:</strong> ' + escapeHtml(patient.age ?? '-') + ' / ' + escapeHtml(patient.gender) + ' · <strong>Blood:</strong> ' + escapeHtml(patient.bloodGroup || '-') + '</div>' +
        '<div><strong>Referring Doctor:</strong> ' + escapeHtml(meta.doctors.join(', ') || 'Self / OPD') + '</div>' +
      '</div>' +
      '<div class="meta-right">' +
        '<div><strong>Order No(s):</strong> ' + escapeHtml(meta.orderNos.join(', ')) + '</div>' +
        '<div><strong>Sample Barcode:</strong> ' + escapeHtml(meta.barcodes.join(', ') || '-') + '</div>' +
        '<div><strong>Sample Type:</strong> ' + escapeHtml(meta.sampleTypes.join(' / ') || '-') + '</div>' +
        '<div><strong>Report Date:</strong> ' + escapeHtml(meta.dateDisplay) + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="banner">' +
      '<span>' + orders.length + ' Combined Tests · ' + escapeHtml(meta.combinedTitle) + '</span>' +
      '<span style="white-space:nowrap;">Status: ' + escapeHtml(meta.statusLabel) + '</span>' +
    '</div>' +
    '<table>' +
      '<thead>' +
        '<tr>' +
          '<th style="width:40%;">Parameter</th>' +
          '<th style="width:20%;">Result</th>' +
          '<th style="width:15%;">Unit</th>' +
          '<th style="width:25%;">Reference Range</th>' +
        '</tr>' +
      '</thead>' +
      '<tbody>' + combinedRowsHtml + '</tbody>' +
    '</table>' +
    (meta.combinedRemarks ? '<div class="remarks"><strong>Clinical Remarks:</strong> ' + escapeHtml(meta.combinedRemarks) + '</div>' : '') +
    buildPrintFooterHtml(entity, 'Technician: ' + (meta.techs.join(', ') || 'Lab Desk') + '  |  Verified By: ' + (meta.verifiers.join(', ') || 'Pending'));
  printHtmlSection(body, entity.accentColor, () => downloadCombinedLabReportPdf(patient, orders, override));
}

export interface ConsolidatedBillLine {
  section: 'OP' | 'Lab' | 'Proc/Bed' | 'IP';
  date: string;
  refNo: string;
  description: string;
  amount: number;
  paid: number;
}

export interface SectionDiscountSummary {
  subtotal: number;
  discount: number;
  label?: string;
  net: number;
}

export interface ConsolidatedBillData {
  patientName: string;
  patientCode?: string;
  uhid?: string;
  phone?: string;
  doctorName?: string;
  scopeLabel: string;
  billDate: string;
  lines: ConsolidatedBillLine[];
  sectionDiscounts?: {
    op?: SectionDiscountSummary;
    lab?: SectionDiscountSummary;
    procBed?: SectionDiscountSummary;
  };
  subtotal?: number;
  discount?: number;
  discountLabel?: string;
  totalAmount: number;
  totalPaid: number;
  amountReceived?: number;
  paymentMode?: string;
  splitPayments?: SplitPayment[];
  balanceDue: number;
}

function inr(amount: number): string {
  const n = Number(amount) || 0;
  return `INR ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function buildConsolidatedBillPdf(
  data: ConsolidatedBillData,
  override?: EntityBranding,
  pageSize: 'a5' | 'a4' = 'a5'
): jsPDF {
  const entity = override || activeBranding.hospital;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const isA5 = pageSize === 'a5';
  const doc = new jsPDF({ format: pageSize });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = isA5 ? 8 : 14;
  const rightX = pageW - margin;
  const labelX = rightX - (isA5 ? 42 : 52);
  const lineStep = isA5 ? 4.8 : 6;
  const startY = drawLetterhead(doc, 'Consolidated Bill', entity);

  doc.setFontSize(isA5 ? 8 : 9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(`Patient: ${data.patientName}`, margin, startY + 2);
  doc.setFont('helvetica', 'normal');
  doc.text(`ID: ${data.patientCode || '-'}  |  UHID: ${data.uhid || '-'}`, margin, startY + 2 + lineStep);
  if (data.phone) doc.text(`Phone: ${data.phone}`, margin, startY + 2 + lineStep * 2);
  if (data.doctorName) doc.text(`Doctor: ${data.doctorName}`, margin, startY + 2 + lineStep * (data.phone ? 3 : 2));

  doc.setFont('helvetica', 'bold');
  doc.text(`Bill Date: ${data.billDate}`, rightX, startY + 2, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(data.scopeLabel, rightX, startY + 2 + lineStep, { align: 'right' });

  const tableBody: Array<Array<string | { content: string; colSpan: number; styles: Record<string, unknown> }>> = [];
  const sectionLabels: Record<'OP' | 'Lab' | 'Proc/Bed' | 'IP', string> = {
    OP: 'Outpatient (OP) Charges',
    Lab: 'Laboratory & Diagnostic Charges',
    'Proc/Bed': 'Procedure & Bed Charges',
    IP: 'Inpatient (IP) & Ward Charges',
  };
  (['OP', 'Lab', 'Proc/Bed', 'IP'] as const).forEach((sec) => {
    const items = data.lines.filter((l) => l.section === sec);
    if (items.length === 0) return;
    tableBody.push([
      {
        content: sectionLabels[sec],
        colSpan: 5,
        styles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: isA5 ? 7.2 : 8.5 },
      },
    ]);
    items.forEach((it) => {
      tableBody.push([
        it.date || '-',
        it.refNo || '-',
        it.description,
        inr(it.amount),
        inr(it.paid),
      ]);
    });
  });

  autoTable(doc, {
    startY: startY + 6 + lineStep * 3.3,
    margin: { left: margin, right: margin },
    head: [['Date', 'Ref No', 'Description', 'Amount', 'Paid']],
    body: tableBody,
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: isA5 ? 7.2 : 8.5, cellPadding: isA5 ? 1.8 : 2.5 },
    bodyStyles: { fontSize: isA5 ? 7 : 8.5, textColor: [15, 23, 42], cellPadding: isA5 ? 1.6 : 2.2 },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || startY + 50) + (isA5 ? 6 : 10);
  let sy = finalY;
  doc.setFontSize(isA5 ? 8 : 9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  const secDiscs = data.sectionDiscounts;
  const hasSecDiscs = Boolean(
    secDiscs &&
      ((secDiscs.op?.discount ?? 0) > 0 ||
        (secDiscs.lab?.discount ?? 0) > 0 ||
        (secDiscs.procBed?.discount ?? 0) > 0)
  );
  if ((data.discount ?? 0) > 0 || hasSecDiscs) {
    doc.text('Subtotal:', labelX, sy, { align: 'right' });
    doc.text(inr(data.subtotal ?? data.totalAmount + (data.discount ?? 0)), rightX, sy, { align: 'right' });
    sy += lineStep;
    if (hasSecDiscs) {
      const rows: Array<{ title: string; d: SectionDiscountSummary | undefined }> = [
        { title: 'OP Discount', d: secDiscs?.op },
        { title: 'Lab Discount', d: secDiscs?.lab },
        { title: 'Proc/Bed Discount', d: secDiscs?.procBed },
      ];
      rows.forEach(({ title, d }) => {
        if (d && d.discount > 0) {
          doc.text(d.label ? `${title} (${d.label}):` : `${title}:`, labelX, sy, { align: 'right' });
          doc.text(`-${inr(d.discount)}`, rightX, sy, { align: 'right' });
          sy += lineStep;
        }
      });
    } else if ((data.discount ?? 0) > 0) {
      doc.text(data.discountLabel ? `Discount (${data.discountLabel}):` : 'Discount:', labelX, sy, { align: 'right' });
      doc.text(`-${inr(data.discount ?? 0)}`, rightX, sy, { align: 'right' });
      sy += lineStep;
    }
  }
  doc.text('Net Payable:', labelX, sy, { align: 'right' });
  doc.text(inr(data.totalAmount), rightX, sy, { align: 'right' });
  sy += lineStep;
  doc.text('Already Paid / Deposits:', labelX, sy, { align: 'right' });
  doc.text(inr(data.totalPaid), rightX, sy, { align: 'right' });
  sy += lineStep;
  if (data.paymentMode) {
    doc.text(`Received Now (${data.paymentMode}):`, labelX, sy, { align: 'right' });
    doc.text(inr(data.amountReceived ?? 0), rightX, sy, { align: 'right' });
    sy += lineStep;
  }
  if (data.splitPayments && data.splitPayments.length > 0) {
    doc.setFontSize(isA5 ? 6.8 : 8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Split: ${data.splitPayments.map((s) => `${s.mode === 'Credit' ? 'Due' : s.mode}: ${inr(s.amount)}`).join(' | ')}`,
      rightX,
      sy,
      { align: 'right' }
    );
    sy += lineStep;
    doc.setFontSize(isA5 ? 8 : 9.5);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 9 : 10.5);
  doc.setTextColor(r, g, b);
  doc.text('Balance Due:', labelX, sy + 1, { align: 'right' });
  doc.text(inr(data.balanceDue), rightX, sy + 1, { align: 'right' });

  drawFooter(doc, entity, 'Consolidated Summary: OP, Laboratory & Procedure/Bed');
  return doc;
}

export function downloadConsolidatedBillPdf(
  data: ConsolidatedBillData,
  override?: EntityBranding,
  pageSize: 'a5' | 'a4' = 'a5'
) {
  const doc = buildConsolidatedBillPdf(data, override, pageSize);
  doc.save(`ConsolidatedBill_${data.patientCode || 'Patient'}_${data.billDate}.pdf`);
}

export function printConsolidatedBillPdf(
  data: ConsolidatedBillData,
  override?: EntityBranding,
  pageSize: 'A5' | 'A4' = 'A5'
) {
  const entity = override || activeBranding.hospital;
  const sectionLabels: Record<'OP' | 'Lab' | 'Proc/Bed' | 'IP', string> = {
    OP: 'Outpatient (OP) Charges',
    Lab: 'Laboratory & Diagnostic Charges',
    'Proc/Bed': 'Procedure & Bed Charges',
    IP: 'Inpatient (IP) & Ward Charges',
  };
  const rowsHtml = (['OP', 'Lab', 'Proc/Bed', 'IP'] as const)
    .map((sec) => {
      const items = data.lines.filter((l) => l.section === sec);
      if (items.length === 0) return '';
      const subTotal = items.reduce((s, x) => s + x.amount, 0);
      const subPaid = items.reduce((s, x) => s + x.paid, 0);
      const itemRows = items
        .map(
          (it) => `<tr>
            <td class="mono">${escapeHtml(it.date || '-')}</td>
            <td class="mono">${escapeHtml(it.refNo || '-')}</td>
            <td>${escapeHtml(it.description)}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(inr(it.amount))}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(inr(it.paid))}</td>
          </tr>`
        )
        .join('');
      return `
        <tr class="section"><td colspan="3">${escapeHtml(sectionLabels[sec])}</td><td class="mono" style="text-align:right;">${escapeHtml(inr(subTotal))}</td><td class="mono" style="text-align:right;">${escapeHtml(inr(subPaid))}</td></tr>
        ${itemRows}
      `;
    })
    .join('');

  const secDiscs = data.sectionDiscounts;
  const hasSecDiscs = Boolean(
    secDiscs &&
      ((secDiscs.op?.discount ?? 0) > 0 ||
        (secDiscs.lab?.discount ?? 0) > 0 ||
        (secDiscs.procBed?.discount ?? 0) > 0)
  );
  const sectionDiscountRowsHtml = hasSecDiscs
    ? [
        { title: 'OP Discount', d: secDiscs?.op },
        { title: 'Lab Discount', d: secDiscs?.lab },
        { title: 'Proc/Bed Discount', d: secDiscs?.procBed },
      ]
        .filter((x) => x.d && x.d.discount > 0)
        .map(
          ({ title, d }) =>
            `<tr><td>${escapeHtml(d!.label ? `${title} (${d!.label})` : title)}</td><td class="mono" style="text-align:right;">-${escapeHtml(inr(d!.discount))}</td></tr>`
        )
        .join('')
    : '';

  const body = `
    ${buildPrintLetterheadHtml('Consolidated Bill (OP / Lab / Proc-Bed)', entity, pageSize, { titleBelow: true })}
    <div class="meta-grid">
      <div>
        <div><strong>Patient:</strong> ${escapeHtml(data.patientName)}</div>
        <div><strong>ID:</strong> ${escapeHtml(data.patientCode || '-')} · <strong>UHID:</strong> ${escapeHtml(data.uhid || '-')}</div>
        ${data.phone ? `<div><strong>Phone:</strong> ${escapeHtml(data.phone)}</div>` : ''}
        ${data.doctorName ? `<div><strong>Doctor:</strong> ${escapeHtml(data.doctorName)}</div>` : ''}
      </div>
      <div class="meta-right">
        <div><strong>Bill Date:</strong> ${escapeHtml(data.billDate)}</div>
        <div>${escapeHtml(data.scopeLabel)}</div>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:14%;">Date</th>
          <th style="width:16%;">Ref No</th>
          <th style="width:42%;">Description</th>
          <th style="width:14%;text-align:right;">Amount</th>
          <th style="width:14%;text-align:right;">Paid</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:#64748b;">No billable items selected.</td></tr>'}</tbody>
    </table>
    <div style="margin-top:8px;display:flex;justify-content:flex-end;">
      <table style="width:${pageSize === 'A5' ? '245px' : '320px'};margin-bottom:0;">
        <tbody>
          ${(data.discount ?? 0) > 0 || hasSecDiscs ? `
            <tr><td>Subtotal</td><td class="mono" style="text-align:right;">${escapeHtml(inr(data.subtotal ?? data.totalAmount + (data.discount ?? 0)))}</td></tr>
            ${hasSecDiscs ? sectionDiscountRowsHtml : `<tr><td>${escapeHtml(data.discountLabel ? `Discount (${data.discountLabel})` : 'Discount')}</td><td class="mono" style="text-align:right;">-${escapeHtml(inr(data.discount ?? 0))}</td></tr>`}
          ` : ''}
          <tr><td><strong>Net Payable</strong></td><td class="mono" style="text-align:right;">${escapeHtml(inr(data.totalAmount))}</td></tr>
          <tr><td>Already Paid / Deposits</td><td class="mono" style="text-align:right;">${escapeHtml(inr(data.totalPaid))}</td></tr>
          ${data.paymentMode ? `<tr><td>Received Now (${escapeHtml(data.paymentMode)})</td><td class="mono" style="text-align:right;">${escapeHtml(inr(data.amountReceived ?? 0))}</td></tr>` : ''}
          ${data.splitPayments && data.splitPayments.length > 0 ? `<tr><td colspan="2" style="font-size:7pt;color:#475569;">${escapeHtml(`Split: ${data.splitPayments.map((s) => `${s.mode === 'Credit' ? 'Due' : s.mode}: ${inr(s.amount)}`).join(' · ')}`)}</td></tr>` : ''}
          <tr><td style="font-weight:700;color:${escapeHtml(entity.accentColor || '#0F766E')};">Balance Due</td><td class="mono" style="text-align:right;font-weight:700;color:${escapeHtml(entity.accentColor || '#0F766E')};">${escapeHtml(inr(data.balanceDue))}</td></tr>
        </tbody>
      </table>
    </div>
    ${buildPrintFooterHtml(entity, 'Consolidated Summary: OP, Laboratory & Procedure/Bed', pageSize)}
  `;
  printHtmlSection(body, entity.accentColor, () => downloadConsolidatedBillPdf(data, override, pageSize.toLowerCase() as 'a5' | 'a4'), pageSize);
}

export function printManualPrescriptionLetterhead(
  appointment: Appointment,
  patient?: Patient,
  doctor?: Doctor,
  override?: EntityBranding
): void {
  const entity = override || activeBranding.hospital;
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const patientName = patient?.fullName || appointment.patientName;
  const patientCode = patient?.patientCode || appointment.patientCode || '-';
  const uhid = patient?.uhid || '-';
  const ageGender = patient
    ? `${patient.age ?? '-'} / ${patient.gender}`
    : '-';
  const phone = patient?.phone || '-';
  const doctorName = doctor?.name || appointment.doctorName;
  const dept = doctor?.department || appointment.department || '';
  const docSub = [doctor?.qualifications, doctor?.specialization].filter(Boolean).join(' · ');
  const docReg = doctor?.regNumber ? `Reg. No: ${doctor.regNumber}` : '';
  const bottomMm = Math.max(0, Math.min(30, entity.bottomMarginMm || 0));

  const body = `
    <div style="min-height:262mm;display:flex;flex-direction:column;justify-content:space-between;">
      <div style="flex:1;display:flex;flex-direction:column;">
        ${buildPrintLetterheadHtml('Prescription', entity, 'A4')}

        <div style="border:1px solid #cbd5e1;border-radius:4px;padding:8px 11px;margin-bottom:8px;background:#f8fafc;display:grid;grid-template-columns:1.25fr 1fr;gap:12px;font-size:8.8pt;line-height:1.45;">
          <div>
            <div><strong>Patient:</strong> ${escapeHtml(patientName)}</div>
            <div><strong>ID:</strong> <span class="mono">${escapeHtml(patientCode)}</span> &nbsp;·&nbsp; <strong>UHID:</strong> <span class="mono">${escapeHtml(uhid)}</span></div>
            <div><strong>Age / Gender:</strong> ${escapeHtml(ageGender)} &nbsp;·&nbsp; <strong>Phone:</strong> <span class="mono">${escapeHtml(phone)}</span></div>
            ${patient?.bloodGroup ? `<div><strong>Blood Group:</strong> ${escapeHtml(patient.bloodGroup)}</div>` : ''}
          </div>
          <div style="text-align:right;">
            <div><strong>Doctor:</strong> ${escapeHtml(doctorName)}${dept ? ` (${escapeHtml(dept)})` : ''}</div>
            ${docSub ? `<div style="font-size:8pt;color:#475569;">${escapeHtml(docSub)}</div>` : ''}
            ${docReg ? `<div style="font-size:7.8pt;color:#64748b;">${escapeHtml(docReg)}</div>` : ''}
            <div style="margin-top:2px;"><strong>Date:</strong> <span class="mono">${escapeHtml(appointment.date)}</span> &nbsp;·&nbsp; <strong>Time:</strong> <span class="mono">${escapeHtml(appointment.timeSlot)}</span></div>
            <div><strong>Ref:</strong> <span class="mono">${escapeHtml(appointment.appointmentNo)}</span> &nbsp;·&nbsp; <strong>Visit:</strong> ${escapeHtml(appointment.visitType || 'OPD')}</div>
          </div>
        </div>

        <div style="border:1px solid #cbd5e1;border-radius:4px;padding:6px 10px;margin-bottom:10px;display:grid;grid-template-columns:repeat(6,1fr);gap:8px;font-size:7.8pt;color:#475569;">
          <div><strong>BP:</strong> <span style="display:inline-block;border-bottom:1px dotted #94a3b8;width:44px;">&nbsp;</span></div>
          <div><strong>Pulse:</strong> <span style="display:inline-block;border-bottom:1px dotted #94a3b8;width:36px;">&nbsp;</span></div>
          <div><strong>Temp:</strong> <span style="display:inline-block;border-bottom:1px dotted #94a3b8;width:36px;">&nbsp;</span></div>
          <div><strong>SpO2:</strong> <span style="display:inline-block;border-bottom:1px dotted #94a3b8;width:34px;">&nbsp;</span></div>
          <div><strong>Wt:</strong> <span style="display:inline-block;border-bottom:1px dotted #94a3b8;width:38px;">&nbsp;</span></div>
          <div><strong>GRBS:</strong> <span style="display:inline-block;border-bottom:1px dotted #94a3b8;width:36px;">&nbsp;</span></div>
        </div>

        <div style="display:grid;grid-template-columns:56mm 1fr;gap:0;flex:1;border-top:1px solid #e2e8f0;min-height:140mm;">
          <div style="border-right:1px solid #cbd5e1;padding:10px 10px 10px 2px;font-size:8pt;color:#475569;">
            <div style="font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;font-size:7.5pt;margin-bottom:38mm;">Chief Complaints / History</div>
            <div style="font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;font-size:7.5pt;margin-bottom:34mm;">Examination / Diagnosis</div>
            <div style="font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;font-size:7.5pt;">Investigations Advised</div>
          </div>
          <div style="padding:10px 4px 10px 14px;display:flex;flex-direction:column;">
            <div style="font-family:Georgia, 'Times New Roman', serif;font-size:24pt;font-weight:700;color:${accent};line-height:1;margin-bottom:8px;">R<sub>x</sub></div>
            <div style="flex:1;"></div>
            <div style="border-top:1px dashed #cbd5e1;padding-top:6px;margin-top:8px;font-size:8pt;color:#475569;">
              <strong>Advice / Diet / Follow-up:</strong>
            </div>
          </div>
        </div>
      </div>

      <div style="margin-top:14px;padding-top:8px;padding-bottom:${bottomMm}mm;border-top:1px solid #cbd5e1;display:flex;align-items:flex-end;justify-content:space-between;gap:16px;font-size:8pt;color:#475569;">
        <div>
          <div style="font-weight:600;color:#334155;">Next Follow-up Date: <span style="display:inline-block;border-bottom:1px solid #94a3b8;width:110px;">&nbsp;</span></div>
          ${entity.showFooter && entity.footerText ? `<div style="margin-top:4px;color:#64748b;">${escapeHtml(entity.footerText)}</div>` : ''}
        </div>
        <div style="text-align:center;min-width:170px;">
          <div style="border-bottom:1px solid #94a3b8;height:24px;margin-bottom:4px;"></div>
          <div style="font-weight:600;color:#0f172a;">${escapeHtml(doctorName)}</div>
          <div style="font-size:7.2pt;color:#64748b;">${escapeHtml(docReg || entity.signatureLabel || 'Doctor Signature')}</div>
        </div>
      </div>
    </div>
  `;
  printHtmlSection(body, entity.accentColor, () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const startY = drawLetterhead(doc, 'Prescription', entity);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text(`Patient: ${patientName}`, 14, startY + 2);
    doc.setFont('helvetica', 'normal');
    doc.text(`ID: ${patientCode}  |  UHID: ${uhid}`, 14, startY + 8);
    doc.text(`Age / Gender: ${ageGender}  |  Phone: ${phone}`, 14, startY + 14);
    doc.text(`Doctor: ${doctorName}${dept ? ` (${dept})` : ''}`, 196, startY + 2, { align: 'right' });
    doc.text(`Date: ${appointment.date}  |  Time: ${appointment.timeSlot}`, 196, startY + 8, { align: 'right' });
    doc.text(`Ref: ${appointment.appointmentNo}  |  Visit: ${appointment.visitType || 'OPD'}`, 196, startY + 14, { align: 'right' });
    doc.setDrawColor(203, 213, 225);
    doc.rect(14, startY + 20, 182, 10);
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('BP: ______   Pulse: _____   Temp: _____   SpO2: _____   Wt: _____   GRBS: _____', 17, startY + 26.5);
    doc.line(70, startY + 34, 70, 260);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('Chief Complaints / History', 14, startY + 40);
    doc.text('Examination / Diagnosis', 14, startY + 95);
    doc.text('Investigations Advised', 14, startY + 150);
    doc.setFontSize(20);
    const [r, g, b] = hexToRgb(entity.accentColor);
    doc.setTextColor(r, g, b);
    doc.text('Rx', 76, startY + 43);
    drawFooter(doc, entity, `Follow-up Date: _______________   |   ${doctorName}`);
    doc.save(`Letterhead_${appointment.appointmentNo}.pdf`);
  }, 'A4');
}

function summarizePharmacySalesList(sales: PharmacySale[]) {
  let completedCount = 0;
  let returnedCount = 0;
  let totalAmount = 0;
  let totalPaid = 0;
  let totalDue = 0;
  let cashTotal = 0;
  let upiTotal = 0;
  let cardBankTotal = 0;

  for (const s of sales) {
    if (s.status === 'Returned') {
      returnedCount += 1;
      continue;
    }
    if (s.status === 'Cancelled') continue;
    completedCount += 1;
    totalAmount += Number(s.totalAmount || 0);
    const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount || 0);
    totalPaid += paid;
    totalDue += Math.max(0, (s.totalAmount || 0) - paid);

    if (s.splitPayments && s.splitPayments.length > 0) {
      for (const sp of s.splitPayments) {
        const amt = Number(sp.amount) || 0;
        if (amt <= 0) continue;
        const m = (sp.mode || '').toLowerCase();
        if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
          upiTotal += amt;
        } else if (m === 'card' || m === 'bank transfer' || m === 'bank') {
          cardBankTotal += amt;
        } else if (m !== 'credit' && m !== 'due') {
          cashTotal += amt;
        }
      }
    } else if (paid > 0) {
      const m = (s.paymentMode || 'Cash').toLowerCase();
      if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
        upiTotal += paid;
      } else if (m === 'card' || m === 'bank transfer' || m === 'bank') {
        cardBankTotal += paid;
      } else if (m !== 'credit') {
        cashTotal += paid;
      }
    }
  }

  return {
    completedCount,
    returnedCount,
    totalAmount: Number(totalAmount.toFixed(2)),
    totalPaid: Number(totalPaid.toFixed(2)),
    totalDue: Number(totalDue.toFixed(2)),
    cashTotal: Number(cashTotal.toFixed(2)),
    upiTotal: Number(upiTotal.toFixed(2)),
    cardBankTotal: Number(cardBankTotal.toFixed(2)),
  };
}

export function downloadPharmacySalesHistoryPdf(
  sales: PharmacySale[],
  periodLabel: string,
  canSeeFinance = true,
  override?: EntityBranding
) {
  const entity = override || activeBranding.pharmacy;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const doc = new jsPDF({ format: 'a4' });
  const startY = drawLetterhead(doc, 'Pharmacy Sales History Report', entity);
  const summary = summarizePharmacySalesList(sales);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Period: ${periodLabel}`, 14, startY + 2);
  doc.text(
    `Bills: ${sales.length} (${summary.completedCount} Completed${summary.returnedCount > 0 ? `, ${summary.returnedCount} Returned` : ''})`,
    196,
    startY + 2,
    { align: 'right' }
  );

  if (canSeeFinance) {
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Total Sales: INR ${summary.totalAmount.toFixed(2)}  |  Cash: INR ${summary.cashTotal.toFixed(2)}  |  PhonePe/UPI: INR ${summary.upiTotal.toFixed(2)}  |  Card/Bank: INR ${summary.cardBankTotal.toFixed(2)}  |  Due: INR ${summary.totalDue.toFixed(2)}`,
      14,
      startY + 9
    );
  }

  autoTable(doc, {
    startY: startY + (canSeeFinance ? 14 : 9),
    head: [['#', 'Invoice', 'Date', 'Patient / Customer', 'Items', 'Mode', 'Status', 'Paid', 'Total']],
    body: sales.map((s, idx) => {
      const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
      const itemsSummary = (s.items || [])
        .map((it) => `${getPharmacyBillBrandName(it.name)} (${it.qty}${it.saleUnit ? ` ${it.saleUnit[0]}` : ''})`)
        .join(', ');
      return [
        String(idx + 1),
        s.invoiceNo,
        s.saleDate,
        s.patientName,
        itemsSummary.slice(0, 48) + (itemsSummary.length > 48 ? '...' : ''),
        s.paymentMode === 'UPI' ? 'PhonePe/UPI' : s.paymentMode,
        s.status === 'Returned' ? 'Returned' : s.paymentStatus,
        canSeeFinance ? paid.toFixed(2) : '-',
        canSeeFinance ? s.totalAmount.toFixed(2) : '-',
      ];
    }),
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.2 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
  });

  drawFooter(doc, entity, `Generated on ${new Date().toLocaleDateString('en-IN')}`);
  const safeSlug = periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'Sales';
  doc.save(`Pharmacy_Sales_${safeSlug}.pdf`);
}

export function printPharmacySalesHistoryPdf(
  sales: PharmacySale[],
  periodLabel: string,
  canSeeFinance = true,
  override?: EntityBranding
) {
  const entity = override || activeBranding.pharmacy;
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const summary = summarizePharmacySalesList(sales);

  const rowsHtml = sales
    .map((s, idx) => {
      const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
      const itemsText = (s.items || [])
        .map((it) => `${getPharmacyBillBrandName(it.name)} × ${it.qty}${it.saleUnit ? ` ${it.saleUnit}` : ''}`)
        .join(', ');
      return `<tr>
        <td class="mono" style="text-align:center;">${idx + 1}</td>
        <td class="mono">${escapeHtml(s.invoiceNo)}</td>
        <td class="mono">${escapeHtml(s.saleDate)}</td>
        <td>${escapeHtml(s.patientName)}${s.billingStaff ? `<div style="font-size:7pt;color:#64748b;">Staff: ${escapeHtml(s.billingStaff)}</div>` : ''}</td>
        <td style="font-size:7.5pt;color:#334155;">${escapeHtml(itemsText || '-')}</td>
        <td>${escapeHtml(s.paymentMode === 'UPI' ? 'PhonePe/UPI' : s.paymentMode)}</td>
        <td>${escapeHtml(s.status === 'Returned' ? 'Returned' : s.paymentStatus)}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(canSeeFinance ? inr(paid) : '-')}</td>
        <td class="mono" style="text-align:right;font-weight:600;">${escapeHtml(canSeeFinance ? inr(s.totalAmount) : '-')}</td>
      </tr>`;
    })
    .join('');

  const summaryHtml = canSeeFinance
    ? `<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:10px;padding:8px;border:1px solid #cbd5e1;border-radius:4px;background:#f8fafc;font-size:7.8pt;">
        <div><div style="color:#64748b;">Total Sales</div><div class="mono" style="font-weight:700;color:${accent};">${escapeHtml(inr(summary.totalAmount))}</div></div>
        <div><div style="color:#64748b;">Cash</div><div class="mono" style="font-weight:700;">${escapeHtml(inr(summary.cashTotal))}</div></div>
        <div><div style="color:#64748b;">PhonePe</div><div class="mono" style="font-weight:700;">${escapeHtml(inr(summary.upiTotal))}</div></div>
        <div><div style="color:#64748b;">DMK Account</div><div class="mono" style="font-weight:700;">${escapeHtml(inr(summary.cardBankTotal))}</div></div>
        <div><div style="color:#64748b;">Pending Due</div><div class="mono" style="font-weight:700;color:#b91c1c;">${escapeHtml(inr(summary.totalDue))}</div></div>
      </div>`
    : '';

  const body = `
    ${buildPrintLetterheadHtml('Pharmacy Sales History Report', entity)}
    <div class="meta-grid">
      <div><strong>Period:</strong> ${escapeHtml(periodLabel)}</div>
      <div class="meta-right">
        <strong>Total Bills:</strong> ${sales.length} (${summary.completedCount} Completed${summary.returnedCount > 0 ? `, ${summary.returnedCount} Returned` : ''})
      </div>
    </div>
    ${summaryHtml}
    <table>
      <thead>
        <tr>
          <th style="width:5%;text-align:center;">#</th>
          <th style="width:12%;">Invoice</th>
          <th style="width:10%;">Date</th>
          <th style="width:17%;">Patient</th>
          <th style="width:24%;">Medicines</th>
          <th style="width:9%;">Mode</th>
          <th style="width:8%;">Status</th>
          <th style="width:7%;text-align:right;">Paid</th>
          <th style="width:8%;text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || '<tr><td colspan="9" style="text-align:center;color:#64748b;padding:14px;">No sales found for selected period.</td></tr>'}</tbody>
    </table>
    ${buildPrintFooterHtml(entity, `Pharmacy Sales Summary · ${periodLabel}`)}
  `;
  printHtmlSection(body, entity.accentColor, () => downloadPharmacySalesHistoryPdf(sales, periodLabel, canSeeFinance, override), 'A4');
}

export interface DailyCloseHeadRow {
  key: string;
  title: string;
  subtitle: string;
  count: number;
  totalSale: number;
  cash: number;
  upi: number;
  cardBank: number;
  due: number;
  refund: number;
  dueReceived: number;
}

export interface DailyCloseTotals {
  count: number;
  totalSale: number;
  cash: number;
  upi: number;
  cardBank: number;
  due: number;
  refund: number;
  dueReceived: number;
}

export interface DailyCloseCounterSection {
  title: string;
  lastClosedLabel?: string;
  rows: DailyCloseHeadRow[];
  totals: DailyCloseTotals;
  totalsLabel: string;
  cashNet: number;
  digitalNet: number;
  netClosing: number;
  noteLine?: string;
}

export interface DailyCloseReportData {
  periodLabel: string;
  scope?: 'all' | 'pharmacy_only' | 'hospital_only';
  list: DailyCloseHeadRow[];
  totals: DailyCloseTotals;
  grossCollected: number;
  netCashInHand: number;
  netDigitalInBank: number;
  netDayClosing: number;
  hospitalCounter: {
    cashNet: number;
    digitalNet: number;
    expTotal: number;
  };
  pharmacyCounter: {
    cashNet: number;
    digitalNet: number;
    expOutTotal: number;
    changeInTotal: number;
    distPaidTotal: number;
  };
  hospitalSection?: DailyCloseCounterSection;
  pharmacySection?: DailyCloseCounterSection;
  kpis?: {
    totalPatients?: number;
    appointmentsCount?: number;
    activeAdmissions?: number;
    stockValue?: number;
    totalPendingDues?: number;
  };
}

const isNonRevenueDailyRow = (key: string) =>
  key === 'expenses' ||
  key === 'hospital_expenses' ||
  key === 'pharmacy_expenses' ||
  key === 'distributor_payments' ||
  key === 'change_in';

const isOutflowDailyRow = (key: string) =>
  key === 'expenses' ||
  key === 'hospital_expenses' ||
  key === 'pharmacy_expenses' ||
  key === 'distributor_payments';

export function downloadDailyCloseReportPdf(
  data: DailyCloseReportData,
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const doc = new jsPDF({ format: 'a4', orientation: 'landscape' });
  const isPharmacyOnly = data.scope === 'pharmacy_only';
  const isHospitalOnly = data.scope === 'hospital_only';
  const docTitle = isPharmacyOnly
    ? 'Pharmacy Counter Close Report'
    : isHospitalOnly
      ? 'Hospital Day Close Report (OP · IP · Lab)'
      : 'Daily Close & Analytics Report';
  const startY = drawLetterhead(doc, docTitle, entity);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Period: ${data.periodLabel}`, 14, startY + 2);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, 283, startY + 2, { align: 'right' });

  const renderSectionPdf = (
    sec: DailyCloseCounterSection,
    yPos: number,
    headFill: [number, number, number]
  ): number => {
    let curY = yPos;
    if (curY > 160) {
      doc.addPage();
      curY = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(headFill[0], headFill[1], headFill[2]);
    doc.text(sec.title, 14, curY);
    if (sec.lastClosedLabel) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      doc.text(sec.lastClosedLabel, 283, curY, { align: 'right' });
    }
    curY += 4.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Cash Net: INR ${sec.cashNet.toFixed(2)}   |   PhonePe / DMK Net: INR ${sec.digitalNet.toFixed(2)}   |   Net Closing: INR ${sec.netClosing.toFixed(2)}`,
      14,
      curY
    );
    if (sec.noteLine) {
      curY += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(sec.noteLine, 14, curY);
    }

    autoTable(doc, {
      startY: curY + 3.5,
      head: [['Department / Head', 'Count', 'Total Sale / Amt', 'Cash', 'PhonePe', 'DMK Account', 'Due', 'Refund / Return', 'Due Received']],
      body: sec.rows.map((h) => {
        const nonRev = isNonRevenueDailyRow(h.key);
        return [
          `${h.title}\n${h.subtitle}`,
          String(h.count),
          h.totalSale.toFixed(2),
          h.cash.toFixed(2),
          h.upi.toFixed(2),
          h.cardBank.toFixed(2),
          nonRev ? '—' : h.due.toFixed(2),
          nonRev ? '—' : h.refund.toFixed(2),
          nonRev ? '—' : h.dueReceived.toFixed(2),
        ];
      }),
      foot: [[
        sec.totalsLabel,
        String(sec.totals.count),
        sec.totals.totalSale.toFixed(2),
        sec.totals.cash.toFixed(2),
        sec.totals.upi.toFixed(2),
        sec.totals.cardBank.toFixed(2),
        sec.totals.due.toFixed(2),
        sec.totals.refund.toFixed(2),
        sec.totals.dueReceived.toFixed(2),
      ]],
      headStyles: { fillColor: headFill, textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7.8 },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8 },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right' },
      },
    });
    return ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || curY + 45) + 9;
  };

  let afterTablesY = startY + 10;

  if (data.hospitalSection || data.pharmacySection) {
    if (!isPharmacyOnly && data.hospitalSection) {
      afterTablesY = renderSectionPdf(data.hospitalSection, afterTablesY, [r, g, b]);
    }
    if (!isHospitalOnly && data.pharmacySection) {
      afterTablesY = renderSectionPdf(data.pharmacySection, afterTablesY, [4, 120, 87]);
    }
    if (!isPharmacyOnly) {
      if (afterTablesY > 185) {
        doc.addPage();
        afterTablesY = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(r, g, b);
      const summaryLabel = isHospitalOnly ? 'Hospital Day Closing' : 'Combined Day Closing';
      doc.text(
        `${summaryLabel} — Net Cash In Hand: INR ${data.netCashInHand.toFixed(2)}   |   Net PhonePe / DMK: INR ${data.netDigitalInBank.toFixed(2)}   |   ${summaryLabel}: INR ${data.netDayClosing.toFixed(2)}`,
        14,
        afterTablesY
      );
      doc.setFont('helvetica', 'normal');
      afterTablesY += 6;
    }
  } else {
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Hospital Counter Cash Net: INR ${data.hospitalCounter.cashNet.toFixed(2)} (Online/UPI: INR ${data.hospitalCounter.digitalNet.toFixed(2)}, Hosp Exp: INR ${data.hospitalCounter.expTotal.toFixed(2)})`,
      14,
      startY + 9
    );
    doc.text(
      `Pharmacy Counter Cash Net: INR ${data.pharmacyCounter.cashNet.toFixed(2)} (Online/UPI: INR ${data.pharmacyCounter.digitalNet.toFixed(2)}, Exp Out: INR ${data.pharmacyCounter.expOutTotal.toFixed(2)}, Dist: INR ${data.pharmacyCounter.distPaidTotal.toFixed(2)})`,
      14,
      startY + 14
    );
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(r, g, b);
    doc.text(
      `Net Cash In Hand: INR ${data.netCashInHand.toFixed(2)}   |   Net PhonePe / DMK: INR ${data.netDigitalInBank.toFixed(2)}   |   Net Day Closing: INR ${data.netDayClosing.toFixed(2)}`,
      14,
      startY + 20
    );
    doc.setFont('helvetica', 'normal');

    autoTable(doc, {
      startY: startY + 25,
      head: [['Department / Head', 'Count', 'Total Sale / Amt', 'Cash', 'PhonePe', 'DMK Account', 'Due', 'Refund / Return', 'Due Received']],
      body: data.list.map((h) => {
        const nonRev = isNonRevenueDailyRow(h.key);
        return [
          `${h.title}\n${h.subtitle}`,
          String(h.count),
          h.totalSale.toFixed(2),
          h.cash.toFixed(2),
          h.upi.toFixed(2),
          h.cardBank.toFixed(2),
          nonRev ? '—' : h.due.toFixed(2),
          nonRev ? '—' : h.refund.toFixed(2),
          nonRev ? '—' : h.dueReceived.toFixed(2),
        ];
      }),
      foot: [[
        'Total Revenue Heads (Excl. Expenses)',
        String(data.totals.count),
        data.totals.totalSale.toFixed(2),
        data.totals.cash.toFixed(2),
        data.totals.upi.toFixed(2),
        data.totals.cardBank.toFixed(2),
        data.totals.due.toFixed(2),
        data.totals.refund.toFixed(2),
        data.totals.dueReceived.toFixed(2),
      ]],
      headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7.8 },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8 },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right' },
      },
    });
    afterTablesY = ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || startY + 90) + 8;
  }

  if (data.kpis) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    const kpiParts: string[] = [];
    if (!isPharmacyOnly && typeof data.kpis.totalPatients === 'number') kpiParts.push(`Patients: ${data.kpis.totalPatients}`);
    if (!isPharmacyOnly && typeof data.kpis.appointmentsCount === 'number') kpiParts.push(`Appointments: ${data.kpis.appointmentsCount}`);
    if (!isPharmacyOnly && typeof data.kpis.activeAdmissions === 'number') kpiParts.push(`Active IPD: ${data.kpis.activeAdmissions}`);
    if (typeof data.kpis.stockValue === 'number') kpiParts.push(`Pharmacy Stock Value: INR ${data.kpis.stockValue.toFixed(2)}`);
    if (typeof data.kpis.totalPendingDues === 'number') kpiParts.push(`All-Time Invoice Dues: INR ${data.kpis.totalPendingDues.toFixed(2)}`);
    if (kpiParts.length > 0) {
      doc.text(kpiParts.join('   |   '), 14, afterTablesY);
    }
  }

  drawFooter(doc, entity, `${docTitle} · ${data.periodLabel}`);
  const safeSlug = data.periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'DailyClose';
  doc.save(`${isPharmacyOnly ? 'Pharmacy_Close' : 'Daily_Close'}_${safeSlug}.pdf`);
}

export function printDailyCloseReportPdf(
  data: DailyCloseReportData,
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const isPharmacyOnly = data.scope === 'pharmacy_only';
  const isHospitalOnly = data.scope === 'hospital_only';
  const docTitle = isPharmacyOnly
    ? 'Pharmacy Counter Close Report'
    : isHospitalOnly
      ? 'Hospital Day Close Report (OP · IP · Lab)'
      : 'Daily Close & Analytics Report';

  const buildRowsHtml = (rows: DailyCloseHeadRow[], rowAccent: string) =>
    rows
      .map((h) => {
        const isOutflow = isOutflowDailyRow(h.key);
        const isChangeIn = h.key === 'change_in';
        const nonRev = isNonRevenueDailyRow(h.key);
        const titleColor = isOutflow ? '#b91c1c' : isChangeIn ? '#047857' : '#0f172a';
        const amtStyle = isOutflow
          ? 'color:#b91c1c;font-weight:700;'
          : isChangeIn
            ? 'color:#047857;font-weight:700;'
            : 'font-weight:600;';
        return `<tr>
          <td>
            <div style="font-weight:600;color:${titleColor};">${escapeHtml(h.title)}</div>
            <div style="font-size:6.8pt;color:#64748b;">${escapeHtml(h.subtitle)}</div>
          </td>
          <td class="mono" style="text-align:right;">${h.count}</td>
          <td class="mono" style="text-align:right;${amtStyle}">${escapeHtml(inr(h.totalSale))}</td>
          <td class="mono" style="text-align:right;">${escapeHtml(inr(h.cash))}</td>
          <td class="mono" style="text-align:right;">${escapeHtml(inr(h.upi))}</td>
          <td class="mono" style="text-align:right;">${escapeHtml(inr(h.cardBank))}</td>
          <td class="mono" style="text-align:right;${!nonRev && h.due > 0 ? 'color:#b45309;' : 'color:#94a3b8;'}">${nonRev ? '—' : escapeHtml(inr(h.due))}</td>
          <td class="mono" style="text-align:right;${!nonRev && h.refund > 0 ? 'color:#b91c1c;' : 'color:#94a3b8;'}">${nonRev ? '—' : escapeHtml(inr(h.refund))}</td>
          <td class="mono" style="text-align:right;${!nonRev && h.dueReceived > 0 ? `color:${rowAccent};font-weight:600;` : 'color:#94a3b8;'}">${nonRev ? '—' : escapeHtml(inr(h.dueReceived))}</td>
        </tr>`;
      })
      .join('');

  const buildSectionHtml = (
    sec: DailyCloseCounterSection,
    secAccent: string,
    secBg: string,
    secBorder: string
  ) => `
    <div style="border:1px solid ${secBorder};border-radius:6px;padding:9px 10px;margin-bottom:12px;background:#ffffff;page-break-inside:avoid;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding-bottom:6px;border-bottom:1px solid ${secBorder};margin-bottom:8px;">
        <div>
          <div style="font-size:9.5pt;font-weight:700;color:${secAccent};">${escapeHtml(sec.title)}</div>
          ${sec.noteLine ? `<div style="font-size:6.8pt;color:#64748b;margin-top:1px;">${escapeHtml(sec.noteLine)}</div>` : ''}
        </div>
        ${sec.lastClosedLabel ? `<div style="font-size:7pt;color:#475569;text-align:right;">${escapeHtml(sec.lastClosedLabel)}</div>` : ''}
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px;">
        <div style="border:1px solid #cbd5e1;border-radius:4px;padding:6px 8px;background:#f8fafc;">
          <div style="font-size:6.8pt;color:#64748b;">Cash In Counter (Net)</div>
          <div class="mono" style="font-size:10.5pt;font-weight:700;color:${sec.cashNet < 0 ? '#b91c1c' : '#0f172a'};">${escapeHtml(inr(sec.cashNet))}</div>
        </div>
        <div style="border:1px solid #cbd5e1;border-radius:4px;padding:6px 8px;background:#f8fafc;">
          <div style="font-size:6.8pt;color:#64748b;">PhonePe / DMK (Net)</div>
          <div class="mono" style="font-size:10.5pt;font-weight:700;color:${sec.digitalNet < 0 ? '#b91c1c' : '#0f172a'};">${escapeHtml(inr(sec.digitalNet))}</div>
        </div>
        <div style="border:1.5px solid ${secAccent};border-radius:4px;padding:6px 8px;background:${secBg};">
          <div style="font-size:6.8pt;color:${secAccent};font-weight:700;">Counter Net Closing</div>
          <div class="mono" style="font-size:10.5pt;font-weight:700;color:${sec.netClosing < 0 ? '#b91c1c' : secAccent};">${escapeHtml(inr(sec.netClosing))}</div>
        </div>
      </div>
      <table style="margin-bottom:0;">
        <thead>
          <tr>
            <th style="width:24%;">Department / Head</th>
            <th style="width:6%;text-align:right;">Count</th>
            <th style="width:12%;text-align:right;">Total Sale / Amt</th>
            <th style="width:10%;text-align:right;">Cash</th>
            <th style="width:10%;text-align:right;">PhonePe</th>
            <th style="width:10%;text-align:right;">DMK Account</th>
            <th style="width:9%;text-align:right;">Due</th>
            <th style="width:9%;text-align:right;">Refund</th>
            <th style="width:10%;text-align:right;">Due Rec.</th>
          </tr>
        </thead>
        <tbody>${buildRowsHtml(sec.rows, secAccent)}</tbody>
        <tfoot>
          <tr style="background:#f1f5f9;font-weight:700;">
            <td>${escapeHtml(sec.totalsLabel)}</td>
            <td class="mono" style="text-align:right;">${sec.totals.count}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(inr(sec.totals.totalSale))}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(inr(sec.totals.cash))}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(inr(sec.totals.upi))}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(inr(sec.totals.cardBank))}</td>
            <td class="mono" style="text-align:right;color:#b45309;">${escapeHtml(inr(sec.totals.due))}</td>
            <td class="mono" style="text-align:right;color:#b91c1c;">${escapeHtml(inr(sec.totals.refund))}</td>
            <td class="mono" style="text-align:right;color:${secAccent};">${escapeHtml(inr(sec.totals.dueReceived))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  const kpiStripHtml = data.kpis
    ? isPharmacyOnly
      ? `<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-top:10px;padding:7px 9px;border:1px solid #e2e8f0;border-radius:4px;background:#f8fafc;font-size:7.4pt;">
          <div><div style="color:#64748b;">Pharmacy Stock Value</div><div class="mono" style="font-weight:700;">${escapeHtml(inr(data.kpis.stockValue ?? 0))}</div></div>
          <div><div style="color:#64748b;">All-Time Invoice Dues</div><div class="mono" style="font-weight:700;color:#b45309;">${escapeHtml(inr(data.kpis.totalPendingDues ?? 0))}</div></div>
        </div>`
      : `<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:10px;padding:7px 9px;border:1px solid #e2e8f0;border-radius:4px;background:#f8fafc;font-size:7.4pt;">
          <div><div style="color:#64748b;">Registered Patients</div><div class="mono" style="font-weight:700;">${data.kpis.totalPatients ?? 0}</div></div>
          <div><div style="color:#64748b;">Appointments</div><div class="mono" style="font-weight:700;">${data.kpis.appointmentsCount ?? 0}</div></div>
          <div><div style="color:#64748b;">Active IPD</div><div class="mono" style="font-weight:700;">${data.kpis.activeAdmissions ?? 0}</div></div>
          <div><div style="color:#64748b;">Pharmacy Stock Value</div><div class="mono" style="font-weight:700;">${escapeHtml(inr(data.kpis.stockValue ?? 0))}</div></div>
          <div><div style="color:#64748b;">All-Time Invoice Dues</div><div class="mono" style="font-weight:700;color:#b45309;">${escapeHtml(inr(data.kpis.totalPendingDues ?? 0))}</div></div>
        </div>`
    : '';

  const sectionsContentHtml =
    data.hospitalSection || data.pharmacySection
      ? `
        ${!isPharmacyOnly && data.hospitalSection ? buildSectionHtml(data.hospitalSection, '#0f766e', '#f0fdfa', '#99f6e4') : ''}
        ${!isHospitalOnly && data.pharmacySection ? buildSectionHtml(data.pharmacySection, '#047857', '#ecfdf5', '#a7f3d0') : ''}
        ${
          !isPharmacyOnly
            ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px;page-break-inside:avoid;">
                <div style="border:1px solid #cbd5e1;border-radius:5px;padding:7px 9px;background:#f8fafc;">
                  <div style="font-size:7pt;color:#64748b;">${isHospitalOnly ? 'Hospital Cash In Hand' : 'Combined Cash In Hand'}</div>
                  <div class="mono" style="font-size:10.5pt;font-weight:700;color:${data.netCashInHand < 0 ? '#b91c1c' : '#0f172a'};">${escapeHtml(inr(data.netCashInHand))}</div>
                </div>
                <div style="border:1px solid #cbd5e1;border-radius:5px;padding:7px 9px;background:#f8fafc;">
                  <div style="font-size:7pt;color:#64748b;">${isHospitalOnly ? 'Hospital PhonePe / DMK' : 'Combined PhonePe / DMK'}</div>
                  <div class="mono" style="font-size:10.5pt;font-weight:700;color:${data.netDigitalInBank < 0 ? '#b91c1c' : '#0f172a'};">${escapeHtml(inr(data.netDigitalInBank))}</div>
                </div>
                <div style="border:1.5px solid ${accent};border-radius:5px;padding:7px 9px;background:#f0fdfa;">
                  <div style="font-size:7pt;color:${accent};font-weight:700;">${isHospitalOnly ? 'Hospital Net Day Closing' : 'Combined Net Day Closing'}</div>
                  <div class="mono" style="font-size:10.5pt;font-weight:700;color:${data.netDayClosing < 0 ? '#b91c1c' : accent};">${escapeHtml(inr(data.netDayClosing))}</div>
                </div>
              </div>`
            : ''
        }
      `
      : `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
          <div style="border:1px solid #99f6e4;background:#f0fdfa;border-radius:5px;padding:8px 10px;">
            <div style="font-size:7.5pt;font-weight:700;color:#0f766e;">Hospital Counter (OP + Lab + Proc/Bed − Hospital Exp)</div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:4px;">
              <span style="font-size:7.2pt;color:#475569;">Hosp Exp: ${escapeHtml(inr(data.hospitalCounter.expTotal))} · Online/UPI: ${escapeHtml(inr(data.hospitalCounter.digitalNet))}</span>
              <span class="mono" style="font-size:10pt;font-weight:700;color:${data.hospitalCounter.cashNet < 0 ? '#b91c1c' : '#0f766e'};">Cash: ${escapeHtml(inr(data.hospitalCounter.cashNet))}</span>
            </div>
          </div>
          <div style="border:1px solid #a7f3d0;background:#ecfdf5;border-radius:5px;padding:8px 10px;">
            <div style="font-size:7.5pt;font-weight:700;color:#047857;">Pharmacy Counter (Sales + Change In − Exp Out − Dist)</div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:4px;">
              <span style="font-size:7.2pt;color:#475569;">Exp Out: ${escapeHtml(inr(data.pharmacyCounter.expOutTotal))} · Dist: ${escapeHtml(inr(data.pharmacyCounter.distPaidTotal))} · UPI: ${escapeHtml(inr(data.pharmacyCounter.digitalNet))}</span>
              <span class="mono" style="font-size:10pt;font-weight:700;color:${data.pharmacyCounter.cashNet < 0 ? '#b91c1c' : '#047857'};">Cash: ${escapeHtml(inr(data.pharmacyCounter.cashNet))}</span>
            </div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:22%;">Department / Head</th>
              <th style="width:6%;text-align:right;">Count</th>
              <th style="width:12%;text-align:right;">Total Sale / Amt</th>
              <th style="width:10%;text-align:right;">Cash</th>
              <th style="width:10%;text-align:right;">PhonePe</th>
              <th style="width:10%;text-align:right;">DMK Account</th>
              <th style="width:10%;text-align:right;">Due</th>
              <th style="width:10%;text-align:right;">Refund</th>
              <th style="width:10%;text-align:right;">Due Rec.</th>
            </tr>
          </thead>
          <tbody>${buildRowsHtml(data.list, accent)}</tbody>
          <tfoot>
            <tr style="background:#f1f5f9;font-weight:700;">
              <td>Total Revenue Heads</td>
              <td class="mono" style="text-align:right;">${data.totals.count}</td>
              <td class="mono" style="text-align:right;">${escapeHtml(inr(data.totals.totalSale))}</td>
              <td class="mono" style="text-align:right;">${escapeHtml(inr(data.totals.cash))}</td>
              <td class="mono" style="text-align:right;">${escapeHtml(inr(data.totals.upi))}</td>
              <td class="mono" style="text-align:right;">${escapeHtml(inr(data.totals.cardBank))}</td>
              <td class="mono" style="text-align:right;color:#b45309;">${escapeHtml(inr(data.totals.due))}</td>
              <td class="mono" style="text-align:right;color:#b91c1c;">${escapeHtml(inr(data.totals.refund))}</td>
              <td class="mono" style="text-align:right;color:${accent};">${escapeHtml(inr(data.totals.dueReceived))}</td>
            </tr>
          </tfoot>
        </table>
      `;

  const body = `
    ${buildPrintLetterheadHtml(docTitle, entity)}
    <div class="meta-grid">
      <div><strong>Selected Period:</strong> ${escapeHtml(data.periodLabel)}</div>
      <div class="meta-right"><strong>Printed:</strong> ${escapeHtml(new Date().toLocaleString('en-IN'))}</div>
    </div>
    ${sectionsContentHtml}
    ${kpiStripHtml}
    ${buildPrintFooterHtml(entity, `${docTitle} · ${data.periodLabel}`)}
  `;
  printHtmlSection(body, entity.accentColor, () => downloadDailyCloseReportPdf(data, override), 'A4');
}

export interface PnlReportHeadRow {
  key: string;
  title: string;
  count: number;
  totalSale: number;
  cash: number;
  upi: number;
  cardBank: number;
  due: number;
  refund: number;
  dueReceived: number;
  dueReceivedCash: number;
  dueReceivedUpi: number;
  dueReceivedCardBank: number;
  refundCash: number;
  refundUpi: number;
  refundCardBank: number;
}

export interface PnlReportData {
  periodLabel: string;
  headList: PnlReportHeadRow[];
  grossCashReceived: number;
  grossPhonePeReceived: number;
  grossCardBankReceived: number;
  refundsCash: number;
  refundsPhonePe: number;
  refundsCardBank: number;
  totalRefunds: number;
  netCashReceived: number;
  netPhonePeReceived: number;
  netCardBankReceived: number;
  totalCashSpent: number;
  totalPhonePeSpent: number;
  totalCardBankSpent: number;
  hospExpCash: number;
  hospExpUpi: number;
  hospExpCardBank: number;
  phmExpCash: number;
  phmExpUpi: number;
  phmExpCardBank: number;
  distExpCash: number;
  distExpUpi: number;
  distExpCardBank: number;
  changeInCash: number;
  changeInUpi: number;
  totalBusinessIn: number;
  totalExpensesOut: number;
  netProfitLoss: number;
  netCashPosition: number;
  netPhonePePosition: number;
  netCardBankPosition: number;
  totalGrossBilled: number;
  totalBillCount: number;
  totalDueCreated: number;
  totalDueRecovered: number;
  discountsGiven: number;
  expenseCategories: {
    label: string;
    group: string;
    count: number;
    cash: number;
    upi: number;
    cardBank: number;
    total: number;
  }[];
  expensesInRange: Expense[];
}

export function downloadPnlReportPdf(
  data: PnlReportData,
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const [r, g, b] = hexToRgb(entity.accentColor);
  const doc = new jsPDF({ format: 'a4' });
  const startY = drawLetterhead(doc, 'Profit & Loss (P&L) Statement', entity);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Period: ${data.periodLabel}`, 14, startY + 2);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, 196, startY + 2, { align: 'right' });

  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Cash Received: INR ${data.netCashReceived.toFixed(2)}  |  PhonePe/UPI Received: INR ${data.netPhonePeReceived.toFixed(2)}  |  Card/Bank: INR ${data.netCardBankReceived.toFixed(2)}`,
    14,
    startY + 9
  );
  doc.text(
    `Cash Spent: INR ${data.totalCashSpent.toFixed(2)}  |  PhonePe/UPI Spent: INR ${data.totalPhonePeSpent.toFixed(2)}  |  Card/Bank Spent: INR ${data.totalCardBankSpent.toFixed(2)}`,
    14,
    startY + 14
  );
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(data.netProfitLoss >= 0 ? r : 185, data.netProfitLoss >= 0 ? g : 28, data.netProfitLoss >= 0 ? b : 28);
  doc.text(
    `TOTAL BUSINESS IN: INR ${data.totalBusinessIn.toFixed(2)}   |   TOTAL EXPENSES OUT: INR ${data.totalExpensesOut.toFixed(2)}   |   NET P&L: INR ${data.netProfitLoss.toFixed(2)}`,
    14,
    startY + 20
  );
  doc.setFont('helvetica', 'normal');

  autoTable(doc, {
    startY: startY + 25,
    head: [['Payment-Mode Reconciliation', 'Cash', 'PhonePe', 'DMK Account', 'Total']],
    body: [
      ['Total Receipts (Net of Refunds)', data.netCashReceived.toFixed(2), data.netPhonePeReceived.toFixed(2), data.netCardBankReceived.toFixed(2), data.totalBusinessIn.toFixed(2)],
      ['Hospital Operational Expenses', (-data.hospExpCash).toFixed(2), (-data.hospExpUpi).toFixed(2), (-data.hospExpCardBank).toFixed(2), (-(data.hospExpCash + data.hospExpUpi + data.hospExpCardBank)).toFixed(2)],
      ['Pharmacy Expenses Out', (-data.phmExpCash).toFixed(2), (-data.phmExpUpi).toFixed(2), (-data.phmExpCardBank).toFixed(2), (-(data.phmExpCash + data.phmExpUpi + data.phmExpCardBank)).toFixed(2)],
      ['Distributor & Supplier Payments', (-data.distExpCash).toFixed(2), (-data.distExpUpi).toFixed(2), (-data.distExpCardBank).toFixed(2), (-(data.distExpCash + data.distExpUpi + data.distExpCardBank)).toFixed(2)],
      ['Pharmacy Change In (+)', data.changeInCash.toFixed(2), data.changeInUpi.toFixed(2), '0.00', (data.changeInCash + data.changeInUpi).toFixed(2)],
    ],
    foot: [[
      'Net Position (Receipts + Change In - Expenses)',
      data.netCashPosition.toFixed(2),
      data.netPhonePePosition.toFixed(2),
      data.netCardBankPosition.toFixed(2),
      data.netProfitLoss.toFixed(2),
    ]],
    headStyles: { fillColor: [r, g, b], textColor: 255, fontSize: 7.8 },
    bodyStyles: { fontSize: 7.5 },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 7.8 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });

  const yAfterRecon = (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || startY + 80;

  autoTable(doc, {
    startY: yAfterRecon + 6,
    head: [['Department Revenue', 'Bills', 'Gross Billed', 'Cash (Net)', 'PhonePe (Net)', 'DMK Account', 'Due', 'Net Collected']],
    body: data.headList.map((h) => {
      const cashNet = h.cash + h.dueReceivedCash - h.refundCash;
      const upiNet = h.upi + h.dueReceivedUpi - h.refundUpi;
      const cbNet = h.cardBank + h.dueReceivedCardBank - h.refundCardBank;
      const totalNet = cashNet + upiNet + cbNet;
      return [
        h.title,
        String(h.count),
        h.totalSale.toFixed(2),
        cashNet.toFixed(2),
        upiNet.toFixed(2),
        cbNet.toFixed(2),
        h.due.toFixed(2),
        totalNet.toFixed(2),
      ];
    }),
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.2 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  if (data.expenseCategories.length > 0) {
    const yAfterDept = (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || yAfterRecon + 45;
    autoTable(doc, {
      startY: yAfterDept + 6,
      head: [['Expense Category', 'Group', 'Count', 'Cash', 'PhonePe', 'DMK Account', 'Total']],
      body: data.expenseCategories.map((c) => [
        c.label,
        c.group,
        String(c.count),
        c.cash.toFixed(2),
        c.upi.toFixed(2),
        c.cardBank.toFixed(2),
        c.total.toFixed(2),
      ]),
      headStyles: { fillColor: [185, 28, 28], textColor: 255, fontSize: 7.5 },
      bodyStyles: { fontSize: 7.2 },
      columnStyles: {
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
      },
    });
  }

  drawFooter(doc, entity, `Profit & Loss Statement · ${data.periodLabel}`);
  const safeSlug = data.periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'PnL';
  doc.save(`Profit_Loss_${safeSlug}.pdf`);
}

export function printPnlReportPdf(
  data: PnlReportData,
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const accent = escapeHtml(entity.accentColor || '#0F766E');
  const marginPct =
    data.totalBusinessIn > 0
      ? `${((data.netProfitLoss / data.totalBusinessIn) * 100).toFixed(1)}% margin`
      : '—';

  const deptRowsHtml = data.headList
    .map((h) => {
      const cashNet = h.cash + h.dueReceivedCash - h.refundCash;
      const upiNet = h.upi + h.dueReceivedUpi - h.refundUpi;
      const cbNet = h.cardBank + h.dueReceivedCardBank - h.refundCardBank;
      const totalNet = cashNet + upiNet + cbNet;
      return `<tr>
        <td><strong>${escapeHtml(h.title)}</strong> <span style="font-size:6.8pt;color:#64748b;">(${h.count} bills)</span></td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(h.totalSale))}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(cashNet))}</td>
        <td class="mono" style="text-align:right;color:#6d28d9;">${escapeHtml(inr(upiNet))}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(cbNet))}</td>
        <td class="mono" style="text-align:right;${h.due > 0 ? 'color:#b45309;' : 'color:#94a3b8;'}">${escapeHtml(inr(h.due))}</td>
        <td class="mono" style="text-align:right;font-weight:700;color:${accent};">${escapeHtml(inr(totalNet))}</td>
      </tr>`;
    })
    .join('');

  const expCatRowsHtml = data.expenseCategories
    .map(
      (c) => `<tr>
        <td><strong>${escapeHtml(c.label)}</strong> <span style="font-size:6.8pt;color:#64748b;">(${escapeHtml(c.group)} · ${c.count})</span></td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(c.cash))}</td>
        <td class="mono" style="text-align:right;color:#6d28d9;">${escapeHtml(inr(c.upi))}</td>
        <td class="mono" style="text-align:right;">${escapeHtml(inr(c.cardBank))}</td>
        <td class="mono" style="text-align:right;font-weight:700;color:#b91c1c;">${escapeHtml(inr(c.total))}</td>
      </tr>`
    )
    .join('');

  const ledgerRowsHtml = data.expensesInRange
    .slice(0, 60)
    .map((ex) => {
      const isChangeIn =
        ex.entryType === 'change_in' ||
        (ex.category || '').toLowerCase().includes('change in');
      return `<tr>
        <td class="mono">${escapeHtml(ex.date)}</td>
        <td class="mono">${escapeHtml(ex.voucherNo)}</td>
        <td>${escapeHtml(ex.category)} <span style="color:#64748b;">· ${escapeHtml(ex.description)}</span></td>
        <td>${escapeHtml(ex.paidBy || '-')}</td>
        <td>${escapeHtml(ex.paymentMode === 'UPI' ? 'PhonePe / UPI' : ex.paymentMode)}</td>
        <td class="mono" style="text-align:right;font-weight:700;color:${isChangeIn ? '#047857' : '#b91c1c'};">${isChangeIn ? '+' : '-'}${escapeHtml(inr(ex.amount))}</td>
      </tr>`;
    })
    .join('');

  const body = `
    ${buildPrintLetterheadHtml('Profit & Loss (P&L) Statement', entity)}
    <div class="meta-grid">
      <div><strong>Selected Period:</strong> ${escapeHtml(data.periodLabel)}</div>
      <div class="meta-right"><strong>Printed:</strong> ${escapeHtml(new Date().toLocaleString('en-IN'))}</div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px;">
      <div style="border:1px solid #a7f3d0;background:#ecfdf5;border-radius:5px;padding:7px 9px;">
        <div style="font-size:6.9pt;color:#047857;font-weight:600;">Total Cash Received</div>
        <div class="mono" style="font-size:10.5pt;font-weight:700;color:#0f172a;">${escapeHtml(inr(data.netCashReceived))}</div>
        <div style="font-size:6.3pt;color:#047857;">Gross: ${escapeHtml(inr(data.grossCashReceived))}${data.refundsCash > 0 ? ` · Ref: -${escapeHtml(inr(data.refundsCash))}` : ''}</div>
      </div>
      <div style="border:1px solid #ddd6fe;background:#f5f3ff;border-radius:5px;padding:7px 9px;">
        <div style="font-size:6.9pt;color:#6d28d9;font-weight:600;">Total PhonePe / UPI Received</div>
        <div class="mono" style="font-size:10.5pt;font-weight:700;color:#0f172a;">${escapeHtml(inr(data.netPhonePeReceived))}</div>
        <div style="font-size:6.3pt;color:#6d28d9;">Gross: ${escapeHtml(inr(data.grossPhonePeReceived))}${data.refundsPhonePe > 0 ? ` · Ref: -${escapeHtml(inr(data.refundsPhonePe))}` : ''}</div>
      </div>
      <div style="border:1px solid #fecaca;background:#fef2f2;border-radius:5px;padding:7px 9px;">
        <div style="font-size:6.9pt;color:#b91c1c;font-weight:600;">Total Cash Spent</div>
        <div class="mono" style="font-size:10.5pt;font-weight:700;color:#b91c1c;">${escapeHtml(inr(data.totalCashSpent))}</div>
        <div style="font-size:6.3pt;color:#991b1b;">Hosp: ${escapeHtml(inr(data.hospExpCash))} · Phm: ${escapeHtml(inr(data.phmExpCash))} · Dist: ${escapeHtml(inr(data.distExpCash))}</div>
      </div>
      <div style="border:1px solid #fde68a;background:#fffbeb;border-radius:5px;padding:7px 9px;">
        <div style="font-size:6.9pt;color:#b45309;font-weight:600;">Total PhonePe / UPI Spent</div>
        <div class="mono" style="font-size:10.5pt;font-weight:700;color:#b45309;">${escapeHtml(inr(data.totalPhonePeSpent))}</div>
        <div style="font-size:6.3pt;color:#92400e;">Hosp: ${escapeHtml(inr(data.hospExpUpi))} · Phm: ${escapeHtml(inr(data.phmExpUpi))} · Dist: ${escapeHtml(inr(data.distExpUpi))}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;">
      <div style="border:1.5px solid #0f766e;border-radius:5px;padding:8px 10px;">
        <div style="font-size:6.9pt;font-weight:700;text-transform:uppercase;color:#0f766e;">Total Business In</div>
        <div class="mono" style="font-size:12pt;font-weight:700;color:#0f766e;">${escapeHtml(inr(data.totalBusinessIn))}</div>
        <div style="font-size:6.4pt;color:#64748b;">Gross Billed: ${escapeHtml(inr(data.totalGrossBilled))} (${data.totalBillCount} bills)</div>
      </div>
      <div style="border:1.5px solid #dc2626;border-radius:5px;padding:8px 10px;">
        <div style="font-size:6.9pt;font-weight:700;text-transform:uppercase;color:#b91c1c;">Total Expenses Out</div>
        <div class="mono" style="font-size:12pt;font-weight:700;color:#dc2626;">${escapeHtml(inr(data.totalExpensesOut))}</div>
        <div style="font-size:6.4pt;color:#64748b;">Card/Bank Out: ${escapeHtml(inr(data.totalCardBankSpent))} (${data.expensesInRange.length} entries)</div>
      </div>
      <div style="border:1.5px solid ${data.netProfitLoss >= 0 ? '#0f766e' : '#dc2626'};background:${data.netProfitLoss >= 0 ? '#f0fdfa' : '#fef2f2'};border-radius:5px;padding:8px 10px;">
        <div style="font-size:6.9pt;font-weight:700;text-transform:uppercase;color:${data.netProfitLoss >= 0 ? '#0f766e' : '#b91c1c'};">Net Profit / Surplus (P&amp;L)</div>
        <div class="mono" style="font-size:12pt;font-weight:700;color:${data.netProfitLoss >= 0 ? '#047857' : '#dc2626'};">${escapeHtml(inr(data.netProfitLoss))}</div>
        <div style="font-size:6.4pt;color:#475569;">${escapeHtml(marginPct)} · Due Rec: ${escapeHtml(inr(data.totalDueRecovered))}</div>
      </div>
    </div>

    <div style="font-size:8pt;font-weight:700;margin:8px 0 4px;color:#0f172a;">Payment-Mode Reconciliation</div>
    <table>
      <thead>
        <tr>
          <th style="width:40%;">Line Item</th>
          <th style="width:15%;text-align:right;">Cash</th>
          <th style="width:15%;text-align:right;">PhonePe</th>
          <th style="width:15%;text-align:right;">DMK Account</th>
          <th style="width:15%;text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Total Receipts (Net of Refunds)</td>
          <td class="mono" style="text-align:right;color:#047857;font-weight:600;">${escapeHtml(inr(data.netCashReceived))}</td>
          <td class="mono" style="text-align:right;color:#6d28d9;font-weight:600;">${escapeHtml(inr(data.netPhonePeReceived))}</td>
          <td class="mono" style="text-align:right;">${escapeHtml(inr(data.netCardBankReceived))}</td>
          <td class="mono" style="text-align:right;font-weight:700;">${escapeHtml(inr(data.totalBusinessIn))}</td>
        </tr>
        <tr>
          <td>Hospital Operational Expenses</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.hospExpCash))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.hospExpUpi))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.hospExpCardBank))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.hospExpCash + data.hospExpUpi + data.hospExpCardBank))}</td>
        </tr>
        <tr>
          <td>Pharmacy Expenses Out</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.phmExpCash))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.phmExpUpi))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.phmExpCardBank))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.phmExpCash + data.phmExpUpi + data.phmExpCardBank))}</td>
        </tr>
        <tr>
          <td>Distributor &amp; Supplier Payments</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.distExpCash))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.distExpUpi))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.distExpCardBank))}</td>
          <td class="mono" style="text-align:right;color:#b91c1c;">-${escapeHtml(inr(data.distExpCash + data.distExpUpi + data.distExpCardBank))}</td>
        </tr>
        ${data.changeInCash > 0 || data.changeInUpi > 0 ? `<tr>
          <td>Pharmacy Change In (+)</td>
          <td class="mono" style="text-align:right;color:#047857;">+${escapeHtml(inr(data.changeInCash))}</td>
          <td class="mono" style="text-align:right;color:#047857;">+${escapeHtml(inr(data.changeInUpi))}</td>
          <td class="mono" style="text-align:right;">—</td>
          <td class="mono" style="text-align:right;color:#047857;">+${escapeHtml(inr(data.changeInCash + data.changeInUpi))}</td>
        </tr>` : ''}
      </tbody>
      <tfoot>
        <tr style="background:#f1f5f9;font-weight:700;">
          <td>Net Position (Receipts + Change In − Expenses)</td>
          <td class="mono" style="text-align:right;color:${data.netCashPosition < 0 ? '#b91c1c' : '#0f172a'};">${escapeHtml(inr(data.netCashPosition))}</td>
          <td class="mono" style="text-align:right;color:${data.netPhonePePosition < 0 ? '#b91c1c' : '#6d28d9'};">${escapeHtml(inr(data.netPhonePePosition))}</td>
          <td class="mono" style="text-align:right;color:${data.netCardBankPosition < 0 ? '#b91c1c' : '#0f172a'};">${escapeHtml(inr(data.netCardBankPosition))}</td>
          <td class="mono" style="text-align:right;color:${data.netProfitLoss < 0 ? '#b91c1c' : '#047857'};">${escapeHtml(inr(data.netProfitLoss))}</td>
        </tr>
      </tfoot>
    </table>

    <div style="font-size:8pt;font-weight:700;margin:10px 0 4px;color:#0f172a;">Department Revenue Breakdown</div>
    <table>
      <thead>
        <tr>
          <th style="width:26%;">Department</th>
          <th style="width:12%;text-align:right;">Gross Billed</th>
          <th style="width:12%;text-align:right;">Cash (Net)</th>
          <th style="width:13%;text-align:right;">PhonePe (Net)</th>
          <th style="width:12%;text-align:right;">DMK Account</th>
          <th style="width:11%;text-align:right;">Due</th>
          <th style="width:14%;text-align:right;">Net Collected</th>
        </tr>
      </thead>
      <tbody>${deptRowsHtml}</tbody>
    </table>

    <div style="font-size:8pt;font-weight:700;margin:10px 0 4px;color:#0f172a;">Expenses Out by Category</div>
    <table>
      <thead>
        <tr>
          <th style="width:40%;">Category</th>
          <th style="width:15%;text-align:right;">Cash</th>
          <th style="width:15%;text-align:right;">PhonePe</th>
          <th style="width:15%;text-align:right;">DMK Account</th>
          <th style="width:15%;text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>${expCatRowsHtml || '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:8px;">No expenses recorded for selected period.</td></tr>'}</tbody>
    </table>

    ${data.expensesInRange.length > 0 ? `
      <div style="font-size:8pt;font-weight:700;margin:10px 0 4px;color:#0f172a;">Expense &amp; Distributor Ledger Entries (${data.expensesInRange.length}${data.expensesInRange.length > 60 ? ', showing latest 60' : ''})</div>
      <table>
        <thead>
          <tr>
            <th style="width:11%;">Date</th>
            <th style="width:12%;">Voucher</th>
            <th style="width:36%;">Category &amp; Description</th>
            <th style="width:15%;">Staff</th>
            <th style="width:13%;">Mode</th>
            <th style="width:13%;text-align:right;">Amount</th>
          </tr>
        </thead>
        <tbody>${ledgerRowsHtml}</tbody>
      </table>
    ` : ''}

    ${buildPrintFooterHtml(entity, `Profit & Loss Statement · ${data.periodLabel}`)}
  `;
  printHtmlSection(body, entity.accentColor, () => downloadPnlReportPdf(data, override), 'A4');
}

export function printCounterExpensesPdf(
  entries: Expense[],
  title: string,
  periodLabel: string,
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const fmt = (n: number) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isChg = (ex: Expense) =>
    ex.entryType === 'change_in' || (ex.category || '').toLowerCase().includes('change in');
  let expOutTotal = 0;
  let changeInTotal = 0;
  const rowsHtml = entries.length
    ? entries
        .map((ex) => {
          const chg = isChg(ex);
          if (chg) changeInTotal += Number(ex.amount) || 0;
          else expOutTotal += Number(ex.amount) || 0;
          return `<tr>
            <td class="mono">${escapeHtml(ex.date)}</td>
            <td class="mono">${escapeHtml(ex.voucherNo)}</td>
            <td style="font-weight:600;color:${chg ? '#047857' : '#b91c1c'};">${chg ? 'Change In (+)' : 'Expense Out (-)'}</td>
            <td>${escapeHtml(ex.paidBy || '-')}</td>
            <td>${escapeHtml(ex.description)}${ex.vendor ? ` <span style="color:#64748b;">(${escapeHtml(ex.vendor)})</span>` : ''}</td>
            <td>${escapeHtml(ex.paymentMode === 'UPI' ? 'PhonePe / UPI' : ex.paymentMode)}</td>
            <td class="mono" style="text-align:right;font-weight:700;color:${chg ? '#047857' : '#b91c1c'};">${chg ? '+' : '-'}${escapeHtml(fmt(ex.amount))}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:16px;">No entries found for ${escapeHtml(periodLabel)}.</td></tr>`;

  const body = `
    ${buildPrintLetterheadHtml(title, entity)}
    <div style="font-size:8pt;color:#475569;margin-bottom:8px;">
      Period: <strong>${escapeHtml(periodLabel)}</strong> · ${entries.length} entries ·
      Expenses Out: <strong style="color:#b91c1c;">-${escapeHtml(fmt(expOutTotal))}</strong> ·
      Change In: <strong style="color:#047857;">+${escapeHtml(fmt(changeInTotal))}</strong>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:11%;">Date</th>
          <th style="width:13%;">Voucher</th>
          <th style="width:14%;">Type</th>
          <th style="width:12%;">Staff</th>
          <th style="width:26%;">Description / Vendor</th>
          <th style="width:11%;">Mode</th>
          <th style="width:13%;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${buildPrintFooterHtml(entity, `${title} · ${periodLabel}`)}
  `;

  printHtmlSection(body, entity.accentColor, () => {
    const doc = new jsPDF({ format: 'a4', orientation: 'landscape' });
    const y = drawLetterhead(doc, `${title} (${periodLabel})`, entity);
    autoTable(doc, {
      startY: y,
      head: [['Date', 'Voucher', 'Type', 'Staff', 'Description', 'Mode', 'Amount']],
      body: entries.map((ex) => {
        const chg = isChg(ex);
        return [
          ex.date,
          ex.voucherNo,
          chg ? 'Change In (+)' : 'Expense Out (-)',
          ex.paidBy || '-',
          ex.description,
          ex.paymentMode === 'UPI' ? 'PhonePe / UPI' : ex.paymentMode,
          `${chg ? '+' : '-'}${fmt(ex.amount)}`,
        ];
      }),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 118, 110] },
    });
    doc.save(`${title.replace(/[^a-zA-Z0-9]+/g, '_')}_${periodLabel.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
  }, 'A4');
}

export function printCounterClosingsPdf(
  rows: {
    counter: 'Hospital' | 'Pharmacy';
    closingNo: string;
    date: string;
    closedAtStr: string;
    closedBy: string;
    collectedBy: string;
    openingFloat: number;
    expectedCash: number;
    collectedCash: number;
    remainingFloat: number;
    digitalTotal: number;
    remarks?: string;
  }[],
  periodLabel: string,
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const fmt = (n: number) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const totalCollected = rows.reduce((s, r) => s + (r.collectedCash || 0), 0);
  const totalDigital = rows.reduce((s, r) => s + (r.digitalTotal || 0), 0);
  const rowsHtml = rows.length
    ? rows
        .map(
          (r) => `<tr>
            <td style="font-weight:700;color:${r.counter === 'Pharmacy' ? '#047857' : '#0f766e'};">${r.counter}</td>
            <td class="mono">${escapeHtml(r.closingNo)}</td>
            <td>${escapeHtml(r.closedAtStr || r.date)}</td>
            <td>${escapeHtml(r.closedBy)} → ${escapeHtml(r.collectedBy)}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(fmt(r.openingFloat))}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(fmt(r.expectedCash))}</td>
            <td class="mono" style="text-align:right;font-weight:700;color:#047857;">${escapeHtml(fmt(r.collectedCash))}</td>
            <td class="mono" style="text-align:right;">${escapeHtml(fmt(r.remainingFloat))}</td>
            <td class="mono" style="text-align:right;color:#6d28d9;">${escapeHtml(fmt(r.digitalTotal))}</td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="9" style="text-align:center;color:#64748b;padding:16px;">No counter closings recorded for ${escapeHtml(periodLabel)}.</td></tr>`;

  const body = `
    ${buildPrintLetterheadHtml('Counter Closings History (Hospital & Pharmacy)', entity)}
    <div style="font-size:8pt;color:#475569;margin-bottom:8px;">
      Period: <strong>${escapeHtml(periodLabel)}</strong> · ${rows.length} closing(s) ·
      Total Cash Collected: <strong style="color:#047857;">${escapeHtml(fmt(totalCollected))}</strong> ·
      Total Online/UPI: <strong style="color:#6d28d9;">${escapeHtml(fmt(totalDigital))}</strong>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:9%;">Counter</th>
          <th style="width:13%;">Closing No</th>
          <th style="width:14%;">Date &amp; Time</th>
          <th style="width:16%;">Closed → Collected</th>
          <th style="width:9%;text-align:right;">Float</th>
          <th style="width:10%;text-align:right;">Expected</th>
          <th style="width:10%;text-align:right;">Collected</th>
          <th style="width:9%;text-align:right;">Rem. Float</th>
          <th style="width:10%;text-align:right;">Online/UPI</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${buildPrintFooterHtml(entity, `Counter Closings History · ${periodLabel}`)}
  `;
  printHtmlSection(body, entity.accentColor, () => {
    const doc = new jsPDF({ format: 'a4', orientation: 'landscape' });
    const y = drawLetterhead(doc, `Counter Closings History (${periodLabel})`, entity);
    autoTable(doc, {
      startY: y,
      head: [['Counter', 'Closing No', 'Date & Time', 'Closed By -> Collected By', 'Float', 'Expected', 'Collected', 'Rem. Float', 'Online/UPI']],
      body: rows.map((r) => [
        r.counter,
        r.closingNo,
        r.closedAtStr || r.date,
        `${r.closedBy} -> ${r.collectedBy}`,
        fmt(r.openingFloat),
        fmt(r.expectedCash),
        fmt(r.collectedCash),
        fmt(r.remainingFloat),
        fmt(r.digitalTotal),
      ]),
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [15, 118, 110] },
    });
    doc.save(`Counter_Closings_${periodLabel.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
  }, 'A4');
}

export function printLowStockReorderPdf(
  lowStock: Medicine[],
  expiringSoon: Medicine[],
  override?: EntityBranding
) {
  const entity = override || activeBranding.pharmacy;
  const lowRows = lowStock.length
    ? lowStock
        .map(
          (m, i) => `<tr>
            <td class="mono" style="text-align:center;">${i + 1}</td>
            <td><strong>${escapeHtml(m.brandName || m.name || '')}</strong>${m.strength ? ` ${escapeHtml(m.strength)}` : ''}</td>
            <td class="mono">${escapeHtml(m.batchNo || '-')}</td>
            <td class="mono" style="text-align:right;color:#b91c1c;font-weight:700;">${m.stockQty}</td>
            <td class="mono" style="text-align:right;">${m.minStock}</td>
            <td class="mono" style="text-align:right;font-weight:700;color:#0f766e;">${m.reorderQty || Math.max(m.minStock * 2, 10)}</td>
            <td>${escapeHtml(m.preferredSupplierName || 'Any supplier')}</td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:12px;">No low-stock medicines.</td></tr>`;

  const expRows = expiringSoon.length
    ? expiringSoon
        .map(
          (m, i) => `<tr>
            <td class="mono" style="text-align:center;">${i + 1}</td>
            <td><strong>${escapeHtml(m.brandName || m.name || '')}</strong>${m.strength ? ` ${escapeHtml(m.strength)}` : ''}</td>
            <td class="mono">${escapeHtml(m.batchNo || '-')}</td>
            <td class="mono">${escapeHtml(m.expiryDate || '-')}</td>
            <td class="mono" style="text-align:right;">${m.stockQty}</td>
            <td>${escapeHtml(m.preferredSupplierName || 'Any supplier')}</td>
          </tr>`
        )
        .join('')
    : '';

  const body = `
    ${buildPrintLetterheadHtml('Pharmacy Reorder & Near-Expiry List', entity)}
    <div style="font-size:8.5pt;font-weight:700;margin:6px 0 4px;color:#0f172a;">Low-Stock Reorder Items (${lowStock.length})</div>
    <table>
      <thead>
        <tr>
          <th style="width:6%;text-align:center;">#</th>
          <th style="width:32%;">Medicine</th>
          <th style="width:12%;">Batch</th>
          <th style="width:10%;text-align:right;">Stock</th>
          <th style="width:9%;text-align:right;">Min</th>
          <th style="width:11%;text-align:right;">Order Qty</th>
          <th style="width:20%;">Preferred Supplier</th>
        </tr>
      </thead>
      <tbody>${lowRows}</tbody>
    </table>
    ${expiringSoon.length > 0 ? `
      <div style="font-size:8.5pt;font-weight:700;margin:12px 0 4px;color:#b45309;">Near-Expiry Watchlist (${expiringSoon.length})</div>
      <table>
        <thead>
          <tr>
            <th style="width:6%;text-align:center;">#</th>
            <th style="width:36%;">Medicine</th>
            <th style="width:14%;">Batch</th>
            <th style="width:14%;">Expiry</th>
            <th style="width:10%;text-align:right;">Qty</th>
            <th style="width:20%;">Preferred Supplier</th>
          </tr>
        </thead>
        <tbody>${expRows}</tbody>
      </table>
    ` : ''}
    ${buildPrintFooterHtml(entity, 'Pharmacy Reorder & Expiry List')}
  `;
  printHtmlSection(body, entity.accentColor, () => {
    const doc = new jsPDF({ format: 'a4' });
    const y = drawLetterhead(doc, 'Pharmacy Reorder & Near-Expiry List', entity);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Medicine', 'Batch', 'Stock', 'Min', 'Order Qty', 'Supplier']],
      body: lowStock.map((m, i) => [
        i + 1,
        m.brandName || m.name || '',
        m.batchNo || '-',
        m.stockQty,
        m.minStock,
        m.reorderQty || Math.max(m.minStock * 2, 10),
        m.preferredSupplierName || 'Any supplier',
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 118, 110] },
    });
    doc.save(`Pharmacy_Reorder_List_${new Date().toISOString().slice(0, 10)}.pdf`);
  }, 'A4');
}

export function printAdminExpensesPdf(
  entries: Expense[],
  title: string,
  periodLabel: string,
  override?: EntityBranding
) {
  const entity = override || activeBranding.hospital;
  const fmt = (n: number) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  let totalAmount = 0;
  const rowsHtml = entries.length
    ? entries
        .map((ex) => {
          const amt = Number(ex.amount) || 0;
          totalAmount += amt;
          return `<tr>
            <td class="mono">${escapeHtml(ex.date)}</td>
            <td class="mono">${escapeHtml(ex.voucherNo)}</td>
            <td><strong>${escapeHtml(ex.category)}</strong></td>
            <td>${escapeHtml(ex.description)}${ex.vendor ? ` <span style="color:#64748b;">(${escapeHtml(ex.vendor)})</span>` : ''}</td>
            <td>${escapeHtml(ex.paymentMode)}</td>
            <td>${escapeHtml(ex.paidBy || 'Admin')}</td>
            <td class="mono" style="text-align:right;font-weight:700;color:#be123c;">-${escapeHtml(fmt(amt))}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:16px;">No admin expenses found for ${escapeHtml(periodLabel)}.</td></tr>`;

  const body = `
    ${buildPrintLetterheadHtml(title, entity)}
    <div style="font-size:8pt;color:#475569;margin-bottom:8px;">
      Period: <strong>${escapeHtml(periodLabel)}</strong> · ${entries.length} entries ·
      Total Admin Outflow: <strong style="color:#be123c;">-${escapeHtml(fmt(totalAmount))}</strong>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:11%;">Date</th>
          <th style="width:13%;">Voucher</th>
          <th style="width:16%;">Category</th>
          <th style="width:26%;">Description / Vendor</th>
          <th style="width:11%;">Mode</th>
          <th style="width:11%;">Staff</th>
          <th style="width:12%;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${buildPrintFooterHtml(entity, `${title} · ${periodLabel}`)}
  `;

  printHtmlSection(body, entity.accentColor, () => {
    const doc = new jsPDF({ format: 'a4', orientation: 'landscape' });
    const y = drawLetterhead(doc, `${title} (${periodLabel})`, entity);
    autoTable(doc, {
      startY: y,
      head: [['Date', 'Voucher', 'Category', 'Description / Vendor', 'Mode', 'Staff', 'Amount']],
      body: entries.map((ex) => [
        ex.date,
        ex.voucherNo,
        ex.category,
        `${ex.description}${ex.vendor ? ` (${ex.vendor})` : ''}`,
        ex.paymentMode,
        ex.paidBy || 'Admin',
        `-${fmt(ex.amount)}`,
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [190, 18, 60] },
    });
    doc.save(`Admin_Expenses_${periodLabel.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
  }, 'A4');
}




