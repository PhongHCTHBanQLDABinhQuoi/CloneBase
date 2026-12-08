'use strict';
/**
 * Biểu mẫu trường động của mẫu quy trình (tương đương Base Workflow):
 *  - Mỗi trường có stage_key (rỗng = trường chung của phiếu, khác rỗng = trường của bước) và io:
 *      input  = thông tin đầu vào, cần có khi phiếu VÀO bước (nhập lúc tạo phiếu / lúc chuyển bước đến),
 *      output = kết quả đầu ra, phải nhập trước khi chuyển KHỎI bước.
 *  - normFields       : chuẩn hóa / kiểm tra định nghĩa trường do người quản trị thiết kế
 *  - validateData     : kiểm tra & làm sạch dữ liệu nhập (toàn bộ hoặc một phần, có/không bắt buộc)
 *  - missingRequired  : các trường bắt buộc còn trống
 *  - formatValue      : hiển thị giá trị dạng chữ (CSV, lịch sử, tìm kiếm)
 *  - parseCsv / parseImportValue : nhập phiếu hàng loạt từ CSV
 *  - copyValue        : sao chép giá trị giữa hai trường khi chuyển tiếp phiếu sang quy trình khác
 */
const { badRequest, normDateTime, unaccent } = require('../../core/http');
const K = require('../requests/fieldkit');

const FIELD_TYPES = {
  text: 'Văn bản ngắn', textarea: 'Đoạn văn bản', richtext: 'Văn bản có định dạng',
  int: 'Số nguyên', float: 'Số thập phân', number: 'Số', currency: 'Tiền tệ (đồng)', money: 'Số tiền (đồng)',
  date: 'Ngày', datetime: 'Ngày giờ', select: 'Chọn một', select_multi: 'Chọn nhiều', checkbox: 'Ô đánh dấu (có/không)',
  user: 'Chọn một người', users: 'Chọn nhiều người', file: 'Tệp đính kèm', title: 'Tiêu đề nhóm (không nhập)',
  table: 'Bảng (nhiều dòng)', formula: 'Công thức (tự tính)', table_ref: 'Từ bảng dữ liệu',
};
const IO_TYPES = { input: 'Đầu vào (cần có khi vào bước)', output: 'Đầu ra (nhập trước khi chuyển bước)' };
const OPS = { '>': 'lớn hơn', '>=': 'từ', '<': 'nhỏ hơn', '<=': 'không quá', '=': 'bằng', '!=': 'khác' };
const COND_TYPES = ['number', 'money', 'currency', 'int', 'float', 'select', 'checkbox', 'formula'];
/** Kiểu không nhập trực tiếp (không lưu giá trị nhập / không kiểm tra bắt buộc). */
const NO_INPUT = ['title', 'formula'];
const RESERVED = ['title', 'description', 'followers', 'file_ids', 'urgent'];
const NUM_TYPES = ['int', 'float', 'number'];
const MONEY_TYPES = ['currency', 'money'];
const ARRAY_TYPES = ['users', 'select_multi', 'file', 'table'];
const MAX_FIELDS = 250;

const normLabel = (s) => unaccent(String(s || '')).replace(/[^a-z0-9]+/g, ' ').trim();

/** Chuẩn hóa định nghĩa trường. stepKeys: Set khóa bước hợp lệ (để kiểm tra stage_key). */
function normFields(list, { stepKeys = null } = {}) {
  if (list === undefined || list === null) return [];
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { throw badRequest('Biểu mẫu không hợp lệ'); } }
  if (!Array.isArray(list)) throw badRequest('Biểu mẫu không hợp lệ');
  if (list.length > MAX_FIELDS) throw badRequest(`Biểu mẫu tối đa ${MAX_FIELDS} trường`);
  const keys = new Set();
  const out = list.map((f, i) => {
    f = f || {};
    const label = String(f.label || '').trim().slice(0, 200);
    if (!label) throw badRequest(`Trường thứ ${i + 1} chưa có tên`);
    const key = String(f.key || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) throw badRequest(`Mã trường của "${label}" không hợp lệ (chữ thường không dấu, số, gạch dưới; bắt đầu bằng chữ)`);
    if (RESERVED.includes(key)) throw badRequest(`Mã trường "${key}" trùng tên dành riêng của hệ thống`);
    if (keys.has(key)) throw badRequest(`Mã trường "${key}" bị trùng`);
    keys.add(key);
    const type = FIELD_TYPES[f.type] ? f.type : 'text';
    const stage = f.stage_key ? String(f.stage_key).trim() : '';
    if (stage && stepKeys && !stepKeys.has(stage)) throw badRequest(`Trường "${label}" gắn với bước không còn tồn tại`);
    const o = { key, label, type, required: NO_INPUT.includes(type) ? false : !!f.required, stage_key: stage, io: stage ? (f.io === 'input' ? 'input' : 'output') : '' };
    if (f.help) o.help = String(f.help).trim().slice(0, 300);
    if (type === 'select' || type === 'select_multi') {
      const raw = Array.isArray(f.options) ? f.options : String(f.options || '').split(/\r?\n/);
      const opts = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))].slice(0, 100);
      if (!opts.length) throw badRequest(`Trường "${label}" cần ít nhất một lựa chọn`);
      o.options = opts;
    }
    if (type === 'table') {
      o.columns = K.normColumns(f.columns, label);
      const mr = Number(f.max_rows);
      if (Number.isInteger(mr) && mr > 0) o.max_rows = Math.min(500, mr);
    }
    if (type === 'formula') {
      o.formula = String(f.formula || '').trim().slice(0, 500);
      if (!o.formula) throw badRequest(`Trường công thức "${label}" chưa có công thức`);
      o.format = f.format === 'money' ? 'money' : 'number';
      const d = Number(f.decimals);
      if (o.format === 'number' && Number.isInteger(d) && d >= 0 && d <= 6) o.decimals = d;
    }
    if (type === 'table_ref') {
      o.table_id = String(f.table_id || '').trim().slice(0, 60);
      if (!o.table_id) throw badRequest(`Trường "${label}" cần chọn bảng dữ liệu nguồn`);
      if (f.table_name) o.table_name = String(f.table_name).slice(0, 200);
    }
    // Bảo mật trường: chỉ người chỉ định hoặc người xử lý các bước chỉ định được xem / sửa giá trị
    if (f.secure && type !== 'title' && type !== 'file') {
      const users = [...new Set((Array.isArray(f.secure.users) ? f.secure.users : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
      const steps = [...new Set((Array.isArray(f.secure.steps) ? f.secure.steps : []).map(String).filter((k) => !stepKeys || stepKeys.has(k)))];
      if (users.length || steps.length) o.secure = { users, steps };
    }
    return o;
  });
  K.checkFormulas(out);
  return out;
}

/** Bổ sung thuộc tính mặc định cho định nghĩa trường lưu từ phiên bản cũ (chưa có stage_key / io). */
function withDefaults(f) {
  const stage = f.stage_key ? String(f.stage_key) : '';
  return { ...f, required: NO_INPUT.includes(f.type) ? false : !!f.required, stage_key: stage, io: stage ? (f.io === 'input' ? 'input' : 'output') : '' };
}

const emptyOf = (f) => (f.type === 'checkbox' ? false : (ARRAY_TYPES.includes(f.type) ? [] : null));
const isEmptyValue = (f, v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (f.type === 'checkbox' && !v);
const userExists = (db, id) => !!db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id);

/** Số kiểu Việt Nam: "1.234,5" → 1234.5; "12,5" → 12.5; "1.500" → 1500; "1.5" → 1.5. */
function parseViNumber(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/\s|đồng|đ|m2|m²/gi, '').trim();
  if (!s) return NaN;
  const hasDot = s.includes('.'); const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (hasComma) {
    s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (hasDot && (s.match(/\./g).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(s))) {
    s = s.replace(/\./g, '');
  }
  return Number(s);
}

/** Làm sạch một giá trị theo kiểu trường; ném lỗi 400 nếu không hợp lệ. Giá trị rỗng → giá trị rỗng của kiểu. */
function cleanValue(f, v, db, opts = {}) {
  if (typeof v === 'string' && f.type !== 'richtext') v = v.trim();
  if (isEmptyValue(f, v)) return emptyOf(f);
  switch (f.type) {
    case 'int': {
      const n = parseViNumber(v);
      if (!Number.isFinite(n) || !Number.isInteger(n)) throw badRequest(`${f.label} phải là số nguyên`);
      if (Math.abs(n) > 1e15) throw badRequest(`${f.label} quá lớn`);
      return n;
    }
    case 'float': case 'number': {
      const n = parseViNumber(v);
      if (!Number.isFinite(n)) throw badRequest(`${f.label} phải là số`);
      if (Math.abs(n) > 1e15) throw badRequest(`${f.label} quá lớn`);
      return n;
    }
    case 'money': case 'currency': {
      const n = typeof v === 'number' ? Math.round(v) : Number(String(v).replace(/[^\d-]/g, ''));
      if (!Number.isFinite(n) || n < 0) throw badRequest(`${f.label} phải là số tiền hợp lệ`);
      if (n > 1e15) throw badRequest(`${f.label} quá lớn`);
      return n;
    }
    case 'date': {
      const s = String(v).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw badRequest(`${f.label} không phải ngày hợp lệ`);
      return s;
    }
    case 'datetime':
      try { return normDateTime(v); } catch { throw badRequest(`${f.label} không phải ngày giờ hợp lệ`); }
    case 'select': {
      const s = String(v);
      if (!(f.options || []).includes(s)) throw badRequest(`${f.label}: lựa chọn “${s}” không hợp lệ`);
      return s;
    }
    case 'select_multi': {
      const arr = [...new Set((Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean))];
      const bad = arr.find((x) => !(f.options || []).includes(x));
      if (bad) throw badRequest(`${f.label}: lựa chọn “${bad}” không hợp lệ`);
      return (f.options || []).filter((o) => arr.includes(o)); // giữ thứ tự cấu hình
    }
    case 'checkbox': return true;
    case 'user': {
      const id = Number(v);
      if (!Number.isInteger(id) || !userExists(db, id)) throw badRequest(`${f.label}: người dùng không tồn tại`);
      return id;
    }
    case 'users': {
      const arr = (Array.isArray(v) ? v : [v]).map(Number).filter(Number.isInteger);
      return [...new Set(arr)].filter((id) => userExists(db, id)).slice(0, 100);
    }
    case 'file': {
      const arr = (Array.isArray(v) ? v : [v]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
      return [...new Set(arr)].slice(0, 50);
    }
    case 'textarea': {
      const s = String(v);
      if (s.length > 20000) throw badRequest(`${f.label} quá dài (tối đa 20.000 ký tự)`);
      return s;
    }
    case 'richtext': {
      // Làm sạch HTML phía máy chủ (danh sách trắng thẻ / thuộc tính)
      const s = K.sanitizeHtml(String(v));
      if (s.length > 100000) throw badRequest(`${f.label} quá dài (tối đa 100.000 ký tự)`);
      return K.htmlToText(s) ? s : null;
    }
    case 'table': return K.cleanTable(f, v, { draft: !!opts.draft });
    case 'table_ref': return K.cleanTableRef(f, v, opts.tables);
    case 'title': case 'formula': return null;
    default: {
      const s = String(v);
      if (s.length > 1000) throw badRequest(`${f.label} tối đa 1.000 ký tự`);
      return s;
    }
  }
}

/**
 * Kiểm tra dữ liệu theo biểu mẫu.
 *  draft   : true/false hoặc hàm (f) → true nếu trường KHÔNG bắt buộc kiểm tra lúc này
 *  partial : chỉ xử lý các khóa có trong input (dùng khi cập nhật một phần)
 *  only    : hàm lọc trường được phép xử lý
 */
function validateData(fields, input, db, { draft = false, partial = false, only = null, tables = null } = {}) {
  if (typeof input === 'string') { try { input = JSON.parse(input); } catch { input = {}; } }
  input = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = {};
  for (const f of fields) {
    if (NO_INPUT.includes(f.type)) continue;
    if (only && !only(f)) continue;
    if (partial && !Object.prototype.hasOwnProperty.call(input, f.key)) continue;
    const skipReq = typeof draft === 'function' ? draft(f) : draft;
    const v = cleanValue(f, input[f.key], db, { tables, draft: skipReq });
    if (isEmptyValue(f, v) && f.required && !skipReq) {
      throw badRequest(f.type === 'checkbox' ? `Cần xác nhận: ${f.label}` : (f.type === 'file' ? `${f.label}: cần đính kèm ít nhất 1 tệp` : (f.type === 'table' ? `${f.label}: cần nhập ít nhất 1 dòng` : `${f.label} là bắt buộc`)));
    }
    out[f.key] = v;
  }
  return out;
}

/** Các trường bắt buộc đang trống. fileAlive(ids) → ids tệp còn tồn tại (để trường tệp đã bị xóa hết tệp được tính là trống). */
function missingRequired(fields, data, { only = null, fileAlive = null } = {}) {
  return fields.filter((f) => {
    if (NO_INPUT.includes(f.type) || !f.required) return false;
    if (only && !only(f)) return false;
    let v = (data || {})[f.key];
    if (f.type === 'file') v = fileAlive ? fileAlive(Array.isArray(v) ? v : []) : v;
    return isEmptyValue(f, v);
  });
}

// ---------------------------------------------------------------------------------------------- Điều kiện (giữ tương thích)
function normCondition(cond, fields, stepName) {
  if (!cond || !cond.field) return null;
  const f = fields.find((x) => x.key === cond.field);
  if (!f || !COND_TYPES.includes(f.type)) throw badRequest(`Điều kiện của bước "${stepName}" phải dựa trên trường số, số tiền, danh sách chọn hoặc ô đánh dấu`);
  const op = String(cond.op || '');
  if (!OPS[op]) throw badRequest(`Toán tử điều kiện của bước "${stepName}" không hợp lệ`);
  let value = cond.value;
  if (NUM_TYPES.includes(f.type) || MONEY_TYPES.includes(f.type)) {
    const s = String(value ?? '').trim();
    value = s === '' ? NaN : (MONEY_TYPES.includes(f.type) ? Number(s.replace(/[^\d-]/g, '')) : Number(s.replace(',', '.')));
    if (!Number.isFinite(value)) throw badRequest(`Giá trị điều kiện của bước "${stepName}" phải là số`);
  } else {
    if (!['=', '!='].includes(op)) throw badRequest(`Điều kiện theo trường "${f.label}" chỉ dùng phép so sánh bằng / khác`);
    if (f.type === 'select') {
      value = String(value ?? '');
      if (!f.options.includes(value)) throw badRequest(`Giá trị điều kiện của bước "${stepName}" không có trong danh sách chọn`);
    } else value = value === true || value === 1 || value === '1' || value === 'true';
  }
  return { field: f.key, op, value };
}
function evalCondition(cond, fields, data) {
  if (!cond || !cond.field) return true;
  const f = fields.find((x) => x.key === cond.field);
  if (!f) return true;
  const v = data ? data[cond.field] : undefined;
  if (NUM_TYPES.includes(f.type) || MONEY_TYPES.includes(f.type)) {
    if (v === null || v === undefined || v === '') return false;
    const a = Number(v); const b = Number(cond.value);
    if (!Number.isFinite(a)) return false;
    switch (cond.op) {
      case '>': return a > b; case '>=': return a >= b; case '<': return a < b; case '<=': return a <= b;
      case '=': return a === b; case '!=': return a !== b; default: return true;
    }
  }
  let a; let b;
  if (f.type === 'checkbox') { a = !!v; b = !!cond.value; } else { a = v === null || v === undefined ? '' : String(v); b = String(cond.value ?? ''); }
  if (cond.op === '=') return a === b;
  if (cond.op === '!=') return a !== b;
  return true;
}

// ---------------------------------------------------------------------------------------------- Hiển thị
const fmtMoney = (n) => `${Number(n).toLocaleString('vi-VN')} đồng`;
function fmtDateVN(s) { if (!s) return ''; const d = String(s); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}${d.length > 10 ? ` ${d.slice(11, 16)}` : ''}`; }
function condText(cond, fields) {
  if (!cond || !cond.field) return '';
  const f = fields.find((x) => x.key === cond.field);
  if (!f) return '';
  let val = cond.value;
  if (MONEY_TYPES.includes(f.type)) val = fmtMoney(val);
  else if (NUM_TYPES.includes(f.type)) val = Number(val).toLocaleString('vi-VN');
  else if (f.type === 'checkbox') val = val ? 'Có' : 'Không';
  return `${f.label} ${OPS[cond.op] || cond.op} ${val}`;
}
function formatValue(f, v, userName = (id) => `#${id}`, fileName = (id) => `#${id}`) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '';
  switch (f.type) {
    case 'money': case 'currency': return fmtMoney(v);
    case 'number': case 'float': case 'int': return Number(v).toLocaleString('vi-VN');
    case 'formula': return f.format === 'money' ? fmtMoney(v) : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: f.decimals ?? 4 });
    case 'table_ref': return v && typeof v === 'object' ? v.label || `#${v.id}` : String(v);
    case 'richtext': return K.htmlToText(v);
    case 'table': {
      const rows = Array.isArray(v) ? v : [];
      const tot = K.tableTotals(f, rows);
      const tt = (f.columns || []).filter((c) => c.total && tot[c.key] !== undefined).map((c) => `${c.label}: ${Number(tot[c.key]).toLocaleString('vi-VN')}`);
      return `${rows.length} dòng${tt.length ? ` (tổng ${tt.join(', ')})` : ''}`;
    }
    case 'date': case 'datetime': return fmtDateVN(v);
    case 'checkbox': return v ? 'Có' : 'Không';
    case 'user': return userName(v);
    case 'users': return (Array.isArray(v) ? v : [v]).map(userName).join(', ');
    case 'select_multi': return (Array.isArray(v) ? v : [v]).join('; ');
    case 'file': return (Array.isArray(v) ? v : [v]).map(fileName).filter(Boolean).join('; ');
    case 'title': return '';
    default: return String(v);
  }
}

// ---------------------------------------------------------------------------------------------- CSV
/** Đọc CSV (UTF-8, có/không BOM), tự nhận dấu phân cách , ; hoặc tab; hỗ trợ ngoặc kép và xuống dòng trong ô. */
function parseCsv(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const firstLine = s.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => { let n = 0; let q = false; for (const c of firstLine) { if (c === '"') q = !q; else if (!q && c === ch) n++; } return n; };
  const cand = [[',', count(',')], [';', count(';')], ['\t', count('\t')]].sort((a, b) => b[1] - a[1]);
  const delim = cand[0][1] > 0 ? cand[0][0] : ',';
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"' && cur === '') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  const headers = (rows.shift() || []).map((h) => h.trim());
  return { headers, rows: rows.map((r) => headers.map((_, i) => (r[i] === undefined ? '' : r[i].trim()))), delimiter: delim };
}

/** Ngày từ CSV: dd/mm/yyyy, d/m/yyyy, dd-mm-yyyy, yyyy-mm-dd (kèm giờ tùy chọn). */
function parseDateText(s, withTime) {
  s = String(s).trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  let y; let mo; let d; let hh = '00'; let mi = '00'; let ss = '00';
  if (m) { d = m[1]; mo = m[2]; y = m[3]; if (m[4]) { hh = m[4]; mi = m[5]; ss = m[6] || '00'; } } else {
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) return null;
    y = m[1]; mo = m[2]; d = m[3]; if (m[4]) { hh = m[4]; mi = m[5]; ss = m[6] || '00'; }
  }
  const p = (x) => String(x).padStart(2, '0');
  const date = `${y}-${p(mo)}-${p(d)}`;
  const dt = new Date(Number(y), Number(mo) - 1, Number(d));
  if (dt.getMonth() !== Number(mo) - 1 || dt.getDate() !== Number(d)) return null;
  return withTime ? `${date} ${p(hh)}:${p(mi)}:${p(ss)}` : date;
}

/** Chuyển chuỗi trong ô CSV thành giá trị thô cho cleanValue. lookupUser(text) → id | null. */
function parseImportValue(f, text, { lookupUser } = {}) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const matchOpt = (x) => {
    const n = normLabel(x);
    const o = (f.options || []).find((op) => normLabel(op) === n);
    if (!o) throw badRequest(`${f.label}: “${x}” không có trong danh sách chọn`);
    return o;
  };
  switch (f.type) {
    case 'select': return matchOpt(s);
    case 'select_multi': return s.split(/[;|\n]/).map((x) => x.trim()).filter(Boolean).map(matchOpt);
    case 'int': case 'float': case 'number': {
      const n = parseViNumber(s);
      if (!Number.isFinite(n)) throw badRequest(`${f.label}: “${s}” không phải số`);
      if (f.type === 'int' && !Number.isInteger(n)) throw badRequest(`${f.label}: “${s}” không phải số nguyên`);
      return n;
    }
    case 'currency': case 'money': {
      // Bỏ đơn vị và phần thập phân (VD "1.234.567,00 đồng" → 1234567)
      const digits = s.replace(/\s|đồng|đ|vnd/gi, '').replace(/[,.]\d{1,2}$/, '').replace(/[^\d]/g, '');
      if (!digits) throw badRequest(`${f.label}: “${s}” không phải số tiền`);
      return Number(digits);
    }
    case 'date': { const d = parseDateText(s, false); if (!d) throw badRequest(`${f.label}: “${s}” không phải ngày (dd/mm/yyyy)`); return d; }
    case 'datetime': { const d = parseDateText(s, true); if (!d) throw badRequest(`${f.label}: “${s}” không phải ngày giờ`); return d; }
    case 'checkbox': return /^(x|có|co|1|true|yes|y|đúng|dung|đã|da)$/i.test(s);
    case 'user': {
      const id = lookupUser ? lookupUser(s) : null;
      if (!id) throw badRequest(`${f.label}: không tìm thấy người dùng “${s}”`);
      return id;
    }
    case 'users': return s.split(/[;|\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
      const id = lookupUser ? lookupUser(x) : null;
      if (!id) throw badRequest(`${f.label}: không tìm thấy người dùng “${x}”`);
      return id;
    });
    case 'file': case 'title': case 'table': case 'formula': case 'table_ref': throw badRequest(`${f.label}: không nhập được từ CSV`);
    case 'richtext': return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\r?\n/g, '<br>');
    default: return s;
  }
}

// ---------------------------------------------------------------------------------------------- Chuyển tiếp
const GROUP = (t) => {
  if (['text', 'textarea', 'richtext'].includes(t)) return 'text';
  if (NUM_TYPES.includes(t) || MONEY_TYPES.includes(t)) return 'num';
  return t;
};
/** Tìm trường nguồn tương ứng trường đích: cùng mã, nếu không có thì cùng tên (không phân biệt dấu, hoa thường). */
function findSource(srcFields, dst) {
  return srcFields.find((f) => f.type !== 'title' && f.key === dst.key)
    || srcFields.find((f) => f.type !== 'title' && normLabel(f.label) === normLabel(dst.label));
}
/** Giá trị sao chép từ trường nguồn sang trường đích (undefined = không sao chép được). Trường tệp xử lý riêng. */
function copyValue(src, dst, v, userName = (id) => `#${id}`) {
  if (isEmptyValue(src, v) || dst.type === 'title' || dst.type === 'file' || src.type === 'file') return undefined;
  if (['table', 'table_ref', 'formula', 'richtext'].includes(src.type) || ['table', 'table_ref', 'formula', 'richtext'].includes(dst.type)) return K.convertValue(src, dst, v, userName);
  const gs = GROUP(src.type); const gd = GROUP(dst.type);
  try {
    if (gd === 'text') {
      const s = gs === 'text' ? String(v) : formatValue(src, v, userName);
      return s ? s.slice(0, dst.type === 'text' ? 1000 : 20000) : undefined;
    }
    if (gd === 'num') {
      if (gs !== 'num') return undefined;
      const n = Number(v);
      if (!Number.isFinite(n)) return undefined;
      return dst.type === 'int' || MONEY_TYPES.includes(dst.type) ? Math.round(n) : n;
    }
    if (dst.type === 'select') {
      const s = Array.isArray(v) ? v[0] : String(v);
      const o = (dst.options || []).find((x) => normLabel(x) === normLabel(s));
      return o === undefined ? undefined : o;
    }
    if (dst.type === 'select_multi') {
      const arr = (Array.isArray(v) ? v : [v]).map((x) => normLabel(x));
      const out = (dst.options || []).filter((o) => arr.includes(normLabel(o)));
      return out.length ? out : undefined;
    }
    if (dst.type === 'date') return ['date', 'datetime'].includes(src.type) ? String(v).slice(0, 10) : undefined;
    if (dst.type === 'datetime') return src.type === 'datetime' ? v : (src.type === 'date' ? `${v} 00:00:00` : undefined);
    if (dst.type === 'checkbox') return src.type === 'checkbox' ? !!v : undefined;
    if (dst.type === 'user') return src.type === 'user' ? v : (src.type === 'users' && v.length ? v[0] : undefined);
    if (dst.type === 'users') return src.type === 'users' ? v : (src.type === 'user' ? [v] : undefined);
  } catch { return undefined; }
  return undefined;
}

module.exports = {
  FIELD_TYPES, IO_TYPES, OPS, COND_TYPES, NUM_TYPES, MONEY_TYPES, MAX_FIELDS, NO_INPUT,
  normFields, withDefaults, validateData, cleanValue, missingRequired, isEmptyValue, emptyOf,
  normCondition, evalCondition, condText, formatValue, fmtMoney, fmtDateVN, normLabel,
  parseCsv, parseImportValue, parseViNumber, findSource, copyValue,
};
