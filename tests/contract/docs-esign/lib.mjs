// Thư viện kiểm thử API dùng chung (nhóm Văn bản – Ký điện tử). Địa chỉ, mật khẩu, đường dẫn lấy từ ../lib/env.cjs
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import E from '../lib/env.cjs';

export { E };
export const require = E.repoRequire;
export const { PDFDocument, StandardFonts } = require('pdf-lib');
export const BASE = E.BASE;
export const DEF_PW = E.env.DEFAULT_PW;
export const NEW_PW = E.env.TEST_PW;
export const ADMIN_PW = E.env.ADMIN_PW;
/** Có đường dẫn CSDL SQLite (DB_PATH) để chạy các phép kiểm phụ thuộc CSDL không. */
export const HAS_DB = !!process.env.DB_PATH;

let pass = 0; let fail = 0; const failures = [];
export function ok(cond, msg, extra) {
  if (cond) { pass++; console.log(`  ✔ ${msg}`); } else { fail++; failures.push(msg); console.log(`  ✘ ${msg}`, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); }
  return !!cond;
}
export const section = (t) => console.log(`\n== ${t}`);
export function summary() {
  console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
  if (failures.length) console.log('Lỗi:\n - ' + failures.join('\n - '));
  E.report(pass, fail);
  return { pass, fail };
}
export const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export class Client {
  constructor(name) { this.name = name; this.cookie = ''; this.pw = DEF_PW; }
  async req(method, path, { json, form, expect } = {}) {
    const headers = { 'X-Requested-With': 'qtdh' };
    if (this.cookie) headers.Cookie = this.cookie;
    let body;
    if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
    else if (form) body = form;
    const res = await fetch(BASE + path, { method, headers, body, redirect: 'manual' });
    const sc = res.headers.get('set-cookie');
    if (sc && sc.includes('qtdh_sid=')) this.cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, json) { return this.req('POST', p, { json: json || {} }); }
  put(p, json) { return this.req('PUT', p, { json: json || {} }); }
  del(p, json) { return this.req('DELETE', p, { json: json || {} }); }
  async login(username, pw) {
    this.username = username;
    const tries = pw ? [pw, NEW_PW] : [this.pw, NEW_PW];
    let r;
    for (const p of tries) { r = await this.post('/api/auth/login', { username, password: p }); if (r.status === 200) { this.pw = p; break; } }
    if (r.status !== 200) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.data)}`);
    this.user = r.data.user || r.data; // Node: {user}, cổng Rust: phẳng
    if (this.user.must_change_password) {
      const c = await this.post('/api/auth/change-password', { old_password: this.pw, new_password: NEW_PW });
      if (c.status !== 200) throw new Error(`change pw ${username}: ${JSON.stringify(c.data)}`);
      this.pw = NEW_PW;
    }
    return this;
  }
  async upload(buf, name, type = 'application/pdf', extra = {}) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(extra)) fd.append(k, String(v));
    fd.append('files', new Blob([buf], { type }), name);
    const r = await this.req('POST', '/api/files', { form: fd });
    return r;
  }
}

export async function makePdf(title0, pages = 2) {
  const title = String(title0).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^ -~]/g, '?');
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([595.28, 841.89]);
    p.drawText(`${title} - trang ${i}/${pages}`, { x: 60, y: 780, size: 16, font: f });
    for (let k = 0; k < 15; k++) p.drawText(`Noi dung thu nghiem dong ${k + 1}`, { x: 60, y: 740 - k * 18, size: 11, font: f });
  }
  return Buffer.from(await doc.save());
}
let pdfjs = null;
/** Trích chữ trong PDF (pdfjs-dist bản legacy cho Node). */
export async function pdfText(buf) {
  if (!pdfjs) pdfjs = await import(pathToFileURL(E.repoPath('node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i); const tc = await pg.getTextContent(); out.push(tc.items.map((x) => x.str).join(' ')); }
  return { pages: doc.numPages, text: out.join('\n').replace(/\s+/g, ' ') };
}
// 1x1 PNG đỏ (ảnh scan giả lập) và PNG chữ ký
export const PNG_1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
export async function sigPng(text) {
  const QRCode = require('qrcode');
  return QRCode.toDataURL(text, { width: 240, margin: 1, color: { dark: '#0b2a8aff', light: '#ffffff00' } });
}
