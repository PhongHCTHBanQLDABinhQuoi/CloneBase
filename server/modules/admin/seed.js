'use strict';
/**
 * Dữ liệu khởi tạo cơ cấu tổ chức Ban QLDA ĐTXD phường Bình Quới.
 *
 * - Cơ cấu phòng/tổ theo thực tế trên Base Account (khảo sát 07/12/2026): Ban Giám đốc, 04 phòng,
 *   Tổ Tiếp dân (thuộc HCTH), 04 Tổ nghiệp vụ Bồi thường + Tổ Pháp chế (thuộc P.BT&PTQĐ), Nhóm Biệt phái.
 * - Nhân sự: nếu có tệp `<dataDir>/import/nhan-su-tu-base.csv` (cột: username, full_name, title, position,
 *   department, manager, job_group, support_kind) → tạo tài khoản theo tệp, gán quản lý trực tiếp.
 *   Nếu không có tệp → tạo bộ nhân sự tối thiểu (dùng cho chạy thử).
 * - ĐỊNH DANH CÁN BỘ (tên đăng nhập, họ tên, vai trò, trưởng đơn vị) nằm NGOÀI kho vì kho này CÔNG KHAI:
 *   đọc từ `<dataDir>/phan-cong.json` (xem `data/phan-cong.mau.json`). Không có tệp → dùng bộ TÊN GIẢ
 *   `NHAN_SU_MAU` bên dưới và không gán vai trò đặc biệt nào theo tên.
 */
const { CHUA_DAT } = require('../../core/mat-khau-admin');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { unaccent } = require('../../core/http');
const PC = require('../../core/phan-cong');

const COLORS = ['#2563eb', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#4f46e5', '#0d9488'];

function usernameOf(fullName) {
  const parts = unaccent(fullName).replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
  const given = parts.pop();
  return given + parts.map((p) => p[0]).join('');
}

/** Đọc CSV đơn giản (có ngoặc kép), bỏ BOM. */
function parseCsv(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const split = (line) => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out.map((s) => s.trim());
  };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => { const c = split(l); const o = {}; head.forEach((h, i) => { o[h] = c[i] || ''; }); return o; });
}

/**
 * Bộ nhân sự TÊN GIẢ dùng khi máy chưa có bảng phân công (`data/phan-cong.json`).
 * Chức danh giữ nguyên vì nó quyết định hành vi (VD kênh Tổ CNTT lọc theo chức danh “CNTT”).
 * Đơn vị triển khai thật khai tên đăng nhập, họ tên trong `data/phan-cong.json` — xem `data/phan-cong.mau.json`.
 */
const NHAN_SU_MAU = [
  { username: 'nv01', full_name: 'Nguyễn Văn A', title: 'Phụ trách Phòng Hành chính - Tổng hợp', pos: 'PTP', is_manager: true, job_group: 'leader', roles: ['manager'], manager: 'gd01' },
  { username: 'nv02', full_name: 'Nguyễn Văn B', title: 'Nhân viên Quản trị công sở', pos: 'NV', manager: 'nv01' },
  { username: 'nv03', full_name: 'Nguyễn Văn C', title: 'Nhân viên Tổ chức cán bộ, thi đua khen thưởng', pos: 'NV', roles: ['hr'], manager: 'nv01' },
  { username: 'nv04', full_name: 'Nguyễn Văn D', title: 'Nhân viên Tổ chức cán bộ, thi đua khen thưởng', pos: 'NV', roles: ['hr'], manager: 'nv01' },
  { username: 'nv05', full_name: 'Nguyễn Văn E', title: 'Nhân viên Hành chính - Tổng hợp', pos: 'NV', manager: 'nv01' },
  { username: 'nv06', full_name: 'Nguyễn Văn G', title: 'Nhân viên Văn thư', pos: 'NV', roles: ['clerk'], manager: 'nv01' },
  { username: 'nv07', full_name: 'Nguyễn Văn H', title: 'Nhân viên Lưu trữ', pos: 'NV', roles: ['hr'], manager: 'nv01' },
  { username: 'nv08', full_name: 'Nguyễn Văn I', title: 'Nhân viên Kho lưu trữ', pos: 'NV', manager: 'nv01' },
  { username: 'nv09', full_name: 'Nguyễn Văn K', title: 'Nhân viên Tiếp dân và giải quyết KN, TC', pos: 'NV', manager: 'nv01' },
  { username: 'nv10', full_name: 'Nguyễn Văn L', title: 'Chuyên viên Tiếp dân và giải quyết KN, TC', pos: 'CV', roles: ['hr'], manager: 'nv01' },
  { username: 'nv11', full_name: 'Nguyễn Văn M', title: 'Nhân viên CNTT – Quản trị phần mềm', pos: 'NV', roles: ['admin'], manager: 'nv01' },
  { username: 'nv12', full_name: 'Nguyễn Văn N', title: 'Nhân viên CNTT – Thiết bị, tài sản công, giao liên', pos: 'NV', manager: 'nv01' },
  { username: 'nv13', full_name: 'Nguyễn Văn O', title: 'Bảo vệ', pos: 'BV', job_group: 'support', support_kind: 'guard', manager: 'nv01' },
  { username: 'nv14', full_name: 'Nguyễn Văn P', title: 'Bảo vệ', pos: 'BV', job_group: 'support', support_kind: 'guard', manager: 'nv01' },
  { username: 'nv15', full_name: 'Nguyễn Văn Q', title: 'Phục vụ – Tạp vụ', pos: 'TV', job_group: 'support', support_kind: 'janitor', manager: 'nv01' },
];
/**
 * Phạm vi đặt trưởng đơn vị khi cài mới bằng BỘ NHÂN SỰ TỐI THIỂU (không có tệp nhân sự CSV).
 * Chỉ các phòng có nhân sự mẫu; Nhóm Biệt phái và ô “lãnh đạo phụ trách” của Tổ Tiếp dân để trống
 * — giữ đúng như trước khi tách bảng phân công ra ngoài kho.
 */
const PHAM_VI_MAU = { BGD: ['head'], HCTH: ['head', 'leader'], TTD: ['head'], KHTC: ['head', 'leader'] };
/**
 * Trưởng đơn vị / lãnh đạo phụ trách của BỘ NHÂN SỰ TÊN GIẢ — chỉ dùng khi máy chưa có bảng phân công.
 * Đây là tên giả đi kèm `NHAN_SU_MAU`, không phải phân công của cơ quan: nhờ nó mà máy trống vẫn có
 * cơ cấu đầy đủ để chạy thử và chạy bộ test hợp đồng. Có `data/phan-cong.json` thì tệp đó quyết định tất cả.
 */
const PHONG_BAN_MAU = {
  BGD: { head: 'gd01' }, HCTH: { head: 'nv01', leader: 'gd01' }, TTD: { head: 'nv01' }, KHTC: { head: 'kt01', leader: 'gd01' },
};
/** Giám đốc của bộ nhân sự tên giả (bảng phân công thật khai ở `phong_ban.BGD.head`). */
const GIAM_DOC_MAU = { username: 'gd01', full_name: 'Nguyễn Văn R', title: 'Giám đốc' };
/** Phụ trách kế toán của bộ nhân sự tên giả. */
const KE_TOAN_MAU = { username: 'kt01', full_name: 'Nguyễn Văn S', title: 'Phụ trách kế toán' };

function seedOrg(ctx) {
  const { db, auth, config, settings } = ctx;
  // Phân công nhân sự thật nằm NGOÀI kho (kho công khai) — không có tệp thì bỏ qua êm, không gán ai.
  const ROLE_MAP = PC.roleMap(config.dataDir);
  // Chỉ khác null khi đang dùng BỘ NHÂN SỰ TÊN GIẢ (máy chưa có bảng phân công) — xem PHONG_BAN_MAU.
  let deptMau = null;
  const cfgDept = (code) => {
    const c = PC.dept(config.dataDir, code);
    if (c.head || c.leader || !deptMau || !deptMau[code]) return c;
    return { head: deptMau[code].head || null, leader: deptMau[code].leader || null };
  };
  const t = ctx.now();
  if (db.value('SELECT COUNT(*) FROM users') > 0) return;

  settings.set('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
  settings.set('org.short_name', 'Ban QLDA Bình Quới');
  settings.set('org.parent', 'Ủy ban nhân dân phường Bình Quới');
  settings.set('org.app_name', 'Hệ thống Quản trị – Điều hành');
  settings.set('org.address', 'Cạnh Lô G, Cư xá Thanh Đa, phường Bình Quới, Thành phố Hồ Chí Minh');
  settings.set('org.phone', '028 222222 55');
  settings.set('org.email', 'bqlda.binhquoi@tphcm.gov.vn');
  settings.set('org.tax_code', '0319511859');
  settings.set('work.morning_start', '07:30');
  settings.set('work.morning_end', '11:30');
  settings.set('work.afternoon_start', '13:00');
  settings.set('work.afternoon_end', '17:00');
  settings.set('work.saturday', false);
  settings.set('backup.auto', true);
  settings.set('backup.time', '23:30');
  settings.set('backup.keep', 14);

  // ---- Chức danh
  const pos = {};
  [
    ['GD', 'Giám đốc', 1, 'leader'], ['PGD', 'Phó Giám đốc', 2, 'leader'],
    ['TP', 'Trưởng phòng', 3, 'leader'], ['PTP', 'Phụ trách phòng', 3, 'leader'], ['PP', 'Phó Trưởng phòng', 4, 'leader'],
    ['TT', 'Tổ trưởng', 4, 'leader'], ['KT', 'Kế toán viên', 5, 'professional'], ['CV', 'Chuyên viên', 5, 'professional'],
    ['NV', 'Nhân viên', 6, 'professional'], ['TS', 'Nhân viên tập sự', 6, 'professional'],
    ['BV', 'Bảo vệ', 7, 'support'], ['TV', 'Phục vụ – Tạp vụ', 7, 'support'], ['LX', 'Lái xe', 7, 'support'],
  ].forEach(([code, name, level, group], i) => {
    pos[code] = db.insert('positions', { code, name, level, job_group: group, sort_order: i, created_at: t });
  });

  // ---- Phòng ban, tổ (mã trùng mã nhóm trong tệp nhân sự)
  const dept = {};
  const addDept = (code, name, kind, desc, parent = null, sort = 0) => {
    dept[code] = db.insert('departments', { code, name, kind, description: desc, parent_id: parent ? dept[parent] : null, sort_order: sort, created_at: t });
  };
  addDept('BGD', 'Ban Giám đốc', 'board', 'Lãnh đạo, điều hành chung mọi hoạt động của Ban QLDA', null, 0);
  addDept('HCTH', 'Phòng Hành chính - Tổng hợp', 'department', 'Tổ chức bộ máy, nhân sự, kiểm soát nội bộ; hành chính, văn thư, lưu trữ, quản trị, CNTT, tiếp công dân', null, 1);
  addDept('TTD', 'Tổ Tiếp dân', 'team', 'Tiếp công dân, tiếp nhận đơn kiến nghị, phản ánh', 'HCTH', 2);
  addDept('KHTC', 'Phòng Kế hoạch - Tài chính', 'department', 'Kế hoạch đầu tư công, đấu thầu, hợp đồng; tài chính, kế toán, thu – chi, giải ngân', null, 3);
  addDept('QLCTXD', 'Phòng Quản lý công trình xây dựng', 'department', 'Quản lý kỹ thuật; tiến độ, chất lượng, khối lượng, an toàn lao động, môi trường các công trình', null, 4);
  addDept('BTPTQD', 'Phòng Bồi thường và Phát triển quỹ đất', 'department', 'Kiểm đếm, đo đạc, lập phương án BT, HT, TĐC; quản lý, khai thác quỹ đất; mặt bằng sạch', null, 5);
  addDept('TOBT1', 'Tổ nghiệp vụ Bồi thường 1', 'team', 'Nghiệp vụ bồi thường, hỗ trợ, tái định cư', 'BTPTQD', 6);
  addDept('TOBT2', 'Tổ nghiệp vụ Bồi thường 2', 'team', 'Nghiệp vụ bồi thường, hỗ trợ, tái định cư', 'BTPTQD', 7);
  addDept('TOBT3', 'Tổ nghiệp vụ Bồi thường 3', 'team', 'Nghiệp vụ bồi thường, hỗ trợ, tái định cư', 'BTPTQD', 8);
  addDept('TOBT4', 'Tổ nghiệp vụ Bồi thường 4', 'team', 'Nghiệp vụ bồi thường, hỗ trợ, tái định cư', 'BTPTQD', 9);
  addDept('TPC', 'Tổ Pháp chế', 'team', 'Kiểm tra nhận định hồ sơ pháp lý, dự thảo phương án bồi thường', 'BTPTQD', 10);
  addDept('BP', 'Nhóm Biệt phái', 'team', 'Nhân sự biệt phái sang P.KT,HT&ĐT, VP Đảng ủy, UB MTTQ VN, BCH Quân sự phường', null, 11);

  const roleId = (code) => db.value('SELECT id FROM roles WHERE code = ?', code);
  let colorIdx = 0;
  const pw = config.defaultPassword ? auth.hashPassword(config.defaultPassword) : CHUA_DAT;
  const users = {};
  function addUser(u) {
    const username = (u.username || usernameOf(u.full_name)).toLowerCase();
    if (users[username]) return users[username];
    const id = db.insert('users', {
      username, password_hash: u.password_hash || pw, full_name: u.full_name, title: u.title || null,
      department_id: u.dept ? dept[u.dept] || null : null, position_id: u.pos ? pos[u.pos] || null : null,
      is_manager: u.is_manager ? 1 : 0, job_group: u.job_group || 'professional', support_kind: u.support_kind || null,
      avatar_color: COLORS[colorIdx++ % COLORS.length], status: 'active', must_change_password: 1,
      sort_order: u.sort || 100, note: u.note || null, created_at: t, updated_at: t,
    });
    const roles = new Set(u.roles || ['staff']);
    for (const [r, list] of Object.entries(ROLE_MAP)) if (list.includes(username)) roles.add(r);
    roles.add('staff');
    if (username === 'admin') { roles.clear(); roles.add('admin'); }
    for (const r of roles) db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', id, roleId(r));
    users[username] = id;
    return id;
  }
  /** id của tài khoản đã tạo theo tên đăng nhập (null khi chưa có) — dùng để rơi về cách gán chung. */
  const resolved = (name) => (name && users[name] ? users[name] : null);
  /**
   * Đặt trưởng đơn vị / lãnh đạo phụ trách của một phòng theo bảng phân công ngoài kho.
   * `fields` giới hạn ô được ghi (bộ chạy thử chỉ đặt một phần — xem PHAM_VI_MAU).
   */
  function setDeptHeads(code, fields = ['head', 'leader']) {
    if (!dept[code]) return;
    const c = cfgDept(code);
    const patch = {};
    if (fields.includes('head')) patch.head_user_id = resolved(c.head);
    if (fields.includes('leader')) patch.leader_user_id = resolved(c.leader);
    db.update('departments', dept[code], patch);
  }

  // ---- Tài khoản quản trị hệ thống
  // Không đặt ADMIN_PASSWORD ⇒ mật khẩu ngẫu nhiên bỏ ngay (không ghi, không in): đặt qua liên kết một lần.
  const adminPw = config.adminPassword || crypto.randomBytes(32).toString('base64url');
  addUser({ username: 'admin', full_name: 'Quản trị hệ thống', title: 'Tài khoản quản trị', password_hash: auth.hashPassword(adminPw), sort: 999 });
  if (!config.adminPassword) {
    console.log('\n[seed] Đã tạo tài khoản admin chưa có mật khẩu. Cấp liên kết đặt mật khẩu: node server/lien-ket-admin.js <địa chỉ>\n');
  }

  const managers = []; // [userId, managerUsername]
  const csvFile = path.join(config.dataDir, 'import', 'nhan-su-tu-base.csv');
  if (fs.existsSync(csvFile)) {
    // ======== Nhân sự thực tế từ tệp (thu thập từ Base Account)
    const rows = parseCsv(fs.readFileSync(csvFile, 'utf8'));
    const ORDER = { GD: 1, PGD: 2, TT: 20, KT: 30, CV: 40, NV: 50, TS: 60, BV: 80, TV: 81 };
    for (const r of rows) {
      if (!r.username || !r.full_name || r.username === 'admin') continue;
      const id = addUser({
        username: r.username, full_name: r.full_name, title: r.title, dept: r.department, pos: r.position || 'NV',
        job_group: ['leader', 'professional', 'support'].includes(r.job_group) ? r.job_group : 'professional',
        support_kind: r.support_kind || null, is_manager: r.job_group === 'leader' && !['GD', 'PGD'].includes(r.position),
        sort: ORDER[r.position] || 100,
      });
      if (r.manager) managers.push([id, r.manager.toLowerCase()]);
    }
    console.log(`[seed] Đã tạo ${rows.length} tài khoản nhân sự từ ${csvFile}`);
    // Phụ trách phòng/tổ & lãnh đạo phụ trách — theo bảng phân công ngoài kho; không khai báo → để trống
    for (const code of Object.keys(dept)) setDeptHeads(code);
  } else {
    // ======== Bộ nhân sự tối thiểu (chạy thử). Định danh thật lấy từ `data/phan-cong.json`;
    //          không có tệp → bộ TÊN GIẢ `NHAN_SU_MAU` (xem đầu tệp).
    const cfgStaff = PC.staff(config.dataDir);
    // Dùng bộ tên giả ⇒ kèm luôn bảng trưởng đơn vị tên giả, để máy trống vẫn có cơ cấu đầy đủ.
    if (!cfgStaff.length) deptMau = PHONG_BAN_MAU;
    // Giám đốc đứng ĐẦU danh sách (giữ đúng thứ tự tạo tài khoản như trước: GĐ → 3 PGĐ → còn lại).
    const gdName = cfgDept('BGD').head || (cfgStaff.length ? null : GIAM_DOC_MAU.username);
    const isGd = (u) => gdName && String(u.username || '').toLowerCase() === gdName;
    const rest = cfgStaff.length ? cfgStaff.filter((u) => !isGd(u)) : [...NHAN_SU_MAU, { ...KE_TOAN_MAU, dept: 'KHTC', pos: 'KT', job_group: 'leader', is_manager: true, roles: ['manager'], sort: 40, manager: gdName }];
    const gdRow = cfgStaff.length ? cfgStaff.find(isGd) : { ...GIAM_DOC_MAU, dept: 'BGD', pos: 'GD', is_manager: true, job_group: 'leader', roles: ['director'], sort: 1 };
    const add = (u, i) => {
      const id = addUser({
        username: u.username, full_name: u.full_name, title: u.title, dept: u.dept || 'HCTH', pos: u.pos || 'NV',
        is_manager: u.is_manager, job_group: u.job_group, support_kind: u.support_kind, roles: u.roles,
        sort: u.sort !== undefined ? u.sort : 10 + i, note: u.note,
      });
      const mgr = u.manager === undefined ? gdName : u.manager;
      if (mgr && !isGd(u)) managers.push([id, String(mgr).toLowerCase()]);
      return id;
    };
    if (gdRow) add(gdRow, 0);
    addUser({ username: 'pgd.qlctxd', full_name: 'Phó Giám đốc phụ trách QLCTXD', title: 'Phó Giám đốc', dept: 'BGD', pos: 'PGD', job_group: 'leader', roles: ['director'], sort: 2, note: 'Tài khoản mẫu' });
    addUser({ username: 'pgd.phapche', full_name: 'Phó Giám đốc phụ trách Pháp chế – Chính sách', title: 'Phó Giám đốc', dept: 'BGD', pos: 'PGD', job_group: 'leader', roles: ['director'], sort: 3, note: 'Tài khoản mẫu' });
    addUser({ username: 'pgd.boithuong', full_name: 'Phó Giám đốc phụ trách Bồi thường', title: 'Phó Giám đốc', dept: 'BGD', pos: 'PGD', job_group: 'leader', roles: ['director'], sort: 4, note: 'Tài khoản mẫu' });
    // Nhân sự còn lại — mỗi dòng tự khai phòng/chức danh; mặc định Phòng HCTH, quản lý trực tiếp = Giám đốc.
    rest.forEach(add);
    // Bộ chạy thử chỉ đặt trưởng đơn vị cho các phòng có nhân sự mẫu, ĐÚNG phạm vi như trước
    // (Nhóm Biệt phái và ô “lãnh đạo phụ trách” của Tổ Tiếp dân để trống).
    for (const [code, fields] of Object.entries(PHAM_VI_MAU)) setDeptHeads(code, fields);
    // Lãnh đạo phụ trách là TÀI KHOẢN MẪU (PGĐ) — chỉ đặt khi bảng phân công không chỉ ra người có thật.
    if (!resolved(cfgDept('QLCTXD').leader)) db.update('departments', dept.QLCTXD, { leader_user_id: users['pgd.qlctxd'] });
    if (!resolved(cfgDept('BTPTQD').leader)) db.update('departments', dept.BTPTQD, { leader_user_id: users['pgd.boithuong'] });
  }

  // Gán quản lý trực tiếp
  for (const [uid, mgr] of managers) if (users[mgr] && users[mgr] !== uid) db.run('UPDATE users SET manager_id = ? WHERE id = ?', users[mgr], uid);
  // Giám đốc = trưởng Ban Giám đốc theo bảng phân công; không có → người đầu tiên mang vai trò 'director'
  settings.set('org.director_user_id', resolved(cfgDept('BGD').head) || resolved((ROLE_MAP.director || [])[0])
    || db.value(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
                 WHERE r.code = 'director' AND u.deleted_at IS NULL ORDER BY u.sort_order, u.id LIMIT 1`) || null);

  // Ngày nghỉ lễ cố định (quản trị bổ sung lịch nghỉ Tết, Giỗ Tổ, ngày nghỉ bù theo thông báo hằng năm)
  for (const y of [2026, 2027]) {
    for (const [md, name] of [['01-01', 'Tết Dương lịch'], ['04-30', 'Ngày Chiến thắng'], ['05-01', 'Ngày Quốc tế Lao động'], ['09-02', 'Quốc khánh']]) {
      db.run('INSERT OR IGNORE INTO holidays (date, name) VALUES (?, ?)', `${y}-${md}`, name);
    }
  }
}

module.exports = { seedOrg, usernameOf, parseCsv };
