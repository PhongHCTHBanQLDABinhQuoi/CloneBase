// Giao diện module CỔNG NHÂN VIÊN (/me): thông tin cá nhân, quản lý trực tiếp, thâm niên và các khối thông tin
// của chính người dùng do từng module cung cấp (móc nối portal) hoặc đọc dự phòng phía máy chủ.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, on, icon, avatar, badge, fmtDate, fmtTime, pageHead, empty, modal, confirmDialog, toast, toastError, copyText, todayStr,
} from '../core/ui.js';

const TONE = { red: 'var(--danger)', orange: 'var(--warning)', green: 'var(--success)', blue: 'var(--brand)' };
const dash = (v) => (v === null || v === undefined || v === '' ? html`<span class="muted">Chưa cập nhật</span>` : v);

function personLine(p, label) {
  if (!p) return '';
  return html`<div class="row" style="gap:10px;padding:8px 0;border-top:1px solid var(--line)">${avatar(p)}
    <div style="min-width:0;flex:1"><div class="small muted">${label}</div><div class="bold ellipsis">${p.full_name}</div>
      <div class="small muted ellipsis">${p.title || p.position_name || ''}</div></div>
    <div class="row" style="gap:4px">${p.phone ? html`<a class="btn xs ghost" href="tel:${p.phone}" title="Gọi ${p.phone}">${icon('phone', 'sm')}</a>` : ''}
      ${p.email ? html`<a class="btn xs ghost" href="mailto:${p.email}" title="Gửi thư ${p.email}">${icon('mail', 'sm')}</a>` : ''}</div></div>`;
}

function profileCard(p) {
  const s = p.seniority || {};
  const dept = [p.department_name, p.parent_department_name].filter(Boolean).join(', ');
  return html`<section class="card mb"><div class="card-body">
    <div class="grid side" style="gap:24px">
      <div>
        <div class="row mb" style="gap:16px">${avatar(p, 'xl')}<div style="min-width:0">
          <h2 style="margin:0;font-family:var(--font-head);font-weight:500">${p.full_name}</h2>
          <div class="muted">${p.title || p.position_name || ''}</div>
          <div class="small muted">${dept}</div></div></div>
        <div class="detail-grid">
          <div class="k">Tên đăng nhập</div><div>@${p.username}</div>
          ${p.employee_code ? html`<div class="k">Mã nhân sự</div><div>${p.employee_code}</div>` : ''}
          <div class="k">Phòng, tổ công tác</div><div>${dash(dept)}${p.colleagues ? html` <span class="small muted">(${p.colleagues} đồng nghiệp)</span>` : ''}</div>
          <div class="k">Chức danh</div><div>${dash(p.position_name)}</div>
          <div class="k">Ngày vào làm</div><div>${s.since ? html`${fmtDate(s.since)}${s.basis && s.basis !== 'Ngày vào làm' ? html` <span class="small muted">(${s.basis.toLowerCase()})</span>` : ''}` : dash(null)}</div>
          <div class="k">Thâm niên công tác</div><div>${s.text ? html`<b>${s.text}</b>` : dash(null)}</div>
          ${p.birth_date ? html`<div class="k">Ngày sinh</div><div>${fmtDate(p.birth_date)}</div>` : ''}
          <div class="k">Điện thoại</div><div>${p.phone ? html`<a href="tel:${p.phone}">${p.phone}</a>` : dash(null)}</div>
          <div class="k">Thư điện tử</div><div>${p.email ? html`<a href="mailto:${p.email}">${p.email}</a>` : dash(null)}</div>
          ${p.roles && p.roles.length ? html`<div class="k">Vai trò trên hệ thống</div><div>${p.roles.join(', ')}</div>` : ''}
          ${p.direct_reports ? html`<div class="k">Nhân sự tôi quản lý trực tiếp</div><div>${p.direct_reports} người</div>` : ''}
        </div>
      </div>
      <div>
        <div class="bold mb">Người quản lý của tôi</div>
        ${p.manager ? personLine(p.manager, p.manager_is_declared ? 'Quản lý trực tiếp' : 'Quản lý trực tiếp (trưởng phòng)') : html`<div class="small muted" style="padding:8px 0;border-top:1px solid var(--line)">Chưa khai báo quản lý trực tiếp. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật.</div>`}
        ${personLine(p.dept_head, 'Phụ trách phòng')}
        ${personLine(p.leader, 'Lãnh đạo Ban phụ trách')}
      </div>
    </div></div></section>`;
}

function itemValue(it) {
  const style = it.tone ? `color:${TONE[it.tone]};font-weight:600` : '';
  const v = html`<span style="${style}">${it.value}</span>`;
  return it.link ? html`<a href="#${it.link}" style="${style}">${it.value}</a>` : v;
}

function blockCard(b) {
  if (b.error) {
    return html`<section class="card"><div class="card-head">${icon(b.icon || 'alert', 'sm')}<h3>${b.title}</h3></div>
      <div class="card-body small muted">${icon('alert', 'sm')} ${b.error}. Các khối khác vẫn hiển thị bình thường.</div></section>`;
  }
  const hasContent = b.items.length || b.list.length;
  return html`<section class="card" data-block="${b.key}"><div class="card-head">${icon(b.icon || 'grid', 'sm')}<h3>${b.title}</h3>
      ${b.link ? html`<div class="actions"><a class="small" href="#${b.link}">Mở</a></div>` : ''}</div>
    <div class="card-body">
      ${b.items.map((it) => html`<div class="row between" style="gap:12px;padding:6px 0;border-bottom:1px solid var(--line);align-items:baseline">
        <span class="muted">${it.label}</span><span style="text-align:right">${itemValue(it)}</span></div>`)}
      ${b.list.length ? html`<div class="list" style="margin:6px -16px 0">${b.list.map((x) => {
        const inner = html`<div class="grow" style="min-width:0"><div class="title ellipsis">${x.title}</div>${x.subtitle ? html`<div class="small muted ellipsis">${x.subtitle}</div>` : ''}</div>${x.badge ? badge(x.badge, x.badgeColor || 'gray') : ''}`;
        return x.link ? html`<a class="list-item" href="#${x.link}">${inner}</a>` : html`<div class="list-item">${inner}</div>`;
      })}</div>` : ''}
      ${!hasContent ? html`<div class="small muted">${b.empty || 'Chưa có dữ liệu'}</div>` : (!b.list.length && b.empty && b.items.every((i) => String(i.value) === '0') ? html`<div class="small muted mt">${b.empty}</div>` : '')}
      ${b.note ? html`<div class="small muted mt">${b.note}</div>` : ''}
    </div></section>`;
}

async function mePage(el, ctx) {
  ctx.setTitle('Cổng nhân viên');
  const data = await api.get('/portal');
  const p = data.profile || { ...store.me, seniority: {} };
  const blocks = data.blocks || [];
  const links = p.links || {};
  el.innerHTML = String(html`${pageHead({
    title: 'Cổng nhân viên',
    sub: `Thông tin, công việc và quyền lợi của riêng bạn. Cập nhật lúc ${fmtTime(data.generated_at)} ngày ${fmtDate(data.generated_at)}`,
    actions: html`<a class="btn" href="#${links.profile || '/profile'}">${icon('user', 'sm')} Thông tin cá nhân</a>
      ${links.hrm ? html`<a class="btn" href="#${links.hrm}">${icon('user-check', 'sm')} Hồ sơ nhân sự</a>` : ''}
      <a class="btn" href="#/me/calendar">${icon('calendar', 'sm')} Lịch của tôi</a>
      <button class="btn" data-act="reload">${icon('refresh', 'sm')} Làm mới</button>`,
  })}
    ${profileCard(p)}
    ${blocks.length ? html`<div class="grid c3" style="align-items:start">${blocks.map(blockCard)}</div>` : html`<div class="card">${empty('Chưa có khối thông tin nào', 'grid')}</div>`}`);
  on(el, 'click', '[data-act=reload]', () => ctx.navigate('/me'));
}

// ------------------------------------------------------------------ Lịch của tôi
const p2 = (n) => String(n).padStart(2, '0');
const ymdOf = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymdOf(d); };
const mondayOf = (s) => { const d = parseYmd(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymdOf(d); };
const WD = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const hhmm = (s) => (String(s).length > 10 ? String(s).slice(11, 16) : '');
const hiddenKey = 'mycal.hidden';

/** Các ngày (YYYY-MM-DD) mà một mục lịch phủ (giới hạn trong [from, to]). */
function daysOf(it, from, to) {
  const a = String(it.start).slice(0, 10); const b = String(it.end || it.start).slice(0, 10);
  const out = [];
  for (let d = a < from ? from : a; d <= b && d <= to; d = addD(d, 1)) out.push(d);
  return out;
}

async function calendarPage(el, ctx) {
  ctx.setTitle('Lịch của tôi');
  const view = ctx.query.view === 'week' ? 'week' : 'month';
  const base = /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.date || '') ? ctx.query.date : todayStr();
  let from; let to; let title;
  if (view === 'week') {
    from = mondayOf(base); to = addD(from, 6);
    title = `Tuần ${fmtDate(from)} đến ${fmtDate(to)}`;
  } else {
    const first = `${base.slice(0, 7)}-01`;
    const last = ymdOf(new Date(parseYmd(first).getFullYear(), parseYmd(first).getMonth() + 1, 0));
    from = mondayOf(first); to = addD(mondayOf(last), 6);
    title = `Tháng ${Number(base.slice(5, 7))} năm ${base.slice(0, 4)}`;
  }
  const data = await api.get('/portal/calendar', { from, to });
  let hidden = new Set();
  try { hidden = new Set(JSON.parse(localStorage.getItem(hiddenKey) || '[]')); } catch (_) { /* bỏ qua */ }
  const srcLabel = Object.fromEntries(data.sources.map((s) => [s.key, s.label]));
  const hol = new Map(data.holidays.map((h) => [h.date, h]));
  const td = todayStr();
  const prev = view === 'week' ? addD(from, -7) : ymdOf(new Date(parseYmd(base).getFullYear(), parseYmd(base).getMonth() - 1, 1));
  const next = view === 'week' ? addD(from, 7) : ymdOf(new Date(parseYmd(base).getFullYear(), parseYmd(base).getMonth() + 1, 1));
  const evHtml = (it) => html`<a class="mycal-ev src-${it.source}" href="#${it.link || '/me/calendar'}" title="${it.title}${it.location ? `, ${it.location}` : ''}${it.all_day ? '' : `, ${hhmm(it.start)}–${hhmm(it.end)}`}">${it.all_day ? '' : html`<b>${hhmm(it.start)}</b> `}${it.title}</a>`;
  const draw = () => {
    const items = data.items.filter((it) => !hidden.has(it.source));
    const byDay = new Map();
    for (const it of items) for (const d of daysOf(it, from, to)) { if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(it); }
    const dayCell = (d, limit) => {
      const list = byDay.get(d) || [];
      const h = hol.get(d);
      const dow = parseYmd(d).getDay();
      const off = (h && h.kind !== 'makeup' && (!h.part || h.part === 'full')) || ((dow === 0 || dow === 6) && !(h && h.kind === 'makeup'));
      const other = view === 'month' && d.slice(0, 7) !== base.slice(0, 7);
      return html`<div class="mycal-day ${other ? 'other' : ''} ${off ? 'off' : ''} ${d === td ? 'today' : ''}">
        <div class="dn">${view === 'week' ? html`${WD[(dow + 6) % 7]}, ` : ''}${Number(d.slice(8, 10))}${view === 'week' ? `/${d.slice(5, 7)}` : ''}${h ? html`<span class="hol ${h.kind === 'makeup' ? 'makeup' : ''}" title="${h.name}">${h.name}</span>` : ''}</div>
        ${(limit ? list.slice(0, limit) : list).map(evHtml)}
        ${limit && list.length > limit ? html`<button class="mycal-more" data-more="${d}">Thêm ${list.length - limit} mục</button>` : ''}</div>`;
    };
    const days = []; for (let d = from; d <= to; d = addD(d, 1)) days.push(d);
    $('[data-grid]', el).innerHTML = String(view === 'week'
      ? html`<div class="mycal-week">${days.map((d) => dayCell(d, 0))}</div>`
      : html`<div class="mycal-month">${WD.map((w) => html`<div class="wd">${w}</div>`)}${days.map((d) => dayCell(d, 4))}</div>`);
    $('[data-count]', el).textContent = `${items.length} mục`;
  };
  el.innerHTML = String(html`${pageHead({
    title: 'Lịch của tôi', sub: 'Hạn công việc, cuộc họp, nghỉ phép và công tác, đặt xe và thiết bị, sự kiện bảng tin, hạn ký điện tử của riêng bạn',
    actions: html`<a class="btn" href="#/me">${icon('user', 'sm')} Cổng nhân viên</a>
      <button class="btn" data-act="ics">${icon('download', 'sm')} Tải tệp .ics</button><button class="btn" data-act="sub">${icon('link', 'sm')} Đăng ký lịch</button>`,
  })}
  <div class="mycal-toolbar">
    <button class="btn sm" data-go="${prev}" title="${view === 'week' ? 'Tuần trước' : 'Tháng trước'}" aria-label="${view === 'week' ? 'Tuần trước' : 'Tháng trước'}">${icon('chevron-left', 'sm')}</button>
    <button class="btn sm" data-go="${td}">Hôm nay</button>
    <button class="btn sm" data-go="${next}" title="${view === 'week' ? 'Tuần sau' : 'Tháng sau'}" aria-label="${view === 'week' ? 'Tuần sau' : 'Tháng sau'}">${icon('chevron-right', 'sm')}</button>
    <h2>${title}</h2><span class="small muted" data-count></span>
    <div class="ml-auto row"><a class="btn sm ${view === 'month' ? 'primary' : ''}" href="#/me/calendar?view=month&date=${base}">Tháng</a><a class="btn sm ${view === 'week' ? 'primary' : ''}" href="#/me/calendar?view=week&date=${base}">Tuần</a></div>
  </div>
  <div class="mycal-legend">${data.sources.filter((s) => s.available).map((s) => html`<label><input type="checkbox" data-src="${s.key}" ${hidden.has(s.key) ? '' : raw('checked')}><span class="mycal-dot src-${s.key}"></span>${s.label} (${s.count})${s.error ? html` <span class="text-danger small">${s.error}</span>` : ''}</label>`)}</div>
  <div data-grid></div>
  <p class="small muted mt">Chỉ hiển thị mục của chính bạn theo quyền xem hiện có. Nền xám: ngày nghỉ (thứ Bảy, Chủ nhật, ngày lễ); chữ xanh lá: ngày làm bù. Bấm vào mục để mở chi tiết.</p>`);
  draw();
  on(el, 'click', '[data-go]', (e, t) => ctx.setQuery({ date: t.dataset.go, view }, { replace: true }));
  on(el, 'change', '[data-src]', (e, t) => {
    if (t.checked) hidden.delete(t.dataset.src); else hidden.add(t.dataset.src);
    localStorage.setItem(hiddenKey, JSON.stringify([...hidden]));
    draw();
  });
  on(el, 'click', '[data-more]', (e, t) => {
    const d = t.dataset.more;
    const list = data.items.filter((it) => !hidden.has(it.source) && daysOf(it, from, to).includes(d));
    modal({ title: `Lịch ngày ${fmtDate(d)}`, body: html`<div class="list">${list.map((it) => html`<a class="list-item" href="#${it.link || '/me/calendar'}"><span class="mycal-dot src-${it.source}"></span>
      <div class="grow"><div class="title">${it.title}</div><div class="small muted">${srcLabel[it.source] || ''}${it.all_day ? '' : `, ${hhmm(it.start)}–${hhmm(it.end)}`}${it.location ? `, ${it.location}` : ''}</div></div>${it.badge ? badge(it.badge, 'orange') : ''}</a>`)}</div>`,
    footer: html`<button class="btn" data-close>Đóng</button>` });
  });
  on(el, 'click', '[data-act=ics]', async () => {
    try {
      const res = await api(`/portal/calendar.ics${`?from=${from}&to=${to}`}`, { raw: true });
      if (!res.ok) throw new Error(`Lỗi ${res.status}`);
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = href; a.download = `lich-cua-toi-${from}-${to}.ics`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=sub]', () => subscribeDialog());
}

/** Đăng ký lịch (.ics) cho ứng dụng lịch trên điện thoại, Outlook: tạo, tạo lại, thu hồi đường dẫn có mã bí mật. */
async function subscribeDialog() {
  const m = modal({ title: 'Đăng ký lịch trên điện thoại, Outlook', size: 'lg', body: html`<div data-sub></div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
  const host = $('[data-sub]', m.el);
  const draw = async (created = null) => {
    let st;
    try { st = created || await api.get('/portal/ical-token'); } catch (e) { host.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); return; }
    host.innerHTML = String(html`<p class="small">Đường dẫn đăng ký giúp ứng dụng lịch (Lịch Google, Outlook, Lịch trên iPhone) tự cập nhật lịch công tác của bạn: 60 ngày trước đến 12 tháng sau. Đường dẫn có mã bí mật: ai có đường dẫn đều xem được lịch của bạn, không chia sẻ cho người khác. Có thể thu hồi bất cứ lúc nào.</p>
      ${created && created.url ? html`<div class="bold small mb">Đường dẫn đăng ký (chỉ hiển thị một lần):</div><div class="secret-box">${created.url}</div>
        <div class="row mt"><button class="btn sm" data-copy>${icon('copy', 'sm')} Sao chép</button></div>
        <p class="small muted mt">Trong ứng dụng lịch, chọn "Thêm lịch từ URL" (hoặc "Đăng ký lịch") rồi dán đường dẫn.</p>` : ''}
      <div class="detail-grid mt"><div class="k">Trạng thái</div><div>${st.active ? badge('Đang có hiệu lực', 'green') : badge('Chưa tạo', 'gray')}</div>
        ${st.active ? html`<div class="k">Tạo lúc</div><div>${fmtDate(st.created_at)} ${fmtTime(st.created_at)}</div><div class="k">Ứng dụng lịch đọc gần nhất</div><div>${st.last_used_at ? `${fmtTime(st.last_used_at)} ${fmtDate(st.last_used_at)}, ${st.use_count} lượt` : 'Chưa có'}</div>` : ''}</div>
      <div class="row wrap mt"><button class="btn primary" data-new>${icon('link', 'sm')} ${st.active ? 'Tạo đường dẫn mới (thu hồi đường dẫn cũ)' : 'Tạo đường dẫn đăng ký'}</button>
        ${st.active ? html`<button class="btn danger" data-revoke>Thu hồi đường dẫn</button>` : ''}</div>`);
    if (created && created.url) on(host, 'click', '[data-copy]', () => copyText(created.url));
  };
  on(host, 'click', '[data-new]', async (e, t) => {
    t.disabled = true;
    try { const r = await api.post('/portal/ical-token'); await draw(r); toast('Đã tạo đường dẫn đăng ký lịch', 'success'); } catch (err) { toastError(err); t.disabled = false; }
  });
  on(host, 'click', '[data-revoke]', async () => {
    if (!(await confirmDialog('Thu hồi đường dẫn đăng ký lịch? Ứng dụng lịch đang dùng đường dẫn này sẽ không cập nhật được nữa.', { danger: true, okText: 'Thu hồi' }))) return;
    try { await api.del('/portal/ical-token'); toast('Đã thu hồi', 'success'); await draw(); } catch (err) { toastError(err); }
  });
  await draw();
}

export default { routes: [{ path: '/me', render: mePage }, { path: '/me/calendar', render: calendarPage }] };

