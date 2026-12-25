'use strict';
/**
 * Sao lưu & phục hồi:
 *  - Sao lưu: VACUUM INTO (ảnh chụp nhất quán CSDL) + sao chép thư mục uploads vào data/backups/<tên>/
 *  - Phục hồi: tự sao lưu trạng thái hiện tại, đóng CSDL, thay tệp, mở lại; thay thư mục uploads.
 *  - Tự động: hằng ngày theo giờ cấu hình, giữ N bản gần nhất.
 */
const fs = require('fs');
const path = require('path');
const { HttpError } = require('./http');

function createBackup({ db, config, settings }) {
  const stamp = () => {
    const d = new Date(); const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  };
  const safeName = (name) => {
    // Tên bản sao lưu hợp lệ PHẢI bắt đầu bằng "backup-" (quy ước đặt tên ở create/list) và chỉ gồm
    // chữ-số-_.- — tên lạ như "khac" là 400 (không phải tên sao lưu), khác với tên đúng dạng nhưng
    // không tồn tại là 404. Khớp valid_backup_name bên Rust (admin/platform.rs).
    if (!/^backup-[\w.-]*$/.test(name)) throw new HttpError(400, 'Tên bản sao lưu không hợp lệ');
    const p = path.join(config.backupDir, name);
    if (!fs.existsSync(p)) throw new HttpError(404, 'Không tìm thấy bản sao lưu');
    return p;
  };
  function dirSize(p) {
    let total = 0;
    if (!fs.existsSync(p)) return 0;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const f = path.join(p, e.name);
      total += e.isDirectory() ? dirSize(f) : fs.statSync(f).size;
    }
    return total;
  }

  function create(kind = 'manual', note = '') {
    const name = `backup-${stamp()}-${kind}`;
    const dir = path.join(config.backupDir, name);
    fs.mkdirSync(dir, { recursive: true });
    const dbOut = path.join(dir, 'app.db');
    db.exec(`VACUUM INTO '${dbOut.replace(/'/g, "''")}'`);
    if (fs.existsSync(config.uploadDir)) fs.cpSync(config.uploadDir, path.join(dir, 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify({ name, kind, note, created_at: new Date().toISOString(), version: 1 }, null, 2));
    return { name, size: dirSize(dir) };
  }

  function list() {
    if (!fs.existsSync(config.backupDir)) return [];
    return fs.readdirSync(config.backupDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith('backup-'))
      .map((e) => {
        const dir = path.join(config.backupDir, e.name);
        let info = {};
        try { info = JSON.parse(fs.readFileSync(path.join(dir, 'info.json'), 'utf8')); } catch (_) { /* bỏ qua */ }
        return { name: e.name, kind: info.kind || 'manual', note: info.note || '', created_at: info.created_at || null, size: dirSize(dir) };
      })
      .sort((a, b) => b.name.localeCompare(a.name));
  }

  function remove(name) { fs.rmSync(safeName(name), { recursive: true, force: true }); }

  function dbFilePath(name) { return path.join(safeName(name), 'app.db'); }

  function restore(name) {
    const src = safeName(name);
    const srcDb = path.join(src, 'app.db');
    if (!fs.existsSync(srcDb)) throw new HttpError(400, 'Bản sao lưu thiếu tệp CSDL');
    const before = create('pre-restore', `Tự động trước khi phục hồi ${name}`);
    db.close();
    try {
      for (const ext of ['', '-wal', '-shm']) {
        const f = config.dbFile + ext;
        if (fs.existsSync(f)) fs.rmSync(f, { force: true });
      }
      fs.copyFileSync(srcDb, config.dbFile);
    } finally {
      db.open();
    }
    const srcUp = path.join(src, 'uploads');
    if (fs.existsSync(srcUp)) {
      fs.rmSync(config.uploadDir, { recursive: true, force: true });
      fs.cpSync(srcUp, config.uploadDir, { recursive: true });
    }
    settings.clearCache();
    return { restored: name, safetyBackup: before.name };
  }

  function rotate() {
    const keep = Number(settings.get('backup.keep', 14));
    const autos = list().filter((b) => b.kind === 'auto');
    for (const b of autos.slice(keep)) remove(b.name);
  }

  return { create, list, remove, restore, rotate, dbFilePath };
}

module.exports = { createBackup };
