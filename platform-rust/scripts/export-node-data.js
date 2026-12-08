// export-node-data.js — xuất user/role/permission từ CSDL SQLite của bản Node ra JSON
// (theo KHOÁ TỰ NHIÊN: role.code, perm_code, username) để platform-migrate nhập sang PostgreSQL.
//
// Dùng:   node scripts/export-node-data.js <đường-dẫn-app.db>  > data/node-export.json
// Rồi:    platform-migrate data/node-export.json
//
// ⚠️ JSON KẾT QUẢ CHỨA PII (họ tên, email, hash mật khẩu) — để trong data/ (đã gitignore),
//    KHÔNG commit, KHÔNG đưa lên Git/Google/NotebookLM. Chỉ dùng cục bộ để di cư.
//
// Chỉ xuất tài khoản còn hiệu lực có mật khẩu (deleted_at IS NULL, password_hash IS NOT NULL) —
// loại sẵn tài khoản dịch vụ (đăng nhập bằng API token, password_hash NULL).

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
  users: all(
    `SELECT username, full_name, email, password_hash, status, must_change_password
       FROM users WHERE deleted_at IS NULL AND password_hash IS NOT NULL`
  ).map((u) => ({
    username: u.username,
    full_name: u.full_name || '',
    email: u.email || null,
    password_hash: u.password_hash,
    status: u.status || 'active',
    must_change_password: bool(u.must_change_password),
  })),
  user_roles: all(
    `SELECT u.username AS username, r.code AS role_code
       FROM user_roles ur JOIN users u ON u.id = ur.user_id JOIN roles r ON r.id = ur.role_id
       WHERE u.deleted_at IS NULL`
  ),
};

db.close();
process.stdout.write(JSON.stringify(out, null, 2));
