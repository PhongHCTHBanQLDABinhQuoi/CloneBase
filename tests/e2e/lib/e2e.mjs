// Thư viện dùng chung cho bộ kiểm thử đầu-cuối (tests/e2e).
//
// Các tệp kiểm thử trong circuits/ lấy địa chỉ máy chủ, mật khẩu, bản đồ tài khoản từ BIẾN MÔI TRƯỜNG do
// run.mjs đặt khi khởi động bản mẫu riêng:
//   E2E_BASE   địa chỉ gateway Rust của bản mẫu (vd. http://127.0.0.1:8190)
//   E2E_DB     đường dẫn app.db của bản mẫu (đọc trạng thái cuối bằng node:sqlite)
//   E2E_PW     mật khẩu CHUNG của 16 tài khoản giả sau khi "kích hoạt" (đổi mật khẩu lần đầu)
//   E2E_ADMIN_PW  mật khẩu tài khoản admin của bản mẫu
//   E2E_CTX    JSON { users: {username:{id,department_id,full_name,roles}}, depts: {code:id} }
//
// KHÔNG gắn cứng mật khẩu / tên thật / PII trong tệp. Dữ liệu kiểm thử là dữ liệu GIẢ do chính nó tạo.
import { DatabaseSync } from 'node:sqlite';
import zlib from 'node:zlib';

const BASE = (process.env.E2E_BASE || '').replace(/\/+$/, '');
const DB = process.env.E2E_DB || '';
const USER_PW = process.env.E2E_PW || '';
const ADMIN_PW = process.env.E2E_ADMIN_PW || '';
let CTX = { users: {}, depts: {} };
try { CTX = JSON.parse(process.env.E2E_CTX || '{}'); } catch { /* để rỗng */ }
if (!BASE) throw new Error('[e2e] thiếu E2E_BASE — hãy chạy qua tests/e2e/run.mjs');

export const ctx = CTX;
export const uid = (username) => {
  const u = CTX.users[username];
  if (!u) throw new Error(`[e2e] không thấy tài khoản giả "${username}" trong E2E_CTX`);
  return u.id;
};
export const did = (code) => {
  const d = CTX.depts[code];
  if (!d) throw new Error(`[e2e] không thấy phòng "${code}" trong E2E_CTX`);
  return d;
};
export const fullName = (username) => (CTX.users[username] || {}).full_name || username;
export const usernameOf = (id) => Object.keys(CTX.users).find((u) => CTX.users[u].id === Number(id)) || null;

// ---------------------------------------------------------------- HTTP client (một cookie-jar cho mỗi vai)
export function makeClient(label = '') {
  let cookie = '';
  const call = async (method, p, body) => {
    const h = { 'X-Requested-With': 'qtdh' };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const url = BASE + (p.startsWith('/api') ? p : '/api' + p);
    const res = await fetch(url, { method, headers: h, body: payload });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const ctype = res.headers.get('content-type') || '';
    const data = ctype.includes('json') ? await res.json().catch(() => null) : await res.text();
    return { status: res.status, data, label, route: `${method} ${p}` };
  };
  return {
    label,
    id: null,
    get: (p) => call('GET', p, undefined),
    post: (p, b) => call('POST', p, b),
    put: (p, b) => call('PUT', p, b),
    del: (p, b) => call('DELETE', p, b),
    async login(username, password) {
      const r = await call('POST', '/auth/login', { username, password });
      if (r.status !== 200) throw new Error(`[e2e] đăng nhập ${username} thất bại: ${r.status} ${msgOf(r)}`);
      const u = (r.data && r.data.user) || r.data || {};
      this.id = u.id; this.full_name = u.full_name; this.username = username;
      this.is_admin = !!u.is_admin; this.roles = u.roles || u.perms || [];
      return this;
    },
    // Tải một tệp nhỏ lên /api/files → trả id tệp.
    async upload(name, content, mime = 'text/plain', entity = null, entityId = null) {
      const fd = new FormData();
      if (entity) { fd.append('entity', entity); fd.append('entity_id', String(entityId)); }
      const blob = typeof content === 'string' ? new Blob([content], { type: mime }) : new Blob([content], { type: mime });
      fd.append('files', blob, name);
      const r = await call('POST', '/files', fd);
      if (r.status >= 400) throw new Error(`[e2e] tải tệp lên thất bại: ${r.status} ${msgOf(r)}`);
      const d = r.data;
      return Array.isArray(d) ? d[0].id : (d.items ? d.items[0].id : d.id);
    },
  };
}

// Đăng nhập theo vai (admin dùng mật khẩu riêng; 16 tài khoản giả dùng chung E2E_PW).
export async function actor(username) {
  const cl = makeClient(username);
  await cl.login(username, username === 'admin' ? ADMIN_PW : USER_PW);
  return cl;
}

// ---------------------------------------------------------------- Trích thông điệp lỗi của máy chủ
export function msgOf(r) {
  const d = r && r.data;
  if (d == null) return '';
  if (typeof d === 'string') return d;
  return d.message || d.error || d.msg || d.detail || d.title || JSON.stringify(d);
}

// Một ca thuận: BẮT BUỘC thành công; ném lỗi (dừng mạch) nếu máy chủ trả ≥400.
export function must(r, what) {
  if (!r || r.status >= 400) throw new Error(`[e2e] bước THUẬN hỏng — ${what}: ${r ? r.status : '?'} ${msgOf(r)}`);
  return r.data;
}

// ---------------------------------------------------------------- Kiểm "ca NGHỊCH bị chặn"
// Trả { blocked, status, message, humane, reason }. KHÔNG tự sửa test cho xanh: tệp kiểm thử assert
// blocked === true; nếu máy chủ KHÔNG chặn (2xx) thì đây là LỖ QUYỀN, assert sẽ đỏ và báo cáo nêu rõ.
const BLOCK_CODES = new Set([400, 401, 403, 404, 405, 409, 410, 422, 423]);
export function checkBlocked(r) {
  const status = r ? r.status : 0;
  const blocked = BLOCK_CODES.has(status);
  const message = msgOf(r);
  // "dễ hiểu" = có câu chữ cho người đọc, không phải trang stack/panic/mã trần.
  const looksLikeTrace = /\bpanic\b|\bunwrap\b|\bat [A-Za-z0-9_$.]+ \(|stack backtrace|thread '|RUST_BACKTRACE/i.test(message);
  const hasLetters = /[A-Za-zÀ-ỹ]/.test(message);
  const hasSpace = /\s/.test(message.trim());
  const humane = blocked && !!message && message.length >= 6 && hasLetters && hasSpace && !looksLikeTrace;
  let reason = '';
  if (!blocked) reason = status >= 200 && status < 300 ? `KHÔNG BỊ CHẶN (${status}) — nghi lỗ quyền` : `mã lạ ${status}`;
  else if (!humane) reason = `bị chặn (${status}) nhưng thông báo khó hiểu: ${JSON.stringify(message).slice(0, 160)}`;
  return { blocked, status, message, humane, reason };
}

// ---------------------------------------------------------------- Đọc trạng thái cuối trong CSDL
let _db = null;
export function db() {
  if (!DB) throw new Error('[e2e] thiếu E2E_DB — không đọc được trạng thái cuối trong CSDL');
  if (!_db) _db = new DatabaseSync(DB, { readOnly: true });
  return _db;
}
export function dbGet(sql, ...params) { return db().prepare(sql).get(...params); }
export function dbAll(sql, ...params) { return db().prepare(sql).all(...params); }
export function dbVal(sql, ...params) {
  const row = dbGet(sql, ...params);
  if (!row) return undefined;
  return Object.values(row)[0];
}

// ---------------------------------------------------------------- Ngày tháng (dữ liệu giả)
const today = new Date();
export const YEAR = today.getFullYear();
export const d = (off = 0) => { const x = new Date(today); x.setDate(x.getDate() + off); return x.toISOString().slice(0, 10); };
export const dt = (off, hhmm = '08:00') => `${d(off)} ${hhmm}`;
export const dWork = (off) => {
  const x = new Date(today); x.setDate(x.getDate() + off);
  while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1);
  return x.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------- Điền biểu mẫu GIẢ theo kiểu từng trường
export function fillFields(fields, { creatorId, seq = 1 } = {}) {
  const data = {};
  for (const f of fields || []) {
    if (!f || !f.key) continue;
    if (f.type === 'formula' || f.type === 'title') continue;
    if (f.approver_step) continue;
    switch (f.type) {
      case 'text': data[f.key] = `${f.label || 'Noi dung'} mau ${seq}`; break;
      case 'textarea': data[f.key] = `Noi dung mau ${seq}: du lieu gia de kiem thu dau-cuoi, khong co gia tri phap ly.`; break;
      case 'richtext': data[f.key] = `<p>Noi dung mau <b>${seq}</b> — du lieu gia.</p>`; break;
      case 'number': case 'int': data[f.key] = 10 + seq; break;
      case 'float': case 'decimal': data[f.key] = 10.5 + seq; break;
      case 'money': case 'currency': data[f.key] = 1000000 * (seq + 1); break;
      case 'date': data[f.key] = d(-seq); break;
      case 'datetime': data[f.key] = dt(-seq, '09:00'); break;
      case 'select': data[f.key] = (f.options || [])[0] ?? null; break;
      case 'select_multi': case 'multiselect': data[f.key] = (f.options || []).slice(0, 1); break;
      case 'checkbox': data[f.key] = true; break;
      case 'user': data[f.key] = creatorId; break;
      case 'users': data[f.key] = [creatorId]; break;
      case 'table': data[f.key] = [Object.fromEntries((f.columns || []).map((c) => [c.key,
        c.type === 'money' || c.type === 'number' ? 1000000 : c.type === 'date' ? d(0) : c.type === 'select' ? (c.options || [])[0] ?? '' : `Hang muc mau ${seq}`]))]; break;
      default: break;
    }
    if (data[f.key] === null || data[f.key] === undefined) delete data[f.key];
  }
  return data;
}

// ---------------------------------------------------------------- PDF + ảnh chữ ký GIẢ (trình ký điện tử)
export async function tinyPdf(title) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  const plain = String(title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  page.drawText(plain, { x: 60, y: 760, size: 14, font });
  page.drawText('Du lieu gia - kiem thu dau-cuoi - khong dung cho viec that.', { x: 60, y: 730, size: 11, font });
  return Buffer.from(await pdf.save());
}
export function signaturePng() {
  const W = 240, H = 80;
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    const off = y * (1 + W * 4); raw[off] = 0;
    for (let x = 0; x < W; x++) {
      const i = off + 1 + x * 4;
      const ink = Math.abs(y - Math.round(H / 2 + Math.sin(x / 14) * 18)) < 3;
      raw[i] = 0; raw[i + 1] = 0; raw[i + 2] = 0; raw[i + 3] = ink ? 255 : 0;
    }
  }
  const tbl = [...Array(256)].map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = tbl[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const cc = Buffer.alloc(4); cc.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, cc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}
