'use strict';
/**
 * Môi trường chung cho bộ test hợp đồng API (tests/contract).
 *
 * Mọi bộ test lấy địa chỉ máy chủ, mật khẩu, đường dẫn CSDL từ biến môi trường — KHÔNG gắn cứng trong tệp:
 *   BASE             địa chỉ máy chủ (mặc định http://127.0.0.1:8300; runner tự đặt theo cổng cấp phát)
 *   QTDH_ADMIN_PW    mật khẩu ban đầu của tài khoản admin (máy chủ mới: biến ADMIN_PASSWORD lúc khởi động)
 *   QTDH_DEFAULT_PW  mật khẩu mặc định của tài khoản nhân sự seed (máy chủ mới: biến DEFAULT_PASSWORD)
 *   QTDH_TEST_PW     mật khẩu mới đặt khi hệ thống bắt đổi mật khẩu lần đầu (must_change_password)
 *   DB_PATH          đường dẫn app.db (chỉ các test đánh dấu "phụ thuộc SQLite" cần)
 *   DATA_DIR         thư mục dữ liệu máy chủ (một số test đọc tệp thư ghi ra mail-out/)
 *   QTDH_PERSONA_CACHE  tệp lưu ánh xạ vai trò → tài khoản để các tệp test trong cùng phân hệ dùng chung
 *
 * Người thử KHÔNG chọn theo tên đăng nhập: `personas()` hỏi /api/admin/users + /api/directory/departments
 * và chọn theo vai trò/phòng/chức trách của bộ nhân sự seed tối thiểu (xem server/modules/admin/seed.js).
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const REPO = path.resolve(__dirname, '..', '..', '..');
const repoRequire = createRequire(path.join(REPO, 'package.json'));
const BASE = (process.env.BASE || 'http://127.0.0.1:8300').replace(/\/+$/, '');

function need(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`[contract] Thiếu biến môi trường ${name}. Chạy qua tests/contract/run.mjs hoặc đặt biến này (xem tests/contract/README.md).`);
    process.exit(2);
  }
  return v;
}
const env = {
  get ADMIN_PW() { return need('QTDH_ADMIN_PW'); },
  get DEFAULT_PW() { return need('QTDH_DEFAULT_PW'); },
  get TEST_PW() { return need('QTDH_TEST_PW'); },
  get DB_PATH() { return need('DB_PATH'); },
  get DATA_DIR() { return process.env.DATA_DIR || (process.env.DB_PATH ? path.dirname(process.env.DB_PATH) : need('DATA_DIR')); },
};

/** Đường dẫn tuyệt đối tới một tệp trong mã nguồn (vd. serverPath('server/lib/xlsx.js')). */
const repoPath = (...p) => path.join(REPO, ...p);

const knownIssues = [];
/**
 * Lỗi THẬT đã biết của bản Node (không sửa mã server trong đợt viết test): ghi nhận để báo cáo, không tính là lỗi.
 * `cond` là điều kiện ĐÚNG theo đặc tả; khi bản Node đã sửa (cond đúng) sẽ in nhắc chuyển thành phép kiểm thường.
 * Khi kiểm cổng Rust, đặt CONTRACT_STRICT=1 để tính các mục này là lỗi.
 */
function knownIssue(cond, msg, extra) {
  if (cond) { console.log(`  [đã-sửa?] ${msg} — điều kiện đã đúng, hãy chuyển thành phép kiểm thường`); return true; }
  knownIssues.push(msg);
  console.log(`  [lỗi-đã-biết] ${msg}${extra !== undefined ? ` => ${JSON.stringify(extra).slice(0, 300)}` : ''}`);
  return false;
}
/** In dòng kết quả máy đọc cho runner rồi trả mã thoát gợi ý. */
function report(pass, fail, extra = {}) {
  if (process.env.CONTRACT_STRICT === '1') fail += knownIssues.length;
  console.log(`@@CONTRACT ${JSON.stringify({ pass, fail, known: knownIssues, ...extra })}`);
  return fail ? 1 : 0;
}

// ---------------------------------------------------------------- HTTP tối thiểu cho việc chọn người thử
async function rawLogin(username, passwords) {
  let cookie = '';
  const call = async (method, p, body) => {
    const h = { 'X-Requested-With': 'qtdh' };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
  };
  let ok = null; let last = null;
  for (const pw of passwords) {
    last = await call('POST', '/api/auth/login', { username, password: pw });
    if (last.status === 200) { ok = pw; break; }
  }
  if (!ok) throw new Error(`[contract] Không đăng nhập được ${username}: ${JSON.stringify(last && last.data)}`);
  if ((last.data.user || last.data).must_change_password && ok !== env.TEST_PW) { // Node: {user}, Rust: phẳng
    const c = await call('POST', '/api/auth/change-password', { old_password: ok, new_password: env.TEST_PW });
    if (c.status !== 200) throw new Error(`[contract] Không đổi được mật khẩu ${username}: ${JSON.stringify(c.data)}`);
  }
  return call;
}

/**
 * Chọn người thử theo vai trò trong bộ nhân sự seed (máy chủ dữ liệu trống).
 * Trả về { key: { id, username, full_name, department_id } }:
 *   director  người phụ trách Ban Giám đốc (vai trò director)      pgd1..pgd3  các Phó Giám đốc khác
 *   mgr       phụ trách phòng HCTH                                  mgrKt       phụ trách phòng KHTC (phòng khác)
 *   clerk     văn thư (vai trò clerk)                               itAdmin     nhân sự có vai trò admin (không phải tài khoản "admin")
 *   hr, hr2, hr3, hr4   nhân sự vai trò hr ở HCTH (theo thứ tự tạo)
 *   staff, staff2 … staff5  nhân viên HCTH chỉ có vai trò staff, không quản lý, khối chuyên môn (theo thứ tự tạo)
 *   guard, guard2  bảo vệ     janitor  phục vụ – tạp vụ             admin  tài khoản quản trị hệ thống
 */
async function personas() {
  const cache = process.env.QTDH_PERSONA_CACHE;
  if (cache && fs.existsSync(cache)) {
    try { return JSON.parse(fs.readFileSync(cache, 'utf8')); } catch { /* tính lại */ }
  }
  const admin = await rawLogin('admin', [env.ADMIN_PW, env.TEST_PW]);
  const ur = await admin('GET', '/api/admin/users');
  const dr = await admin('GET', '/api/directory/departments');
  if (ur.status !== 200 || dr.status !== 200) throw new Error(`[contract] Không đọc được danh sách người dùng/phòng ban: ${ur.status}/${dr.status}`);
  const users = ur.data.filter((u) => (u.account_type || 'staff') === 'staff').sort((a, b) => a.id - b.id);
  const depts = dr.data;
  const dep = (code) => depts.find((d) => d.code === code) || {};
  const byId = (id) => users.find((u) => u.id === id);
  const has = (u, r) => (u.roles || []).includes(r);
  const pick = (u) => (u ? { id: u.id, username: u.username, full_name: u.full_name, department_id: u.department_id } : null);
  const hcth = dep('HCTH').id;
  const P = {};
  P.admin = pick(users.find((u) => u.username === 'admin'));
  P.director = pick(byId(dep('BGD').head_user_id) || users.find((u) => has(u, 'director')));
  users.filter((u) => has(u, 'director') && u.id !== (P.director && P.director.id)).slice(0, 3).forEach((u, i) => { P[`pgd${i + 1}`] = pick(u); });
  P.mgr = pick(byId(dep('HCTH').head_user_id));
  P.mgrKt = pick(byId(dep('KHTC').head_user_id));
  P.clerk = pick(users.find((u) => has(u, 'clerk')));
  P.itAdmin = pick(users.find((u) => has(u, 'admin') && u.username !== 'admin'));
  users.filter((u) => has(u, 'hr') && !has(u, 'admin') && u.department_id === hcth).slice(0, 4)
    .forEach((u, i) => { P[i ? `hr${i + 1}` : 'hr'] = pick(u); });
  users.filter((u) => u.department_id === hcth && u.username !== 'admin' && !u.is_manager && (u.job_group || 'professional') === 'professional'
    && (u.roles || []).every((r) => r === 'staff')).slice(0, 5)
    .forEach((u, i) => { P[i ? `staff${i + 1}` : 'staff'] = pick(u); });
  users.filter((u) => u.support_kind === 'guard').slice(0, 2).forEach((u, i) => { P[i ? `guard${i + 1}` : 'guard'] = pick(u); });
  P.janitor = pick(users.find((u) => u.support_kind === 'janitor'));
  P.depts = Object.fromEntries(depts.map((d) => [d.code, d.id]));
  for (const k of ['director', 'mgr', 'mgrKt', 'clerk', 'hr', 'staff', 'staff2']) {
    if (!P[k]) throw new Error(`[contract] Không tìm được người thử vai trò "${k}" — máy chủ cần dữ liệu seed tối thiểu (thư mục dữ liệu trống).`);
  }
  if (cache) { try { fs.writeFileSync(cache, JSON.stringify(P)); } catch { /* bỏ qua */ } }
  return P;
}

// `LA_RUST` = dang chay luot cong Rust (gate-mod.ps1 dat CONTRACT_LEG). Dung de khoi phep kiem
// "chi cong Rust" khang dinh duoc "o luot Rust thi BAT BUOC phai chay", thay vi tu doan roi im lang
// bo qua khi phep do hong. Khong co bien (chay tay) thi undefined => khoi giu nguyen cach cu.
const LA_RUST = process.env.CONTRACT_LEG ? process.env.CONTRACT_LEG === 'rust' : undefined;

module.exports = { REPO, BASE, env, repoRequire, repoPath, report, knownIssue, personas, rawLogin, LA_RUST };
