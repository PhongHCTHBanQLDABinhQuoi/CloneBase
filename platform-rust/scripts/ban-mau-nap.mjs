// NẠP DỮ LIỆU NGHIỆP VỤ GIẢ vào BẢN MẪU (data-demo/) — chạy SAU khi ban-mau.mjs đã lên.
//
//   node platform-rust/scripts/ban-mau-nap.mjs                 nạp mọi phân hệ còn thiếu
//   node platform-rust/scripts/ban-mau-nap.mjs requests tasks   chỉ nạp các phân hệ nêu tên
//   node platform-rust/scripts/ban-mau-nap.mjs --lam-lai docs   xóa dấu tiến độ của phân hệ rồi nạp lại
//   node platform-rust/scripts/ban-mau-nap.mjs --liet-ke        liệt kê tên phân hệ
//
// MỌI DỮ LIỆU Ở ĐÂY LÀ GIẢ, chỉ để người dựng giao diện có số liệu mà thử.
// Chỉ gọi cổng Rust của BẢN MẪU (mặc định 8180) — KHÔNG đụng 8080/8081 (hệ thống thật) và thư mục `data/`.
// Tiến độ ghi ở data-demo/nap-tien-do.json để chạy lại không tạo trùng.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = process.env.BAN_MAU_DATA || path.join(REPO, 'data-demo'); // BAN_MAU_DATA: nhiều bản mẫu song song trong một worktree
const STATE_FILE = path.join(DATA, 'ban-mau.json');
const STATE = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
const PORT = Number(STATE.port || 8180);
const BASE = `http://127.0.0.1:${PORT}`;
if (PORT === 8080 || PORT === 8081) { console.error('Cổng của hệ thống THẬT — dừng.'); process.exit(2); }
const PROGRESS_FILE = path.join(DATA, 'nap-tien-do.json');

// ---------------------------------------------------------------- Tham số dòng lệnh
const argv = process.argv.slice(2);
const only = []; const redo = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--lam-lai' || a === '--redo') redo.push(String(argv[++i] || ''));
  else if (a === '--liet-ke' || a === '--list') argv.list = true;
  else if (!a.startsWith('-')) only.push(a);
}
const LIST = argv.includes('--liet-ke') || argv.includes('--list');

// ---------------------------------------------------------------- Tiến độ
let progress = {};
try { progress = JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8')); } catch { progress = {}; }
const saveProgress = () => fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2) + '\n');
const doneKey = (k) => progress[k] && progress[k].ok === true;
const mark = (k, info) => { progress[k] = { ok: true, at: new Date().toISOString().slice(0, 19).replace('T', ' '), ...info }; saveProgress(); };
const markFail = (k, err) => { progress[k] = { ok: false, at: new Date().toISOString().slice(0, 19).replace('T', ' '), error: String(err && err.message || err).slice(0, 400) }; saveProgress(); };

// ---------------------------------------------------------------- Ghi nhận thiếu sót máy chủ
const gaps = [];
const note = (what, detail) => { gaps.push(`${what} → ${detail}`); console.log(`    ! ${what} → ${detail}`); };

// ---------------------------------------------------------------- HTTP
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClient(username) {
  let cookie = '';
  const call = async (method, p, body, opts = {}) => {
    const h = { 'X-Requested-With': 'qtdh' };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + (p.startsWith('/api') ? p : '/api' + p), { method, headers: h, body: payload });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json().catch(() => null) : await res.text();
    if (!opts.soft && res.status >= 400) {
      const e = new Error(`${method} ${p} → ${res.status}: ${typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data).slice(0, 300)}`);
      e.status = res.status; e.data = data; e.route = `${method} ${p}`;
      throw e;
    }
    return { status: res.status, data };
  };
  return {
    username,
    get: (p, o) => call('GET', p, undefined, o),
    post: (p, b, o) => call('POST', p, b, o),
    put: (p, b, o) => call('PUT', p, b, o),
    del: (p, b, o) => call('DELETE', p, b, o),
    async login(pw) {
      const r = await call('POST', '/auth/login', { username, password: pw });
      const u = (r.data && r.data.user) || r.data;
      this.id = u.id; this.full_name = u.full_name; this.is_admin = !!u.is_admin; this.perms = u.perms;
      if (u.must_change_password) throw new Error(`${username} còn must_change_password — xem data-demo/nap-tien-do.json (pwChanged)`);
      return this;
    },
    /** Tải tệp nhỏ lên /api/files → trả id tệp "tươi". */
    async upload(name, text, mime = 'text/plain', entity = null, entityId = null) {
      const fd = new FormData();
      if (entity) { fd.append('entity', entity); fd.append('entity_id', String(entityId)); }
      fd.append('files', new Blob([text], { type: mime }), name);
      const r = await call('POST', '/files', fd);
      return Array.isArray(r.data) ? r.data[0].id : r.data.id;
    },
  };
}

// ---------------------------------------------------------------- Dữ liệu GIẢ dùng chung
const PHONE = (n) => '09' + String(n).padStart(8, '0');          // 0900000001…
const GIAYTO = (n) => String(n).padStart(12, '0');               // 000000000001…
const DIACHI = (n) => `Số ${n} Đường Mẫu, Khu phố Mẫu`;
const today = new Date();
const d = (offsetDays = 0) => {
  const x = new Date(today); x.setDate(x.getDate() + offsetDays);
  return x.toISOString().slice(0, 10);
};
const dt = (offsetDays, hhmm = '08:00') => `${d(offsetDays)} ${hhmm}`;
/** Ngày làm việc gần nhất kể từ hôm nay + offsetDays (nhảy qua thứ Bảy, Chủ nhật). */
const dWork = (offsetDays) => {
  const x = new Date(today); x.setDate(x.getDate() + offsetDays);
  while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1);
  return x.toISOString().slice(0, 10);
};
const YEAR = today.getFullYear();

// ---------------------------------------------------------------- Vai trò mong muốn cho 16 tài khoản giả
const ROLE_PLAN = {
  'gd.mau': ['staff', 'director'],
  'pgd.mau': ['staff', 'director'],
  'tp.hcth': ['staff', 'manager', 'asset_manager'],
  'tp.khtc': ['staff', 'manager', 'ipm_finance'],
  'tp.qlct': ['staff', 'manager', 'ipm_manager'],
  'tp.bt': ['staff', 'manager', 'gpmb_officer'],
  'tt.bt1': ['staff', 'manager', 'gpmb_officer'],
  'vanthu.mau': ['staff', 'clerk'],
  'tccb.mau': ['staff', 'hr'],
  'cntt.mau': ['staff', 'admin'],
  'td.mau': ['staff', 'citizen_officer'],
  'cv1.hcth': ['staff', 'asset_manager'],
  'cv1.qlct': ['staff', 'ipm_manager'],
  'cv1.bt': ['staff', 'gpmb_officer'],
  'kt.mau': ['staff', 'ipm_finance'],
  'bv.mau': ['staff'],
};
// Trưởng đơn vị + lãnh đạo phụ trách cho 12 phòng/tổ (mã phòng → {head, deputy, leader})
const DEPT_PLAN = {
  BGD: { head: 'gd.mau', deputy: 'pgd.mau', leader: 'gd.mau' },
  HCTH: { head: 'tp.hcth', leader: 'gd.mau' },
  TTD: { head: 'td.mau', leader: 'gd.mau' },
  KHTC: { head: 'tp.khtc', leader: 'gd.mau' },
  QLCTXD: { head: 'tp.qlct', deputy: 'cv1.qlct', leader: 'pgd.mau' },
  BTPTQD: { head: 'tp.bt', leader: 'pgd.mau' },
  TOBT1: { head: 'tt.bt1', deputy: 'cv1.bt', leader: 'pgd.mau' },
  TOBT2: { leader: 'pgd.mau' },
  TOBT3: { leader: 'pgd.mau' },
  TOBT4: { leader: 'pgd.mau' },
  TPC: { head: 'tp.bt', leader: 'pgd.mau' },
  BP: { leader: 'gd.mau' },
};

// ---------------------------------------------------------------- Ngữ cảnh dùng chung giữa các phân hệ
const C = { users: {}, byId: {}, depts: {}, u: {}, clients: {} };
/**
 * Lấy khách HTTP đã đăng nhập theo username (đăng nhập một lần, dùng lại).
 *
 * Phối hợp mật khẩu với ban-mau.mjs / seed của Node:
 *  - Node tạo MỌI tài khoản với must_change_password = 1. Admin đặt mật khẩu = adminPw;
 *    16 tài khoản nhân viên đặt mật khẩu = defaultPw (DEFAULT_PASSWORD của Node).
 *  - Mật khẩu "mong muốn" sau cùng: nhân viên dùng userPw; admin giữ adminPw nhưng máy chủ
 *    bắt đổi lần đầu nên phải sinh mật khẩu admin mới rồi lưu lại vào ban-mau.json.
 * Quy trình: thử mật khẩu mong muốn trước (hợp lần chạy lại trên CSDL đã đổi) → nếu sai mật khẩu
 * hoặc kẹt must_change thì đăng nhập bằng mật khẩu Node đặt (cookie vẫn được cấp dù bị bắt đổi)
 * rồi ĐỔI sang mật khẩu mong muốn đúng một lần. Nhờ cache theo username, mỗi tài khoản chỉ có
 * tối đa một lần thử trượt — không bao giờ đủ để máy chủ khoá tài khoản.
 */
async function as(username) {
  if (C.clients[username]) return C.clients[username];
  const isAdmin = username === 'admin';
  const seedPw = isAdmin ? STATE.adminPw : STATE.defaultPw;   // mật khẩu Node đặt khi tạo tài khoản
  const wantPw = isAdmin ? STATE.adminPw : STATE.userPw;      // mật khẩu mong muốn sau cùng

  // 1) Thử mật khẩu mong muốn trước — hợp với lần chạy lại trên CSDL đã đổi mật khẩu rồi.
  const cl = makeClient(username);
  try {
    await cl.login(wantPw);
    C.clients[username] = cl;
    return cl;
  } catch (e) {
    const mustChange = /must_change_password/.test(e.message);
    const wrongCred = /→ 401|sai tài khoản|Unauthorized/i.test(e.message);
    if (!mustChange && !wrongCred) throw e;   // 429 khoá / lỗi khác: KHÔNG tự vượt

    // 2) Lần đầu: đăng nhập bằng mật khẩu Node đặt, rồi đổi sang mật khẩu mong muốn đúng một lần.
    const c2 = makeClient(username);
    try { await c2.login(seedPw); }
    catch (e2) { if (!/must_change_password/.test(e2.message)) throw e2; }   // bị bắt đổi: cookie vẫn có
    // Máy chủ không cho đặt lại trùng mật khẩu cũ: admin có seedPw==wantPw nên sinh mật khẩu admin mới.
    const newPw = isAdmin
      ? 'Ad@' + crypto.randomBytes(9).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x') + '7K'
      : wantPw;
    await c2.post('/auth/change-password', { old_password: seedPw, new_password: newPw, current_password: seedPw });
    if (isAdmin) {
      STATE.adminPw = newPw;
      fs.writeFileSync(STATE_FILE, JSON.stringify(STATE, null, 2) + '\n');
      mark('pwChangedAdmin', { nguon: 'ban-mau.json:adminPw' });
    }
    const again = makeClient(username);
    await again.login(newPw);
    C.clients[username] = again;
    return again;
  }
}
const uid = (username) => {
  const u = C.users[username];
  if (!u) throw new Error(`Không thấy tài khoản ${username}`);
  return u.id;
};
const did = (code) => {
  const x = C.depts[code];
  if (!x) throw new Error(`Không thấy phòng ${code}`);
  return x.id;
};

// ---------------------------------------------------------------- Các phân hệ
const PHASES = [];
const phase = (name, fn) => PHASES.push({ name, fn });

// ============================================================ 0. NỀN: vai trò + trưởng phòng
phase('vai-tro', async () => {
  const admin = await as('admin');
  // Gán vai trò
  for (const [username, roles] of Object.entries(ROLE_PLAN)) {
    const key = `role:${username}`;
    if (doneKey(key)) continue;
    const u = C.users[username];
    if (!u) { note(`PUT /api/admin/users (${username})`, 'không có tài khoản này'); continue; }
    await admin.put(`/admin/users/${u.id}`, { roles });
    mark(key, { roles: roles.join(',') });
    console.log(`    vai trò ${username} = ${roles.join(', ')}`);
  }
  // Trưởng đơn vị + lãnh đạo phụ trách
  for (const [code, plan] of Object.entries(DEPT_PLAN)) {
    const key = `dept:${code}`;
    if (doneKey(key)) continue;
    const dp = C.depts[code];
    if (!dp) { note(`PUT /api/admin/departments (${code})`, 'không có phòng này'); continue; }
    const body = {};
    if (plan.head && C.users[plan.head]) body.head_user_id = C.users[plan.head].id;
    if (plan.deputy && C.users[plan.deputy]) body.deputy_user_id = C.users[plan.deputy].id;
    if (plan.leader && C.users[plan.leader]) body.leader_user_id = C.users[plan.leader].id;
    await admin.put(`/admin/departments/${dp.id}`, body);
    mark(key, body);
    console.log(`    ${code}: trưởng=${plan.head || '—'} lãnh đạo=${plan.leader || '—'}`);
  }
});

// ============================================================ 1. ĐỀ XUẤT (requests)
/** Điền giá trị GIẢ cho biểu mẫu của một loại đề xuất / quy trình, theo đúng kiểu từng trường. */
function fillFields(fields, { creatorId, seq }) {
  const data = {};
  for (const f of fields || []) {
    if (!f || !f.key) continue;
    if (f.type === 'formula' || f.type === 'title') continue;   // máy chủ tự tính
    if (f.approver_step) continue;                               // chỉ người duyệt bước đó được điền
    switch (f.type) {
      case 'text': data[f.key] = `${f.label || 'Nội dung'} mẫu ${seq}`; break;
      case 'textarea': data[f.key] = `Nội dung mẫu ${seq}: đây là dữ liệu giả dùng để thử giao diện, không có giá trị pháp lý.`; break;
      case 'richtext': data[f.key] = `<p>Nội dung mẫu <b>${seq}</b> — dữ liệu giả.</p>`; break;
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
        c.type === 'money' || c.type === 'number' ? 1000000 : c.type === 'date' ? d(0) : c.type === 'select' ? (c.options || [])[0] ?? '' : `Hạng mục mẫu ${seq}`]))]; break;
      default: break;                                            // files, table_ref… bỏ qua
    }
    if (data[f.key] === null || data[f.key] === undefined) delete data[f.key];
  }
  return data;
}
/** Duyệt một đề xuất qua hết các bước bằng ĐÚNG người có quyền duyệt từng bước. */
async function approveRequestChain(reqId, candidates, { reject = false, noteText = '' } = {}) {
  for (let step = 0; step < 6; step++) {
    let acted = false;
    for (const un of candidates) {
      const cl = await as(un);
      const r = await cl.get(`/requests/${reqId}`, { soft: true });
      if (r.status >= 400 || !r.data || !r.data.perm || !r.data.perm.approve) continue;
      if (reject) { await cl.post(`/requests/${reqId}/reject`, { note: noteText || 'Chưa đủ căn cứ, đề nghị làm rõ (dữ liệu mẫu).' }); return 'rejected'; }
      const a = await cl.post(`/requests/${reqId}/approve`, { note: noteText || 'Đồng ý (dữ liệu mẫu).' });
      acted = true;
      if (a.data && a.data.final) return 'approved';
      break;
    }
    if (!acted) return 'pending';
  }
  return 'pending';
}

phase('requests', async () => {
  const admin = await as('admin');
  const types = (await admin.get('/requests/types')).data;
  const byName = Object.fromEntries((Array.isArray(types) ? types : []).map((t) => [t.name, t]));
  // kịch bản: (loại, người tạo, kết thúc mong muốn)
  const plan = [
    ['Phiếu trình', 'cv1.hcth', 'approved'], ['Phiếu trình', 'vanthu.mau', 'pending'],
    ['Phiếu trình', 'cv1.qlct', 'rejected'], ['Mua sắm', 'kt.mau', 'approved'],
    ['Mua sắm', 'cv1.hcth', 'pending'], ['Mua văn phòng phẩm', 'cv1.hcth', 'approved'],
    ['Mua văn phòng phẩm', 'cv1.bt', 'pending'], ['Yêu cầu sửa chữa IT', 'cv1.qlct', 'approved'],
    ['Yêu cầu sửa chữa IT', 'bv.mau', 'pending'], ['Phiếu trình', 'kt.mau', 'draft'],
  ];
  const ids = [];
  for (let i = 0; i < plan.length; i++) {
    const [typeName, creator, want] = plan[i];
    const key = `requests:dx${i + 1}`;
    if (doneKey(key)) { ids.push(progress[key].id); continue; }
    const type = byName[typeName];
    if (!type) { note('GET /api/requests/types', `thiếu loại "${typeName}"`); continue; }
    try {
      const cl = await as(creator);
      const full = (await cl.get(`/requests/types/${type.id}`)).data;
      const body = {
        type_id: type.id,
        title: `${typeName} mẫu ${String(i + 1).padStart(2, '0')} — ${C.users[creator].full_name}`,
        submit: want !== 'draft',
        urgent: i % 4 === 0,
        data: fillFields(full.fields, { creatorId: cl.id, seq: i + 1 }),
      };
      const r = await cl.post('/requests', body);
      const id = r.data.id;
      ids.push(id);
      // bình luận của người tạo + của một đồng nghiệp
      await cl.post('/comments', { entity: 'request', entity_id: id, body: `Đã gửi hồ sơ kèm theo, nhờ xem giúp (bình luận mẫu ${i + 1}).` });
      if (want !== 'draft') {
        const peer = await as('cv1.hcth');
        if (peer.username !== creator) await peer.post('/comments', { entity: 'request', entity_id: id, body: 'Đã nắm, tôi phối hợp theo dõi (bình luận mẫu).' }, { soft: true });
      }
      let got = want === 'draft' ? 'draft' : 'pending';
      if (want === 'approved' || want === 'rejected') {
        const mgr = C.byId[C.users[creator].manager_id];
        const cands = [mgr && mgr.username, 'gd.mau', 'pgd.mau', 'tp.hcth'].filter(Boolean);
        got = await approveRequestChain(id, cands, { reject: want === 'rejected' });
      }
      mark(key, { id, code: r.data.code, type: typeName, creator, status: got });
      console.log(`    #${id} ${r.data.code || ''} ${typeName} (${creator}) → ${got}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/requests', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 2. CÔNG VIỆC (tasks)
phase('tasks', async () => {
  const PROJECTS = [
    { key: 'da1', owner: 'tp.hcth', name: 'Dự án mẫu A — Cải tạo trụ sở làm việc', code: 'DAMAU-A',
      members: ['cv1.hcth', 'vanthu.mau', 'cntt.mau', 'bv.mau'], sections: ['Chuẩn bị', 'Thực hiện', 'Nghiệm thu'] },
    { key: 'da2', owner: 'tp.qlct', name: 'Dự án mẫu B — Nâng cấp tuyến đường nội bộ', code: 'DAMAU-B',
      members: ['cv1.qlct', 'kt.mau', 'cv1.bt'], sections: ['Khảo sát', 'Thi công', 'Hoàn công'] },
  ];
  const proj = {};
  for (const p of PROJECTS) {
    const key = `tasks:${p.key}`;
    if (doneKey(key)) { proj[p.key] = progress[key]; continue; }
    try {
      const cl = await as(p.owner);
      const r = await cl.post('/tasks/projects', {
        name: p.name, code: p.code, description: `Dự án mẫu phục vụ thử giao diện — dữ liệu giả.`,
        department_id: C.users[p.owner].department_id, owner_id: cl.id, visibility: 'department',
        start_date: d(-30), end_date: d(60), members: p.members.map(uid), sections: p.sections,
      });
      const detail = (await cl.get(`/tasks/projects/${r.data.id}`)).data;
      const info = { id: r.data.id, owner: p.owner, sections: (detail.sections || []).map((s) => s.id) };
      proj[p.key] = info;
      mark(key, info);
      await cl.post('/comments', { entity: 'task_project', entity_id: r.data.id, body: 'Đề nghị các anh chị cập nhật tiến độ hằng tuần (bình luận mẫu).' }, { soft: true });
      console.log(`    dự án #${r.data.id} ${p.name} (${info.sections.length} nhóm việc)`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/tasks/projects', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }

  // 18 công việc: đủ trạng thái, hạn quá / chưa tới, checklist, người phối hợp, bình luận
  const TASKS = [
    // [người giao, người làm, dự án, hạn (ngày lệch), trạng thái đích, phối hợp]
    ['tp.hcth', 'cv1.hcth', 'da1', -6, 'done', ['vanthu.mau']],
    ['tp.hcth', 'vanthu.mau', 'da1', -3, 'review', []],
    ['tp.hcth', 'cntt.mau', 'da1', -1, 'doing', ['cv1.hcth']],
    ['tp.hcth', 'cv1.hcth', 'da1', 4, 'doing', []],
    ['tp.hcth', 'bv.mau', 'da1', 9, 'todo', []],
    ['tp.hcth', 'vanthu.mau', 'da1', -8, 'cancelled', []],
    ['tp.hcth', 'cntt.mau', 'da1', 14, 'todo', ['bv.mau']],
    ['tp.hcth', 'cv1.hcth', 'da1', 21, 'todo', []],
    ['tp.qlct', 'cv1.qlct', 'da2', -5, 'done', ['kt.mau']],
    ['tp.qlct', 'kt.mau', 'da2', -2, 'review', []],
    ['tp.qlct', 'cv1.bt', 'da2', 2, 'doing', ['cv1.qlct']],
    ['tp.qlct', 'cv1.qlct', 'da2', 7, 'doing', []],
    ['tp.qlct', 'kt.mau', 'da2', 12, 'todo', []],
    ['tp.qlct', 'cv1.bt', 'da2', -10, 'todo', []],
    // việc lẻ, không thuộc dự án
    ['tp.khtc', 'kt.mau', null, -4, 'done', []],
    ['tp.khtc', 'kt.mau', null, 3, 'doing', []],
    ['tp.bt', 'cv1.bt', null, 6, 'todo', ['tt.bt1']],
    ['tt.bt1', 'cv1.bt', null, -2, 'review', []],
  ];
  const TITLES = ['Lập dự toán hạng mục', 'Tổng hợp hồ sơ trình duyệt', 'Rà soát danh mục thiết bị', 'Kiểm tra hiện trạng',
    'Soạn thảo báo cáo tuần', 'Cập nhật sổ theo dõi', 'Phối hợp đơn vị tư vấn', 'Chuẩn bị tài liệu họp',
    'Khảo sát hiện trường', 'Đối chiếu khối lượng', 'Lập biên bản nghiệm thu', 'Theo dõi tiến độ thi công',
    'Tổng hợp số liệu giải ngân', 'Kiểm tra an toàn lao động', 'Lập kế hoạch chi quý', 'Đối chiếu công nợ',
    'Rà soát hồ sơ hộ dân', 'Tổng hợp phương án bồi thường'];
  for (let i = 0; i < TASKS.length; i++) {
    const [assigner, assignee, pk, dueOff, want, collabs] = TASKS[i];
    const key = `tasks:cv${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const boss = await as(assigner);
      const p = pk ? proj[pk] : null;
      const body = {
        title: `${TITLES[i]} (việc mẫu ${i + 1})`,
        assignee_id: uid(assignee),
        description: `Mô tả mẫu cho việc ${i + 1}. Dữ liệu giả, dùng để thử giao diện.`,
        expected_output: 'Hồ sơ, báo cáo theo mẫu.',
        priority: ['normal', 'high', 'urgent', 'low'][i % 4],
        start_date: d(dueOff - 10 < -30 ? -30 : dueOff - 10),
        due_date: d(dueOff),
        estimated_hours: 4 * (1 + (i % 4)),
        is_urgent: dueOff < 0, is_important: i % 3 === 0,
        collaborators: collabs.map(uid),
        followers: assigner === 'tp.hcth' ? [uid('gd.mau')] : [],
        checklist: [`Bước 1 — thu thập dữ liệu (mẫu ${i + 1})`, 'Bước 2 — lập hồ sơ', 'Bước 3 — trình ký'],
      };
      if (p) { body.project_id = p.id; body.section_id = p.sections[i % p.sections.length]; }
      const r = await boss.post('/tasks', body);
      const id = r.data.id;
      const doer = await as(assignee);
      // tick 1 mục checklist cho sinh động
      const det = (await doer.get(`/tasks/${id}`, { soft: true })).data;
      const cl0 = (det && det.checklist || [])[0];
      if (cl0) await doer.put(`/tasks/checklist/${cl0.id}`, { done: true }, { soft: true });
      await doer.post('/comments', { entity: 'task', entity_id: id, body: `Đã nhận việc, sẽ hoàn thành trước hạn (bình luận mẫu ${i + 1}).` }, { soft: true });

      let got = 'todo';
      if (want !== 'todo') {
        await doer.post(`/tasks/${id}/start`, {}, { soft: true });
        await doer.post(`/tasks/${id}/progress`, { progress: want === 'doing' ? 30 + (i % 5) * 10 : 90, note: 'Cập nhật tiến độ mẫu.' }, { soft: true });
        got = 'doing';
      }
      if (want === 'review' || want === 'done') {
        const s = await doer.post(`/tasks/${id}/submit`, { result: 'Đã hoàn thành theo yêu cầu (kết quả mẫu).', force: true }, { soft: true });
        got = (s.data && s.data.status) || 'review';
      }
      if (want === 'done' && got !== 'done') {
        await boss.post(`/tasks/${id}/approve`, { quality: 'dat', note: 'Đạt yêu cầu (duyệt mẫu).' }, { soft: true });
        got = 'done';
      }
      if (want === 'cancelled') { await boss.post(`/tasks/${id}/cancel`, { reason: 'Không còn nhu cầu (lý do mẫu).' }, { soft: true }); got = 'cancelled'; }
      mark(key, { id, code: r.data.code, status: got, assignee });
      console.log(`    việc #${id} ${r.data.code || ''} → ${got} (${assignee})`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/tasks', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 3. VĂN BẢN (docs) — KHÔNG tạo văn bản mật
phase('docs', async () => {
  const clerk = await as('vanthu.mau');           // vai trò clerk: vào sổ VB đến, cấp số, phát hành
  const meta = (await clerk.get('/docs/meta')).data;
  const books = meta.books || [];
  const leaderIds = (meta.leaderIds || []).length ? meta.leaderIds : [uid('gd.mau')];
  const hcth = did('HCTH');

  // --- 5 văn bản ĐẾN, đi qua các trạng thái khác nhau
  const IN = [
    { symbol: '101/UBND-VP', issuer: 'Ủy ban nhân dân phường Mẫu', type: 'CV', urgency: 'normal', summary: 'V/v đôn đốc tiến độ Dự án mẫu A', to: 'done' },
    { symbol: '102/SXD-QLXD', issuer: 'Sở Xây dựng Mẫu', type: 'CV', urgency: 'urgent', summary: 'V/v hướng dẫn thủ tục nghiệm thu công trình (văn bản mẫu)', to: 'processing' },
    { symbol: '45/QĐ-UBND', issuer: 'Ủy ban nhân dân phường Mẫu', type: 'QD', urgency: 'normal', summary: 'Quyết định mẫu về phê duyệt kế hoạch lựa chọn nhà thầu', to: 'pending_direction' },
    { symbol: '12/TB-PKT', issuer: 'Phòng Kinh tế Mẫu', type: 'TB', urgency: 'normal', summary: 'Thông báo mẫu về lịch kiểm tra định kỳ', to: 'registered' },
    { symbol: '08/GM-UBND', issuer: 'Ủy ban nhân dân phường Mẫu', type: 'GM', urgency: 'very_urgent', summary: 'Giấy mời mẫu dự họp giao ban quý', to: 'archived' },
  ];
  for (let i = 0; i < IN.length; i++) {
    const v = IN[i]; const key = `docs:den${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const fid = await clerk.upload(`van-ban-den-mau-${i + 1}.txt`, `Nội dung văn bản đến mẫu ${i + 1} — dữ liệu giả.`);
      const r = await clerk.post('/docs/incoming', {
        received_date: d(-(i + 1)), symbol: v.symbol, doc_date: d(-(i + 2)), issuer: v.issuer,
        type_code: v.type, summary: v.summary, urgency: v.urgency, secrecy: 'normal',
        pages: 2 + i, channel: ['qlvb', 'email', 'post', 'direct'][i % 4], file_ids: [fid],
      });
      const id = r.data.id;
      await clerk.post('/comments', { entity: 'doc_incoming', entity_id: id, body: 'Đã vào sổ, trình lãnh đạo xem xét (bình luận mẫu).' }, { soft: true });
      let st = 'registered';
      if (v.to !== 'registered') {
        if (v.to === 'archived') { await clerk.post(`/docs/incoming/${id}/archive`, { note: 'Lưu để biết (ghi chú mẫu).' }); st = 'archived'; }
        else {
          await clerk.post(`/docs/incoming/${id}/submit`, { leader_id: leaderIds[0], note: 'Kính trình lãnh đạo (ghi chú mẫu).' });
          st = 'pending_direction';
          if (v.to === 'processing' || v.to === 'done') {
            const leader = await as(C.byId[leaderIds[0]] ? C.byId[leaderIds[0]].username : 'gd.mau');
            await leader.post(`/docs/incoming/${id}/direct`, {
              direction: 'Giao Phòng HCTH chủ trì xử lý, báo cáo kết quả (ý kiến mẫu).', mode: 'assign',
              main_user_id: uid('cv1.hcth'), main_dept_id: hcth, due_date: d(10 + i),
            });
            st = 'processing';
            if (v.to === 'done') {
              const handler = await as('cv1.hcth');
              await handler.post(`/docs/incoming/${id}/complete`, { result: 'Đã xử lý xong, có văn bản trả lời (kết quả mẫu).' });
              st = 'done';
            }
          }
        }
      }
      mark(key, { id, status: st, symbol: v.symbol });
      console.log(`    VB đến #${id} ${v.symbol} → ${st}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/docs/incoming', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }

  // --- 4 văn bản ĐI
  const OUT = [
    { type: 'CV', summary: 'V/v báo cáo tiến độ Dự án mẫu A tháng này', signer: 'gd.mau', mode: 'gd', to: 'issued' },
    { type: 'BC', summary: 'Báo cáo mẫu kết quả thực hiện nhiệm vụ quý', signer: 'gd.mau', mode: 'gd', to: 'signed' },
    { type: 'TTR', summary: 'Tờ trình mẫu đề nghị phê duyệt dự toán mua sắm', signer: 'pgd.mau', mode: 'kt', to: 'signing' },
    { type: 'GM', summary: 'Giấy mời mẫu dự họp rà soát tiến độ Dự án mẫu B', signer: 'tp.hcth', mode: 'tl', to: 'draft' },
  ];
  for (let i = 0; i < OUT.length; i++) {
    const v = OUT[i]; const key = `docs:di${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const drafter = await as('cv1.hcth');
      const draftId = await drafter.upload(`du-thao-mau-${i + 1}.txt`, `Dự thảo văn bản đi mẫu ${i + 1} — dữ liệu giả.`);
      const r = await drafter.post('/docs/outgoing', {
        type_code: v.type, dept_id: hcth, summary: v.summary, sign_mode: v.mode,
        signer_id: uid(v.signer), reviewer_id: uid('tp.hcth'),
        recipients: 'Ủy ban nhân dân phường Mẫu; các phòng, tổ thuộc Ban', copies: 3,
        urgency: 'normal', secrecy: 'normal', file_ids: [draftId],
      });
      const id = r.data.id;
      await drafter.post('/comments', { entity: 'doc_outgoing', entity_id: id, body: 'Dự thảo đã soạn xong, nhờ ký nháy (bình luận mẫu).' }, { soft: true });
      let st = 'draft';
      if (v.to !== 'draft') {
        await drafter.post(`/docs/outgoing/${id}/submit`, {});
        st = 'reviewing';
        const reviewer = await as('tp.hcth');
        await reviewer.post(`/docs/outgoing/${id}/review`, { note: 'Đã ký nháy (ghi chú mẫu).' });
        st = 'signing';
        if (v.to === 'signed' || v.to === 'issued') {
          const signer = await as(v.signer);
          await signer.post(`/docs/outgoing/${id}/sign`, { note: 'Đã ký (ghi chú mẫu).' });
          st = 'signed';
          if (v.to === 'issued') {
            await clerk.upload(`ban-da-ky-mau-${i + 1}.txt`, `Bản đã ký mẫu ${i + 1} — dữ liệu giả.`, 'text/plain', 'doc_outgoing_signed', id);
            await clerk.post(`/docs/outgoing/${id}/issue`, { issued_date: d(0), copies: 3, recipients: 'Như trên' });
            st = 'issued';
          }
        }
      }
      mark(key, { id, status: st, type: v.type });
      console.log(`    VB đi #${id} ${v.type} → ${st}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/docs/outgoing', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }

  // --- 2 văn bản NỘI BỘ
  const INT = [
    { type: 'TB', summary: 'Thông báo mẫu về lịch trực cơ quan', to: 'issued' },
    { type: 'TB', summary: 'Thông báo mẫu về sử dụng phần mềm điều hành', to: 'pending' },
  ];
  for (let i = 0; i < INT.length; i++) {
    const v = INT[i]; const key = `docs:nb${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const bookTypes = (b) => b.type_codes || b.types || [];
      const book = books.find((b) => (Array.isArray(bookTypes(b)) ? bookTypes(b) : JSON.parse(bookTypes(b) || '[]')).includes(v.type));
      if (!book) { note('GET /api/docs/meta', 'không có sổ văn bản nội bộ'); break; }
      const r = await clerk.post('/docs/internal', {
        book_id: book.id, type_code: v.type, dept_id: hcth, summary: v.summary,
        content: `Nội dung thông báo nội bộ mẫu ${i + 1}. Dữ liệu giả, không dùng cho việc thật.`,
        urgency: 'normal', require_confirm: true, read_deadline: d(7),
        recipient_dept_ids: [hcth, did('KHTC')], recipient_user_ids: [uid('gd.mau')],
      });
      const id = r.data.id;
      let st = 'draft';
      await clerk.post(`/docs/internal/${id}/submit`, {}); st = 'pending';
      if (v.to === 'issued') { await clerk.post(`/docs/internal/${id}/issue`, { issued_date: d(0) }); st = 'issued'; }
      mark(key, { id, status: st });
      console.log(`    VB nội bộ #${id} → ${st}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/docs/internal', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 4. NGHỈ PHÉP (timeoff)
phase('timeoff', async () => {
  const hr = await as('tccb.mau');                 // vai trò hr: timeoff.manage
  const types = (await hr.get('/timeoff/types')).data;
  const byCode = Object.fromEntries((Array.isArray(types) ? types : []).map((t) => [t.code, t]));
  // Lưu ý quy định nghiệp vụ thật: loại Nghỉ phép năm phải nộp trước ≥3 ngày làm việc, và khoảng nghỉ
  // phải có ít nhất một ngày làm việc — nên mọi mốc dưới đây dùng dWork() để nhảy qua thứ Bảy, Chủ nhật.
  const PLAN = [
    { code: 'PN', who: 'cv1.hcth', from: 8, to: 8, part: 'full', want: 'approved', reason: 'Nghỉ phép năm, giải quyết việc gia đình (lý do mẫu).' },
    { code: 'PN', who: 'cv1.qlct', from: 10, to: 12, part: 'full', want: 'pending', reason: 'Nghỉ phép năm dài ngày (lý do mẫu).' },
    { code: 'PN', who: 'kt.mau', from: 9, to: 9, part: 'am', want: 'approved', reason: 'Nghỉ nửa buổi sáng (lý do mẫu).' },
    { code: 'CT', who: 'cv1.bt', from: 4, to: 5, part: 'full', want: 'approved', reason: 'Đi công tác hiện trường (lý do mẫu).', location: 'Dự án mẫu B, Khu phố Mẫu' },
    { code: 'KL', who: 'vanthu.mau', from: 14, to: 14, part: 'full', want: 'rejected', reason: 'Xin nghỉ không lương (lý do mẫu).' },
    { code: 'PN', who: 'cntt.mau', from: 16, to: 16, part: 'pm', want: 'pending', reason: 'Nghỉ nửa buổi chiều (lý do mẫu).' },
  ];
  for (let i = 0; i < PLAN.length; i++) {
    const p = PLAN[i]; const key = `timeoff:don${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const t = byCode[p.code];
      if (!t) { note('GET /api/timeoff/types', `thiếu loại nghỉ ${p.code}`); continue; }
      const cl = await as(p.who);
      const body = {
        type_id: t.id, reason: p.reason, from_date: dWork(p.from), to_date: dWork(p.to),
        unit: 'day', from_part: p.part, to_part: p.part,
        handover_user_id: p.who === 'cv1.hcth' ? uid('vanthu.mau') : undefined,
        handover_note: 'Bàn giao công việc trong thời gian nghỉ (ghi chú mẫu).',
      };
      if (p.location) body.location = p.location;
      if (t.require_attachment) body.file_ids = [await cl.upload(`minh-chung-mau-${i + 1}.txt`, 'Minh chứng mẫu — dữ liệu giả.')];
      const r = await cl.post('/timeoff/requests', body);
      const id = r.data.id;
      let st = r.data.status || 'pending';
      if (st === 'pending' && (p.want === 'approved' || p.want === 'rejected')) {
        const appr = C.byId[r.data.approver_id];
        for (const un of [appr && appr.username, 'gd.mau', 'pgd.mau'].filter(Boolean)) {
          const a = await as(un);
          const res = p.want === 'rejected'
            ? await a.post(`/timeoff/requests/${id}/reject`, { reason: 'Chưa bố trí được người thay (lý do mẫu).' }, { soft: true })
            : await a.post(`/timeoff/requests/${id}/approve`, { note: 'Đồng ý (ghi chú mẫu).' }, { soft: true });
          if (res.status < 400) { st = p.want; break; }
        }
      }
      mark(key, { id, status: st, code: p.code, who: p.who });
      console.log(`    đơn #${id} ${p.code} (${p.who}) → ${st}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/timeoff/requests', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 5. CHẤM CÔNG (attendance)
phase('attendance', async () => {
  const key = 'attendance:proxy';
  if (doneKey(key)) return;
  try {
    const hr = await as('tccb.mau');               // attendance.manage
    const who = ['cv1.hcth', 'vanthu.mau', 'cntt.mau', 'kt.mau', 'cv1.qlct', 'cv1.bt', 'bv.mau'].map(uid);
    let done = 0;
    for (let back = 1; back <= 6; back++) {
      const day = d(-back);
      if (new Date(day).getDay() === 0 || new Date(day).getDay() === 6) continue;    // bỏ thứ Bảy, Chủ nhật
      const r = await hr.post('/attendance/proxy-punch', {
        user_ids: who, date: day,
        check_in: ['07:28', '07:35', '07:52', '08:05'][back % 4],
        check_out: ['17:05', '17:00', '16:45', '17:30'][back % 4],
        reason: 'Nhập liệu mẫu cho bản thử giao diện (dữ liệu giả).',
      }, { soft: true });
      if (r.status >= 400) { note('POST /api/attendance/proxy-punch', `${r.status} ${JSON.stringify(r.data).slice(0, 140)}`); break; }
      done += (r.data && r.data.done) || 0;
      console.log(`    chấm công ${day}: ${(r.data && r.data.done) || 0}/${who.length} người`);
    }
    mark(key, { nguoi_luot: done });
  } catch (e) { markFail(key, e); note(e.route || 'POST /api/attendance/proxy-punch', `${e.status || ''} ${e.message}`.slice(0, 180)); }
});

// ============================================================ 6. BẢNG TIN (news) + hỏi đáp
phase('news', async () => {
  const hr = await as('tccb.mau');                 // news.post + manage + kb
  const cats = (await hr.get('/news/categories')).data || [];
  const topics = (await hr.get('/news/qa/topics')).data || [];
  const POSTS = [
    { type: 'announcement', title: 'Thông báo mẫu: lịch trực cơ quan tháng này', pinned: true, important: true },
    { type: 'post', title: 'Tin mẫu: kiểm tra tiến độ Dự án mẫu A', pinned: false },
    { type: 'announcement', title: 'Thông báo mẫu: triển khai phần mềm điều hành nội bộ', pinned: false },
    { type: 'post', title: 'Tin mẫu: hoạt động chào mừng của cơ quan', pinned: false, status: 'draft' },
    { type: 'poll', title: 'Khảo sát mẫu: chọn thời gian họp giao ban hằng tuần', poll: { options: ['Thứ Hai 08:00', 'Thứ Ba 08:00', 'Thứ Sáu 15:00'] } },
  ];
  for (let i = 0; i < POSTS.length; i++) {
    const p = POSTS[i]; const key = `news:bai${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const body = {
        type: p.type, title: p.title, category_id: cats[i % Math.max(cats.length, 1)] && cats[i % cats.length].id,
        body: `<p>Nội dung bài mẫu ${i + 1}. Đây là <b>dữ liệu giả</b> dùng để thử giao diện, không có giá trị pháp lý.</p>`,
        audience: 'all', allow_comments: true, pinned: !!p.pinned, important: !!p.important,
        status: p.status || 'published',
      };
      if (p.poll) body.poll = p.poll;
      const r = await hr.post('/news', body);
      const id = r.data.id;
      if (!p.status) {
        const reader = await as('cv1.hcth');
        await reader.post('/comments', { entity: 'news_post', entity_id: id, body: `Đã đọc và nắm thông tin (bình luận mẫu ${i + 1}).` }, { soft: true });
      }
      mark(key, { id, type: p.type, status: r.data.status });
      console.log(`    bài #${id} ${p.type} → ${r.data.status}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/news', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  // Hỏi đáp: 2 câu hỏi do nhân viên đặt, đồng nghiệp trả lời, người hỏi chấp nhận 1 câu
  const QA = [
    { who: 'cv1.hcth', ans: 'tccb.mau', title: 'Thủ tục tạm ứng công tác phí gồm những giấy tờ gì?', accept: true },
    { who: 'cv1.bt', ans: 'kt.mau', title: 'Hồ sơ thanh toán khối lượng hoàn thành nộp cho ai?', accept: false },
  ];
  for (let i = 0; i < QA.length; i++) {
    const q = QA[i]; const key = `news:hoi${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const asker = await as(q.who);
      const r = await asker.post('/news', {
        type: 'question', title: q.title,
        body: `Nhờ các anh chị hướng dẫn giúp (câu hỏi mẫu ${i + 1}).`,
        qa_topic_id: topics[i % Math.max(topics.length, 1)] && topics[i % topics.length].id,
      });
      const id = r.data.id;
      const ans = await as(q.ans);
      const c = await ans.post('/comments', { entity: 'news_post', entity_id: id, body: `Trả lời mẫu ${i + 1}: hồ sơ gồm giấy đề nghị, dự trù kinh phí và văn bản cử đi công tác.` });
      if (q.accept && c.data && c.data.id) await asker.post(`/news/${id}/accept`, { comment_id: c.data.id }, { soft: true });
      mark(key, { id, answer_id: c.data && c.data.id, accepted: !!q.accept });
      console.log(`    hỏi đáp #${id} (${q.who}) — đã trả lời${q.accept ? ', đã chấp nhận' : ''}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/news (question)', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 7. LỊCH HỌP (meetings)
phase('meetings', async () => {
  const clerk = await as('vanthu.mau');
  const rooms = (await clerk.get('/meetings/rooms?active=1')).data || [];
  const MT = [
    { title: 'Họp giao ban mẫu đầu tuần', kind: 'weekly_briefing', off: 2, chair: 'gd.mau', sec: 'vanthu.mau', members: ['tp.hcth', 'tp.khtc', 'tp.qlct', 'tp.bt'], week: true, concl: true },
    { title: 'Họp mẫu rà soát tiến độ Dự án mẫu A', kind: 'topic', off: 3, chair: 'pgd.mau', sec: 'cv1.hcth', members: ['tp.qlct', 'cv1.qlct', 'kt.mau'], concl: false },
    { title: 'Họp mẫu phòng Hành chính - Tổng hợp', kind: 'dept', off: 5, chair: 'tp.hcth', sec: 'cv1.hcth', members: ['vanthu.mau', 'tccb.mau', 'cntt.mau', 'bv.mau'], concl: false },
    { title: 'Họp mẫu với đơn vị tư vấn (bên ngoài)', kind: 'external', off: -2, chair: 'pgd.mau', sec: 'cv1.qlct', members: ['tp.qlct', 'tp.khtc'], concl: true },
  ];
  for (let i = 0; i < MT.length; i++) {
    const m = MT[i]; const key = `meetings:cuoc${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const cl = await as(m.sec);
      const body = {
        title: m.title, kind: m.kind,
        start_at: dt(m.off, ['08:00', '09:30', '14:00', '15:30'][i % 4]),
        end_at: dt(m.off, ['09:30', '11:00', '15:30', '17:00'][i % 4]),
        chair_id: uid(m.chair), secretary_id: uid(m.sec), member_ids: m.members.map(uid),
        agenda: `Nội dung chương trình mẫu ${i + 1}:\n1. Báo cáo tình hình\n2. Thảo luận\n3. Kết luận`,
        in_week_schedule: !!m.week,
      };
      if (rooms[i % Math.max(rooms.length, 1)]) body.room_id = rooms[i % rooms.length].id;
      else body.location = 'Phòng họp mẫu';
      const r = await cl.post('/meetings', body);
      const id = r.data.id;
      await cl.post(`/meetings/${id}/agenda`, { title: 'Báo cáo tiến độ (mục mẫu)', presenter_id: uid(m.members[0]), duration_min: 20 }, { soft: true });
      await cl.post(`/meetings/${id}/notes`, { body: `Ghi chú mẫu cho cuộc họp ${i + 1}.` }, { soft: true });
      if (m.concl) {
        await cl.post(`/meetings/${id}/conclusions`, { content: `Giao Phòng HCTH hoàn thiện hồ sơ trước ngày ${d(14)} (kết luận mẫu).`, assignee_id: uid(m.members[0]), due_date: d(14) }, { soft: true });
        await cl.put(`/meetings/${id}/minutes`, { minutes: `Biên bản mẫu cuộc họp ${i + 1}. Dữ liệu giả.` }, { soft: true });
      }
      // vài phản hồi tham dự
      const guest = await as(m.members[m.members.length - 1]);
      await guest.post(`/meetings/${id}/respond`, { response: i % 3 === 2 ? 'decline' : 'accept', note: i % 3 === 2 ? 'Bận công tác (lý do mẫu).' : '' }, { soft: true });
      mark(key, { id, kind: m.kind });
      console.log(`    cuộc họp #${id} ${m.kind} — ${m.title}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/meetings', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 8. ĐẶT LỊCH (booking)
phase('booking', async () => {
  const clerk = await as('vanthu.mau');            // booking.manage
  let resources = (await clerk.get('/booking/resources')).data || [];
  if (!Array.isArray(resources)) resources = resources.items || [];
  const pick = (kind) => resources.find((r) => r.kind === kind);
  const BK = [
    { kind: 'vehicle', who: 'cv1.qlct', off: 3, title: 'Đi kiểm tra hiện trường Dự án mẫu B', dest: 'Khu phố Mẫu, phường Mẫu', want: 'approved' },
    { kind: 'vehicle', who: 'cv1.bt', off: 6, title: 'Đi làm việc với hộ dân (lượt mẫu)', dest: 'Số 1 Đường Mẫu', want: 'pending' },
    { kind: 'equipment', who: 'cntt.mau', off: 4, title: 'Mượn thiết bị trình chiếu phục vụ tập huấn', want: 'approved' },
    { kind: 'room', who: 'cv1.hcth', off: 8, title: 'Đặt phòng họp cho buổi làm việc nội bộ', want: 'pending' },
  ];
  for (let i = 0; i < BK.length; i++) {
    const b = BK[i]; const key = `booking:luot${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const res = pick(b.kind);
      if (!res) { note('GET /api/booking/resources', `không có tài nguyên loại ${b.kind}`); continue; }
      const cl = await as(b.who);
      const body = {
        resource_kind: b.kind, resource_id: res.id, title: b.title,
        start_at: dt(b.off, ['08:00', '13:30', '09:00', '14:00'][i % 4]),
        end_at: dt(b.off, ['11:00', '16:30', '11:00', '16:00'][i % 4]),
        note: 'Lượt đặt mẫu — dữ liệu giả.', participants: [uid(b.who)],
      };
      if (b.kind === 'vehicle') { body.destination = b.dest; body.passengers = 2; }
      const r = await cl.post('/booking/bookings', body);
      const id = r.data.id;
      let st = r.data.status || 'pending';
      if (st === 'pending' && b.want === 'approved') {
        const ap = await clerk.post(`/booking/bookings/${id}/approve`, { note: 'Đồng ý (ghi chú mẫu).' }, { soft: true });
        if (ap.status < 400) st = 'approved';
      }
      mark(key, { id, status: st, kind: b.kind });
      console.log(`    lượt đặt #${id} ${b.kind} → ${st}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/booking/bookings', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 9. TRÒ CHUYỆN (chat)
phase('chat', async () => {
  const CH = [
    { key: 'kenh1', owner: 'tp.hcth', name: 'Kênh mẫu — Phòng Hành chính - Tổng hợp', members: ['cv1.hcth', 'vanthu.mau', 'tccb.mau', 'cntt.mau'],
      msgs: [['tp.hcth', 'Đề nghị các anh chị cập nhật tiến độ công việc trước thứ Sáu (tin mẫu).'],
        ['cv1.hcth', 'Dạ em đã cập nhật xong phần của em ạ.'],
        ['vanthu.mau', 'Em đã vào sổ văn bản đến hôm nay, mời anh chị xem.']] },
    { key: 'kenh2', owner: 'tp.qlct', name: 'Kênh mẫu — Dự án mẫu A', members: ['cv1.qlct', 'kt.mau', 'tp.khtc'],
      msgs: [['tp.qlct', 'Tuần này tập trung hoàn thiện hồ sơ nghiệm thu (tin mẫu).'],
        ['cv1.qlct', 'Em đang làm, dự kiến xong trước cuối tuần.'],
        ['kt.mau', 'Bên em cần thêm bảng khối lượng để đối chiếu ạ.']] },
    { key: 'nhom1', owner: 'gd.mau', name: 'Nhóm mẫu — Lãnh đạo Ban', members: ['pgd.mau', 'tp.hcth'],
      msgs: [['gd.mau', 'Sáng mai họp giao ban đúng giờ (tin mẫu).'],
        ['pgd.mau', 'Vâng, tôi đã nắm.']] },
  ];
  for (const c of CH) {
    const key = `chat:${c.key}`;
    if (doneKey(key)) continue;
    try {
      const own = await as(c.owner);
      const r = await own.post('/chat/conversations', {
        name: c.name, description: 'Kênh mẫu phục vụ thử giao diện — dữ liệu giả.',
        member_ids: c.members.map(uid),
      });
      const id = r.data.id;
      let n = 0;
      for (const [who, text] of c.msgs) {
        const cl = await as(who);
        const m = await cl.post(`/chat/conversations/${id}/messages`, { body: text }, { soft: true });
        if (m.status < 400) n++;
      }
      mark(key, { id, messages: n });
      console.log(`    ${c.key} #${id} — ${n} tin nhắn`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/chat/conversations', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 10. KHO TÀI LIỆU (drive)
phase('drive', async () => {
  const clerk = await as('vanthu.mau');            // drive.org_manage
  const FOLDERS = [
    { key: 'tm1', name: 'Hồ sơ Dự án mẫu A', space: 'org' },
    { key: 'tm2', name: 'Văn bản mẫu đi – đến', space: 'dept' },
    { key: 'tm3', name: 'Biểu mẫu dùng chung (mẫu)', space: 'org' },
  ];
  const fid = {};
  for (const f of FOLDERS) {
    const key = `drive:${f.key}`;
    if (doneKey(key)) { fid[f.key] = progress[key].id; continue; }
    try {
      const r = await clerk.post('/drive/folders', { name: f.name, space: f.space, description: 'Thư mục mẫu — dữ liệu giả.' });
      fid[f.key] = r.data.id; mark(key, { id: r.data.id, name: f.name });
      console.log(`    thư mục #${r.data.id} ${f.name} (${f.space})`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/drive/folders', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  const FILES = [
    { key: 'tep1', folder: 'tm1', name: 'bao-cao-tien-do-mau.txt', text: 'BÁO CÁO TIẾN ĐỘ MẪU\nDữ liệu giả, không dùng cho việc thật.\n1. Khối lượng đã thực hiện: 45%\n2. Khó khăn, vướng mắc: không\n' },
    { key: 'tep2', folder: 'tm1', name: 'danh-muc-hang-muc-mau.csv', text: 'Hạng mục,Đơn vị,Khối lượng\nSan nền,m3,1200\nMóng,m3,350\nKết cấu,tấn,80\n', mime: 'text/csv' },
    { key: 'tep3', folder: 'tm2', name: 'so-theo-doi-van-ban-mau.csv', text: 'Số,Ngày,Trích yếu\n101,2026-12-20,Văn bản mẫu số một\n102,2026-12-21,Văn bản mẫu số hai\n', mime: 'text/csv' },
    { key: 'tep4', folder: 'tm3', name: 'mau-giay-de-nghi.txt', text: 'GIẤY ĐỀ NGHỊ (MẪU)\nKính gửi: Ban Giám đốc\nNội dung: ..................\nDữ liệu giả.\n' },
  ];
  for (const f of FILES) {
    const key = `drive:${f.key}`;
    if (doneKey(key)) continue;
    try {
      const up = await clerk.upload(f.name, f.text, f.mime || 'text/plain');
      const body = { file_ids: [up] };
      if (fid[f.folder]) body.folder_id = fid[f.folder]; else body.space = 'my';
      const r = await clerk.post('/drive/files', body);
      const id = (r.data.items && r.data.items[0] && r.data.items[0].id) || r.data.id;
      mark(key, { id, name: f.name });
      console.log(`    tệp #${id} ${f.name}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/drive/files', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 11. MỤC TIÊU (goals)
phase('goals', async () => {
  const gd = await as('gd.mau');                   // Giám đốc: được tạo/sửa kỳ và mục tiêu cấp Ban
  let periodId = progress['goals:ky1'] && progress['goals:ky1'].id;
  if (!periodId) {
    try {
      const quarter = Math.floor(today.getMonth() / 3) + 1;
      let r = await gd.post('/goals/periods', { kind: 'quarter', year: YEAR, quarter, note: 'Kỳ mẫu — dữ liệu giả.' }, { soft: true });
      if (r.status >= 400) {                       // kỳ đã có sẵn (seed hoặc lần chạy trước) → dùng lại
        const list = (await gd.get('/goals/periods')).data;
        const rows = Array.isArray(list) ? list : (list.rows || list.items || []);
        const found = rows.find((x) => x.year === YEAR && x.quarter === quarter) || rows[0];
        if (!found) throw new Error('không tạo và không tìm thấy kỳ mục tiêu nào');
        r = { data: { id: found.id } };
        console.log(`    dùng lại kỳ mục tiêu có sẵn #${found.id} (${found.name || ''})`);
      }
      periodId = r.data.id; mark('goals:ky1', { id: periodId });
      console.log(`    kỳ mục tiêu #${periodId}`);
    } catch (e) { markFail('goals:ky1', e); note(e.route || 'POST /api/goals/periods', `${e.status || ''} ${e.message}`.slice(0, 180)); return; }
  }
  const GOALS = [
    { key: 'mt1', who: 'gd.mau', level: 'org', title: 'Hoàn thành kế hoạch đầu tư công năm (mục tiêu mẫu)', dept: null,
      krs: [{ title: 'Giải ngân đạt tỷ lệ kế hoạch', kind: 'percent', target: 95, unit: '%', cur: 62 },
        { title: 'Số dự án hoàn thành', kind: 'number', target: 4, unit: 'dự án', cur: 2 }] },
    { key: 'mt2', who: 'gd.mau', level: 'dept', title: 'Nâng chất lượng công tác hành chính, văn thư (mục tiêu mẫu)', dept: 'HCTH',
      krs: [{ title: 'Tỷ lệ văn bản xử lý đúng hạn', kind: 'percent', target: 100, unit: '%', cur: 88 },
        { title: 'Số lượt tập huấn nội bộ', kind: 'number', target: 3, unit: 'lượt', cur: 1 }] },
    { key: 'mt3', who: 'gd.mau', level: 'dept', title: 'Bảo đảm tiến độ giải phóng mặt bằng (mục tiêu mẫu)', dept: 'BTPTQD',
      krs: [{ title: 'Số hồ sơ hộ dân hoàn tất', kind: 'number', target: 20, unit: 'hồ sơ', cur: 7 },
        { title: 'Hoàn thành bàn giao mặt bằng', kind: 'boolean', target: 1, unit: '', cur: 0 }] },
  ];
  for (const g of GOALS) {
    const key = `goals:${g.key}`;
    if (doneKey(key)) continue;
    try {
      const body = { period_id: periodId, title: g.title, level: g.level, description: 'Mục tiêu mẫu — dữ liệu giả.', weight: 1, checkin_freq: 'weekly', visibility: 'public' };
      if (g.dept) body.department_id = did(g.dept);
      const r = await gd.post('/goals', body);
      const gid = r.data.id;
      const krIds = [];
      for (const k of g.krs) {
        const kr = await gd.post(`/goals/${gid}/krs`, {
          title: k.title, kind: k.kind, start_value: 0,
          target_value: k.target, unit: k.unit, weight: 1, due_date: d(45),
        }, { soft: true });
        if (kr.status < 400 && kr.data && kr.data.id) krIds.push([kr.data.id, k.cur]);
      }
      if (krIds.length) {
        await gd.post(`/goals/${gid}/checkins`, {
          confidence: ['on_track', 'at_risk', 'off_track'][GOALS.indexOf(g) % 3],
          note: 'Cập nhật tiến độ mẫu.',
          values: Object.fromEntries(krIds.map(([id, v]) => [String(id), v])),
        }, { soft: true });
      }
      await gd.post('/comments', { entity: 'goal', entity_id: gid, body: 'Đề nghị các phòng bám sát chỉ tiêu (bình luận mẫu).' }, { soft: true });
      mark(key, { id: gid, krs: krIds.length });
      console.log(`    mục tiêu #${gid} ${g.level} — ${krIds.length} KR`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/goals', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 12. TÀI SẢN (assets)
phase('assets', async () => {
  const am = await as('tp.hcth');                  // asset_manager
  const meta = (await am.get('/assets/meta')).data;
  const cat = (code) => (meta.categories || []).find((c) => c.code === code) || (meta.categories || [])[0];
  const store = (meta.locations || []).find((l) => l.is_store) || (meta.locations || [])[0];
  const src = (code) => (meta.sources || []).find((s) => s.code === code) || (meta.sources || [])[0];
  const AS = [
    { name: 'Máy vi tính để bàn mẫu 01', cat: 'CNTT', cost: 18000000, holder: 'cv1.hcth' },
    { name: 'Máy in laser mẫu 02', cat: 'CNTT', cost: 12500000, holder: 'vanthu.mau' },
    { name: 'Máy chiếu mẫu 03', cat: 'MMVP', cost: 15000000, holder: null },
    { name: 'Bàn làm việc mẫu 04', cat: 'CCDC', cost: 4800000, holder: null, qty: 4 },
    { name: 'Xe ô tô con mẫu 05', cat: 'OTO', cost: 850000000, holder: null },
    { name: 'Máy điều hòa mẫu 06', cat: 'MMK', cost: 22000000, holder: 'cntt.mau' },
  ];
  for (let i = 0; i < AS.length; i++) {
    const a = AS[i]; const key = `assets:ts${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const c = cat(a.cat);
      const body = {
        name: a.name, category_id: c && c.id, spec: `Thông số kỹ thuật mẫu ${i + 1}`,
        serial_no: `SN-MAU-${String(i + 1).padStart(4, '0')}`, origin_country: 'Việt Nam',
        manufacture_year: YEAR - 2, purchase_date: d(-400 + i * 10), in_use_date: d(-380 + i * 10),
        original_cost: a.cost, source_id: src('NSNN') && src('NSNN').id,
        supplier: 'Công ty mẫu cung cấp thiết bị', voucher_no: `HD-MAU-${i + 1}`, voucher_date: d(-400 + i * 10),
        quantity: a.qty || 1, location_id: store && store.id,
        department_id: did('HCTH'), note: 'Tài sản mẫu — dữ liệu giả.',
      };
      if (a.holder) body.holder_id = uid(a.holder);
      const r = await am.post('/assets', body);
      mark(key, { id: r.data.id, code: r.data.code, name: a.name });
      console.log(`    tài sản #${r.data.id} ${r.data.code || ''} ${a.name}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/assets', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  // một biên bản cấp phát để màn hình biến động có dữ liệu
  if (!doneKey('assets:bb1') && doneKey('assets:ts3')) {
    try {
      const r = await am.post('/assets/moves', {
        type: 'allocate', asset_ids: [progress['assets:ts3'].id], move_date: d(-5),
        to_user_id: uid('cntt.mau'), giver_id: uid('tp.hcth'), receiver_id: uid('cntt.mau'),
        reason: 'Cấp phát phục vụ công tác (lý do mẫu).',
      });
      await (await as('cntt.mau')).post(`/assets/moves/${r.data.id}/confirm`, { note: 'Đã nhận đủ (ghi chú mẫu).' }, { soft: true });
      mark('assets:bb1', { id: r.data.id, status: r.data.status });
      console.log(`    biên bản cấp phát #${r.data.id}`);
    } catch (e) { markFail('assets:bb1', e); note(e.route || 'POST /api/assets/moves', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 13. BẢNG DỮ LIỆU (tables)
phase('tables', async () => {
  const cl = await as('tp.hcth');
  let tid = progress['tables:bang1'] && progress['tables:bang1'].id;
  let cols = progress['tables:bang1'] && progress['tables:bang1'].cols;
  if (!tid) {
    try {
      const r = await cl.post('/tables', { name: 'Danh sách nhà thầu (bảng mẫu)', description: 'Bảng dữ liệu mẫu — dữ liệu giả.' });
      tid = r.data.id;
      const det = (await cl.get(`/tables/${tid}`)).data;
      const primary = (det.columns || [])[0];
      const add = async (name, type, options) => {
        const c = await cl.post(`/tables/${tid}/columns`, options ? { name, type, options } : { name, type }, { soft: true });
        return c.status < 400 ? c.data.id : null;
      };
      cols = {
        ten: primary && primary.id,
        mst: await add('Mã số thuế', 'text'),
        gia_tri: await add('Giá trị hợp đồng', 'currency', { decimals: 0, unit: 'đồng' }),
        so_luong: await add('Số lượng gói', 'number', { decimals: 0 }),
        ngay: await add('Ngày ký', 'date', { with_time: false }),
        trang_thai: await add('Trạng thái', 'select', { choices: [{ label: 'Đang thực hiện', color: 'blue' }, { label: 'Hoàn thành', color: 'green' }, { label: 'Tạm dừng', color: 'orange' }] }),
        dau_moi: await add('Đầu mối theo dõi', 'user', { multi: false }),
        ghi_chu: await add('Ghi chú', 'longtext'),
      };
      mark('tables:bang1', { id: tid, cols });
      console.log(`    bảng #${tid} với ${Object.values(cols).filter(Boolean).length} cột`);
    } catch (e) { markFail('tables:bang1', e); note(e.route || 'POST /api/tables', `${e.status || ''} ${e.message}`.slice(0, 180)); return; }
  }
  const ROWS = [
    ['Công ty mẫu số 01', '0100000001', 1500000000, 2, d(-120), 'Đang thực hiện', 'cv1.qlct'],
    ['Công ty mẫu số 02', '0100000002', 850000000, 1, d(-95), 'Hoàn thành', 'cv1.qlct'],
    ['Công ty mẫu số 03', '0100000003', 2300000000, 3, d(-80), 'Đang thực hiện', 'kt.mau'],
    ['Công ty mẫu số 04', '0100000004', 420000000, 1, d(-60), 'Tạm dừng', 'tp.qlct'],
    ['Công ty mẫu số 05', '0100000005', 1750000000, 2, d(-45), 'Đang thực hiện', 'cv1.qlct'],
    ['Công ty mẫu số 06', '0100000006', 600000000, 1, d(-30), 'Hoàn thành', 'kt.mau'],
    ['Công ty mẫu số 07', '0100000007', 3100000000, 4, d(-20), 'Đang thực hiện', 'tp.qlct'],
    ['Công ty mẫu số 08', '0100000008', 980000000, 1, d(-10), 'Đang thực hiện', 'cv1.qlct'],
  ];
  for (let i = 0; i < ROWS.length; i++) {
    const key = `tables:dong${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const [ten, mst, gt, sl, ngay, tt, who] = ROWS[i];
      const data = {};
      const set = (cid, v) => { if (cid) data[`c${cid}`] = v; };
      set(cols.ten, ten); set(cols.mst, mst); set(cols.gia_tri, gt); set(cols.so_luong, sl);
      set(cols.ngay, ngay); set(cols.trang_thai, tt); set(cols.dau_moi, uid(who));
      set(cols.ghi_chu, `Ghi chú mẫu cho dòng ${i + 1}. Dữ liệu giả.`);
      const r = await cl.post(`/tables/${tid}/records`, { data });
      mark(key, { id: r.data.id });
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/tables/:id/records', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  console.log(`    đã nạp ${ROWS.length} dòng vào bảng #${tid}`);
});

// ============================================================ 14. DỰ ÁN ĐẦU TƯ (ipm)
phase('ipm', async () => {
  const man = await as('tp.qlct');                 // ipm_manager
  const fin = await as('tp.khtc');                 // ipm_finance
  const PR = [
    { key: 'da1', code: 'DAMAU-A', name: 'Dự án mẫu A — Cải tạo trụ sở làm việc', type: 'DD', level: 'III', phase: 'execute' },
    { key: 'da2', code: 'DAMAU-B', name: 'Dự án mẫu B — Nâng cấp tuyến đường nội bộ', type: 'GT', level: 'III', phase: 'execute' },
  ];
  const pid = {};
  for (const p of PR) {
    const key = `ipm:${p.key}`;
    if (doneKey(key)) { pid[p.key] = progress[key].id; continue; }
    try {
      const r = await man.post('/ipm/projects', {
        code: p.code, name: p.name, group_code: 'C', work_type: p.type, work_level: p.level,
        location: 'Khu phố Mẫu, phường Mẫu', scale: 'Quy mô mẫu phục vụ thử giao diện.',
        funding_sources: ['NSTP', 'NSP'], start_year: YEAR - 1, end_year: YEAR + 1,
        phase: p.phase, status: 'active', department_id: did('QLCTXD'), officer_id: uid('cv1.qlct'),
        description: 'Dự án mẫu — dữ liệu giả, không dùng cho việc thật.',
      });
      pid[p.key] = r.data.id; mark(key, { id: r.data.id, code: p.code });
      console.log(`    dự án đầu tư #${r.data.id} ${p.code}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/ipm/projects', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  // Quyết định chủ trương + phê duyệt (phải có 'approve' trước 'adjust')
  for (const p of PR) {
    const key = `ipm:${p.key}-qd`;
    if (doneKey(key) || !pid[p.key]) continue;
    try {
      await man.post(`/ipm/projects/${pid[p.key]}/decisions`, { kind: 'policy', number: `10/NQ-MAU-${p.key}`, date: d(-500), authority: 'Hội đồng nhân dân phường Mẫu', content: 'Quyết định chủ trương đầu tư (mẫu).' }, { soft: true });
      await man.post(`/ipm/projects/${pid[p.key]}/decisions`, {
        kind: 'approve', number: `20/QĐ-MAU-${p.key}`, date: d(-420), authority: 'Ủy ban nhân dân phường Mẫu',
        cost_gpmb: 10000000000, cost_construction: 30000000000, cost_equipment: 1000000000,
        cost_management: 1000000000, cost_consulting: 2000000000, cost_other: 1000000000, cost_contingency: 3000000000,
      });
      await man.post(`/ipm/projects/${pid[p.key]}/legal/template`, {}, { soft: true });
      await man.post(`/ipm/projects/${pid[p.key]}/milestones`, { name: 'Khởi công (mốc mẫu)', kind: 'start', planned_date: d(-300), actual_date: d(-295), percent: 100 }, { soft: true });
      await man.post(`/ipm/projects/${pid[p.key]}/progress`, { log_date: d(-7), percent: p.key === 'da1' ? 62 : 38, note: 'Cập nhật tiến độ mẫu.' }, { soft: true });
      mark(key, { ok: true });
      console.log(`    ${p.code}: quyết định + hồ sơ pháp lý + tiến độ`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/ipm/projects/:id/decisions', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  // Nhà thầu → gói thầu → hợp đồng → vốn → giải ngân
  let kid = progress['ipm:nhathau'] && progress['ipm:nhathau'].id;
  if (!kid) {
    try {
      const r = await man.post('/ipm/contractors', {
        name: 'Công ty mẫu số 01 — Xây dựng', tax_code: '0100000001', address: DIACHI(1),
        representative: 'Đại Diện Mẫu', rep_title: 'Giám đốc', phone: PHONE(11), email: 'cty01@example.test',
      });
      kid = r.data.id; mark('ipm:nhathau', { id: kid });
      console.log(`    nhà thầu #${kid}`);
    } catch (e) { markFail('ipm:nhathau', e); note(e.route || 'POST /api/ipm/contractors', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  for (const p of PR) {
    const key = `ipm:${p.key}-goi`;
    if (doneKey(key) || !pid[p.key] || !kid) continue;
    try {
      const g = await man.post('/ipm/packages', {
        project_id: pid[p.key], name: `Gói XL-01 mẫu: Thi công xây dựng (${p.code})`, field: 'XL',
        price: 30000000000, funding_source: 'NSTP', selection_method: 'DTRR', procurement_mode: '1G2T',
        online: true, org_time: `Quý I/${YEAR}`, contract_type: 'DGCD', duration: '360 ngày',
        plan_decision_no: `5/QĐ-MAU-${p.key}`, plan_decision_date: d(-360), status: 'selecting',
      });
      await man.put(`/ipm/packages/${g.data.id}/result`, { contractor_id: kid, award_decision_no: `30/QĐ-MAU-${p.key}`, award_decision_date: d(-300), award_price: 29500000000 }, { soft: true });
      const c = await man.post('/ipm/contracts', {
        project_id: pid[p.key], package_id: g.data.id, contractor_id: kid,
        number: `01/${YEAR}/HĐXL-MAU-${p.key}`, sign_date: d(-290), name: 'Thi công xây dựng (hợp đồng mẫu)',
        value: 29500000000, contract_type: 'DGCD', start_date: d(-285), end_date: d(80),
      });
      await fin.post(`/ipm/contracts/${c.data.id}/guarantees`, { kind: 'performance', bank: 'Ngân hàng mẫu', number: `BL-MAU-${p.key}`, value: 1475000000, issue_date: d(-290), expiry_date: d(120) }, { soft: true });
      await fin.post('/ipm/capital/plans', { project_id: pid[p.key], year: YEAR, funding_source: 'NSTP', kind: 'initial', amount: 20000000000, decision_no: `100/QĐ-MAU-${p.key}`, decision_date: d(-350) }, { soft: true });
      await fin.post('/ipm/disbursements', { project_id: pid[p.key], contract_id: c.data.id, kind: 'advance', pay_date: d(-250), amount: 5000000000, funding_source: 'NSTP', voucher_no: `UNC-MAU-${p.key}-1` }, { soft: true });
      await fin.post('/ipm/disbursements', { project_id: pid[p.key], contract_id: c.data.id, kind: 'payment', pay_date: d(-60), amount: 8000000000, advance_recovered: 2000000000, funding_source: 'NSTP', voucher_no: `UNC-MAU-${p.key}-2` }, { soft: true });
      mark(key, { package_id: g.data.id, contract_id: c.data.id });
      console.log(`    ${p.code}: gói thầu #${g.data.id}, hợp đồng #${c.data.id}, vốn + giải ngân`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/ipm/packages', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 15. BỒI THƯỜNG, GPMB (gpmb)
phase('gpmb', async () => {
  const of = await as('tt.bt1');                   // gpmb_officer (Tổ nghiệp vụ Bồi thường 1)
  const meta = (await of.get('/gpmb/meta')).data;
  const projects = meta.projects || [];
  const projectId = (progress['ipm:da2'] && progress['ipm:da2'].id) || (projects[0] && projects[0].id);
  if (!projectId) { note('GET /api/gpmb/meta', 'chưa có dự án đầu tư nào để gắn hồ sơ'); return; }
  const CASES = [
    { sheet: '5', parcel: '101', area: 120, recover: 45.5, kind: 'partial', plan: [2000000000, 300000000, 150000000, 50000000], paid: 1500000000, steps: ['s01', 's02', 's12', 's15', 's18'] },
    { sheet: '5', parcel: '102', area: 200, recover: 200, kind: 'full', plan: [3500000000, 500000000, 200000000, 80000000], paid: 4280000000, steps: ['s01', 's02', 's12', 's15', 's18', 's19', 's20'] },
    { sheet: '6', parcel: '201', area: 85, recover: 30, kind: 'partial', plan: [900000000, 120000000, 60000000, 20000000], paid: 0, steps: ['s01', 's02'] },
    { sheet: '6', parcel: '202', area: 310, recover: 110, kind: 'partial', plan: [], paid: 0, steps: ['s01'] },
  ];
  for (let i = 0; i < CASES.length; i++) {
    const c = CASES[i]; const key = `gpmb:hs${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const r = await of.post('/gpmb/cases', {
        project_id: projectId, kind: 'household', house_no: `${i + 1}`, street: 'Đường Mẫu',
        quarter: 'KP17', ward: 'BQ', map_sheet: c.sheet, parcel_no: c.parcel,
        land_type: 'ODT', parcel_area: c.area, recover_area: c.recover, recover_kind: c.kind,
        legal_status: 'GCN', assets: ['NHA', 'CAY'], assets_note: 'Tài sản trên đất (mẫu).',
        team_dept_id: did('TOBT1'), officer_id: uid('cv1.bt'), status: 'open',
        note: 'Hồ sơ mẫu — dữ liệu giả.',
        owners: [
          { full_name: `Công Dân Mẫu ${String(i * 2 + 1).padStart(2, '0')}`, role: 'owner', id_number: GIAYTO(i * 2 + 1), phone: PHONE(i * 2 + 1), address: DIACHI(i * 2 + 1) },
          { full_name: `Công Dân Mẫu ${String(i * 2 + 2).padStart(2, '0')}`, role: 'co_owner', id_number: GIAYTO(i * 2 + 2), phone: PHONE(i * 2 + 2), address: DIACHI(i * 2 + 1) },
        ],
      });
      const id = r.data.id;
      for (const s of c.steps) await of.put(`/gpmb/cases/${id}/steps/${s}`, { done_date: d(-60 + c.steps.indexOf(s) * 10), note: 'Đã thực hiện (ghi chú mẫu).' }, { soft: true });
      if (c.plan.length) {
        await of.put(`/gpmb/cases/${id}/plan`, {
          comp_land: c.plan[0], comp_assets: c.plan[1], comp_support: c.plan[2], comp_bonus: c.plan[3],
          plan_decision_no: `55/QĐ-MAU-${i + 1}`, plan_decision_date: d(-40), plan_note: 'Phương án mẫu.',
        }, { soft: true });
      }
      if (c.paid > 0) await of.post(`/gpmb/cases/${id}/payments`, { pay_date: d(-20), amount: c.paid, voucher_no: `UNC-BT-MAU-${i + 1}`, content: 'Chi trả tiền bồi thường (mẫu).' }, { soft: true });
      mark(key, { id, code: r.data.code, parcel: `${c.sheet}/${c.parcel}` });
      console.log(`    hồ sơ GPMB #${id} ${r.data.code || ''} tờ ${c.sheet} thửa ${c.parcel}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/gpmb/cases', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 16. TIẾP CÔNG DÂN, ĐƠN THƯ (citizen)
phase('citizen', async () => {
  const of = await as('td.mau');                   // citizen_officer
  // 4 lượt tiếp công dân
  const REC = [
    { kind: 'periodic', cat: 'kien_nghi', result: 'guided', n: 1 },
    { kind: 'adhoc', cat: 'khieu_nai', result: 'petition', n: 2, group: true },
    { kind: 'regular', cat: 'phan_anh', result: 'answered', n: 3 },
    { kind: 'regular', cat: 'khac', result: 'refused', n: 4, refuse: 'other' },
  ];
  for (let i = 0; i < REC.length; i++) {
    const v = REC[i]; const key = `citizen:tiep${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const body = {
        received_at: dt(-(i + 1), ['08:15', '09:00', '10:00', '14:00'][i]), kind: v.kind, category: v.cat,
        content: `Nội dung công dân trình bày (mẫu ${i + 1}): đề nghị xem xét giải quyết theo quy định. Dữ liệu giả.`,
        result: v.result, host_id: uid('gd.mau'), receiver_id: uid('td.mau'),
        field: 'Bồi thường, hỗ trợ, tái định cư',
      };
      if (v.result !== 'refused') {
        body.full_name = `Công Dân Mẫu ${String(10 + v.n).padStart(2, '0')}`;
        body.id_number = GIAYTO(10 + v.n);
        body.address = DIACHI(10 + v.n);
        body.phone = PHONE(10 + v.n);
        body.result_note = 'Đã hướng dẫn, giải thích theo quy định (nội dung mẫu).';
      } else body.refuse_reason = v.refuse;
      if (v.group) { body.is_group = true; body.group_size = 12; body.representatives = [{ full_name: `Công Dân Mẫu ${String(20 + v.n).padStart(2, '0')}`, id_number: GIAYTO(20 + v.n), address: DIACHI(20 + v.n), phone: PHONE(20 + v.n) }]; }
      const r = await of.post('/citizen/receptions', body);
      mark(key, { id: r.data.id, code: r.data.code, result: v.result });
      console.log(`    lượt tiếp #${r.data.id} ${r.data.code || ''} → ${v.result}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/citizen/receptions', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  // 3 đơn thư: thụ lý→giải quyết, đang xử lý, hướng dẫn
  const PET = [
    { cat: 'khieu_nai', src: 'post', n: 31, want: 'resolved', result_kind: 'partly' },
    { cat: 'kien_nghi', src: 'mailbox', n: 32, want: 'processing' },
    { cat: 'phan_anh', src: 'direct', n: 33, want: 'guided' },
  ];
  for (let i = 0; i < PET.length; i++) {
    const v = PET[i]; const key = `citizen:don${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const r = await of.post('/citizen/petitions', {
        received_date: d(-(10 + i)), source: v.src, category: v.cat,
        petitioners: [{ full_name: `Công Dân Mẫu ${v.n}`, id_number: GIAYTO(v.n), address: DIACHI(v.n), phone: PHONE(v.n) }],
        summary: `Nội dung đơn mẫu ${i + 1}: đề nghị xem xét lại phương án bồi thường của Dự án mẫu B. Dữ liệu giả, không có giá trị pháp lý.`,
        field: 'Bồi thường, hỗ trợ, tái định cư', authority: 'ban',
        conditions: { signed: true, identified: true, dated: true, vietnamese: true, single_target: true, not_guided_before: true, in_time: true },
        note: 'Đơn mẫu phục vụ thử giao diện.',
      });
      const id = r.data.id;
      let st = 'new';
      if (v.want === 'guided') {
        await of.post(`/citizen/petitions/${id}/action/guide`, { to_org: 'Ủy ban nhân dân phường Mẫu', doc_no: `03/PHD-MAU-${i + 1}`, doc_date: d(-(8 + i)), note: 'Hướng dẫn công dân gửi đúng cơ quan (mẫu).' });
        st = 'guided';
      } else {
        await of.post(`/citizen/petitions/${id}/assign`, { handler_id: uid('cv1.bt'), handler_dept_id: did('TOBT1'), create_task: true, note: 'Giao xác minh nội dung đơn (mẫu).', due_date: d(20) }, { soft: true });
        await of.post(`/citizen/petitions/${id}/action/accept`, { accepted_date: d(-(8 + i)), doc_no: `01/TB-MAU-${i + 1}`, doc_date: d(-(8 + i)) });
        st = 'processing';
        await of.post(`/citizen/petitions/${id}/action/note`, { text: `Đã xác minh thực địa, lập biên bản làm việc (ghi chú mẫu ${i + 1}).` }, { soft: true });
        if (v.want === 'resolved') {
          await of.post(`/citizen/petitions/${id}/action/resolve`, { result_kind: v.result_kind, doc_no: `25/QĐ-MAU-${i + 1}`, doc_date: d(-2), summary: 'Chấp nhận một phần nội dung đơn (kết quả mẫu).', date: d(-2) });
          st = 'resolved';
          await of.post(`/citizen/petitions/${id}/deliveries`, { doc_kind: 'decision', doc_no: `25/QĐ-MAU-${i + 1}`, doc_date: d(-2), method: 'post', status: 'done', delivered_date: d(-1), tracking_no: `EB000000${i + 1}VN` }, { soft: true });
        }
      }
      mark(key, { id, code: r.data.code, status: st });
      console.log(`    đơn thư #${id} ${r.data.code || ''} → ${st}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/citizen/petitions', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 17. QUY TRÌNH (workflow)
phase('workflow', async () => {
  const admin = await as('admin');
  let tpls = (await admin.get('/workflow/templates?lite=1')).data;
  tpls = Array.isArray(tpls) ? tpls : (tpls.rows || tpls.items || []);
  const JOBS = [
    { who: 'cv1.hcth', title: 'Hồ sơ mẫu 01 — xử lý theo quy trình', steps: 3 },
    { who: 'cv1.qlct', title: 'Hồ sơ mẫu 02 — xử lý theo quy trình', steps: 1 },
    { who: 'kt.mau', title: 'Hồ sơ mẫu 03 — xử lý theo quy trình', steps: 0 },
  ];
  for (let i = 0; i < JOBS.length; i++) {
    const j = JOBS[i]; const key = `workflow:hs${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const cl = await as(j.who);
      let mine = (await cl.get('/workflow/templates?lite=1')).data;
      mine = Array.isArray(mine) ? mine : (mine.rows || mine.items || []);
      const t = mine.find((x) => x.can_create !== false) || tpls[i % Math.max(tpls.length, 1)];
      if (!t) { note('GET /api/workflow/templates', 'không có mẫu quy trình dùng được'); break; }
      const full = (await cl.get(`/workflow/templates/${t.id}`, { soft: true })).data || {};
      const r = await cl.post('/workflow/jobs', {
        template_id: t.id, title: j.title,
        description: 'Hồ sơ mẫu — dữ liệu giả, dùng để thử giao diện.',
        data: fillFields((full.fields || []).filter((f) => !f.stage_key || f.io !== 'output'), { creatorId: cl.id, seq: i + 1 }),
      });
      const id = r.data.id;
      await cl.post('/comments', { entity: 'workflow_job', entity_id: id, body: `Đã lập hồ sơ, nhờ xử lý tiếp (bình luận mẫu ${i + 1}).` }, { soft: true });
      // đẩy qua vài bước: tick checklist rồi forward
      let moved = 0;
      for (let s = 0; s < j.steps; s++) {
        const det = (await cl.get(`/workflow/jobs/${id}`, { soft: true })).data || {};
        // Người chuyển bước phải là NGƯỜI ĐANG XỬ LÝ của bước hiện tại (assignee_id), không phải người lập hồ sơ.
        const holder = C.byId[det.assignee_id];
        if (!holder) break;
        const hc = await as(holder.username);
        for (const c of det.checklist || []) if (!c.done) await hc.put(`/workflow/jobs/${id}/checklist/${c.id}`, { done: true }, { soft: true });
        // Bước cuối nhận biết qua next_step rỗng hoặc cờ is_final; bước cuối thì dùng /complete, không /forward.
        let isFinal = !det.next_step || (det.current_step && det.current_step.is_final);
        let f = await hc.post(`/workflow/jobs/${id}/${isFinal ? 'complete' : 'forward'}`,
          { note: `${isFinal ? 'Hoàn tất hồ sơ' : 'Chuyển bước'} (ghi chú mẫu ${s + 1}).` }, { soft: true });
        if (f.status >= 400 && !isFinal && /bước cuối/.test(JSON.stringify(f.data))) {
          isFinal = true;
          f = await hc.post(`/workflow/jobs/${id}/complete`, { note: 'Hoàn tất hồ sơ (ghi chú mẫu).' }, { soft: true });
        }
        if (f.status >= 400) { note(`POST /api/workflow/jobs/${id}/${isFinal ? 'complete' : 'forward'}`, `${f.status} ${JSON.stringify(f.data).slice(0, 140)}`); break; }
        moved++;
        if (isFinal) break;
      }
      mark(key, { id, code: r.data.code, template: t.name, moved });
      console.log(`    hồ sơ quy trình #${id} ${r.data.code || ''} — đã chuyển ${moved} bước`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/workflow/jobs', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 18. KÝ SỐ (esign)
/** PDF một trang để trình ký — dựng bằng pdf-lib (phụ thuộc sẵn có của kho, không thêm phụ thuộc mới). */
async function tinyPdf(title) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  const plain = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  page.drawText(plain, { x: 60, y: 760, size: 14, font });
  page.drawText('Du lieu gia - khong dung cho viec that.', { x: 60, y: 730, size: 11, font });
  page.drawText('BAN MAU - He thong Quan tri - Dieu hanh', { x: 60, y: 706, size: 11, font });
  return Buffer.from(await pdf.save());
}
/** Ảnh chữ ký mẫu: PNG 240x80 nền trong suốt, một nét lượn màu đen (máy chủ từ chối ảnh nhỏ hơn 10x5). */
function signaturePng() {
  const W = 240, H = 80;
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    const off = y * (1 + W * 4); raw[off] = 0;                      // filter byte = None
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

phase('esign', async () => {
  const SIGNERS = ['gd.mau', 'pgd.mau', 'tp.hcth'];
  for (const un of SIGNERS) {
    const key = `esign:mau-${un}`;
    if (doneKey(key)) continue;
    try {
      const cl = await as(un);
      const r = await cl.post('/esign/signatures', { kind: 'signature', name: 'Chữ ký mẫu', data_url: signaturePng(), is_default: true });
      mark(key, { id: r.data.id });
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/esign/signatures', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
  const DOCS = [
    { title: 'Công văn mẫu trình ký điện tử số 01', drafter: 'cv1.hcth', signer: 'gd.mau', sign: true },
    { title: 'Tờ trình mẫu trình ký điện tử số 02', drafter: 'cv1.hcth', signer: 'pgd.mau', sign: false },
  ];
  for (let i = 0; i < DOCS.length; i++) {
    const v = DOCS[i]; const key = `esign:hs${i + 1}`;
    if (doneKey(key)) continue;
    try {
      const cl = await as(v.drafter);
      const fid = await cl.upload(`trinh-ky-mau-${i + 1}.pdf`, await tinyPdf(v.title), 'application/pdf');
      const r = await cl.post('/esign', {
        file_id: fid, title: v.title, description: 'Hồ sơ trình ký mẫu — dữ liệu giả.',
        signers: [{ user_id: uid(v.signer), role: 'sign' }], sign_order: 'sequential',
        watchers: [uid('tp.hcth')], provider: 'internal',
      });
      const id = r.data.id;
      let st = 'pending';
      if (v.sign) {
        // mật khẩu của CHÍNH người ký (bản mẫu dùng chung userPw cho 16 tài khoản giả)
        const s = await (await as(v.signer)).post(`/esign/${id}/sign`, { password: STATE.userPw, note: 'Đã ký (ghi chú mẫu).' }, { soft: true });
        if (s.status < 400) st = (s.data && s.data.status) || 'completed';
        else note(`POST /api/esign/${id}/sign`, `${s.status} ${JSON.stringify(s.data).slice(0, 140)}`);
      }
      mark(key, { id, code: r.data.code, status: st });
      console.log(`    hồ sơ ký số #${id} ${r.data.code || ''} → ${st}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/esign', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 19. HỒ SƠ NHÂN SỰ (hrm)
phase('hrm', async () => {
  const hr = await as('tccb.mau');                 // hrm.manage
  let ctypes = (await hr.get('/hrm/contract-types', { soft: true })).data;
  ctypes = Array.isArray(ctypes) ? ctypes : (ctypes && (ctypes.rows || ctypes.items)) || [];
  let dtypes = (await hr.get('/hrm/doc-types', { soft: true })).data;
  dtypes = Array.isArray(dtypes) ? dtypes : (dtypes && (dtypes.rows || dtypes.items)) || [];
  const PEOPLE = [
    { un: 'cv1.hcth', n: 41, gender: 'Nam', edu: 'Đại học', major: 'Quản trị văn phòng' },
    { un: 'vanthu.mau', n: 42, gender: 'Nữ', edu: 'Cao đẳng', major: 'Văn thư – Lưu trữ' },
    { un: 'cv1.qlct', n: 43, gender: 'Nam', edu: 'Đại học', major: 'Kỹ thuật xây dựng' },
    { un: 'kt.mau', n: 44, gender: 'Nữ', edu: 'Đại học', major: 'Kế toán' },
    { un: 'cv1.bt', n: 45, gender: 'Nam', edu: 'Đại học', major: 'Quản lý đất đai' },
  ];
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i]; const key = `hrm:hs-${p.un}`;
    if (doneKey(key)) continue;
    try {
      const u = uid(p.un);
      await hr.put(`/hrm/people/${u}`, {
        gender: p.gender, birth_date: `${1988 + i}-0${(i % 9) + 1}-1${i % 9}`,
        birth_place: 'Thành phố Mẫu', ethnicity: 'Kinh', religion: 'Không', hometown: 'Tỉnh Mẫu',
        permanent_address: DIACHI(p.n), current_address: DIACHI(p.n),
        emergency_name: `Người Thân Mẫu ${p.n}`, emergency_relation: 'Vợ/Chồng', emergency_phone: PHONE(p.n),
        education_level: p.edu, major: p.major, political_theory: 'Sơ cấp', it_level: 'Cơ bản', foreign_language: 'Tiếng Anh B1',
        id_number: GIAYTO(p.n), id_issue_date: d(-2000), id_issue_place: 'Cơ quan cấp mẫu',
        social_insurance_no: `01${String(p.n).padStart(8, '0')}`, tax_code: `02${String(p.n).padStart(8, '0')}`,
        bank_account: `012345678${i}`, bank_name: 'Ngân hàng mẫu',
        staff_type: 'vien_chuc', rank_title: 'Chuyên viên', rank_code: '01.003',
        salary_step: 2 + i, salary_coef: 2.67 + i * 0.33, step_date: d(-300),
        work_status: 'working', recruited_at: d(-1500 - i * 100),
      });
      const ct = ctypes.find((x) => /không xác định|khong_xac_dinh|XDTH/i.test(`${x.name} ${x.code}`)) || ctypes[0];
      if (ct) {
        await hr.post(`/hrm/people/${u}/contracts`, {
          contract_no: `HĐ-MAU-${String(i + 1).padStart(2, '0')}`, contract_type_id: ct.id,
          contract_type: ct.name, signed_date: d(-1480 - i * 100), start_date: d(-1470 - i * 100),
          note: 'Hợp đồng mẫu — dữ liệu giả.',
        }, { soft: true });
      }
      const dt0 = dtypes.find((x) => !x.has_expiry) || dtypes[0];
      if (dt0) {
        const fid = await hr.upload(`giay-to-mau-${i + 1}.txt`, `Giấy tờ mẫu của ${C.users[p.un].full_name} — dữ liệu giả.`);
        await hr.post(`/hrm/people/${u}/documents`, {
          type_id: dt0.id, doc_no: `GT-MAU-${String(i + 1).padStart(3, '0')}`, issue_date: d(-800),
          issue_place: 'Cơ quan cấp mẫu', note: 'Bản sao mẫu.', file_ids: [fid],
          ...(dt0.has_expiry ? { expiry_date: d(400) } : {}),
        }, { soft: true });
      }
      await hr.post(`/hrm/people/${u}/trainings`, { course: 'Bồi dưỡng nghiệp vụ (khóa mẫu)', institution: 'Đơn vị đào tạo mẫu', from_date: d(-200), to_date: d(-195), certificate: `CC-MAU-${i + 1}` }, { soft: true });
      mark(key, { user_id: u });
      console.log(`    hồ sơ nhân sự ${p.un} (#${u})`);
    } catch (e) { markFail(key, e); note(e.route || 'PUT /api/hrm/people/:uid', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 20. NHẬP VIỆC (onboarding)
phase('onboarding', async () => {
  const key = 'onboarding:dot1';
  if (doneKey(key)) return;
  try {
    const hr = await as('tccb.mau');
    let tpls = (await hr.get('/onboarding/templates?kind=onboard')).data;
    tpls = Array.isArray(tpls) ? tpls : (tpls.rows || tpls.items || []);
    const t = tpls.find((x) => x.active !== false) || tpls[0];
    if (!t) { note('GET /api/onboarding/templates', 'không có mẫu nhập việc'); return; }
    let r = await hr.post('/onboarding/processes', {
      template_id: t.id, employee_id: uid('bv.mau'), start_date: d(-5),
      probation_end: d(55), note: 'Đợt nhập việc mẫu — dữ liệu giả.',
    }, { soft: true });
    if (r.status === 409) {                        // nhân sự đã có đợt đang chạy (lần chạy trước) → dùng lại
      let list = (await hr.get('/onboarding/processes')).data;
      list = Array.isArray(list) ? list : (list.rows || list.items || []);
      const found = list.find((x) => x.employee_id === uid('bv.mau')) || list[0];
      if (!found) throw new Error('đã có đợt đang chạy nhưng không đọc được danh sách');
      r = { data: { id: found.id, items: found.item_count } };
      console.log(`    dùng lại đợt nhập việc có sẵn #${found.id}`);
    } else if (r.status >= 400) throw new Error(`POST /api/onboarding/processes → ${r.status}: ${JSON.stringify(r.data).slice(0, 200)}`);
    // đánh dấu vài đầu mục đã làm cho sinh động
    const det = (await hr.get(`/onboarding/processes/${r.data.id}`, { soft: true })).data || {};
    let done = 0;
    // Một số đầu mục tự hoàn thành theo công việc liên kết (không đóng tay được) — chấp nhận hoàn thành một phần.
    const items = det.items || det.rows || [];
    let started = 0;
    for (const it of items.slice(0, 6)) {
      const emp = it.owner_type === 'employee' ? await as('bv.mau') : hr;
      if ((await emp.post(`/onboarding/items/${it.id}/start`, {}, { soft: true })).status < 400) started++;
      const act = it.item_kind === 'read_ack' ? 'ack' : 'done';
      let x = await emp.post(`/onboarding/items/${it.id}/${act}`, { note: 'Đã hoàn thành (ghi chú mẫu).' }, { soft: true });
      if (x.status === 403 && emp === hr) x = await (await as('bv.mau')).post(`/onboarding/items/${it.id}/${act}`, { note: 'Đã đọc và nắm (ghi chú mẫu).' }, { soft: true });
      if (x.status < 400) done++;
    }
    mark(key, { id: r.data.id, items: items.length || r.data.items, started, done });
    console.log(`    đợt nhập việc #${r.data.id} — ${items.length || r.data.items} đầu mục, đang làm ${started}, đã xong ${done}`);
  } catch (e) { markFail(key, e); note(e.route || 'POST /api/onboarding/processes', `${e.status || ''} ${e.message}`.slice(0, 180)); }
});

// ============================================================ 21. ĐÀO TẠO (training)
phase('training', async () => {
  const hr = await as('tccb.mau');                 // training.manage
  const COURSES = [
    { key: 'kh1', title: 'Nghiệp vụ quản lý dự án đầu tư công (khóa mẫu)', kind: 'course', hours: 8, cert: true,
      lessons: [['Bài 1 — Tổng quan', 'text'], ['Bài 2 — Trình tự thủ tục', 'text']], enroll: ['QLCTXD', 'KHTC'] },
    { key: 'kh2', title: 'Quy chế làm việc của cơ quan (khóa mẫu)', kind: 'policy', hours: 2, cert: false,
      lessons: [['Toàn văn quy chế (mẫu)', 'text']], enroll: ['HCTH'], ack: true },
  ];
  for (const c of COURSES) {
    const key = `training:${c.key}`;
    if (doneKey(key)) continue;
    try {
      const body = { title: c.title, kind: c.kind, hours: c.hours, certificate: c.cert, description: 'Khóa học mẫu — dữ liệu giả.' };
      if (c.ack) { body.self_enroll = true; body.ack_text = 'Tôi đã đọc và cam kết thực hiện (nội dung mẫu).'; }
      const r = await hr.post('/training/courses', body);
      const id = r.data.id;
      for (const [title, kind] of c.lessons) {
        await hr.post(`/training/courses/${id}/lessons`, { title, kind, body: `Nội dung bài học mẫu: ${title}. Dữ liệu giả, không có giá trị pháp lý.`, required: true }, { soft: true });
      }
      await hr.put(`/training/courses/${id}`, { status: 'published' }, { soft: true });
      let added = 0;
      for (const code of c.enroll) {
        const e = await hr.post(`/training/courses/${id}/enroll`, { mode: 'department', ids: [did(code)], due_date: d(60) }, { soft: true });
        if (e.status < 400) added += (e.data && e.data.added) || 0;
        else note(`POST /api/training/courses/${id}/enroll`, `${e.status} ${JSON.stringify(e.data).slice(0, 120)}`);
      }
      mark(key, { id, enrolled: added });
      console.log(`    khóa học #${id} ${c.kind} — ${added} học viên`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/training/courses', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 22. TUYỂN DỤNG (recruit)
phase('recruit', async () => {
  const hr = await as('tccb.mau');                 // recruit.manage
  const gd = await as('gd.mau');                   // chỉ Giám đốc duyệt kế hoạch
  let planId = progress['recruit:kh'] && progress['recruit:kh'].id;
  if (!planId) {
    try {
      const pl = await hr.post('/recruit/plans', { year: YEAR + 1, title: `Kế hoạch tuyển dụng mẫu năm ${YEAR + 1}`, note: 'Kế hoạch mẫu — dữ liệu giả.' });
      planId = pl.data.id;
      await hr.post(`/recruit/plans/${planId}/items`, { position_name: 'Chuyên viên kỹ thuật (vị trí mẫu)', quantity: 2, method: 'xet_tuyen', department_id: did('QLCTXD') }, { soft: true });
      await hr.post(`/recruit/plans/${planId}/items`, { position_name: 'Nhân viên văn thư (vị trí mẫu)', quantity: 1, method: 'hdld', department_id: did('HCTH') }, { soft: true });
      await hr.post(`/recruit/plans/${planId}/submit`, {}, { soft: true });
      const ap = await gd.post(`/recruit/plans/${planId}/approve`, { decision_no: `40/QĐ-MAU-TD` }, { soft: true });
      if (ap.status >= 400) note(`POST /api/recruit/plans/${planId}/approve`, `${ap.status} ${JSON.stringify(ap.data).slice(0, 140)}`);
      mark('recruit:kh', { id: planId, approved: ap.status < 400 });
      console.log(`    kế hoạch tuyển dụng #${planId}${ap.status < 400 ? ' (đã duyệt)' : ''}`);
    } catch (e) { markFail('recruit:kh', e); note(e.route || 'POST /api/recruit/plans', `${e.status || ''} ${e.message}`.slice(0, 180)); return; }
  }
  let campId = progress['recruit:dot'] && progress['recruit:dot'].id;
  let cposId = progress['recruit:dot'] && progress['recruit:dot'].cpos;
  if (!campId) {
    try {
      const plan = (await hr.get(`/recruit/plans/${planId}`, { soft: true })).data || {};
      const itemIds = (plan.items || []).map((x) => x.id);
      const body = {
        title: `Xét tuyển viên chức đợt mẫu 1 năm ${YEAR + 1}`, year: YEAR + 1, method: 'xet_tuyen',
        apply_from: d(5), apply_to: d(25), conditions: 'Điều kiện dự tuyển (nội dung mẫu).',
        apply_place: DIACHI(1), contact: PHONE(99), default_rounds: true,
      };
      if (plan.status === 'approved') { body.plan_id = planId; body.plan_item_ids = itemIds; }
      const r = await hr.post('/recruit/campaigns', body);
      campId = r.data.id;
      let det = (await hr.get(`/recruit/campaigns/${campId}`)).data;
      if (!(det.positions || []).length) {
        await hr.post(`/recruit/campaigns/${campId}/positions`, { quota: 2, position_name: 'Chuyên viên kỹ thuật (vị trí mẫu)', department_id: did('QLCTXD'), requirements: 'Yêu cầu mẫu.' }, { soft: true });
        det = (await hr.get(`/recruit/campaigns/${campId}`)).data;
      }
      cposId = (det.positions || [])[0] && det.positions[0].id;
      await hr.put(`/recruit/campaigns/${campId}/council`, {
        members: [{ user_id: uid('gd.mau'), role: 'chair' }, { user_id: uid('tccb.mau'), role: 'secretary' }, { user_id: uid('tp.hcth'), role: 'member' }],
      }, { soft: true });
      await hr.post(`/recruit/campaigns/${campId}/status`, { status: 'open' }, { soft: true });
      mark('recruit:dot', { id: campId, cpos: cposId, code: r.data.code });
      console.log(`    đợt tuyển dụng #${campId} (vị trí #${cposId || '—'})`);
    } catch (e) { markFail('recruit:dot', e); note(e.route || 'POST /api/recruit/campaigns', `${e.status || ''} ${e.message}`.slice(0, 180)); return; }
  }
  if (!cposId) { note('GET /api/recruit/campaigns/:id', 'đợt chưa có vị trí dự tuyển'); return; }
  for (let i = 1; i <= 3; i++) {
    const key = `recruit:uv${i}`;
    if (doneKey(key)) continue;
    try {
      const r = await hr.post(`/recruit/campaigns/${campId}/candidates`, {
        cpos_id: cposId, consent: true,
        full_name: `Ứng Viên Mẫu ${String(i).padStart(2, '0')}`,
        birth_date: `${1995 + i}-0${i}-1${i}`, gender: i % 2 ? 'Nam' : 'Nữ',
        phone: PHONE(50 + i), email: `ungvien0${i}@example.test`,
        education_level: 'Đại học', major: 'Kỹ thuật xây dựng', school: 'Trường mẫu',
        address: DIACHI(50 + i), note: 'Hồ sơ ứng viên mẫu — dữ liệu giả.',
      });
      mark(key, { id: r.data.id });
      console.log(`    ứng viên #${r.data.id} Ứng Viên Mẫu ${String(i).padStart(2, '0')}`);
    } catch (e) { markFail(key, e); note(e.route || 'POST /api/recruit/campaigns/:id/candidates', `${e.status || ''} ${e.message}`.slice(0, 180)); }
  }
});

// ============================================================ 23. ỦY QUYỀN (delegation)
phase('delegation', async () => {
  const key = 'delegation:uq1';
  if (doneKey(key)) return;
  try {
    const gd = await as('gd.mau');
    const r = await gd.post('/delegation', {
      delegate_id: uid('pgd.mau'), start_at: d(3), end_at: d(10),
      scopes: ['requests', 'timeoff', 'workflow'], note: 'Ủy quyền trong thời gian đi công tác (nội dung mẫu).',
    });
    mark(key, { id: r.data.id, state: r.data.state });
    console.log(`    ủy quyền #${r.data.id} → ${r.data.state}`);
  } catch (e) { markFail(key, e); note(e.route || 'POST /api/delegation', `${e.status || ''} ${e.message}`.slice(0, 180)); }
});

// ============================================================ 24. QUY TẮC TỰ ĐỘNG (automation) — tạo ở trạng thái TẮT
phase('automation', async () => {
  const key = 'automation:qt1';
  if (doneKey(key)) return;
  try {
    const admin = await as('admin');
    const r = await admin.post('/automation/rules', {
      name: 'Quy tắc mẫu — báo tin khi công việc hoàn thành (đang TẮT)',
      event: 'task.done', description: 'Quy tắc mẫu, để TẮT sẵn; chỉ dùng minh họa giao diện.',
      enabled: false,
      conditions: { match: 'all', groups: [] },
      actions: [{ type: 'notify', config: { recipients: [{ kind: 'user', id: uid('tp.hcth') }], title: 'Có công việc vừa hoàn thành: {{title}}', body: 'Thông báo mẫu từ quy tắc tự động.' } }],
    });
    mark(key, { id: r.data.id, enabled: false });
    console.log(`    quy tắc tự động #${r.data.id} (đang tắt)`);
  } catch (e) { markFail(key, e); note(e.route || 'POST /api/automation/rules', `${e.status || ''} ${e.message}`.slice(0, 180)); }
});

// ============================================================ 25. KPI (mở 1 kỳ, chạy 1 phiếu qua các bước)
phase('kpi', async () => {
  const hr = await as('tccb.mau');                 // kpi.manage
  let pid = progress['kpi:ky1'] && progress['kpi:ky1'].id;
  if (!pid) {
    try {
      const r = await hr.post('/kpi/periods', { kind: 'month', year: YEAR, month: today.getMonth() + 1, peer_enabled: false, note: 'Kỳ KPI mẫu — dữ liệu giả.' }, { soft: true });
      if (r.status >= 400) {
        let list = (await hr.get('/kpi/periods')).data;
        list = Array.isArray(list) ? list : (list.rows || list.items || []);
        const f = list.find((x) => x.year === YEAR && x.month === today.getMonth() + 1) || list[0];
        if (!f) { note('POST /api/kpi/periods', `${r.status} ${JSON.stringify(r.data).slice(0, 140)}`); return; }
        pid = f.id; console.log(`    dùng lại kỳ KPI có sẵn #${pid}`);
      } else { pid = r.data.id; console.log(`    kỳ KPI #${pid} — sinh ${r.data.created} phiếu`); }
      mark('kpi:ky1', { id: pid });
    } catch (e) { markFail('kpi:ky1', e); note(e.route || 'POST /api/kpi/periods', `${e.status || ''} ${e.message}`.slice(0, 180)); return; }
  }
  // Cho một phiếu đi hết quy trình: tự chấm → trưởng phòng → HCTH → Giám đốc duyệt
  if (doneKey('kpi:phieu1')) return;
  try {
    const det = (await hr.get(`/kpi/periods/${pid}`)).data;
    const rows = det.rows || det.items || [];
    const row = rows.find((x) => x.user_id === uid('cv1.hcth')) || rows[0];
    if (!row) { note(`GET /api/kpi/periods/${pid}`, 'kỳ không có phiếu nào'); return; }
    const staff = await as('cv1.hcth');
    const form = (await staff.get(`/kpi/evaluations/${row.id}`)).data;
    const scores = Object.fromEntries((form.form && form.form.criteria || []).map((c) => [c.key, c.type === 'level' ? (c.levels && c.levels[0] && c.levels[0].value) : c.max]));
    await staff.post(`/kpi/evaluations/${row.id}/submit`, { scores, report: 'Báo cáo tự đánh giá mẫu: hoàn thành nhiệm vụ được giao trong kỳ. Dữ liệu giả.' });
    let st = 'submitted';
    const mgr = await as('tp.hcth');
    const f1 = await mgr.post(`/kpi/evaluations/${row.id}/forward`, { scores, comment: 'Trưởng phòng nhận xét: hoàn thành tốt nhiệm vụ (nhận xét mẫu).' }, { soft: true });
    if (f1.status < 400) st = 'dept_reviewed';
    const f2 = await hr.post(`/kpi/evaluations/${row.id}/forward`, {}, { soft: true });
    if (f2.status < 400) st = 'hr_reviewed';
    const ap = await (await as('gd.mau')).post(`/kpi/evaluations/${row.id}/approve`, {}, { soft: true });
    if (ap.status < 400) st = 'approved';
    else note(`POST /api/kpi/evaluations/${row.id}/approve`, `${ap.status} ${JSON.stringify(ap.data).slice(0, 140)}`);
    mark('kpi:phieu1', { id: row.id, status: st });
    console.log(`    phiếu KPI #${row.id} → ${st}`);
  } catch (e) { markFail('kpi:phieu1', e); note(e.route || 'POST /api/kpi/evaluations/:id/submit', `${e.status || ''} ${e.message}`.slice(0, 180)); }
});

// ============================================================ 26. LƯƠNG (payroll) — dựng 1 kỳ nháp
phase('payroll', async () => {
  const key = 'payroll:ky1';
  if (doneKey(key)) return;
  try {
    const hr = await as('tccb.mau');                // payroll.manage
    let tpls = (await hr.get('/payroll/templates')).data;
    tpls = Array.isArray(tpls) ? tpls : (tpls.rows || tpls.items || []);
    let tpl = null;
    for (const t of tpls) {
      const full = (await hr.get(`/payroll/templates/${t.id}`, { soft: true })).data;
      if (full && (!full.errors || !full.errors.length)) { tpl = t; break; }
    }
    if (!tpl) { note('GET /api/payroll/templates', 'không có mẫu bảng lương nào hợp lệ (errors rỗng) để lập kỳ'); return; }
    const m = today.getMonth() + 1;
    const r = await hr.post('/payroll/periods', {
      template_id: tpl.id, month: m === 1 ? 12 : m - 1, year: m === 1 ? YEAR - 1 : YEAR,
      add_all: true, name: `Bảng lương mẫu tháng ${m === 1 ? 12 : m - 1}`, note: 'Kỳ lương mẫu — dữ liệu giả.',
    });
    mark(key, { id: r.data.id, added: r.data.added, template: tpl.name });
    console.log(`    kỳ lương #${r.data.id} — ${r.data.added} dòng (mẫu "${tpl.name}")`);
    const w = r.data.sync && r.data.sync.warnings;
    if (w && w.length) console.log(`      cảnh báo khi lấy nguồn: ${JSON.stringify(w).slice(0, 180)}`);
  } catch (e) { markFail(key, e); note(e.route || 'POST /api/payroll/periods', `${e.status || ''} ${e.message}`.slice(0, 180)); }
});

// ============================================================ Nạp ngữ cảnh (luôn chạy)
async function loadContext() {
  const admin = await as('admin');
  const users = (await admin.get('/admin/users')).data;
  for (const u of (Array.isArray(users) ? users : users.rows || [])) { C.users[u.username] = u; C.byId[u.id] = u; }
  const depts = (await admin.get('/directory/departments')).data;
  for (const x of (Array.isArray(depts) ? depts : depts.rows || [])) C.depts[x.code] = x;
  console.log(`  ngữ cảnh: ${Object.keys(C.users).length} tài khoản, ${Object.keys(C.depts).length} phòng/tổ`);
}

// ============================================================ Ghi tệp TAI-KHOAN-MAU.txt
function writeAccountFile() {
  const rows = [['admin', 'Quản trị hệ thống', '—', 'admin'],
    ...Object.entries(ROLE_PLAN).map(([un, roles]) => {
      const u = C.users[un] || {};
      const dept = Object.values(C.depts).find((x) => x.id === u.department_id);
      return [un, u.full_name || '', dept ? dept.name : '', roles.join(', ')];
    })];
  const w = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => [...r[i]].length), [...['Tên đăng nhập', 'Họ tên', 'Phòng/Tổ', 'Vai trò'][i]].length));
  const line = (r) => '| ' + r.map((c, i) => c + ' '.repeat(w[i] - [...c].length)).join(' | ') + ' |';
  const sep = '+-' + w.map((n) => '-'.repeat(n)).join('-+-') + '-+';
  const txt = [
    'BẢN MẪU — TÀI KHOẢN DÙNG THỬ (Hệ thống Quản trị – Điều hành, Ban QLDA Bình Quới)',
    '',
    '*** DỮ LIỆU GIẢ, KHÔNG DÙNG CHO VIỆC THẬT ***',
    '',
    `Địa chỉ bản mẫu : ${BASE}/ui/`,
    `API             : ${BASE}/api/...`,
    `Thư mục dữ liệu : data-demo/  (tách hẳn hệ thống thật)`,
    '',
    'MẬT KHẨU:',
    '  - 16 tài khoản giả bên dưới dùng CHUNG một mật khẩu: xem khóa "userPw" trong data-demo/ban-mau.json',
    '  - Tài khoản admin dùng mật khẩu riêng: xem khóa "adminPw" trong cùng tệp đó',
    '  (mật khẩu không được chép vào tệp này; tệp ban-mau.json nằm ngoài Git)',
    '',
    sep, line(['Tên đăng nhập', 'Họ tên', 'Phòng/Tổ', 'Vai trò']), sep,
    ...rows.map(line), sep,
    '',
    'GHI CHÚ',
    '  - Mọi nhân sự, công dân, nhà thầu, dự án trong bản mẫu đều là tên GIẢ ("… Mẫu").',
    '  - Điện thoại giả 09000000xx, giấy tờ giả 0000000000xx, địa chỉ giả "Số n Đường Mẫu".',
    '  - Nạp lại dữ liệu: node platform-rust/scripts/ban-mau-nap.mjs',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(DATA, 'TAI-KHOAN-MAU.txt'), txt, 'utf8');
  console.log(`  đã ghi ${path.join(DATA, 'TAI-KHOAN-MAU.txt')}`);
}

// ---------------------------------------------------------------- Chạy
async function main() {
  if (LIST) { console.log(PHASES.map((p) => p.name).join('\n')); return; }
  // Kiểm bản mẫu đã lên chưa
  try {
    const r = await fetch(BASE + '/api/meta');
    if (r.status !== 200) throw new Error(String(r.status));
  } catch (e) {
    console.error(`Bản mẫu chưa chạy ở ${BASE}. Khởi động: node platform-rust/scripts/ban-mau.mjs`);
    process.exit(3);
  }
  for (const r of redo) for (const k of Object.keys(progress)) if (k === r || k.startsWith(r + ':')) delete progress[k];
  if (redo.length) saveProgress();

  await loadContext();

  const run = PHASES.filter((p) => !only.length || only.includes(p.name));
  for (const p of run) {
    console.log(`\n== ${p.name} ==`);
    try { await p.fn(); } catch (e) { markFail(`phase:${p.name}`, e); console.log(`  ✗ ${p.name}: ${e.message}`); }
  }
  writeAccountFile();

  if (gaps.length) {
    console.log('\n== THIẾU SÓT MÁY CHỦ / BỎ QUA ==');
    for (const g of gaps) console.log('  - ' + g);
  }
  console.log('\nXong. Tiến độ: ' + PROGRESS_FILE);
}

main().catch((e) => { console.error(e); process.exit(1); });
