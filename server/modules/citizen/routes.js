'use strict';
/**
 * API module TIẾP CÔNG DÂN – ĐƠN THƯ (mount tại /api/citizen, đã yêu cầu đăng nhập).
 *  meta, tổng quan; lịch tiếp công dân (định kỳ, thường xuyên, đột xuất; tạo lịch lặp); sổ tiếp công dân (đoàn đông người,
 *  xuất Excel); sổ đơn thư (người đứng đơn, phát hiện đơn trùng, điều kiện xử lý, thẩm quyền, thao tác xử lý, giao việc,
 *  phiếu quy trình 3A/3B, tống đạt, kết quả, theo dõi sau giải quyết, tệp); văn bản mẫu (.docx + biến); cấu hình; báo cáo định kỳ.
 * Nhật ký hệ thống (audit) chỉ ghi số vào sổ, KHÔNG ghi họ tên, địa chỉ, CCCD, nội dung đơn.
 */
const fs = require('fs');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today, paging } = require('../../core/http');
const { renderDocx, listPlaceholders } = require('../../lib/docx-template');
const { buildXlsx } = require('../../lib/xlsx');
const C = require('./constants');
const { VARS, buildVars, defaultDocx } = require('./docs');
const { periodRange, buildReport } = require('./report');

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function buildRoutes(r, ctx, svc) {
  const { db, audit, notify, auth, settings, calendar, rbac } = ctx;
  const { PERM } = svc;
  for (const k of ['id', 'rid', 'sid', 'did', 'tid', 'fid']) r.param(k, (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));
  const need = (cond, msg = 'Bạn không có quyền thực hiện thao tác này') => { if (!cond) throw forbidden(msg); };
  const cfgAdmin = (u) => svc.canManage(u) || rbac.can(u, PERM.manage);

  // ================================================================== META, TỔNG QUAN
  r.get('/meta', (req, res) => {
    const cfg = svc.cfg();
    const hasWf = !!ctx.workflowService && !!db.get(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='wf_templates'`)
      && !!db.get(`SELECT 1 FROM wf_templates WHERE code IN ('DKN','DKNB') AND deleted_at IS NULL AND is_active = 1`);
    res.json({
      perms: svc.permsOf(req.user),
      labels: {
        category: C.CATEGORY, reception_category: C.RECEPTION_CATEGORY, source: C.SOURCE, petitioner_kind: C.PETITIONER_KIND,
        reception_kind: C.RECEPTION_KIND, schedule_status: C.SCHEDULE_STATUS, reception_result: C.RECEPTION_RESULT, refuse_reason: C.REFUSE_REASON,
        status: C.STATUS, result: C.RESULT, result_for: C.RESULT_FOR, delivery_method: C.DELIVERY_METHOD, delivery_status: C.DELIVERY_STATUS,
        doc_kind: C.DOC_KIND, followup_kind: C.FOLLOWUP_KIND, template_kind: C.TEMPLATE_KIND, file_reason: C.FILE_REASON, action: C.ACTION_LABEL,
      },
      open_status: C.OPEN_STATUS, conditions: C.CONDITIONS, not_accept_reasons: C.NOT_ACCEPT_REASON,
      authorities: cfg.authorities, fields: cfg.fields, types: cfg.types, remind_days: cfg.remind_days,
      public_lookup: !!cfg.public_lookup, lookup_url: '/api/public/citizen/',
      has_projects: svc.projectSources().length > 0, has_tasks: !!ctx.tasksService, has_workflow: hasWf, create_task_default: !!cfg.create_task_default,
      today: today(),
    });
  });

  const DUE_SQL = `(CASE p.status WHEN 'new' THEN p.initial_due WHEN 'processing' THEN p.resolve_due END)`;
  function visibleWhere(user, alias = 'p') {
    if (svc.canSeeAll(user)) return { where: '1=1', params: [] };
    return { where: `(${alias}.handler_id = ? OR ${alias}.created_by = ?)`, params: [user.id, user.id] };
  }

  r.get('/overview', (req, res) => {
    const u = req.user;
    const d = today();
    const soon = calendar.addWorkingDays(d, Number(svc.cfg().remind_days) || 0);
    const v = visibleWhere(u);
    const count = (extra, ...p) => db.value(`SELECT COUNT(*) FROM ct_petitions p WHERE p.deleted_at IS NULL AND ${v.where} AND ${extra}`, ...v.params, ...p);
    const out = { perms: svc.permsOf(u), counts: {}, mine: [], schedules: [] };
    if (svc.canSeeAll(u) || svc.canHandle(u)) {
      out.counts = {
        new: count(`p.status = 'new'`), processing: count(`p.status = 'processing'`), suspended: count(`p.status = 'suspended'`),
        overdue: count(`${DUE_SQL} < ?`, d), soon: count(`${DUE_SQL} >= ? AND ${DUE_SQL} <= ?`, d, soon),
        mine_open: count(`p.handler_id = ? AND p.status IN ('new','processing','suspended')`, u.id),
      };
      if (svc.canSeeAll(u)) {
        out.counts.receptions_month = db.value(`SELECT COUNT(*) FROM ct_receptions WHERE deleted_at IS NULL AND received_at >= ?`, `${d.slice(0, 7)}-01`);
        out.counts.received_month = db.value(`SELECT COUNT(*) FROM ct_petitions WHERE deleted_at IS NULL AND received_date >= ?`, `${d.slice(0, 7)}-01`);
      }
    }
    out.mine = db.all(`SELECT p.* FROM ct_petitions p WHERE p.deleted_at IS NULL AND p.handler_id = ? AND p.status IN ('new','processing','suspended')
                       ORDER BY COALESCE(${DUE_SQL}, '9999') LIMIT 20`, u.id).map((p) => listItem(u, p));
    out.schedules = db.all(`SELECT * FROM ct_schedules WHERE deleted_at IS NULL AND status <> 'cancelled' AND date >= ? ORDER BY date, start_time LIMIT 8`, d).map(scheduleOut);
    res.json(out);
  });

  // ================================================================== DỰ ÁN, HẠN DỰ KIẾN
  r.get('/projects', (req, res) => {
    // Danh mục dự án chỉ phục vụ người làm việc với sổ (xem/tiếp nhận/xử lý). Người ngoài phân hệ nhận danh sách
    // rỗng (200, để biểu mẫu không báo lỗi) — trước đây ai đăng nhập cũng lấy được mã + tên mọi dự án đầu tư.
    if (!(svc.canSeeAll(req.user) || svc.canHandle(req.user))) return res.json({ available: false, items: [] });
    const src = svc.projectSources();
    res.json({ available: src.length > 0, items: src.length ? svc.projectOptions(String(req.query.q || '').slice(0, 100)) : [] });
  });
  r.get('/deadline-preview', (req, res) => {
    const category = C.CATEGORY[req.query.category] ? req.query.category : 'kien_nghi';
    const p = { category, complaint_round: toInt(req.query.round) || 1, received_date: /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : today() };
    const t = svc.typeCfg(p);
    const accepted = /^\d{4}-\d{2}-\d{2}$/.test(req.query.accepted || '') ? req.query.accepted : null;
    res.json({
      type: svc.typeKey(p), label: t.label, initial_due: svc.initialDue(p), initial_days: t.initial_days, initial_unit: t.initial_unit,
      resolve_due: accepted ? svc.resolveDue(p, accepted) : null, resolve_days: t.resolve_days, resolve_unit: t.resolve_unit, basis: t.basis,
    });
  });

  // ================================================================== LỊCH TIẾP CÔNG DÂN
  function scheduleOut(s) {
    return {
      ...s, member_ids: svc.json(s.member_ids, []), host_name: svc.userName(s.host_id),
      reception_count: db.value('SELECT COUNT(*) FROM ct_receptions WHERE schedule_id = ? AND deleted_at IS NULL', s.id),
    };
  }
  const scheduleSchema = {
    kind: { type: 'enum', values: Object.keys(C.RECEPTION_KIND), required: true, label: 'Loại lịch' },
    title: { type: 'string', max: 300, label: 'Nội dung' },
    date: { type: 'date', required: true, label: 'Ngày tiếp' },
    start_time: { type: 'string', pattern: TIME, required: true, label: 'Giờ bắt đầu' },
    end_time: { type: 'string', pattern: TIME, required: true, label: 'Giờ kết thúc' },
    location: { type: 'string', max: 300, label: 'Địa điểm' },
    host_id: { type: 'int', label: 'Người chủ trì tiếp' },
    member_ids: { type: 'array', of: 'int', label: 'Người tiếp, thành phần' },
    status: { type: 'enum', values: Object.keys(C.SCHEDULE_STATUS), label: 'Tình trạng' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
  };
  function checkSchedule(data) {
    if (data.start_time && data.end_time && data.end_time <= data.start_time) throw badRequest('Giờ kết thúc phải sau giờ bắt đầu');
    if (data.host_id && !svc.isActiveUser(data.host_id)) throw badRequest('Người chủ trì không hợp lệ');
    if (data.member_ids) data.member_ids = [...new Set(data.member_ids.filter((x) => svc.isActiveUser(x)))];
  }
  r.get('/schedules', (req, res) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : `${today().slice(0, 7)}-01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : `${from.slice(0, 7)}-31`;
    const where = ['deleted_at IS NULL', 'date >= ?', 'date <= ?'];
    const params = [from, to];
    if (C.RECEPTION_KIND[req.query.kind]) { where.push('kind = ?'); params.push(req.query.kind); }
    if (req.query.mine === '1') { where.push(`(host_id = ? OR member_ids LIKE ?)`); params.push(req.user.id, `%${req.user.id}%`); }
    let rows = db.all(`SELECT * FROM ct_schedules WHERE ${where.join(' AND ')} ORDER BY date, start_time, id LIMIT 1000`, ...params).map(scheduleOut);
    if (req.query.mine === '1') rows = rows.filter((s) => s.host_id === req.user.id || s.member_ids.includes(req.user.id));
    res.json({ from, to, items: rows, can_edit: svc.canEditSchedule(req.user) });
  });
  r.post('/schedules', ah(async (req, res) => {
    need(svc.canEditSchedule(req.user), 'Chỉ Tổ Tiếp dân, người quản lý công tác tiếp công dân được lập lịch');
    const data = validate(req.body, scheduleSchema);
    checkSchedule(data);
    const t = now();
    const id = db.insert('ct_schedules', {
      ...data, title: data.title || C.RECEPTION_KIND[data.kind], member_ids: JSON.stringify(data.member_ids || []), status: data.status || 'planned',
      created_by: req.user.id, created_at: t, updated_at: t,
    });
    svc.hist('schedule', id, req.user.id, 'create', 'lập lịch tiếp công dân');
    audit.log(req, 'citizen.schedule.create', 'citizen_schedule', id, `Lập lịch tiếp công dân ngày ${data.date}`);
    notify.send([data.host_id, ...(data.member_ids || [])], {
      type: 'citizen.schedule', title: `Lịch tiếp công dân ${data.start_time} ngày ${svc.fmtVn(data.date)}`, body: `${C.RECEPTION_KIND[data.kind]}${data.location ? `, tại ${data.location}` : ''}`,
      link: `/citizen/schedule?month=${data.date.slice(0, 7)}`, actorId: req.user.id,
    });
    res.json({ id });
  }));
  /** Tạo lịch lặp (định kỳ hằng tuần, hằng tháng theo ngày/thứ, hoặc mọi ngày làm việc). Ngày nghỉ: bỏ qua hoặc dời sang ngày làm việc kế tiếp. */
  r.post('/schedules/generate', ah(async (req, res) => {
    need(svc.canEditSchedule(req.user), 'Chỉ Tổ Tiếp dân, người quản lý công tác tiếp công dân được lập lịch');
    const g = validate(req.body, {
      ...scheduleSchema, date: { type: 'date' },
      rule: { type: 'enum', values: ['daily', 'weekly', 'monthly_day', 'monthly_weekday'], required: true, label: 'Cách lặp' },
      from: { type: 'date', required: true, label: 'Từ ngày' }, to: { type: 'date', required: true, label: 'Đến ngày' },
      weekday: { type: 'int', min: 1, max: 6, label: 'Thứ' }, day: { type: 'int', min: 1, max: 31, label: 'Ngày trong tháng' },
      nth: { type: 'int', min: -1, max: 5, label: 'Tuần thứ' }, holiday: { type: 'enum', values: ['skip', 'next'], default: 'next' },
    });
    checkSchedule(g);
    if (g.to < g.from) throw badRequest('Khoảng thời gian không hợp lệ');
    if (svc.daysBetween(g.from, g.to) > 400) throw badRequest('Chỉ tạo lịch lặp tối đa 13 tháng mỗi lần');
    if (g.rule === 'weekly' && !g.weekday) throw badRequest('Chọn thứ trong tuần');
    if (g.rule === 'monthly_day' && !g.day) throw badRequest('Chọn ngày trong tháng');
    if (g.rule === 'monthly_weekday' && (!g.weekday || !g.nth)) throw badRequest('Chọn thứ và tuần trong tháng');
    const hs = calendar.holidaySet();
    const dates = new Set();
    const end = svc.parseYmd(g.to);
    const fixHoliday = (s) => {
      if (calendar.isWorkingDay(s, hs)) return s;
      if (g.holiday === 'skip') return null;
      const x = svc.parseYmd(s); let guard = 0;
      do { x.setDate(x.getDate() + 1); } while (!calendar.isWorkingDay(svc.ymd(x), hs) && guard++ < 30);
      return svc.ymd(x) <= g.to ? svc.ymd(x) : null;
    };
    for (let x = svc.parseYmd(g.from); x <= end; x.setDate(x.getDate() + 1)) {
      const s = svc.ymd(x); const dow = x.getDay(); const dom = x.getDate();
      let hit = false;
      if (g.rule === 'daily') hit = calendar.isWorkingDay(s, hs);
      else if (g.rule === 'weekly') hit = dow === g.weekday;
      else if (g.rule === 'monthly_day') hit = dom === g.day;
      else {
        if (dow === g.weekday) {
          const nthOf = Math.floor((dom - 1) / 7) + 1;
          const isLast = dom + 7 > new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
          hit = g.nth === -1 ? isLast : nthOf === g.nth;
        }
      }
      if (!hit) continue;
      const fixed = g.rule === 'daily' ? s : fixHoliday(s);
      if (fixed) dates.add(fixed);
    }
    if (!dates.size) throw badRequest('Không có ngày nào phù hợp trong khoảng đã chọn');
    const series = `S${Date.now().toString(36)}`;
    const t = now();
    let created = 0;
    db.tx(() => {
      for (const d of [...dates].sort()) {
        if (db.get('SELECT 1 FROM ct_schedules WHERE deleted_at IS NULL AND date = ? AND start_time = ? AND kind = ? AND COALESCE(host_id,0) = ?', d, g.start_time, g.kind, g.host_id || 0)) continue;
        db.insert('ct_schedules', {
          kind: g.kind, title: g.title || C.RECEPTION_KIND[g.kind], date: d, start_time: g.start_time, end_time: g.end_time, location: g.location || null,
          host_id: g.host_id || null, member_ids: JSON.stringify(g.member_ids || []), status: 'planned', note: g.note || null, series_id: series,
          created_by: req.user.id, created_at: t, updated_at: t,
        });
        created++;
      }
    });
    audit.log(req, 'citizen.schedule.generate', 'citizen_schedule', null, `Tạo ${created} buổi lịch tiếp công dân từ ${g.from} đến ${g.to}`);
    if (created) {
      notify.send([g.host_id, ...(g.member_ids || [])], {
        type: 'citizen.schedule', title: `Đã lập ${created} buổi lịch tiếp công dân từ ${svc.fmtVn(g.from)} đến ${svc.fmtVn(g.to)}`,
        body: C.RECEPTION_KIND[g.kind], link: `/citizen/schedule?month=${g.from.slice(0, 7)}`, actorId: req.user.id,
      });
    }
    res.json({ created, skipped: dates.size - created, series_id: series });
  }));
  r.put('/schedules/:sid', ah(async (req, res) => {
    need(svc.canEditSchedule(req.user));
    const cur = db.get('SELECT * FROM ct_schedules WHERE id = ? AND deleted_at IS NULL', toInt(req.params.sid));
    if (!cur) throw notFound('Không tìm thấy lịch tiếp');
    const data = validate(req.body, scheduleSchema, { partial: true });
    checkSchedule({ start_time: data.start_time || cur.start_time, end_time: data.end_time || cur.end_time, ...data });
    if (data.member_ids) data.member_ids = JSON.stringify([...new Set(data.member_ids.filter((x) => svc.isActiveUser(x)))]);
    db.update('ct_schedules', cur.id, { ...data, updated_at: now() });
    svc.hist('schedule', cur.id, req.user.id, 'update', 'cập nhật lịch tiếp');
    audit.log(req, 'citizen.schedule.update', 'citizen_schedule', cur.id, `Cập nhật lịch tiếp công dân ngày ${data.date || cur.date}`);
    res.json({ ok: true });
  }));
  r.delete('/schedules/:sid', ah(async (req, res) => {
    need(svc.canEditSchedule(req.user));
    const cur = db.get('SELECT * FROM ct_schedules WHERE id = ? AND deleted_at IS NULL', toInt(req.params.sid));
    if (!cur) throw notFound('Không tìm thấy lịch tiếp');
    const ids = req.query.series === '1' && cur.series_id
      ? db.all('SELECT id FROM ct_schedules WHERE series_id = ? AND deleted_at IS NULL AND date >= ?', cur.series_id, cur.date).map((x) => x.id)
      : [cur.id];
    const t = now();
    for (const id of ids) db.run('UPDATE ct_schedules SET deleted_at = ? WHERE id = ?', t, id);
    audit.log(req, 'citizen.schedule.delete', 'citizen_schedule', cur.id, `Xóa ${ids.length} buổi lịch tiếp công dân`);
    res.json({ ok: true, deleted: ids.length });
  }));

  // ================================================================== SỔ TIẾP CÔNG DÂN
  const repSchema = (x) => ({
    full_name: String(x.full_name || '').trim().slice(0, 200), id_number: String(x.id_number || '').trim().slice(0, 20) || null,
    address: String(x.address || '').trim().slice(0, 500) || null, phone: String(x.phone || '').trim().slice(0, 30) || null,
  });
  const receptionSchema = {
    received_at: { type: 'datetime', required: true, label: 'Thời gian tiếp' },
    kind: { type: 'enum', values: Object.keys(C.RECEPTION_KIND), required: true, label: 'Hình thức tiếp' },
    schedule_id: { type: 'int', label: 'Lịch tiếp' },
    receiver_id: { type: 'int', label: 'Người tiếp' },
    host_id: { type: 'int', label: 'Lãnh đạo chủ trì' },
    co_receivers: { type: 'array', of: 'int', label: 'Người cùng tiếp' },
    full_name: { type: 'string', max: 200, label: 'Họ tên công dân' },
    address: { type: 'string', max: 500, label: 'Địa chỉ' },
    id_number: { type: 'string', max: 20, pattern: /^[0-9A-Za-z]*$/, label: 'Số CCCD, giấy tờ tùy thân' },
    phone: { type: 'string', max: 30, label: 'Số điện thoại' },
    is_group: { type: 'bool' },
    group_size: { type: 'int', min: 1, max: 100000, label: 'Số người trong đoàn' },
    representatives: { type: 'json', label: 'Người đại diện' },
    category: { type: 'enum', values: Object.keys(C.RECEPTION_CATEGORY), required: true, label: 'Phân loại nội dung' },
    field: { type: 'string', max: 200, label: 'Lĩnh vực' },
    project_ref: { type: 'string', max: 40 }, project_name: { type: 'string', max: 300, label: 'Dự án liên quan' },
    content: { type: 'string', required: true, max: 20000, label: 'Nội dung trình bày' },
    result: { type: 'enum', values: Object.keys(C.RECEPTION_RESULT), required: true, label: 'Hướng xử lý' },
    result_note: { type: 'string', max: 5000, label: 'Nội dung hướng dẫn, trả lời' },
    refuse_reason: { type: 'enum', values: Object.keys(C.REFUSE_REASON), label: 'Lý do từ chối tiếp' },
    to_org: { type: 'string', max: 300, label: 'Cơ quan có thẩm quyền' },
    confidential: { type: 'bool' },
  };
  /** Kiểm tra đoàn đông người theo Nội quy tiếp công dân (Điều 8): 5–10 người cử 1–2 đại diện; trên 10 người không quá 5. */
  function groupWarnings(isGroup, size, reps) {
    const w = [];
    if (!isGroup) return w;
    const n = Number(size) || 0;
    if (n >= 5 && !reps.length) w.push('Đoàn từ 05 người trở lên phải cử người đại diện (Nội quy tiếp công dân, Điều 8).');
    if (n >= 5 && n <= 10 && reps.length > 2) w.push('Đoàn từ 05 đến 10 người chỉ cử 01 hoặc 02 người đại diện.');
    if (n > 10 && reps.length > 5) w.push('Đoàn trên 10 người: tổng số người đại diện không quá 05 người.');
    return w;
  }
  function cleanReception(data, cur = {}) {
    const m = { ...cur, ...data };
    if (data.representatives !== undefined) {
      const reps = (Array.isArray(data.representatives) ? data.representatives : []).map(repSchema).filter((x) => x.full_name);
      if (reps.length > 20) throw badRequest('Tối đa 20 người đại diện');
      data.representatives = JSON.stringify(reps);
    }
    if (m.is_group && !(Number(m.group_size) >= 2)) throw badRequest('Đoàn đông người phải có từ 02 người trở lên');
    if (!m.is_group) data.group_size = null;
    const reps = svc.json(data.representatives !== undefined ? data.representatives : m.representatives, []);
    if (!m.full_name && !(m.is_group && reps.length) && m.result !== 'refused') throw badRequest('Nhập họ tên công dân hoặc người đại diện');
    if (m.result === 'refused' && !m.refuse_reason) throw badRequest('Chọn lý do từ chối tiếp');
    if (m.result !== 'refused') data.refuse_reason = null;
    // Tố cáo luôn bí mật; lượt tiếp gắn với đơn đang giữ bí mật cũng vậy (không gỡ cờ ở lượt tiếp khi đơn còn bí mật).
    const linked = cur.petition_id ? svc.getPetition(cur.petition_id) : null;
    if (m.category === 'to_cao' || (linked && linked.confidential)) data.confidential = 1;
    if (data.receiver_id && !svc.isActiveUser(data.receiver_id)) throw badRequest('Người tiếp không hợp lệ');
    if (data.host_id && !svc.isActiveUser(data.host_id)) throw badRequest('Lãnh đạo chủ trì không hợp lệ');
    if (data.co_receivers) data.co_receivers = JSON.stringify([...new Set(data.co_receivers.filter((x) => svc.isActiveUser(x)))]);
    if (data.schedule_id && !db.get('SELECT 1 FROM ct_schedules WHERE id = ? AND deleted_at IS NULL', data.schedule_id)) throw badRequest('Lịch tiếp không tồn tại');
    if (data.project_ref !== undefined || data.project_name !== undefined) Object.assign(data, svc.resolveProject(data.project_ref, data.project_name));
    if (data.full_name !== undefined) data.name_norm = svc.norm(data.full_name);
    if (data.id_number !== undefined) data.id_norm = svc.digits(data.id_number) || null;
    return { data, warnings: groupWarnings(m.is_group, m.group_size, reps) };
  }
  /** Tệp đính kèm của đơn/lượt tiếp ở dạng trả cho giao diện (việc ẩn theo quyền xem danh tính do svc.filesView quyết định). */
  const filesOut = (u, entity, id) => ctx.files.listFor(entity, id).map((f) => ({
    id: f.id, original_name: f.original_name, size: f.size, mime: f.mime, created_at: f.created_at, uploaded_by_name: f.uploaded_by_name,
    can_delete: svc.canReceive(u) || f.uploaded_by === u.id,
  }));
  function receptionOut(u, x, { full = false } = {}) {
    // xv: bản ghi dùng để xét quyền xem danh tính — tính cả trường hợp đơn vào sổ từ lượt tiếp này là bí mật.
    const xv = svc.receptionVisRec(u, x);
    const vis = svc.identityVisible(u, xv);
    const reps = svc.json(x.representatives, []).map((p) => svc.maskPerson(u, xv, p));
    const o = {
      id: x.id, code: x.code, received_at: x.received_at, kind: x.kind, schedule_id: x.schedule_id, receiver_id: x.receiver_id, host_id: x.host_id,
      receiver_name: svc.userName(x.receiver_id), host_name: svc.userName(x.host_id), co_receivers: svc.json(x.co_receivers, []),
      full_name: vis ? x.full_name : svc.SECRET, address: vis ? x.address : null, phone: vis ? x.phone : null,
      id_number: x.id_number ? (svc.cccdVisible(u, xv) ? x.id_number : (vis ? svc.maskId(x.id_number) : null)) : null,
      identity_hidden: !vis, is_group: !!x.is_group, group_size: x.group_size, representatives: reps,
      category: x.category, field: x.field, project_ref: x.project_ref, project_name: x.project_name,
      content: full ? x.content : String(x.content || '').slice(0, 240), result: x.result, result_note: full ? x.result_note : undefined,
      refuse_reason: x.refuse_reason, to_org: x.to_org, confidential: !!xv.confidential, petition_id: x.petition_id,
      petition_code: x.petition_id ? (db.get('SELECT code FROM ct_petitions WHERE id = ?', x.petition_id) || {}).code : null,
      created_by: x.created_by, created_by_name: svc.userName(x.created_by), created_at: x.created_at, updated_at: x.updated_at,
    };
    if (full) {
      o.can_edit = svc.canReceive(u) || x.created_by === u.id;
      o.can_delete = svc.canManage(u);
      o.can_petition = svc.canReceive(u) && !x.petition_id;
      o.history = svc.historyView(svc.historyOf('reception', x.id), !vis, false);
      const fv = svc.filesView(filesOut(u, 'citizen_reception', x.id), vis);
      o.files = fv.files;
      if (fv.hidden !== null) o.files_hidden = fv.hidden;
      if (vis && (x.id_norm || x.name_norm)) {
        // Số lượt đã tiếp của cùng công dân: không đếm lượt tiếp bí mật mà người xem không được biết là của ai.
        const secretOk = svc.canSecret(u) ? '' : ' AND (confidential = 0 OR created_by = ?)';
        o.visits = db.value(`SELECT COUNT(*) FROM ct_receptions WHERE deleted_at IS NULL AND id <> ? AND ((id_norm IS NOT NULL AND id_norm = ?) OR (name_norm = ? AND COALESCE(address,'') = COALESCE(?, '')))${secretOk}`,
          x.id, x.id_norm || '-', x.name_norm || '-', x.address, ...(svc.canSecret(u) ? [] : [u.id]));
      }
      o.schedule = x.schedule_id ? scheduleOut(db.get('SELECT * FROM ct_schedules WHERE id = ?', x.schedule_id)) : null;
      o.warnings = groupWarnings(x.is_group, x.group_size, svc.json(x.representatives, []));
    }
    return o;
  }
  function receptionQuery(u, q) {
    const where = ['r.deleted_at IS NULL'];
    const params = [];
    if (!svc.canSeeAll(u)) { where.push('(r.created_by = ? OR r.receiver_id = ?)'); params.push(u.id, u.id); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) { where.push('r.received_at >= ?'); params.push(q.from); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) { where.push('r.received_at <= ?'); params.push(`${q.to} 23:59:59`); }
    if (C.RECEPTION_CATEGORY[q.category]) { where.push('r.category = ?'); params.push(q.category); }
    if (C.RECEPTION_KIND[q.kind]) { where.push('r.kind = ?'); params.push(q.kind); }
    if (C.RECEPTION_RESULT[q.result]) { where.push('r.result = ?'); params.push(q.result); }
    if (q.group === '1') where.push('r.is_group = 1');
    if (toInt(q.schedule_id)) { where.push('r.schedule_id = ?'); params.push(toInt(q.schedule_id)); }
    const s = String(q.q || '').trim().slice(0, 100);
    if (s) {
      // Tìm theo họ tên, CCCD chỉ trên bản ghi người dùng được xem danh tính (không suy ra danh tính người tố cáo)
      // Lượt tiếp gắn với đơn bí mật (dù lượt tiếp chưa đánh dấu) cũng không tìm được theo họ tên/CCCD.
      const secretOk = svc.canSecret(u) ? '1=1'
        : '((r.confidential = 0 OR r.created_by = ?) AND NOT EXISTS (SELECT 1 FROM ct_petitions lp WHERE lp.id = r.petition_id AND lp.deleted_at IS NULL '
          + 'AND COALESCE(lp.confidential, 0) <> 0 AND COALESCE(lp.created_by, 0) <> ?))';
      const sp = svc.canSecret(u) ? [] : [u.id, u.id];
      // So khớp số CCCD đủ chỉ dành cho người được xem CCCD đầy đủ (quyền tiếp nhận).
      const ds = svc.canReceive(u) ? svc.digits(s) : '';
      where.push(`(r.code LIKE ? OR r.content LIKE ? OR (${secretOk} AND (r.name_norm LIKE ? ${ds.length >= 6 ? 'OR r.id_norm = ?' : ''})))`);
      params.push(`%${s}%`, `%${s}%`, ...sp, `%${svc.norm(s)}%`, ...(ds.length >= 6 ? [ds] : []));
    }
    return { where: where.join(' AND '), params };
  }
  function receptionList(u, q) {
    const pg = paging(q, 30, 1000);
    const w = receptionQuery(u, q);
    const total = db.value(`SELECT COUNT(*) FROM ct_receptions r WHERE ${w.where}`, ...w.params);
    const rows = db.all(`SELECT r.* FROM ct_receptions r WHERE ${w.where} ORDER BY r.received_at DESC, r.id DESC LIMIT ? OFFSET ?`, ...w.params, pg.limit, pg.offset);
    return { items: rows.map((x) => receptionOut(u, x)), total, page: pg.page, size: pg.size, can_create: svc.canReceive(u) };
  }
  r.get('/receptions', (req, res) => res.json(receptionList(req.user, req.query)));
  // Tìm kiếm với bộ lọc trong THÂN yêu cầu (họ tên/CCCD không nằm trên URL) — xem POST /petitions/search.
  r.post('/receptions/search', (req, res) => res.json(receptionList(req.user, svc.bodyFilters(req.body))));
  r.get('/receptions/export', (req, res) => {
    need(svc.canSeeAll(req.user), 'Bạn không có quyền xuất sổ tiếp công dân');
    const w = receptionQuery(req.user, req.query);
    const rows = db.all(`SELECT r.* FROM ct_receptions r WHERE ${w.where} ORDER BY r.received_at, r.id LIMIT 10000`, ...w.params).map((x) => receptionOut(req.user, x, { full: true }));
    rows.forEach((x, i) => { x.stt = i + 1; });
    audit.log(req, 'citizen.reception.export', 'citizen_reception', null, `Xuất sổ tiếp công dân (${rows.length} lượt)`);
    sendCsv(res, `so-tiep-cong-dan-${today()}.csv`, [
      { label: 'STT', key: 'stt', type: 'number', width: 6 },
      { label: 'Số vào sổ', key: 'code', width: 14 },
      { label: 'Ngày giờ tiếp', value: (x) => x.received_at.slice(0, 16), width: 17 },
      { label: 'Hình thức tiếp', value: (x) => C.RECEPTION_KIND[x.kind], width: 26 },
      { label: 'Họ tên công dân', key: 'full_name', width: 24 },
      { label: 'Địa chỉ', key: 'address', width: 34 },
      { label: 'Số CCCD', key: 'id_number', type: 'text', width: 16 },
      { label: 'Đoàn đông người', value: (x) => (x.is_group ? `${x.group_size || ''} người` : ''), width: 12 },
      { label: 'Người đại diện', value: (x) => x.representatives.map((p) => p.full_name).join('; '), width: 26 },
      { label: 'Nội dung', key: 'content', width: 50 },
      { label: 'Phân loại', value: (x) => C.RECEPTION_CATEGORY[x.category], width: 14 },
      { label: 'Hướng xử lý', value: (x) => [C.RECEPTION_RESULT[x.result], x.refuse_reason ? C.REFUSE_REASON[x.refuse_reason] : '', x.to_org, x.result_note].filter(Boolean).join('. '), width: 40 },
      { label: 'Số đơn vào sổ', key: 'petition_code', width: 14 },
      { label: 'Người tiếp', value: (x) => [x.host_name, x.receiver_name].filter(Boolean).join(', '), width: 22 },
    ], rows);
  });
  r.post('/receptions', ah(async (req, res) => {
    need(svc.canReceive(req.user), 'Chỉ người được giao tiếp công dân được vào sổ tiếp công dân');
    const raw = validate(req.body, receptionSchema);
    const { data, warnings } = cleanReception(raw);
    const t = now();
    const id = db.tx(() => {
      const code = svc.nextCode('ct_receptions', 'TD');
      return db.insert('ct_receptions', {
        ...data, ...code, receiver_id: data.receiver_id || req.user.id, confidential: data.confidential ? 1 : 0, is_group: data.is_group ? 1 : 0,
        representatives: data.representatives || '[]', co_receivers: data.co_receivers || '[]',
        created_by: req.user.id, created_at: t, updated_at: t,
      });
    });
    svc.hist('reception', id, req.user.id, 'create', 'vào sổ tiếp công dân');
    if (data.schedule_id) db.run(`UPDATE ct_schedules SET status = 'done', updated_at = ? WHERE id = ? AND status = 'planned'`, t, data.schedule_id);
    const x = svc.getReception(id);
    audit.log(req, 'citizen.reception.create', 'citizen_reception', id, `Vào sổ tiếp công dân ${x.code}`);
    res.json({ id, code: x.code, warnings });
  }));
  r.get('/receptions/:rid', (req, res) => {
    const x = svc.getReception(toInt(req.params.rid));
    if (!x) throw notFound('Không tìm thấy lượt tiếp');
    need(svc.canViewReception(req.user, x), 'Bạn không có quyền xem lượt tiếp này');
    res.json(receptionOut(req.user, x, { full: true }));
  });
  r.put('/receptions/:rid', ah(async (req, res) => {
    const x = svc.getReception(toInt(req.params.rid));
    if (!x) throw notFound('Không tìm thấy lượt tiếp');
    need(svc.canReceive(req.user) || x.created_by === req.user.id);
    const vis = svc.identityVisible(req.user, svc.receptionVisRec(req.user, x));
    if (!vis) ['full_name', 'address', 'id_number', 'phone', 'representatives'].forEach((k) => delete req.body[k]);
    const raw = validate(req.body, receptionSchema, { partial: true });
    const { data, warnings } = cleanReception(raw, x);
    if (data.is_group !== undefined) data.is_group = data.is_group ? 1 : 0;
    if (data.confidential !== undefined) data.confidential = data.confidential ? 1 : 0;
    // Gỡ chế độ giữ bí mật chỉ dành cho người được xem danh tính — từ chối rõ ràng, không lặng lẽ bỏ qua.
    const flag = svc.flagChange(!!x.confidential, svc.nextFlag(data, x.confidential), vis);
    if (flag === 'denied') throw forbidden(svc.MSG_UNSECRET);
    const flagText = flag === 'on' ? svc.HIST_SECRET_ON : flag === 'off' ? svc.HIST_SECRET_OFF : null;
    db.update('ct_receptions', x.id, { ...data, updated_at: now() });
    svc.hist('reception', x.id, req.user.id, 'update', 'cập nhật thông tin lượt tiếp');
    if (flagText) svc.hist('reception', x.id, req.user.id, 'confidential', flagText);
    audit.log(req, 'citizen.reception.update', 'citizen_reception', x.id, `Cập nhật lượt tiếp ${x.code}`);
    if (flagText) audit.log(req, 'citizen.reception.confidential', 'citizen_reception', x.id, `Lượt tiếp ${x.code}: ${flagText}`);
    res.json({ ok: true, warnings });
  }));
  r.delete('/receptions/:rid', ah(async (req, res) => {
    const x = svc.getReception(toInt(req.params.rid));
    if (!x) throw notFound('Không tìm thấy lượt tiếp');
    need(svc.canManage(req.user), 'Chỉ người quản lý công tác tiếp công dân được xóa lượt tiếp');
    const reason = String((req.body || {}).reason || '').trim();
    if (!reason) throw badRequest('Nhập lý do xóa');
    db.update('ct_receptions', x.id, { deleted_at: now(), deleted_by: req.user.id });
    svc.hist('reception', x.id, req.user.id, 'delete', `xóa lượt tiếp: ${reason}`);
    audit.log(req, 'citizen.reception.delete', 'citizen_reception', x.id, `Xóa lượt tiếp ${x.code}`);
    res.json({ ok: true });
  }));
  /** Vào sổ đơn thư từ lượt tiếp (đơn nộp trực tiếp tại buổi tiếp). */
  r.post('/receptions/:rid/petition', ah(async (req, res) => {
    const x = svc.getReception(toInt(req.params.rid));
    if (!x) throw notFound('Không tìm thấy lượt tiếp');
    need(svc.canReceive(req.user) && svc.identityVisible(req.user, x), 'Bạn không có quyền vào sổ đơn từ lượt tiếp này');
    if (x.petition_id) throw badRequest('Lượt tiếp này đã được vào sổ đơn thư');
    const reps = svc.json(x.representatives, []);
    const people = x.is_group && reps.length ? reps.map((p) => ({ ...p, is_representative: 1 })) : [{ full_name: x.full_name, address: x.address, id_number: x.id_number, phone: x.phone }];
    const body = {
      received_date: x.received_at.slice(0, 10), source: 'direct', petitioner_kind: x.is_group ? 'group' : 'individual', group_size: x.is_group ? x.group_size : null,
      petitioners: people.filter((p) => p.full_name), category: C.CATEGORY[x.category] ? x.category : 'kien_nghi', field: x.field, project_ref: x.project_ref,
      project_name: x.project_name, summary: x.content, confidential: x.confidential, ...(req.body || {}), reception_id: x.id,
    };
    const out = createPetition(req, body);
    res.json(out);
  }));

  // ================================================================== SỔ ĐƠN THƯ
  const personSchema = (x, anonymous) => {
    const o = {
      full_name: String(x.full_name || '').trim().slice(0, 200), id_number: String(x.id_number || '').trim().slice(0, 20) || null,
      address: String(x.address || '').trim().slice(0, 500) || null, phone: String(x.phone || '').trim().slice(0, 30) || null,
      is_representative: x.is_representative ? 1 : 0,
    };
    if (o.id_number && !/^[0-9A-Za-z]+$/.test(o.id_number)) throw badRequest('Số căn cước chỉ gồm chữ số, chữ cái');
    if (!o.full_name && !anonymous) throw badRequest('Nhập họ tên người đứng đơn');
    return o;
  };
  const petitionSchema = {
    received_date: { type: 'date', required: true, label: 'Ngày nhận đơn' },
    source: { type: 'enum', values: Object.keys(C.SOURCE), required: true, label: 'Nguồn tiếp nhận' },
    source_org: { type: 'string', max: 300, label: 'Cơ quan chuyển đến' },
    source_doc_no: { type: 'string', max: 100, label: 'Số văn bản chuyển' },
    source_doc_date: { type: 'date', label: 'Ngày văn bản chuyển' },
    reception_id: { type: 'int' },
    petitioner_kind: { type: 'enum', values: Object.keys(C.PETITIONER_KIND), default: 'individual', label: 'Người đứng đơn' },
    group_size: { type: 'int', min: 1, max: 100000, label: 'Số người đứng đơn' },
    petitioners: { type: 'json', label: 'Người đứng đơn' },
    category: { type: 'enum', values: Object.keys(C.CATEGORY), required: true, label: 'Phân loại đơn' },
    complaint_round: { type: 'int', min: 1, max: 2, label: 'Lần khiếu nại' },
    is_multi: { type: 'bool' },
    categories: { type: 'array', label: 'Các nội dung của đơn' },
    field: { type: 'string', max: 200, label: 'Lĩnh vực' },
    project_ref: { type: 'string', max: 40 }, project_name: { type: 'string', max: 300, label: 'Dự án liên quan' },
    summary: { type: 'string', required: true, max: 20000, label: 'Tóm tắt nội dung đơn' },
    confidential: { type: 'bool' }, anonymous: { type: 'bool' },
    conditions: { type: 'json', label: 'Điều kiện xử lý' },
    decision_known_date: { type: 'date', label: 'Ngày nhận hoặc biết quyết định, hành vi bị khiếu nại' },
    authority: { type: 'string', max: 40, label: 'Thẩm quyền' },
    authority_org: { type: 'string', max: 300, label: 'Cơ quan có thẩm quyền' },
    duplicate_of: { type: 'int', label: 'Đơn trùng với' },
    times_sent: { type: 'int', min: 1, max: 999, label: 'Lần gửi' },
    note: { type: 'string', max: 5000, label: 'Ghi chú' },
    handler_id: { type: 'int', label: 'Người xử lý' },
    handler_dept_id: { type: 'int', label: 'Phòng xử lý' },
    create_task: { type: 'bool' },
  };
  function conditionsOf(category, input) {
    const out = {};
    for (const c of C.CONDITIONS) {
      if (c.only && c.only !== category) continue;
      out[c.key] = !!(input && input[c.key]);
    }
    return out;
  }
  function cleanPetition(data, cur = null) {
    const m = { ...(cur || {}), ...data };
    if (data.petitioners !== undefined) {
      const arr = Array.isArray(data.petitioners) ? data.petitioners : [];
      if (arr.length > 500) throw badRequest('Tối đa 500 người đứng đơn');
      data.petitioners = arr.map((x) => personSchema(x || {}, m.anonymous)).filter((x) => x.full_name || x.address);
      if (!data.petitioners.length && !m.anonymous) throw badRequest('Nhập ít nhất một người đứng đơn (hoặc đánh dấu đơn không rõ họ tên)');
    }
    if (data.category !== undefined || data.complaint_round !== undefined) data.complaint_round = m.category === 'khieu_nai' ? (Number(m.complaint_round) === 2 ? 2 : 1) : 1;
    if (data.categories !== undefined) data.categories = JSON.stringify((data.categories || []).filter((c) => C.CATEGORY[c]));
    if (data.is_multi !== undefined) data.is_multi = data.is_multi ? 1 : 0;
    if (m.category === 'to_cao') data.confidential = 1;
    else if (data.confidential !== undefined) data.confidential = data.confidential ? 1 : 0;
    if (data.anonymous !== undefined) data.anonymous = data.anonymous ? 1 : 0;
    if (data.authority !== undefined && data.authority && !svc.cfg().authorities.some((a) => a.value === data.authority)) throw badRequest('Thẩm quyền không hợp lệ');
    if (data.conditions !== undefined || data.category !== undefined) {
      const conds = conditionsOf(m.category, data.conditions !== undefined ? data.conditions : svc.json(m.conditions, {}));
      data.conditions = JSON.stringify(conds);
      data.eligible = Object.values(conds).every(Boolean) ? 1 : 0;
    }
    if (data.duplicate_of) {
      const d = svc.getPetition(data.duplicate_of);
      if (!d || (cur && d.id === cur.id)) throw badRequest('Đơn trùng không hợp lệ');
    }
    if (data.source !== undefined && m.source !== 'transfer') { data.source_org = data.source_org || null; }
    if (data.project_ref !== undefined || data.project_name !== undefined) Object.assign(data, svc.resolveProject(data.project_ref, data.project_name));
    if (data.received_date && data.received_date > today()) throw badRequest('Ngày nhận đơn không được sau ngày hôm nay');
    return data;
  }
  /** Tạo đơn (dùng chung cho vào sổ trực tiếp, từ lượt tiếp, khiếu nại lần hai). */
  function createPetition(req, body) {
    need(svc.canReceive(req.user), 'Chỉ người được giao tiếp nhận đơn được vào sổ đơn thư');
    const raw = validate(body, petitionSchema);
    if (raw.petitioners === undefined) raw.petitioners = [];
    const data = cleanPetition(raw);
    const people = data.petitioners; delete data.petitioners;
    const createTask = data.create_task; delete data.create_task;
    const handler = data.handler_id; delete data.handler_id;
    if (handler && !svc.isActiveUser(handler)) throw badRequest('Người xử lý không hợp lệ');
    if (data.reception_id) {
      const rc = svc.getReception(data.reception_id);
      if (!rc) throw badRequest('Lượt tiếp không tồn tại');
      if (rc.petition_id) throw badRequest('Lượt tiếp này đã được vào sổ đơn thư');
    }
    if (!data.times_sent) {
      const dups = svc.findDuplicates({ petitioners: people, summary: data.summary, category: data.category }).filter((x) => x.same_person);
      data.times_sent = dups.length + 1;
      if (!data.duplicate_of && dups.length) data.duplicate_of = dups[0].id;
    }
    const t = now();
    const p0 = { ...data, complaint_round: data.complaint_round || 1 };
    const p = db.tx(() => {
      const code = svc.nextCode('ct_petitions', 'DT');
      const id = db.insert('ct_petitions', {
        ...data, ...code, lookup_code: svc.newLookupCode(), complaint_round: p0.complaint_round, status: 'new',
        initial_due: svc.initialDue(p0), confidential: data.confidential ? 1 : 0, is_multi: data.is_multi ? 1 : 0, anonymous: data.anonymous ? 1 : 0,
        conditions: data.conditions || JSON.stringify(conditionsOf(data.category, {})), eligible: data.eligible ?? 0,
        handler_id: handler || null, handler_dept_id: data.handler_dept_id || null,
        created_by: req.user.id, created_at: t, updated_at: t,
      });
      svc.savePetitioners(id, people);
      if (data.reception_id) {
        db.run(`UPDATE ct_receptions SET petition_id = ?, result = 'petition', updated_at = ? WHERE id = ?`, id, t, data.reception_id);
        // Đơn bí mật (tố cáo luôn bí mật) vào sổ từ lượt tiếp ⇒ lượt tiếp cũng bí mật, kể cả khi lượt tiếp ghi loại khác.
        if (data.confidential) svc.syncReceptionSecret(req.user.id, data.reception_id, id);
      }
      svc.hist('petition', id, req.user.id, 'create', `vào sổ đơn thư (${C.SOURCE[data.source] || ''})${data.times_sent > 1 ? `, gửi lần thứ ${data.times_sent}` : ''}`);
      return svc.getPetition(id);
    });
    if (handler) assignHandler(req.user, p, { handler_id: handler, handler_dept_id: data.handler_dept_id, create_task: createTask ?? svc.cfg().create_task_default });
    audit.log(req, 'citizen.petition.create', 'citizen_petition', p.id, `Vào sổ đơn ${p.code}`);
    if (ctx.events) {
      ctx.events.emit('citizen.petition.created', {
        id: p.id, type: 'citizen_petition', title: `Đơn ${p.code}`, code: p.code, category: p.category, source: p.source,
        received_date: p.received_date, actor_id: req.user.id,
      });
    }
    const receivers = ctx.rbac.usersWithPerm(PERM.manage, { exact: true });
    svc.notifyPetition(receivers, p, `Đơn mới ${svc.safeTitle(p)} chờ xử lý ban đầu`, `Hạn xử lý ban đầu: ${svc.fmtVn(p.initial_due)}`, req.user.id, 'citizen.petition');
    // Người vào sổ không được xem danh tính của đơn bí mật trùng người ⇒ không báo "gửi lần thứ N"/đơn trùng trong phản hồi.
    const dv = svc.dupView(req.user, p);
    return {
      id: p.id, code: p.code, lookup_code: p.lookup_code, initial_due: p.initial_due,
      times_sent: dv.masked ? dv.times : p.times_sent, duplicate_of: dv.hideLink ? null : p.duplicate_of,
    };
  }

  function listItem(u, p) {
    const people = svc.petitionersOf(p.id);
    const dv = svc.dupView(u, p);
    return {
      id: p.id, code: p.code, received_date: p.received_date, source: p.source, category: p.category, complaint_round: p.complaint_round,
      is_multi: !!p.is_multi, petitioner: svc.petitionerLabel(u, p, people), people_count: people.length, summary: String(p.summary || '').slice(0, 220),
      status: p.status, due: svc.currentDue(p), due_state: svc.dueState(p), handler_id: p.handler_id, handler_name: svc.userName(p.handler_id),
      confidential: !!p.confidential, times_sent: dv.masked ? dv.times : p.times_sent, eligible: p.eligible, closed_at: p.closed_at, on_time: svc.onTime(p),
      result_kind: p.result_kind, authority: p.authority,
    };
  }
  function petitionQuery(u, q) {
    const v = visibleWhere(u);
    const where = ['p.deleted_at IS NULL', v.where];
    const params = [...v.params];
    const d = today();
    if (q.status === 'open') where.push(`p.status IN ('new','processing','suspended')`);
    else if (q.status === 'closed') where.push(`p.status NOT IN ('new','processing','suspended')`);
    else if (C.STATUS[q.status]) { where.push('p.status = ?'); params.push(q.status); }
    if (q.due === 'overdue') { where.push(`${DUE_SQL} < ?`); params.push(d); }
    if (q.due === 'soon') { where.push(`${DUE_SQL} >= ? AND ${DUE_SQL} <= ?`); params.push(d, calendar.addWorkingDays(d, Number(svc.cfg().remind_days) || 0)); }
    if (q.scope === 'mine') { where.push('p.handler_id = ?'); params.push(u.id); }
    if (C.CATEGORY[q.category]) { where.push('p.category = ?'); params.push(q.category); }
    if (C.SOURCE[q.source]) { where.push('p.source = ?'); params.push(q.source); }
    if (toInt(q.handler_id)) { where.push('p.handler_id = ?'); params.push(toInt(q.handler_id)); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) { where.push('p.received_date >= ?'); params.push(q.from); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) { where.push('p.received_date <= ?'); params.push(q.to); }
    if (q.dup === '1') {
      if (svc.canSecret(u)) where.push('(p.duplicate_of IS NOT NULL OR p.times_sent > 1)');
      else {
        // Người không được xem danh tính đơn bí mật: bỏ khỏi bộ lọc "đơn trùng" chính đơn bí mật, đơn trùng VỚI đơn bí
        // mật, và không tính lần gửi do đơn bí mật của cùng người tạo ra (khớp svc.dupView).
        where.push('((p.confidential = 0 OR p.created_by = ?) AND NOT EXISTS (SELECT 1 FROM ct_petitions c WHERE c.id = p.duplicate_of AND c.deleted_at IS NULL '
          + `AND COALESCE(c.confidential, 0) <> 0 AND COALESCE(c.created_by, 0) <> ?) AND (COALESCE(p.duplicate_of, 0) <> 0 OR p.times_sent - ${svc.HIDDEN_PRIOR_SQL} > 1))`);
        params.push(u.id, u.id, u.id);
      }
    }
    const s = String(q.q || '').trim().slice(0, 100);
    if (s) {
      const secretOk = svc.canSecret(u) ? '1=1' : '(p.confidential = 0 OR p.created_by = ?)';
      const sp = svc.canSecret(u) ? [] : [u.id];
      // So khớp số CCCD đủ chỉ dành cho người được xem CCCD đầy đủ — người chỉ thấy ********4321 không dò được số.
      const ds = svc.canReceive(u) ? svc.digits(s) : '';
      where.push(`(p.code LIKE ? OR p.summary LIKE ? OR p.lookup_code = ? OR (${secretOk} AND EXISTS (SELECT 1 FROM ct_petitioners x WHERE x.petition_id = p.id AND (x.name_norm LIKE ? ${ds.length >= 6 ? 'OR x.id_norm = ?' : ''}))))`);
      params.push(`%${s}%`, `%${s}%`, s.toUpperCase(), ...sp, `%${svc.norm(s)}%`, ...(ds.length >= 6 ? [ds] : []));
    }
    return { where: where.join(' AND '), params };
  }
  function petitionList(u, q) {
    const pg = paging(q, 30, 1000);
    const w = petitionQuery(u, q);
    const total = db.value(`SELECT COUNT(*) FROM ct_petitions p WHERE ${w.where}`, ...w.params);
    const order = q.sort === 'due' ? `COALESCE(${DUE_SQL}, '9999'), p.id` : 'p.received_date DESC, p.id DESC';
    const rows = db.all(`SELECT p.* FROM ct_petitions p WHERE ${w.where} ORDER BY ${order} LIMIT ? OFFSET ?`, ...w.params, pg.limit, pg.offset);
    return { items: rows.map((p) => listItem(u, p)), total, page: pg.page, size: pg.size, can_create: svc.canReceive(u), see_all: svc.canSeeAll(u) };
  }
  r.get('/petitions', (req, res) => res.json(petitionList(req.user, req.query)));
  // Cùng bộ lọc với GET nhưng nhận trong THÂN yêu cầu: họ tên/số CCCD dùng để tìm không nằm trên URL
  // (URL dễ lọt vào nhật ký truy cập, lịch sử trình duyệt, proxy).
  r.post('/petitions/search', (req, res) => res.json(petitionList(req.user, svc.bodyFilters(req.body))));
  r.get('/petitions/export', (req, res) => {
    need(svc.canSeeAll(req.user), 'Bạn không có quyền xuất sổ đơn thư');
    const w = petitionQuery(req.user, req.query);
    const rows = db.all(`SELECT p.* FROM ct_petitions p WHERE ${w.where} ORDER BY p.received_date, p.id LIMIT 10000`, ...w.params).map((p, i) => {
      const people = svc.petitionersOf(p.id).map((x) => svc.maskPerson(req.user, p, x));
      const dv = svc.dupView(req.user, p);
      return { ...p, times_sent: dv.masked ? dv.times : p.times_sent, stt: i + 1, people };
    });
    audit.log(req, 'citizen.petition.export', 'citizen_petition', null, `Xuất sổ đơn thư (${rows.length} đơn)`);
    sendCsv(res, `so-don-thu-${today()}.csv`, [
      { label: 'STT', key: 'stt', type: 'number', width: 6 },
      { label: 'Số vào sổ', key: 'code', width: 14 },
      { label: 'Ngày nhận', key: 'received_date', type: 'date', width: 12 },
      { label: 'Nguồn đơn', value: (p) => [C.SOURCE[p.source], p.source_org, p.source_doc_no].filter(Boolean).join(', '), width: 28 },
      { label: 'Người đứng đơn', value: (p) => (p.people.length ? p.people.map((x) => x.full_name).join('; ') : (p.anonymous ? 'Không rõ họ tên' : '')), width: 28 },
      { label: 'Địa chỉ', value: (p) => (p.people[0] || {}).address || '', width: 34 },
      { label: 'Số CCCD', value: (p) => p.people.map((x) => x.id_number).filter(Boolean).join('; '), type: 'text', width: 16 },
      { label: 'Số người', value: (p) => p.group_size || p.people.length || '', type: 'number', width: 8 },
      { label: 'Phân loại', value: (p) => `${C.CATEGORY[p.category]}${p.category === 'khieu_nai' && p.complaint_round === 2 ? ' lần hai' : ''}${p.is_multi ? ' (nhiều nội dung)' : ''}`, width: 16 },
      { label: 'Tóm tắt nội dung', key: 'summary', width: 50 },
      { label: 'Lĩnh vực', key: 'field', width: 18 },
      { label: 'Dự án liên quan', key: 'project_name', width: 22 },
      { label: 'Đủ điều kiện xử lý', value: (p) => (p.eligible ? 'Có' : 'Không'), width: 10 },
      { label: 'Thẩm quyền', value: (p) => [svc.authorityLabel(p.authority), p.authority_org].filter(Boolean).join(': '), width: 30 },
      { label: 'Gửi lần thứ', key: 'times_sent', type: 'number', width: 8 },
      { label: 'Trạng thái', value: (p) => C.STATUS[p.status], width: 16 },
      { label: 'Ngày thụ lý', key: 'accepted_date', type: 'date', width: 12 },
      { label: 'Hạn xử lý', value: (p) => svc.currentDue(p) || p.closed_due || '', type: 'date', width: 12 },
      { label: 'Người xử lý', value: (p) => svc.userName(p.handler_id), width: 20 },
      { label: 'Kết quả', value: (p) => [p.result_kind ? C.RESULT[p.result_kind] : '', p.result_doc_no, p.result_doc_date ? svc.fmtVn(p.result_doc_date) : '', p.close_to_org].filter(Boolean).join(', '), width: 30 },
      { label: 'Ngày kết thúc', value: (p) => (p.closed_at ? p.closed_at.slice(0, 10) : ''), type: 'date', width: 12 },
      { label: 'Đúng hạn', value: (p) => (p.closed_at ? (svc.onTime(p) === false ? 'Quá hạn' : 'Đúng hạn') : ''), width: 10 },
    ], rows);
  });
  r.post('/petitions/check-duplicates', ah(async (req, res) => {
    need(svc.canReceive(req.user) || svc.canHandle(req.user));
    const b = req.body || {};
    // Số CCCD gửi lên chỉ được dùng để so khớp khi người gọi được xem CCCD đầy đủ (không thì thành phép thử "số này đúng không").
    const withId = svc.canReceive(req.user);
    const people = (Array.isArray(b.petitioners) ? b.petitioners : []).slice(0, 50)
      .map((x) => ({ full_name: String((x || {}).full_name || ''), id_number: withId ? String((x || {}).id_number || '') : '', address: String((x || {}).address || '') }));
    const list = svc.findDuplicates({
      petitioners: people, summary: String(b.summary || '').slice(0, 20000), category: C.CATEGORY[b.category] ? b.category : null,
      excludeId: toInt(b.exclude_id), viewer: req.user,
    });
    res.json(list.filter((x) => svc.canViewPetition(req.user, svc.getPetition(x.id))));
  }));
  r.post('/petitions', ah(async (req, res) => { res.json(createPetition(req, req.body)); }));

  function petitionOut(u, p) {
    const people = svc.petitionersOf(p.id).map((x) => svc.maskPerson(u, p, x));
    const t = svc.typeCfg(p);
    const vis = svc.identityVisible(u, p);
    const dv = svc.dupView(u, p);
    const dup = p.duplicate_of && !dv.hideLink ? svc.getPetition(p.duplicate_of) : null;
    // Tệp của đơn bí mật (bản quét đơn có họ tên, chữ ký): người không được xem danh tính chỉ biết CÓ bao nhiêu tệp.
    const fv = svc.filesView(filesOut(u, 'citizen_petition', p.id), vis);
    const link = (id) => { const x = id ? svc.getPetition(id) : null; return x ? { id: x.id, code: x.code, status: x.status, can_view: svc.canViewPetition(u, x) } : null; };
    const task = p.task_id && ctx.tasksService ? (db.get('SELECT id, status, due_date, assignee_id FROM tasks WHERE id = ?', p.task_id) || null) : null;
    const job = p.workflow_job_id && db.get(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='wf_jobs'`) ? db.get('SELECT id, code, status FROM wf_jobs WHERE id = ?', p.workflow_job_id) : null;
    return {
      ...p, duplicate_of: dv.hideLink ? null : p.duplicate_of, times_sent: dv.masked ? dv.times : p.times_sent,
      conditions: svc.json(p.conditions, {}), categories: svc.json(p.categories, []), petitioners: people,
      petitioner: svc.petitionerLabel(u, p, people), identity_hidden: !vis, cccd_full: svc.cccdVisible(u, p),
      lookup_code: svc.canSeeAll(u) || svc.canWorkPetition(u, p) ? p.lookup_code : null,
      due: svc.currentDue(p), due_state: svc.dueState(p), on_time: svc.onTime(p), type_key: svc.typeKey(p), type_cfg: t,
      authority_label: svc.authorityLabel(p.authority), handler_name: svc.userName(p.handler_id), handler_dept_name: svc.deptName(p.handler_dept_id),
      created_by_name: svc.userName(p.created_by),
      duplicate: dup ? { id: dup.id, code: dup.code, status: dup.status, can_view: svc.canViewPetition(u, dup) } : null,
      // Đơn gửi lại: không nối đơn này với đơn bí mật mà người xem không được biết người đứng đơn (và ngược lại).
      duplicated_by: !vis ? []
        : svc.canSecret(u) ? db.all('SELECT id, code, status FROM ct_petitions WHERE duplicate_of = ? AND deleted_at IS NULL ORDER BY id', p.id)
          : db.all('SELECT id, code, status FROM ct_petitions WHERE duplicate_of = ? AND deleted_at IS NULL AND (confidential = 0 OR created_by = ?) ORDER BY id', p.id, u.id),
      prev: link(p.prev_petition_id), next: link(p.next_petition_id),
      reception: p.reception_id ? (db.get('SELECT id, code, received_at FROM ct_receptions WHERE id = ?', p.reception_id) || null) : null,
      task, workflow_job: job,
      deliveries: db.all('SELECT d.*, u.full_name AS created_by_name FROM ct_deliveries d LEFT JOIN users u ON u.id = d.created_by WHERE d.petition_id = ? AND d.deleted_at IS NULL ORDER BY COALESCE(d.doc_date, d.created_at), d.id', p.id)
        .map((d) => (vis ? d : { ...d, recipient: d.recipient ? svc.SECRET : null })),
      followups: db.all('SELECT f.*, u.full_name AS created_by_name FROM ct_followups f LEFT JOIN users u ON u.id = f.created_by WHERE f.petition_id = ? ORDER BY f.date, f.id', p.id),
      history: svc.historyView(svc.historyOf('petition', p.id), !vis, dv.masked),
      files: fv.files, ...(fv.hidden !== null ? { files_hidden: fv.hidden } : {}),
      can: {
        edit: svc.canEditPetition(u, p) && C.OPEN_STATUS.includes(p.status), decide: svc.canDecidePetition(u, p), work: svc.canWorkPetition(u, p),
        assign: svc.canDecidePetition(u, p) || svc.canManage(u), manage: svc.canManage(u), receive: svc.canReceive(u),
        workflow: svc.canDecidePetition(u, p) && p.category !== 'to_cao' && !p.workflow_job_id,
        documents: svc.canWorkPetition(u, p) || svc.canReceive(u),
      },
    };
  }
  const loadPetition = (req, { work = false, decide = false } = {}) => {
    const p = svc.getPetition(toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy đơn');
    need(svc.canViewPetition(req.user, p), 'Bạn không có quyền xem đơn này');
    if (work) need(svc.canWorkPetition(req.user, p), 'Bạn không được giao xử lý đơn này');
    if (decide) need(svc.canDecidePetition(req.user, p), 'Chỉ người có quyền xử lý đơn được thực hiện thao tác này');
    return p;
  };
  r.get('/petitions/:id', (req, res) => { res.json(petitionOut(req.user, loadPetition(req))); });
  r.put('/petitions/:id', ah(async (req, res) => {
    const p = loadPetition(req);
    need(svc.canEditPetition(req.user, p), 'Bạn không có quyền sửa đơn này');
    if (!C.OPEN_STATUS.includes(p.status)) throw badRequest('Đơn đã kết thúc xử lý, không sửa được (dùng Mở lại nếu cần)');
    const body = { ...(req.body || {}) };
    const vis = svc.identityVisible(req.user, p);
    if (!vis) delete body.petitioners;
    // Liên kết đơn trùng/lần gửi đang bị che với người sửa: không nhận lại giá trị che từ biểu mẫu (kẻo xoá mất liên kết thật).
    if (svc.dupView(req.user, p).masked) { delete body.duplicate_of; delete body.times_sent; }
    for (const k of ['handler_id', 'handler_dept_id', 'create_task', 'reception_id']) delete body[k];
    const data = cleanPetition(validate(body, petitionSchema, { partial: true }), p);
    // Gỡ chế độ giữ bí mật (đổi cờ, hoặc đổi phân loại kèm cờ) chỉ dành cho người được xem danh tính — từ chối rõ ràng.
    const nextSecret = svc.nextFlag(data, p.confidential);
    const flag = svc.flagChange(!!p.confidential, nextSecret, vis);
    if (flag === 'denied') throw forbidden(svc.MSG_UNSECRET);
    const flagText = flag === 'on' ? svc.HIST_SECRET_ON : flag === 'off' ? svc.HIST_SECRET_OFF : null;
    if (p.status !== 'new' && ((data.category && data.category !== p.category) || (data.complaint_round && data.complaint_round !== p.complaint_round))) {
      throw badRequest('Không đổi phân loại đơn sau khi đã thụ lý');
    }
    // CCCD hiển thị dạng che: giữ số cũ nếu người sửa không được xem đầy đủ
    if (data.petitioners && !svc.cccdVisible(req.user, p)) {
      const old = svc.petitionersOf(p.id);
      data.petitioners = svc.restoreMaskedIds(data.petitioners, old);
    }
    const people = data.petitioners; delete data.petitioners;
    const merged = { ...p, ...data };
    if (p.status === 'new' && (data.category || data.complaint_round || data.received_date) && !p.initial_extended) data.initial_due = svc.initialDue(merged);
    db.tx(() => {
      db.update('ct_petitions', p.id, { ...data, updated_at: now() });
      if (people) svc.savePetitioners(p.id, people);
      svc.hist('petition', p.id, req.user.id, 'update', 'cập nhật thông tin đơn');
      if (flagText) svc.hist('petition', p.id, req.user.id, 'confidential', flagText);
      // Đơn (đang/vừa) bí mật có gắn lượt tiếp ⇒ lượt tiếp cũng phải bí mật.
      if (nextSecret) svc.syncReceptionSecret(req.user.id, p.reception_id, p.id);
    });
    audit.log(req, 'citizen.petition.update', 'citizen_petition', p.id, `Cập nhật đơn ${p.code}`);
    if (flagText) audit.log(req, 'citizen.petition.confidential', 'citizen_petition', p.id, `Đơn ${p.code}: ${flagText}`);
    res.json({ ok: true });
  }));
  r.delete('/petitions/:id', ah(async (req, res) => {
    const p = loadPetition(req);
    need(svc.canManage(req.user), 'Chỉ người quản lý công tác tiếp công dân được xóa đơn');
    const reason = String((req.body || {}).reason || '').trim();
    if (!reason) throw badRequest('Nhập lý do xóa');
    db.update('ct_petitions', p.id, { deleted_at: now(), deleted_by: req.user.id, delete_reason: reason.slice(0, 500) });
    if (p.reception_id) db.run('UPDATE ct_receptions SET petition_id = NULL WHERE id = ? AND petition_id = ?', p.reception_id, p.id);
    svc.cancelTask(req.user, p, `Đơn ${p.code} đã bị xóa khỏi sổ`);
    svc.hist('petition', p.id, req.user.id, 'delete', `xóa đơn khỏi sổ: ${reason}`);
    audit.log(req, 'citizen.petition.delete', 'citizen_petition', p.id, `Xóa đơn ${p.code}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Giao xử lý
  function assignHandler(user, p, { handler_id, handler_dept_id, create_task, due_date, note }) {
    const prevTask = p.task_id;
    const changed = handler_id !== p.handler_id;
    let taskId = p.task_id;
    if (changed && prevTask) svc.cancelTask(user, p, `Đơn ${p.code} được giao cho người khác xử lý`);
    if (changed) taskId = null;
    if (create_task && (changed || !p.task_id)) {
      const due = due_date || svc.currentDue(p) || null;
      try { taskId = svc.createTask(user, p, { assignee: handler_id, due, note }) || taskId; } catch (e) { console.error('[citizen] create task:', e.message); }
    }
    db.update('ct_petitions', p.id, { handler_id, handler_dept_id: handler_dept_id || null, task_id: taskId || null, updated_at: now() });
    svc.hist('petition', p.id, user.id, 'assign', `giao ${svc.userName(handler_id)} xử lý${handler_dept_id ? ` (${svc.deptName(handler_dept_id)})` : ''}${taskId && taskId !== prevTask ? ', tạo công việc' : ''}${note ? `: ${note}` : ''}`);
    if (changed) {
      const due = svc.currentDue(p);
      svc.notifyPetition([handler_id], p, `${user.full_name} giao bạn xử lý ${svc.safeTitle(p)}`, due ? `Hạn: ${svc.fmtVn(due)}` : null, user.id, 'citizen.assign', true);
    }
    return taskId;
  }
  r.post('/petitions/:id/assign', ah(async (req, res) => {
    const p = loadPetition(req);
    need(svc.canDecidePetition(req.user, p) || svc.canManage(req.user), 'Bạn không có quyền giao xử lý đơn');
    if (!C.OPEN_STATUS.includes(p.status)) throw badRequest('Đơn đã kết thúc xử lý');
    const b = validate(req.body, {
      handler_id: { type: 'int', required: true, label: 'Người xử lý' }, handler_dept_id: { type: 'int' }, create_task: { type: 'bool' },
      due_date: { type: 'date', label: 'Hạn công việc' }, note: { type: 'string', max: 1000 },
    });
    if (!svc.isActiveUser(b.handler_id)) throw badRequest('Người xử lý không hợp lệ');
    const taskId = db.tx(() => assignHandler(req.user, p, b));
    audit.log(req, 'citizen.petition.assign', 'citizen_petition', p.id, `Giao xử lý đơn ${p.code} cho ${svc.userName(b.handler_id)}`);
    res.json({ ok: true, task_id: taskId });
  }));

  // ------------------------------------------------------------------ Thao tác xử lý
  const docSchema = { doc_no: { type: 'string', max: 100, label: 'Số văn bản' }, doc_date: { type: 'date', label: 'Ngày văn bản' } };
  const stamp = (date) => `${date} ${now().slice(11)}`;
  /** Kết thúc xử lý đơn: ghi hạn tại thời điểm kết thúc để tính đúng hạn/quá hạn. */
  function closeAs(user, p, status, extra, date) {
    const d = date || today();
    if (d > today()) throw badRequest('Ngày kết thúc không được sau ngày hôm nay');
    let due = svc.currentDue(p);
    if (p.status === 'suspended' && p.resolve_due && p.suspended_at) due = svc.addDays(p.resolve_due, Math.max(0, svc.daysBetween(p.suspended_at, d)), 'cal');
    db.update('ct_petitions', p.id, { status, closed_at: stamp(d), closed_due: due || null, ...extra, updated_at: now() });
    const fresh = svc.getPetition(p.id);
    if (fresh.task_id) svc.cancelTask(user, fresh, `Đơn ${p.code} đã kết thúc xử lý (${C.STATUS[status].toLowerCase()})`);
    return fresh;
  }
  const docText = (b) => (b.doc_no || b.doc_date ? ` (văn bản ${[b.doc_no, b.doc_date ? `ngày ${svc.fmtVn(b.doc_date)}` : ''].filter(Boolean).join(' ')})` : '');
  const requireStatus = (p, list, msg) => { if (!list.includes(p.status)) throw badRequest(msg || `Không thực hiện được khi đơn ở trạng thái "${C.STATUS[p.status]}"`); };

  const ACTIONS = {
    accept: {
      decide: true,
      schema: { ...docSchema, accepted_date: { type: 'date', label: 'Ngày thụ lý' }, note: { type: 'string', max: 2000 } },
      run(u, p, b) {
        requireStatus(p, ['new'], 'Chỉ thụ lý đơn đang chờ xử lý ban đầu');
        if (p.authority && p.authority !== 'ban') throw badRequest('Đơn không thuộc thẩm quyền giải quyết của Ban: hướng dẫn hoặc chuyển đơn');
        const d = b.accepted_date || today();
        if (d < p.received_date) throw badRequest('Ngày thụ lý không được trước ngày nhận đơn');
        if (d > today()) throw badRequest('Ngày thụ lý không được sau ngày hôm nay');
        const due = svc.resolveDue(p, d);
        db.update('ct_petitions', p.id, { status: 'processing', accepted_date: d, resolve_due: due, authority: 'ban', accept_doc_no: b.doc_no || null, accept_doc_date: b.doc_date || null, updated_at: now() });
        return `thụ lý giải quyết từ ngày ${svc.fmtVn(d)}${docText(b)}; hạn giải quyết ${svc.fmtVn(due)}${d > p.initial_due ? ' (thụ lý sau hạn xử lý ban đầu)' : ''}${b.note ? `. ${b.note}` : ''}`;
      },
    },
    reject: {
      decide: true,
      schema: { ...docSchema, reason: { type: 'string', required: true, max: 2000, label: 'Lý do không thụ lý' } },
      run(u, p, b) {
        requireStatus(p, ['new'], 'Chỉ áp dụng cho đơn đang chờ xử lý ban đầu');
        closeAs(u, p, 'not_accepted', { close_reason: b.reason, close_doc_no: b.doc_no || null, close_doc_date: b.doc_date || null });
        return `không thụ lý giải quyết${docText(b)}: ${b.reason}`;
      },
    },
    guide: {
      decide: true,
      schema: { ...docSchema, to_org: { type: 'string', required: true, max: 300, label: 'Cơ quan có thẩm quyền' }, note: { type: 'string', max: 2000 } },
      run(u, p, b) {
        requireStatus(p, ['new'], 'Chỉ hướng dẫn đơn đang chờ xử lý ban đầu');
        closeAs(u, p, 'guided', { close_to_org: b.to_org, close_doc_no: b.doc_no || null, close_doc_date: b.doc_date || null, close_reason: b.note || null, authority: p.authority && p.authority !== 'ban' ? p.authority : 'other', authority_org: b.to_org });
        return `hướng dẫn người gửi đơn đến ${b.to_org}${docText(b)}${b.note ? `. ${b.note}` : ''}`;
      },
    },
    forward: {
      decide: true,
      schema: { ...docSchema, to_org: { type: 'string', required: true, max: 300, label: 'Cơ quan nhận đơn chuyển' }, note: { type: 'string', max: 2000 } },
      run(u, p, b) {
        requireStatus(p, ['new'], 'Chỉ chuyển đơn đang chờ xử lý ban đầu');
        closeAs(u, p, 'forwarded', { close_to_org: b.to_org, close_doc_no: b.doc_no || null, close_doc_date: b.doc_date || null, close_reason: b.note || null, authority: p.authority && p.authority !== 'ban' ? p.authority : 'other', authority_org: b.to_org });
        return `chuyển đơn đến ${b.to_org}${docText(b)}${b.note ? `. ${b.note}` : ''}`;
      },
    },
    return: {
      decide: true,
      schema: { ...docSchema, reason: { type: 'string', required: true, max: 2000, label: 'Lý do trả đơn' } },
      run(u, p, b) {
        requireStatus(p, ['new', 'processing']);
        closeAs(u, p, 'returned', { close_reason: b.reason, close_doc_no: b.doc_no || null, close_doc_date: b.doc_date || null });
        return `trả đơn${docText(b)}: ${b.reason}`;
      },
    },
    file: {
      decide: true,
      schema: { reason_code: { type: 'enum', values: Object.keys(C.FILE_REASON), required: true, label: 'Lý do lưu đơn' }, reason: { type: 'string', max: 2000 } },
      run(u, p, b) {
        requireStatus(p, ['new'], 'Chỉ lưu đơn đang chờ xử lý ban đầu');
        const reason = [C.FILE_REASON[b.reason_code], b.reason].filter(Boolean).join(': ');
        closeAs(u, p, 'filed', { close_reason: reason });
        return `lưu đơn: ${reason}`;
      },
    },
    withdraw: {
      decide: true,
      schema: { partial: { type: 'bool' }, date: { type: 'date', label: 'Ngày rút đơn' }, note: { type: 'string', required: true, max: 2000, label: 'Nội dung rút (đơn rút, biên bản ghi nhận ý kiến)' } },
      run(u, p, b) {
        requireStatus(p, C.OPEN_STATUS);
        if (b.partial) return `ghi nhận người gửi đơn rút một phần nội dung (ngày ${svc.fmtVn(b.date || today())}): ${b.note}; nội dung còn lại tiếp tục giải quyết`;
        closeAs(u, p, 'withdrawn', { close_reason: b.note }, b.date);
        return `người gửi đơn rút toàn bộ đơn (ngày ${svc.fmtVn(b.date || today())}): ${b.note}`;
      },
    },
    suspend: {
      decide: true,
      schema: { ...docSchema, date: { type: 'date', label: 'Ngày tạm đình chỉ' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do tạm đình chỉ' } },
      run(u, p, b) {
        requireStatus(p, ['processing'], 'Chỉ tạm đình chỉ đơn đang giải quyết');
        const d = b.date || today();
        db.update('ct_petitions', p.id, { status: 'suspended', suspended_at: d, updated_at: now() });
        return `tạm đình chỉ giải quyết từ ngày ${svc.fmtVn(d)}${docText(b)}: ${b.reason} (thời gian tạm đình chỉ không tính vào thời hạn giải quyết)`;
      },
    },
    resume: {
      decide: true,
      schema: { date: { type: 'date', label: 'Ngày tiếp tục giải quyết' }, note: { type: 'string', max: 2000 } },
      run(u, p, b) {
        requireStatus(p, ['suspended'], 'Đơn không ở trạng thái tạm đình chỉ');
        const d = b.date || today();
        if (d < p.suspended_at) throw badRequest('Ngày tiếp tục không được trước ngày tạm đình chỉ');
        const t = svc.typeCfg(p);
        const n = t.resolve_unit === 'work' ? Math.max(0, calendar.workingDaysBetween(p.suspended_at, d) - 1) : Math.max(0, svc.daysBetween(p.suspended_at, d));
        const due = n ? svc.addDays(p.resolve_due, n, t.resolve_unit) : p.resolve_due;
        db.update('ct_petitions', p.id, { status: 'processing', suspended_at: null, suspended_days: (p.suspended_days || 0) + n, resolve_due: due, updated_at: now() });
        return `tiếp tục giải quyết từ ngày ${svc.fmtVn(d)}; cộng ${n} ${svc.unitLabel(t.resolve_unit)} tạm đình chỉ, hạn mới ${svc.fmtVn(due)}${b.note ? `. ${b.note}` : ''}`;
      },
    },
    terminate: {
      decide: true,
      schema: { ...docSchema, reason: { type: 'string', required: true, max: 2000, label: 'Lý do đình chỉ' } },
      run(u, p, b) {
        requireStatus(p, C.OPEN_STATUS);
        closeAs(u, p, 'terminated', { close_reason: b.reason, close_doc_no: b.doc_no || null, close_doc_date: b.doc_date || null });
        return `đình chỉ giải quyết${docText(b)}: ${b.reason}`;
      },
    },
    extend: {
      decide: true,
      schema: { ...docSchema, reason: { type: 'string', required: true, max: 2000, label: 'Lý do gia hạn' } },
      run(u, p, b) {
        requireStatus(p, ['processing'], 'Chỉ gia hạn đơn đang giải quyết');
        const t = svc.typeCfg(p);
        let due; let what;
        if (Number(t.complex_days) > Number(t.resolve_days) && !p.is_complex) {
          due = svc.addDays(p.accepted_date, Number(t.complex_days) + (p.suspended_days || 0), t.resolve_unit);
          db.update('ct_petitions', p.id, { is_complex: 1, resolve_due: due, updated_at: now() });
          what = `vụ việc phức tạp, kéo dài thời hạn giải quyết đến ${t.complex_days} ${svc.unitLabel(t.resolve_unit)} kể từ ngày thụ lý`;
        } else if (Number(t.ext_max) > (p.ext_count || 0) && Number(t.ext_days) > 0) {
          due = svc.addDays(p.resolve_due, t.ext_days, t.resolve_unit);
          db.update('ct_petitions', p.id, { ext_count: (p.ext_count || 0) + 1, resolve_due: due, updated_at: now() });
          what = `gia hạn lần ${(p.ext_count || 0) + 1}, thêm ${t.ext_days} ${svc.unitLabel(t.resolve_unit)}`;
        } else throw badRequest('Đã hết số lần gia hạn theo quy định cho loại đơn này');
        return `${what}${docText(b)}; hạn mới ${svc.fmtVn(due)}. Lý do: ${b.reason}`;
      },
    },
    extend_initial: {
      decide: true,
      schema: { reason: { type: 'string', required: true, max: 2000, label: 'Lý do kéo dài' } },
      run(u, p, b) {
        requireStatus(p, ['new'], 'Chỉ áp dụng cho đơn đang chờ xử lý ban đầu');
        const t = svc.typeCfg(p);
        if (p.initial_extended || !(Number(t.initial_max_days) > Number(t.initial_days))) throw badRequest('Loại đơn này không được kéo dài thời hạn xử lý ban đầu');
        const due = svc.initialDue(p, t.initial_max_days);
        db.update('ct_petitions', p.id, { initial_extended: 1, initial_due: due, updated_at: now() });
        return `kéo dài thời hạn xử lý ban đầu đến ${t.initial_max_days} ${svc.unitLabel(t.initial_unit)} (hạn mới ${svc.fmtVn(due)}): ${b.reason}`;
      },
    },
    set_due: {
      manage: true,
      schema: { due: { type: 'date', required: true, label: 'Hạn mới' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do điều chỉnh' } },
      run(u, p, b) {
        requireStatus(p, ['new', 'processing']);
        db.update('ct_petitions', p.id, { [p.status === 'new' ? 'initial_due' : 'resolve_due']: b.due, updated_at: now() });
        return `điều chỉnh hạn ${p.status === 'new' ? 'xử lý ban đầu' : 'giải quyết'} từ ${svc.fmtVn(svc.currentDue(p))} thành ${svc.fmtVn(b.due)}: ${b.reason}`;
      },
    },
    resolve: {
      work: true,
      schema: {
        result_kind: { type: 'enum', values: Object.keys(C.RESULT), required: true, label: 'Kết quả giải quyết' },
        doc_no: { type: 'string', max: 100, label: 'Số quyết định, văn bản' }, doc_date: { type: 'date', label: 'Ngày quyết định, văn bản' },
        summary: { type: 'string', max: 5000, label: 'Tóm tắt kết quả' }, date: { type: 'date', label: 'Ngày hoàn thành' },
      },
      run(u, p, b) {
        requireStatus(p, ['processing'], 'Chỉ ghi kết quả cho đơn đang giải quyết');
        if (!(C.RESULT_FOR[p.category] || []).includes(b.result_kind)) throw badRequest('Kết quả không phù hợp với loại đơn');
        if ((p.category === 'khieu_nai' || p.category === 'to_cao') && !b.doc_no) throw badRequest('Nhập số quyết định giải quyết khiếu nại, kết luận nội dung tố cáo');
        const d = b.date || b.doc_date || today();
        if (d < (p.accepted_date || p.received_date)) throw badRequest('Ngày hoàn thành không được trước ngày thụ lý');
        closeAs(u, p, 'resolved', { result_kind: b.result_kind, result_doc_no: b.doc_no || null, result_doc_date: b.doc_date || null, result_summary: b.summary || null, resolved_date: d }, d);
        return `ghi kết quả giải quyết: ${C.RESULT[b.result_kind].toLowerCase()}${docText(b)}${b.summary ? `. ${b.summary}` : ''}`;
      },
    },
    reopen: {
      manage: true,
      schema: { reason: { type: 'string', required: true, max: 2000, label: 'Lý do mở lại' } },
      run(u, p, b) {
        if (C.OPEN_STATUS.includes(p.status)) throw badRequest('Đơn đang mở');
        const status = p.accepted_date ? 'processing' : 'new';
        db.update('ct_petitions', p.id, { status, closed_at: null, closed_due: null, updated_at: now() });
        return `mở lại đơn (trở về "${C.STATUS[status]}"): ${b.reason}`;
      },
    },
    note: {
      work: true,
      schema: { text: { type: 'string', required: true, max: 5000, label: 'Nội dung' } },
      run(u, p, b) { return `ghi chú tiến độ: ${b.text}`; },
    },
  };
  r.post('/petitions/:id/action/:act', ah(async (req, res) => {
    const a = ACTIONS[req.params.act];
    if (!a) throw notFound('Thao tác không tồn tại');
    const p = loadPetition(req, { decide: !!a.decide, work: !!a.work });
    if (a.manage) need(svc.canManage(req.user), 'Chỉ người quản lý công tác tiếp công dân được thực hiện');
    const b = validate(req.body, a.schema);
    const text = db.tx(() => {
      const t = a.run(req.user, p, b);
      svc.hist('petition', p.id, req.user.id, req.params.act, t);
      return t;
    });
    const fresh = svc.getPetition(p.id);
    audit.log(req, `citizen.petition.${req.params.act}`, 'citizen_petition', p.id, `Đơn ${p.code}: ${C.ACTION_LABEL[req.params.act] || req.params.act}`, { status: fresh.status });
    if (fresh.handler_id && fresh.handler_id !== req.user.id && req.params.act !== 'note') {
      svc.notifyPetition([fresh.handler_id], fresh, `${svc.safeTitle(fresh)}: ${C.ACTION_LABEL[req.params.act] || ''}`, `Trạng thái: ${C.STATUS[fresh.status]}`, req.user.id, 'citizen.petition');
    }
    res.json({ ok: true, status: fresh.status, due: svc.currentDue(fresh), text });
  }));

  // ------------------------------------------------------------------ Theo dõi sau giải quyết: khiếu nại tiếp, tố cáo tiếp, khởi kiện
  r.post('/petitions/:id/followups', ah(async (req, res) => {
    const p = loadPetition(req, { work: true });
    const b = validate(req.body, {
      kind: { type: 'enum', values: Object.keys(C.FOLLOWUP_KIND), required: true, label: 'Loại theo dõi' },
      date: { type: 'date', required: true, label: 'Ngày' }, org: { type: 'string', max: 300, label: 'Cơ quan, Tòa án' },
      note: { type: 'string', max: 2000 }, create_new: { type: 'bool' },
    });
    let next = null;
    db.tx(() => {
      if (b.create_new && (b.kind === 'complaint2' || b.kind === 'denounce_again')) {
        need(svc.canReceive(req.user), 'Chỉ người được giao tiếp nhận đơn được vào sổ đơn mới');
        if (p.next_petition_id) throw badRequest('Đơn này đã có đơn tiếp theo được vào sổ');
        const people = svc.identityVisible(req.user, p) ? svc.petitionersOf(p.id) : null;
        if (!people) throw forbidden('Bạn không có quyền xem danh tính người đứng đơn để vào sổ đơn mới');
        next = createPetition(req, {
          received_date: b.date, source: 'direct', petitioner_kind: p.petitioner_kind, group_size: p.group_size,
          petitioners: people, category: b.kind === 'complaint2' ? 'khieu_nai' : 'to_cao', complaint_round: b.kind === 'complaint2' ? 2 : 1,
          field: p.field, project_ref: p.project_ref, project_name: p.project_name, confidential: p.confidential,
          summary: `${b.kind === 'complaint2' ? 'Khiếu nại lần hai' : 'Tố cáo tiếp'} đối với kết quả giải quyết đơn ${p.code}. ${p.summary}`.slice(0, 20000),
          times_sent: 1,
        });
        db.update('ct_petitions', p.id, { next_petition_id: next.id });
        db.update('ct_petitions', next.id, { prev_petition_id: p.id });
      }
      db.insert('ct_followups', { petition_id: p.id, kind: b.kind, date: b.date, org: b.org || null, note: b.note || null, next_petition_id: next ? next.id : null, created_by: req.user.id, created_at: now() });
      svc.hist('petition', p.id, req.user.id, 'followup', `${C.FOLLOWUP_KIND[b.kind].toLowerCase()} ngày ${svc.fmtVn(b.date)}${b.org ? `, ${b.org}` : ''}${next ? `; vào sổ đơn ${next.code}` : ''}${b.note ? `. ${b.note}` : ''}`);
    });
    audit.log(req, 'citizen.petition.followup', 'citizen_petition', p.id, `Đơn ${p.code}: ${C.FOLLOWUP_KIND[b.kind]}`);
    res.json({ ok: true, next });
  }));

  // ------------------------------------------------------------------ Tống đạt văn bản
  const deliverySchema = {
    doc_kind: { type: 'enum', values: Object.keys(C.DOC_KIND), required: true, label: 'Loại văn bản' },
    doc_no: { type: 'string', max: 100, label: 'Số văn bản' }, doc_date: { type: 'date', label: 'Ngày văn bản' },
    method: { type: 'enum', values: Object.keys(C.DELIVERY_METHOD), required: true, label: 'Hình thức tống đạt' },
    status: { type: 'enum', values: Object.keys(C.DELIVERY_STATUS), required: true, label: 'Tình trạng' },
    delivered_date: { type: 'date', label: 'Ngày tống đạt' }, recipient: { type: 'string', max: 300, label: 'Người nhận' },
    tracking_no: { type: 'string', max: 60, label: 'Mã bưu gửi' }, note: { type: 'string', max: 2000 },
  };
  const checkDelivery = (b) => {
    if (b.status === 'done' && !b.delivered_date) throw badRequest('Nhập ngày tống đạt');
    if (b.delivered_date && b.delivered_date > today()) throw badRequest('Ngày tống đạt không được sau ngày hôm nay');
  };
  r.post('/petitions/:id/deliveries', ah(async (req, res) => {
    const p = loadPetition(req, { work: true });
    const b = validate(req.body, deliverySchema);
    checkDelivery(b);
    if (!svc.identityVisible(req.user, p)) b.recipient = null;
    const t = now();
    const id = db.insert('ct_deliveries', { ...b, petition_id: p.id, created_by: req.user.id, created_at: t, updated_at: t });
    svc.hist('petition', p.id, req.user.id, 'delivery', `tống đạt ${C.DOC_KIND[b.doc_kind].toLowerCase()}${b.doc_no ? ` số ${b.doc_no}` : ''}: ${C.DELIVERY_METHOD[b.method].toLowerCase()}, ${C.DELIVERY_STATUS[b.status].toLowerCase()}${b.delivered_date ? ` ngày ${svc.fmtVn(b.delivered_date)}` : ''}`);
    audit.log(req, 'citizen.delivery.create', 'citizen_petition', p.id, `Đơn ${p.code}: ghi nhận tống đạt văn bản`);
    res.json({ id });
  }));
  const loadDelivery = (req) => {
    const d = db.get('SELECT * FROM ct_deliveries WHERE id = ? AND deleted_at IS NULL', toInt(req.params.did));
    if (!d) throw notFound('Không tìm thấy bản ghi tống đạt');
    const p = svc.getPetition(d.petition_id);
    need(p && svc.canWorkPetition(req.user, p), 'Bạn không được giao xử lý đơn này');
    return { d, p };
  };
  r.put('/deliveries/:did', ah(async (req, res) => {
    const { d, p } = loadDelivery(req);
    const b = validate(req.body, deliverySchema, { partial: true });
    checkDelivery({ ...d, ...b });
    if (!svc.identityVisible(req.user, p)) delete b.recipient;
    db.update('ct_deliveries', d.id, { ...b, updated_at: now() });
    const n = { ...d, ...b };
    svc.hist('petition', p.id, req.user.id, 'delivery', `cập nhật tống đạt ${C.DOC_KIND[n.doc_kind].toLowerCase()}: ${C.DELIVERY_METHOD[n.method].toLowerCase()}, ${C.DELIVERY_STATUS[n.status].toLowerCase()}${n.delivered_date ? ` ngày ${svc.fmtVn(n.delivered_date)}` : ''}`);
    audit.log(req, 'citizen.delivery.update', 'citizen_petition', p.id, `Đơn ${p.code}: cập nhật tống đạt`);
    res.json({ ok: true });
  }));
  r.delete('/deliveries/:did', ah(async (req, res) => {
    const { d, p } = loadDelivery(req);
    db.update('ct_deliveries', d.id, { deleted_at: now() });
    svc.hist('petition', p.id, req.user.id, 'delivery', `xóa bản ghi tống đạt ${C.DOC_KIND[d.doc_kind].toLowerCase()}`);
    audit.log(req, 'citizen.delivery.delete', 'citizen_petition', p.id, `Đơn ${p.code}: xóa bản ghi tống đạt`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Phiếu quy trình 3A/3B (module Quy trình)
  r.post('/petitions/:id/workflow', ah(async (req, res) => {
    const p = loadPetition(req, { decide: true });
    const wf = ctx.workflowService;
    if (!wf) throw badRequest('Hệ thống chưa có phân hệ Quy trình');
    if (p.category === 'to_cao') throw badRequest('Không tạo phiếu quy trình cho đơn tố cáo (giữ bí mật người tố cáo)');
    if (p.workflow_job_id) throw badRequest('Đơn đã có phiếu quy trình');
    const b = validate(req.body, { template: { type: 'enum', values: ['3A', '3B'], required: true, label: 'Quy trình' } });
    const row = db.get('SELECT id FROM wf_templates WHERE code = ? AND deleted_at IS NULL AND is_active = 1 ORDER BY id LIMIT 1', b.template === '3A' ? 'DKN' : 'DKNB');
    const tpl = row ? wf.getTpl(row.id) : null;
    if (!tpl) throw badRequest(`Chưa có quy trình ${b.template} trong phân hệ Quy trình`);
    if (!wf.canCreate(req.user, tpl)) throw forbidden('Bạn không thuộc phòng được tạo phiếu theo quy trình này');
    const start = wf.startStepOf(tpl);
    if (!start) throw badRequest('Quy trình chưa có bước nào');
    // Không chép thông tin công dân sang phiếu quy trình: chỉ ghi số vào sổ, ngày nhận, phân loại
    const input = {
      ho_ten: `Theo đơn ${p.code}`, dia_chi: 'Xem tại Sổ đơn thư (phân hệ Tiếp công dân – Đơn thư)', ngay_nhan_don: p.received_date,
      loai_don: C.CATEGORY[p.category] || 'Khác', tom_tat: `Đơn ${p.code} (${svc.typeLabelOf(p)}): nội dung xem tại phân hệ Tiếp công dân – Đơn thư.`,
    };
    const title = `Đơn ${p.code} (${svc.typeLabelOf(p)})`;
    const description = `Liên kết đơn ${p.code} trong Sổ đơn thư.`;
    // Dịch vụ công khai mới của module Quy trình: create(user, { template_id, title, data }); bản cũ: create(user, tpl, {...})
    const publicApi = typeof wf.advance === 'function';
    const data = publicApi ? input : wf.prepareData(req.user, tpl, null, input, { draft: true, only: (f) => !f.stage_key || (f.stage_key === start.step_key && f.io === 'input') });
    const job = db.tx(() => {
      const j = publicApi ? wf.create(req.user, { template_id: tpl.id, title, description, data }) : wf.create(req.user, tpl, { title, description, data });
      db.update('ct_petitions', p.id, { workflow_job_id: j.id, updated_at: now() });
      svc.hist('petition', p.id, req.user.id, 'workflow', `tạo phiếu quy trình ${b.template} số ${j.code}`);
      return j;
    });
    audit.log(req, 'citizen.petition.workflow', 'citizen_petition', p.id, `Đơn ${p.code}: tạo phiếu quy trình ${job.code}`);
    res.json({ ok: true, job_id: job.id, code: job.code });
  }));

  // ------------------------------------------------------------------ Tệp đính kèm (đơn, biên bản) — không qua nhật ký lõi để không lộ tên tệp
  const entityOf = { petitions: 'citizen_petition', receptions: 'citizen_reception' };
  function fileTarget(req) {
    const ent = entityOf[req.params.kind];
    if (!ent) throw notFound('Không tìm thấy');
    const id = toInt(req.params.xid);
    if (!id) throw notFound('Không tìm thấy');
    if (ent === 'citizen_petition') {
      const p = svc.getPetition(id);
      if (!p) throw notFound('Không tìm thấy đơn');
      need(svc.canWorkPetition(req.user, p) || svc.canReceive(req.user), 'Bạn không có quyền đính kèm tệp vào đơn này');
      return { ent, id, code: p.code };
    }
    const x = svc.getReception(id);
    if (!x) throw notFound('Không tìm thấy lượt tiếp');
    need(svc.canReceive(req.user) || x.created_by === req.user.id, 'Bạn không có quyền đính kèm tệp vào lượt tiếp này');
    return { ent, id, code: x.code };
  }
  r.post('/:kind/:xid/files', (req, res, next) => {
    try { req.ctTarget = fileTarget(req); next(); } catch (e) { next(e); }
  }, ctx.files.upload.array('files', 20), ah(async (req, res) => {
    const out = [];
    for (const f of req.files || []) out.push(await ctx.files.register(req.user, f, req.ctTarget.ent, req.ctTarget.id));
    if (out.length) {
      // Lịch sử chỉ ghi SỐ tệp: tên tệp (thường là "đơn tố cáo – họ tên…") không được lọt cho người xem lịch sử.
      svc.hist(req.ctTarget.ent === 'citizen_petition' ? 'petition' : 'reception', req.ctTarget.id, req.user.id, 'file', `đính kèm ${out.length} tệp`);
      audit.log(req, 'citizen.file.upload', req.ctTarget.ent, req.ctTarget.id, `${req.ctTarget.code}: đính kèm ${out.length} tệp`);
    }
    res.json(out.map((f) => ({ id: f.id, original_name: f.original_name, size: f.size })));
  }));
  r.delete('/files/:fid', ah(async (req, res) => {
    const f = db.get(`SELECT * FROM files WHERE id = ? AND deleted_at IS NULL AND entity IN ('citizen_petition','citizen_reception')`, toInt(req.params.fid));
    if (!f) throw notFound('Không tìm thấy tệp');
    const rec = f.entity === 'citizen_petition' ? svc.getPetition(f.entity_id) : svc.getReception(f.entity_id);
    const viewable = rec && (f.entity === 'citizen_petition' ? svc.canViewPetition(req.user, rec) : svc.canViewReception(req.user, rec));
    // Tệp của bản ghi bí mật: người không được xem danh tính (không thấy danh sách tệp) chỉ xoá được tệp do chính mình tải lên.
    const idVis = rec && svc.identityVisible(req.user, f.entity === 'citizen_petition' ? rec : svc.receptionVisRec(req.user, rec));
    need(viewable && (f.uploaded_by === req.user.id || (svc.canReceive(req.user) && idVis)), 'Bạn không có quyền xóa tệp này');
    db.run('UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?', now(), req.user.id, f.id);
    svc.hist(f.entity === 'citizen_petition' ? 'petition' : 'reception', f.entity_id, req.user.id, 'file', 'xóa 1 tệp đính kèm');
    audit.log(req, 'citizen.file.delete', f.entity, f.entity_id, `${rec.code}: xóa tệp đính kèm`);
    res.json({ ok: true });
  }));

  // ================================================================== VĂN BẢN MẪU
  const tplRow = (code) => db.get('SELECT * FROM ct_templates WHERE code = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1', code);
  function readFileBuf(fileId) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f) return null;
    try { return fs.readFileSync(ctx.files.absPath(f)); } catch { return null; }
  }
  r.get('/templates', (req, res) => {
    const known = new Set(VARS.map((v) => v[0]));
    res.json({
      kinds: C.TEMPLATE_KIND, can_manage: cfgAdmin(req.user),
      items: db.all(`SELECT t.*, f.original_name, f.size, u.full_name AS updated_by_name FROM ct_templates t LEFT JOIN files f ON f.id = t.file_id
                     LEFT JOIN users u ON u.id = t.created_by WHERE t.deleted_at IS NULL ORDER BY t.code`).map((t) => {
        let vars = [];
        try { const buf = readFileBuf(t.file_id); vars = buf ? listPlaceholders(buf) : []; } catch { vars = []; }
        const names = vars.map((v) => String(v).replace(/^[#/]/, '').split('.')[0]);
        return { ...t, vars, unknown: [...new Set(names.filter((v) => !known.has(v) && !['stt', 'ho_ten', 'dia_chi', 'so_dien_thoai'].includes(v)))] };
      }),
    });
  });
  r.get('/templates/vars', (req, res) => res.json(VARS.map(([key, label]) => ({ key, label }))));
  r.get('/templates/default/:kind', (req, res) => {
    const buf = defaultDocx(req.params.kind);
    if (!buf) throw notFound('Không có mẫu gốc cho loại văn bản này');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`mau-goc-${req.params.kind}.docx`)}`);
    res.send(buf);
  });
  r.post('/templates', (req, res, next) => {
    if (!cfgAdmin(req.user)) return next(forbidden('Chỉ người quản lý công tác tiếp công dân được tải mẫu văn bản'));
    next();
  }, ctx.files.upload.single('file'), ah(async (req, res) => {
    const code = String((req.body || {}).code || '');
    if (!C.TEMPLATE_KIND[code]) throw badRequest('Loại văn bản không hợp lệ');
    if (!req.file) throw badRequest('Chọn tệp mẫu .docx');
    if (!/\.docx$/i.test(req.file.originalname)) { try { fs.unlinkSync(req.file.path); } catch (_) { /* bỏ qua */ } throw badRequest('Mẫu văn bản phải là tệp Word .docx'); }
    let vars;
    try { vars = listPlaceholders(fs.readFileSync(req.file.path)); } catch (e) { try { fs.unlinkSync(req.file.path); } catch (_) { /* bỏ qua */ } throw badRequest('Tệp .docx không đọc được'); }
    const f = await ctx.files.register(req.user, req.file, null, null);
    const t = now();
    const id = db.tx(() => {
      db.run('UPDATE ct_templates SET deleted_at = ? WHERE code = ? AND deleted_at IS NULL', t, code);
      const tid = db.insert('ct_templates', { code, name: String((req.body || {}).name || C.TEMPLATE_KIND[code]).slice(0, 300), file_id: f.id, created_by: req.user.id, created_at: t, updated_at: t });
      db.run(`UPDATE files SET entity = 'citizen_template', entity_id = ? WHERE id = ?`, tid, f.id);
      return tid;
    });
    audit.log(req, 'citizen.template.upload', 'citizen_template', id, `Tải mẫu văn bản: ${C.TEMPLATE_KIND[code]}`);
    res.json({ id, vars });
  }));
  r.get('/templates/:tid/download', ah(async (req, res) => {
    need(cfgAdmin(req.user) || svc.canSeeAll(req.user) || svc.canHandle(req.user));
    const t = db.get('SELECT * FROM ct_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy mẫu');
    const buf = readFileBuf(t.file_id);
    if (!buf) throw notFound('Tệp mẫu đã bị mất');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`mau-${t.code}.docx`)}`);
    res.send(buf);
  }));
  r.delete('/templates/:tid', ah(async (req, res) => {
    need(cfgAdmin(req.user), 'Chỉ người quản lý công tác tiếp công dân được xóa mẫu văn bản');
    const t = db.get('SELECT * FROM ct_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy mẫu');
    db.update('ct_templates', t.id, { deleted_at: now() });
    audit.log(req, 'citizen.template.delete', 'citizen_template', t.id, `Xóa mẫu văn bản: ${C.TEMPLATE_KIND[t.code] || t.code}`);
    res.json({ ok: true });
  }));
  const docOpts = (q) => ({
    doc_no: String(q.doc_no || '').slice(0, 100), doc_date: /^\d{4}-\d{2}-\d{2}$/.test(q.doc_date || '') ? q.doc_date : null,
    to_org: String(q.to_org || '').slice(0, 300), reason: String(q.reason || '').slice(0, 2000),
    signer_title: String(q.signer_title || '').slice(0, 100), signer_name: String(q.signer_name || '').slice(0, 100),
  });
  const docPetition = (req) => {
    const p = loadPetition(req);
    need(svc.canWorkPetition(req.user, p) || svc.canReceive(req.user), 'Bạn không có quyền lập văn bản cho đơn này');
    if (!C.TEMPLATE_KIND[req.params.kind]) throw notFound('Loại văn bản không hợp lệ');
    return p;
  };
  r.get('/petitions/:id/docdata/:kind', (req, res) => {
    const p = docPetition(req);
    const people = svc.petitionersOf(p.id);
    res.json({ vars: buildVars(ctx, svc, req.user, p, people, req.params.kind, docOpts(req.query)), has_docx: !!tplRow(req.params.kind) });
  });
  r.get('/petitions/:id/docx/:kind', ah(async (req, res) => {
    const p = docPetition(req);
    const t = tplRow(req.params.kind);
    if (!t) throw notFound('Chưa có mẫu .docx cho loại văn bản này, dùng mẫu in mặc định');
    const buf = readFileBuf(t.file_id);
    if (!buf) throw notFound('Tệp mẫu đã bị mất');
    const vars = buildVars(ctx, svc, req.user, p, svc.petitionersOf(p.id), req.params.kind, docOpts(req.query));
    let out;
    try { out = renderDocx(buf, vars); } catch (e) { throw badRequest(`Không điền được mẫu: ${e.message}`); }
    svc.hist('petition', p.id, req.user.id, 'document', `lập ${C.TEMPLATE_KIND[req.params.kind].split(' (')[0].toLowerCase()} từ mẫu Word`);
    audit.log(req, 'citizen.document', 'citizen_petition', p.id, `Đơn ${p.code}: lập văn bản ${req.params.kind}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${req.params.kind}-${p.code}.docx`)}`);
    res.send(out);
  }));

  // ================================================================== CẤU HÌNH
  r.get('/config', (req, res) => {
    need(cfgAdmin(req.user) || svc.canSeeAll(req.user) || svc.canHandle(req.user));
    res.json({ config: svc.cfg(), defaults: C.DEFAULT_CONFIG, can_edit: cfgAdmin(req.user) });
  });
  r.put('/config', ah(async (req, res) => {
    need(cfgAdmin(req.user), 'Chỉ người quản lý công tác tiếp công dân được sửa cấu hình');
    const b = req.body || {};
    const cur = svc.cfg();
    const out = { ...(settings.get('citizen.config', {}) || {}) };
    const int = (v, min, max, label) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${label} phải là số nguyên từ ${min} đến ${max}`); return n; };
    if (b.types) {
      out.types = { ...(out.types || {}) };
      for (const [k, def] of Object.entries(C.DEFAULT_CONFIG.types)) {
        const x = b.types[k];
        if (!x) continue;
        const c = { ...cur.types[k] };
        if (x.initial_days !== undefined) c.initial_days = int(x.initial_days, 1, 90, `${def.label}: thời hạn xử lý ban đầu`);
        if (x.initial_max_days !== undefined) c.initial_max_days = int(x.initial_max_days, 1, 120, `${def.label}: thời hạn xử lý ban đầu tối đa`);
        if (x.resolve_days !== undefined) c.resolve_days = int(x.resolve_days, 1, 365, `${def.label}: thời hạn giải quyết`);
        if (x.complex_days !== undefined) c.complex_days = int(x.complex_days, 0, 365, `${def.label}: thời hạn vụ việc phức tạp`);
        if (x.ext_days !== undefined) c.ext_days = int(x.ext_days, 0, 365, `${def.label}: số ngày mỗi lần gia hạn`);
        if (x.ext_max !== undefined) c.ext_max = int(x.ext_max, 0, 5, `${def.label}: số lần gia hạn`);
        for (const u of ['initial_unit', 'resolve_unit']) if (x[u] !== undefined) { if (!['work', 'cal'].includes(x[u])) throw badRequest('Đơn vị ngày không hợp lệ'); c[u] = x[u]; }
        if (x.basis !== undefined) c.basis = String(x.basis).slice(0, 1500);
        if (c.initial_max_days < c.initial_days) c.initial_max_days = c.initial_days;
        out.types[k] = c;
      }
    }
    if (b.remind_days !== undefined) out.remind_days = int(b.remind_days, 0, 30, 'Số ngày nhắc trước hạn');
    if (b.lookup_limit !== undefined) out.lookup_limit = int(b.lookup_limit, 1, 100, 'Số lượt tra cứu tối đa');
    if (b.lookup_window_min !== undefined) out.lookup_window_min = int(b.lookup_window_min, 1, 1440, 'Khung thời gian giới hạn tra cứu');
    for (const k of ['shift_holiday', 'public_lookup', 'create_task_default']) if (b[k] !== undefined) out[k] = !!b[k];
    if (b.report_period !== undefined) { if (!['calendar', 'cutoff15'].includes(b.report_period)) throw badRequest('Kỳ số liệu không hợp lệ'); out.report_period = b.report_period; }
    for (const k of ['place', 'signer_title', 'signer_name', 'doc_symbol']) if (b[k] !== undefined) out[k] = String(b[k] || '').trim().slice(0, 120);
    if (b.authorities !== undefined) {
      const list = (Array.isArray(b.authorities) ? b.authorities : []).map((a) => ({ value: String(a.value || '').trim().slice(0, 40), label: String(a.label || '').trim().slice(0, 300) })).filter((a) => a.value && a.label);
      if (!list.some((a) => a.value === 'ban')) throw badRequest('Danh sách thẩm quyền phải có mục "ban" (thuộc thẩm quyền của Ban)');
      if (new Set(list.map((a) => a.value)).size !== list.length) throw badRequest('Mã thẩm quyền bị trùng');
      out.authorities = list;
    }
    if (b.fields !== undefined) out.fields = (Array.isArray(b.fields) ? b.fields : []).map((x) => String(x || '').trim().slice(0, 200)).filter(Boolean).slice(0, 50);
    settings.set('citizen.config', out, req.user.id);
    audit.log(req, 'citizen.config', 'settings', null, `Cập nhật cấu hình Tiếp công dân – Đơn thư${b.public_lookup !== undefined ? ` (tra cứu công khai: ${b.public_lookup ? 'bật' : 'tắt'})` : ''}`);
    res.json({ ok: true, config: svc.cfg() });
  }));
  /** Chạy ngay tác vụ nhắc hạn, quá hạn (thường chạy hằng ngày lúc 07:30). */
  r.post('/jobs/deadlines', ah(async (req, res) => {
    need(cfgAdmin(req.user), 'Chỉ người quản lý công tác tiếp công dân được chạy tác vụ');
    res.json(ctx.citizenJobs.deadlines());
  }));

  // ================================================================== BÁO CÁO ĐỊNH KỲ
  const reportOf = (req) => {
    need(svc.canReport(req.user), 'Bạn không có quyền xem báo cáo tiếp công dân, xử lý đơn thư');
    const range = periodRange(req.query, svc.cfg().report_period);
    return buildReport(ctx, svc, range);
  };
  r.get('/reports', (req, res) => res.json(reportOf(req)));
  r.get('/reports/export', (req, res) => {
    const rp = reportOf(req);
    audit.log(req, 'citizen.report.export', 'citizen_report', null, `Xuất báo cáo tiếp công dân, xử lý đơn thư: ${rp.range.label}`);
    const buf = buildXlsx([
      { name: 'Tổng hợp', columns: [{ label: 'Chỉ tiêu', key: 'label', width: 60 }, { label: 'Số liệu', key: 'value', width: 12 }, { label: 'Đơn vị', key: 'note', width: 10 }],
        rows: [{ label: `BÁO CÁO CÔNG TÁC TIẾP CÔNG DÂN, XỬ LÝ ĐƠN THƯ — ${rp.range.label.toLocaleUpperCase('vi-VN')}` }, ...rp.rows.map((x) => (x.group ? { label: x.label } : x))] },
      { name: 'Theo loại đơn', columns: [
        { label: 'Loại đơn', key: 'label', width: 16 }, { label: 'Tổng số', key: 'total', type: 'number' }, { label: 'Kỳ trước chuyển sang', key: 'prior', type: 'number' },
        { label: 'Tiếp nhận trong kỳ', key: 'incoming', type: 'number' }, { label: 'Đã giải quyết', key: 'resolved', type: 'number' },
        { label: 'Kết thúc khác', key: 'closed_other', type: 'number' }, { label: 'Đang giải quyết', key: 'open', type: 'number' },
        { label: 'Đúng hạn', key: 'on_time', type: 'number' }, { label: 'Quá hạn', key: 'late', type: 'number' }], rows: rp.byType },
      { name: 'Danh sách đơn', columns: [
        { label: 'Số vào sổ', key: 'code', width: 14 }, { label: 'Ngày nhận', key: 'received_date', type: 'date' }, { label: 'Phân loại', key: 'category', width: 16 },
        { label: 'Nguồn', key: 'source', width: 26 }, { label: 'Trạng thái', key: 'status', width: 18 }, { label: 'Ngày thụ lý', key: 'accepted_date', type: 'date' },
        { label: 'Hạn', key: 'due', type: 'date' }, { label: 'Ngày kết thúc', key: 'closed', type: 'date' }, { label: 'Đúng hạn', key: 'on_time', width: 10 },
        { label: 'Kết quả', key: 'result', width: 18 }, { label: 'Người xử lý', key: 'handler', width: 22 }], rows: rp.list },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`bao-cao-tiep-cong-dan-${rp.range.from}-${rp.range.to}.xlsx`)}`);
    res.send(buf);
  });
}

module.exports = { buildRoutes };
