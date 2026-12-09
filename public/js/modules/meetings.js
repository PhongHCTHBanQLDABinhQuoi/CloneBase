// Giao diện module LỊCH HỌP & LỊCH CÔNG TÁC TUẦN: lịch tuần (lưới 7 ngày, in), cuộc họp của tôi, phòng họp,
// cuộc họp lặp lại (chuỗi họp định kỳ: quy tắc, lần kế tiếp, tạm dừng/tiếp tục, kết thúc; lịch cố định hằng tuần),
// chi tiết cuộc họp (phản hồi, điểm danh, biên bản, kết luận → giao việc, thông báo kết luận).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, formModal, modal,
  confirmDialog, promptDialog, toast, toastError, progressBar, textToHtml, download, qs, todayStr, addDays, dropdownMenu, userName,
  WEEKDAYS, ymd, parseDate, toInputDateTime, debounce, loadCss, fmtNum, unaccent,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline, simpleTable } from '../core/components.js';

const KIND_COLOR = { weekly_briefing: '', topic: '', dept: 'green', external: 'orange', citizen: 'green', flag_ceremony: 'red', business_trip: 'gray' };
const KIND_BADGE = { weekly_briefing: 'blue', topic: 'blue', dept: 'green', external: 'orange', citizen: 'cyan', flag_ceremony: 'red', business_trip: 'gray' };
const RESP_COLOR = { pending: 'gray', accept: 'green', decline: 'red' };
const TASK_STATUS = { todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt kết quả', 'violet'], done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };
const ROLE = { chair: 'Chủ trì', secretary: 'Thư ký', member: 'Thành viên' };
const ISO_WD = [[1, 'Thứ Hai'], [2, 'Thứ Ba'], [3, 'Thứ Tư'], [4, 'Thứ Năm'], [5, 'Thứ Sáu'], [6, 'Thứ Bảy'], [7, 'Chủ nhật']];
const isoDow = (d) => d.getDay() || 7;
const SERIES_COLOR = { active: 'green', paused: 'orange', ended: 'gray' };
const SERIES_STATUS = { active: 'Đang áp dụng', paused: 'Tạm dừng', ended: 'Đã kết thúc' };
const seriesBadge = (s) => badge(SERIES_STATUS[s.status] || s.status, SERIES_COLOR[s.status] || 'gray');

let META = null;
async function meta(force = false) { if (!META || force) META = await api.get('/meetings/meta'); return META; }
const opt = (value, label, cur) => html`<option value="${value}" ${String(cur ?? '') === String(value) ? raw('selected') : ''}>${label}</option>`;
const hm = (s) => (s ? String(s).slice(11, 16) : '');
const timeRange = (x) => (x.start_at.slice(0, 10) === x.end_at.slice(0, 10) ? `${hm(x.start_at)}–${hm(x.end_at)}` : `${hm(x.start_at)} ${fmtDate(x.start_at)} – ${hm(x.end_at)} ${fmtDate(x.end_at)}`);
const mondayOf = (s) => { const d = parseDate(s) || new Date(); const dow = d.getDay() || 7; d.setDate(d.getDate() - dow + 1); return ymd(d); };
const fmtDM = (s) => { const d = parseDate(s); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` : ''; };
const kindBadge = (m, k) => badge(m.kinds[k] || k, KIND_BADGE[k] || 'gray');
function attendLabel(x) {
  if (!x.attendance) return html`<span class="muted small">—</span>`;
  if (x.attendance === 'present') return badge('Có mặt', 'green');
  if (x.attendance === 'late') return html`${badge(`Muộn ${x.late_minutes || 0}′`, x.late_minutes >= 15 && !x.excused ? 'red' : 'orange')}${x.excused ? html` <span class="small muted">(được chấp thuận)</span>` : ''}`;
  return x.excused ? badge('Vắng có lý do', 'orange') : badge('Vắng không lý do', 'red');
}

function shell(m, active) {
  return html`${pageHead({
    title: 'Lịch họp – Lịch công tác tuần', sub: 'Đặt lịch họp, phòng họp, điểm danh, biên bản – kết luận',
    actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Đặt lịch họp</button>`,
  })}${tabs([
    { key: 'week', label: 'Lịch công tác tuần', href: '#/meetings', icon: 'calendar' },
    { key: 'mine', label: 'Cuộc họp của tôi', href: '#/meetings?tab=mine', icon: 'user' },
    { key: 'series', label: 'Cuộc họp lặp lại', href: '#/meetings?tab=series', icon: 'refresh' },
    { key: 'rooms', label: 'Phòng họp', href: '#/meetings?tab=rooms', icon: 'map-pin' },
    m.perms.stats ? { key: 'stats', label: 'Thống kê họp', href: '#/meetings?tab=stats', icon: 'bar-chart' } : null,
    { key: 'templates', label: 'Mẫu văn bản', href: '#/meetings?tab=templates', icon: 'file-text' },
  ].filter(Boolean), active)}`;
}

// =====================================================================================================
// BIỂU MẪU ĐẶT LỊCH
// =====================================================================================================
function nextSlot() {
  const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1);
  if (d.getHours() >= 17 || d.getHours() < 7) { if (d.getHours() >= 17) d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); }
  return d;
}
const local = (d) => `${ymd(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`;

/** Các trường "Lặp lại" (đặt lịch mới hoặc sửa cuộc họp lặp lại). */
function repeatFields({ required = false } = {}) {
  return [
    { type: 'section', label: 'Lặp lại' },
    { name: 'repeat', label: 'Lặp lại', type: 'select', required, placeholder: 'Không lặp lại (cuộc họp một lần)',
      options: [{ value: 'daily', label: 'Hằng ngày (chỉ ngày làm việc)' }, { value: 'weekly', label: 'Hằng tuần' }, { value: 'monthly', label: 'Hằng tháng' }] },
    { name: 'interval_n', label: 'Chu kỳ', type: 'number', min: 1, max: 12, help: '1 = mỗi tuần/tháng; 2 = hai tuần/tháng một lần…' },
    { name: 'weekdays', label: 'Vào các thứ', type: 'checks', options: ISO_WD.map(([value, label]) => ({ value, label })) },
    { name: 'monthly_mode', label: 'Hằng tháng theo', type: 'radio', options: [{ value: 'day', label: 'Ngày cố định trong tháng' }, { value: 'nth', label: 'Thứ … của tuần thứ N trong tháng' }] },
    { name: 'month_day', label: 'Ngày trong tháng', type: 'number', min: 1, max: 31, help: 'Tháng không có ngày này (VD ngày 31) thì họp ngày cuối tháng' },
    { name: 'nth', label: 'Tuần thứ', type: 'select', options: [1, 2, 3, 4].map((n) => ({ value: n, label: `Tuần thứ ${n}` })).concat([{ value: -1, label: 'Tuần cuối cùng' }]) },
    { name: 'nth_weekday', label: 'Thứ', type: 'select', options: ISO_WD.map(([value, label]) => ({ value, label })) },
    { name: 'end_mode', label: 'Kết thúc', type: 'radio', options: [{ value: 'never', label: 'Không kết thúc' }, { value: 'until', label: 'Đến ngày' }, { value: 'count', label: 'Sau số lần họp' }] },
    { name: 'until_date', label: 'Đến ngày', type: 'date' },
    { name: 'count_limit', label: 'Số lần họp', type: 'number', min: 1, max: 1000 },
    { name: 'skip_holidays', label: 'Ngày nghỉ lễ', type: 'checkbox', checkLabel: 'Bỏ qua ngày nghỉ lễ (không tạo lần họp vào ngày lễ)' },
  ];
}
const REPEAT_ONLY = ['interval_n', 'weekdays', 'monthly_mode', 'month_day', 'nth', 'nth_weekday', 'end_mode', 'until_date', 'count_limit', 'skip_holidays', 'member_roles'];

/** Báo cáo các lần họp lặp lại bị trùng phòng (đã tạo nhưng chưa bố trí phòng). */
function showConflicts(list, title) {
  if (!list || !list.length) return;
  modal({
    title: title || `Trùng phòng họp — ${list.length} lần`, size: 'lg',
    body: html`<div class="small mb">Các lần họp dưới đây vẫn được tạo nhưng <b>chưa bố trí phòng</b> vì phòng đã có lịch khác (các lần còn lại không bị ảnh hưởng).
      Mở từng lần và chọn “Sửa lịch họp → Chỉ lần này” để đổi phòng hoặc giờ; khi phòng trống, hệ thống tự bố trí lại.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Trùng với</th><th></th></tr></thead>
      <tbody>${list.map((c) => html`<tr><td class="nowrap">${WEEKDAYS[parseDate(c.date).getDay()]}, ${fmtDate(c.date)}</td><td class="nowrap">${hm(c.start_at)}–${hm(c.end_at)}</td>
        <td>${c.detail || 'Phòng đã có lịch'}${c.conflict_title ? html`: <b>${c.conflict_title}</b>` : ''}</td>
        <td>${c.meeting_id ? html`<a href="#/meetings/${c.meeting_id}" data-close>Mở lần họp</a>` : ''}</td></tr>`)}</tbody></table></div>`,
    footer: html`<button class="btn primary" data-close>Đã hiểu</button>`,
  });
}
function seriesReport(r, verb) {
  const parts = [];
  if (r.created) parts.push(`tạo ${r.created} lần họp`);
  if (r.updated) parts.push(`cập nhật ${r.updated} lần`);
  if (r.removed) parts.push(`gỡ ${r.removed} lần không còn khớp quy tắc`);
  if (r.cancelled) parts.push(`hủy ${r.cancelled} lần`);
  toast(`${verb}${parts.length ? `: ${parts.join(', ')}` : ''}`, r.conflicts && r.conflicts.length ? 'warning' : 'success', 6000);
  showConflicts(r.conflicts);
}

/**
 * Biểu mẫu đặt lịch / sửa lịch họp.
 *  - meeting: sửa một cuộc họp; scope = 'one' | 'following' (lần này và các lần sau — cuộc họp lặp lại)
 *  - series : sửa cuộc họp lặp lại (mẫu + quy tắc), áp dụng từ ngày chọn
 *  - đặt lịch mới có mục "Lặp lại" → tạo cuộc họp lặp lại
 */
export async function openMeetingForm(ctx, { meeting = null, values = {}, scope = 'one', series = null } = {}) {
  const m = await meta(true);
  const curRoom = meeting ? meeting.room_id : series ? series.room_id : null;
  const rooms = m.rooms.filter((r) => r.active || (curRoom && r.id === curRoom));
  const hasRepeat = !meeting && !!m.series;
  const following = !!meeting && scope === 'following';
  let v0;
  if (meeting) {
    v0 = { ...meeting, member_ids: meeting.all_staff ? [] : meeting.members.filter((x) => x.role === 'member').map((x) => x.user_id), in_week_schedule: !!meeting.in_week_schedule, all_staff: !!meeting.all_staff };
  } else if (series) {
    const from = series.next_at ? series.next_at.slice(0, 10) : (series.start_date > todayStr() ? series.start_date : todayStr());
    v0 = {
      ...series, repeat: series.freq, start_at: `${from} ${series.start_time}:00`, end_at: `${from} ${series.end_time}:00`,
      in_week_schedule: !!series.in_week_schedule, all_staff: !!series.all_staff, skip_holidays: !!series.skip_holidays,
      member_ids: series.member_ids || [], member_dept_ids: series.member_dept_ids || [], member_roles: series.member_roles || [], weekdays: series.weekdays || [],
      monthly_mode: series.monthly_mode || 'day', end_mode: series.end_mode || 'never', interval_n: series.interval_n || 1,
    };
  } else {
    const s = values.start_at ? parseDate(values.start_at) : nextSlot();
    const e = new Date(s.getTime() + 60 * 60000);
    v0 = {
      kind: 'topic', start_at: local(s), end_at: local(e), chair_id: store.me.id, room_id: rooms[0] ? rooms[0].id : null, department_id: store.me.department_id,
      interval_n: 1, monthly_mode: 'day', end_mode: 'never', skip_holidays: true, ...values,
    };
  }
  let lastKind = v0.kind; let lastStart = v0.start_at; let lastRepeat = series ? series.freq : '';
  const check = debounce(async (v, form) => {
    const box = $('[data-conflicts]', form.container);
    if (!box || !v.start_at || !v.end_at) return;
    try {
      if (hasRepeat && v.repeat) {
        const r = await api.post('/meetings/series/preview', {
          ...v, title: v.title || 'Cuộc họp', kind: v.kind || 'topic', freq: v.repeat, weekdays: (v.weekdays || []).map(Number), member_dept_ids: (v.member_dept_ids || []).map(Number),
          room_id: v.room_id || null, location: v.room_id ? null : v.location, series_id: series ? series.id : undefined,
        });
        if (r.invalid) { box.innerHTML = String(html`<div class="text-danger small">${icon('alert', 'sm')} ${r.invalid}</div>`); return; }
        box.innerHTML = String(html`<div class="small bold">${icon('refresh', 'sm')} ${r.rule_text}</div>
          <div class="small">${r.total ? `Sẽ có ${r.total} lần họp trong ${Math.round(r.horizon_days / 7)} tuần tới: ${r.dates.slice(0, 12).map(fmtDM).join(', ')}${r.total > 12 ? '…' : ''}` : 'Không có lần họp nào trong thời gian tới'}, ${r.member_count} người tham dự</div>
          ${r.skipped_holidays.length ? html`<div class="small text-warning">Bỏ qua ngày lễ: ${r.skipped_holidays.map((h) => `${fmtDM(h.date)} (${h.name})`).join(', ')}</div>` : ''}
          ${r.capacity_warning ? html`<div class="text-warning small">${icon('alert', 'sm')} ${r.capacity_warning}</div>` : ''}
          ${r.conflicts.length ? html`<div class="text-danger small">${icon('alert', 'sm')} Trùng phòng ${r.conflicts.length} lần — vẫn tạo, các lần này “chưa bố trí phòng”:
            <ul style="margin:4px 0 0 0;padding-left:18px">${r.conflicts.slice(0, 8).map((c) => html`<li>${fmtDM(c.date)}: ${c.conflict_title} (${hm(c.conflict_start)}–${hm(c.conflict_end)})</li>`)}</ul></div>`
    : html`<div class="text-success small">${icon('check', 'sm')} Không trùng phòng họp</div>`}`);
        return;
      }
      const r = await api.post('/meetings/check', { ...v, member_dept_ids: (v.member_dept_ids || []).map(Number), exclude_id: meeting ? meeting.id : 0 });
      box.innerHTML = String(html`${r.invalid ? html`<div class="text-danger small">${icon('alert', 'sm')} Thời gian kết thúc phải sau thời gian bắt đầu</div>` : ''}
        ${r.room_conflict ? html`<div class="text-danger small bold">${icon('alert', 'sm')} Phòng họp đã có lịch ${hm(r.room_conflict.start_at)}–${hm(r.room_conflict.end_at)} ${fmtDate(r.room_conflict.start_at)}: ${r.room_conflict.title} — không thể đặt trùng.</div>` : ''}
        ${r.capacity_warning ? html`<div class="text-warning small">${icon('alert', 'sm')} ${r.capacity_warning}</div>` : ''}
        ${r.member_conflicts.length ? html`<div class="text-warning small">${icon('alert', 'sm')} ${r.member_conflicts.length} lượt trùng lịch thành viên:
          <ul style="margin:4px 0 0 0;padding-left:18px">${r.member_conflicts.slice(0, 8).map((x) => html`<li>${x.user_name}: ${x.title} (${timeRange(x)} ${fmtDate(x.start_at)})</li>`)}</ul></div>` : ''}
        ${!r.invalid && !r.room_conflict && !r.member_conflicts.length ? html`<div class="text-success small">${icon('check', 'sm')} Không trùng lịch phòng và thành viên (${r.member_count} người tham dự)</div>` : ''}`);
    } catch (e) { box.innerHTML = String(html`<div class="small text-danger">${e.message}</div>`); }
  }, 400);
  const syncRepeat = (form) => {
    if (!hasRepeat) return;
    let v = form.getValues();
    const rep = v.repeat || '';
    if (rep && rep !== lastRepeat && !lastRepeat) {
      // Lần đầu chọn lặp lại: điền mặc định theo ngày bắt đầu
      const s = parseDate(String(v.start_at || '').replace('T', ' ')) || new Date();
      const wk = Math.ceil(s.getDate() / 7);
      if (!(v.weekdays || []).length) form.setValue('weekdays', [isoDow(s)]);
      if (!v.month_day) form.setValue('month_day', s.getDate());
      if (!v.nth) form.setValue('nth', wk > 4 ? -1 : wk);
      if (!v.nth_weekday) form.setValue('nth_weekday', isoDow(s));
      v = form.getValues();
    }
    lastRepeat = rep;
    form.show('interval_n', rep === 'weekly' || rep === 'monthly');
    form.show('weekdays', rep === 'weekly');
    form.show('monthly_mode', rep === 'monthly');
    form.show('month_day', rep === 'monthly' && v.monthly_mode !== 'nth');
    form.show('nth', rep === 'monthly' && v.monthly_mode === 'nth');
    form.show('nth_weekday', rep === 'monthly' && v.monthly_mode === 'nth');
    form.show('end_mode', !!rep);
    form.show('until_date', !!rep && v.end_mode === 'until');
    form.show('count_limit', !!rep && v.end_mode === 'count');
    form.show('skip_holidays', !!rep && rep !== 'daily');
    form.show('member_roles', !!rep);
  };
  const roleOpts = m.series ? Object.entries(m.series.roles || {}).map(([value, label]) => ({ value, label })) : [];
  let intro = null;
  if (following) {
    intro = html`<div class="small">${icon('refresh', 'sm')} <b>Sửa lần này và các lần sau</b> của cuộc họp lặp lại “${meeting.series ? meeting.series.title : meeting.title}”: nội dung, giờ họp, phòng, thành phần được áp dụng cho lần này và mọi lần chưa diễn ra
      (lần đã diễn ra giữ nguyên). Chỉ đổi được <b>giờ</b>, không đổi ngày — muốn đổi thứ/ngày lặp lại, hãy sửa quy tắc ở thẻ “Cuộc họp lặp lại”.</div>`;
  } else if (meeting && meeting.series) {
    intro = html`<div class="small muted">${icon('refresh', 'sm')} Chỉ sửa <b>lần này</b>; các lần khác của cuộc họp lặp lại giữ nguyên.</div>`;
  } else if (series) {
    intro = html`<div class="small">Thay đổi áp dụng cho các lần họp <b>chưa diễn ra</b> từ ngày ở ô “Áp dụng từ”; các lần đã diễn ra giữ nguyên. Lần không còn khớp quy tắc mới sẽ được gỡ khỏi lịch và thông báo cho thành phần.</div>`;
  }
  const r = await formModal({
    title: series ? `Sửa cuộc họp lặp lại: ${series.title}` : following ? 'Sửa cuộc họp lặp lại — lần này và các lần sau' : meeting ? 'Sửa lịch họp' : 'Đặt lịch họp / sự kiện lịch công tác',
    size: 'lg', values: v0, intro, submitText: meeting || series ? 'Lưu & thông báo' : 'Đặt lịch & gửi mời',
    fields: [
      { name: 'title', label: 'Tiêu đề / nội dung chính', required: true, full: true, placeholder: 'VD: Giao ban công tác tuần; Họp triển khai dự án …' },
      { name: 'kind', label: 'Loại', type: 'select', required: true, options: Object.entries(m.kinds).map(([value, label]) => ({ value, label })) },
      { name: 'department_id', label: 'Đơn vị chủ trì tổ chức', type: 'department' },
      { name: 'start_at', label: series ? 'Áp dụng từ ngày – giờ bắt đầu' : 'Bắt đầu', type: 'datetime', required: true },
      { name: 'end_at', label: series ? 'Giờ kết thúc (cùng ngày)' : 'Kết thúc', type: 'datetime', required: true },
      { name: 'room_id', label: 'Phòng họp', type: 'select', numeric: true, options: rooms.map((x) => ({ value: x.id, label: `${x.name}${x.capacity ? ` (${x.capacity} chỗ)` : ''}${x.active ? '' : ' – ngừng sử dụng'}` })), placeholder: '— Không dùng phòng họp —' },
      { name: 'location', label: 'Địa điểm khác', placeholder: 'Họp ngoài cơ quan / tại hiện trường…' },
      { name: 'chair_id', label: 'Chủ trì', type: 'user' },
      { name: 'secretary_id', label: 'Thư ký', type: 'user' },
      { name: 'chair_text', label: 'Chủ trì (ngoài cơ quan, nếu có)', placeholder: 'VD: Lãnh đạo UBND phường' },
      { name: 'in_week_schedule', label: 'Lịch công tác tuần', type: 'checkbox', checkLabel: 'Đưa vào lịch công tác tuần của Ban (mọi người xem được)' },
      ...(hasRepeat ? repeatFields({ required: !!series }) : []),
      { type: 'section', label: 'Thành phần' },
      { name: 'all_staff', label: 'Toàn cơ quan', type: 'checkbox', checkLabel: 'Toàn thể viên chức, người lao động' },
      hasRepeat ? { name: 'member_roles', label: 'Mời theo vai trò (tự cập nhật theo nhân sự)', type: 'checks', options: roleOpts } : null,
      { name: 'participants_text', label: 'Thành phần ghi trên lịch tuần (nếu khác)', placeholder: 'VD: Ban Giám đốc; Trưởng các phòng' },
      { name: 'member_dept_ids', label: 'Mời cả phòng', type: 'checks', options: store.depts.map((d) => ({ value: d.id, label: d.name })) },
      { name: 'member_ids', label: 'Thành viên', type: 'users' },
      { name: 'guests', label: 'Khách mời ngoài cơ quan', type: 'textarea', rows: 2, placeholder: 'Mỗi dòng một đơn vị / người' },
      { name: 'agenda', label: 'Nội dung, chương trình', type: 'textarea', rows: 4 },
      !meeting && !series ? { name: 'file_ids', label: 'Tài liệu họp', type: 'files' } : null,
      { name: 'conflicts', type: 'html', html: html`<div data-conflicts class="small muted">Đang kiểm tra trùng lịch…</div>` },
    ].filter(Boolean),
    onChange: (v, form) => {
      const c = form.container;
      if (v.kind !== lastKind) {
        if (v.kind === 'flag_ceremony') { $('[name=all_staff]', c).checked = true; $('[name=in_week_schedule]', c).checked = true; if (!v.title) $('[name=title]', c).value = 'Lễ chào cờ đầu tuần'; }
        if (v.kind === 'weekly_briefing') { $('[name=in_week_schedule]', c).checked = true; if (!v.title) $('[name=title]', c).value = 'Giao ban công tác tuần'; }
        if (v.kind === 'business_trip') { const rs = $('[name=room_id]', c); if (rs) rs.value = ''; }
        lastKind = v.kind;
      }
      const sv = v.start_at ? String(v.start_at).replace('T', ' ') : '';
      if (sv && sv !== lastStart) {
        const s = parseDate(sv); const e = parseDate(String(v.end_at || '').replace('T', ' '));
        const prevS = parseDate(lastStart);
        const dur = e && prevS && e > prevS ? e - prevS : 3600000;
        if (s) $('[name=end_at]', c).value = toInputDateTime(new Date(s.getTime() + dur));
        lastStart = sv;
      }
      form.show('location', !$('[name=room_id]', c).value);
      syncRepeat(form);
      check(form.getValues(), form);
    },
    onSubmit: async (v) => {
      const body = { ...v, member_dept_ids: (v.member_dept_ids || []).map(Number), room_id: v.room_id || null, location: v.room_id ? null : v.location };
      delete body.conflicts;
      if (series) {
        const b = { ...body, freq: v.repeat, weekdays: (v.weekdays || []).map(Number) };
        delete b.repeat;
        const res = await api.put(`/meetings/series/${series.id}`, b);
        return { ...res, series_id: series.id, mode: 'series-edit' };
      }
      if (meeting) {
        if (following) {
          const b = { ...body, scope: 'following' };
          const same = (a, x) => JSON.stringify([...(a || [])].map(Number).sort()) === JSON.stringify([...(x || [])].map(Number).sort());
          // Không đổi thành phần → giữ cách mời của chuỗi (toàn cơ quan / theo vai trò / theo phòng)
          if (!b.member_dept_ids.length && same(b.member_ids, v0.member_ids) && !!b.all_staff === !!v0.all_staff) { delete b.member_ids; delete b.member_dept_ids; }
          const res = await api.put(`/meetings/${meeting.id}`, b);
          return { ...res, id: meeting.id, mode: 'following' };
        }
        const res = await api.put(`/meetings/${meeting.id}`, body); return { ...res, id: meeting.id };
      }
      if (hasRepeat && v.repeat) {
        const b = { ...body, freq: v.repeat, weekdays: (v.weekdays || []).map(Number) };
        delete b.repeat;
        const res = await api.post('/meetings/series', b);
        return { ...res, series_id: res.id, id: null, mode: 'series-create' };
      }
      for (const k of ['repeat', ...REPEAT_ONLY]) delete body[k];
      return api.post('/meetings', body);
    },
  });
  if (!r) return;
  if (r.mode) {
    seriesReport(r, r.mode === 'series-create' ? 'Đã tạo cuộc họp lặp lại và gửi giấy mời' : 'Đã lưu cuộc họp lặp lại và thông báo');
    ctx.navigate(r.mode === 'following' ? `/meetings/${r.id}` : `/meetings/series/${r.series_id}`);
    return;
  }
  if (r.id) {
    if (r.warnings && r.warnings.length) toast(`Lưu ý: ${new Set(r.warnings.map((x) => x.user_id)).size} thành viên đang trùng lịch khác`, 'warning', 6000);
    else toast(meeting ? 'Đã lưu và thông báo thay đổi' : 'Đã đặt lịch và gửi giấy mời', 'success');
    ctx.navigate(`/meetings/${r.id}`);
  }
}

// =====================================================================================================
// LỊCH CÔNG TÁC TUẦN
// =====================================================================================================
function printWeek(m, data) {
  const morning = (x) => hm(x.start_at) < '12:00';
  const rows = [];
  for (const day of data.days) {
    const items = data.items.filter((x) => x.start_at.slice(0, 10) <= day && x.end_at.slice(0, 10) >= day);
    const am = items.filter(morning); const pm = items.filter((x) => !morning(x));
    const parts = [['Sáng', am], ['Chiều', pm]].filter(([, a]) => a.length);
    if (!parts.length) { rows.push({ day, session: '', item: null, span: 1, first: true }); continue; }
    const total = parts.reduce((a, [, list]) => a + list.length, 0);
    let first = true;
    for (const [session, list] of parts) list.forEach((it, i) => { rows.push({ day, session, item: it, span: total, first, sFirst: i === 0, sSpan: list.length }); first = false; });
  }
  const cell = 'border:1px solid #333;padding:4px 6px;vertical-align:top';
  return html`<div class="print-only" style="font-family:'Times New Roman',serif;font-size:13px">
    <table style="width:100%;border-collapse:collapse;margin-bottom:8px"><tr>
      <td style="width:40%;text-align:center;vertical-align:top">${String(m.parentOrg || '').toUpperCase()}<br><b>${String(m.orgName || '').toUpperCase()}</b></td>
      <td style="text-align:center;vertical-align:top"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b></td></tr></table>
    <h2 style="text-align:center;margin:10px 0 2px">LỊCH CÔNG TÁC TUẦN</h2>
    <div style="text-align:center;margin-bottom:10px"><i>(Từ ngày ${fmtDate(data.start)} đến ngày ${fmtDate(data.end)})</i></div>
    <table style="width:100%;border-collapse:collapse"><thead><tr>
      <th style="${cell};width:11%">Thứ, ngày</th><th style="${cell};width:6%">Buổi</th><th style="${cell};width:9%">Thời gian</th><th style="${cell}">Nội dung</th>
      <th style="${cell};width:20%">Thành phần</th><th style="${cell};width:13%">Địa điểm</th><th style="${cell};width:12%">Chủ trì</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr>
      ${r.first ? html`<td style="${cell}" rowspan="${r.span}"><b>${WEEKDAYS[parseDate(r.day).getDay()]}</b><br>${fmtDate(r.day)}</td>` : ''}
      ${r.item ? html`${r.sFirst ? html`<td style="${cell}" rowspan="${r.sSpan}">${r.session}</td>` : ''}<td style="${cell}">${timeRange(r.item)}</td>
        <td style="${cell}"><b>${r.item.title}</b>${r.item.status === 'cancelled' ? ' (đã hủy)' : ''}</td><td style="${cell}">${r.item.participants_label || ''}</td>
        <td style="${cell}">${r.item.place}</td><td style="${cell}">${r.item.chair_name || r.item.chair_text || ''}</td>`
    : html`<td style="${cell}" colspan="6"></td>`}</tr>`)}</tbody></table></div>`;
}

async function weekTab(el, ctx, m) {
  const q = ctx.query;
  const scope = q.scope || 'org';
  const date = q.date || todayStr();
  const data = await api.get('/meetings/week', { date, scope, dept_id: q.dept_id });
  const today = todayStr();
  const link = (patch) => `#/meetings${qs({ ...q, ...patch })}`;
  const scopes = [['org', 'Toàn cơ quan (lịch tuần của Ban)'], ['mine', 'Của tôi'], ['dept', 'Theo phòng'], m.perms.viewAll ? ['all', 'Tất cả cuộc họp'] : null].filter(Boolean);
  const dayItems = (day) => data.items.filter((x) => x.start_at.slice(0, 10) <= day && x.end_at.slice(0, 10) >= day);
  el.innerHTML = String(html`<div class="no-print">${shell(m, 'week')}
    <div class="filters">
      <div class="btn-group"><a class="btn sm" href="${link({ date: addDays(data.start, -7) })}">${icon('chevron-left', 'sm')} Tuần trước</a><a class="btn sm" href="${link({ date: '' })}">Tuần này</a><a class="btn sm" href="${link({ date: addDays(data.start, 7) })}">Tuần sau ${icon('chevron-right', 'sm')}</a></div>
      <b>Tuần từ ${fmtDate(data.start)} đến ${fmtDate(data.end)}</b>
      <select data-f="scope">${scopes.map(([k, l]) => opt(k, l, scope))}</select>
      ${scope === 'dept' ? html`<select data-f="dept_id">${store.depts.map((d) => opt(d.id, d.name, q.dept_id || store.me.department_id))}</select>` : ''}
      <div class="ml-auto row"><span class="small muted">${data.items.length} sự kiện</span>
        <button class="btn sm" data-act="print">${icon('printer', 'sm')} In lịch tuần</button><button class="btn sm" data-act="csv" title="Xuất Excel (CSV)">${icon('download', 'sm')}</button></div>
    </div>
    <div class="week-grid">${data.days.map((day) => {
      const dow = parseDate(day).getDay();
      const items = dayItems(day);
      return html`<div class="week-day ${day === today ? 'today' : ''} ${dow === 0 || dow === 6 ? 'off' : ''}">
        <div class="wd-head row">${WEEKDAYS[dow]} <span class="muted">${fmtDM(day)}</span><button class="btn xs ghost ml-auto" data-newday="${day}" title="Đặt lịch ngày này">${icon('plus', 'sm')}</button></div>
        <div class="wd-body">${items.length ? items.map((x) => html`<div class="event ${KIND_COLOR[x.kind] || ''}" data-mid="${x.id}" title="${x.title}">
          <div class="bold">${hm(x.start_at)}–${hm(x.end_at)}${x.series_id ? html` <span title="Cuộc họp lặp lại">${icon('refresh', 'sm')}</span>` : ''}${x.my_response === 'pending' ? html` ${badge('Mời', 'orange')}` : ''}</div>
          <div>${x.title}</div><div class="small muted">${x.place}${x.chair_name ? `, ${x.chair_name}` : ''}</div></div>`) : html`<div class="small muted" style="padding:4px">—</div>`}</div></div>`;
    })}</div>
    <div class="row wrap small muted mt">${Object.entries(m.kinds).map(([k, l]) => html`<span class="event ${KIND_COLOR[k] || ''}" style="cursor:default">${l}</span>`)}</div>
  </div>${printWeek(m, data)}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-mid]', (e, t) => ctx.navigate(`/meetings/${t.dataset.mid}`));
  on(el, 'click', '[data-newday]', (e, b) => { e.stopPropagation(); openMeetingForm(ctx, { values: { start_at: `${b.dataset.newday} 08:00:00` } }); });
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=csv]', () => download(`/api/meetings/week${qs({ date, scope, dept_id: q.dept_id, format: 'csv' })}`));
}

// =====================================================================================================
// CUỘC HỌP CỦA TÔI
// =====================================================================================================
function meetingTable(m, rows, { past = false } = {}) {
  if (!rows.length) return empty(past ? 'Không có cuộc họp đã diễn ra' : 'Không có cuộc họp sắp tới', 'calendar');
  return html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Thời gian</th><th>Nội dung</th><th>Địa điểm</th><th>Chủ trì</th><th>${past ? 'Điểm danh của tôi' : 'Phản hồi của tôi'}</th></tr></thead>
    <tbody>${rows.map((x) => html`<tr class="clickable" data-mid="${x.id}"><td class="nowrap">${timeRange(x)}<div class="small muted">${WEEKDAYS[parseDate(x.start_at).getDay()]}, ${fmtDate(x.start_at)}</div></td>
      <td><div class="bold">${x.title}</div><div class="small">${kindBadge(m, x.kind)}${x.series_id ? html` ${badge('Lặp lại', 'cyan')}` : ''}${x.status === 'cancelled' ? html` ${badge('Đã hủy', 'gray')}` : ''}</div></td>
      <td class="small">${x.place}</td><td class="small">${x.chair_name || x.chair_text || ''}</td>
      <td>${past ? attendLabel({ attendance: x.my_attendance, late_minutes: x.my_late_minutes, excused: x.my_excused }) : x.my_response ? statusBadge(Object.fromEntries(Object.entries(m.responses).map(([k, l]) => [k, [l, RESP_COLOR[k]]])), x.my_response) : html`<span class="muted small">Người tổ chức</span>`}</td></tr>`)}</tbody></table></div>`;
}
async function mineTab(el, ctx, m) {
  const from = addDays(todayStr(), -30);
  const [invites, upcoming, past] = await Promise.all([
    api.get('/meetings', { scope: 'invites' }), api.get('/meetings', { scope: 'mine', when: 'upcoming' }), api.get('/meetings', { scope: 'mine', when: 'past', from }),
  ]);
  el.innerHTML = String(html`${shell(m, 'mine')}
    ${invites.length ? html`<div class="card mb"><div class="card-head">${icon('bell', 'sm')}<h3>Lời mời chờ phản hồi (${invites.length})</h3></div><div class="card-body tight"><div class="list">
      ${invites.map((x) => html`<div class="list-item"><div class="grow"><a class="title" href="#/meetings/${x.id}">${x.title}</a><div class="small muted">${timeRange(x)} ${WEEKDAYS[parseDate(x.start_at).getDay()]}, ${fmtDate(x.start_at)}, ${x.place}, Chủ trì: ${x.chair_name || x.chair_text || ''}</div></div>
        <button class="btn sm success" data-accept="${x.id}">${icon('check', 'sm')} Tham dự</button><button class="btn sm" data-decline="${x.id}">Không tham dự</button></div>`)}</div></div></div>` : ''}
    <div class="card mb"><div class="card-head">${icon('calendar', 'sm')}<h3>Sắp diễn ra</h3><div class="actions"><button class="btn sm" data-act="csv">${icon('download', 'sm')} CSV</button></div></div>${meetingTable(m, upcoming)}</div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Đã diễn ra (30 ngày qua)</h3></div>${meetingTable(m, past, { past: true })}</div>`);
  on(el, 'click', '[data-mid]', (e, t) => ctx.navigate(`/meetings/${t.dataset.mid}`));
  on(el, 'click', '[data-accept]', async (e, b) => { try { await api.post(`/meetings/${b.dataset.accept}/respond`, { response: 'accept' }); toast('Đã xác nhận tham dự', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-decline]', async (e, b) => {
    const note = await promptDialog({ title: 'Không tham dự', label: 'Lý do', required: true, multiline: true, okText: 'Gửi' });
    if (!note) return;
    try { await api.post(`/meetings/${b.dataset.decline}/respond`, { response: 'decline', note }); toast('Đã gửi phản hồi', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=csv]', () => download(`/api/meetings${qs({ scope: 'mine', from, format: 'csv' })}`));
}

// =====================================================================================================
// PHÒNG HỌP
// =====================================================================================================
async function roomsTab(el, ctx, m) {
  const start = mondayOf(ctx.query.date || todayStr());
  const [rooms, sched] = await Promise.all([api.get('/meetings/rooms'), api.get('/meetings/rooms/schedule', { from: start, to: addDays(start, 6) })]);
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(start, i));
  const can = m.perms.rooms;
  el.innerHTML = String(html`${shell(m, 'rooms')}
    <div class="card mb"><div class="card-head">${icon('map-pin', 'sm')}<h3>Danh mục phòng họp</h3>${can ? html`<div class="actions"><button class="btn sm primary" data-act="addroom">${icon('plus', 'sm')} Thêm phòng</button></div>` : ''}</div>
      ${rooms.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Tên phòng</th><th class="num">Sức chứa</th><th>Vị trí</th><th>Thiết bị</th><th class="num">Lịch sắp tới</th><th>Trạng thái</th>${can ? html`<th></th>` : ''}</tr></thead>
        <tbody>${rooms.map((r) => html`<tr><td class="bold">${r.name}</td><td class="num">${r.capacity || ''}</td><td class="small">${r.location || ''}</td><td class="small">${r.equipment || ''}</td><td class="num">${r.upcoming}</td>
          <td>${r.active ? badge('Đang sử dụng', 'green') : badge('Ngừng sử dụng', 'gray')}</td>${can ? html`<td class="nowrap"><button class="btn xs" data-editroom="${r.id}">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-delroom="${r.id}">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table></div>`
    : empty('Chưa có phòng họp', 'map-pin')}</div>
    <div class="card"><div class="card-head">${icon('calendar', 'sm')}<h3>Lịch sử dụng phòng — tuần ${fmtDate(start)} – ${fmtDate(days[6])}</h3>
      <div class="actions"><div class="btn-group"><a class="btn sm" href="#/meetings${qs({ tab: 'rooms', date: addDays(start, -7) })}">${icon('chevron-left', 'sm')}</a><a class="btn sm" href="#/meetings?tab=rooms">Tuần này</a><a class="btn sm" href="#/meetings${qs({ tab: 'rooms', date: addDays(start, 7) })}">${icon('chevron-right', 'sm')}</a></div></div></div>
      <div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Phòng</th>${days.map((d) => html`<th>${WEEKDAYS[parseDate(d).getDay()]} ${fmtDM(d)}</th>`)}</tr></thead>
      <tbody>${rooms.filter((r) => r.active).map((r) => html`<tr><td class="bold">${r.name}</td>${days.map((d) => {
        const items = sched.items.filter((x) => x.room_id === r.id && x.start_at.slice(0, 10) <= d && x.end_at.slice(0, 10) >= d);
        return html`<td style="vertical-align:top;min-width:120px">${items.map((x) => html`<div class="event ${x.can_view ? (KIND_COLOR[x.kind] || '') : 'gray'} mb" ${x.can_view ? raw(`data-mid="${Number(x.id)}"`) : ''} style="margin-bottom:4px"><b>${hm(x.start_at)}–${hm(x.end_at)}</b><div class="small">${x.title}</div></div>`)}</td>`;
      })}</tr>`)}</tbody></table></div></div>`);
  on(el, 'click', '[data-mid]', (e, t) => ctx.navigate(`/meetings/${t.dataset.mid}`));
  const roomFields = [
    { name: 'name', label: 'Tên phòng', required: true, full: true }, { name: 'capacity', label: 'Sức chứa (người)', type: 'number', min: 0 },
    { name: 'location', label: 'Vị trí' }, { name: 'equipment', label: 'Thiết bị', type: 'textarea', rows: 2 },
    { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng' }, { name: 'sort_order', label: 'Thứ tự', type: 'number' },
  ];
  const reload = () => { META = null; ctx.setQuery({}, { replace: true }); };
  on(el, 'click', '[data-act=addroom]', async () => {
    const r = await formModal({ title: 'Thêm phòng họp', fields: roomFields, values: { active: true }, onSubmit: (v) => api.post('/meetings/rooms', v) });
    if (r) { toast('Đã thêm phòng', 'success'); reload(); }
  });
  on(el, 'click', '[data-editroom]', async (e, b) => {
    const room = rooms.find((x) => String(x.id) === b.dataset.editroom);
    const r = await formModal({ title: `Sửa phòng: ${room.name}`, fields: roomFields, values: { ...room, active: !!room.active }, onSubmit: (v) => api.put(`/meetings/rooms/${room.id}`, v) });
    if (r) { toast('Đã lưu', 'success'); reload(); }
  });
  on(el, 'click', '[data-delroom]', async (e, b) => {
    const room = rooms.find((x) => String(x.id) === b.dataset.delroom);
    if (!(await confirmDialog(`Xóa phòng “${room.name}”?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/meetings/rooms/${room.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// =====================================================================================================
// CUỘC HỌP LẶP LẠI
// =====================================================================================================
const nextLabel = (s) => (s.next_at ? `${WEEKDAYS[parseDate(s.next_at).getDay()]}, ${fmtDate(s.next_at)} ${hm(s.next_at)}` : '');

/** Tạm dừng / tiếp tục / kết thúc một cuộc họp lặp lại (dùng ở danh sách và trang chi tiết). */
async function seriesAction(kind, s, done) {
  try {
    if (kind === 'pause') {
      const r = await formModal({
        title: `Tạm dừng: ${s.title}`, size: 'sm', submitText: 'Tạm dừng',
        intro: html`<div class="small">Các lần họp <b>chưa diễn ra</b> (${s.upcoming_count || 0} lần) sẽ được gỡ khỏi lịch và thông báo cho thành phần.
          Khi “Tiếp tục”, hệ thống tạo lại lịch từ hôm nay.</div>`,
        fields: [{ name: 'reason', label: 'Lý do (không bắt buộc)', type: 'textarea', rows: 2, full: true }],
        onSubmit: (v) => api.post(`/meetings/series/${s.id}/pause`, v),
      });
      if (r) { toast(`Đã tạm dừng — gỡ ${r.removed} lần họp sắp tới`, 'success'); done(); }
    } else if (kind === 'resume') {
      if (!(await confirmDialog(`Tiếp tục cuộc họp lặp lại “${s.title}”? Hệ thống tạo lại các lần họp trong ${Math.round((META && META.series ? META.series.horizonDays : 56) / 7)} tuần tới và thông báo cho thành phần.`, { okText: 'Tiếp tục' }))) return;
      const r = await api.post(`/meetings/series/${s.id}/resume`, {});
      seriesReport(r, 'Đã tiếp tục cuộc họp lặp lại'); done();
    } else if (kind === 'end') {
      const from = s.next_at && s.next_at.slice(0, 10) > todayStr() ? s.next_at.slice(0, 10) : todayStr();
      const r = await formModal({
        title: `Kết thúc cuộc họp lặp lại: ${s.title}`, submitText: 'Hủy các lần họp & kết thúc', values: { from_date: from },
        intro: html`<div class="small">Mọi lần họp <b>từ ngày chọn trở đi</b> (chưa điểm danh) sẽ bị hủy và thông báo cho thành phần; các lần trước đó giữ nguyên.</div>`,
        fields: [{ name: 'from_date', label: 'Hủy từ ngày', type: 'date', required: true }, { name: 'reason', label: 'Lý do', type: 'textarea', rows: 2, required: true, full: true }],
        onSubmit: (v) => api.post(`/meetings/series/${s.id}/end`, v),
      });
      if (r) { toast(`Đã kết thúc — hủy ${r.cancelled} lần họp`, 'success'); done(); }
    }
  } catch (e) { toastError(e); }
}

async function seriesTab(el, ctx, m) {
  const q = ctx.query;
  const list = await api.get('/meetings/series', { status: q.status, scope: q.scope });
  const reload = () => ctx.setQuery({}, { replace: true });
  el.innerHTML = String(html`${shell(m, 'series')}
    <div class="filters">
      <select data-f="status">${[['', 'Mọi trạng thái'], ...Object.entries(SERIES_STATUS)].map(([k, l]) => opt(k, l, q.status || ''))}</select>
      <select data-f="scope">${[['', 'Tất cả cuộc họp lặp lại'], ['mine', 'Do tôi tổ chức (tạo / chủ trì / thư ký)']].map(([k, l]) => opt(k, l, q.scope || ''))}</select>
      <div class="ml-auto row">
        <button class="btn sm primary" data-act="newseries">${icon('plus', 'sm')} Tạo cuộc họp lặp lại</button>
        ${m.perms.fixed ? html`<button class="btn sm" data-act="fixed" title="Chào cờ 07:15, Họp cơ quan 07:30, Họp cán bộ quản lý 09:00 — thứ Hai hằng tuần">${icon('calendar', 'sm')} Tạo lịch họp cố định hằng tuần</button>` : ''}
        ${m.perms.admin ? html`<button class="btn sm ghost" data-act="generate" title="Chạy ngay tác vụ sinh lần họp (bình thường chạy tự động hằng ngày)">${icon('refresh', 'sm')} Sinh lịch ngay</button>` : ''}
      </div>
    </div>
    <div class="card">${list.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr>
        <th>Cuộc họp</th><th>Quy tắc lặp</th><th>Địa điểm, Chủ trì</th><th>Lần kế tiếp</th><th class="num">Đã họp</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${list.map((s) => html`<tr class="clickable" data-sid="${s.id}">
        <td><div class="bold">${s.title}</div><div class="small">${kindBadge(m, s.kind)}${s.in_week_schedule ? html` ${badge('Lịch tuần', 'violet')}` : ''}</div></td>
        <td class="small">${icon('refresh', 'sm')} ${s.rule_text}</td>
        <td class="small">${s.place}<div class="muted">${s.chair_name || s.chair_text || ''}</div></td>
        <td class="small nowrap">${s.next_id ? html`<a href="#/meetings/${s.next_id}">${nextLabel(s)}</a>` : html`<span class="muted">—</span>`}
          ${s.issue_count ? html`<div class="text-danger">${icon('alert', 'sm')} ${s.issue_count} lần trùng phòng</div>` : ''}</td>
        <td class="num">${s.held_count}</td>
        <td>${seriesBadge(s)}</td>
        <td class="nowrap">${s.can_manage ? html`
          ${s.status === 'active' ? html`<button class="btn xs" data-pause="${s.id}">Tạm dừng</button>` : ''}
          ${s.status === 'paused' ? html`<button class="btn xs success" data-resume="${s.id}">Tiếp tục</button>` : ''}
          ${s.status !== 'ended' ? html`<button class="btn xs ghost" data-end="${s.id}" title="Kết thúc chuỗi">${icon('x', 'sm')} Kết thúc</button>` : ''}` : ''}</td></tr>`)}</tbody></table></div>`
    : empty('Chưa có cuộc họp lặp lại', 'refresh')}</div>
    <div class="small muted mt">Mỗi lần họp là một cuộc họp bình thường (điểm danh, biên bản, kết luận riêng). Hệ thống tạo sẵn các lần họp trong ${Math.round((m.series ? m.series.horizonDays : 56) / 7)} tuần tới và bổ sung tự động hằng ngày.</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', 'tr[data-sid]', (e, t) => { if (e.target.closest('button, a')) return; ctx.navigate(`/meetings/series/${t.dataset.sid}`); });
  const find = (id) => list.find((x) => String(x.id) === String(id));
  on(el, 'click', '[data-pause]', (e, b) => seriesAction('pause', find(b.dataset.pause), reload));
  on(el, 'click', '[data-resume]', (e, b) => seriesAction('resume', find(b.dataset.resume), reload));
  on(el, 'click', '[data-end]', (e, b) => seriesAction('end', find(b.dataset.end), reload));
  on(el, 'click', '[data-act=newseries]', () => openMeetingForm(ctx, { values: { repeat: 'weekly', in_week_schedule: true } }));
  on(el, 'click', '[data-act=fixed]', async () => {
    if (!(await confirmDialog('Tạo lịch họp cố định hằng tuần (thứ Hai) của cơ quan:\n• 07:15–07:30 Chào cờ đầu tuần (toàn cơ quan)\n• 07:30–09:00 Họp cơ quan đầu tuần (toàn cơ quan)\n• 09:00–10:30 Họp cán bộ quản lý (Ban Giám đốc, trưởng phòng/tổ)\n\nCuộc họp lặp lại đã có cùng tên sẽ được bỏ qua (không tạo trùng).', { okText: 'Tạo lịch' }))) return;
    try {
      const r = await api.post('/meetings/series/fixed', {});
      const conflicts = r.created.flatMap((c) => c.conflicts || []);
      modal({
        title: 'Lịch họp cố định hằng tuần', size: 'sm',
        body: html`${r.created.length ? html`<div class="mb"><b>Đã tạo:</b><ul style="margin:4px 0;padding-left:18px">${r.created.map((c) => html`<li>${c.title} — ${c.meetings} lần họp${c.conflicts && c.conflicts.length ? html` <span class="text-danger">(${c.conflicts.length} lần trùng phòng)</span>` : ''}</li>`)}</ul></div>` : ''}
          ${r.skipped.length ? html`<div class="mb"><b>Đã có, bỏ qua:</b><ul style="margin:4px 0;padding-left:18px">${r.skipped.map((c) => html`<li>${c.title}</li>`)}</ul></div>` : ''}
          ${(r.errors || []).length ? html`<div class="text-danger">${r.errors.map((x) => html`<div>${x.title}: ${x.error}</div>`)}</div>` : ''}`,
        footer: html`<button class="btn primary" data-close>Đóng</button>`,
        onClose: () => { showConflicts(conflicts); reload(); },
      });
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=generate]', async () => {
    try {
      const r = await api.post('/meetings/series/generate', {});
      toast(`Đã chạy: ${r.series} cuộc họp lặp lại, tạo thêm ${r.created} lần, gỡ ${r.removed}, bố trí lại phòng ${r.healed}${r.conflicts.length ? `, ${r.conflicts.length} lần trùng phòng` : ''}`, 'success', 6000);
      showConflicts(r.conflicts); reload();
    } catch (err) { toastError(err); }
  });
}

function occTable(m, rows, { past = false } = {}) {
  if (!rows.length) return html`<div class="card-body muted small">${past ? 'Chưa có lần họp nào đã diễn ra' : 'Không có lần họp sắp tới'}</div>`;
  return html`<div class="table-wrap" style="border:0;max-height:480px"><table class="table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Địa điểm</th><th>${past ? 'Điểm danh' : 'Phản hồi'}</th><th>Trạng thái</th></tr></thead>
    <tbody>${rows.map((x) => html`<tr class="clickable" data-mid="${x.id}">
      <td class="nowrap">${WEEKDAYS[parseDate(x.start_at).getDay()]}, ${fmtDate(x.start_at)}${x.series_detached ? html` ${badge('Sửa riêng', 'gray')}` : ''}</td>
      <td class="nowrap">${hm(x.start_at)}–${hm(x.end_at)}</td>
      <td class="small">${x.room_name || x.location || ''}${x.issue_open ? html` <span class="text-danger">${icon('alert', 'sm')}</span>` : ''}</td>
      <td class="small">${past ? (x.present_count + x.late_count + x.absent_count ? `${x.present_count} có mặt, ${x.late_count} muộn, ${x.absent_count} vắng` : html`<span class="muted">Chưa điểm danh</span>`)
    : `${x.member_count} người${x.decline_count ? `, ${x.decline_count} báo vắng` : ''}`}
        ${past && x.has_minutes ? html` ${badge('Biên bản', 'blue')}` : ''}${past && x.conclusion_count ? html` ${badge(`${x.conclusion_count} kết luận`, 'violet')}` : ''}</td>
      <td>${x.status === 'cancelled' ? html`${badge('Đã hủy', 'gray')}${x.cancel_reason ? html`<div class="small muted">${x.cancel_reason}</div>` : ''}` : past ? badge('Đã họp', 'green') : badge('Theo lịch', 'blue')}</td></tr>`)}</tbody></table></div>`;
}

async function seriesPage(el, ctx) {
  const [m, s] = await Promise.all([meta(), api.get(`/meetings/series/${ctx.params.sid}`)]);
  ctx.setTitle(s.title);
  const p = s.perm;
  const reload = () => ctx.navigate(`/meetings/series/${s.id}`);
  const members = [s.all_staff ? 'Toàn thể viên chức, người lao động' : '', s.role_names.join(', '), s.dept_names.length ? `Phòng/tổ: ${s.dept_names.join(', ')}` : '',
    s.member_ids.length ? `${s.member_ids.length} người được mời riêng` : ''].filter(Boolean).join('; ');
  const endText = s.end_mode === 'until' ? `Đến hết ngày ${fmtDate(s.until_date)}` : s.end_mode === 'count' ? `Sau ${s.count_limit} lần họp` : 'Không kết thúc';
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/meetings">Lịch họp</a> › <a href="#/meetings?tab=series">Cuộc họp lặp lại</a>`,
    title: s.title, sub: html`${icon('refresh', 'sm')} ${s.rule_text}, ${s.place}`,
    actions: html`${p.edit ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa cuộc họp lặp lại</button>` : ''}
      ${p.pause ? html`<button class="btn" data-act="pause">Tạm dừng</button>` : ''}${p.resume ? html`<button class="btn success" data-act="resume">Tiếp tục</button>` : ''}
      ${p.end ? html`<button class="btn danger" data-act="end">${icon('x', 'sm')} Kết thúc</button>` : ''}`,
  })}
  ${s.status === 'paused' ? html`<div class="card card-body mb" style="border-left:4px solid #d97706"><b>Đang tạm dừng</b>${s.pause_reason ? html`: ${s.pause_reason}` : ''} — không tạo lần họp mới cho đến khi “Tiếp tục”.</div>` : ''}
  ${s.status === 'ended' ? html`<div class="card card-body mb" style="border-left:4px solid #6b7280"><b>Đã kết thúc</b>${s.end_reason ? html`: ${s.end_reason}` : ''}${s.upcoming.length ? ` — còn ${s.upcoming.length} lần họp đã lên lịch trước ngày kết thúc.` : ''}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap mb">${kindBadge(m, s.kind)} ${seriesBadge(s)}${s.in_week_schedule ? html` ${badge('Lịch công tác tuần', 'violet')}` : ''}</div>
      <div class="detail-grid">
        <div class="k">Quy tắc lặp</div><div class="bold">${s.rule_text}</div>
        <div class="k">Bắt đầu từ</div><div>${fmtDate(s.start_date)}</div>
        <div class="k">Kết thúc</div><div>${endText}</div>
        <div class="k">Ngày nghỉ</div><div>${s.freq === 'daily' ? 'Chỉ họp ngày làm việc' : s.skip_holidays ? 'Bỏ qua ngày nghỉ lễ' : 'Vẫn họp vào ngày lễ'}</div>
        <div class="k">Địa điểm</div><div>${s.room_name ? html`${icon('map-pin', 'sm')} ${s.room_name}` : (s.location || '—')}</div>
        <div class="k">Chủ trì</div><div>${s.chair_id ? userCell(s.chair_id) : ''}${s.chair_text ? html`<div>${s.chair_text}</div>` : ''}</div>
        <div class="k">Thư ký</div><div>${s.secretary_id ? userCell(s.secretary_id) : html`<span class="muted">—</span>`}</div>
        ${s.department_name ? html`<div class="k">Đơn vị tổ chức</div><div>${s.department_name}</div>` : ''}
        <div class="k">Thành phần</div><div>${s.participants_text || members}<div class="small muted">${s.member_count} người, tính lại theo nhân sự mỗi lần tạo lịch</div></div>
        ${s.guests ? html`<div class="k">Khách mời</div><div class="pre">${s.guests}</div>` : ''}
        <div class="k">Người tạo</div><div class="small">${s.created_by_name}, ${relTime(s.created_at)}</div>
      </div>
    </div>
    ${s.issues.length ? html`<div class="card" style="border-left:4px solid #b91c1c"><div class="card-head">${icon('alert', 'sm')}<h3>Lần họp trùng phòng — chưa bố trí phòng (${s.issues.length})</h3></div>
      <div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Trùng với</th><th></th></tr></thead>
      <tbody>${s.issues.map((i) => html`<tr><td class="nowrap">${WEEKDAYS[parseDate(i.start_at).getDay()]}, ${fmtDate(i.start_at)}</td><td class="nowrap">${hm(i.start_at)}–${hm(i.end_at)}</td>
        <td class="small">${i.detail}${i.conflict_title ? html`: <b>${i.conflict_title}</b>` : ''}</td><td><a class="btn xs" href="#/meetings/${i.meeting_id}">Xử lý</a></td></tr>`)}</tbody></table></div>
      <div class="card-body small muted">Mở lần họp → “Sửa lịch họp → Chỉ lần này” để chọn phòng/giờ khác. Khi phòng trống, hệ thống tự bố trí lại.</div></div>` : ''}
    ${s.agenda ? html`<div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Nội dung, chương trình</h3></div><div class="card-body pre">${textToHtml(s.agenda)}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('calendar', 'sm')}<h3>Các lần họp sắp tới (${s.upcoming.length})</h3></div>${occTable(m, s.upcoming)}</div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Đã diễn ra (${s.past.length})</h3></div>${occTable(m, s.past, { past: true })}</div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Lần kế tiếp</div><div>${s.next_id ? html`<a href="#/meetings/${s.next_id}">${nextLabel(s)}</a>` : html`<span class="muted">—</span>`}</div>
      <div class="k">Đã họp</div><div class="bold">${s.held_count} lần</div>
      <div class="k">Sắp tới</div><div>${s.upcoming_count} lần</div>
      <div class="k">Đã hủy</div><div>${s.cancelled_count} lần</div>
    </div></div>
  </div></div>`);
  on(el, 'click', '[data-mid]', (e, t) => ctx.navigate(`/meetings/${t.dataset.mid}`));
  on(el, 'click', '[data-act=edit]', () => openMeetingForm(ctx, { series: s }));
  on(el, 'click', '[data-act=pause]', () => seriesAction('pause', s, reload));
  on(el, 'click', '[data-act=resume]', () => seriesAction('resume', s, reload));
  on(el, 'click', '[data-act=end]', () => seriesAction('end', s, reload));
}

async function mainPage(el, ctx) {
  ctx.setTitle('Lịch họp – Lịch công tác tuần');
  const m = await meta(true);
  const tab = ['mine', 'rooms', 'series', 'stats', 'templates'].includes(ctx.query.tab) ? ctx.query.tab : 'week';
  if (tab === 'stats') await statsTab(el, ctx, m);
  else if (tab === 'templates') await templatesTab(el, ctx, m);
  else if (tab === 'mine') await mineTab(el, ctx, m);
  else if (tab === 'rooms') await roomsTab(el, ctx, m);
  else if (tab === 'series') await seriesTab(el, ctx, m);
  else await weekTab(el, ctx, m);
  on(el, 'click', '[data-act=new]', () => openMeetingForm(ctx));
  if (ctx.query.new === '1') { history.replaceState(null, '', `#/meetings${qs({ ...ctx.query, new: '' })}`); openMeetingForm(ctx); }
}

// =====================================================================================================
// CHI TIẾT CUỘC HỌP
// =====================================================================================================
function attendanceDialog(mt, reload) {
  const rows = mt.members;
  const initial = (x) => {
    if (x.attendance === 'present') return 'present';
    if (x.attendance === 'late') return 'late';
    if (x.attendance === 'absent') return x.excused ? 'absent_excused' : 'absent_unexcused';
    if (x.response === 'decline' || x.on_leave) return 'absent_excused';
    return '';
  };
  const OPTS = [['', '— Chưa điểm danh —'], ['present', 'Có mặt'], ['late', 'Đến muộn'], ['absent_excused', 'Vắng có lý do'], ['absent_unexcused', 'Vắng không lý do']];
  const md = modal({
    title: `Điểm danh – ${mt.title}`, size: 'xl',
    body: html`<div class="small muted mb">Đến muộn từ 15 phút trở lên hoặc vắng không có lý do chính đáng (chưa được chủ trì chấp thuận) được tính trừ điểm khi đánh giá, xếp loại
      (Hướng dẫn chấm điểm, Điều 4 khoản 1.a(iii) QĐ 09/QĐ-BQLDA-HCTH)${mt.kind === 'flag_ceremony' ? ' — vắng Lễ chào cờ đầu tuần không lý do: trừ 1,0 điểm/lần' : ''}.</div>
      <div class="row mb"><button class="btn sm" data-all="present">${icon('check', 'sm')} Đánh dấu tất cả chưa điểm danh là “Có mặt”</button></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Thành viên</th><th>Phản hồi</th><th>Điểm danh</th><th>Số phút muộn</th><th>Muộn được chấp thuận</th><th>Ghi chú</th></tr></thead>
      <tbody>${rows.map((x) => html`<tr data-uid="${x.user_id}"><td>${userCell(x.user_id, `${ROLE[x.role] || ''}${x.department_name ? `, ${x.department_name}` : ''}`)}</td>
        <td class="small">${x.response === 'accept' ? badge('Tham dự', 'green') : x.response === 'decline' ? html`${badge('Không tham dự', 'red')}<div class="muted">${x.response_note || ''}</div>` : badge('Chưa phản hồi', 'gray')}${x.on_leave ? html`<div>${badge('Có đơn nghỉ/công tác', 'orange')}</div>` : ''}</td>
        <td><select data-st style="min-width:150px">${OPTS.map(([v, l]) => opt(v, l, initial(x)))}</select></td>
        <td><input type="number" min="1" max="600" data-late value="${x.late_minutes || ''}" style="width:90px"></td>
        <td class="center"><input type="checkbox" data-exc ${x.attendance === 'late' && x.excused ? raw('checked') : ''}></td>
        <td><input data-note value="${x.attendance_note || (x.response === 'decline' && !x.attendance ? x.response_note || '' : '')}" placeholder="Lý do…"></td></tr>`)}</tbody></table></div>`,
    footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-save>Lưu điểm danh</button>`,
  });
  const sync = (tr) => {
    const st = $('[data-st]', tr).value;
    $('[data-late]', tr).disabled = st !== 'late';
    $('[data-exc]', tr).disabled = st !== 'late';
  };
  $$('tr[data-uid]', md.el).forEach(sync);
  on(md.el, 'change', '[data-st]', (e, s) => sync(s.closest('tr')));
  on(md.el, 'click', '[data-all]', () => { $$('tr[data-uid]', md.el).forEach((tr) => { const s = $('[data-st]', tr); if (!s.value) s.value = 'present'; sync(tr); }); });
  on(md.el, 'click', '[data-save]', async (e, btn) => {
    const items = $$('tr[data-uid]', md.el).map((tr) => ({
      user_id: Number(tr.dataset.uid), status: $('[data-st]', tr).value || null,
      late_minutes: $('[data-late]', tr).value ? Number($('[data-late]', tr).value) : null,
      excused: $('[data-exc]', tr).checked, note: $('[data-note]', tr).value.trim(),
    }));
    const bad = items.find((x) => x.status === 'late' && !x.late_minutes);
    if (bad) { toast(`Nhập số phút đến muộn của ${userName(bad.user_id)}`, 'warning'); return; }
    btn.disabled = true;
    try { const r = await api.put(`/meetings/${mt.id}/attendance`, { items }); md.close(); toast(`Đã lưu: ${r.summary.present} có mặt, ${r.summary.late} muộn, ${r.summary.absent} vắng`, 'success'); reload(); } catch (err) { toastError(err); btn.disabled = false; }
  });
}

function noticeTemplate(m, mt) {
  const chair = mt.chair_name || mt.chair_text || '';
  const lines = [
    `THÔNG BÁO KẾT LUẬN`, `của ${chair} tại cuộc họp “${mt.title}”`, '',
    `Ngày ${fmtDate(mt.start_at)}, tại ${mt.place}, ${chair} chủ trì ${(m.kinds[mt.kind] || 'cuộc họp').toLowerCase()} “${mt.title}”. Tham dự có: ${mt.participants_label || ''}.`,
    '', `Sau khi nghe báo cáo và ý kiến của các thành viên dự họp, ${chair} kết luận như sau:`,
    ...mt.conclusions.map((c, i) => `${i + 1}. ${c.content}${c.assignee_name ? ` (Giao: ${c.assignee_name}${c.due_date ? `; thời hạn: ${fmtDate(c.due_date)}` : ''})` : ''}`),
    '', `Phòng Hành chính - Tổng hợp thông báo để các phòng, cá nhân liên quan biết, thực hiện./.`,
  ];
  return lines.join('\n');
}

async function detailPage(el, ctx) {
  loadCss('/css/m-meetings.css');
  const [m, mt] = await Promise.all([meta(), api.get(`/meetings/${ctx.params.id}`)]);
  const X = extCards(mt);
  ctx.setTitle(mt.title);
  const p = mt.perm;
  const me = store.me.id;
  const myRow = mt.members.find((x) => x.user_id === me);
  const reload = () => ctx.navigate(`/meetings/${mt.id}`);
  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'success'); reload(); } catch (e) { toastError(e); } };
  const cnt = (k) => mt.members.filter((x) => x.response === k).length;
  const att = (k) => mt.members.filter((x) => x.attendance === k).length;
  const checked = mt.members.some((x) => x.attendance);
  const respMap = Object.fromEntries(Object.entries(m.responses).map(([k, l]) => [k, [l, RESP_COLOR[k]]]));
  const actions = [
    p.respond && myRow && myRow.response !== 'accept' ? html`<button class="btn success" data-resp="accept">${icon('check', 'sm')} Tham dự</button>` : '',
    p.respond && myRow && myRow.response !== 'decline' ? html`<button class="btn" data-resp="decline">${icon('x', 'sm')} Không tham dự</button>` : '',
    p.attendance ? html`<button class="btn primary" data-act="attendance">${icon('user-check', 'sm')} Điểm danh</button>` : '',
    html`<button class="btn" data-act="printmenu">${icon('printer', 'sm')} In, xuất văn bản</button>`,
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/meetings">Lịch họp</a> › <a href="#/meetings${qs({ date: mt.start_at.slice(0, 10) })}">Tuần ${fmtDate(mondayOf(mt.start_at))}</a>`,
    title: mt.title, sub: html`${m.kinds[mt.kind]}, ${WEEKDAYS[parseDate(mt.start_at).getDay()]}, ${fmtDate(mt.start_at)} ${timeRange(mt)}, ${mt.place}`, actions,
  })}
  ${mt.status === 'cancelled' ? html`<div class="card card-body mb" style="border-left:4px solid #b91c1c">${icon('x', 'sm')} <b>Cuộc họp đã bị hủy</b>${mt.cancel_reason ? html`: ${mt.cancel_reason}` : ''}</div>` : ''}
  ${mt.series_issue && mt.status === 'scheduled' ? html`<div class="card card-body mb" style="border-left:4px solid #d97706">${icon('alert', 'sm')} <b>Lần họp này chưa bố trí được phòng</b>: ${mt.series_issue.detail}${mt.series_issue.conflict_title ? html` — “${mt.series_issue.conflict_title}”` : ''}.${p.edit ? ' Chọn “Sửa lịch họp → Chỉ lần này” để đổi phòng hoặc giờ.' : ''}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap mb">${kindBadge(m, mt.kind)}${mt.series ? html` <a href="#/meetings/series/${mt.series.id}" title="Xem cuộc họp lặp lại">${badge('Thuộc chuỗi lặp lại', 'cyan')}</a>` : ''}${mt.in_week_schedule ? html` ${badge('Lịch công tác tuần', 'violet')}` : ''}${myRow ? html` ${statusBadge(respMap, myRow.response)}` : ''}</div>
      <div class="detail-grid">
        <div class="k">Thời gian</div><div class="bold">${WEEKDAYS[parseDate(mt.start_at).getDay()]}, ${fmtDate(mt.start_at)}, ${timeRange(mt)}</div>
        ${mt.series ? html`<div class="k">Lặp lại</div><div><a href="#/meetings/series/${mt.series.id}">${icon('refresh', 'sm')} ${mt.series.rule_text}</a>${mt.series.status !== 'active' ? html` ${seriesBadge(mt.series)}` : ''}${mt.series.detached ? html` <span class="small muted">(lần này đã được sửa riêng)</span>` : ''}</div>` : ''}
        <div class="k">Địa điểm</div><div>${mt.room_name ? html`${icon('map-pin', 'sm')} ${mt.room_name}` : (mt.location || '—')}</div>
        <div class="k">Chủ trì</div><div>${mt.chair_id ? userCell(mt.chair_id) : ''}${mt.chair_text ? html`<div>${mt.chair_text}</div>` : ''}</div>
        <div class="k">Thư ký</div><div>${mt.secretary_id ? userCell(mt.secretary_id) : html`<span class="muted">—</span>`}</div>
        ${mt.department_name ? html`<div class="k">Đơn vị tổ chức</div><div>${mt.department_name}</div>` : ''}
        <div class="k">Thành phần</div><div>${mt.participants_label}<div class="small muted">${mt.members.length} người, ${cnt('accept')} tham dự, ${cnt('decline')} không tham dự, ${cnt('pending')} chưa phản hồi</div></div>
        ${mt.guests ? html`<div class="k">Khách mời</div><div class="pre">${mt.guests}</div>` : ''}
        <div class="k">Người tạo</div><div class="small">${mt.created_by_name}, ${relTime(mt.created_at)}</div>
      </div>
    </div>
    ${mt.agenda ? html`<div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Nội dung, chương trình</h3></div><div class="card-body pre">${textToHtml(mt.agenda)}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('users', 'sm')}<h3>Thành phần & điểm danh</h3>
      <div class="actions small muted">${checked ? `${att('present')} có mặt, ${att('late')} muộn, ${att('absent')} vắng` : 'Chưa điểm danh'}</div></div>
      <div class="table-wrap" style="border:0;max-height:420px"><table class="table"><thead><tr><th>Thành viên</th><th>Vai trò</th><th>Phản hồi</th><th>Điểm danh</th></tr></thead>
      <tbody>${mt.members.map((x) => html`<tr><td>${userCell(x.user_id, x.department_name || '')}</td><td class="small">${ROLE[x.role] || ''}</td>
        <td class="small">${statusBadge(respMap, x.response)}${x.response_note ? html`<div class="muted">${x.response_note}</div>` : ''}</td>
        <td class="small">${attendLabel(x)}${x.attendance_note ? html`<div class="muted">${x.attendance_note}</div>` : ''}</td></tr>`)}</tbody></table></div></div>
    ${X.agenda}${X.prep}
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Biên bản cuộc họp</h3>${p.minutes ? html`<div class="actions"><button class="btn sm" data-act="minutes">${icon('edit', 'sm')} ${mt.minutes ? 'Sửa biên bản' : 'Ghi biên bản'}</button></div>` : ''}</div>
      <div class="card-body">${mt.minutes ? html`<div class="pre">${textToHtml(mt.minutes)}</div><div class="small muted mt">Cập nhật: ${mt.minutes_by_name}, ${fmtDateTime(mt.minutes_at)}</div>` : html`<div class="muted small">Chưa có biên bản</div>`}
      <div class="mt" data-minutes-files></div></div></div>
    <div class="card"><div class="card-head">${icon('check-square', 'sm')}<h3>Kết luận, nhiệm vụ (${mt.conclusions.length})</h3>${p.conclusions ? html`<div class="actions"><button class="btn sm primary" data-act="addc">${icon('plus', 'sm')} Thêm kết luận</button></div>` : ''}</div>
      <div class="card-body tight">${conclusionHead(mt)}</div>
      ${mt.conclusion_visible ? '' : html`<div class="card-body small muted">${icon('lock', 'sm')} Kết luận cuộc họp này chỉ chia sẻ cho người được chủ trì cho phép xem.</div>`}
      ${mt.conclusions.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>#</th><th>Nội dung kết luận / nhiệm vụ</th><th>Chủ trì</th><th>Hạn</th><th>Công việc</th>${p.conclusions ? html`<th></th>` : ''}</tr></thead>
        <tbody>${mt.conclusions.map((c, i) => html`<tr><td>${i + 1}</td><td class="pre">${c.content}</td><td class="small">${c.assignee_id ? userCell(c.assignee_id) : html`<span class="muted">—</span>`}</td>
          <td class="nowrap small">${fmtDate(c.due_date) || '—'}</td>
          <td class="small">${c.task_id ? html`<a href="#/tasks/${c.task_id}">#${c.task_id}</a> ${c.task_status ? statusBadge(TASK_STATUS, c.task_status) : ''}${c.task_status ? html`<div style="max-width:120px">${progressBar(c.task_progress, c.task_status === 'done' ? 'green' : '')}</div>` : ''}`
    : p.assign ? html`<button class="btn xs" data-assign="${c.id}">${icon('send', 'sm')} Giao việc</button>` : html`<span class="muted">Chưa giao</span>`}</td>
          ${p.conclusions ? html`<td class="nowrap"><button class="btn xs ghost" data-editc="${c.id}">${icon('edit', 'sm')}</button>${!c.task_id ? html`<button class="btn xs ghost" data-delc="${c.id}">${icon('trash', 'sm')}</button>` : ''}</td>` : ''}</tr>`)}</tbody></table></div>`
    : html`<div class="card-body muted small">Chưa có kết luận</div>`}</div>
    <div class="card"><div class="card-head">${icon('rss', 'sm')}<h3>Thông báo kết luận</h3><div class="actions">
      ${p.minutes ? html`<button class="btn sm" data-act="notice">${icon('edit', 'sm')} ${mt.conclusion_notice ? 'Sửa' : 'Soạn'}</button>` : ''}
      ${p.minutes && mt.conclusion_notice && store.hasModule('docs') ? html`<button class="btn sm" data-act="todraft">${icon('file-text', 'sm')} Tạo dự thảo văn bản đi</button>` : ''}</div></div>
      <div class="card-body">${mt.conclusion_notice ? html`<div class="pre">${mt.conclusion_notice}</div>` : html`<div class="muted small">Chưa soạn nội dung thông báo kết luận</div>`}</div></div>
    ${X.polls}${X.notes}${X.guests}
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body" data-files></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:440px;overflow:auto">${historyTimeline(mt.history)}</div></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'meeting', entityId: mt.id, canComment: p.upload });
  mountAttachments($('[data-files]', el), { entity: 'meeting', entityId: mt.id, canUpload: p.upload, title: 'Tài liệu họp' });
  mountAttachments($('[data-minutes-files]', el), { entity: 'meeting_minutes', entityId: mt.id, canUpload: p.minutes, title: 'Tệp biên bản (bản ký, scan)' });

  on(el, 'click', '[data-resp]', async (e, b) => {
    if (b.dataset.resp === 'accept') { act(() => api.post(`/meetings/${mt.id}/respond`, { response: 'accept' }), 'Đã xác nhận tham dự'); return; }
    const note = await promptDialog({ title: 'Không tham dự', label: 'Lý do không tham dự', required: true, multiline: true, okText: 'Gửi' });
    if (note) act(() => api.post(`/meetings/${mt.id}/respond`, { response: 'decline', note }), 'Đã gửi phản hồi');
  });
  on(el, 'click', '[data-act=attendance]', () => attendanceDialog(mt, reload));
  bindExt(el, mt, reload, ctx);
  on(el, 'click', '[data-act=minutes]', async () => {
    const r = await formModal({
      title: 'Biên bản cuộc họp', size: 'lg', values: { minutes: mt.minutes || `Thời gian: ${timeRange(mt)} ngày ${fmtDate(mt.start_at)}\nĐịa điểm: ${mt.place}\nChủ trì: ${mt.chair_name || mt.chair_text || ''}\nThư ký: ${mt.secretary_name || ''}\nThành phần: ${mt.participants_label}\n\nNỘI DUNG:\n` },
      fields: [{ name: 'minutes', label: 'Nội dung biên bản', type: 'textarea', rows: 14, full: true }, { name: 'file_ids', label: 'Tệp biên bản (bản ký, scan)', type: 'files' },
        { name: 'notify', label: 'Thông báo', type: 'checkbox', checkLabel: 'Thông báo cho thành viên đã có biên bản' }],
      onSubmit: (v) => api.put(`/meetings/${mt.id}/minutes`, v),
    });
    if (r) { toast('Đã lưu biên bản', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=notice]', async () => {
    const r = await formModal({
      title: 'Nội dung Thông báo kết luận', size: 'lg', values: { conclusion_notice: mt.conclusion_notice || noticeTemplate(m, mt) },
      intro: html`<div class="small muted">Trưởng phòng HCTH được ký TL. Giám đốc “Thông báo kết luận chỉ đạo hằng tuần của Ban Giám đốc”.</div>`,
      fields: [{ name: 'conclusion_notice', label: 'Nội dung', type: 'textarea', rows: 16, full: true }],
      onSubmit: (v) => api.put(`/meetings/${mt.id}/minutes`, v),
    });
    if (r) { toast('Đã lưu', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=todraft]', async () => {
    try {
      const mod = await import('./docs.js');
      mod.openOutgoingForm(ctx, { values: {
        type_code: mt.kind === 'weekly_briefing' ? 'TBKL' : 'TB',
        summary: `Kết luận của ${mt.chair_name || mt.chair_text || 'Lãnh đạo Ban'} tại ${String(m.kinds[mt.kind] || 'cuộc họp').toLowerCase()} “${mt.title}” ngày ${fmtDate(mt.start_at)}`,
        note: `Nội dung theo Thông báo kết luận tại cuộc họp: ${location.origin}/#/meetings/${mt.id}`,
        internal_user_ids: mt.members.map((x) => x.user_id),
      } });
    } catch (err) { toastError(err); }
  });
  const concFields = (withAssign) => [
    { name: 'content', label: 'Nội dung kết luận / nhiệm vụ', type: 'textarea', rows: 3, required: true, full: true },
    { name: 'assignee_id', label: 'Người chủ trì thực hiện', type: 'user' }, { name: 'due_date', label: 'Thời hạn', type: 'date' },
    withAssign && mt.has_tasks ? { name: 'assign', label: 'Giao việc', type: 'checkbox', checkLabel: 'Giao thành công việc ngay (tạo công việc cho người chủ trì)' } : null,
  ].filter(Boolean);
  on(el, 'click', '[data-act=addc]', async () => {
    const r = await formModal({ title: 'Thêm kết luận', fields: concFields(true), values: { assign: false },
      onSubmit: (v) => { if (v.assign && !v.assignee_id) throw new Error('Chọn người chủ trì để giao việc'); return api.post(`/meetings/${mt.id}/conclusions`, v); } });
    if (r) { toast(r.task_id ? `Đã thêm và giao việc #${r.task_id}` : 'Đã thêm kết luận', 'success'); reload(); }
  });
  on(el, 'click', '[data-editc]', async (e, b) => {
    const c = mt.conclusions.find((x) => String(x.id) === b.dataset.editc);
    const r = await formModal({ title: 'Sửa kết luận', fields: concFields(false), values: c, onSubmit: (v) => api.put(`/meetings/conclusions/${c.id}`, v) });
    if (r) reload();
  });
  on(el, 'click', '[data-delc]', async (e, b) => {
    if (await confirmDialog('Xóa kết luận này?', { danger: true, okText: 'Xóa' })) act(() => api.del(`/meetings/conclusions/${b.dataset.delc}`), 'Đã xóa');
  });
  on(el, 'click', '[data-assign]', async (e, b) => {
    const c = mt.conclusions.find((x) => String(x.id) === b.dataset.assign);
    const r = await formModal({
      title: 'Giao việc từ kết luận', size: 'lg', values: { assignee_id: c.assignee_id, due_date: c.due_date },
      intro: html`<div class="pre small">${c.content}</div>`,
      fields: [{ name: 'assignee_id', label: 'Người chủ trì thực hiện', type: 'user', required: true }, { name: 'due_date', label: 'Hạn hoàn thành', type: 'date' },
        { name: 'collaborators', label: 'Người phối hợp', type: 'users' }, { name: 'expected_output', label: 'Sản phẩm đầu ra', full: true }],
      submitText: 'Giao việc', onSubmit: (v) => api.post(`/meetings/conclusions/${c.id}/assign`, v),
    });
    if (r) { toast(`Đã giao việc #${r.task_id}`, 'success'); reload(); }
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.edit ? { label: 'Sửa lịch họp', icon: 'edit', onClick: async () => {
      let scope = 'one';
      if (mt.series && mt.series.can_manage && mt.series.status !== 'ended') {
        const r = await formModal({ title: 'Sửa cuộc họp lặp lại', size: 'sm', submitText: 'Tiếp tục', values: { scope: 'one' },
          fields: [{ name: 'scope', label: 'Áp dụng thay đổi cho', type: 'radio', options: [{ value: 'one', label: 'Chỉ lần này' }, { value: 'following', label: 'Lần này và các lần sau (cập nhật cuộc họp lặp lại)' }] }] });
        if (!r) return;
        scope = r.scope || 'one';
      }
      openMeetingForm(ctx, { meeting: mt, scope });
    } } : null,
    mt.series ? { label: 'Xem cuộc họp lặp lại', icon: 'refresh', onClick: () => ctx.navigate(`/meetings/series/${mt.series.id}`) } : null,
    p.respond && myRow && myRow.response === 'accept' ? { label: 'Báo không tham dự', icon: 'x', onClick: async () => {
      const note = await promptDialog({ title: 'Không tham dự', label: 'Lý do', required: true, multiline: true });
      if (note) act(() => api.post(`/meetings/${mt.id}/respond`, { response: 'decline', note }), 'Đã gửi phản hồi');
    } } : null,
    { label: 'Tạo lịch tương tự', icon: 'copy', onClick: () => openMeetingForm(ctx, { values: {
      title: mt.title, kind: mt.kind, room_id: mt.room_id, location: mt.location, chair_id: mt.chair_id, secretary_id: mt.secretary_id, department_id: mt.department_id,
      guests: mt.guests, agenda: mt.agenda, in_week_schedule: !!mt.in_week_schedule, all_staff: !!mt.all_staff, participants_text: mt.participants_text,
      member_ids: mt.all_staff ? [] : mt.members.filter((x) => x.role === 'member').map((x) => x.user_id),
      start_at: `${addDays(mt.start_at.slice(0, 10), 7)} ${mt.start_at.slice(11)}`,
    } }) },
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/meetings/${mt.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.cancel ? { sep: true } : null,
    p.cancel ? { label: 'Hủy cuộc họp', icon: 'x', danger: true, onClick: async () => {
      if (mt.series && mt.series.can_manage && mt.series.status !== 'ended') {
        const r = await formModal({ title: 'Hủy cuộc họp lặp lại', submitText: 'Hủy & thông báo', values: { scope: 'one' },
          fields: [{ name: 'scope', label: 'Hủy', type: 'radio', options: [{ value: 'one', label: 'Chỉ lần này' }, { value: 'following', label: 'Lần này và tất cả các lần sau (kết thúc cuộc họp lặp lại)' }] },
            { name: 'reason', label: 'Lý do hủy (gửi thông báo cho thành phần)', type: 'textarea', rows: 3, required: true, full: true }],
          onSubmit: (v) => api.post(`/meetings/${mt.id}/cancel`, v) });
        if (r) { toast(r.cancelled !== undefined ? `Đã hủy ${r.cancelled} lần họp và kết thúc cuộc họp lặp lại` : 'Đã hủy và thông báo', 'success'); reload(); }
        return;
      }
      const reason = await promptDialog({ title: 'Hủy cuộc họp', label: 'Lý do hủy (gửi thông báo cho mọi thành viên)', required: true, multiline: true, okText: 'Hủy cuộc họp' });
      if (reason) act(() => api.post(`/meetings/${mt.id}/cancel`, { reason }), 'Đã hủy và thông báo');
    } } : null,
    p.remove ? { label: 'Xóa', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa cuộc họp này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/meetings/${mt.id}`); toast('Đã xóa', 'success'); ctx.navigate('/meetings'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}


// =====================================================================================================
// ĐỢT 3: THỐNG KÊ HỌP, MẪU VĂN BẢN, CHƯƠNG TRÌNH, CHUẨN BỊ, GHI CHÚ, BIỂU QUYẾT, KẾT LUẬN, KHÁCH MỜI, IN
// =====================================================================================================
const CONCL_COLOR = { draft: 'orange', submitted: 'blue', approved: 'green' };
const CONCL_VIS = { viewers: 'Mọi người xem được cuộc họp', members: 'Thành phần dự họp và người liên quan', restricted: 'Chủ trì, thư ký, người tổng hợp và người liên quan' };
const DOC_LABEL = { invite: 'Giấy mời', minutes: 'Biên bản', notice: 'Thông báo kết luận' };
const GUEST_ST = { pending: ['Chưa gửi', 'gray'], sent: ['Đã gửi thư', 'green'], failed: ['Gửi lỗi', 'red'], no_email: ['Không có địa chỉ thư', 'gray'] };
const pctTxt = (a, b) => (b ? `${fmtNum(Math.round((a / b) * 1000) / 10, 1)}%` : '—');

async function statsTab(el, ctx, m) {
  loadCss('/css/m-meetings.css');
  const q = ctx.query;
  const y = new Date().getFullYear();
  const params = { from: q.from || `${y}-01-01`, to: q.to || todayStr(), dept_id: q.dept_id || '', kind: q.kind || '' };
  let d = null; let err = null;
  try { d = await api.get('/meetings/stats', params); } catch (e) { err = e.message; }
  el.innerHTML = String(html`${shell(m, 'stats')}
  <div class="filters"><label class="small muted">Từ ngày <input type="date" data-f="from" value="${params.from}"></label><label class="small muted">đến <input type="date" data-f="to" value="${params.to}"></label>
    <select data-f="dept_id"><option value="">Tất cả phòng được xem</option>${store.depts.map((x) => opt(x.id, x.name, params.dept_id))}</select>
    <select data-f="kind"><option value="">Mọi loại cuộc họp</option>${Object.entries(m.kinds).map(([k, l]) => opt(k, l, params.kind))}</select>
    ${d ? html`<button class="btn sm ml-auto" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>` : ''}</div>
  ${err ? html`<div class="card card-body">${err}</div>` : html`
  <div class="grid c4 mb">
    <div class="card stat"><div><div class="val">${fmtNum(d.meetings)}</div><div class="lbl">Cuộc họp (${d.checked_meetings} đã điểm danh)</div></div></div>
    <div class="card stat"><div><div class="val">${fmtNum(d.hours, 1)}</div><div class="lbl">Tổng giờ họp, bình quân ${fmtNum(d.avg_hours, 1)} giờ một cuộc</div></div></div>
    <div class="card stat"><div><div class="val">${d.overall_rate === null ? '—' : `${fmtNum(d.overall_rate, 1)}%`}</div><div class="lbl">Tỷ lệ tham dự (có mặt, đến muộn)</div></div></div>
    <div class="card stat ${d.tasks.overdue ? 'tone-red' : 'tone-green'}"><div><div class="val">${d.tasks.done}/${d.tasks.total}</div><div class="lbl">Việc sau họp hoàn thành, ${d.tasks.overdue} quá hạn</div></div></div></div>
  <div class="grid c2 mb">
    <div class="card"><div class="card-head">${icon('pie-chart', 'sm')}<h3>Theo loại cuộc họp</h3></div><div class="card-body">${d.by_kind.length ? d.by_kind.map((k) => html`<div class="bar-row"><span>${k.label}</span>${progressBar(d.meetings ? (k.count / d.meetings) * 100 : 0)}<span class="num">${k.count} cuộc, ${fmtNum(k.hours, 1)} giờ</span></div>`) : empty('Không có cuộc họp')}</div></div>
    <div class="card"><div class="card-head">${icon('check-square', 'sm')}<h3>Việc sau họp (công việc giao từ kết luận)</h3></div><div class="card-body">
      ${d.has_tasks ? html`<div class="detail-grid"><div class="k">Tổng số việc</div><div>${d.tasks.total}</div><div class="k">Đã hoàn thành</div><div>${d.tasks.done} (${d.tasks.done_on_time} đúng hạn)</div><div class="k">Đang thực hiện</div><div>${d.tasks.open}</div><div class="k">Quá hạn</div><div class="${d.tasks.overdue ? 'text-danger bold' : ''}">${d.tasks.overdue}</div></div>
        ${d.tasks.items.length ? html`<div class="list mt">${d.tasks.items.slice(0, 10).map((t) => html`<a class="list-item" href="#/tasks/${t.id}"><div class="grow"><div class="title">${t.title}</div><div class="small muted">${t.assignee_name || ''}, hạn ${fmtDate(t.due_date)}, ${t.meeting_title}</div></div>${badge('Quá hạn', 'red')}</a>`)}</div>` : ''}`
    : html`<div class="muted small">Chưa có module Công việc</div>`}</div></div></div>
  <div class="card mb"><div class="card-head">${icon('users', 'sm')}<h3>Tỷ lệ tham dự theo phòng</h3></div>
    ${simpleTable([{ label: 'Phòng', key: 'department_name' }, { label: 'Số người', cls: 'num', key: 'people' }, { label: 'Lượt được mời', cls: 'num', key: 'invited' }, { label: 'Lượt đã điểm danh', cls: 'num', key: 'checked' },
      { label: 'Có mặt', cls: 'num', key: 'present' }, { label: 'Đến muộn', cls: 'num', key: 'late' }, { label: 'Vắng có lý do', cls: 'num', key: 'absent_excused' }, { label: 'Vắng không lý do', cls: 'num', key: 'absent_unexcused' },
      { label: 'Tỷ lệ tham dự', cls: 'num', render: (r) => (r.rate === null ? '—' : html`<b>${fmtNum(r.rate, 1)}%</b>`) }], d.depts, { emptyText: 'Chưa có dữ liệu điểm danh' })}</div>
  <div class="card"><div class="card-head">${icon('user', 'sm')}<h3>Tỷ lệ tham dự theo người (${d.people.length})</h3><div class="actions"><input type="search" data-psearch placeholder="Tìm họ tên…"></div></div>
    ${d.people.length ? html`<div class="table-wrap" style="border:0;max-height:560px"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th class="num">Được mời</th><th class="num">Đã điểm danh</th><th class="num">Có mặt</th><th class="num">Muộn</th><th class="num">Vắng có lý do</th><th class="num">Vắng không lý do</th><th class="num">Tỷ lệ</th></tr></thead>
      <tbody>${d.people.map((r) => html`<tr data-prow="${unaccent(r.full_name)}"><td>${userCell(r.user_id)}</td><td class="small">${r.department_name || ''}</td><td class="num">${r.invited}</td><td class="num">${r.checked}</td><td class="num">${r.present}</td><td class="num">${r.late}</td>
        <td class="num">${r.absent_excused}</td><td class="num ${r.absent_unexcused ? 'text-danger' : ''}">${r.absent_unexcused}</td><td class="num bold">${r.rate === null ? '—' : `${fmtNum(r.rate, 1)}%`}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Chưa có dữ liệu')}</div>`}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  const ps = $('[data-psearch]', el);
  if (ps) ps.addEventListener('input', debounce(() => { const s = unaccent(ps.value.trim()); $$('[data-prow]', el).forEach((tr) => { tr.hidden = !!s && !tr.dataset.prow.includes(s); }); }, 200));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/meetings/stats${qs({ ...params, format: 'xlsx' })}`));
}

async function templatesTab(el, ctx, m) {
  loadCss('/css/m-meetings.css');
  const d = await api.get('/meetings/templates');
  el.innerHTML = String(html`${shell(m, 'templates')}
  <div class="card mb"><div class="card-head">${icon('file-text', 'sm')}<h3>Mẫu Word giấy mời, biên bản, thông báo kết luận (${d.rows.length})</h3>${d.can_manage ? html`<div class="actions"><button class="btn sm primary" data-act="addtpl">${icon('plus', 'sm')} Thêm mẫu .docx</button></div>` : ''}</div>
    ${simpleTable([{ label: 'Tên mẫu', render: (t) => html`<b>${t.name}</b><div class="small muted">${t.original_name || ''}</div>` }, { label: 'Loại văn bản', render: (t) => d.doc_types[t.doc_type] },
      { label: 'Áp dụng cho', render: (t) => (t.meeting_kind ? d.kinds[t.meeting_kind] : 'Mọi loại cuộc họp') }, { label: 'Người thêm', render: (t) => html`${t.created_by_name || ''}<div class="small muted">${fmtDate(t.created_at)}</div>` },
      { label: '', cls: 'nowrap', render: (t) => html`<a class="btn xs" href="/api/files/${t.file_id}" title="Tải mẫu">${icon('download', 'sm')}</a>${d.can_manage ? html` <button class="btn xs ghost" data-deltpl="${t.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}` }],
    d.rows, { emptyText: 'Chưa có mẫu Word; vẫn in được giấy mời, biên bản, thông báo kết luận theo mẫu HTML có sẵn' })}</div>
  <div class="card card-body small"><b>Biến dùng trong mẫu Word</b> (đặt trong dấu {{ }}; danh sách lặp đặt trong một dòng bảng {{#ten}}…{{/ten}}):
    <div class="mx-ph mt">${d.placeholders.map((p) => html`<code>${p.startsWith('#') ? p : `{{${p}}}`}</code>`)}</div></div>`);
  on(el, 'click', '[data-act=addtpl]', async () => {
    const r = await formModal({ title: 'Thêm mẫu Word', size: 'lg', values: { doc_type: 'invite' },
      fields: [{ name: 'name', label: 'Tên mẫu', required: true, full: true }, { name: 'doc_type', label: 'Loại văn bản', type: 'select', required: true, options: Object.entries(d.doc_types).map(([value, label]) => ({ value, label })) },
        { name: 'meeting_kind', label: 'Loại cuộc họp', type: 'select', options: Object.entries(d.kinds).map(([value, label]) => ({ value, label })), placeholder: 'Mọi loại cuộc họp' },
        { name: 'file_ids', label: 'Tệp mẫu .docx', type: 'files', required: true }],
      onSubmit: (v) => { if ((v.file_ids || []).length !== 1) throw new Error('Chọn đúng một tệp .docx'); return api.post('/meetings/templates', { name: v.name, doc_type: v.doc_type, meeting_kind: v.meeting_kind || null, file_id: v.file_ids[0] }); } });
    if (r) { toast(`Đã thêm mẫu (${(r.placeholders || []).length} biến)`, 'success'); ctx.setQuery({}, { replace: true }); }
  });
  on(el, 'click', '[data-deltpl]', async (e, b) => {
    if (!(await confirmDialog('Xóa mẫu này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/meetings/templates/${b.dataset.deltpl}`); toast('Đã xóa', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
}

/** Các khối bổ sung trên trang chi tiết cuộc họp. */
function extCards(mt) {
  const p = mt.perm; const me = store.me.id;
  const meetingMin = Math.round((parseDate(mt.end_at) - parseDate(mt.start_at)) / 60000);
  const agenda = html`<div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Chương trình họp (${mt.agenda.length})</h3>
      <div class="actions small muted">${mt.agenda_minutes ? `${mt.agenda_minutes}/${meetingMin} phút` : ''}${p.agenda ? html` <button class="btn sm" data-act="ag-add">${icon('plus', 'sm')} Thêm mục</button>` : ''}</div></div>
    ${mt.agenda.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>#</th><th>Nội dung</th><th>Người trình bày</th><th class="num">Thời lượng</th>${p.agenda ? html`<th></th>` : ''}</tr></thead>
      <tbody>${mt.agenda.map((a, i) => html`<tr><td>${i + 1}</td><td><div>${a.title}</div>${a.note ? html`<div class="small muted">${a.note}</div>` : ''}</td><td class="small">${a.presenter_name || a.presenter_text || html`<span class="muted">—</span>`}</td>
        <td class="num">${a.duration_min ? `${a.duration_min} phút` : '—'}</td>
        ${p.agenda ? html`<td class="nowrap"><button class="btn xs ghost" data-ag-up="${a.id}" title="Lên" ${i === 0 ? raw('disabled') : ''}>${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-ag-edit="${a.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-ag-del="${a.id}" title="Xóa">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table></div>`
    : html`<div class="card-body small muted">Chưa có chương trình chi tiết${mt.agenda_text ? '' : ''}</div>`}
    ${mt.agenda_minutes > meetingMin ? html`<div class="card-body small text-warning">${icon('alert', 'sm')} Tổng thời lượng chương trình vượt thời gian cuộc họp</div>` : ''}</div>`;
  const prep = html`<div class="card"><div class="card-head">${icon('clipboard', 'sm')}<h3>Chuẩn bị trước cuộc họp (${mt.prep.filter((x) => x.status === 'done').length}/${mt.prep.length})</h3>${p.prep && mt.status === 'scheduled' ? html`<div class="actions"><button class="btn sm" data-act="prep-add">${icon('plus', 'sm')} Giao chuẩn bị</button></div>` : ''}</div>
    ${mt.prep.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Người chuẩn bị</th><th>Nội dung, tài liệu</th><th>Hạn</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${mt.prep.map((x) => html`<tr><td>${userCell(x.user_id)}</td><td><div class="pre">${x.content}</div>${x.agenda_title ? html`<div class="small muted">Mục: ${x.agenda_title}</div>` : ''}${x.done_note ? html`<div class="small">${x.done_note}</div>` : ''}</td>
        <td class="small nowrap">${x.due_at ? `${hm(x.due_at)} ${fmtDate(x.due_at)}` : '—'}</td>
        <td>${x.status === 'done' ? html`${badge('Đã chuẩn bị', 'green')}<div class="small muted">${fmtDateTime(x.done_at)}</div>` : x.overdue ? badge('Quá hạn', 'red') : badge('Chưa chuẩn bị', 'orange')}</td>
        <td class="nowrap">${x.can_done ? html`<button class="btn xs success" data-prep-done="${x.id}">${icon('check', 'sm')} Đã chuẩn bị</button>` : ''}${x.can_undo ? html`<button class="btn xs ghost" data-prep-undo="${x.id}">Bỏ xác nhận</button>` : ''}
          ${p.prep ? html`<button class="btn xs ghost" data-prep-edit="${x.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-prep-del="${x.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body small muted">Chưa giao yêu cầu chuẩn bị. Quy chế làm việc Điều 12: bộ phận tổ chức chuẩn bị kỹ nội dung, tài liệu họp.</div>`}</div>`;
  const pollHtml = (pl) => {
    const total = pl.voters_count;
    return html`<div class="mx-poll"><div class="row wrap"><b class="grow">${pl.question}</b>${pl.secret ? badge('Biểu quyết kín', 'violet') : badge('Công khai', 'blue')}${pl.multi ? badge('Nhiều lựa chọn', 'gray') : ''}${pl.status === 'open' ? badge('Đang mở', 'green') : badge('Đã kết thúc', 'gray')}</div>
      <div class="small muted">${total}/${pl.eligible} người tham dự đã bỏ phiếu${pl.voted ? ', bạn đã bỏ phiếu' : ''}</div>
      ${pl.can_vote ? html`<form data-vote="${pl.id}" class="mt">${pl.options.map((o, i) => html`<label class="check"><input type="${pl.multi ? 'checkbox' : 'radio'}" name="opt" value="${i}" ${pl.my_choices.includes(i) ? raw('checked') : ''}> ${o}</label>`)}
        <button type="button" class="btn sm primary mt" data-vote-go="${pl.id}">${pl.voted ? 'Sửa phiếu' : 'Bỏ phiếu'}</button></form>` : ''}
      ${pl.results ? html`<div class="mt">${pl.options.map((o, i) => html`<div class="bar-row"><span>${o}</span>${progressBar(total ? (pl.results[i] / total) * 100 : 0)}<span class="num">${pl.results[i]} (${pctTxt(pl.results[i], total)})</span></div>
        ${pl.by_option && pl.by_option[i].length ? html`<div class="small muted mx-voters">${pl.by_option[i].map((v) => v.full_name).join(', ')}</div>` : ''}`)}</div>`
    : !pl.can_vote ? html`<div class="small muted mt">Kết quả hiển thị sau khi bạn bỏ phiếu hoặc khi biểu quyết kết thúc</div>` : ''}
      <div class="row wrap mt">${pl.results ? html`<button class="btn xs" data-poll-x="${pl.id}">${icon('download', 'sm')} Xuất kết quả</button>` : ''}
        ${pl.can_manage && pl.status === 'open' ? html`<button class="btn xs" data-poll-close="${pl.id}">Kết thúc biểu quyết</button>` : ''}
        ${pl.can_manage && pl.status === 'closed' ? html`<button class="btn xs ghost" data-poll-reopen="${pl.id}">Mở lại</button>` : ''}
        ${pl.can_delete ? html`<button class="btn xs ghost" data-poll-del="${pl.id}">${icon('trash', 'sm')} Xóa</button>` : ''}</div></div>`;
  };
  const polls = html`<div class="card"><div class="card-head">${icon('thumbs-up', 'sm')}<h3>Biểu quyết (${mt.polls.length})</h3>${p.polls && mt.status === 'scheduled' ? html`<div class="actions"><button class="btn sm" data-act="poll-add">${icon('plus', 'sm')} Tạo biểu quyết</button></div>` : ''}</div>
    <div class="card-body">${mt.polls.length ? mt.polls.map(pollHtml) : html`<div class="small muted">Chưa có biểu quyết. Chỉ người tham dự (không báo vắng, không vắng mặt khi điểm danh) được bỏ phiếu.</div>`}</div></div>`;
  const notes = html`<div class="card"><div class="card-head">${icon('edit', 'sm')}<h3>Ghi chú</h3></div><div class="card-body">
    <label class="lbl">Ghi chú của tôi <span class="small muted">(chỉ mình bạn xem)</span></label>
    <textarea data-mynote rows="4" placeholder="Ghi chú riêng về cuộc họp">${mt.my_note ? mt.my_note.body : ''}</textarea>
    <div class="row mt"><button class="btn sm" data-act="note-save">${icon('check', 'sm')} Lưu ghi chú riêng</button>${mt.my_note ? html`<span class="small muted">Cập nhật ${fmtDateTime(mt.my_note.updated_at)}</span>` : ''}</div>
    ${p.notes_shared || mt.shared_notes.length ? html`<hr><div class="row"><b class="grow">Ghi chú chung (${mt.shared_notes.length})</b>${p.notes_shared ? html`<button class="btn sm" data-act="snote-add">${icon('plus', 'sm')} Thêm ghi chú chung</button>` : ''}</div>
      ${mt.shared_notes.map((n) => html`<div class="mx-note"><div class="small muted">${n.user_name}, ${fmtDateTime(n.updated_at || n.created_at)}${n.can_edit ? html` <button class="btn xs ghost" data-snote-edit="${n.id}">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-snote-del="${n.id}">${icon('trash', 'sm')}</button>` : ''}</div><div class="pre">${n.body}</div></div>`)}` : ''}</div></div>`;
  const guests = p.guests ? html`<div class="card"><div class="card-head">${icon('mail', 'sm')}<h3>Khách mời ngoài cơ quan (${mt.guests_list.length})</h3><div class="actions">
      <button class="btn sm" data-act="g-add">${icon('plus', 'sm')} Thêm</button>${mt.guests_list.some((g) => g.email) ? html`<button class="btn sm primary" data-act="g-send" ${mt.mail_configured ? '' : raw('disabled')}>${icon('send', 'sm')} Gửi giấy mời qua thư</button>` : ''}</div></div>
    ${mt.mail_configured ? '' : html`<div class="card-body small text-warning">${icon('alert', 'sm')} Chưa cấu hình máy chủ thư (SMTP); lưu danh sách khách trước, gửi khi quản trị hệ thống cấu hình xong.</div>`}
    ${mt.guests_list.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Họ tên, chức vụ</th><th>Đơn vị</th><th>Thư điện tử</th><th>Tình trạng</th><th></th></tr></thead>
      <tbody>${mt.guests_list.map((g) => html`<tr><td>${g.name}${g.title ? html`<div class="small muted">${g.title}</div>` : ''}</td><td class="small">${g.org || ''}</td><td class="small">${g.email || ''}</td>
        <td>${statusBadge(GUEST_ST, g.status)}${g.sent_at ? html`<div class="small muted">${fmtDateTime(g.sent_at)}</div>` : ''}</td><td><button class="btn xs ghost" data-g-del="${g.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body small muted">Chưa có khách mời ngoài cơ quan qua thư điện tử</div>`}</div>` : '';
  return { agenda, prep, polls, notes, guests };
}

function conclusionHead(mt) {
  const c = mt.conclusion; const cc = c.can;
  return html`<div class="mx-concl small"><span>${badge(c.status_label, CONCL_COLOR[c.status])}</span><span>Người tổng hợp: <b>${c.drafter_name || '—'}</b></span>
    <span>Quyền xem: ${CONCL_VIS[c.visibility]}</span>${c.approved_at ? html`<span>Phê duyệt: ${c.approved_by_name}, ${fmtDateTime(c.approved_at)}</span>` : ''}
    ${c.sent_at ? html`<span>Đã gửi thông báo: ${fmtDateTime(c.sent_at)}</span>` : ''}
    <span class="ml-auto row wrap">${cc.settings ? html`<button class="btn xs" data-cc="settings">${icon('settings', 'sm')} Thiết lập</button>` : ''}
      ${cc.submit ? html`<button class="btn xs primary" data-cc="submit">${icon('send', 'sm')} Trình chủ trì phê duyệt</button>` : ''}
      ${cc.approve ? html`<button class="btn xs success" data-cc="approve">${icon('check', 'sm')} Phê duyệt kết luận</button>` : ''}
      ${cc.return ? html`<button class="btn xs warning" data-cc="return">${icon('undo', 'sm')} Trả lại</button>` : ''}
      ${cc.send ? html`<button class="btn xs primary" data-cc="send">${icon('send', 'sm')} Gửi thông báo kết luận</button>` : ''}
      ${cc.reopen ? html`<button class="btn xs ghost" data-cc="reopen">${icon('undo', 'sm')} Mở lại để sửa</button>` : ''}</span>
    ${c.return_note && c.status === 'draft' ? html`<div class="text-danger">Chủ trì trả lại: ${c.return_note}</div>` : ''}</div>`;
}

function bindExt(el, mt, reload, ctx) {
  const act = async (fn, msg) => { try { const r = await fn(); toast(typeof msg === 'function' ? msg(r) : msg, 'success'); reload(); } catch (e) { toastError(e); } };
  const agFields = [{ name: 'title', label: 'Nội dung', type: 'textarea', rows: 2, required: true, full: true }, { name: 'presenter_id', label: 'Người trình bày', type: 'user' },
    { name: 'presenter_text', label: 'Người trình bày (ngoài cơ quan)' }, { name: 'duration_min', label: 'Thời lượng (phút)', type: 'number', min: 0, max: 1440 }, { name: 'note', label: 'Ghi chú', full: true }];
  on(el, 'click', '[data-act=ag-add]', async () => { if (await formModal({ title: 'Thêm mục chương trình', fields: agFields, onSubmit: (v) => api.post(`/meetings/${mt.id}/agenda`, v) })) reload(); });
  on(el, 'click', '[data-ag-edit]', async (e, b) => { const a = mt.agenda.find((x) => String(x.id) === b.dataset.agEdit); if (await formModal({ title: 'Sửa mục chương trình', fields: agFields, values: a, onSubmit: (v) => api.put(`/meetings/agenda/${a.id}`, v) })) reload(); });
  on(el, 'click', '[data-ag-del]', async (e, b) => { if (await confirmDialog('Xóa mục chương trình này?', { danger: true, okText: 'Xóa' })) act(() => api.del(`/meetings/agenda/${b.dataset.agDel}`), 'Đã xóa'); });
  on(el, 'click', '[data-ag-up]', (e, b) => {
    const ids = mt.agenda.map((x) => x.id); const i = ids.indexOf(Number(b.dataset.agUp)); if (i < 1) return;
    [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
    act(() => api.post(`/meetings/${mt.id}/agenda/reorder`, { ids }), 'Đã đổi thứ tự');
  });
  const prepFields = [{ name: 'user_id', label: 'Người chuẩn bị', type: 'user', required: true }, { name: 'due_at', label: 'Hạn hoàn thành', type: 'datetime' },
    { name: 'agenda_item_id', label: 'Thuộc mục chương trình', type: 'select', numeric: true, options: mt.agenda.map((a, i) => ({ value: a.id, label: `${i + 1}. ${a.title.slice(0, 80)}` })), placeholder: 'Không gắn mục' },
    { name: 'content', label: 'Nội dung, tài liệu cần chuẩn bị', type: 'textarea', rows: 3, required: true, full: true }];
  on(el, 'click', '[data-act=prep-add]', async () => { if (await formModal({ title: 'Giao chuẩn bị trước cuộc họp', fields: prepFields, values: { due_at: `${addDays(mt.start_at.slice(0, 10), -1)} 16:00:00` }, onSubmit: (v) => api.post(`/meetings/${mt.id}/prep`, v) })) { toast('Đã giao và thông báo', 'success'); reload(); } });
  on(el, 'click', '[data-prep-edit]', async (e, b) => { const x = mt.prep.find((y) => String(y.id) === b.dataset.prepEdit); if (await formModal({ title: 'Sửa yêu cầu chuẩn bị', fields: prepFields, values: x, onSubmit: (v) => api.put(`/meetings/prep/${x.id}`, v) })) reload(); });
  on(el, 'click', '[data-prep-del]', async (e, b) => { if (await confirmDialog('Xóa yêu cầu chuẩn bị này?', { danger: true, okText: 'Xóa' })) act(() => api.del(`/meetings/prep/${b.dataset.prepDel}`), 'Đã xóa'); });
  on(el, 'click', '[data-prep-done]', async (e, b) => {
    const r = await formModal({ title: 'Xác nhận đã chuẩn bị', fields: [{ name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }, { name: 'file_ids', label: 'Tài liệu đã chuẩn bị (đưa vào Tài liệu họp)', type: 'files' }],
      submitText: 'Xác nhận', onSubmit: (v) => api.post(`/meetings/prep/${b.dataset.prepDone}/done`, v) });
    if (r) { toast('Đã xác nhận', 'success'); reload(); }
  });
  on(el, 'click', '[data-prep-undo]', (e, b) => act(() => api.post(`/meetings/prep/${b.dataset.prepUndo}/undo`), 'Đã bỏ xác nhận'));
  on(el, 'click', '[data-act=note-save]', () => act(() => api.put(`/meetings/${mt.id}/my-note`, { body: $('[data-mynote]', el).value }), 'Đã lưu ghi chú riêng'));
  on(el, 'click', '[data-act=snote-add]', async () => { if (await formModal({ title: 'Thêm ghi chú chung', fields: [{ name: 'body', label: 'Nội dung', type: 'textarea', rows: 5, required: true, full: true }], onSubmit: (v) => api.post(`/meetings/${mt.id}/notes`, v) })) reload(); });
  on(el, 'click', '[data-snote-edit]', async (e, b) => { const n = mt.shared_notes.find((x) => String(x.id) === b.dataset.snoteEdit); if (await formModal({ title: 'Sửa ghi chú chung', values: n, fields: [{ name: 'body', label: 'Nội dung', type: 'textarea', rows: 5, required: true, full: true }], onSubmit: (v) => api.put(`/meetings/notes/${n.id}`, v) })) reload(); });
  on(el, 'click', '[data-snote-del]', async (e, b) => { if (await confirmDialog('Xóa ghi chú chung này?', { danger: true, okText: 'Xóa' })) act(() => api.del(`/meetings/notes/${b.dataset.snoteDel}`), 'Đã xóa'); });
  on(el, 'click', '[data-act=poll-add]', async () => {
    const r = await formModal({ title: 'Tạo biểu quyết', values: { secret: false, multi: false },
      fields: [{ name: 'question', label: 'Nội dung biểu quyết', type: 'textarea', rows: 2, required: true, full: true },
        { name: 'options', label: 'Các phương án (mỗi dòng một phương án)', type: 'textarea', rows: 4, required: true, full: true, value: 'Đồng ý\nKhông đồng ý\nÝ kiến khác' },
        { name: 'secret', label: 'Hình thức', type: 'checkbox', checkLabel: 'Biểu quyết kín (không lưu ai chọn phương án nào; mỗi người bỏ phiếu một lần)' },
        { name: 'multi', label: 'Lựa chọn', type: 'checkbox', checkLabel: 'Cho phép chọn nhiều phương án' }],
      onSubmit: (v) => api.post(`/meetings/${mt.id}/polls`, { ...v, options: String(v.options).split('\n').map((s) => s.trim()).filter(Boolean) }) });
    if (r) { toast('Đã mở biểu quyết', 'success'); reload(); }
  });
  on(el, 'click', '[data-vote-go]', (e, b) => {
    const f = $(`[data-vote="${b.dataset.voteGo}"]`, el);
    const choices = $$('input[name=opt]', f).filter((i) => i.checked).map((i) => Number(i.value));
    if (!choices.length) { toast('Chọn phương án', 'warning'); return; }
    act(() => api.post(`/meetings/polls/${b.dataset.voteGo}/vote`, { choices }), 'Đã ghi nhận phiếu');
  });
  on(el, 'click', '[data-poll-close]', async (e, b) => { if (await confirmDialog('Kết thúc biểu quyết và công bố kết quả?', { okText: 'Kết thúc' })) act(() => api.post(`/meetings/polls/${b.dataset.pollClose}/close`), 'Đã kết thúc biểu quyết'); });
  on(el, 'click', '[data-poll-reopen]', (e, b) => act(() => api.post(`/meetings/polls/${b.dataset.pollReopen}/reopen`), 'Đã mở lại'));
  on(el, 'click', '[data-poll-del]', async (e, b) => { if (await confirmDialog('Xóa biểu quyết chưa có phiếu này?', { danger: true, okText: 'Xóa' })) act(() => api.del(`/meetings/polls/${b.dataset.pollDel}`), 'Đã xóa'); });
  on(el, 'click', '[data-poll-x]', (e, b) => download(`/api/meetings/polls/${b.dataset.pollX}/export`));
  on(el, 'click', '[data-act=g-add]', async () => {
    const r = await formModal({ title: 'Thêm khách mời ngoài cơ quan', size: 'lg',
      fields: [{ name: 'list', label: 'Danh sách (mỗi dòng: Họ tên; địa chỉ thư; đơn vị; chức vụ)', type: 'textarea', rows: 6, required: true, full: true, placeholder: 'Nguyễn Văn A; nguyenvana@example.com; Công ty B; Giám đốc' }],
      onSubmit: (v) => api.post(`/meetings/${mt.id}/guests`, { items: String(v.list).split('\n').map((l) => l.split(/[;\t]/).map((s) => s.trim())).filter((x) => x[0]).map(([name, email, org, title]) => ({ name, email, org, title })) }) });
    if (r) { toast(`Đã thêm ${r.added} khách mời`, 'success'); reload(); }
  });
  on(el, 'click', '[data-g-del]', async (e, b) => { if (await confirmDialog('Xóa khách mời này?', { danger: true, okText: 'Xóa' })) act(() => api.del(`/meetings/guests/${b.dataset.gDel}`), 'Đã xóa'); });
  on(el, 'click', '[data-act=g-send]', async () => {
    if (await confirmDialog('Gửi giấy mời qua thư điện tử cho các khách mời chưa được gửi?', { okText: 'Gửi' })) act(() => api.post(`/meetings/${mt.id}/guests/send`, {}), (r) => `Đã xếp hàng gửi ${r.sent} thư`);
  });
  on(el, 'click', '[data-cc]', async (e, b) => {
    const c = mt.conclusion; const k = b.dataset.cc;
    if (k === 'settings') {
      const r = await formModal({ title: 'Thiết lập kết luận cuộc họp', size: 'lg',
        values: { drafter_id: c.drafter_id, visibility: c.visibility, recipients: c.recipients, notice_no: c.notice_no, notice_date: c.notice_date, signer_mode: c.signer_mode, signer_name: c.signer_name, invite_no: c.invite_no, minutes_no: c.minutes_no },
        fields: [{ name: 'drafter_id', label: 'Người tổng hợp kết luận', type: 'user' }, { name: 'visibility', label: 'Quyền xem kết luận', type: 'select', required: true, options: Object.entries(CONCL_VIS).map(([value, label]) => ({ value, label })) },
          { name: 'recipients', label: 'Người liên quan (nhận thông báo, xem được kết luận)', type: 'users' },
          { type: 'section', label: 'Số văn bản và người ký (in theo thể thức)' },
          { name: 'notice_no', label: 'Số thông báo kết luận' }, { name: 'notice_date', label: 'Ngày thông báo', type: 'date' },
          { name: 'invite_no', label: 'Số giấy mời' }, { name: 'minutes_no', label: 'Số biên bản' },
          { name: 'signer_mode', label: 'Thẩm quyền ký', type: 'select', required: true, options: [{ value: 'tl', label: 'TL. Giám đốc, Trưởng phòng HCTH ký' }, { value: 'gd', label: 'Giám đốc ký' }] },
          { name: 'signer_name', label: 'Họ tên người ký (để trống: theo mặc định)' }],
        onSubmit: (v) => api.put(`/meetings/${mt.id}/conclusion/settings`, v) });
      if (r) { toast('Đã lưu thiết lập', 'success'); reload(); }
    } else if (k === 'submit') {
      if (await confirmDialog('Trình chủ trì phê duyệt kết luận (danh sách kết luận và nội dung thông báo)?', { okText: 'Trình' })) act(() => api.post(`/meetings/${mt.id}/conclusion/submit`), 'Đã trình chủ trì');
    } else if (k === 'approve') {
      const note = await promptDialog({ title: 'Phê duyệt kết luận', label: 'Ý kiến (không bắt buộc)', multiline: true, okText: 'Phê duyệt' });
      if (note !== null) act(() => api.post(`/meetings/${mt.id}/conclusion/approve`, { note }), 'Đã phê duyệt kết luận');
    } else if (k === 'return') {
      const note = await promptDialog({ title: 'Trả lại kết luận', label: 'Ý kiến chỉnh sửa', required: true, multiline: true, okText: 'Trả lại' });
      if (note) act(() => api.post(`/meetings/${mt.id}/conclusion/return`, { note }), 'Đã trả lại');
    } else if (k === 'reopen') {
      if (await confirmDialog('Mở lại kết luận để chỉnh sửa? Sau khi sửa cần trình chủ trì phê duyệt lại.')) act(() => api.post(`/meetings/${mt.id}/conclusion/reopen`), 'Đã mở lại');
    } else if (k === 'send') {
      const r = await formModal({ title: 'Gửi thông báo kết luận', values: { include_members: true, recipients: [], email_guests: false },
        fields: [{ name: 'include_members', label: 'Thành phần dự họp', type: 'checkbox', checkLabel: 'Gửi cho toàn bộ thành phần dự họp' },
          { name: 'recipients', label: 'Thêm người liên quan', type: 'users' },
          mt.guests_list && mt.guests_list.some((g) => g.email) ? { name: 'email_guests', label: 'Khách mời ngoài', type: 'checkbox', checkLabel: mt.mail_configured ? 'Gửi thư điện tử cho khách mời ngoài cơ quan' : 'Gửi thư cho khách mời (chưa cấu hình SMTP)' } : null].filter(Boolean),
        intro: html`<div class="small muted">Người được giao việc trong kết luận luôn nhận thông báo; người liên quan được thêm vào danh sách xem kết luận.</div>`,
        submitText: 'Gửi', onSubmit: (v) => api.post(`/meetings/${mt.id}/conclusion/send`, { include_members: !!v.include_members, recipients: v.recipients || [], email_guests: !!v.email_guests }) });
      if (r) { toast(`Đã gửi cho ${r.sent} người${r.emailed ? `, ${r.emailed} thư cho khách` : ''}`, 'success'); reload(); }
    }
  });
  on(el, 'click', '[data-act=printmenu]', (e, b) => dropdownMenu(b, [
    { header: 'In theo thể thức (HTML)' },
    { label: 'Giấy mời', icon: 'printer', onClick: () => ctx.navigate(`/meetings/${mt.id}/print?doc=invite`) },
    { label: 'Biên bản cuộc họp', icon: 'printer', onClick: () => ctx.navigate(`/meetings/${mt.id}/print?doc=minutes`) },
    mt.conclusion_visible ? { label: 'Thông báo kết luận', icon: 'printer', onClick: () => ctx.navigate(`/meetings/${mt.id}/print?doc=notice`) } : null,
    ...(mt.templates.length ? [{ sep: true }, { header: 'Xuất Word theo mẫu (.docx)' }] : []),
    ...mt.templates.filter((t) => t.doc_type !== 'notice' || mt.conclusion_visible).map((t) => ({ label: `${DOC_LABEL[t.doc_type]}: ${t.name}`, icon: 'download', onClick: () => download(`/api/meetings/${mt.id}/docx?template_id=${t.id}`) })),
  ]));
}

/** Trang in giấy mời, biên bản, thông báo kết luận theo thể thức Nghị định 30/2020/NĐ-CP. */
async function printPage(el, ctx) {
  loadCss('/css/m-meetings.css');
  const doc = ['invite', 'minutes', 'notice'].includes(ctx.query.doc) ? ctx.query.doc : 'invite';
  const d = await api.get(`/meetings/${ctx.params.id}/print-data`, { doc });
  const mt = d.meeting; const o = d.org;
  ctx.setTitle(`${d.doc_label}: ${mt.title}`);
  const header = html`<div class="mx-head"><div>${String(o.parent || '').toUpperCase()}<br><b>${String(o.name || '').toUpperCase()}</b><div class="mx-rule"></div><div class="mx-no">${d.number}</div></div>
    <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b class="mx-motto">Độc lập - Tự do - Hạnh phúc</b><div class="mx-rule wide"></div><div class="mx-date"><i>${d.date_line}</i></div></div></div>`;
  const sign = d.signer.left
    ? html`<div class="mx-sign3"><div><b>${d.signer.left.title}</b><br><i>(Ký, ghi rõ họ tên)</i><div class="mx-space"></div><b>${d.signer.left.name}</b></div><div></div><div><b>${d.signer.right.title}</b><br><i>(Ký, ghi rõ họ tên)</i><div class="mx-space"></div><b>${d.signer.right.name}</b></div></div>`
    : html`<div class="mx-foot"><div class="mx-recv"><b><i>Nơi nhận:</i></b>${d.recipients.map((r) => html`<div>- ${r}</div>`)}</div>
      <div class="mx-signer">${d.signer.tl ? html`<b>${d.signer.tl}</b><br>` : ''}<b>${d.signer.title}</b><div class="mx-space"></div><b>${d.signer.name || ''}</b></div></div>`;
  let body;
  if (doc === 'invite') {
    body = html`<h2 class="mx-title">GIẤY MỜI</h2>
      <p class="mx-p">${o.name} trân trọng kính mời:</p>
      <p class="mx-p">${mt.participants || '……………………………………………………'}${mt.guests_text ? html`<br>${mt.guests_text}` : ''}${d.guests.length ? html`<br>${d.guests.map((g) => `${g.title ? `${g.title} ` : ''}${g.name}${g.org ? `, ${g.org}` : ''}`).join('; ')}` : ''}</p>
      <p class="mx-p"><b>Đến dự:</b> ${mt.kind_name.toLowerCase()} “${mt.title}”.</p>
      ${d.agenda.length ? html`<p class="mx-p"><b>Nội dung:</b></p>${d.agenda.map((a) => html`<p class="mx-p">${a.stt}. ${a.title}${a.presenter ? ` (trình bày: ${a.presenter})` : ''}</p>`)}` : mt.agenda_text ? html`<p class="mx-p"><b>Nội dung:</b> ${mt.agenda_text}</p>` : ''}
      <p class="mx-p"><b>Thời gian:</b> ${mt.time}, ${mt.weekday}, ngày ${mt.date}.</p>
      <p class="mx-p"><b>Địa điểm:</b> ${mt.place || o.address}.</p>
      ${mt.chair ? html`<p class="mx-p"><b>Chủ trì:</b> ${mt.chair_title ? `${mt.chair_title} ` : ''}${mt.chair}.</p>` : ''}
      <p class="mx-p">Đề nghị Quý đại biểu đến dự đúng thời gian. Rất mong sự có mặt của Quý đại biểu./.</p>`;
  } else if (doc === 'minutes') {
    body = html`<h2 class="mx-title">${d.title}</h2><div class="mx-sub"><b>${d.subtitle}</b></div>
      <p class="mx-p">Hôm nay, vào lúc ${hm(mt.start_at)} ${mt.weekday}, ngày ${mt.date}, tại ${mt.place}.</p>
      <p class="mx-p"><b>I. THÀNH PHẦN THAM DỰ</b></p>
      <p class="mx-p">Chủ trì: ${mt.chair_title ? `${mt.chair_title} ` : ''}${mt.chair}. Thư ký: ${mt.secretary || '……………'}.</p>
      <p class="mx-p">Thành phần: ${mt.participants}. Có mặt ${d.present}/${d.members.length} người${d.absent.length ? `; vắng: ${d.absent.join(', ')}` : ''}.</p>
      <p class="mx-p"><b>II. NỘI DUNG</b></p>
      ${d.agenda.map((a) => html`<p class="mx-p">${a.stt}. ${a.title}${a.presenter ? ` (${a.presenter} trình bày)` : ''}</p>`)}
      ${mt.minutes ? html`<div class="mx-p pre">${mt.minutes}</div>` : html`<p class="mx-p">……………………………………………………………………</p>`}
      <p class="mx-p"><b>III. KẾT LUẬN</b></p>
      ${d.conclusions.length ? d.conclusions.map((c) => html`<p class="mx-p">${c.stt}. ${c.content}${c.assignee ? ` Giao ${c.assignee} thực hiện${c.due ? `, hoàn thành trước ngày ${c.due}` : ''}.` : ''}</p>`) : html`<p class="mx-p">……………………………………………………………………</p>`}
      <p class="mx-p">Biên bản kết thúc lúc ${hm(mt.end_at)} cùng ngày, đã đọc lại cho mọi người cùng nghe và thống nhất./.</p>`;
  } else {
    body = html`<h2 class="mx-title">THÔNG BÁO</h2><div class="mx-sub"><b>${d.subtitle}</b></div>
      ${!d.approved ? html`<p class="mx-p no-print text-warning">${icon('alert', 'sm')} Kết luận chưa được chủ trì phê duyệt; đây là bản dự thảo.</p>` : ''}
      ${mt.notice_text ? html`<div class="mx-p pre">${mt.notice_text}</div>` : html`
        <p class="mx-p">Ngày ${mt.date}, tại ${mt.place}, ${mt.chair_title ? `${mt.chair_title} ` : ''}${mt.chair} chủ trì ${mt.kind_name.toLowerCase()} “${mt.title}”. Tham dự có: ${mt.participants}.</p>
        <p class="mx-p">Sau khi nghe báo cáo và ý kiến của các thành viên dự họp, ${mt.chair} kết luận như sau:</p>
        ${d.conclusions.map((c) => html`<p class="mx-p">${c.stt}. ${c.content}${c.assignee ? ` Giao ${c.assignee} thực hiện${c.due ? `, hoàn thành trước ngày ${c.due}` : ''}.` : ''}</p>`)}
        <p class="mx-p">${o.hcth_name} thông báo để các phòng, cá nhân liên quan biết, thực hiện./.</p>`}`;
  }
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/meetings">Lịch họp</a> › <a href="#/meetings/${mt.id}">${mt.title}</a>`, title: `In ${d.doc_label.toLowerCase()}`,
    sub: 'Bản in khổ A4 theo thể thức Nghị định 30/2020/NĐ-CP; số văn bản, người ký đặt tại Kết luận, Thiết lập',
    actions: html`<div class="btn-group">${Object.entries(DOC_LABEL).map(([k, l]) => html`<a class="btn sm ${k === doc ? 'active' : ''}" href="#/meetings/${mt.id}/print?doc=${k}">${l}</a>`)}</div>
      <a class="btn" href="#/meetings/${mt.id}">${icon('arrow-left', 'sm')} Quay lại</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet mx-sheet">${header}${body}${sign}</div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}


export default {
  routes: [
    { path: '/meetings', render: mainPage },
    { path: '/meetings/series/:sid', render: seriesPage },
    { path: '/meetings/:id/print', render: printPage },
    { path: '/meetings/:id', render: detailPage },
  ],
};
