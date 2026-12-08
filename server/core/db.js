'use strict';
/**
 * Lớp truy cập CSDL dùng SQLite tích hợp sẵn của Node.js (node:sqlite) — không cần biên dịch native.
 * API đồng bộ: db.get / db.all / db.run / db.exec / db.tx
 * Tham số: vị trí (?, ?) hoặc đối tượng tên (:ten / $ten / @ten).
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

function normVal(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.toISOString();
  if (v !== null && typeof v === 'object' && !(v instanceof Uint8Array)) return JSON.stringify(v);
  return v;
}
function normParams(params) {
  if (params.length === 1 && params[0] && typeof params[0] === 'object'
      && !Array.isArray(params[0]) && !(params[0] instanceof Uint8Array) && !(params[0] instanceof Date)) {
    const o = {};
    for (const [k, v] of Object.entries(params[0])) o[k] = normVal(v);
    return [o];
  }
  if (params.length === 1 && Array.isArray(params[0])) return params[0].map(normVal);
  return params.map(normVal);
}
const plain = (row) => (row ? { ...row } : row);

class Database {
  constructor(file) {
    this.file = file;
    this.open();
  }
  open() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.conn = new DatabaseSync(this.file);
    this.conn.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
    this.cache = new Map();
    this.txDepth = 0;
  }
  close() {
    try { this.conn.close(); } catch (_) { /* bỏ qua */ }
    this.cache = new Map();
  }
  stmt(sql) {
    let s = this.cache.get(sql);
    if (!s) { s = this.conn.prepare(sql); this.cache.set(sql, s); }
    return s;
  }
  get(sql, ...params) { return plain(this.stmt(sql).get(...normParams(params))); }
  all(sql, ...params) { return this.stmt(sql).all(...normParams(params)).map(plain); }
  run(sql, ...params) {
    const r = this.stmt(sql).run(...normParams(params));
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }
  exec(sql) { this.conn.exec(sql); }
  /** Lấy giá trị cột đầu tiên của dòng đầu tiên. */
  value(sql, ...params) {
    const r = this.get(sql, ...params);
    return r ? Object.values(r)[0] : undefined;
  }
  /** Chạy hàm trong giao dịch (lồng nhau dùng SAVEPOINT). */
  tx(fn) {
    const sp = `sp${this.txDepth}`;
    if (this.txDepth === 0) this.conn.exec('BEGIN IMMEDIATE'); else this.conn.exec(`SAVEPOINT ${sp}`);
    this.txDepth++;
    try {
      const r = fn();
      this.txDepth--;
      if (this.txDepth === 0) this.conn.exec('COMMIT'); else this.conn.exec(`RELEASE ${sp}`);
      return r;
    } catch (e) {
      this.txDepth--;
      if (this.txDepth === 0) this.conn.exec('ROLLBACK'); else this.conn.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
      throw e;
    }
  }
  /** Chèn một dòng từ đối tượng; trả về id. */
  insert(table, obj) {
    const keys = Object.keys(obj);
    const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((k) => ':' + k).join(',')})`;
    return this.run(sql, obj).id;
  }
  /** Cập nhật theo id từ đối tượng (bỏ qua khóa undefined). */
  update(table, id, obj) {
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
    if (!keys.length) return 0;
    const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = :${k}`).join(', ')} WHERE id = :__id`;
    const params = { __id: id };
    for (const k of keys) params[k] = obj[k];
    return this.run(sql, params).changes;
  }
  /** Áp dụng migration theo module, ghi nhận vào schema_migrations. */
  migrate(moduleId, migrations = []) {
    this.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      module TEXT NOT NULL, id TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      PRIMARY KEY (module, id))`);
    for (const m of migrations) {
      const done = this.get('SELECT 1 FROM schema_migrations WHERE module = ? AND id = ?', moduleId, m.id);
      if (done) continue;
      this.tx(() => {
        if (m.sql) this.exec(m.sql);
        if (typeof m.up === 'function') m.up(this);
        this.run('INSERT INTO schema_migrations (module, id) VALUES (?, ?)', moduleId, m.id);
      });
      console.log(`[db] Migration ${moduleId}/${m.id} đã áp dụng`);
    }
  }
}

module.exports = { Database };
