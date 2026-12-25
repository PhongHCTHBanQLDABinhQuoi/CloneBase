'use strict';
/**
 * Mở rộng module TÀI LIỆU (đợt 3):
 *  - Hạn mức dung lượng theo người (Tài liệu của tôi) và theo phòng (Tài liệu phòng): mặc định cấu hình được,
 *    đặt riêng từng người/phòng; chặn tải lên, tạo phiên bản, di chuyển, sao chép, lưu tài liệu khi vượt hạn mức.
 *  - "Tài liệu soạn thảo": nội dung HTML làm sạch phía máy chủ (danh sách trắng), tự lưu, lịch sử phiên bản và khôi phục,
 *    khóa mềm khi người khác đang sửa (có thời hạn), xuất .docx, in qua trình duyệt.
 *  - Sửa trực tiếp tệp .txt, .md, .csv (mỗi lần lưu là một phiên bản mới).
 *  - Sao chép thư mục/tệp (sao chép cả cây), mục Yêu thích, mục Mới xem gần đây.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, HttpError } = require('../../core/http');
const { sanitizeHtml, htmlToText } = require('./html-sanitize');
const { buildDocx } = require('./docx-export');

const QUOTA_DEF = { user: 2048, dept: 20480 }; // MB — mặc định, cấu hình tại drive.quota.user_mb / drive.quota.dept_mb
const MB = 1024 * 1024;
const DOC_MAX = 2 * MB;        // nội dung một tài liệu soạn thảo
const TEXT_MAX = 2 * MB;       // tệp văn bản sửa trực tiếp
const TEXT_EXT = { '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv' };
const COPY_MAX_ITEMS = 2000;
const RECENT_KEEP = 200;
const ph = (arr) => arr.map(() => '?').join(',');
const extOf = (name) => { const i = String(name || '').lastIndexOf('.'); return i > 0 ? String(name).slice(i).toLowerCase() : ''; };
const fmtSize = (b) => { b = Number(b) || 0; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(i ? 1 : 0).replace('.', ',')} ${u[i]}`; };

function makeExtra(ctx, svc, { PERM, L }) {
  const { db, settings, rbac } = ctx;

  // ================================================================ HẠN MỨC DUNG LƯỢNG
  const defaultMb = (scope) => {
    const v = Number(settings.get(`drive.quota.${scope}_mb`, QUOTA_DEF[scope]));
    return Number.isFinite(v) && v >= 0 ? v : QUOTA_DEF[scope];
  };
  function quotaMb(scope, id) {
    const o = db.get('SELECT quota_mb FROM drive_quotas WHERE scope = ? AND target_id = ?', scope, id);
    return o && o.quota_mb !== null && o.quota_mb !== undefined ? o.quota_mb : defaultMb(scope);
  }
  /** Điều kiện SQL theo phạm vi hạn mức (alias df). */
  const scopeCond = (scope) => (scope === 'user' ? `df.space = 'my' AND df.owner_id = ?` : `df.space = 'dept' AND df.department_id = ?`);
  /** Dung lượng đã dùng (byte), gồm mọi phiên bản và mục trong thùng rác (chưa xóa vĩnh viễn). */
  function usedBytes(scope, id) {
    const c = scopeCond(scope);
    const files = db.value(`SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.deleted_at IS NULL AND f.id IN (
                              SELECT v.file_id FROM drive_versions v JOIN drive_files df ON df.id = v.drive_file_id WHERE ${c})`, id) || 0;
    const docs = db.value(`SELECT COALESCE(SUM(df.size), 0) FROM drive_files df WHERE df.kind = 'doc' AND ${c}`, id) || 0;
    const docVers = db.value(`SELECT COALESCE(SUM(dv.size), 0) FROM drive_doc_versions dv JOIN drive_files df ON df.id = dv.drive_file_id WHERE ${c}`, id) || 0;
    return files + docs + docVers;
  }
  const scopeOf = (c) => (c.space === 'my' ? { scope: 'user', id: c.owner_id } : c.space === 'dept' ? { scope: 'dept', id: c.department_id } : null);
  function quotaInfo(scope, id) {
    const q = quotaMb(scope, id);
    const used = usedBytes(scope, id);
    return { scope, id, quota_mb: q, quota_bytes: q ? q * MB : 0, used, unlimited: !q, pct: q ? Math.min(100, Math.round((used / (q * MB)) * 1000) / 10) : 0 };
  }
  /** Ném lỗi 413 nếu thêm addBytes vào vị trí c làm vượt hạn mức. Không gian chung cơ quan không giới hạn. */
  function checkQuota(c, addBytes) {
    const s = scopeOf(c);
    if (!s || !s.id || !(addBytes > 0)) return;
    const q = quotaMb(s.scope, s.id);
    if (!q) return;
    const used = usedBytes(s.scope, s.id);
    if (used + addBytes > q * MB) {
      const where = s.scope === 'user' ? (c.owner_id ? `Tài liệu của ${svc.nameOf(c.owner_id)}` : 'Tài liệu của tôi') : `Tài liệu phòng ${svc.deptName(s.id)}`;
      throw new HttpError(413, `Vượt hạn mức dung lượng của ${where}: đã dùng ${fmtSize(used)} trên ${fmtSize(q * MB)}, cần thêm ${fmtSize(addBytes)}. Hãy dọn bớt tài liệu (kể cả thùng rác) hoặc đề nghị quản trị nâng hạn mức.`);
    }
  }
  /** Dung lượng của một mục (thư mục: cả cây; tệp: mọi phiên bản). */
  function itemBytes(type, id) {
    const fileIds = type === 'folder'
      ? db.all(`SELECT id FROM drive_files WHERE folder_id IN (${ph(svc.descendantFolderIds(id))})`, ...svc.descendantFolderIds(id)).map((r) => r.id)
      : [id];
    if (!fileIds.length) return 0;
    const a = db.value(`SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.deleted_at IS NULL AND f.id IN (SELECT file_id FROM drive_versions WHERE drive_file_id IN (${ph(fileIds)}))`, ...fileIds) || 0;
    const b = db.value(`SELECT COALESCE(SUM(size), 0) FROM drive_files WHERE kind = 'doc' AND id IN (${ph(fileIds)})`, ...fileIds) || 0;
    const c = db.value(`SELECT COALESCE(SUM(size), 0) FROM drive_doc_versions WHERE drive_file_id IN (${ph(fileIds)})`, ...fileIds) || 0;
    return a + b + c;
  }

  // ================================================================ GẦN ĐÂY, YÊU THÍCH
  function touchRecent(user, type, id) {
    try {
      db.run(`INSERT INTO drive_recent (user_id, item_type, item_id, viewed_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(user_id, item_type, item_id) DO UPDATE SET viewed_at = excluded.viewed_at`, user.id, type, id, now());
      const n = db.value('SELECT COUNT(*) FROM drive_recent WHERE user_id = ?', user.id);
      if (n > RECENT_KEEP + 20) {
        db.run(`DELETE FROM drive_recent WHERE user_id = ? AND rowid NOT IN (SELECT rowid FROM drive_recent WHERE user_id = ? ORDER BY viewed_at DESC LIMIT ?)`, user.id, user.id, RECENT_KEEP);
      }
    } catch (e) { console.error('[drive] recent:', e.message); }
  }
  const favSet = (user) => new Set(db.all('SELECT item_type, item_id FROM drive_favorites WHERE user_id = ?', user.id).map((r) => `${r.item_type}:${r.item_id}`));
  function markFav(user, data) {
    const s = favSet(user);
    for (const it of [...(data.folders || []), ...(data.files || [])]) it.favorite = s.has(`${it.type}:${it.id}`);
    return data;
  }
  /** Danh sách mục từ bảng (yêu thích / gần đây) mà người dùng vẫn xem được, không ở thùng rác. */
  function itemsFrom(user, rows, sm, extraKey) {
    const folders = []; const files = [];
    for (const r of rows) {
      const it = r.item_type === 'folder' ? db.get(`${svc.FOLDER_SQL} WHERE d.id = ?`, r.item_id) : db.get(`${svc.FILE_SQL} WHERE f.id = ?`, r.item_id);
      if (!it) continue;
      const a = svc.access(user, r.item_type, it, sm);
      if (a.trashed || a.level < L.VIEW) continue;
      const o = svc.out(user, r.item_type, it, a.level);
      o.location = svc.location(user, r.item_type, it, sm);
      o.link = svc.linkOf(user, r.item_type, it, sm);
      o[extraKey] = r.at;
      (r.item_type === 'folder' ? folders : files).push(o);
    }
    return { folders, files };
  }
  function favorites(user, sm) {
    const rows = db.all('SELECT item_type, item_id, created_at AS at FROM drive_favorites WHERE user_id = ? ORDER BY created_at DESC LIMIT 500', user.id);
    return markFav(user, itemsFrom(user, rows, sm, 'favorited_at'));
  }
  function recent(user, sm) {
    const rows = db.all('SELECT item_type, item_id, viewed_at AS at FROM drive_recent WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 80', user.id);
    const out = itemsFrom(user, rows, sm, 'viewed_at');
    out.folders = out.folders.slice(0, 50); out.files = out.files.slice(0, 50);
    return markFav(user, out);
  }

  // ================================================================ GHI TỆP VẬT LÝ (bản sao, phiên bản văn bản)
  function newStoredPath() {
    const d = new Date();
    const dir = path.join(ctx.config.uploadDir, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'));
    fs.mkdirSync(dir, { recursive: true });
    const name = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    return { abs: path.join(dir, name), rel: path.relative(ctx.config.uploadDir, path.join(dir, name)).split(path.sep).join('/') };
  }
  /** Ghi nội dung thành bản ghi files mới (chưa gắn thực thể). */
  function writeFileRow(user, originalName, buf, mime) {
    const p = newStoredPath();
    fs.writeFileSync(p.abs, buf);
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const id = db.insert('files', {
      original_name: String(originalName).slice(0, 255), stored_path: p.rel, mime: mime || 'application/octet-stream', size: buf.length,
      sha256: sha, uploaded_by: user.id, entity: null, entity_id: null, created_at: now(),
    });
    return { id, abs: p.abs, size: buf.length };
  }
  /** Sao chép tệp vật lý thành bản ghi files mới. */
  function cloneFileRow(user, fid, created) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fid);
    if (!f) throw badRequest('Tệp nguồn không còn trên máy chủ');
    const src = ctx.files.absPath(f);
    if (!fs.existsSync(src)) throw badRequest(`Tệp "${f.original_name}" đã bị mất trên máy chủ`);
    const p = newStoredPath();
    fs.copyFileSync(src, p.abs);
    created.push(p.abs);
    return db.insert('files', {
      original_name: f.original_name, stored_path: p.rel, mime: f.mime, size: f.size, sha256: f.sha256,
      uploaded_by: user.id, entity: null, entity_id: null, created_at: now(),
    });
  }
  const attachFile = (fid, driveFileId) => db.run(`UPDATE files SET entity = 'drive_file', entity_id = ? WHERE id = ?`, driveFileId, fid);

  // ================================================================ KHÓA MỀM KHI SỬA
  const lockMinutes = () => Math.min(60, Math.max(1, Number(settings.get('drive.lock_minutes', 3)) || 3));
  function lockState(f, user) {
    if (!f.lock_user_id || !f.lock_expires_at || f.lock_expires_at <= now()) return null;
    return { user_id: f.lock_user_id, user_name: svc.nameOf(f.lock_user_id), expires_at: f.lock_expires_at, mine: f.lock_user_id === user.id };
  }
  function acquireLock(user, f) {
    const cur = svc.getFile(f.id);
    const st = lockState(cur, user);
    if (st && !st.mine) throw conflict(`${st.user_name} đang sửa tài liệu này (khóa tự hết hạn lúc ${st.expires_at.slice(11, 16)} nếu không còn thao tác). Bạn đang xem ở chế độ chỉ đọc.`);
    const exp = now(new Date(Date.now() + lockMinutes() * 60000));
    db.run('UPDATE drive_files SET lock_user_id = ?, lock_expires_at = ? WHERE id = ?', user.id, exp, f.id);
    return { user_id: user.id, user_name: user.full_name, expires_at: exp, mine: true };
  }
  function releaseLock(user, f) {
    const cur = svc.getFile(f.id);
    if (cur && cur.lock_user_id === user.id) db.run('UPDATE drive_files SET lock_user_id = NULL, lock_expires_at = NULL WHERE id = ?', f.id);
  }

  // ================================================================ TÀI LIỆU SOẠN THẢO
  const getDoc = (id) => db.get('SELECT * FROM drive_docs WHERE drive_file_id = ?', id);
  const byteLen = (s) => Buffer.byteLength(String(s || ''), 'utf8');
  function lastDocVersion(id) {
    return db.get('SELECT * FROM drive_doc_versions WHERE drive_file_id = ? ORDER BY version DESC, id DESC LIMIT 1', id);
  }
  /** Chụp phiên bản từ nội dung hiện tại (bỏ qua nếu trùng phiên bản gần nhất). */
  function snapshot(fileId, user, note = null, { force = false } = {}) {
    const d = getDoc(fileId);
    if (!d) return null;
    const last = lastDocVersion(fileId);
    if (last && last.html === d.html && !force) return last.version;
    const v = (last ? last.version : 0) + 1;
    db.insert('drive_doc_versions', { drive_file_id: fileId, version: v, html: d.html, size: byteLen(d.html), note: note || null, created_by: user.id, created_at: now() });
    db.run('UPDATE drive_files SET version = ? WHERE id = ?', v, fileId);
    return v;
  }
  function createDoc(user, c, { name, html = '', description = null }) {
    const clean = sanitizeHtml(html);
    if (byteLen(clean) > DOC_MAX) throw badRequest('Nội dung tài liệu vượt quá 2 MB');
    checkQuota(c, byteLen(clean) * 2);
    const t = now();
    const title = svc.uniqueName(c, svc.cleanName(name), { type: 'folder' }); // không thêm đuôi tệp
    const id = db.insert('drive_files', {
      space: c.space, owner_id: c.owner_id, department_id: c.department_id, folder_id: c.folder_id || null, name: title,
      description: description || null, current_file_id: null, version: 1, mime: 'text/html', size: byteLen(clean), kind: 'doc',
      created_by: user.id, created_at: t, updated_by: user.id, updated_at: t,
    });
    db.insert('drive_docs', { drive_file_id: id, html: clean, rev: 1, saved_by: user.id, saved_at: t });
    db.insert('drive_doc_versions', { drive_file_id: id, version: 1, html: clean, size: byteLen(clean), note: 'Tạo tài liệu', created_by: user.id, created_at: t });
    return { id, name: title };
  }

  // ================================================================ SAO CHÉP
  /** Sao chép danh sách mục vào vị trí c. Trả về số thư mục, tệp đã tạo. */
  function copyItems(user, items, c, sm) {
    // Kiểm tra quyền xem nguồn, đếm số lượng và dung lượng (chỉ phiên bản hiện hành)
    let total = 0; let count = 0;
    const plan = [];
    for (const { type, id } of items) {
      const it = svc.getItem(type, id);
      if (!it) throw notFound(`Không tìm thấy ${type === 'folder' ? 'thư mục' : 'tệp'}`);
      const a = svc.access(user, type, it, sm);
      if (a.level < L.VIEW) throw forbidden('Bạn không có quyền với mục đã chọn'); // không kèm tên mục
      if (a.trashed) throw badRequest(`"${it.name}" đang ở thùng rác`);
      if (type === 'folder') {
        if (c.folder_id && svc.descendantFolderIds(it.id).includes(c.folder_id)) throw badRequest(`Không thể sao chép thư mục "${it.name}" vào chính nó hoặc thư mục con của nó`);
        const ids = svc.descendantFolderIds(it.id);
        const live = db.all(`SELECT id FROM drive_folders WHERE id IN (${ph(ids)}) AND deleted_at IS NULL`, ...ids).map((r) => r.id);
        count += live.length;
        const fl = live.length ? db.all(`SELECT id, kind, size, current_file_id FROM drive_files WHERE deleted_at IS NULL AND folder_id IN (${ph(live)})`, ...live) : [];
        count += fl.length;
        for (const f of fl) total += f.kind === 'doc' ? f.size * 2 : (db.value('SELECT size FROM files WHERE id = ?', f.current_file_id) || 0);
      } else {
        count += 1;
        total += it.kind === 'doc' ? it.size * 2 : (db.value('SELECT size FROM files WHERE id = ?', it.current_file_id) || 0);
      }
      plan.push({ type, it });
    }
    if (count > COPY_MAX_ITEMS) throw badRequest(`Mỗi lần sao chép tối đa ${COPY_MAX_ITEMS} mục (đang chọn ${count} mục)`);
    checkQuota(c, total);
    const created = [];
    let nFolders = 0; let nFiles = 0;
    const t = now();
    const copyFile = (src, dest) => {
      const name = svc.uniqueName(dest, src.name, { type: src.kind === 'doc' ? 'folder' : 'file' });
      const base = {
        space: dest.space, owner_id: dest.owner_id, department_id: dest.department_id, folder_id: dest.folder_id || null, name,
        description: src.description, version: 1, mime: src.mime, size: src.size, kind: src.kind || 'file',
        created_by: user.id, created_at: t, updated_by: user.id, updated_at: t,
      };
      if (src.kind === 'doc') {
        const d = getDoc(src.id) || { html: '' };
        const id = db.insert('drive_files', { ...base, current_file_id: null });
        db.insert('drive_docs', { drive_file_id: id, html: d.html, rev: 1, saved_by: user.id, saved_at: t });
        db.insert('drive_doc_versions', { drive_file_id: id, version: 1, html: d.html, size: byteLen(d.html), note: `Sao chép từ "${src.name}"`, created_by: user.id, created_at: t });
      } else {
        const fid = cloneFileRow(user, src.current_file_id, created);
        const fr = db.get('SELECT original_name, size, mime FROM files WHERE id = ?', fid);
        const id = db.insert('drive_files', { ...base, current_file_id: fid, size: fr.size, mime: fr.mime });
        db.insert('drive_versions', { drive_file_id: id, version: 1, file_id: fid, name: fr.original_name, size: fr.size, mime: fr.mime, note: `Sao chép từ "${src.name}"`, created_by: user.id, created_at: t });
        attachFile(fid, id);
      }
      nFiles++;
    };
    const copyFolder = (src, dest) => {
      const name = svc.uniqueName(dest, src.name, { type: 'folder' });
      const id = db.insert('drive_folders', {
        space: dest.space, owner_id: dest.owner_id, department_id: dest.department_id, parent_id: dest.folder_id || null, name,
        description: src.description, created_by: user.id, created_at: t, updated_by: user.id, updated_at: t,
      });
      nFolders++;
      const inner = { space: dest.space, owner_id: dest.owner_id, department_id: dest.department_id, folder_id: id };
      for (const f of db.all('SELECT * FROM drive_files WHERE folder_id = ? AND deleted_at IS NULL ORDER BY name', src.id)) copyFile(f, inner);
      for (const d of db.all('SELECT * FROM drive_folders WHERE parent_id = ? AND deleted_at IS NULL ORDER BY name', src.id)) copyFolder(d, inner);
    };
    try {
      db.tx(() => {
        for (const { type, it } of plan) { if (type === 'folder') copyFolder(it, c); else copyFile(it, c); }
      });
    } catch (e) {
      for (const p of created) { try { fs.unlinkSync(p); } catch (_) { /* bỏ qua */ } }
      throw e;
    }
    return { folders: nFolders, files: nFiles, bytes: total };
  }

  // ================================================================ ROUTES
  function buildRoutes(r) {
    const { audit } = ctx;
    const T = () => now();
    const loadFile = (user, id, minLevel = L.VIEW) => {
      const sm = svc.shareMap(user);
      const it = svc.getFile(id);
      if (!it) throw notFound('Không tìm thấy tệp');
      const a = svc.access(user, 'file', it, sm);
      if (a.level < L.VIEW) throw forbidden('Bạn không có quyền truy cập tệp này');
      if (a.trashed) throw badRequest('Tệp đang ở thùng rác');
      if (a.level < minLevel) throw forbidden(`Bạn không có quyền chỉnh sửa "${it.name}"`);
      return { it, a, sm };
    };
    const loadDoc = (user, id, minLevel = L.VIEW) => {
      const x = loadFile(user, id, minLevel);
      if (x.it.kind !== 'doc') throw badRequest('Mục này không phải tài liệu soạn thảo');
      return x;
    };
    const quotaManager = (user) => rbac.can(user, PERM.quota);

    // ------------------------------------------------------------ Hạn mức
    r.get('/quota', (req, res) => {
      const user = req.user;
      res.json({
        user: quotaInfo('user', user.id),
        depts: svc.accessibleDepts(user).map((d) => ({ ...quotaInfo('dept', d.id), name: d.name, mine: d.id === user.department_id })),
        can_manage: quotaManager(user),
      });
    });
    r.get('/quotas', (req, res) => {
      if (!quotaManager(req.user)) throw forbidden('Bạn không có quyền quản lý hạn mức dung lượng');
      const custom = new Map(db.all('SELECT scope, target_id, quota_mb FROM drive_quotas').map((x) => [`${x.scope}:${x.target_id}`, x.quota_mb]));
      const users = db.all(`SELECT u.id, u.full_name, u.username, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
                            WHERE u.deleted_at IS NULL AND u.status = 'active' ORDER BY d.sort_order, u.sort_order, u.full_name`)
        .map((u) => ({ ...u, ...quotaInfo('user', u.id), custom: custom.has(`user:${u.id}`) }));
      const depts = db.all('SELECT id, name FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name')
        .map((d) => ({ ...d, ...quotaInfo('dept', d.id), custom: custom.has(`dept:${d.id}`) }));
      res.json({ defaults: { user_mb: defaultMb('user'), dept_mb: defaultMb('dept') }, users, depts });
    });
    r.put('/quotas/defaults', ah(async (req, res) => {
      if (!quotaManager(req.user)) throw forbidden('Bạn không có quyền quản lý hạn mức dung lượng');
      const v = validate(req.body, {
        user_mb: { type: 'int', required: true, min: 0, max: 10 * 1024 * 1024, label: 'Hạn mức mặc định mỗi người (MB)' },
        dept_mb: { type: 'int', required: true, min: 0, max: 100 * 1024 * 1024, label: 'Hạn mức mặc định mỗi phòng (MB)' },
      });
      settings.set('drive.quota.user_mb', v.user_mb, req.user.id);
      settings.set('drive.quota.dept_mb', v.dept_mb, req.user.id);
      audit.log(req, 'drive.quota.defaults', 'drive', null, `Đặt hạn mức mặc định: mỗi người ${v.user_mb} MB, mỗi phòng ${v.dept_mb} MB`, v);
      res.json({ ok: true });
    }));
    r.put('/quotas', ah(async (req, res) => {
      if (!quotaManager(req.user)) throw forbidden('Bạn không có quyền quản lý hạn mức dung lượng');
      const v = validate(req.body, {
        scope: { type: 'enum', values: ['user', 'dept'], required: true, label: 'Phạm vi' },
        target_id: { type: 'int', required: true, label: 'Người dùng / phòng' },
        quota_mb: { type: 'int', min: 0, max: 100 * 1024 * 1024, label: 'Hạn mức (MB)' },
      });
      const exists = v.scope === 'user'
        ? db.get('SELECT full_name AS name FROM users WHERE id = ? AND deleted_at IS NULL', v.target_id)
        : db.get('SELECT name FROM departments WHERE id = ? AND deleted_at IS NULL', v.target_id);
      if (!exists) throw badRequest(v.scope === 'user' ? 'Người dùng không tồn tại' : 'Phòng không tồn tại');
      if (v.quota_mb === null || v.quota_mb === undefined) {
        db.run('DELETE FROM drive_quotas WHERE scope = ? AND target_id = ?', v.scope, v.target_id);
      } else {
        db.run(`INSERT INTO drive_quotas (scope, target_id, quota_mb, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(scope, target_id) DO UPDATE SET quota_mb = excluded.quota_mb, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        v.scope, v.target_id, v.quota_mb, req.user.id, T());
      }
      audit.log(req, 'drive.quota.set', 'drive', null, `Hạn mức ${v.scope === 'user' ? 'người dùng' : 'phòng'} ${exists.name}: ${v.quota_mb === null || v.quota_mb === undefined ? 'theo mặc định' : `${v.quota_mb} MB`}`, v);
      res.json(quotaInfo(v.scope, v.target_id));
    }));

    // ------------------------------------------------------------ Yêu thích
    r.post('/favorites', ah(async (req, res) => {
      const v = validate(req.body, { item_type: { type: 'enum', values: ['folder', 'file'], required: true }, item_id: { type: 'int', required: true }, favorite: { type: 'bool' } });
      const it = svc.getItem(v.item_type, v.item_id);
      if (!it) throw notFound('Không tìm thấy tài liệu');
      const a = svc.access(req.user, v.item_type, it);
      if (a.level < L.VIEW) throw forbidden('Bạn không có quyền xem tài liệu này');
      const had = !!db.get('SELECT 1 FROM drive_favorites WHERE user_id = ? AND item_type = ? AND item_id = ?', req.user.id, v.item_type, it.id);
      const want = v.favorite === undefined ? !had : !!v.favorite;
      if (want && !had) db.run('INSERT INTO drive_favorites (user_id, item_type, item_id, created_at) VALUES (?, ?, ?, ?)', req.user.id, v.item_type, it.id, T());
      if (!want && had) db.run('DELETE FROM drive_favorites WHERE user_id = ? AND item_type = ? AND item_id = ?', req.user.id, v.item_type, it.id);
      res.json({ favorite: want });
    }));

    // ------------------------------------------------------------ Sao chép
    r.post('/copy', ah(async (req, res) => {
      const user = req.user;
      const sm = svc.shareMap(user);
      const list = req.body && req.body.items;
      if (!Array.isArray(list) || !list.length) throw badRequest('Chưa chọn tài liệu');
      if (list.length > 200) throw badRequest('Chọn tối đa 200 mục mỗi lần');
      const items = list.map((x) => ({ type: x && ['folder', 'file'].includes(x.type) ? x.type : null, id: toInt(x && x.id) })).filter((x) => x.type && x.id);
      if (!items.length) throw badRequest('Danh sách tài liệu không hợp lệ');
      const c = svc.resolveContainer(user, { folder_id: toInt(req.body.folder_id), space: req.body.space, dept_id: req.body.dept_id }, sm);
      const names = items.map(({ type, id }) => { const it = svc.getItem(type, id); return it ? `${type === 'folder' ? 'thư mục' : 'tệp'} "${it.name}"` : ''; }).filter(Boolean);
      const r2 = copyItems(user, items, c, sm);
      const dest = c.folder ? `${svc.location(user, 'folder', c.folder)} / ${c.folder.name}` : svc.spaceName(user, c);
      audit.log(req, 'drive.copy', 'drive', null, `Sao chép ${names.join(', ')} tới "${dest}" (${r2.folders} thư mục, ${r2.files} tệp)`.slice(0, 500), { items, dest });
      res.json({ ok: true, ...r2 });
    }));

    // ------------------------------------------------------------ Khóa mềm (tài liệu soạn thảo, tệp văn bản)
    r.post('/files/:id/lock', ah(async (req, res) => {
      const { it } = loadFile(req.user, toInt(req.params.id), L.EDIT);
      try { res.json({ lock: acquireLock(req.user, it) }); } catch (e) {
        if (e.status === 409) return res.status(409).json({ error: e.message, lock: lockState(svc.getFile(it.id), req.user) });
        throw e;
      }
    }));
    /** Đưa tệp PDF sang Ký điện tử: chép thành tệp mới chưa gắn thực thể của người gọi (dùng tạo hồ sơ ký). */
    r.post('/files/:id/send-to-esign', ah(async (req, res) => {
      if (!rbac.can(req.user, 'esign.use')) throw forbidden('Bạn không có quyền dùng Ký điện tử');
      const { it } = loadFile(req.user, toInt(req.params.id));
      const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', it.current_file_id);
      if (!f || (f.mime !== 'application/pdf' && !String(f.original_name).toLowerCase().endsWith('.pdf'))) throw badRequest('Chỉ trình ký tệp PDF');
      const created = [];
      const fileId = cloneFileRow(req.user, f.id, created);
      audit.log(req, 'drive.esign.send', 'drive_file', it.id, `Chép tệp "${it.name}" sang Ký điện tử`);
      res.json({ file_id: fileId, name: f.original_name, size: f.size });
    }));
    r.post('/files/:id/unlock', ah(async (req, res) => {
      const it = svc.getFile(toInt(req.params.id));
      if (!it) throw notFound('Không tìm thấy tệp');
      const wasMine = it.lock_user_id === req.user.id;
      releaseLock(req.user, it);
      let version = null;
      // Kết thúc phiên sửa: chụp phiên bản nếu nội dung đã thay đổi
      if (wasMine && it.kind === 'doc') version = snapshot(it.id, req.user, 'Kết thúc phiên soạn thảo');
      res.json({ ok: true, version });
    }));

    // ------------------------------------------------------------ Tài liệu soạn thảo
    r.post('/docs', ah(async (req, res) => {
      const user = req.user;
      const v = validate(req.body, {
        name: { type: 'string', required: true, max: 255, label: 'Tên tài liệu' }, description: { type: 'string', max: 2000 },
        folder_id: { type: 'int' }, space: { type: 'enum', values: ['my', 'dept', 'org'] }, dept_id: { type: 'int' },
        html: { type: 'string', max: DOC_MAX * 1.5, trim: false },
      });
      const c = svc.resolveContainer(user, { folder_id: v.folder_id, space: v.space || 'my', dept_id: v.dept_id });
      const out = db.tx(() => createDoc(user, c, { name: v.name, html: v.html || '', description: v.description }));
      audit.log(req, 'drive.doc.create', 'drive_file', out.id, `Tạo tài liệu soạn thảo "${out.name}" (${c.folder ? c.folder.name : svc.spaceName(user, c)})`);
      res.json(out);
    }));

    r.get('/docs/:id', (req, res) => {
      const user = req.user;
      const { it, a, sm } = loadDoc(user, toInt(req.params.id));
      const d = getDoc(it.id) || { html: '', rev: 0 };
      touchRecent(user, 'file', it.id);
      const row = db.get(`${svc.FILE_SQL} WHERE f.id = ?`, it.id);
      res.json({
        ...svc.out(user, 'file', row, a.level), html: d.html, rev: d.rev, saved_at: d.saved_at, saved_by_name: d.saved_by ? svc.nameOf(d.saved_by) : null,
        lock: lockState(it, user), location: svc.location(user, 'file', it, sm), folder_link: svc.linkOf(user, 'file', it, sm),
        lock_minutes: lockMinutes(), favorite: favSet(user).has(`file:${it.id}`),
      });
    });

    r.put('/docs/:id/content', ah(async (req, res) => {
      const user = req.user;
      const { it } = loadDoc(user, toInt(req.params.id), L.EDIT);
      const v = validate(req.body, { html: { type: 'string', max: DOC_MAX * 1.5, trim: false, label: 'Nội dung' }, rev: { type: 'int', label: 'Phiên lưu' }, release: { type: 'bool' } });
      const lock = acquireLock(user, it);
      const d = getDoc(it.id) || { html: '', rev: 0 };
      if (v.rev !== undefined && v.rev !== null && v.rev !== d.rev && d.saved_by !== user.id) {
        throw conflict(`Tài liệu đã được ${svc.nameOf(d.saved_by)} cập nhật lúc ${String(d.saved_at || '').slice(11, 16)}. Hãy tải lại để xem bản mới nhất.`);
      }
      const clean = sanitizeHtml(v.html || '');
      const size = byteLen(clean);
      if (size > DOC_MAX) throw badRequest('Nội dung tài liệu vượt quá 2 MB');
      const growth = size - (it.size || 0);
      if (growth > 0) checkQuota({ space: it.space, owner_id: it.owner_id, department_id: it.department_id }, growth);
      const t = T();
      let version = null;
      db.tx(() => {
        db.run('UPDATE drive_docs SET html = ?, rev = rev + 1, saved_by = ?, saved_at = ? WHERE drive_file_id = ?', clean, user.id, t, it.id);
        db.update('drive_files', it.id, { size, updated_by: user.id, updated_at: t });
        // Tự tạo phiên bản: lần lưu đầu của người khác hoặc cách phiên bản trước trên 10 phút
        const last = lastDocVersion(it.id);
        const stale = !last || last.created_by !== user.id || (Date.now() - new Date(String(last.created_at).replace(' ', 'T')).getTime()) > 10 * 60000;
        if (stale) version = snapshot(it.id, user, 'Tự lưu');
      });
      // Rời trình soạn: lưu nốt rồi mở khóa, chụp phiên bản kết thúc phiên
      if (v.release) { releaseLock(user, it); version = db.tx(() => snapshot(it.id, user, 'Kết thúc phiên soạn thảo')) || version; }
      const after = getDoc(it.id);
      res.json({ rev: after.rev, saved_at: after.saved_at, size, version, lock: v.release ? null : lock, sanitized: clean !== String(v.html || '') ? clean : undefined });
    }));

    r.post('/docs/:id/versions', ah(async (req, res) => {
      const { it } = loadDoc(req.user, toInt(req.params.id), L.EDIT);
      const v = validate(req.body, { note: { type: 'string', max: 500, label: 'Ghi chú' } });
      const version = db.tx(() => snapshot(it.id, req.user, v.note || 'Lưu phiên bản', { force: true }));
      audit.log(req, 'drive.doc.version', 'drive_file', it.id, `Lưu phiên bản ${version} của tài liệu "${it.name}"`, { note: v.note });
      res.json({ ok: true, version });
    }));
    r.get('/docs/:id/versions', (req, res) => {
      const { it } = loadDoc(req.user, toInt(req.params.id));
      res.json(db.all(`SELECT v.id, v.version, v.size, v.note, v.created_by, v.created_at, u.full_name AS created_by_name
                       FROM drive_doc_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.drive_file_id = ? ORDER BY v.version DESC, v.id DESC`, it.id));
    });
    r.get('/docs/:id/versions/:vid', (req, res) => {
      const { it } = loadDoc(req.user, toInt(req.params.id));
      const v = db.get('SELECT * FROM drive_doc_versions WHERE id = ? AND drive_file_id = ?', toInt(req.params.vid), it.id);
      if (!v) throw notFound('Không tìm thấy phiên bản');
      res.json({ id: v.id, version: v.version, html: sanitizeHtml(v.html), note: v.note, created_at: v.created_at, created_by_name: svc.nameOf(v.created_by) });
    });
    r.post('/docs/:id/versions/:vid/restore', ah(async (req, res) => {
      const user = req.user;
      const { it } = loadDoc(user, toInt(req.params.id), L.EDIT);
      const v = db.get('SELECT * FROM drive_doc_versions WHERE id = ? AND drive_file_id = ?', toInt(req.params.vid), it.id);
      if (!v) throw notFound('Không tìm thấy phiên bản');
      acquireLock(user, it);
      const html = sanitizeHtml(v.html);
      const size = byteLen(html);
      const growth = size * 2 - (it.size || 0);
      if (growth > 0) checkQuota({ space: it.space, owner_id: it.owner_id, department_id: it.department_id }, growth);
      const t = T();
      const version = db.tx(() => {
        db.run('UPDATE drive_docs SET html = ?, rev = rev + 1, saved_by = ?, saved_at = ? WHERE drive_file_id = ?', html, user.id, t, it.id);
        db.update('drive_files', it.id, { size, updated_by: user.id, updated_at: t });
        return snapshot(it.id, user, `Khôi phục từ phiên bản ${v.version}`, { force: true });
      });
      audit.log(req, 'drive.doc.restore', 'drive_file', it.id, `Khôi phục phiên bản ${v.version} của tài liệu "${it.name}" (thành phiên bản ${version})`);
      res.json({ ok: true, version });
    }));
    r.get('/docs/:id/export', (req, res) => {
      const { it } = loadDoc(req.user, toInt(req.params.id));
      const d = getDoc(it.id) || { html: '' };
      const buf = buildDocx(sanitizeHtml(d.html), { title: req.query.title === '1' ? it.name : '' });
      const fname = `${String(it.name).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 150) || 'tai-lieu'}.docx`;
      ctx.audit.log(req, 'drive.doc.export', 'drive_file', it.id, `Xuất Word tài liệu "${it.name}"`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
      res.send(buf);
    });
    r.get('/docs/:id/text', (req, res) => {
      const { it } = loadDoc(req.user, toInt(req.params.id));
      const d = getDoc(it.id) || { html: '' };
      res.json({ text: htmlToText(d.html) });
    });

    // ------------------------------------------------------------ Sửa trực tiếp tệp văn bản (.txt, .md, .csv)
    const textInfo = (it) => {
      const ext = extOf(it.name);
      if (it.kind === 'doc' || !TEXT_EXT[ext]) throw badRequest('Chỉ sửa trực tiếp được tệp .txt, .md, .csv');
      if ((it.size || 0) > TEXT_MAX) throw badRequest('Tệp lớn hơn 2 MB, hãy tải xuống để sửa');
      return { ext, mime: TEXT_EXT[ext] };
    };
    r.get('/files/:id/text', (req, res) => {
      const user = req.user;
      const { it, a } = loadFile(user, toInt(req.params.id));
      textInfo(it);
      const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', it.current_file_id);
      if (!f) throw notFound('Tệp không còn trên máy chủ');
      let buf;
      try { buf = fs.readFileSync(ctx.files.absPath(f)); } catch (_) { throw notFound('Tệp đã bị mất trên máy chủ'); }
      const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
      touchRecent(user, 'file', it.id);
      res.json({
        id: it.id, name: it.name, version: it.version, text: buf.slice(bom ? 3 : 0).toString('utf8'), bom,
        can_edit: a.level >= L.EDIT, lock: lockState(it, user), lock_minutes: lockMinutes(), updated_at: it.updated_at,
      });
    });
    r.put('/files/:id/text', ah(async (req, res) => {
      const user = req.user;
      const { it } = loadFile(user, toInt(req.params.id), L.EDIT);
      const { mime } = textInfo(it);
      const v = validate(req.body, {
        text: { type: 'string', max: TEXT_MAX, trim: false, label: 'Nội dung' }, note: { type: 'string', max: 1000, label: 'Ghi chú' },
        bom: { type: 'bool' }, version: { type: 'int' },
      });
      if (v.version && v.version !== it.version) throw conflict('Tệp đã có phiên bản mới hơn. Hãy tải lại trước khi lưu.');
      acquireLock(user, it);
      // eslint-disable-next-line no-control-regex
      const text = String(v.text || '').replace(/\u0000/g, '');
      const buf = Buffer.concat([v.bom ? Buffer.from([0xef, 0xbb, 0xbf]) : Buffer.alloc(0), Buffer.from(text, 'utf8')]);
      if (buf.length > TEXT_MAX) throw badRequest('Nội dung vượt quá 2 MB');
      checkQuota({ space: it.space, owner_id: it.owner_id, department_id: it.department_id }, buf.length);
      const t = T();
      let written = null;
      try {
        const version = db.tx(() => {
          written = writeFileRow(user, it.name, buf, mime);
          const nv = (db.value('SELECT COALESCE(MAX(version), 0) FROM drive_versions WHERE drive_file_id = ?', it.id) || 0) + 1;
          db.insert('drive_versions', { drive_file_id: it.id, version: nv, file_id: written.id, name: it.name, size: buf.length, mime, note: v.note || 'Sửa trực tiếp', created_by: user.id, created_at: t });
          db.update('drive_files', it.id, { current_file_id: written.id, version: nv, size: buf.length, mime, updated_by: user.id, updated_at: t });
          attachFile(written.id, it.id);
          return nv;
        });
        audit.log(req, 'drive.file.edit_text', 'drive_file', it.id, `Sửa trực tiếp tệp "${it.name}" (phiên bản ${version})`, { note: v.note });
        res.json({ ok: true, version });
      } catch (e) {
        if (written) { try { fs.unlinkSync(written.abs); } catch (_) { /* bỏ qua */ } }
        throw e;
      }
    }));
  }

  return {
    QUOTA_DEF, quotaMb, usedBytes, quotaInfo, checkQuota, itemBytes, touchRecent, favSet, markFav, favorites, recent,
    lockState, acquireLock, releaseLock, snapshot, createDoc, copyItems, buildRoutes, TEXT_EXT, extOf,
  };
}

module.exports = { makeExtra, TEXT_EXT };
