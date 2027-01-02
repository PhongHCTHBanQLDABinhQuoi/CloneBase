// Hợp đồng: BIỂU TRƯNG ĐƠN VỊ (`POST/DELETE /api/admin/logo`, `GET /api/meta/logo`).
//
// Vì sao có tệp này: `GET /api/meta` do Rust phục vụ trả `logoUrl` trỏ `/api/meta/logo`, nhưng
// trước 02/01/2027 chính tuyến ảnh đó còn ở Node. Khi chạy **một tiến trình Rust cho một cơ quan**
// (Cách A) thì đường dẫn ấy 404: trang đăng nhập và đầu trang mất biểu trưng.
import E from '../lib/env.cjs';

let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

/** Đăng nhập lấy cookie thô (cần cho thân multipart, `rawLogin` chỉ gửi JSON). */
async function dangNhap(username, passwords) {
  for (const pw of passwords) {
    const r = await fetch(`${E.BASE}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Requested-With': 'qtdh' },
      body: JSON.stringify({ username, password: pw }),
    });
    if (r.status === 200) {
      for (const c of r.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) return m[1]; }
    }
  }
  throw new Error(`[bieu-trung] không đăng nhập được ${username}`);
}
const goi = (cookie) => async (method, p, body) => {
  const h = { 'X-Requested-With': 'qtdh', Cookie: cookie };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(E.BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : await r.text(), ct, headers: r.headers };
};
async function tai(cookie, name, buf, type = 'image/png') {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  const r = await fetch(`${E.BASE}/api/admin/logo`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: cookie }, body: fd });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : await r.text() };
}

/** Ảnh PNG 1×1 hợp lệ thật (không phải byte ngẫu nhiên — máy chủ dò theo nội dung). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const P = await E.personas();
const ckAdmin = await dangNhap('admin', [E.env.TEST_PW, E.env.ADMIN_PW]);
const ckStaff = await dangNhap(P.staff.username, [E.env.TEST_PW, E.env.DEFAULT_PW]);
const admin = goi(ckAdmin);
const staff = goi(ckStaff);

// Trạng thái ban đầu: nhớ lại để trả về đúng như cũ ở cuối.
const banDau = (await admin('GET', '/api/meta')).data.logoUrl || null;

// ── Ai được đổi ──
let r = await tai(ckStaff, 'logo.png', PNG);
ok(r.status === 403, 'người không có quyền cấu hình thì không đặt được biểu trưng', r.status);
ok((await staff('DELETE', '/api/admin/logo')).status === 403, 'người không có quyền cũng không xóa được biểu trưng');

// ── Đặt biểu trưng ──
r = await tai(ckAdmin, 'logo.png', PNG);
ok(r.status === 200 && typeof r.data.logoUrl === 'string' && r.data.logoUrl.startsWith('/api/meta/logo?v='),
  'đặt biểu trưng: trả đường dẫn kèm mốc sửa', r.data);
const url = r.data.logoUrl;
ok(!/[ :]/.test(url), 'mốc sửa trong đường dẫn không có dấu cách hay dấu hai chấm', url);

r = await admin('GET', '/api/meta');
ok(r.data.logoUrl === url, '/api/meta trả đúng đường dẫn biểu trưng vừa đặt', r.data.logoUrl);

// ── Đọc ảnh: KHÔNG cần đăng nhập (trang đăng nhập cũng hiện biểu trưng) ──
r = await fetch(`${E.BASE}${url}`);
const buf = Buffer.from(await r.arrayBuffer());
ok(r.status === 200, 'đọc biểu trưng không cần đăng nhập', r.status);
ok(r.headers.get('content-type') === 'image/png', 'trả đúng kiểu ảnh theo NỘI DUNG tệp', r.headers.get('content-type'));
ok(buf.length === PNG.length && buf.equals(PNG), 'ảnh trả về đúng bằng ảnh đã tải lên', { gui: PNG.length, nhan: buf.length });
ok((r.headers.get('x-content-type-options') || '') === 'nosniff', 'có X-Content-Type-Options: nosniff', r.headers.get('x-content-type-options'));
ok((r.headers.get('content-security-policy') || '').includes('sandbox'), 'ảnh phục vụ trong hộp cát', r.headers.get('content-security-policy'));

// ── Từ chối tệp không phải ảnh, và tệp quá nặng ──
r = await tai(ckAdmin, 'gia.png', Buffer.from('<html>không phải ảnh</html>'), 'image/png');
ok(r.status === 400, 'tệp khai là PNG nhưng nội dung không phải ảnh thì bị từ chối', { s: r.status, d: r.data });
r = await tai(ckAdmin, 'to.png', Buffer.concat([PNG, Buffer.alloc(1024 * 1024 + 16)]));
ok(r.status === 413 || r.status === 400, 'ảnh quá 1 MB bị từ chối', r.status);
r = await fetch(`${E.BASE}/api/admin/logo`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: ckAdmin, 'content-type': 'multipart/form-data; boundary=xyz' }, body: '--xyz--' });
ok(r.status === 400, 'gửi thân rỗng thì báo chưa chọn tệp', r.status);

// Ảnh hỏng không làm mất ảnh đang dùng.
r = await admin('GET', '/api/meta');
ok(r.data.logoUrl === url, 'tải ảnh hỏng không làm mất biểu trưng đang dùng', r.data.logoUrl);

// ── Thay ảnh: đường dẫn phải ĐỔI, nếu không trình duyệt giữ ảnh cũ trong bộ đệm ──
await new Promise((s) => setTimeout(s, 1100));
r = await tai(ckAdmin, 'logo2.png', PNG);
ok(r.status === 200 && r.data.logoUrl !== url, 'thay biểu trưng thì đường dẫn đổi (bộ đệm trình duyệt)', { cu: url, moi: r.data.logoUrl });
ok((await fetch(`${E.BASE}${r.data.logoUrl}`)).status === 200, 'đọc được biểu trưng mới', r.data.logoUrl);

// ── Xóa: về biểu trưng mặc định ──
r = await admin('DELETE', '/api/admin/logo');
ok(r.status === 200 && r.data.logoUrl === null, 'xóa biểu trưng: trả null', r.data);
ok((await admin('GET', '/api/meta')).data.logoUrl === null, '/api/meta không còn đường dẫn biểu trưng');
ok((await fetch(`${E.BASE}/api/meta/logo`)).status === 404, 'chưa đặt biểu trưng thì ảnh trả 404');

// ── Không đọc được tệp ngoài thư mục biểu trưng ──
for (const q of ['../app.db', 'avatars/u1.png', '..%2Fapp.db']) {
  const res = await fetch(`${E.BASE}/api/meta/logo?v=${encodeURIComponent(q)}`);
  ok(res.status === 404, `tham số lạ (${q}) không mở được tệp khác`, res.status);
}

// Trả hệ thống về đúng trạng thái ban đầu.
if (banDau) await tai(ckAdmin, 'logo-hoan-nguyen.png', PNG);

process.exit(E.report(pass, fail));
