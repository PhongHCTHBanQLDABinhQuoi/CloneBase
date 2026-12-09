// Kiểm thử nguồn dữ liệu chấm công trong tiến trình (giả lập ctx.attendanceService) trên BẢN SAO CSDL thử
const fs = require('fs');
const path = require('path');
const { repoPath, report, env } = require('../lib/env.cjs');
const ROOT = repoPath('server') + '/';
const { Database } = require(ROOT + 'core/db');
const { createSettings } = require(ROOT + 'core/services');
const { makeSources } = require(ROOT + 'modules/payroll/sources');
const { makeConfig } = require(ROOT + 'modules/payroll/config');
let pass = 0; let fail = 0;
const ok = (c, m, x) => { if (c) pass++; else { fail++; console.log('FAIL', m, x !== undefined ? JSON.stringify(x).slice(0, 400) : ''); } };
(async () => {
  const src = env.DB_PATH;
  const dst = path.join(require('os').tmpdir(), `qtdh-payroll-unit-${process.pid}.db`);
  for (const f of [dst, dst + '-wal', dst + '-shm']) { try { fs.unlinkSync(f); } catch {} }
  const { DatabaseSync } = require('node:sqlite');
  const s = new DatabaseSync(src, { readOnly: true }); s.exec(`VACUUM INTO '${dst.replace(/\\/g, '/')}'`); s.close();
  const db = new Database(dst);
  const ctx = { db, settings: createSettings(db) };
  const cfg = makeConfig(ctx);
  const users = db.all(`SELECT id AS user_id, full_name FROM users WHERE deleted_at IS NULL AND status='active' AND username <> 'admin' LIMIT 3`);
  const def = { columns: [
    { code: 'NC', name: 'Ngày công', kind: 'number', grp: 'info', source: 'att.work_days' },
    { code: 'CHUAN', name: 'Chuẩn', kind: 'number', grp: 'info', source: 'att.standard_days' },
    { code: 'OTN', name: 'OT thường', kind: 'number', grp: 'info', source: 'att.ot_normal' },
    { code: 'OTW', name: 'OT quy đổi', kind: 'number', grp: 'info', source: 'att.ot_weighted' },
    { code: 'MUON', name: 'Phút muộn', kind: 'number', grp: 'info', source: 'att.late_minutes' },
  ], constants: [] };
  const p = { id: 999, year: 2026, month: 11 };
  const mk = (status, rows) => ({ ym: '2026-11', status, rows });
  const rowsOk = [{ user_id: users[0].user_id, standard_days: 21, work_days: 20, paid_leave_days: 1, unpaid_leave_days: 0, ot_hours: { normal: 4, weekend: 2, holiday: 0, night: 1 }, ot_hours_weighted: 11.5, late_count: 2, late_minutes: 25 },
    { user_id: users[1].user_id, standard_days: 21, work_days: 21, paid_leave_days: 0, unpaid_leave_days: 0, ot_hours: { normal: 0, weekend: 0, holiday: 0, night: 0 }, ot_hours_weighted: 0, late_count: 0, late_minutes: 0 }];
  // 1. Không có module chấm công
  let S = makeSources(ctx, cfg);
  let r = await S.collect(p, def, users);
  ok(r.warnings.some((w) => /chưa cung cấp/.test(w)) && r.wholeMissing.has('NC'), 'Thiếu hàm monthSummary: cảnh báo, không lỗi');
  // 2. Bảng công đã duyệt (đồng bộ)
  ctx.attendanceService = { monthSummary: (ym) => (ym === '2026-11' ? mk('approved', rowsOk) : null) };
  S = makeSources(ctx, cfg);
  r = await S.collect(p, def, users);
  const v0 = r.values.get(users[0].user_id);
  ok(v0.NC === 20 && v0.CHUAN === 21 && v0.OTN === 4 && v0.OTW === 11.5 && v0.MUON === 25, 'Bảng công đã duyệt: lấy đúng số liệu', v0);
  ok(r.rowWarn.get(users[2].user_id).NC === 'Không có trong bảng chấm công tháng', 'Người không có trong bảng công bị đánh dấu');
  ok(!r.warnings.length, 'Không có cảnh báo chung khi đã duyệt', r.warnings);
  // 3. Hàm trả Promise
  ctx.attendanceService = { monthSummary: async () => mk('approved', rowsOk) };
  r = await makeSources(ctx, cfg).collect(p, def, users);
  ok(r.values.get(users[1].user_id).NC === 21, 'monthSummary bất đồng bộ vẫn dùng được');
  // 4. Chưa duyệt (locked / open)
  for (const st of ['locked', 'open']) {
    ctx.attendanceService = { monthSummary: () => mk(st, rowsOk) };
    r = await makeSources(ctx, cfg).collect(p, def, users);
    ok(r.warnings.some((w) => /chưa được duyệt/.test(w) && w.includes(st)) && r.values.get(users[0].user_id).NC === undefined, `Trạng thái ${st}: không lấy số liệu, có cảnh báo`, r.warnings);
  }
  // 5. Hàm lỗi
  ctx.attendanceService = { monthSummary: () => { throw new Error('mất kết nối'); } };
  r = await makeSources(ctx, cfg).collect(p, def, users);
  ok(r.warnings.some((w) => /Không lấy được dữ liệu chấm công/.test(w)), 'monthSummary ném lỗi: cảnh báo, không sập');
  // 6. Dữ liệu sai định dạng
  ctx.attendanceService = { monthSummary: () => ({ status: 'approved', rows: 'x' }) };
  r = await makeSources(ctx, cfg).collect(p, def, users);
  ok(r.warnings.some((w) => /không đúng định dạng/.test(w)), 'Dữ liệu chấm công sai định dạng: cảnh báo');
  // 7. Không có bảng hrm_dependents → cảnh báo (giả lập bằng nguồn trên CSDL đã xóa bảng)
  db.exec('DROP TABLE IF EXISTS hrm_dependents');
  r = await makeSources(ctx, cfg).collect(p, { columns: [{ code: 'NPT', name: 'NPT', kind: 'number', grp: 'info', source: 'hrm.dependents' }], constants: [] }, users);
  ok(r.warnings.some((w) => /người phụ thuộc/.test(w)) && r.wholeMissing.has('NPT'), 'Chưa có bảng người phụ thuộc: cảnh báo, nhập tay');
  // 8. Trường hồ sơ chưa có (tnvk) → cảnh báo
  r = await makeSources(ctx, cfg).collect(p, { columns: [{ code: 'X', name: 'Trường lạ', kind: 'number', grp: 'info', source: 'hrm.khong_co_truong' }], constants: [] }, users);
  ok(r.warnings.some((w) => /chưa có trường/.test(w)), 'Trường hồ sơ chưa có: cảnh báo, nhập tay');
  // 9. Hằng số cấu hình theo ngày
  r = await makeSources(ctx, cfg).collect({ id: 1, year: 2026, month: 6 }, { columns: [], constants: [{ code: 'LCS', name: 'LCS', value: 0, source: 'cfg.luong_co_so' }] }, users);
  ok(r.constants.LCS === 2340000 && r.tax.brackets.length === 5, 'Tháng 6/2026: LCS 2.340.000, biểu thuế 5 bậc');
  r = await makeSources(ctx, cfg).collect({ id: 1, year: 2026, month: 7 }, { columns: [], constants: [{ code: 'LCS', name: 'LCS', value: 0, source: 'cfg.luong_co_so' }] }, users);
  ok(r.constants.LCS === 2530000, 'Tháng 7/2026: LCS 2.530.000');
  db.close();
  for (const f of [dst, dst + '-wal', dst + '-shm']) { try { fs.unlinkSync(f); } catch {} }
  console.log(`NGUỒN DỮ LIỆU: ${pass} đạt, ${fail} lỗi`);
  report(pass, fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
