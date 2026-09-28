const logger = require('./logger');
const fs = require('fs');
const path = require('path');

let arabicFont = null;
function getArabicFont() {
  if (arabicFont) return arabicFont;
  const d = fs.readFileSync(path.join(__dirname, 'fonts', 'NotoNaskhArabic-Regular.ttf'));
  const n = d.readUInt16BE(4);
  const findTag = tag => { for (let i = 0; i < n; i++) if (d.toString('ascii', 12+i*16, 12+i*16+4) === tag) return i; return -1; };

  const cmOff = d.readUInt32BE(12 + findTag('cmap')*16 + 8);
  const subOff = cmOff + d.readUInt32BE(cmOff + 8);
  const segX2 = d.readUInt16BE(subOff + 6);
  const segs = segX2 / 2;

  const u2g = {};
  const g2u = {};
  for (let s = 0; s < segs; s++) {
    const end = d.readUInt16BE(subOff + 14 + s*2);
    const start = d.readUInt16BE(subOff + 16 + segX2 + s*2);
    const delta = d.readInt16BE(subOff + 16 + segX2*2 + s*2);
    const ro = d.readUInt16BE(subOff + 16 + segX2*3 + s*2);
    const base = subOff + 16 + segX2*4;
    for (let cp = start; cp <= end; cp++) {
      let gid;
      if (ro === 0) {
        gid = (cp + delta) & 0xFFFF;
      } else {
        const idx = (cp - start)*2 + ro + (s*2);
        const g2 = d.readUInt16BE(base + idx);
        gid = g2 === 0 ? 0 : (g2 + delta) & 0xFFFF;
      }
      if (gid !== 0) { u2g[cp] = gid; g2u[gid] = cp; }
    }
  }

  const hdOff = d.readUInt32BE(12 + findTag('head')*16 + 8);
  const unitsPerEm = d.readUInt16BE(hdOff + 18);
  const xMin = d.readInt16BE(hdOff + 36), yMin = d.readInt16BE(hdOff + 38);
  const xMax = d.readInt16BE(hdOff + 40), yMax = d.readInt16BE(hdOff + 42);

  const hheOff = d.readUInt32BE(12 + findTag('hhea')*16 + 8);
  const ascent = d.readInt16BE(hheOff + 4), descent = d.readInt16BE(hheOff + 6);

  arabicFont = { data: d, u2g, g2u, unitsPerEm, bbox: [xMin, yMin, xMax, yMax], ascent, descent };
  return arabicFont;
}

function esc(t) {
  return String(t).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)').replace(/[^\x20-\x7E\xA0-\xFF]/g,'?');
}

function isArabic(str) {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFE\u0600-\u061F]/.test(str);
}

function pts(mm) { return Math.round(mm * 2.83465); }

const PAGE_W = pts(210);
const PAGE_H = pts(297);
const LM = pts(20);
const RM = pts(20);
const CONTENT_W = PAGE_W - LM - RM;

let objId = 0;
function nextId() { return ++objId; }

function genPDF(data) {
  objId = 0;
  const objects = [];
  const streamOps = [];

  function streamOp(op) { streamOps.push(op); }

  function text(x, y, size, str, bold) {
    const cx = LM + x;
    const cy = PAGE_H - pts(20) - y;
    if (isArabic(str)) {
      const f = getArabicFont();
      const buf = Buffer.alloc(str.length * 2);
      for (let i = 0; i < str.length; i++) {
        const gid = f.u2g[str.charCodeAt(i)] || 0;
        buf.writeUInt16BE(gid, i * 2);
      }
      streamOp(`BT /F3 ${size} Tf 1 0 0 1 ${cx} ${cy} Tm <${buf.toString('hex')}> Tj ET`);
    } else {
      const font = bold ? '/F2' : '/F1';
      streamOp(`BT ${font} ${size} Tf 1 0 0 1 ${cx} ${cy} Tm (${esc(str)}) Tj ET`);
    }
  }

  function line(x1, y1, x2, y2) {
    const cx1 = LM + x1, cy1 = PAGE_H - pts(20) - y1;
    const cx2 = LM + x2, cy2 = PAGE_H - pts(20) - y2;
    streamOp(`${cx1} ${cy1} m ${cx2} ${cy2} l S`);
  }

  function rect(x, y, w, h) {
    const cx = LM + x, cy = PAGE_H - pts(20) - y;
    streamOp(`${cx} ${cy} ${w} ${h} re S`);
  }

  function headerBlock(title, meta) {
    let y = 15;
    text(0, y, 18, 'OPTECH IT SOLUTIONS', true);
    y += 8;
    text(0, y, 8, '21/2 Oriana Mall, El Mokattam, Cairo');
    y += 5;
    text(0, y, 8, '+20 1121450646  |  info@optech-eg.com');

    text(CONTENT_W - 60, 15, 24, title, true);

    y += 12;
    line(0, y, CONTENT_W, y);
    y += 8;

    for (const [k, v] of Object.entries(meta)) {
      text(CONTENT_W - 80, y, 9, k + ': ' + v);
      y += 5;
    }
    y += 4;
    return y;
  }

  function section(y, items, cols, colWidths) {
    const headerH = 7;
    const rowH = 6;
    const headerBg = 0.85;

    for (let c = 0; c < cols.length; c++) {
      let x = 0;
      for (let pc = 0; pc < c; pc++) x += colWidths[pc] || 0;
      rect(x, y, colWidths[c] || 0, -headerH);
      text(x + 2, y - 4, 8, cols[c], true);
    }
    y -= headerH;

    for (const row of items) {
      for (let c = 0; c < row.length; c++) {
        let x = 0;
        for (let pc = 0; pc < c; pc++) x += colWidths[pc] || 0;
        const val = String(row[c] ?? '');
        const maxW = (colWidths[c] || 0) - 4;
        const fs = Math.min(7, maxW / Math.max(val.length * 0.4, 1));
        text(x + 2, y - 4, Math.min(fs, 8), val);
      }
      y -= rowH;
    }
    line(0, y + rowH, CONTENT_W, y + rowH);
    return y;
  }

  function summary(y, lines) {
    y -= 4;
    for (const [label, val] of lines) {
      text(CONTENT_W - 100, y, 9, label, false);
      text(CONTENT_W - 2, y, 9, val, label === 'TOTAL' || label === 'Grand Total');
      y -= 6;
    }
    return y;
  }

  function termsBlock(y, terms) {
    y -= 6;
    text(0, y, 9, 'Terms & Conditions:', true);
    y -= 5;
    for (const t of terms) {
      text(0, y, 7, '  -  ' + t);
      y -= 4;
    }
    return y;
  }

  function sigBlock(y) {
    y -= 12;
    text(CONTENT_W / 2 - 25, y, 8, 'Authorized Signature', false);
    y += 2;
    const sx = CONTENT_W / 2 - 30;
    line(sx, y, sx + 60, y);
    y -= 10;
    return y;
  }

  const y1 = headerBlock(data.title, data.meta || {});
  const y2 = section(y1, data.items, data.cols, data.colWidths);
  const y3 = summary(y2, data.totals);
  const y4 = termsBlock(y3, data.terms || []);
  sigBlock(y4);

  const streamContent = streamOps.join('\n');
  const streamLen = Buffer.byteLength(streamContent, 'utf8');

  const hasArabic = isArabic(data.title) || Object.values(data.meta || {}).some(v => isArabic(v)) ||
    data.items?.some(r => r.some(c => isArabic(c))) || data.totals?.some(t => t.some(c => isArabic(c))) ||
    (data.terms || []).some(t => isArabic(t));

  const fontHelvId = nextId();
  const fontBoldId = nextId();
  const streamId = nextId();
  const pageId = nextId();
  const pagesId = nextId();
  const catalogId = nextId();
  objects.push({ id: fontHelvId, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' });
  objects.push({ id: fontBoldId, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>' });
  objects.push({ id: streamId, body: '<< /Length ' + streamLen + ' >>\nstream\n' + streamContent + '\nendstream' });

  let fontResEntry = '/F1 ' + fontHelvId + ' 0 R /F2 ' + fontBoldId + ' 0 R';

  if (hasArabic) {
    const f = getArabicFont();
    const hex = f.data.toString('hex');
    const fontFileId = nextId();
    const fontDescId = nextId();
    const cidFontId = nextId();
    const type0Id = nextId();

    objects.push({ id: fontFileId, body: '<< /Length ' + hex.length + ' /Filter /ASCIIHexDecode /Length1 ' + f.data.length + ' >>\nstream\n' + hex + '\nendstream' });
    objects.push({ id: fontDescId, body: '<< /Type /FontDescriptor /FontName /NotoNaskhArabic /Flags 32 /FontBBox [' + f.bbox.join(' ') + '] /Ascent ' + f.ascent + ' /Descent ' + f.descent + ' /CapHeight ' + f.bbox[3] + ' /StemV 0 /FontFile2 ' + fontFileId + ' 0 R >>' });
    objects.push({ id: cidFontId, body: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NotoNaskhArabic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ' + fontDescId + ' 0 R /DW 500 >>' });

    // ToUnicode CMap — only include characters used in this document
    const usedGids = new Set();
    const collect = s => { for (let i = 0; i < s.length; i++) { const g = f.u2g[s.charCodeAt(i)]; if (g) usedGids.add(g); } };
    collect(data.title);
    Object.values(data.meta || {}).forEach(v => collect(v));
    (data.items || []).forEach(r => r.forEach(c => collect(c)));
    (data.totals || []).forEach(t => t.forEach(c => collect(c)));
    (data.terms || []).forEach(t => collect(t));
    const cmapEntries = [...usedGids].filter(g => f.g2u[g]).sort((a,b) => a-b);
    let cmapStream = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    if (cmapEntries.length > 0) {
      const chunkSize = 100;
      for (let i = 0; i < cmapEntries.length; i += chunkSize) {
        const chunk = cmapEntries.slice(i, i + chunkSize);
        cmapStream += chunk.length + ' beginbfchar\n';
        for (const gid of chunk) {
          const uni = f.g2u[gid];
          cmapStream += '<' + gid.toString(16).toUpperCase().padStart(4,'0') + '> <' + uni.toString(16).toUpperCase().padStart(4,'0') + '>\n';
        }
        cmapStream += 'endbfchar\n';
      }
    }
    cmapStream += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
    const cmapId = nextId();
    const cmapLen = Buffer.byteLength(cmapStream, 'utf8');
    objects.push({ id: cmapId, body: '<< /Length ' + cmapLen + ' >>\nstream\n' + cmapStream + '\nendstream' });
    objects.push({ id: type0Id, body: '<< /Type /Font /Subtype /Type0 /BaseFont /NotoNaskhArabic /Encoding /Identity-H /DescendantFonts [' + cidFontId + ' 0 R] /ToUnicode ' + cmapId + ' 0 R >>' });
    fontResEntry += ' /F3 ' + type0Id + ' 0 R';
  }
  objects.push({ id: pageId, body: '<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H + '] /Contents ' + streamId + ' 0 R /Resources << /Font << ' + fontResEntry + ' >> >> >>' });
  objects.push({ id: pagesId, body: '<< /Type /Pages /Kids [' + pageId + ' 0 R] /Count 1 >>' });
  objects.push({ id: catalogId, body: '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>' });

  let pdf = '%PDF-1.4\n';
  const offsets = {};
  for (const obj of objects) {
    offsets[obj.id] = Buffer.byteLength(pdf, 'utf8');
    pdf += obj.id + ' 0 obj\n' + obj.body + '\nendobj\n';
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF';

  return pdf;
}

function buildInvoicePDF(invoice) {
  const today = new Date();
  const fmt = d => String(d.getDate()).padStart(2,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+d.getFullYear();
  const todayStr = fmt(today);

  const items = (invoice._items || []).map(it => [
    it.desc || '',
    String(it.qty || 1),
    (it.price || 0).toLocaleString(),
    ((it.qty || 1) * (it.price || 0)).toLocaleString()
  ]);
  const sub = (invoice._items || []).reduce((s, it) => s + (it.qty || 1) * (it.price || 0), 0);
  const disc = invoice._disc === true ? (invoice._discVal || 0) : 0;
  const inst = invoice._inst !== false ? (invoice._instVal || 0) : 0;
  const ship = invoice._ship || 0;
  const tax = invoice._tax !== false ? Math.max(0, sub - disc) * 0.14 : 0;
  const total = sub - disc + tax + ship + inst;
  const paid = invoice._paid || 0;
  const balance = total - paid;

  logger.info('pdf.autodate', { type: 'invoice', id: invoice.id, generatedDate: todayStr });

  return genPDF({
    title: 'INVOICE',
    meta: {
      'Invoice No': invoice.id || '',
      'Date': todayStr,
      'Due Date': invoice.due || '',
      'Client': invoice.client || '',
      'Phone': invoice.phone || ''
    },
    cols: ['Description', 'Qty', 'Unit Price', 'Amount'],
    colWidths: [CONTENT_W * 0.5, CONTENT_W * 0.12, CONTENT_W * 0.18, CONTENT_W * 0.2],
    items,
    totals: [
      ['Subtotal', sub.toLocaleString()],
      ['VAT (14%)', tax.toLocaleString()],
      ['Shipping', ship.toLocaleString()],
      ['Installation', inst.toLocaleString()],
      ['Discount', disc.toLocaleString()],
      ['Grand Total', total.toLocaleString()],
      ['Paid', paid.toLocaleString()],
      ['Balance Due', balance.toLocaleString()]
    ],
    terms: invoice._terms || [
      '3 years warranty from installation date.',
      'Keep this document for returns/exchanges.',
      'Warranty does not cover breakage or improper installation.',
      'Warranty does not cover electrical damage.'
    ]
  });
}

function buildQuotationPDF(quotation) {
  const today = new Date();
  const fmt = d => String(d.getDate()).padStart(2,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+d.getFullYear();
  const todayStr = fmt(today);

  const firstTerm = (quotation._terms && quotation._terms[0]) || '';
  const dayM = firstTerm.match(/(\d+)/);
  const days = dayM ? parseInt(dayM[1], 10) : 7;
  const validDate = new Date(today);
  validDate.setDate(validDate.getDate() + days);
  const validStr = fmt(validDate);

  logger.info('pdf.autodate', { type: 'quotation', id: quotation.id, generatedDate: todayStr, termDays: days, validUntil: validStr });

  const items = (quotation._items || []).map(it => [
    it.desc || '',
    String(it.qty || 1),
    (it.price || 0).toLocaleString(),
    ((it.qty || 1) * (it.price || 0)).toLocaleString()
  ]);
  const sub = (quotation._items || []).reduce((s, it) => s + (it.qty || 1) * (it.price || 0), 0);
  const disc = quotation._disc === true ? (quotation._discVal || 0) : 0;
  const inst = quotation._inst !== false ? (quotation._instVal || 0) : 0;
  const ship = quotation._ship || 0;
  const tax = quotation._tax !== false ? Math.max(0, sub - disc) * 0.14 : 0;
  const total = sub - disc + tax + ship + inst;

  return genPDF({
    title: 'QUOTATION',
    meta: {
      'Quotation No': quotation.id || '',
      'Issue Date': todayStr,
      'Valid Until': validStr,
      'Client': quotation.client || '',
      'Phone': quotation.phone || '',
      'Email': quotation.email || ''
    },
    cols: ['Description', 'Qty', 'Unit Price', 'Amount'],
    colWidths: [CONTENT_W * 0.5, CONTENT_W * 0.12, CONTENT_W * 0.18, CONTENT_W * 0.2],
    items,
    totals: [
      ['Subtotal', sub.toLocaleString()],
      ['VAT (14%)', tax.toLocaleString()],
      ['Shipping', ship.toLocaleString()],
      ['Installation', inst.toLocaleString()],
      ['Discount', disc.toLocaleString()],
      ['Grand Total', total.toLocaleString()]
    ],
    terms: quotation._terms || [
      'Prices valid for 7 days from issue date.',
      'Prices include 14% VAT.',
      'Offer void if exchange rate changes >5%.'
    ]
  });
}

function buildPurchaseOrderPDF(po) {
  const today = new Date();
  const fmt = d => String(d.getDate()).padStart(2,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+d.getFullYear();
  const todayStr = fmt(today);

  const items = (po._items || []).map(it => [
    it.desc || '',
    String(it.qty || 0),
    (it.priceEGP || 0).toLocaleString(),
    ((it.qty || 0) * (it.priceEGP || 0)).toLocaleString()
  ]);
  const sub = (po._items || []).reduce((s, it) => s + (it.qty || 0) * (it.priceEGP || 0), 0);
  const ship = po.shippingEGP || 0;
  const customs = po.customsEGP || 0;
  const taxRate = po.taxRate || 0;
  const tax = sub * (taxRate / 100);
  const total = po.totalCostEGP || (sub + ship + customs + tax);

  return genPDF({
    title: 'PURCHASE ORDER',
    meta: {
      'PO No': po.id || '',
      'Order Date': po.date || todayStr,
      'Delivery Date': po.deliveryDate || '—',
      'Supplier': po.supplier || '',
      'Phone': po.supplierPhone || '',
      'Ship To': po.shipTo || ''
    },
    cols: ['Description', 'Qty', 'Unit Price (EGP)', 'Amount (EGP)'],
    colWidths: [CONTENT_W * 0.46, CONTENT_W * 0.12, CONTENT_W * 0.21, CONTENT_W * 0.21],
    items,
    totals: [
      ['Subtotal', sub.toLocaleString()],
      ['Tax (' + taxRate + '%)', tax.toLocaleString()],
      ['Shipping', ship.toLocaleString()],
      ['Customs', customs.toLocaleString()],
      ['Grand Total (EGP)', total.toLocaleString()]
    ],
    terms: po._terms && po._terms.length ? po._terms : [
      'Payment per agreed supplier terms.',
      'Delivery as per confirmed schedule.'
    ]
  });
}

function buildDispatchNotePDF(note) {
  const today = new Date();
  const fmt = d => String(d.getDate()).padStart(2,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+d.getFullYear();
  const todayStr = fmt(today);

  const items = (note._items || []).filter(it => it.name).map(it => [
    it.code || '',
    it.name || '',
    it.unit || '',
    String(it.qty || ''),
    it.costCenter || '',
    it.notes || ''
  ]);

  const meta = {
    'رقم الإذن': note.id || '',
    'التاريخ': note.date || todayStr,
    'الحالة': note.status === 'delivered' ? 'تم التسليم' : 'قيد التنفيذ'
  };
  if (note.section) meta['القسم'] = note.section;
  if (note.manager) meta['المدير المسؤول'] = note.manager;
  if (note.warehouse) meta['المستودع'] = note.warehouse;
  if (note.destination) meta['جهة الصرف'] = note.destination;

  return genPDF({
    title: 'إذن صرف',
    meta,
    cols: ['كود', 'اسم الصنف', 'الوحدة', 'الكمية', 'مركز التكلفة', 'ملاحظات'],
    colWidths: [CONTENT_W * 0.12, CONTENT_W * 0.3, CONTENT_W * 0.12, CONTENT_W * 0.1, CONTENT_W * 0.18, CONTENT_W * 0.18],
    items,
    totals: [],
    terms: (note.receivedBy || note.warehouseOfficer)
      ? ['استلم: ' + (note.receivedBy || '—') + (note.receivedDate ? ' — بتاريخ ' + note.receivedDate : ''), 'مسؤول المخزن: ' + (note.warehouseOfficer || '—')]
      : []
  });
}

module.exports = { buildInvoicePDF, buildQuotationPDF, buildPurchaseOrderPDF, buildDispatchNotePDF };
