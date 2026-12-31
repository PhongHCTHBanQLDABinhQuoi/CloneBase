'use strict';
/**
 * Module QUẢN TRỊ HỆ THỐNG: tài khoản/nhân sự (kể cả thao tác hàng loạt, đặt lại xác thực hai lớp), phòng ban,
 * chức danh, vai trò & phân quyền, cấu hình (biểu trưng, bắt buộc 2FA theo vai trò, máy chủ thư SMTP), ngày lễ,
 * nhật ký hoạt động, lịch sử đăng nhập, phiên đăng nhập, sao lưu/phục hồi.
 * Đợt 3 (platform.js): tài khoản khách / dịch vụ, nhóm người dùng (quản lý qua /api/groups ở lõi), mã truy cập API,
 * webhook ra, tài liệu API, bàn giao công việc, báo cáo sử dụng hệ thống, ngày lễ nửa ngày / làm bù / khai báo nhiều năm.
 */
const crypto = require('crypto');
const { capLienKet, huyLienKet, CHUA_DAT } = require('../../core/mat-khau-admin');
const { ah, validate, badRequest, forbidden, notFound, toInt, paging, sendCsv, HttpError } = require('../../core/http');
const { avatarUrl } = require('../../core/routes');
const { seedOrg } = require('./seed');
const { platformRoutes, GUEST_BLOCKED_MODULES } = require('./platform');

/** Mật khẩu tạm (ngẫu nhiên bằng crypto, đạt chính sách: có chữ và số). */
const tempPassword = () => `Bq@${crypto.randomBytes(3).toString('hex')}${crypto.randomInt(10, 100)}`;

const P = {
  usersView: 'admin.users.view', usersManage: 'admin.users.manage', depts: 'admin.departments.manage',
  roles: 'admin.roles.manage', settings: 'admin.settings.manage', audit: 'admin.audit.view', backup: 'admin.backup.manage',
  groups: 'admin.groups.manage', api: 'admin.api.manage', handover: 'admin.handover.manage', usage: 'admin.usage.view',
};
const ACCOUNT_TYPES = ['staff', 'guest', 'service'];
/** Ngày YYYY-MM-DD có thật (loại 2031-13-01, 2031-02-30). */
const validDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); const x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d; };

const userSchema = {
  username: { type: 'string', label: 'Tên đăng nhập', required: true, max: 50, pattern: /^[a-zA-Z0-9_.-]{3,50}$/ },
  full_name: { type: 'string', label: 'Họ và tên', required: true, max: 120 },
  email: { type: 'string', max: 120 }, phone: { type: 'string', max: 30 }, employee_code: { type: 'string', max: 30 },
  gender: { type: 'string', max: 10 }, birth_date: { type: 'date' }, joined_at: { type: 'date' },
  department_id: { type: 'int' }, position_id: { type: 'int' }, title: { type: 'string', max: 200 },
  manager_id: { type: 'int' },
  is_manager: { type: 'bool' }, job_group: { type: 'enum', values: ['leader', 'professional', 'support'] },
  support_kind: { type: 'string', max: 20 }, sort_order: { type: 'int' }, note: { type: 'string', max: 1000 },
  avatar_color: { type: 'string', max: 20 },
  account_type: { type: 'enum', values: ACCOUNT_TYPES, label: 'Loại tài khoản' },
  expires_at: { type: 'date', label: 'Ngày hết hạn' },
  allowed_modules: { type: 'array', label: 'Chức năng được dùng' },
  guest_org: { type: 'string', max: 200 },
  hide_birth_date: { type: 'bool' },
};

module.exports = {
  id: 'admin',
  name: 'Quản trị hệ thống',
  icon: 'settings',
  order: 1,
  nav: [
    { path: '/', label: 'Tổng quan', icon: 'home', order: 0 },
    { path: '/directory', label: 'Danh bạ & Tổ chức', icon: 'users', order: 90 },
    { path: '/admin', label: 'Quản trị hệ thống', icon: 'settings', perm: P.usersView, order: 999, group: 'admin' },
    { path: '/integrations', label: 'Tích hợp, API', icon: 'link', perm: P.api, order: 1000, group: 'admin' },
  ],
  permissions: [
    { code: P.usersView, name: 'Xem danh sách tài khoản, nhân sự (chi tiết)' },
    { code: P.usersManage, name: 'Thêm/sửa/khóa tài khoản, đặt lại mật khẩu' },
    { code: P.depts, name: 'Quản lý phòng ban, chức danh, cơ cấu tổ chức' },
    { code: P.roles, name: 'Quản lý vai trò và phân quyền' },
    { code: P.settings, name: 'Cấu hình hệ thống, ngày nghỉ lễ' },
    { code: P.audit, name: 'Xem nhật ký hoạt động' },
    { code: P.backup, name: 'Sao lưu và phục hồi dữ liệu' },
    { code: P.groups, name: 'Quản lý nhóm người dùng (tổ công tác, ban chỉ đạo, hội đồng)' },
    { code: P.api, name: 'Quản lý mã truy cập API, webhook, xem tài liệu API' },
    { code: P.handover, name: 'Bàn giao công việc khi nhân sự nghỉ việc, điều chuyển' },
    { code: P.usage, name: 'Xem báo cáo sử dụng hệ thống' },
  ],
  roleDefaults: {
    director: [P.usersView, P.audit, P.usage],
    hr: [P.usersView, P.usersManage, P.depts, P.groups, P.handover, P.usage],
    manager: [P.usersView],
  },
  migrations: [],
  seed(ctx) { seedOrg(ctx); },

  init(ctx) {
    ctx.entities.register('user', {
      canView: () => true,
      title: (id) => ctx.db.value('SELECT full_name FROM users WHERE id = ?', id),
      link: (id) => `/directory?user=${id}`,
    });
  },

  routes(r, ctx) {
    const { db, auth, rbac, audit, settings, backup, notify } = ctx;
    const need = (perm) => auth.requirePerm(perm);
    const t = () => ctx.now();
    const isAdminAccount = (id) => !!db.get(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'admin'`, id);
    // Trường cho phép CHIẾM tài khoản (đổi email rồi đặt lại mật khẩu, đổi tên đăng nhập, hạn dùng, loại tài khoản):
    // chỉ quản trị hệ thống mới được đổi trên tài khoản quản trị (khớp admin.rs: hằng GUARDED trong user_update).
    const GUARDED_USER_FIELDS = ['username', 'email', 'expires_at', 'account_type'];

    // ============ TÀI KHOẢN / NHÂN SỰ ============
    r.get('/users', need(P.usersView), (req, res) => {
      const where = ['u.deleted_at IS NULL']; const params = [];
      if (req.query.department_id) { where.push('u.department_id = ?'); params.push(toInt(req.query.department_id)); }
      if (req.query.status) { where.push('u.status = ?'); params.push(String(req.query.status)); }
      if (req.query.type) { where.push("COALESCE(u.account_type, 'staff') = ?"); params.push(String(req.query.type)); }
      if (req.query.role) { where.push('EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code = ?)'); params.push(String(req.query.role)); }
      if (req.query.q) { where.push('(u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)'); const q = `%${req.query.q}%`; params.push(q, q, q, q); }
      const rows = db.all(`SELECT u.id, u.username, u.full_name, u.email, u.phone, u.employee_code, u.gender, u.birth_date, u.joined_at,
                             u.department_id, u.position_id, u.title, u.is_manager, u.job_group, u.support_kind, u.avatar_color, u.status, u.manager_id,
                             (SELECT m.full_name FROM users m WHERE m.id = u.manager_id) AS manager_name,
                             u.must_change_password, u.locked_until, u.last_login_at, u.sort_order, u.note, u.created_at,
                             CASE WHEN u.totp_secret IS NOT NULL THEN 1 ELSE 0 END AS twofa, u.avatar_path, u.avatar_updated_at,
                             COALESCE(u.account_type, 'staff') AS account_type, u.expires_at, u.allowed_modules, u.guest_org, u.hide_birth_date,
                             d.name AS department_name, p.name AS position_name,
                             (SELECT group_concat(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS role_codes
                           FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id
                           WHERE ${where.join(' AND ')} ORDER BY d.sort_order, COALESCE(p.level, 9), u.sort_order, u.full_name`, ...params);
      // Trạng thái bảo mật tài khoản (2 lớp, buộc đổi mật khẩu, khóa, lần đăng nhập cuối, ghi chú quản trị) chỉ dành cho
      // người có quyền quản lý tài khoản; người chỉ có quyền xem nhận null (giữ khóa để hình dạng JSON không đổi).
      const full = rbac.can(req.user, P.usersManage);
      rows.forEach((x) => {
        if (!full) { x.twofa = null; x.must_change_password = null; x.locked_until = null; x.last_login_at = null; x.note = null; }
        x.roles = x.role_codes ? x.role_codes.split(',') : []; delete x.role_codes;
        x.avatar_url = avatarUrl(x); delete x.avatar_path; delete x.avatar_updated_at;
        try { x.allowed_modules = x.allowed_modules ? JSON.parse(x.allowed_modules) : []; } catch { x.allowed_modules = []; }
      });
      if (req.query.format === 'csv') {
        return sendCsv(res, 'danh-sach-tai-khoan.csv', [
          { label: 'Tên đăng nhập', key: 'username' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng ban', key: 'department_name' },
          { label: 'Chức danh', key: 'position_name' }, { label: 'Chức vụ/Vị trí', key: 'title' }, { label: 'Quản lý trực tiếp', key: 'manager_name' }, { label: 'Email', key: 'email' },
          { label: 'Điện thoại', key: 'phone' }, { label: 'Vai trò', value: (x) => x.roles.join(' ') }, { label: 'Trạng thái', key: 'status' },
          { label: 'Đăng nhập gần nhất', key: 'last_login_at' }, { label: 'Xác thực hai lớp', value: (x) => (x.twofa ? 'Đã bật' : '') },
          { label: 'Loại tài khoản', value: (x) => ({ staff: 'Viên chức, người lao động', guest: 'Khách', service: 'Tài khoản dịch vụ' }[x.account_type] || x.account_type) },
          { label: 'Hết hạn', key: 'expires_at' },
        ], rows);
      }
      res.json(rows);
    });

    function setRoles(req, userId, roles) {
      if (roles === undefined) return;
      if (!rbac.can(req.user, P.roles)) throw forbidden('Bạn không có quyền phân vai trò');
      const codes = (roles || []).map(String);
      const acc = db.get('SELECT account_type FROM users WHERE id = ?', userId);
      if (acc && acc.account_type !== 'staff' && codes.includes('admin')) throw badRequest('Tài khoản khách, tài khoản dịch vụ không được mang vai trò Quản trị hệ thống');
      if (userId === req.user.id && !codes.includes('admin') && req.user.roles.includes('admin')) {
        throw badRequest('Không thể tự gỡ vai trò Quản trị hệ thống của chính mình');
      }
      db.run('DELETE FROM user_roles WHERE user_id = ?', userId);
      for (const c of codes) {
        const role = db.get('SELECT id FROM roles WHERE code = ?', c);
        if (role) db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', userId, role.id);
      }
    }

    /** Chuẩn hóa trường loại tài khoản (khách: module được phép, hạn dùng; dịch vụ: không đăng nhập). */
    function normAccount(data, old = {}) {
      const type = data.account_type || old.account_type || 'staff';
      if (data.allowed_modules !== undefined) {
        const ids = new Set(ctx.modules.map((m) => m.id));
        data.allowed_modules = JSON.stringify([...new Set((data.allowed_modules || []).map(String))].filter((m) => ids.has(m) && !GUEST_BLOCKED_MODULES.includes(m)));
      }
      if (type === 'guest') {
        if (data.account_type === 'guest' && !data.expires_at && !old.expires_at) throw badRequest('Tài khoản khách phải có ngày hết hạn');
      }
      if (data.expires_at && data.expires_at < ctx.today() && (data.account_type || old.account_type) === 'guest' && !old.id) throw badRequest('Ngày hết hạn phải từ hôm nay trở đi');
      if (type === 'staff' && data.account_type === 'staff') { data.allowed_modules = null; data.guest_org = null; }
      return type;
    }
    r.post('/users', need(P.usersManage), ah(async (req, res) => {
      const data = validate(req.body, userSchema);
      const type = normAccount(data);
      const pw = type === 'service' ? `Sv@${crypto.randomBytes(24).toString('base64url')}1` : (req.body.password ? String(req.body.password) : ctx.config.defaultPassword);
      // Không gõ mật khẩu và không cấu hình DEFAULT_PASSWORD ⇒ không đặt mật khẩu nào, cấp liên kết.
      const err = pw ? auth.checkPasswordPolicy(pw) : null;
      if (err) throw badRequest(err);
      const links = [];
      const id = db.tx(() => {
        const uid = db.insert('users', { ...data, password_hash: pw ? auth.hashPassword(pw) : CHUA_DAT, status: 'active', must_change_password: type === 'service' ? 0 : 1, created_at: t(), updated_at: t() });
        setRoles(req, uid, req.body.roles && req.body.roles.length ? req.body.roles : ['staff']);
        if (!pw) links.push({ id: uid, username: data.username, full_name: data.full_name, token: capLienKet(db, uid) });
        return uid;
      });
      audit.log(req, 'user.create', 'user', id, `Tạo tài khoản ${data.username} – ${data.full_name}${type !== 'staff' ? (type === 'guest' ? ' (khách)' : ' (dịch vụ)') : ''}`);
      res.json({ id, links });
    }));

    r.put('/users/:id', need(P.usersManage), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const old = db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', id);
      if (!old) throw notFound();
      const data = validate(req.body, userSchema, { partial: true });
      // Per-object: chặn leo thang quyền — người không phải quản trị hệ thống không được đổi thông tin
      // đăng nhập của tài khoản quản trị (đổi email + đặt lại mật khẩu là chiếm được tài khoản đó).
      if (id !== req.user.id && !rbac.isAdmin(req.user) && isAdminAccount(id) && GUARDED_USER_FIELDS.some((k) => data[k] !== undefined)) {
        throw forbidden('Chỉ quản trị hệ thống được đổi thông tin đăng nhập của tài khoản quản trị');
      }
      if (data.manager_id && data.manager_id === id) throw badRequest('Quản lý trực tiếp không thể là chính người này');
      normAccount(data, old);
      if (data.account_type && data.account_type !== 'staff' && id === req.user.id) throw badRequest('Không thể tự đổi tài khoản của mình sang khách hoặc dịch vụ');
      if (data.account_type === 'service' && old.account_type !== 'service') data.must_change_password = 0;
      db.tx(() => {
        db.update('users', id, { ...data, updated_at: t() });
        if (data.expires_at !== undefined && old.status === 'disabled' && data.expires_at && data.expires_at >= ctx.today() && old.expires_at && old.expires_at < ctx.today()) {
          db.run(`UPDATE users SET status = 'active' WHERE id = ?`, id); // gia hạn tài khoản đã hết hạn → mở lại
        }
        setRoles(req, id, req.body.roles);
      });
      audit.log(req, 'user.update', 'user', id, `Cập nhật tài khoản ${old.username}`, { changes: data, roles: req.body.roles });
      res.json({ ok: true });
    }));

    r.post('/users/import', need(P.usersManage), ah(async (req, res) => {
      const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
      const updateExisting = !!req.body.update_existing;
      const result = { created: 0, updated: 0, managers: 0, skipped: [], errors: [], links: [] };
      const pw = ctx.config.defaultPassword ? auth.hashPassword(ctx.config.defaultPassword) : null;
      const pendingManagers = [];
      db.tx(() => {
        rows.forEach((row, i) => {
          try {
            const dept = row.department ? db.get('SELECT id FROM departments WHERE (code = ? OR name = ?) AND deleted_at IS NULL', row.department, row.department) : null;
            if (row.department && !dept) throw new Error(`không tìm thấy phòng/tổ "${row.department}"`);
            const pos = row.position ? db.get('SELECT id FROM positions WHERE (code = ? OR name = ?) AND deleted_at IS NULL', row.position, row.position) : null;
            const clean = { ...row };
            delete clean.manager; delete clean.manager_id;
            if (clean.job_group && !['leader', 'professional', 'support'].includes(clean.job_group)) delete clean.job_group;
            const data = validate({ ...clean, department_id: dept ? dept.id : null, position_id: pos ? pos.id : null }, userSchema);
            const existing = db.get('SELECT id FROM users WHERE lower(username) = lower(?) AND deleted_at IS NULL', data.username);
            let uid;
            if (existing) {
              if (!updateExisting) { result.skipped.push(`${data.username} (đã tồn tại)`); return; }
              const upd = { updated_at: t() };
              for (const k of ['full_name', 'title', 'department_id', 'position_id', 'job_group', 'support_kind', 'email', 'phone']) if (data[k] !== undefined && data[k] !== null && data[k] !== '') upd[k] = data[k];
              db.update('users', existing.id, upd);
              uid = existing.id; result.updated++;
            } else {
              uid = db.insert('users', { ...data, password_hash: pw || CHUA_DAT, status: 'active', must_change_password: 1, created_at: t(), updated_at: t() });
              const staff = db.get(`SELECT id FROM roles WHERE code = 'staff'`);
              db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', uid, staff.id);
              if (!pw) result.links.push({ id: uid, username: data.username, full_name: data.full_name, token: capLienKet(db, uid) });
              result.created++;
            }
            if (row.manager) pendingManagers.push([uid, String(row.manager).trim().toLowerCase(), i]);
          } catch (e) { result.errors.push(`Dòng ${i + 2}: ${e.message}`); }
        });
        // Lượt 2: gán quản lý trực tiếp theo tên đăng nhập (người quản lý có thể nằm sau trong tệp)
        for (const [uid, mgr, i] of pendingManagers) {
          const m = db.get('SELECT id FROM users WHERE lower(username) = ? AND deleted_at IS NULL', mgr);
          if (!m) { result.errors.push(`Dòng ${i + 2}: không tìm thấy quản lý "${mgr}"`); continue; }
          if (m.id !== uid) { db.run('UPDATE users SET manager_id = ? WHERE id = ?', m.id, uid); result.managers++; }
        }
      });
      audit.log(req, 'user.import', 'user', null, `Nhập tài khoản từ tệp: tạo ${result.created}, cập nhật ${result.updated}, gán quản lý ${result.managers}`);
      res.json(result);
    }));

    r.post('/users/:id/reset-password', need(P.usersManage), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const u = db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', id);
      if (!u) throw notFound();
      if (u.id !== req.user.id && (db.get(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'admin'`, id))
          && !rbac.isAdmin(req.user)) throw forbidden('Chỉ quản trị hệ thống mới đặt lại mật khẩu tài khoản quản trị');
      const pw = req.body && req.body.password ? String(req.body.password) : tempPassword();
      const err = auth.checkPasswordPolicy(pw);
      if (err) throw badRequest(err);
      db.run('UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
        auth.hashPassword(pw), t(), id);
      huyLienKet(db, id);
      db.run('DELETE FROM sessions WHERE user_id = ?', id);
      audit.log(req, 'user.reset_password', 'user', id, `Đặt lại mật khẩu ${u.username}`);
      res.json({ password: pw });
    }));

    r.post('/users/:id/status', need(P.usersManage), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const status = req.body.status === 'active' ? 'active' : 'disabled';
      if (id === req.user.id && status !== 'active') throw badRequest('Không thể tự khóa tài khoản của chính mình');
      const u = db.get('SELECT * FROM users WHERE id = ?', id);
      if (!u) throw notFound();
      db.run('UPDATE users SET status = ?, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?', status, t(), id);
      if (status !== 'active') db.run('DELETE FROM sessions WHERE user_id = ?', id);
      audit.log(req, status === 'active' ? 'user.enable' : 'user.disable', 'user', id, `${status === 'active' ? 'Mở khóa' : 'Vô hiệu hóa'} tài khoản ${u.username}`);
      res.json({ ok: true });
    }));

    r.delete('/users/:id', need(P.usersManage), ah(async (req, res) => {
      if (!rbac.isAdmin(req.user)) throw forbidden('Chỉ quản trị hệ thống được xóa tài khoản');
      const id = toInt(req.params.id);
      if (id === req.user.id) throw badRequest('Không thể xóa chính mình');
      const u = db.get('SELECT * FROM users WHERE id = ?', id);
      if (!u) throw notFound();
      db.run(`UPDATE users SET deleted_at = ?, status = 'disabled', username = username || '#xoa' || id WHERE id = ?`, t(), id);
      db.run('DELETE FROM sessions WHERE user_id = ?', id);
      audit.log(req, 'user.delete', 'user', id, `Xóa tài khoản ${u.username}`);
      res.json({ ok: true });
    }));

    // Đặt lại xác thực hai lớp (người dùng mất điện thoại / mã dự phòng)
    r.post('/users/:id/reset-2fa', need(P.usersManage), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const u = db.get('SELECT id, username, full_name, totp_secret FROM users WHERE id = ? AND deleted_at IS NULL', id);
      if (!u) throw notFound();
      if (id !== req.user.id && isAdminAccount(id) && !rbac.isAdmin(req.user)) throw forbidden('Chỉ quản trị hệ thống mới đặt lại xác thực hai lớp của tài khoản quản trị');
      if (!u.totp_secret) throw badRequest('Tài khoản này chưa bật xác thực hai lớp');
      auth.disableTotp(id);
      audit.log(req, 'user.reset_2fa', 'user', id, `Đặt lại xác thực hai lớp của ${u.username}`);
      notify.send([id], {
        type: 'security.2fa_reset', title: 'Xác thực hai lớp của bạn đã được quản trị đặt lại',
        body: 'Bạn có thể bật lại tại trang Thông tin cá nhân. Nếu không yêu cầu việc này, hãy liên hệ ngay quản trị hệ thống.',
        link: '/profile?tab=security', entity: 'user', entityId: id, actorId: req.user.id,
      });
      res.json({ ok: true });
    }));

    // Thao tác hàng loạt: khóa / mở khóa, đặt lại mật khẩu, đổi phòng ban, gán / gỡ vai trò — ghi nhật ký từng người
    const BULK = ['disable', 'enable', 'reset_password', 'password_link', 'set_department', 'add_role', 'remove_role'];
    r.post('/users/bulk', need(P.usersManage), ah(async (req, res) => {
      const body = req.body || {};
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger))].slice(0, 500);
      if (!ids.length) throw badRequest('Chưa chọn tài khoản nào');
      const action = String(body.action || '');
      if (!BULK.includes(action)) throw badRequest('Thao tác không hợp lệ');
      let dept = null; let role = null;
      if (action === 'set_department') {
        const did = toInt(body.department_id);
        dept = did ? db.get('SELECT id, name FROM departments WHERE id = ? AND deleted_at IS NULL', did) : null;
        if (!dept) throw badRequest('Phòng ban không hợp lệ');
      }
      if (action === 'add_role' || action === 'remove_role') {
        if (!rbac.can(req.user, P.roles)) throw forbidden('Bạn không có quyền phân vai trò');
        role = db.get('SELECT id, code, name FROM roles WHERE code = ?', String(body.role || ''));
        if (!role) throw badRequest('Vai trò không hợp lệ');
        if (role.code === 'admin' && !rbac.isAdmin(req.user)) throw forbidden('Chỉ quản trị hệ thống được gán hoặc gỡ vai trò Quản trị hệ thống');
      }
      const tag = '(thao tác hàng loạt)';
      const result = { action, done: 0, skipped: [], passwords: [], links: [] };
      for (const id of ids) {
        const u = db.get(`SELECT id, username, full_name, status, department_id, last_login_at, password_changed_at,
                            COALESCE(account_type, 'staff') AS account_type FROM users WHERE id = ? AND deleted_at IS NULL`, id);
        if (!u) { result.skipped.push(`#${id}: không tồn tại`); continue; }
        try {
          db.tx(() => {
            if (action === 'disable') {
              if (u.id === req.user.id) throw new Error('không thể tự khóa tài khoản của chính mình');
              if (isAdminAccount(u.id) && !rbac.isAdmin(req.user)) throw new Error('chỉ quản trị hệ thống được khóa tài khoản quản trị');
              db.run(`UPDATE users SET status = 'disabled', failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?`, t(), u.id);
              db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
              audit.log(req, 'user.disable', 'user', u.id, `Vô hiệu hóa tài khoản ${u.username} ${tag}`);
            } else if (action === 'enable') {
              db.run(`UPDATE users SET status = 'active', failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?`, t(), u.id);
              audit.log(req, 'user.enable', 'user', u.id, `Mở khóa tài khoản ${u.username} ${tag}`);
            } else if (action === 'reset_password') {
              if (u.id !== req.user.id && isAdminAccount(u.id) && !rbac.isAdmin(req.user)) throw new Error('chỉ quản trị hệ thống mới đặt lại mật khẩu tài khoản quản trị');
              const pw = tempPassword();
              db.run('UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
                auth.hashPassword(pw), t(), u.id);
              huyLienKet(db, u.id);
              db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
              audit.log(req, 'user.reset_password', 'user', u.id, `Đặt lại mật khẩu ${u.username} ${tag}`);
              result.passwords.push({ id: u.id, username: u.username, full_name: u.full_name, password: pw });
            } else if (action === 'password_link') {
              // Chỉ cho tài khoản chưa ai dùng: mật khẩu tạm / mặc định đang có bị bỏ, chỉ liên kết mới đặt được.
              if (isAdminAccount(u.id) && !rbac.isAdmin(req.user)) throw new Error('chỉ quản trị hệ thống mới cấp liên kết cho tài khoản quản trị');
              if (u.account_type === 'service') throw new Error('tài khoản dịch vụ không đăng nhập bằng mật khẩu');
              if (u.status !== 'active') throw new Error('tài khoản đang bị khóa');
              if (u.last_login_at || u.password_changed_at) throw new Error('đã đăng nhập hoặc đã tự đặt mật khẩu; dùng "Đặt lại mật khẩu"');
              db.run('UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
                CHUA_DAT, t(), u.id);
              db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
              db.run('DELETE FROM login_challenges WHERE user_id = ?', u.id);
              audit.log(req, 'user.password_link', 'user', u.id, `Cấp liên kết đặt mật khẩu cho ${u.username} ${tag}`);
              result.links.push({ id: u.id, username: u.username, full_name: u.full_name, token: capLienKet(db, u.id) });
            } else if (action === 'set_department') {
              db.run('UPDATE users SET department_id = ?, updated_at = ? WHERE id = ?', dept.id, t(), u.id);
              audit.log(req, 'user.update', 'user', u.id, `Chuyển ${u.username} sang ${dept.name} ${tag}`, { department_id: { from: u.department_id, to: dept.id } });
            } else if (action === 'add_role') {
              const n = db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', u.id, role.id).changes;
              if (!n) throw new Error(`đã có vai trò ${role.name}`);
              audit.log(req, 'user.roles', 'user', u.id, `Gán vai trò ${role.name} cho ${u.username} ${tag}`, { add: role.code });
            } else if (action === 'remove_role') {
              if (u.id === req.user.id && role.code === 'admin') throw new Error('không thể tự gỡ vai trò Quản trị hệ thống của chính mình');
              const n = db.run('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', u.id, role.id).changes;
              if (!n) throw new Error(`không có vai trò ${role.name}`);
              audit.log(req, 'user.roles', 'user', u.id, `Gỡ vai trò ${role.name} của ${u.username} ${tag}`, { remove: role.code });
            }
          });
          result.done++;
        } catch (e) { result.skipped.push(`${u.full_name}: ${e.message}`); }
      }
      res.json(result);
    }));

    // ============ PHÒNG BAN ============
    const deptSchema = {
      name: { type: 'string', label: 'Tên phòng ban', required: true, max: 200 }, code: { type: 'string', max: 30 },
      parent_id: { type: 'int' }, kind: { type: 'enum', values: ['board', 'department', 'team'] },
      head_user_id: { type: 'int' }, deputy_user_id: { type: 'int' }, leader_user_id: { type: 'int' },
      description: { type: 'string', max: 2000 }, phone: { type: 'string', max: 30 }, sort_order: { type: 'int' },
    };
    r.post('/departments', need(P.depts), ah(async (req, res) => {
      const data = validate(req.body, deptSchema);
      const id = db.insert('departments', { ...data, created_at: t(), updated_at: t() });
      audit.log(req, 'department.create', 'department', id, `Tạo ${data.name}`);
      res.json({ id });
    }));
    r.put('/departments/:id', need(P.depts), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const data = validate(req.body, deptSchema, { partial: true });
      if (data.parent_id) {
        const desc = rbac.withDescendants([id]);
        if (desc.has(data.parent_id)) throw badRequest('Phòng ban cha không hợp lệ (tạo vòng lặp)');
      }
      db.update('departments', id, { ...data, updated_at: t() });
      audit.log(req, 'department.update', 'department', id, `Cập nhật phòng ban #${id}`, data);
      res.json({ ok: true });
    }));
    r.delete('/departments/:id', need(P.depts), ah(async (req, res) => {
      const id = toInt(req.params.id);
      if (db.value('SELECT COUNT(*) FROM users WHERE department_id = ? AND deleted_at IS NULL AND status = \'active\'', id)) throw badRequest('Phòng ban còn nhân sự, hãy chuyển nhân sự trước khi xóa');
      if (db.value('SELECT COUNT(*) FROM departments WHERE parent_id = ? AND deleted_at IS NULL', id)) throw badRequest('Phòng ban còn đơn vị trực thuộc');
      db.run('UPDATE departments SET deleted_at = ? WHERE id = ?', t(), id);
      audit.log(req, 'department.delete', 'department', id, `Xóa phòng ban #${id}`);
      res.json({ ok: true });
    }));

    // ============ CHỨC DANH ============
    const posSchema = {
      name: { type: 'string', label: 'Tên chức danh', required: true, max: 120 }, code: { type: 'string', max: 30 },
      level: { type: 'int', min: 1, max: 9 }, job_group: { type: 'enum', values: ['leader', 'professional', 'support'] },
      description: { type: 'string', max: 2000 }, sort_order: { type: 'int' },
    };
    r.post('/positions', need(P.depts), ah(async (req, res) => {
      const data = validate(req.body, posSchema);
      const id = db.insert('positions', { ...data, created_at: t() });
      audit.log(req, 'position.create', 'position', id, `Tạo chức danh ${data.name}`);
      res.json({ id });
    }));
    r.put('/positions/:id', need(P.depts), ah(async (req, res) => {
      const id = toInt(req.params.id);
      db.update('positions', id, validate(req.body, posSchema, { partial: true }));
      audit.log(req, 'position.update', 'position', id, `Cập nhật chức danh #${id}`);
      res.json({ ok: true });
    }));
    r.delete('/positions/:id', need(P.depts), ah(async (req, res) => {
      const id = toInt(req.params.id);
      if (db.value('SELECT COUNT(*) FROM users WHERE position_id = ? AND deleted_at IS NULL', id)) throw badRequest('Chức danh đang được sử dụng');
      db.run('UPDATE positions SET deleted_at = ? WHERE id = ?', t(), id);
      audit.log(req, 'position.delete', 'position', id, `Xóa chức danh #${id}`);
      res.json({ ok: true });
    }));

    // ============ VAI TRÒ & QUYỀN ============
    r.get('/roles', need(P.usersView), (req, res) => {
      const roles = db.all(`SELECT r.*, (SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE ur.role_id = r.id AND u.deleted_at IS NULL) AS user_count
                            FROM roles r ORDER BY r.is_system DESC, r.id`);
      for (const role of roles) role.perms = db.all('SELECT perm_code FROM role_permissions WHERE role_id = ?', role.id).map((x) => x.perm_code);
      res.json(roles);
    });
    r.get('/permissions', need(P.usersView), (req, res) => {
      const mods = Object.fromEntries(ctx.modules.map((m) => [m.id, m.name]));
      const rows = db.all('SELECT * FROM permissions ORDER BY module, sort_order');
      rows.forEach((p) => { p.module_name = mods[p.module] || p.module; });
      res.json(rows);
    });
    r.post('/roles', need(P.roles), ah(async (req, res) => {
      const data = validate(req.body, {
        code: { type: 'string', required: true, max: 40, pattern: /^[a-z0-9_]+$/, label: 'Mã vai trò' },
        name: { type: 'string', required: true, max: 120, label: 'Tên vai trò' }, description: { type: 'string', max: 500 },
      });
      const id = db.insert('roles', { ...data, is_system: 0, created_at: t() });
      audit.log(req, 'role.create', 'role', id, `Tạo vai trò ${data.name}`);
      res.json({ id });
    }));
    r.put('/roles/:id', need(P.roles), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const role = db.get('SELECT * FROM roles WHERE id = ?', id);
      if (!role) throw notFound();
      const data = validate(req.body, { name: { type: 'string', max: 120 }, description: { type: 'string', max: 500 } }, { partial: true });
      db.tx(() => {
        db.update('roles', id, data);
        if (Array.isArray(req.body.perms) && role.code !== 'admin') {
          const valid = new Set(db.all('SELECT code FROM permissions').map((p) => p.code));
          db.run('DELETE FROM role_permissions WHERE role_id = ?', id);
          for (const c of req.body.perms) if (valid.has(c)) db.run('INSERT INTO role_permissions (role_id, perm_code) VALUES (?, ?)', id, c);
        }
      });
      audit.log(req, 'role.update', 'role', id, `Cập nhật vai trò ${role.name}`, { perms: req.body.perms });
      res.json({ ok: true });
    }));
    r.delete('/roles/:id', need(P.roles), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const role = db.get('SELECT * FROM roles WHERE id = ?', id);
      if (!role) throw notFound();
      if (role.is_system) throw badRequest('Không thể xóa vai trò hệ thống');
      db.run('DELETE FROM roles WHERE id = ?', id);
      audit.log(req, 'role.delete', 'role', id, `Xóa vai trò ${role.name}`);
      res.json({ ok: true });
    }));

    // ============ CẤU HÌNH & NGÀY LỄ ============
    const SETTING_KEYS = ['org.name', 'org.office_name', 'org.short_name', 'org.parent', 'org.app_name', 'org.address', 'org.phone', 'org.email', 'org.tax_code',
      'org.director_user_id', 'work.morning_start', 'work.morning_end', 'work.afternoon_start', 'work.afternoon_end', 'work.saturday',
      'backup.auto', 'backup.time', 'backup.keep', 'security.require_2fa_roles', 'security.login_history_days',
      'profile.lock_phone', 'profile.lock_birth_date', 'api.rate_per_minute', 'api.log_days'];
    r.get('/settings', need(P.usersView), (req, res) => {
      const out = {};
      for (const k of SETTING_KEYS) out[k] = settings.get(k, null);
      res.json(out);
    });
    r.put('/settings', need(P.settings), ah(async (req, res) => {
      const changed = {};
      if (req.body['security.require_2fa_roles'] !== undefined) {
        const v = req.body['security.require_2fa_roles'];
        if (v !== null && !Array.isArray(v)) throw badRequest('Danh sách vai trò bắt buộc xác thực hai lớp không hợp lệ');
        const valid = new Set(db.all('SELECT code FROM roles').map((x) => x.code));
        req.body['security.require_2fa_roles'] = [...new Set((v || []).map(String).filter((c) => valid.has(c)))];
      }
      if (req.body['security.login_history_days'] !== undefined && req.body['security.login_history_days'] !== null) {
        const n = Number(req.body['security.login_history_days']);
        if (!Number.isInteger(n) || n < 30 || n > 3650) throw badRequest('Số ngày lưu lịch sử đăng nhập phải từ 30 đến 3650');
        req.body['security.login_history_days'] = n;
      }
      for (const k of ['api.rate_per_minute', 'api.log_days']) {
        if (req.body[k] === undefined || req.body[k] === null) continue;
        const n = Number(req.body[k]);
        const [lo, hi] = k === 'api.rate_per_minute' ? [10, 5000] : [7, 3650];
        if (!Number.isInteger(n) || n < lo || n > hi) throw badRequest(`Giá trị ${k === 'api.rate_per_minute' ? 'giới hạn lượt gọi API mỗi phút' : 'số ngày lưu nhật ký API'} phải từ ${lo} đến ${hi}`);
        req.body[k] = n;
      }
      for (const k of ['profile.lock_phone', 'profile.lock_birth_date']) if (req.body[k] !== undefined) req.body[k] = !!req.body[k];
      for (const k of SETTING_KEYS) {
        if (req.body[k] === undefined) continue;
        settings.set(k, req.body[k], req.user.id);
        changed[k] = req.body[k];
      }
      audit.log(req, 'settings.update', 'settings', null, 'Cập nhật cấu hình hệ thống', changed);
      res.json({ ok: true });
    }));
    r.get('/holidays', (req, res) => {
      const y = toInt(req.query.year);
      res.json(y ? db.all('SELECT * FROM holidays WHERE date LIKE ? ORDER BY date', `${y}-%`) : db.all('SELECT * FROM holidays ORDER BY date'));
    });
    r.post('/holidays', need(P.settings), ah(async (req, res) => {
      const data = validate(req.body, {
        date: { type: 'date', required: true, label: 'Ngày' }, name: { type: 'string', required: true, max: 200, label: 'Tên ngày lễ' },
        part: { type: 'enum', values: ['full', 'morning', 'afternoon'], default: 'full', label: 'Buổi nghỉ' },
        kind: { type: 'enum', values: ['holiday', 'makeup'], default: 'holiday', label: 'Loại ngày' },
      });
      if (data.kind === 'makeup') data.part = 'full';
      if (!validDate(data.date)) throw badRequest('Ngày không hợp lệ');
      if (db.get('SELECT 1 FROM holidays WHERE date = ?', data.date)) throw badRequest('Ngày này đã được khai báo, hãy sửa dòng hiện có');
      const id = db.insert('holidays', data);
      audit.log(req, 'holiday.create', 'holiday', id, `${data.date} – ${data.name}${data.kind === 'makeup' ? ' (làm bù)' : data.part !== 'full' ? ` (nghỉ buổi ${data.part === 'morning' ? 'sáng' : 'chiều'})` : ''}`);
      res.json({ id });
    }));
    r.put('/holidays/:id', need(P.settings), ah(async (req, res) => {
      const id = toInt(req.params.id);
      const old = db.get('SELECT * FROM holidays WHERE id = ?', id);
      if (!old) throw notFound();
      const data = validate(req.body, {
        date: { type: 'date', label: 'Ngày' }, name: { type: 'string', max: 200, label: 'Tên ngày lễ' },
        part: { type: 'enum', values: ['full', 'morning', 'afternoon'] }, kind: { type: 'enum', values: ['holiday', 'makeup'] },
      }, { partial: true });
      if ((data.kind || old.kind) === 'makeup') data.part = 'full';
      if (data.date && !validDate(data.date)) throw badRequest('Ngày không hợp lệ');
      db.update('holidays', id, data);
      audit.log(req, 'holiday.update', 'holiday', id, `Sửa ngày ${old.date} – ${old.name}`, data);
      res.json({ ok: true });
    }));
    r.delete('/holidays/:id', need(P.settings), ah(async (req, res) => {
      db.run('DELETE FROM holidays WHERE id = ?', toInt(req.params.id));
      audit.log(req, 'holiday.delete', 'holiday', toInt(req.params.id), 'Xóa ngày lễ');
      res.json({ ok: true });
    }));

    // ============ ĐỢT 3: khách, dịch vụ, API, webhook, bàn giao, báo cáo sử dụng, khai báo ngày lễ nhiều năm ============
    platformRoutes(r, ctx, { P, need });

    // ============ BIỂU TRƯNG ĐƠN VỊ ============
    const logoUrlNow = () => {
      const rel = settings.get('org.logo_path', null);
      return rel ? `/api/meta/logo?v=${encodeURIComponent(settings.get('org.logo_updated_at', '1') || '1')}` : null;
    };
    r.post('/logo', need(P.settings), ctx.files.imageUpload(1024 * 1024, 'Biểu trưng'), ah(async (req, res) => {
      const saved = ctx.files.storeImage(req.file, 'branding', 'logo');
      const old = settings.get('org.logo_path', null);
      settings.set('org.logo_path', saved.rel, req.user.id);
      settings.set('org.logo_updated_at', t(), req.user.id);
      if (old && old !== saved.rel) ctx.files.removeStored(old);
      audit.log(req, 'settings.logo', 'settings', null, 'Thay biểu trưng đơn vị', { size: saved.size, mime: saved.mime });
      res.json({ logoUrl: logoUrlNow() });
    }));
    r.delete('/logo', need(P.settings), ah(async (req, res) => {
      const old = settings.get('org.logo_path', null);
      settings.set('org.logo_path', null, req.user.id);
      settings.set('org.logo_updated_at', t(), req.user.id);
      if (old) ctx.files.removeStored(old);
      audit.log(req, 'settings.logo_reset', 'settings', null, 'Dùng lại biểu trưng mặc định');
      res.json({ logoUrl: null });
    }));

    // ============ THƯ ĐIỆN TỬ (SMTP) ============
    // Mật khẩu SMTP không bao giờ trả về giao diện (chỉ pass_set) và không ghi vào nhật ký.
    const mail = ctx.mail;
    const mailOut = () => ({ ...mail.getConfig(), configured: mail.isConfigured(), stats: mail.stats() });
    r.get('/mail', need(P.settings), (req, res) => res.json(mailOut()));
    r.put('/mail', need(P.settings), ah(async (req, res) => {
      const data = validate(req.body, {
        host: { type: 'string', max: 200, label: 'Máy chủ SMTP' }, port: { type: 'int', min: 1, max: 65535, label: 'Cổng' },
        secure: { type: 'enum', values: ['tls', 'starttls', 'none'], label: 'Bảo mật' },
        user: { type: 'string', max: 200 }, pass: { type: 'string', max: 500, trim: false }, clear_pass: { type: 'bool' },
        from_addr: { type: 'string', max: 200 }, from_name: { type: 'string', max: 120 }, app_url: { type: 'string', max: 300 },
      }, { partial: true });
      const cur = mail.getConfig();
      if (data.host && !/^[A-Za-z0-9.:-]+$/.test(data.host)) throw badRequest('Tên máy chủ SMTP không hợp lệ');
      if (data.from_addr && !mail.EMAIL_RE.test(data.from_addr)) throw badRequest('Địa chỉ người gửi không đúng định dạng email');
      const host = data.host !== undefined ? data.host : cur.host;
      const from = data.from_addr !== undefined ? data.from_addr : cur.from_addr;
      const user = data.user !== undefined ? data.user : cur.user;
      if (host && !from && !mail.EMAIL_RE.test(user || '')) throw badRequest('Cần nhập địa chỉ người gửi (hoặc tài khoản SMTP phải là một địa chỉ email)');
      if (data.app_url) {
        if (!/^https?:\/\/[^\s/?#]+/i.test(data.app_url)) throw badRequest('Địa chỉ truy cập hệ thống phải bắt đầu bằng http:// hoặc https://');
        data.app_url = data.app_url.replace(/\/+$/, '');
      } else if (host && !cur.app_url && data.app_url === undefined) {
        data.app_url = `${req.protocol}://${req.get('host')}`;
      }
      mail.saveConfig(data, req.user.id);
      const logged = { ...data };
      delete logged.pass;
      if (data.pass) logged.pass_changed = true;
      audit.log(req, 'settings.mail', 'settings', null, 'Cập nhật cấu hình thư điện tử (SMTP)', logged);
      res.json(mailOut());
    }));
    r.post('/mail/test', need(P.settings), ah(async (req, res) => {
      const to = String((req.body || {}).to || req.user.email || '').trim();
      if (!mail.EMAIL_RE.test(to)) throw badRequest('Địa chỉ nhận thư thử không hợp lệ');
      if (!auth.limiter.hit(`mail-test:user:${req.user.id}`, 10, 15 * 60000)) throw new HttpError(429, 'Gửi thử quá nhiều lần, vui lòng đợi ít phút');
      const org = settings.get('org.short_name', 'Ban QLDA Bình Quới');
      const body = mail.layout({
        title: 'Thư thử cấu hình email',
        lines: ['Máy chủ thư (SMTP) đã được cấu hình đúng. Hệ thống có thể gửi thông báo và thư đặt lại mật khẩu.', `Người gửi thử: ${req.user.full_name}.`],
      });
      try {
        await mail.sendNow({ to, subject: `[${org}] Thư thử cấu hình email`, text: body.text, html: body.html });
      } catch (e) {
        audit.log(req, 'settings.mail_test', 'settings', null, `Gửi thư thử tới ${to} thất bại`);
        throw badRequest(`Gửi thử thất bại: ${String((e && e.message) || e).slice(0, 300)}`);
      }
      audit.log(req, 'settings.mail_test', 'settings', null, `Gửi thư thử tới ${to}`);
      res.json({ ok: true, transport: mail.getConfig().transport });
    }));
    r.post('/mail/retry', need(P.settings), ah(async (req, res) => {
      const n = mail.retryFailed();
      audit.log(req, 'settings.mail_retry', 'settings', null, `Gửi lại ${n} thư lỗi`);
      res.json({ ok: true, retried: n });
    }));

    // ============ LỊCH SỬ ĐĂNG NHẬP ============
    const canLogins = (req, res, next) => (rbac.can(req.user, P.audit) || rbac.can(req.user, P.usersManage) ? next() : next(forbidden()));
    r.get('/login-history', canLogins, (req, res) => {
      const where = ['1=1']; const params = [];
      if (req.query.user_id) { where.push('h.user_id = ?'); params.push(toInt(req.query.user_id)); }
      if (req.query.success === '1' || req.query.success === '0') { where.push('h.success = ?'); params.push(Number(req.query.success)); }
      if (req.query.from) { where.push('h.created_at >= ?'); params.push(`${String(req.query.from).slice(0, 10)} 00:00:00`); }
      if (req.query.to) { where.push('h.created_at <= ?'); params.push(`${String(req.query.to).slice(0, 10)} 23:59:59`); }
      if (req.query.ip) { where.push('h.ip LIKE ?'); params.push(`%${String(req.query.ip).slice(0, 60)}%`); }
      if (req.query.q) { where.push('(h.username LIKE ? OR u.full_name LIKE ?)'); const q = `%${String(req.query.q).slice(0, 60)}%`; params.push(q, q); }
      const base = `FROM login_history h LEFT JOIN users u ON u.id = h.user_id WHERE ${where.join(' AND ')}`;
      const csv = req.query.format === 'csv';
      const { limit, offset } = csv ? { limit: 50000, offset: 0 } : paging(req.query, 50, 200);
      const rows = db.all(`SELECT h.id, h.user_id, h.username, h.success, h.method, h.reason, h.ip, h.browser, h.created_at, u.full_name
                           ${base} ORDER BY h.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
      if (csv) {
        audit.log(req, 'login_history.export', 'login_history', null, `Xuất ${rows.length} dòng lịch sử đăng nhập`);
        return sendCsv(res, 'lich-su-dang-nhap.csv', [
          { label: 'Thời gian', key: 'created_at' }, { label: 'Tên đăng nhập', key: 'username' }, { label: 'Họ và tên', key: 'full_name' },
          { label: 'Kết quả', value: (x) => (x.success ? 'Thành công' : 'Thất bại') }, { label: 'Phương thức', key: 'method' },
          { label: 'Lý do', key: 'reason' }, { label: 'IP', key: 'ip' }, { label: 'Trình duyệt', key: 'browser' },
        ], rows);
      }
      res.json({ total: db.value(`SELECT COUNT(*) ${base}`, ...params), items: rows });
    });

    // ============ NHẬT KÝ HOẠT ĐỘNG ============
    r.get('/audit', need(P.audit), (req, res) => {
      const where = ['1=1']; const params = [];
      if (req.query.user_id) { where.push('a.user_id = ?'); params.push(toInt(req.query.user_id)); }
      if (req.query.entity) { where.push('a.entity = ?'); params.push(String(req.query.entity)); }
      if (req.query.action) { where.push('a.action LIKE ?'); params.push(`${req.query.action}%`); }
      if (req.query.from) { where.push('a.created_at >= ?'); params.push(`${req.query.from} 00:00:00`); }
      if (req.query.to) { where.push('a.created_at <= ?'); params.push(`${req.query.to} 23:59:59`); }
      if (req.query.q) { where.push('(a.summary LIKE ? OR a.action LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
      const total = db.value(`SELECT COUNT(*) FROM audit_logs a WHERE ${where.join(' AND ')}`, ...params);
      const csv = req.query.format === 'csv';
      const { limit, offset } = csv ? { limit: 50000, offset: 0 } : paging(req.query, 50, 200);
      const rows = db.all(`SELECT a.id, a.user_id, a.action, a.entity, a.entity_id, a.summary, a.ip, a.created_at, u.full_name AS user_name
                           FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE ${where.join(' AND ')}
                           ORDER BY a.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
      if (csv) {
        return sendCsv(res, 'nhat-ky-hoat-dong.csv', [
          { label: 'Thời gian', key: 'created_at' }, { label: 'Người thực hiện', key: 'user_name' }, { label: 'Hành động', key: 'action' },
          { label: 'Đối tượng', key: 'entity' }, { label: 'Mã', key: 'entity_id' }, { label: 'Nội dung', key: 'summary' }, { label: 'IP', key: 'ip' },
        ], rows);
      }
      res.json({ total, items: rows });
    });
    r.get('/audit/:id', need(P.audit), (req, res) => {
      const row = db.get('SELECT * FROM audit_logs WHERE id = ?', toInt(req.params.id));
      if (!row) throw notFound();
      res.json(row);
    });

    // ============ PHIÊN ĐĂNG NHẬP ============
    r.get('/sessions', need(P.usersManage), (req, res) => {
      res.json(db.all(`SELECT s.id, s.user_id, s.created_at, s.last_seen_at, s.expires_at, s.ip, s.user_agent, u.full_name, u.username
                       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? ORDER BY s.last_seen_at DESC`, t())
        .map((s) => ({ ...s, id: s.id.slice(0, 16), current: s.id === req.sessionId })));
    });
    r.delete('/sessions/:prefix', need(P.usersManage), ah(async (req, res) => {
      const prefix = String(req.params.prefix);
      if (!/^[a-f0-9]{16}$/.test(prefix)) throw badRequest();
      db.run('DELETE FROM sessions WHERE substr(id, 1, 16) = ?', prefix);
      audit.log(req, 'session.revoke', 'session', null, 'Thu hồi phiên đăng nhập');
      res.json({ ok: true });
    }));

    // ============ SAO LƯU / PHỤC HỒI ============
    r.get('/backups', need(P.backup), (req, res) => res.json({ items: backup.list(), jobs: ctx.scheduler.list() }));
    r.post('/backups', need(P.backup), ah(async (req, res) => {
      const b = backup.create('manual', String((req.body && req.body.note) || '').slice(0, 200));
      audit.log(req, 'backup.create', 'backup', null, `Tạo bản sao lưu ${b.name}`);
      res.json(b);
    }));
    r.get('/backups/:name/download', need(P.backup), (req, res) => {
      const f = backup.dbFilePath(req.params.name);
      audit.log(req, 'backup.download', 'backup', null, `Tải bản sao lưu ${req.params.name}`);
      res.download(f, `${req.params.name}.db`);
    });
    r.delete('/backups/:name', need(P.backup), ah(async (req, res) => {
      backup.remove(req.params.name);
      audit.log(req, 'backup.delete', 'backup', null, `Xóa bản sao lưu ${req.params.name}`);
      res.json({ ok: true });
    }));
    r.post('/backups/:name/restore', need(P.backup), ah(async (req, res) => {
      if (!rbac.isAdmin(req.user)) throw forbidden('Chỉ quản trị hệ thống được phục hồi dữ liệu');
      if ((req.body || {}).confirm !== 'PHUC HOI') throw badRequest('Cần gõ xác nhận "PHUC HOI"');
      const result = backup.restore(req.params.name);
      audit.log(req, 'backup.restore', 'backup', null, `Phục hồi dữ liệu từ ${req.params.name}`, result);
      notify.broadcast('reload', { reason: 'restore' });
      res.json(result);
    }));
  },

  summary(ctx, user) {
    if (!ctx.rbac.can(user, P.usersView)) return null;
    const { db } = ctx;
    return {
      cards: [
        { label: 'Nhân sự đang hoạt động', value: db.value(`SELECT COUNT(*) FROM users WHERE status = 'active' AND deleted_at IS NULL AND username <> 'admin'`), link: '/directory', tone: 'blue', kind: 'info' },
      ],
    };
  },
};
