// Giao diện module CỔNG NHÂN VIÊN (/me): thông tin cá nhân, quản lý trực tiếp, thâm niên và các khối thông tin
// của chính người dùng do từng module cung cấp (móc nối portal) hoặc đọc dự phòng phía máy chủ.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { html, on, icon, avatar, badge, fmtDate, fmtTime, pageHead, empty } from '../core/ui.js';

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
      <button class="btn" data-act="reload">${icon('refresh', 'sm')} Làm mới</button>`,
  })}
    ${profileCard(p)}
    ${blocks.length ? html`<div class="grid c3" style="align-items:start">${blocks.map(blockCard)}</div>` : html`<div class="card">${empty('Chưa có khối thông tin nào', 'grid')}</div>`}`);
  on(el, 'click', '[data-act=reload]', () => ctx.navigate('/me'));
}

export default { routes: [{ path: '/me', render: mePage }] };
