'use strict';
/**
 * Điền mẫu Word (.docx) — không cần thư viện ngoài.
 *   renderDocx(templateBuffer, data) → Buffer (.docx)
 *   listPlaceholders(templateBuffer) → ['ho_ten', 'ngay_ky', '#ds_nhan_vien', ...]
 *
 * Cú pháp trong mẫu Word:
 *   {{ten_bien}}            thay bằng giá trị (chuỗi/số); hỗ trợ đường dẫn a.b; xuống dòng trong giá trị → ngắt dòng Word
 *   {{#ds}} ... {{/ds}}     đặt TRONG MỘT DÒNG BẢNG: dòng đó được lặp cho từng phần tử của mảng data.ds
 *                           (trong dòng lặp dùng {{ten_truong}} của phần tử; không có thì lấy biến ngoài)
 * Word hay tách một biến thành nhiều đoạn định dạng (run); bộ điền tự ghép lại, chỉ phần chứa biến bị gộp định dạng.
 * Biến không có dữ liệu → để trống. Áp dụng cho thân văn bản, đầu trang, chân trang.
 */
const { createZip, readZip } = require('./zip');

const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const unEsc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const T_RE = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)|<w:t(?:\s[^>]*)?\/>/g;

/** Ghép các <w:t> để mỗi {{...}} nằm trọn trong một <w:t>. */
function mergeSplitPlaceholders(xml) {
  const parts = [];
  let last = 0;
  let m;
  T_RE.lastIndex = 0;
  while ((m = T_RE.exec(xml))) {
    parts.push({ kind: 'raw', s: xml.slice(last, m.index) });
    if (m[1]) parts.push({ kind: 't', open: m[1], text: unEsc(m[2]), close: m[3] });
    else parts.push({ kind: 'raw', s: m[0] });
    last = T_RE.lastIndex;
  }
  parts.push({ kind: 'raw', s: xml.slice(last) });

  let holder = null; // phần <w:t> đang giữ một biến chưa đóng
  for (const p of parts) {
    if (p.kind !== 't') continue;
    if (holder) {
      holder.text += p.text;
      p.text = '';
      if (isClosed(holder.text)) holder = null;
      continue;
    }
    if (!isClosed(p.text)) holder = p;
  }
  return parts.map((p) => (p.kind === 'raw' ? p.s : `${p.open.includes('xml:space') ? p.open : p.open.replace('<w:t', '<w:t xml:space="preserve"')}${xmlEsc(p.text)}${p.close}`)).join('');
}
/** true nếu mọi '{{' trong chuỗi đã có '}}' đóng (kể cả trường hợp '{' đơn ở cuối). */
function isClosed(s) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{' && s[i + 1] === '{') { depth++; i++; } else if (s[i] === '}' && s[i + 1] === '}' && depth > 0) { depth--; i++; }
  }
  if (depth > 0) return false;
  return !s.endsWith('{'); // '{' cuối có thể là nửa đầu của '{{' ở đoạn sau
}

function lookup(scopes, key) {
  const path = key.trim().split('.');
  for (const sc of scopes) {
    let v = sc;
    let ok = true;
    for (const k of path) {
      if (v !== null && v !== undefined && Object.prototype.hasOwnProperty.call(Object(v), k)) v = v[k];
      else { ok = false; break; }
    }
    if (ok) return v;
  }
  return undefined;
}

function fmtValue(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Có' : 'Không';
  return String(v);
}

/** Thay {{biến}} trong các <w:t> (đã ghép). Xuống dòng → <w:br/>. */
function replaceVars(xml, scopes) {
  return xml.replace(/(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g, (all, open, inner, close) => {
    if (!inner.includes('{{')) return all;
    const text = unEsc(inner).replace(/\{\{\s*([#/]?)([^{}]*?)\s*\}\}/g, (_, sigil, key) => (sigil ? '' : fmtValue(lookup(scopes, key))));
    const lines = text.split(/\r?\n/);
    const o = open.includes('xml:space') ? open : open.replace('<w:t', '<w:t xml:space="preserve"');
    return lines.map((ln) => `${o}${xmlEsc(ln)}${close}`).join('<w:br/>');
  });
}

/** Lặp dòng bảng chứa {{#ds}}...{{/ds}}. */
function expandRowLoops(xml, scopes) {
  return xml.replace(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g, (row) => {
    const m = /\{\{\s*#\s*([\w.]+)\s*\}\}/.exec(row);
    if (!m) return row;
    const list = lookup(scopes, m[1]);
    if (!Array.isArray(list) || !list.length) return '';
    return list.map((item, i) => replaceVars(row, [{ stt: i + 1, ...(item && typeof item === 'object' ? item : { value: item }) }, ...scopes])).join('');
  });
}

const PART_RE = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

function renderDocx(templateBuffer, data = {}) {
  const files = readZip(templateBuffer);
  if (!files.has('word/document.xml')) throw new Error('Tệp mẫu không phải tài liệu Word (.docx)');
  const scopes = [data];
  const out = [];
  for (const [name, buf] of files) {
    if (PART_RE.test(name)) {
      let xml = mergeSplitPlaceholders(buf.toString('utf8'));
      xml = expandRowLoops(xml, scopes);
      xml = replaceVars(xml, scopes);
      out.push({ name, data: Buffer.from(xml, 'utf8') });
    } else {
      out.push({ name, data: buf });
    }
  }
  // [Content_Types].xml nên đứng đầu gói
  out.sort((a, b) => (a.name === '[Content_Types].xml' ? -1 : b.name === '[Content_Types].xml' ? 1 : 0));
  return createZip(out);
}

function listPlaceholders(templateBuffer) {
  const files = readZip(templateBuffer);
  const keys = new Set();
  for (const [name, buf] of files) {
    if (!PART_RE.test(name)) continue;
    const xml = mergeSplitPlaceholders(buf.toString('utf8'));
    const text = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((x) => unEsc(x[1])).join('\n');
    for (const m of text.matchAll(/\{\{\s*([#/]?)\s*([^{}]*?)\s*\}\}/g)) {
      if (m[1] === '/') continue;
      keys.add((m[1] === '#' ? '#' : '') + m[2].trim());
    }
  }
  return [...keys];
}

/** Đọc chữ thuần của .docx (xem nhanh / tìm kiếm). */
function docxText(buf) {
  const files = readZip(buf);
  const xml = (files.get('word/document.xml') || Buffer.from('')).toString('utf8');
  return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n')
    .replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').split('\n').map((s) => unEsc(s)).join('\n').trim();
}

module.exports = { renderDocx, listPlaceholders, docxText };
