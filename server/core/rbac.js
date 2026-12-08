'use strict';
/**
 * Phân quyền theo vai trò (RBAC) + phạm vi dữ liệu theo phòng ban.
 *  - Quyền là mã chuỗi, ví dụ 'tasks.view_all'. Vai trò 'admin' có quyền '*'.
 *  - Phạm vi: người quản lý (trưởng phòng / lãnh đạo phụ trách) thấy dữ liệu của phòng mình và phòng con.
 *  - Nhóm người dùng (tổ công tác, ban chỉ đạo…): vai trò gán cho nhóm được thành viên thừa hưởng (không gồm vai trò admin).
 *  - Tài khoản khách (account_type = 'guest'): chỉ giữ quyền thuộc các module được phép (allowed_modules), không bao giờ có '*'
 *    và không bao giờ được dùng module trong GUEST_BLOCKED_MODULES (dữ liệu nhân sự, lương, đánh giá, quản trị…).
 */

/** Module tài khoản khách KHÔNG bao giờ được dùng (dữ liệu nhạy cảm, quản trị, số liệu điều hành nội bộ). */
const GUEST_BLOCKED_MODULES = ['admin', 'hrm', 'payroll', 'kpi', 'dashboard', 'attendance', 'onboarding', 'delegation', 'recruit', 'training', 'automation'];
const pad2 = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
function parseList(raw) {
  if (Array.isArray(raw)) return raw.map(String);
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

function createRbac({ db }) {
  function deptTree() {
    return db.all('SELECT id, parent_id, head_user_id, deputy_user_id, leader_user_id FROM departments WHERE deleted_at IS NULL');
  }
  /** Tập id phòng gồm phòng gốc và mọi phòng con. */
  function withDescendants(rootIds, tree = deptTree()) {
    const out = new Set(rootIds);
    let added = true;
    while (added) {
      added = false;
      for (const d of tree) {
        if (d.parent_id && out.has(d.parent_id) && !out.has(d.id)) { out.add(d.id); added = true; }
      }
    }
    return out;
  }

  function loadUser(id) {
    const u = db.get(`SELECT u.*, d.name AS department_name, p.name AS position_name
                      FROM users u
                      LEFT JOIN departments d ON d.id = u.department_id
                      LEFT JOIN positions p ON p.id = u.position_id
                      WHERE u.id = ? AND u.deleted_at IS NULL`, id);
    if (!u) return null;
    delete u.password_hash;
    // Không mang khóa bí mật 2FA theo req.user (chỉ giữ cờ đã bật)
    u.totp_enabled = !!u.totp_secret;
    delete u.totp_secret; delete u.totp_pending_secret; delete u.totp_pending_at; delete u.totp_last_step;
    const roles = db.all(`SELECT r.id, r.code, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`, id);
    // Vai trò thừa hưởng từ nhóm người dùng (tổ công tác, ban chỉ đạo…) — không bao giờ gồm vai trò Quản trị hệ thống
    const inherited = [];
    try {
      for (const r of db.all(`SELECT DISTINCT r.id, r.code, r.name, g.name AS group_name FROM user_group_members m
                              JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL
                              JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id
                              WHERE m.user_id = ? AND r.code <> 'admin'`, id)) {
        if (!roles.some((x) => x.id === r.id)) { roles.push({ id: r.id, code: r.code, name: r.name }); inherited.push({ code: r.code, name: r.name, group: r.group_name }); }
      }
    } catch (_) { /* bảng nhóm chưa có (CSDL cũ trước migration) */ }
    const perms = new Set();
    if (roles.length) {
      const rows = db.all(`SELECT DISTINCT perm_code FROM role_permissions WHERE role_id IN (${roles.map(() => '?').join(',')})`,
        ...roles.map((r) => r.id));
      rows.forEach((r) => perms.add(r.perm_code));
    }
    u.roles = roles.map((r) => r.code);
    u.roleNames = roles.map((r) => r.name);
    u.inheritedRoles = inherited;
    u.account_type = u.account_type || 'staff';
    u.is_guest = u.account_type === 'guest';
    u.is_service = u.account_type === 'service';
    u.expired = !!(u.expires_at && String(u.expires_at).slice(0, 10) < todayStr());
    if (u.is_guest) {
      // Khách: chỉ giữ quyền của module được phép; bỏ '*' và mọi quyền của module bị chặn
      const allowed = parseList(u.allowed_modules).filter((m) => !GUEST_BLOCKED_MODULES.includes(m));
      u.allowedModules = allowed;
      const modOf = new Map(db.all('SELECT code, module FROM permissions').map((p) => [p.code, p.module]));
      for (const p of [...perms]) {
        const mod = modOf.get(p) || String(p).split('.')[0];
        if (p === '*' || !allowed.includes(mod)) perms.delete(p);
      }
    } else {
      u.allowedModules = null;
    }
    u.perms = perms;
    // Phòng do người này quản lý (trưởng/phó phòng, lãnh đạo phụ trách)
    const tree = deptTree();
    const roots = tree.filter((d) => d.head_user_id === id || d.deputy_user_id === id || d.leader_user_id === id).map((d) => d.id);
    if (u.is_manager && u.department_id) roots.push(u.department_id);
    u.managedDeptIds = [...withDescendants(roots, tree)];
    // Nhân sự do người này là "quản lý trực tiếp"
    u.directReportIds = db.all(`SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL`, id).map((r) => r.id);
    return u;
  }

  /**
   * Quản lý trực tiếp của một người (khai báo ở tài khoản); không có / đã nghỉ → trưởng phòng (deptHeadOf).
   */
  function directManagerOf(userId) {
    const u = db.get('SELECT manager_id FROM users WHERE id = ?', userId);
    if (u && u.manager_id && u.manager_id !== userId) {
      const m = db.get(`SELECT id FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, u.manager_id);
      if (m) return m.id;
    }
    return deptHeadOf(userId);
  }

  const can = (user, perm) => !!user && (user.perms.has('*') || user.perms.has(perm));
  const isAdmin = (user) => !!user && user.perms.has('*');

  /** Người dùng có quản lý người kia không (cùng phòng/phòng con mà mình phụ trách). */
  function manages(user, otherUserId) {
    if (!user) return false;
    if (isAdmin(user)) return true;
    const other = db.get('SELECT department_id, manager_id FROM users WHERE id = ?', otherUserId);
    return !!other && (user.managedDeptIds.includes(other.department_id) || other.manager_id === user.id);
  }

  /** Người đứng đầu phòng của một người dùng (trưởng phòng; nếu trống dùng phó phòng). */
  function deptHeadOf(userId) {
    const u = db.get('SELECT department_id FROM users WHERE id = ?', userId);
    if (!u || !u.department_id) return null;
    let dept = db.get('SELECT * FROM departments WHERE id = ?', u.department_id);
    while (dept) {
      const head = dept.head_user_id && dept.head_user_id !== userId ? dept.head_user_id
        : (dept.deputy_user_id && dept.deputy_user_id !== userId ? dept.deputy_user_id : null);
      if (head) return head;
      dept = dept.parent_id ? db.get('SELECT * FROM departments WHERE id = ?', dept.parent_id) : null;
    }
    return null;
  }
  /** Lãnh đạo Ban phụ trách phòng của người dùng. */
  function deptLeaderOf(userId) {
    const u = db.get('SELECT department_id FROM users WHERE id = ?', userId);
    if (!u || !u.department_id) return null;
    let dept = db.get('SELECT * FROM departments WHERE id = ?', u.department_id);
    while (dept) {
      if (dept.leader_user_id && dept.leader_user_id !== userId) return dept.leader_user_id;
      dept = dept.parent_id ? db.get('SELECT * FROM departments WHERE id = ?', dept.parent_id) : null;
    }
    return directorId();
  }
  /** Giám đốc (cấu hình trong settings 'org.director_user_id', mặc định người có vai trò director đầu tiên). */
  function directorId() {
    const s = db.get(`SELECT value FROM settings WHERE key = 'org.director_user_id'`);
    if (s && s.value && JSON.parse(s.value)) return JSON.parse(s.value);
    const r = db.get(`SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                      JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1`);
    return r ? r.user_id : null;
  }
  /** Danh sách id người dùng đang hoạt động có vai trò cho trước. */
  function usersWithRole(code) {
    const ids = db.all(`SELECT DISTINCT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                   JOIN users u ON u.id = ur.user_id WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL
                     AND COALESCE(u.account_type, 'staff') <> 'guest'`, code)
      .map((r) => r.user_id);
    return [...new Set([...ids, ...groupUsersWith('r.code = ?', [code])])];
  }
  /** Thành viên (đang hoạt động) của các nhóm có vai trò thỏa điều kiện — vai trò thừa hưởng qua nhóm. */
  function groupUsersWith(cond, params) {
    try {
      return db.all(`SELECT DISTINCT m.user_id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL
                     JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id
                     JOIN users u ON u.id = m.user_id
                     WHERE ${cond} AND r.code <> 'admin' AND u.status = 'active' AND u.deleted_at IS NULL AND u.account_type <> 'guest'`, ...params)
        .map((r) => r.user_id);
    } catch (_) { return []; }
  }
  /**
   * Danh sách id người dùng có một quyền (qua vai trò).
   * { exact: true } → chỉ người được cấp đúng quyền đó (không tính quản trị hệ thống có '*'),
   * dùng khi gửi thông báo nghiệp vụ để không làm phiền bộ phận CNTT.
   */
  function usersWithPerm(perm, { exact = false } = {}) {
    const ids = db.all(`SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
                   JOIN users u ON u.id = ur.user_id
                   WHERE (rp.perm_code = ? ${exact ? '' : "OR rp.perm_code = '*'"}) AND u.status = 'active' AND u.deleted_at IS NULL
                     AND COALESCE(u.account_type, 'staff') <> 'guest'`, perm)
      .map((r) => r.user_id);
    const viaGroups = groupUsersWith(`EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.perm_code = ?)`, [perm]);
    return [...new Set([...ids, ...viaGroups])];
  }

  /**
   * Phạm vi người mà tài khoản khách được thấy (danh bạ, chọn người, tìm kiếm): chính mình, quản lý trực tiếp,
   * thành viên cùng nhóm, đồng nghiệp cùng phòng (nếu khách được gắn phòng), người tạo tài khoản không tính.
   */
  function guestScopeIds(user) {
    const ids = new Set([user.id]);
    if (user.manager_id) ids.add(user.manager_id);
    try {
      for (const r of db.all(`SELECT DISTINCT m2.user_id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL
                              JOIN user_group_members m2 ON m2.group_id = m.group_id WHERE m.user_id = ?`, user.id)) ids.add(r.user_id);
    } catch (_) { /* bỏ qua */ }
    if (user.department_id) {
      for (const r of db.all(`SELECT id FROM users WHERE department_id = ? AND deleted_at IS NULL`, user.department_id)) ids.add(r.id);
    }
    return ids;
  }

  return {
    loadUser, can, isAdmin, manages, deptHeadOf, deptLeaderOf, directManagerOf, directorId, usersWithRole, usersWithPerm, withDescendants, deptTree,
    guestScopeIds, GUEST_BLOCKED_MODULES,
  };
}

module.exports = { createRbac, GUEST_BLOCKED_MODULES };
