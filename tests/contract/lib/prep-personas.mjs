/**
 * Bu du nhan vien thu cho `personas()` truoc khi chay bo kiem.
 *
 * VI SAO CAN: `lib/env.cjs` chon staff..staff5 = 5 nhan vien dau cua phong HCTH thoa
 * "khong quan ly + khoi chuyen mon + CHI co vai tro staff". Bo du lieu mau
 * (`server/modules/admin/seed.js`) chi gieo duoc BA nguoi nhu vay (nv02, nv05, nv08) —
 * nhung nguoi khac deu kem them vai tro hr/clerk/admin/citizen_officer. Vi vay
 * `staff4`, `staff5` la undefined va cac bo `hrm`, `requests`, `requests-workflow`,
 * `training`, `recruit-training` chet ngay dong dau voi
 * "Cannot read properties of undefined (reading 'username')".
 * Loi nay co tren CA NODE LAN RUST (do bo kiem, khong phai do ban port) va nghia la
 * nam bo do chua tung chay duoc lan nao trong cau hinh nay.
 *
 * CACH VA: tao bu cho du 5 nguoi qua chinh API quan tri, KHONG sua bo gieo that cua
 * san pham. Phai chay cho CA hai chieu (qua cong Rust va ban doi chieu Node) de hai lan
 * chay co cung du lieu — neu chi bu mot ben thi so lieu khong con so sanh duoc.
 *
 * Dung: node lib/prep-personas.mjs            (doc BASE, QTDH_ADMIN_PW, QTDH_TEST_PW, QTDH_DEFAULT_PW)
 */
const BASE = (process.env.BASE || 'http://127.0.0.1:8300').replace(/\/+$/, '');
const ADMIN_PW = process.env.QTDH_ADMIN_PW;
const TEST_PW = process.env.QTDH_TEST_PW;
const DEFAULT_PW = process.env.QTDH_DEFAULT_PW;
if (!ADMIN_PW || !TEST_PW || !DEFAULT_PW) {
  console.error('[prep] Thieu QTDH_ADMIN_PW / QTDH_TEST_PW / QTDH_DEFAULT_PW');
  process.exit(2);
}

let cookie = '';
async function call(method, p, body) {
  const h = { 'X-Requested-With': 'qtdh' };
  if (cookie) h.Cookie = cookie;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
}

// Dang nhap admin. Thu ca TEST_PW vi `lib/env.cjs` doi mat khau admin sang TEST_PW
// ngay lan dang nhap dau khi tai khoan con co must_change_password.
let r = null;
for (const pw of [ADMIN_PW, TEST_PW]) {
  r = await call('POST', '/api/auth/login', { username: 'admin', password: pw });
  if (r.status === 200) {
    const u = r.data.user || r.data;
    if (u.must_change_password && pw !== TEST_PW) {
      const c = await call('POST', '/api/auth/change-password', { old_password: pw, new_password: TEST_PW });
      if (c.status !== 200) { console.error('[prep] Khong doi duoc mat khau admin:', JSON.stringify(c.data)); process.exit(1); }
    }
    break;
  }
}
if (!r || r.status !== 200) { console.error('[prep] Khong dang nhap duoc admin:', JSON.stringify(r && r.data)); process.exit(1); }

const ur = await call('GET', '/api/admin/users');
const dr = await call('GET', '/api/directory/departments');
if (ur.status !== 200 || dr.status !== 200) { console.error(`[prep] Khong doc duoc users/departments: ${ur.status}/${dr.status}`); process.exit(1); }

const hcth = (dr.data.find((d) => d.code === 'HCTH') || {}).id;
if (!hcth) { console.error('[prep] Khong tim thay phong HCTH'); process.exit(1); }

// Dung DUNG dieu kien cua personas() trong lib/env.cjs — sua mot ben thi phai sua ben kia.
const qualifies = (u) => (u.account_type || 'staff') === 'staff'
  && u.department_id === hcth && u.username !== 'admin' && !u.is_manager
  && (u.job_group || 'professional') === 'professional'
  && (u.roles || []).every((x) => x === 'staff');

const have = ur.data.filter(qualifies);
console.log(`[prep] nhan vien HCTH thuan vai tro staff dang co: ${have.length} (${have.map((u) => u.username).join(', ') || 'khong co'})`);
const need = 5 - have.length;
if (need <= 0) { console.log('[prep] da du 5, khong tao them'); process.exit(0); }

for (let i = 1; i <= need; i++) {
  const username = `kt-staff${i}`;
  const body = { username, full_name: `Nhan vien thu ${i}`, department_id: hcth, roles: ['staff'], password: DEFAULT_PW };
  const c = await call('POST', '/api/admin/users', body);
  if (c.status !== 200 && c.status !== 201) { console.error(`[prep] Khong tao duoc ${username}: ${c.status} ${JSON.stringify(c.data).slice(0, 300)}`); process.exit(1); }
  console.log(`[prep] da tao ${username}`);
}
console.log(`[prep] da bu ${need} nguoi, nay du 5 cho staff..staff5`);
