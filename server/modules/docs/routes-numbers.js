'use strict';
/**
 * API GIỮ SỐ – DUYỆT CẤP SỐ:
 *  người soạn yêu cầu giữ số (sổ văn bản đi theo dãy số, hoặc sổ văn bản nội bộ) → văn thư duyệt cấp số
 *  (gợi ý số kế tiếp, kiểm trùng số & ký hiệu, giao dịch BEGIN IMMEDIATE + chỉ mục duy nhất) → tạo văn bản từ số đã cấp.
 *  Module khác dùng ctx.docsService.reserveNumber(user, {...}).
 */
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, sendCsv } = require('../../core/http');
const { fmtD } = require('./routes-incoming');

function buildNumberRoutes(r, ctx, svc) {
  const { db, rbac, audit, notify } = ctx;
  const P = C.PERM;
  const canOut = (u) => rbac.can(u, P.outIssue);
  const canInt = (u) => rbac.can(u, P.intIssue);

  const LIST = `SELECT r.*, u.full_name AS requested_by_name, dp.name AS dept_name, b.name AS book_name, dc.full_name AS decided_by_name
    FROM doc_number_reservations r LEFT JOIN users u ON u.id = r.requested_by LEFT JOIN departments dp ON dp.id = r.dept_id
    LEFT JOIN doc_internal_books b ON b.id = r.book_id LEFT JOIN users dc ON dc.id = r.decided_by WHERE r.deleted_at IS NULL`;
  const visible = (user) => {
    const conds = ['r.requested_by = ?']; const params = [user.id];
    if (canOut(user)) conds.push(`r.kind = 'out'`);
    if (canInt(user)) conds.push(`r.kind = 'internal'`);
    return { sql: `(${conds.join(' OR ')})`, params };
  };
  // Phiếu giữ số của văn bản MẬT áp quy tắc văn bản mật (svc.resIssuer / svc.canSeeRes): chỉ người yêu cầu và văn thư có
  // ĐÚNG quyền cấp số — quyền `*` không thỏa. Ở danh sách, người không thuộc diện đó vẫn thấy dòng (để đối chiếu số đã
  // giữ) nhưng trích yếu, ghi chú bị che.
  const decorate = (x, user) => {
    const issuer = svc.resIssuer(user, x);
    const see = x.requested_by === user.id || issuer;
    const hide = svc.isSecret(x) && !see;
    return {
      ...x, type_name: (C.TYPE[x.type_code] || {}).name || '', status_label: C.RES_STATUS[x.status],
      series_label: x.kind === 'out' ? (x.series === 'MAT' ? 'Dãy số văn bản mật' : x.series && x.series !== 'CHUNG' ? `Dãy số riêng ${(C.TYPE[x.series] || {}).name || x.series}` : 'Dãy số chung văn bản đi') : (x.book_name || ''),
      can_decide: x.status === 'pending' && issuer,
      can_cancel: ['pending', 'approved'].includes(x.status) && see,
      can_use: x.status === 'approved' && !x.used_id && see,
      summary: hide ? '(Văn bản mật)' : x.summary,
      note: hide ? null : x.note,
    };
  };
  const loadRes = (req) => {
    const x = db.get(`${LIST} AND r.id = ?`, toInt(req.params.id));
    if (!x) throw notFound('Không tìm thấy yêu cầu giữ số');
    if (!svc.canSeeRes(req.user, x)) throw forbidden('Bạn không có quyền xem yêu cầu giữ số này');
    return x;
  };

  r.get('/numbers', (req, res) => {
    const q = req.query;
    const v = visible(req.user);
    const where = [v.sql]; const params = [...v.params];
    if (q.scope === 'mine') { where.push('r.requested_by = ?'); params.push(req.user.id); }
    if (q.scope === 'pending') where.push(`r.status = 'pending'`);
    if (q.status && C.RES_STATUS[q.status]) { where.push('r.status = ?'); params.push(q.status); }
    if (q.kind === 'out' || q.kind === 'internal') { where.push('r.kind = ?'); params.push(q.kind); }
    if (q.year) { where.push('COALESCE(r.year, CAST(substr(r.created_at, 1, 4) AS INTEGER)) = ?'); params.push(toInt(q.year)); }
    if (q.q) {
      // Tìm theo trích yếu KHÔNG được dò ra phiếu của văn bản mật mà người tìm không xem được trích yếu.
      const see = [`COALESCE(r.secrecy, 'normal') IN ('', 'normal')`, 'r.requested_by = ?'];
      if (svc.hasExactPerm(req.user, P.outIssue)) see.push(`r.kind = 'out'`);
      if (svc.hasExactPerm(req.user, P.intIssue)) see.push(`r.kind = 'internal'`);
      where.push(`((r.summary LIKE ? AND (${see.join(' OR ')})) OR r.symbol LIKE ?)`); params.push(`%${q.q}%`, req.user.id, `%${q.q}%`);
    }
    const rows = db.all(`${LIST} AND ${where.join(' AND ')} ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.id DESC LIMIT 1000`, ...params)
      .map((x) => decorate(x, req.user));
    if (['csv', 'xlsx'].includes(q.format)) {
      return sendCsv(res, 'giu-so-van-ban.csv', [
        { label: 'Sổ', value: (x) => (x.kind === 'out' ? 'Văn bản đi' : `Nội bộ – ${x.book_name || ''}`) }, { label: 'Loại', key: 'type_name' },
        { label: 'Trích yếu', key: 'summary' }, { label: 'Đơn vị', key: 'dept_name' }, { label: 'Người yêu cầu', key: 'requested_by_name' },
        { label: 'Ngày yêu cầu', value: (x) => fmtD((x.requested_at || '').slice(0, 10)) }, { label: 'Số, ký hiệu', key: 'symbol' },
        { label: 'Trạng thái', key: 'status_label' }, { label: 'Người duyệt', key: 'decided_by_name' },
      ], rows);
    }
    res.json(rows);
  });
  r.get('/numbers/counts', (req, res) => {
    const v = visible(req.user);
    const pending = db.value(`SELECT COUNT(*) FROM doc_number_reservations r WHERE r.deleted_at IS NULL AND r.status = 'pending' AND ${v.sql}
                              AND ((r.kind = 'out' AND ?) OR (r.kind = 'internal' AND ?))`, ...v.params, canOut(req.user) ? 1 : 0, canInt(req.user) ? 1 : 0) || 0;
    const mine = db.value(`SELECT COUNT(*) FROM doc_number_reservations WHERE deleted_at IS NULL AND requested_by = ? AND status IN ('pending','approved')`, req.user.id) || 0;
    res.json({ pending, mine });
  });
  /** Gợi ý số kế tiếp & kiểm trùng (không ghi CSDL). */
  r.get('/numbers/suggest', (req, res) => {
    const r0 = svc.normResInput({ ...req.query, summary: req.query.summary || '(xem trước)' });
    const year = toInt(req.query.year) || Number(today().slice(0, 4));
    const s = svc.suggestNumber(r0, year);
    let check = null;
    if (req.query.number) {
      const n = toInt(req.query.number);
      if (!n || n < 1) throw badRequest('Số không hợp lệ');
      const why = svc.numberTaken(r0, year, s.series, n, toInt(req.query.except) || 0);
      check = { number: n, symbol: why ? null : (r0.kind === 'out' ? svc.makeSymbol({ type_code: r0.type_code, dept_id: r0.dept_id, secrecy: r0.secrecy }, n) : svc.makeIntSymbol(svc.getBook(r0.book_id), r0, n)), ok: !why, reason: why };
    }
    res.json({ year, ...s, check });
  });

  r.post('/numbers', ah(async (req, res) => {
    const out = svc.reserveNumber(req.user, { ...(req.body || {}), immediate: !!(req.body && req.body.immediate) });
    audit.log(req, 'doc.number.request', 'doc_number', out.id, `${out.status === 'approved' ? 'Cấp số ngay' : 'Yêu cầu giữ số'}: ${svc.resLabel(out)}${out.symbol ? ` — ${out.symbol}` : ''}`.slice(0, 500));
    res.json(out);
  }));
  r.get('/numbers/:id', (req, res) => {
    const x = decorate(loadRes(req), req.user);
    if (x.status === 'pending' && x.can_decide) {
      try { x.suggest = svc.suggestNumber(x, Number((x.expected_date || today()).slice(0, 4))); } catch (e) { x.suggest_error = e.message; }
    }
    if (x.used_kind && x.used_id) x.used = svc.docRef(req.user, x.used_kind, x.used_id);
    res.json(x);
  });
  r.post('/numbers/:id/approve', ah(async (req, res) => {
    const x = loadRes(req);
    if (!svc.resIssuer(req.user, x)) throw forbidden('Chỉ văn thư được duyệt cấp số');
    if (x.status !== 'pending') throw badRequest('Yêu cầu không ở trạng thái chờ duyệt');
    const b = validate(req.body, { number: { type: 'int', min: 1, max: 999999, label: 'Số' }, year: { type: 'int', min: 2000, max: 2100, label: 'Năm' }, note: { type: 'string', max: 1000 } });
    const fresh = db.tx(() => {
      const cur = svc.getRes(x.id);
      if (cur.status !== 'pending') throw badRequest('Yêu cầu đã được xử lý');
      const out = svc.allocateReservation(cur, req.user, { number: b.number || null, year: b.year || null });
      if (b.note) db.update('doc_number_reservations', x.id, { decision_note: b.note });
      return out;
    });
    notify.send([x.requested_by], {
      type: 'doc.number_approved', title: `Đã cấp số ${fresh.symbol} cho ${svc.resLabel(fresh)}`.slice(0, 300),
      body: 'Tạo văn bản từ số đã cấp tại mục Cấp số.', link: `/docs/numbers?id=${x.id}`, actorId: req.user.id,
    });
    if (ctx.events) ctx.events.emit('docs.number.approved', { id: x.id, type: 'doc_number', kind: x.kind, symbol: fresh.symbol, actor_id: req.user.id, source_type: x.source_type, source_id: x.source_id });
    audit.log(req, 'doc.number.approve', 'doc_number', x.id, `Duyệt cấp số ${fresh.symbol}${b.number ? ' (văn thư chọn số)' : ''}`);
    res.json(svc.pubRes(fresh));
  }));
  r.post('/numbers/:id/reject', ah(async (req, res) => {
    const x = loadRes(req);
    if (!svc.resIssuer(req.user, x)) throw forbidden('Chỉ văn thư được từ chối');
    if (x.status !== 'pending') throw badRequest('Yêu cầu không ở trạng thái chờ duyệt');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 1000, label: 'Lý do' } });
    db.update('doc_number_reservations', x.id, { status: 'rejected', decided_by: req.user.id, decided_at: now(), decision_note: reason, updated_at: now() });
    notify.send([x.requested_by], { type: 'doc.number_rejected', title: `Yêu cầu giữ số bị từ chối: ${svc.resLabel(x)}`.slice(0, 300), body: reason, link: `/docs/numbers?id=${x.id}`, actorId: req.user.id });
    audit.log(req, 'doc.number.reject', 'doc_number', x.id, `Từ chối yêu cầu giữ số: ${reason}`.slice(0, 500));
    res.json({ ok: true });
  }));
  r.post('/numbers/:id/cancel', ah(async (req, res) => {
    const x = loadRes(req);
    const { reason } = validate(req.body, { reason: { type: 'string', max: 1000 } });
    if (x.status === 'approved' && !svc.resIssuer(req.user, x)) throw forbidden('Số đã cấp chỉ văn thư được hủy (để ghi chú số bỏ trống trong sổ)');
    svc.cancelReservation(req.user, x.id, reason);
    audit.log(req, 'doc.number.cancel', 'doc_number', x.id, `Hủy yêu cầu giữ số${x.symbol ? ` ${x.symbol}` : ''}${reason ? `: ${reason}` : ''}`.slice(0, 500));
    res.json({ ok: true });
  }));
}

/** Kiểm tra yêu cầu giữ số dùng để tạo văn bản (gọi khi tạo văn bản đi / nội bộ có reservation_id). */
function checkReservationForDoc(svc, user, resId, kind, data) {
  const x = svc.getRes(resId);
  if (!x) throw badRequest('Số đã giữ không tồn tại');
  if (x.kind !== kind) throw badRequest('Số đã giữ không thuộc sổ này');
  if (x.status !== 'approved' || x.used_id) throw badRequest('Số đã giữ chưa được duyệt cấp hoặc đã dùng cho văn bản khác');
  if (!svc.canSeeRes(user, x)) throw forbidden('Bạn không được dùng số đã giữ của người khác');
  if (data.type_code !== x.type_code) throw badRequest(`Số đã giữ dành cho loại “${(C.TYPE[x.type_code] || {}).name}” — chọn đúng loại văn bản`);
  if (Number(data.dept_id) !== x.dept_id) throw badRequest('Số đã giữ dành cho đơn vị soạn thảo khác (ký hiệu có mã đơn vị)');
  if (kind === 'out' && svc.seriesFor({ type_code: data.type_code, secrecy: data.secrecy || 'normal' }) !== x.series) throw badRequest('Độ mật của văn bản không khớp dãy số đã giữ');
  if (kind === 'internal' && Number(data.book_id) !== x.book_id) throw badRequest('Số đã giữ thuộc sổ văn bản nội bộ khác');
  return x;
}

module.exports = { buildNumberRoutes, checkReservationForDoc };
