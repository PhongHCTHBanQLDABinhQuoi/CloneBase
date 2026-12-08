'use strict';
/**
 * Mẫu in Word (.docx) — dùng chung cho Đề xuất và Quy trình:
 *  - renderWithQr(templateBuf, data, { qrText }) : điền biến bằng server/lib/docx-template.js; nếu mẫu có {{ma_qr}}
 *    thì chèn ảnh mã QR (gói qrcode) dẫn tới bản ghi; không tạo được ảnh → in mã tra cứu.
 *  - sampleDocx({ title, rows, loops, notes }) : tạo tệp mẫu gợi ý (bảng biến) để người quản trị tải về, sửa rồi tải lên.
 *  - checkTemplate(buf) : kiểm tra tệp là .docx hợp lệ, trả về danh sách biến.
 */
const { renderDocx, listPlaceholders } = require('../../lib/docx-template');
const { createZip, readZip } = require('../../lib/zip');

const QR_VAR = 'ma_qr';
const QR_MARK = 'QRCODEMARK7F3A';
const xmlEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function checkTemplate(buf) {
  let files;
  try { files = readZip(buf); } catch (e) { throw new Error('Tệp không phải tài liệu Word (.docx) hợp lệ'); }
  if (!files.has('word/document.xml')) throw new Error('Tệp không phải tài liệu Word (.docx) hợp lệ');
  return listPlaceholders(buf);
}

/** Ảnh QR inline (khai báo namespace tại chỗ để không phụ thuộc phần đầu document.xml). */
function drawingXml(rid, emu, docPrId) {
  return `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">`
    + `<wp:extent cx="${emu}" cy="${emu}"/><wp:docPr id="${docPrId}" name="Ma QR ${docPrId}"/>`
    + '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
    + '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="ma-qr.png"/><pic:cNvPicPr/></pic:nvPicPr>'
    + `<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu}" cy="${emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`
    + '</a:graphicData></a:graphic></wp:inline></w:drawing>';
}

/** Thay dấu QR_MARK trong các <w:t> bằng ảnh; trả về Buffer .docx mới (hoặc null nếu không có dấu). */
function insertQrImage(docxBuf, png, { sizeCm = 2.6 } = {}) {
  const files = readZip(docxBuf);
  const parts = [...files.keys()].filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));
  let used = false;
  const emu = Math.round(sizeCm * 360000);
  const relsAdd = new Map();
  let docPr = 7301;
  for (const name of parts) {
    let xml = files.get(name).toString('utf8');
    if (!xml.includes(QR_MARK)) continue;
    const rid = 'rIdMaQr7f3a';
    xml = xml.replace(/(<w:t(?:\s[^>]*)?>)([^<]*?)(<\/w:t>)/g, (all, open, inner, close) => {
      if (!inner.includes(QR_MARK)) return all;
      const segs = inner.split(QR_MARK);
      const o = open.includes('xml:space') ? open : open.replace('<w:t', '<w:t xml:space="preserve"');
      return segs.map((s) => `${o}${s}${close}`).join(`</w:r><w:r>${drawingXml(rid, emu, docPr++)}</w:r><w:r>`);
    });
    files.set(name, Buffer.from(xml, 'utf8'));
    relsAdd.set(name, rid);
    used = true;
  }
  if (!used) return null;
  files.set('word/media/ma-qr-7f3a.png', png);
  for (const [name, rid] of relsAdd) {
    const relName = name.replace(/^word\//, 'word/_rels/') + '.rels';
    let rels = files.has(relName) ? files.get(relName).toString('utf8')
      : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    if (!rels.includes(`Id="${rid}"`)) {
      rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/ma-qr-7f3a.png"/></Relationships>`);
    }
    files.set(relName, Buffer.from(rels, 'utf8'));
  }
  let ct = files.get('[Content_Types].xml').toString('utf8');
  if (!/Extension="png"/i.test(ct)) ct = ct.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');
  files.set('[Content_Types].xml', Buffer.from(ct, 'utf8'));
  const out = [...files.entries()].map(([n, d]) => ({ name: n, data: d }));
  out.sort((a, b) => (a.name === '[Content_Types].xml' ? -1 : b.name === '[Content_Types].xml' ? 1 : 0));
  return createZip(out);
}

/**
 * Điền mẫu và chèn QR. data: biến của mẫu. qrText: nội dung mã QR (đường dẫn). lookupText: mã tra cứu in thay khi không tạo được ảnh.
 * Trả về { buffer, qr: 'image'|'text'|'none' }.
 */
async function renderWithQr(templateBuf, data, { qrText, lookupText } = {}) {
  const keys = checkTemplate(templateBuf);
  const wantQr = keys.includes(QR_VAR) && !!qrText;
  const d = { ...data, [QR_VAR]: wantQr ? QR_MARK : (lookupText || '') };
  let buf = renderDocx(templateBuf, d);
  if (!wantQr) return { buffer: buf, qr: 'none' };
  try {
    const QRCode = require('qrcode');
    const png = await QRCode.toBuffer(String(qrText), { type: 'png', errorCorrectionLevel: 'M', margin: 1, width: 300 });
    const withImg = insertQrImage(buf, png);
    if (withImg) return { buffer: withImg, qr: 'image' };
  } catch (e) { console.error('[print] QR:', e.message); }
  // Không chèn được ảnh → in mã tra cứu
  buf = renderDocx(templateBuf, { ...data, [QR_VAR]: lookupText || String(qrText) });
  return { buffer: buf, qr: 'text' };
}

// ------------------------------------------------------------------------------------------------ Tệp mẫu gợi ý
const P = (text, { bold = false, center = false, size = 26, italic = false } = {}) => `<w:p><w:pPr>${center ? '<w:jc w:val="center"/>' : ''}<w:spacing w:after="80"/></w:pPr>`
  + `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}<w:sz w:val="${size}"/></w:rPr>`
  + `<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;
const cell = (text, { bold = false, w = 2400 } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${P(text, { bold, size: 24 })}</w:tc>`;
const border = '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="000000"/><w:left w:val="single" w:sz="4" w:color="000000"/><w:bottom w:val="single" w:sz="4" w:color="000000"/><w:right w:val="single" w:sz="4" w:color="000000"/><w:insideH w:val="single" w:sz="4" w:color="000000"/><w:insideV w:val="single" w:sz="4" w:color="000000"/></w:tblBorders>';
const table = (rows, widths) => `<w:tbl><w:tblPr><w:tblW w:w="9300" w:type="dxa"/>${border}</w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  + `${rows.map((r) => `<w:tr>${r.map((c, i) => cell(c.text ?? c, { bold: !!c.bold, w: widths[i] })).join('')}</w:tr>`).join('')}</w:tbl>`;

/**
 * rows: [[nhãn, '{{bien}}']] ; loops: [{ title, name, columns: [{ label, key }] }] — mỗi vòng lặp là một bảng có dòng {{#name}}…{{/name}}.
 */
function sampleDocx({ orgParent = '', orgName = '', title = 'PHIẾU', subtitle = '', rows = [], loops = [], notes = [] }) {
  const body = [];
  body.push(table([[{ text: String(orgParent).toUpperCase() }, { text: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', bold: true }],
    [{ text: String(orgName).toUpperCase(), bold: true }, { text: 'Độc lập - Tự do - Hạnh phúc', bold: true }]], [4300, 5000]).replace(border, ''));
  body.push(P(title, { bold: true, center: true, size: 30 }));
  if (subtitle) body.push(P(subtitle, { center: true }));
  body.push(table(rows.map(([a, b]) => [a, b]), [3300, 6000]));
  for (const lp of loops) {
    body.push(P(lp.title, { bold: true }));
    const widths = [700, ...lp.columns.map(() => Math.floor(8600 / lp.columns.length))];
    const head = [{ text: 'STT', bold: true }, ...lp.columns.map((c) => ({ text: c.label, bold: true }))];
    const loopRow = [`{{#${lp.name}}}{{stt}}`, ...lp.columns.map((c, i) => `{{${c.key}}}${i === lp.columns.length - 1 ? `{{/${lp.name}}}` : ''}`)];
    const rowsX = [head, loopRow];
    if (lp.totals && lp.totals.length) rowsX.push([{ text: 'Tổng cộng', bold: true }, ...lp.columns.map((c) => (lp.totals.find((t) => t.key === c.key) || {}).var || '')]);
    body.push(table(rowsX, widths));
  }
  for (const n of notes) body.push(P(n, { italic: true, size: 22 }));
  const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="851" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return createZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/_rels/document.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>' },
    { name: 'word/document.xml', data: doc },
  ]);
}

/** Gửi tệp .docx về trình duyệt. */
function sendDocx(res, name, buf) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buf);
}

module.exports = { QR_VAR, checkTemplate, renderWithQr, insertQrImage, sampleDocx, sendDocx };
