// Giao diện module CHẤM CÔNG – PHÂN CA: chấm công của tôi (lịch tháng giờ VÀO/RA, nút Vào ca/Ra ca trên web),
// tự đề xuất chấm công, làm thêm giờ, đổi ca (đề xuất – phê duyệt), phân ca theo nhóm (lưới nhân sự × ngày, ca mẫu kéo thả,
// sao chép tuần, xuất bản), bảng công tháng (chốt, duyệt, xuất CSV), thiết lập (ca, nhóm, dải IP, nhập dữ liệu máy chấm công).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, modal,
  formModal, confirmDialog, promptDialog, dropdownMenu, toast, toastError, download, qs, todayStr, addDays, parseDate, ymd, fmtNum, WEEKDAYS, unaccent,
} from '../core/ui.js';
import { mountAttachments, historyTimeline } from '../core/components.js';

const REQ = { pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'green'], rejected: ['Không duyệt', 'red'], cancelled: ['Đã hủy', 'gray'] };
const DAY = {
  off: ['Nghỉ', 'gray'], holiday: ['Ngày lễ', 'red'], extra: ['Làm ngày nghỉ', 'violet'], leave: ['Nghỉ phép/chế độ', 'cyan'], business: ['Công tác', 'blue'],
  leave_business: ['Nghỉ/Công tác', 'cyan'], future: ['Chưa đến ca', 'gray'], ongoing: ['Đang trong ca', 'blue'], absent: ['Vắng không lý do', 'red'],
  incomplete: ['Thiếu giờ vào/ra', 'orange'], present: ['Đúng giờ', 'green'], late: ['Đi muộn', 'orange'], early: ['Về sớm', 'orange'], late_early: ['Đi muộn, về sớm', 'red'],
};
const SHEET = { open: ['Chưa chốt', 'gray'], locked: ['Đã chốt', 'orange'], approved: ['Đã duyệt', 'green'] };
const PART = { full: 'cả ngày', am: 'buổi sáng', pm: 'buổi chiều' };
const COLORS = ['blue', 'green', 'orange', 'red', 'gray', 'violet', 'cyan'];
const COLOR_NAME = { blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', red: 'Đỏ', gray: 'Xám', violet: 'Tím', cyan: 'Xanh ngọc' };
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const SRC = { web: 'Web', device: 'Máy chấm công', correction: 'Đề xuất đã duyệt' };
const hm = (ts) => (ts ? String(ts).slice(11, 16) : '');
const fmtN = (n) => fmtNum(n, 2);
const pad = (n) => String(n).padStart(2, '0');
const monthLabel = (m) => `Tháng ${Number(m.slice(5, 7))}/${m.slice(0, 4)}`;
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const validMonth = (m) => (/^\d{4}-\d{2}$/.test(String(m || '')) ? m : todayStr().slice(0, 7));
const mondayOf = (s) => { const d = parseDate(s); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return ymd(d); };
const shiftColor = (c) => (COLORS.includes(c) ? c : 'blue');
const lateBadge = (min, kind, excused) => (min ? badge(`${kind === 'early' ? 'Về sớm' : 'Muộn'} ${min}′${excused ? ', đã giải trình' : ''}`, excused ? 'gray' : (min >= 30 ? 'red' : 'orange')) : '');

async function meta() { return api.get('/attendance/meta'); }

function navTabs(m, active, counts = {}) {
  const approve = (counts.corrections_approve || 0) + (counts.overtime_approve || 0) + (counts.swaps_approve || 0);
  const items = [
    { key: 'my', label: 'Chấm công của tôi', href: '#/attendance', icon: 'clock' },
    { key: 'requests', label: 'Đề xuất – Phê duyệt', href: '#/attendance/requests', icon: 'send', count: approve || null },
    m.groups.length || m.perms.schedule ? { key: 'schedule', label: 'Phân ca', href: '#/attendance/schedule', icon: 'calendar' } : null,
    m.perms.timesheet ? { key: 'timesheet', label: 'Bảng công tháng', href: '#/attendance/timesheet', icon: 'grid' } : null,
    m.perms.manage ? { key: 'setup', label: 'Thiết lập', href: '#/attendance/setup', icon: 'settings' } : null,
  ].filter(Boolean);
  return tabs(items, active);
}
const head = (sub, actions = '') => pageHead({ title: 'Chấm công – Phân ca', sub, actions });
const monthNav = (month, extra = '') => html`<div class="btn-group"><button class="btn sm" data-month="${shiftMonth(month, -1)}" title="Tháng trước">${icon('chevron-left', 'sm')}</button>
  <button class="btn sm" data-month="${todayStr().slice(0, 7)}">Tháng này</button><button class="btn sm" data-month="${shiftMonth(month, 1)}" title="Tháng sau">${icon('chevron-right', 'sm')}</button></div>
  <b>${monthLabel(month)}</b>${extra}`;
const bindMonthNav = (el, ctx) => on(el, 'click', '[data-month]', (e, b) => ctx.setQuery({ month: b.dataset.month === todayStr().slice(0, 7) ? '' : b.dataset.month }, { replace: true }));

// ================================================================== BIỂU MẪU ĐỀ XUẤT
export async function openCorrectionForm({ date } = {}) {
  const m = await meta();
  return formModal({
    title: 'Tự đề xuất chấm công',
    intro: html`<div class="small muted">Dùng khi quên chấm công, máy chấm công lỗi/sai giờ hoặc đi công tác, làm việc ngoài cơ quan. Đề xuất gửi <b>Quản lý trực tiếp</b> duyệt;
      khi được duyệt, giờ vào/ra trong đề xuất thay dữ liệu chấm công của ngày đó và ngày này <b>không bị tính đi muộn/về sớm</b>.</div>`,
    fields: [
      { name: 'date', label: 'Ngày cần điều chỉnh', type: 'date', required: true, max: todayStr() },
      { name: 'kind', label: 'Loại đề xuất', type: 'select', required: true, options: Object.entries(m.corr_kinds).map(([value, label]) => ({ value, label })) },
      { name: 'check_in', label: 'Giờ vào thực tế', type: 'time', help: 'Để trống nếu không cần điều chỉnh' },
      { name: 'check_out', label: 'Giờ ra thực tế', type: 'time', help: 'Ca qua đêm: nhập giờ ra của sáng hôm sau' },
      { name: 'reason', label: 'Lý do / giải trình', type: 'textarea', rows: 3, required: true, placeholder: 'VD: Quên chấm công khi vào ca; đi họp tại UBND phường từ 07:30 theo giấy mời số…' },
      { name: 'file_ids', label: 'Minh chứng (giấy mời, lịch công tác…)', type: 'files' },
    ],
    values: { date: date || todayStr(), kind: 'forgot' },
    submitText: 'Gửi đề xuất',
    onSubmit: async (v) => {
      if (['forgot', 'wrong'].includes(v.kind) && !v.check_in && !v.check_out) throw new Error('Nhập giờ vào và/hoặc giờ ra thực tế');
      const r = await api.post('/attendance/corrections', v);
      toast(`Đã gửi đề xuất — người duyệt: ${r.approver_name}`, 'success');
      return r;
    },
  });
}

export async function openOvertimeForm({ date, user_id } = {}) {
  const canOthers = store.can('attendance.manage') || (store.me.managedDeptIds || []).length > 0 || (store.me.directReportIds || []).length > 0;
  let seq = 0;
  return formModal({
    title: 'Đăng ký làm thêm giờ',
    intro: html`<div class="small muted">Đăng ký gửi <b>Quản lý trực tiếp</b> duyệt. Hệ thống cảnh báo khi vượt giới hạn làm thêm theo NĐ 145/2020/NĐ-CP (Điều 60):
      không quá 40 giờ/tháng, 200 giờ/năm, tổng giờ làm bình thường + làm thêm không quá 12 giờ/ngày.</div>`,
    fields: [
      canOthers ? { name: 'user_id', label: 'Người làm thêm', type: 'user', placeholder: 'Để trống = bản thân tôi', full: true } : null,
      { name: 'date', label: 'Ngày làm thêm', type: 'date', required: true },
      { name: 'start_time', label: 'Từ giờ', type: 'time', required: true },
      { name: 'end_time', label: 'Đến giờ', type: 'time', required: true, help: 'Qua nửa đêm: giờ kết thúc nhỏ hơn giờ bắt đầu' },
      { name: 'reason', label: 'Lý do, nội dung công việc', type: 'textarea', rows: 3, required: true },
      { name: '_pv', type: 'html', html: html`<div data-otpv class="card card-body small"><span class="muted">Nhập ngày và khung giờ để xem số giờ, tổng giờ làm thêm tháng/năm…</span></div>` },
    ].filter(Boolean),
    values: { date: date || todayStr(), start_time: '17:30', end_time: '20:30', user_id: user_id || null },
    submitText: 'Gửi đăng ký',
    onChange: async (v, form) => {
      const box = $('[data-otpv]', form.container);
      if (!box || !v.date || !v.start_time || !v.end_time) return;
      const my = ++seq;
      try {
        const p = await api.get('/attendance/overtime/preview', { date: v.date, start_time: v.start_time, end_time: v.end_time, user_id: v.user_id || '' });
        if (my !== seq) return;
        box.innerHTML = String(html`<div><b>${fmtN(p.hours)} giờ</b> làm thêm, tổng tháng ${fmtN(p.month)}/${p.limits.month} giờ, tổng năm ${fmtN(p.year)}/${p.limits.year} giờ, cả ngày ${fmtN(p.day)} giờ</div>
          ${p.warnings.length ? html`<div class="text-danger mt">${p.warnings.map((w) => html`<div>⚠ ${w}</div>`)}</div>` : html`<div class="text-success mt">Trong giới hạn cho phép</div>`}`);
      } catch (e) { if (my === seq) box.innerHTML = String(html`<span class="text-danger">${e.message}</span>`); }
    },
    onSubmit: async (v) => {
      const r = await api.post('/attendance/overtime', { ...v, user_id: v.user_id || undefined });
      toast(r.warnings.length ? `Đã gửi đăng ký (${fmtN(r.hours)} giờ) — CẢNH BÁO: ${r.warnings[0]}` : `Đã gửi đăng ký làm thêm ${fmtN(r.hours)} giờ`, r.warnings.length ? 'warning' : 'success', r.warnings.length ? 9000 : 3800);
      return r;
    },
  });
}

async function openSwapForm({ date } = {}) {
  const m = await meta();
  const mates = new Set(m.groups.flatMap((g) => g.member_ids));
  return formModal({
    title: 'Đề xuất đổi ca',
    intro: html`<div class="small muted">Đổi toàn bộ ô lịch của hai người trong ngày đổi ca (và ngày trả ca nếu có). Đề xuất gửi người phụ trách phân ca / quản lý trực tiếp duyệt; người được đề nghị đổi ca nhận thông báo và có thể từ chối.</div>`,
    fields: [
      { name: 'target_user_id', label: 'Đổi ca với', type: 'user', required: true, full: true, filter: (u) => u.id !== store.me.id && (!mates.size || mates.has(u.id)) },
      { name: 'date', label: 'Ngày đổi ca (ngày tôi có ca)', type: 'date', required: true, min: todayStr() },
      { name: 'target_date', label: 'Ngày trả ca (tùy chọn)', type: 'date', min: todayStr(), help: 'Để trống nếu hai người đổi ca trong cùng một ngày' },
      { name: 'reason', label: 'Lý do', type: 'textarea', rows: 3, required: true },
    ],
    values: { date: date || todayStr() },
    submitText: 'Gửi đề xuất',
    onSubmit: async (v) => { const r = await api.post('/attendance/swaps', v); toast('Đã gửi đề xuất đổi ca', 'success'); return r; },
  });
}

// ================================================================== CHI TIẾT NGÀY
function dayModal(d, { own, locked, after }) {
  const leaves = d.leaves || [];
  const md = modal({
    title: `${WEEKDAYS[parseDate(d.date).getDay()]}, ${fmtDate(d.date)}`, size: 'lg',
    body: html`<div class="detail-grid">
      <div class="k">Trạng thái</div><div>${statusBadge(DAY, d.status)} ${d.excused && (d.late_minutes || d.early_minutes) ? badge('Không tính vi phạm', 'gray') : ''}</div>
      <div class="k">Ca làm việc</div><div>${d.shift ? html`${badge(d.shift.code, shiftColor(d.shift.color))} ${d.shift.name}, ${d.shift.start_time}–${d.shift.end_time}${d.source === 'schedule' ? html` <span class="small muted">(theo lịch phân ca${d.schedule_status === 'published' ? '' : ' — bản nháp'})</span>` : html` <span class="small muted">(mặc định)</span>`}` : (d.is_off ? 'Nghỉ theo lịch phân ca' : (d.holiday ? `Nghỉ lễ: ${d.holiday}` : 'Không có ca'))}</div>
      ${d.expected_start ? html`<div class="k">Giờ phải vào / ra</div><div>${hm(d.expected_start)} – ${hm(d.expected_end)}${d.expected_end && d.expected_end.slice(0, 10) !== d.date ? ' (hôm sau)' : ''}</div>` : ''}
      <div class="k">Giờ vào</div><div>${d.check_in ? html`<b>${hm(d.check_in)}</b>${d.check_in.slice(0, 10) !== d.date ? ` (${fmtDate(d.check_in)})` : ''} <span class="small muted">${SRC[d.in_source] || ''}</span> ${lateBadge(d.late_minutes, 'late', d.excused)}` : html`<span class="muted">—</span>`}</div>
      <div class="k">Giờ ra</div><div>${d.check_out ? html`<b>${hm(d.check_out)}</b>${d.check_out.slice(0, 10) !== d.date ? ` (${fmtDate(d.check_out)})` : ''} <span class="small muted">${SRC[d.out_source] || ''}</span> ${lateBadge(d.early_minutes, 'early', d.excused)}` : html`<span class="muted">—</span>`}</div>
      ${leaves.length ? html`<div class="k">Nghỉ phép / công tác</div><div>${leaves.map((l) => html`<div>${badge(l.type_name || l.type_code, l.kind === 'business' ? 'blue' : 'cyan')} ${PART[l.part]} ${l.request_id ? html`<a href="#/timeoff/${l.request_id}">Đơn #${l.request_id}</a>` : ''}</div>`)}</div>` : ''}
      <div class="k">Công</div><div>Chuẩn ${fmtN(d.units_expected)}, thực tế ${d.finalized ? fmtN(d.units_actual) : '—'}${d.units_leave ? `, nghỉ ${fmtN(d.units_leave)}` : ''}${d.units_business ? `, công tác ${fmtN(d.units_business)}` : ''}${d.units_absent ? `, vắng ${fmtN(d.units_absent)}` : ''}</div>
      ${d.ot_hours ? html`<div class="k">Làm thêm (đã duyệt)</div><div>${fmtN(d.ot_hours)} giờ</div>` : ''}
      ${d.correction_id ? html`<div class="k">Đề xuất chấm công</div><div><a href="#/attendance/requests?type=correction&open=${d.correction_id}">Đã duyệt (#${d.correction_id})</a></div>` : ''}
      ${d.pending_correction_id ? html`<div class="k">Đề xuất chờ duyệt</div><div><a href="#/attendance/requests?type=correction&open=${d.pending_correction_id}">#${d.pending_correction_id}</a></div>` : ''}
      <div class="k">Các lần chấm</div><div>${d.punches.length ? d.punches.map((p) => html`<span class="chip">${fmtDateTime(p.ts)}, ${SRC[p.source] || p.source}${p.kind ? `, ${p.kind === 'in' ? 'vào' : 'ra'}` : ''}</span> `) : html`<span class="muted">Không có</span>`}
        ${d.extra_punches && d.extra_punches.length ? html`<div class="small muted mt">Ngoài khung giờ ca: ${d.extra_punches.map((t) => fmtDateTime(t)).join(', ')}</div>` : ''}</div>
    </div>`,
    footer: html`${own && !locked && d.date <= todayStr() ? html`<button class="btn" data-corr>${icon('edit', 'sm')} Tự đề xuất chấm công</button>` : ''}
      ${own && !locked ? html`<button class="btn" data-ot>${icon('clock', 'sm')} Đăng ký làm thêm</button>` : ''}<button class="btn" data-close>Đóng</button>`,
  });
  const c = $('[data-corr]', md.el);
  if (c) c.addEventListener('click', async () => { md.close(); if (await openCorrectionForm({ date: d.date })) after(); });
  const o = $('[data-ot]', md.el);
  if (o) o.addEventListener('click', async () => { md.close(); if (await openOvertimeForm({ date: d.date })) after(); });
}

function dayCell(d, td) {
  const lv = d.leaves || [];
  return html`${d.shift ? html`<div class="row" style="gap:4px">${badge(d.shift.code, shiftColor(d.shift.color))}<span class="small muted">${d.shift.start_time}–${d.shift.end_time}</span></div>` : ''}
    ${d.check_in || d.check_out ? html`<div class="small"><b>${hm(d.check_in) || '--:--'}</b> → <b>${hm(d.check_out) || '--:--'}</b></div>` : ''}
    ${['off', 'future'].includes(d.status) && !lv.length ? '' : (['present', 'ongoing'].includes(d.status) ? '' : statusBadge(DAY, d.status))}
    ${lv.filter((l) => !['leave', 'business', 'leave_business'].includes(d.status)).map((l) => badge(`${l.type_code || 'P'} ${l.part === 'am' ? 'sáng' : l.part === 'pm' ? 'chiều' : ''}`, l.kind === 'business' ? 'blue' : 'cyan'))}
    ${['leave', 'business', 'leave_business'].includes(d.status) ? html`<div class="small">${lv.map((l) => l.type_name).filter((x, i, a) => a.indexOf(x) === i).join(', ')}</div>` : ''}
    ${lateBadge(d.late_minutes, 'late', d.excused)} ${d.finalized ? lateBadge(d.early_minutes, 'early', d.excused) : ''}
    ${d.correction_id ? badge('Đã điều chỉnh', 'violet') : ''}${d.pending_correction_id ? badge('Đề xuất chờ duyệt', 'gray') : ''}
    ${d.ot_hours ? badge(`+${fmtN(d.ot_hours)}h làm thêm`, 'violet') : ''}
    ${d.date === td && d.status === 'ongoing' && !d.check_in ? html`<div class="small text-danger">Chưa chấm công vào</div>` : ''}`;
}

// ================================================================== CHẤM CÔNG CỦA TÔI
async function myPage(el, ctx) {
  const q = ctx.query;
  const month = validMonth(q.month);
  const uid = q.user_id ? Number(q.user_id) : null;
  const [m, data, counts] = await Promise.all([meta(), api.get('/attendance/my', { month, user_id: uid || '' }), api.get('/attendance/counts')]);
  const own = data.user.id === store.me.id;
  ctx.setTitle(own ? 'Chấm công của tôi' : `Bảng công: ${data.user.full_name}`);
  const s = data.summary; const t = data.today; const td = todayStr();
  const first = `${month}-01`;
  const start = mondayOf(first);
  const last = data.to;
  const end = addDays(mondayOf(last), 6);
  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const cells = []; for (let d = start; d <= end; d = addDays(d, 1)) cells.push(d);
  const hasShiftGroup = m.groups.some((g) => g.member_ids.includes(store.me.id));
  const todayCard = () => {
    if (!t) return '';
    const d = t.day;
    const sh = d.shift;
    return html`<div class="card mb"><div class="card-body row wrap between" style="gap:16px">
      <div><div class="small muted">${WEEKDAYS[new Date().getDay()]}, ${fmtDate(td)}</div>
        <div style="font-size:18px;font-weight:700">${sh ? html`${sh.name} <span class="muted" style="font-weight:400">${sh.start_time}–${sh.end_time}${d.date !== td ? ` (ca ngày ${fmtDate(d.date)})` : ''}</span>` : 'Hôm nay không có ca làm việc'}</div>
        ${['leave', 'business', 'leave_business'].includes(d.status) ? html`<div>${statusBadge(DAY, d.status)}</div>` : ''}</div>
      <div class="row" style="gap:24px">
        <div><div class="small muted">Vào ca</div><div style="font-size:22px;font-weight:700">${hm(d.check_in) || '--:--'}</div>${lateBadge(d.late_minutes, 'late', d.excused)}</div>
        <div><div class="small muted">Ra ca</div><div style="font-size:22px;font-weight:700">${hm(d.check_out) || '--:--'}</div></div>
      </div>
      <div><div class="row"><button class="btn primary" data-punch="in" ${t.can_in && t.ip_allowed && !t.locked ? '' : raw('disabled')}>${icon('log-out', 'sm')} Vào ca</button>
        <button class="btn" data-punch="out" ${t.ip_allowed && !t.locked ? '' : raw('disabled')}>${icon('log-out', 'sm')} Ra ca</button></div>
        <div class="small mt ${t.ip_allowed ? 'muted' : 'text-danger'}">IP của bạn: ${t.ip} — ${t.ip_restricted ? (t.ip_allowed ? 'thuộc mạng cơ quan' : 'NGOÀI dải mạng cơ quan, không chấm công trên web được') : 'chưa giới hạn dải IP'}</div></div>
    </div></div>`;
  };
  const actions = own ? html`<button class="btn" data-act="corr">${icon('edit', 'sm')} Tự đề xuất chấm công</button>
    <button class="btn" data-act="ot">${icon('clock', 'sm')} Đăng ký làm thêm</button>
    ${hasShiftGroup ? html`<button class="btn" data-act="swap">${icon('refresh', 'sm')} Đề xuất đổi ca</button>` : ''}`
    : html`<a class="btn" href="#/attendance/timesheet${qs({ month: q.month })}">${icon('arrow-left', 'sm')} Bảng công tháng</a>`;
  el.innerHTML = String(html`${head(own ? 'Chấm công trên web, lịch làm việc, bảng công tháng của tôi' : `${data.user.full_name}, ${data.user.department_name || ''}`, actions)}
    ${navTabs(m, own ? 'my' : 'timesheet', counts)}
    ${todayCard()}
    <div class="grid c4 mb">
      <div class="card stat tone-green"><div class="ic">${icon('check')}</div><div><div class="val">${fmtN(s.units_actual)} / ${fmtN(s.units_standard)}</div><div class="lbl">Công thực tế / công chuẩn${s.units_business ? ` (gồm ${fmtN(s.units_business)} công tác)` : ''}</div></div></div>
      <div class="card stat tone-${s.viol_over30 ? 'red' : (s.viol_under30 ? 'orange' : 'green')}"><div class="ic">${icon('alert')}</div><div><div class="val">${s.viol_under30}, ${s.viol_over30}</div><div class="lbl">Đi muộn/về sớm &lt; 30′, ≥ 30′ (lần)${s.excused_count ? `, ${s.excused_count} lần đã giải trình` : ''}</div></div></div>
      <div class="card stat tone-cyan"><div class="ic">${icon('umbrella')}</div><div><div class="val">${fmtN(s.units_leave)}</div><div class="lbl">Nghỉ phép/chế độ (công)${s.absent_days ? html`, <span class="text-danger">vắng ${s.absent_days} ngày</span>` : ''}${s.incomplete ? html`, <span class="text-warning">thiếu chấm ${s.incomplete}</span>` : ''}</div></div></div>
      <div class="card stat tone-violet"><div class="ic">${icon('clock')}</div><div><div class="val">${fmtN(s.ot_hours)} giờ</div><div class="lbl">Làm thêm đã duyệt${s.ot_hours_pending ? `, ${fmtN(s.ot_hours_pending)} giờ chờ duyệt` : ''} (giới hạn ${m.limits.ot_month} giờ/tháng)</div></div></div>
    </div>
    ${s.demote_flag ? html`<div class="card card-body mb text-danger">${icon('alert', 'sm')} Đi muộn/về sớm từ 30 phút trở lên ${s.viol_over30} lần trong tháng — căn cứ HẠ 01 BẬC xếp loại chất lượng (QĐ 09/QĐ-BQLDA-HCTH, Hướng dẫn Điều 4 khoản 1.a(i)).</div>` : ''}
    <div class="filters">${monthNav(month, data.sheet ? html` ${statusBadge(SHEET, data.sheet.status)}` : '')}
      <span class="ml-auto small muted">Bấm vào một ngày để xem chi tiết các lần chấm công${own ? ', tự đề xuất chấm công' : ''}</span></div>
    <div class="week-grid">${[1, 2, 3, 4, 5, 6, 0].map((i) => html`<div class="small muted bold" style="padding:0 4px">${WEEKDAYS[i]}</div>`)}
      ${cells.map((dt) => {
        const d = byDate.get(dt);
        if (!d) return html`<div class="week-day off" style="min-height:96px;opacity:.35"><div class="wd-head">${fmtDate(dt).slice(0, 5)}</div></div>`;
        const off = !d.shift;
        return html`<div class="week-day ${dt === td ? 'today' : ''} ${off ? 'off' : ''}" style="min-height:118px;cursor:pointer" data-day="${dt}">
          <div class="wd-head">${Number(dt.slice(8, 10))}${d.holiday ? html` <span class="small text-danger">${d.holiday}</span>` : ''}</div>
          <div class="wd-body">${dayCell(d, td)}</div></div>`;
      })}</div>
    <p class="small muted mt">Giờ hành chính: Thứ Hai – Thứ Sáu, sáng 07:30–11:30, chiều 13:00–17:00 (Nội quy cơ quan, Điều 3). Đi muộn/về sớm dưới 30 phút trừ 1,0 điểm/lần, từ 30 phút trở lên trừ 2,0 điểm/lần;
      từ 05 lần/tháng (mỗi lần ≥ 30 phút) hạ 01 bậc xếp loại (QĐ 09, Hướng dẫn Điều 4.1.a(i)). Ngày có đơn nghỉ phép/công tác hoặc đề xuất chấm công đã duyệt không tính vi phạm.</p>`);
  bindMonthNav(el, ctx);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-day]', (e, b) => dayModal(byDate.get(b.dataset.day), { own, locked: data.locked, after: reload }));
  on(el, 'click', '[data-punch]', async (e, b) => {
    b.disabled = true;
    try { const r = await api.post('/attendance/punch', { kind: b.dataset.punch }); toast(r.message, r.day && r.day.late_minutes && b.dataset.punch === 'in' ? 'warning' : 'success', 6000); reload(); } catch (err) { toastError(err); b.disabled = false; }
  });
  on(el, 'click', '[data-act=corr]', async () => { if (await openCorrectionForm()) reload(); });
  on(el, 'click', '[data-act=ot]', async () => { if (await openOvertimeForm()) reload(); });
  on(el, 'click', '[data-act=swap]', async () => { if (await openSwapForm()) ctx.navigate('/attendance/requests?type=swap'); });
}

// ================================================================== ĐỀ XUẤT – PHÊ DUYỆT
const TYPES = { correction: 'Đề xuất chấm công', overtime: 'Làm thêm giờ', swap: 'Đổi ca' };
async function requestsPage(el, ctx) {
  ctx.setTitle('Đề xuất chấm công – Làm thêm – Đổi ca');
  const q = ctx.query;
  const type = TYPES[q.type] ? q.type : 'correction';
  const [m, counts] = await Promise.all([meta(), api.get('/attendance/counts')]);
  const approveN = { correction: counts.corrections_approve, overtime: counts.overtime_approve, swap: counts.swaps_approve };
  const scope = q.scope || (approveN[type] && !q.open ? 'approve' : 'mine');
  const canTeam = m.perms.timesheet || m.perms.view_all;
  const status = q.status === undefined ? (scope === 'approve' ? 'pending' : '') : q.status;
  const month = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? q.month : '';
  const path = { correction: '/attendance/corrections', overtime: '/attendance/overtime', swap: '/attendance/swaps' }[type];
  let rows = [];
  try { rows = await api.get(path, { scope: scope === 'team' ? 'all' : scope, status: type === 'swap' && scope === 'approve' ? '' : status, month }); } catch (e) { toastError(e); }
  const link = (patch) => `#/attendance/requests${qs({ type, scope, status: q.status, month: q.month, ...patch })}`;
  const table = () => {
    if (!rows.length) return html`<div class="card">${empty(scope === 'approve' ? 'Không có đề xuất nào chờ bạn duyệt' : 'Chưa có đề xuất nào', 'inbox')}</div>`;
    if (type === 'correction') {
      return html`<div class="table-wrap"><table class="table"><thead><tr><th>Người đề xuất</th><th>Ngày</th><th>Loại</th><th>Giờ vào/ra đề nghị</th><th>Lý do</th><th>Người duyệt</th><th>Trạng thái</th><th>Gửi lúc</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr class="clickable" data-open="${r.id}"><td>${userCell(r.user_id, r.department_name)}</td><td class="nowrap">${fmtDate(r.date)}</td><td class="small">${m.corr_kinds[r.kind] || r.kind}</td>
          <td class="nowrap">${r.check_in || '—'} → ${r.check_out || '—'}</td><td class="small ellipsis" style="max-width:280px">${r.reason}</td><td class="small">${r.approver_name || ''}</td><td>${statusBadge(REQ, r.status)}</td><td class="small muted nowrap">${relTime(r.created_at)}</td></tr>`)}</tbody></table></div>`;
    }
    if (type === 'overtime') {
      const tot = rows.filter((r) => r.status === 'approved').reduce((a, r) => a + Number(r.hours), 0);
      return html`<div class="table-wrap"><table class="table"><thead><tr><th>Người làm thêm</th><th>Ngày</th><th>Khung giờ</th><th class="num">Số giờ</th><th>Nội dung</th><th>Người duyệt</th><th>Trạng thái</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr class="clickable" data-open="${r.id}"><td>${userCell(r.user_id, r.department_name)}</td><td class="nowrap">${fmtDate(r.date)}</td><td class="nowrap">${r.start_time}–${r.end_time}</td>
          <td class="num bold">${fmtN(r.hours)}</td><td class="small">${r.reason}${r.warnings && r.warnings.length ? html`<div class="text-danger">⚠ ${r.warnings.length} cảnh báo vượt giới hạn</div>` : ''}</td><td class="small">${r.approver_name || ''}</td><td>${statusBadge(REQ, r.status)}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="3" class="bold">Tổng giờ đã duyệt (trong danh sách)</td><td class="num bold">${fmtN(tot)}</td><td colspan="3"></td></tr></tfoot></table></div>`;
    }
    return html`<div class="table-wrap"><table class="table"><thead><tr><th>Người đề xuất</th><th>Đổi với</th><th>Ngày đổi / trả ca</th><th>Ca hiện tại</th><th>Lý do</th><th>Người duyệt</th><th>Trạng thái</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="clickable" data-open="${r.id}"><td>${userCell(r.requester_id)}</td><td>${userCell(r.target_id)}</td><td class="nowrap">${fmtDate(r.date)}${r.target_date !== r.date ? html` / ${fmtDate(r.target_date)}` : ''}</td>
        <td class="small">${r.cells.map((c) => html`<div>${fmtDate(c.date).slice(0, 5)}: ${c.requester} ↔ ${c.target}</div>`)}</td><td class="small">${r.reason}</td><td class="small">${r.approver_name || ''}</td><td>${statusBadge(REQ, r.status)}</td></tr>`)}</tbody></table></div>`;
  };
  el.innerHTML = String(html`${head('Tự đề xuất chấm công, làm thêm giờ, đổi ca — Quản lý trực tiếp phê duyệt', html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} ${type === 'correction' ? 'Tự đề xuất chấm công' : type === 'overtime' ? 'Đăng ký làm thêm' : 'Đề xuất đổi ca'}</button>`)}
    ${navTabs(m, 'requests', counts)}
    <div class="filters">
      <div class="btn-group">${Object.entries(TYPES).map(([k, l]) => html`<a class="btn sm ${k === type ? 'active' : ''}" href="${link({ type: k, open: '' })}">${l}${approveN[k] ? html` <span class="badge orange">${approveN[k]}</span>` : ''}</a>`)}</div>
      <div class="btn-group"><a class="btn sm ${scope === 'mine' ? 'active' : ''}" href="${link({ scope: 'mine', status: undefined })}">Của tôi</a>
        <a class="btn sm ${scope === 'approve' ? 'active' : ''}" href="${link({ scope: 'approve', status: undefined })}">Chờ tôi duyệt</a>
        ${canTeam ? html`<a class="btn sm ${scope === 'team' ? 'active' : ''}" href="${link({ scope: 'team', status: undefined })}">${m.perms.view_all ? 'Toàn cơ quan' : 'Phòng/nhóm tôi'}</a>` : ''}</div>
      <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(REQ).map(([k, [l]]) => html`<option value="${k}" ${status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      ${type !== 'swap' ? html`<input type="month" data-f="month" value="${month}">` : ''}
      <span class="ml-auto small muted">${rows.length} đề xuất</span>
    </div>
    ${table()}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value || (i.dataset.f === 'status' ? 'all' : '') }, { replace: true })));
  const reload = () => ctx.setQuery({ open: '' }, { replace: true });
  const open = (id) => (type === 'correction' ? correctionDetail(id, reload) : type === 'overtime' ? overtimeDetail(id, reload) : swapDetail(id, reload));
  on(el, 'click', '[data-open]', (e, t) => open(Number(t.dataset.open)));
  on(el, 'click', '[data-act=new]', async () => {
    const r = type === 'correction' ? await openCorrectionForm() : type === 'overtime' ? await openOvertimeForm() : await openSwapForm();
    if (r) reload();
  });
  if (q.open) open(Number(q.open));
}

function decisionButtons(can) {
  return html`${can.cancel ? html`<button class="btn danger left" data-x="cancel">${icon('x', 'sm')} Hủy đề xuất</button>` : ''}
    ${can.decide ? html`<button class="btn" data-x="reject">${icon('x', 'sm')} Không duyệt</button><button class="btn primary" data-x="approve">${icon('check', 'sm')} Duyệt</button>` : ''}
    ${can.refuse ? html`<button class="btn" data-x="reject">${icon('x', 'sm')} Tôi không đồng ý đổi</button>` : ''}<button class="btn" data-close>Đóng</button>`;
}
function bindDecision(md, base, after, { confirmApprove } = {}) {
  on(md.el, 'click', '[data-x]', async (e, b) => {
    const act = b.dataset.x;
    try {
      if (act === 'approve') {
        if (confirmApprove && !(await confirmApprove())) return;
        const note = await promptDialog({ title: 'Duyệt đề xuất', label: 'Ý kiến (không bắt buộc)', multiline: true, okText: 'Duyệt' });
        if (note === null) return;
        const r = await api.post(`${base}/approve`, { note });
        toast(r.warnings && r.warnings.length ? `Đã duyệt — lưu ý: ${r.warnings[0]}` : 'Đã duyệt', r.warnings && r.warnings.length ? 'warning' : 'success');
      } else if (act === 'reject') {
        const reason = await promptDialog({ title: 'Không duyệt', label: 'Lý do', required: true, multiline: true, okText: 'Xác nhận' });
        if (!reason) return;
        await api.post(`${base}/reject`, { reason }); toast('Đã ghi nhận', 'success');
      } else if (act === 'cancel') {
        if (!(await confirmDialog('Hủy đề xuất này?', { danger: true, okText: 'Hủy đề xuất' }))) return;
        await api.post(`${base}/cancel`); toast('Đã hủy', 'success');
      }
      md.close(); after();
    } catch (err) { toastError(err); }
  });
}

async function correctionDetail(id, after) {
  let c;
  try { c = await api.get(`/attendance/corrections/${id}`); } catch (e) { toastError(e); return; }
  const d = c.day;
  const md = modal({
    title: `Đề xuất chấm công — ${c.full_name}`, size: 'lg',
    body: html`<div class="detail-grid mb">
      <div class="k">Ngày</div><div>${WEEKDAYS[parseDate(c.date).getDay()]}, ${fmtDate(c.date)}</div>
      <div class="k">Loại</div><div>${c.kind_label}</div>
      <div class="k">Giờ vào / ra đề nghị</div><div><b>${c.check_in || '—'}</b> → <b>${c.check_out || '—'}</b></div>
      <div class="k">Dữ liệu chấm công</div><div>${d ? html`${d.shift ? `${d.shift.name} ${d.shift.start_time}–${d.shift.end_time}, ` : ''}${d.punches.length ? d.punches.map((p) => fmtDateTime(p.ts)).join(', ') : 'không có lần chấm'} ${c.status === 'approved' ? badge('đã áp dụng điều chỉnh', 'violet') : ''}` : '—'}</div>
      <div class="k">Lý do / giải trình</div><div class="pre">${c.reason}</div>
      <div class="k">Người duyệt</div><div>${c.approver_name || '—'} <span class="small muted">(quản lý trực tiếp)</span></div>
      <div class="k">Trạng thái</div><div>${statusBadge(REQ, c.status)} ${c.decision_note ? html`<span class="small">${c.decision_note}</span>` : ''}</div>
    </div><div data-files></div><hr><div class="bold mb">${icon('clock', 'sm')} Lịch sử</div>${historyTimeline(c.history)}`,
    footer: decisionButtons(c.can),
  });
  mountAttachments($('[data-files]', md.el), { entity: 'attendance_correction', entityId: c.id, canUpload: c.user_id === store.me.id || c.approver_id === store.me.id, title: 'Minh chứng' });
  bindDecision(md, `/attendance/corrections/${c.id}`, after);
}

async function overtimeDetail(id, after) {
  let o;
  try { o = await api.get(`/attendance/overtime/${id}`); } catch (e) { toastError(e); return; }
  const warns = o.live ? o.live.warnings : o.warnings;
  const md = modal({
    title: `Làm thêm giờ — ${o.full_name}`, size: 'lg',
    body: html`<div class="detail-grid mb">
      <div class="k">Ngày</div><div>${WEEKDAYS[parseDate(o.date).getDay()]}, ${fmtDate(o.date)}</div>
      <div class="k">Khung giờ</div><div>${o.start_time}–${o.end_time}, <b>${fmtN(o.hours)} giờ</b></div>
      <div class="k">Nội dung công việc</div><div class="pre">${o.reason}</div>
      ${o.live ? html`<div class="k">Tổng nếu duyệt</div><div>Tháng ${fmtN(o.live.month)}/${o.live.limits.month} giờ, năm ${fmtN(o.live.year)}/${o.live.limits.year} giờ, cả ngày ${fmtN(o.live.day)} giờ</div>` : ''}
      <div class="k">Cảnh báo</div><div>${warns && warns.length ? warns.map((w) => html`<div class="text-danger">⚠ ${w}</div>`) : html`<span class="text-success">Trong giới hạn</span>`}</div>
      <div class="k">Người duyệt</div><div>${o.approver_name || '—'}</div>
      <div class="k">Trạng thái</div><div>${statusBadge(REQ, o.status)} ${o.decision_note ? html`<span class="small">${o.decision_note}</span>` : ''}</div>
    </div><div class="bold mb">${icon('clock', 'sm')} Lịch sử</div>${historyTimeline(o.history)}`,
    footer: decisionButtons(o.can),
  });
  bindDecision(md, `/attendance/overtime/${o.id}`, after, {
    confirmApprove: warns && warns.length ? () => confirmDialog(`Đăng ký này VƯỢT giới hạn làm thêm giờ:\n\n${warns.join('\n')}\n\nVẫn duyệt?`, { title: 'Cảnh báo vượt giới hạn', okText: 'Vẫn duyệt', danger: true }) : null,
  });
}

async function swapDetail(id, after) {
  let s;
  try { s = await api.get(`/attendance/swaps/${id}`); } catch (e) { toastError(e); return; }
  const md = modal({
    title: `Đổi ca — ${s.requester_name} ↔ ${s.target_name}`, size: 'lg',
    body: html`<div class="detail-grid mb">
      <div class="k">Ngày đổi ca</div><div>${fmtDate(s.date)}${s.target_date !== s.date ? html`, ngày trả ca ${fmtDate(s.target_date)}` : ''}</div>
      <div class="k">Lịch hiện tại</div><div>${s.cells.map((c) => html`<div>${fmtDate(c.date)}: <b>${s.requester_name}</b> ${c.requester} ↔ <b>${s.target_name}</b> ${c.target}</div>`)}</div>
      <div class="k">Lý do</div><div class="pre">${s.reason}</div>
      <div class="k">Người duyệt</div><div>${s.approver_name || '—'}</div>
      <div class="k">Trạng thái</div><div>${statusBadge(REQ, s.status)} ${s.decision_note ? html`<span class="small">${s.decision_note}</span>` : ''}</div>
    </div><div class="bold mb">${icon('clock', 'sm')} Lịch sử</div>${historyTimeline(s.history)}`,
    footer: decisionButtons({ ...s.can, refuse: s.status === 'pending' && s.target_id === store.me.id && !s.can.decide }),
  });
  bindDecision(md, `/attendance/swaps/${s.id}`, after);
}

// ================================================================== PHÂN CA
async function openGroupForm(g = null) {
  return formModal({
    title: g ? `Sửa nhóm phân ca: ${g.name}` : 'Tạo nhóm phân ca', size: 'lg',
    fields: [
      { name: 'name', label: 'Tên nhóm', required: true, full: true, placeholder: 'VD: Tổ Bảo vệ (lịch trực 24/24)' },
      { name: 'manager_id', label: 'Người phụ trách phân ca, duyệt đổi ca', type: 'user' },
      { name: 'schedule_only', label: 'Chế độ', type: 'checkbox', checkLabel: 'Chỉ làm việc theo lịch phân ca (không mặc định ca hành chính) — VD: bảo vệ trực 24/24' },
      { name: 'member_ids', label: 'Thành viên', type: 'users', required: true },
      { name: 'description', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    values: g ? { name: g.name, manager_id: g.manager_id, schedule_only: !!g.schedule_only, member_ids: g.member_ids, description: g.description } : { manager_id: store.me.id, schedule_only: false },
    onDelete: g ? async () => { if (!(await confirmDialog(`Xóa nhóm “${g.name}”? Lịch đã phân vẫn được giữ nguyên.`, { danger: true, okText: 'Xóa nhóm' }))) return false; await api.del(`/attendance/groups/${g.id}`); toast('Đã xóa nhóm', 'success'); return true; } : undefined,
    deleteText: 'Xóa nhóm',
    onSubmit: async (v) => (g ? api.put(`/attendance/groups/${g.id}`, v).then(() => ({ id: g.id })) : api.post('/attendance/groups', v)),
  });
}

async function schedulePage(el, ctx) {
  ctx.setTitle('Phân ca làm việc');
  const q = ctx.query;
  const [m, counts] = await Promise.all([meta(), api.get('/attendance/counts')]);
  const month = validMonth(q.month);
  if (!m.groups.length) {
    el.innerHTML = String(html`${head('Phân ca theo nhóm: lịch trực bảo vệ, ca kíp…', m.perms.schedule ? html`<button class="btn primary" data-act="newgroup">${icon('plus', 'sm')} Tạo nhóm phân ca</button>` : '')}
      ${navTabs(m, 'schedule', counts)}<div class="card">${empty(m.perms.schedule ? 'Chưa có nhóm phân ca — tạo nhóm (VD: Tổ Bảo vệ) để lập lịch làm việc' : 'Bạn không thuộc nhóm phân ca nào', 'calendar')}</div>`);
    on(el, 'click', '[data-act=newgroup]', async () => { const r = await openGroupForm(); if (r && r.id) ctx.setQuery({ group_id: r.id }, { replace: true }); });
    return;
  }
  const gid = Number(q.group_id) || m.groups[0].id;
  const data = await api.get('/attendance/schedule', { group_id: gid, month });
  const g = data.group;
  const shifts = data.shifts.filter((s) => s.active);
  const smap = new Map(data.shifts.map((s) => [s.id, s]));
  const cells = new Map(data.cells.map((c) => [`${c.user_id}|${c.date}`, c]));
  let brush = null;
  const editable = data.can_edit && !data.locked;
  const td = todayStr();
  const cellHtml = (uid, date) => {
    const c = cells.get(`${uid}|${date}`);
    if (!c) return '';
    if (c.is_off || !c.shift_id) return html`<span class="badge gray" title="Nghỉ">N</span>`;
    const s = smap.get(c.shift_id) || { code: '?', name: 'Ca đã xóa', color: 'gray' };
    return html`<span class="badge ${shiftColor(s.color)}" title="${s.name} ${s.label || ''}${c.status !== 'published' ? ' — chưa xuất bản' : ''}" style="${c.status !== 'published' ? 'outline:1px dashed currentColor;outline-offset:1px' : ''}">${s.code}</span>`;
  };
  const dayStyle = (d) => (d.holiday || d.dow === 0 ? 'background:var(--danger-50)' : (d.dow === 6 ? 'background:var(--surface-2)' : ''));
  const coverage = (date) => data.members.reduce((a, u) => { const c = cells.get(`${u.id}|${date}`); return a + (c && c.shift_id && !c.is_off ? 1 : 0); }, 0);
  const grid = () => html`<div class="table-wrap"><table class="table" style="font-size:12px"><thead><tr><th style="position:sticky;left:0;z-index:2;min-width:180px">Nhân sự</th>
      ${data.days.map((d) => html`<th class="center" style="padding:6px 2px;min-width:34px;${dayStyle(d)};${d.date === td ? 'color:var(--primary)' : ''}" title="${d.holiday || ''}">${Number(d.date.slice(8, 10))}<div style="font-weight:400">${DOW[d.dow]}</div></th>`)}</tr></thead>
    <tbody>${data.members.map((u) => html`<tr><td style="position:sticky;left:0;background:var(--surface);z-index:1">${userCell(u.id, u.title)}</td>
      ${data.days.map((d) => html`<td class="center" data-cell="${u.id}|${d.date}" style="padding:4px 2px;${dayStyle(d)};${editable ? 'cursor:pointer' : ''}">${cellHtml(u.id, d.date)}</td>`)}</tr>`)}
      <tr><td style="position:sticky;left:0;background:var(--surface-2)" class="small bold">Số người có ca</td>${data.days.map((d) => { const n = coverage(d.date); return html`<td class="center small ${g.schedule_only && !n ? 'text-danger bold' : 'muted'}" style="padding:4px 2px">${n}</td>`; })}</tr>
    </tbody></table></div>`;
  const palette = () => html`<div class="card card-body mb"><div class="row wrap" style="gap:8px">
      <span class="small muted">Ca mẫu (chọn rồi bấm vào ô, hoặc kéo thả vào ô):</span>
      ${shifts.map((s) => html`<span class="badge ${shiftColor(s.color)}" draggable="true" data-brush="${s.id}" title="${s.label}, ${fmtN(s.work_units)} công" style="cursor:grab;padding:5px 9px;font-size:12.5px;${brush === String(s.id) ? 'box-shadow:0 0 0 2px currentColor' : ''}">${s.code}, ${s.name}</span>`)}
      <span class="badge gray" draggable="true" data-brush="off" style="cursor:grab;padding:5px 9px;font-size:12.5px;${brush === 'off' ? 'box-shadow:0 0 0 2px currentColor' : ''}">N, Nghỉ</span>
      <span class="badge red" draggable="true" data-brush="clear" style="cursor:grab;padding:5px 9px;font-size:12.5px;${brush === 'clear' ? 'box-shadow:0 0 0 2px currentColor' : ''}">${icon('trash', 'sm')} Xóa ô</span>
      ${brush ? html`<button class="btn xs" data-brush="none">Bỏ chọn</button>` : ''}</div></div>`;
  const render = () => {
    el.innerHTML = String(html`${head('Lịch làm việc theo nhóm (VD: Lịch làm việc Bảo vệ 24/24)', html`
        ${data.can_edit ? html`<button class="btn" data-act="copy" ${editable ? '' : raw('disabled')}>${icon('copy', 'sm')} Sao chép tuần</button>
          <button class="btn primary" data-act="publish" ${editable && data.drafts ? '' : raw('disabled')}>${icon('send', 'sm')} Xuất bản lịch${data.drafts ? ` (${data.drafts})` : ''}</button>` : ''}
        ${m.groups.some((x) => x.member_ids.includes(store.me.id)) ? html`<button class="btn" data-act="swap">${icon('refresh', 'sm')} Đề xuất đổi ca</button>` : ''}`)}
      ${navTabs(m, 'schedule', counts)}
      <div class="filters">
        <select data-f="group_id">${m.groups.map((x) => html`<option value="${x.id}" ${x.id === gid ? raw('selected') : ''}>${x.name}</option>`)}</select>
        ${monthNav(month)}
        ${data.locked ? badge('Bảng công tháng đã chốt — không sửa lịch', 'orange') : ''}
        ${data.drafts ? badge(`${data.drafts} ô chưa xuất bản`, 'gray') : (data.cells.length ? badge('Đã xuất bản', 'green') : '')}
        <span class="ml-auto row">${g.can_schedule ? html`<button class="btn sm" data-act="editgroup">${icon('users', 'sm')} Nhóm (${g.member_ids.length} người)</button>` : html`<span class="small muted">${g.member_ids.length} người, phụ trách: ${g.manager_name || '—'}</span>`}
          ${m.perms.schedule ? html`<button class="btn sm" data-act="newgroup">${icon('plus', 'sm')} Nhóm mới</button>` : ''}</span>
      </div>
      ${editable ? palette() : ''}
      ${data.members.length ? grid() : html`<div class="card">${empty('Nhóm chưa có thành viên', 'users')}</div>`}
      ${data.swaps.length ? html`<div class="card mt"><div class="card-head">${icon('refresh', 'sm')}<h3>Đề xuất đổi ca chờ duyệt (${data.swaps.length})</h3></div><div class="card-body">
        ${data.swaps.map((s) => html`<div class="row mb"><a href="#/attendance/requests?type=swap&open=${s.id}">${s.requester_name} ↔ ${s.target_name}</a><span class="small muted">ngày ${fmtDate(s.date)}${s.target_date !== s.date ? ` / ${fmtDate(s.target_date)}` : ''} — ${s.reason}</span></div>`)}</div></div>` : ''}
      <p class="small muted mt">${g.schedule_only ? 'Nhóm chỉ làm việc theo lịch: ngày không phân ca được tính là ngày nghỉ.' : 'Ngày không phân ca: thành viên theo ca hành chính mặc định vào ngày làm việc.'}
        Ô viền nét đứt: chưa xuất bản — bấm “Xuất bản lịch” để thông báo cho người được phân ca. Ca qua đêm (VD 18:00–06:00) ghi vào ngày bắt đầu ca.</p>`);
  };
  render();
  const apply = async (uid, date, b) => {
    const item = { user_id: uid, date, shift_id: /^\d+$/.test(b) ? Number(b) : null, is_off: b === 'off' };
    try {
      const r = await api.put('/attendance/schedule', { group_id: gid, items: [item] });
      const k = `${uid}|${date}`;
      if (!item.shift_id && !item.is_off) cells.delete(k); else cells.set(k, { user_id: uid, date, shift_id: item.shift_id, is_off: item.is_off ? 1 : 0, status: 'draft' });
      if (r.changed) data.drafts = [...cells.values()].filter((c) => c.status !== 'published').length;
      render();
    } catch (err) { toastError(err); }
  };
  on(el, 'click', '[data-brush]', (e, b) => { brush = b.dataset.brush === 'none' || brush === b.dataset.brush ? null : b.dataset.brush; render(); });
  el.addEventListener('dragstart', (e) => { const b = e.target.closest && e.target.closest('[data-brush]'); if (b) e.dataTransfer.setData('text/plain', b.dataset.brush); });
  el.addEventListener('dragover', (e) => { if (editable && e.target.closest && e.target.closest('[data-cell]')) e.preventDefault(); });
  el.addEventListener('drop', (e) => {
    const c = e.target.closest && e.target.closest('[data-cell]');
    if (!c || !editable) return;
    e.preventDefault();
    const b = e.dataTransfer.getData('text/plain');
    const [uid, date] = c.dataset.cell.split('|');
    if (b) apply(Number(uid), date, b);
  });
  on(el, 'click', '[data-cell]', (e, c) => {
    if (!editable) return;
    const [uid, date] = c.dataset.cell.split('|');
    if (brush) { apply(Number(uid), date, brush); return; }
    dropdownMenu(c, [
      { header: `${(data.members.find((x) => x.id === Number(uid)) || {}).full_name || ''} — ${fmtDate(date)}` },
      ...shifts.map((s) => ({ label: `${s.code}, ${s.name} (${s.label})`, onClick: () => apply(Number(uid), date, String(s.id)) })),
      { label: 'Nghỉ', icon: 'x', onClick: () => apply(Number(uid), date, 'off') },
      { sep: true }, { label: 'Xóa ô (về mặc định)', icon: 'trash', danger: true, onClick: () => apply(Number(uid), date, 'clear') },
    ], { align: 'left' });
  });
  on(el, 'change', '[data-f=group_id]', (e, s) => ctx.setQuery({ group_id: s.value }, { replace: true }));
  bindMonthNav(el, ctx);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=copy]', async () => {
    const firstMon = mondayOf(`${month}-01`);
    const r = await formModal({
      title: 'Sao chép lịch tuần', size: 'sm',
      fields: [
        { name: 'source_start', label: 'Tuần nguồn (chọn một ngày trong tuần)', type: 'date', required: true },
        { name: 'target_start', label: 'Sao chép sang tuần bắt đầu từ', type: 'date', required: true },
        { name: 'weeks', label: 'Số tuần liên tiếp', type: 'number', min: 1, max: 8, required: true },
      ],
      values: { source_start: firstMon, target_start: addDays(firstMon, 7), weeks: 1 },
      submitText: 'Sao chép',
      onSubmit: async (v) => (await confirmDialog('Lịch của các tuần đích sẽ được thay bằng lịch tuần nguồn (kể cả ô trống). Tiếp tục?', { okText: 'Sao chép' })
        ? api.post('/attendance/schedule/copy-week', { group_id: gid, ...v }) : false),
    });
    if (r) { toast(`Đã sao chép (${r.changed} ô thay đổi)`, 'success'); reload(); }
  });
  on(el, 'click', '[data-act=publish]', async () => {
    if (!(await confirmDialog(`Xuất bản ${data.drafts} ô lịch ${monthLabel(month).toLowerCase()} của nhóm “${g.name}” và thông báo cho người được phân ca?`, { okText: 'Xuất bản' }))) return;
    try { const r = await api.post('/attendance/schedule/publish', { group_id: gid, month }); toast(`Đã xuất bản ${r.published} ô, thông báo ${r.notified} người`, 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=editgroup]', async () => { const r = await openGroupForm(g); if (r) ctx.setQuery(r.deleted ? { group_id: '' } : {}, { replace: true }); });
  on(el, 'click', '[data-act=newgroup]', async () => { const r = await openGroupForm(); if (r && r.id) ctx.setQuery({ group_id: r.id }, { replace: true }); });
  on(el, 'click', '[data-act=swap]', async () => { if (await openSwapForm()) ctx.navigate('/attendance/requests?type=swap'); });
}

// ================================================================== BẢNG CÔNG THÁNG
async function timesheetPage(el, ctx) {
  ctx.setTitle('Bảng công tháng');
  const q = ctx.query;
  const month = validMonth(q.month);
  const [m, counts] = await Promise.all([meta(), api.get('/attendance/counts')]);
  const filter = { month, department_id: q.department_id || '', group_id: q.group_id || '', q: q.q || '' };
  const data = await api.get('/attendance/timesheet', filter);
  const st = data.sheet;
  const tone = (d) => (d.excused && (d.late || d.early) ? 'var(--muted)' : ({ absent: 'var(--danger-600)', late_early: 'var(--danger-600)', late: 'var(--warning)', early: 'var(--warning)', incomplete: 'var(--warning)', leave: 'var(--info)', leave_business: 'var(--info)', business: 'var(--primary)', extra: 'var(--violet)' }[d.status] || ''));
  const n2 = (v) => (v ? fmtN(v) : '');
  el.innerHTML = String(html`${head('Tổng hợp công theo người × ngày — Phòng HCTH chốt và duyệt', html`
      <button class="btn" data-act="csv">${icon('download', 'sm')} Xuất CSV</button>
      ${data.can.lock ? html`<button class="btn primary" data-act="lock">${icon('lock', 'sm')} Chốt bảng công</button>` : ''}
      ${data.can.approve ? html`<button class="btn primary" data-act="approve">${icon('check', 'sm')} Duyệt bảng công</button>` : ''}
      ${data.can.unlock ? html`<button class="btn" data-act="unlock">${icon('unlock', 'sm')} Mở lại</button>` : ''}`)}
    ${navTabs(m, 'timesheet', counts)}
    <div class="filters">${monthNav(month)} ${statusBadge(SHEET, st.status)}
      ${st.status !== 'open' ? html`<span class="small muted">${st.status === 'approved' ? `Duyệt bởi ${st.approved_by_name} lúc ${fmtDateTime(st.approved_at)}` : `Chốt bởi ${st.locked_by_name} lúc ${fmtDateTime(st.locked_at)}`}</span>` : ''}
      <select data-f="department_id"><option value="">Tất cả phòng/tổ</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === filter.department_id ? raw('selected') : ''}>${d.name}</option>`)}</select>
      ${m.groups.length ? html`<select data-f="group_id"><option value="">Mọi nhóm phân ca</option>${m.groups.map((g) => html`<option value="${g.id}" ${String(g.id) === filter.group_id ? raw('selected') : ''}>${g.name}</option>`)}</select>` : ''}
      <input type="search" placeholder="Tìm tên…" value="${filter.q}" data-f="q">
      <span class="ml-auto small muted">${data.rows.length} người</span></div>
    ${data.rows.length ? html`<div class="table-wrap"><table class="table" style="font-size:12px"><thead><tr>
        <th style="position:sticky;left:0;z-index:2;min-width:190px">Họ và tên</th>
        ${data.days.map((d) => html`<th class="center" style="padding:6px 2px;min-width:30px;${d.holiday || d.dow === 0 ? 'color:var(--danger-600)' : ''}" title="${d.holiday || ''}">${Number(d.date.slice(8, 10))}<div style="font-weight:400">${DOW[d.dow]}</div></th>`)}
        <th class="num" title="Công chuẩn">Chuẩn</th><th class="num" title="Công thực tế">Thực tế</th><th class="num" title="Nghỉ phép/chế độ (công)">Nghỉ</th><th class="num" title="Công tác (công)">CT</th>
        <th class="num" title="Vắng không lý do (ngày)">Vắng</th><th class="num" title="Thiếu giờ vào/ra (ngày)">Thiếu</th><th class="num" title="Đi muộn/về sớm dưới 30 phút (lần)">&lt;30′</th><th class="num" title="Đi muộn/về sớm từ 30 phút (lần)">≥30′</th><th class="num" title="Giờ làm thêm đã duyệt">Làm thêm</th></tr></thead>
      <tbody>${data.rows.map((r) => html`<tr class="clickable" data-uid="${r.user.id}"><td style="position:sticky;left:0;background:var(--surface);z-index:1">${userCell(r.user.id, r.user.department_name)}</td>
        ${r.days.map((d, i) => html`<td class="center nowrap" style="padding:4px 2px;font-size:11px;${tone(d) ? `color:${tone(d)};font-weight:600` : ''};${data.days[i].holiday || data.days[i].dow === 0 ? 'background:var(--danger-50)' : (data.days[i].dow === 6 ? 'background:var(--surface-2)' : '')}" title="${(DAY[d.status] || [''])[0]}${d.late ? `, muộn ${d.late}′` : ''}${d.early ? `, về sớm ${d.early}′` : ''}${d.excused && (d.late || d.early) ? ' (đã giải trình)' : ''}${d.pending ? ', có đề xuất chờ duyệt' : ''}">${d.code}</td>`)}
        <td class="num">${fmtN(r.summary.units_standard)}</td><td class="num bold">${fmtN(r.summary.units_actual)}</td><td class="num">${n2(r.summary.units_leave)}</td><td class="num">${n2(r.summary.units_business)}</td>
        <td class="num ${r.summary.absent_days ? 'text-danger bold' : ''}">${r.summary.absent_days || ''}</td><td class="num ${r.summary.incomplete ? 'text-warning' : ''}">${r.summary.incomplete || ''}</td>
        <td class="num">${r.summary.viol_under30 || ''}</td><td class="num ${r.summary.demote_flag ? 'text-danger bold' : ''}" title="${r.summary.demote_flag ? 'Từ 05 lần/tháng — căn cứ hạ 01 bậc xếp loại' : ''}">${r.summary.viol_over30 || ''}${r.summary.demote_flag ? ' ⚠' : ''}</td>
        <td class="num">${n2(r.summary.ot_hours)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có nhân sự trong phạm vi lọc', 'users')}</div>`}
    <p class="small muted mt">Ký hiệu: X đúng giờ (hoặc mã ca theo lịch phân ca, VD BVD); M10 đi muộn 10 phút; S15 về sớm 15 phút; * đã điều chỉnh theo đề xuất chấm công được duyệt;
      PN/VR/OM… nghỉ theo loại đơn; CT công tác; PN/X nghỉ buổi sáng, làm buổi chiều; V vắng không lý do; T thiếu giờ vào/ra; NN làm ngày nghỉ; L ngày lễ; … đang trong ca. Màu xám: đã giải trình, không tính vi phạm.
      ⚠ đi muộn/về sớm ≥ 30 phút từ 05 lần/tháng — căn cứ hạ 01 bậc (QĐ 09, HD Điều 4.1.a(i)).</p>`);
  bindMonthNav(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-uid]', (e, t) => ctx.navigate(`/attendance${qs({ user_id: t.dataset.uid, month: q.month })}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/attendance/timesheet${qs({ ...filter, format: 'csv' })}`));
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=lock]', async () => {
    const note = await promptDialog({ title: `Chốt bảng công ${monthLabel(month).toLowerCase()}`, label: 'Ghi chú (không bắt buộc). Sau khi chốt, không thể chấm công, phân ca, đề xuất cho tháng này.', multiline: true, okText: 'Chốt' });
    if (note === null) return;
    try { const r = await api.post('/attendance/timesheet/lock', { month, note }); toast(`Đã chốt bảng công (${r.users} người)${r.pending_requests ? ` — lưu ý còn ${r.pending_requests} đề xuất chờ duyệt` : ''}`, r.pending_requests ? 'warning' : 'success', 7000); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=approve]', async () => {
    if (!(await confirmDialog(`Duyệt bảng công ${monthLabel(month).toLowerCase()}?`, { okText: 'Duyệt' }))) return;
    try { await api.post('/attendance/timesheet/approve', { month }); toast('Đã duyệt bảng công', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=unlock]', async () => {
    const reason = await promptDialog({ title: 'Mở lại bảng công', label: 'Lý do mở lại', required: true, multiline: true, okText: 'Mở lại' });
    if (!reason) return;
    try { await api.post('/attendance/timesheet/unlock', { month, reason }); toast('Đã mở lại bảng công', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ================================================================== THIẾT LẬP (Phòng HCTH)
const SETUP_TABS = { shifts: 'Ca làm việc', groups: 'Nhóm phân ca', settings: 'Dải IP & giới hạn', import: 'Nhập dữ liệu máy chấm công', punches: 'Nhật ký chấm công' };

async function openShiftForm(s = null) {
  return formModal({
    title: s ? `Sửa ca: ${s.code}` : 'Thêm ca làm việc', size: 'lg',
    fields: [
      { name: 'code', label: 'Mã ca', required: true, placeholder: 'VD: BVD' },
      { name: 'name', label: 'Tên ca', required: true, placeholder: 'VD: Ca bảo vệ đêm' },
      { name: 'start_time', label: 'Giờ vào ca', type: 'time', required: true },
      { name: 'end_time', label: 'Giờ ra ca', type: 'time', required: true, help: 'Nhỏ hơn giờ vào → ca qua đêm (ra ca hôm sau); bằng giờ vào → ca 24 giờ' },
      { name: 'break_start', label: 'Nghỉ giữa ca từ', type: 'time', help: 'Ca hành chính: 11:30. Nghỉ buổi sáng/chiều theo đơn nghỉ phép được tách theo mốc này' },
      { name: 'break_end', label: 'Nghỉ giữa ca đến', type: 'time' },
      { name: 'break_minutes', label: 'Hoặc số phút nghỉ (không cố định giờ)', type: 'number', min: 0, max: 720 },
      { name: 'work_units', label: 'Số công của ca', type: 'number', min: 0, max: 5, step: 0.25, required: true },
      { name: 'late_grace', label: 'Đi muộn được phép (phút)', type: 'number', min: 0, max: 240, help: 'Muộn không quá số phút này thì không tính đi muộn' },
      { name: 'early_grace', label: 'Về sớm được phép (phút)', type: 'number', min: 0, max: 240 },
      { name: 'color', label: 'Màu hiển thị', type: 'select', options: COLORS.map((c) => ({ value: c, label: COLOR_NAME[c] })) },
      { name: 'sort_order', label: 'Thứ tự', type: 'number' },
      { name: 'is_default', label: 'Mặc định', type: 'checkbox', checkLabel: 'Ca mặc định cho mọi người vào ngày làm việc' },
      { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    values: s ? { ...s, is_default: !!s.is_default, active: !!s.active } : { work_units: 1, late_grace: 0, early_grace: 0, break_minutes: 0, color: 'blue', active: true },
    onDelete: s && !s.is_default ? async () => { if (!(await confirmDialog(`Xóa ca ${s.code}?`, { danger: true, okText: 'Xóa' }))) return false; await api.del(`/attendance/shifts/${s.id}`); toast('Đã xóa ca', 'success'); return true; } : undefined,
    deleteText: 'Xóa ca',
    onSubmit: async (v) => {
      const body = { ...v, break_start: v.break_start || null, break_end: v.break_end || null };
      return s ? api.put(`/attendance/shifts/${s.id}`, body) : api.post('/attendance/shifts', body);
    },
  });
}

async function setupPage(el, ctx) {
  ctx.setTitle('Thiết lập chấm công');
  const q = ctx.query;
  const tab = SETUP_TABS[q.tab] ? q.tab : 'shifts';
  const [m, counts] = await Promise.all([meta(), api.get('/attendance/counts')]);
  if (!m.perms.manage) { el.innerHTML = String(html`${head('')}${navTabs(m, 'setup', counts)}<div class="card">${empty('Chỉ Phòng HCTH (quyền quản lý chấm công) truy cập mục này', 'lock')}</div>`); return; }
  const reload = () => ctx.setQuery({}, { replace: true });
  let body = '';
  let after = () => {};
  if (tab === 'shifts') {
    const shifts = await api.get('/attendance/shifts', { all: '1' });
    body = html`<div class="row mb"><button class="btn primary" data-act="addshift">${icon('plus', 'sm')} Thêm ca</button><span class="small muted">Ca mặc định áp dụng cho mọi người vào ngày làm việc (trừ thành viên nhóm “chỉ theo lịch phân ca”).</span></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Tên ca</th><th>Giờ làm việc</th><th class="num">Số giờ</th><th class="num">Số công</th><th class="num">Muộn/sớm cho phép</th><th>Trạng thái</th></tr></thead>
      <tbody>${shifts.map((s) => html`<tr class="clickable" data-sid="${s.id}"><td>${badge(s.code, shiftColor(s.color))}</td><td>${s.name}${s.note ? html`<div class="small muted">${s.note}</div>` : ''}</td><td class="nowrap">${s.label}</td>
        <td class="num">${fmtN(s.hours)}</td><td class="num bold">${fmtN(s.work_units)}</td><td class="num">${s.late_grace}′ / ${s.early_grace}′</td>
        <td>${s.is_default ? badge('Mặc định', 'blue') : ''} ${s.active ? badge('Đang dùng', 'green') : badge('Ngừng', 'gray')}</td></tr>`)}</tbody></table></div>`;
    after = () => {
      on(el, 'click', '[data-act=addshift]', async () => { if (await openShiftForm()) reload(); });
      on(el, 'click', '[data-sid]', async (e, t) => { if (await openShiftForm(shifts.find((x) => x.id === Number(t.dataset.sid)))) reload(); });
    };
  } else if (tab === 'groups') {
    const groups = await api.get('/attendance/groups');
    body = html`<div class="row mb"><button class="btn primary" data-act="addgroup">${icon('plus', 'sm')} Tạo nhóm phân ca</button></div>
      ${groups.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên nhóm</th><th>Phụ trách phân ca</th><th>Chế độ</th><th>Thành viên</th></tr></thead>
      <tbody>${groups.map((g) => html`<tr class="clickable" data-gid="${g.id}"><td class="bold">${g.name}${g.description ? html`<div class="small muted" style="font-weight:400">${g.description}</div>` : ''}</td><td>${g.manager_name || '—'}</td>
        <td>${g.schedule_only ? badge('Chỉ theo lịch phân ca', 'violet') : badge('Mặc định ca hành chính', 'gray')}</td><td class="small">${g.members.map((x) => x.full_name).join(', ')}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('Chưa có nhóm phân ca', 'users')}</div>`}`;
    after = () => {
      on(el, 'click', '[data-act=addgroup]', async () => { if (await openGroupForm()) reload(); });
      on(el, 'click', '[data-gid]', async (e, t) => { if (await openGroupForm(groups.find((x) => x.id === Number(t.dataset.gid)))) reload(); });
    };
  } else if (tab === 'settings') {
    const s = await api.get('/attendance/settings');
    body = html`<div class="card"><div class="card-head">${icon('settings', 'sm')}<h3>Thiết lập chấm công</h3><div class="actions"><button class="btn sm primary" data-act="editset">${icon('edit', 'sm')} Chỉnh sửa</button></div></div>
      <div class="card-body"><div class="detail-grid">
        <div class="k">Dải IP mạng cơ quan được chấm công trên web</div><div>${s.allowed_ips ? html`<div class="pre">${s.allowed_ips}</div>` : html`<span class="text-warning">Chưa giới hạn — chấp nhận chấm công web từ mọi IP</span>`}
          <div class="small muted">IP hiện tại của bạn: <b>${s.my_ip}</b>. Nếu máy chủ đặt sau proxy/NAT, bật TRUST_PROXY để nhận đúng IP người dùng.</div></div>
        <div class="k">Giới hạn làm thêm giờ</div><div>${s.ot_month_limit} giờ/tháng, ${s.ot_year_limit} giờ/năm, tổng giờ làm ${s.ot_day_limit} giờ/ngày <span class="small muted">(NĐ 145/2020/NĐ-CP, Điều 60; chỉ cảnh báo, không chặn)</span></div>
        <div class="k">Ghép lần chấm vào ca</div><div>Chấm vào sớm tối đa ${s.window_before} phút trước ca; chấm ra muộn tối đa ${s.window_after} phút sau ca; gộp lần chấm trùng trong ${s.punch_dedupe_seconds} giây</div>
        <div class="k">Ngày có đơn nghỉ buổi/công tác</div><div>${s.leave_excuses_whole_day ? 'Không tính đi muộn/về sớm cả ngày (theo yêu cầu nghiệp vụ hiện tại)' : 'Chỉ miễn phần thời gian có đơn — phần còn lại vẫn tính đi muộn/về sớm'}</div>
      </div></div></div>`;
    after = () => on(el, 'click', '[data-act=editset]', async () => {
      const r = await formModal({
        title: 'Thiết lập chấm công', size: 'lg',
        fields: [
          { name: 'allowed_ips', label: 'Dải IP được chấm công trên web', type: 'textarea', rows: 4, full: true, placeholder: 'Mỗi dòng một mục: 192.168.1.0/24, 10.0.0.*, 10.0.0.5-10.0.0.50, 203.162.1.10', help: `Để trống = cho phép mọi IP. IP hiện tại của bạn: ${s.my_ip}` },
          { name: 'ot_month_limit', label: 'Làm thêm tối đa (giờ/tháng)', type: 'number', min: 0, max: 300 },
          { name: 'ot_year_limit', label: 'Làm thêm tối đa (giờ/năm)', type: 'number', min: 0, max: 1000 },
          { name: 'ot_day_limit', label: 'Tổng giờ làm tối đa (giờ/ngày)', type: 'number', min: 0, max: 24 },
          { name: 'punch_dedupe_seconds', label: 'Gộp lần chấm trùng trong (giây)', type: 'number', min: 0, max: 3600 },
          { name: 'window_before', label: 'Chấm vào sớm tối đa trước ca (phút)', type: 'number', min: 0, max: 720 },
          { name: 'window_after', label: 'Chấm ra muộn tối đa sau ca (phút)', type: 'number', min: 0, max: 720 },
          { name: 'leave_excuses_whole_day', label: 'Ngày có đơn nghỉ buổi / công tác', type: 'checkbox', full: true, checkLabel: 'Không tính đi muộn/về sớm cả ngày (bỏ chọn: chỉ miễn phần thời gian có đơn)' },
        ],
        values: s,
        onSubmit: (v) => api.put('/attendance/settings', v),
      });
      if (r) { if (r.warning) toast(r.warning, 'warning', 8000); else toast('Đã lưu thiết lập', 'success'); reload(); }
    });
  } else if (tab === 'import') {
    const hist = await api.get('/attendance/imports');
    body = html`<div class="card mb"><div class="card-head">${icon('upload', 'sm')}<h3>Nhập dữ liệu máy chấm công (tệp CSV)</h3></div><div class="card-body">
      <div class="small mb">Tệp CSV (dấu phân cách <b>,</b> <b>;</b> hoặc Tab, mã UTF-8) có dòng tiêu đề, gồm các cột: <b>mã nhân viên hoặc tên đăng nhập</b> (ma_nv / username),
        <b>thời điểm</b> (thoi_diem, dạng 2026-12-01 07:28:00 hoặc 01/12/2026 07:28) hoặc hai cột <b>ngay</b> + <b>gio</b>; tùy chọn <b>loai</b> (vào/ra, in/out, 0/1) và <b>may</b> (mã máy).
        Hệ thống tự gộp lần chấm trùng (cùng người, cách nhau ≤ khoảng gộp), bỏ dòng đã nhập trước đó và tự ghép giờ vào/ra theo ca (kể cả ca qua đêm).
        Thiết bị chấm công khuôn mặt: xuất dữ liệu ra CSV rồi nhập tại đây (tích hợp API thiết bị ở giai đoạn sau).</div>
      <div class="row wrap"><input type="file" accept=".csv,.txt,text/csv" data-file><button class="btn" data-act="preview">${icon('eye', 'sm')} Xem trước</button>
        <button class="btn primary" data-act="import" disabled>${icon('upload', 'sm')} Nhập dữ liệu</button><button class="btn ghost" data-act="sample">${icon('download', 'sm')} Tệp mẫu</button></div>
      <div data-result class="mt"></div></div></div>
      <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử nhập</h3></div>
      ${hist.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời gian</th><th>Tệp</th><th>Khoảng ngày</th><th class="num">Số dòng</th><th class="num">Đã nhập</th><th class="num">Trùng</th><th class="num">Lỗi</th><th>Người nhập</th></tr></thead>
        <tbody>${hist.map((h) => html`<tr><td class="nowrap">${fmtDateTime(h.created_at)}</td><td>${h.file_name || '—'}</td><td class="nowrap">${fmtDate(h.date_from)} – ${fmtDate(h.date_to)}</td><td class="num">${h.total}</td>
          <td class="num bold">${h.imported}</td><td class="num">${h.duplicates}</td><td class="num ${h.errors ? 'text-danger' : ''}">${h.errors}</td><td>${h.created_by_name || ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card-body">${empty('Chưa nhập lần nào', 'upload')}</div>`}</div>`;
    after = () => {
      let content = null; let fileName = '';
      const box = $('[data-result]', el); const btnImport = $('[data-act=import]', el);
      const show = (r) => {
        box.innerHTML = String(html`<div class="grid c4 mb">
            <div class="card stat"><div><div class="val">${r.total}</div><div class="lbl">Dòng trong tệp</div></div></div>
            <div class="card stat tone-green"><div><div class="val">${r.valid}</div><div class="lbl">${r.dry_run ? 'Lần chấm hợp lệ sẽ nhập' : 'Lần chấm đã nhập'} (${r.users} người)</div></div></div>
            <div class="card stat tone-orange"><div><div class="val">${r.duplicates}</div><div class="lbl">Trùng lặp — bỏ qua</div></div></div>
            <div class="card stat tone-red"><div><div class="val">${r.error_count}</div><div class="lbl">Dòng lỗi</div></div></div></div>
          ${r.date_from ? html`<div class="small mb">Khoảng ngày: ${fmtDate(r.date_from)} – ${fmtDate(r.date_to)}, dấu phân cách “${r.delimiter}”</div>` : ''}
          ${r.errors.length ? html`<details class="mb"><summary class="text-danger">Xem ${r.errors.length} dòng lỗi</summary><div class="small">${r.errors.map((x) => html`<div>Dòng ${x.line}: ${x.reason}</div>`)}</div></details>` : ''}
          ${r.preview.length ? html`<div class="small muted mb">${r.dry_run ? 'Xem trước' : 'Một số'} dòng hợp lệ:</div><div class="table-wrap"><table class="table"><thead><tr><th>Dòng</th><th>Mã trong tệp</th><th>Nhân sự</th><th>Thời điểm</th><th>Loại</th><th>Máy</th></tr></thead>
            <tbody>${r.preview.map((x) => html`<tr><td>${x.line}</td><td>${x.user}</td><td>${x.full_name}</td><td>${fmtDateTime(x.ts)}</td><td>${x.kind === 'in' ? 'Vào' : x.kind === 'out' ? 'Ra' : '—'}</td><td>${x.device || ''}</td></tr>`)}</tbody></table></div>` : ''}`);
      };
      $('[data-file]', el).addEventListener('change', async (e) => {
        const f = e.target.files[0]; btnImport.disabled = true; box.innerHTML = '';
        if (!f) { content = null; return; }
        if (f.size > 4 * 1024 * 1024) { toast('Tệp quá lớn (tối đa 4 MB)', 'error'); content = null; return; }
        content = await f.text(); fileName = f.name;
      });
      on(el, 'click', '[data-act=preview]', async () => {
        if (!content) { toast('Chọn tệp CSV trước', 'warning'); return; }
        try { const r = await api.post('/attendance/import', { content, file_name: fileName, dry_run: true }); show(r); btnImport.disabled = !r.valid; } catch (err) { toastError(err); }
      });
      on(el, 'click', '[data-act=import]', async () => {
        if (!content) return;
        btnImport.disabled = true;
        try { const r = await api.post('/attendance/import', { content, file_name: fileName }); show(r); toast(`Đã nhập ${r.valid} lần chấm công`, 'success'); content = null; setTimeout(reload, 1500); } catch (err) { toastError(err); btnImport.disabled = false; }
      });
      on(el, 'click', '[data-act=sample]', () => {
        const csv = '﻿ma_nv,thoi_diem,loai,may\nhungdv,2026-12-01 17:52:00,vao,MCC-CONG\nhungdv,2026-12-02 06:03:00,ra,MCC-CONG\nkhanhld,01/12/2026 07:26:00,,MCC-SANH\nkhanhld,01/12/2026 17:04:00,,MCC-SANH\n';
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'mau-du-lieu-may-cham-cong.csv';
        document.body.appendChild(a); a.click(); a.remove();
      });
    };
  } else {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(q.from || '')) ? q.from : addDays(todayStr(), -7);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(q.to || '')) ? q.to : todayStr();
    const rows = await api.get('/attendance/punches', { user_id: q.user_id || '', from, to, source: q.source || '' });
    const users = store.users.filter((u) => u.status !== 'disabled' && u.username !== 'admin').sort((a, b) => a.full_name.localeCompare(b.full_name, 'vi'));
    body = html`<div class="filters">
        <select data-q="user_id"><option value="">Tất cả nhân sự</option>${users.map((u) => html`<option value="${u.id}" ${String(u.id) === String(q.user_id || '') ? raw('selected') : ''}>${u.full_name}</option>`)}</select>
        <label>Từ <input type="date" data-q="from" value="${from}"></label><label>Đến <input type="date" data-q="to" value="${to}"></label>
        <select data-q="source"><option value="">Mọi nguồn</option><option value="web" ${q.source === 'web' ? raw('selected') : ''}>Chấm công web</option><option value="device" ${q.source === 'device' ? raw('selected') : ''}>Máy chấm công</option></select>
        <span class="ml-auto small muted">${rows.length} lần chấm</span></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời điểm</th><th>Nhân sự</th><th>Loại</th><th>Nguồn</th><th>IP / Máy</th><th>Ghi chú</th><th></th></tr></thead>
        <tbody>${rows.map((p) => html`<tr><td class="nowrap">${fmtDateTime(p.ts)}</td><td>${userCell(p.user_id, p.department_name)}</td><td>${p.kind === 'in' ? 'Vào' : p.kind === 'out' ? 'Ra' : '—'}</td>
          <td>${SRC[p.source] || p.source}${p.import_id ? html` <span class="small muted">(lần nhập #${p.import_id})</span>` : ''}</td><td class="small">${p.ip || p.device || ''}</td><td class="small">${p.note || ''}</td>
          <td><button class="btn xs ghost" data-delp="${p.id}" title="Xóa lần chấm sai">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('Không có lần chấm công nào', 'clock')}</div>`}`;
    after = () => {
      $$('[data-q]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.q]: i.value }, { replace: true })));
      on(el, 'click', '[data-delp]', async (e, b) => {
        const reason = await promptDialog({ title: 'Xóa lần chấm công', label: 'Lý do xóa (ghi nhật ký)', required: true, okText: 'Xóa' });
        if (!reason) return;
        try { await api.del(`/attendance/punches/${b.dataset.delp}`, { reason }); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
      });
    };
  }
  el.innerHTML = String(html`${head('Danh mục ca, nhóm phân ca, dải IP mạng cơ quan, nhập dữ liệu máy chấm công')}
    ${navTabs(m, 'setup', counts)}
    <div class="btn-group mb">${Object.entries(SETUP_TABS).map(([k, l]) => html`<a class="btn sm ${k === tab ? 'active' : ''}" href="#/attendance/setup?tab=${k}">${l}</a>`)}</div>
    ${body}`);
  after();
}

export default {
  routes: [
    { path: '/attendance', render: myPage },
    { path: '/attendance/requests', render: requestsPage },
    { path: '/attendance/schedule', render: schedulePage },
    { path: '/attendance/timesheet', render: timesheetPage },
    { path: '/attendance/setup', render: setupPage },
  ],
};
