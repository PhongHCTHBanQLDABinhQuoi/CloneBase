// Kiểm thử API module Lương (đợt 3) trên máy chủ thử. Đối số: đường dẫn app.db của máy chủ thử (để chuẩn bị dữ liệu Hồ sơ).
const { DatabaseSync } = require('node:sqlite');
const { ok, login, summary, E } = require('./lib');
const W = require(E.repoPath('server/modules/payroll/words'));
const F = require(E.repoPath('server/modules/payroll/formula'));

const DBFILE = E.env.DB_PATH;
const ADMIN_PW = E.env.ADMIN_PW;
const db = new DatabaseSync(DBFILE);
db.exec('PRAGMA busy_timeout = 8000');
const q = (s, ...p) => db.prepare(s).all(...p);
const g = (s, ...p) => db.prepare(s).get(...p);
const run = (s, ...p) => db.prepare(s).run(...p);
const hasTable = (t) => !!g(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`, t);
const cols = (t) => q(`PRAGMA table_info(${t})`).map((c) => c.name);
const R0 = (x) => Math.round(x);

(async () => {
  const roles = q(`SELECT u.id, u.username, u.full_name, GROUP_CONCAT(r.code) roles FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
                   WHERE u.deleted_at IS NULL AND u.status='active' GROUP BY u.id`);
  const staffOnly = roles.filter((u) => u.roles === 'staff' && u.username !== 'admin');
  const [s1, s2, s3] = staffOnly;
  console.log('Người kiểm thử:', s1.username, s2.username, s3.username);
  const admin = await login('admin', ADMIN_PW);
  const U = await E.personas();
  const hr = await login(U.hr.username);
  const dir = await login(U.director.username);
  const st1 = await login(s1.username);
  const st2 = await login(s2.username);

  // ---------------------------------------------------------------- Chuẩn bị Hồ sơ (ghi thẳng CSDL thử)
  const pcols = cols('hrm_profiles');
  const upsertProfile = (uid, o) => {
    const keys = Object.keys(o).filter((k) => pcols.includes(k));
    if (g('SELECT 1 FROM hrm_profiles WHERE user_id=?', uid)) run(`UPDATE hrm_profiles SET ${keys.map((k) => `${k}=?`).join(',')} WHERE user_id=?`, ...keys.map((k) => o[k]), uid);
    else run(`INSERT INTO hrm_profiles (user_id, ${keys.join(',')}) VALUES (?, ${keys.map(() => '?').join(',')})`, uid, ...keys.map((k) => o[k]));
  };
  upsertProfile(s1.id, { salary_coef: 4.98, position_allowance: 0.15, seniority_pct: 0, bank_account: '0123456789012345', bank_name: 'Vietcombank CN Gia Định', tax_code: '8000000001' });
  upsertProfile(s2.id, { salary_coef: 8.0, position_allowance: 0.35, seniority_pct: 5, bank_account: '0011223344', bank_name: 'BIDV', tax_code: '8000000002' });
  upsertProfile(s3.id, { salary_coef: null, position_allowance: null, bank_account: null });
  const depOk = hasTable('hrm_dependents');
  if (depOk) {
    run(`INSERT INTO hrm_dependents (user_id, full_name, relation, is_tax_dependent, from_date, to_date, created_at, updated_at) VALUES (?, 'Con thứ nhất', 'con', 1, '2026-01-01', NULL, datetime('now'), datetime('now'))`, s2.id);
    run(`INSERT INTO hrm_dependents (user_id, full_name, relation, is_tax_dependent, from_date, to_date, created_at, updated_at) VALUES (?, 'Mẹ (đã thôi)', 'me', 1, '2025-01-01', '2026-06-30', datetime('now'), datetime('now'))`, s2.id);
    run(`INSERT INTO hrm_dependents (user_id, full_name, relation, is_tax_dependent, from_date, to_date, created_at, updated_at) VALUES (?, 'Anh (không giảm trừ)', 'anh', 0, '2026-01-01', NULL, datetime('now'), datetime('now'))`, s2.id);
  }

  // ---------------------------------------------------------------- 1. Phân quyền bị từ chối
  const denyGets = ['/payroll/periods', '/payroll/templates', '/payroll/sources', '/payroll/config', '/payroll/tax/settlement?year=2026', '/payroll/tax/settlement/export?year=2026', '/payroll/inquiries'];
  for (const p of denyGets) {
    let r = await st1.get(p); ok(r.status === 403, `Nhân viên bị từ chối GET ${p}`, r.status);
    r = await admin.get(p); ok(r.status === 403, `Quản trị hệ thống (*) bị từ chối GET ${p}`, r.status);
  }
  let r = await st1.put('/payroll/config', {}); ok(r.status === 403, 'Nhân viên không sửa tham số');
  r = await dir.put('/payroll/config', {}); ok(r.status === 403, 'Người duyệt không sửa tham số (chỉ payroll.manage)');
  r = await dir.get('/payroll/config'); ok(r.status === 200 && r.data.can_edit === false, 'Người duyệt xem được tham số, không sửa', r.data.can_edit);
  r = await admin.post('/payroll/config/reset'); ok(r.status === 403, 'Quản trị hệ thống không khôi phục tham số');
  r = await dir.get('/payroll/tax/settlement/export?year=2026'); ok(r.status === 403, 'Người duyệt không xuất bảng 05-1 (cần payroll.manage)');
  r = await dir.get('/payroll/tax/settlement?year=2026'); ok(r.status === 200 && r.data.can_edit === false, 'Người duyệt xem bảng quyết toán');
  r = await st1.put('/payroll/tax/settlement/authorize', { year: 2026, user_id: s1.id, authorized: true }); ok(r.status === 403, 'Nhân viên không đánh dấu ủy quyền hộ');

  // ---------------------------------------------------------------- 2. Tham số cấu hình
  r = await hr.get('/payroll/config');
  ok(r.status === 200 && r.data.current.values.luong_co_so === 2530000 && r.data.current.values.giam_tru_ban_than === 15500000 && r.data.current.values.giam_tru_npt === 6200000, 'Tham số mặc định: LCS 2.530.000, giảm trừ 15,5tr/6,2tr', r.data.current.values);
  ok(r.data.current.tax && r.data.current.tax.brackets.length === 5 && r.data.current.tax.from === '2026-01-01', 'Biểu thuế hiện hành 5 bậc từ 01/01/2026');
  const cfg = r.data;
  const body = { items: Object.fromEntries(cfg.items.map((i) => [i.key, i.versions])), tax: cfg.tax, signers: { ...cfg.signers, accountant_name: 'Kế toán Thử' } };
  r = await hr.put('/payroll/config', { ...body, items: { ...body.items, bhxh_nld: [{ from: '2025-07-01', value: 8, basis: 'sai' }] } });
  ok(r.status === 400 && /thập phân/.test(r.data.error), 'Tỷ lệ > 1 bị từ chối', r.data);
  r = await hr.put('/payroll/config', { ...body, tax: [{ from: '2026-01-01', brackets: [{ to: 10, rate: 0.1 }, { to: 5, rate: 0.2 }, { to: null, rate: 0.3 }] }] });
  ok(r.status === 400 && /ngưỡng trên/.test(r.data.error), 'Biểu thuế ngưỡng không tăng dần bị từ chối', r.data);
  r = await hr.put('/payroll/config', { ...body, items: { ...body.items, luong_co_so: [{ from: 'abc', value: 1 }] } });
  ok(r.status === 400, 'Ngày áp dụng sai bị từ chối');
  r = await hr.put('/payroll/config', body); ok(r.status === 200, 'Lưu tham số (tên kế toán)');
  r = await hr.get('/payroll/config'); ok(r.data.signers.accountant_name === 'Kế toán Thử' && r.data.customized, 'Đọc lại tham số đã lưu');

  // ---------------------------------------------------------------- 3. Mẫu bảng lương
  r = await hr.get('/payroll/templates');
  const tVC = r.data.find((t) => /viên chức/.test(t.name));
  const tMH = r.data.find((t) => /minh họa/.test(t.name));
  ok(tVC && tMH, 'Có mẫu viên chức dựng sẵn và giữ mẫu minh họa cũ', r.data.map((t) => t.name));
  r = await hr.get(`/payroll/templates/${tVC.id}`);
  ok(r.status === 200 && r.data.errors.length === 0 && r.data.columns.some((c) => c.source === 'hrm.salary_coef') && r.data.columns.some((c) => c.role === 'net'), 'Mẫu viên chức không lỗi, có cột hệ thống và vai trò', r.data.errors);
  r = await hr.get('/payroll/sources');
  const allSrc = r.data.groups.flatMap((x) => x.items);
  ok(allSrc.find((x) => x.key === 'hrm.tnvk').available === true, 'Nguồn % thâm niên vượt khung sẵn sàng (seniority_pct)');
  ok(allSrc.find((x) => x.key === 'hrm.dependents').available === depOk, 'Nguồn người phụ thuộc theo bảng hrm_dependents');
  ok(allSrc.find((x) => x.key === 'att.work_days').available === true, 'Nguồn chấm công sẵn sàng (có monthSummary)');
  ok(r.data.presets.length === 2, 'Có 2 mẫu dựng sẵn');
  r = await hr.post('/payroll/templates', { name: 'Tổng hợp thử', preset: 'tong_hop' }); ok(r.status === 200, 'Tạo mẫu từ mẫu dựng sẵn tổng hợp');
  const tTH = r.data.id;
  r = await hr.post('/payroll/templates', { name: 'Sai', preset: 'khong_co' }); ok(r.status === 400, 'Mẫu dựng sẵn không tồn tại bị từ chối');
  r = await hr.post('/payroll/templates', { name: 'Bản sao VC', copy_from: tVC.id }); ok(r.status === 200, 'Sao chép mẫu giữ nguồn và vai trò');
  r = await hr.get(`/payroll/templates/${r.data.id}`); ok(r.data.columns.filter((c) => c.source).length >= 7 && r.data.constants.some((c) => c.source === 'cfg.luong_co_so'), 'Bản sao có cột hệ thống, hằng số liên kết');
  const V = (columns, constants = []) => hr.post('/payroll/templates/validate', { columns, constants });
  r = await V([{ code: 'A', name: 'A', kind: 'money', grp: 'income', source: 'hrm.salary_coef', formula: '1+1' }]); ok(r.data.ok === false && /không có công thức/.test(JSON.stringify(r.data.errors)), 'Cột hệ thống kèm công thức bị báo lỗi');
  r = await V([{ code: 'A', name: 'A', kind: 'money', grp: 'income', source: 'xyz.abc' }]); ok(r.data.ok === false && /nguồn dữ liệu/.test(JSON.stringify(r.data.errors)), 'Nguồn không hợp lệ bị báo lỗi');
  r = await V([{ code: 'A', name: 'A', kind: 'money', grp: 'total', role: 'net' }, { code: 'B', name: 'B', kind: 'money', grp: 'total', role: 'net' }]); ok(r.data.ok === false && /Vai trò/.test(JSON.stringify(r.data.errors)), 'Trùng vai trò bị báo lỗi');
  r = await V([{ code: 'A', name: 'A', kind: 'money', grp: 'income', formula: 'IF(1)' }]); ok(r.data.ok === false && /IF cần 2 đến 3/.test(JSON.stringify(r.data.errors)), 'IF thiếu đối số bị báo lỗi');
  r = await V([{ code: 'A', name: 'A', kind: 'money', grp: 'income', formula: 'eval(1)' }]); ok(r.data.ok === false, 'Hàm lạ (eval) bị từ chối');
  r = await V([{ code: 'K', name: 'K', kind: 'number', grp: 'info', source: 'cfg.luong_co_so' }], [{ code: 'X', name: 'X', source: 'hrm.salary_coef', value: 1 }]); ok(r.data.ok === false && /liên kết cấu hình/.test(JSON.stringify(r.data.errors)), 'Hằng số chỉ liên kết cfg.*');
  r = await hr.post('/payroll/templates/validate', {
    columns: [{ code: 'TN', name: 'TN', kind: 'money', grp: 'income' }, { code: 'NPT', name: 'NPT', kind: 'number', grp: 'info', source: 'hrm.dependents' },
      { code: 'TT', name: 'TT', kind: 'money', grp: 'info', formula: 'MAX(0, TN - GT - NPT * GTN)' }, { code: 'THUE_TNCN', name: 'Thuế', kind: 'money', grp: 'deduction', formula: 'ROUND(THUE_TNCN(TT), 0)' },
      { code: 'CO', name: 'Có thuế', kind: 'number', grp: 'info', formula: 'IF(AND(THUE_TNCN > 0, NOT(TT = 0)), 1, 0)' }],
    constants: [{ code: 'GT', name: 'GT', source: 'cfg.giam_tru_ban_than' }, { code: 'GTN', name: 'GTN', source: 'cfg.giam_tru_npt' }],
    sample: { TN: '60.000.000', NPT: '1' },
  });
  const ttSample = 60e6 - 15.5e6 - 6.2e6;
  ok(r.data.ok && r.data.sample.calc.TT === ttSample && r.data.sample.calc.THUE_TNCN === R0(F.progressiveTax(ttSample, [{ to: 1e7, rate: 0.05 }, { to: 3e7, rate: 0.1 }, { to: 6e7, rate: 0.2 }, { to: 1e8, rate: 0.3 }, { to: null, rate: 0.35 }])) && r.data.sample.calc.CO === 1,
    'Tính thử: hằng số liên kết lấy cấu hình, THUE_TNCN, IF/AND/NOT, cột mã trùng tên hàm', r.data);

  // ---------------------------------------------------------------- 4. Ứng lương (khấu trừ theo tháng)
  r = await st1.post('/payroll/advances', { amount: 2000000, reason: 'Việc gia đình', needed_date: '2026-11-15' }); ok(r.status === 200, 'Nhân viên 1 đề xuất ứng lương');
  const adv1 = r.data.id;
  r = await st2.post('/payroll/advances', { amount: 1500000, reason: 'Khác' }); const adv2 = r.data.id;
  r = await dir.post(`/payroll/advances/${adv1}/decide`, { approve: true, deduct_ym: '2026-13' }); ok(r.status === 400, 'Tháng khấu trừ sai định dạng bị từ chối');
  r = await dir.post(`/payroll/advances/${adv1}/decide`, { approve: true }); ok(r.status === 200, 'Duyệt ứng lương (tháng khấu trừ mặc định theo ngày cần nhận)');
  ok(g('SELECT deduct_ym FROM pr_advances WHERE id=?', adv1).deduct_ym === '2026-11', 'Tháng khấu trừ mặc định 2026-11');
  r = await dir.post(`/payroll/advances/${adv2}/decide`, { approve: true, deduct_ym: '2027-01' }); ok(r.status === 200, 'Duyệt ứng lương khấu trừ tháng 01/2027');
  r = await st1.put(`/payroll/advances/${adv2}/deduct`, { deduct_ym: '2026-11' }); ok(r.status === 403, 'Nhân viên không đổi tháng khấu trừ');
  r = await hr.get('/payroll/advances?scope=all'); ok(r.data.find((a) => a.id === adv1).can_set_deduct === true, 'Người lập bảng lương được đổi tháng khấu trừ');
  const notif = q(`SELECT title, body FROM notifications WHERE type LIKE 'payroll.advance%'`);
  ok(notif.length && notif.every((n) => !/2[.,]?000[.,]?000|1[.,]?500[.,]?000/.test(`${n.title} ${n.body || ''}`)), 'Thông báo ứng lương không chứa số tiền');

  // ---------------------------------------------------------------- 5. Kỳ lương hằng tháng theo mẫu viên chức
  r = await hr.post('/payroll/periods', { template_id: tVC.id, month: 11, year: 2026, add_all: true });
  ok(r.status === 200 && r.data.added > 0 && r.data.sync && r.data.sync.rows === r.data.added, 'Lập kỳ 11/2026 và tự lấy dữ liệu nguồn', r.data);
  const pid = r.data.id;
  r = await hr.get(`/payroll/periods/${pid}`);
  let P = r.data;
  const row = (uid) => P.rows.find((x) => x.user_id === uid);
  const val = (x, code) => (P.def.columns.find((c) => c.code === code).formula ? x.calc[code] : x.data[code]);
  ok(P.def.constants.find((c) => c.code === 'LCS').value === 2530000 && P.def.tax.from === '2026-01-01', 'Hằng số LCS của kỳ 11/2026 = 2.530.000, biểu thuế 2026');
  ok(P.sync && P.sync.warnings.some((w) => /chấm công/i.test(w)), 'Bảng công tháng chưa duyệt: có cảnh báo, không lấy dữ liệu chấm công', P.sync && P.sync.warnings);
  const a1 = row(s1.id); const a2 = row(s2.id); const a3 = row(s3.id);
  ok(val(a1, 'HSL') === 4.98 && val(a1, 'HS_PCCV') === 0.15 && val(a2, 'TNVK_PT') === 5, 'Lấy hệ số lương, phụ cấp chức vụ, % thâm niên vượt khung từ hồ sơ');
  ok(val(a1, 'TAM_UNG') === 2000000 && val(a2, 'TAM_UNG') === 0, 'Tạm ứng đã duyệt tháng 11 được trừ, khoản tháng 01/2027 chưa trừ');
  ok(g('SELECT deducted_period_id d FROM pr_advances WHERE id=?', adv1).d === pid, 'Khoản ứng được gắn vào kỳ khấu trừ');
  if (depOk) ok(val(a2, 'SO_NPT') === 1, 'Số người phụ thuộc trong kỳ = 1 (bỏ người đã hết hạn và người không giảm trừ)', val(a2, 'SO_NPT'));
  ok(a3.warnings && a3.warnings.HSL, 'Người chưa có hệ số lương bị đánh dấu thiếu dữ liệu', a3.warnings);
  ok(P.rows.filter((x) => Object.keys(x.warnings || {}).length).length >= 1, 'Có dòng thiếu dữ liệu');
  // Kiểm tính viên chức (s2)
  const LCS = 2530000;
  const ln = R0(8 * LCS); const pccv = R0(0.35 * LCS); const tnvk = R0((8 + 0.35) * 5 / 100 * LCS);
  const base = Math.min(ln + pccv + tnvk, 20 * LCS);
  const bh = R0(base * 0.08) + R0(base * 0.015) + R0(base * 0.01);
  ok(val(a2, 'LUONG_NGACH') === ln && val(a2, 'PC_TNVK') === tnvk && val(a2, 'LUONG_DONG_BH') === base && val(a2, 'BH_BAT_BUOC') === bh, 'Lương ngạch, thâm niên vượt khung, lương đóng bảo hiểm, bảo hiểm đúng công thức',
    { ln: val(a2, 'LUONG_NGACH'), tnvk: val(a2, 'PC_TNVK'), base: val(a2, 'LUONG_DONG_BH') });
  // Nhập thu nhập khác cho s2 để có thuế
  r = await hr.put(`/payroll/periods/${pid}/rows/${a2.id}`, { code: 'THU_NHAP_KHAC', value: '20.000.000' });
  ok(r.status === 200, 'Sửa ô nhập tay THU_NHAP_KHAC');
  let x2 = r.data.row;
  const gross = ln + pccv + tnvk + 730000 + 20000000;
  const npt = depOk ? 1 : 0;
  const tnct = gross - 730000; const tntt = Math.max(0, tnct - bh - 15500000 - npt * 6200000);
  const tax = R0(F.progressiveTax(tntt, [{ to: 1e7, rate: 0.05 }, { to: 3e7, rate: 0.1 }, { to: 6e7, rate: 0.2 }, { to: 1e8, rate: 0.3 }, { to: null, rate: 0.35 }]));
  ok(x2.calc.TONG_THU_NHAP === gross && x2.calc.TN_TINH_THUE === tntt && x2.calc.THUE === tax, `Thuế TNCN theo biểu 5 bậc (TNTT ${tntt}, thuế ${tax})`, x2.calc);
  ok(x2.calc.THUC_LINH === gross - (bh + tax), 'Thực lĩnh = tổng thu nhập - khấu trừ');
  // IF: nghỉ không lương >= 14 ngày thì không đóng bảo hiểm
  await hr.put(`/payroll/periods/${pid}/rows/${a1.id}`, { code: 'NGAY_CHUAN', value: '22' });
  r = await hr.put(`/payroll/periods/${pid}/rows/${a1.id}`, { code: 'NGAY_KHONG_LUONG', value: '15' });
  const x1 = r.data.row;
  ok(x1.calc.BHXH === 0 && x1.calc.BHXH_DV === 0 && x1.calc.TRU_NGHI_KHONG_LUONG === -R0((R0(4.98 * LCS) + R0(0.15 * LCS)) * 15 / 22), 'IF: nghỉ không lương 15/22 ngày: không đóng BH, trừ lương ngày nghỉ', x1.calc);
  r = await hr.put(`/payroll/periods/${pid}/rows/${a3.id}`, { code: 'HSL', value: '2,34' });
  ok(r.status === 200 && !(r.data.row.warnings || {}).HSL, 'Nhập tay cột hệ thống thiếu dữ liệu: bỏ đánh dấu thiếu');
  // Cập nhật dữ liệu nguồn lần 2: giữ giá trị nhập tay khi nguồn không có
  r = await hr.post(`/payroll/periods/${pid}/sync`); ok(r.status === 200 && r.data.rows === P.rows.length, 'Cập nhật dữ liệu nguồn lần 2', r.data);
  r = await hr.get(`/payroll/periods/${pid}`); P = r.data;
  ok(val(row(s3.id), 'HSL') === 2.34 && val(row(s1.id), 'NGAY_KHONG_LUONG') === 15, 'Giữ giá trị nhập tay khi nguồn chưa có dữ liệu');
  ok(P.can.sync === true && P.has_sources === true && P.roles.net === 'THUC_LINH', 'Quyền, vai trò trả về đúng');
  r = await st1.post(`/payroll/periods/${pid}/sync`); ok(r.status === 403, 'Nhân viên không cập nhật dữ liệu nguồn');
  r = await dir.post(`/payroll/periods/${pid}/sync`); ok(r.status === 403, 'Người duyệt không cập nhật dữ liệu nguồn');
  r = await hr.get('/payroll/periods/abc'); ok(r.status === 404, 'Mã kỳ không phải số → 404');
  r = await hr.get('/payroll/periods/999999'); ok(r.status === 404, 'Kỳ không tồn tại → 404');
  // Kỳ tháng 6/2026 dùng lương cơ sở cũ
  r = await hr.post('/payroll/periods', { template_id: tVC.id, month: 6, year: 2026, add_all: false, name: 'Thử tháng 6' });
  const p6 = r.data.id;
  r = await hr.get(`/payroll/periods/${p6}`); ok(r.data.def.constants.find((c) => c.code === 'LCS').value === 2340000, 'Kỳ 06/2026 dùng lương cơ sở 2.340.000');
  r = await hr.post('/payroll/periods', { template_id: tVC.id, month: 12, year: 2025, add_all: false, name: 'Thử tháng 12/2025' });
  const p12 = r.data.id;
  r = await hr.get(`/payroll/periods/${p12}`); ok(r.data.def.tax.brackets.length === 7 && r.data.def.constants.find((c) => c.code === 'GT_BAN_THAN').value === 11000000, 'Kỳ 12/2025: biểu thuế 7 bậc, giảm trừ 11 triệu');
  r = await hr.del(`/payroll/periods/${p12}`); ok(r.status === 200, 'Xóa kỳ nháp');

  // ── Chính sách thuế RIÊNG từng nhân sự (dòng 615; chỉ cổng Rust) ──────────────────────
  // Mẫu "viên chức" gieo sẵn trong CSDL có thể do máy chủ KHÁC gieo (trong cổng kiểm, Node khởi
  // động trước và gieo bản dựng sẵn của nó), nên phải tự dựng mẫu MỚI từ bản dựng sẵn của chính
  // máy chủ đang kiểm thì mới thấy được cột mới.
  {
    let rT = await hr.post('/payroll/templates', { name: 'Thử chính sách thuế riêng', preset: 'vien_chuc' });
    const tidT = rT.data && rT.data.id;
    const defT = tidT ? (await hr.get(`/payroll/templates/${tidT}`)).data : {};
    const coCot = (defT.columns || []).some((c) => c.code === 'CS_THUE');
    ok(E.LA_RUST !== true || coCot, 'Ở lượt cổng Rust thì khối chính sách thuế riêng BẮT BUỘC phải chạy', { leg: process.env.CONTRACT_LEG, taoMau: rT.status, loi: rT.data && rT.data.error, tid: tidT, soCot: (defT.columns || []).length, ma: (defT.columns || []).map((c) => c.code).join(',') });
    if (coCot) {
      ok((defT.constants || []).some((c) => c.code === 'TL_THUE_KHOAN' && c.value === 10), 'Có tỷ lệ khấu trừ khoán mặc định 10%', (defT.constants || []).find((c) => c.code === 'TL_THUE_KHOAN'));
      ok(defT.columns.find((c) => c.code === 'CS_THUE').source === 'hrm.tax_policy'
        && defT.columns.find((c) => c.code === 'TL_THUE_RIENG').source === 'hrm.tax_rate', 'Chính sách thuế lấy từ hồ sơ nhân sự');

      rT = await hr.post('/payroll/periods', { template_id: tidT, month: 9, year: 2026, add_all: true, name: 'Kỳ thử chính sách thuế' });
      const pT = rT.data && rT.data.id;
      ok(rT.status === 200 && pT, 'Lập kỳ lương từ mẫu thử', rT.data);
      let PT = (await hr.get(`/payroll/periods/${pT}`)).data;
      const aT = PT.rows.find((x) => x.user_id === s2.id);
      // Cho s2 một khoản thu nhập khác để có thuế mà so sánh.
      rT = await hr.put(`/payroll/periods/${pT}/rows/${aT.id}`, { code: 'THU_NHAP_KHAC', value: '20.000.000' });
      const tnct = rT.data.row.calc.TN_CHIU_THUE; const thueBac = rT.data.row.calc.THUE;
      ok(thueBac > 0 && tnct > 0, 'Mặc định: tính theo biểu lũy tiến', { tnct, thue: thueBac });

      // 1 = khấu trừ khoán. Không đặt tỷ lệ riêng ⇒ lấy 10% mặc định, tính trên THU NHẬP CHỊU THUẾ.
      rT = await hr.put(`/payroll/periods/${pT}/rows/${aT.id}`, { code: 'CS_THUE', value: '1' });
      ok(rT.status === 200 && rT.data.row.calc.THUE === R0(tnct * 0.1), 'Khoán 10%: thuế tính trên thu nhập chịu thuế, không theo biểu', { thue: rT.data.row.calc.THUE, cho: R0(tnct * 0.1) });

      // Tỷ lệ riêng của người này (VD cá nhân không cư trú 20%) thắng tỷ lệ mặc định.
      rT = await hr.put(`/payroll/periods/${pT}/rows/${aT.id}`, { code: 'TL_THUE_RIENG', value: '20' });
      ok(rT.status === 200 && rT.data.row.calc.THUE === R0(tnct * 0.2), 'Tỷ lệ riêng 20% thắng tỷ lệ khoán mặc định', rT.data.row.calc.THUE);
      ok(rT.data.row.calc.THUC_LINH === rT.data.row.calc.TONG_THU_NHAP - (rT.data.row.calc.BH_BAT_BUOC + R0(tnct * 0.2)), 'Thực lĩnh đổi theo thuế khoán', rT.data.row.calc.THUC_LINH);

      // 2 = không khấu trừ (tự quyết toán).
      rT = await hr.put(`/payroll/periods/${pT}/rows/${aT.id}`, { code: 'CS_THUE', value: '2' });
      ok(rT.status === 200 && rT.data.row.calc.THUE === 0, 'Không khấu trừ: thuế bằng 0 dù vẫn có thu nhập chịu thuế', rT.data.row.calc.THUE);

      // Người khác trong CÙNG kỳ không bị ảnh hưởng: chính sách là của riêng từng người.
      PT = (await hr.get(`/payroll/periods/${pT}`)).data;
      const aK = PT.rows.find((x) => x.user_id === s1.id);
      ok(Number(aK.data.CS_THUE || 0) === 0, 'Người khác vẫn theo biểu lũy tiến', aK.data.CS_THUE);

      // Trả về biểu lũy tiến thì thuế quay lại đúng số cũ.
      rT = await hr.put(`/payroll/periods/${pT}/rows/${aT.id}`, { code: 'CS_THUE', value: '0' });
      ok(rT.status === 200 && rT.data.row.calc.THUE === thueBac, 'Đổi lại biểu lũy tiến: thuế về đúng số cũ', { thue: rT.data.row.calc.THUE, cu: thueBac });

      // Chính sách MẶC ĐỊNH đặt ở hồ sơ nhân sự, kỳ lương lập sau tự lấy.
      const rHs = await hr.put(`/hrm/people/${s2.id}`, { tax_policy: 1, tax_rate: 15 });
      ok(rHs.status === 200, 'Lưu chính sách thuế vào hồ sơ nhân sự', rHs.data);
      ok((await hr.get(`/hrm/people/${s2.id}`)).data.profile.tax_policy === 1, 'Hồ sơ đọc lại đúng chính sách thuế');
      ok((await hr.put(`/hrm/people/${s2.id}`, { tax_policy: 7 })).status === 400, 'Chính sách thuế ngoài khoảng bị từ chối');
      ok((await hr.put(`/hrm/people/${s2.id}`, { tax_rate: 150 })).status === 400, 'Tỷ lệ khấu trừ ngoài khoảng bị từ chối');
      rT = await hr.post('/payroll/periods', { template_id: tidT, month: 10, year: 2026, add_all: true, name: 'Kỳ sau khi đặt hồ sơ' });
      const pS = rT.data && rT.data.id;
      if (pS) {
        const aS = (await hr.get(`/payroll/periods/${pS}`)).data.rows.find((x) => x.user_id === s2.id);
        ok(aS && Number(aS.data.CS_THUE) === 1 && Number(aS.data.TL_THUE_RIENG) === 15, 'Kỳ lương mới tự lấy chính sách thuế từ hồ sơ', aS && aS.data);
        await hr.del(`/payroll/periods/${pS}`);
      }
      await hr.put(`/hrm/people/${s2.id}`, { tax_policy: 0 });
      await hr.del(`/payroll/periods/${pT}`);
    }
  }

  // ---------------------------------------------------------------- 6. Trình, duyệt, in, chuyển khoản
  r = await hr.post(`/payroll/periods/${pid}/submit`); ok(r.status === 200, 'Trình duyệt');
  r = await hr.post(`/payroll/periods/${pid}/sync`); ok(r.status === 400, 'Không cập nhật dữ liệu nguồn khi không còn nháp');
  r = await dir.post(`/payroll/periods/${pid}/approve`, { note: 'Đồng ý' }); ok(r.status === 200, 'Duyệt bảng lương');

  r = await dir.get(`/payroll/periods/${pid}/bank-check`); ok(r.status === 403, 'Người duyệt không lập tệp chuyển khoản');
  r = await admin.get(`/payroll/periods/${pid}/bank-file`); ok(r.status === 403, 'Quản trị hệ thống không lập tệp chuyển khoản');
  r = await hr.get(`/payroll/periods/${pid}/bank-check`);
  ok(r.status === 200 && r.data.count > 0 && r.data.missing.some((m) => m.user_id === s3.id) && !r.data.missing.some((m) => m.user_id === s1.id), 'Kiểm tra chuyển khoản: liệt kê người thiếu số tài khoản', r.data);
  ok(/^Thanh toan luong thang 11\/2026 - [A-Z ]+$/.test(r.data.sample_content), 'Nội dung chuyển khoản bỏ dấu', r.data.sample_content);
  r = await hr.get(`/payroll/periods/${pid}/bank-file?content=${encodeURIComponent('Luong {thang} {ho_ten}')}&plain=0`, true);
  ok(r.status === 200 && /spreadsheetml/.test(r.ct) && r.data.slice(0, 2).toString() === 'PK', 'Tải tệp chuyển khoản .xlsx', r.ct);
  const { readXlsx } = require(E.repoPath('server/lib/xlsx'));
  const sheet = readXlsx(r.data)[0];
  ok(JSON.stringify(sheet.rows[0]) === JSON.stringify(['STT', 'Họ và tên', 'Số tài khoản', 'Ngân hàng', 'Số tiền', 'Nội dung']), 'Tệp chuyển khoản đúng cột', sheet.rows[0]);
  const bankRow = sheet.rows.find((x) => x[1] === s1.full_name);
  ok(bankRow && String(bankRow[2]) === '0123456789012345' && Number(bankRow[4]) === R0(val(row(s1.id), 'THUC_LINH')) && bankRow[5] === `Luong 11/2026 ${s1.full_name}`, 'Dòng chuyển khoản: số tài khoản dạng chữ (đủ 16 số), số tiền = thực lĩnh', bankRow);
  r = await hr.get(`/payroll/periods/${pid}/print`);
  const netTotal = r.data.totals.all.sums.THUC_LINH;
  ok(r.status === 200 && r.data.words.net === W.soTienBangChu(netTotal) && r.data.signers.accountant_name === 'Kế toán Thử' && r.data.signers.preparer_name, 'Dữ liệu in: tổng thực lĩnh bằng chữ, khối chữ ký', r.data.words);
  r = await st1.get(`/payroll/periods/${pid}/print`); ok(r.status === 403, 'Nhân viên không in bảng lương');
  r = await dir.get(`/payroll/periods/${pid}/slips-all`); ok(r.status === 200 && r.data.slips.length === P.rows.length && r.data.slips[0].net && r.data.slips[0].net.words, 'Phiếu lương hàng loạt có số tiền bằng chữ');
  r = await admin.get(`/payroll/periods/${pid}/slips-all`); ok(r.status === 403, 'Quản trị hệ thống không in phiếu hàng loạt');
  r = await hr.get(`/payroll/periods/${pid}/export?format=xlsx`, true); ok(r.status === 200 && r.data.slice(0, 2).toString() === 'PK', 'Xuất bảng lương Excel');

  // ---------------------------------------------------------------- 7. Gửi phiếu, xác nhận
  r = await hr.get(`/payroll/periods/${pid}/remind`); ok(r.status === 404 || r.status === 405, 'GET nhắc không tồn tại');
  r = await hr.post(`/payroll/periods/${pid}/remind`); ok(r.status === 400, 'Chưa gửi phiếu thì không nhắc xác nhận');
  r = await dir.post(`/payroll/periods/${pid}/send`); ok(r.status === 200, 'Gửi phiếu lương');
  const slipN = q(`SELECT title, body FROM notifications WHERE type = 'payroll.slip' AND user_id = ?`, s2.id);
  const amounts = [val(row(s2.id), 'THUC_LINH'), val(row(s2.id), 'TONG_THU_NHAP')].map((v) => R0(v));
  const leak = (t) => amounts.some((a) => t.includes(String(a)) || t.includes(a.toLocaleString('vi-VN')) || t.includes(a.toLocaleString('en-US')));
  ok(slipN.length === 1 && slipN[0].title === 'Bạn có phiếu lương mới' && !leak(`${slipN[0].title} ${slipN[0].body}`), 'Thông báo phiếu lương chỉ báo "có phiếu lương mới", không có số tiền', slipN);
  r = await st2.get('/payroll/slips'); const mine = r.data.find((x) => x.id === pid);
  ok(mine && !mine.viewed && !mine.confirmed_at, 'Phiếu mới: chưa xem, chưa xác nhận');
  r = await st2.get(`/payroll/slips/${pid}`); ok(r.status === 200 && r.data.ack.viewed_at && !r.data.ack.confirmed_at && r.data.net && r.data.net.words === W.soTienBangChu(val(row(s2.id), 'THUC_LINH')), 'Xem phiếu: ghi nhận đã xem, có thực lĩnh bằng chữ');
  ok(!r.data.groups.some((gr) => gr.grp === 'employer'), 'Phiếu không hiện phần đơn vị đóng (ẩn khỏi phiếu)');
  r = await st1.get(`/payroll/periods/${pid}/slips/${s2.id}`); ok(r.status === 403, 'Nhân viên không xem phiếu người khác qua đường quản lý');
  r = await st2.post(`/payroll/slips/${pid}/confirm`, { note: 'Đã nhận đủ' }); ok(r.status === 200 && r.data.confirmed_at, 'Nhân viên xác nhận phiếu lương');
  r = await st2.post(`/payroll/slips/${pid}/confirm`); ok(r.status === 409, 'Xác nhận lần 2 bị từ chối');
  r = await admin.post(`/payroll/slips/${pid}/confirm`); ok(r.status === 404, 'Người không có trong bảng không xác nhận được');
  r = await hr.get(`/payroll/periods/${pid}/acks`);
  ok(r.status === 200 && r.data.confirmed === 1 && r.data.viewed === 1 && r.data.total === P.rows.length, 'Theo dõi tỷ lệ xác nhận', r.data);
  r = await st1.get(`/payroll/periods/${pid}/acks`); ok(r.status === 403, 'Nhân viên không xem tình hình xác nhận');
  r = await dir.post(`/payroll/periods/${pid}/remind`); ok(r.status === 403, 'Người duyệt không gửi nhắc (chỉ người lập)');
  r = await hr.post(`/payroll/periods/${pid}/remind`); ok(r.status === 200 && r.data.recipients === P.rows.length - 1 - (P.rows.some((x) => x.user_id === hr.user.id) ? 1 : 0), "Nhắc người chưa xác nhận (trừ người thao tác)", r.data);
  r = await hr.post(`/payroll/periods/${pid}/remind`); ok(r.status === 409, 'Nhắc lại ngay bị chặn (30 phút)');
  const remindN = q(`SELECT title, body FROM notifications WHERE title = 'Nhắc xác nhận phiếu lương'`);
  ok(remindN.length && remindN.every((n) => !leak(`${n.title} ${n.body}`)), 'Thông báo nhắc không có số tiền');
  r = await st1.get('/payroll/slips'); ok(r.data.length === 1, 'Nhân viên 1 thấy 1 phiếu');

  // ---------------------------------------------------------------- 8. Kỳ tổng hợp
  r = await hr.post('/payroll/periods', { template_id: tTH, month: 12, year: 2026, kind: 'summary', add_all: true, source_ids: [] });
  ok(r.status === 400, 'Kỳ tổng hợp thiếu kỳ nguồn bị từ chối');
  r = await hr.post('/payroll/periods', { template_id: tTH, month: 12, year: 2026, kind: 'summary', add_all: true, source_ids: [p6] });
  ok(r.status === 400 && /chưa được duyệt/.test(r.data.error), 'Kỳ nguồn chưa duyệt bị từ chối', r.data);
  r = await hr.post('/payroll/periods', { template_id: tTH, month: 12, year: 2026, kind: 'summary', add_all: true, source_ids: [pid], name: 'Lương tháng 13 năm 2026' });
  ok(r.status === 200 && r.data.added === P.rows.length, 'Lập kỳ tổng hợp từ kỳ đã duyệt, thêm người trong kỳ nguồn', r.data);
  const sid = r.data.id;
  r = await hr.get(`/payroll/periods/${sid}`);
  const S2 = r.data.rows.find((x) => x.user_id === s2.id);
  ok(r.data.period.kind === 'summary' && r.data.sources.length === 1 && S2.data.SO_KY === 1 && S2.data.TONG_TN_KY_NGUON === val(row(s2.id), 'TONG_THU_NHAP'), 'Kỳ tổng hợp cộng cột từ kỳ nguồn', S2.data);
  r = await hr.put(`/payroll/periods/${sid}/rows/${S2.id}`, { code: 'TY_LE_CHI', value: '100' });
  ok(r.data.row.calc.MUC_CHI === R0(R0(val(row(s2.id), 'TONG_THU_NHAP') / 1) * 1 / 12), 'Lương tháng 13 = bình quân × số kỳ / 12', r.data.row.calc);
  r = await hr.put(`/payroll/periods/${sid}/sources`, { source_ids: [sid] }); ok(r.status === 400, 'Không chọn chính kỳ làm kỳ nguồn');
  r = await hr.put(`/payroll/periods/${pid}/sources`, { source_ids: [sid] }); ok(r.status === 400, 'Kỳ hằng tháng không có kỳ nguồn');
  r = await hr.put(`/payroll/periods/${sid}/sources`, { source_ids: [pid], add_people: true }); ok(r.status === 200 && r.data.sync, 'Sửa kỳ nguồn và cập nhật');
  r = await hr.get('/payroll/periods?kind=summary'); ok(r.data.length === 1 && r.data[0].id === sid, 'Lọc kỳ theo loại tổng hợp');

  // ---------------------------------------------------------------- 9. Quyết toán thuế, thu nhập năm
  r = await hr.get('/payroll/tax/settlement?year=2026');
  const T2 = r.data.rows.find((x) => x.user_id === s2.id);
  const family = 12 * 15500000 + (depOk ? 11 : 0) * 6200000; // NPT từ 01/2026: 12 tháng con; mẹ hết 06/2026: thêm 6 tháng
  const expFamily = 12 * 15500000 + (depOk ? (12 + 6) : 0) * 6200000;
  ok(T2 && T2.taxable === tnct && T2.withheld === tax && T2.insurance === bh, 'Quyết toán: thu nhập chịu thuế, bảo hiểm, thuế đã khấu trừ cộng từ kỳ đã duyệt', T2);
  ok(T2.family === expFamily && T2.npt_months === (depOk ? 18 : 0), 'Giảm trừ gia cảnh năm: bản thân 12 tháng + tháng người phụ thuộc', { family: T2.family, npt_months: T2.npt_months, family_wo: family });
  const due = R0(F.progressiveTax(Math.max(0, tnct - bh - expFamily), [{ to: 12e7, rate: 0.05 }, { to: 36e7, rate: 0.1 }, { to: 72e7, rate: 0.2 }, { to: 12e8, rate: 0.3 }, { to: null, rate: 0.35 }]));
  ok(T2.tax_due === due && T2.refund === Math.max(0, tax - due) && T2.payable === Math.max(0, due - tax), 'Thuế phải nộp năm theo biểu năm, số nộp thừa / phải nộp thêm', T2);
  r = await hr.put('/payroll/tax/settlement/authorize', { year: 2026, user_id: s2.id, authorized: true }); ok(r.status === 200, 'Đánh dấu ủy quyền quyết toán');
  r = await st1.post('/payroll/my/tax-authorization', { year: 2026, authorized: true }); ok(r.status === 200, 'Nhân viên tự đăng ký ủy quyền');
  r = await st1.post('/payroll/my/tax-authorization', { year: 2019, authorized: true }); ok(r.status === 400, 'Năm không có thu nhập: không đăng ký được');
  r = await hr.get('/payroll/tax/settlement?year=2026');
  ok(r.data.rows.find((x) => x.user_id === s2.id).authorized && r.data.rows.find((x) => x.user_id === s1.id).self_registered, 'Đọc lại trạng thái ủy quyền');
  r = await hr.get('/payroll/tax/settlement/export?year=2026', true);
  ok(r.status === 200 && r.data.slice(0, 2).toString() === 'PK', 'Xuất Excel 05-1/BK-QTT-TNCN');
  const bk = readXlsx(r.data);
  ok(bk.length === 2 && bk[0].rows[0][0] === '[06] STT' && bk[0].rows[0].some((h) => /\[22\]/.test(h)) && bk[1].rows.some((x) => /phần mềm của cơ quan thuế/.test(x[0])), 'Bảng kê có cột theo phụ lục 05-1 và ghi chú chỉ là bảng hỗ trợ');
  const bkS2 = bk[0].rows.find((x) => x[1] === s2.full_name);
  ok(bkS2 && bkS2[2] === '8000000002' && bkS2[4] === 'x' && Number(bkS2[6]) === T2.taxable && Number(bkS2[11]) === T2.family, 'Dòng bảng kê: MST, đánh dấu ủy quyền, thu nhập chịu thuế', bkS2);
  r = await st2.get('/payroll/my/income?year=2026');
  ok(r.status === 200 && r.data.row && r.data.row.taxable === tnct && r.data.detail.length === 1 && r.data.authorization.authorized, 'Thu nhập năm của tôi: chỉ kỳ đã gửi phiếu, đúng số liệu', r.data);
  r = await st2.get('/payroll/my/income?year=abc'); ok(r.status === 400, 'Năm sai → 400');
  r = await admin.get('/payroll/my/income?year=2026'); ok(r.status === 200 && !r.data.row, 'Người không có lương: thu nhập năm trống');

  // ---------------------------------------------------------------- 10. Mở lại, xóa kỳ, nhật ký không có số tiền
  r = await dir.post(`/payroll/periods/${pid}/reopen`, { reason: 'Điều chỉnh' }); ok(r.status === 200, 'Mở lại kỳ đã gửi phiếu');
  r = await st2.get(`/payroll/slips/${pid}`); ok(r.status === 404, 'Phiếu tạm ẩn khi kỳ mở lại');
  r = await hr.del(`/payroll/periods/${pid}`); ok(r.status === 200, 'Xóa kỳ đã mở lại');
  ok(g('SELECT deducted_period_id d FROM pr_advances WHERE id=?', adv1).d === null, 'Xóa kỳ: trả lại khoản ứng để khấu trừ kỳ khác');
  const auditRows = q(`SELECT action, summary, data FROM audit_logs WHERE action LIKE 'payroll.%'`);
  const auditLeak = auditRows.filter((a) => leak(`${a.summary} ${a.data || ''}`) || /0123456789012345/.test(`${a.summary} ${a.data || ''}`));
  ok(auditRows.length > 20 && !auditLeak.length, `Nhật ký (${auditRows.length} dòng) không có số tiền, số tài khoản`, auditLeak.slice(0, 3));
  const logLeak = q('SELECT text FROM pr_logs').filter((l) => leak(l.text));
  ok(!logLeak.length, 'Lịch sử kỳ lương không có số tiền');
  r = await st2.get('/search?q=luong'); ok(r.status === 200 && !leak(JSON.stringify(r.data)), 'Tìm kiếm toàn cục không có số tiền');
  r = await st2.get('/me/portal').catch(() => ({ status: 0 }));

  // ---------------------------------------------------------------- 11. Mẫu minh họa cũ vẫn chạy (tương thích)
  r = await hr.post('/payroll/periods', { template_id: tMH.id, month: 10, year: 2026, add_all: false });
  const pOld = r.data.id;
  r = await hr.post(`/payroll/periods/${pOld}/import`, { text: `Tên đăng nhập\tHệ số lương\tNgày công thực tế\n${s1.username}\t2,34\t22\n${s2.username}\t3,00\t20` });
  ok(r.status === 200 && r.data.imported === 2, 'Mẫu cũ: dán dữ liệu từ Excel');
  r = await hr.get(`/payroll/periods/${pOld}`);
  ok(r.data.rows.length === 2 && r.data.rows.find((x) => x.user_id === s1.id).calc.LUONG_HS === R0(2.34 * r.data.def.constants.find((c) => c.code === 'LCS').value), 'Mẫu cũ: công thức tính đúng', r.data.rows[0].calc);
  ok(r.data.has_sources === false, 'Mẫu cũ không có cột hệ thống');
  r = await hr.post(`/payroll/periods/${pOld}/submit`); ok(r.status === 200, 'Mẫu cũ: trình duyệt');

  // ---------------------------------------------------------------- 12. Đẩy số liệu ngược về hồ sơ nhân sự (dòng 527; chỉ cổng Rust)
  // Dùng KỲ LƯƠNG RIÊNG, đặt ở cuối: khối này phải sửa tay một ô lấy nguồn từ hồ sơ, mà làm thế
  // trên kỳ chính thì đổi luôn số thực lĩnh và phá các phép kiểm cộng dồn năm ở các mục trên.
  // Nhận biết cổng Rust qua DANH MỤC NGUỒN, không qua chính tuyến cần kiểm (lấy chính nó ra dò thì
  // khi tuyến hỏng lại tưởng là "đang chạy vào Node" rồi bỏ qua êm).
  {
    const nguon = (await hr.get('/payroll/sources')).data.groups || [];
    const laRust = nguon.some((g) => g.key === 'hrm' && (g.items || []).some((i) => i.key === 'hrm.tax_policy'));
    if (laRust) {
      let rD = await hr.post('/payroll/periods', { template_id: tVC.id, month: 8, year: 2026, add_all: true, name: 'Kỳ thử đẩy về hồ sơ' });
      const pD = rD.data && rD.data.id;
      ok(rD.status === 200 && pD, 'Lập kỳ riêng để thử đẩy về hồ sơ', rD.data);
      const hD = (await hr.get(`/payroll/periods/${pD}`)).data.rows.find((x) => x.user_id === s2.id);
      const cuHSL = Number(hD && hD.data && hD.data.HSL);
      // Phải LỆCH thật so với hồ sơ: cộng thêm chứ đừng gõ một con số cố định — hồ sơ gieo sẵn có
      // thể đang đúng bằng con số đó, khi ấy không có chỗ lệch nào và cả khối dưới thành vô nghĩa.
      const hslMoi = Math.round((cuHSL + 0.42) * 100) / 100;
      ok(Number.isFinite(cuHSL) && cuHSL > 0, 'Kỳ riêng lấy được hệ số lương từ hồ sơ', hD && hD.data);

      rD = await hr.put(`/payroll/periods/${pD}/rows/${hD.id}`, { code: 'HSL', value: String(hslMoi) });
      ok(rD.status === 200, 'Sửa tay hệ số lương trong bảng lương (chưa sửa hồ sơ)', rD.data);

      // CANH ĐIỀU KIỆN DÒ: đã xác định là cổng Rust thì tuyến này PHẢI có VÀ PHẢI thấy chỗ lệch —
      // trượt một trong hai tức là cả khối dưới bị bỏ qua âm thầm mà cổng vẫn báo ĐẠT.
      const xem = await hr.get(`/payroll/periods/${pD}/sync-back`);
      ok(xem.status === 200 && xem.data.count > 0, 'Cổng Rust thấy chỗ lệch để đẩy về hồ sơ (trượt là khối dưới bị bỏ qua)', xem.data || xem.status);
      ok(xem.data.items.some((x) => x.user_id === s2.id && x.field === 'salary_coef' && Number(x.payroll) === hslMoi && Number(x.hrm) === cuHSL), 'Xem trước chỉ rõ ai, trường nào, số cũ và số mới', xem.data.items);
      ok((await hr.post(`/payroll/periods/${pD}/sync-back`, {})).status === 400, 'Chưa duyệt bảng lương thì chưa đẩy về hồ sơ');

      ok((await hr.post(`/payroll/periods/${pD}/submit`)).status === 200, 'Kỳ riêng: trình duyệt');
      ok((await dir.post(`/payroll/periods/${pD}/approve`, { note: 'Đồng ý' })).status === 200, 'Kỳ riêng: duyệt');

      ok((await dir.post(`/payroll/periods/${pD}/sync-back`, {})).status === 403, 'Người duyệt không đẩy về hồ sơ');
      ok((await admin.get(`/payroll/periods/${pD}/sync-back`)).status === 403, 'Quản trị hệ thống không xem chỗ lệch');
      ok((await hr.post(`/payroll/periods/${pD}/sync-back`, { user_ids: [] })).status === 400, 'Chọn rỗng → 400');

      rD = await hr.post(`/payroll/periods/${pD}/sync-back`, { user_ids: [s2.id] });
      ok(rD.status === 200 && rD.data.created === 1 && rD.data.requests[0] && rD.data.requests[0].user_id === s2.id, 'Đẩy về hồ sơ: dựng đề xuất cho nhân sự duyệt', rD.data);
      const crid = rD.data.requests[0] && rD.data.requests[0].request_id;
      if (crid) {
        // Hồ sơ CHƯA đổi: đây mới là đề xuất, người làm lương không sửa thẳng hồ sơ.
        ok(Number((await hr.get(`/hrm/people/${s2.id}`)).data.profile.salary_coef) === cuHSL, 'Hồ sơ chưa đổi khi đề xuất còn chờ duyệt');
        const cr = await hr.get(`/hrm/changes/${crid}`);
        ok(cr.status === 200 && cr.data.source === 'payroll' && Number(cr.data.source_id) === pD, 'Đề xuất ghi rõ đến từ bảng lương nào', { s: cr.data.source, id: cr.data.source_id });
        const tai = typeof cr.data.payload === 'string' ? JSON.parse(cr.data.payload) : (cr.data.payload || {});
        ok(Number(tai.salary_coef) === hslMoi, 'Nội dung đề xuất đúng hệ số mới', cr.data.payload);

        // Nhân sự duyệt thì hồ sơ mới đổi — vòng khép kín hai chiều.
        ok((await hr.post(`/hrm/changes/${crid}/approve`, {})).status === 200, 'Nhân sự duyệt đề xuất từ bảng lương');
        ok(Number((await hr.get(`/hrm/people/${s2.id}`)).data.profile.salary_coef) === hslMoi, 'Hồ sơ nhận hệ số mới sau khi duyệt');
        ok((await hr.get(`/payroll/periods/${pD}/sync-back`)).data.items.every((x) => !(x.user_id === s2.id && x.field === 'salary_coef')), 'Đẩy xong thì hết lệch');
        ok((await hr.post(`/payroll/periods/${pD}/sync-back`, { user_ids: [s2.id] })).status === 400, 'Không còn lệch thì không dựng đề xuất rỗng');

        // Trả hồ sơ về số cũ để các bộ kiểm khác không bị lệch theo.
        await hr.put(`/hrm/people/${s2.id}`, { salary_coef: cuHSL });
      }
    }
  }

  process.exit(summary('API LƯƠNG') ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
