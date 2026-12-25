'use strict';
/**
 * Module TÀI LIỆU (tương đương Base Drive):
 *  không gian Tài liệu của tôi / Tài liệu phòng / Tài liệu chung cơ quan / Được chia sẻ với tôi / Thùng rác;
 *  thư mục cây, tải lên nhiều tệp, đổi tên, mô tả, di chuyển, chia sẻ cho người dùng hoặc phòng ban (Xem / Chỉnh sửa,
 *  kế thừa theo thư mục cha), phiên bản tệp, thùng rác (khôi phục, xóa vĩnh viễn, tự xóa sau 30 ngày), thống kê dung lượng.
 *  Đợt 3 (extra.js): hạn mức dung lượng theo người/phòng, "Tài liệu soạn thảo" (trình soạn trực tuyến, làm sạch HTML,
 *  tự lưu, phiên bản, khóa mềm, xuất .docx), sửa trực tiếp .txt/.md/.csv, sao chép thư mục, Yêu thích, Mới xem gần đây.
 *
 * Lưu trữ: dùng bảng `files` của lõi. Tệp tải lên qua POST /api/files (chưa gắn), sau đó API của module tạo bản ghi
 * drive_files/drive_versions và gắn tệp vào thực thể 'drive_file'. Tải xuống qua /api/files/:id — lõi kiểm quyền
 * bằng entities.canView('drive_file', id) do module đăng ký.
 *
 * Mức quyền trên một mục: 0 không có, 1 xem, 2 xem + thêm mục con (thành viên phòng), 3 chỉnh sửa, 4 quản lý (chia sẻ).
 */
const fs = require('fs');
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, unaccent } = require('../../core/http');
const { makeExtra } = require('./extra');

const PERM = { orgManage: 'drive.org.manage', quota: 'drive.quota.manage' };
const L = { NONE: 0, VIEW: 1, ADD: 2, EDIT: 3, MANAGE: 4 };
const TRASH_DAYS = 30;
const SPACES = ['my', 'dept', 'org'];
const ORG_SEED = [
  ['Quy chế, quy định nội bộ', 'Quy chế làm việc, quy chế chi tiêu nội bộ, quy chế dân chủ, nội quy cơ quan và các quy định nội bộ khác'],
  ['Biểu mẫu', 'Mẫu văn bản, biểu mẫu hành chính dùng chung của Ban'],
  ['Văn bản pháp luật', 'Luật, nghị định, thông tư, văn bản hướng dẫn liên quan đến đầu tư xây dựng, bồi thường, tài chính…'],
];
const ph = (arr) => arr.map(() => '?').join(',');

module.exports = {
  id: 'drive',
  name: 'Tài liệu',
  icon: 'folder',
  order: 60,
  nav: [{ path: '/drive', label: 'Tài liệu', icon: 'folder', order: 60 }],
  permissions: [
    { code: PERM.orgManage, name: 'Quản lý Tài liệu chung cơ quan (thêm, sửa, xóa, chia sẻ)' },
    { code: PERM.quota, name: 'Quản lý hạn mức dung lượng Tài liệu (mặc định, từng người, từng phòng)' },
  ],
  roleDefaults: {
    director: [PERM.orgManage],
    hr: [PERM.orgManage],
    clerk: [PERM.orgManage],
    manager: [],
    staff: [],
  },

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS drive_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  space TEXT NOT NULL,                 -- my | dept | org
  owner_id INTEGER,                    -- chủ không gian "Tài liệu của tôi"
  department_id INTEGER,               -- phòng của không gian "Tài liệu phòng"
  parent_id INTEGER, name TEXT NOT NULL, description TEXT,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_drive_folders_parent ON drive_folders(parent_id);
CREATE INDEX IF NOT EXISTS idx_drive_folders_space ON drive_folders(space, owner_id, department_id);
CREATE TABLE IF NOT EXISTS drive_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  space TEXT NOT NULL, owner_id INTEGER, department_id INTEGER, folder_id INTEGER,
  name TEXT NOT NULL, description TEXT,
  current_file_id INTEGER,             -- files.id của phiên bản hiện hành
  version INTEGER NOT NULL DEFAULT 1, mime TEXT, size INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_drive_files_folder ON drive_files(folder_id);
CREATE INDEX IF NOT EXISTS idx_drive_files_space ON drive_files(space, owner_id, department_id);
CREATE TABLE IF NOT EXISTS drive_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, drive_file_id INTEGER NOT NULL, version INTEGER NOT NULL, file_id INTEGER NOT NULL,
  name TEXT, size INTEGER, mime TEXT, note TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_drive_versions_file ON drive_versions(drive_file_id);
CREATE TABLE IF NOT EXISTS drive_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_type TEXT NOT NULL, item_id INTEGER NOT NULL,          -- folder | file
  target_type TEXT NOT NULL, target_id INTEGER NOT NULL,      -- user | dept
  permission TEXT NOT NULL DEFAULT 'view',                    -- view | edit
  created_by INTEGER, created_at TEXT, updated_at TEXT,
  UNIQUE (item_type, item_id, target_type, target_id));
CREATE INDEX IF NOT EXISTS idx_drive_shares_target ON drive_shares(target_type, target_id);
`,
  }, {
    // Đợt 3: hạn mức dung lượng, tài liệu soạn thảo (nội dung, phiên bản, khóa mềm), yêu thích, mới xem gần đây
    id: '002_dot3',
    up(db) {
      const cols = new Set(db.all('PRAGMA table_info(drive_files)').map((c) => c.name));
      if (!cols.has('kind')) db.exec(`ALTER TABLE drive_files ADD COLUMN kind TEXT NOT NULL DEFAULT 'file'`);
      if (!cols.has('lock_user_id')) db.exec('ALTER TABLE drive_files ADD COLUMN lock_user_id INTEGER');
      if (!cols.has('lock_expires_at')) db.exec('ALTER TABLE drive_files ADD COLUMN lock_expires_at TEXT');
      db.exec(`
CREATE TABLE IF NOT EXISTS drive_docs (
  drive_file_id INTEGER PRIMARY KEY, html TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 0, saved_by INTEGER, saved_at TEXT);
CREATE TABLE IF NOT EXISTS drive_doc_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, drive_file_id INTEGER NOT NULL, version INTEGER NOT NULL, html TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0, note TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_drive_doc_versions ON drive_doc_versions(drive_file_id, version);
CREATE TABLE IF NOT EXISTS drive_quotas (
  scope TEXT NOT NULL, target_id INTEGER NOT NULL, quota_mb INTEGER, updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (scope, target_id));
CREATE TABLE IF NOT EXISTS drive_favorites (
  user_id INTEGER NOT NULL, item_type TEXT NOT NULL, item_id INTEGER NOT NULL, created_at TEXT,
  PRIMARY KEY (user_id, item_type, item_id));
CREATE TABLE IF NOT EXISTS drive_recent (
  user_id INTEGER NOT NULL, item_type TEXT NOT NULL, item_id INTEGER NOT NULL, viewed_at TEXT,
  PRIMARY KEY (user_id, item_type, item_id));
CREATE INDEX IF NOT EXISTS idx_drive_recent_user ON drive_recent(user_id, viewed_at);
`);
    },
  }],

  seed(ctx) {
    const { db } = ctx;
    const t = now();
    const adminId = db.value(`SELECT id FROM users WHERE username = 'admin'`) || null;
    for (const [name, description] of ORG_SEED) {
      db.insert('drive_folders', {
        space: 'org', owner_id: null, department_id: null, parent_id: null, name, description,
        created_by: adminId, created_at: t, updated_by: adminId, updated_at: t,
      });
    }
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.driveService = svc;
    svc.extra = makeExtra(ctx, svc, { PERM, L });
    ctx.entities.register('drive_file', {
      canView: (user, id) => svc.canViewFile(user, id),
      canComment: () => false,
      canAttach: () => false,        // chỉ gắn tệp qua API của module (để ghi phiên bản)
      canDeleteFile: () => false,
      title: (id) => (svc.getFile(id) || {}).name,
      link: (id) => { const f = svc.getFile(id); return f && f.folder_id ? `/drive?folder=${f.folder_id}&file=${id}` : `/drive?file=${id}`; },
    });
    // Tự xóa vĩnh viễn mục ở thùng rác quá 30 ngày
    ctx.scheduler.daily('drive.purge_trash', '02:40', () => svc.purgeExpired());
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  summary(ctx, user) {
    const svc = ctx.driveService;
    const { folders, files } = svc.sharedItems(user);
    const items = [...folders, ...files].sort((a, b) => String(b.shared_at).localeCompare(String(a.shared_at))).slice(0, 6);
    const fmt = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
    return {
      lists: [{
        title: 'Tài liệu mới được chia sẻ với tôi', link: '/drive?space=shared', icon: 'folder', emptyText: 'Chưa có tài liệu nào được chia sẻ',
        items: items.map((it) => ({
          title: it.name, link: it.type === 'folder' ? `/drive?folder=${it.id}` : `/drive?space=shared&file=${it.id}`,
          subtitle: `${it.type === 'folder' ? 'Thư mục' : 'Tệp'}, ${it.shared_by_name || ''} chia sẻ ${fmt(it.shared_at)}`,
          badge: it.share_permission === 'edit' ? 'Chỉnh sửa' : 'Xem', badgeColor: it.share_permission === 'edit' ? 'orange' : 'blue',
        })),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.driveService;
    const sm = svc.shareMap(user);
    return svc.search(user, q, 10, sm).map((it) => ({
      type: 'Tài liệu', title: it.name, subtitle: `${it.type === 'folder' ? 'Thư mục' : 'Tệp'}, ${it.location}`, link: svc.linkOf(user, it.type, it, sm),
    }));
  },
};

// =====================================================================================================
function makeService(ctx) {
  const { db, rbac } = ctx;
  const chainCache = new WeakMap();
  const getFolder = (id) => (id ? db.get('SELECT * FROM drive_folders WHERE id = ?', id) : null);
  const getFile = (id) => (id ? db.get('SELECT * FROM drive_files WHERE id = ?', id) : null);
  const getItem = (type, id) => (type === 'folder' ? getFolder(id) : type === 'file' ? getFile(id) : null);
  const nameOf = (uid) => (uid ? db.value('SELECT full_name FROM users WHERE id = ?', uid) || '' : '');
  const deptName = (id) => (id ? db.value('SELECT name FROM departments WHERE id = ?', id) || '' : '');

  /** Chuỗi thư mục từ thư mục cho trước lên gốc (gồm chính nó). */
  function folderChain(folderId) {
    const out = []; const seen = new Set();
    let id = folderId;
    while (id && !seen.has(id) && out.length < 64) {
      seen.add(id);
      const f = getFolder(id);
      if (!f) break;
      out.push(f); id = f.parent_id;
    }
    return out;
  }
  /** Phòng của người dùng và các phòng cấp trên. */
  function userDeptChain(user) {
    if (chainCache.has(user)) return chainCache.get(user);
    const out = []; const seen = new Set();
    let id = user.department_id;
    while (id && !seen.has(id)) {
      seen.add(id); out.push(id);
      const d = db.get('SELECT parent_id FROM departments WHERE id = ?', id);
      id = d ? d.parent_id : null;
    }
    chainCache.set(user, out);
    return out;
  }
  function accessibleDepts(user) {
    const all = db.all('SELECT id, name FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name');
    if (rbac.isAdmin(user)) return all;
    const ids = new Set([...userDeptChain(user), ...(user.managedDeptIds || [])]);
    return all.filter((d) => ids.has(d.id));
  }

  /** Quyền gốc theo không gian (chưa tính chia sẻ). */
  function baseLevel(user, it) {
    if (rbac.isAdmin(user)) return L.MANAGE;
    if (it.space === 'my') return it.owner_id === user.id ? L.MANAGE : L.NONE;
    if (it.space === 'dept') {
      if ((user.managedDeptIds || []).includes(it.department_id)) return L.MANAGE;
      if (userDeptChain(user).includes(it.department_id)) return it.created_by && it.created_by === user.id ? L.MANAGE : L.ADD;
      return L.NONE;
    }
    if (it.space === 'org') return rbac.can(user, PERM.orgManage) ? L.MANAGE : L.VIEW;
    return L.NONE;
  }
  const spaceLevel = (user, space, ownerId, deptId) => baseLevel(user, { space, owner_id: ownerId, department_id: deptId, created_by: null });

  /** Bảng chia sẻ dành cho người dùng (trực tiếp hoặc qua phòng): "folder:12" → mức quyền. */
  function shareMap(user) {
    const depts = userDeptChain(user);
    const rows = db.all(`SELECT item_type, item_id, permission FROM drive_shares
                         WHERE (target_type = 'user' AND target_id = ?)${depts.length ? ` OR (target_type = 'dept' AND target_id IN (${ph(depts)}))` : ''}`,
    user.id, ...depts);
    const m = new Map();
    for (const r of rows) {
      const k = `${r.item_type}:${r.item_id}`;
      const lv = r.permission === 'edit' ? L.EDIT : L.VIEW;
      if ((m.get(k) || 0) < lv) m.set(k, lv);
    }
    return m;
  }
  function shareLevelFrom(sm, fileId, folderIds) {
    let lv = L.NONE;
    if (fileId) lv = Math.max(lv, sm.get(`file:${fileId}`) || 0);
    for (const id of folderIds || []) lv = Math.max(lv, sm.get(`folder:${id}`) || 0);
    return lv;
  }
  /** Quyền thực tế = max(quyền gốc, chia sẻ trên chính mục và mọi thư mục cha). */
  function access(user, type, item, sm = shareMap(user)) {
    if (!item) return { level: L.NONE, trashed: false, chain: [] };
    const chain = type === 'folder' ? folderChain(item.id) : folderChain(item.folder_id);
    const trashed = !!item.deleted_at || chain.some((f) => !!f.deleted_at);
    const level = Math.max(baseLevel(user, item), shareLevelFrom(sm, type === 'file' ? item.id : null, chain.map((f) => f.id)));
    return { level, trashed, chain };
  }
  function canViewFile(user, id) {
    const f = getFile(id);
    if (!f) return false;
    const a = access(user, 'file', f);
    return a.trashed ? a.level >= L.EDIT : a.level >= L.VIEW;
  }
  // Thùng rác: mọi thao tác kiểm lại quyền HIỆN TẠI (level = access(...).level: quyền gốc + chia sẻ trên chính mục và thư mục cha).
  // Chỉ riêng việc "từng tạo / từng xóa" (created_by / deleted_by) KHÔNG đủ khi đã bị gỡ chia sẻ hoặc rời phòng.
  const canPurge = (user, it, level) => rbac.isAdmin(user) || (it.space === 'my' && it.owner_id === user.id)
    || (!!it.created_by && it.created_by === user.id && level >= L.EDIT);
  function canSeeInTrash(user, type, it, sm) {
    if (baseLevel(user, it) >= L.MANAGE) return true; // quản trị, chủ không gian cá nhân, phụ trách phòng, quản lý tài liệu cơ quan, người tạo còn thuộc phòng
    if (it.deleted_by !== user.id && it.created_by !== user.id) return false;
    return access(user, type, it, sm).level >= L.EDIT; // người tạo / người xóa: phải còn quyền sửa
  }
  const canRestore = (user, type, it, sm) => access(user, type, it, sm).level >= L.EDIT;

  function out(user, type, row, level) {
    row.type = type; row.level = level; row.shared = !!row.shared;
    if (type === 'file') row.kind = row.kind || 'file';
    row.can = {
      view: level >= L.VIEW, add: type === 'folder' && level >= L.ADD, edit: level >= L.EDIT, manage: level >= L.MANAGE, purge: canPurge(user, row, level),
    };
    return row;
  }
  const FOLDER_SQL = `SELECT d.*, cu.full_name AS created_by_name, du.full_name AS deleted_by_name,
      (SELECT COUNT(*) FROM drive_folders c WHERE c.parent_id = d.id AND c.deleted_at IS NULL)
        + (SELECT COUNT(*) FROM drive_files x WHERE x.folder_id = d.id AND x.deleted_at IS NULL) AS item_count,
      EXISTS (SELECT 1 FROM drive_shares s WHERE s.item_type = 'folder' AND s.item_id = d.id) AS shared
    FROM drive_folders d LEFT JOIN users cu ON cu.id = d.created_by LEFT JOIN users du ON du.id = d.deleted_by`;
  const FILE_SQL = `SELECT f.*, cu.full_name AS created_by_name, uu.full_name AS updated_by_name, du.full_name AS deleted_by_name,
      EXISTS (SELECT 1 FROM drive_shares s WHERE s.item_type = 'file' AND s.item_id = f.id) AS shared
    FROM drive_files f LEFT JOIN users cu ON cu.id = f.created_by LEFT JOIN users uu ON uu.id = f.updated_by LEFT JOIN users du ON du.id = f.deleted_by`;

  /** Điều kiện SQL chọn các mục nằm trực tiếp trong một "vị trí" (thư mục hoặc gốc không gian). */
  function containerWhere(c, col, a) {
    if (c.folder_id) return { sql: `${a}.${col} = ?`, params: [c.folder_id] };
    if (c.space === 'my') return { sql: `${a}.${col} IS NULL AND ${a}.space = 'my' AND ${a}.owner_id = ?`, params: [c.owner_id] };
    if (c.space === 'dept') return { sql: `${a}.${col} IS NULL AND ${a}.space = 'dept' AND ${a}.department_id = ?`, params: [c.department_id] };
    return { sql: `${a}.${col} IS NULL AND ${a}.space = 'org'`, params: [] };
  }
  function listChildren(user, c, inherited, sm) {
    const fw = containerWhere(c, 'parent_id', 'd');
    const iw = containerWhere(c, 'folder_id', 'f');
    const folders = db.all(`${FOLDER_SQL} WHERE d.deleted_at IS NULL AND ${fw.sql} ORDER BY d.name COLLATE NOCASE`, ...fw.params)
      .map((d) => out(user, 'folder', d, Math.max(baseLevel(user, d), inherited, shareLevelFrom(sm, null, [d.id]))))
      .filter((d) => d.level >= L.VIEW);
    const files = db.all(`${FILE_SQL} WHERE f.deleted_at IS NULL AND ${iw.sql} ORDER BY f.name COLLATE NOCASE`, ...iw.params)
      .map((f) => out(user, 'file', f, Math.max(baseLevel(user, f), inherited, shareLevelFrom(sm, f.id, []))))
      .filter((f) => f.level >= L.VIEW);
    return { folders, files };
  }

  /** Tên không trùng trong cùng vị trí: "Báo cáo.docx" → "Báo cáo (2).docx". */
  function uniqueName(c, name, { type = 'file', excludeId = null } = {}) {
    const a = containerWhere(c, 'parent_id', 'd');
    const b = containerWhere(c, 'folder_id', 'f');
    const names = new Set([
      ...db.all(`SELECT d.id, d.name FROM drive_folders d WHERE d.deleted_at IS NULL AND ${a.sql}`, ...a.params)
        .filter((x) => !(type === 'folder' && x.id === excludeId)).map((x) => x.name.toLowerCase()),
      ...db.all(`SELECT f.id, f.name FROM drive_files f WHERE f.deleted_at IS NULL AND ${b.sql}`, ...b.params)
        .filter((x) => !(type === 'file' && x.id === excludeId)).map((x) => x.name.toLowerCase()),
    ]);
    if (!names.has(name.toLowerCase())) return name;
    const dot = name.lastIndexOf('.');
    const hasExt = type === 'file' && dot > 0 && name.length - dot <= 10;
    const base = hasExt ? name.slice(0, dot) : name;
    const ext = hasExt ? name.slice(dot) : '';
    for (let i = 2; i < 10000; i++) {
      const n = `${base} (${i})${ext}`;
      if (!names.has(n.toLowerCase())) return n;
    }
    return `${base} (${Date.now()})${ext}`;
  }
  function cleanName(name) {
    // eslint-disable-next-line no-control-regex
    const s = String(name || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 255);
    if (!s) throw badRequest('Tên không được để trống');
    return s;
  }
  function descendantFolderIds(rootId) {
    const outIds = [rootId];
    for (let i = 0; i < outIds.length && outIds.length < 100000; i++) {
      for (const r of db.all('SELECT id FROM drive_folders WHERE parent_id = ?', outIds[i])) outIds.push(r.id);
    }
    return outIds;
  }
  /** Khi chuyển thư mục sang không gian khác: cập nhật không gian cho toàn bộ cây con. */
  function setSpaceDeep(folderId, c) {
    const ids = descendantFolderIds(folderId);
    db.run(`UPDATE drive_folders SET space = ?, owner_id = ?, department_id = ? WHERE id IN (${ph(ids)})`, c.space, c.owner_id, c.department_id, ...ids);
    db.run(`UPDATE drive_files SET space = ?, owner_id = ?, department_id = ? WHERE folder_id IN (${ph(ids)})`, c.space, c.owner_id, c.department_id, ...ids);
  }

  /** Xác định vị trí đích (để thêm/di chuyển) và kiểm tra quyền thêm. */
  function resolveContainer(user, { folder_id: folderId, space, dept_id: deptIdIn }, sm = shareMap(user)) {
    if (folderId) {
      const f = getFolder(folderId);
      if (!f) throw notFound('Không tìm thấy thư mục đích');
      const a = access(user, 'folder', f, sm);
      if (a.level < L.VIEW) throw forbidden('Bạn không có quyền truy cập thư mục này');
      if (a.trashed) throw badRequest('Thư mục đích đang ở thùng rác');
      if (a.level < L.ADD) throw forbidden('Bạn không có quyền thêm tài liệu vào thư mục này');
      return { space: f.space, owner_id: f.owner_id, department_id: f.department_id, folder_id: f.id, level: a.level, folder: f };
    }
    if (!SPACES.includes(space)) throw badRequest('Không gian lưu trữ không hợp lệ');
    const deptId = space === 'dept' ? (toInt(deptIdIn) || user.department_id) : null;
    if (space === 'dept') {
      if (!deptId) throw badRequest('Bạn chưa thuộc phòng ban nào');
      if (!db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', deptId)) throw badRequest('Phòng không tồn tại');
    }
    const c = { space, owner_id: space === 'my' ? user.id : null, department_id: deptId, folder_id: null, folder: null };
    c.level = spaceLevel(user, space, c.owner_id, deptId);
    if (c.level < L.ADD) {
      throw forbidden(space === 'org' ? 'Chỉ người được giao quản lý Tài liệu chung cơ quan mới được thêm tài liệu' : 'Bạn không có quyền thêm tài liệu vào không gian này');
    }
    return c;
  }

  function spaceName(user, it) {
    if (it.space === 'my') return it.owner_id === user.id ? 'Tài liệu của tôi' : `Tài liệu của ${nameOf(it.owner_id)}`;
    if (it.space === 'dept') return `Tài liệu phòng: ${deptName(it.department_id)}`;
    return 'Tài liệu chung cơ quan';
  }
  /** Đường dẫn hiển thị của vị trí chứa mục (không lộ tên thư mục người dùng không được xem). */
  function location(user, type, it, sm = shareMap(user)) {
    const chain = folderChain(type === 'folder' ? it.parent_id : it.folder_id).reverse();
    if (spaceLevel(user, it.space, it.owner_id, it.department_id) >= L.VIEW) return [spaceName(user, it), ...chain.map((f) => f.name)].join(' / ');
    const idx = chain.findIndex((f) => access(user, 'folder', f, sm).level >= L.VIEW);
    return ['Được chia sẻ với tôi', ...(idx >= 0 ? chain.slice(idx) : []).map((f) => f.name)].join(' / ');
  }
  function linkOf(user, type, it, sm = shareMap(user)) {
    if (type === 'folder') return `/drive?folder=${it.id}`;
    if (it.folder_id) {
      const fa = access(user, 'folder', getFolder(it.folder_id), sm);
      if (fa.level >= L.VIEW && !fa.trashed) return `/drive?folder=${it.folder_id}&file=${it.id}`;
    } else if (spaceLevel(user, it.space, it.owner_id, it.department_id) >= L.VIEW) {
      return `/drive?space=${it.space}${it.space === 'dept' ? `&dept=${it.department_id}` : ''}&file=${it.id}`;
    }
    return `/drive?space=shared&file=${it.id}`;
  }

  function sharedItems(user, sm = shareMap(user)) {
    const depts = userDeptChain(user);
    const rows = db.all(`SELECT s.*, u.full_name AS shared_by_name FROM drive_shares s LEFT JOIN users u ON u.id = s.created_by
                         WHERE (s.target_type = 'user' AND s.target_id = ?)${depts.length ? ` OR (s.target_type = 'dept' AND s.target_id IN (${ph(depts)}))` : ''}
                         ORDER BY s.created_at DESC, s.id DESC`, user.id, ...depts);
    const seen = new Set(); const folders = []; const files = [];
    for (const s of rows) {
      const key = `${s.item_type}:${s.item_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const it = s.item_type === 'folder' ? db.get(`${FOLDER_SQL} WHERE d.id = ?`, s.item_id) : db.get(`${FILE_SQL} WHERE f.id = ?`, s.item_id);
      if (!it) continue;
      if ((it.space === 'my' && it.owner_id === user.id) || it.created_by === user.id) continue;
      const a = access(user, s.item_type, it, sm);
      if (a.trashed || a.level < L.VIEW) continue;
      const o = out(user, s.item_type, it, a.level);
      Object.assign(o, { shared_by_name: s.shared_by_name, shared_at: s.created_at, share_permission: s.permission, share_target: s.target_type });
      (s.item_type === 'folder' ? folders : files).push(o);
    }
    return { folders, files };
  }

  function trashItems(user, sm = shareMap(user)) {
    const nowMs = Date.now();
    const dec = (type, it) => {
      const deletedMs = Date.parse(String(it.deleted_at).replace(' ', 'T'));
      const o = out(user, type, it, access(user, type, it, sm).level);
      o.days_left = Math.max(0, TRASH_DAYS - Math.floor((nowMs - deletedMs) / 86400000));
      o.can.restore = canRestore(user, type, it, sm);
      o.location = location(user, type, it, sm);
      return o;
    };
    const folders = db.all(`${FOLDER_SQL} WHERE d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC`).filter((x) => canSeeInTrash(user, 'folder', x, sm)).map((x) => dec('folder', x));
    const files = db.all(`${FILE_SQL} WHERE f.deleted_at IS NOT NULL ORDER BY f.deleted_at DESC`).filter((x) => canSeeInTrash(user, 'file', x, sm)).map((x) => dec('file', x));
    return { folders, files };
  }

  function search(user, q, limit = 200, sm = shareMap(user)) {
    const nq = unaccent(String(q || '').trim());
    if (!nq) return [];
    const res = [];
    for (const d of db.all(`${FOLDER_SQL} WHERE d.deleted_at IS NULL ORDER BY d.updated_at DESC`)) {
      if (!unaccent(d.name).includes(nq)) continue;
      const a = access(user, 'folder', d, sm);
      if (a.trashed || a.level < L.VIEW) continue;
      res.push(Object.assign(out(user, 'folder', d, a.level), { location: location(user, 'folder', d, sm) }));
      if (res.length >= limit) return res;
    }
    for (const f of db.all(`${FILE_SQL} WHERE f.deleted_at IS NULL ORDER BY f.updated_at DESC`)) {
      if (!unaccent(`${f.name} ${f.description || ''}`).includes(nq)) continue;
      const a = access(user, 'file', f, sm);
      if (a.trashed || a.level < L.VIEW) continue;
      res.push(Object.assign(out(user, 'file', f, a.level), { location: location(user, 'file', f, sm) }));
      if (res.length >= limit) break;
    }
    return res;
  }

  /** Các vị trí người dùng được thêm/di chuyển tài liệu tới (cho hộp thoại "Di chuyển"). */
  function targets(user, sm = shareMap(user)) {
    const list = []; const seen = new Set();
    const pushFolder = (f, path) => {
      if (seen.has(f.id)) return;
      seen.add(f.id);
      list.push({ key: `f${f.id}`, label: path, space: f.space, dept_id: f.department_id, folder_id: f.id });
    };
    const addSpace = (space, ownerId, deptId, label) => {
      const lv = spaceLevel(user, space, ownerId, deptId);
      if (lv >= L.ADD) list.push({ key: `${space}${deptId ? `:${deptId}` : ''}`, label, space, dept_id: deptId, folder_id: null });
      const cond = space === 'my' ? 'owner_id = ?' : space === 'dept' ? 'department_id = ?' : '1 = 1';
      const rows = db.all(`SELECT * FROM drive_folders WHERE deleted_at IS NULL AND space = ? AND ${cond} ORDER BY name COLLATE NOCASE`,
        space, ...(space === 'my' ? [ownerId] : space === 'dept' ? [deptId] : []));
      const map = new Map(rows.map((f) => [f.id, f]));
      const pathOf = (f) => {
        const names = []; let cur = f; let guard = 0;
        while (cur && guard++ < 64) { names.unshift(cur.name); if (!cur.parent_id) return names; cur = map.get(cur.parent_id); }
        return null; // tổ tiên đã bị xóa → không hiển thị
      };
      for (const f of rows) {
        const names = pathOf(f);
        if (!names) continue;
        const chainIds = folderChain(f.id).map((x) => x.id);
        const flv = Math.max(baseLevel(user, f), shareLevelFrom(sm, null, chainIds));
        if (flv >= L.ADD) pushFolder(f, `${label} / ${names.join(' / ')}`);
      }
    };
    addSpace('my', user.id, null, 'Tài liệu của tôi');
    for (const d of accessibleDepts(user)) addSpace('dept', null, d.id, `Tài liệu phòng: ${d.name}`);
    addSpace('org', null, null, 'Tài liệu chung cơ quan');
    // Thư mục được chia sẻ quyền chỉnh sửa (và các thư mục con)
    for (const [key, lv] of sm) {
      if (lv < L.ADD || !key.startsWith('folder:')) continue;
      const root = getFolder(Number(key.slice(7)));
      if (!root || access(user, 'folder', root, sm).trashed) continue;
      const walk = (f, path) => {
        pushFolder(f, path);
        for (const c of db.all('SELECT * FROM drive_folders WHERE parent_id = ? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE', f.id)) walk(c, `${path} / ${c.name}`);
      };
      walk(root, `Được chia sẻ: ${root.name}`);
    }
    return list;
  }

  // ------------------------------------------------------------ Xóa vĩnh viễn
  function purgeFileRow(id, unlinkList, userId) {
    const df = getFile(id);
    if (!df) return;
    const fileIds = new Set(db.all('SELECT file_id FROM drive_versions WHERE drive_file_id = ?', id).map((r) => r.file_id));
    if (df.current_file_id) fileIds.add(df.current_file_id);
    const t = now();
    for (const fid of fileIds) {
      const f = db.get('SELECT * FROM files WHERE id = ?', fid);
      if (f && !f.deleted_at) {
        db.run('UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?', t, userId || null, fid);
        unlinkList.push(f);
      }
    }
    db.run('DELETE FROM drive_versions WHERE drive_file_id = ?', id);
    db.run('DELETE FROM drive_docs WHERE drive_file_id = ?', id);
    db.run('DELETE FROM drive_doc_versions WHERE drive_file_id = ?', id);
    db.run(`DELETE FROM drive_favorites WHERE item_type = 'file' AND item_id = ?`, id);
    db.run(`DELETE FROM drive_recent WHERE item_type = 'file' AND item_id = ?`, id);
    db.run(`DELETE FROM drive_shares WHERE item_type = 'file' AND item_id = ?`, id);
    db.run('DELETE FROM drive_files WHERE id = ?', id);
  }
  function purgeFolderRow(id, unlinkList, userId) {
    if (!getFolder(id)) return;
    const ids = descendantFolderIds(id);
    for (const r of db.all(`SELECT id FROM drive_files WHERE folder_id IN (${ph(ids)})`, ...ids)) purgeFileRow(r.id, unlinkList, userId);
    db.run(`DELETE FROM drive_shares WHERE item_type = 'folder' AND item_id IN (${ph(ids)})`, ...ids);
    db.run(`DELETE FROM drive_favorites WHERE item_type = 'folder' AND item_id IN (${ph(ids)})`, ...ids);
    db.run(`DELETE FROM drive_recent WHERE item_type = 'folder' AND item_id IN (${ph(ids)})`, ...ids);
    db.run(`DELETE FROM drive_folders WHERE id IN (${ph(ids)})`, ...ids);
  }
  /** Xóa vĩnh viễn danh sách mục (kèm toàn bộ cây con, mọi phiên bản tệp, tệp trên đĩa). Trả về số tệp vật lý đã xóa. */
  function purge(items, userId) {
    const unlinkList = [];
    db.tx(() => {
      for (const { type, id } of items) {
        if (type === 'folder') purgeFolderRow(id, unlinkList, userId); else purgeFileRow(id, unlinkList, userId);
      }
    });
    for (const f of unlinkList) {
      try { fs.unlinkSync(ctx.files.absPath(f)); } catch (_) { /* tệp đã không còn trên đĩa */ }
    }
    return unlinkList.length;
  }
  function purgeExpired() {
    const cutoff = now(new Date(Date.now() - TRASH_DAYS * 86400000));
    const items = [
      ...db.all('SELECT id FROM drive_folders WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff).map((r) => ({ type: 'folder', id: r.id })),
      ...db.all('SELECT id FROM drive_files WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff).map((r) => ({ type: 'file', id: r.id })),
    ];
    if (!items.length) return 0;
    const n = purge(items, null);
    ctx.audit.log(null, 'drive.auto_purge', 'drive', null, `Tự động xóa vĩnh viễn ${items.length} mục quá ${TRASH_DAYS} ngày trong thùng rác (${n} tệp)`);
    return items.length;
  }

  // ------------------------------------------------------------ Thống kê dung lượng
  function stats(user) {
    const rows = db.all(`SELECT df.id, df.space, df.owner_id, df.department_id, df.deleted_at, df.size,
        (SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.deleted_at IS NULL
           AND f.id IN (SELECT v.file_id FROM drive_versions v WHERE v.drive_file_id = df.id))
          + (CASE WHEN df.kind = 'doc' THEN df.size + (SELECT COALESCE(SUM(dv.size), 0) FROM drive_doc_versions dv WHERE dv.drive_file_id = df.id) ELSE 0 END) AS all_size
      FROM drive_files df`);
    const bucket = (filter) => {
      const b = { files: 0, size: 0, all_size: 0, trash_files: 0, trash_size: 0 };
      for (const r of rows) {
        if (!filter(r)) continue;
        if (r.deleted_at) { b.trash_files++; b.trash_size += r.all_size || 0; } else { b.files++; b.size += r.size || 0; b.all_size += r.all_size || 0; }
      }
      return b;
    };
    const items = [{ key: 'my', label: 'Tài liệu của tôi', ...bucket((r) => r.space === 'my' && r.owner_id === user.id) }];
    for (const d of accessibleDepts(user)) items.push({ key: `dept:${d.id}`, label: `Tài liệu phòng: ${d.name}`, ...bucket((r) => r.space === 'dept' && r.department_id === d.id) });
    items.push({ key: 'org', label: 'Tài liệu chung cơ quan', ...bucket((r) => r.space === 'org') });
    const res = { items };
    if (rbac.isAdmin(user)) {
      res.personal_total = { label: 'Tài liệu cá nhân (mọi người dùng)', ...bucket((r) => r.space === 'my') };
      res.total = { label: 'Toàn hệ thống', ...bucket(() => true) };
    }
    return res;
  }

  return {
    L, getFolder, getFile, getItem, nameOf, deptName, folderChain, userDeptChain, accessibleDepts, baseLevel, spaceLevel,
    shareMap, shareLevelFrom, access, canViewFile, canPurge, canRestore, out, FOLDER_SQL, FILE_SQL, listChildren,
    uniqueName, cleanName, descendantFolderIds, setSpaceDeep, resolveContainer, spaceName, location, linkOf,
    sharedItems, trashItems, search, targets, purge, purgeExpired, stats,
  };
}

// =====================================================================================================
function buildRoutes(r, ctx) {
  const { db, rbac, audit, notify, files } = ctx;
  const svc = ctx.driveService;
  const T = () => now();
  for (const p of ['id', 'vid', 'sid']) r.param(p, (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));
  const extra = svc.extra;
  extra.buildRoutes(r); // hạn mức, yêu thích, sao chép, khóa mềm, tài liệu soạn thảo, sửa tệp văn bản

  const typeLabel = (type) => (type === 'folder' ? 'thư mục' : 'tệp');
  function parseItems(list) {
    if (!Array.isArray(list) || !list.length) throw badRequest('Chưa chọn tài liệu');
    if (list.length > 500) throw badRequest('Chọn tối đa 500 mục mỗi lần');
    const items = list.map((x) => ({ type: x && ['folder', 'file'].includes(x.type) ? x.type : null, id: toInt(x && x.id) })).filter((x) => x.type && x.id);
    if (!items.length) throw badRequest('Danh sách tài liệu không hợp lệ');
    return items;
  }
  /** Lời lỗi chung khi không đủ quyền với mục được gửi theo id — KHÔNG kèm tên tệp / thư mục. */
  const NO_RIGHT = 'Bạn không có quyền với mục đã chọn';
  function loadItem(user, type, id, sm, { minLevel = L.VIEW, allowTrashed = false } = {}) {
    const it = svc.getItem(type, id);
    if (!it) throw notFound(`Không tìm thấy ${typeLabel(type)}`);
    const a = svc.access(user, type, it, sm);
    if (a.level < L.VIEW) throw forbidden(`Bạn không có quyền truy cập ${typeLabel(type)} này`);
    if (a.trashed && !allowTrashed) throw badRequest(`${type === 'folder' ? 'Thư mục' : 'Tệp'} đang ở thùng rác`);
    if (a.level < minLevel) throw forbidden(`Bạn không có quyền ${minLevel >= L.MANAGE ? 'quản lý' : 'chỉnh sửa'} ${typeLabel(type)} "${it.name}"`);
    return { it, a };
  }
  /** Tệp lõi hợp lệ để dùng: do chính người dùng tải lên, chưa gắn vào đâu. */
  function freshFile(user, fid) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL', fid, user.id);
    if (!f) throw badRequest(`Tệp #${fid} không hợp lệ hoặc đã được sử dụng`);
    return f;
  }

  // ------------------------------------------------------------ KHÔNG GIAN, DANH SÁCH, CÂY THƯ MỤC
  r.get('/spaces', (req, res) => {
    const user = req.user;
    res.json({
      depts: svc.accessibleDepts(user).map((d) => ({ ...d, level: svc.spaceLevel(user, 'dept', null, d.id), mine: d.id === user.department_id })),
      default_dept: user.department_id || null,
      org_manage: rbac.can(user, PERM.orgManage),
    });
  });

  r.get('/list', (req, res) => {
    const user = req.user;
    const sm = svc.shareMap(user);
    const folderId = toInt(req.query.folder);
    if (folderId) {
      const f = svc.getFolder(folderId);
      if (!f) throw notFound('Không tìm thấy thư mục');
      const a = svc.access(user, 'folder', f, sm);
      if (a.level < L.VIEW) throw forbidden('Bạn không có quyền xem thư mục này');
      if (a.trashed) throw notFound('Thư mục đã bị xóa (đang ở thùng rác)');
      const chainShare = svc.shareLevelFrom(sm, null, a.chain.map((x) => x.id));
      const items = svc.listChildren(user, { space: f.space, owner_id: f.owner_id, department_id: f.department_id, folder_id: f.id }, chainShare, sm);
      extra.markFav(user, items);
      extra.touchRecent(user, 'folder', f.id);
      const rootLv = svc.spaceLevel(user, f.space, f.owner_id, f.department_id);
      let crumbs = [...a.chain].reverse();
      let tab = f.space;
      if (rootLv < L.VIEW) {
        // Vào qua chia sẻ: chỉ hiển thị từ thư mục cao nhất người dùng được xem
        tab = 'shared';
        const idx = crumbs.findIndex((x) => svc.access(user, 'folder', x, sm).level >= L.VIEW);
        crumbs = crumbs.slice(Math.max(0, idx));
      }
      return res.json({
        tab, space: f.space, dept_id: f.department_id, dept_name: svc.deptName(f.department_id), space_name: svc.spaceName(user, f),
        folder: { ...svc.out(user, 'folder', { ...f }, a.level), favorite: !!db.get(`SELECT 1 FROM drive_favorites WHERE user_id = ? AND item_type = 'folder' AND item_id = ?`, user.id, f.id) },
        crumbs: crumbs.map((x) => ({ id: x.id, name: x.name })),
        level: a.level, can_add: a.level >= L.ADD, ...items,
      });
    }
    const space = ['my', 'dept', 'org', 'shared', 'trash', 'favorites', 'recent'].includes(req.query.space) ? req.query.space : 'my';
    if (space === 'shared') return res.json({ tab: space, space, crumbs: [], level: L.VIEW, can_add: false, ...extra.markFav(user, svc.sharedItems(user, sm)) });
    if (space === 'favorites') return res.json({ tab: space, space, crumbs: [], level: L.VIEW, can_add: false, ...extra.favorites(user, sm) });
    if (space === 'recent') return res.json({ tab: space, space, crumbs: [], level: L.VIEW, can_add: false, ...extra.recent(user, sm) });
    if (space === 'trash') return res.json({ tab: space, space, crumbs: [], level: L.NONE, can_add: false, trash_days: TRASH_DAYS, ...svc.trashItems(user, sm) });
    const deptId = space === 'dept' ? (toInt(req.query.dept) || user.department_id) : null;
    if (space === 'dept' && !deptId) throw badRequest('Bạn chưa thuộc phòng ban nào');
    const ownerId = space === 'my' ? user.id : null;
    const level = svc.spaceLevel(user, space, ownerId, deptId);
    if (level < L.VIEW) throw forbidden('Bạn không có quyền xem tài liệu của phòng này');
    res.json({
      tab: space, space, dept_id: deptId, dept_name: svc.deptName(deptId), folder: null, crumbs: [], level, can_add: level >= L.ADD,
      ...extra.markFav(user, svc.listChildren(user, { space, owner_id: ownerId, department_id: deptId, folder_id: null }, L.NONE, sm)),
    });
  });

  r.get('/tree', (req, res) => {
    const user = req.user;
    const space = SPACES.includes(req.query.space) ? req.query.space : 'my';
    const deptId = space === 'dept' ? (toInt(req.query.dept) || user.department_id) : null;
    const ownerId = space === 'my' ? user.id : null;
    if (svc.spaceLevel(user, space, ownerId, deptId) < L.VIEW) throw forbidden('Bạn không có quyền xem không gian này');
    const cond = space === 'my' ? 'owner_id = ?' : space === 'dept' ? 'department_id = ?' : '1 = 1';
    res.json(db.all(`SELECT id, parent_id, name FROM drive_folders WHERE deleted_at IS NULL AND space = ? AND ${cond} ORDER BY name COLLATE NOCASE`,
      space, ...(space === 'my' ? [ownerId] : space === 'dept' ? [deptId] : [])));
  });

  r.get('/targets', (req, res) => res.json(svc.targets(req.user)));

  r.get('/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);
    const sm = svc.shareMap(req.user);
    // `favorite`: giao dien can bo/danh dau yeu thich ngay tren ket qua tim. Chi la co cua CHINH
    // nguoi goi (bang drive_favorites loc theo user_id) — khong lo yeu thich cua nguoi khac.
    const fav = extra.favSet(req.user);
    res.json(svc.search(req.user, q, 200, sm).map((it) => ({ ...it, link: svc.linkOf(req.user, it.type, it, sm), favorite: fav.has(`${it.type}:${it.id}`) })));
  });

  r.get('/stats', (req, res) => res.json(svc.stats(req.user)));

  // ------------------------------------------------------------ THƯ MỤC
  const folderSchema = {
    name: { type: 'string', required: true, max: 255, label: 'Tên thư mục' }, description: { type: 'string', max: 2000 },
    parent_id: { type: 'int' }, space: { type: 'enum', values: SPACES }, dept_id: { type: 'int' },
  };
  r.post('/folders', ah(async (req, res) => {
    const user = req.user;
    const data = validate(req.body, folderSchema);
    const c = svc.resolveContainer(user, { folder_id: data.parent_id, space: data.space || 'my', dept_id: data.dept_id });
    const name = svc.uniqueName(c, svc.cleanName(data.name), { type: 'folder' });
    const t = T();
    const id = db.insert('drive_folders', {
      space: c.space, owner_id: c.owner_id, department_id: c.department_id, parent_id: c.folder_id || null, name,
      description: data.description || null, created_by: user.id, created_at: t, updated_by: user.id, updated_at: t,
    });
    audit.log(req, 'drive.folder.create', 'drive_folder', id, `Tạo thư mục "${name}" (${svc.location(user, 'folder', svc.getFolder(id))})`);
    res.json({ id, name });
  }));

  r.get('/folders/:id', (req, res) => {
    const sm = svc.shareMap(req.user);
    const { it, a } = loadItem(req.user, 'folder', toInt(req.params.id), sm, { allowTrashed: true });
    const row = db.get(`${svc.FOLDER_SQL} WHERE d.id = ?`, it.id);
    // `favorite` (co cua chinh nguoi goi) + `updated_by_name` — trang chi tiet thu muc can, va tep
    // (`/files/:id`, FILE_SQL) von da tra ca hai. Chi lay ten nguoi sua gan nhat cua chinh thu muc nay.
    res.json({
      ...svc.out(req.user, 'folder', row, a.level), trashed: a.trashed,
      favorite: !!db.get(`SELECT 1 FROM drive_favorites WHERE user_id = ? AND item_type = 'folder' AND item_id = ?`, req.user.id, it.id),
      updated_by_name: svc.nameOf(it.updated_by),
      location: svc.location(req.user, 'folder', it, sm),
    });
  });

  r.put('/folders/:id', ah(async (req, res) => {
    const user = req.user;
    const { it } = loadItem(user, 'folder', toInt(req.params.id), svc.shareMap(user), { minLevel: L.EDIT });
    const data = validate(req.body, { name: { type: 'string', max: 255, label: 'Tên thư mục' }, description: { type: 'string', max: 2000 } }, { partial: true });
    const upd = { updated_by: user.id, updated_at: T() };
    if (data.name !== undefined) {
      const name = svc.cleanName(data.name);
      const c = { space: it.space, owner_id: it.owner_id, department_id: it.department_id, folder_id: it.parent_id };
      if (svc.uniqueName(c, name, { type: 'folder', excludeId: it.id }) !== name) throw conflict('Đã có thư mục hoặc tệp cùng tên tại vị trí này');
      upd.name = name;
    }
    if (data.description !== undefined) upd.description = data.description || null;
    db.update('drive_folders', it.id, upd);
    audit.log(req, 'drive.folder.update', 'drive_folder', it.id, upd.name && upd.name !== it.name ? `Đổi tên thư mục "${it.name}" → "${upd.name}"` : `Cập nhật thư mục "${it.name}"`, data);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ TỆP
  r.post('/files', ah(async (req, res) => {
    const user = req.user;
    const data = validate(req.body, {
      file_ids: { type: 'array', of: 'int', required: true, label: 'Tệp tải lên' }, folder_id: { type: 'int' },
      space: { type: 'enum', values: SPACES }, dept_id: { type: 'int' }, description: { type: 'string', max: 2000 },
    });
    if (!data.file_ids.length) throw badRequest('Chưa chọn tệp tải lên');
    if (data.file_ids.length > 100) throw badRequest('Tải lên tối đa 100 tệp mỗi lần');
    const c = svc.resolveContainer(user, { folder_id: data.folder_id, space: data.space || 'my', dept_id: data.dept_id });
    const ids = [...new Set(data.file_ids)];
    const addBytes = db.value(`SELECT COALESCE(SUM(size), 0) FROM files WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN (${ph(ids)})`, user.id, ...ids) || 0;
    extra.checkQuota(c, addBytes);
    const t = T();
    const created = db.tx(() => data.file_ids.map((fid) => {
      const f = freshFile(user, fid);
      const name = svc.uniqueName(c, svc.cleanName(f.original_name), { type: 'file' });
      const id = db.insert('drive_files', {
        space: c.space, owner_id: c.owner_id, department_id: c.department_id, folder_id: c.folder_id || null, name,
        description: data.description || null, current_file_id: f.id, version: 1, mime: f.mime, size: f.size || 0,
        created_by: user.id, created_at: t, updated_by: user.id, updated_at: t,
      });
      db.insert('drive_versions', { drive_file_id: id, version: 1, file_id: f.id, name: f.original_name, size: f.size, mime: f.mime, note: null, created_by: user.id, created_at: t });
      files.attach(user, [f.id], 'drive_file', id);
      return { id, name, size: f.size };
    }));
    const where = c.folder ? svc.location(user, 'folder', c.folder) + ` / ${c.folder.name}` : svc.spaceName(user, c);
    audit.log(req, 'drive.file.upload', 'drive_file', created.length === 1 ? created[0].id : null,
      `Tải lên ${created.length} tệp vào "${where}": ${created.map((x) => x.name).join(', ')}`.slice(0, 500), { ids: created.map((x) => x.id) });
    // Tải vào thư mục của người khác (được chia sẻ quyền chỉnh sửa) → báo người tạo thư mục
    if (c.folder && c.folder.created_by && c.folder.created_by !== user.id) {
      notify.send([c.folder.created_by], {
        type: 'drive.upload', title: `${user.full_name} đã tải lên ${created.length} tệp vào thư mục "${c.folder.name}"`,
        body: created.map((x) => x.name).join(', ').slice(0, 300), link: `/drive?folder=${c.folder.id}`, actorId: user.id,
      });
    }
    res.json({ items: created });
  }));

  r.get('/files/:id', (req, res) => {
    const user = req.user;
    const sm = svc.shareMap(user);
    const { it, a } = loadItem(user, 'file', toInt(req.params.id), sm, { allowTrashed: true });
    if (a.trashed && a.level < L.EDIT) throw forbidden('Tệp đang ở thùng rác');
    const row = db.get(`${svc.FILE_SQL} WHERE f.id = ?`, it.id);
    const versions = it.kind === 'doc'
      ? db.all(`SELECT v.id, v.version, v.size, v.note, v.created_by, v.created_at, u.full_name AS created_by_name, 1 AS is_doc FROM drive_doc_versions v
                LEFT JOIN users u ON u.id = v.created_by WHERE v.drive_file_id = ? ORDER BY v.version DESC, v.id DESC`, it.id)
      : db.all(`SELECT v.*, u.full_name AS created_by_name FROM drive_versions v LEFT JOIN users u ON u.id = v.created_by
                WHERE v.drive_file_id = ? ORDER BY v.version DESC, v.id DESC`, it.id);
    if (!a.trashed) extra.touchRecent(user, 'file', it.id);
    res.json({
      ...svc.out(user, 'file', row, a.level), trashed: a.trashed, versions,
      favorite: !!db.get(`SELECT 1 FROM drive_favorites WHERE user_id = ? AND item_type = 'file' AND item_id = ?`, user.id, it.id),
      lock: extra.lockState(it, user), text_editable: !!(extra.TEXT_EXT[extra.extOf(it.name)] && it.kind !== 'doc' && (it.size || 0) <= 2 * 1024 * 1024),
      location: svc.location(user, 'file', it, sm), folder_link: svc.linkOf(user, 'file', it, sm),
    });
  });

  r.put('/files/:id', ah(async (req, res) => {
    const user = req.user;
    const { it } = loadItem(user, 'file', toInt(req.params.id), svc.shareMap(user), { minLevel: L.EDIT });
    const data = validate(req.body, { name: { type: 'string', max: 255, label: 'Tên tệp' }, description: { type: 'string', max: 2000 } }, { partial: true });
    const upd = { updated_by: user.id, updated_at: T() };
    if (data.name !== undefined) {
      const name = svc.cleanName(data.name);
      const c = { space: it.space, owner_id: it.owner_id, department_id: it.department_id, folder_id: it.folder_id };
      if (svc.uniqueName(c, name, { type: 'file', excludeId: it.id }) !== name) throw conflict('Đã có thư mục hoặc tệp cùng tên tại vị trí này');
      upd.name = name;
    }
    if (data.description !== undefined) upd.description = data.description || null;
    db.update('drive_files', it.id, upd);
    audit.log(req, 'drive.file.update', 'drive_file', it.id, upd.name && upd.name !== it.name ? `Đổi tên tệp "${it.name}" → "${upd.name}"` : `Cập nhật mô tả tệp "${it.name}"`, data);
    res.json({ ok: true });
  }));

  // Phiên bản mới (thay thế, giữ lịch sử)
  r.post('/files/:id/versions', ah(async (req, res) => {
    const user = req.user;
    const { it } = loadItem(user, 'file', toInt(req.params.id), svc.shareMap(user), { minLevel: L.EDIT });
    const data = validate(req.body, { file_id: { type: 'int', required: true, label: 'Tệp phiên bản mới' }, note: { type: 'string', max: 1000, label: 'Ghi chú' } });
    if (it.kind === 'doc') throw badRequest('Tài liệu soạn thảo không nhận tệp tải lên làm phiên bản — hãy mở trình soạn thảo');
    const lk = extra.lockState(it, user);
    if (lk && !lk.mine) throw conflict(`${lk.user_name} đang sửa tệp này, hãy thử lại sau ${lk.expires_at.slice(11, 16)}`);
    extra.checkQuota({ space: it.space, owner_id: it.owner_id, department_id: it.department_id },
      db.value('SELECT size FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL', data.file_id, user.id) || 0);
    const t = T();
    const version = db.tx(() => {
      const f = freshFile(user, data.file_id);
      const v = (db.value('SELECT COALESCE(MAX(version), 0) FROM drive_versions WHERE drive_file_id = ?', it.id) || 0) + 1;
      db.insert('drive_versions', { drive_file_id: it.id, version: v, file_id: f.id, name: f.original_name, size: f.size, mime: f.mime, note: data.note || null, created_by: user.id, created_at: t });
      db.update('drive_files', it.id, { current_file_id: f.id, version: v, size: f.size || 0, mime: f.mime, updated_by: user.id, updated_at: t });
      files.attach(user, [f.id], 'drive_file', it.id);
      return v;
    });
    if (it.created_by && it.created_by !== user.id) {
      notify.send([it.created_by], {
        type: 'drive.version', title: `${user.full_name} đã cập nhật phiên bản ${version} của tệp "${it.name}"`, body: data.note || null,
        link: it.folder_id ? `/drive?folder=${it.folder_id}&file=${it.id}` : `/drive?file=${it.id}`, entity: 'drive_file', entityId: it.id, actorId: user.id,
      });
    }
    audit.log(req, 'drive.file.version', 'drive_file', it.id, `Tải phiên bản ${version} cho tệp "${it.name}"`, { note: data.note });
    res.json({ ok: true, version });
  }));

  r.post('/files/:id/versions/:vid/restore', ah(async (req, res) => {
    const user = req.user;
    const { it } = loadItem(user, 'file', toInt(req.params.id), svc.shareMap(user), { minLevel: L.EDIT });
    const v = db.get('SELECT * FROM drive_versions WHERE id = ? AND drive_file_id = ?', toInt(req.params.vid), it.id);
    if (!v) throw notFound('Không tìm thấy phiên bản');
    if (v.file_id === it.current_file_id) throw badRequest('Đây đang là phiên bản hiện hành');
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', v.file_id);
    if (!f) throw badRequest('Tệp của phiên bản này không còn trên máy chủ');
    const t = T();
    const version = db.tx(() => {
      const nv = (db.value('SELECT COALESCE(MAX(version), 0) FROM drive_versions WHERE drive_file_id = ?', it.id) || 0) + 1;
      db.insert('drive_versions', { drive_file_id: it.id, version: nv, file_id: f.id, name: v.name, size: f.size, mime: f.mime, note: `Khôi phục từ phiên bản ${v.version}`, created_by: user.id, created_at: t });
      db.update('drive_files', it.id, { current_file_id: f.id, version: nv, size: f.size || 0, mime: f.mime, updated_by: user.id, updated_at: t });
      return nv;
    });
    audit.log(req, 'drive.file.version_restore', 'drive_file', it.id, `Khôi phục phiên bản ${v.version} của tệp "${it.name}" (thành phiên bản ${version})`);
    res.json({ ok: true, version });
  }));

  // ------------------------------------------------------------ DI CHUYỂN, THÙNG RÁC
  r.post('/move', ah(async (req, res) => {
    const user = req.user;
    const sm = svc.shareMap(user);
    const items = parseItems(req.body.items);
    const c = svc.resolveContainer(user, { folder_id: toInt(req.body.folder_id), space: req.body.space, dept_id: req.body.dept_id }, sm);
    const t = T();
    const moved = [];
    db.tx(() => {
      for (const { type, id } of items) {
        const { it, a } = loadItem(user, type, id, sm, { minLevel: L.EDIT });
        const cross = it.space !== c.space || (it.owner_id || null) !== (c.owner_id || null) || (it.department_id || null) !== (c.department_id || null);
        if (cross && a.level < L.MANAGE) throw forbidden(`Chỉ chủ sở hữu / người quản lý được chuyển "${it.name}" sang không gian khác`);
        if (cross) extra.checkQuota(c, extra.itemBytes(type, it.id));
        const parentCol = type === 'folder' ? 'parent_id' : 'folder_id';
        if (!cross && (it[parentCol] || null) === (c.folder_id || null)) continue;
        if (type === 'folder' && c.folder_id && svc.descendantFolderIds(it.id).includes(c.folder_id)) {
          throw badRequest(`Không thể di chuyển thư mục "${it.name}" vào chính nó hoặc thư mục con của nó`);
        }
        const name = svc.uniqueName(c, it.name, { type, excludeId: it.id });
        db.update(type === 'folder' ? 'drive_folders' : 'drive_files', it.id, {
          [parentCol]: c.folder_id || null, name, space: c.space, owner_id: c.owner_id, department_id: c.department_id, updated_by: user.id, updated_at: t,
        });
        if (cross && type === 'folder') svc.setSpaceDeep(it.id, c);
        moved.push(`${typeLabel(type)} "${it.name}"`);
      }
    });
    const dest = c.folder ? `${svc.location(user, 'folder', c.folder)} / ${c.folder.name}` : svc.spaceName(user, c);
    if (moved.length) audit.log(req, 'drive.move', 'drive', null, `Di chuyển ${moved.join(', ')} tới "${dest}"`.slice(0, 500), { items, dest });
    res.json({ ok: true, moved: moved.length });
  }));

  r.post('/trash', ah(async (req, res) => {
    const user = req.user;
    const sm = svc.shareMap(user);
    const items = parseItems(req.body.items);
    const t = T();
    const names = [];
    db.tx(() => {
      for (const { type, id } of items) {
        const { it } = loadItem(user, type, id, sm, { minLevel: L.EDIT });
        db.update(type === 'folder' ? 'drive_folders' : 'drive_files', it.id, { deleted_at: t, deleted_by: user.id });
        names.push(`${typeLabel(type)} "${it.name}"`);
      }
    });
    audit.log(req, 'drive.trash', 'drive', null, `Chuyển vào thùng rác: ${names.join(', ')}`.slice(0, 500), { items });
    res.json({ ok: true, count: names.length });
  }));

  r.post('/restore', ah(async (req, res) => {
    const user = req.user;
    const sm = svc.shareMap(user);
    const items = parseItems(req.body.items);
    const t = T();
    const names = [];
    db.tx(() => {
      for (const { type, id } of items) {
        const it = svc.getItem(type, id);
        if (!it || !it.deleted_at) throw notFound(`Không tìm thấy ${typeLabel(type)} trong thùng rác`);
        if (!svc.canRestore(user, type, it, sm)) throw forbidden(NO_RIGHT); // không kèm tên mục
        const parentCol = type === 'folder' ? 'parent_id' : 'folder_id';
        let parentId = it[parentCol] || null;
        if (parentId) {
          const pf = svc.getFolder(parentId);
          if (!pf || svc.access(user, 'folder', pf, sm).trashed) parentId = null; // thư mục cha không còn → khôi phục về gốc không gian
        }
        const c = { space: it.space, owner_id: it.owner_id, department_id: it.department_id, folder_id: parentId };
        const name = svc.uniqueName(c, it.name, { type, excludeId: it.id });
        db.update(type === 'folder' ? 'drive_folders' : 'drive_files', it.id, { deleted_at: null, deleted_by: null, [parentCol]: parentId, name, updated_by: user.id, updated_at: t });
        names.push(`${typeLabel(type)} "${it.name}"`);
      }
    });
    audit.log(req, 'drive.restore', 'drive', null, `Khôi phục từ thùng rác: ${names.join(', ')}`.slice(0, 500), { items });
    res.json({ ok: true, count: names.length });
  }));

  r.post('/purge', ah(async (req, res) => {
    const user = req.user;
    const sm = svc.shareMap(user);
    let items;
    if (req.body.all === true) {
      const tr = svc.trashItems(user, sm);
      items = [...tr.folders, ...tr.files].filter((x) => x.can.purge).map((x) => ({ type: x.type, id: x.id }));
    } else {
      items = parseItems(req.body.items);
      for (const { type, id } of items) {
        const it = svc.getItem(type, id);
        if (!it) throw notFound(`Không tìm thấy ${typeLabel(type)}`);
        // Kiểm quyền TRƯỚC (theo quyền hiện tại), lời lỗi không kèm tên mục; tên chỉ xuất hiện với người được xóa vĩnh viễn.
        if (!svc.canPurge(user, it, svc.access(user, type, it, sm).level)) throw forbidden(NO_RIGHT);
        if (!it.deleted_at) throw badRequest(`"${it.name}" chưa ở thùng rác — hãy xóa vào thùng rác trước`);
      }
    }
    if (!items.length) return res.json({ ok: true, count: 0 });
    const names = items.map(({ type, id }) => { const it = svc.getItem(type, id); return it ? `${typeLabel(type)} "${it.name}"` : null; }).filter(Boolean);
    const n = svc.purge(items, user.id);
    audit.log(req, 'drive.purge', 'drive', null, `Xóa vĩnh viễn: ${names.join(', ')} (${n} tệp trên máy chủ)`.slice(0, 500), { items });
    res.json({ ok: true, count: items.length, files: n });
  }));

  // ------------------------------------------------------------ CHIA SẺ
  const targetName = (s) => (s.target_type === 'user' ? svc.nameOf(s.target_id) : svc.deptName(s.target_id));
  r.get('/shares', (req, res) => {
    const user = req.user;
    const type = req.query.item_type === 'folder' ? 'folder' : 'file';
    const { it, a } = loadItem(user, type, toInt(req.query.item_id), svc.shareMap(user), { minLevel: L.MANAGE });
    const SQL = `SELECT s.*, u.full_name AS created_by_name FROM drive_shares s LEFT JOIN users u ON u.id = s.created_by`;
    const direct = db.all(`${SQL} WHERE s.item_type = ? AND s.item_id = ? ORDER BY s.target_type DESC, s.id`, type, it.id)
      .map((s) => ({ ...s, target_name: targetName(s) }));
    const ancestors = type === 'folder' ? a.chain.slice(1) : a.chain;
    const inherited = [];
    for (const f of ancestors) {
      for (const s of db.all(`${SQL} WHERE s.item_type = 'folder' AND s.item_id = ? ORDER BY s.id`, f.id)) {
        inherited.push({ ...s, target_name: targetName(s), from_folder_id: f.id, from_folder_name: f.name });
      }
    }
    res.json({ item: { type, id: it.id, name: it.name, space: it.space, owner_id: it.owner_id, department_id: it.department_id }, direct, inherited });
  });

  r.post('/shares', ah(async (req, res) => {
    const user = req.user;
    const data = validate(req.body, {
      item_type: { type: 'enum', values: ['folder', 'file'], required: true }, item_id: { type: 'int', required: true },
      user_ids: { type: 'array', of: 'int' }, dept_ids: { type: 'array', of: 'int' },
      permission: { type: 'enum', values: ['view', 'edit'], required: true, label: 'Quyền' },
    });
    const { it } = loadItem(user, data.item_type, data.item_id, svc.shareMap(user), { minLevel: L.MANAGE });
    const userIds = [...new Set(data.user_ids || [])].filter((id) => id !== user.id && !(it.space === 'my' && id === it.owner_id));
    const deptIds = [...new Set(data.dept_ids || [])];
    if (!userIds.length && !deptIds.length) throw badRequest('Chọn người dùng hoặc phòng ban để chia sẻ');
    const okUsers = userIds.length ? db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND id IN (${ph(userIds)})`, ...userIds).map((x) => x.id) : [];
    const okDepts = deptIds.length ? db.all(`SELECT id FROM departments WHERE deleted_at IS NULL AND id IN (${ph(deptIds)})`, ...deptIds).map((x) => x.id) : [];
    if (okUsers.length !== userIds.length || okDepts.length !== deptIds.length) throw badRequest('Người dùng hoặc phòng ban không hợp lệ');
    const t = T();
    db.tx(() => {
      const up = (tt, tid) => db.run(`INSERT INTO drive_shares (item_type, item_id, target_type, target_id, permission, created_by, created_at, updated_at)
                                      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                                      ON CONFLICT(item_type, item_id, target_type, target_id) DO UPDATE SET permission = excluded.permission, updated_at = excluded.updated_at`,
      data.item_type, it.id, tt, tid, data.permission, user.id, t, t);
      okUsers.forEach((id) => up('user', id));
      okDepts.forEach((id) => up('dept', id));
    });
    // Thông báo: người được chia sẻ + thành viên các phòng được chia sẻ
    const deptMembers = okDepts.length
      ? db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND department_id IN (${ph([...rbac.withDescendants(okDepts)])})`, ...rbac.withDescendants(okDepts)).map((x) => x.id)
      : [];
    const permLabel = data.permission === 'edit' ? 'Chỉnh sửa' : 'Xem';
    notify.send([...okUsers, ...deptMembers], {
      type: 'drive.share', title: `${user.full_name} đã chia sẻ ${typeLabel(data.item_type)} với bạn: ${it.name}`, body: `Quyền: ${permLabel}`,
      link: data.item_type === 'folder' ? `/drive?folder=${it.id}` : `/drive?space=shared&file=${it.id}`,
      entity: data.item_type === 'file' ? 'drive_file' : null, entityId: data.item_type === 'file' ? it.id : null, actorId: user.id,
    });
    const who = [...okUsers.map((id) => svc.nameOf(id)), ...okDepts.map((id) => svc.deptName(id))].join(', ');
    audit.log(req, 'drive.share', data.item_type === 'folder' ? 'drive_folder' : 'drive_file', it.id,
      `Chia sẻ ${typeLabel(data.item_type)} "${it.name}" (quyền ${permLabel}) cho: ${who}`.slice(0, 500), { user_ids: okUsers, dept_ids: okDepts, permission: data.permission });
    res.json({ ok: true, count: okUsers.length + okDepts.length });
  }));

  const loadShare = (req) => {
    const s = db.get('SELECT * FROM drive_shares WHERE id = ?', toInt(req.params.sid));
    if (!s) throw notFound('Không tìm thấy lượt chia sẻ');
    const { it } = loadItem(req.user, s.item_type, s.item_id, svc.shareMap(req.user), { minLevel: L.MANAGE, allowTrashed: true });
    return { s, it };
  };
  r.put('/shares/:sid', ah(async (req, res) => {
    const { s, it } = loadShare(req);
    const { permission } = validate(req.body, { permission: { type: 'enum', values: ['view', 'edit'], required: true, label: 'Quyền' } });
    db.run('UPDATE drive_shares SET permission = ?, updated_at = ? WHERE id = ?', permission, T(), s.id);
    audit.log(req, 'drive.share.update', s.item_type === 'folder' ? 'drive_folder' : 'drive_file', it.id,
      `Đổi quyền chia sẻ "${it.name}" cho ${targetName(s)}: ${permission === 'edit' ? 'Chỉnh sửa' : 'Xem'}`);
    res.json({ ok: true });
  }));
  r.delete('/shares/:sid', ah(async (req, res) => {
    const { s, it } = loadShare(req);
    db.run('DELETE FROM drive_shares WHERE id = ?', s.id);
    audit.log(req, 'drive.unshare', s.item_type === 'folder' ? 'drive_folder' : 'drive_file', it.id, `Ngừng chia sẻ "${it.name}" với ${targetName(s)}`);
    res.json({ ok: true });
  }));
}
