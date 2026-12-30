'use strict';
/**
 * Cấu hình hệ thống. Ưu tiên: biến môi trường > config.json (thư mục gốc) > mặc định.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let fileCfg = {};
const cfgPath = path.join(ROOT, 'config.json');
if (fs.existsSync(cfgPath)) {
  try { fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); }
  catch (e) { console.error('[config] Không đọc được config.json:', e.message); }
}
const pick = (envKey, fileKey, def) => {
  if (process.env[envKey] !== undefined && process.env[envKey] !== '') return process.env[envKey];
  if (fileCfg[fileKey] !== undefined) return fileCfg[fileKey];
  return def;
};

const dataDir = path.resolve(ROOT, pick('DATA_DIR', 'dataDir', 'data'));

const config = {
  root: ROOT,
  publicDir: path.join(ROOT, 'public'),
  dataDir,
  dbFile: path.join(dataDir, pick('DB_FILE', 'dbFile', 'app.db')),
  uploadDir: path.join(dataDir, 'uploads'),
  backupDir: path.join(dataDir, 'backups'),
  host: pick('HOST', 'host', '0.0.0.0'),
  port: Number(pick('PORT', 'port', 8080)),
  sessionHours: Number(pick('SESSION_HOURS', 'sessionHours', 12)),
  rememberDays: Number(pick('REMEMBER_DAYS', 'rememberDays', 14)),
  uploadMaxMb: Number(pick('UPLOAD_MAX_MB', 'uploadMaxMb', 50)),
  maxLoginFails: Number(pick('MAX_LOGIN_FAILS', 'maxLoginFails', 5)),
  lockMinutes: Number(pick('LOCK_MINUTES', 'lockMinutes', 15)),
  secureCookie: String(pick('SECURE_COOKIE', 'secureCookie', 'false')) === 'true',
  httpsKey: pick('HTTPS_KEY', 'httpsKey', ''),
  httpsCert: pick('HTTPS_CERT', 'httpsCert', ''),
  seedDemo: String(pick('SEED_DEMO', 'seedDemo', 'true')) === 'true',
  // Không có giá trị dự phòng: để trống thì tài khoản mới không có mật khẩu, chỉ có liên kết đặt mật khẩu.
  defaultPassword: pick('DEFAULT_PASSWORD', 'defaultPassword', ''),
  adminPassword: pick('ADMIN_PASSWORD', 'adminPassword', ''),
  disableJobs: ['true', '1', 'yes'].includes(String(pick('DISABLE_JOBS', 'disableJobs', 'false')).toLowerCase()),
  trustProxy: String(pick('TRUST_PROXY', 'trustProxy', 'false')) === 'true',
};

for (const d of [config.dataDir, config.uploadDir, config.backupDir]) {
  fs.mkdirSync(d, { recursive: true });
}

module.exports = config;
