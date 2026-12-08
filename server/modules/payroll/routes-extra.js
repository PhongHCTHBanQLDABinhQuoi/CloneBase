'use strict';
/**
 * API bổ sung của module Lương (đợt 3): danh mục nguồn dữ liệu, cấu hình tham số lương – thuế – bảo hiểm,
 * lấy dữ liệu nguồn cho kỳ, kỳ tổng hợp, in bảng lương / phiếu hàng loạt, theo dõi xác nhận phiếu, tệp chuyển khoản,
 * quyết toán thuế TNCN năm (bảng hỗ trợ 05-1/BK-QTT-TNCN), "Thu nhập năm của tôi".
 *
 * Mọi API kiểm quyền payroll.* TRỰC TIẾP trên user.perms (quản trị hệ thống '*' không tự xem được).
 * Không đưa số tiền vào thông báo, nhật ký (audit), tìm kiếm.
 */
const { ah, validate, badRequest, notFound, conflict, toInt, now, today } = require('../../core/http');
const { buildXlsx } = require('../../lib/xlsx');
const S = require('./service');
const P = require('./presets');
const W = require('./words');
const { BK05_COLUMNS } = require('./tax');

const { PERM, canManage, need, monthLabel } = S;
/** Bỏ dấu tiếng Việt, giữ chữ hoa/thường (nội dung chuyển khoản ngân hàng thường không nhận dấu). */
const stripMarks = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

function buildExtraRoutes(r, ctx) {
  const { db, audit, notify } = ctx;
  const svc = ctx.payrollService;
  const manageOnly = need(PERM.manage);
  const readOnly = need(PERM.manage, PERM.approve, PERM.viewAll);
  const nameOf = (uid) => (uid ? db.value('SELECT full_name FROM users WHERE id = ?', uid) || '' : '');
  const yearOf = (q) => { const y = toInt(q); if (!y || y < 2000 || y > 2100) throw badRequest('Năm không hợp lệ'); return y; };
  const sendXlsx = (res, filename, sheets) => {
    const buf = buildXlsx(sheets);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buf);
  };

  // ============================================================================= DANH MỤC NGUỒN, MẪU DỰNG SẴN
  r.get('/sources', manageOnly, (req, res) => {
    res.json({
      groups: svc.sources.catalog(),
      roles: S.ROLES,
      presets: P.PRESETS.map((p) => ({ key: p.key, name: p.name, description: p.description, columns: p.columns.length, constants: p.constants.length })),
    });
  });

  // ============================================================================= CẤU HÌNH THAM SỐ
  r.get('/config', readOnly, (req, res) => {
    const cfg = svc.config.load();
    res.json({
      items: svc.config.ITEMS.map((it) => ({ key: it.key, name: it.name, kind: it.kind, unit: it.unit || null, versions: cfg.items[it.key] || [] })),
      tax: cfg.tax, signers: cfg.signers, customized: !!cfg.customized, updated_at: cfg.updated_at || null, updated_by_name: nameOf(cfg.updated_by),
      current: svc.config.resolve(today()), can_edit: canManage(req.user),
    });
  });
  r.put('/config', manageOnly, ah(async (req, res) => {
    let saved;
    try { saved = svc.config.save(req.body || {}, req.user.id); } catch (e) { throw badRequest(e.message); }
    audit.log(req, 'payroll.config.update', 'payroll_config', null, 'Cập nhật tham số lương, bảo hiểm, thuế TNCN', { items: Object.keys(saved.items).length, tax_versions: saved.tax.length });
    res.json({ ok: true });
  }));
  r.post('/config/reset', manageOnly, ah(async (req, res) => {
    svc.config.reset(req.user.id);
    audit.log(req, 'payroll.config.reset', 'payroll_config', null, 'Khôi phục tham số lương, bảo hiểm, thuế TNCN về mặc định');
    res.json({ ok: true });
  }));

  // ============================================================================= QUYẾT TOÁN THUẾ TNCN NĂM
  r.get('/tax/settlement', readOnly, (req, res) => {
    const year = yearOf(req.query.year || new Date().getFullYear());
    const data = svc.tax.settlement(year);
    audit.log(req, 'payroll.tax.view', 'pr_tax', year, `Xem bảng tổng hợp quyết toán thuế TNCN năm ${year}`);
    res.json({ ...data, can_edit: canManage(req.user) });
  });
  r.put('/tax/settlement/authorize', manageOnly, ah(async (req, res) => {
    const data = validate(req.body, {
      year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm' },
      user_id: { type: 'int', required: true, label: 'Người' }, authorized: { type: 'bool', required: true },
    });
    if (!db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', data.user_id)) throw notFound('Không tìm thấy người này');
    svc.tax.setAuthorization(data.year, data.user_id, data.authorized, { by: req.user.id, self: false });
    audit.log(req, 'payroll.tax.authorize', 'pr_tax', data.year, `${data.authorized ? 'Đánh dấu' : 'Bỏ đánh dấu'} ủy quyền quyết toán thuế TNCN năm ${data.year}: ${nameOf(data.user_id)}`);
    res.json({ ok: true });
  }));
  r.get('/tax/settlement/export', manageOnly, (req, res) => {
    const year = yearOf(req.query.year || new Date().getFullYear());
    const data = svc.tax.settlement(year);
    const ids = svc.taxIds(data.rows.map((x) => x.user_id));
    let stt = 0;
    const rows = data.rows.map((x) => {
      const id = ids.get(x.user_id) || {};
      const a = x.authorized;
      return {
        stt: ++stt, full_name: x.full_name, tax_code: id.tax_code || '', id_number: id.tax_code ? '' : (id.id_number || ''),
        auth_mark: a ? 'x' : '', blank: '', zero: 0,
        taxable: x.taxable, npt_count: x.npt_count, family: x.family, insurance: x.insurance, assessable: x.assessable, withheld: x.withheld,
        q_due: a ? x.tax_due : '', q_refund: a ? x.refund : '', q_payable: a && !x.exempt_small ? x.payable : (a ? 0 : ''), q_exempt: a && x.exempt_small ? 'x' : '',
      };
    });
    const t = data.totals;
    rows.push({ stt: '', full_name: `Tổng cộng (${t.count} người, ${t.authorized} người ủy quyền)`, tax_code: '', id_number: '', auth_mark: '', blank: '', zero: 0,
      taxable: t.taxable, npt_count: t.npt_count, family: t.family, insurance: t.insurance, assessable: t.assessable, withheld: t.withheld,
      q_due: data.rows.filter((x) => x.authorized).reduce((s, x) => s + x.tax_due, 0), q_refund: data.rows.filter((x) => x.authorized).reduce((s, x) => s + x.refund, 0),
      q_payable: data.rows.filter((x) => x.authorized && !x.exempt_small).reduce((s, x) => s + x.payable, 0), q_exempt: String(data.rows.filter((x) => x.authorized && x.exempt_small).length) });
    const org = svc.org();
    const notes = [
      `BẢNG HỖ TRỢ LẬP PHỤ LỤC 05-1/BK-QTT-TNCN NĂM ${year}`,
      'Chỉ là bảng hỗ trợ đối chiếu số liệu. Tờ khai 05/QTT-TNCN và phụ lục 05-1/BK-QTT-TNCN chính thức phải lập trên phần mềm của cơ quan thuế (HTKK/eTax).',
      `Đơn vị: ${org.name}. Cột theo mẫu 05-1/BK-QTT-TNCN (Phụ lục I Thông tư 89/2026/TT-BTC, thay thế Thông tư 80/2021/TT-BTC) — đối chiếu đúng mẫu của kỳ quyết toán trước khi kê khai.`,
      `Số liệu từ ${data.periods.length} kỳ lương năm ${year} đã duyệt hoặc đã gửi phiếu (theo năm của kỳ lương). Đơn vị tiền: đồng.`,
      `Giảm trừ bản thân tính đủ 12 tháng: ${data.gt.self.toLocaleString('vi-VN')} đồng/tháng; người phụ thuộc: ${data.gt.npt.toLocaleString('vi-VN')} đồng/tháng × số tháng ${data.dependents_source === 'hrm' ? '(theo danh sách người phụ thuộc trong Hồ sơ nhân sự)' : '(theo cột Số người phụ thuộc của các kỳ lương)'}.`,
      `Biểu thuế: ${data.tax ? data.tax.basis : 'chưa cấu hình'} (ngưỡng tháng × 12).`,
      'Cột [24]–[27] chỉ ghi cho cá nhân ủy quyền quyết toán thay. [26] = phải nộp thêm; [25] = nộp thừa (được hoàn hoặc bù trừ); [27] đánh dấu khi số phải nộp thêm không vượt mức được miễn.',
      'Chưa tính các khoản: từ thiện, nhân đạo, khuyến học [18]; quỹ hưu trí tự nguyện [20]; thu nhập tại tổ chức trước khi điều chuyển [13], [23]; nhập bổ sung nếu có.',
      ...data.warnings.map((w) => `Lưu ý: ${w}`),
    ];
    audit.log(req, 'payroll.tax.export', 'pr_tax', year, `Xuất bảng hỗ trợ quyết toán thuế TNCN năm ${year}`, { rows: data.rows.length });
    sendXlsx(res, `ho-tro-05-1-BK-QTT-TNCN-${year}.xlsx`, [
      { name: `05-1 nam ${year}`, columns: BK05_COLUMNS.map((c) => ({ ...c, value: (row) => row[c.key] })), rows },
      { name: 'Ghi chu', columns: [{ label: 'Ghi chú', key: 't', width: 140, type: 'text' }], rows: notes.map((t2) => ({ t: t2 })) },
    ]);
  });

  // ============================================================================= THU NHẬP NĂM CỦA TÔI
  r.get('/my/income', (req, res) => {
    const year = yearOf(req.query.year || new Date().getFullYear());
    const data = svc.tax.settlement(year, { userId: req.user.id, onlySent: true });
    const me = data.rows[0] || null;
    const years = db.all(`SELECT DISTINCT p.year FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL
                          WHERE p.deleted_at IS NULL AND p.status = 'sent' ORDER BY p.year DESC`, req.user.id).map((x) => x.year);
    const au = db.get('SELECT authorized, self_registered, authorized_at FROM pr_tax_settlements WHERE year = ? AND user_id = ?', year, req.user.id);
    res.json({
      year, years, row: me ? { ...me, detail: undefined } : null, detail: me ? me.detail : [],
      gt: data.gt, tax: data.tax ? { from: data.tax.from, basis: data.tax.basis } : null, exempt_max: data.exempt_max,
      authorization: au ? { authorized: !!au.authorized, self_registered: !!au.self_registered, at: au.authorized_at } : { authorized: false },
    });
  });
  r.post('/my/tax-authorization', ah(async (req, res) => {
    const data = validate(req.body, { year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm' }, authorized: { type: 'bool', required: true } });
    const has = db.get(`SELECT 1 FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL
                        WHERE p.deleted_at IS NULL AND p.year = ? AND p.status IN ('approved','sent') LIMIT 1`, req.user.id, data.year);
    if (!has) throw badRequest(`Bạn chưa có thu nhập năm ${data.year} tại đơn vị nên không đăng ký ủy quyền quyết toán được`);
    svc.tax.setAuthorization(data.year, req.user.id, data.authorized, { by: req.user.id, self: true });
    audit.log(req, 'payroll.tax.authorize_self', 'pr_tax', data.year, `${data.authorized ? 'Đăng ký' : 'Hủy đăng ký'} ủy quyền quyết toán thuế TNCN năm ${data.year}`);
    const mgr = ctx.rbac.usersWithPerm(PERM.manage, { exact: true });
    if (data.authorized) {
      notify.send(mgr, {
        type: 'payroll.tax', title: `${req.user.full_name} đăng ký ủy quyền quyết toán thuế TNCN năm ${data.year}`,
        body: 'Đề nghị nhận giấy ủy quyền (mẫu 08/UQ-QTT-TNCN) và kiểm tra điều kiện ủy quyền',
        link: `/payroll?tab=tax&year=${data.year}`, entity: 'pr_tax', entityId: data.year, actorId: req.user.id,
      });
    }
    res.json({ ok: true });
  }));

  // ============================================================================= KỲ LƯƠNG: NGUỒN DỮ LIỆU
  r.post('/periods/:id/sync', manageOnly, ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (p.status !== 'draft') throw badRequest('Chỉ cập nhật dữ liệu nguồn khi kỳ lương còn nháp');
    const r2 = await svc.syncPeriod(p, req.user);
    svc.log(p.id, req.user.id, 'sync', `cập nhật dữ liệu nguồn cho ${r2.rows} người${r2.missing_rows ? `, ${r2.missing_rows} dòng thiếu dữ liệu` : ''}`);
    audit.log(req, 'payroll.period.sync', 'pr_period', p.id, `Cập nhật dữ liệu nguồn: ${p.name}`, { rows: r2.rows, missing_rows: r2.missing_rows, warnings: r2.warnings.length });
    res.json(r2);
  }));
  r.put('/periods/:id/sources', manageOnly, ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (p.status !== 'draft') throw badRequest('Chỉ sửa kỳ nguồn khi kỳ lương còn nháp');
    if ((p.kind || 'monthly') !== 'summary') throw badRequest('Chỉ kỳ tổng hợp mới có kỳ nguồn');
    const { source_ids: ids, add_people: addPeople } = validate(req.body, { source_ids: { type: 'array', of: 'int', required: true, label: 'Kỳ nguồn' }, add_people: { type: 'bool' } });
    const list = [...new Set(ids)];
    if (!list.length) throw badRequest('Cần chọn ít nhất một kỳ nguồn đã duyệt');
    if (list.length > 60) throw badRequest('Tối đa 60 kỳ nguồn');
    for (const sid of list) {
      if (sid === p.id) throw badRequest('Không chọn chính kỳ này làm kỳ nguồn');
      const sp = db.get('SELECT id, name, status FROM pr_periods WHERE id = ? AND deleted_at IS NULL', sid);
      if (!sp) throw notFound(`Không tìm thấy kỳ nguồn #${sid}`);
      if (!['approved', 'sent'].includes(sp.status)) throw badRequest(`Kỳ nguồn "${sp.name}" chưa được duyệt`);
    }
    let added = 0;
    db.tx(() => {
      db.run('UPDATE pr_periods SET sources_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(list), now(), p.id);
      if (addPeople) {
        const def = svc.defOf(p);
        const uids = db.all(`SELECT DISTINCT user_id FROM pr_rows WHERE deleted_at IS NULL AND period_id IN (${list.map(() => '?').join(',')})`, ...list).map((x) => x.user_id);
        added = svc.addRows(p, uids, svc.compileDef(def), svc.envOf(p, def));
      }
    });
    svc.log(p.id, req.user.id, 'sources', `chọn ${list.length} kỳ nguồn${added ? `, thêm ${added} người` : ''}`);
    audit.log(req, 'payroll.period.sources', 'pr_period', p.id, `Sửa kỳ nguồn của kỳ tổng hợp: ${p.name}`, { sources: list, added });
    const r2 = await svc.syncPeriod(svc.getPeriod(p.id), req.user);
    res.json({ ok: true, added, sync: r2 });
  }));

  // ============================================================================= IN BẢNG LƯƠNG, PHIẾU HÀNG LOẠT
  r.get('/periods/:id/print', readOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    const def = svc.defOf(p);
    const rows = svc.periodRows(p.id);
    const tot = svc.totals(def, rows);
    const cfg = svc.config.load();
    const net = svc.roleCode(def, 'net');
    const gross = svc.roleCode(def, 'gross');
    audit.log(req, 'payroll.period.print', 'pr_period', p.id, `In bảng lương: ${p.name}`);
    const director = toInt(ctx.settings.get('org.director_user_id', null));
    res.json({
      period: { id: p.id, name: p.name, month: p.month, year: p.year, status: p.status, kind: p.kind || 'monthly', approved_at: p.approved_at, created_at: p.created_at },
      org: svc.org(),
      columns: def.columns.map((c) => ({ code: c.code, name: c.name, kind: c.kind, grp: c.grp, show_on_slip: c.show_on_slip, formula: !!c.formula })),
      rows: rows.map((x) => ({ user_id: x.user_id, full_name: x.full_name, title: x.title, department_id: x.department_id, department_name: x.department_name,
        v: Object.fromEntries(def.columns.map((c) => [c.code, svc.valueOf(def, x, c.code)])), has_error: Object.keys(x.errors || {}).length > 0 })),
      totals: tot,
      roles: { net, gross },
      words: {
        net: net && typeof tot.all.sums[net] === 'number' ? W.soTienBangChu(tot.all.sums[net]) : null,
        gross: gross && typeof tot.all.sums[gross] === 'number' ? W.soTienBangChu(tot.all.sums[gross]) : null,
      },
      signers: {
        ...cfg.signers,
        preparer_name: nameOf(p.submitted_by || p.created_by),
        head_name: cfg.signers.head_name || nameOf(director),
      },
    });
  });
  r.get('/periods/:id/slips-all', readOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    const rows = svc.periodRows(p.id);
    const only = String(req.query.user_ids || '').split(',').map(Number).filter(Boolean);
    const list = only.length ? rows.filter((x) => only.includes(x.user_id)) : rows;
    audit.log(req, 'payroll.slip.print_all', 'pr_period', p.id, `In phiếu lương hàng loạt: ${p.name}`, { count: list.length });
    res.json({ period: { id: p.id, name: p.name, month: p.month, year: p.year, status: p.status }, slips: list.map((x) => svc.slipFor(p, x)) });
  });

  // ============================================================================= XÁC NHẬN PHIẾU LƯƠNG
  r.get('/periods/:id/acks', readOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    const rows = db.all(`SELECT r.user_id, r.full_name, r.username, r.department_name, v.viewed_at, v.confirmed_at, v.confirm_note,
        (SELECT status FROM pr_inquiries i WHERE i.period_id = r.period_id AND i.user_id = r.user_id AND i.deleted_at IS NULL) AS inquiry_status
      FROM pr_rows r LEFT JOIN pr_slip_views v ON v.period_id = r.period_id AND v.user_id = r.user_id
      WHERE r.period_id = ? AND r.deleted_at IS NULL ORDER BY r.department_name, r.full_name`, p.id);
    const total = rows.length;
    const viewed = rows.filter((x) => x.viewed_at).length;
    const confirmed = rows.filter((x) => x.confirmed_at).length;
    const last = db.get(`SELECT created_at FROM pr_logs WHERE period_id = ? AND action = 'remind' ORDER BY id DESC LIMIT 1`, p.id);
    res.json({ status: p.status, sent_at: p.sent_at, total, viewed, confirmed, rate: total ? Math.round((confirmed * 1000) / total) / 10 : 0, rows, last_remind_at: last ? last.created_at : null });
  });
  r.post('/periods/:id/remind', manageOnly, ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (p.status !== 'sent') throw badRequest('Chỉ nhắc xác nhận khi phiếu lương đã được gửi');
    const last = db.get(`SELECT created_at FROM pr_logs WHERE period_id = ? AND action = 'remind' ORDER BY id DESC LIMIT 1`, p.id);
    const minGap = 30 * 60 * 1000;
    if (last && Date.now() - new Date(last.created_at.replace(' ', 'T')).getTime() < minGap) throw conflict('Vừa nhắc xác nhận gần đây, vui lòng thử lại sau 30 phút');
    const ids = db.all(`SELECT r.user_id FROM pr_rows r LEFT JOIN pr_slip_views v ON v.period_id = r.period_id AND v.user_id = r.user_id
                        WHERE r.period_id = ? AND r.deleted_at IS NULL AND v.confirmed_at IS NULL`, p.id).map((x) => x.user_id);
    if (!ids.length) throw badRequest('Mọi người đã xác nhận phiếu lương');
    const n = notify.send(ids, {
      type: 'payroll.slip', title: 'Nhắc xác nhận phiếu lương',
      body: `Phiếu lương tháng ${monthLabel(p)} của bạn chưa được xác nhận. Mở liên kết để xem và xác nhận đã nhận phiếu.`,
      link: `/payroll/slips/${p.id}`, entity: 'pr_period', entityId: p.id, actorId: req.user.id,
    });
    svc.log(p.id, req.user.id, 'remind', `nhắc ${ids.length} người xác nhận phiếu lương`);
    audit.log(req, 'payroll.period.remind', 'pr_period', p.id, `Nhắc xác nhận phiếu lương: ${p.name}`, { recipients: ids.length });
    res.json({ ok: true, recipients: n });
  }));

  // ============================================================================= TỆP CHUYỂN KHOẢN NGÂN HÀNG (chỉ payroll.manage)
  function bankRows(p, { content, plain, includeZero }) {
    const def = svc.defOf(p);
    const net = svc.roleCode(def, 'net');
    if (!net) throw badRequest('Mẫu bảng lương chưa có cột vai trò "Thực lĩnh" để lấy số tiền chuyển khoản');
    const rows = svc.periodRows(p.id);
    const banks = svc.bankAccounts(rows.map((x) => x.user_id));
    const tpl = String(content || '').trim() || `Thanh toan luong thang ${monthLabel(p)} - {ho_ten}`;
    const out = [];
    const missing = [];
    let skipped = 0;
    let stt = 0;
    for (const x of rows) {
      const amount = Math.round(Number(svc.valueOf(def, x, net)) || 0);
      if (amount <= 0 && !includeZero) { skipped++; continue; }
      const b = banks.get(x.user_id) || { bank_account: '', bank_name: '' };
      if (!b.bank_account) missing.push({ user_id: x.user_id, full_name: x.full_name });
      let text = tpl.replace(/\{ho_ten\}/g, plain ? stripMarks(x.full_name).toUpperCase() : x.full_name).replace(/\{thang\}/g, monthLabel(p)).replace(/\{ten_dang_nhap\}/g, x.username);
      if (plain) text = stripMarks(text).replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
      out.push({ stt: ++stt, full_name: plain ? stripMarks(x.full_name).toUpperCase() : x.full_name, bank_account: b.bank_account, bank_name: b.bank_name, amount, content: text.slice(0, 210) });
    }
    return { rows: out, missing, skipped, net };
  }
  r.get('/periods/:id/bank-check', manageOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (!['approved', 'sent'].includes(p.status)) throw badRequest('Chỉ lập tệp chuyển khoản khi bảng lương đã được duyệt');
    const b = bankRows(p, { content: req.query.content, plain: req.query.plain !== '0', includeZero: req.query.include_zero === '1' });
    res.json({ count: b.rows.length, skipped: b.skipped, missing: b.missing, sample_content: b.rows.length ? b.rows[0].content : '', total: b.rows.reduce((s, x) => s + x.amount, 0) });
  });
  r.get('/periods/:id/bank-file', manageOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (!['approved', 'sent'].includes(p.status)) throw badRequest('Chỉ lập tệp chuyển khoản khi bảng lương đã được duyệt');
    const b = bankRows(p, { content: req.query.content, plain: req.query.plain !== '0', includeZero: req.query.include_zero === '1' });
    if (!b.rows.length) throw badRequest('Không có người nào có số tiền thực lĩnh lớn hơn 0');
    audit.log(req, 'payroll.period.bank_export', 'pr_period', p.id, `Xuất tệp chuyển khoản ngân hàng: ${p.name}`, { rows: b.rows.length, missing_accounts: b.missing.length });
    svc.log(p.id, req.user.id, 'bank', `xuất tệp chuyển khoản ngân hàng (${b.rows.length} người)`);
    sendXlsx(res, `chuyen-khoan-luong-${p.year}-${String(p.month).padStart(2, '0')}-ky-${p.id}.xlsx`, [{
      name: 'Chuyen khoan',
      columns: [
        { label: 'STT', key: 'stt', width: 6 },
        { label: 'Họ và tên', key: 'full_name', type: 'text', width: 30 },
        { label: 'Số tài khoản', key: 'bank_account', type: 'text', width: 22 },
        { label: 'Ngân hàng', key: 'bank_name', type: 'text', width: 30 },
        { label: 'Số tiền', key: 'amount', type: 'number', width: 16 },
        { label: 'Nội dung', key: 'content', type: 'text', width: 50 },
      ],
      rows: b.rows,
    }]);
  });
}

module.exports = { buildExtraRoutes };
