'use strict';
/**
 * Quản lý tệp tin: tải lên (multer, lưu đĩa theo năm/tháng), tải xuống có kiểm tra quyền,
 * gắn tệp vào thực thể. Tệp mới tải lên có entity = NULL (chỉ người tải xem được) cho tới khi được gắn.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { HttpError, now } = require('./http');
const { sniffImage } = require('./security');

const BLOCKED_EXT = new Set(['.exe', '.bat', '.cmd', '.com', '.scr', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh',
  '.msi', '.msp', '.dll', '.cpl', '.hta', '.jar', '.lnk', '.reg', '.sh', '.php', '.asp', '.aspx', '.jsp', '.html', '.htm', '.svg']);
const INLINE_MIME = /^(image\/(png|jpe?g|gif|webp|bmp)|application\/pdf|text\/plain|video\/mp4|audio\/mpeg)$/;

function createFiles({ db, config, entities }) {
  const storage = multer.diskStorage({
    destination(req, file, cb) {
      const d = new Date();
      const dir = path.join(config.uploadDir, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename(req, file, cb) {
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`);
    },
  });
  const upload = multer({
    storage,
    limits: { fileSize: config.uploadMaxMb * 1024 * 1024, files: 20 },
    fileFilter(req, file, cb) {
      // multer giải mã tên tệp theo latin1 — chuyển lại UTF-8 cho tên tiếng Việt
      try { file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8'); } catch (_) { /* giữ nguyên */ }
      const ext = path.extname(file.originalname).toLowerCase();
      if (BLOCKED_EXT.has(ext)) return cb(new HttpError(400, `Không cho phép tải lên tệp có đuôi ${ext}`));
      cb(null, true);
    },
  });

  function hashFile(p) {
    return new Promise((resolve, reject) => {
      const h = crypto.createHash('sha256');
      fs.createReadStream(p).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
    });
  }

  /** Lưu metadata sau khi multer ghi đĩa. */
  async function register(user, file, entity = null, entityId = null) {
    const rel = path.relative(config.uploadDir, file.path).split(path.sep).join('/');
    const sha = await hashFile(file.path);
    const id = db.run(`INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    file.originalname.slice(0, 255), rel, file.mimetype || 'application/octet-stream', file.size, sha, user.id,
    entity, entityId, now()).id;
    return db.get('SELECT id, original_name, mime, size, created_at, entity, entity_id FROM files WHERE id = ?', id);
  }

  /** Gắn các tệp (do người dùng tải lên, chưa gắn) vào một thực thể. */
  function attach(user, fileIds, entity, entityId) {
    const ids = (fileIds || []).map(Number).filter(Number.isInteger);
    if (!ids.length) return 0;
    return db.run(`UPDATE files SET entity = ?, entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL
                   AND id IN (${ids.map(() => '?').join(',')})`, entity, entityId, user.id, ...ids).changes;
  }

  function listFor(entity, entityId) {
    return db.all(`SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name AS uploaded_by_name
                   FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
                   WHERE f.entity = ? AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id`, entity, entityId);
  }

  /**
   * Quyền xem TỆP của một thực thể đã đăng ký. Mặc định = quyền xem thực thể; thực thể khai `canViewFile(user, id)`
   * thì hàm đó quyết định (VD: đơn tố cáo — xem được đơn nhưng không được xem danh tính thì không được mở bản quét;
   * hợp đồng — xem được danh mục nhưng không được xem giá trị thì không được mở bản hợp đồng).
   */
  function canViewFilesOf(user, entity, entityId) {
    const def = entities.get(entity);
    if (def && typeof def.canViewFile === 'function') {
      try { return !!def.canViewFile(user, entityId); } catch (_) { return false; }
    }
    return entities.canView(user, entity, entityId);
  }

  function canAccess(user, f) {
    if (!f || f.deleted_at) return false;
    // Tệp chưa gắn: người tải lên (và quản trị) xem được
    if (!f.entity) return f.uploaded_by === user.id || user.perms.has('*');
    // Tệp đã gắn: quyền theo thực thể sở hữu — KHÔNG cho quản trị vượt quyền (VD: văn bản mật)
    if (f.entity !== 'comment' && f.entity !== 'public' && entities.get(f.entity)) return canViewFilesOf(user, f.entity, f.entity_id);
    if (user.perms.has('*')) return true;
    if (f.uploaded_by === user.id) return true;
    if (f.entity === 'comment') {
      const c = db.get('SELECT entity, entity_id FROM comments WHERE id = ?', f.entity_id);
      return !!c && entities.canView(user, c.entity, c.entity_id);
    }
    if (f.entity === 'public') return true;
    return entities.canView(user, f.entity, f.entity_id);
  }

  function absPath(f) {
    const p = path.resolve(config.uploadDir, f.stored_path);
    if (!p.startsWith(path.resolve(config.uploadDir))) throw new HttpError(400, 'Đường dẫn tệp không hợp lệ');
    return p;
  }

  function sendFile(req, res, id) {
    const f = db.get('SELECT * FROM files WHERE id = ?', id);
    if (!f || f.deleted_at) throw new HttpError(404, 'Tệp không tồn tại');
    if (!canAccess(req.user, f)) throw new HttpError(403, 'Bạn không có quyền tải tệp này');
    const p = absPath(f);
    if (!fs.existsSync(p)) throw new HttpError(404, 'Tệp đã bị mất trên máy chủ');
    const inline = req.query.inline === '1' && INLINE_MIME.test(f.mime);
    res.setHeader('Content-Type', inline ? f.mime : (f.mime || 'application/octet-stream'));
    res.setHeader('Content-Length', f.size);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // PDF: trình xem PDF của Chrome không hoạt động trong tài liệu bị sandbox → chỉ giới hạn nhúng khung
    if (inline && f.mime === 'application/pdf') res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
    else res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.original_name)}`);
    fs.createReadStream(p).pipe(res);
  }

  function softDelete(user, id) {
    const f = db.get('SELECT * FROM files WHERE id = ?', id);
    if (!f || f.deleted_at) throw new HttpError(404, 'Tệp không tồn tại');
    // Tệp đã gắn vào thực thể có khai báo canDeleteFile (VD: tài liệu có phiên bản, thùng rác) → thực thể quyết định
    const def = f.entity && f.entity !== 'comment' ? entities.get(f.entity) : null;
    // Tệp đã khóa (VD: đang trình ký) thì không ai xóa được, kể cả quản trị hệ thống
    if (def && typeof def.isFileLocked === 'function' && def.isFileLocked(f)) throw new HttpError(403, 'Tệp đã khóa để trình ký, không xóa được');
    // Thực thể có khai canDeleteFile thì CHÍNH NÓ quyết định — quản trị `*` không vượt (VD: tệp đơn thư, bản ký số,
    // tin nhắn khai `() => false`: không ai xoá qua đường chung). Chỉ tệp của thực thể không khai mới cho `*`.
    let allowed;
    if (def && def.canDeleteFile) allowed = !!def.canDeleteFile(user, f.entity_id, f);
    else if (user.perms.has('*')) allowed = true;
    else allowed = f.uploaded_by === user.id;
    if (!allowed) throw new HttpError(403, 'Bạn không có quyền xóa tệp này');
    db.run('UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?', now(), user.id, id);
    return f;
  }

  /** Dọn tệp mồ côi (tải lên > 2 ngày nhưng không gắn vào đâu). */
  function purgeOrphans() {
    const cutoff = now(new Date(Date.now() - 2 * 86400000));
    const rows = db.all('SELECT * FROM files WHERE entity IS NULL AND created_at < ? AND deleted_at IS NULL', cutoff);
    for (const f of rows) {
      try { fs.unlinkSync(absPath(f)); } catch (_) { /* bỏ qua */ }
      db.run('UPDATE files SET deleted_at = ? WHERE id = ?', now(), f.id);
    }
    return rows.length;
  }

  // ---------------------------------------------------------------- Ảnh đơn (ảnh đại diện, biểu trưng)
  /**
   * Middleware nhận MỘT ảnh (trường 'file') vào bộ nhớ, giới hạn maxBytes; báo lỗi tiếng Việt khi quá cỡ.
   * Sau đó dùng storeImage() để kiểm tra loại tệp THẬT (jpg/png/webp theo nội dung) và ghi đĩa.
   */
  function imageUpload(maxBytes, label = 'Ảnh') {
    const mw = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1 } }).single('file');
    return (req, res, next) => mw(req, res, (err) => {
      if (err && err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `${label} vượt quá dung lượng cho phép (${Math.round(maxBytes / 1024)} KB)`));
      if (err && err.code === 'LIMIT_UNEXPECTED_FILE') return next(new HttpError(400, 'Chỉ gửi một tệp ảnh trong trường "file"'));
      next(err);
    });
  }
  /** Ghi ảnh vào uploads/<subdir>/<prefix>-<ngẫu nhiên>.<ext>; trả về đường dẫn tương đối. Ném 400 nếu không phải ảnh hợp lệ. */
  function storeImage(file, subdir, prefix) {
    if (!file || !file.buffer || !file.buffer.length) throw new HttpError(400, 'Chưa chọn tệp ảnh');
    const kind = sniffImage(file.buffer);
    if (!kind) throw new HttpError(400, 'Tệp không phải ảnh JPG, PNG hoặc WebP hợp lệ');
    const dir = path.join(config.uploadDir, subdir);
    fs.mkdirSync(dir, { recursive: true });
    const name = `${prefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${kind.ext}`;
    fs.writeFileSync(path.join(dir, name), file.buffer);
    return { rel: `${subdir}/${name}`, mime: kind.mime, size: file.buffer.length };
  }
  function removeStored(rel) {
    if (!rel) return;
    try { fs.unlinkSync(absPath({ stored_path: rel })); } catch (_) { /* bỏ qua */ }
  }
  const STORED_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  /** Gửi ảnh đã lưu (đường dẫn tương đối trong uploads), cho phép trình duyệt lưu đệm (URL có ?v=). */
  function sendStoredImage(res, rel, { cache = 'private, max-age=86400' } = {}) {
    if (!rel) throw new HttpError(404, 'Không có ảnh');
    const p = absPath({ stored_path: rel });
    if (!fs.existsSync(p)) throw new HttpError(404, 'Ảnh không còn trên máy chủ');
    const ext = path.extname(p).slice(1).toLowerCase();
    res.setHeader('Content-Type', STORED_MIME[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', cache);
    fs.createReadStream(p).pipe(res);
  }

  return { upload, register, attach, listFor, canAccess, canViewFilesOf, sendFile, softDelete, purgeOrphans, absPath, imageUpload, storeImage, removeStored, sendStoredImage };
}

module.exports = { createFiles };
