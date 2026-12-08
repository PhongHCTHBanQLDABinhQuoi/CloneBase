// export-node-data.js — xuất user/role/permission + tổ chức (phòng ban/chức danh) từ CSDL
// SQLite của bản Node ra JSON (theo KHOÁ TỰ NHIÊN) để platform-migrate nhập sang PostgreSQL.
//
// Dùng:   node scripts/export-node-data.js <đường-dẫn-app.db>  > data/node-export.json
// Rồi:    platform-migrate data/node-export.json
//
// ⚠️ JSON KẾT QUẢ CHỨA PII (họ tên, email, hash mật khẩu) — để trong data/ (đã gitignore),
//    KHÔNG commit, KHÔNG đưa lên Git/Google/NotebookLM. Chỉ dùng cục bộ để di cư.
//
// Chỉ xuất tài khoản còn hiệu lực có mật khẩu (deleted_at IS NULL, password_hash IS NOT NULL) —
// loại sẵn tài khoản dịch vụ (đăng nhập bằng API token, password_hash NULL).
//
// Id số nguyên của Node KHÔNG mang sang PG (PG tự sinh BIGSERIAL). Mọi liên kết (cha phòng ban,
// trưởng/phó/lãnh đạo, phòng/chức danh/quản lý của user) được GIẢI QUYẾT TẠI ĐÂY thành KHOÁ TỰ
// NHIÊN: phòng ban/chức danh = code (nếu có) hoặc "name:<tên>"; user = username. platform-migrate
// chỉ thấy khoá, không thấy id Node.

'use strict';
const { DatabaseSync } = require('node:sqlite');

const dbPath = process.argv[2];
if (!dbPath) {
  console.error('Thiếu đường dẫn app.db. Dùng: node scripts/export-node-data.js <app.db> > data/node-export.json');
  process.exit(2);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const all = (sql) => db.prepare(sql).all();
const bool = (v) => !!Number(v);
// Khoá tự nhiên cho phòng ban / chức danh: ưu tiên code, nếu trống thì "name:<tên>".
const natKey = (code, name) => {
  const c = code != null ? String(code).trim() : '';
  if (c) return c;
  const n = name != null ? String(name).trim() : '';
  return n ? 'name:' + n : null;
};

const out = {
  roles: all('SELECT code, name, is_system FROM roles').map((r) => ({
    code: r.code, name: r.name, is_system: bool(r.is_system),
  })),
  permissions: all('SELECT code, name, description FROM permissions').map((p) => ({
    code: p.code, name: p.name || null, description: p.description || null,
  })),
  role_permissions: all(
    'SELECT r.code AS role_code, rp.perm_code AS perm_code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id'
  ),

  // Chức danh (không PII) — khoá tự nhiên = code | name:<tên>.
  positions: all(
    `SELECT name, code, level, job_group, sort_order FROM positions WHERE deleted_at IS NULL`
  ).map((p) => ({
    key: natKey(p.code, p.name),
    name: p.name,
    code: p.code || null,
    level: p.level != null ? Number(p.level) : 5,
    job_group: p.job_group || 'professional',
    sort_order: p.sort_order != null ? Number(p.sort_order) : 0,
  })),

  // Phòng ban (không PII) — cha + trưởng/phó/lãnh đạo đã giải quyết thành khoá tự nhiên.
  departments: all(
    `SELECT d.name AS name, d.code AS code, d.kind AS kind, d.sort_order AS sort_order,
            p.code AS parent_code, p.name AS parent_name,
            hu.username AS head_username,
            du.username AS deputy_username,
            lu.username AS leader_username
       FROM departments d
       LEFT JOIN departments p ON p.id = d.parent_id
       LEFT JOIN users hu ON hu.id = d.head_user_id
       LEFT JOIN users du ON du.id = d.deputy_user_id
       LEFT JOIN users lu ON lu.id = d.leader_user_id
      WHERE d.deleted_at IS NULL`
  ).map((d) => ({
    key: natKey(d.code, d.name),
    name: d.name,
    code: d.code || null,
    kind: d.kind || 'department',
    sort_order: d.sort_order != null ? Number(d.sort_order) : 0,
    parent_key: natKey(d.parent_code, d.parent_name),
    head_username: d.head_username || null,
    deputy_username: d.deputy_username || null,
    leader_username: d.leader_username || null,
  })),

  // Users — kèm trường tổ chức đã giải quyết thành khoá (dept_key/pos_key/manager_username).
  users: all(
    `SELECT u.username AS username, u.full_name AS full_name, u.email AS email,
            u.password_hash AS password_hash, u.status AS status,
            u.must_change_password AS must_change_password, u.is_manager AS is_manager,
            d.code AS dept_code, d.name AS dept_name,
            po.code AS pos_code, po.name AS pos_name,
            mu.username AS manager_username
       FROM users u
       LEFT JOIN departments d ON d.id = u.department_id
       LEFT JOIN positions po  ON po.id = u.position_id
       LEFT JOIN users mu      ON mu.id = u.manager_id
      WHERE u.deleted_at IS NULL AND u.password_hash IS NOT NULL`
  ).map((u) => ({
    username: u.username,
    full_name: u.full_name || '',
    email: u.email || null,
    password_hash: u.password_hash,
    status: u.status || 'active',
    must_change_password: bool(u.must_change_password),
    is_manager: bool(u.is_manager),
    dept_key: natKey(u.dept_code, u.dept_name),
    pos_key: natKey(u.pos_code, u.pos_name),
    manager_username: u.manager_username || null,
  })),

  user_roles: all(
    `SELECT u.username AS username, r.code AS role_code
       FROM user_roles ur JOIN users u ON u.id = ur.user_id JOIN roles r ON r.id = ur.role_id
       WHERE u.deleted_at IS NULL`
  ),
};

db.close();
process.stdout.write(JSON.stringify(out, null, 2));
