// Đối chiếu KHOÁ `user` của /api/auth/login và /api/auth/me giữa Node và cổng Rust.
//
// VÌ SAO CẦN RIÊNG MỘT PHÉP ĐO: bộ kiểm hợp đồng KHÔNG thấy được khoá này. `core/api-test.mjs:31`
// chuẩn hoá `d.user || d` nên hình dạng nào cũng xanh, và không bộ nào đọc `is_admin` từ `me.user`.
// Ngày 29/12 đúng chỗ đó lọt một hồi quy: lane xlsx/docx đổi khoá `user` sang `publicUser` thật
// (không có `is_admin`), lane training thêm `flatUser()` mở khoá đó ra làm người dùng hiện tại ⇒
// menu quản trị tắt với chính tài khoản quản trị, mà cả 29 bộ kiểm vẫn 0 lỗi.
//
// Chạy qua platform-rust/scripts/do-khoa-user.ps1 (tự dựng Node + Rust, CSDL tạm riêng).
// BAY: `tests/contract/lib/env.cjs` (rawLogin) ĐỔI mật khẩu admin sang QTDH_TEST_PW ngay lần
// đăng nhập đầu khi tài khoản còn `must_change_password`. Bước chuẩn bị người thử chạy trước
// phép đo này, nên mật khẩu lúc đo KHÔNG còn là ADMIN_PASSWORD. Thử lần lượt mọi mật khẩu được
// truyền vào; sai hết mới báo hỏng. Không in mật khẩu ra, kể cả khi hỏng.
const [, , nodeBase, rustBase, user, ...mks] = process.argv;
if (!mks.length) { console.error('dùng: node do-khoa-user.mjs <nodeBase> <rustBase> <user> <mk1> [mk2…]'); process.exit(2); }

const H = { 'content-type': 'application/json', 'x-requested-with': 'qtdh' };

async function loginVoi(base, pass) {
  const r = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: H, body: JSON.stringify({ username: user, password: pass }),
  });
  const body = await r.json().catch(() => ({}));
  const ck = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  return { status: r.status, body, cookie: ck };
}

async function login(base) {
  let cuoi = null;
  for (const mk of mks) {
    const r = await loginVoi(base, mk);
    if (r.status === 200) return { ...r, mk };
    cuoi = r;
  }
  return cuoi;
}

async function me(base, cookie) {
  const r = await fetch(base + '/api/auth/me', { headers: { ...H, cookie } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

// Đường khoá phẳng, KHÔNG đi vào mảng (so hình dạng, không so dữ liệu).
function paths(v, pre = '') {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return [pre];
  const out = [];
  for (const k of Object.keys(v)) out.push(...paths(v[k], pre ? `${pre}.${k}` : k));
  return out;
}

function soSanh(nhan, nodeObj, rustObj) {
  const n = new Set(paths(nodeObj ?? null));
  const r = new Set(paths(rustObj ?? null));
  const thieu = [...n].filter((p) => !r.has(p)).sort();
  const thua = [...r].filter((p) => !n.has(p)).sort();
  console.log(`\n── ${nhan} ──`);
  console.log(`   Node ${n.size} đường khoá · Rust ${r.size}`);
  if (thieu.length) console.log(`   THIẾU bên Rust (${thieu.length}): ${thieu.join(', ')}`);
  if (thua.length) console.log(`   THỪA bên Rust (${thua.length}): ${thua.join(', ')}`);
  if (!thieu.length && !thua.length) console.log('   khớp hoàn toàn');
  return { thieu, thua };
}

const ln = await login(nodeBase);
// Hai bên PHẢI dùng cùng một mật khẩu, nếu không là đang đo hai trạng thái tài khoản khác nhau.
const lr = ln.status === 200 ? await loginVoi(rustBase, ln.mk) : await login(rustBase);
if (ln.status !== 200 || lr.status !== 200) {
  console.error(`đăng nhập hỏng — Node ${ln.status}, Rust ${lr.status}`);
  console.error(JSON.stringify({ node: ln.body, rust: lr.body }).slice(0, 400));
  process.exit(1);
}
const mn = await me(nodeBase, ln.cookie);
const mr = await me(rustBase, lr.cookie);

const kq = [
  soSanh('login → khoá `user`', ln.body.user, lr.body.user),
  soSanh('login → gốc phản hồi', ln.body, lr.body),
  soSanh('me → khoá `user`', mn.body.user, mr.body.user),
  soSanh('me → gốc phản hồi', mn.body, mr.body),
];

// Trường mà GIAO DIỆN Vue của kho này đọc thẳng; thiếu là hỏng màn hình dù cổng vẫn xanh.
// Nguồn: web/src/components/layout/nav.js:32, AppShell.vue:187, views/admin/*.
const GIAO_DIEN_CAN = ['is_admin', 'perms', 'id', 'full_name', 'title', 'department_id'];
const thieuUi = GIAO_DIEN_CAN.filter((k) => !(mr.body.user && k in mr.body.user));
console.log('\n── trường giao diện Vue đọc từ `me.user` (sau flatUser) ──');
console.log(thieuUi.length ? `   THIẾU: ${thieuUi.join(', ')}  ⇒ MÀN HÌNH HỎNG` : '   đủ cả ' + GIAO_DIEN_CAN.length);

const soThieu = kq.reduce((a, x) => a + x.thieu.length, 0);
console.log(`\nTỔNG: ${soThieu} đường khoá Node có mà Rust thiếu; ${thieuUi.length} trường giao diện thiếu.`);
process.exit(thieuUi.length ? 1 : 0);
