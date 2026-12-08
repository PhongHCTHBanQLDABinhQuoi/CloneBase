'use strict';
/**
 * API bổ sung đợt 3 của module Nghỉ phép – Công tác (gắn cùng /api/timeoff):
 *  - Nhật ký biến động phép (của tôi / của người khác trong phạm vi), báo cáo biến động xuất Excel
 *  - Quỹ nghỉ bù: xem, Phòng HCTH cộng thủ công / thu hồi khoản nghỉ bù
 *  - Chạy cộng dồn / cấp phép năm (thủ công)
 *  - Lịch tổng quan nhân sự theo ngày (lọc phòng)
 *  - Mẫu in đơn .docx: danh sách biến, mẫu gợi ý, tải lên / sửa / xóa mẫu, in đơn ra .docx
 */
const fs = require('fs');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const { buildXlsx } = require('../../lib/xlsx');
const { renderDocx, listPlaceholders } = require('../../lib/docx-template');
const { VARIABLES, buildData, sampleTemplate } = require('./docx');

function buildExtRoutes(r, ctx) {
  const { db, rbac, audit, notify, files } = ctx;
  const svc = ctx.timeoffService;
  const { fmtD, fmtN } = svc;
  const T = () => now();
  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ Phòng Hành chính - Tổng hợp (quyền quản lý nghỉ phép) được thực hiện'); };
  const canSeeUser = (user, uid) => uid === user.id || svc.canViewAll(user) || rbac.manages(user, uid);
  const yearOf = (v) => { const y = toInt(v); return y && y > 2000 && y < 2200 ? y : Number(today().slice(0, 4)); };
  const sendDocx = (res, name, buf) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send(buf);
  };

  // ================================================================ NHẬT KÝ BIẾN ĐỘNG PHÉP
  const LEDGER_SQL = `SELECT l.*, u.full_name, d.name AS department_name, a.full_name AS actor_name
                      FROM to_ledger l JOIN users u ON u.id = l.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users a ON a.id = l.actor_id`;
  const ledgerOut = (x) => ({ ...x, kind_label: svc.LEDGER_KINDS[x.kind] || x.kind, fund_label: svc.FUNDS[x.fund] || x.fund });

  /** Nhật ký biến động của một người (mặc định: của tôi). */
  r.get('/ledger', (req, res) => {
    const uid = toInt(req.query.user_id) || req.user.id;
    if (!canSeeUser(req.user, uid)) throw forbidden('Bạn không có quyền xem nhật ký biến động phép của người này');
    const where = ['l.user_id = ?']; const p = [uid];
    if (req.query.year) { where.push('(l.year = ? OR substr(l.created_at, 1, 4) = ?)'); p.push(yearOf(req.query.year), String(yearOf(req.query.year))); }
    if (svc.FUNDS[req.query.fund]) { where.push('l.fund = ?'); p.push(req.query.fund); }
    const rows = db.all(`${LEDGER_SQL} WHERE ${where.join(' AND ')} ORDER BY l.created_at DESC, l.id DESC LIMIT 2000`, ...p).map(ledgerOut);
    res.json({ user_id: uid, full_name: svc.nameOf(uid), rows, kinds: svc.LEDGER_KINDS, funds: svc.FUNDS });
  });

  /**
   * Báo cáo biến động phép (toàn cơ quan hoặc phòng mình quản lý): tổng hợp người × quỹ (cộng, trừ, còn) và chi tiết từng dòng.
   * format=xlsx → tệp Excel 2 trang tính (Tổng hợp, Chi tiết); format=csv → chi tiết; mặc định JSON.
   */
  r.get('/ledger/report', (req, res) => {
    const year = yearOf(req.query.year);
    const all = svc.canViewAll(req.user);
    if (!all && !req.user.managedDeptIds.length) throw forbidden('Bạn không có quyền xem báo cáo biến động phép');
    const where = ['l.year = ?']; const p = [year];
    let deptIds = all ? null : req.user.managedDeptIds;
    if (req.query.department_id) {
      const d = toInt(req.query.department_id);
      if (!all && !deptIds.includes(d)) throw forbidden('Bạn không có quyền xem báo cáo phòng này');
      deptIds = [...rbac.withDescendants([d])];
    }
    if (deptIds) { where.push(`u.department_id IN (${deptIds.map(() => '?').join(',')})`); p.push(...deptIds); }
    if (svc.FUNDS[req.query.fund]) { where.push('l.fund = ?'); p.push(req.query.fund); }
    if (svc.LEDGER_KINDS[req.query.kind]) { where.push('l.kind = ?'); p.push(req.query.kind); }
    const rows = db.all(`${LEDGER_SQL} WHERE ${where.join(' AND ')} ORDER BY d.sort_order, u.full_name, l.created_at, l.id`, ...p).map(ledgerOut);
    const sum = new Map();
    for (const x of rows) {
      const k = `${x.user_id}|${x.fund}`;
      const s = sum.get(k) || { user_id: x.user_id, full_name: x.full_name, department_name: x.department_name, fund: x.fund, fund_label: x.fund_label, plus: 0, minus: 0, net: 0, count: 0 };
      if (x.days >= 0) s.plus = svc.rd(s.plus + x.days); else s.minus = svc.rd(s.minus - x.days);
      s.net = svc.rd(s.plus - s.minus); s.count++;
      sum.set(k, s);
    }
    const summary = [...sum.values()];
    const detailCols = [
      { label: 'Thời điểm', key: 'created_at', width: 18 }, { label: 'Họ và tên', key: 'full_name', width: 26 }, { label: 'Phòng', key: 'department_name', width: 28 },
      { label: 'Quỹ', key: 'fund_label', width: 18 }, { label: 'Năm', key: 'year', type: 'number', width: 8 }, { label: 'Loại biến động', key: 'kind_label', width: 28 },
      { label: 'Số ngày (+ cộng, − trừ)', key: 'days', type: 'number', width: 14 }, { label: 'Số giờ', key: 'hours', type: 'number', width: 10 },
      { label: 'Đơn', value: (x) => (x.request_id ? `#${x.request_id}` : ''), width: 8 }, { label: 'Kỳ', key: 'period', width: 10 },
      { label: 'Người thực hiện', value: (x) => x.actor_name || 'Hệ thống', width: 22 }, { label: 'Nội dung, lý do', key: 'note', width: 60 },
    ];
    if (req.query.format === 'xlsx') {
      const buf = buildXlsx([
        { name: 'Tổng hợp', columns: [
          { label: 'Họ và tên', key: 'full_name', width: 26 }, { label: 'Phòng', key: 'department_name', width: 28 }, { label: 'Quỹ', key: 'fund_label', width: 18 },
          { label: 'Tổng cộng (ngày)', key: 'plus', type: 'number', width: 14 }, { label: 'Tổng trừ (ngày)', key: 'minus', type: 'number', width: 14 },
          { label: 'Biến động thuần (ngày)', key: 'net', type: 'number', width: 16 }, { label: 'Số dòng', key: 'count', type: 'number', width: 9 },
        ], rows: summary },
        { name: 'Chi tiết', columns: detailCols, rows },
      ]);
      audit.log(req, 'timeoff.ledger_export', 'settings', null, `Xuất báo cáo biến động phép năm ${year} (${rows.length} dòng)`);
      const name = `bao-cao-bien-dong-phep-${year}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
      return res.send(buf);
    }
    if (req.query.format === 'csv') return sendCsv(res, `bien-dong-phep-${year}.csv`, detailCols, rows);
    res.json({ year, rows: rows.slice(0, 3000), total: rows.length, summary, kinds: svc.LEDGER_KINDS, funds: svc.FUNDS });
  });

  // ================================================================ QUỸ NGHỈ BÙ
  r.get('/comp', (req, res) => {
    const uid = toInt(req.query.user_id) || req.user.id;
    if (!canSeeUser(req.user, uid)) throw forbidden('Bạn không có quyền xem quỹ nghỉ bù của người này');
    res.json({ user_id: uid, full_name: svc.nameOf(uid), ...svc.compBalance(uid), expiry_months: Number(svc.cfg('comp_expiry_months')) || 0 });
  });
  /** Phòng HCTH cộng nghỉ bù thủ công (VD: làm việc ngày nghỉ theo chỉ đạo, chưa đăng ký trên hệ thống). */
  r.post('/comp', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, {
      user_id: { type: 'int', required: true, label: 'Nhân sự' }, hours: { type: 'number', required: true, min: 0.25, max: 200, label: 'Số giờ nghỉ bù' },
      work_date: { type: 'date', required: true, label: 'Ngày làm việc phát sinh nghỉ bù' }, note: { type: 'string', required: true, max: 500, label: 'Căn cứ, lý do' },
    });
    const u = svc.userRow(d.user_id);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    const g = db.tx(() => {
      const id = db.insert('to_comp_grants', {
        user_id: u.id, source_type: 'manual', source_id: null, work_date: d.work_date, hours: svc.rd(d.hours), days: svc.rd(d.hours / svc.hpd()),
        expires_on: Number(svc.cfg('comp_expiry_months')) > 0 ? svc.addMonths(d.work_date, Number(svc.cfg('comp_expiry_months'))) : null,
        note: d.note, status: 'active', created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      const row = db.get('SELECT * FROM to_comp_grants WHERE id = ?', id);
      svc.ledger({ userId: u.id, year: Number(d.work_date.slice(0, 4)), fund: 'comp', kind: 'comp_grant', days: row.days, hours: row.hours, grantId: id, actorId: req.user.id,
        note: `Phòng HCTH cộng nghỉ bù ngày ${fmtD(d.work_date)}: ${svc.fmtH(row.hours)}${row.expires_on ? `, hạn dùng đến ${fmtD(row.expires_on)}` : ''}; ${d.note}` });
      return row;
    });
    notify.send([u.id], { type: 'timeoff.balance', title: `Phòng HCTH cộng ${svc.fmtH(g.hours)} nghỉ bù cho bạn`, body: d.note, link: '/timeoff/balances', actorId: req.user.id });
    audit.log(req, 'timeoff.comp_add', 'user', u.id, `Cộng ${svc.fmtH(g.hours)} nghỉ bù cho ${u.full_name} (ngày ${fmtD(d.work_date)})`, { hours: g.hours, note: d.note });
    res.json({ ok: true, id: g.id, days: g.days, expires_on: g.expires_on });
  }));
  r.post('/comp/:gid/revoke', ah(async (req, res) => {
    needManage(req);
    const g = db.get(`SELECT * FROM to_comp_grants WHERE id = ? AND status = 'active'`, toInt(req.params.gid));
    if (!g) throw notFound('Không tìm thấy khoản nghỉ bù đang hiệu lực');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 500, label: 'Lý do thu hồi' } });
    let left = 0;
    db.tx(() => {
      if (g.source_type === 'manual' || !g.source_id) {
        db.run(`UPDATE to_comp_grants SET source_id = id WHERE id = ?`, g.id);
        left = svc.revokeCompGrant(g.source_type, g.id, req.user.id, reason);
      } else left = svc.revokeCompGrant(g.source_type, g.source_id, req.user.id, reason);
    });
    notify.send([g.user_id], { type: 'timeoff.balance', title: 'Phòng HCTH thu hồi một khoản nghỉ bù của bạn', body: reason, link: '/timeoff/balances', actorId: req.user.id });
    audit.log(req, 'timeoff.comp_revoke', 'user', g.user_id, `Thu hồi khoản nghỉ bù #${g.id} của ${svc.nameOf(g.user_id)}: ${fmtN(left)} ngày còn lại`, { reason });
    res.json({ ok: true, revoked_days: left });
  }));

  /** Chạy cấp / cộng dồn phép năm và ghi nhận hết hạn ngay (không chờ tác vụ ngày 01). */
  r.post('/balances/accrue', ah(async (req, res) => {
    needManage(req);
    const r1 = svc.runAccrual(req.user.id);
    const x = svc.logExpirations();
    audit.log(req, 'timeoff.accrue', 'settings', null, `Chạy ${r1.mode === 'monthly' ? 'cộng dồn' : 'cấp'} phép năm ${r1.year}: ${r1.changed} người có biến động; ${x} khoản hết hạn`);
    res.json({ ...r1, expired: x });
  }));

  // ================================================================ LỊCH TỔNG QUAN NHÂN SỰ
  /**
   * Lịch tổng quan theo ngày: nhân sự (lọc phòng) × ngày, ô là các buổi nghỉ / công tác (đã duyệt; chờ duyệt nếu được xem đơn).
   * Lý do nghỉ không trả về. can_create: người có quyền tạo hộ đơn ngay trên lịch.
   */
  r.get('/overview', (req, res) => {
    const from = svc.validDate(req.query.from) ? req.query.from : `${today().slice(0, 7)}-01`;
    let to = svc.validDate(req.query.to) ? req.query.to : null;
    if (!to) { const d = ctx.calendar.parse(from); to = ctx.calendar.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
    if (to < from) throw badRequest('Khoảng ngày không hợp lệ');
    if ((ctx.calendar.parse(to) - ctx.calendar.parse(from)) / 86400000 > 62) throw badRequest('Tối đa 62 ngày mỗi lần xem');
    const uw = [`u.deleted_at IS NULL`, `u.status = 'active'`, `lower(u.username) <> 'admin'`]; const up = [];
    const dep = toInt(req.query.department_id);
    if (dep) { const ids = [...rbac.withDescendants([dep])]; uw.push(`u.department_id IN (${ids.map(() => '?').join(',')})`); up.push(...ids); }
    const q = String(req.query.q || '').trim();
    const users = db.all(`SELECT u.id, u.full_name, u.title, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
                          LEFT JOIN positions p ON p.id = u.position_id WHERE ${uw.join(' AND ')}
                          ORDER BY COALESCE(d.sort_order, 99), COALESCE(p.level, 9), u.sort_order, u.full_name`, ...up)
      .filter((u) => !q || ctx.http.unaccent(u.full_name).includes(ctx.http.unaccent(q)));
    const ids = users.map((u) => u.id);
    const rows = ids.length ? db.all(`SELECT d.date, d.part, d.portion, d.from_time, d.to_time, d.hours, r.id AS request_id, r.user_id, r.department_id, r.type_code, r.type_name,
                                        r.kind, r.status, r.approver_id, r.created_by, r.handover_user_id, r.decided_by, t.color
                                      FROM to_request_days d JOIN to_requests r ON r.id = d.request_id LEFT JOIN to_types t ON t.id = r.type_id
                                      WHERE r.deleted_at IS NULL AND r.status IN ('approved','pending') AND d.date BETWEEN ? AND ?
                                        AND r.user_id IN (${ids.map(() => '?').join(',')}) ORDER BY d.date`, from, to, ...ids) : [];
    const me = req.user;
    const items = rows.map((x) => ({ ...x, id: x.request_id, can_open: svc.canView(me, { ...x, id: x.request_id }) }))
      .filter((x) => x.status === 'approved' || x.can_open)
      .map((x) => ({ date: x.date, part: x.part, portion: x.portion, from_time: x.from_time, to_time: x.to_time, hours: x.hours, request_id: x.request_id, user_id: x.user_id,
        type_code: x.type_code, type_name: x.type_name, kind: x.kind, status: x.status, color: x.color, can_open: x.can_open }));
    const hs = ctx.calendar.holidaySet();
    const hol = new Map(db.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', from, to).map((h) => [h.date, h.name]));
    const days = [];
    for (let d = from; d <= to; d = svc.nextDay(d)) days.push({ date: d, dow: ctx.calendar.parse(d).getDay(), working: ctx.calendar.isWorkingDay(d, hs), holiday: hol.get(d) || null });
    const locked = svc.lockedMonths(days.map((d) => d.date)).map((x) => x.month);
    res.json({ from, to, days, users, items, can_create: svc.canManage(me), locked_months: locked });
  });

  // ================================================================ MẪU IN ĐƠN .DOCX
  const tplRow = (id) => db.get('SELECT * FROM to_templates WHERE id = ? AND deleted_at IS NULL', id);
  const tplOut = (t) => ({ ...t, type_codes: t.type_codes ? JSON.parse(t.type_codes) : [], placeholders: t.placeholders ? JSON.parse(t.placeholders) : [],
    file: db.get('SELECT id, original_name, size, created_at FROM files WHERE id = ?', t.file_id) || null, created_by_name: svc.nameOf(t.created_by) });
  /** Đọc tệp .docx đã tải lên (chưa gắn, của chính người tải) và kiểm tra là mẫu Word hợp lệ. */
  function loadUpload(req, fileId) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f) throw badRequest('Không tìm thấy tệp mẫu đã tải lên');
    if (f.uploaded_by !== req.user.id || (f.entity && f.entity !== 'timeoff_template')) throw forbidden('Tệp mẫu không hợp lệ (chỉ dùng tệp do bạn vừa tải lên)');
    if (!/\.docx$/i.test(f.original_name)) throw badRequest('Mẫu phải là tệp Word .docx (không dùng .doc)');
    let buf;
    try { buf = fs.readFileSync(files.absPath(f)); } catch (_) { throw badRequest('Không đọc được tệp mẫu trên máy chủ'); }
    let keys;
    try { keys = listPlaceholders(buf); } catch (e) { throw badRequest('Tệp không phải tài liệu Word (.docx) hợp lệ'); }
    const known = new Set(VARIABLES.map((v) => v.key.replace(/^#/, '')).concat(['stt', 'ngay', 'thu', 'buoi', 'so_ngay']));
    const unknown = keys.filter((k) => !known.has(k.replace(/^#/, '')));
    return { f, buf, keys, unknown };
  }
  const tplSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên mẫu' }, description: { type: 'string', max: 1000 },
    file_id: { type: 'int', label: 'Tệp mẫu .docx' }, type_codes: { type: 'array', label: 'Áp dụng cho loại' },
    is_default: { type: 'bool' }, active: { type: 'bool' },
  };
  const cleanCodes = (list) => [...new Set((list || []).map((c) => String(c).toUpperCase()).filter((c) => db.get('SELECT 1 FROM to_types WHERE code = ?', c)))];

  r.get('/templates', (req, res) => {
    const all = req.query.all === '1' && svc.canManage(req.user);
    res.json(db.all(`SELECT * FROM to_templates WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'} ORDER BY is_default DESC, name`).map(tplOut));
  });
  r.get('/templates/variables', (req, res) => res.json({ variables: VARIABLES, syntax: 'Biến viết trong hai dấu ngoặc nhọn, ví dụ {{ho_ten}}. Bảng lặp: đặt {{#ds_ngay}} ở ô đầu và {{/ds_ngay}} ở ô cuối của CÙNG MỘT dòng bảng.' }));
  r.get('/templates/sample', (req, res) => sendDocx(res, 'mau-don-nghi-phep.docx', sampleTemplate()));
  r.post('/templates', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, { ...tplSchema, file_id: { ...tplSchema.file_id, required: true } });
    const up = loadUpload(req, d.file_id);
    if (!up.keys.length) throw badRequest('Tệp mẫu chưa có biến nào (VD: {{ho_ten}}, {{tu_ngay}}). Xem danh sách biến tại trang Mẫu in đơn.');
    const id = db.tx(() => {
      if (d.is_default) db.run('UPDATE to_templates SET is_default = 0');
      const tid = db.insert('to_templates', {
        name: d.name, description: d.description || null, type_codes: JSON.stringify(cleanCodes(d.type_codes)), file_id: up.f.id,
        placeholders: JSON.stringify(up.keys), is_default: d.is_default ? 1 : 0, active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      files.attach(req.user, [up.f.id], 'timeoff_template', tid);
      return tid;
    });
    audit.log(req, 'timeoff.template_create', 'timeoff_template', id, `Thêm mẫu in đơn “${d.name}” (${up.keys.length} biến)`, { unknown: up.unknown });
    res.json({ id, placeholders: up.keys, unknown: up.unknown });
  }));
  r.put('/templates/:tid', ah(async (req, res) => {
    needManage(req);
    const t = tplRow(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy mẫu');
    const d = validate(req.body, tplSchema, { partial: true });
    const patch = { updated_at: T() };
    for (const k of ['name', 'description']) if (d[k] !== undefined) patch[k] = d[k];
    if (d.type_codes !== undefined) patch.type_codes = JSON.stringify(cleanCodes(d.type_codes));
    if (d.active !== undefined) patch.active = d.active ? 1 : 0;
    if (d.is_default !== undefined) patch.is_default = d.is_default ? 1 : 0;
    let up = null;
    if (d.file_id && d.file_id !== t.file_id) { up = loadUpload(req, d.file_id); patch.file_id = up.f.id; patch.placeholders = JSON.stringify(up.keys); }
    db.tx(() => {
      if (patch.is_default) db.run('UPDATE to_templates SET is_default = 0 WHERE id <> ?', t.id);
      db.update('to_templates', t.id, patch);
      if (up) { files.attach(req.user, [up.f.id], 'timeoff_template', t.id); db.run('UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?', T(), req.user.id, t.file_id); }
    });
    audit.log(req, 'timeoff.template_update', 'timeoff_template', t.id, `Sửa mẫu in đơn “${d.name || t.name}”${up ? ' (thay tệp mẫu)' : ''}`);
    res.json({ ok: true, unknown: up ? up.unknown : [] });
  }));
  r.delete('/templates/:tid', ah(async (req, res) => {
    needManage(req);
    const t = tplRow(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy mẫu');
    db.update('to_templates', t.id, { deleted_at: T(), updated_at: T(), is_default: 0 });
    audit.log(req, 'timeoff.template_delete', 'timeoff_template', t.id, `Xóa mẫu in đơn “${t.name}”`);
    res.json({ ok: true });
  }));

  /** In đơn ra .docx theo mẫu: template_id chọn mẫu; không chọn → mẫu mặc định áp dụng cho loại đơn; không có mẫu → mẫu gợi ý của hệ thống. */
  r.get('/requests/:id/docx', ah(async (req, res) => {
    const x0 = svc.get(toInt(req.params.id));
    if (!x0) throw notFound('Không tìm thấy đơn');
    if (!svc.canView(req.user, x0)) throw forbidden('Bạn không có quyền xem đơn này');
    const x = db.get(`SELECT r.*, u.full_name AS user_name, d.name AS department_name, a.full_name AS approver_name, h.full_name AS handover_name,
                       CASE WHEN r.decided_on_behalf_of IS NOT NULL THEN dc.full_name || ' (thay mặt ' || COALESCE(dob.full_name, '') || ')' ELSE dc.full_name END AS decided_by_name
                     FROM to_requests r JOIN users u ON u.id = r.user_id LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN users a ON a.id = r.approver_id
                     LEFT JOIN users h ON h.id = r.handover_user_id LEFT JOIN users dc ON dc.id = r.decided_by LEFT JOIN users dob ON dob.id = r.decided_on_behalf_of
                     WHERE r.id = ?`, x0.id);
    let tpl = null;
    const tid = toInt(req.query.template_id);
    if (tid) { tpl = tplRow(tid); if (!tpl || !tpl.active) throw notFound('Không tìm thấy mẫu in đơn'); } else {
      const list = db.all('SELECT * FROM to_templates WHERE deleted_at IS NULL AND active = 1 ORDER BY is_default DESC, id');
      tpl = list.find((t) => (t.type_codes ? JSON.parse(t.type_codes) : []).includes(x.type_code)) || list.find((t) => t.is_default && !(t.type_codes && JSON.parse(t.type_codes).length)) || null;
    }
    let buf;
    if (tpl) {
      const f = db.get('SELECT * FROM files WHERE id = ?', tpl.file_id);
      try { buf = fs.readFileSync(files.absPath(f)); } catch (_) { throw badRequest('Không đọc được tệp mẫu; Phòng HCTH cần tải lại mẫu'); }
    } else buf = sampleTemplate();
    let out;
    try { out = renderDocx(buf, buildData(ctx, svc, x)); } catch (e) { throw badRequest(`Không điền được mẫu: ${e.message}`); }
    sendDocx(res, `don-${x.id}-${String(x.user_name || '').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.docx`, out);
  }));
}

module.exports = { buildExtRoutes };
