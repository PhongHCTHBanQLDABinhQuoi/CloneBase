// Trang lõi: Tổng quan, Danh bạ & Sơ đồ tổ chức, Thông tin cá nhân, Thông báo.
import { api } from './api.js';
import { store } from './store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, badge, fmtDateTime, relTime, pageHead, tabs, loading, empty, modal, formModal,
  toast, toastError, unaccent, WEEKDAYS, fmtDate, pager,
} from './ui.js';
import {
  setupTwoFactor, disableTwoFactor, regenerateBackupCodes, mountMySessions, mountMyLoginHistory, changePasswordDialog,
} from './security.js';
import { mountGroups } from './groups-ui.js';

const hiddenMark = () => html`<span class="muted small">Không công khai</span>`;
const guestBadge = (u) => (u && u.is_guest ? html` <span class="badge guest" title="${u.guest_org ? `Khách: ${u.guest_org}` : 'Tài khoản khách'}">Khách</span>` : '');

// ------------------------------------------------------------------ Tổng quan
async function home(el, ctx) {
  ctx.setTitle('Tổng quan');
  const d = new Date();
  const hour = d.getHours();
  const greet = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  const quick = [
    store.hasModule('tasks') && { href: '#/tasks?new=1', icon: 'check-square', label: 'Giao việc' },
    store.hasModule('requests') && { href: '#/requests?new=1', icon: 'send', label: 'Tạo đề xuất' },
    store.hasModule('timeoff') && { href: '#/timeoff?new=1', icon: 'umbrella', label: 'Đăng ký nghỉ / công tác' },
    store.hasModule('meetings') && { href: '#/meetings?new=1', icon: 'calendar', label: 'Đặt lịch họp' },
    store.hasModule('docs') && store.can('docs.incoming.manage') && { href: '#/docs/incoming?new=1', icon: 'inbox', label: 'Vào sổ văn bản đến' },
  ].filter(Boolean);
  el.innerHTML = String(html`${pageHead({ title: `${greet}, ${store.me.full_name}`, sub: `${WEEKDAYS[d.getDay()]}, ngày ${fmtDate(d)}` })}
    <div data-facts></div>
    ${quick.length ? html`<div class="row wrap mb">${quick.map((q) => html`<a class="btn" href="${q.href}">${icon(q.icon, 'sm')} ${q.label}</a>`)}</div>` : ''}
    <div data-blocks>${loading()}</div>`);
  const blocks = await api.get('/home/summary');
  const cards = blocks.flatMap((b) => (b.cards || []).map((c) => ({ ...c, icon: c.icon || b.icon })));
  const lists = blocks.flatMap((b) => (b.lists || []).map((l) => ({ ...l, icon: l.icon || b.icon })));
  // Số liệu tham khảo (kind: 'info') nằm dưới lời chào; còn lại là sổ việc: mục có số trước, mục trống gom thành một dòng
  const num = (v) => Number(String(v ?? 0).replace(',', '.')) || 0;
  const lc = (t) => t.charAt(0).toLowerCase() + t.slice(1);
  const rank = { red: 0, orange: 1, violet: 2, blue: 3, cyan: 4, green: 5 };
  const facts = cards.filter((c) => c.kind === 'info');
  const work = cards.filter((c) => c.kind !== 'info');
  const pending = work.filter((c) => num(c.value) > 0).sort((x, y) => (rank[x.tone] ?? 9) - (rank[y.tone] ?? 9));
  const idle = work.filter((c) => num(c.value) <= 0);
  $('[data-facts]', el).innerHTML = facts.length ? String(html`<div class="home-facts">${facts.map((f) => html`<a href="#${f.link || '/'}"><b>${f.value}</b>${lc(f.label)}</a>`)}</div>`) : '';
  const listCard = (l) => html`<section class="card"><div class="card-head">${icon(l.icon || 'list', 'sm')}<h3>${l.title}</h3>${l.link ? html`<div class="actions"><a class="small" href="#${l.link}">Xem tất cả</a></div>` : ''}</div>
      <div class="card-body tight">${l.items && l.items.length ? html`<div class="list">${l.items.map((it) => html`<a class="list-item" href="#${it.link || '/'}">
        <div class="grow"><div class="title">${it.title}</div>${it.subtitle ? html`<div class="small muted ellipsis">${it.subtitle}</div>` : ''}</div>
        ${it.badge ? badge(it.badge, it.badgeColor || 'gray') : ''}</a>`)}</div>` : empty(l.emptyText || 'Không có mục nào')}</div></section>`;
  const ledger = work.length ? html`<section class="card ledger"><div class="card-head"><h3>Cần bạn xử lý</h3></div>
      ${pending.length ? pending.map((c) => html`<a class="tone-${c.tone || 'blue'}" href="#${c.link || '/'}"><span class="t">${c.label}</span><span class="n">${c.value}</span></a>`)
        : html`<div class="clear">Không có việc nào đang chờ bạn.</div>`}
      ${idle.length ? html`<details class="idle"><summary>${idle.length} mục khác hiện không có việc</summary>
        <div class="idle-list">${idle.map((c) => html`<a href="#${c.link || '/'}">${c.label}</a>`)}</div></details>` : ''}
    </section>` : '';
  $('[data-blocks]', el).innerHTML = String(html`<div class="home-grid">
      <div>${ledger}${lists.filter((_, i) => i % 2 === 1).map(listCard)}</div>
      <div>${lists.filter((_, i) => i % 2 === 0).map(listCard)}</div>
    </div>
    ${!cards.length && !lists.length ? html`<div class="card">${empty('Chưa có dữ liệu tổng hợp')}</div>` : ''}`);
}

// ------------------------------------------------------------------ Danh bạ & sơ đồ tổ chức
function userProfileModal(id) {
  const u = store.user(id);
  if (!u) return;
  const dept = store.dept(u.department_id);
  modal({
    title: 'Thông tin nhân sự', size: 'sm',
    body: html`<div class="row mb">${avatar(u, 'xl')}<div><h2 style="margin:0">${u.full_name}${guestBadge(u)}</h2><div class="muted">${u.is_guest ? (u.guest_org || 'Tài khoản khách') : (u.title || u.position_name || '')}</div><div class="muted small">${dept ? dept.name : ''}</div></div></div>
      <div class="detail-grid"><div class="k">Tên đăng nhập</div><div>@${u.username}</div>
      <div class="k">Chức danh</div><div>${u.position_name || '—'}</div>
      <div class="k">Quản lý trực tiếp</div><div>${u.manager_id && store.user(u.manager_id) ? store.user(u.manager_id).full_name : '—'}</div>
      <div class="k">Điện thoại</div><div>${u.phone ? html`<a href="tel:${u.phone}">${u.phone}</a>` : (u.phone_hidden ? hiddenMark() : '—')}</div>
      <div class="k">Email</div><div>${u.email ? html`<a href="mailto:${u.email}">${u.email}</a>` : (u.email_hidden ? hiddenMark() : '—')}</div>
      <div class="k">Ngày sinh</div><div>${u.birth_date ? fmtDate(u.birth_date) : (u.birth_hidden ? hiddenMark() : '—')}</div></div>`,
    footer: html`<button class="btn" data-close>Đóng</button>`,
  });
}

async function directory(el, ctx) {
  ctx.setTitle('Danh bạ & Tổ chức');
  const guest = store.isGuest();
  const tabList = [
    { key: 'list', label: guest ? 'Người liên hệ' : 'Danh bạ nội bộ', href: '#/directory', icon: 'users' },
    !guest && { key: 'org', label: 'Sơ đồ tổ chức', href: '#/directory?tab=org', icon: 'layers' },
    { key: 'groups', label: 'Nhóm công tác', href: '#/directory?tab=groups', icon: 'grid' },
  ].filter(Boolean);
  const tab = tabList.some((t) => t.key === ctx.query.tab) ? ctx.query.tab : 'list';
  el.innerHTML = String(html`${pageHead({ title: guest ? 'Người liên hệ' : 'Danh bạ & Cơ cấu tổ chức', sub: store.meta.orgName })}
    ${tabs(tabList, tab)}
    <div data-body></div>`);
  const body = $('[data-body]', el);
  const users = store.users.filter((u) => u.status === 'active' && u.username !== 'admin');
  if (tab === 'groups') {
    await mountGroups(body, { manage: false, openId: ctx.query.group });
  } else if (tab === 'org') {
    const board = store.depts.filter((d) => d.kind === 'board');
    const others = store.depts.filter((d) => d.kind !== 'board' && !d.parent_id);
    const children = (pid) => store.depts.filter((d) => d.parent_id === pid);
    const member = (u) => html`<div class="m">${avatar(u, 'sm')}<a href="#/directory?user=${u.id}">${u.full_name}</a><span class="muted small">${u.position_name || ''}</span></div>`;
    const node = (d) => {
      const mem = users.filter((u) => u.department_id === d.id);
      const head = store.user(d.head_user_id); const leader = store.user(d.leader_user_id);
      return html`<div class="org-node ${d.kind === 'board' ? 'board' : ''}"><h4>${d.name}</h4>
        ${leader && d.kind !== 'board' ? html`<div class="small muted mb">Lãnh đạo phụ trách: <b>${leader.full_name}</b></div>` : ''}
        ${head && d.kind !== 'board' ? html`<div class="small mb">Phụ trách phòng: <b>${head.full_name}</b></div>` : ''}
        <div class="small muted mb">${mem.length} nhân sự</div>
        ${d.kind === 'board' ? html`<div class="row wrap" style="gap:4px 18px">${mem.map(member)}</div>` : mem.slice(0, 20).map(member)}
        ${children(d.id).length ? html`<div class="mt">${children(d.id).map((c) => html`<div class="small">↳ ${c.name}</div>`)}</div>` : ''}</div>`;
    };
    const teams = store.depts.filter((d) => d.parent_id && d.kind !== 'board');
    body.innerHTML = String(html`<div class="card card-body"><div class="org-tree">
      <div class="org-level">${board.map(node)}</div>
      <div class="org-level">${others.map(node)}</div>
      ${teams.length ? html`<div class="muted small">Tổ, nhóm trực thuộc</div><div class="org-level">${teams.map((d) => html`<div class="org-node" style="border-top-color:#0891b2"><div class="small muted">${(store.dept(d.parent_id) || {}).name || ''}</div>${raw(String(node(d)).replace(/^<div class="org-node[^"]*">/, '').replace(/<\/div>$/, ''))}</div>`)}</div>` : ''}</div></div>`);
  } else {
    const q = ctx.query.q || ''; const dep = ctx.query.dept || '';
    const list = users.filter((u) => (!dep || String(u.department_id) === dep)
      && (!q || unaccent(`${u.full_name} ${u.username} ${u.phone || ''} ${u.email || ''} ${u.title || ''}`).includes(unaccent(q))));
    body.innerHTML = String(html`<div class="filters"><input type="search" placeholder="Tìm tên, số điện thoại, email…" value="${q}" data-q>
      <select data-dept><option value="">Tất cả phòng ban</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === dep ? raw('selected') : ''}>${d.name}</option>`)}</select>
      <span class="muted small">${list.length} người</span></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Chức vụ / Vị trí</th><th>Phòng ban</th><th>Điện thoại</th><th>Email</th><th>Ngày sinh</th></tr></thead>
      <tbody>${list.map((u) => html`<tr class="clickable" data-uid="${u.id}"><td>${userCell(u, '@' + u.username)}${guestBadge(u)}</td><td>${u.is_guest ? (u.guest_org || '') : (u.title || u.position_name || '')}</td>
        <td>${u.department_name || ''}</td><td class="nowrap">${u.phone || (u.phone_hidden ? hiddenMark() : '')}</td><td>${u.email || (u.email_hidden ? hiddenMark() : '')}</td>
        <td class="nowrap">${u.birth_date ? fmtDate(u.birth_date) : (u.birth_hidden ? hiddenMark() : '')}</td></tr>`)}</tbody></table></div>`);
    const go = () => ctx.setQuery({ q: $('[data-q]', body).value, dept: $('[data-dept]', body).value }, { replace: true });
    $('[data-q]', body).addEventListener('change', go);
    $('[data-dept]', body).addEventListener('change', go);
    on(body, 'click', '[data-uid]', (e, t) => userProfileModal(Number(t.dataset.uid)));
  }
  if (ctx.query.user) userProfileModal(Number(ctx.query.user));
}

// ------------------------------------------------------------------ Thông tin cá nhân
/** Thu ảnh về hình vuông tối đa 384 điểm ảnh trước khi tải lên (giảm dung lượng); lỗi thì gửi tệp gốc để máy chủ kiểm tra. */
async function squareImage(file, max = 384) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) return file;
    const out = Math.min(max, side);
    const c = document.createElement('canvas'); c.width = out; c.height = out;
    c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/webp', 0.88));
    if (!blob || !/^image\/(webp|png|jpeg)$/.test(blob.type)) return file;
    return new File([blob], `anh-dai-dien.${blob.type.split('/')[1].replace('jpeg', 'jpg')}`, { type: blob.type });
  } catch (_) { return file; } finally { URL.revokeObjectURL(url); }
}
/** Cập nhật ảnh đại diện trên thanh trên cùng sau khi đổi. */
function refreshTopbarAvatar() {
  const old = document.querySelector('.topbar [data-me] .avatar');
  if (old) old.outerHTML = String(avatar(store.me));
}

async function profile(el, ctx) {
  ctx.setTitle('Thông tin cá nhân');
  const mailOn = !!store.meta.mailEnabled;
  const keys = ['info', 'security'].concat(mailOn ? ['email'] : []);
  const tab = keys.includes(ctx.query.tab) ? ctx.query.tab : 'info';
  el.innerHTML = String(html`${pageHead({ title: 'Thông tin cá nhân' })}
    ${tabs([
    { key: 'info', label: 'Thông tin', href: '#/profile', icon: 'user' },
    { key: 'security', label: 'Bảo mật và đăng nhập', href: '#/profile?tab=security', icon: 'shield' },
    mailOn && { key: 'email', label: 'Thông báo qua email', href: '#/profile?tab=email', icon: 'mail' },
  ].filter(Boolean), tab)}<div data-body></div>`);
  const body = $('[data-body]', el);
  if (tab === 'security') return profileSecurity(body, ctx);
  if (tab === 'email') return profileEmail(body, ctx);
  return profileInfo(body, ctx);
}

async function profileInfo(body, ctx) {
  const me = store.me;
  const priv = await api.get('/me/privacy').catch(() => ({ fields: {}, locks: {} }));
  const locks = priv.locks || {};
  const pubBadge = (isPublic) => (isPublic ? badge('Công khai', 'green') : badge('Riêng tư', 'gray'));
  body.innerHTML = String(html`<div class="grid c2"><div class="card card-body">
      <div class="row mb profile-id">${avatar(me, 'xl')}<div><h2 style="margin:0">${me.full_name}</h2><div class="muted">${me.title || me.position_name || ''}</div><div class="muted small">${me.department_name || ''}</div>
        <div class="row wrap mt"><label class="btn sm">${icon('image', 'sm')} ${me.avatar_url ? 'Đổi ảnh đại diện' : 'Tải ảnh đại diện'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden data-avatar-file></label>
          ${me.avatar_url ? html`<button class="btn sm ghost" data-avatar-del>Xóa ảnh</button>` : ''}</div>
        <div class="small muted mt">Ảnh JPG, PNG hoặc WebP, tối đa 2 MB. Ảnh được cắt vuông theo phần giữa.</div></div></div>
      <div class="detail-grid"><div class="k">Tên đăng nhập</div><div>@${me.username}</div>
        <div class="k">Vai trò</div><div>${me.roleNames.map((r) => badge(r, 'blue'))}</div>
        ${me.is_guest ? html`<div class="k">Loại tài khoản</div><div><span class="badge guest">Khách</span>${me.guest_org ? ` ${me.guest_org}` : ''}${me.expires_at ? html`<div class="small muted">Dùng đến hết ngày ${fmtDate(me.expires_at)}</div>` : ''}</div>` : ''}
        <div class="k">Điện thoại</div><div>${me.phone || '—'} ${pubBadge(!me.hide_phone)}${locks.phone ? html` <span class="small muted">(quản trị đã khóa tự sửa)</span>` : ''}</div>
        <div class="k">Email</div><div>${me.email || '—'} ${pubBadge(!me.hide_email)}</div>
        <div class="k">Ngày sinh</div><div>${me.birth_date ? fmtDate(me.birth_date) : '—'} ${pubBadge(!me.hide_birth_date)}${locks.birth_date ? html` <span class="small muted">(quản trị đã khóa tự sửa)</span>` : ''}</div>
        <div class="k">Đăng nhập trước</div><div>${fmtDateTime(me.last_login_at) || '—'}</div></div>
      <div class="row mt wrap"><button class="btn" data-edit>${icon('edit', 'sm')} Cập nhật thông tin</button><button class="btn" data-privacy>${icon('lock', 'sm')} Quyền xem thông tin</button></div></div>
    <div class="card card-body"><h3>Quyền của tôi</h3><div class="small muted mb">Danh sách quyền được cấp qua vai trò. Liên hệ quản trị nếu cần điều chỉnh.</div>
      <div class="row wrap">${me.perms.includes('*') ? badge('Toàn quyền quản trị', 'red') : me.perms.map((p) => badge(p, 'gray'))}</div></div></div>`);
  const after = async (user, msg) => {
    Object.assign(store.me, user);
    await store.loadDirectory();
    refreshTopbarAvatar();
    toast(msg, 'success');
    ctx.navigate('/profile');
  };
  $('[data-edit]', body).addEventListener('click', async () => {
    const r = await formModal({
      title: 'Cập nhật thông tin cá nhân', size: 'sm',
      fields: [
        { name: 'phone', label: 'Điện thoại', full: true, disabled: !!locks.phone, help: locks.phone ? 'Quản trị đã khóa việc tự sửa. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật.' : '' },
        { name: 'email', label: 'Email', type: 'email', full: true },
        { name: 'birth_date', label: 'Ngày sinh', type: 'date', full: true, disabled: !!locks.birth_date, help: locks.birth_date ? 'Quản trị đã khóa việc tự sửa. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật.' : '' },
        { name: 'avatar_color', label: 'Màu ảnh đại diện (khi chưa có ảnh)', type: 'color', full: true },
      ],
      values: { phone: me.phone, email: me.email, birth_date: me.birth_date, avatar_color: me.avatar_color || '#2563eb' },
      onSubmit: (v) => {
        if (locks.phone) delete v.phone;
        if (locks.birth_date) delete v.birth_date;
        return api.put('/me/profile', v);
      },
    });
    if (r) await after(r.user, 'Đã cập nhật');
  });
  $('[data-privacy]', body).addEventListener('click', async () => {
    const opts = [{ value: 'public', label: 'Công khai với đồng nghiệp' }, { value: 'private', label: 'Riêng tư' }];
    const r = await formModal({
      title: 'Quyền xem thông tin cá nhân', size: 'sm',
      intro: html`<p class="small muted">Chọn thông tin nào đồng nghiệp được xem trong danh bạ. Thông tin riêng tư chỉ bạn và bộ phận quản trị nhân sự xem được.</p>`,
      fields: [
        { name: 'phone', label: 'Số điện thoại', type: 'radio', options: opts, full: true },
        { name: 'email', label: 'Email', type: 'radio', options: opts, full: true },
        { name: 'birth_date', label: 'Ngày sinh', type: 'radio', options: opts, full: true },
      ],
      values: { phone: me.hide_phone ? 'private' : 'public', email: me.hide_email ? 'private' : 'public', birth_date: me.hide_birth_date ? 'private' : 'public' },
      onSubmit: (v) => api.put('/me/profile', { hide_phone: v.phone === 'private', hide_email: v.email === 'private', hide_birth_date: v.birth_date === 'private' }),
    });
    if (r) await after(r.user, 'Đã lưu quyền xem thông tin');
  });
  const fileInput = $('[data-avatar-file]', body);
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast('Chỉ nhận ảnh JPG, PNG hoặc WebP', 'error'); return; }
    if (f.size > 8 * 1024 * 1024) { toast('Ảnh quá lớn, chọn ảnh dưới 8 MB', 'error'); return; }
    try {
      const fd = new FormData();
      fd.append('file', await squareImage(f));
      const r = await api('/me/avatar', { method: 'POST', form: fd });
      await after(r.user, 'Đã cập nhật ảnh đại diện');
    } catch (e) { toastError(e); }
  });
  const del = $('[data-avatar-del]', body);
  if (del) del.addEventListener('click', async () => {
    try { const r = await api.del('/me/avatar'); await after(r.user, 'Đã xóa ảnh đại diện'); } catch (e) { toastError(e); }
  });
}

async function profileSecurity(body, ctx) {
  const { twofa: tf } = await api.get('/me/security');
  body.innerHTML = String(html`<div class="grid c2">
    <section class="card"><div class="card-head">${icon('shield', 'sm')}<h3>Xác thực hai lớp</h3><div class="actions">${tf.enabled ? badge('Đang bật', 'green') : badge('Chưa bật', 'gray')}</div></div>
      <div class="card-body"><p>Ngoài mật khẩu, mỗi lần đăng nhập cần thêm mã 6 số từ ứng dụng xác thực trên điện thoại. Người khác biết mật khẩu của bạn cũng không đăng nhập được.</p>
      ${tf.enabled ? html`<div class="detail-grid mb"><div class="k">Bật từ</div><div>${fmtDateTime(tf.enabled_at) || '—'}</div>
          <div class="k">Mã dự phòng còn lại</div><div>${tf.backup_remaining} mã${tf.backup_remaining <= 3 ? html` ${badge('Sắp hết, nên tạo mã mới', 'orange')}` : ''}</div></div>
        <div class="row wrap"><button class="btn" data-regen>${icon('refresh', 'sm')} Tạo bộ mã dự phòng mới</button>
          ${tf.required ? html`<span class="small muted">Vai trò của bạn bắt buộc dùng xác thực hai lớp.</span>` : html`<button class="btn ghost" data-disable>Tắt xác thực hai lớp</button>`}</div>`
    : html`${tf.required ? html`<p class="notice">Vai trò của bạn bắt buộc dùng xác thực hai lớp.</p>` : ''}<button class="btn primary" data-enable>${icon('smartphone', 'sm')} Bật xác thực hai lớp</button>`}
      </div></section>
    <section class="card"><div class="card-head">${icon('key', 'sm')}<h3>Mật khẩu</h3></div><div class="card-body">
      <p>Mật khẩu tối thiểu 8 ký tự, gồm cả chữ và số. Không dùng chung mật khẩu với hệ thống khác.</p>
      <button class="btn" data-change-pw>${icon('key', 'sm')} Đổi mật khẩu</button></div></section></div>
    <section class="card mt"><div class="card-head">${icon('monitor', 'sm')}<h3>Thiết bị đang đăng nhập</h3></div><div class="card-body" data-sessions></div></section>
    <section class="card mt"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử đăng nhập</h3></div><div class="card-body" data-history></div></section>`);
  const reload = () => ctx.navigate('/profile?tab=security');
  on(body, 'click', '[data-enable]', async () => { if (await setupTwoFactor()) reload(); });
  on(body, 'click', '[data-disable]', async () => { if (await disableTwoFactor()) reload(); });
  on(body, 'click', '[data-regen]', async () => { if (await regenerateBackupCodes()) reload(); });
  on(body, 'click', '[data-change-pw]', async () => { if (await changePasswordDialog()) reload(); });
  await Promise.all([mountMySessions($('[data-sessions]', body)), mountMyLoginHistory($('[data-history]', body))]);
}

async function profileEmail(body, ctx) {
  const p = await api.get('/me/notify-prefs');
  if (!p.enabled) { body.innerHTML = String(html`<div class="card">${empty('Hệ thống chưa cấu hình gửi email', 'mail')}</div>`); return; }
  const off = p.email ? '' : raw('disabled');
  body.innerHTML = String(html`<section class="card"><div class="card-head">${icon('mail', 'sm')}<h3>Nhận thông báo qua email</h3></div><div class="card-body">
    ${p.email ? html`<p>Thư gửi tới <b>${p.email}</b>. Thông báo trong hệ thống vẫn hiện như bình thường; email là kênh bổ sung khi bạn không mở hệ thống.</p>`
    : html`<p class="notice">Bạn chưa khai báo email. Cập nhật email ở thẻ <a href="#/profile">Thông tin</a> trước khi chọn.</p>`}
    <div class="row mb"><button class="btn xs ghost" data-all ${off}>Chọn tất cả</button><button class="btn xs ghost" data-none ${off}>Bỏ chọn tất cả</button></div>
    <div class="notify-prefs">${p.categories.map((c) => html`<label class="check"><input type="checkbox" value="${c.key}" ${p.selected.includes(c.key) ? raw('checked') : ''} ${off}> ${c.label}</label>`)}</div>
    <div class="row mt"><button class="btn primary" data-save ${off}>${icon('check', 'sm')} Lưu lựa chọn</button></div></div></section>`);
  const boxes = () => $$('.notify-prefs input[type=checkbox]', body);
  on(body, 'click', '[data-all]', () => boxes().forEach((b) => { b.checked = true; }));
  on(body, 'click', '[data-none]', () => boxes().forEach((b) => { b.checked = false; }));
  on(body, 'click', '[data-save]', async (e, t) => {
    t.disabled = true;
    try {
      const r = await api.put('/me/notify-prefs', { categories: boxes().filter((b) => b.checked).map((b) => b.value) });
      toast(r.selected.length ? `Sẽ gửi email cho ${r.selected.length} nhóm thông báo` : 'Đã tắt nhận thông báo qua email', 'success');
    } catch (err) { toastError(err); } finally { t.disabled = false; }
  });
}

// ------------------------------------------------------------------ Thông báo
async function notifications(el, ctx) {
  ctx.setTitle('Thông báo');
  const q = ctx.query;
  const page = Number(q.page) || 1;
  const tab = ['unread', 'action', 'mention'].includes(q.tab) ? q.tab : (q.unread === '1' ? 'unread' : 'all');
  const mod = q.module || '';
  const [data, mods] = await Promise.all([
    api.get('/notifications', { page, size: 30, tab: tab === 'all' ? '' : tab, module: mod }),
    api.get('/notifications/modules').catch(() => []),
  ]);
  const { items, unread: nUnread, counts = {}, total = 0 } = data;
  // Thẻ "Cần xử lý": kèm sổ việc đang chờ (số liệu thật từ các phân hệ)
  let pending = [];
  if (tab === 'action' && page === 1 && !mod) {
    try {
      const blocks = await api.get('/home/summary');
      pending = blocks.flatMap((b) => (b.cards || []).filter((c) => c.kind !== 'info' && Number(String(c.value ?? 0).replace(',', '.')) > 0)
        .map((c) => ({ ...c, module_name: b.name })));
    } catch (_) { /* bỏ qua */ }
  }
  const link = (patch) => { const p = { tab: tab === 'all' ? '' : tab, module: mod, ...patch }; const s = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString(); return `#/notifications${s ? `?${s}` : ''}`; };
  const pages = Math.max(1, Math.ceil(total / 30));
  const filterLabel = tab === 'action' ? 'cần xử lý' : tab === 'mention' ? 'nhắc tới bạn' : tab === 'unread' ? 'chưa đọc' : '';
  el.innerHTML = String(html`${pageHead({
    title: 'Thông báo', sub: `${nUnread} chưa đọc${counts.action ? `, ${counts.action} cần xử lý` : ''}${counts.mention ? `, ${counts.mention} nhắc tới bạn` : ''}`,
    actions: html`<button class="btn" data-readall>${icon('check', 'sm')} ${tab !== 'all' || mod ? 'Đánh dấu đã đọc các thông báo đang lọc' : 'Đánh dấu đã đọc hết'}</button>`,
  })}
    ${tabs([
    { key: 'all', label: 'Tất cả', href: link({ tab: '', page: '' }) },
    { key: 'unread', label: 'Chưa đọc', href: link({ tab: 'unread', page: '' }), count: nUnread },
    { key: 'action', label: 'Cần xử lý', href: link({ tab: 'action', page: '' }), count: counts.action || null },
    { key: 'mention', label: 'Nhắc tới tôi', href: link({ tab: 'mention', page: '' }), count: counts.mention || null },
  ], tab)}
    <div class="filters"><label class="row small" style="gap:6px">Phân hệ <select data-module><option value="">Tất cả phân hệ</option>
      ${mods.map((m) => html`<option value="${m.key}" ${m.key === mod ? raw('selected') : ''}>${m.label}${m.unread ? ` (${m.unread} chưa đọc)` : ''}</option>`)}</select></label>
      <span class="small muted">${total} thông báo${filterLabel ? ` ${filterLabel}` : ''}</span></div>
    ${pending.length ? html`<section class="card ledger mb"><div class="card-head"><h3>Việc đang chờ bạn</h3><span class="small muted">Số liệu hiện tại từ các phân hệ</span></div>
      ${pending.map((c) => html`<a class="tone-${c.tone || 'blue'}" href="#${c.link || '/'}"><span class="t">${c.label}<span class="small muted">, ${c.module_name}</span></span><span class="n">${c.value}</span></a>`)}</section>` : ''}
    <div class="card">${items.length ? html`<div class="list">${items.map((n) => html`<a class="list-item ${n.is_read ? '' : 'unread'}" href="#${n.link || '/notifications'}" data-nid="${n.id}">
      ${n.actor_name ? avatar({ full_name: n.actor_name, avatar_color: n.actor_color }) : html`<span class="avatar notif-sys">${icon('bell', 'sm')}</span>`}
      <div class="grow"><div class="title">${n.title}${n.action ? html` ${badge('Cần xử lý', 'orange')}` : ''}${/(^|\.)mention$/.test(n.type || '') ? html` ${badge('Nhắc tới bạn', 'violet')}` : ''}</div>${n.body ? html`<div class="small muted ellipsis">${n.body}</div>` : ''}</div><span class="small muted nowrap">${relTime(n.created_at)}</span></a>`)}</div>`
    : empty(tab === 'action' ? 'Không có thông báo cần xử lý' : tab === 'mention' ? 'Chưa có ai nhắc tới bạn' : 'Không có thông báo', 'bell')}</div>
    <div class="row mt"><span class="small muted">Trang ${page}/${pages}</span><div class="ml-auto row">${page > 1 ? html`<a class="btn sm" href="${link({ page: page - 1 })}">Trang trước</a>` : ''}${page < pages ? html`<a class="btn sm" href="${link({ page: page + 1 })}">Trang sau</a>` : ''}</div></div>`);
  on(el, 'click', '[data-nid]', (e, t) => { api.post(`/notifications/${t.dataset.nid}/read`).catch(() => {}); });
  $('[data-module]', el).addEventListener('change', (e) => ctx.setQuery({ module: e.target.value, page: '' }, { replace: true }));
  $('[data-readall]', el).addEventListener('click', async () => {
    try {
      if (tab === 'all' && !mod) await api.post('/notifications/read-all');
      else await api.post('/notifications/read-filtered', { tab: tab === 'all' ? '' : tab, module: mod });
      window.dispatchEvent(new CustomEvent('qtdh:notif-read'));
      ctx.setQuery({}, { replace: true });
    } catch (err) { toastError(err); }
  });
}

export default {
  routes: [
    { path: '/', render: home },
    { path: '/directory', render: directory },
    { path: '/profile', render: profile },
    { path: '/notifications', render: notifications },
  ],
};
