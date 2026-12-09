'use strict';
/**
 * Tiện ích HTTP dùng chung: lỗi có mã, kiểm tra dữ liệu đầu vào, phân trang, thời gian.
 */

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
const badRequest = (msg, details) => new HttpError(400, msg || 'Dữ liệu không hợp lệ', details);
const forbidden = (msg) => new HttpError(403, msg || 'Bạn không có quyền thực hiện thao tác này');
const notFound = (msg) => new HttpError(404, msg || 'Không tìm thấy dữ liệu');
const conflict = (msg) => new HttpError(409, msg || 'Dữ liệu bị xung đột');

const pad = (n) => String(n).padStart(2, '0');
/** Thời gian địa phương dạng 'YYYY-MM-DD HH:MM:SS' (thống nhất toàn hệ thống). */
function now(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function today(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Chuẩn hóa chuỗi ngày/giờ người dùng gửi lên về dạng địa phương. */
function normDateTime(v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const [d, t] = s.split(/[T ]/);
    return `${d} ${t.length === 5 ? t + ':00' : t}`;
  }
  const dt = new Date(s);
  if (isNaN(dt)) throw badRequest(`Ngày giờ không hợp lệ: ${s}`);
  return now(dt);
}

/**
 * Kiểm tra & làm sạch dữ liệu theo lược đồ đơn giản.
 * schema: { field: { type: 'string'|'int'|'number'|'bool'|'date'|'datetime'|'array'|'json'|'enum',
 *                    required, max, min, values, default, trim } }
 * Chỉ trả về các trường có trong schema (chống gán trường trái phép).
 */
function validate(body, schema, { partial = false } = {}) {
  body = body || {};
  const out = {};
  const errors = {};
  for (const [key, rule] of Object.entries(schema)) {
    let v = body[key];
    const present = v !== undefined;
    if (!present) {
      if (partial) continue;
      if (rule.default !== undefined) { out[key] = typeof rule.default === 'function' ? rule.default() : rule.default; continue; }
      if (rule.required) { errors[key] = `${rule.label || key} là bắt buộc`; continue; }
      continue;
    }
    if (v === '' && rule.type !== 'string') v = null;
    if (v === null) {
      if (rule.required) errors[key] = `${rule.label || key} là bắt buộc`;
      else out[key] = null;
      continue;
    }
    try {
      switch (rule.type || 'string') {
        case 'string': {
          v = String(v);
          if (rule.trim !== false) v = v.trim();
          if (rule.required && !v) throw new Error(`${rule.label || key} là bắt buộc`);
          if (rule.max && v.length > rule.max) throw new Error(`${rule.label || key} tối đa ${rule.max} ký tự`);
          if (rule.pattern && v && !rule.pattern.test(v)) throw new Error(`${rule.label || key} không đúng định dạng`);
          break;
        }
        case 'int': {
          const n = Number(v);
          if (!Number.isInteger(n)) throw new Error(`${rule.label || key} phải là số nguyên`);
          if (rule.min !== undefined && n < rule.min) throw new Error(`${rule.label || key} tối thiểu ${rule.min}`);
          if (rule.max !== undefined && n > rule.max) throw new Error(`${rule.label || key} tối đa ${rule.max}`);
          v = n; break;
        }
        case 'number': {
          const n = Number(v);
          if (!Number.isFinite(n)) throw new Error(`${rule.label || key} phải là số`);
          if (rule.min !== undefined && n < rule.min) throw new Error(`${rule.label || key} tối thiểu ${rule.min}`);
          if (rule.max !== undefined && n > rule.max) throw new Error(`${rule.label || key} tối đa ${rule.max}`);
          v = n; break;
        }
        case 'bool': v = v === true || v === 1 || v === '1' || v === 'true' || v === 'on' ? 1 : 0; break;
        case 'date': {
          v = String(v).slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${rule.label || key} không phải ngày hợp lệ`);
          break;
        }
        case 'datetime': v = normDateTime(v); break;
        case 'enum':
          if (!rule.values.includes(v)) throw new Error(`${rule.label || key} không hợp lệ`);
          break;
        case 'array':
          if (!Array.isArray(v)) throw new Error(`${rule.label || key} phải là danh sách`);
          if (rule.of === 'int') v = v.map(Number).filter(Number.isInteger);
          break;
        case 'json':
          if (typeof v === 'string') { try { v = JSON.parse(v); } catch { throw new Error(`${rule.label || key} không hợp lệ`); } }
          break;
        default: break;
      }
      out[key] = v;
    } catch (e) {
      errors[key] = e.message;
    }
  }
  if (Object.keys(errors).length) throw badRequest(Object.values(errors)[0], errors);
  return out;
}

/** Bọc handler async để chuyển lỗi về middleware xử lý lỗi. */
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Lấy tham số phân trang từ query. */
function paging(query, defSize = 50, maxSize = 500) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const size = Math.min(maxSize, Math.max(1, parseInt(query.size, 10) || defSize));
  return { page, size, offset: (page - 1) * size, limit: size };
}

const toInt = (v) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) ? n : null;
};

/** Chuyển chuỗi thành dạng không dấu, chữ thường — dùng cho tìm kiếm. */
function unaccent(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

/**
 * Xuất CSV (UTF-8 BOM) để mở bằng Excel.
 * Thêm ?format=xlsx vào địa chỉ xuất (mọi route dùng sendCsv) để nhận tệp Excel .xlsx thật.
 * Route chỉ gọi sendCsv khi format=csv: thêm ?as=xlsx (giữ format=csv) — giao diện lõi (ui.js download/exportFile) dùng cách này.
 */
function sendCsv(res, filename, columns, rows) {
  const q = (res.req && res.req.query) || {};
  if (q.format === 'xlsx' || q.as === 'xlsx') {
    const { buildXlsx } = require('../lib/xlsx');
    const name = String(filename || 'du-lieu').replace(/\.csv$/i, '') + '.xlsx';
    const buf = buildXlsx([{ name: name.replace(/\.xlsx$/i, '').slice(0, 31), columns, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    return res.send(buf);
  }
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // Chống chèn công thức khi mở bằng Excel (=, +, -, @, tab, CR) — trừ số thuần
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send('﻿' + lines.join('\r\n'));
}

module.exports = {
  HttpError, badRequest, forbidden, notFound, conflict,
  validate, ah, paging, toInt, now, today, normDateTime, unaccent, sendCsv,
};
