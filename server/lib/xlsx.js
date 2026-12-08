'use strict';
/**
 * Ghi tệp Excel .xlsx tối giản (không cần thư viện ngoài).
 *   buildXlsx([{ name, columns:[{ label, key?, value?(row), width?, type?: 'number'|'text'|'date' }], rows }]) → Buffer
 * - Dòng tiêu đề in đậm, cố định; tự đoán kiểu số (số thuần) trừ khi cột khai báo type 'text'.
 * - Chuỗi bắt đầu bằng = + - @ được ghi như văn bản (không phải công thức) nên không có rủi ro chèn công thức.
 * - Cột type 'date' với giá trị 'YYYY-MM-DD' hoặc 'YYYY-MM-DD HH:MM' được ghi thành ngày Excel (định dạng dd/mm/yyyy).
 * Đọc .xlsx: readXlsx(buffer) → [{ name, rows: [[...]] }] (chỉ giá trị, dùng cho nhập dữ liệu).
 */
const { createZip, readZip } = require('./zip');

const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  // bỏ ký tự điều khiển không hợp lệ trong XML
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function colName(i) {
  let s = '';
  i += 1;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

const NUM_RE = /^-?\d{1,15}(\.\d+)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

function excelDate(s) {
  const m = DATE_RE.exec(String(s));
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return utc / 86400000 + 25569; // 1970-01-01 = 25569
}

function cellXml(ref, v, type) {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'date') {
    const d = excelDate(v);
    if (d !== null) return `<c r="${ref}" s="${String(v).length > 10 ? 3 : 2}"><v>${d}</v></c>`;
  }
  if (type !== 'text' && (typeof v === 'number' ? Number.isFinite(v) : NUM_RE.test(String(v)) && !/^0\d/.test(String(v)))) {
    return `<c r="${ref}"><v>${Number(v)}</v></c>`;
  }
  if (typeof v === 'boolean') v = v ? 'Có' : 'Không';
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
}

function sheetXml(sheet) {
  const cols = sheet.columns || [];
  const widths = cols.map((c, i) => {
    if (c.width) return c.width;
    let w = String(c.label || '').length;
    for (const r of (sheet.rows || []).slice(0, 200)) {
      const v = typeof c.value === 'function' ? c.value(r) : (Array.isArray(r) ? r[i] : r[c.key]);
      w = Math.max(w, String(v ?? '').length);
    }
    return Math.min(60, Math.max(8, w + 2));
  });
  const parts = [];
  parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  parts.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">');
  parts.push('<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>');
  if (cols.length) parts.push(`<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`);
  parts.push('<sheetData>');
  parts.push(`<row r="1">${cols.map((c, i) => `<c r="${colName(i)}1" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlEsc(c.label ?? '')}</t></is></c>`).join('')}</row>`);
  let r = 2;
  for (const row of sheet.rows || []) {
    const cells = cols.map((c, i) => {
      const v = typeof c.value === 'function' ? c.value(row) : (Array.isArray(row) ? row[i] : row[c.key]);
      return cellXml(`${colName(i)}${r}`, v, c.type);
    }).join('');
    parts.push(`<row r="${r}">${cells}</row>`);
    r++;
  }
  parts.push('</sheetData>');
  if (cols.length && r > 2) parts.push(`<autoFilter ref="A1:${colName(cols.length - 1)}${r - 1}"/>`);
  parts.push('</worksheet>');
  return parts.join('');
}

function safeSheetName(name, used) {
  let s = String(name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let k = 2;
  const base = s;
  while (used.has(s.toLowerCase())) s = `${base.slice(0, 28)} ${k++}`;
  used.add(s.toLowerCase());
  return s;
}

function buildXlsx(sheets) {
  const used = new Set();
  const list = (Array.isArray(sheets) ? sheets : [sheets]).map((s) => ({ ...s, name: safeSheetName(s.name, used) }));
  const files = [];
  files.push({ name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` });
  files.push({ name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` });
  files.push({ name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${list.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` });
  files.push({ name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
  files.push({ name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Times New Roman"/></font><font><b/><sz val="11"/><name val="Times New Roman"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD6E6FB"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>` });
  list.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) }));
  return createZip(files);
}

// ------------------------------------------------------------------ Đọc .xlsx (giá trị)
const unEsc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
function textOf(xml) {
  const out = [];
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xml))) out.push(unEsc(m[1]));
  return out.join('');
}
function colIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readXlsx(buf) {
  const z = readZip(buf);
  const shared = [];
  const sst = z.get('xl/sharedStrings.xml');
  if (sst) {
    const re = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(sst.toString('utf8')))) shared.push(textOf(m[1]));
  }
  const wb = (z.get('xl/workbook.xml') || Buffer.from('')).toString('utf8');
  const rels = (z.get('xl/_rels/workbook.xml.rels') || Buffer.from('')).toString('utf8');
  const relMap = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0]);
    const target = /Target="([^"]+)"/.exec(m[0]);
    if (id && target) relMap[id[1]] = target[1].replace(/^\/?xl\//, '');
  }
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unEsc((/name="([^"]*)"/.exec(m[0]) || [])[1] || 'Sheet');
    const rid = (/r:id="([^"]+)"/.exec(m[0]) || [])[1];
    const target = relMap[rid] || `worksheets/sheet${sheets.length + 1}.xml`;
    const xml = (z.get(`xl/${target}`) || Buffer.from('')).toString('utf8');
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1];
        const inner = cm[2] || '';
        const ref = (/r="([A-Z]+\d+)"/.exec(attrs) || [])[1];
        const t = (/t="([^"]+)"/.exec(attrs) || [])[1];
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let v = '';
        if (t === 's') v = vm ? shared[Number(vm[1])] ?? '' : '';
        else if (t === 'inlineStr') v = textOf(inner);
        else if (t === 'b') v = vm ? vm[1] === '1' : '';
        else v = vm ? unEsc(vm[1]) : '';
        const idx = ref ? colIndex(ref) : row.length;
        row[idx] = v;
      }
      rows.push(Array.from(row, (x) => (x === undefined ? '' : x)));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

/** Số ngày Excel → 'YYYY-MM-DD' (dùng khi nhập dữ liệu có cột ngày). */
function excelSerialToYmd(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  const d = new Date(Math.round((v - 25569) * 86400000));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

module.exports = { buildXlsx, readXlsx, excelSerialToYmd };
