'use strict';
/**
 * Module BẢNG DỮ LIỆU (tương đương Base Table, tự xây dựng):
 *  - Bảng: tên, mô tả, người quản lý chính; vai trò Quản lý / Biên tập / Xem gán cho người hoặc phòng (kể cả phòng con).
 *  - Cột: văn bản, văn bản dài, số, tiền, ngày, chọn một, chọn nhiều, ô đánh dấu, người dùng, tệp, công thức (bộ tính an toàn,
 *    không eval), liên kết bảng khác (chọn bản ghi, hiển thị cột tra cứu). Cột "Tên" không xóa được, luôn bắt buộc.
 *    Giới hạn 100 cột, 40.000 bản ghi mỗi bảng.
 *  - Bản ghi: thêm, sửa (cả sửa trực tiếp trên ô), xóa vào thùng rác, khôi phục; lọc nhiều điều kiện (VÀ/HOẶC), sắp xếp, tìm,
 *    phân trang; chế độ xem Bảng và Kanban (theo cột chọn một), lưu chế độ xem; nhập Excel/dán có ánh xạ cột và xem trước;
 *    xuất Excel; nhật ký sửa từng bản ghi; bình luận, tệp đính kèm theo bản ghi.
 *  - Biểu mẫu công khai: /form.html?f=<mã bí mật> (xem publicforms.js); toàn hệ thống mặc định TẮT.
 *  - Dịch vụ cho module khác: ctx.tablesService = { list(user?), options(tableId, q, user?), getRecord(tableId, id),
 *    createRecord(tableId, data, user), canViewTable, canEditTable, columns }; HTTP GET /api/tables/:id/options?q=.
 *  - Sự kiện: tables.record.created { id, type, table_id, table_name, title, actor_id, source }.
 */
const { makeService, PERM } = require('./service');
const { buildRoutes } = require('./routes');
const { buildPublicRoutes } = require('./publicforms');
const { now, unaccent } = require('../../core/http');

let S = null;

module.exports = {
  id: 'tables',
  name: 'Bảng dữ liệu',
  icon: 'database',
  order: 60,
  nav: [{ path: '/tables', label: 'Bảng dữ liệu', icon: 'database', order: 60 }],
  permissions: [
    { code: PERM.create, name: 'Tạo bảng dữ liệu mới' },
    { code: PERM.forms, name: 'Tạo biểu mẫu công khai thu thập dữ liệu vào bảng (khi quản trị đã bật chức năng)' },
    { code: PERM.manageAll, name: 'Quản lý toàn bộ bảng dữ liệu của cơ quan (xem, sửa cấu trúc, phân quyền mọi bảng)' },
  ],
  roleDefaults: {
    director: [PERM.create, PERM.forms],
    manager: [PERM.create, PERM.forms],
    hr: [PERM.create],
    clerk: [PERM.create, PERM.forms],
    staff: [PERM.create],
  },

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS tbl_tables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT,
  owner_id INTEGER,                                  -- người quản lý chính (luôn có vai trò Quản lý)
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_tbl_tables_owner ON tbl_tables(owner_id);

CREATE TABLE IF NOT EXISTS tbl_members (
  table_id INTEGER NOT NULL, kind TEXT NOT NULL,     -- user | dept
  ref_id INTEGER NOT NULL, role TEXT NOT NULL,       -- manager | editor | viewer
  PRIMARY KEY (table_id, kind, ref_id));
CREATE INDEX IF NOT EXISTS idx_tbl_members_ref ON tbl_members(kind, ref_id);

CREATE TABLE IF NOT EXISTS tbl_columns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL,
  name TEXT NOT NULL, type TEXT NOT NULL, required INTEGER NOT NULL DEFAULT 0, is_primary INTEGER NOT NULL DEFAULT 0,
  options TEXT NOT NULL DEFAULT '{}',                -- lựa chọn, công thức ({#id}), bảng liên kết, cột tra cứu, số chữ số thập phân…
  description TEXT, hidden INTEGER NOT NULL DEFAULT 0, width INTEGER, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tbl_columns_table ON tbl_columns(table_id, deleted_at);

CREATE TABLE IF NOT EXISTS tbl_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL, seq INTEGER,
  data TEXT NOT NULL DEFAULT '{}',                   -- { "c<id cột>": giá trị }
  sdata TEXT NOT NULL DEFAULT '{}',                  -- văn bản không dấu theo cột (lọc "chứa", sắp xếp)
  search_text TEXT, label TEXT,
  source TEXT, form_id INTEGER,                      -- app | import | form | automation | service
  created_by INTEGER, updated_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_tbl_records_table ON tbl_records(table_id, deleted_at, id);
CREATE INDEX IF NOT EXISTS idx_tbl_records_form ON tbl_records(form_id);

CREATE TABLE IF NOT EXISTS tbl_record_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, record_id INTEGER NOT NULL, table_id INTEGER, user_id INTEGER,
  action TEXT NOT NULL, changes TEXT, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tbl_hist_record ON tbl_record_history(record_id);

CREATE TABLE IF NOT EXISTS tbl_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL, name TEXT NOT NULL,
  shared INTEGER NOT NULL DEFAULT 0, config TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tbl_views_table ON tbl_views(table_id);

CREATE TABLE IF NOT EXISTS tbl_forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL,
  token TEXT NOT NULL, name TEXT NOT NULL, intro TEXT, thanks TEXT,
  fields TEXT NOT NULL DEFAULT '[]',                 -- [{ col_id, label, required, help }]
  enabled INTEGER NOT NULL DEFAULT 1, submissions INTEGER NOT NULL DEFAULT 0, last_submit_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tbl_forms_token ON tbl_forms(token);
CREATE INDEX IF NOT EXISTS idx_tbl_forms_table ON tbl_forms(table_id);
`,
  }],

  init(ctx) {
    S = makeService(ctx);
    ctx.tablesService = S.publicApi;
    ctx.tablesInternal = S;
    if (ctx.settings.get('tables.public_forms_enabled', null) === null) ctx.settings.set('tables.public_forms_enabled', false);
    const recTable = (id) => { const r = ctx.db.get('SELECT table_id FROM tbl_records WHERE id = ?', id); return r ? S.getTable(r.table_id) : null; };
    ctx.entities.register('tables_record', {
      canView: (user, id) => S.canView(user, recTable(id)),
      canComment: (user, id) => S.canView(user, recTable(id)),
      canAttach: (user, id) => S.canEdit(user, recTable(id)),
      canDeleteFile: (user, id) => S.canEdit(user, recTable(id)),
      title: (id) => { const r = ctx.db.get('SELECT r.label, r.seq, t.name FROM tbl_records r JOIN tbl_tables t ON t.id = r.table_id WHERE r.id = ?', id); return r ? `${r.name}: ${r.label || `bản ghi ${r.seq}`}` : 'Bản ghi bảng dữ liệu'; },
      link: (id) => { const r = ctx.db.get('SELECT table_id FROM tbl_records WHERE id = ?', id); return r ? `/tables/${r.table_id}?record=${id}` : '/tables'; },
      watchers: (id) => { const r = ctx.db.get('SELECT created_by, updated_by FROM tbl_records WHERE id = ?', id); return r ? [r.created_by, r.updated_by].filter(Boolean) : []; },
    });
    // Thùng rác: tự xóa vĩnh viễn bản ghi đã xóa quá 90 ngày (cấu hình 'tables.trash_days')
    ctx.scheduler.daily('tables.purge_trash', '02:50', () => {
      const days = Math.max(7, Number(ctx.settings.get('tables.trash_days', 90)) || 90);
      const cut = now(new Date(Date.now() - days * 86400000));
      const rows = ctx.db.all('SELECT id FROM tbl_records WHERE deleted_at IS NOT NULL AND deleted_at < ?', cut);
      ctx.db.tx(() => {
        for (const r of rows) {
          ctx.db.run(`UPDATE files SET deleted_at = ? WHERE entity = 'tables_record' AND entity_id = ? AND deleted_at IS NULL`, now(), r.id);
          ctx.db.run('DELETE FROM tbl_record_history WHERE record_id = ?', r.id);
          ctx.db.run('DELETE FROM tbl_records WHERE id = ?', r.id);
        }
      });
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx, S); },
  publicRoutes(r, ctx) { buildPublicRoutes(r, ctx, S); },

  summary(ctx, user) {
    if (!S) return null;
    const v = S.visibleWhere(user);
    const since = now(new Date(Date.now() - 7 * 86400000));
    const rows = ctx.db.all(`SELECT t.id, t.name, t.owner_id, (SELECT COUNT(*) FROM tbl_records r WHERE r.table_id = t.id AND r.deleted_at IS NULL AND r.source = 'form' AND r.created_at >= ?) AS n
                             FROM tbl_tables t WHERE t.deleted_at IS NULL AND ${v.where}`, since, ...v.params)
      .filter((t) => t.n > 0 && S.canManage(user, t));
    if (!rows.length) return null;
    const total = rows.reduce((s, t) => s + t.n, 0);
    return {
      cards: [{ label: 'Phản hồi biểu mẫu công khai trong 7 ngày', value: total, link: '/tables', tone: 'cyan', icon: 'database', kind: 'info' }],
      lists: [{
        title: 'Phản hồi biểu mẫu mới', link: '/tables', icon: 'database', emptyText: 'Không có phản hồi mới',
        items: rows.slice(0, 6).map((t) => ({ title: t.name, subtitle: `${t.n} phản hồi trong 7 ngày`, link: `/tables/${t.id}` })),
      }],
    };
  },

  search(ctx, user, q) {
    if (!S) return [];
    const v = S.visibleWhere(user);
    const nq = unaccent(q).trim();
    if (!nq) return [];
    const tables = ctx.db.all(`SELECT t.id, t.name, t.description FROM tbl_tables t WHERE t.deleted_at IS NULL AND ${v.where}`, ...v.params);
    const out = tables.filter((t) => unaccent(`${t.name} ${t.description || ''}`).includes(nq)).slice(0, 5)
      .map((t) => ({ type: 'Bảng dữ liệu', title: t.name, subtitle: t.description || '', link: `/tables/${t.id}` }));
    if (tables.length) {
      const names = new Map(tables.map((t) => [t.id, t.name]));
      const like = `%${nq.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      // Bảng có cột liên kết mà người tìm không xem được bảng nguồn: tìm riêng từng bảng, không so khớp trên nhãn bản ghi nguồn.
      const allIds = tables.map((t) => t.id);
      const linkCols = ctx.db.all(`SELECT * FROM tbl_columns WHERE deleted_at IS NULL AND type = 'link' AND table_id IN (${allIds.map(() => '?').join(',')})`, ...allIds).map(S.decodeCol);
      const hiddenLinks = S.hiddenLinkIds(user, linkCols);
      const restricted = new Set(linkCols.filter((c) => hiddenLinks.has(c.id)).map((c) => c.table_id));
      const ids = allIds.filter((id) => !restricted.has(id));
      let hits = ids.length ? ctx.db.all(`SELECT id, table_id, seq, label FROM tbl_records WHERE deleted_at IS NULL AND table_id IN (${ids.map(() => '?').join(',')})
                                  AND search_text LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 8`, ...ids, like) : [];
      for (const tid of restricted) {
        const word = S.searchWordSql(S.columnsOf(tid), hiddenLinks);
        hits = hits.concat(ctx.db.all(`SELECT r.id, r.table_id, r.seq, r.label FROM tbl_records r WHERE r.deleted_at IS NULL AND r.table_id = ? AND ${word.sql}
                                       ORDER BY r.id DESC LIMIT 8`, tid, ...Array(word.n).fill(like)));
      }
      if (restricted.size) hits = hits.sort((a, b) => b.id - a.id).slice(0, 8);
      for (const r of hits) {
        out.push({ type: 'Bản ghi bảng dữ liệu', title: r.label || `Bản ghi ${r.seq}`, subtitle: names.get(r.table_id), link: `/tables/${r.table_id}?record=${r.id}` });
      }
    }
    return out;
  },

  /** Bàn giao khi nhân sự nghỉ/điều chuyển: chuyển quyền quản lý chính và vai trò được gán theo người. */
  handover: async (ctx, { from, to, dryRun }) => {
    const owned = ctx.db.all('SELECT id FROM tbl_tables WHERE owner_id = ? AND deleted_at IS NULL', from);
    const member = ctx.db.all(`SELECT table_id, role FROM tbl_members WHERE kind = 'user' AND ref_id = ?`, from);
    if (!dryRun) {
      ctx.db.tx(() => {
        ctx.db.run('UPDATE tbl_tables SET owner_id = ?, updated_at = ? WHERE owner_id = ? AND deleted_at IS NULL', to, now(), from);
        for (const m of member) {
          const cur = ctx.db.get(`SELECT role FROM tbl_members WHERE table_id = ? AND kind = 'user' AND ref_id = ?`, m.table_id, to);
          const rank = { viewer: 1, editor: 2, manager: 3 };
          if (!cur) ctx.db.run(`INSERT INTO tbl_members (table_id, kind, ref_id, role) VALUES (?, 'user', ?, ?)`, m.table_id, to, m.role);
          else if (rank[m.role] > rank[cur.role]) ctx.db.run(`UPDATE tbl_members SET role = ? WHERE table_id = ? AND kind = 'user' AND ref_id = ?`, m.role, m.table_id, to);
        }
        ctx.db.run(`DELETE FROM tbl_members WHERE kind = 'user' AND ref_id = ?`, from);
      });
    }
    return { label: 'Bảng dữ liệu (quản lý chính, vai trò được gán)', count: owned.length + member.length };
  },
};
