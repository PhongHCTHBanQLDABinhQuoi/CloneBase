// Khởi động ứng dụng: đăng nhập, khung giao diện, bộ định tuyến, thông báo thời gian thực, tìm kiếm toàn cục.
import { api, onApi } from './core/api.js';
import { store } from './core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, toast, toastError, formModal, dropdownMenu, relTime, debounce, el, loading, empty,
} from './core/ui.js';
import corePages from './core/pages.js';
import { setupTwoFactor, changePasswordDialog } from './core/security.js';

const DEFAULT_LOGO_TOP = '/img/logo-ban-80.webp';
const DEFAULT_LOGO_LOGIN = '/img/logo-ban-320.webp';
const logoUrl = (fallback) => (store.meta && typeof store.meta.logoUrl === 'string' && store.meta.logoUrl.startsWith('/') ? store.meta.logoUrl : fallback);

const app = document.getElementById('app');
const routes = [];
let currentRender = 0;

// ------------------------------------------------------------------ Bộ định tuyến (hash)
function compile(path) {
  const segs = path.split('/').filter(Boolean);
  return { path, segs, statics: segs.filter((s) => !s.startsWith(':')).length };
}
export function registerRoutes(list, moduleId) {
  for (const r of list || []) routes.push({ ...r, ...compile(r.path), moduleId });
  routes.sort((a, b) => b.statics - a.statics || b.segs.length - a.segs.length);
}
function match(path) {
  const parts = path.split('/').filter(Boolean);
  for (const r of routes) {
    const params = {};
    let ok = true;
    const required = r.segs.filter((s) => !s.endsWith('?')).length;
    if (parts.length < required || parts.length > r.segs.length) continue;
    for (let i = 0; i < r.segs.length; i++) {
      const s = r.segs[i]; const p = parts[i];
      if (s.startsWith(':')) {
        const name = s.slice(1).replace('?', '');
        if (p === undefined) { if (!s.endsWith('?')) ok = false; break; }
        params[name] = decodeURIComponent(p);
      } else if (s !== p) { ok = false; break; }
    }
    if (ok) return { route: r, params };
  }
  return null;
}
function parseHash() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, q] = h.split('?');
  return { path: path || '/', query: Object.fromEntries(new URLSearchParams(q || '')) };
}
export function navigate(path) { if (location.hash === `#${path}`) render(); else location.hash = path; }
/** Cập nhật tham số truy vấn trên địa chỉ rồi hiển thị lại. */
function setQuery(patch, { replace = false } = {}) {
  const { path, query } = parseHash();
  const q = { ...query, ...patch };
  for (const k of Object.keys(q)) if (q[k] === null || q[k] === undefined || q[k] === '') delete q[k];
  const s = new URLSearchParams(q).toString();
  const url = `#${path}${s ? `?${s}` : ''}`;
  if (replace) { history.replaceState(null, '', url); render(); } else location.hash = url.slice(1);
}

async function render() {
  const view = $('#view');
  if (!view) return;
  const { path, query } = parseHash();
  const m = match(path);
  const token = ++currentRender;
  // Đánh dấu mục điều hướng đang chọn
  $$('.sidebar a.nav-item').forEach((a) => {
    const p = a.getAttribute('href').slice(1);
    a.classList.toggle('active', p === '/' ? path === '/' : (path === p || path.startsWith(`${p}/`)));
  });
  document.querySelector('.layout')?.classList.remove('mobile-open');
  if (!m) { view.innerHTML = String(empty('Không tìm thấy trang yêu cầu', 'alert')); return; }
  view.innerHTML = String(loading());
  view.scrollTop = 0;
  const ctx = {
    params: m.params, query, path, navigate, setQuery, me: store.me, store,
    isCurrent: () => token === currentRender,
    setTitle: (t) => { document.title = `${t} – ${store.meta.orgShort || ''}`; },
  };
  try {
    const host = document.createElement('div');
    await m.route.render(host, ctx);
    if (token !== currentRender) return;
    view.innerHTML = '';
    view.appendChild(host);
  } catch (e) {
    console.error(e);
    if (token === currentRender) view.innerHTML = String(html`<div class="card card-body"><b class="text-danger">Không tải được trang:</b> ${e.message}</div>`);
  }
}

// ------------------------------------------------------------------ Đăng nhập
// Tấm xanh nhận diện (logo, tên cơ quan) bên trái, biểu mẫu bên phải.
function authHero(meta) {
  return html`<div class="auth-hero">
      <img class="seal" src="${logoUrl(DEFAULT_LOGO_LOGIN)}" alt="Logo ${meta.orgName || ''}" width="152" height="152">
      <div class="org"><b>${meta.orgName || ''}</b><span>${meta.parentOrg || ''}</span></div>
      <div class="about"><h1>${meta.appName || 'Hệ thống quản trị – điều hành'}</h1>
        <p>Giao việc, đề xuất – phê duyệt, văn bản, lịch họp, nghỉ phép và đánh giá xếp loại của Ban trên một hệ thống, dữ liệu lưu tại máy chủ của cơ quan.</p></div>
    </div>`;
}
/** Dựng khung trang đăng nhập với nội dung biểu mẫu cho trước; trả về phần tử form. */
function authScreen(inner) {
  app.innerHTML = String(html`<div class="auth-wrap">${authHero(store.meta)}
    <div class="auth-form"><form class="auth-card" autocomplete="on" novalidate>${inner}</form></div></div>`);
  return $('form', app);
}

function renderLogin(message) {
  const mailOn = !!store.meta.mailEnabled;
  const form = authScreen(html`
      <h2>Đăng nhập</h2><p class="muted">Dùng tài khoản do Phòng Hành chính – Tổng hợp cấp.</p>
      ${message ? html`<div class="badge orange mb">${message}</div>` : ''}
      <div class="field mb"><label class="lbl" for="lg-user">Tên đăng nhập</label><input id="lg-user" name="username" autocomplete="username" required autofocus></div>
      <div class="field mb"><label class="lbl" for="lg-pass">Mật khẩu</label><input id="lg-pass" name="password" type="password" autocomplete="current-password" required></div>
      <label class="check mb"><input type="checkbox" name="remember"> Ghi nhớ đăng nhập trên máy này</label>
      <div class="err text-danger small mb" data-err role="alert"></div>
      <button class="btn primary" type="submit">Đăng nhập</button>
      ${mailOn ? html`<p class="small mt"><button class="btn link" type="button" data-forgot>Quên mật khẩu?</button></p>`
    : html`<p class="small muted mt">Quên mật khẩu? Liên hệ quản trị hệ thống để được cấp lại.</p>`}`);
  if (mailOn) $('[data-forgot]', form).addEventListener('click', () => renderForgot($('#lg-user', form).value));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    if (!fd.get('username') || !fd.get('password')) { $('[data-err]', form).textContent = 'Vui lòng nhập tên đăng nhập và mật khẩu'; return; }
    const btn = $('button[type=submit]', form); btn.disabled = true;
    try {
      const r = await api.post('/auth/login', { username: fd.get('username'), password: fd.get('password'), remember: !!fd.get('remember') });
      if (r && r.twofa_required) { renderTwoFactorStep(r.challenge); return; }
      await boot();
    } catch (err) { $('[data-err]', form).textContent = err.message; btn.disabled = false; }
  });
}

/** Bước 2 khi tài khoản đã bật xác thực hai lớp: mã 6 số hoặc mã dự phòng. */
function renderTwoFactorStep(challenge) {
  let backup = false;
  const form = authScreen(html`
      <h2>Xác thực hai lớp</h2>
      <p class="muted" data-hint>Mở ứng dụng xác thực trên điện thoại và nhập mã 6 số đang hiển thị.</p>
      <div class="field mb"><label class="lbl" for="tf-code" data-label>Mã xác thực</label>
        <input id="tf-code" name="code" class="otp-input" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" required autofocus></div>
      <div class="err text-danger small mb" data-err role="alert"></div>
      <button class="btn primary" type="submit">Xác nhận</button>
      <p class="small mt"><button class="btn link" type="button" data-toggle>Không dùng được điện thoại? Nhập mã dự phòng</button></p>
      <p class="small"><button class="btn link" type="button" data-back>Quay lại đăng nhập</button></p>`);
  const input = $('#tf-code', form);
  $('[data-back]', form).addEventListener('click', () => renderLogin());
  $('[data-toggle]', form).addEventListener('click', (e) => {
    backup = !backup;
    input.value = '';
    input.classList.toggle('otp-input', !backup);
    input.setAttribute('inputmode', backup ? 'text' : 'numeric');
    input.setAttribute('maxlength', backup ? '12' : '7');
    input.setAttribute('placeholder', backup ? 'xxxxx-xxxxx' : '000000');
    $('[data-label]', form).textContent = backup ? 'Mã dự phòng' : 'Mã xác thực';
    $('[data-hint]', form).textContent = backup ? 'Nhập một trong các mã dự phòng đã lưu khi bật xác thực hai lớp. Mỗi mã chỉ dùng được một lần.'
      : 'Mở ứng dụng xác thực trên điện thoại và nhập mã 6 số đang hiển thị.';
    e.target.textContent = backup ? 'Dùng mã 6 số trong ứng dụng' : 'Không dùng được điện thoại? Nhập mã dự phòng';
    input.focus();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = input.value.trim();
    if (!code) { $('[data-err]', form).textContent = 'Vui lòng nhập mã'; return; }
    const btn = $('button[type=submit]', form); btn.disabled = true;
    try {
      const r = await api.post('/auth/login/2fa', { challenge, code });
      if (r.backup_remaining !== undefined && r.backup_remaining <= 3) {
        setTimeout(() => toast(`Bạn còn ${r.backup_remaining} mã dự phòng. Hãy tạo bộ mã mới trong Thông tin cá nhân, mục Bảo mật và đăng nhập.`, 'warning', 9000), 800);
      }
      await boot();
    } catch (err) {
      if (err.details && err.details.code === 'CHALLENGE_EXPIRED') { renderLogin(err.message); return; }
      if (err.status === 423 || err.status === 403) { renderLogin(err.message); return; }
      $('[data-err]', form).textContent = err.message; btn.disabled = false; input.select();
    }
  });
}

/** Quên mật khẩu: nhập tên đăng nhập hoặc email; luôn nhận cùng một thông điệp. */
function renderForgot(prefill = '') {
  const form = authScreen(html`
      <h2>Quên mật khẩu</h2>
      <p class="muted">Nhập tên đăng nhập hoặc email đã khai báo trong hệ thống. Hướng dẫn đặt lại mật khẩu sẽ được gửi tới email của tài khoản.</p>
      <div class="field mb"><label class="lbl" for="fg-login">Tên đăng nhập hoặc email</label><input id="fg-login" name="login" autocomplete="username" required autofocus value="${prefill}"></div>
      <div class="err text-danger small mb" data-err role="alert"></div>
      <div class="notice mb" data-ok role="status" hidden></div>
      <button class="btn primary" type="submit">Gửi hướng dẫn</button>
      <p class="small mt"><button class="btn link" type="button" data-code>Đã có mã đặt lại trong email</button></p>
      <p class="small"><button class="btn link" type="button" data-back>Quay lại đăng nhập</button></p>`);
  $('[data-back]', form).addEventListener('click', () => renderLogin());
  $('[data-code]', form).addEventListener('click', () => renderReset(''));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const login = $('#fg-login', form).value.trim();
    if (!login) { $('[data-err]', form).textContent = 'Vui lòng nhập tên đăng nhập hoặc email'; return; }
    const btn = $('button[type=submit]', form); btn.disabled = true;
    $('[data-err]', form).textContent = '';
    try {
      const r = await api.post('/auth/forgot', { login });
      const ok = $('[data-ok]', form); ok.textContent = r.message; ok.hidden = false;
      btn.textContent = 'Gửi lại';
      setTimeout(() => { btn.disabled = false; }, 30000);
    } catch (err) { $('[data-err]', form).textContent = err.message; btn.disabled = false; }
  });
}

/** Đặt mật khẩu mới bằng mã trong email (liên kết #/reset-password?token=… hoặc dán mã). */
function renderReset(token) {
  const form = authScreen(html`
      <h2>Đặt lại mật khẩu</h2>
      <p class="muted">Đặt mật khẩu mới cho tài khoản: tối thiểu 8 ký tự, có cả chữ và số. Sau khi đặt, mọi thiết bị đang đăng nhập sẽ bị đăng xuất.</p>
      ${token ? '' : html`<div class="field mb"><label class="lbl" for="rs-token">Mã đặt lại (trong email)</label><input id="rs-token" name="token" autocomplete="off" required></div>`}
      <div class="field mb"><label class="lbl" for="rs-n1">Mật khẩu mới</label><input id="rs-n1" type="password" name="n1" autocomplete="new-password" required></div>
      <div class="field mb"><label class="lbl" for="rs-n2">Nhập lại mật khẩu mới</label><input id="rs-n2" type="password" name="n2" autocomplete="new-password" required></div>
      <div class="err text-danger small mb" data-err role="alert"></div>
      <button class="btn primary" type="submit">Lưu mật khẩu mới</button>
      <p class="small mt"><button class="btn link" type="button" data-back>Quay lại đăng nhập</button></p>`);
  $('[data-back]', form).addEventListener('click', () => renderLogin());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const tk = token || String(fd.get('token') || '').trim();
    if (!tk) { $('[data-err]', form).textContent = 'Vui lòng dán mã đặt lại trong email'; return; }
    if (fd.get('n1') !== fd.get('n2')) { $('[data-err]', form).textContent = 'Mật khẩu nhập lại không khớp'; return; }
    const btn = $('button[type=submit]', form); btn.disabled = true;
    try {
      await api.post('/auth/reset', { token: tk, new_password: fd.get('n1') });
      renderLogin('Đã đặt mật khẩu mới. Hãy đăng nhập bằng mật khẩu mới.');
    } catch (err) { $('[data-err]', form).textContent = err.message; btn.disabled = false; }
  });
}

/** Vai trò bắt buộc 2FA mà người dùng chưa bật: chặn dùng hệ thống cho tới khi thiết lập xong. */
function forceSetup2fa() {
  const form = authScreen(html`
      <h2>Bật xác thực hai lớp</h2>
      <p class="muted">Vai trò của bạn được yêu cầu dùng xác thực hai lớp để bảo vệ tài khoản. Chuẩn bị điện thoại có cài ứng dụng xác thực (Google Authenticator hoặc Microsoft Authenticator), rồi bấm Bắt đầu.</p>
      <button class="btn primary" type="submit">${icon('smartphone', 'sm')} Bắt đầu thiết lập</button>
      <p class="mt"><button class="btn link" type="button" data-logout>Đăng xuất</button></p>`);
  $('[data-logout]', form).addEventListener('click', logout);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await setupTwoFactor({ forced: true })) await boot();
  });
}

async function forceChangePassword() {
  const form = authScreen(html`<h2>Đặt mật khẩu mới</h2>
      <p class="muted">Đây là lần đầu bạn đăng nhập hoặc mật khẩu vừa được cấp lại. Đặt mật khẩu riêng trước khi dùng hệ thống: tối thiểu 8 ký tự, có cả chữ và số.</p>
      <div class="field mb"><label class="lbl" for="cp-old">Mật khẩu hiện tại</label><input id="cp-old" type="password" name="old" autocomplete="current-password" required></div>
      <div class="field mb"><label class="lbl" for="cp-n1">Mật khẩu mới</label><input id="cp-n1" type="password" name="n1" autocomplete="new-password" required></div>
      <div class="field mb"><label class="lbl" for="cp-n2">Nhập lại mật khẩu mới</label><input id="cp-n2" type="password" name="n2" autocomplete="new-password" required></div>
      <div class="text-danger small mb" data-err role="alert"></div>
      <button class="btn primary" type="submit">Lưu mật khẩu</button>
      <p class="mt"><button class="btn link" type="button" data-logout>Đăng xuất</button></p>`);
  $('[data-logout]', app).addEventListener('click', logout);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    if (fd.get('n1') !== fd.get('n2')) { $('[data-err]', form).textContent = 'Mật khẩu nhập lại không khớp'; return; }
    try {
      await api.post('/auth/change-password', { old_password: fd.get('old'), new_password: fd.get('n1') });
      toast('Đã lưu mật khẩu mới', 'success');
      await boot();
    } catch (err) { $('[data-err]', form).textContent = err.message; }
  });
}

async function logout() {
  try { await api.post('/auth/logout'); } catch (_) { /* bỏ qua */ }
  if (window.__es) window.__es.close();
  store.me = null;
  renderLogin();
}

// ------------------------------------------------------------------ Khung giao diện
// Nhóm menu theo nghiệp vụ (đường dẫn gốc của module → nhóm). Module mới chưa khai báo sẽ vào nhóm "Khác".
const NAV_SECTIONS = [
  { key: 'top', label: '', paths: ['/', '/me', '/chat', '/dashboard'] },
  { key: 'work', label: 'Công việc', paths: ['/news', '/tasks', '/goals', '/meetings'] },
  { key: 'office', label: 'Hành chính – Văn thư', paths: ['/docs', '/requests', '/workflow', '/esign', '/delegation', '/drive', '/tables'] },
  { key: 'business', label: 'Nghiệp vụ dự án', paths: ['/ipm', '/gpmb', '/citizen'] },
  { key: 'hr', label: 'Nhân sự', paths: ['/timeoff', '/attendance', '/hrm', '/kpi', '/payroll', '/onboarding', '/recruit', '/training', '/directory'] },
  { key: 'logistics', label: 'Tài sản – Hậu cần', paths: ['/assets', '/booking'] },
];
// Đường dẫn luôn xếp vào nhóm "Quản trị" (dù module khai báo nhóm nào): quản trị, liên kết tự động, tích hợp API
const ADMIN_PATHS = ['/admin', '/automation', '/integrations'];
function renderShell() {
  const groups = { main: [], admin: [] };
  for (const n of store.nav) (ADMIN_PATHS.includes(n.path) ? groups.admin : (groups[n.group] || groups.main)).push(n);
  const sections = NAV_SECTIONS.map((sec) => ({ ...sec, items: [] }));
  const other = { key: 'other', label: 'Khác', items: [] };
  for (const n of groups.main) (sections.find((sec) => sec.paths.includes(n.path)) || other).items.push(n);
  if (groups.admin.length) sections.push({ key: 'admin', label: 'Quản trị', items: groups.admin });
  if (other.items.length) sections.splice(sections.length - (groups.admin.length ? 1 : 0), 0, other);
  const navItem = (n) => html`<a class="nav-item" href="#${n.path}" title="${n.label}">${icon(n.icon)}<span class="label">${n.label}</span></a>`;
  const navHtml = sections.filter((sec) => sec.items.length)
    .map((sec) => html`${sec.label ? html`<div class="nav-group">${sec.label}</div>` : ''}${sec.items.map(navItem)}`);
  app.innerHTML = String(html`<div class="layout ${localStorage.getItem('sidebar') === 'collapsed' ? 'collapsed' : ''}">
    <header class="topbar">
      <button class="icon-btn" data-toggle-side title="Thu gọn/mở rộng menu" aria-label="Thu gọn hoặc mở rộng menu">${icon('menu')}</button>
      <a class="brand" href="#/"><img src="${logoUrl(DEFAULT_LOGO_TOP)}" alt="" width="40" height="40"><span><b>${store.meta.orgShort || 'Ban QLDA'}</b><small>${store.meta.appName || ''}</small></span></a>
      <div class="search">${icon('search')}<input type="search" placeholder="Tìm công việc, văn bản, đề xuất, nhân sự…" aria-label="Tìm kiếm toàn hệ thống" data-search autocomplete="off"></div>
      <div class="spacer"></div>
      <button class="icon-btn" data-notif title="Thông báo" aria-label="Thông báo">${icon('bell')}<span class="dot" data-notif-count hidden>0</span></button>
      <div class="me" data-me tabindex="0" role="button" aria-label="Tài khoản">${avatar(store.me)}<div class="name"><div class="bold small">${store.me.full_name}${store.me.is_guest ? html` <span class="badge guest" title="Tài khoản khách${store.me.expires_at ? `, dùng đến hết ngày ${store.me.expires_at.split('-').reverse().join('/')}` : ''}">Khách</span>` : ''}</div><div class="muted small">${store.me.is_guest ? (store.me.guest_org || 'Tài khoản khách') : (store.me.title || store.me.department_name || '')}</div></div>${icon('chevron-down', 'sm')}</div>
    </header>
    <aside class="sidebar">
      <nav aria-label="Chức năng">${navHtml}</nav>
      <div class="side-foot">Phiên bản 1.0</div>
    </aside>
    <main class="content" id="view"></main>
  </div>`);

  on(app, 'click', '[data-toggle-side]', () => {
    const lay = $('.layout', app);
    if (window.innerWidth <= 760) { lay.classList.toggle('mobile-open'); return; }
    lay.classList.toggle('collapsed');
    localStorage.setItem('sidebar', lay.classList.contains('collapsed') ? 'collapsed' : '');
  });
  on(app, 'keydown', '[data-me]', (e, t) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.click(); } });
  on(app, 'click', '[data-me]', (e, t) => dropdownMenu(t, [
    { header: store.me.username },
    store.hasModule('portal') && { label: 'Cổng nhân viên', icon: 'home', href: '#/me' },
    store.hasModule('portal') && { label: 'Lịch của tôi', icon: 'calendar', href: '#/me/calendar' },
    { label: 'Thông tin cá nhân', icon: 'user', href: '#/profile' },
    { label: 'Đổi mật khẩu', icon: 'key', onClick: changePasswordDialog },
    { label: 'Tất cả thông báo', icon: 'bell', href: '#/notifications' },
    { sep: true },
    { label: 'Đăng xuất', icon: 'log-out', danger: true, onClick: logout },
  ]));
  on(app, 'click', '[data-notif]', (e, t) => openNotifications(t));
  setupSearch();
  refreshNotifCount();
  connectEvents();
}

// ------------------------------------------------------------------ Thông báo
async function refreshNotifCount() {
  try {
    const { unread } = await api.get('/notifications/count');
    const dot = $('[data-notif-count]'); if (!dot) return;
    dot.hidden = !unread; dot.textContent = unread > 99 ? '99+' : unread;
  } catch (_) { /* bỏ qua */ }
}
async function openNotifications(anchor) {
  const dd = dropdownMenu(anchor, [], { className: 'notif-panel' });
  dd.el.innerHTML = String(html`<div class="np-head"><b>Thông báo</b><button class="btn xs ghost ml-auto" data-readall>Đánh dấu đã đọc hết</button></div>
    <div class="np-tabs"><a href="#/notifications?tab=action" data-np-link>Cần xử lý <span data-np-action></span></a><a href="#/notifications?tab=mention" data-np-link>Nhắc tới tôi <span data-np-mention></span></a></div>
    <div class="np-list">${loading()}</div>
    <a class="dd-item" href="#/notifications" style="justify-content:center">Xem tất cả</a>`);
  on(dd.el, 'click', '[data-np-link]', () => dd.close());
  const { items, counts } = await api.get('/notifications', { size: 20 });
  if (counts) {
    const a = $('[data-np-action]', dd.el); if (a && counts.action) a.textContent = `(${counts.action})`;
    const m = $('[data-np-mention]', dd.el); if (m && counts.mention) m.textContent = `(${counts.mention})`;
  }
  $('.np-list', dd.el).innerHTML = String(items.length ? html`${items.map((n) => html`<div class="notif-item ${n.is_read ? '' : 'unread'}" data-nid="${n.id}" data-link="${n.link || ''}">
      ${n.actor_name ? avatar({ full_name: n.actor_name, avatar_color: n.actor_color }) : html`<span class="avatar" style="background:#1d64d8">${icon('bell', 'sm')}</span>`}
      <div><div class="t">${n.title}</div>${n.body ? html`<div class="b">${n.body}</div>` : ''}<div class="small muted">${relTime(n.created_at)}</div></div></div>`)}` : empty('Không có thông báo', 'bell'));
  on(dd.el, 'click', '[data-nid]', async (e, t) => {
    await api.post(`/notifications/${t.dataset.nid}/read`).catch(() => {});
    dd.close(); refreshNotifCount();
    if (t.dataset.link) navigate(t.dataset.link);
  });
  on(dd.el, 'click', '[data-readall]', async () => { await api.post('/notifications/read-all'); dd.close(); refreshNotifCount(); });
  on(dd.el, 'click', 'a.dd-item', () => dd.close());
}
function connectEvents() {
  if (window.__es) window.__es.close();
  const es = new EventSource('/api/events');
  window.__es = es;
  es.addEventListener('notification', (e) => {
    const n = JSON.parse(e.data);
    toast(n.title, 'info', 5000);
    refreshNotifCount();
    window.dispatchEvent(new CustomEvent('qtdh:notification', { detail: n }));
  });
  // Sự kiện thời gian thực của module → window event 'qtdh:<module>' (VD: 'qtdh:chat')
  es.addEventListener('module', (e) => {
    try { const d = JSON.parse(e.data); window.dispatchEvent(new CustomEvent(`qtdh:${d.module}`, { detail: d })); } catch (_) { /* bỏ qua */ }
  });
  es.addEventListener('reload', () => { toast('Dữ liệu hệ thống vừa được phục hồi, đang tải lại…', 'warning'); setTimeout(() => location.reload(), 1500); });
  es.onerror = () => { /* trình duyệt tự kết nối lại */ };
}

// ------------------------------------------------------------------ Tìm kiếm toàn cục
function setupSearch() {
  const input = $('[data-search]');
  const box = input.parentElement;
  let dd = null;
  const close = () => { if (dd) { dd.remove(); dd = null; } };
  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { close(); return; }
    const res = await api.get('/search', { q }).catch(() => []);
    close();
    dd = el(html`<div class="dropdown search-results" style="left:0;right:0;top:42px;max-height:60vh;overflow:auto">${res.length ? res.map((r) => html`<a class="dd-item" href="#${r.link}">
      <span class="badge gray">${r.type}</span><div style="min-width:0"><div class="ellipsis">${r.title}</div>${r.subtitle ? html`<div class="small muted ellipsis">${r.subtitle}</div>` : ''}</div></a>`) : html`<div class="muted small" style="padding:10px">Không tìm thấy kết quả cho “${q}”</div>`}</div>`);
    box.appendChild(dd);
  }, 300);
  input.addEventListener('input', run);
  input.addEventListener('focus', run);
  input.addEventListener('blur', () => setTimeout(close, 200));
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; close(); } });
}

// ------------------------------------------------------------------ Khởi động
const loadedModules = [];
async function loadModules() {
  routes.length = 0;
  loadedModules.length = 0;
  registerRoutes(corePages.routes, 'core');
  const ids = [...new Set(store.nav.map((n) => n.module))];
  await Promise.all(ids.map(async (id) => {
    try {
      const mod = await import(`/js/modules/${id}.js`);
      const def = mod.default || mod;
      registerRoutes(def.routes, id);
      loadedModules.push({ id, def });
    } catch (e) { console.warn(`Không nạp được giao diện module ${id}:`, e); }
  }));
}
/** Gọi hook onShell(ctx) của module sau khi dựng khung (VD: nút chat nổi, huy hiệu chưa đọc). */
function runShellHooks() {
  for (const { id, def } of loadedModules) {
    if (typeof def.onShell !== 'function') continue;
    try { def.onShell({ navigate, store, app }); } catch (e) { console.warn(`onShell ${id}:`, e); }
  }
}

async function boot() {
  try { store.meta = await api.get('/meta'); } catch (_) { store.meta = {}; }
  document.title = store.meta.appName || document.title;
  // Liên kết đặt lại mật khẩu trong email: #/reset-password?token=… — gỡ mã khỏi thanh địa chỉ ngay
  const { path, query } = parseHash();
  if (path === '/reset-password') {
    history.replaceState(null, '', location.pathname);
    if (window.__es) window.__es.close();
    store.me = null;
    return renderReset(query.token || '');
  }
  let me;
  try { me = await api.get('/auth/me'); } catch (e) {
    if (e.status === 401) return renderLogin();
    app.innerHTML = String(html`<div class="boot">${e.message}</div>`); return;
  }
  store.me = me.user; store.nav = me.nav;
  if (store.me.must_change_password) return forceChangePassword();
  if (store.me.must_setup_2fa) return forceSetup2fa();
  await store.loadDirectory();
  await loadModules();
  renderShell();
  runShellHooks();
  render();
}

onApi('unauthorized', () => { if (store.me) { store.me = null; renderLogin('Phiên đăng nhập đã hết hạn'); } });
onApi('mustChangePassword', () => forceChangePassword());
onApi('mustSetup2fa', () => { if (store.me) { store.me.must_setup_2fa = true; forceSetup2fa(); } });

// ------------------------------------------------------------------ Cài như ứng dụng (PWA)
// Service worker chỉ chạy trong ngữ cảnh an toàn (HTTPS hoặc localhost); không lưu đệm /api/ hay /files/.
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const go = () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e) => console.warn('Không đăng ký được service worker:', e));
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
}
registerServiceWorker();
window.addEventListener('hashchange', () => {
  if (parseHash().path === '/reset-password') { boot(); return; } // liên kết đặt lại mật khẩu mở trong cùng thẻ
  if (store.me) render();
});
window.addEventListener('qtdh:directory-changed', async () => { await store.loadDirectory(); });
window.addEventListener('qtdh:notif-read', () => { refreshNotifCount(); });
boot();
