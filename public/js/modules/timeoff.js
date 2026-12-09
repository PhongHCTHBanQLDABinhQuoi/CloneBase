// Giao diện module NGHỈ PHÉP – CÔNG TÁC: danh sách đơn (của tôi / cần tôi duyệt / phòng tôi / toàn cơ quan),
// đăng ký đơn (xem trước số ngày, người duyệt, cảnh báo), chi tiết – duyệt – hủy, lịch vắng mặt tuần/tháng,
// quỹ phép năm, báo cáo người × tháng × loại, cấu hình loại nghỉ / vắng mặt.
// Đợt 3: nghỉ theo giờ, quỹ nghỉ bù, thứ tự trừ quỹ, sổ biến động phép (xuất Excel), khóa đơn theo kỳ chốt công,
// lịch tổng quan nhân sự (tạo hộ trên lịch), mẫu in đơn .docx, giới hạn theo loại nghỉ.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty,
  formModal, confirmDialog, promptDialog, toast, toastError, download, qs, todayStr, addDays, parseDate, ymd, fmtNum, WEEKDAYS, modal,
  loadCss, dropdownMenu, userPicker,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

export const STATUS = { pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'green'], rejected: ['Không duyệt', 'red'], cancelled: ['Đã hủy', 'gray'] };
const PARTS = { full: 'Cả ngày', am: 'Buổi sáng', pm: 'Buổi chiều' };
const PART_SHORT = { full: 'cả ngày', am: 'sáng', pm: 'chiều' };
const PART_OPTS = Object.entries(PARTS).map(([value, label]) => ({ value, label }));
const RULES = {
  duration: 'Theo thời lượng (≤ nửa buổi: Phụ trách phòng; 01 ngày: Lãnh đạo Ban phụ trách; > 01 ngày: Giám đốc)',
  dept_head: 'Phụ trách phòng', leader: 'Lãnh đạo Ban phụ trách phòng', director: 'Giám đốc', user: 'Người duyệt chỉ định',
};
const LEVEL = { head: 'Phụ trách phòng', leader: 'Lãnh đạo Ban phụ trách', director: 'Giám đốc', user: 'Người duyệt chỉ định', self: 'Giám đốc tự đăng ký' };
const COLORS = ['blue', 'green', 'orange', 'red', 'gray', 'violet', 'cyan'];
const COLOR_NAME = { blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', red: 'Đỏ', gray: 'Xám', violet: 'Tím', cyan: 'Xanh ngọc' };
const FUND_MODES = { none: 'Không trừ quỹ phép', pool: 'Trừ quỹ phép theo thứ tự cấu hình (phép tồn, phép năm, nghỉ bù)', comp: 'Chỉ trừ quỹ nghỉ bù' };
const FUNDS = { carried: 'Phép tồn năm trước', annual: 'Phép năm', comp: 'Nghỉ bù' };
const fmtN = (n) => fmtNum(n, 3);
/** “2 giờ 30 phút”. */
const fmtH = (h) => { const m = Math.round((Number(h) || 0) * 60); const hh = Math.floor(m / 60); const mm = m % 60; return mm ? `${hh} giờ ${mm} phút` : `${hh} giờ`; };
const css = () => loadCss('/css/m-timeoff.css');
const isManage = () => store.can('timeoff.manage');
const canAll = () => store.can('timeoff.view_all') || isManage();

/** “14/12/2026 (sáng)” hoặc “16/12/2026 – 18/12/2026”. */
export function rangeText(r) {
  if (r.unit === 'hour' && r.from_time) return `${fmtDate(r.from_date)}, ${r.from_time} đến ${r.to_time}`;
  const a = `${fmtDate(r.from_date)}${r.from_part !== 'full' ? ` (${PART_SHORT[r.from_part]})` : ''}`;
  if (r.from_date === r.to_date && r.from_part === r.to_part) return a;
  if (r.from_date === r.to_date) return `${fmtDate(r.from_date)} (${r.from_part === 'pm' ? 'chiều' : 'sáng'} đến ${r.to_part === 'am' ? 'sáng' : 'chiều'})`;
  return `${a} – ${fmtDate(r.to_date)}${r.to_part !== 'full' ? ` (${PART_SHORT[r.to_part]})` : ''}`;
}
const statusCell = (r) => html`${statusBadge(STATUS, r.status)}${r.is_urgent ? html` ${badge('Đột xuất', 'red')}` : ''}${r.is_late ? html` ${badge('Nộp muộn', 'orange')}` : ''}${r.self_registered ? html` ${badge('Tự đăng ký', 'violet')}` : ''}`;
/** Số ngày (và số giờ với đơn nghỉ theo giờ). */
const daysText = (r) => (r.unit === 'hour' ? `${fmtH(r.hours)} (${fmtN(r.days)} ngày)` : `${fmtN(r.days)}`);
const typeBadge = (r) => badge(r.type_name, r.type_color || (r.kind === 'business' ? 'blue' : 'orange'));

function headActions() {
  return html`<a class="btn" href="#/timeoff/calendar">${icon('calendar', 'sm')} Lịch vắng mặt</a>
    <a class="btn" href="#/timeoff/overview">${icon('grid', 'sm')} Lịch tổng quan</a>
    <a class="btn" href="#/timeoff/balances">${icon('umbrella', 'sm')} Quỹ phép</a>
    <a class="btn" href="#/timeoff/ledger">${icon('list', 'sm')} Sổ biến động</a>
    <a class="btn" href="#/timeoff/report">${icon('bar-chart', 'sm')} Báo cáo</a>
    <a class="btn" href="#/timeoff/types">${icon('settings', 'sm')} Loại nghỉ</a>
    <a class="btn" href="#/timeoff/templates">${icon('printer', 'sm')} Mẫu in đơn</a>
    ${isManage() ? html`<button class="btn" data-act="on-behalf" title="Phòng HCTH tạo đơn thay cho một hoặc nhiều người">${icon('users', 'sm')} Tạo hộ đơn</button>` : ''}
    <button class="btn primary" data-act="new">${icon('plus', 'sm')} Đăng ký nghỉ / công tác</button>`;
}

/** Hộp thoại kết quả tạo hộ hàng loạt. */
function bulkResult(res) {
  return new Promise((resolve) => {
    modal({
      title: `Tạo hộ đơn: ${res.created} đạt, ${res.failed} không tạo được`, size: 'lg', onClose: resolve,
      body: html`<div class="table-wrap"><table class="table"><thead><tr><th>Nhân sự</th><th>Kết quả</th></tr></thead><tbody>
        ${res.results.map((x) => html`<tr><td>${userCell(x.user_id)}</td><td>${x.ok ? html`${badge(x.status === 'approved' ? 'Đã ghi nhận' : 'Đã gửi duyệt', 'green')}
          <a class="small" href="#/timeoff/${x.id}">Đơn #${x.id}</a> <span class="small muted">${fmtN(x.days)} ngày, người duyệt ${x.approver_name || ''}</span>
          ${(x.warnings || []).map((w) => html`<div class="small text-warning">${w}</div>`)}`
    : html`${badge('Không tạo được', 'red')} <span class="small">${x.error}</span>`}</td></tr>`)}</tbody></table></div>`,
      footer: html`<button class="btn primary" data-close>Đóng</button>`,
    });
  });
}
const crumbs = () => html`<a href="#/timeoff">Nghỉ phép – Công tác</a>`;

// ------------------------------------------------------------------ Biểu mẫu đăng ký / sửa đơn
/**
 * Mở hộp thoại đăng ký nghỉ / công tác. Trả về { id } khi lưu. Dùng được từ module khác.
 * onBehalf = true: Phòng HCTH tạo hộ cho một hoặc nhiều người (quyền quản lý nghỉ phép) — nhiều người → tạo hàng loạt, trả về kết quả từng người.
 */
export async function openRequestForm({ request = null, values = {}, onBehalf = false } = {}) {
  const types = await api.get('/timeoff/types');
  if (!types.length) { toast('Chưa có loại nghỉ nào được cấu hình', 'warning'); return null; }
  const tmap = new Map(types.map((t) => [t.id, t]));
  const td = todayStr();
  const v = request
    ? { type_id: request.type_id, unit: request.unit || 'day', from_date: request.from_date, from_part: request.from_part, to_date: request.to_date, to_part: request.to_part,
      from_time: request.from_time || '07:30', to_time: request.to_time || '09:30',
      is_urgent: !!request.is_urgent, reason: request.reason, location: request.location, handover_user_id: request.handover_user_id, handover_note: request.handover_note }
    : { type_id: types[0].id, unit: 'day', from_date: td, from_part: 'full', to_date: td, to_part: 'full', from_time: '07:30', to_time: '09:30', is_urgent: false, relax_deadline: true, ...values };
  // Sửa đơn do người khác tạo hộ → xem trước theo người được tạo hộ
  const previewUser = request && request.user_id !== store.me.id ? request.user_id : null;
  const fields = [
    onBehalf ? { name: 'user_ids', label: 'Nhân sự được tạo hộ (một hoặc nhiều người)', type: 'users', required: true } : null,
    onBehalf ? { name: 'relax_deadline', label: 'Thời hạn nộp', type: 'checkbox', full: true, checkLabel: 'Bỏ kiểm tra thời hạn nộp trước / nộp bổ sung (ghi nhận đơn sau khi đã nghỉ, đã đi công tác); vẫn kiểm tra trùng đơn và quỹ phép' } : null,
    { name: 'type_id', label: 'Loại nghỉ / vắng mặt', type: 'select', numeric: true, required: true, full: true, options: types.map((t) => ({ value: t.id, label: t.name })) },
    { name: '_typeinfo', type: 'html', html: html`<div data-typeinfo class="small"></div>` },
    { name: 'unit', label: 'Hình thức nghỉ', type: 'radio', full: true, options: [{ value: 'day', label: 'Theo ngày, buổi' }, { value: 'hour', label: 'Theo giờ (trong một ngày)' }] },
    { name: 'from_date', label: 'Từ ngày', type: 'date', required: true },
    { name: 'from_time', label: 'Từ giờ', type: 'time', required: true, hidden: true },
    { name: 'to_time', label: 'Đến giờ', type: 'time', required: true, hidden: true, help: 'Quy đổi theo giờ chuẩn mỗi ngày, làm tròn theo cấu hình của Phòng HCTH' },
    { name: 'from_part', label: 'Buổi bắt đầu', type: 'select', required: true, options: PART_OPTS, help: 'Nghỉ 01 buổi: chọn cùng ngày và cùng buổi' },
    { name: 'to_date', label: 'Đến ngày', type: 'date', required: true },
    { name: 'to_part', label: 'Buổi kết thúc', type: 'select', required: true, options: PART_OPTS },
    { name: 'is_urgent', label: 'Nghỉ đột xuất', type: 'checkbox', full: true, checkLabel: 'Đột xuất: nghỉ do sự kiện bất khả kháng (ốm đau, tai nạn, thiên tai…) hoặc đi công tác đột xuất theo chỉ đạo — đã báo Phụ trách phòng & Phòng HCTH, nộp bổ sung đơn (chậm nhất 03 ngày làm việc kể từ ngày trở lại)' },
    { name: 'location', label: 'Địa điểm / nơi đi họp, công tác', required: true, full: true, placeholder: 'VD: UBND phường Bình Quới; Sở Xây dựng TP.HCM…' },
    { name: 'reason', label: 'Lý do / nội dung công việc', type: 'textarea', rows: 3, required: true },
    { name: 'handover_user_id', label: 'Người nhận bàn giao công việc', type: 'user', filter: (u) => u.id !== (request ? request.user_id : store.me.id) },
    { name: 'handover_note', label: 'Nội dung bàn giao', placeholder: 'Công việc, hồ sơ cần theo dõi trong thời gian vắng mặt' },
    { name: 'file_ids', label: request ? 'Bổ sung tệp đính kèm' : 'Giấy tờ đính kèm', type: 'files', help: onBehalf ? 'Chỉ đính kèm khi tạo hộ cho một người' : '' },
    { name: '_preview', type: 'html', html: html`<div data-preview class="card card-body small"><span class="muted">Chọn loại và thời gian để xem số ngày, người duyệt…</span></div>` },
  ].filter(Boolean);
  let seq = 0; let last = { ...v };
  const onChange = async (vals, form) => {
    const c = form.container;
    const t = tmap.get(Number(vals.type_id));
    const info = $('[data-typeinfo]', c);
    if (info && t) {
      info.innerHTML = String(html`<div class="row wrap">${badge(t.kind === 'business' ? 'Công tác / đi họp' : 'Nghỉ', t.kind === 'business' ? 'blue' : 'orange')}
        ${badge(t.paid ? 'Hưởng lương' : 'Không hưởng lương', t.paid ? 'green' : 'gray')}${t.fund_mode === 'pool' ? badge('Trừ quỹ phép', 'cyan') : ''}
        ${badge(t.counts_as_working ? 'Tính ngày làm việc thực tế' : 'Không tính ngày làm việc thực tế', t.counts_as_working ? 'green' : 'gray')}
        ${t.require_attachment ? badge('Cần giấy tờ', 'violet') : ''}${t.advance_days ? badge(`Nộp trước ${t.advance_days} ngày làm việc${t.late_policy === 'warn' ? ', nộp muộn chỉ cảnh báo' : ''}`, 'orange') : ''}
        ${t.max_days ? badge(`Tối đa ${fmtN(t.max_days)} ngày/đơn`, 'gray') : ''}${t.max_per_month ? badge(`Tối đa ${t.max_per_month} đơn/tháng`, 'gray') : ''}
        ${t.fund_mode === 'comp' ? badge('Trừ quỹ nghỉ bù', 'cyan') : ''}${t.allow_hourly ? badge('Cho phép nghỉ theo giờ', 'blue') : ''}</div>
        ${t.description ? html`<div class="muted mt0" style="margin-top:4px">${t.description}</div>` : ''}${t.note ? html`<div class="text-warning" style="margin-top:4px">${t.note}</div>` : ''}`);
    }
    form.show('location', !!t && t.kind === 'business');
    const hourly = !!t && !!t.allow_hourly && vals.unit === 'hour';
    form.show('unit', !!t && !!t.allow_hourly);
    for (const f of ['from_part', 'to_date', 'to_part']) form.show(f, !hourly);
    for (const f of ['from_time', 'to_time']) form.show(f, hourly);
    // Tự điền ngày kết thúc; nghỉ trong 01 ngày → buổi kết thúc theo buổi bắt đầu
    const toInp = $('[name=to_date]', c); const toPart = $('[name=to_part]', c);
    if (vals.from_date && (hourly || !vals.to_date || vals.to_date < vals.from_date)) { toInp.value = vals.from_date; vals.to_date = vals.from_date; }
    if (vals.from_date === vals.to_date && vals.from_part !== last.from_part) { toPart.value = vals.from_part; vals.to_part = vals.from_part; }
    last = { ...vals };
    const box = $('[data-preview]', c);
    if (!box || !vals.type_id || !vals.from_date) return;
    const targets = onBehalf ? (vals.user_ids || []) : [];
    if (onBehalf && !targets.length) { box.innerHTML = String(html`<span class="muted">Chọn nhân sự được tạo hộ để xem số ngày, người duyệt…</span>`); return; }
    const my = ++seq;
    let p;
    try {
      p = await api.get('/timeoff/preview', {
        type_id: vals.type_id, unit: hourly ? 'hour' : 'day', from_time: hourly ? vals.from_time : '', to_time: hourly ? vals.to_time : '',
        from_date: vals.from_date, from_part: vals.from_part, to_date: vals.to_date, to_part: vals.to_part,
        is_urgent: vals.is_urgent ? 1 : '', handover_user_id: vals.handover_user_id || '',
        has_files: (vals.file_ids && vals.file_ids.length) || (request && request.file_count) ? 1 : '', exclude_id: request ? request.id : '',
        user_id: onBehalf ? targets[0] : (previewUser || ''), relax: onBehalf && !vals.relax_deadline ? '0' : '',
      });
    } catch (e) { p = { ok: false, error: e.message }; }
    if (my !== seq) return;
    const who = onBehalf ? html`<div class="muted" style="margin-bottom:4px">Xem trước cho ${(store.user(targets[0]) || {}).full_name || ''}${targets.length > 1 ? ` (và ${targets.length - 1} người khác — mỗi người được kiểm tra riêng khi tạo)` : ''}</div>` : '';
    box.innerHTML = String(p.ok ? html`${who}<div class="row wrap"><span>${p.unit === 'hour' ? html`Số giờ nghỉ: <b>${fmtH(p.hours)}</b>${p.raw_minutes && Math.round(p.hours * 60) !== p.raw_minutes ? html` <span class="muted">(thực tế ${p.raw_minutes} phút, đã làm tròn)</span>` : ''}, quy đổi <b>${fmtN(p.days)}</b> ngày` : html`Số ngày làm việc: <b>${fmtN(p.days)}</b>`}</span>
        <span>${p.self_approve ? html`<b>Đơn của Giám đốc: ghi nhận ngay (tự đăng ký)</b>` : html`Người duyệt: <b>${p.approver_name}</b> (${LEVEL[p.approver_level] || ''})`}</span>
        ${p.unit === 'hour' ? '' : html`<span>Ngày trở lại làm việc: <b>${fmtDate(p.return_date)}</b></span>`}</div>
      ${p.allocation_text ? html`<div style="margin-top:4px">Trừ quỹ: <b>${p.allocation_text}</b></div>` : ''}
      ${p.comp && p.fund_mode === 'comp' ? html`<div style="margin-top:4px">Quỹ nghỉ bù còn ${fmtN(p.comp.available)} ngày (${fmtH(p.comp.available_hours)})</div>` : ''}
      <div class="muted" style="margin-top:4px">Căn cứ: ${p.approver_basis}</div>
      ${p.urgent_deadline ? html`<div class="text-warning bold" style="margin-top:4px">Hạn hoàn thiện đơn và giấy tờ: ${fmtDate(p.urgent_deadline)}</div>` : ''}
      ${(p.balances || []).map((b) => html`<div style="margin-top:4px">Phép năm ${b.year}: tổng ${fmtN(b.total)}, đã nghỉ ${fmtN(b.used)}, chờ duyệt ${fmtN(b.pending)}, còn được đăng ký <b>${fmtN(b.available)}</b> ngày${p.comp && p.comp.available ? html`; nghỉ bù còn ${fmtN(p.comp.available)} ngày` : ''}</div>`)}
      ${(p.warnings || []).map((w) => html`<div class="text-warning" style="margin-top:4px">${icon('alert', 'sm')} ${w}</div>`)}`
      : html`${who}<div class="text-danger">${icon('alert', 'sm')} ${p.error}</div>`);
  };
  const out = await formModal({
    title: request ? 'Sửa đơn nghỉ / công tác' : onBehalf ? 'Tạo hộ đơn nghỉ / công tác' : 'Đăng ký nghỉ / đi họp, công tác', size: 'lg', fields, values: v,
    submitText: request ? 'Lưu thay đổi' : onBehalf ? 'Tạo đơn' : 'Gửi đơn', onChange,
    intro: request ? '' : onBehalf ? html`<div class="small muted">Phòng Hành chính - Tổng hợp tạo đơn thay cho nhân sự (đơn được gửi người duyệt như đơn tự nộp; người được tạo hộ nhận thông báo).
      Chọn nhiều người để tạo hàng loạt cùng loại, cùng thời gian; mỗi người được kiểm tra trùng đơn, quỹ phép riêng.</div>`
      : html`<div class="small muted">Đơn được gửi tới người có thẩm quyền theo Hướng dẫn chấm điểm (QĐ 09/QĐ-BQLDA-HCTH): nghỉ nửa buổi – Phụ trách phòng; 01 ngày – Lãnh đạo Ban phụ trách; trên 01 ngày – Giám đốc; đi họp, công tác ngoài cơ quan – Phụ trách phòng.</div>`,
    onSubmit: async (vals) => {
      const t = tmap.get(Number(vals.type_id));
      const hourly = !!t && !!t.allow_hourly && vals.unit === 'hour';
      const body = { ...vals, unit: hourly ? 'hour' : 'day', is_urgent: !!vals.is_urgent, location: t && t.kind === 'business' ? vals.location : null, handover_user_id: vals.handover_user_id || null };
      if (hourly) { body.to_date = body.from_date; body.from_part = 'full'; body.to_part = 'full'; } else { delete body.from_time; delete body.to_time; }
      delete body._typeinfo; delete body._preview;
      if (onBehalf) {
        const ids = body.user_ids || [];
        delete body.user_ids;
        body.relax_deadline = !!vals.relax_deadline;
        if (ids.length === 1) {
          const r = await api.post('/timeoff/requests', { ...body, user_id: ids[0] });
          toast(`Đã tạo hộ đơn cho ${(store.user(ids[0]) || {}).full_name || ''}`, 'success');
          (r.warnings || []).forEach((w) => toast(w, 'warning', 7000));
          return r;
        }
        delete body.file_ids;
        const res = await api.post('/timeoff/requests/bulk', { ...body, user_ids: ids });
        return { bulk: true, ...res };
      }
      if (request) {
        await api.put(`/timeoff/requests/${request.id}`, body);
        toast('Đã lưu thay đổi', 'success');
        return { id: request.id };
      }
      const r = await api.post('/timeoff/requests', body);
      toast(r.status === 'approved' ? 'Đã ghi nhận (tự đăng ký)' : `Đã gửi đơn tới ${r.approver_name}`, 'success');
      (r.warnings || []).forEach((w) => toast(w, 'warning', 7000));
      return r;
    },
  });
  if (out && out.bulk) await bulkResult(out);
  return out;
}

// ------------------------------------------------------------------ Danh sách đơn
async function listPage(el, ctx) {
  css();
  ctx.setTitle('Nghỉ phép – Công tác');
  const q = ctx.query;
  const scope = q.scope || 'mine';
  const year = Number(todayStr().slice(0, 4));
  const status = q.status === undefined ? (scope === 'approve' ? 'pending' : '') : (q.status === 'all' ? '' : q.status);
  const [counts, types, bal, absent] = await Promise.all([
    api.get('/timeoff/requests/counts'), api.get('/timeoff/types', { all: '1' }), api.get('/timeoff/balances', { year }), api.get('/timeoff/today'),
  ]);
  const scopes = [
    { key: 'mine', label: 'Đơn của tôi', count: counts.mine || null },
    { key: 'approve', label: 'Cần tôi duyệt', count: counts.approve || null },
    store.me.managedDeptIds.length ? { key: 'dept', label: 'Phòng tôi quản lý', count: counts.dept || null } : null,
    canAll() ? { key: 'all', label: 'Toàn cơ quan', count: counts.all || null } : null,
  ].filter(Boolean);
  const filter = { scope, status, type_id: q.type_id, q: q.q, from: q.from, to: q.to, department_id: q.department_id, user_id: q.user_id };
  const rows = await api.get('/timeoff/requests', filter);
  const link = (patch) => `#/timeoff${qs({ ...q, ...patch })}`;
  el.innerHTML = String(html`${pageHead({ title: 'Nghỉ phép – Công tác', sub: 'Đăng ký nghỉ, đi họp – công tác ngoài cơ quan; duyệt đơn; theo dõi quỹ phép', actions: headActions() })}
    <div class="grid c4 mb">
      <a class="card stat tone-cyan" href="#/timeoff/balances"><div class="ic">${icon('umbrella')}</div><div><div class="val">${fmtN(bal.remaining)}</div><div class="lbl">Phép năm ${year} còn lại (tổng ${fmtN(bal.total)}, chờ duyệt ${fmtN(bal.pending)})</div></div></a>
      <a class="card stat tone-orange" href="${link({ scope: 'mine', status: 'pending' })}"><div class="ic">${icon('clock')}</div><div><div class="val">${counts.mine || 0}</div><div class="lbl">Đơn của tôi đang chờ duyệt</div></div></a>
      <a class="card stat tone-violet" href="${link({ scope: 'approve', status: undefined })}"><div class="ic">${icon('user-check')}</div><div><div class="val">${counts.approve || 0}</div><div class="lbl">Đơn chờ tôi duyệt</div></div></a>
      <a class="card stat tone-${absent.items.length ? 'red' : 'green'}" href="#/timeoff/calendar"><div class="ic">${icon('users')}</div><div><div class="val">${absent.items.length}</div><div class="lbl">Vắng mặt hôm nay</div></div></a>
    </div>
    ${tabs(scopes.map((s) => ({ ...s, href: `#/timeoff${qs({ scope: s.key })}` })), scope)}
    <div class="filters">
      <input type="search" placeholder="Tìm theo tên, lý do, địa điểm…" value="${q.q || ''}" data-f="q">
      <select data-f="status"><option value="all" ${status === '' ? raw('selected') : ''}>Mọi trạng thái</option>
        ${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <select data-f="type_id"><option value="">Mọi loại</option>${types.map((t) => html`<option value="${t.id}" ${String(t.id) === q.type_id ? raw('selected') : ''}>${t.name}</option>`)}</select>
      ${scope === 'dept' || scope === 'all' ? html`<select data-f="department_id"><option value="">Mọi phòng</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === q.department_id ? raw('selected') : ''}>${d.name}</option>`)}</select>` : ''}
      <label>Từ <input type="date" value="${q.from || ''}" data-f="from"></label><label>Đến <input type="date" value="${q.to || ''}" data-f="to"></label>
      ${q.user_id ? html`<span class="chip">${avatar(Number(q.user_id), 'sm')} ${(store.user(q.user_id) || {}).full_name || `#${q.user_id}`}<span class="x" data-clear-user title="Bỏ lọc">×</span></span>` : ''}
      <div class="ml-auto row"><span class="small muted">${rows.length} đơn</span><button class="btn sm" data-act="csv" title="Xuất danh sách ra tệp Excel">${icon('download', 'sm')} Xuất Excel</button></div>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người đăng ký</th><th>Loại</th><th>Thời gian</th><th class="num">Số ngày</th><th>Người duyệt</th><th>Trạng thái</th><th>Ngày nộp</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="clickable" data-rid="${r.id}">
        <td>${userCell(r.user_id, r.department_name)}</td>
        <td>${typeBadge(r)}${r.kind === 'business' && r.location ? html`<div class="small muted">${icon('map-pin', 'sm')} ${r.location}</div>` : ''}</td>
        <td class="nowrap">${rangeText(r)}</td><td class="num bold">${daysText(r)}</td>
        <td class="small">${r.approver_name || '—'}${r.on_behalf_of ? html`<div style="color:var(--violet)">${icon('user-check', 'sm')} Bạn duyệt thay (ủy quyền)</div>` : ''}</td>
        <td>${statusCell(r)}</td><td class="small muted nowrap">${relTime(r.created_at)}${r.created_by && r.created_by !== r.user_id ? html`<div>Tạo hộ bởi ${r.created_by_name || ''}</div>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(scope === 'approve' ? 'Không có đơn nào chờ bạn duyệt' : 'Chưa có đơn nào', 'umbrella')}</div>`}`);
  const apply = () => {
    const patch = {};
    $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.value; });
    ctx.setQuery(patch, { replace: true });
  };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
  on(el, 'click', '[data-rid]', (e, t) => ctx.navigate(`/timeoff/${t.dataset.rid}`));
  on(el, 'click', '[data-clear-user]', () => ctx.setQuery({ user_id: '' }, { replace: true }));
  on(el, 'click', '[data-act=csv]', () => download(`/api/timeoff/requests${qs({ ...filter, format: 'xlsx' })}`));
  const openNew = async () => { const r = await openRequestForm(); if (r && r.id) ctx.navigate(`/timeoff/${r.id}`); };
  on(el, 'click', '[data-act=new]', openNew);
  on(el, 'click', '[data-act=on-behalf]', async () => {
    const r = await openRequestForm({ onBehalf: true });
    if (!r) return;
    if (r.bulk) ctx.navigate(`/timeoff${qs({ scope: 'all' })}`); else if (r.id) ctx.navigate(`/timeoff/${r.id}`);
  });
  if (q.new === '1') { history.replaceState(null, '', link({ new: '' })); openNew(); }
}

// ------------------------------------------------------------------ Chi tiết đơn
async function detailPage(el, ctx) {
  css();
  const [r, tpls] = await Promise.all([api.get(`/timeoff/requests/${ctx.params.id}`), api.get('/timeoff/templates').catch(() => [])]);
  ctx.setTitle(`${r.type_name} – ${r.user_name}`);
  const p = r.perm;
  const reload = () => ctx.navigate(`/timeoff/${r.id}`);
  const t = r.type || {};
  const step = (cls, n, label) => html`<div class="step ${cls}"><span class="n">${n}</span>${label}</div>`;
  const steps = html`<div class="steps">${step('done', 1, `Nộp đơn ${fmtDateTime(r.created_at)}`)}
    ${r.status === 'pending' ? step('current', 2, `Chờ ${r.approver_name} duyệt`) : ''}
    ${r.status === 'approved' ? step('done', 2, `${r.self_registered ? 'Ghi nhận (tự đăng ký)' : `Đã duyệt bởi ${r.decided_by_name}`} ${fmtDateTime(r.decided_at)}`) : ''}
    ${r.status === 'rejected' ? step('rejected', 2, `Không duyệt – ${r.decided_by_name}`) : ''}
    ${r.status === 'cancelled' ? step('rejected', 2, `Đã hủy ${fmtDateTime(r.cancelled_at)}`) : ''}</div>`;
  const missingDocs = t.require_attachment && !r.file_count && ['pending', 'approved'].includes(r.status);
  el.innerHTML = String(html`${pageHead({
    crumbs: crumbs(), title: `${r.type_name} – ${r.user_name}`, sub: html`Đơn #${r.id}, ${r.department_name || ''}, nộp ${relTime(r.created_at)}`,
    actions: html`${p.decide ? html`<button class="btn success" data-act="approve">${icon('check', 'sm')} Duyệt</button><button class="btn danger" data-act="reject">${icon('x', 'sm')} Không duyệt</button>` : ''}
      ${p.edit ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa đơn</button>` : ''}
      ${p.cancel ? html`<button class="btn" data-act="cancel">${icon('undo', 'sm')} Hủy đơn</button>` : ''}
      <a class="btn ghost" href="#/timeoff/${r.id}/print" title="Xem và in đơn theo thể thức hành chính">${icon('printer', 'sm')} In đơn</a>
      <button class="btn ghost" data-act="docx" title="Tải đơn dạng Word theo mẫu của cơ quan">${icon('download', 'sm')} Tải đơn Word</button>`,
  })}
  ${r.period ? html`<div class="card card-body mb to-note warn">${icon('lock', 'sm')} Đơn có ngày thuộc tháng ${r.period.months.map((m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`).join(', ')} đã chốt bảng công.
    ${r.period.override ? 'Bạn có quyền mở khóa kỳ chốt công; mọi thao tác trên đơn sẽ được ghi nhật ký, đề nghị rà soát lại bảng công.' : 'Không thể sửa, duyệt hoặc hủy đơn này; liên hệ Phòng Hành chính - Tổng hợp (người có quyền mở khóa kỳ chốt công) nếu cần điều chỉnh.'}</div>` : ''}
  ${p.decide && p.decide_mode === 'delegate' ? html`<div class="card card-body mb" style="border-left:4px solid var(--violet)">${icon('user-check', 'sm')}
    Đơn đang chờ <b>${p.on_behalf_name}</b> duyệt; bạn được ủy quyền duyệt thay. Lịch sử sẽ ghi “${store.me.full_name} (thay mặt ${p.on_behalf_name})”.</div>` : ''}
  ${r.created_on_behalf ? html`<div class="card card-body mb small" style="border-left:4px solid var(--accent)">${icon('users', 'sm')} Đơn do <b>${r.created_by_name || ''}</b> tạo hộ cho ${r.user_name}.</div>` : ''}
  <div class="card card-body mb">${steps}</div>
  ${missingDocs ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)">${icon('alert', 'sm')} Loại “${r.type_name}” cần giấy tờ chứng minh — chưa có tệp đính kèm${r.urgent_deadline ? html`, hạn bổ sung <b>${fmtDate(r.urgent_deadline)}</b>` : ''}.</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Người đăng ký</div><div>${userCell(r.user_id, r.department_name)}</div>
      <div class="k">Loại</div><div>${typeBadge(r)} ${badge(r.paid ? 'Hưởng lương' : 'Không hưởng lương', r.paid ? 'green' : 'gray')}
        ${badge(r.counts_as_working ? 'Tính ngày làm việc thực tế' : 'Không tính ngày làm việc thực tế', r.counts_as_working ? 'green' : 'gray')}${r.deduct_annual ? html` ${badge('Trừ quỹ phép năm', 'cyan')}` : ''}</div>
      <div class="k">Thời gian</div><div><b>${rangeText(r)}</b></div>
      ${r.unit === 'hour' ? html`<div class="k">Số giờ nghỉ</div><div><b>${fmtH(r.hours)}</b>, quy đổi ${fmtN(r.days)} ngày</div>`
    : html`<div class="k">Số ngày làm việc</div><div><b>${fmtN(r.days)}</b> ngày (đã trừ thứ Bảy, Chủ nhật, ngày lễ)</div>
      <div class="k">Ngày trở lại làm việc</div><div>${fmtDate(r.return_date)}</div>`}
      <div class="k">Trừ quỹ</div><div>${r.allocation_text ? html`<b>${r.allocation_text}</b>${r.status === 'cancelled' || r.status === 'rejected' ? html` <span class="small muted">(đã hoàn lại quỹ)</span>` : r.status === 'pending' ? html` <span class="small muted">(giữ chỗ, trừ chính thức khi duyệt)</span>` : ''}` : html`<span class="muted">Không trừ quỹ phép</span>`}</div>
      ${r.is_late ? html`<div class="k">Nộp muộn</div><div>${badge('Nộp muộn so với thời hạn của loại nghỉ', 'orange')}</div>` : ''}
      ${r.is_urgent ? html`<div class="k">Nghỉ đột xuất</div><div>${badge('Đột xuất – nộp bổ sung', 'red')} hạn hoàn thiện đơn, giấy tờ: <b>${fmtDate(r.urgent_deadline)}</b></div>` : ''}
      ${r.kind === 'business' ? html`<div class="k">Địa điểm</div><div>${icon('map-pin', 'sm')} ${r.location || '—'}</div>` : ''}
      <div class="k">Lý do / nội dung</div><div class="pre">${r.reason || '—'}</div>
      <div class="k">Nhận bàn giao</div><div>${r.handover_user_id ? userCell(r.handover_user_id) : html`<span class="muted">—</span>`}${r.handover_note ? html`<div class="small muted pre">${r.handover_note}</div>` : ''}</div>
      <div class="k">Người duyệt</div><div>${userCell(r.approver_id, LEVEL[r.approver_level] || '')}<div class="small muted">${r.approver_basis || ''}</div></div>
      ${r.decided_at ? html`<div class="k">${r.status === 'rejected' ? 'Không duyệt' : 'Ý kiến duyệt'}</div><div>${r.decided_by_name}, ${fmtDateTime(r.decided_at)}${r.decision_note ? html`<div class="pre">${r.decision_note}</div>` : ''}</div>` : ''}
      ${r.cancelled_at ? html`<div class="k">Hủy đơn</div><div>${fmtDateTime(r.cancelled_at)}${r.cancel_reason ? html` — ${r.cancel_reason}` : ''}</div>` : ''}
    </div></div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    ${r.balance ? html`<div class="card card-body"><div class="bold mb">${icon('umbrella', 'sm')} Quỹ phép năm ${r.balance.year} của ${r.user_name}</div>
      <div class="detail-grid"><div class="k">Tổng được nghỉ</div><div>${fmtN(r.balance.total)} ngày</div><div class="k">Đã nghỉ</div><div>${fmtN(r.balance.used)}</div>
      <div class="k">Đang chờ duyệt</div><div>${fmtN(r.balance.pending)}</div><div class="k">Còn lại</div><div class="bold">${fmtN(r.balance.remaining)}</div>
      ${r.allocation_text ? html`<div class="k">Đơn này trừ</div><div>${r.allocation_text}</div>` : ''}
      ${r.balance.carry_expiry ? html`<div class="k">Hạn dùng phép tồn</div><div>${fmtDate(r.balance.carry_expiry)}${r.balance.carry_expired ? ' (đã hết hạn)' : ''}</div>` : ''}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('calendar', 'sm')}<h3>Chi tiết ngày (${r.day_list.length})</h3></div><div class="card-body" style="max-height:260px;overflow:auto">
      ${r.day_list.map((d) => html`<div class="row small" style="padding:2px 0"><span>${WEEKDAYS[parseDate(d.date).getDay()]}, ${fmtDate(d.date)}</span><span class="ml-auto">${d.from_time ? `${d.from_time} đến ${d.to_time}` : PARTS[d.part]}</span></div>`)}</div></div>
    ${r.comp ? html`<div class="card card-body"><div class="bold mb">${icon('clock', 'sm')} Quỹ nghỉ bù của ${r.user_name}</div>
      <div class="detail-grid"><div class="k">Còn được dùng</div><div class="bold">${fmtN(r.comp.available)} ngày (${fmtH(r.comp.available_hours)})</div>
      <div class="k">Đã dùng</div><div>${fmtN(r.comp.used)} ngày</div><div class="k">Đang chờ duyệt</div><div>${fmtN(r.comp.pending)} ngày</div></div></div>` : ''}
    <div class="card card-body" data-files></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body">${historyTimeline(r.history)}</div></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'timeoff_request', entityId: r.id });
  mountAttachments($('[data-files]', el), { entity: 'timeoff_request', entityId: r.id, canUpload: p.attach, title: 'Giấy tờ đính kèm', onChange: () => {} });

  const act = async (fn, msg) => { try { const x = await fn(); if (msg) toast(typeof msg === 'function' ? msg(x) : msg, 'success'); reload(); } catch (e) { toastError(e); } };
  on(el, 'click', '[data-act=approve]', async () => {
    const res = await formModal({
      title: 'Duyệt đơn', size: 'sm', submitText: 'Duyệt',
      intro: html`<div class="small"><b>${r.user_name}</b> – ${r.type_name}: ${rangeText(r)} (${daysText(r)} ngày)${r.allocation_text ? html`<div class="muted">Trừ quỹ: ${r.allocation_text}</div>` : ''}</div>`,
      fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 3 }],
      onSubmit: (v) => api.post(`/timeoff/requests/${r.id}/approve`, v),
    });
    if (res) { toast('Đã duyệt đơn', 'success'); if (res.warning) toast(res.warning, 'warning', 8000); reload(); }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const reason = await promptDialog({ title: 'Không duyệt đơn', label: 'Lý do không duyệt', multiline: true, required: true, okText: 'Không duyệt' });
    if (reason) act(() => api.post(`/timeoff/requests/${r.id}/reject`, { reason }), 'Đã gửi kết quả không duyệt');
  });
  on(el, 'click', '[data-act=edit]', async () => { if (await openRequestForm({ request: r })) reload(); });
  on(el, 'click', '[data-act=docx]', (e, b) => {
    const url = (tid) => `/api/timeoff/requests/${r.id}/docx${qs({ template_id: tid })}`;
    if (tpls.length <= 1) { download(url(tpls[0] ? tpls[0].id : '')); return; }
    dropdownMenu(b, [{ header: 'Chọn mẫu in' }, ...tpls.map((t) => ({ label: `${t.name}${t.is_default ? ' (mặc định)' : ''}`, icon: 'file', onClick: () => download(url(t.id)) })),
      { sep: true }, { label: 'Mẫu gợi ý của hệ thống', icon: 'file', onClick: () => download(url('')) }]);
  });
  on(el, 'click', '[data-act=cancel]', async () => {
    const own = r.user_id === store.me.id || r.created_by === store.me.id;
    const reason = await promptDialog({
      title: 'Hủy đơn', label: own ? `Lý do hủy (không bắt buộc)${r.status === 'approved' && r.allocation_text ? `. Sẽ hoàn: ${r.allocation_text}` : ''}` : `Lý do hủy (Phòng HCTH xử lý sai sót)${r.status === 'approved' && r.allocation_text ? `. Sẽ hoàn: ${r.allocation_text}` : ''}`,
      multiline: true, required: !own, okText: 'Hủy đơn',
    });
    if (reason === null) return;
    act(() => api.post(`/timeoff/requests/${r.id}/cancel`, { reason }), (x) => (x && x.refund_text ? `Đã hủy đơn, hoàn ${x.refund_text}` : 'Đã hủy đơn'));
  });
}

// ------------------------------------------------------------------ Mẫu in đơn xin nghỉ phép (thể thức hành chính)
const dateWords = (s) => { const d = parseDate(s) || new Date(); return `ngày ${String(d.getDate()).padStart(2, '0')} tháng ${String(d.getMonth() + 1).padStart(2, '0')} năm ${d.getFullYear()}`; };
const partWords = (part) => (part === 'am' ? ' (buổi sáng)' : part === 'pm' ? ' (buổi chiều)' : '');
/** “buổi sáng ngày 21/12/2026”, “ngày 21/12/2026” hoặc “từ ngày … đến hết ngày …”. */
function rangeWords(r) {
  if (r.unit === 'hour' && r.from_time) return `ngày ${fmtDate(r.from_date)}, từ ${r.from_time} đến ${r.to_time} (${fmtH(r.hours)})`;
  if (r.from_date === r.to_date) {
    if (r.from_part === r.to_part && r.from_part !== 'full') return `${r.from_part === 'am' ? 'buổi sáng' : 'buổi chiều'} ngày ${fmtDate(r.from_date)}`;
    return `ngày ${fmtDate(r.from_date)}`;
  }
  return `từ ngày ${fmtDate(r.from_date)}${partWords(r.from_part)} đến hết ngày ${fmtDate(r.to_date)}${partWords(r.to_part)}`;
}
async function printPage(el, ctx) {
  css();
  const r = await api.get(`/timeoff/requests/${ctx.params.id}`);
  ctx.setTitle(`In đơn #${r.id}`);
  const meta = store.meta || {};
  const u = store.user(r.user_id) || {};
  const business = r.kind === 'business';
  const title = business ? 'GIẤY ĐĂNG KÝ ĐI CÔNG TÁC' : (r.type_code === 'PN' ? 'ĐƠN XIN NGHỈ PHÉP' : 'ĐƠN XIN NGHỈ');
  const approver = r.decided_by_name || r.approver_name || '';
  const decided = r.status === 'approved' ? 'Đồng ý' : r.status === 'rejected' ? 'Không đồng ý' : '';
  const line = 'border-top:1px solid currentColor';
  const P = 'margin:4px 0;padding-left:1.27cm;text-align:justify';
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/timeoff">Nghỉ phép – Công tác</a>, <a href="#/timeoff/${r.id}">Đơn #${r.id}</a>`, title: `In ${title.toLowerCase()}`,
    sub: 'Xem trước bản in khổ A4 theo thể thức văn bản hành chính; in, ký và lưu hồ sơ',
    actions: html`<a class="btn" href="#/timeoff/${r.id}">${icon('arrow-left', 'sm')} Quay lại</a><button class="btn" data-act="docx">${icon('download', 'sm')} Tải bản Word</button><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet">
    <div style="display:grid;grid-template-columns:42% 58%;text-align:center;line-height:1.35;font-size:12.5pt">
      <div>${String(meta.parentOrg || '').toUpperCase()}<br><b>${String(meta.orgName || '').toUpperCase()}</b><div style="width:35%;margin:3px auto 0;${line}"></div></div>
      <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><div style="width:48%;margin:3px auto 0;${line}"></div></div></div>
    <div style="text-align:right;font-style:italic;margin:10px 0 18px">Thành phố Hồ Chí Minh, ${dateWords(r.created_at)}</div>
    <h3 style="margin:6px 0 2px;font-size:14pt">${title}</h3>
    <div style="text-align:center;margin-bottom:14px">(${r.type_name})</div>
    <div style="margin:0 0 10px 18%">
      <div>Kính gửi:</div>
      <div style="margin-left:2.2em">- Giám đốc ${meta.orgName || 'Ban Quản lý dự án'};</div>
      ${r.approver_level && r.approver_level !== 'director' && r.approver_name ? html`<div style="margin-left:2.2em">- ${r.approver_name} (${LEVEL[r.approver_level] || 'người duyệt'});</div>` : ''}
      <div style="margin-left:2.2em">- Phòng Hành chính - Tổng hợp.</div></div>
    <p style="${P}">Tôi tên là: <b>${r.user_name}</b></p>
    <p style="${P}">Chức vụ: ${u.title || u.position_name || '…………………………………'}</p>
    <p style="${P}">Đơn vị công tác: ${r.department_name || '…………………………………'}</p>
    <p style="${P}">${business
    ? html`Nay tôi đăng ký đi họp, công tác bên ngoài cơ quan tại: <b>${r.location || '……………………'}</b>`
    : html`Nay tôi làm đơn này kính đề nghị cho tôi được ${String(r.type_name || 'nghỉ').toLowerCase()}`}
      ${rangeWords(r)}, tổng cộng <b>${fmtN(r.days)}</b> ngày làm việc${r.unit === 'hour' ? '' : `; ngày trở lại làm việc: ${fmtDate(r.return_date)}`}.</p>
    ${r.allocation_text ? html`<p style="${P}">Đơn này trừ vào: ${r.allocation_text}.</p>` : ''}
    <p style="${P}">Lý do: ${r.reason || '……………………………………………'}</p>
    ${r.handover_user_id ? html`<p style="${P}">Trong thời gian vắng mặt, tôi đã bàn giao công việc cho ông/bà <b>${r.handover_name || ''}</b>${r.handover_note ? `: ${r.handover_note}` : ''}.</p>` : ''}
    ${r.balance && !business ? html`<p style="${P}">Số ngày phép năm ${r.balance.year}: được nghỉ ${fmtN(r.balance.total)} ngày, đã nghỉ ${fmtN(r.balance.used)} ngày, còn lại ${fmtN(r.balance.remaining)} ngày.</p>` : ''}
    <p style="${P}">Tôi xin cam kết thực hiện đúng nội quy, quy chế của cơ quan và chịu trách nhiệm về nội dung đơn này.</p>
    <p style="${P}">Trân trọng./.</p>
    ${decided ? html`<p style="${P}">Ý kiến của người duyệt: <b>${decided}</b>${r.decision_note && r.decision_note !== decided ? `. ${r.decision_note}` : ''}${r.decided_at ? ` (${fmtDateTime(r.decided_at)})` : ''}.</p>` : ''}
    <div class="sign-row" style="grid-template-columns:1fr 1fr;page-break-inside:avoid;margin-top:16px">
      <div><b>NGƯỜI DUYỆT</b><br><i>(Ký, ghi rõ họ tên)</i><div style="height:84px"></div><b>${r.status === 'pending' ? '' : approver}</b></div>
      <div><b>NGƯỜI LÀM ĐƠN</b><br><i>(Ký, ghi rõ họ tên)</i><div style="height:84px"></div><b>${r.user_name}</b></div></div>
    ${r.status !== 'pending' ? html`<p style="margin-top:18px;font-size:11pt"><i>Đơn đã được ${r.status === 'approved' ? 'duyệt' : r.status === 'rejected' ? 'cho ý kiến không duyệt' : 'hủy'} trên Hệ thống Quản trị – Điều hành (đơn #${r.id}).</i></p>` : ''}
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=docx]', () => download(`/api/timeoff/requests/${r.id}/docx`));
}

// ------------------------------------------------------------------ Lịch vắng mặt
function mondayOf(s) { const d = parseDate(s); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return ymd(d); }
async function calendarPage(el, ctx) {
  css();
  ctx.setTitle('Lịch vắng mặt');
  const q = ctx.query;
  const view = q.view === 'month' ? 'month' : 'week';
  const anchor = q.d && /^\d{4}-\d{2}-\d{2}$/.test(q.d) ? q.d : todayStr();
  const dept = q.department_id || '';
  let from; let to; let title;
  if (view === 'week') { from = mondayOf(anchor); to = addDays(from, 6); title = `Tuần ${fmtDate(from)} – ${fmtDate(to)}`; }
  else {
    const a = parseDate(anchor); const first = ymd(new Date(a.getFullYear(), a.getMonth(), 1)); const last = ymd(new Date(a.getFullYear(), a.getMonth() + 1, 0));
    from = mondayOf(first); to = addDays(mondayOf(last), 6); title = `Tháng ${a.getMonth() + 1}/${a.getFullYear()}`;
  }
  const [data, today] = await Promise.all([
    api.get('/timeoff/calendar', { from, to, department_id: dept, pending: q.pending === '0' ? '0' : '' }), api.get('/timeoff/today'),
  ]);
  const hol = new Map(data.holidays.map((h) => [h.date, h.name]));
  const byDate = new Map();
  for (const it of data.items) { if (!byDate.has(it.date)) byDate.set(it.date, []); byDate.get(it.date).push(it); }
  const td = todayStr();
  const month = parseDate(anchor).getMonth();
  const days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const shift = (n) => {
    if (view === 'week') return addDays(anchor, 7 * n);
    const a = parseDate(anchor); return ymd(new Date(a.getFullYear(), a.getMonth() + n, 1));
  };
  const ev = (it) => html`<div class="event ${it.status === 'pending' ? 'gray' : (['green', 'orange', 'red', 'gray'].includes(it.color) ? it.color : '')}" ${it.can_open ? raw(`data-rid="${Number(it.request_id)}"`) : ''}
      title="${it.full_name} – ${it.type_name}${it.location ? ` – ${it.location}` : ''}${it.status === 'pending' ? ' (chờ duyệt)' : ''}" style="${it.can_open ? '' : 'cursor:default'}">
      <div class="bold ellipsis">${it.full_name}</div><div class="small ellipsis">${it.type_name}${it.from_time ? `, ${it.from_time} đến ${it.to_time}` : it.part !== 'full' ? `, ${PART_SHORT[it.part]}` : ''}${it.status === 'pending' ? ', chờ duyệt' : ''}</div></div>`;
  el.innerHTML = String(html`${pageHead({ crumbs: crumbs(), title: 'Lịch vắng mặt', sub: 'Nghỉ phép, nghỉ chế độ, đi họp – công tác ngoài cơ quan đã đăng ký', actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Đăng ký nghỉ / công tác</button>` })}
    <div class="card mb"><div class="card-head">${icon('users', 'sm')}<h3>Vắng mặt hôm nay (${today.items.length})</h3><div class="actions small muted">${WEEKDAYS[new Date().getDay()]}, ${fmtDate(td)}</div></div>
      <div class="card-body">${today.items.length ? html`<div class="row wrap" style="gap:8px 18px">${today.items.map((a) => html`<span class="user-cell" ${a.can_open ? raw(`data-rid="${Number(a.id)}" style="cursor:pointer"`) : ''}>${avatar(a.user_id, 'sm')}
        <span><b>${a.full_name}</b> <span class="small muted">${a.department_name || ''}, ${a.type_name}${a.from_time ? ` (${a.from_time} đến ${a.to_time})` : a.part !== 'full' ? ` (${PART_SHORT[a.part]})` : ''}${a.location ? ` – ${a.location}` : ''}</span></span></span>`)}</div>` : html`<span class="muted">Hôm nay không có ai vắng mặt</span>`}</div></div>
    <div class="filters">
      <div class="btn-group"><button class="btn sm" data-nav="-1">${icon('arrow-left', 'sm')}</button><button class="btn sm" data-nav="0">Hôm nay</button><button class="btn sm" data-nav="1">${icon('arrow-right', 'sm')}</button></div>
      <b>${title}</b>
      <div class="btn-group"><button class="btn sm ${view === 'week' ? 'active' : ''}" data-view="week">Tuần</button><button class="btn sm ${view === 'month' ? 'active' : ''}" data-view="month">Tháng</button></div>
      <select data-f="department_id"><option value="">Tất cả phòng ban</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === dept ? raw('selected') : ''}>${d.name}</option>`)}</select>
      <label class="check"><input type="checkbox" data-pending ${q.pending === '0' ? '' : raw('checked')}> Hiện đơn chờ duyệt (trong phạm vi được xem)</label>
      <span class="ml-auto small muted">${data.items.length} buổi vắng mặt</span>
    </div>
    <div class="week-grid">${days.map((d) => {
      const dt = parseDate(d); const dow = dt.getDay();
      const off = dow === 0 || dow === 6 || hol.has(d);
      const items = byDate.get(d) || [];
      return html`<div class="week-day ${d === td ? 'today' : ''} ${off ? 'off' : ''}" style="${view === 'month' ? `min-height:110px;${dt.getMonth() !== month ? 'opacity:.5' : ''}` : ''}">
        <div class="wd-head">${WEEKDAYS[dow]} <span class="muted">${fmtDate(d).slice(0, 5)}</span>${hol.has(d) ? html`<div class="small text-danger">${hol.get(d)}</div>` : ''}</div>
        <div class="wd-body">${items.map(ev)}</div></div>`;
    })}</div>
    <p class="small muted mt">Màu xám: đơn đang chờ duyệt. Chỉ người có quyền xem đơn mới mở được chi tiết; lý do nghỉ không hiển thị trên lịch.</p>`);
  on(el, 'click', '[data-nav]', (e, b) => ctx.setQuery({ d: b.dataset.nav === '0' ? '' : shift(Number(b.dataset.nav)) }, { replace: true }));
  on(el, 'click', '[data-view]', (e, b) => ctx.setQuery({ view: b.dataset.view === 'week' ? '' : b.dataset.view }, { replace: true }));
  on(el, 'click', '[data-rid]', (e, t) => ctx.navigate(`/timeoff/${t.dataset.rid}`));
  $('[data-f=department_id]', el).addEventListener('change', (e) => ctx.setQuery({ department_id: e.target.value }, { replace: true }));
  $('[data-pending]', el).addEventListener('change', (e) => ctx.setQuery({ pending: e.target.checked ? '' : '0' }, { replace: true }));
  on(el, 'click', '[data-act=new]', async () => { const r = await openRequestForm(); if (r && r.id) ctx.navigate(`/timeoff/${r.id}`); });
}

// ------------------------------------------------------------------ Quỹ phép năm
async function balancesPage(el, ctx) {
  css();
  ctx.setTitle('Quỹ phép năm');
  const q = ctx.query;
  const year = Number(q.year) || Number(todayStr().slice(0, 4));
  const uid = Number(q.user_id) || store.me.id;
  const seeOthers = canAll() || store.me.managedDeptIds.length > 0;
  const [b, all, cfg] = await Promise.all([
    api.get('/timeoff/balances', { year, user_id: uid }),
    seeOthers ? api.get('/timeoff/balances/all', { year, department_id: q.department_id }) : null,
    isManage() ? api.get('/timeoff/settings') : null,
  ]);
  const years = []; for (let y = Number(todayStr().slice(0, 4)) + 1; y >= 2026 - 1; y--) years.push(y);
  el.innerHTML = String(html`${pageHead({
    crumbs: crumbs(), title: 'Quỹ phép năm', sub: 'BLLĐ 2019 Điều 113 (12 ngày/năm), Điều 114 (cứ đủ 05 năm làm việc được thêm 01 ngày)',
    actions: html`<select data-year style="width:auto">${years.map((y) => html`<option value="${y}" ${y === year ? raw('selected') : ''}>Năm ${y}</option>`)}</select>
      <a class="btn" href="#/timeoff/ledger${qs({ user_id: uid !== store.me.id ? uid : '', year })}">${icon('list', 'sm')} Sổ biến động</a>
      ${isManage() ? html`<button class="btn" data-act="settings">${icon('settings', 'sm')} Cấu hình</button>
        <button class="btn" data-act="accrue" title="Đồng bộ cấp phép đầu năm hoặc cộng dồn hằng tháng, ghi nhận phép tồn và nghỉ bù hết hạn">${icon('refresh', 'sm')} Chạy cấp, cộng dồn</button>
        <button class="btn" data-act="import" title="Dán bảng từ Excel để nhập / điều chỉnh quỹ phép hàng loạt">${icon('upload', 'sm')} Nhập từ Excel</button>
        <button class="btn" data-act="carry">${icon('refresh', 'sm')} Chuyển phép tồn sang năm ${year + 1}</button>` : ''}`,
  })}
  <div class="grid c2 mb"><div class="card card-body">
    <div class="row mb">${avatar(b.user_id, 'lg')}<div><h3 style="margin:0">${b.full_name}</h3><div class="small muted">Năm ${year}${b.joined_at ? `, vào làm ${fmtDate(b.joined_at)} (${b.serviceYears} năm tính đến 31/12)` : ', chưa cập nhật ngày vào làm (thâm niên = 0)'}</div></div>
      ${uid !== store.me.id ? html`<a class="btn sm ml-auto" href="#/timeoff/balances${qs({ year })}">Quỹ phép của tôi</a>` : ''}</div>
    <div class="detail-grid">
      <div class="k">Phép năm cơ bản</div><div>${fmtN(b.base)} ngày</div>
      <div class="k">Tăng theo thâm niên</div><div>+${fmtN(b.seniority)} ngày</div>
      ${b.months < 12 ? html`<div class="k">Số tháng làm việc trong năm</div><div>${b.months} tháng (tính theo tỷ lệ – NĐ 145/2020/NĐ-CP Điều 66)</div>` : ''}
      ${b.base_override !== null ? html`<div class="k">Số ngày phép (Phòng HCTH ấn định)</div><div>${fmtN(b.base_override)} ngày</div>` : ''}
      <div class="k">Phép năm được hưởng</div><div><b>${fmtN(b.annual_full ?? b.annual)}</b> ngày${b.accrual_mode === 'monthly' ? html`<div class="small muted">Cộng dồn hằng tháng: đã cộng <b>${fmtN(b.annual)}</b> ngày đến tháng này</div>` : ''}</div>
      <div class="k">Phép năm trước chuyển sang</div><div>${fmtN(b.carried_over)}${b.carry_expiry && b.carried_over ? html`<div class="small muted">Dùng cho ngày nghỉ đến hết ${fmtDate(b.carry_expiry)}, trừ trước phép năm ${year};
        đã dùng ${fmtN(b.carried_used)}${b.carry_expired ? html`, <span class="text-danger">hết hạn ${fmtN(b.carried_expired)} ngày</span>` : `, còn ${fmtN(b.carried_left)}`}</div>` : ''}</div>
      <div class="k">Điều chỉnh</div><div>${fmtN(b.adjustment)}${b.note ? html` <span class="small muted">(${b.note})</span>` : ''}</div>
      <div class="k">Tổng được nghỉ</div><div class="bold">${fmtN(b.total)} ngày</div>
      <div class="k">Đã nghỉ (đã duyệt)</div><div>${fmtN(b.used)}</div>
      <div class="k">Đang chờ duyệt</div><div>${fmtN(b.pending)}</div>
      <div class="k">Còn lại</div><div><b class="${b.remaining < 0 ? 'text-danger' : 'text-success'}" style="font-size:18px">${fmtN(b.remaining)}</b> ngày</div>
      ${b.available_after_expiry !== null && b.available_after_expiry !== undefined && b.carried_left > 0 ? html`<div class="k">Còn đăng ký sau ${fmtDate(b.carry_expiry)}</div>
        <div>${fmtN(b.available_after_expiry)} ngày <span class="small muted">(phép tồn chưa dùng hết hạn sau ngày này)</span></div>` : ''}
    </div></div>
    <div class="stack"><div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Đơn trừ phép năm ${year}</h3></div><div class="card-body tight">
      ${b.requests.length ? html`<div class="list">${b.requests.map((x) => html`<a class="list-item" href="#/timeoff/${x.id}"><div class="grow"><div class="title">${rangeText(x)}</div><div class="small muted">${x.type_name}
        ${x.allocation_text ? html`, trừ ${x.allocation_text}` : ''}</div></div>
        <b>${fmtN(x.days_in_year)}</b> ${statusBadge(STATUS, x.status)}</a>`)}</div>` : html`<div class="muted small" style="padding:10px 16px">Chưa có</div>`}</div></div>
      ${compCard(b, uid)}
      <div class="card"><div class="card-head">${icon('pie-chart', 'sm')}<h3>Ngày nghỉ / vắng mặt đã duyệt theo loại (${year})</h3></div><div class="card-body">
        ${b.by_type.length ? b.by_type.map((x) => html`<div class="row small" style="padding:2px 0"><span>${x.type_name}</span><b class="ml-auto">${fmtN(x.days)}</b></div>`) : html`<span class="muted small">Chưa có</span>`}</div></div></div></div>
  ${all ? html`<div class="card"><div class="card-head">${icon('users', 'sm')}<h3>Quỹ phép năm ${year} ${canAll() ? 'toàn cơ quan' : 'phòng tôi quản lý'}</h3>
      <div class="actions"><select data-f="department_id" style="width:auto"><option value="">Tất cả phòng</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === q.department_id ? raw('selected') : ''}>${d.name}</option>`)}</select>
      <button class="btn sm" data-act="csv">${icon('download', 'sm')} Xuất Excel</button></div></div>
    <div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Vào làm</th><th class="num">Cơ bản</th><th class="num">Thâm niên</th><th class="num">Được hưởng</th><th class="num">Năm trước</th><th class="num">Điều chỉnh</th><th class="num">Tổng</th><th class="num">Đã nghỉ</th><th class="num">Chờ duyệt</th><th class="num">Còn lại</th><th class="num" title="Quỹ nghỉ bù còn dùng được (ngày)">Nghỉ bù</th><th></th></tr></thead>
    <tbody>${all.rows.map((x) => html`<tr><td><a href="#/timeoff/balances${qs({ year, user_id: x.user_id })}">${x.full_name}</a></td><td class="small">${x.department_name || ''}</td><td class="small">${fmtDate(x.joined_at) || html`<span class="muted">—</span>`}</td>
      <td class="num">${fmtN(x.base)}</td><td class="num">${fmtN(x.seniority)}</td><td class="num">${fmtN(x.annual)}</td><td class="num">${fmtN(x.carried_over)}</td><td class="num">${fmtN(x.adjustment)}</td>
      <td class="num bold">${fmtN(x.total)}</td><td class="num">${fmtN(x.used)}</td><td class="num">${fmtN(x.pending)}</td><td class="num bold ${x.remaining < 0 ? 'text-danger' : ''}">${fmtN(x.remaining)}</td>
      <td class="num">${x.comp_available ? fmtN(x.comp_available) : ''}</td>
      <td>${all.can_edit ? html`<button class="btn xs" data-edit="${x.user_id}">${icon('edit', 'sm')} Điều chỉnh</button>` : ''}</td></tr>`)}</tbody></table></div></div>` : ''}`);
  $('[data-year]', el).addEventListener('change', (e) => ctx.setQuery({ year: e.target.value }, { replace: true }));
  const df = $('[data-f=department_id]', el); if (df) df.addEventListener('change', () => ctx.setQuery({ department_id: df.value }, { replace: true }));
  on(el, 'click', '[data-act=csv]', () => download(`/api/timeoff/balances/all${qs({ year, department_id: q.department_id, format: 'xlsx' })}`));
  bindComp(el, b, uid, () => ctx.setQuery({}, { replace: true }));
  on(el, 'click', '[data-act=accrue]', async () => {
    if (!(await confirmDialog('Đồng bộ cấp phép năm (hoặc cộng dồn đến tháng hiện tại) cho toàn cơ quan và ghi nhận phép tồn, nghỉ bù hết hạn vào sổ biến động?', { okText: 'Thực hiện' }))) return;
    try { const r = await api.post('/timeoff/balances/accrue'); toast(`Đã ${r.mode === 'monthly' ? 'cộng dồn' : 'cấp'} phép năm ${r.year}: ${r.changed} người có biến động${r.expired ? `, ${r.expired} khoản hết hạn` : ''}`, 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-edit]', async (e, t) => {
    const x = all.rows.find((r) => String(r.user_id) === t.dataset.edit);
    const res = await formModal({
      title: `Điều chỉnh quỹ phép ${year} – ${x.full_name}`, size: 'sm',
      intro: html`<div class="small muted">Tự tính: ${fmtN(x.base)} + ${fmtN(x.seniority)} thâm niên${x.months < 12 ? ` (theo tỷ lệ ${x.months} tháng)` : ''} = ${fmtN(x.months < 12 ? Math.round(((x.base + x.seniority) * x.months) / 12) : x.base + x.seniority)} ngày. Ngày vào làm cập nhật tại Hồ sơ nhân sự / Quản trị tài khoản.</div>`,
      values: { base_override: x.base_override, carried_over: x.carried_over, adjustment: x.adjustment, note: x.note },
      fields: [
        { name: 'base_override', label: 'Ấn định số ngày phép năm (để trống = tự tính)', type: 'number', step: 0.5, min: 0, full: true },
        { name: 'carried_over', label: 'Phép năm trước chuyển sang', type: 'number', step: 0.5, min: 0, full: true },
        { name: 'adjustment', label: 'Điều chỉnh (+/−)', type: 'number', step: 0.5, full: true },
        { name: 'note', label: 'Ghi chú / căn cứ', type: 'textarea', rows: 2 },
      ],
      onSubmit: (v) => api.put(`/timeoff/balances/${x.user_id}`, { year, ...v, carried_over: v.carried_over ?? 0, adjustment: v.adjustment ?? 0 }),
    });
    if (res) { toast('Đã cập nhật quỹ phép', 'success'); ctx.setQuery({}, { replace: true }); }
  });
  on(el, 'click', '[data-act=carry]', async () => {
    const res = await formModal({
      title: `Chuyển phép còn lại năm ${year} sang năm ${year + 1}`, size: 'sm',
      intro: html`<div class="small">Số ngày phép còn lại (không âm) của từng người năm ${year} sẽ được ghi vào “Phép năm trước chuyển sang” của năm ${year + 1} (ghi đè giá trị cũ), mỗi biến động ghi vào sổ biến động phép.</div>`,
      values: { max_days: cfg && cfg.carry_max !== null && cfg.carry_max !== '' ? cfg.carry_max : null },
      fields: [{ name: 'max_days', label: 'Trần phép tồn mỗi người (để trống: theo cấu hình; cấu hình trống thì không giới hạn)', type: 'number', step: 0.5, min: 0, full: true }],
      submitText: 'Thực hiện', onSubmit: (v) => api.post('/timeoff/balances/carry-over', { from_year: year, max_days: v.max_days }),
    });
    if (res) toast(`Đã chuyển phép cho ${res.count} người${res.capped ? `, ${res.capped} người bị cắt theo trần ${fmtN(res.max_days)} ngày` : ''}`, 'success');
  });
  on(el, 'click', '[data-act=settings]', async () => {
    const order = cfg.deduct_order || ['carried', 'annual', 'comp'];
    const fundOpts = [{ value: '', label: 'Không dùng' }, ...Object.entries(FUNDS).map(([value, label]) => ({ value, label }))];
    const res = await formModal({
      title: 'Cấu hình nghỉ phép', size: 'lg', values: { ...cfg, order_1: order[0] || '', order_2: order[1] || '', order_3: order[2] || '' },
      fields: [
        { type: 'section', label: 'Phép năm' },
        { name: 'annual_base', label: 'Số ngày phép năm cơ bản', type: 'number', min: 0, required: true, full: true, help: 'BLLĐ 2019 Điều 113 khoản 1.a: 12 ngày (điều kiện bình thường)' },
        { name: 'seniority_step_years', label: 'Số năm làm việc để tăng 01 ngày phép', type: 'number', min: 0, required: true, full: true, help: 'BLLĐ 2019 Điều 114: cứ đủ 05 năm' },
        { name: 'urgent_late_days', label: 'Hạn hoàn thiện đơn nghỉ đột xuất (ngày làm việc kể từ ngày trở lại)', type: 'number', min: 0, required: true, full: true, help: 'QĐ 09/QĐ-BQLDA-HCTH Điều 4 khoản 1.a(ii): chậm nhất 03 ngày làm việc' },
        { name: 'carry_expiry', label: 'Hạn dùng phép tồn năm trước (ngày/tháng)', placeholder: 'VD: 31/03', full: true,
          help: 'Phép tồn năm trước chỉ dùng cho ngày nghỉ đến hết ngày này của năm; quá hạn chưa dùng hết thì hết hiệu lực. Để trống: không giới hạn.' },
        { name: 'accrual_mode', label: 'Chính sách cấp phép năm', type: 'select', required: true, full: true,
          options: [{ value: 'annual', label: 'Cấp đủ số ngày ngay từ đầu năm' }, { value: 'monthly', label: 'Cộng dồn hằng tháng (1/12 số ngày, vào ngày 01 mỗi tháng)' }],
          help: 'Cộng dồn: tác vụ ngày 01 hằng tháng ghi nhật ký; chỉ dùng được số ngày đã cộng. BLLĐ 2019 Điều 113; Phòng HCTH xác nhận chính sách áp dụng.' },
        { name: 'carry_max', label: 'Trần phép tồn chuyển sang năm sau (ngày)', type: 'number', min: 0, step: 0.5, full: true, help: 'Để trống: không giới hạn. Dùng khi chuyển phép tồn cuối năm.' },
        { type: 'section', label: 'Thứ tự trừ quỹ khi đơn trừ quỹ phép (VD: Nghỉ phép năm)' },
        { name: 'order_1', label: 'Trừ trước', type: 'select', required: true, options: fundOpts.slice(1) },
        { name: 'order_2', label: 'Trừ tiếp', type: 'select', options: fundOpts, placeholder: 'Không dùng' },
        { name: 'order_3', label: 'Trừ sau cùng', type: 'select', options: fundOpts, placeholder: 'Không dùng' },
        { name: 'comp_expiry_months', label: 'Hạn dùng nghỉ bù (tháng, tính từ ngày làm thêm)', type: 'number', min: 0, max: 60, required: true, help: '0: không giới hạn. Loại “Nghỉ bù” chỉ trừ quỹ nghỉ bù.' },
        { type: 'section', label: 'Nghỉ theo giờ' },
        { name: 'hours_per_day', label: 'Số giờ chuẩn mỗi ngày', type: 'number', min: 1, max: 24, step: 0.5, required: true, help: 'Quy đổi giờ sang ngày; Nội quy Điều 3: 8 giờ/ngày' },
        { name: 'hour_rounding', label: 'Làm tròn lên theo bước', type: 'select', required: true, options: [{ value: '15', label: '15 phút' }, { value: '30', label: '30 phút' }, { value: '60', label: '60 phút' }, { value: '0', label: 'Không làm tròn' }] },
        { name: 'work_start', label: 'Giờ bắt đầu làm việc', type: 'time', required: true }, { name: 'work_end', label: 'Giờ kết thúc làm việc', type: 'time', required: true },
        { name: 'break_start', label: 'Nghỉ trưa từ', type: 'time', required: true }, { name: 'break_end', label: 'Nghỉ trưa đến', type: 'time', required: true },
      ],
      onSubmit: (v) => {
        const deduct = [v.order_1, v.order_2, v.order_3].filter(Boolean);
        const body = { ...v, carry_expiry: v.carry_expiry || '', hour_rounding: Number(v.hour_rounding), deduct_order: [...new Set(deduct)], carry_max: v.carry_max === null || v.carry_max === '' ? null : v.carry_max };
        delete body.order_1; delete body.order_2; delete body.order_3; delete body.funds;
        return api.put('/timeoff/settings', body);
      },
    });
    if (res) { toast(res.accrual ? `Đã lưu cấu hình; đồng bộ phép năm ${res.accrual.year}: ${res.accrual.changed} người` : 'Đã lưu cấu hình', 'success'); ctx.setQuery({}, { replace: true }); }
  });
  on(el, 'click', '[data-act=import]', async () => { if (await importBalances(year)) ctx.setQuery({}, { replace: true }); });
}

/**
 * Nhập / điều chỉnh quỹ phép bằng cách dán bảng từ Excel (các cột tách bằng Tab), có bước xem trước.
 * Có dòng tiêu đề: Tên đăng nhập, Họ và tên, Phép năm (ấn định), Phép tồn năm trước, Điều chỉnh, Ghi chú (thứ tự tùy ý).
 * Không có tiêu đề: tên đăng nhập, số ngày, ghi chú — số ngày ghi vào cột chọn ở mục “Cột số ngày”.
 */
async function importBalances(year) {
  let preview = null;
  const sample = 'Tên đăng nhập\tHọ và tên\tPhép tồn năm trước\tĐiều chỉnh\tGhi chú\nnguyenvana\tNguyễn Văn A\t2,5\t0\tChuyển từ năm trước';
  const res = await formModal({
    title: `Nhập quỹ phép năm ${year} từ Excel`, size: 'lg', submitText: 'Xem trước',
    intro: html`<div class="small muted">Chọn vùng dữ liệu trong Excel (kể cả dòng tiêu đề nếu có), sao chép rồi dán vào ô dưới.
      Có tiêu đề: nhận các cột “Tên đăng nhập”, “Họ và tên” (để đối chiếu), “Phép năm”, “Phép tồn năm trước”, “Điều chỉnh”, “Ghi chú”.
      Không có tiêu đề: cột 1 tên đăng nhập, cột 2 số ngày (ghi vào cột chọn bên dưới), cột 3 ghi chú. Số thập phân dùng dấu phẩy, ví dụ 1,5.</div>`,
    values: { year, target: 'carried_over', mode: 'set' },
    fields: [
      { name: 'year', label: 'Năm', type: 'number', required: true, min: 2000 },
      { name: 'target', label: 'Cột số ngày (khi không có tiêu đề)', type: 'select', required: true, options: [
        { value: 'carried_over', label: 'Phép tồn năm trước chuyển sang' }, { value: 'adjustment', label: 'Điều chỉnh (+/−)' }, { value: 'base_override', label: 'Ấn định số ngày phép năm' }] },
      { name: 'mode', label: 'Cách cập nhật', type: 'radio', required: true, options: [{ value: 'set', label: 'Ghi đè giá trị hiện có' }, { value: 'add', label: 'Cộng thêm vào giá trị hiện có (phép tồn, điều chỉnh)' }] },
      { name: 'text', label: 'Dữ liệu dán từ Excel', type: 'textarea', rows: 10, required: true, placeholder: sample },
    ],
    onSubmit: async (v) => {
      preview = await api.post('/timeoff/balances/import', { year: Number(v.year), text: v.text, target: v.target, mode: v.mode, apply: false });
      return { ...v, year: Number(v.year) };
    },
  });
  if (!res || !preview) return false;
  const p = preview;
  return new Promise((resolve) => {
    const m = modal({
      title: `Xem trước: ${p.valid} dòng hợp lệ, ${p.invalid} dòng lỗi`, size: 'lg', onClose: () => resolve(false),
      body: html`<div class="small muted mb">${p.header ? 'Đọc theo dòng tiêu đề cột.' : 'Không có dòng tiêu đề: cột 2 là số ngày.'} ${p.mode === 'add' ? 'Cộng thêm vào giá trị hiện có.' : 'Ghi đè giá trị hiện có.'}
        Chỉ các dòng hợp lệ được cập nhật.</div>
        <div class="table-wrap" style="max-height:55vh;overflow:auto"><table class="table"><thead><tr><th>Dòng</th><th>Tài khoản</th><th class="num">Phép năm</th><th class="num">Phép tồn</th><th class="num">Điều chỉnh</th><th class="num">Tổng</th><th>Ghi chú, lỗi</th></tr></thead><tbody>
        ${p.rows.map((x) => html`<tr>${x.ok ? html`<td>${x.line}</td><td>${x.full_name}<div class="small muted">${x.username}</div></td>
          <td class="num">${x.after.base_override === null ? html`<span class="muted">tự tính</span>` : fmtN(x.after.base_override)}</td>
          <td class="num">${fmtN(x.before.carried_over)} <span class="muted">thành</span> <b>${fmtN(x.after.carried_over)}</b></td>
          <td class="num">${fmtN(x.before.adjustment)} <span class="muted">thành</span> <b>${fmtN(x.after.adjustment)}</b></td>
          <td class="num">${fmtN(x.before.total)} <span class="muted">thành</span> <b>${fmtN(x.after_total)}</b></td>
          <td class="small">${x.after.note || ''}${x.warning ? html`<div class="text-warning">${x.warning}</div>` : ''}</td>`
    : html`<td>${x.line}</td><td>${x.username || html`<span class="muted">—</span>`}</td><td colspan="4"></td><td class="small text-danger">${x.error}</td>`}</tr>`)}
        </tbody></table></div>`,
      footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-apply ${p.valid ? '' : raw('disabled')}>${icon('check', 'sm')} Cập nhật ${p.valid} người</button>`,
    });
    $('[data-apply]', m.el).addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        const r = await api.post('/timeoff/balances/import', { year: res.year, text: res.text, target: res.target, mode: res.mode, apply: true });
        toast(`Đã cập nhật quỹ phép cho ${r.valid} người`, 'success');
        resolve(true); m.close();
      } catch (err) { toastError(err); e.target.disabled = false; }
    });
  });
}

// ------------------------------------------------------------------ Báo cáo
async function reportPage(el, ctx) {
  css();
  ctx.setTitle('Báo cáo nghỉ phép – công tác');
  const q = ctx.query;
  const year = Number(q.year) || Number(todayStr().slice(0, 4));
  const month = q.month || '';
  const by = q.by === 'month' && !month ? 'month' : 'type';
  const data = await api.get('/timeoff/report', { year, month, department_id: q.department_id });
  const used = data.types.filter((t) => data.rows.some((r) => r.byType[t.code]));
  const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  const years = []; for (let y = Number(todayStr().slice(0, 4)) + 1; y >= 2025; y--) years.push(y);
  const sum = (fn) => data.rows.reduce((a, r) => a + (fn(r) || 0), 0);
  el.innerHTML = String(html`${pageHead({
    crumbs: crumbs(), title: 'Báo cáo nghỉ phép – công tác', sub: `Đơn đã duyệt, ${fmtDate(data.from)} – ${fmtDate(data.to)}, ${data.calendar_working_days} ngày làm việc trong kỳ`,
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel (người, tháng, loại)</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}
  <div class="filters">
    <select data-f="year">${years.map((y) => html`<option value="${y}" ${y === year ? raw('selected') : ''}>Năm ${y}</option>`)}</select>
    <select data-f="month"><option value="">Cả năm</option>${months.map((m) => html`<option value="${Number(m)}" ${String(Number(m)) === month ? raw('selected') : ''}>Tháng ${Number(m)}</option>`)}</select>
    <select data-f="department_id"><option value="">Tất cả phòng được xem</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === q.department_id ? raw('selected') : ''}>${d.name}</option>`)}</select>
    ${!month ? html`<div class="btn-group"><button class="btn sm ${by === 'type' ? 'active' : ''}" data-by="type">Theo loại</button><button class="btn sm ${by === 'month' ? 'active' : ''}" data-by="month">Theo tháng</button></div>` : ''}
  </div>
  <div class="grid c4 mb">
    <div class="card stat"><div class="ic">${icon('users')}</div><div><div class="val">${data.rows.length}</div><div class="lbl">Nhân sự trong phạm vi</div></div></div>
    <div class="card stat tone-orange"><div class="ic">${icon('umbrella')}</div><div><div class="val">${fmtN(sum((r) => r.nonWorking))}</div><div class="lbl">Ngày nghỉ (không tính ngày làm việc thực tế)</div></div></div>
    <div class="card stat tone-cyan"><div class="ic">${icon('briefcase')}</div><div><div class="val">${fmtN(sum((r) => r.business))}</div><div class="lbl">Ngày đi họp, công tác (tính ngày làm việc)</div></div></div>
    <div class="card stat tone-violet"><div class="ic">${icon('bar-chart')}</div><div><div class="val">${fmtN(sum((r) => r.total))}</div><div class="lbl">Tổng ngày vắng mặt</div></div></div>
  </div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th>
    ${by === 'type' ? used.map((t) => html`<th class="num" title="${t.name}">${t.code}</th>`) : months.map((m) => html`<th class="num">T${Number(m)}</th>`)}
    <th class="num">Nghỉ</th><th class="num">Công tác</th><th class="num">Tổng</th></tr></thead>
  <tbody>${data.rows.map((r) => html`<tr><td>${userCell(r.id)}</td><td class="small">${r.department_name || ''}</td>
    ${by === 'type' ? used.map((t) => html`<td class="num">${r.byType[t.code] ? fmtN(r.byType[t.code]) : ''}</td>`) : months.map((m) => html`<td class="num">${r.byMonth[m] ? fmtN(r.byMonth[m]) : ''}</td>`)}
    <td class="num">${r.nonWorking ? fmtN(r.nonWorking) : ''}</td><td class="num">${r.business ? fmtN(r.business) : ''}</td><td class="num bold">${r.total ? fmtN(r.total) : ''}</td></tr>`)}</tbody></table></div>
  ${by === 'type' && used.length ? html`<p class="small muted mt">${used.map((t) => `${t.code}: ${t.name}`).join(', ')}</p>` : ''}
  <p class="small muted">Ngày làm việc thực tế (Quy chế QĐ 09/QĐ-BQLDA-HCTH, Điều 9): KHÔNG tính ngày nghỉ phép năm, việc riêng, học tập trung không được phân công, thai sản, ốm đau; ngày đi họp, công tác ngoài cơ quan được tính.</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-by]', (e, b) => ctx.setQuery({ by: b.dataset.by === 'type' ? '' : b.dataset.by }, { replace: true }));
  on(el, 'click', '[data-act=csv]', () => download(`/api/timeoff/report${qs({ year, month, department_id: q.department_id, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ------------------------------------------------------------------ Loại nghỉ / vắng mặt
function typeFields() {
  return [
    { name: 'code', label: 'Mã loại', required: true, placeholder: 'VD: PN' },
    { name: 'name', label: 'Tên loại', required: true },
    { name: 'kind', label: 'Nhóm', type: 'select', required: true, options: [{ value: 'leave', label: 'Nghỉ' }, { value: 'business', label: 'Đi họp, công tác ngoài cơ quan' }] },
    { name: 'approver_rule', label: 'Người duyệt', type: 'select', required: true, options: Object.entries(RULES).map(([value, label]) => ({ value, label })) },
    { name: 'approver_user_id', label: 'Người duyệt chỉ định', type: 'user' },
    { name: 'advance_days', label: 'Số ngày làm việc phải nộp trước', type: 'number', min: 0, required: true },
    { name: 'late_policy', label: 'Nộp muộn hơn thời hạn', type: 'select', required: true, options: [{ value: 'block', label: 'Chặn, không cho nộp' }, { value: 'warn', label: 'Cho nộp, chỉ cảnh báo (ghi nhận nộp muộn)' }] },
    { name: 'max_days', label: 'Tối đa số ngày mỗi đơn (để trống: không giới hạn)', type: 'number', min: 0, step: 0.5 },
    { name: 'max_per_month', label: 'Tối đa số đơn mỗi tháng (để trống: không giới hạn)', type: 'number', min: 1, max: 100 },
    { name: 'color', label: 'Màu hiển thị', type: 'select', options: COLORS.map((c) => ({ value: c, label: COLOR_NAME[c] })) },
    { name: 'fund_mode', label: 'Trừ quỹ', type: 'select', required: true, options: Object.entries(FUND_MODES).map(([value, label]) => ({ value, label })) },
    { name: 'paid', label: 'Hưởng lương', type: 'checkbox', checkLabel: 'Có hưởng lương' },
    { name: 'allow_hourly', label: 'Nghỉ theo giờ', type: 'checkbox', checkLabel: 'Cho phép đăng ký nghỉ theo giờ trong ngày' },
    { name: 'counts_as_working', label: 'Ngày làm việc thực tế', type: 'checkbox', checkLabel: 'Được tính là ngày làm việc thực tế (QĐ 09 Điều 9)' },
    { name: 'require_attachment', label: 'Giấy tờ', type: 'checkbox', checkLabel: 'Bắt buộc đính kèm giấy tờ' },
    { name: 'allow_urgent', label: 'Đột xuất', type: 'checkbox', checkLabel: 'Cho phép nghỉ đột xuất, nộp đơn sau' },
    { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng' },
    { name: 'description', label: 'Mô tả, căn cứ', type: 'textarea', rows: 3 },
    { name: 'note', label: 'Ghi chú / lưu ý (hiển thị khi đăng ký)', type: 'textarea', rows: 2 },
  ];
}
async function typesPage(el, ctx) {
  css();
  ctx.setTitle('Loại nghỉ / vắng mặt');
  const rows = await api.get('/timeoff/types', { all: '1' });
  const yes = (v) => (v ? html`<span class="text-success">${icon('check', 'sm')}</span>` : html`<span class="muted">—</span>`);
  el.innerHTML = String(html`${pageHead({
    crumbs: crumbs(), title: 'Loại nghỉ / vắng mặt', sub: 'Cấu hình loại, thời hạn nộp trước, người duyệt, cách tính ngày làm việc thực tế',
    actions: isManage() ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Thêm loại</button>` : '',
  })}
  <div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Tên loại / căn cứ</th><th>Người duyệt</th><th class="center">Nộp trước (ngày LV)</th><th class="center">Hưởng lương</th><th>Trừ quỹ</th><th class="center">Theo giờ</th><th class="center">Tính NLVTT</th><th class="center">Cần giấy tờ</th><th class="center">Đột xuất</th><th></th></tr></thead>
  <tbody>${rows.map((t) => html`<tr style="${t.active ? '' : 'opacity:.55'}"><td>${badge(t.code, t.color || 'blue')}</td>
    <td style="max-width:460px"><div class="bold">${t.name}${t.active ? '' : html` ${badge('Ngừng sử dụng', 'gray')}`}</div>${t.description ? html`<div class="small muted">${t.description}</div>` : ''}${t.note ? html`<div class="small text-warning">${t.note}</div>` : ''}
      ${t.max_days || t.max_per_month ? html`<div class="small">${[t.max_days ? `Tối đa ${fmtN(t.max_days)} ngày/đơn` : '', t.max_per_month ? `tối đa ${t.max_per_month} đơn/tháng` : ''].filter(Boolean).join(', ')}</div>` : ''}</td>
    <td class="small">${t.approver_rule === 'user' ? `Chỉ định: ${t.approver_user_name || ''}` : RULES[t.approver_rule]}</td>
    <td class="center">${t.advance_days || '—'}${t.advance_days && t.late_policy === 'warn' ? html`<div class="small muted">muộn: cảnh báo</div>` : ''}</td><td class="center">${yes(t.paid)}</td>
    <td class="small">${t.fund_mode === 'pool' ? 'Quỹ phép' : t.fund_mode === 'comp' ? 'Nghỉ bù' : html`<span class="muted">Không</span>`}</td><td class="center">${yes(t.allow_hourly)}</td><td class="center">${yes(t.counts_as_working)}</td>
    <td class="center">${yes(t.require_attachment)}</td><td class="center">${yes(t.allow_urgent)}</td>
    <td class="nowrap">${isManage() ? html`<button class="btn xs" data-edit="${t.id}">${icon('edit', 'sm')} Sửa</button>` : ''}</td></tr>`)}</tbody></table></div>
  <p class="small muted mt">NLVTT: ngày làm việc thực tế (Quy chế đánh giá, xếp loại – QĐ 09/QĐ-BQLDA-HCTH, Điều 9) dùng cho đánh giá KPI và chi thu nhập tăng thêm.</p>`);
  const save = async (t) => {
    const vals = t ? { ...t, paid: !!t.paid, counts_as_working: !!t.counts_as_working, require_attachment: !!t.require_attachment, allow_urgent: !!t.allow_urgent, active: !!t.active, allow_hourly: !!t.allow_hourly, fund_mode: t.fund_mode || (t.deduct_annual ? 'pool' : 'none'), late_policy: t.late_policy || 'block' }
      : { kind: 'leave', approver_rule: 'duration', advance_days: 0, paid: true, allow_urgent: true, active: true, color: 'blue', fund_mode: 'none', late_policy: 'block', allow_hourly: false };
    const r = await formModal({
      title: t ? `Sửa loại: ${t.name}` : 'Thêm loại nghỉ / vắng mặt', size: 'lg', fields: typeFields(), values: vals,
      onChange: (v, form) => form.show('approver_user_id', v.approver_rule === 'user'),
      deleteText: t ? 'Xóa / ngừng sử dụng' : undefined,
      onDelete: t ? async () => {
        if (!(await confirmDialog(`Xóa loại “${t.name}”? Nếu đã có đơn sử dụng, loại sẽ chuyển sang ngừng sử dụng.`, { danger: true, okText: 'Đồng ý' }))) return false;
        const x = await api.del(`/timeoff/types/${t.id}`); toast(x.deactivated ? 'Đã chuyển sang ngừng sử dụng' : 'Đã xóa', 'success'); return true;
      } : undefined,
      onSubmit: (v) => {
        const body = { ...v, max_days: v.max_days || null, max_per_month: v.max_per_month || null, approver_user_id: v.approver_rule === 'user' ? v.approver_user_id : null };
        return t ? api.put(`/timeoff/types/${t.id}`, body) : api.post('/timeoff/types', body);
      },
    });
    if (r) { if (!r.deleted) toast('Đã lưu', 'success'); ctx.setQuery({}, { replace: true }); }
  };
  on(el, 'click', '[data-act=new]', () => save(null));
  on(el, 'click', '[data-edit]', (e, b) => save(rows.find((x) => String(x.id) === b.dataset.edit)));
}

// ------------------------------------------------------------------ Quỹ nghỉ bù (trên trang Quỹ phép)
function compCard(b, uid) {
  const c = b.comp;
  if (!c) return '';
  const grants = (c.grants || []).slice(0, 12);
  return html`<div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Quỹ nghỉ bù</h3>
      ${isManage() ? html`<div class="actions"><button class="btn sm" data-act="comp-add" data-uid="${uid}">${icon('plus', 'sm')} Cộng nghỉ bù</button></div>` : ''}</div>
    <div class="card-body"><div class="row wrap mb" style="gap:20px"><div><div class="small muted">Còn dùng được</div><div class="to-big">${fmtN(c.available)} ngày</div><div class="small muted">${fmtH(c.available_hours)}</div></div>
      <div><div class="small muted">Đã dùng</div><div class="bold">${fmtN(c.used)} ngày</div></div><div><div class="small muted">Chờ duyệt</div><div class="bold">${fmtN(c.pending)} ngày</div></div>
      ${c.expired ? html`<div><div class="small muted">Hết hạn chưa dùng</div><div class="bold text-danger">${fmtN(c.expired)} ngày</div></div>` : ''}</div>
      ${grants.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Ngày làm thêm</th><th>Nguồn</th><th class="num">Giờ</th><th class="num">Còn (ngày)</th><th>Hạn dùng</th><th></th></tr></thead>
        <tbody>${grants.map((g) => html`<tr style="${g.status !== 'active' || g.expired ? 'opacity:.6' : ''}"><td class="nowrap">${fmtDate(g.work_date)}</td>
          <td class="small">${g.source_type === 'overtime' ? html`<a href="#/attendance/requests?type=overtime&open=${g.source_id}">Làm thêm #${g.source_id}</a>` : 'Phòng HCTH cộng'}${g.note ? html`<div class="muted">${g.note}</div>` : ''}</td>
          <td class="num">${fmtN(g.hours)}</td><td class="num">${fmtN(Math.max(0, g.left))}</td>
          <td class="small nowrap">${g.status !== 'active' ? badge('Đã thu hồi', 'gray') : g.expired ? badge('Hết hạn', 'red') : (g.expires_on ? fmtDate(g.expires_on) : 'Không giới hạn')}</td>
          <td>${isManage() && g.status === 'active' && !g.expired && g.left > 0 ? html`<button class="btn xs" data-comp-revoke="${g.id}">Thu hồi</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="small muted">Chưa có giờ nghỉ bù. Giờ làm thêm được duyệt với hình thức nghỉ bù sẽ tự cộng vào đây.</div>`}</div></div>`;
}
function bindComp(el, b, uid, after) {
  on(el, 'click', '[data-act=comp-add]', async () => {
    const r = await formModal({
      title: `Cộng nghỉ bù cho ${b.full_name}`, size: 'sm', values: { work_date: todayStr() },
      intro: html`<div class="small muted">Dùng khi làm việc ngày nghỉ theo chỉ đạo nhưng chưa đăng ký làm thêm trên hệ thống. Giờ làm thêm đăng ký trên hệ thống được cộng tự động.</div>`,
      fields: [
        { name: 'work_date', label: 'Ngày làm việc phát sinh', type: 'date', required: true },
        { name: 'hours', label: 'Số giờ nghỉ bù', type: 'number', min: 0.25, step: 0.25, required: true },
        { name: 'note', label: 'Căn cứ, lý do', type: 'textarea', rows: 2, required: true },
      ],
      onSubmit: (v) => api.post('/timeoff/comp', { ...v, user_id: uid }),
    });
    if (r) { toast('Đã cộng nghỉ bù', 'success'); after(); }
  });
  on(el, 'click', '[data-comp-revoke]', async (e, t) => {
    const reason = await promptDialog({ title: 'Thu hồi khoản nghỉ bù', label: 'Lý do thu hồi (phần đã dùng được giữ nguyên)', required: true, multiline: true, okText: 'Thu hồi' });
    if (!reason) return;
    try { const r = await api.post(`/timeoff/comp/${t.dataset.compRevoke}/revoke`, { reason }); toast(`Đã thu hồi ${fmtN(r.revoked_days)} ngày nghỉ bù`, 'success'); after(); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Lịch tổng quan nhân sự theo ngày
async function overviewPage(el, ctx) {
  css();
  ctx.setTitle('Lịch tổng quan nhân sự');
  const q = ctx.query;
  const month = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? q.month : todayStr().slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`; const to = ymd(new Date(y, m, 0));
  const data = await api.get('/timeoff/overview', { from, to, department_id: q.department_id || '', q: q.q || '' });
  const td = todayStr();
  const byCell = new Map();
  for (const it of data.items) { const k = `${it.user_id}|${it.date}`; if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push(it); }
  const countDay = (d) => new Set(data.items.filter((x) => x.date === d && x.status === 'approved').map((x) => x.user_id)).size;
  const mShift = (n) => { const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const cell = (u, d) => {
    const items = byCell.get(`${u.id}|${d.date}`) || [];
    const cls = `${d.working ? '' : 'to-off'} ${d.date === td ? 'to-today' : ''}`;
    if (!items.length) return html`<td class="to-cell ${cls} ${data.can_create && d.working ? 'to-add' : ''}" data-add="${data.can_create && d.working ? `${u.id}|${d.date}` : ''}" title="${data.can_create && d.working ? 'Bấm để tạo hộ đơn cho ngày này' : ''}"></td>`;
    return html`<td class="to-cell ${cls}">${items.map((it) => html`<span class="to-chip ${it.color || (it.kind === 'business' ? 'blue' : 'orange')} ${it.status === 'pending' ? 'pending' : ''}" ${it.can_open ? raw(`data-rid="${Number(it.request_id)}"`) : ''}
      title="${it.type_name}${it.from_time ? `, ${it.from_time} đến ${it.to_time}` : it.part !== 'full' ? `, ${PART_SHORT[it.part]}` : ''}${it.status === 'pending' ? ', chờ duyệt' : ''}">${it.type_code}${it.from_time ? 'g' : it.part === 'am' ? 's' : it.part === 'pm' ? 'c' : ''}</span>`)}</td>`;
  };
  el.innerHTML = String(html`${pageHead({ crumbs: crumbs(), title: 'Lịch tổng quan nhân sự', sub: 'Nghỉ phép, nghỉ chế độ, công tác của từng người theo ngày; lý do nghỉ không hiển thị',
    actions: html`${data.can_create ? html`<button class="btn" data-act="bulk">${icon('users', 'sm')} Tạo hộ đơn</button>` : ''}<button class="btn primary" data-act="new">${icon('plus', 'sm')} Đăng ký nghỉ / công tác</button>` })}
    <div class="filters">
      <div class="btn-group"><button class="btn sm" data-month="${mShift(-1)}" title="Tháng trước">${icon('arrow-left', 'sm')}</button><button class="btn sm" data-month="">Tháng này</button><button class="btn sm" data-month="${mShift(1)}" title="Tháng sau">${icon('arrow-right', 'sm')}</button></div>
      <b>Tháng ${m}/${y}</b>
      <select data-f="department_id"><option value="">Tất cả phòng ban</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === String(q.department_id || '') ? raw('selected') : ''}>${d.name}</option>`)}</select>
      <input type="search" data-f="q" placeholder="Tìm tên…" value="${q.q || ''}">
      <span class="ml-auto small muted">${data.users.length} người</span></div>
    ${data.locked_months.length ? html`<div class="card card-body mb small to-note warn">${icon('lock', 'sm')} Tháng ${data.locked_months.map((x) => `${x.slice(5, 7)}/${x.slice(0, 4)}`).join(', ')} đã chốt bảng công: chỉ người có quyền mở khóa kỳ chốt công mới tạo được đơn.</div>` : ''}
    ${data.users.length ? html`<div class="table-wrap to-grid"><table class="table"><thead><tr><th class="to-name">Nhân sự</th>
        ${data.days.map((d) => html`<th class="center ${d.working ? '' : 'to-off'} ${d.date === td ? 'to-today' : ''}" title="${d.holiday || ''}">${Number(d.date.slice(8, 10))}<div class="to-dow">${DOW[d.dow]}</div></th>`)}</tr></thead>
      <tbody>${data.users.map((u) => html`<tr><td class="to-name">${userCell(u.id, u.department_name)}</td>${data.days.map((d) => cell(u, d))}</tr>`)}
        <tr class="to-sum"><td class="to-name small bold">Số người vắng (đã duyệt)</td>${data.days.map((d) => { const n = countDay(d.date); return html`<td class="center small ${n ? 'bold' : 'muted'}">${n || ''}</td>`; })}</tr></tbody></table></div>`
    : html`<div class="card">${empty('Không có nhân sự trong phạm vi lọc', 'users')}</div>`}
    <p class="small muted mt">Ký hiệu: mã loại nghỉ (PN, VR, NB, CT…); thêm “s”: buổi sáng, “c”: buổi chiều, “g”: nghỉ theo giờ. Ô viền nét đứt: đơn chờ duyệt (chỉ người được xem đơn mới thấy). Cột tô nền: ngày nghỉ, ngày lễ.
      ${data.can_create ? 'Bấm vào ô trống của ngày làm việc để tạo hộ đơn cho người đó.' : ''}</p>`);
  on(el, 'click', '[data-month]', (e, b) => ctx.setQuery({ month: b.dataset.month }, { replace: true }));
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-rid]', (e, t) => ctx.navigate(`/timeoff/${t.dataset.rid}`));
  on(el, 'click', '[data-add]', async (e, t) => {
    if (!t.dataset.add) return;
    const [uid, date] = t.dataset.add.split('|');
    const r = await openRequestForm({ onBehalf: true, values: { user_ids: [Number(uid)], from_date: date, to_date: date } });
    if (r) ctx.setQuery({}, { replace: true });
  });
  on(el, 'click', '[data-act=bulk]', async () => { if (await openRequestForm({ onBehalf: true })) ctx.setQuery({}, { replace: true }); });
  on(el, 'click', '[data-act=new]', async () => { if (await openRequestForm()) ctx.setQuery({}, { replace: true }); });
}

// ------------------------------------------------------------------ Sổ biến động phép
async function ledgerPage(el, ctx) {
  css();
  ctx.setTitle('Sổ biến động phép');
  const q = ctx.query;
  const year = Number(q.year) || Number(todayStr().slice(0, 4));
  const canReport = canAll() || store.me.managedDeptIds.length > 0;
  const tab = q.tab === 'report' && canReport ? 'report' : 'person';
  const uid = Number(q.user_id) || store.me.id;
  const years = []; for (let x = Number(todayStr().slice(0, 4)) + 1; x >= 2025; x--) years.push(x);
  const sign = (n) => html`<span class="${n < 0 ? 'text-danger' : 'text-success'} bold">${n > 0 ? '+' : ''}${fmtN(n)}</span>`;
  const tabsHtml = tabs([{ key: 'person', label: uid === store.me.id ? 'Biến động của tôi' : 'Biến động của một người', href: `#/timeoff/ledger${qs({ year, user_id: q.user_id })}` },
    canReport ? { key: 'report', label: 'Báo cáo biến động', href: `#/timeoff/ledger${qs({ tab: 'report', year })}` } : null].filter(Boolean), tab);
  const yearSel = html`<select data-f="year">${years.map((x) => html`<option value="${x}" ${x === year ? raw('selected') : ''}>Năm ${x}</option>`)}</select>`;
  if (tab === 'person') {
    const data = await api.get('/timeoff/ledger', { user_id: uid, year, fund: q.fund || '' });
    el.innerHTML = String(html`${pageHead({ crumbs: crumbs(), title: 'Sổ biến động phép', sub: `${data.full_name}: mỗi lần cấp, cộng dồn, trừ, hoàn, điều chỉnh, kết chuyển phép đều được ghi lại` })}
      ${tabsHtml}
      <div class="filters">${yearSel}
        <select data-f="fund"><option value="">Mọi quỹ</option>${Object.entries(data.funds).map(([k, l]) => html`<option value="${k}" ${q.fund === k ? raw('selected') : ''}>${l}</option>`)}</select>
        ${canReport ? html`<div style="min-width:240px" data-userpick></div>` : ''}
        <span class="ml-auto small muted">${data.rows.length} dòng</span></div>
      ${data.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời điểm</th><th>Quỹ</th><th>Biến động</th><th class="num">Số ngày</th><th>Nội dung, lý do</th><th>Người thực hiện</th></tr></thead>
        <tbody>${data.rows.map((x) => html`<tr><td class="nowrap small">${fmtDateTime(x.created_at)}</td><td>${x.fund_label}${x.fund !== 'comp' && x.year ? ` ${x.year}` : ''}</td><td>${x.kind_label}</td>
          <td class="num">${sign(x.days)}${x.hours ? html`<div class="small muted">${fmtNum(x.hours, 2)} giờ</div>` : ''}</td>
          <td class="small">${x.note || ''}${x.request_id ? html` <a href="#/timeoff/${x.request_id}">Đơn #${x.request_id}</a>` : ''}</td><td class="small">${x.actor_name || 'Hệ thống'}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty('Chưa có biến động nào', 'list')}</div>`}`);
    const host = $('[data-userpick]', el);
    if (host) {
      const w = userPicker(host, { value: q.user_id ? Number(q.user_id) : null, placeholder: 'Xem của người khác…' });
      host.addEventListener('change', () => ctx.setQuery({ user_id: w.getValue() || '' }, { replace: true }));
    }
  } else {
    const data = await api.get('/timeoff/ledger/report', { year, department_id: q.department_id || '', fund: q.fund || '', kind: q.kind || '' });
    const page = Math.max(1, Number(q.page) || 1); const size = 50;
    const rows = data.rows.slice((page - 1) * size, page * size);
    const pages = Math.max(1, Math.ceil(data.rows.length / size));
    el.innerHTML = String(html`${pageHead({ crumbs: crumbs(), title: 'Sổ biến động phép', sub: `Báo cáo biến động năm ${year}`,
      actions: html`<button class="btn primary" data-act="xlsx">${icon('download', 'sm')} Xuất Excel (tổng hợp và chi tiết)</button>` })}
      ${tabsHtml}
      <div class="filters">${yearSel}
        <select data-f="department_id"><option value="">Tất cả phòng được xem</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === String(q.department_id || '') ? raw('selected') : ''}>${d.name}</option>`)}</select>
        <select data-f="fund"><option value="">Mọi quỹ</option>${Object.entries(data.funds).map(([k, l]) => html`<option value="${k}" ${q.fund === k ? raw('selected') : ''}>${l}</option>`)}</select>
        <select data-f="kind"><option value="">Mọi loại biến động</option>${Object.entries(data.kinds).map(([k, l]) => html`<option value="${k}" ${q.kind === k ? raw('selected') : ''}>${l}</option>`)}</select>
        <span class="ml-auto small muted">${data.total} dòng</span></div>
      <div class="card mb"><div class="card-head">${icon('users', 'sm')}<h3>Tổng hợp theo người và quỹ</h3></div>
        ${data.summary.length ? html`<div class="table-wrap" style="border:0;max-height:340px;overflow:auto"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Quỹ</th><th class="num">Cộng</th><th class="num">Trừ</th><th class="num">Thuần</th></tr></thead>
          <tbody>${data.summary.map((x) => html`<tr><td><a href="#/timeoff/ledger${qs({ user_id: x.user_id, year })}">${x.full_name}</a></td><td class="small">${x.department_name || ''}</td><td>${x.fund_label}</td>
            <td class="num">${fmtN(x.plus)}</td><td class="num">${fmtN(x.minus)}</td><td class="num">${sign(x.net)}</td></tr>`)}</tbody></table></div>` : html`<div class="card-body">${empty('Không có biến động', 'list')}</div>`}</div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời điểm</th><th>Họ và tên</th><th>Quỹ</th><th>Biến động</th><th class="num">Số ngày</th><th>Nội dung</th><th>Người thực hiện</th></tr></thead>
        <tbody>${rows.map((x) => html`<tr><td class="nowrap small">${fmtDateTime(x.created_at)}</td><td>${x.full_name}</td><td class="small">${x.fund_label}</td><td class="small">${x.kind_label}</td>
          <td class="num">${sign(x.days)}</td><td class="small">${x.note || ''}</td><td class="small">${x.actor_name || 'Hệ thống'}</td></tr>`)}</tbody></table></div>
        <div class="pager"><span>${data.rows.length} dòng, trang ${page}/${pages}</span><button class="btn sm" data-page="${page - 1}" ${page <= 1 ? raw('disabled') : ''}>${icon('arrow-left', 'sm')}</button><button class="btn sm" data-page="${page + 1}" ${page >= pages ? raw('disabled') : ''}>${icon('arrow-right', 'sm')}</button></div>` : ''}`);
    on(el, 'click', '[data-page]', (e, b) => ctx.setQuery({ page: b.dataset.page }, { replace: true }));
    on(el, 'click', '[data-act=xlsx]', () => download(`/api/timeoff/ledger/report${qs({ year, department_id: q.department_id, fund: q.fund, kind: q.kind, format: 'xlsx' })}`));
  }
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value, page: '' }, { replace: true })));
}

// ------------------------------------------------------------------ Mẫu in đơn .docx
async function templatesPage(el, ctx) {
  css();
  ctx.setTitle('Mẫu in đơn');
  const [list, vars, types] = await Promise.all([api.get('/timeoff/templates', { all: isManage() ? '1' : '' }), api.get('/timeoff/templates/variables'), api.get('/timeoff/types', { all: '1' })]);
  const tname = (c) => (types.find((t) => t.code === c) || {}).name || c;
  el.innerHTML = String(html`${pageHead({ crumbs: crumbs(), title: 'Mẫu in đơn (Word)', sub: 'Phòng HCTH tải mẫu Word có biến; người dùng tải đơn của mình ra tệp .docx theo mẫu',
    actions: html`<button class="btn" data-act="sample">${icon('download', 'sm')} Tải mẫu gợi ý</button>${isManage() ? html`<button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm mẫu</button>` : ''}` })}
    <div class="card mb"><div class="card-head">${icon('file', 'sm')}<h3>Mẫu đang có</h3></div>
      ${list.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Tên mẫu</th><th>Áp dụng cho loại</th><th>Tệp</th><th class="num">Số biến</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>${list.map((t) => html`<tr><td class="bold">${t.name}${t.description ? html`<div class="small muted" style="font-weight:400">${t.description}</div>` : ''}</td>
          <td class="small">${t.type_codes.length ? t.type_codes.map(tname).join(', ') : 'Mọi loại'}</td>
          <td class="small">${t.file ? html`<a href="/api/files/${t.file.id}" target="_blank" rel="noopener">${t.file.original_name}</a>` : ''}</td><td class="num">${t.placeholders.length}</td>
          <td>${t.is_default ? badge('Mặc định', 'blue') : ''} ${t.active ? badge('Đang dùng', 'green') : badge('Ngừng', 'gray')}</td>
          <td class="nowrap">${isManage() ? html`<button class="btn xs" data-edit="${t.id}">${icon('edit', 'sm')} Sửa</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Chưa có mẫu nào; khi in sẽ dùng mẫu gợi ý của hệ thống', 'file')}</div>`}</div>
    <div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Danh sách biến dùng trong mẫu</h3></div><div class="card-body">
      <p class="small">${vars.syntax} Biến không có dữ liệu sẽ để trống. Có thể đặt biến ở thân văn bản, đầu trang, chân trang.</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Biến</th><th>Ý nghĩa</th><th>Ví dụ</th></tr></thead>
        <tbody>${vars.variables.map((v) => html`<tr><td class="nowrap"><code>{{${v.key}}}</code></td><td>${v.label}</td><td class="small muted">${v.example}</td></tr>`)}</tbody></table></div></div></div>`);
  on(el, 'click', '[data-act=sample]', () => download('/api/timeoff/templates/sample'));
  const typeOpts = types.filter((t) => t.active).map((t) => ({ value: t.code, label: `${t.code}, ${t.name}` }));
  const save = async (t) => {
    const r = await formModal({
      title: t ? `Sửa mẫu: ${t.name}` : 'Thêm mẫu in đơn', size: 'lg',
      intro: html`<div class="small muted">Soạn mẫu bằng Microsoft Word (.docx), chèn biến như {{ho_ten}}, {{tu_ngay}}; có thể bắt đầu từ “Tải mẫu gợi ý”. ${t ? 'Chọn tệp mới nếu muốn thay tệp mẫu.' : ''}</div>`,
      values: t ? { name: t.name, description: t.description, type_codes: t.type_codes, is_default: !!t.is_default, active: !!t.active } : { active: true, is_default: !list.length },
      fields: [
        { name: 'name', label: 'Tên mẫu', required: true, full: true },
        { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
        { name: 'type_codes', label: 'Áp dụng cho loại (không chọn: mọi loại)', type: 'checks', options: typeOpts },
        { name: 'file_ids', label: t ? 'Thay tệp mẫu (.docx)' : 'Tệp mẫu (.docx)', type: 'files', required: !t },
        { name: 'is_default', label: 'Mặc định', type: 'checkbox', checkLabel: 'Dùng mặc định khi loại đơn không có mẫu riêng' },
        { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng' },
      ],
      deleteText: 'Xóa mẫu',
      onDelete: t ? async () => { if (!(await confirmDialog(`Xóa mẫu “${t.name}”?`, { danger: true, okText: 'Xóa' }))) return false; await api.del(`/timeoff/templates/${t.id}`); toast('Đã xóa mẫu', 'success'); return true; } : undefined,
      onSubmit: async (v) => {
        const body = { name: v.name, description: v.description, type_codes: v.type_codes || [], is_default: !!v.is_default, active: !!v.active };
        if (v.file_ids && v.file_ids.length) body.file_id = v.file_ids[v.file_ids.length - 1];
        const x = t ? await api.put(`/timeoff/templates/${t.id}`, body) : await api.post('/timeoff/templates', body);
        if (x.unknown && x.unknown.length) toast(`Mẫu có biến chưa hỗ trợ (sẽ để trống): ${x.unknown.join(', ')}`, 'warning', 9000);
        return x;
      },
    });
    if (r) { if (!r.deleted) toast('Đã lưu mẫu', 'success'); ctx.setQuery({}, { replace: true }); }
  };
  on(el, 'click', '[data-act=add]', () => save(null));
  on(el, 'click', '[data-edit]', (e, b) => save(list.find((x) => String(x.id) === b.dataset.edit)));
}

export default {
  routes: [
    { path: '/timeoff', render: listPage },
    { path: '/timeoff/calendar', render: calendarPage },
    { path: '/timeoff/balances', render: balancesPage },
    { path: '/timeoff/report', render: reportPage },
    { path: '/timeoff/types', render: typesPage },
    { path: '/timeoff/overview', render: overviewPage },
    { path: '/timeoff/ledger', render: ledgerPage },
    { path: '/timeoff/templates', render: templatesPage },
    { path: '/timeoff/:id/print', render: printPage },
    { path: '/timeoff/:id', render: detailPage },
  ],
};
