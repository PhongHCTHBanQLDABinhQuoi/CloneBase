// Dòng 473 — đăng nhập một lần (SSO) qua OpenID Connect.
//
// Bộ kiểm dựng một NHÀ CUNG CẤP GIẢ chạy ngay trên máy (http, cổng tự chọn): có tuyến đổi phiếu và
// tuyến đọc định danh, đúng như một máy chủ OIDC thật ở hai bước đó. Nhờ vậy kiểm được trọn vòng mà
// không cần định danh thành phố — thứ phải chờ cơ quan cấp trên mở.
//
// Chỉ cổng Rust. Dò bằng `GET /api/auth/sso/providers`, KHÔNG phải thứ đang thử sâu bên dưới.
import http from 'node:http';
import E from '../lib/env.cjs';

const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const P = await E.personas();
let pass = 0; let fail = 0; const fails = [];
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; fails.push(msg); console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };

function client() {
  let cookie = '';
  const c = async (method, p, body, headers = {}) => {
    const h = { 'X-Requested-With': 'qtdh', ...headers };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, loc: res.headers.get('location') || '', setCookie: sc || '', cookie };
  };
  c.get = (p) => c('GET', p); c.post = (p, b) => c('POST', p, b || {});
  c.put = (p, b) => c('PUT', p, b || {}); c.del = (p) => c('DELETE', p);
  c.dat = (v) => { cookie = v; };
  return c;
}
// Mật khẩu của bộ gieo có thể đã bị đổi ở bộ kiểm chạy trước, nên thử lần lượt như các bộ khác.
async function login(u, ...pws) {
  for (const pw of [...pws, E.env.TEST_PW, E.env.DEFAULT_PW, E.env.ADMIN_PW].filter(Boolean)) {
    const c = client();
    const r = await c.post('/api/auth/login', { username: u, password: pw });
    if (r.status === 200) return c;
  }
  return null;
}

// ── nhà cung cấp giả ────────────────────────────────────────────────────────
const MA_DA_DUNG = new Set();
let nguoiTiepTheo = { sub: 'tp-0001', email: '', preferred_username: '' };
let phieuHopLe = null;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/token') {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const f = new URLSearchParams(body);
      // Nhà cung cấp thật từ chối mã đã đổi một lần, và đòi đủ PKCE.
      const code = f.get('code') || '';
      if (!code || MA_DA_DUNG.has(code) || !f.get('code_verifier') || !f.get('client_secret')) {
        res.writeHead(400, { 'content-type': 'application/json' }); res.end('{"error":"invalid_grant"}'); return;
      }
      MA_DA_DUNG.add(code);
      phieuHopLe = 'at-' + code;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: phieuHopLe, token_type: 'Bearer', expires_in: 300 }));
    });
    return;
  }
  if (req.method === 'GET' && u.pathname === '/userinfo') {
    if ((req.headers.authorization || '') !== `Bearer ${phieuHopLe}`) {
      res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":"invalid_token"}'); return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(nguoiTiepTheo));
    return;
  }
  res.writeHead(404); res.end('{}');
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const CUNG_CAP = `http://127.0.0.1:${srv.address().port}`;

try {
  const admin = await login('admin', ADMIN_PW);
  ok(!!admin, 'Đăng nhập được quản trị để cấu hình SSO');

  const thu = await admin.get('/api/auth/sso/providers');
  const laRust = thu.status === 200 && Array.isArray((thu.data || {}).items);
  // CANH ĐIỀU KIỆN DÒ: không phải cổng Rust thì tuyến PHẢI chưa có. Mã khác 404 ⇒ phép dò hỏng.
  if (!laRust) ok([404, 501].includes(thu.status), 'Không phải cổng Rust: tuyến SSO chưa có (mã khác 404 ⇒ phép dò hỏng)', { ma: thu.status });

  if (laRust && admin) {
    console.log('\n-- Đăng nhập một lần (SSO)');
    // Bật cho phép gọi máy chủ trong mạng nội bộ — CHỈ để chạy với nhà cung cấp giả.
    let r = await admin.put('/api/admin/settings', { 'sso.cho_phep_may_noi_bo': '1' });
    ok([200, 204].includes(r.status), 'Bật sso.cho_phep_may_noi_bo', r.data);

    // --- quyền cấu hình
    const nv = await login(P.staff.username);
    if (nv) {
      ok((await nv.get('/api/admin/sso/providers')).status === 403, 'Nhân viên không xem được cấu hình SSO');
      ok([400, 403].includes((await nv.post('/api/admin/sso/providers', { slug: 'x', name: 'X' })).status), 'Nhân viên không thêm được nhà cung cấp');
    }
    ok([401, 403].includes((await client().get('/api/admin/sso/providers')).status), 'Khách chưa đăng nhập không xem được cấu hình SSO');

    // --- kiểm cấu hình
    const cauHinh = (thay = {}) => ({
      slug: 'thanh-pho', name: 'Định danh thành phố', client_id: 'qtdh', client_secret: 'bi-mat-thu',
      authorize_url: `${CUNG_CAP}/authorize`, token_url: `${CUNG_CAP}/token`, userinfo_url: `${CUNG_CAP}/userinfo`,
      khop_theo: 'email', is_active: true, ...thay,
    });
    r = await admin.post('/api/admin/sso/providers', cauHinh({ khop_theo: 'ho-so' }));
    ok(r.status === 400 && /email hoặc username/.test(JSON.stringify(r.data)), 'Từ chối cách khớp tài khoản lạ', r.data);
    r = await admin.post('/api/admin/sso/providers', cauHinh({ client_secret: '' }));
    ok(r.status === 400 && /client_secret/.test(JSON.stringify(r.data)), 'Từ chối cấu hình thiếu khoá bí mật', r.data);
    r = await admin.post('/api/admin/sso/providers', cauHinh({ slug: 'KHÔNG HỢP LỆ!!' }));
    ok(r.status === 400, 'Từ chối mã nhà cung cấp sai dạng', r.data);

    r = await admin.post('/api/admin/sso/providers', cauHinh());
    ok(r.status === 200 && r.data.item && r.data.item.slug === 'thanh-pho', 'Thêm nhà cung cấp', r.data);
    if (!r.data.item) { console.log('  ! Không thêm được nhà cung cấp, dừng phần còn lại'); throw new Error('sso: khong them duoc nha cung cap'); }
    const pid = r.data.item.id;
    ok(r.data.item.co_khoa_bi_mat === true && !JSON.stringify(r.data).includes('bi-mat-thu'), 'Khoá bí mật KHÔNG đi ra khỏi máy chủ', Object.keys(r.data.item));
    r = await admin.get('/api/admin/sso/providers');
    ok(r.status === 200 && !JSON.stringify(r.data).includes('bi-mat-thu'), 'Danh sách cấu hình cũng không lộ khoá bí mật');
    r = await admin.post('/api/admin/sso/providers', cauHinh());
    ok(r.status === 400 && /đã có/.test(JSON.stringify(r.data)), 'Không thêm trùng mã nhà cung cấp', r.data);

    // Sửa mà không gửi lại khoá bí mật thì khoá cũ PHẢI còn (nếu mất, cả lối đăng nhập chết lặng).
    r = await admin.put(`/api/admin/sso/providers/${pid}`, { name: 'Định danh thành phố HCM' });
    ok(r.status === 200 && r.data.item.co_khoa_bi_mat === true && r.data.item.name === 'Định danh thành phố HCM', 'Sửa tên không làm mất khoá bí mật', r.data);

    // --- danh sách công khai cho màn hình đăng nhập
    r = await client().get('/api/auth/sso/providers');
    ok(r.status === 200 && r.data.items.length === 1 && r.data.items[0].slug === 'thanh-pho', 'Màn hình đăng nhập thấy nút SSO', r.data);
    ok(!('client_id' in (r.data.items[0] || {})), 'Danh sách công khai chỉ có mã và tên', r.data.items[0]);

    // --- bắt đầu: địa chỉ chuyển tới có đủ state + PKCE
    const kh = client();
    r = await kh.post('/api/auth/sso/thanh-pho/start');
    ok(r.status === 200 && r.data.url.startsWith(`${CUNG_CAP}/authorize?`), 'Bắt đầu SSO trả địa chỉ chuyển tới', r.data);
    const qs = new URL(r.data.url).searchParams;
    ok(qs.get('code_challenge_method') === 'S256' && (qs.get('code_challenge') || '').length > 20, 'Có PKCE S256', Object.fromEntries(qs));
    ok((qs.get('state') || '').length > 20 && (qs.get('nonce') || '').length > 20, 'Có state và nonce đủ dài');
    ok(qs.get('redirect_uri').endsWith('/api/auth/sso/thanh-pho/callback'), 'Địa chỉ quay về do chính máy chủ dựng', qs.get('redirect_uri'));
    const state1 = qs.get('state');
    ok((await client().post('/api/auth/sso/khong-co/start')).status === 404, 'Nhà cung cấp không có thì 404');

    // --- quay về: chưa có tài khoản khớp ⇒ KHÔNG tạo mới
    nguoiTiepTheo = { sub: 'tp-la', email: 'nguoi.la@khongcotrong.hethong' };
    r = await kh.get(`/api/auth/sso/thanh-pho/callback?code=ma-1&state=${state1}`);
    ok([302, 303].includes(r.status) && /sso_error=khong_co_tai_khoan/.test(r.loc), 'Định danh không khớp tài khoản nào: KHÔNG tạo mới, về màn đăng nhập', { ma: r.status, loc: r.loc });
    ok(!r.setCookie.includes('qtdh_sid'), 'Không cấp phiên cho định danh không khớp');

    // --- state dùng một lần
    r = await kh.get(`/api/auth/sso/thanh-pho/callback?code=ma-2&state=${state1}`);
    ok([302, 303].includes(r.status) && /buoc_cho_het_han/.test(r.loc), 'Dùng lại state cũ thì hỏng', r.loc);
    r = await kh.get('/api/auth/sso/thanh-pho/callback?code=ma-3&state=bia-dat');
    ok([302, 303].includes(r.status) && /buoc_cho_het_han/.test(r.loc), 'State bịa đặt thì hỏng', r.loc);

    // --- quay về: khớp đúng một tài khoản đã đăng ký ⇒ vào được
    const email = (await admin.get(`/api/admin/users?q=${encodeURIComponent(P.staff2.username)}`)).data;
    const emailNv = (JSON.stringify(email).match(/"email":"([^"]+)"/) || [])[1] || `${P.staff2.username}@banqlda.test`;
    r = await admin.put(`/api/admin/users/${P.staff2.id}`, { email: emailNv });
    nguoiTiepTheo = { sub: 'tp-0002', email: emailNv };
    const kh2 = client();
    const st2 = new URL((await kh2.post('/api/auth/sso/thanh-pho/start')).data.url).searchParams.get('state');
    r = await kh2.get(`/api/auth/sso/thanh-pho/callback?code=ma-4&state=${st2}`);
    ok([302, 303].includes(r.status) && r.loc === '/' && r.setCookie.includes('qtdh_sid'), 'Khớp tài khoản đã đăng ký thì vào được', { ma: r.status, loc: r.loc });
    const me = await kh2.get('/api/auth/me');
    ok(me.status === 200 && JSON.stringify(me.data).includes(P.staff2.username), 'Phiên SSO là đúng người đó', me.data);

    // Quyền KHÔNG theo định danh mà theo tài khoản: vào bằng SSO không thành quản trị.
    ok((await kh2.get('/api/admin/sso/providers')).status === 403, 'Vào bằng SSO không tự thành quản trị');

    // --- liên kết đã có: đổi thư bên nhà cung cấp không kéo sang tài khoản khác
    nguoiTiepTheo = { sub: 'tp-0002', email: 'doi.thu@khongcotrong.hethong' };
    const kh3 = client();
    const st3 = new URL((await kh3.post('/api/auth/sso/thanh-pho/start')).data.url).searchParams.get('state');
    r = await kh3.get(`/api/auth/sso/thanh-pho/callback?code=ma-5&state=${st3}`);
    ok([302, 303].includes(r.status) && r.loc === '/', 'Đã liên kết thì đi theo liên kết, không theo thư', { loc: r.loc });
    ok(JSON.stringify((await kh3.get('/api/auth/me')).data).includes(P.staff2.username), 'Vẫn đúng tài khoản đã liên kết');

    // --- một tài khoản chỉ gắn một định danh của mỗi nhà cung cấp
    nguoiTiepTheo = { sub: 'tp-khac', email: emailNv };
    const kh4 = client();
    const st4 = new URL((await kh4.post('/api/auth/sso/thanh-pho/start')).data.url).searchParams.get('state');
    r = await kh4.get(`/api/auth/sso/thanh-pho/callback?code=ma-6&state=${st4}`);
    ok([302, 303].includes(r.status) && /tai_khoan_da_gan_dinh_danh_khac/.test(r.loc), 'Một tài khoản chỉ gắn một định danh', r.loc);

    // --- nhà cung cấp tắt thì lối vào đóng
    await admin.put(`/api/admin/sso/providers/${pid}`, { is_active: false });
    ok((await client().post('/api/auth/sso/thanh-pho/start')).status === 404, 'Tắt nhà cung cấp thì không bắt đầu được');
    ok((await client().get('/api/auth/sso/providers')).data.items.length === 0, 'Tắt rồi thì màn đăng nhập không còn nút');
    await admin.put(`/api/admin/sso/providers/${pid}`, { is_active: true });

    // --- tên miền thư được phép
    await admin.put(`/api/admin/sso/providers/${pid}`, { mien_cho_phep: 'tphcm.gov.vn' });
    nguoiTiepTheo = { sub: 'tp-mien', email: 'ai.do@ngoaimien.test' };
    const kh5 = client();
    const st5 = new URL((await kh5.post('/api/auth/sso/thanh-pho/start')).data.url).searchParams.get('state');
    r = await kh5.get(`/api/auth/sso/thanh-pho/callback?code=ma-7&state=${st5}`);
    ok([302, 303].includes(r.status) && /mien_khong_duoc_phep/.test(r.loc), 'Thư ngoài tên miền cho phép bị chặn trước khi khớp tài khoản', r.loc);
    await admin.put(`/api/admin/sso/providers/${pid}`, { mien_cho_phep: '' });

    // --- quản trị gỡ liên kết
    r = await admin.get('/api/admin/sso/providers');
    ok((r.data.items.find((x) => x.id === pid) || {}).so_lien_ket === 1, 'Đếm đúng số liên kết', r.data.items);
    r = await admin.del(`/api/admin/sso/providers/${pid}/links/${P.staff2.id}`);
    ok(r.status === 200, 'Quản trị gỡ được liên kết', r.data);
    ok((await admin.del(`/api/admin/sso/providers/${pid}/links/${P.staff2.id}`)).status === 404, 'Gỡ liên kết không có thì 404');

    // --- gỡ nhà cung cấp thì gỡ luôn liên kết
    nguoiTiepTheo = { sub: 'tp-0002', email: emailNv };
    const kh6 = client();
    const st6 = new URL((await kh6.post('/api/auth/sso/thanh-pho/start')).data.url).searchParams.get('state');
    await kh6.get(`/api/auth/sso/thanh-pho/callback?code=ma-8&state=${st6}`);
    r = await admin.del(`/api/admin/sso/providers/${pid}`);
    ok(r.status === 200, 'Gỡ nhà cung cấp', r.data);
    ok((await client().get('/api/auth/sso/providers')).data.items.length === 0, 'Gỡ rồi thì không còn nút nào');
    r = await admin.post('/api/admin/sso/providers', cauHinh());
    ok(r.status === 200 && r.data.item.so_lien_ket === undefined, 'Dựng lại cùng mã: đây là nhà cung cấp mới', r.data.item);
    const pid2 = r.data.item.id;
    r = await admin.get('/api/admin/sso/providers');
    ok((r.data.items.find((x) => x.id === pid2) || {}).so_lien_ket === 0, 'Liên kết cũ đã bị gỡ theo nhà cung cấp', r.data.items);

    // --- địa chỉ nhà cung cấp phải là https khi chưa bật cho máy nội bộ
    await admin.put('/api/admin/settings', { 'sso.cho_phep_may_noi_bo': '' });
    r = await admin.post('/api/admin/sso/providers', cauHinh({ slug: 'thu-http' }));
    ok(r.status === 400 && /https/.test(JSON.stringify(r.data)), 'Tắt cờ nội bộ thì địa chỉ http bị từ chối', r.data);
    await admin.put('/api/admin/settings', { 'sso.cho_phep_may_noi_bo': '1' });
  }
} catch (e) {
  fail++; fails.push(`dừng giữa chừng: ${e.message}`); console.log('  ✗ dừng giữa chừng:', e.message);
} finally {
  await new Promise((r) => srv.close(r));
}

console.log(`\nKẾT QUẢ: ${pass} đạt, ${fail} lỗi`);
if (fail) { console.log('Các phép kiểm lỗi:'); for (const f of fails) console.log('  -', f); }
console.log(`@@CONTRACT ${JSON.stringify({ pass, fail })}`);
process.exit(fail ? 1 : 0);
