'use strict';
/**
 * Dữ liệu khởi tạo cơ cấu tổ chức Ban QLDA ĐTXD phường Bình Quới.
 *
 * - Cơ cấu phòng/tổ theo thực tế trên Base Account (khảo sát 07/12/2026): Ban Giám đốc, 04 phòng,
 *   Tổ Tiếp dân (thuộc HCTH), 04 Tổ nghiệp vụ Bồi thường + Tổ Pháp chế (thuộc P.BT&PTQĐ), Nhóm Biệt phái.
 * - Nhân sự: nếu có tệp `<dataDir>/import/nhan-su-tu-base.csv` (cột: username, full_name, title, position,
 *   department, manager, job_group, support_kind) → tạo tài khoản theo tệp, gán quản lý trực tiếp.
 *   Nếu không có tệp → tạo bộ nhân sự tối thiểu theo QĐ 08 & TB 20/TB-BQLDA-HCTH (dùng cho chạy thử).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { unaccent } = require('../../core/http');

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

// Vai trò đặc biệt theo phân công thực tế (người không có trong danh sách → chỉ 'staff')
const ROLE_MAP = {
  director: ['huypna', 'hungnq', 'hoalq'],
  manager: ['phuclv', 'bichln', 'tamnh', 'tuancq', 'haola', 'trangdtk', 'hungtnn', 'hientt'],
  clerk: ['tudtq'],
  hr: ['nguyethhx', 'thuynt', 'dungpv', 'giaotnh'],
  admin: ['thanhnhh', 'thanhnh'],
};

function seedOrg(ctx) {
  const { db, auth, config, settings } = ctx;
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
  const pw = auth.hashPassword(config.defaultPassword);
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

  // ---- Tài khoản quản trị hệ thống
  const adminPw = config.adminPassword || `Qt@${crypto.randomBytes(4).toString('hex')}9`;
  addUser({ username: 'admin', full_name: 'Quản trị hệ thống', title: 'Tài khoản quản trị', password_hash: auth.hashPassword(adminPw), sort: 999 });
  if (!config.adminPassword) {
    const f = path.join(config.dataDir, 'MAT-KHAU-ADMIN-LAN-DAU.txt');
    fs.writeFileSync(f, `Tài khoản: admin\r\nMật khẩu lần đầu: ${adminPw}\r\n\r\nĐăng nhập xong hệ thống sẽ yêu cầu đổi mật khẩu. Hãy XÓA tệp này sau khi đổi.\r\n`);
    console.log(`\n[seed] Đã tạo tài khoản admin. Mật khẩu lần đầu được ghi tại: ${f}\n`);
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
    // Phụ trách phòng/tổ & lãnh đạo phụ trách
    const set = (code, head, leader) => db.update('departments', dept[code], {
      head_user_id: head && users[head] ? users[head] : null, leader_user_id: leader && users[leader] ? users[leader] : null,
    });
    set('BGD', 'huypna', null);
    set('HCTH', 'phuclv', 'huypna');
    set('TTD', 'phuclv', 'huypna');
    set('KHTC', 'bichln', 'huypna');
    set('QLCTXD', 'tamnh', 'hungnq');
    set('BTPTQD', null, 'hoalq');
    set('TOBT1', 'tuancq', 'hoalq');
    set('TOBT2', 'haola', 'hoalq');
    set('TOBT3', 'trangdtk', 'hoalq');
    set('TOBT4', 'hungtnn', 'hoalq');
    set('TPC', 'hientt', 'hoalq');
    set('BP', 'phuclv', 'huypna');
  } else {
    // ======== Bộ nhân sự tối thiểu (chạy thử) theo QĐ 08 & TB 20/TB-BQLDA-HCTH
    addUser({ username: 'huypna', full_name: 'Phan Ngọc Anh Huy', title: 'Giám đốc', dept: 'BGD', pos: 'GD', is_manager: true, job_group: 'leader', roles: ['director'], sort: 1 });
    addUser({ username: 'pgd.qlctxd', full_name: 'Phó Giám đốc phụ trách QLCTXD', title: 'Phó Giám đốc', dept: 'BGD', pos: 'PGD', job_group: 'leader', roles: ['director'], sort: 2, note: 'Tài khoản mẫu' });
    addUser({ username: 'pgd.phapche', full_name: 'Phó Giám đốc phụ trách Pháp chế – Chính sách', title: 'Phó Giám đốc', dept: 'BGD', pos: 'PGD', job_group: 'leader', roles: ['director'], sort: 3, note: 'Tài khoản mẫu' });
    addUser({ username: 'pgd.boithuong', full_name: 'Phó Giám đốc phụ trách Bồi thường', title: 'Phó Giám đốc', dept: 'BGD', pos: 'PGD', job_group: 'leader', roles: ['director'], sort: 4, note: 'Tài khoản mẫu' });
    const hcth = [
      ['Lư Vĩnh Phúc', 'Phụ trách Phòng Hành chính - Tổng hợp', 'PTP', { is_manager: true, job_group: 'leader', roles: ['manager'] }, 'huypna'],
      ['Lê Duy Khánh', 'Nhân viên Quản trị công sở', 'NV', {}, 'phuclv'],
      ['Huỳnh Hà Xuân Nguyệt', 'Nhân viên Tổ chức cán bộ, thi đua khen thưởng', 'NV', { roles: ['hr'] }, 'phuclv'],
      ['Trương Nguyễn Hoàng Giao', 'Nhân viên Tổ chức cán bộ, thi đua khen thưởng', 'NV', { roles: ['hr'] }, 'phuclv'],
      ['Đỗ Ngọc Thanh Hương', 'Nhân viên Hành chính - Tổng hợp', 'NV', {}, 'phuclv'],
      ['Đào Thị Quỳnh Tư', 'Nhân viên Văn thư', 'NV', { roles: ['clerk'] }, 'phuclv'],
      ['Nguyễn Thu Thủy', 'Nhân viên Lưu trữ', 'NV', {}, 'phuclv'],
      ['Nguyễn Thị Hoàng Oanh', 'Nhân viên Kho lưu trữ', 'NV', {}, 'phuclv'],
      ['Nguyễn Trần Anh Kim', 'Nhân viên Tiếp dân và giải quyết KN, TC', 'NV', {}, 'phuclv'],
      ['Phùng Văn Dũng', 'Chuyên viên Tiếp dân và giải quyết KN, TC', 'CV', {}, 'phuclv'],
      ['Ngô Hoàng Thành', 'Nhân viên CNTT – Quản trị phần mềm', 'NV', { roles: ['admin'] }, 'phuclv'],
      ['Nguyễn Tuấn Kiệt', 'Nhân viên CNTT – Thiết bị, tài sản công, giao liên', 'NV', {}, 'phuclv'],
      ['Đỗ Văn Hùng', 'Bảo vệ', 'BV', { job_group: 'support', support_kind: 'guard' }, 'phuclv'],
      ['Nguyễn Quốc Khải', 'Bảo vệ', 'BV', { job_group: 'support', support_kind: 'guard' }, 'phuclv'],
      ['Bùi Thụy Sĩ Thiên Nga', 'Phục vụ – Tạp vụ', 'TV', { job_group: 'support', support_kind: 'janitor' }, 'phuclv'],
    ];
    hcth.forEach(([full_name, title, p, extra, mgr], i) => { managers.push([addUser({ full_name, title, dept: 'HCTH', pos: p, sort: 10 + i, ...extra }), mgr]); });
    managers.push([addUser({ full_name: 'Lê Ngọc Bích', title: 'Phụ trách kế toán', dept: 'KHTC', pos: 'KT', job_group: 'leader', is_manager: true, roles: ['manager'], sort: 40 }), 'huypna']);
    db.update('departments', dept.BGD, { head_user_id: users.huypna });
    db.update('departments', dept.HCTH, { head_user_id: users.phuclv, leader_user_id: users.huypna });
    db.update('departments', dept.TTD, { head_user_id: users.phuclv });
    db.update('departments', dept.KHTC, { head_user_id: users.bichln, leader_user_id: users.huypna });
    db.update('departments', dept.QLCTXD, { leader_user_id: users['pgd.qlctxd'] });
    db.update('departments', dept.BTPTQD, { leader_user_id: users['pgd.boithuong'] });
  }

  // Gán quản lý trực tiếp
  for (const [uid, mgr] of managers) if (users[mgr] && users[mgr] !== uid) db.run('UPDATE users SET manager_id = ? WHERE id = ?', users[mgr], uid);
  settings.set('org.director_user_id', users.huypna || null);

  // Ngày nghỉ lễ cố định (quản trị bổ sung lịch nghỉ Tết, Giỗ Tổ, ngày nghỉ bù theo thông báo hằng năm)
  for (const y of [2026, 2027]) {
    for (const [md, name] of [['01-01', 'Tết Dương lịch'], ['04-30', 'Ngày Chiến thắng'], ['05-01', 'Ngày Quốc tế Lao động'], ['09-02', 'Quốc khánh']]) {
      db.run('INSERT OR IGNORE INTO holidays (date, name) VALUES (?, ?)', `${y}-${md}`, name);
    }
  }
}

module.exports = { seedOrg, usernameOf, parseCsv };
