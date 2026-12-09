// Giao diện module CHẤM CÔNG – PHÂN CA: chấm công của tôi (lịch tháng giờ VÀO/RA, nút Vào ca/Ra ca trên web),
// tự đề xuất chấm công, làm thêm giờ, đổi ca (đề xuất – phê duyệt), phân ca theo nhóm (lưới nhân sự × ngày, ca mẫu kéo thả,
// sao chép tuần, xuất bản), bảng công tháng (chốt, duyệt, xuất CSV), thiết lập (ca, nhóm, dải IP, nhập dữ liệu máy chấm công).
// Đợt 3: chấm công theo vị trí (định vị trình duyệt), ca mở, không sẵn sàng, khóa phân ca, làm thêm giờ (quy đổi, hệ số, giờ thực tế),
// chấm công hộ, xác nhận bảng công, duyệt bảng công nhiều cấp, mẫu in bảng công, ký hiệu bảng công cấu hình được.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, modal,
  formModal, confirmDialog, promptDialog, dropdownMenu, toast, toastError, download, qs, todayStr, addDays, parseDate, ymd, fmtNum, WEEKDAYS, unaccent,
  loadCss, userPicker,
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
const SRC = { web: 'Web', device: 'Máy chấm công', correction: 'Đề xuất đã duyệt', proxy: 'Chấm công hộ' };
const DAYTYPE = { normal: 'Ngày thường', weekend: 'Ngày nghỉ hằng tuần', holiday: 'Ngày lễ, Tết' };
const ACTUAL = { declared: ['Đã khai, chờ xác nhận', 'orange'], confirmed: ['Đã xác nhận', 'green'] };
const css = () => loadCss('/css/m-attendance.css');
/** Lấy vị trí trình duyệt (cần HTTPS hoặc localhost); thông báo dễ hiểu khi bị chặn. */
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) { reject(new Error('Chấm công theo vị trí cần mở hệ thống qua địa chỉ HTTPS (hoặc localhost). Liên hệ quản trị hệ thống, hoặc chấm công tại máy chấm công.')); return; }
    if (!navigator.geolocation) { reject(new Error('Trình duyệt không hỗ trợ lấy vị trí. Dùng Chrome, Edge hoặc Safari phiên bản mới.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'Trình duyệt đang chặn quyền vị trí của trang này. Bấm biểu tượng ổ khóa cạnh địa chỉ trang, chọn cho phép Vị trí, rồi bấm chấm công lại.'
        : e.code === 2 ? 'Không xác định được vị trí: thiết bị đang tắt định vị hoặc tín hiệu yếu. Bật định vị (GPS) rồi thử lại.'
          : 'Lấy vị trí quá thời gian chờ. Ra chỗ thoáng hoặc bật chế độ định vị chính xác rồi thử lại.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}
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
  const approve = (counts.corrections_approve || 0) + (counts.overtime_approve || 0) + (counts.swaps_approve || 0) + (counts.overtime_actual || 0);
  const items = [
    { key: 'my', label: 'Chấm công của tôi', href: '#/attendance', icon: 'clock' },
    { key: 'requests', label: 'Đề xuất – Phê duyệt', href: '#/attendance/requests', icon: 'send', count: approve || null },
    m.groups.length || m.perms.schedule ? { key: 'schedule', label: 'Phân ca', href: '#/attendance/schedule', icon: 'calendar' } : null,
    m.perms.timesheet ? { key: 'timesheet', label: 'Bảng công tháng', href: '#/attendance/timesheet', icon: 'grid' } : null,
    m.perms.manage ? { key: 'setup', label: 'Thiết lập', href: '#/attendance/setup', icon: 'settings' } : null,
  ].filter(Boolean);
  return tabs(items, active);
}
const head = (sub, actions = '') => { css(); return pageHead({ title: 'Chấm công – Phân ca', sub, actions }); };
const monthNav = (month, extra = '') => html`<div class="btn-group"><button class="btn sm" data-month="${shiftMonth(month, -1)}" title="Tháng trước">${icon('arrow-left', 'sm')}</button>
  <button class="btn sm" data-month="${todayStr().slice(0, 7)}">Tháng này</button><button class="btn sm" data-month="${shiftMonth(month, 1)}" title="Tháng sau">${icon('arrow-right', 'sm')}</button></div>
  <b>${monthLabel(month)}</b>${extra}`;
const bindMonthNav = (el, ctx) => on(el, 'click', '[data-month]', (e, b) => ctx.setQuery({ month: b.dataset.month === todayStr().slice(0, 7) ? '' : b.dataset.month }, { replace: true }));

// ================================================================== BIỂU MẪU ĐỀ XUẤT
export async function openCorrectionForm({ date } = {}) {
  const m = await meta();
  return formModal({
    title: 'Tự đề xuất chấm công',
    intro: html`<div class="small muted">Dùng khi quên chấm công, máy chấm công lỗi/sai giờ hoặc đi công tác, làm việc ngoài cơ quan. Đề xuất gửi <b>Quản lý trực tiếp</b> duyệt;
      khi được duyệt, giờ vào/ra trong đề xuất thay dữ liệu chấm công của ngày đó và ngày này <b>không bị tính đi muộn/về sớm</b>.
      ${m.correction_month_limit ? html`Mỗi tháng tự đề xuất tối đa <b>${m.correction_month_limit} lần</b>.` : ''}</div>`,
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
  const m = await meta();
  const pol = m.ot_comp_policy || 'pay';
  let seq = 0;
  return formModal({
    title: 'Đăng ký làm thêm giờ',
    intro: html`<div class="small muted">Đăng ký gửi <b>Quản lý trực tiếp</b> duyệt. Giới hạn làm thêm (NĐ 145/2020/NĐ-CP, Điều 60; cấu hình được): không quá ${m.limits.ot_month} giờ/tháng, ${m.limits.ot_year} giờ/năm,
      tổng giờ làm bình thường và làm thêm không quá ${m.limits.ot_day} giờ/ngày${m.limits.ot_block ? '; vượt giới hạn sẽ không đăng ký được' : '; vượt giới hạn chỉ cảnh báo'}.
      Hình thức quy đổi: <b>${(m.ot_comp || {})[pol] || ''}</b>. Sau khi làm, khai giờ thực tế để người duyệt xác nhận, đối chiếu dữ liệu chấm công.</div>`,
    fields: [
      canOthers ? { name: 'user_id', label: 'Người làm thêm', type: 'user', placeholder: 'Để trống = bản thân tôi', full: true } : null,
      { name: 'date', label: 'Ngày làm thêm', type: 'date', required: true },
      { name: 'start_time', label: 'Từ giờ', type: 'time', required: true },
      { name: 'end_time', label: 'Đến giờ', type: 'time', required: true, help: 'Qua nửa đêm: giờ kết thúc nhỏ hơn giờ bắt đầu' },
      pol === 'choice' ? { name: 'comp_choice', label: 'Hình thức quy đổi', type: 'radio', full: true, options: [{ value: 'pay', label: 'Trả tiền làm thêm giờ' }, { value: 'comp', label: 'Nghỉ bù (cộng vào quỹ nghỉ bù)' }] } : null,
      { name: 'reason', label: 'Lý do, nội dung công việc', type: 'textarea', rows: 3, required: true },
      { name: '_pv', type: 'html', html: html`<div data-otpv class="card card-body small"><span class="muted">Nhập ngày và khung giờ để xem số giờ, tổng giờ làm thêm tháng/năm…</span></div>` },
    ].filter(Boolean),
    values: { date: date || todayStr(), start_time: '17:30', end_time: '20:30', user_id: user_id || null, comp_choice: 'pay' },
    submitText: 'Gửi đăng ký',
    onChange: async (v, form) => {
      const box = $('[data-otpv]', form.container);
      if (!box || !v.date || !v.start_time || !v.end_time) return;
      const my = ++seq;
      try {
        const p = await api.get('/attendance/overtime/preview', { date: v.date, start_time: v.start_time, end_time: v.end_time, user_id: v.user_id || '', comp_choice: v.comp_choice || '' });
        if (my !== seq) return;
        const c = p.compute;
        box.innerHTML = String(html`<div><b>${fmtN(p.hours)} giờ</b> làm thêm (${DAYTYPE[p.day_type]}${c.split.night_total ? `, trong đó ${fmtN(c.split.night_total)} giờ ban đêm` : ''}); tổng tháng ${fmtN(p.month)}/${p.limits.month} giờ, tổng năm ${fmtN(p.year)}/${p.limits.year} giờ, cả ngày ${fmtN(p.day)} giờ</div>
          <div class="mt">${c.pay_share > 0 ? html`Trả tiền: quy đổi theo hệ số <b>${fmtN(c.weighted)} giờ</b> lương${c.pay_share < 1 ? ` (${Math.round(c.pay_share * 100)}% số giờ)` : ''}. ` : ''}${c.comp_hours ? html`Nghỉ bù: <b>${fmtN(c.comp_hours)} giờ</b> cộng vào quỹ nghỉ bù khi được duyệt.` : ''}</div>
          ${p.warnings.length ? html`<div class="text-danger mt">${p.warnings.map((w) => html`<div>${icon('alert', 'sm')} ${w}</div>`)}</div>` : html`<div class="text-success mt">Trong giới hạn cho phép</div>`}`);
      } catch (e) { if (my === seq) box.innerHTML = String(html`<span class="text-danger">${e.message}</span>`); }
    },
    onSubmit: async (v) => {
      const body = { ...v, user_id: v.user_id || undefined };
      delete body._pv;
      if (pol !== 'choice') delete body.comp_choice;
      const r = await api.post('/attendance/overtime', body);
      toast(r.warnings.length ? `Đã gửi đăng ký (${fmtN(r.hours)} giờ). Cảnh báo: ${r.warnings[0]}` : `Đã gửi đăng ký làm thêm ${fmtN(r.hours)} giờ`, r.warnings.length ? 'warning' : 'success', r.warnings.length ? 9000 : 3800);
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
    ${d.check_in || d.check_out ? html`<div class="small"><b>${hm(d.check_in) || '--:--'}</b> – <b>${hm(d.check_out) || '--:--'}</b></div>` : ''}
    ${['off', 'future'].includes(d.status) && !lv.length ? '' : (['present', 'ongoing'].includes(d.status) ? '' : statusBadge(DAY, d.status))}
    ${lv.filter((l) => !['leave', 'business', 'leave_business'].includes(d.status)).map((l) => badge(`${l.type_code || 'P'} ${l.part === 'am' ? 'sáng' : l.part === 'pm' ? 'chiều' : ''}`, l.kind === 'business' ? 'blue' : 'cyan'))}
    ${['leave', 'business', 'leave_business'].includes(d.status) ? html`<div class="small">${lv.map((l) => l.type_name).filter((x, i, a) => a.indexOf(x) === i).join(', ')}</div>` : ''}
    ${lateBadge(d.late_minutes, 'late', d.excused)} ${d.finalized ? lateBadge(d.early_minutes, 'early', d.excused) : ''}
    ${d.correction_id ? badge('Đã điều chỉnh', 'violet') : ''}${d.pending_correction_id ? badge('Đề xuất chờ duyệt', 'gray') : ''}
    ${d.ot_hours ? badge(`+${fmtN(d.ot_hours)} giờ làm thêm`, 'violet') : ''}
    ${d.date === td && d.status === 'ongoing' && !d.check_in ? html`<div class="small text-danger">Chưa chấm công vào</div>` : ''}`;
}

// ================================================================== CHẤM CÔNG CỦA TÔI
async function myPage(el, ctx) {
  const q = ctx.query;
  const month = validMonth(q.month);
  const uid = q.user_id ? Number(q.user_id) : null;
  const [m, data, counts] = await Promise.all([meta(), api.get('/attendance/my', { month, user_id: uid || '' }), api.get('/attendance/counts')]);
  const own = data.user.id === store.me.id;
  const conf = own && month <= todayStr().slice(0, 7) ? await api.get('/attendance/confirmation', { month }).catch(() => null) : null;
  const confCard = () => {
    if (!conf) return '';
    const c = conf.mine;
    return html`<div class="card mb att-confirm ${c ? (c.status === 'agree' ? 'ok' : 'warn') : ''}"><div class="card-body row wrap between" style="gap:12px">
      <div><b>Xác nhận bảng công ${monthLabel(month).toLowerCase()}</b>${conf.deadline ? html` <span class="small muted">(hạn ${fmtDate(conf.deadline)})</span>` : ''}
        <div class="small">${c ? (c.status === 'agree' ? html`Bạn đã đồng ý lúc ${fmtDateTime(c.updated_at)}` : html`Bạn đã gửi ý kiến lúc ${fmtDateTime(c.updated_at)}: <i>${c.comment}</i>`) : html`<span class="text-warning">Chưa xác nhận.</span> Kiểm tra các ngày bên dưới rồi chọn “Đồng ý” hoặc “Có ý kiến”.`}</div>
        ${c && c.response ? html`<div class="small">Phòng HCTH phản hồi (${fmtDateTime(c.responded_at)}): ${c.response}</div>` : ''}</div>
      ${conf.can_confirm ? html`<div class="row"><button class="btn success" data-conf="agree">${icon('check', 'sm')} Đồng ý</button><button class="btn" data-conf="comment">${icon('message', 'sm')} Có ý kiến</button></div>` : html`<span class="small muted">Bảng công đã chốt</span>`}
    </div></div>`;
  };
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
    const pol = t.policy || {};
    const punchOk = !(t.ip_required && !t.ip_allowed);
    const sh = d.shift;
    return html`<div class="card mb"><div class="card-body row wrap between" style="gap:16px">
      <div><div class="small muted">${WEEKDAYS[new Date().getDay()]}, ${fmtDate(td)}</div>
        <div style="font-size:18px;font-weight:700">${sh ? html`${sh.name} <span class="muted" style="font-weight:400">${sh.start_time}–${sh.end_time}${d.date !== td ? ` (ca ngày ${fmtDate(d.date)})` : ''}</span>` : 'Hôm nay không có ca làm việc'}</div>
        ${['leave', 'business', 'leave_business'].includes(d.status) ? html`<div>${statusBadge(DAY, d.status)}</div>` : ''}</div>
      <div class="row" style="gap:24px">
        <div><div class="small muted">Vào ca</div><div style="font-size:22px;font-weight:700">${hm(d.check_in) || '--:--'}</div>${lateBadge(d.late_minutes, 'late', d.excused)}</div>
        <div><div class="small muted">Ra ca</div><div style="font-size:22px;font-weight:700">${hm(d.check_out) || '--:--'}</div></div>
      </div>
      <div><div class="row"><button class="btn primary" data-punch="in" ${t.can_in && punchOk && !t.locked ? '' : raw('disabled')}>${icon('log-out', 'sm')} Vào ca</button>
        <button class="btn" data-punch="out" ${punchOk && !t.locked ? '' : raw('disabled')}>${icon('log-out', 'sm')} Ra ca</button></div>
        <div class="small mt muted">Cách chấm công: <b>${pol.mode_label || ''}</b> (${pol.source_label || ''})</div>
        ${pol.mode !== 'gps' && pol.mode !== 'none' ? html`<div class="small ${t.ip_allowed ? 'muted' : 'text-danger'}">IP của bạn: ${t.ip}, ${t.ip_restricted ? (t.ip_allowed ? 'thuộc mạng cơ quan' : 'ngoài dải mạng cơ quan') : 'chưa giới hạn dải IP'}</div>` : ''}
        ${t.needs_gps ? html`<div class="small muted">${icon('map-pin', 'sm')} Khi bấm chấm công, trình duyệt sẽ hỏi quyền vị trí${(pol.locations || []).length ? `; địa điểm hợp lệ: ${pol.locations.map((l) => `${l.name} (bán kính ${l.radius} m)`).join(', ')}` : ''}.</div>` : ''}</div>
    </div></div>`;
  };
  const actions = own ? html`<button class="btn" data-act="corr">${icon('edit', 'sm')} Tự đề xuất chấm công</button>
    <button class="btn" data-act="ot">${icon('clock', 'sm')} Đăng ký làm thêm</button>
    ${hasShiftGroup ? html`<button class="btn" data-act="swap">${icon('refresh', 'sm')} Đề xuất đổi ca</button><button class="btn" data-act="unav">${icon('x', 'sm')} Không sẵn sàng</button>` : ''}`
    : html`<a class="btn" href="#/attendance/timesheet${qs({ month: q.month })}">${icon('arrow-left', 'sm')} Bảng công tháng</a>`;
  el.innerHTML = String(html`${head(own ? 'Chấm công trên web, lịch làm việc, bảng công tháng của tôi' : `${data.user.full_name}, ${data.user.department_name || ''}`, actions)}
    ${navTabs(m, own ? 'my' : 'timesheet', counts)}
    ${todayCard()}
    ${confCard()}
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
    let geo = null;
    if (t && t.needs_gps) {
      try { toast('Đang lấy vị trí của thiết bị…', 'info', 2500); geo = await getPosition(); } catch (err) {
        if (!(t.policy && t.policy.mode === 'ip_or_gps' && t.ip_allowed)) { toast(err.message, 'error', 9000); b.disabled = false; return; }
      }
    }
    try { const r = await api.post('/attendance/punch', { kind: b.dataset.punch, ...(geo || {}) }); toast(r.message, r.day && r.day.late_minutes && b.dataset.punch === 'in' ? 'warning' : 'success', 6000); reload(); } catch (err) { toast(err.message, 'error', 9000); b.disabled = false; }
  });
  on(el, 'click', '[data-conf]', async (e, b) => {
    try {
      if (b.dataset.conf === 'agree') {
        if (!(await confirmDialog(`Xác nhận đồng ý với bảng công ${monthLabel(month).toLowerCase()} của bạn?`, { okText: 'Đồng ý' }))) return;
        await api.post('/attendance/confirmation', { month, status: 'agree' });
      } else {
        const c = await promptDialog({ title: `Ý kiến về bảng công ${monthLabel(month).toLowerCase()}`, label: 'Nội dung (ngày nào, sai lệch gì, đề nghị điều chỉnh)', multiline: true, required: true, okText: 'Gửi ý kiến' });
        if (!c) return;
        await api.post('/attendance/confirmation', { month, status: 'comment', comment: c });
      }
      toast('Đã ghi nhận xác nhận bảng công', 'success'); reload();
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=unav]', () => openUnavailability());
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
  const actual = type === 'overtime' && ['declared', 'none'].includes(q.actual) ? q.actual : '';
  try { rows = await api.get(path, { scope: scope === 'team' ? 'all' : scope, status: type === 'swap' && scope === 'approve' ? '' : (actual ? '' : status), month, actual }); } catch (e) { toastError(e); }
  const link = (patch) => `#/attendance/requests${qs({ type, scope, status: q.status, month: q.month, ...patch })}`;
  const table = () => {
    if (!rows.length) return html`<div class="card">${empty(scope === 'approve' ? 'Không có đề xuất nào chờ bạn duyệt' : 'Chưa có đề xuất nào', 'inbox')}</div>`;
    if (type === 'correction') {
      return html`<div class="table-wrap"><table class="table"><thead><tr><th>Người đề xuất</th><th>Ngày</th><th>Loại</th><th>Giờ vào/ra đề nghị</th><th>Lý do</th><th>Người duyệt</th><th>Trạng thái</th><th>Gửi lúc</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr class="clickable" data-open="${r.id}"><td>${userCell(r.user_id, r.department_name)}</td><td class="nowrap">${fmtDate(r.date)}</td><td class="small">${m.corr_kinds[r.kind] || r.kind}</td>
          <td class="nowrap">${r.check_in || '—'} đến ${r.check_out || '—'}</td><td class="small ellipsis" style="max-width:280px">${r.reason}</td><td class="small">${r.approver_name || ''}</td><td>${statusBadge(REQ, r.status)}</td><td class="small muted nowrap">${relTime(r.created_at)}</td></tr>`)}</tbody></table></div>`;
    }
    if (type === 'overtime') {
      const tot = rows.filter((r) => r.status === 'approved').reduce((a, r) => a + Number(r.hours), 0);
      return html`<div class="table-wrap"><table class="table"><thead><tr><th>Người làm thêm</th><th>Ngày</th><th>Khung giờ</th><th class="num">Số giờ</th><th>Hình thức</th><th>Nội dung</th><th>Người duyệt</th><th>Trạng thái</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr class="clickable" data-open="${r.id}"><td>${userCell(r.user_id, r.department_name)}</td><td class="nowrap">${fmtDate(r.date)}<div class="small muted">${DAYTYPE[r.day_type] || ''}</div></td>
          <td class="nowrap">${r.start_time}–${r.end_time}${r.actual_status === 'confirmed' && (r.actual_start !== r.start_time || r.actual_end !== r.end_time) ? html`<div class="small muted">thực tế ${r.actual_start}–${r.actual_end}</div>` : ''}</td>
          <td class="num bold">${fmtN(r.compute ? r.compute.hours : r.hours)}</td>
          <td class="small">${r.comp_mode === 'choice' ? (r.comp_choice === 'comp' ? 'Nghỉ bù' : 'Trả tiền') : (r.comp_mode_label || '')}${r.compute && r.compute.comp_hours ? html`<div class="muted">nghỉ bù ${fmtN(r.compute.comp_hours)} giờ</div>` : ''}</td>
          <td class="small">${r.reason}${r.warnings && r.warnings.length ? html`<div class="text-danger">${icon('alert', 'sm')} ${r.warnings.length} cảnh báo vượt giới hạn</div>` : ''}</td><td class="small">${r.approver_name || ''}</td>
          <td>${statusBadge(REQ, r.status)}${r.status === 'approved' && r.actual_status ? html`<div>${statusBadge(ACTUAL, r.actual_status)}</div>` : ''}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="3" class="bold">Tổng giờ đã duyệt (trong danh sách)</td><td class="num bold">${fmtN(tot)}</td><td colspan="4"></td></tr></tfoot></table></div>`;
    }
    return html`<div class="table-wrap"><table class="table"><thead><tr><th>Người đề xuất</th><th>Đổi với</th><th>Ngày đổi / trả ca</th><th>Ca hiện tại</th><th>Lý do</th><th>Người duyệt</th><th>Trạng thái</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="clickable" data-open="${r.id}"><td>${userCell(r.requester_id)}</td><td>${userCell(r.target_id)}</td><td class="nowrap">${fmtDate(r.date)}${r.target_date !== r.date ? html` / ${fmtDate(r.target_date)}` : ''}</td>
        <td class="small">${r.cells.map((c) => html`<div>${fmtDate(c.date).slice(0, 5)}: ${c.requester} và ${c.target}</div>`)}</td><td class="small">${r.reason}</td><td class="small">${r.approver_name || ''}</td><td>${statusBadge(REQ, r.status)}</td></tr>`)}</tbody></table></div>`;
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
      ${type === 'overtime' ? html`<select data-f="actual"><option value="">Mọi giờ thực tế</option><option value="declared" ${actual === 'declared' ? raw('selected') : ''}>Đã khai, chờ xác nhận${counts.overtime_actual ? ` (${counts.overtime_actual} chờ tôi)` : ''}</option><option value="none" ${actual === 'none' ? raw('selected') : ''}>Đã duyệt, chưa khai giờ thực tế</option></select>
        <button class="btn sm" data-act="otxlsx" title="Xuất danh sách làm thêm giờ ra Excel">${icon('download', 'sm')} Xuất Excel</button>` : ''}
      <span class="ml-auto small muted">${rows.length} đề xuất</span>
    </div>
    ${table()}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value || (i.dataset.f === 'status' ? 'all' : '') }, { replace: true })));
  on(el, 'click', '[data-act=otxlsx]', () => download(`/api/attendance/overtime${qs({ scope: scope === 'team' ? 'all' : scope, status, month, actual, format: 'xlsx' })}`));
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
      <div class="k">Giờ vào / ra đề nghị</div><div><b>${c.check_in || '—'}</b> đến <b>${c.check_out || '—'}</b></div>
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
  const c = o.compute;
  const split = c.split;
  const splitText = ['normal', 'weekend', 'holiday'].map((k) => [k, split.day[k], split.night[k]]).filter(([, a, b]) => a || b)
    .map(([k, a, b]) => `${DAYTYPE[k]}: ${fmtN(a)} giờ ban ngày${b ? `, ${fmtN(b)} giờ ban đêm` : ''}`).join('; ');
  const pc = o.punch_check;
  const md = modal({
    title: `Làm thêm giờ, ${o.full_name}`, size: 'lg',
    body: html`<div class="detail-grid mb">
      <div class="k">Ngày</div><div>${WEEKDAYS[parseDate(o.date).getDay()]}, ${fmtDate(o.date)} (${DAYTYPE[o.day_type] || ''})</div>
      <div class="k">Khung giờ đăng ký</div><div>${o.start_time}–${o.end_time}, <b>${fmtN(o.hours)} giờ</b></div>
      <div class="k">Giờ thực tế</div><div>${o.actual_status ? html`${statusBadge(ACTUAL, o.actual_status)} ${o.actual_start}–${o.actual_end} (${fmtN(o.actual_hours)} giờ)${o.actual_by_name ? html` <span class="small muted">${o.actual_status === 'confirmed' ? 'xác nhận' : 'khai'} bởi ${o.actual_by_name}, ${fmtDateTime(o.actual_at)}</span>` : ''}${o.actual_note ? html`<div class="small">${o.actual_note}</div>` : ''}`
    : html`<span class="muted">${o.status === 'approved' ? 'Chưa khai giờ thực tế (tính theo giờ đăng ký)' : '—'}</span>`}</div>
      <div class="k">Phân bổ giờ</div><div>${splitText || '—'}</div>
      <div class="k">Hình thức quy đổi</div><div>${o.comp_mode_label}${o.comp_mode === 'choice' ? html`: <b>${o.comp_choice === 'comp' ? 'nghỉ bù' : 'trả tiền'}</b>` : ''}
        <div class="small">${c.pay_share > 0 ? `Trả tiền: ${fmtN(c.weighted)} giờ quy đổi theo hệ số (ngày thường ${o.rates.normal}%, nghỉ hằng tuần ${o.rates.weekend}%, lễ ${o.rates.holiday}%, ban đêm cộng ${o.rates.night_bonus}% và ${o.rates.night_day_extra}% đơn giá ban ngày). ` : ''}${c.comp_hours ? `Nghỉ bù: ${fmtN(c.comp_hours)} giờ${o.comp_grant_id ? ' (đã cộng vào quỹ nghỉ bù)' : ''}.` : ''}</div></div>
      ${pc ? html`<div class="k">Đối chiếu chấm công</div><div>${pc.findings.map((f) => html`<div class="${f.ok ? 'text-success' : 'text-warning'}">${icon(f.ok ? 'check' : 'alert', 'sm')} ${f.text}</div>`)}
        <div class="small muted">Các lần chấm: ${pc.punches.length ? pc.punches.map((p) => fmtDateTime(p.ts)).join(', ') : 'không có'}; ngưỡng lệch ${pc.tolerance} phút</div></div>` : ''}
      <div class="k">Nội dung công việc</div><div class="pre">${o.reason}</div>
      ${o.live ? html`<div class="k">Tổng nếu duyệt</div><div>Tháng ${fmtN(o.live.month)}/${o.live.limits.month} giờ, năm ${fmtN(o.live.year)}/${o.live.limits.year} giờ, cả ngày ${fmtN(o.live.day)} giờ</div>` : ''}
      <div class="k">Cảnh báo</div><div>${warns && warns.length ? warns.map((w) => html`<div class="text-danger">${icon('alert', 'sm')} ${w}</div>`) : html`<span class="text-success">Trong giới hạn</span>`}</div>
      <div class="k">Người duyệt</div><div>${o.approver_name || '—'}</div>
      <div class="k">Trạng thái</div><div>${statusBadge(REQ, o.status)} ${o.decision_note ? html`<span class="small">${o.decision_note}</span>` : ''}</div>
    </div><div class="bold mb">${icon('clock', 'sm')} Lịch sử</div>${historyTimeline(o.history)}`,
    footer: html`${o.can.declare ? html`<button class="btn" data-ot-act="declare">${icon('clock', 'sm')} Khai giờ thực tế</button>` : ''}
      ${o.can.confirm ? html`<button class="btn primary" data-ot-act="confirm">${icon('check', 'sm')} Xác nhận giờ thực tế</button>` : ''}
      ${o.can.revoke ? html`<button class="btn danger" data-ot-act="revoke">${icon('undo', 'sm')} Thu hồi</button>` : ''}${decisionButtons(o.can)}`,
  });
  on(md.el, 'click', '[data-ot-act]', async (e, b) => {
    const a = b.dataset.otAct;
    try {
      if (a === 'revoke') {
        const reason = await promptDialog({ title: 'Thu hồi đăng ký làm thêm đã duyệt', label: 'Lý do (giờ nghỉ bù chưa dùng sẽ bị thu hồi)', required: true, multiline: true, okText: 'Thu hồi' });
        if (!reason) return;
        await api.post(`/attendance/overtime/${o.id}/revoke`, { reason }); toast('Đã thu hồi', 'success');
      } else {
        const r = await formModal({
          title: a === 'declare' ? 'Khai giờ làm thêm thực tế' : 'Xác nhận giờ làm thêm thực tế', size: 'sm',
          intro: html`<div class="small muted">Giờ đăng ký: ${o.start_time}–${o.end_time}.${pc && pc.punch_start ? ` Dữ liệu chấm công trong khung: ${pc.punch_start} đến ${pc.punch_end}.` : ''} ${a === 'confirm' ? 'Quỹ nghỉ bù (nếu có) được cập nhật theo giờ xác nhận.' : 'Người duyệt sẽ xác nhận sau khi đối chiếu chấm công.'}</div>`,
          values: { start_time: o.actual_start || o.start_time, end_time: o.actual_end || o.end_time },
          fields: [{ name: 'start_time', label: 'Bắt đầu thực tế', type: 'time', required: true }, { name: 'end_time', label: 'Kết thúc thực tế', type: 'time', required: true }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
          submitText: a === 'declare' ? 'Gửi khai báo' : 'Xác nhận',
          onSubmit: (v) => api.post(`/attendance/overtime/${o.id}/${a === 'declare' ? 'actual' : 'confirm-actual'}`, v),
        });
        if (!r) return;
        toast(r.punch_check && !r.punch_check.ok ? `Đã ghi nhận; lưu ý: ${r.punch_check.findings.filter((f) => !f.ok).map((f) => f.text).join('; ')}` : 'Đã ghi nhận', r.punch_check && !r.punch_check.ok ? 'warning' : 'success', 8000);
      }
      md.close(); after();
    } catch (err) { toastError(err); }
  });
  bindDecision(md, `/attendance/overtime/${o.id}`, after, {
    confirmApprove: warns && warns.length ? () => confirmDialog(`Đăng ký này VƯỢT giới hạn làm thêm giờ:\n\n${warns.join('\n')}\n\nVẫn duyệt?`, { title: 'Cảnh báo vượt giới hạn', okText: 'Vẫn duyệt', danger: true }) : null,
  });
}

async function swapDetail(id, after) {
  let s;
  try { s = await api.get(`/attendance/swaps/${id}`); } catch (e) { toastError(e); return; }
  const md = modal({
    title: `Đổi ca — ${s.requester_name} và ${s.target_name}`, size: 'lg',
    body: html`<div class="detail-grid mb">
      <div class="k">Ngày đổi ca</div><div>${fmtDate(s.date)}${s.target_date !== s.date ? html`, ngày trả ca ${fmtDate(s.target_date)}` : ''}</div>
      <div class="k">Lịch hiện tại</div><div>${s.cells.map((c) => html`<div>${fmtDate(c.date)}: <b>${s.requester_name}</b> ${c.requester} và <b>${s.target_name}</b> ${c.target}</div>`)}</div>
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
  const [data, opens] = await Promise.all([api.get('/attendance/schedule', { group_id: gid, month }), api.get('/attendance/open-shifts', { group_id: gid, month })]);
  const unav = new Map();
  for (const u of data.unavailable || []) {
    for (let d = u.from_date < data.from ? data.from : u.from_date; d <= u.to_date && d <= data.to; d = addDays(d, 1)) unav.set(`${u.user_id}|${d}`, u);
  }
  const isLockedDay = (d) => (data.schedule_locks || []).some((l) => d >= l.from_date && d <= l.to_date);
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
      ${data.days.map((d) => { const un = unav.get(`${u.id}|${d.date}`); return html`<td class="center ${un ? 'att-unav' : ''} ${isLockedDay(d.date) ? 'att-locked' : ''}" data-cell="${u.id}|${d.date}" style="padding:4px 2px;${dayStyle(d)};${editable && !isLockedDay(d.date) ? 'cursor:pointer' : ''}"
        title="${un ? `Không sẵn sàng${un.from_time ? ` ${un.from_time}–${un.to_time}` : ''}${un.reason ? `: ${un.reason}` : ''}` : (isLockedDay(d.date) ? 'Lịch đã khóa' : '')}">${cellHtml(u.id, d.date)}</td>`; })}</tr>`)}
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
        ${data.can_edit ? html`<button class="btn" data-act="openshift" ${editable ? '' : raw('disabled')}>${icon('plus', 'sm')} Đăng ca mở</button>
          <button class="btn" data-act="lockrange">${icon('lock', 'sm')} Khóa phân ca</button>
          <button class="btn" data-act="copy" ${editable ? '' : raw('disabled')}>${icon('copy', 'sm')} Sao chép tuần</button>
          <button class="btn primary" data-act="publish" ${editable && data.drafts ? '' : raw('disabled')}>${icon('send', 'sm')} Xuất bản lịch${data.drafts ? ` (${data.drafts})` : ''}</button>` : ''}
        ${m.groups.some((x) => x.member_ids.includes(store.me.id)) ? html`<button class="btn" data-act="swap">${icon('refresh', 'sm')} Đề xuất đổi ca</button><button class="btn" data-act="unav">${icon('x', 'sm')} Không sẵn sàng</button>` : ''}`)}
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
      ${openShiftsPanel(opens)}
      ${locksPanel(data)}
      ${data.swaps.length ? html`<div class="card mt"><div class="card-head">${icon('refresh', 'sm')}<h3>Đề xuất đổi ca chờ duyệt (${data.swaps.length})</h3></div><div class="card-body">
        ${data.swaps.map((s) => html`<div class="row mb"><a href="#/attendance/requests?type=swap&open=${s.id}">${s.requester_name} và ${s.target_name}</a><span class="small muted">ngày ${fmtDate(s.date)}${s.target_date !== s.date ? ` / ${fmtDate(s.target_date)}` : ''} — ${s.reason}</span></div>`)}</div></div>` : ''}
      <p class="small muted mt">${g.schedule_only ? 'Nhóm chỉ làm việc theo lịch: ngày không phân ca được tính là ngày nghỉ.' : 'Ngày không phân ca: thành viên theo ca hành chính mặc định vào ngày làm việc.'}
        Ô viền nét đứt: chưa xuất bản; bấm “Xuất bản lịch” để thông báo cho người được phân ca. Ca qua đêm (VD 18:00–06:00) ghi vào ngày bắt đầu ca.
        Ô gạch chéo: người đó khai báo không sẵn sàng; cột tô xám đậm: lịch đã khóa.</p>`);
  };
  render();
  const apply = async (uid, date, b) => {
    const item = { user_id: uid, date, shift_id: /^\d+$/.test(b) ? Number(b) : null, is_off: b === 'off' };
    try {
      const r = await api.put('/attendance/schedule', { group_id: gid, items: [item] });
      (r.warnings || []).forEach((w) => toast(w, 'warning', 7000));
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
  on(el, 'click', '[data-act=unav]', () => openUnavailability(reload));
  on(el, 'click', '[data-act=openshift]', async () => {
    const r = await formModal({
      title: `Đăng ca mở, nhóm “${g.name}”`, size: 'sm', values: { date: todayStr() < `${month}-01` ? `${month}-01` : todayStr(), slots: 1, shift_id: shifts[0] ? shifts[0].id : '' },
      intro: html`<div class="small muted">Thành viên nhóm nhận thông báo và tự đăng ký; bạn chấp nhận người nhận ca, hệ thống tự ghi vào lịch (đã xuất bản).</div>`,
      fields: [
        { name: 'date', label: 'Ngày', type: 'date', required: true, min: todayStr() },
        { name: 'shift_id', label: 'Ca', type: 'select', numeric: true, required: true, options: shifts.map((x) => ({ value: x.id, label: `${x.code}, ${x.name} (${x.label})` })) },
        { name: 'slots', label: 'Số người cần', type: 'number', min: 1, max: 50, required: true },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      ],
      onSubmit: (v) => api.post('/attendance/open-shifts', { ...v, group_id: gid }),
    });
    if (r) { toast(`Đã đăng ca mở, thông báo ${r.notified} người`, 'success'); reload(); }
  });
  on(el, 'click', '[data-act=lockrange]', async () => {
    const r = await formModal({
      title: 'Khóa phân ca theo khoảng ngày', size: 'sm', values: { from_date: `${month}-01`, to_date: data.to, scope: 'group' },
      intro: html`<div class="small muted">Trong khoảng khóa, không ai sửa lịch, sao chép tuần, đăng ca mở hay đổi ca. Khóa toàn cơ quan chỉ Phòng HCTH thực hiện.</div>`,
      fields: [
        { name: 'scope', label: 'Phạm vi', type: 'radio', options: [{ value: 'group', label: `Nhóm “${g.name}”` }, ...(m.perms.manage ? [{ value: 'all', label: 'Toàn cơ quan' }] : [])] },
        { name: 'from_date', label: 'Từ ngày', type: 'date', required: true }, { name: 'to_date', label: 'Đến ngày', type: 'date', required: true },
        { name: 'reason', label: 'Lý do', type: 'textarea', rows: 2 },
      ],
      onSubmit: (v) => api.post('/attendance/schedule-locks', { from_date: v.from_date, to_date: v.to_date, reason: v.reason, group_id: v.scope === 'all' ? null : gid }),
    });
    if (r) { toast('Đã khóa phân ca', 'success'); reload(); }
  });
  on(el, 'click', '[data-unlock]', async (e, b) => {
    if (!(await confirmDialog('Mở khóa khoảng phân ca này?', { okText: 'Mở khóa' }))) return;
    try { await api.del(`/attendance/schedule-locks/${b.dataset.unlock}`); toast('Đã mở khóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-os]', async (e, b) => {
    const [act, id] = b.dataset.os.split(':');
    try {
      if (act === 'claim') {
        const note = await promptDialog({ title: 'Đăng ký nhận ca mở', label: 'Ghi chú (không bắt buộc)', okText: 'Đăng ký' });
        if (note === null) return;
        await api.post(`/attendance/open-shifts/${id}/claim`, { note }); toast('Đã đăng ký, chờ người phụ trách chấp nhận', 'success');
      } else if (act === 'unclaim') {
        await api.post(`/attendance/open-claims/${id}/cancel`); toast('Đã hủy đăng ký', 'success');
      } else if (act === 'cancel') {
        if (!(await confirmDialog('Hủy ca mở này? Người đã đăng ký sẽ nhận thông báo.', { danger: true, okText: 'Hủy ca mở' }))) return;
        await api.post(`/attendance/open-shifts/${id}/cancel`); toast('Đã hủy ca mở', 'success');
      } else if (act === 'approve') {
        const r = await api.post(`/attendance/open-claims/${id}/approve`, {}); toast(r.filled ? 'Đã chấp nhận; ca đã đủ người' : 'Đã chấp nhận, lịch đã cập nhật', 'success');
      } else if (act === 'reject') {
        const reason = await promptDialog({ title: 'Không chấp nhận', label: 'Lý do', required: true, okText: 'Xác nhận' });
        if (!reason) return;
        await api.post(`/attendance/open-claims/${id}/reject`, { reason }); toast('Đã ghi nhận', 'success');
      }
      reload();
    } catch (err) { toastError(err); }
  });
}

/** Bảng ca mở trong tháng của nhóm. */
function openShiftsPanel(opens) {
  if (!opens.length) return '';
  const ST = { open: ['Đang mở', 'blue'], filled: ['Đủ người', 'green'] };
  const CL = { pending: ['Chờ chấp nhận', 'orange'], approved: ['Đã nhận ca', 'green'], rejected: ['Không chấp nhận', 'gray'], cancelled: ['Đã hủy', 'gray'] };
  return html`<div class="card mt"><div class="card-head">${icon('calendar', 'sm')}<h3>Ca mở trong tháng (${opens.length})</h3></div>
    <div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Ngày</th><th>Ca</th><th class="num">Đã nhận</th><th>Đăng ký</th><th>Trạng thái</th><th></th></tr></thead>
    <tbody>${opens.map((o) => html`<tr><td class="nowrap">${WEEKDAYS[parseDate(o.date).getDay()]}, ${fmtDate(o.date)}</td>
      <td>${badge(o.shift_code || '', shiftColor(o.shift_color))} ${o.shift_name || ''} <span class="small muted">${o.start_time}–${o.end_time}</span>${o.note ? html`<div class="small muted">${o.note}</div>` : ''}</td>
      <td class="num">${o.approved_count}/${o.slots}</td>
      <td class="small">${o.claims.length ? o.claims.map((c) => html`<div class="row" style="gap:6px">${c.full_name} ${statusBadge(CL, c.status)}
        ${o.can_schedule && c.status === 'pending' && o.status === 'open' ? html`<button class="btn xs" data-os="approve:${c.id}">Chấp nhận</button><button class="btn xs" data-os="reject:${c.id}">Không</button>` : ''}</div>`) : html`<span class="muted">Chưa có</span>`}</td>
      <td>${statusBadge(ST, o.status)}${o.my_claim ? html`<div>${statusBadge(CL, o.my_claim.status)}</div>` : ''}</td>
      <td class="nowrap">${o.can_claim ? html`<button class="btn xs primary" data-os="claim:${o.id}">Đăng ký nhận ca</button>` : ''}
        ${o.my_claim && o.my_claim.status === 'pending' ? html`<button class="btn xs" data-os="unclaim:${o.my_claim.id}">Hủy đăng ký</button>` : ''}
        ${o.can_schedule && o.status === 'open' ? html`<button class="btn xs ghost" data-os="cancel:${o.id}" title="Hủy ca mở">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div></div>`;
}
/** Các khoảng khóa phân ca giao với tháng đang xem. */
function locksPanel(data) {
  const ls = data.schedule_locks || [];
  if (!ls.length) return '';
  return html`<div class="card mt"><div class="card-head">${icon('lock', 'sm')}<h3>Khoảng phân ca đã khóa</h3></div><div class="card-body">
    ${ls.map((l) => html`<div class="row mb"><b>${fmtDate(l.from_date)} đến ${fmtDate(l.to_date)}</b><span class="small muted">${l.group_id ? 'Nhóm này' : 'Toàn cơ quan'}${l.reason ? `, ${l.reason}` : ''}, khóa bởi ${l.created_by_name || ''}</span>
      ${data.can_edit && (l.group_id || store.can('attendance.manage')) ? html`<button class="btn xs ml-auto" data-unlock="${l.id}">${icon('unlock', 'sm')} Mở khóa</button>` : ''}</div>`)}</div></div>`;
}

/** Hộp thoại khai báo không sẵn sàng của tôi. */
async function openUnavailability(after) {
  const load = () => api.get('/attendance/unavailability', { from: todayStr() });
  let list = await load();
  const md = modal({ title: 'Khai báo không sẵn sàng', size: 'lg', body: '', footer: html`<button class="btn" data-close>Đóng</button><button class="btn primary" data-add>${icon('plus', 'sm')} Thêm khai báo</button>`, onClose: () => { if (after) after(); } });
  const render = () => {
    md.body.innerHTML = String(html`<p class="small muted">Người phụ trách phân ca thấy các ngày bạn không sẵn sàng (lý do chỉ người phụ trách xem được) và được cảnh báo khi phân ca vào những ngày này; bạn không đăng ký được ca mở trong ngày đã khai báo.</p>
      ${list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Từ ngày</th><th>Đến ngày</th><th>Khung giờ</th><th>Lý do</th><th></th></tr></thead>
        <tbody>${list.map((u) => html`<tr><td>${fmtDate(u.from_date)}</td><td>${fmtDate(u.to_date)}</td><td>${u.from_time ? `${u.from_time}–${u.to_time}` : 'Cả ngày'}</td><td class="small">${u.reason || ''}</td>
          <td><button class="btn xs ghost" data-del-un="${u.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>` : empty('Chưa có khai báo nào', 'calendar')}`);
  };
  render();
  on(md.el, 'click', '[data-add]', async () => {
    const r = await formModal({
      title: 'Thêm khai báo không sẵn sàng', size: 'sm', values: { from_date: todayStr() },
      fields: [
        { name: 'from_date', label: 'Từ ngày', type: 'date', required: true, min: todayStr() }, { name: 'to_date', label: 'Đến ngày', type: 'date', help: 'Để trống: một ngày' },
        { name: 'from_time', label: 'Từ giờ', type: 'time', help: 'Để trống: cả ngày' }, { name: 'to_time', label: 'Đến giờ', type: 'time' },
        { name: 'reason', label: 'Lý do', type: 'textarea', rows: 2 },
      ],
      onSubmit: (v) => api.post('/attendance/unavailability', v),
    });
    if (r) { toast('Đã khai báo', 'success'); list = await load(); render(); }
  });
  on(md.el, 'click', '[data-del-un]', async (e, b) => {
    if (!(await confirmDialog('Xóa khai báo này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/attendance/unavailability/${b.dataset.delUn}`); list = await load(); render(); } catch (err) { toastError(err); }
  });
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
  const ap = data.approval;
  const approvalCard = () => {
    if (!ap || !ap.levels.length) return '';
    const S = { done: 'done', current: 'current', waiting: '' };
    return html`<div class="card mb"><div class="card-head">${icon('check-square', 'sm')}<h3>Duyệt bảng công ${monthLabel(month).toLowerCase()}</h3>
      <div class="actions">${data.can.approve ? html`<button class="btn sm primary" data-act="approve">${icon('check', 'sm')} Duyệt</button><button class="btn sm" data-act="reject">${icon('undo', 'sm')} Trả lại</button>` : ''}</div></div>
      <div class="card-body"><div class="steps">${ap.levels.map((l, i) => html`<div class="step ${S[l.status]}"><span class="n">${i + 1}</span>${l.label}${l.approvals.length && l.key !== 'dept_head' ? html`: ${l.approvals[l.approvals.length - 1].full_name}` : ''}</div>`)}</div>
      ${st.status === 'open' ? html`<div class="small muted mt">Bảng công chưa chốt. Sau khi Phòng HCTH chốt, bảng công lần lượt qua các cấp trên; chỉ bảng “Đã duyệt” mới được dùng để tính lương.</div>` : ''}
      ${(ap.levels.find((l) => l.key === 'dept_head') || {}).departments && st.status !== 'open' ? html`<details class="mt"><summary class="small">Trưởng phòng duyệt theo phòng (${ap.levels.find((l) => l.key === 'dept_head').departments.filter((d) => d.approved_at).length}/${ap.levels.find((l) => l.key === 'dept_head').departments.length})</summary>
        <div class="small">${ap.levels.find((l) => l.key === 'dept_head').departments.map((d) => html`<div>${d.name}: ${d.approved_at ? html`<span class="text-success">đã duyệt bởi ${d.approved_by}, ${fmtDateTime(d.approved_at)}</span>` : html`<span class="muted">chờ ${d.head_name || 'Phòng HCTH (phòng chưa có trưởng phòng)'}</span>`}</div>`)}</div></details>` : ''}
      ${st.return_reason && st.status === 'open' ? html`<div class="small text-warning mt">Lần trước bị trả lại bởi ${st.returned_by_name || ''} (${fmtDateTime(st.returned_at)}): ${st.return_reason}</div>` : ''}</div></div>`;
  };
  const cf = data.confirm;
  el.innerHTML = String(html`${head('Tổng hợp công theo người và ngày; Phòng HCTH chốt, các cấp duyệt', html`
      <a class="btn" href="#/attendance/timesheet/print${qs({ month: q.month, department_id: q.department_id })}">${icon('printer', 'sm')} In bảng công</a>
      <button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel</button>
      ${m.perms.proxy ? html`<button class="btn" data-act="proxy">${icon('users', 'sm')} Chấm công hộ</button>` : ''}
      ${data.can.lock ? html`<button class="btn primary" data-act="lock">${icon('lock', 'sm')} Chốt bảng công</button>` : ''}
      ${data.can.unlock ? html`<button class="btn" data-act="unlock">${icon('unlock', 'sm')} Mở lại</button>` : ''}`)}
    ${navTabs(m, 'timesheet', counts)}
    ${approvalCard()}
    ${cf ? html`<div class="card card-body mb row wrap" style="gap:12px"><span>${icon('user-check', 'sm')} Xác nhận bảng công của nhân viên: <b>${cf.agree}</b> đồng ý, <b class="${cf.comment ? 'text-warning' : ''}">${cf.comment}</b> có ý kiến, <b class="${cf.none ? 'text-danger' : ''}">${cf.none}</b> chưa xác nhận (trên ${cf.total} người)</span>
      <span class="ml-auto row"><button class="btn sm" data-act="confirms">${icon('list', 'sm')} Xem tình trạng</button>${data.can.confirm_request ? html`<button class="btn sm" data-act="remind">${icon('bell', 'sm')} Đề nghị, nhắc xác nhận</button>` : ''}</span></div>` : ''}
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
        <td class="num">${r.summary.viol_under30 || ''}</td><td class="num ${r.summary.demote_flag ? 'text-danger bold' : ''}" title="${r.summary.demote_flag ? 'Từ 05 lần/tháng, căn cứ hạ 01 bậc xếp loại' : ''}">${r.summary.viol_over30 || ''}${r.summary.demote_flag ? html` ${icon('alert', 'sm')}` : ''}</td>
        <td class="num">${n2(r.summary.ot_hours)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có nhân sự trong phạm vi lọc', 'users')}</div>`}
    <p class="small muted mt">Ký hiệu: ${(data.legend || []).map((x) => `${x.code}: ${x.label.toLowerCase()}`).join('; ')}. Ô “A/B”: buổi sáng A, buổi chiều B; M10 đi muộn 10 phút; S15 về sớm 15 phút; * đã điều chỉnh theo đề xuất chấm công được duyệt; “P2g”: nghỉ theo giờ.
      Màu xám: đã giải trình, không tính vi phạm. Dấu cảnh báo ở cột “≥30′”: đi muộn/về sớm từ 30 phút từ 05 lần/tháng, căn cứ hạ 01 bậc (QĐ 09, HD Điều 4.1.a(i)). Ký hiệu do Phòng HCTH cấu hình tại Thiết lập.</p>`);
  bindMonthNav(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-uid]', (e, t) => ctx.navigate(`/attendance${qs({ user_id: t.dataset.uid, month: q.month })}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/attendance/timesheet${qs({ ...filter, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=proxy]', async () => { if (await openProxyPunch()) reload(); });
  on(el, 'click', '[data-act=confirms]', () => openConfirmations(month, reload));
  on(el, 'click', '[data-act=remind]', async () => {
    const r = await formModal({
      title: `Đề nghị xác nhận bảng công ${monthLabel(month).toLowerCase()}`, size: 'sm',
      intro: html`<div class="small muted">Gửi thông báo đến những người chưa xác nhận (${cf ? cf.none : ''} người). Có thể gửi lại nhiều lần để nhắc.</div>`,
      fields: [{ name: 'deadline', label: 'Hạn xác nhận', type: 'date' }, { name: 'note', label: 'Lời nhắn', type: 'textarea', rows: 2 }],
      submitText: 'Gửi', onSubmit: (v) => api.post('/attendance/confirmations/remind', { month, ...v }),
    });
    if (r) { toast(`Đã gửi đến ${r.reminded} người`, 'success'); reload(); }
  });
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=lock]', async () => {
    const note = await promptDialog({ title: `Chốt bảng công ${monthLabel(month).toLowerCase()}`, label: 'Ghi chú (không bắt buộc). Sau khi chốt, không thể chấm công, phân ca, đề xuất cho tháng này.', multiline: true, okText: 'Chốt' });
    if (note === null) return;
    try { const r = await api.post('/attendance/timesheet/lock', { month, note }); toast(`Đã chốt bảng công (${r.users} người)${r.pending_requests ? `; còn ${r.pending_requests} đề xuất chờ duyệt` : ''}${r.unconfirmed ? `; ${r.unconfirmed} người chưa xác nhận` : ''}`, r.pending_requests || r.unconfirmed ? 'warning' : 'success', 8000); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=approve]', async () => {
    const lv = ap.levels.find((l) => l.key === ap.current) || {};
    const depts = ap.current === 'dept_head' ? (lv.departments || []).filter((d) => ap.can.departments.includes(d.id)) : [];
    const r = await formModal({
      title: `Duyệt bảng công ${monthLabel(month).toLowerCase()}: ${lv.label || ''}`, size: 'sm', submitText: 'Duyệt',
      values: { department_ids: depts.map((d) => d.id) },
      fields: [
        depts.length > 1 ? { name: 'department_ids', label: 'Phòng duyệt', type: 'checks', required: true, options: depts.map((d) => ({ value: d.id, label: d.name })) } : null,
        { name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 2 },
      ].filter(Boolean),
      onSubmit: (v) => api.post('/attendance/timesheet/approve', { month, note: v.note, department_ids: (v.department_ids || []).map(Number) }),
    });
    if (r) { toast(r.approved ? 'Bảng công đã được duyệt hoàn tất' : 'Đã duyệt; chuyển cấp tiếp theo', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const reason = await promptDialog({ title: 'Trả lại bảng công', label: 'Lý do trả lại (bảng công được mở lại để điều chỉnh, các cấp đã duyệt bị hủy)', required: true, multiline: true, okText: 'Trả lại' });
    if (!reason) return;
    try { await api.post('/attendance/timesheet/reject', { month, reason }); toast('Đã trả lại bảng công', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=unlock]', async () => {
    const reason = await promptDialog({ title: 'Mở lại bảng công', label: 'Lý do mở lại', required: true, multiline: true, okText: 'Mở lại' });
    if (!reason) return;
    try { await api.post('/attendance/timesheet/unlock', { month, reason }); toast('Đã mở lại bảng công', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ================================================================== THIẾT LẬP (Phòng HCTH)
const SETUP_TABS = {
  shifts: 'Ca làm việc', groups: 'Nhóm phân ca', settings: 'Dải IP và giới hạn', locations: 'Địa điểm chấm công', policies: 'Áp dụng cách chấm công',
  overtime: 'Làm thêm giờ, duyệt bảng công', symbols: 'Ký hiệu bảng công', import: 'Nhập dữ liệu máy chấm công', punches: 'Nhật ký chấm công', proxy: 'Chấm công hộ',
};

async function openShiftForm(s = null) {
  return formModal({
    title: s ? `Sửa ca: ${s.code}` : 'Thêm ca làm việc', size: 'lg',
    fields: [
      { name: 'code', label: 'Mã ca', required: true, placeholder: 'VD: BVD' },
      { name: 'name', label: 'Tên ca', required: true, placeholder: 'VD: Ca bảo vệ đêm' },
      { name: 'start_time', label: 'Giờ vào ca', type: 'time', required: true },
      { name: 'end_time', label: 'Giờ ra ca', type: 'time', required: true, help: 'Nhỏ hơn giờ vào: ca qua đêm (ra ca hôm sau); bằng giờ vào: ca 24 giờ' },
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
  const ex = await setupExtra(tab, m, reload);
  if (ex) { body = ex.body; after = () => ex.after(el); } else if (tab === 'shifts') {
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

// ================================================================== CHẤM CÔNG HỘ, XÁC NHẬN BẢNG CÔNG, IN BẢNG CÔNG
/** Chấm công hộ cho nhiều người (người phụ trách / Phòng HCTH), bắt buộc lý do. */
async function openProxyPunch() {
  const manage = store.can('attendance.manage');
  const mine = new Set([...(store.me.directReportIds || [])]);
  const depts = new Set(store.me.managedDeptIds || []);
  const r = await formModal({
    title: 'Chấm công hộ', size: 'lg', values: { date: todayStr(), check_in: '07:30', check_out: '17:00' },
    intro: html`<div class="small muted">Thêm dữ liệu chấm công cho nhân sự mình phụ trách khi máy chấm công hỏng, đi công tác tập thể… Dữ liệu ghi nguồn “Chấm công hộ”, người được chấm hộ nhận thông báo; mọi lần chấm hộ được ghi nhật ký.
      Nội quy cơ quan (Điều 4) nghiêm cấm chấm công thay để gian lận thời gian.</div>`,
    fields: [
      { name: 'user_ids', label: 'Nhân sự', type: 'users', required: true, filter: (u) => manage || ((mine.has(u.id) || depts.has(u.department_id)) && u.id !== store.me.id) },
      { name: 'date', label: 'Ngày', type: 'date', required: true, max: todayStr() },
      { name: 'check_in', label: 'Giờ vào', type: 'time', help: 'Để trống nếu chỉ chấm giờ ra' }, { name: 'check_out', label: 'Giờ ra', type: 'time', help: 'Nhỏ hơn giờ vào: ra ca sáng hôm sau' },
      { name: 'reason', label: 'Lý do chấm công hộ', type: 'textarea', rows: 2, required: true },
    ],
    submitText: 'Ghi nhận',
    onSubmit: async (v) => {
      if (!v.check_in && !v.check_out) throw new Error('Nhập giờ vào và/hoặc giờ ra');
      return api.post('/attendance/proxy-punch', v);
    },
  });
  if (!r) return null;
  const bad = r.results.filter((x) => !x.ok);
  toast(`Đã chấm công hộ ${r.done}/${r.total} người${bad.length ? `; không thực hiện: ${bad.map((x) => `${x.full_name || `#${x.user_id}`} (${x.error})`).join(', ')}` : ''}`, bad.length ? 'warning' : 'success', 8000);
  return r;
}

/** Tình trạng xác nhận bảng công: lọc, nhắc người chưa xác nhận, phản hồi ý kiến. */
async function openConfirmations(month, after) {
  let data = await api.get('/attendance/confirmations', { month });
  let filter = 'all';
  const ST = { agree: ['Đồng ý', 'green'], comment: ['Có ý kiến', 'orange'], none: ['Chưa xác nhận', 'gray'] };
  const md = modal({ title: `Xác nhận bảng công ${monthLabel(month).toLowerCase()}`, size: 'lg', body: '', footer: html`<button class="btn" data-close>Đóng</button>`, onClose: () => after && after() });
  const render = () => {
    const rows = data.rows.filter((x) => filter === 'all' || x.status === filter);
    md.body.innerHTML = String(html`<div class="filters"><div class="btn-group">${[['all', `Tất cả (${data.stats.total})`], ['agree', `Đồng ý (${data.stats.agree})`], ['comment', `Có ý kiến (${data.stats.comment})`], ['none', `Chưa xác nhận (${data.stats.none})`]]
      .map(([k, l]) => html`<button class="btn sm ${filter === k ? 'active' : ''}" data-flt="${k}">${l}</button>`)}</div>
      ${data.deadline ? html`<span class="small muted">Hạn xác nhận: ${fmtDate(data.deadline)}</span>` : ''}
      ${data.can_remind && data.stats.none && data.sheet_status === 'open' ? html`<button class="btn sm ml-auto" data-remind-sel>${icon('bell', 'sm')} Nhắc người đã chọn</button>` : ''}</div>
      ${rows.length ? html`<div class="table-wrap" style="max-height:58vh;overflow:auto"><table class="table"><thead><tr><th></th><th>Nhân sự</th><th>Tình trạng</th><th>Ý kiến, phản hồi</th><th>Đã nhắc</th></tr></thead>
        <tbody>${rows.map((x) => html`<tr><td>${x.status === 'none' && data.can_remind ? html`<input type="checkbox" data-pick="${x.user_id}">` : ''}</td><td>${userCell(x.user_id, x.department_name)}</td>
          <td>${statusBadge(ST, x.status)}${x.confirmed_at ? html`<div class="small muted">${fmtDateTime(x.confirmed_at)}</div>` : ''}</td>
          <td class="small">${x.comment || ''}${x.response ? html`<div class="text-success">Phản hồi: ${x.response}</div>` : ''}
            ${x.status === 'comment' && data.can_remind ? html`<div><button class="btn xs" data-respond="${x.user_id}">${icon('message', 'sm')} Phản hồi</button></div>` : ''}</td>
          <td class="small">${x.remind_count ? `${x.remind_count} lần, ${fmtDateTime(x.reminded_at)}` : ''}</td></tr>`)}</tbody></table></div>` : empty('Không có ai trong mục này', 'users')}`);
  };
  render();
  const reloadData = async () => { data = await api.get('/attendance/confirmations', { month }); render(); };
  on(md.el, 'click', '[data-flt]', (e, b) => { filter = b.dataset.flt; render(); });
  on(md.el, 'click', '[data-remind-sel]', async () => {
    const ids = $$('[data-pick]:checked', md.el).map((x) => Number(x.dataset.pick));
    if (!ids.length) { toast('Chọn người cần nhắc (ô đánh dấu ở cột đầu)', 'warning'); return; }
    try { const r = await api.post('/attendance/confirmations/remind', { month, user_ids: ids }); toast(`Đã nhắc ${r.reminded} người`, 'success'); await reloadData(); } catch (err) { toastError(err); }
  });
  on(md.el, 'click', '[data-respond]', async (e, b) => {
    const resp = await promptDialog({ title: 'Phản hồi ý kiến về bảng công', label: 'Nội dung phản hồi (đã điều chỉnh gì, hướng dẫn tự đề xuất chấm công…)', multiline: true, required: true, okText: 'Gửi' });
    if (!resp) return;
    try { await api.post(`/attendance/confirmations/${b.dataset.respond}/respond`, { month, response: resp }); toast('Đã gửi phản hồi', 'success'); await reloadData(); } catch (err) { toastError(err); }
  });
}

/** Mẫu in bảng chấm công tháng theo thể thức hành chính (khổ A4 ngang). */
async function printTimesheetPage(el, ctx) {
  css();
  const q = ctx.query;
  const month = validMonth(q.month);
  const d = await api.get('/attendance/timesheet/print', { month, department_id: q.department_id || '' });
  ctx.setTitle(`In bảng công ${monthLabel(month).toLowerCase()}`);
  const n2 = (v) => (v ? fmtN(v) : '');
  const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/attendance/timesheet${qs({ month: q.month })}">Bảng công tháng</a>`, title: `In bảng chấm công ${monthLabel(month).toLowerCase()}`,
    sub: d.sheet_status === 'approved' ? 'Bảng công đã duyệt' : d.sheet_status === 'locked' ? 'Bảng công đã chốt, đang trình duyệt' : 'Bảng công chưa chốt (bản xem trước)',
    actions: html`<select data-f="department_id" style="width:auto"><option value="">Toàn cơ quan (trong phạm vi được xem)</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === String(q.department_id || '') ? raw('selected') : ''}>${x.name}</option>`)}</select>
      <button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet landscape att-print">
    <div class="att-print-head"><div>${String(d.parent || '').toUpperCase()}<br><b>${String(d.org || '').toUpperCase()}</b><div class="att-line"></div></div>
      <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><div class="att-line"></div></div></div>
    <h3 class="att-print-title">BẢNG CHẤM CÔNG</h3>
    <div class="center">Tháng ${month.slice(5, 7)} năm ${month.slice(0, 4)}${d.department ? html`<br>Đơn vị: ${d.department}` : ''}</div>
    <table class="att-print-table"><thead><tr><th rowspan="2">STT</th><th rowspan="2">Họ và tên</th><th rowspan="2">Chức danh</th>
      <th colspan="${d.days.length}">Ngày trong tháng</th><th colspan="5">Quy ra công</th></tr>
      <tr>${d.days.map((x) => html`<th class="${x.dow === 0 || x.dow === 6 || x.holiday ? 'att-wk' : ''}">${Number(x.date.slice(8, 10))}<br><span class="att-dow">${DOW[x.dow]}</span></th>`)}
        <th>Công thực tế</th><th>Nghỉ hưởng lương</th><th>Nghỉ không lương</th><th>Vắng</th><th>Làm thêm (giờ)</th></tr></thead>
      <tbody>${d.rows.map((r, i) => html`<tr><td class="center">${i + 1}</td><td class="att-nm">${r.user.full_name}</td><td class="att-tt">${r.user.title || ''}</td>
        ${r.codes.map((c, j) => html`<td class="center ${d.days[j].dow === 0 || d.days[j].dow === 6 || d.days[j].holiday ? 'att-wk' : ''}">${c}</td>`)}
        <td class="center">${fmtN(r.summary.units_actual)}</td><td class="center">${n2(r.summary.units_leave - r.summary.units_leave_unpaid)}</td><td class="center">${n2(r.summary.units_leave_unpaid)}</td>
        <td class="center">${r.summary.absent_days || ''}</td><td class="center">${n2(r.summary.ot_hours)}</td></tr>`)}</tbody></table>
    <div class="att-legend"><b>Ký hiệu chấm công:</b> ${d.legend.map((x) => `${x.code}: ${x.label}`).join('; ')}. Ô “A/B”: buổi sáng A, buổi chiều B.</div>
    <div class="att-sign" style="grid-template-columns:repeat(${Math.max(1, d.signers.length)}, 1fr)">${d.signers.map((s0) => html`<div><b>${s0.label.toUpperCase()}</b><br><i>(Ký, ghi rõ họ tên)</i>
      <div class="att-sign-space">${s0.at ? html`<span class="small">Đã duyệt trên hệ thống<br>${fmtDateTime(s0.at)}</span>` : ''}</div><b>${s0.name || ''}</b></div>`)}</div>
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/attendance/timesheet${qs({ month, department_id: q.department_id, format: 'xlsx' })}`));
  $('[data-f=department_id]', el).addEventListener('change', (e) => ctx.setQuery({ department_id: e.target.value }, { replace: true }));
}

// ================================================================== THIẾT LẬP BỔ SUNG (địa điểm, áp dụng, làm thêm giờ, ký hiệu, chấm công hộ)
async function openLocationForm(l = null) {
  let F = null;
  const p = formModal({
    title: l ? `Sửa địa điểm: ${l.name}` : 'Thêm địa điểm chấm công', size: 'lg',
    values: l ? { ...l, active: !!l.active } : { radius: 150, active: true },
    fields: [
      { name: 'name', label: 'Tên địa điểm', required: true, full: true, placeholder: 'VD: Trụ sở Ban; Công trường dự án X' },
      { name: 'address', label: 'Địa chỉ', full: true },
      { name: 'lat', label: 'Vĩ độ', type: 'number', step: 'any', required: true, placeholder: 'VD: 10.8231' },
      { name: 'lng', label: 'Kinh độ', type: 'number', step: 'any', required: true, placeholder: 'VD: 106.7297' },
      { name: '_geo', type: 'html', html: html`<button type="button" class="btn sm" data-geo>${icon('map-pin', 'sm')} Lấy vị trí hiện tại của máy này</button> <span class="small muted">Đứng tại địa điểm rồi bấm; hoặc chép tọa độ từ bản đồ.</span>` },
      { name: 'radius', label: 'Bán kính cho phép (mét)', type: 'number', min: 10, max: 5000, required: true, help: 'Nên từ 100 đến 300 m (sai số định vị điện thoại thường 10 đến 50 m)' },
      { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    onChange: (v, form) => { F = form; },
    deleteText: 'Xóa địa điểm',
    onDelete: l ? async () => { if (!(await confirmDialog(`Xóa địa điểm “${l.name}”?`, { danger: true, okText: 'Xóa' }))) return false; await api.del(`/attendance/locations/${l.id}`); toast('Đã xóa', 'success'); return true; } : undefined,
    onSubmit: (v) => { const b = { ...v }; delete b._geo; return l ? api.put(`/attendance/locations/${l.id}`, b) : api.post('/attendance/locations', b); },
  });
  setTimeout(() => {
    const b = document.querySelector('#modal-root [data-geo]');
    if (b) b.addEventListener('click', async () => {
      try { toast('Đang lấy vị trí…', 'info', 2000); const g = await getPosition(); if (F) { F.setValue('lat', g.lat.toFixed(6)); F.setValue('lng', g.lng.toFixed(6)); } toast(`Đã lấy vị trí (sai số khoảng ${Math.round(g.accuracy)} m)`, 'success'); } catch (err) { toast(err.message, 'error', 9000); }
    });
  }, 50);
  return p;
}

async function setupExtra(tab, m, reload) {
  if (tab === 'locations') {
    const locs = await api.get('/attendance/locations', { all: '1' });
    return {
      body: html`<div class="row mb"><button class="btn primary" data-act="addloc">${icon('plus', 'sm')} Thêm địa điểm</button>
        <span class="small muted">Chấm công theo vị trí: trình duyệt lấy tọa độ (trang phải mở qua HTTPS hoặc localhost), máy chủ kiểm tra khoảng cách đến địa điểm. Áp dụng cho nhóm hoặc từng người ở mục “Áp dụng cách chấm công”.</span></div>
        ${locs.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên địa điểm</th><th>Địa chỉ</th><th>Tọa độ</th><th class="num">Bán kính</th><th>Trạng thái</th></tr></thead>
          <tbody>${locs.map((l) => html`<tr class="clickable" data-loc="${l.id}"><td class="bold">${l.name}${l.note ? html`<div class="small muted" style="font-weight:400">${l.note}</div>` : ''}</td><td class="small">${l.address || ''}</td>
            <td class="small nowrap">${Number(l.lat).toFixed(6)}, ${Number(l.lng).toFixed(6)}</td><td class="num">${l.radius} m</td><td>${l.active ? badge('Đang dùng', 'green') : badge('Ngừng', 'gray')}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty('Chưa khai báo địa điểm chấm công', 'map-pin')}</div>`}`,
      after: (el) => {
        on(el, 'click', '[data-act=addloc]', async () => { if (await openLocationForm()) reload(); });
        on(el, 'click', '[data-loc]', async (e, t) => { if (await openLocationForm(locs.find((x) => x.id === Number(t.dataset.loc)))) reload(); });
      },
    };
  }
  if (tab === 'policies') {
    const [p, locs, groups, s] = await Promise.all([api.get('/attendance/policies'), api.get('/attendance/locations'), api.get('/attendance/groups'), api.get('/attendance/settings')]);
    return {
      body: html`<div class="card mb"><div class="card-head">${icon('settings', 'sm')}<h3>Mặc định toàn cơ quan</h3><div class="actions"><button class="btn sm primary" data-act="defmode">${icon('edit', 'sm')} Đổi</button></div></div>
        <div class="card-body"><div class="detail-grid"><div class="k">Cách kiểm tra khi chấm công web/di động</div><div><b>${p.modes[p.default_mode] || p.default_mode}</b></div>
          <div class="k">Sai số vị trí tối đa</div><div>${s.gps_max_accuracy ? `${s.gps_max_accuracy} m` : 'Không giới hạn'}</div>
          <div class="k">Dải IP</div><div>${s.allowed_ips ? html`<span class="pre">${s.allowed_ips}</span>` : html`<span class="muted">Chưa giới hạn (khai báo ở mục Dải IP và giới hạn)</span>`}</div></div></div></div>
        <div class="row mb"><button class="btn primary" data-act="addpol">${icon('plus', 'sm')} Áp dụng riêng cho nhóm hoặc nhân sự</button><span class="small muted">Thứ tự ưu tiên: riêng từng người, rồi theo nhóm phân ca, rồi mặc định.</span></div>
        ${p.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Phạm vi</th><th>Áp dụng cho</th><th>Cách kiểm tra</th><th>Địa điểm</th><th></th></tr></thead>
          <tbody>${p.rows.map((x) => html`<tr><td>${x.scope === 'user' ? 'Nhân sự' : 'Nhóm phân ca'}</td><td class="bold">${x.target_name}</td><td>${x.mode_label}</td>
            <td class="small">${x.location_ids.length ? x.location_ids.map((id) => (locs.find((l) => l.id === id) || {}).name || `#${id}`).join(', ') : 'Mọi địa điểm đang dùng'}</td>
            <td class="nowrap"><button class="btn xs" data-editpol="${x.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-delpol="${x.id}" title="Bỏ, về mặc định">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty('Chưa có áp dụng riêng', 'users')}</div>`}`,
      after: (el) => {
        const modeOpts = Object.entries(p.modes).map(([value, label]) => ({ value, label }));
        on(el, 'click', '[data-act=defmode]', async () => {
          const r = await formModal({
            title: 'Cách chấm công mặc định', size: 'sm', values: { punch_mode: p.default_mode, gps_max_accuracy: s.gps_max_accuracy },
            fields: [{ name: 'punch_mode', label: 'Cách kiểm tra', type: 'select', required: true, options: modeOpts },
              { name: 'gps_max_accuracy', label: 'Sai số vị trí tối đa (m, 0: không giới hạn)', type: 'number', min: 0, max: 5000, required: true }],
            onSubmit: (v) => api.put('/attendance/settings', v),
          });
          if (r) { toast('Đã lưu', 'success'); reload(); }
        });
        const polForm = async (x = null) => {
          const r = await formModal({
            title: x ? `Sửa áp dụng: ${x.target_name}` : 'Áp dụng cách chấm công riêng', size: 'lg',
            values: x ? { scope: x.scope, group_id: x.scope === 'group' ? x.target_id : null, user_id: x.scope === 'user' ? x.target_id : null, mode: x.mode, location_ids: x.location_ids.map(String), note: x.note } : { scope: 'group', mode: 'gps', location_ids: [] },
            fields: [
              { name: 'scope', label: 'Phạm vi', type: 'radio', required: true, options: [{ value: 'group', label: 'Nhóm phân ca' }, { value: 'user', label: 'Từng nhân sự' }], disabled: !!x },
              { name: 'group_id', label: 'Nhóm phân ca', type: 'select', numeric: true, options: groups.map((g) => ({ value: g.id, label: g.name })), disabled: !!x },
              { name: 'user_id', label: 'Nhân sự', type: 'user', disabled: !!x },
              { name: 'mode', label: 'Cách kiểm tra', type: 'select', required: true, options: modeOpts },
              { name: 'location_ids', label: 'Địa điểm hợp lệ (không chọn: mọi địa điểm đang dùng)', type: 'checks', options: locs.map((l) => ({ value: l.id, label: `${l.name} (${l.radius} m)` })) },
              { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
            ],
            onChange: (v, form) => { form.show('group_id', v.scope === 'group'); form.show('user_id', v.scope === 'user'); },
            onSubmit: (v) => {
              const target = v.scope === 'group' ? v.group_id : v.user_id;
              if (!target) throw new Error(v.scope === 'group' ? 'Chọn nhóm phân ca' : 'Chọn nhân sự');
              return api.post('/attendance/policies', { scope: v.scope, target_id: Number(target), mode: v.mode, location_ids: (v.location_ids || []).map(Number), note: v.note });
            },
          });
          if (r) { toast('Đã lưu', 'success'); reload(); }
        };
        on(el, 'click', '[data-act=addpol]', () => polForm());
        on(el, 'click', '[data-editpol]', (e, b) => polForm(p.rows.find((x) => x.id === Number(b.dataset.editpol))));
        on(el, 'click', '[data-delpol]', async (e, b) => {
          if (!(await confirmDialog('Bỏ áp dụng riêng này (về cách chấm công mặc định)?', { okText: 'Bỏ' }))) return;
          try { await api.del(`/attendance/policies/${b.dataset.delpol}`); toast('Đã bỏ', 'success'); reload(); } catch (err) { toastError(err); }
        });
      },
    };
  }
  if (tab === 'overtime') {
    const s = await api.get('/attendance/settings');
    const lv = s.approval_levels || [];
    return {
      body: html`<div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Làm thêm giờ, đề xuất chấm công, duyệt bảng công</h3><div class="actions"><button class="btn sm primary" data-act="editot">${icon('edit', 'sm')} Chỉnh sửa</button></div></div>
        <div class="card-body"><div class="detail-grid">
          <div class="k">Hình thức quy đổi làm thêm</div><div><b>${s.ot_comp[s.ot_comp_policy] || s.ot_comp_policy}</b>${s.ot_comp_policy === 'both' ? `, nghỉ bù ${s.ot_both_comp_percent}% số giờ` : ''}; 1 giờ làm thêm = ${fmtN(s.ot_comp_hour_ratio)} giờ nghỉ bù</div>
          <div class="k">Hệ số (BLLĐ 2019 Điều 98)</div><div>Ngày thường ${s.ot_rate_normal}%, ngày nghỉ hằng tuần ${s.ot_rate_weekend}%, ngày lễ, Tết ${s.ot_rate_holiday}%; ban đêm (${s.night_start} đến ${s.night_end}) cộng ${s.ot_night_bonus}% và thêm ${s.ot_night_day_extra}% đơn giá ban ngày
            <div class="small muted">Hệ số giờ làm thêm ban đêm: ${s.night_factors.map((x) => `${{ normal: 'ngày thường', weekend: 'nghỉ hằng tuần', holiday: 'lễ, Tết' }[x.type]} ${fmtN(x.factor)}%`).join(', ')}</div></div>
          <div class="k">Giới hạn làm thêm</div><div>${s.ot_month_limit} giờ/tháng, ${s.ot_year_limit} giờ/năm, ${s.ot_day_limit} giờ/ngày; ${s.ot_limit_block ? 'vượt giới hạn: chặn' : 'vượt giới hạn: chỉ cảnh báo'}</div>
          <div class="k">Giờ thực tế</div><div>${s.ot_require_actual ? 'Chỉ tính lương, nghỉ bù theo giờ thực tế đã xác nhận' : 'Chưa xác nhận thì tính theo giờ đăng ký đã duyệt'}; ngưỡng lệch so với chấm công ${s.ot_actual_tolerance} phút</div>
          <div class="k">Tự đề xuất chấm công</div><div>${s.correction_month_limit ? `Tối đa ${s.correction_month_limit} lần/tháng` : 'Không giới hạn'}</div>
          <div class="k">Các cấp duyệt bảng công</div><div>${lv.length ? lv.map((k) => s.approval_level_labels[k]).join(', ') : 'Phòng HCTH duyệt một cấp'}</div>
        </div><p class="small muted mt">Mặc định theo Quy chế chi tiêu nội bộ (mục 4.3.5) và NĐ 145/2020/NĐ-CP; Phòng HCTH xác nhận hệ số, trần giờ, hạn dùng nghỉ bù trước khi áp dụng.</p></div></div>`,
      after: (el) => on(el, 'click', '[data-act=editot]', async () => {
        const r = await formModal({
          title: 'Làm thêm giờ, đề xuất chấm công, duyệt bảng công', size: 'lg', values: { ...s, approval_levels: lv },
          fields: [
            { type: 'section', label: 'Quy đổi giờ làm thêm' },
            { name: 'ot_comp_policy', label: 'Hình thức quy đổi', type: 'select', required: true, full: true, options: Object.entries(s.ot_comp).map(([value, label]) => ({ value, label })) },
            { name: 'ot_both_comp_percent', label: 'Khi áp dụng cả hai: % số giờ chuyển nghỉ bù', type: 'number', min: 0, max: 100, required: true },
            { name: 'ot_comp_hour_ratio', label: 'Số giờ nghỉ bù cho 1 giờ làm thêm', type: 'number', min: 0, max: 5, step: 0.1, required: true },
            { type: 'section', label: 'Hệ số tiền lương làm thêm (%)' },
            { name: 'ot_rate_normal', label: 'Ngày thường', type: 'number', min: 100, max: 1000, required: true },
            { name: 'ot_rate_weekend', label: 'Ngày nghỉ hằng tuần', type: 'number', min: 100, max: 1000, required: true },
            { name: 'ot_rate_holiday', label: 'Ngày lễ, Tết, nghỉ có hưởng lương', type: 'number', min: 100, max: 1000, required: true },
            { name: 'ot_night_bonus', label: 'Làm đêm cộng thêm (%)', type: 'number', min: 0, max: 200, required: true },
            { name: 'ot_night_day_extra', label: 'Làm thêm ban đêm: trả thêm % đơn giá ban ngày', type: 'number', min: 0, max: 200, required: true },
            { name: 'night_start', label: 'Giờ ban đêm từ', type: 'time', required: true }, { name: 'night_end', label: 'Đến', type: 'time', required: true },
            { type: 'section', label: 'Giới hạn và giờ thực tế' },
            { name: 'ot_limit_block', label: 'Vượt giới hạn giờ làm thêm', type: 'checkbox', full: true, checkLabel: 'Chặn đăng ký và duyệt (bỏ chọn: chỉ cảnh báo)' },
            { name: 'ot_require_actual', label: 'Giờ thực tế', type: 'checkbox', full: true, checkLabel: 'Chỉ tính lương và nghỉ bù khi giờ thực tế đã được xác nhận' },
            { name: 'ot_actual_tolerance', label: 'Ngưỡng lệch so với chấm công (phút)', type: 'number', min: 0, max: 240, required: true },
            { name: 'correction_month_limit', label: 'Số lần tự đề xuất chấm công tối đa mỗi tháng (0: không giới hạn)', type: 'number', min: 0, max: 31, required: true },
            { name: 'approval_levels', label: 'Các cấp duyệt bảng công sau khi chốt (theo thứ tự)', type: 'checks', options: Object.entries(s.approval_level_labels).map(([value, label]) => ({ value, label })) },
          ],
          onSubmit: (v) => api.put('/attendance/settings', v),
        });
        if (r) { toast('Đã lưu thiết lập', 'success'); reload(); }
      }),
    };
  }
  if (tab === 'symbols') {
    const s = await api.get('/attendance/settings');
    const S = s.symbols;
    const rowsCodes = Object.entries(s.symbol_labels).map(([k, label]) => ({ key: `codes.${k}`, label, code: S.codes[k] || '' }));
    const rowsTypes = (s.leave_types || []).map((t) => ({ key: `types.${t.code}`, label: `Loại nghỉ ${t.code}: ${t.name}`, code: S.types[t.code] || '' }));
    const all = [...rowsCodes, ...rowsTypes];
    return {
      body: html`<div class="card"><div class="card-head">${icon('hash', 'sm')}<h3>Ký hiệu bảng công</h3><div class="actions"><button class="btn sm primary" data-act="savesym">${icon('check', 'sm')} Lưu ký hiệu</button></div></div>
        <div class="card-body"><p class="small muted">Mặc định theo Mẫu C01-HD (Thông tư 107/2017/TT-BTC). Khi một buổi có nhiều trạng thái (VD ngày lễ trùng đơn nghỉ), ký hiệu có số ưu tiên nhỏ hơn được ghi. Các ký hiệu giống nhau dùng chung số ưu tiên.</p>
        <div class="table-wrap"><table class="table att-sym"><thead><tr><th>Mục</th><th>Ký hiệu</th><th>Ưu tiên (số nhỏ ưu tiên)</th></tr></thead>
          <tbody>${all.map((x) => html`<tr><td>${x.label}</td><td><input data-sym="${x.key}" value="${x.code}" maxlength="8" style="width:90px"></td>
            <td><input type="number" data-pri="${x.key}" value="${x.code && S.priority[x.code] !== undefined ? S.priority[x.code] : ''}" min="0" max="999" style="width:90px"></td></tr>`)}</tbody></table></div>
        <label class="check mt"><input type="checkbox" data-symflag="marks" ${S.marks ? raw('checked') : ''}> Ghi kèm đi muộn (M), về sớm (S), đã điều chỉnh (*), nghỉ theo giờ trên bảng công màn hình và Excel (mẫu in không ghi)</label>
        <label class="check"><input type="checkbox" data-symflag="shift_code" ${S.shift_code ? raw('checked') : ''}> Ngày làm theo lịch phân ca ghi mã ca (VD BVD) thay cho ký hiệu làm việc</label></div></div>`,
      after: (el) => on(el, 'click', '[data-act=savesym]', async () => {
        const out = { codes: {}, types: {}, priority: {}, marks: $('[data-symflag=marks]', el).checked, shift_code: $('[data-symflag=shift_code]', el).checked };
        for (const i of $$('[data-sym]', el)) {
          const [grp, k] = i.dataset.sym.split('.'); const code = i.value.trim();
          out[grp][k] = code;
          const pv = $(`[data-pri="${i.dataset.sym}"]`, el).value;
          if (code && pv !== '') out.priority[code] = Math.min(out.priority[code] ?? 999, Number(pv));
        }
        try { await api.put('/attendance/settings', { symbols: out }); toast('Đã lưu ký hiệu bảng công', 'success'); reload(); } catch (err) { toastError(err); }
      }),
    };
  }
  if (tab === 'proxy') {
    const month = todayStr().slice(0, 7);
    const rows = await api.get('/attendance/proxy-punches', { month });
    return {
      body: html`<div class="row mb"><button class="btn primary" data-act="proxy">${icon('users', 'sm')} Chấm công hộ</button><span class="small muted">Các lần chấm công hộ ${monthLabel(month).toLowerCase()}</span></div>
        ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời điểm</th><th>Nhân sự</th><th>Loại</th><th>Lý do</th><th>Người chấm hộ</th></tr></thead>
          <tbody>${rows.map((p) => html`<tr><td class="nowrap">${fmtDateTime(p.ts)}</td><td>${userCell(p.user_id)}</td><td>${p.kind === 'in' ? 'Vào' : 'Ra'}</td><td class="small">${p.note || ''}</td><td class="small">${p.created_by_name || ''}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty('Chưa có lần chấm công hộ nào trong tháng', 'users')}</div>`}`,
      after: (el) => on(el, 'click', '[data-act=proxy]', async () => { if (await openProxyPunch()) reload(); }),
    };
  }
  return null;
}

export default {
  routes: [
    { path: '/attendance', render: myPage },
    { path: '/attendance/requests', render: requestsPage },
    { path: '/attendance/schedule', render: schedulePage },
    { path: '/attendance/timesheet/print', render: printTimesheetPage },
    { path: '/attendance/timesheet', render: timesheetPage },
    { path: '/attendance/setup', render: setupPage },
  ],
};
