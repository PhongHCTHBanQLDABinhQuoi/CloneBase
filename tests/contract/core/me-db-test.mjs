// Kiểm trực tiếp CSDL sau me-api-test.mjs: trường ngoài danh sách trắng không đổi, cấu trúc lưu đúng như Node.
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
const P = await E.personas();
const db = new DatabaseSync(E.env.DB_PATH, { readOnly: true });
const u = db.prepare('SELECT * FROM users WHERE id = ?').get(P.staff3.id);
ok(u.full_name === P.staff3.full_name && u.username === P.staff3.username && u.department_id === P.staff3.department_id, 'họ tên, tên đăng nhập, phòng ban giữ nguyên');
ok(u.status === 'active' && !u.is_manager, 'trạng thái, cờ trưởng phòng giữ nguyên');
ok(!db.prepare("SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'admin'").get(u.id), 'không có vai trò admin');
ok(u.email_notify === '["tasks","comment"]', 'email_notify lưu JSON đúng dạng Node đọc', u.email_notify);
const logs = db.prepare("SELECT action, summary, data FROM audit_logs WHERE user_id = ? AND action IN ('user.profile','user.notify_prefs') ORDER BY id").all(u.id);
const prefs = logs.find((l) => l.action === 'user.notify_prefs');
ok(prefs && prefs.data === '{"categories":["tasks","comment"]}', 'nhật ký tùy chọn có data', prefs);
ok(logs.some((l) => l.action === 'user.profile' && l.summary === 'Cập nhật thông tin cá nhân' && JSON.parse(l.data || '{}').fields), 'nhật ký hồ sơ như Node', logs[0]);
db.close();
process.exit(E.report(pass, fail));
