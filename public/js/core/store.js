// Bộ nhớ dùng chung phía trình duyệt: người dùng hiện tại, danh bạ, phòng ban, chức danh.
import { api } from './api.js';

export const store = {
  me: null,
  nav: [],
  meta: {},
  users: [],
  depts: [],
  positions: [],
  _userMap: new Map(),
  user(id) { return this._userMap.get(Number(id)) || null; },
  dept(id) { return this.depts.find((d) => d.id === Number(id)) || null; },
  /** Kiểm tra quyền của người dùng hiện tại. */
  can(perm) { return !!this.me && (this.me.perms.includes('*') || this.me.perms.includes(perm)); },
  hasRole(code) { return !!this.me && this.me.roles.includes(code); },
  hasModule(id) { return this.nav.some((n) => n.module === id); },
  /** Tài khoản khách (tư vấn, nhà thầu): giao diện ẩn danh bạ, sơ đồ tổ chức, chức năng ngoài phạm vi. */
  isGuest() { return !!this.me && !!this.me.is_guest; },
  /** Nhóm người dùng (tổ công tác, ban chỉ đạo…) — nạp một lần, gọi lại với force = true sau khi sửa nhóm. */
  groups: null,
  async loadGroups(force = false) {
    if (!this.groups || force) this.groups = await api.get('/groups');
    return this.groups;
  },
  async loadDirectory() {
    this.groups = null;
    const [users, depts, positions] = await Promise.all([
      api.get('/directory/users', { all: '1' }), api.get('/directory/departments'), api.get('/directory/positions'),
    ]);
    this.users = users; this.depts = depts; this.positions = positions;
    this._userMap = new Map(users.map((u) => [u.id, u]));
  },
};
