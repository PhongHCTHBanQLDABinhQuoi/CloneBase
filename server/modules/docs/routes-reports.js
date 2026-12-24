'use strict';
/**
 * Sổ đăng ký văn bản đến / đi, Sổ theo dõi giải quyết văn bản đến (mẫu Phụ lục IV NĐ 30/2020/NĐ-CP),
 * thống kê theo kỳ, cấu hình ký hiệu & dãy số.
 */
const C = require('./constants');
const { ah, validate, badRequest, forbidden, sendCsv, today } = require('../../core/http');
const { fmtD } = require('./routes-incoming');

const P = C.PERM;
const MASK = '(Văn bản mật)';

function buildReportRoutes(r, ctx, svc) {
  const { db, rbac, audit, settings } = ctx;
  const canBooks = (u) => rbac.can(u, P.viewAll) || rbac.can(u, P.inManage) || rbac.can(u, P.outIssue);
  const period = (q) => {
    const y = today().slice(0, 4);
    const from = String(q.from || `${y}-01-01`).slice(0, 10);
    const to = String(q.to || today()).slice(0, 10);
    if (from > to) throw badRequest('Khoảng thời gian không hợp lệ');
    return { from, to };
  };
  const typeLabel = (code) => (C.TYPE[code] || {}).name || '';
  const assigneeText = (docId) => {
    const rows = svc.assigneeRows(docId).filter((x) => x.role !== 'info');
    return rows.map((x) => `${x.dept_name && x.role === 'main' ? `${x.dept_name} (${x.user_name || ''})` : (x.user_name || x.dept_name || '')}${x.role === 'main' ? ' – chủ trì' : x.role === 'collab' ? ' – phối hợp' : ''}`).join('; ');
  };

  // ------------------------------------------------------------ Sổ đăng ký văn bản đến
  const incomingRows = (user, from, to) => db.all(`SELECT i.* FROM doc_incoming i WHERE i.deleted_at IS NULL AND i.received_date BETWEEN ? AND ?
                         ORDER BY i.year, i.number`, from, to).map((d) => {
      const can = svc.canViewIn(user, d);
      const secret = svc.isSecret(d);
      const info = svc.assigneeRows(d.id).filter((x) => x.role === 'info').map((x) => x.user_name || x.dept_name);
      return {
        id: d.id, received_date: d.received_date, number: d.number, year: d.year, issuer: d.issuer, symbol: d.symbol, doc_date: d.doc_date,
        type_summary: secret && !can ? MASK : `${typeLabel(d.type_code)}${d.summary ? ` – ${d.summary}` : ''}`,
        recipients: [assigneeText(d.id), info.length ? `Để biết: ${info.join(', ')}` : ''].filter(Boolean).join('; ') || (d.leader_id ? `Trình ${svc.nameOf(d.leader_id)}` : ''),
        transfer_date: d.directed_at ? d.directed_at.slice(0, 10) : (d.submitted_at ? d.submitted_at.slice(0, 10) : null),
        sign: '', note: [d.urgency !== 'normal' ? C.URGENCY[d.urgency] : '', secret ? C.SECRECY[d.secrecy] : '', d.status === 'archived' ? 'Lưu' : ''].filter(Boolean).join(', '),
        can_view: can,
      };
    });
  svc.registerRows = svc.registerRows || {};
  svc.registerRows.incoming = incomingRows;
  r.get('/registers/incoming', (req, res) => {
    if (!canBooks(req.user)) throw forbidden('Chỉ văn thư, lãnh đạo được xem sổ đăng ký văn bản');
    const { from, to } = period(req.query);
    const rows = incomingRows(req.user, from, to);
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `so-dang-ky-van-ban-den-${from}-${to}.csv`, [
        { label: '(1) Ngày đến', value: (x) => fmtD(x.received_date) }, { label: '(2) Số đến', key: 'number' }, { label: '(3) Tác giả', key: 'issuer' },
        { label: '(4) Số, ký hiệu văn bản', key: 'symbol' }, { label: '(5) Ngày tháng văn bản', value: (x) => fmtD(x.doc_date) },
        { label: '(6) Tên loại và trích yếu nội dung văn bản', key: 'type_summary' }, { label: '(7) Đơn vị hoặc người nhận', key: 'recipients' },
        { label: '(8) Ngày chuyển', value: (x) => fmtD(x.transfer_date) }, { label: '(9) Ký nhận', key: 'sign' }, { label: '(10) Ghi chú', key: 'note' },
      ], rows);
    }
    res.json({ from, to, rows });
  });

  // ------------------------------------------------------------ Sổ đăng ký văn bản đi
  const outgoingRows = (user, from, to) => {
    const org = svc.cfg().orgCode;
    const rows = db.all(`SELECT o.*, sg.full_name AS signer_name, dp.code AS dept_code FROM doc_outgoing o
                         LEFT JOIN users sg ON sg.id = o.signer_id LEFT JOIN departments dp ON dp.id = o.dept_id
                         WHERE o.deleted_at IS NULL AND o.number IS NOT NULL AND o.issued_date BETWEEN ? AND ?
                         ORDER BY o.year, CASE o.series WHEN 'CHUNG' THEN 0 WHEN 'MAT' THEN 2 ELSE 1 END, o.series, o.number`, from, to).map((d) => {
      const can = svc.canViewOut(user, d);
      const secret = svc.isSecret(d);
      return {
        id: d.id, symbol: d.symbol, issued_date: d.issued_date, number: d.number, series: d.series,
        type_summary: secret && !can ? MASK : `${typeLabel(d.type_code)} – ${d.summary}`,
        signer: `${d.sign_mode === 'tl' ? 'TL. GĐ – ' : d.sign_mode === 'kt' ? 'KT. GĐ – ' : ''}${d.signer_name || ''}`,
        recipients: secret && !can ? '' : (d.recipients || ''), archive: `VT, ${d.dept_code || org}`,
        copies: d.copies || '', transfer_date: d.issued_at ? d.issued_at.slice(0, 10) : null, sign: '',
        note: [d.status !== 'issued' ? 'Đã cấp số, chưa phát hành' : '', d.urgency !== 'normal' ? C.URGENCY[d.urgency] : '', secret ? C.SECRECY[d.secrecy] : ''].filter(Boolean).join(', '),
        can_view: can,
      };
    });
    // Số đã giữ trước nhưng chưa dùng cho văn bản đi nào trong hệ thống (để sổ không bị “thủng” số)
    const hasRes = db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'doc_number_reservations'`);
    if (hasRes) {
      const resRows = db.all(`SELECT r.*, dp.code AS dept_code FROM doc_number_reservations r LEFT JOIN departments dp ON dp.id = r.dept_id
                              WHERE r.deleted_at IS NULL AND r.kind = 'out' AND r.status IN ('approved','used') AND r.number IS NOT NULL
                                AND NOT (r.used_kind = 'out' AND r.used_id IS NOT NULL) AND COALESCE(r.expected_date, substr(r.decided_at, 1, 10)) BETWEEN ? AND ?`, from, to);
      for (const x of resRows) {
        const secret = x.secrecy && x.secrecy !== 'normal';
        rows.push({
          id: null, res_id: x.id, symbol: x.symbol, issued_date: x.expected_date || (x.decided_at || '').slice(0, 10), number: x.number, series: x.series,
          // Phiếu giữ số của văn bản mật: cùng quy tắc xem với trang Cấp số (quyền `*` không thỏa)
          type_summary: secret && !svc.canSeeRes(user, x) ? MASK : `${typeLabel(x.type_code)} – ${x.summary}`, signer: '', recipients: '',
          archive: `VT, ${x.dept_code || org}`, copies: '', transfer_date: null, sign: '',
          note: x.status === 'used' ? `Số giữ trước, đã dùng${x.source_module ? ` (${x.source_module})` : ''}` : 'Số giữ trước, chưa có văn bản', can_view: false,
        });
      }
      const so = { CHUNG: 0, MAT: 2 };
      rows.sort((a, b) => (Number((a.issued_date || '').slice(0, 4)) - Number((b.issued_date || '').slice(0, 4)))
        || ((so[a.series] ?? 1) - (so[b.series] ?? 1)) || String(a.series || '').localeCompare(String(b.series || '')) || (a.number - b.number));
    }
    return rows;
  };
  svc.registerRows.outgoing = outgoingRows;
  r.get('/registers/outgoing', (req, res) => {
    if (!canBooks(req.user)) throw forbidden('Chỉ văn thư, lãnh đạo được xem sổ đăng ký văn bản');
    const { from, to } = period(req.query);
    const rows = outgoingRows(req.user, from, to);
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `so-dang-ky-van-ban-di-${from}-${to}.csv`, [
        { label: '(1) Số, ký hiệu văn bản', key: 'symbol' }, { label: '(2) Ngày tháng văn bản', value: (x) => fmtD(x.issued_date) },
        { label: '(3) Tên loại và trích yếu nội dung văn bản', key: 'type_summary' }, { label: '(4) Người ký', key: 'signer' },
        { label: '(5) Nơi nhận văn bản', key: 'recipients' }, { label: '(6) Đơn vị, người nhận bản lưu', key: 'archive' },
        { label: '(7) Số lượng bản', key: 'copies' }, { label: '(8) Ngày chuyển', value: (x) => fmtD(x.transfer_date) },
        { label: '(9) Ký nhận', key: 'sign' }, { label: '(10) Ghi chú', key: 'note' },
      ], rows);
    }
    res.json({ from, to, rows });
  });

  // ------------------------------------------------------------ Sổ theo dõi giải quyết văn bản đến
  r.get('/registers/tracking', (req, res) => {
    if (!canBooks(req.user)) throw forbidden('Chỉ văn thư, lãnh đạo được xem sổ theo dõi giải quyết văn bản đến');
    const { from, to } = period(req.query);
    const td = today();
    const rows = db.all(`SELECT i.*, o.symbol AS reply_symbol FROM doc_incoming i LEFT JOIN doc_outgoing o ON o.id = i.reply_outgoing_id
                         WHERE i.deleted_at IS NULL AND i.received_date BETWEEN ? AND ? AND i.status IN ('processing','done')
                         ORDER BY i.year, i.number`, from, to).map((d) => {
      const tasks = svc.linkedTasks(d.id);
      const main = tasks.find((t) => !t.parent_id);
      let progress;
      if (d.status === 'done') progress = `Đã giải quyết ngày ${fmtD((d.completed_at || '').slice(0, 10))}${d.due_date && (d.completed_at || '').slice(0, 10) > d.due_date ? ' (trễ hạn)' : ''}`;
      else progress = `${main ? `Đang giải quyết – ${main.progress}%` : 'Đang giải quyết'}${d.due_date && d.due_date < td ? ' – QUÁ HẠN' : ''}`;
      return {
        id: d.id, number: d.number, year: d.year,
        doc_info: `${typeLabel(d.type_code)} số ${d.symbol || '—'}${d.doc_date ? ` ngày ${fmtD(d.doc_date)}` : ''} của ${d.issuer}`,
        recipients: assigneeText(d.id), due_date: d.due_date, progress, reply_symbol: d.reply_symbol || '',
        note: svc.isSecret(d) ? C.SECRECY[d.secrecy] : '', overdue: d.status !== 'done' && !!d.due_date && d.due_date < td,
      };
    });
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `so-theo-doi-giai-quyet-van-ban-den-${from}-${to}.csv`, [
        { label: '(1) Số đến', key: 'number' }, { label: '(2) Tên loại, số, ký hiệu, ngày, tháng và tên cơ quan ban hành văn bản', key: 'doc_info' },
        { label: '(3) Đơn vị hoặc người nhận', key: 'recipients' }, { label: '(4) Thời hạn giải quyết', value: (x) => fmtD(x.due_date) },
        { label: '(5) Tiến độ giải quyết', key: 'progress' }, { label: '(6) Số, ký hiệu văn bản trả lời', key: 'reply_symbol' }, { label: '(7) Ghi chú', key: 'note' },
      ], rows);
    }
    res.json({ from, to, rows });
  });

  // ------------------------------------------------------------ Thống kê
  r.get('/stats', (req, res) => {
    if (!canBooks(req.user)) throw forbidden('Chỉ văn thư, lãnh đạo được xem thống kê văn bản');
    const { from, to } = period(req.query);
    const td = today();
    const inc = db.all(`SELECT i.*, d.name AS main_dept_name, ud.name AS main_user_dept FROM doc_incoming i
                        LEFT JOIN departments d ON d.id = i.main_dept_id LEFT JOIN users u ON u.id = i.main_user_id LEFT JOIN departments ud ON ud.id = u.department_id
                        WHERE i.deleted_at IS NULL AND i.received_date BETWEEN ? AND ?`, from, to);
    const out = db.all(`SELECT o.*, d.name AS dept_name FROM doc_outgoing o LEFT JOIN departments d ON d.id = o.dept_id
                        WHERE o.deleted_at IS NULL AND o.status = 'issued' AND o.issued_date BETWEEN ? AND ?`, from, to);
    const group = (rows, keyFn) => {
      const m = new Map();
      for (const x of rows) { const k = keyFn(x) || '(Chưa xác định)'; m.set(k, (m.get(k) || 0) + 1); }
      return [...m.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
    };
    const open = (x) => ['registered', 'pending_direction', 'processing'].includes(x.status);
    const overdue = inc.filter((x) => open(x) && x.due_date && x.due_date < td);
    const doneRows = inc.filter((x) => x.status === 'done');
    const doneLate = doneRows.filter((x) => x.due_date && (x.completed_at || '').slice(0, 10) > x.due_date);
    // Văn bản quá hạn toàn bộ (không giới hạn kỳ) để đôn đốc
    const overdueAll = db.all(`SELECT i.id, i.number, i.year, i.symbol, i.issuer, i.summary, i.secrecy, i.due_date, i.status, mu.full_name AS main_user_name, md.name AS main_dept_name
                               FROM doc_incoming i LEFT JOIN users mu ON mu.id = i.main_user_id LEFT JOIN departments md ON md.id = i.main_dept_id
                               WHERE i.deleted_at IS NULL AND i.status IN ('registered','pending_direction','processing') AND i.due_date < ?
                               ORDER BY i.due_date LIMIT 300`, td)
      .map((x) => ({ ...x, summary: svc.isSecret(x) && !svc.canViewIn(req.user, x) ? MASK : x.summary, days: Math.round((new Date(td) - new Date(x.due_date)) / 86400000) }));
    res.json({
      from, to,
      incoming: {
        total: inc.length, open: inc.filter(open).length, done: doneRows.length, done_late: doneLate.length, archived: inc.filter((x) => x.status === 'archived').length,
        overdue: overdue.length,
        by_type: group(inc, (x) => typeLabel(x.type_code)),
        by_status: group(inc, (x) => C.IN_STATUS[x.status]),
        by_dept: group(inc.filter((x) => x.main_user_id), (x) => x.main_dept_name || x.main_user_dept),
        by_urgency: group(inc, (x) => C.URGENCY[x.urgency]),
        by_issuer: group(inc, (x) => x.issuer).slice(0, 10),
      },
      outgoing: {
        total: out.length,
        by_type: group(out, (x) => typeLabel(x.type_code)),
        by_dept: group(out, (x) => x.dept_name),
        by_sign: group(out, (x) => C.SIGN_MODE[x.sign_mode]),
        pending: db.value(`SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status IN ('reviewing','signing','signed')`),
      },
      overdue_list: overdueAll,
    });
  });

  // ------------------------------------------------------------ Cấu hình
  r.get('/settings', (req, res) => {
    res.json({ ...svc.cfg(), can_edit: rbac.can(req.user, 'admin.settings.manage') });
  });
  r.put('/settings', ah(async (req, res) => {
    if (!rbac.can(req.user, 'admin.settings.manage')) throw forbidden('Chỉ quản trị hệ thống được đổi cấu hình văn bản');
    const v = validate(req.body, {
      orgCode: { type: 'string', max: 20, pattern: /^[A-ZĐ0-9]{2,20}$/i, label: 'Ký hiệu cơ quan' },
      tlDeptCode: { type: 'string', max: 20, label: 'Mã phòng ký thừa lệnh' },
      separateSeries: { type: 'array' }, secretSeries: { type: 'bool' }, dueDays: { type: 'int', min: 1, max: 60, label: 'Số ngày làm việc xử lý' },
    }, { partial: true });
    if (v.separateSeries) v.separateSeries = v.separateSeries.map(String).filter((c) => C.OUT_TYPE_CODES.includes(c));
    const map = { orgCode: 'docs.org_code', tlDeptCode: 'docs.tl_dept_code', separateSeries: 'docs.separate_series', secretSeries: 'docs.secret_series', dueDays: 'docs.due_days' };
    for (const [k, key] of Object.entries(map)) {
      if (v[k] === undefined) continue;
      let val = v[k];
      if (k === 'orgCode') val = String(val).toUpperCase();
      if (k === 'secretSeries') val = !!val;
      settings.set(key, val, req.user.id);
    }
    audit.log(req, 'docs.settings', 'settings', null, 'Cập nhật cấu hình văn bản', v);
    res.json(svc.cfg());
  }));
}

module.exports = { buildReportRoutes };
