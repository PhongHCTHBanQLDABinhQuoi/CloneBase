'use strict';
/**
 * Báo cáo định kỳ công tác tiếp công dân, xử lý đơn thư (tháng, quý, 6 tháng, năm, tùy chọn).
 * Chỉ số liệu tổng hợp — không chứa họ tên, địa chỉ, số căn cước của công dân.
 */
const C = require('./constants');

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate();

/**
 * Khoảng thời gian kỳ báo cáo.
 * period: month (n = 1..12) | quarter (1..4) | half (1..2) | year | custom (from, to).
 * mode 'cutoff15': từ ngày 15 của tháng liền trước tháng đầu kỳ đến ngày 14 của tháng cuối kỳ (kỳ số liệu theo hướng dẫn ngành thanh tra).
 */
function periodRange({ period = 'month', year, n, from, to }, mode = 'calendar') {
  const y = Number(year) || new Date().getFullYear();
  let m1; let m2; let label;
  switch (period) {
    case 'quarter': { const q = Math.min(4, Math.max(1, Number(n) || 1)); m1 = (q - 1) * 3 + 1; m2 = m1 + 2; label = `Quý ${['I', 'II', 'III', 'IV'][q - 1]} năm ${y}`; break; }
    case 'half': { const h = Math.min(2, Math.max(1, Number(n) || 1)); m1 = h === 1 ? 1 : 7; m2 = h === 1 ? 6 : 12; label = `${h === 1 ? '6 tháng đầu' : '6 tháng cuối'} năm ${y}`; break; }
    case 'year': m1 = 1; m2 = 12; label = `Năm ${y}`; break;
    case 'custom': {
      const f = /^\d{4}-\d{2}-\d{2}$/.test(String(from || '')) ? from : `${y}-01-01`;
      const t = /^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) ? to : `${y}-12-31`;
      return { from: f <= t ? f : t, to: f <= t ? t : f, label: `Từ ngày ${f.split('-').reverse().join('/')} đến ngày ${t.split('-').reverse().join('/')}` };
    }
    default: { const m = Math.min(12, Math.max(1, Number(n) || new Date().getMonth() + 1)); m1 = m; m2 = m; label = `Tháng ${pad(m)} năm ${y}`; }
  }
  if (mode === 'cutoff15') {
    const py = m1 === 1 ? y - 1 : y; const pm = m1 === 1 ? 12 : m1 - 1;
    return { from: `${py}-${pad(pm)}-15`, to: `${y}-${pad(m2)}-14`, label: `${label} (số liệu từ 15/${pad(pm)}/${py} đến 14/${pad(m2)}/${y})` };
  }
  return { from: `${y}-${pad(m1)}-01`, to: `${y}-${pad(m2)}-${pad(lastDay(y, m2))}`, label };
}

function buildReport(ctx, svc, range) {
  const { db } = ctx;
  const { from, to } = range;
  const toEnd = `${to} 23:59:59`;
  const cats = Object.keys(C.CATEGORY);

  // ---------------- Tiếp công dân
  const recs = db.all(`SELECT kind, category, result, is_group, group_size, host_id FROM ct_receptions
                       WHERE deleted_at IS NULL AND received_at >= ? AND received_at <= ?`, from, toEnd);
  const people = recs.reduce((t, r) => t + (r.is_group ? Math.max(1, Number(r.group_size) || 1) : 1), 0);
  const cnt = (arr, f) => arr.filter(f).length;

  // ---------------- Đơn thư
  const all = db.all(`SELECT * FROM ct_petitions WHERE deleted_at IS NULL AND received_date <= ?`, to);
  const prior = all.filter((p) => p.received_date < from && (!p.closed_at || p.closed_at.slice(0, 10) >= from));
  const incoming = all.filter((p) => p.received_date >= from);
  const inScope = [...prior, ...incoming];
  const closedIn = all.filter((p) => p.closed_at && p.closed_at.slice(0, 10) >= from && p.closed_at.slice(0, 10) <= to);
  const openAtEnd = inScope.filter((p) => !p.closed_at || p.closed_at.slice(0, 10) > to);
  const acceptedIn = all.filter((p) => p.accepted_date && p.accepted_date >= from && p.accepted_date <= to);
  const resolvedIn = closedIn.filter((p) => p.status === 'resolved');
  const onTime = (p) => !p.closed_due || p.closed_at.slice(0, 10) <= p.closed_due;
  const dueOf = (p) => (p.accepted_date ? p.resolve_due : p.initial_due);
  const overdueAtEnd = openAtEnd.filter((p) => p.status !== 'suspended' && dueOf(p) && dueOf(p) < to);
  const followups = db.all(`SELECT f.kind FROM ct_followups f JOIN ct_petitions p ON p.id = f.petition_id AND p.deleted_at IS NULL
                            WHERE f.date >= ? AND f.date <= ?`, from, to);

  const rows = [];
  const g = (group) => rows.push({ group: true, label: group });
  const r = (label, value, note = '') => rows.push({ label, value, note });
  g('I. Công tác tiếp công dân');
  r('Tổng số lượt tiếp công dân', recs.length, 'lượt');
  r('Số người được tiếp', people, 'người');
  r('Tiếp thường xuyên (Tổ Tiếp dân)', cnt(recs, (x) => x.kind === 'regular'), 'lượt');
  r('Tiếp định kỳ của lãnh đạo Ban', cnt(recs, (x) => x.kind === 'periodic'), 'lượt');
  r('Tiếp đột xuất', cnt(recs, (x) => x.kind === 'adhoc'), 'lượt');
  r('Số đoàn đông người', cnt(recs, (x) => x.is_group), 'đoàn');
  for (const [k, l] of Object.entries(C.RECEPTION_CATEGORY)) r(`Nội dung: ${l.toLowerCase()}`, cnt(recs, (x) => x.category === k), 'lượt');
  for (const [k, l] of Object.entries(C.RECEPTION_RESULT)) r(`Kết quả: ${l.toLowerCase()}`, cnt(recs, (x) => x.result === k), 'lượt');

  g('II. Tiếp nhận, phân loại, xử lý đơn');
  r('Tổng số đơn phải xử lý trong kỳ', inScope.length, 'đơn');
  r('Đơn kỳ trước chuyển sang', prior.length, 'đơn');
  r('Đơn tiếp nhận trong kỳ', incoming.length, 'đơn');
  for (const [k, l] of Object.entries(C.SOURCE)) { const n = cnt(incoming, (x) => x.source === k); if (n) r(`Nguồn: ${l.toLowerCase()}`, n, 'đơn'); }
  for (const k of cats) r(`Đơn ${C.CATEGORY[k].toLowerCase()}`, cnt(inScope, (x) => x.category === k), 'đơn');
  r('Trong đó khiếu nại lần hai', cnt(inScope, (x) => x.category === 'khieu_nai' && Number(x.complaint_round) === 2), 'đơn');
  r('Đơn có nhiều nội dung', cnt(inScope, (x) => x.is_multi), 'đơn');
  r('Đơn trùng, gửi nhiều lần', cnt(incoming, (x) => x.duplicate_of || Number(x.times_sent) > 1), 'đơn');
  r('Đơn đủ điều kiện xử lý', cnt(incoming, (x) => x.eligible === 1), 'đơn');
  r('Đơn không đủ điều kiện xử lý', cnt(incoming, (x) => x.eligible === 0), 'đơn');
  r('Đơn thuộc thẩm quyền của Ban', cnt(inScope, (x) => x.authority === 'ban'), 'đơn');
  r('Đơn không thuộc thẩm quyền của Ban', cnt(inScope, (x) => x.authority && x.authority !== 'ban'), 'đơn');
  r('Đã thụ lý trong kỳ', acceptedIn.length, 'đơn');
  for (const s of ['guided', 'forwarded', 'not_accepted', 'returned', 'filed', 'withdrawn', 'terminated']) r(`${C.STATUS[s]}`, cnt(closedIn, (x) => x.status === s), 'đơn');

  g('III. Kết quả giải quyết');
  r('Đã giải quyết xong trong kỳ', resolvedIn.length, 'đơn');
  for (const k of ['correct', 'partly', 'incorrect']) r(`Khiếu nại, tố cáo ${C.RESULT[k].toLowerCase()}`, cnt(resolvedIn, (x) => (x.category === 'khieu_nai' || x.category === 'to_cao') && x.result_kind === k), 'đơn');
  for (const k of ['accepted', 'explained']) r(`Kiến nghị, phản ánh: ${C.RESULT[k].toLowerCase()}`, cnt(resolvedIn, (x) => (x.category === 'kien_nghi' || x.category === 'phan_anh') && x.result_kind === k), 'đơn');
  r('Đang giải quyết cuối kỳ', openAtEnd.length, 'đơn');
  r('Trong đó tạm đình chỉ', cnt(openAtEnd, (x) => x.status === 'suspended'), 'đơn');
  r('Kết thúc xử lý đúng hạn trong kỳ', cnt(closedIn, onTime), 'đơn');
  r('Kết thúc xử lý quá hạn trong kỳ', cnt(closedIn, (x) => !onTime(x)), 'đơn');
  r('Đang quá hạn tại thời điểm cuối kỳ', overdueAtEnd.length, 'đơn');
  r('Tỷ lệ đúng hạn', closedIn.length ? `${Math.round((cnt(closedIn, onTime) / closedIn.length) * 1000) / 10}%` : '', '');
  for (const [k, l] of Object.entries(C.FOLLOWUP_KIND)) if (k !== 'other') r(l, cnt(followups, (x) => x.kind === k), 'vụ việc');

  // Bảng theo loại đơn
  const byType = cats.map((k) => {
    const s = inScope.filter((x) => x.category === k);
    const c = closedIn.filter((x) => x.category === k);
    return {
      category: k, label: C.CATEGORY[k], total: s.length, prior: s.filter((x) => x.received_date < from).length, incoming: s.filter((x) => x.received_date >= from).length,
      resolved: c.filter((x) => x.status === 'resolved').length, closed_other: c.filter((x) => x.status !== 'resolved').length,
      open: openAtEnd.filter((x) => x.category === k).length, on_time: c.filter(onTime).length, late: c.filter((x) => !onTime(x)).length,
    };
  });
  // Danh sách đơn trong kỳ (không có thông tin cá nhân)
  const list = inScope.sort((a, b) => a.received_date.localeCompare(b.received_date) || a.id - b.id).map((p) => ({
    code: p.code, received_date: p.received_date, category: C.CATEGORY[p.category] + (p.category === 'khieu_nai' && Number(p.complaint_round) === 2 ? ' lần hai' : ''),
    source: C.SOURCE[p.source] || '', status: C.STATUS[p.status] || p.status, accepted_date: p.accepted_date || '',
    due: (p.accepted_date ? p.resolve_due : p.initial_due) || '', closed: p.closed_at ? p.closed_at.slice(0, 10) : '',
    on_time: p.closed_at ? (onTime(p) ? 'Đúng hạn' : 'Quá hạn') : '', result: p.result_kind ? C.RESULT[p.result_kind] : '',
    handler: svc.userName(p.handler_id),
  }));
  return { range, rows, byType, list, totals: { receptions: recs.length, people, petitions: inScope.length, incoming: incoming.length, resolved: resolvedIn.length, open: openAtEnd.length, overdue: overdueAtEnd.length } };
}

module.exports = { periodRange, buildReport };
