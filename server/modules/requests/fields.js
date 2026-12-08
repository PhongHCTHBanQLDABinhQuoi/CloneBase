'use strict';
/**
 * Biểu mẫu trường động (dùng cho loại đề xuất):
 *  - normFields     : chuẩn hóa / kiểm tra định nghĩa trường do người quản trị thiết kế
 *  - validateData   : kiểm tra & làm sạch dữ liệu người dùng nhập theo biểu mẫu
 *  - evalCondition  : đánh giá điều kiện áp dụng bước duyệt (vd: du_toan > 50000000)
 *  - formatValue    : hiển thị giá trị dạng chữ (CSV, lịch sử, tìm kiếm, mẫu in)
 * Kiểu trường mở rộng (đợt 3): tiêu đề nhóm, bảng (cột tự định nghĩa, dòng tổng), công thức, nhiều tệp,
 * văn bản có định dạng, "Từ bảng dữ liệu"; trường dành riêng cho người duyệt (approver_step).
 */
const { badRequest, normDateTime } = require('../../core/http');
const K = require('./fieldkit');

const FIELD_TYPES = {
  text: 'Văn bản ngắn', textarea: 'Đoạn văn bản', richtext: 'Văn bản có định dạng', number: 'Số', money: 'Số tiền (đồng, kèm bằng chữ)',
  formula: 'Công thức (tự tính)', date: 'Ngày', datetime: 'Ngày giờ', select: 'Danh sách chọn', checkbox: 'Ô đánh dấu (có/không)',
  user: 'Chọn một người', users: 'Chọn nhiều người', table: 'Bảng (nhiều dòng)', files: 'Nhiều tệp đính kèm',
  table_ref: 'Từ bảng dữ liệu', title: 'Tiêu đề nhóm (không nhập)',
};
const OPS = { '>': 'lớn hơn', '>=': 'từ', '<': 'nhỏ hơn', '<=': 'không quá', '=': 'bằng', '!=': 'khác' };
const COND_TYPES = ['number', 'money', 'select', 'checkbox', 'formula'];
/** Kiểu không có giá trị nhập (không lưu / không kiểm tra bắt buộc). */
const NO_INPUT = ['title', 'formula'];

function normFields(list) {
  if (list === undefined || list === null) return [];
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { throw badRequest('Biểu mẫu không hợp lệ'); } }
  if (!Array.isArray(list)) throw badRequest('Biểu mẫu không hợp lệ');
  if (list.length > 80) throw badRequest('Biểu mẫu tối đa 80 trường');
  const keys = new Set();
  let n = 0;
  const out = list.map((f, i) => {
    f = f || {};
    const label = String(f.label || '').trim().slice(0, 200);
    if (!label) throw badRequest(`Trường thứ ${i + 1} chưa có tên`);
    const type = FIELD_TYPES[f.type] ? f.type : 'text';
    let key = String(f.key || '').trim().toLowerCase();
    if (type === 'title' && !key) key = `tieu_de_nhom_${++n}`;
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) throw badRequest(`Mã trường của "${label}" không hợp lệ (chữ thường không dấu, số, gạch dưới; bắt đầu bằng chữ)`);
    if (['title', 'followers', 'file_ids', 'urgent'].includes(key)) throw badRequest(`Mã trường "${key}" trùng tên dành riêng của hệ thống`);
    if (keys.has(key)) throw badRequest(`Mã trường "${key}" bị trùng`);
    keys.add(key);
    const o = { key, label, type, required: NO_INPUT.includes(type) ? false : !!f.required };
    if (f.help) o.help = String(f.help).trim().slice(0, 300);
    if (type === 'select') {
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
    // Trường dành riêng cho người duyệt: điền khi duyệt ở bước chỉ định (mã bước)
    if (f.approver_step && type !== 'title') {
      const s = String(f.approver_step).trim();
      if (!/^[a-z0-9_]{1,40}$/i.test(s)) throw badRequest(`Trường "${label}": bước duyệt chỉ định không hợp lệ`);
      o.approver_step = s;
    }
    return o;
  });
  K.checkFormulas(out);
  return out;
}

const userExists = (db, id) => !!db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id);

/** Làm sạch một giá trị theo kiểu trường (giá trị rỗng → giá trị rỗng của kiểu). */
function cleanValue(f, v, db, opts = {}) {
  if (typeof v === 'string' && f.type !== 'richtext') v = v.trim();
  const isEmpty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (f.type === 'checkbox' && !v);
  if (isEmpty) return f.type === 'checkbox' ? false : (['users', 'files', 'table'].includes(f.type) ? [] : null);
  switch (f.type) {
    case 'number': {
      const n = K.parseViNumber(v);
      if (!Number.isFinite(n)) throw badRequest(`${f.label} phải là số`);
      if (Math.abs(n) > 1e15) throw badRequest(`${f.label} quá lớn`);
      return n;
    }
    case 'money': {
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
      if (!(f.options || []).includes(s)) throw badRequest(`${f.label}: lựa chọn không hợp lệ`);
      return s;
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
    case 'files': {
      const ids = [...new Set((Array.isArray(v) ? v : [v]).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
      if (opts.checkFiles) opts.checkFiles(ids, f);
      return ids;
    }
    case 'table': return K.cleanTable(f, v, { draft: !!opts.draft });
    case 'table_ref': return K.cleanTableRef(f, v, opts.tables);
    case 'richtext': {
      const s = K.sanitizeHtml(v);
      if (s.length > 100000) throw badRequest(`${f.label} quá dài`);
      return K.htmlToText(s) ? s : null;
    }
    case 'textarea': {
      const s = String(v);
      if (s.length > 20000) throw badRequest(`${f.label} quá dài (tối đa 20.000 ký tự)`);
      return s;
    }
    default: {
      const s = String(v);
      if (s.length > 1000) throw badRequest(`${f.label} tối đa 1.000 ký tự`);
      return s;
    }
  }
}

/**
 * Kiểm tra dữ liệu theo biểu mẫu. Tùy chọn:
 *  draft       : chưa bắt buộc các trường required
 *  only(f)     : chỉ xử lý trường thỏa (mặc định: bỏ trường dành cho người duyệt)
 *  tables      : ctx.tablesService (kiểm tra trường "Từ bảng dữ liệu")
 *  checkFiles  : (ids, f) → kiểm tra quyền dùng tệp của trường nhiều tệp
 *  base        : dữ liệu cũ (giữ giá trị trường không xử lý, ví dụ trường của người duyệt) — dùng để tính công thức
 * Trả về dữ liệu đã làm sạch (kể cả trường công thức đã tính).
 */
function validateData(fields, input, db, opts = {}) {
  const { draft = false, only = (f) => !f.approver_step, base = null } = opts;
  if (typeof input === 'string') { try { input = JSON.parse(input); } catch { input = {}; } }
  input = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = {};
  if (base && typeof base === 'object') for (const f of fields) if (!NO_INPUT.includes(f.type) && !only(f) && base[f.key] !== undefined) out[f.key] = base[f.key];
  for (const f of fields) {
    if (NO_INPUT.includes(f.type)) continue;
    if (!only(f)) continue;
    const v = cleanValue(f, input[f.key], db, { ...opts, draft });
    const empty = v === null || v === false || (Array.isArray(v) && !v.length);
    if (empty && f.required && !draft) {
      if (f.type === 'checkbox') throw badRequest(`Cần xác nhận: ${f.label}`);
      if (f.type === 'files') throw badRequest(`${f.label}: cần đính kèm ít nhất 1 tệp`);
      if (f.type === 'table') throw badRequest(`${f.label}: cần nhập ít nhất 1 dòng`);
      throw badRequest(`${f.label} là bắt buộc`);
    }
    out[f.key] = v;
  }
  K.computeFormulas(fields, out);
  return out;
}

/** Chuẩn hóa điều kiện bước duyệt { field, op, value } dựa trên biểu mẫu. */
function normCondition(cond, fields, stepName) {
  if (!cond || !cond.field) return null;
  const f = fields.find((x) => x.key === cond.field);
  if (!f || !COND_TYPES.includes(f.type)) throw badRequest(`Điều kiện của bước "${stepName}" phải dựa trên trường số, số tiền, công thức, danh sách chọn hoặc ô đánh dấu`);
  const op = String(cond.op || '');
  if (!OPS[op]) throw badRequest(`Toán tử điều kiện của bước "${stepName}" không hợp lệ`);
  let value = cond.value;
  if (['number', 'money', 'formula'].includes(f.type)) {
    const s = String(value ?? '').trim();
    value = s === '' ? NaN : (f.type === 'money' || (f.type === 'formula' && f.format === 'money') ? Number(s.replace(/[^\d-]/g, '')) : Number(s.replace(',', '.')));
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
  if (!f) return true; // trường đã bị xóa khỏi biểu mẫu → bỏ qua điều kiện
  const v = data ? data[cond.field] : undefined;
  if (['number', 'money', 'formula'].includes(f.type)) {
    // Trường số để trống được coi là 0 (như Base: "không vượt" ngưỡng khi không nhập chi phí)
    const a = v === null || v === undefined || v === '' ? 0 : Number(v); const b = Number(cond.value);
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

const fmtMoney = (n) => `${Number(n).toLocaleString('vi-VN')} đồng`;
function fmtDateVN(s) { if (!s) return ''; const d = String(s); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}${d.length > 10 ? ` ${d.slice(11, 16)}` : ''}`; }

function condText(cond, fields) {
  if (!cond || !cond.field) return '';
  const f = fields.find((x) => x.key === cond.field);
  if (!f) return '';
  let val = cond.value;
  if (f.type === 'money' || (f.type === 'formula' && f.format === 'money')) val = fmtMoney(val);
  else if (f.type === 'number' || f.type === 'formula') val = Number(val).toLocaleString('vi-VN');
  else if (f.type === 'checkbox') val = val ? 'Có' : 'Không';
  return `${f.label} ${OPS[cond.op] || cond.op} ${val}`;
}

/** Giá trị một ô bảng dạng chữ. */
function cellText(c, v) {
  if (v === null || v === undefined || v === '') return '';
  if (c.type === 'money') return Number(v).toLocaleString('vi-VN');
  if (c.type === 'number') return Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  if (c.type === 'date') return fmtDateVN(v);
  return String(v);
}

function formatValue(f, v, userName = (id) => `#${id}`, fileName = (id) => `#${id}`) {
  if (f.type === 'title') return '';
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '';
  switch (f.type) {
    case 'money': return fmtMoney(v);
    case 'number': return Number(v).toLocaleString('vi-VN');
    case 'formula': return f.format === 'money' ? fmtMoney(v) : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: f.decimals ?? 4 });
    case 'date': case 'datetime': return fmtDateVN(v);
    case 'checkbox': return v ? 'Có' : 'Không';
    case 'user': return userName(v);
    case 'users': return (Array.isArray(v) ? v : [v]).map(userName).join(', ');
    case 'files': return (Array.isArray(v) ? v : [v]).map(fileName).filter(Boolean).join('; ');
    case 'table_ref': return v && typeof v === 'object' ? v.label || `#${v.id}` : String(v);
    case 'richtext': return K.htmlToText(v);
    case 'table': {
      const rows = Array.isArray(v) ? v : [];
      const tot = K.tableTotals(f, rows);
      const tt = (f.columns || []).filter((c) => c.total && tot[c.key] !== undefined).map((c) => `${c.label}: ${cellText(c, tot[c.key])}`);
      return `${rows.length} dòng${tt.length ? ` (tổng ${tt.join(', ')})` : ''}`;
    }
    default: return String(v);
  }
}

module.exports = { FIELD_TYPES, OPS, COND_TYPES, NO_INPUT, normFields, validateData, cleanValue, normCondition, evalCondition, condText, formatValue, fmtMoney, fmtDateVN, cellText };
