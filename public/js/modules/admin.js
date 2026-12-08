// Giao diện QUẢN TRỊ HỆ THỐNG: tài khoản (kể cả thao tác hàng loạt), phòng ban, chức danh, vai trò & phân quyền,
// cấu hình (bảo mật đăng nhập, biểu trưng, thư điện tử SMTP), ngày lễ, nhật ký hoạt động, lịch sử đăng nhập,
// phiên đăng nhập, sao lưu & phục hồi. Đợt 3: tài khoản khách / dịch vụ, nhóm người dùng, bàn giao công việc, báo cáo sử dụng,
// ngày lễ nửa ngày / làm bù / khai báo nhiều năm, trang Tích hợp (mã truy cập API, webhook, tài liệu API).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, badge, fmtDateTime, fmtDate, fmtSize, pageHead, tabs, empty, formModal,
  confirmDialog, promptDialog, toast, toastError, modal, download, pager, unaccent, qs, copyText, renderFields, fmtNum, dropdownMenu,
} from '../core/ui.js';
import { LOGIN_METHODS } from '../core/security.js';
import { mountGroups } from '../core/groups-ui.js';

const ROLE_COLORS = { admin: 'red', director: 'violet', manager: 'blue', hr: 'cyan', clerk: 'orange', staff: 'gray' };
const JOB_GROUPS = [{ value: 'leader', label: 'Lãnh đạo, quản lý (Mẫu 1A)' }, { value: 'professional', label: 'Chuyên môn, nghiệp vụ (Mẫu 1A)' }, { value: 'support', label: 'Hỗ trợ, phục vụ (Mẫu 1B)' }];
const SUPPORT_KINDS = [{ value: 'driver', label: 'Lái xe' }, { value: 'guard', label: 'Bảo vệ' }, { value: 'janitor', label: 'Lễ tân, phục vụ, tạp vụ' }, { value: 'other', label: 'Vị trí khác' }];
const ACCOUNT_TYPES = [{ value: 'staff', label: 'Viên chức, người lao động' }, { value: 'guest', label: 'Khách (tư vấn, nhà thầu)' }, { value: 'service', label: 'Tài khoản dịch vụ (API)' }];
const DEPT_KINDS = [{ value: 'board', label: 'Ban Giám đốc' }, { value: 'department', label: 'Phòng chuyên môn' }, { value: 'team', label: 'Tổ / Bộ phận' }];

const TABS = [
  { key: 'users', label: 'Tài khoản & Nhân sự', icon: 'users', perm: 'admin.users.view' },
  { key: 'departments', label: 'Phòng ban', icon: 'layers', perm: 'admin.users.view' },
  { key: 'positions', label: 'Chức danh', icon: 'briefcase', perm: 'admin.users.view' },
  { key: 'roles', label: 'Vai trò & Phân quyền', icon: 'shield', perm: 'admin.users.view' },
  { key: 'settings', label: 'Cấu hình', icon: 'settings', perm: 'admin.users.view' },
  { key: 'groups', label: 'Nhóm người dùng', icon: 'grid', perm: 'admin.users.view' },
  { key: 'holidays', label: 'Ngày nghỉ lễ', icon: 'calendar', perm: 'admin.users.view' },
  { key: 'handover', label: 'Bàn giao công việc', icon: 'git-merge', perm: 'admin.handover.manage' },
  { key: 'usage', label: 'Báo cáo sử dụng', icon: 'bar-chart', perm: 'admin.usage.view' },
  { key: 'audit', label: 'Nhật ký hoạt động', icon: 'activity', perm: 'admin.audit.view' },
  { key: 'logins', label: 'Lịch sử đăng nhập', icon: 'clock', perms: ['admin.audit.view', 'admin.users.manage'] },
  { key: 'sessions', label: 'Phiên đăng nhập', icon: 'key', perm: 'admin.users.manage' },
  { key: 'backups', label: 'Sao lưu & Phục hồi', icon: 'database', perm: 'admin.backup.manage' },
];

async function refreshDirectory() { await store.loadDirectory(); }

// ------------------------------------------------------------------ Tài khoản
async function usersTab(el, ctx) {
  const canManage = store.can('admin.users.manage');
  const canRoles = store.can('admin.roles.manage');
  const q = ctx.query.q || ''; const dept = ctx.query.dept || ''; const status = ctx.query.status || 'active'; const role = ctx.query.role || ''; const type = ctx.query.type || '';
  const [rows, roles, modules] = await Promise.all([
    api.get('/admin/users', { q, department_id: dept, status, role, type }), api.get('/admin/roles'), api.get('/admin/modules').catch(() => []),
  ]);
  const guestModules = modules.filter((m) => m.guest_allowed);
  const roleName = Object.fromEntries(roles.map((r) => [r.code, r.name]));
  el.innerHTML = String(html`<div class="filters">
      <input type="search" placeholder="Tìm tên, tài khoản, email, điện thoại" value="${q}" data-f="q">
      <select data-f="dept"><option value="">Tất cả phòng ban</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === dept ? raw('selected') : ''}>${d.name}</option>`)}</select>
      <select data-f="status"><option value="active" ${status === 'active' ? raw('selected') : ''}>Đang hoạt động</option><option value="disabled" ${status === 'disabled' ? raw('selected') : ''}>Đã vô hiệu hóa</option><option value="" ${status === '' ? raw('selected') : ''}>Tất cả</option></select>
      <select data-f="role"><option value="">Mọi vai trò</option>${roles.map((r) => html`<option value="${r.code}" ${r.code === role ? raw('selected') : ''}>${r.name}</option>`)}</select>
      <select data-f="type"><option value="">Mọi loại tài khoản</option>${ACCOUNT_TYPES.map((t) => html`<option value="${t.value}" ${t.value === type ? raw('selected') : ''}>${t.label}</option>`)}</select>
      <div class="ml-auto row">
        <button class="btn" data-act="export">${icon('download', 'sm')} Xuất dữ liệu</button>
        ${canManage ? html`<button class="btn" data-act="import">${icon('upload', 'sm')} Nhập từ CSV</button><button class="btn primary" data-act="new">${icon('plus', 'sm')} Thêm tài khoản</button>` : ''}
      </div></div>
    ${canManage ? html`<div class="bulk-bar" data-bulk hidden><b data-bulk-count></b>
      <button class="btn sm" data-bulk-act="disable">${icon('lock', 'sm')} Khóa</button>
      <button class="btn sm" data-bulk-act="enable">${icon('unlock', 'sm')} Mở khóa</button>
      <button class="btn sm" data-bulk-act="reset_password">${icon('key', 'sm')} Đặt lại mật khẩu</button>
      <button class="btn sm" data-bulk-act="set_department">${icon('layers', 'sm')} Đổi phòng ban</button>
      ${canRoles ? html`<button class="btn sm" data-bulk-act="add_role">${icon('shield', 'sm')} Gán vai trò</button><button class="btn sm" data-bulk-act="remove_role">Gỡ vai trò</button>` : ''}
      <button class="btn sm ghost ml-auto" data-bulk-clear>Bỏ chọn</button></div>` : ''}
    <div class="table-wrap"><table class="table"><thead><tr>${canManage ? html`<th class="sel"><input type="checkbox" data-check-all aria-label="Chọn tất cả tài khoản đang hiển thị"></th>` : ''}<th>Họ và tên</th><th>Phòng ban</th><th>Chức danh / Vị trí</th><th>Vai trò</th><th>Đăng nhập gần nhất</th><th>Trạng thái</th><th></th></tr></thead>
    <tbody>${rows.map((u) => html`<tr>
      ${canManage ? html`<td class="sel"><input type="checkbox" data-check="${u.id}" aria-label="Chọn ${u.full_name}"></td>` : ''}
      <td>${userCell(u, '@' + u.username)}${u.account_type === 'guest' ? html` <span class="badge guest">Khách</span>${u.guest_org ? html`<div class="small muted">${u.guest_org}</div>` : ''}` : u.account_type === 'service' ? html` ${badge('Dịch vụ', 'violet')}` : ''}</td><td>${u.department_name || '—'}${u.is_manager ? html` ${badge('Quản lý', 'blue')}` : ''}</td>
      <td><div>${u.position_name || ''}</div><div class="small muted">${u.title || ''}</div>${u.manager_name ? html`<div class="small muted">QL trực tiếp: ${u.manager_name}</div>` : ''}</td>
      <td>${u.roles.map((r) => badge(roleName[r] || r, ROLE_COLORS[r] || 'gray'))}</td>
      <td class="small">${fmtDateTime(u.last_login_at) || html`<span class="muted">Chưa đăng nhập</span>`}</td>
      <td>${u.status === 'active' ? (u.locked_until && u.locked_until > new Date().toISOString().replace('T', ' ') ? badge('Tạm khóa', 'orange') : badge('Hoạt động', 'green')) : badge('Vô hiệu', 'red')}
        ${u.twofa ? html` ${badge('2 lớp', 'blue')}` : ''}${u.must_change_password && u.account_type !== 'service' ? html`<div class="small muted">Chờ đổi MK</div>` : ''}
        ${u.expires_at ? html`<div class="small ${u.expires_at < new Date().toISOString().slice(0, 10) ? 'text-danger' : 'muted'}">Hết hạn ${fmtDate(u.expires_at)}</div>` : ''}</td>
      <td class="nowrap">${canManage ? html`<button class="btn xs" data-edit="${u.id}">${icon('edit', 'sm')} Sửa</button> <button class="btn xs ghost" data-more="${u.id}">${icon('more', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>
    <div class="small muted mt">${rows.length} tài khoản</div>`);

  const apply = () => ctx.setQuery({ q: $('[data-f=q]', el).value, dept: $('[data-f=dept]', el).value, status: $('[data-f=status]', el).value, role: $('[data-f=role]', el).value, type: $('[data-f=type]', el).value }, { replace: true });
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));

  const userFields = (isNew) => [
    { type: 'section', label: 'Tài khoản' },
    { name: 'username', label: 'Tên đăng nhập', required: true, disabled: !isNew, help: 'Chữ không dấu, số, dấu chấm. VD: phuclv' },
    { name: 'full_name', label: 'Họ và tên', required: true },
    isNew ? { name: 'password', label: 'Mật khẩu ban đầu', type: 'password', help: 'Để trống = mật khẩu mặc định của hệ thống. Người dùng phải đổi khi đăng nhập lần đầu.' } : null,
    canRoles ? { name: 'roles', label: 'Vai trò', type: 'checks', options: roles.map((r) => ({ value: r.code, label: r.name })) } : null,
    { type: 'section', label: 'Tổ chức' },
    { name: 'department_id', label: 'Phòng ban', type: 'department' },
    { name: 'position_id', label: 'Chức danh', type: 'select', numeric: true, options: store.positions.map((p) => ({ value: p.id, label: p.name })) },
    { name: 'title', label: 'Chức vụ / vị trí việc làm (hiển thị)' },
    { name: 'manager_id', label: 'Quản lý trực tiếp', type: 'user', help: 'Người duyệt bước "Quản lý trực tiếp" (đề xuất, phiếu trình…)' },
    { name: 'is_manager', label: 'Quản lý', type: 'checkbox', checkLabel: 'Là Trưởng/Phó phòng (quản lý dữ liệu của phòng)' },
    { name: 'job_group', label: 'Nhóm đánh giá (QĐ 09)', type: 'select', options: JOB_GROUPS, required: true },
    { name: 'support_kind', label: 'Vị trí hỗ trợ, phục vụ', type: 'select', options: SUPPORT_KINDS, help: 'Chỉ áp dụng nhóm Hỗ trợ, phục vụ' },
    { name: 'sort_order', label: 'Thứ tự hiển thị', type: 'number' },
    { type: 'section', label: 'Thông tin cá nhân' },
    { name: 'employee_code', label: 'Mã số viên chức / NLĐ' },
    { name: 'gender', label: 'Giới tính', type: 'select', options: [{ value: 'Nam', label: 'Nam' }, { value: 'Nữ', label: 'Nữ' }] },
    { name: 'birth_date', label: 'Ngày sinh', type: 'date' },
    { name: 'joined_at', label: 'Ngày vào làm', type: 'date' },
    { name: 'phone', label: 'Điện thoại' }, { name: 'email', label: 'Email', type: 'email' },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    { type: 'section', label: 'Loại tài khoản' },
    { name: 'account_type', label: 'Loại tài khoản', type: 'select', options: ACCOUNT_TYPES, required: true, help: 'Khách: tư vấn, nhà thầu, chỉ dùng chức năng được chọn, không xem danh bạ, sơ đồ tổ chức. Dịch vụ: chỉ dùng cho mã truy cập API, không đăng nhập giao diện.' },
    { name: 'guest_org', label: 'Đơn vị của khách', placeholder: 'VD: Công ty tư vấn giám sát …' },
    { name: 'expires_at', label: 'Dùng đến hết ngày', type: 'date', help: 'Qua ngày này tài khoản tự vô hiệu hóa. Bắt buộc với tài khoản khách.' },
    { name: 'allowed_modules', label: 'Chức năng khách được dùng', type: 'checks', options: guestModules.map((m) => ({ value: m.id, label: m.name })),
      help: 'Không bao gồm nhân sự, lương, đánh giá, chấm công, bảng điều hành, quản trị (luôn bị chặn với khách).' },
  ].filter(Boolean);
  const guestToggle = (v, form) => {
    const g = v.account_type === 'guest';
    form.show('guest_org', g); form.show('allowed_modules', g);
  };

  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({
      title: 'Thêm tài khoản', size: 'lg', fields: userFields(true), values: { job_group: 'professional', roles: ['staff'], account_type: 'staff', allowed_modules: guestModules.filter((m) => ['tasks', 'meetings', 'drive', 'chat'].includes(m.id)).map((m) => m.id) },
      onChange: guestToggle,
      onSubmit: (v) => { if (v.account_type !== 'guest') { delete v.allowed_modules; delete v.guest_org; } return api.post('/admin/users', v); },
    });
    if (r) { toast('Đã tạo tài khoản', 'success'); await refreshDirectory(); ctx.navigate(ctx.path + qs(ctx.query)); }
  });
  on(el, 'click', '[data-edit]', async (e, t) => {
    const u = rows.find((x) => x.id === Number(t.dataset.edit));
    const r = await formModal({
      title: `Sửa tài khoản: ${u.full_name}`, size: 'lg', fields: userFields(false), values: { ...u, account_type: u.account_type || 'staff' },
      onChange: guestToggle,
      onSubmit: (v) => { delete v.username; if (!canRoles) delete v.roles; if (v.account_type !== 'guest') { delete v.allowed_modules; delete v.guest_org; } return api.put(`/admin/users/${u.id}`, v); },
    });
    if (r) { toast('Đã lưu', 'success'); await refreshDirectory(); ctx.navigate(ctx.path + qs(ctx.query)); }
  });
  on(el, 'click', '[data-more]', (e, t) => {
    const u = rows.find((x) => x.id === Number(t.dataset.more));
    import('../core/ui.js').then(({ dropdownMenu }) => dropdownMenu(t, [
      { label: 'Đặt lại mật khẩu', icon: 'key', onClick: async () => {
        if (!(await confirmDialog(`Đặt lại mật khẩu cho ${u.full_name}? Hệ thống tạo mật khẩu tạm và buộc đổi khi đăng nhập.`))) return;
        try {
          const res = await api.post(`/admin/users/${u.id}/reset-password`);
          modal({ title: 'Mật khẩu tạm thời', size: 'sm', body: html`<p>Mật khẩu tạm của <b>${u.full_name}</b>:</p><p style="font-size:20px;font-family:Consolas,monospace;font-weight:700">${res.password}</p><p class="small muted">Chỉ hiển thị một lần. Hãy chuyển trực tiếp cho người dùng.</p>`, footer: html`<button class="btn primary" data-close>Đã ghi nhận</button>` });
        } catch (err) { toastError(err); }
      } },
      u.status === 'active'
        ? { label: 'Vô hiệu hóa tài khoản', icon: 'lock', danger: true, onClick: async () => {
          if (!(await confirmDialog(`Vô hiệu hóa tài khoản ${u.full_name}? Người dùng sẽ bị đăng xuất và không đăng nhập được.`, { danger: true }))) return;
          try { await api.post(`/admin/users/${u.id}/status`, { status: 'disabled' }); toast('Đã vô hiệu hóa', 'success'); await refreshDirectory(); ctx.navigate(ctx.path + qs(ctx.query)); } catch (err) { toastError(err); }
        } }
        : { label: 'Kích hoạt lại', icon: 'unlock', onClick: async () => {
          try { await api.post(`/admin/users/${u.id}/status`, { status: 'active' }); toast('Đã kích hoạt', 'success'); await refreshDirectory(); ctx.navigate(ctx.path + qs(ctx.query)); } catch (err) { toastError(err); }
        } },
      u.locked_until ? { label: 'Mở khóa đăng nhập', icon: 'unlock', onClick: async () => { await api.post(`/admin/users/${u.id}/status`, { status: 'active' }); toast('Đã mở khóa', 'success'); ctx.navigate(ctx.path + qs(ctx.query)); } } : null,
      u.twofa ? { label: 'Đặt lại xác thực hai lớp', icon: 'shield', onClick: async () => {
        if (!(await confirmDialog(`Đặt lại xác thực hai lớp cho ${u.full_name}? Dùng khi người dùng mất điện thoại và mã dự phòng. Sau khi đặt lại, người dùng đăng nhập chỉ bằng mật khẩu cho tới khi bật lại (nếu vai trò bắt buộc thì phải bật lại ngay).`, { danger: true, okText: 'Đặt lại' }))) return;
        try { await api.post(`/admin/users/${u.id}/reset-2fa`); toast('Đã đặt lại xác thực hai lớp', 'success'); ctx.navigate(ctx.path + qs(ctx.query)); } catch (err) { toastError(err); }
      } } : null,
      store.can('*') ? { sep: true } : null,
      store.can('*') ? { label: 'Xóa tài khoản', icon: 'trash', danger: true, onClick: async () => {
        if (!(await confirmDialog(`Xóa vĩnh viễn tài khoản ${u.full_name}? Dữ liệu lịch sử vẫn được giữ.`, { danger: true, okText: 'Xóa' }))) return;
        try { await api.del(`/admin/users/${u.id}`); toast('Đã xóa', 'success'); await refreshDirectory(); ctx.navigate(ctx.path + qs(ctx.query)); } catch (err) { toastError(err); }
      } } : null,
    ]));
  });
  on(el, 'click', '[data-act=export]', () => download(`/api/admin/users${qs({ q, department_id: dept, status, role, type, format: 'csv' })}`));
  on(el, 'click', '[data-act=import]', async () => {
    const r = await formModal({
      title: 'Nhập tài khoản từ tệp CSV', size: 'lg', submitText: 'Nhập',
      intro: html`<div class="small">Tệp CSV (UTF-8) có dòng tiêu đề gồm các cột: <code>username, full_name, department, position, title, manager, job_group, support_kind, email, phone, gender, birth_date, employee_code</code>.
        Cột <i>department</i> ghi mã hoặc tên phòng/tổ (VD: HCTH, TOBT1), <i>position</i> ghi mã hoặc tên chức danh, <i>manager</i> ghi tên đăng nhập của quản lý trực tiếp.
        Mật khẩu ban đầu là mật khẩu mặc định của hệ thống. Tệp nhân sự thu thập từ Base: <code>data/import/nhan-su-tu-base.csv</code>.</div>`,
      fields: [{ name: 'csv', label: 'Nội dung CSV (dán vào hoặc chọn tệp bên dưới)', type: 'textarea', rows: 8, required: true }, { name: 'file', type: 'html', html: html`<input type="file" accept=".csv,text/csv" data-csvfile>` },
        { name: 'update_existing', type: 'checkbox', checkLabel: 'Cập nhật thông tin tài khoản đã có (họ tên, phòng, chức danh, quản lý trực tiếp)' }],
      onSubmit: async (v) => {
        const rowsIn = parseCsv(v.csv);
        const res = await api.post('/admin/users/import', { rows: rowsIn, update_existing: v.update_existing });
        modal({ title: 'Kết quả nhập', body: html`<p>Tạo mới <b>${res.created}</b>, cập nhật <b>${res.updated}</b>, gán quản lý trực tiếp <b>${res.managers}</b>.</p>${res.skipped.length ? html`<p>Bỏ qua: ${res.skipped.join(', ')}</p>` : ''}${res.errors.length ? html`<div class="text-danger pre">${res.errors.join('\n')}</div>` : ''}`, footer: html`<button class="btn primary" data-close>Đóng</button>` });
        return res;
      },
    });
    if (r) { await refreshDirectory(); ctx.navigate(ctx.path + qs(ctx.query)); }
  });
  document.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-csvfile]')) return;
    const f = e.target.files[0]; if (!f) return;
    const text = await f.text();
    const ta = e.target.closest('form').querySelector('textarea[name=csv]');
    if (ta) ta.value = text.replace(/^﻿/, '');
  });
  if (canManage) bulkActions(el, ctx, rows, roles);
}

// ------------------------------------------------------------------ Thao tác hàng loạt trên tài khoản
function bulkActions(el, ctx, rows, roles) {
  const selected = new Set();
  const bar = $('[data-bulk]', el);
  const sync = () => {
    bar.hidden = !selected.size;
    $('[data-bulk-count]', el).textContent = `Đã chọn ${selected.size} tài khoản`;
    const all = $('[data-check-all]', el);
    if (all) { all.checked = selected.size > 0 && selected.size === rows.length; all.indeterminate = selected.size > 0 && selected.size < rows.length; }
  };
  on(el, 'change', '[data-check]', (e, t) => { const id = Number(t.dataset.check); if (t.checked) selected.add(id); else selected.delete(id); sync(); });
  on(el, 'change', '[data-check-all]', (e, t) => {
    $$('[data-check]', el).forEach((c) => { c.checked = t.checked; const id = Number(c.dataset.check); if (t.checked) selected.add(id); else selected.delete(id); });
    sync();
  });
  on(el, 'click', '[data-bulk-clear]', () => { selected.clear(); $$('[data-check]', el).forEach((c) => { c.checked = false; }); sync(); });
  const names = () => rows.filter((u) => selected.has(u.id)).map((u) => u.full_name);
  const run = async (payload) => {
    try {
      const r = await api.post('/admin/users/bulk', { ...payload, ids: [...selected] });
      const lines = r.skipped.length ? html`<p class="mt"><b>Không thực hiện được (${r.skipped.length}):</b></p><ul class="small">${r.skipped.map((x) => html`<li>${x}</li>`)}</ul>` : '';
      if (r.passwords && r.passwords.length) {
        const text = r.passwords.map((p) => `${p.username}\t${p.full_name}\t${p.password}`).join('\n');
        const m = modal({
          title: 'Mật khẩu tạm thời', size: 'lg',
          body: html`<p>Đã đặt lại mật khẩu cho <b>${r.done}</b> tài khoản. Người dùng phải đổi mật khẩu khi đăng nhập lần đầu. Danh sách chỉ hiển thị một lần, hãy chuyển trực tiếp cho từng người.</p>
            <div class="table-wrap"><table class="table"><thead><tr><th>Tên đăng nhập</th><th>Họ và tên</th><th>Mật khẩu tạm</th></tr></thead>
            <tbody>${r.passwords.map((p) => html`<tr><td>${p.username}</td><td>${p.full_name}</td><td><code class="pw">${p.password}</code></td></tr>`)}</tbody></table></div>${lines}`,
          footer: html`<button class="btn" data-copy-pw>${icon('copy', 'sm')} Sao chép danh sách</button><button class="btn primary" data-close>Đã ghi nhận</button>`,
        });
        on(m.el, 'click', '[data-copy-pw]', () => copyText(text));
      } else {
        modal({ title: 'Kết quả thao tác', size: 'sm', body: html`<p>Đã thực hiện cho <b>${r.done}</b> trên ${selected.size} tài khoản.</p>${lines}`, footer: html`<button class="btn primary" data-close>Đóng</button>` });
      }
      await refreshDirectory();
      ctx.navigate(ctx.path + qs(ctx.query));
    } catch (err) { toastError(err); }
  };
  const who = () => { const n = names(); return n.length <= 5 ? n.join(', ') : `${n.slice(0, 5).join(', ')} và ${n.length - 5} người khác`; };
  on(el, 'click', '[data-bulk-act]', async (e, t) => {
    if (!selected.size) return;
    const act = t.dataset.bulkAct;
    if (act === 'disable') {
      if (await confirmDialog(`Khóa ${selected.size} tài khoản (${who()})? Người dùng bị đăng xuất và không đăng nhập được cho tới khi mở khóa.`, { danger: true, okText: 'Khóa' })) run({ action: 'disable' });
    } else if (act === 'enable') {
      if (await confirmDialog(`Mở khóa ${selected.size} tài khoản (${who()})?`, { okText: 'Mở khóa' })) run({ action: 'enable' });
    } else if (act === 'reset_password') {
      if (await confirmDialog(`Đặt lại mật khẩu cho ${selected.size} tài khoản (${who()})? Mỗi người nhận một mật khẩu tạm và phải đổi khi đăng nhập.`, { danger: true, okText: 'Đặt lại' })) run({ action: 'reset_password' });
    } else if (act === 'set_department') {
      const v = await formModal({ title: `Đổi phòng ban cho ${selected.size} tài khoản`, size: 'sm', submitText: 'Chuyển phòng',
        fields: [{ name: 'department_id', label: 'Phòng ban mới', type: 'department', required: true, full: true }] });
      if (v) run({ action: 'set_department', department_id: v.department_id });
    } else if (act === 'add_role' || act === 'remove_role') {
      const v = await formModal({ title: `${act === 'add_role' ? 'Gán' : 'Gỡ'} vai trò cho ${selected.size} tài khoản`, size: 'sm', submitText: act === 'add_role' ? 'Gán vai trò' : 'Gỡ vai trò',
        fields: [{ name: 'role', label: 'Vai trò', type: 'select', required: true, full: true, options: roles.map((r) => ({ value: r.code, label: r.name })) }],
        intro: act === 'add_role' ? html`<p class="small muted">Vai trò được thêm vào các vai trò sẵn có của từng người.</p>` : '' });
      if (v) run({ action: act, role: v.role });
    }
  });
}

function parseCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
  const split = (line) => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out.map((s) => s.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((l) => { const cells = split(l); const o = {}; head.forEach((h, i) => { if (cells[i] !== undefined && cells[i] !== '') o[h] = cells[i]; }); return o; });
}

// ------------------------------------------------------------------ Phòng ban
async function departmentsTab(el, ctx) {
  const can = store.can('admin.departments.manage');
  await refreshDirectory();
  const depts = store.depts;
  const fields = (cur) => [
    { name: 'name', label: 'Tên phòng ban', required: true, full: true },
    { name: 'code', label: 'Mã viết tắt', help: 'Dùng trong ký hiệu văn bản, VD: HCTH' },
    { name: 'kind', label: 'Loại', type: 'select', options: DEPT_KINDS, required: true },
    { name: 'parent_id', label: 'Trực thuộc', type: 'select', numeric: true, options: depts.filter((d) => !cur || d.id !== cur.id).map((d) => ({ value: d.id, label: d.name })), placeholder: '— Không (cấp cao nhất) —' },
    { name: 'sort_order', label: 'Thứ tự', type: 'number' },
    { name: 'head_user_id', label: 'Trưởng phòng / Phụ trách', type: 'user' },
    { name: 'deputy_user_id', label: 'Phó Trưởng phòng', type: 'user' },
    { name: 'leader_user_id', label: 'Lãnh đạo Ban phụ trách', type: 'user', filter: (u) => true, help: 'Dùng cho luồng phê duyệt (nghỉ phép 1 ngày, đề xuất…)' },
    { name: 'phone', label: 'Điện thoại' },
    { name: 'description', label: 'Chức năng, nhiệm vụ (tóm tắt)', type: 'textarea', rows: 3 },
  ];
  el.innerHTML = String(html`<div class="row mb"><div class="muted small">Cơ cấu tổ chức theo QĐ 565/QĐ-UBND và QĐ 08/QĐ-BQLDA-HCTH. Trưởng phòng & lãnh đạo phụ trách được dùng để xác định người phê duyệt.</div>
    ${can ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Thêm phòng ban</button>` : ''}</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Phòng ban</th><th>Mã</th><th>Loại</th><th>Trưởng/Phụ trách</th><th>Phó phòng</th><th>Lãnh đạo phụ trách</th><th class="num">Nhân sự</th><th></th></tr></thead>
    <tbody>${depts.map((d) => html`<tr><td><b>${d.parent_id ? '↳ ' : ''}${d.name}</b><div class="small muted">${d.description || ''}</div></td><td>${d.code || ''}</td>
      <td>${(DEPT_KINDS.find((k) => k.value === d.kind) || {}).label || d.kind}</td><td>${userCell(d.head_user_id)}</td><td>${userCell(d.deputy_user_id)}</td><td>${userCell(d.leader_user_id)}</td>
      <td class="num">${d.member_count}</td><td class="nowrap">${can ? html`<button class="btn xs" data-edit="${d.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del="${d.id}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`);
  on(el, 'click', '[data-act=new]', async () => {
    if (await formModal({ title: 'Thêm phòng ban', size: 'lg', fields: fields(), values: { kind: 'department' }, onSubmit: (v) => api.post('/admin/departments', v) })) { toast('Đã thêm', 'success'); ctx.navigate(ctx.path); }
  });
  on(el, 'click', '[data-edit]', async (e, t) => {
    const d = depts.find((x) => x.id === Number(t.dataset.edit));
    if (await formModal({ title: `Sửa: ${d.name}`, size: 'lg', fields: fields(d), values: d, onSubmit: (v) => api.put(`/admin/departments/${d.id}`, v) })) { toast('Đã lưu', 'success'); ctx.navigate(ctx.path); }
  });
  on(el, 'click', '[data-del]', async (e, t) => {
    if (!(await confirmDialog('Xóa phòng ban này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/admin/departments/${t.dataset.del}`); toast('Đã xóa', 'success'); ctx.navigate(ctx.path); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Chức danh
async function positionsTab(el, ctx) {
  const can = store.can('admin.departments.manage');
  await refreshDirectory();
  const fields = [
    { name: 'name', label: 'Tên chức danh', required: true }, { name: 'code', label: 'Mã' },
    { name: 'level', label: 'Cấp bậc (1 = cao nhất)', type: 'number', min: 1, max: 9 },
    { name: 'job_group', label: 'Nhóm đánh giá', type: 'select', options: JOB_GROUPS, required: true },
    { name: 'sort_order', label: 'Thứ tự', type: 'number' }, { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
  ];
  el.innerHTML = String(html`<div class="row mb">${can ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Thêm chức danh</button>` : ''}</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Chức danh</th><th>Mã</th><th class="num">Cấp bậc</th><th>Nhóm đánh giá</th><th class="num">Số người</th><th></th></tr></thead>
    <tbody>${store.positions.map((p) => html`<tr><td><b>${p.name}</b></td><td>${p.code || ''}</td><td class="num">${p.level}</td><td>${(JOB_GROUPS.find((g) => g.value === p.job_group) || {}).label || ''}</td>
      <td class="num">${store.users.filter((u) => u.position_id === p.id && u.status === 'active').length}</td>
      <td class="nowrap">${can ? html`<button class="btn xs" data-edit="${p.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del="${p.id}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`);
  on(el, 'click', '[data-act=new]', async () => { if (await formModal({ title: 'Thêm chức danh', fields, values: { level: 5, job_group: 'professional' }, onSubmit: (v) => api.post('/admin/positions', v) })) ctx.navigate(ctx.path); });
  on(el, 'click', '[data-edit]', async (e, t) => {
    const p = store.positions.find((x) => x.id === Number(t.dataset.edit));
    if (await formModal({ title: `Sửa: ${p.name}`, fields, values: p, onSubmit: (v) => api.put(`/admin/positions/${p.id}`, v) })) ctx.navigate(ctx.path);
  });
  on(el, 'click', '[data-del]', async (e, t) => {
    if (!(await confirmDialog('Xóa chức danh này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/admin/positions/${t.dataset.del}`); ctx.navigate(ctx.path); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Vai trò & phân quyền
async function rolesTab(el, ctx) {
  const can = store.can('admin.roles.manage');
  const [roles, perms] = await Promise.all([api.get('/admin/roles'), api.get('/admin/permissions')]);
  const byModule = {};
  for (const p of perms) (byModule[p.module_name] = byModule[p.module_name] || []).push(p);
  el.innerHTML = String(html`<div class="row mb"><div class="small muted">Tích chọn để cấp quyền cho vai trò. Vai trò <b>Quản trị hệ thống</b> luôn có toàn quyền. Người dùng có thể mang nhiều vai trò; quyền được cộng dồn.</div>
    ${can ? html`<div class="ml-auto row"><button class="btn" data-act="new">${icon('plus', 'sm')} Thêm vai trò</button><button class="btn primary" data-act="save">${icon('check', 'sm')} Lưu phân quyền</button></div>` : ''}</div>
    <div class="table-wrap" style="max-height:calc(100vh - 260px)"><table class="table perm-matrix"><thead><tr><th>Quyền</th>${roles.map((r) => html`<th title="${r.description || ''}">${r.name}<div class="small" style="text-transform:none">${r.user_count} người ${!r.is_system && can ? html`<a href="#" data-delrole="${r.id}" class="text-danger">xóa</a>` : ''}</div></th>`)}</tr></thead>
    <tbody>${Object.entries(byModule).map(([mod, list]) => html`<tr><td class="mod" colspan="${roles.length + 1}">${mod}</td></tr>
      ${list.map((p) => html`<tr><td>${p.name}<div class="small muted">${p.code}</div></td>${roles.map((r) => html`<td><input type="checkbox" data-role="${r.id}" data-perm="${p.code}"
        ${r.perms.includes('*') || r.perms.includes(p.code) ? raw('checked') : ''} ${!can || r.code === 'admin' ? raw('disabled') : ''}></td>`)}</tr>`)}`)}</tbody></table></div>`);
  on(el, 'click', '[data-act=save]', async () => {
    try {
      for (const r of roles) {
        if (r.code === 'admin') continue;
        const list = $$(`input[data-role="${r.id}"]`, el).filter((i) => i.checked).map((i) => i.dataset.perm);
        await api.put(`/admin/roles/${r.id}`, { perms: list });
      }
      toast('Đã lưu phân quyền. Người dùng cần tải lại trang để áp dụng.', 'success');
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=new]', async () => {
    if (await formModal({
      title: 'Thêm vai trò', fields: [{ name: 'code', label: 'Mã (chữ thường, không dấu)', required: true }, { name: 'name', label: 'Tên vai trò', required: true }, { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 }],
      onSubmit: (v) => api.post('/admin/roles', v),
    })) ctx.navigate(ctx.path);
  });
  on(el, 'click', '[data-delrole]', async (e, t) => {
    e.preventDefault();
    if (!(await confirmDialog('Xóa vai trò này? Người dùng đang mang vai trò sẽ mất các quyền tương ứng.', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/admin/roles/${t.dataset.delrole}`); ctx.navigate(ctx.path); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Cấu hình
async function settingsTab(el, ctx) {
  const can = store.can('admin.settings.manage');
  const [s, roles] = await Promise.all([api.get('/admin/settings'), api.get('/admin/roles')]);
  el.innerHTML = String(html`<div class="card"><div class="card-body" data-form></div>${can ? html`<div class="modal-foot"><button class="btn primary" data-save>${icon('check', 'sm')} Lưu cấu hình</button></div>` : ''}</div>
    <div class="grid c2 mt settings-extra">
      <section class="card"><div class="card-head">${icon('image', 'sm')}<h3>Biểu trưng đơn vị</h3></div><div class="card-body" data-logo></div></section>
      ${can ? html`<section class="card"><div class="card-head">${icon('mail', 'sm')}<h3>Thư điện tử (SMTP)</h3></div><div class="card-body" data-mail></div></section>` : ''}
    </div>`);
  const form = renderFields($('[data-form]', el), [
    { type: 'section', label: 'Thông tin đơn vị' },
    { name: 'org.name', label: 'Tên đơn vị', full: true }, { name: 'org.short_name', label: 'Tên viết tắt' }, { name: 'org.parent', label: 'Cơ quan chủ quản' },
    { name: 'org.app_name', label: 'Tên hệ thống' }, { name: 'org.tax_code', label: 'Mã số thuế' },
    { name: 'org.address', label: 'Địa chỉ', full: true }, { name: 'org.phone', label: 'Điện thoại' }, { name: 'org.email', label: 'Email' },
    { name: 'org.director_user_id', label: 'Giám đốc (người phê duyệt cao nhất)', type: 'user' },
    { type: 'section', label: 'Thời gian làm việc (Nội quy cơ quan – QĐ 14/QĐ-BQLDA-HCTH)' },
    { name: 'work.morning_start', label: 'Sáng bắt đầu', type: 'time' }, { name: 'work.morning_end', label: 'Sáng kết thúc', type: 'time' },
    { name: 'work.afternoon_start', label: 'Chiều bắt đầu', type: 'time' }, { name: 'work.afternoon_end', label: 'Chiều kết thúc', type: 'time' },
    { name: 'work.saturday', label: 'Thứ Bảy', type: 'checkbox', checkLabel: 'Thứ Bảy là ngày làm việc' },
    { type: 'section', label: 'Sao lưu tự động' },
    { name: 'backup.auto', label: 'Tự động', type: 'checkbox', checkLabel: 'Sao lưu tự động mỗi ngày' }, { name: 'backup.time', label: 'Giờ sao lưu', type: 'time' },
    { name: 'backup.keep', label: 'Số bản tự động giữ lại', type: 'number', min: 1, max: 365 },
    { type: 'section', label: 'Bảo mật đăng nhập' },
    { name: 'security.require_2fa_roles', label: 'Bắt buộc xác thực hai lớp cho vai trò', type: 'checks', options: roles.map((r) => ({ value: r.code, label: r.name })),
      help: 'Người mang vai trò được chọn phải bật xác thực hai lớp ngay ở lần dùng kế tiếp mới tiếp tục làm việc được (kể cả chính bạn).' },
    { name: 'security.login_history_days', label: 'Thời gian lưu lịch sử đăng nhập (ngày)', type: 'number', min: 30, max: 3650 },
    { type: 'section', label: 'Thông tin cá nhân của người dùng' },
    { name: 'profile.lock_phone', label: 'Số điện thoại', type: 'checkbox', checkLabel: 'Khóa việc người dùng tự sửa số điện thoại' },
    { name: 'profile.lock_birth_date', label: 'Ngày sinh', type: 'checkbox', checkLabel: 'Khóa việc người dùng tự sửa ngày sinh', help: 'Khi khóa, chỉ bộ phận quản trị nhân sự cập nhật được. Người dùng vẫn tự chọn công khai hoặc riêng tư.' },
    { type: 'section', label: 'Tích hợp API' },
    { name: 'api.rate_per_minute', label: 'Giới hạn lượt gọi API mỗi phút cho một mã', type: 'number', min: 10, max: 5000 },
    { name: 'api.log_days', label: 'Số ngày lưu nhật ký gọi API, gửi webhook', type: 'number', min: 7, max: 3650 },
  ], { ...s, 'security.require_2fa_roles': s['security.require_2fa_roles'] || [], 'security.login_history_days': s['security.login_history_days'] ?? 365,
    'api.rate_per_minute': s['api.rate_per_minute'] ?? 120, 'api.log_days': s['api.log_days'] ?? 90 });
  if (!can) $$('[data-form] input, [data-form] select, [data-form] textarea', el).forEach((i) => { i.disabled = true; });
  const btn = $('[data-save]', el);
  if (btn) btn.addEventListener('click', async () => {
    try { await api.put('/admin/settings', form.getValues()); toast('Đã lưu cấu hình', 'success'); } catch (err) { toastError(err); }
  });
  renderLogoCard($('[data-logo]', el), can);
  if (can) await renderMailCard($('[data-mail]', el));
}

/** Biểu trưng đơn vị: xem, tải ảnh mới, dùng lại mặc định. */
function renderLogoCard(host, can) {
  const url = store.meta.logoUrl || null;
  host.innerHTML = String(html`<div class="logo-preview"><img src="${url || '/img/logo-ban-320.webp'}" alt="Biểu trưng đang dùng" width="88" height="88">
      <div><div class="bold">${url ? 'Đang dùng biểu trưng riêng' : 'Đang dùng biểu trưng mặc định của Ban'}</div>
      <div class="small muted">Hiện ở thanh trên cùng và trang đăng nhập. Ảnh vuông JPG, PNG hoặc WebP, tối đa 1 MB, nên từ 320 x 320 điểm ảnh, nền trong suốt hoặc trắng.</div></div></div>
    ${can ? html`<div class="row wrap mt"><label class="btn sm">${icon('upload', 'sm')} Tải biểu trưng mới<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-logo-file></label>
      ${url ? html`<button class="btn sm ghost" type="button" data-logo-reset>Dùng biểu trưng mặc định</button>` : ''}</div>` : ''}`);
  const apply = (logoUrl) => {
    store.meta.logoUrl = logoUrl || null;
    const img = document.querySelector('.topbar .brand img');
    if (img) img.src = logoUrl || '/img/logo-ban-80.webp';
    renderLogoCard(host, can);
  };
  const file = $('[data-logo-file]', host);
  if (file) file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    try {
      const fd = new FormData(); fd.append('file', f);
      const r = await api('/admin/logo', { method: 'POST', form: fd });
      apply(r.logoUrl); toast('Đã thay biểu trưng', 'success');
    } catch (err) { toastError(err); }
  });
  const reset = $('[data-logo-reset]', host);
  if (reset) reset.addEventListener('click', async () => {
    if (!(await confirmDialog('Dùng lại biểu trưng mặc định của Ban?', { okText: 'Dùng mặc định' }))) return;
    try { await api.del('/admin/logo'); apply(null); toast('Đã dùng lại biểu trưng mặc định', 'success'); } catch (err) { toastError(err); }
  });
}

/** Máy chủ thư SMTP: mật khẩu không bao giờ hiện lại, chỉ báo "đã đặt". */
async function renderMailCard(host) {
  const cfg = await api.get('/admin/mail');
  host.innerHTML = String(html`<div class="row wrap mb">${cfg.configured ? badge('Đã cấu hình', 'green') : badge('Chưa cấu hình, hệ thống chưa gửi email', 'gray')}
      ${cfg.pass_set ? badge('Mật khẩu SMTP đã đặt', 'blue') : ''}${cfg.transport === 'file' ? badge('Chế độ kiểm thử: thư ghi ra tệp, không gửi thật', 'orange') : ''}</div>
    <div data-mail-form></div>
    <div class="small muted mt">Hàng đợi: ${cfg.stats.pending} thư chờ gửi, ${cfg.stats.failed} thư lỗi, ${cfg.stats.sent24h} thư đã gửi trong 24 giờ.</div>
    ${cfg.stats.last_error ? html`<div class="small text-danger">Lỗi gần nhất: ${cfg.stats.last_error}</div>` : ''}
    <div class="row wrap mt"><button class="btn primary" type="button" data-mail-save>${icon('check', 'sm')} Lưu cấu hình thư</button>
      <button class="btn" type="button" data-mail-test ${cfg.configured ? '' : raw('disabled')}>${icon('send', 'sm')} Gửi thư thử</button>
      ${cfg.pass_set ? html`<button class="btn ghost" type="button" data-mail-clearpass>Xóa mật khẩu đã lưu</button>` : ''}
      ${cfg.stats.failed ? html`<button class="btn ghost" type="button" data-mail-retry>${icon('refresh', 'sm')} Gửi lại thư lỗi</button>` : ''}</div>
    <p class="small muted mt">Để trống máy chủ SMTP rồi lưu để tắt gửi email. Khi đã cấu hình, người dùng chọn được loại thông báo nhận qua email và dùng được chức năng quên mật khẩu.</p>`);
  const form = renderFields($('[data-mail-form]', host), [
    { name: 'host', label: 'Máy chủ SMTP', placeholder: 'VD: smtp.tphcm.gov.vn' },
    { name: 'port', label: 'Cổng', type: 'number', min: 1, max: 65535 },
    { name: 'secure', label: 'Bảo mật kết nối', type: 'select', required: true, options: [
      { value: 'tls', label: 'SSL/TLS (thường dùng cổng 465)' }, { value: 'starttls', label: 'STARTTLS (thường dùng cổng 587)' },
      { value: 'none', label: 'Không mã hóa (chỉ trong mạng nội bộ)' }] },
    { name: 'user', label: 'Tài khoản SMTP', autocomplete: 'off' },
    { name: 'pass', label: 'Mật khẩu SMTP', type: 'password', autocomplete: 'new-password', placeholder: cfg.pass_set ? 'Đã đặt, để trống nếu giữ nguyên' : 'Chưa đặt', help: 'Mật khẩu đã lưu không bao giờ hiển thị lại.' },
    { name: 'from_addr', label: 'Địa chỉ người gửi', type: 'email', placeholder: 'Để trống nếu trùng tài khoản SMTP' },
    { name: 'from_name', label: 'Tên người gửi', placeholder: store.meta.orgShort || '' },
    { name: 'app_url', label: 'Địa chỉ truy cập hệ thống', full: true, help: 'Dùng làm liên kết trong email (thông báo, đặt lại mật khẩu), VD: https://qlda.binhquoi.gov.vn' },
  ], { ...cfg, pass: '', port: cfg.port || 587, app_url: cfg.app_url || location.origin });
  const done = async (msg) => {
    const m = await api.get('/meta').catch(() => null);
    if (m) store.meta.mailEnabled = !!m.mailEnabled;
    if (msg) toast(msg, 'success');
    await renderMailCard(host);
  };
  $('[data-mail-save]', host).addEventListener('click', async () => {
    const v = form.getValues();
    if (!v.pass) delete v.pass;
    try { await api.put('/admin/mail', v); await done('Đã lưu cấu hình thư'); } catch (err) { toastError(err); }
  });
  $('[data-mail-test]', host).addEventListener('click', async () => {
    const to = await promptDialog({ title: 'Gửi thư thử', label: 'Gửi tới địa chỉ email', value: store.me.email || '', required: true, type: 'email', okText: 'Gửi thư thử' });
    if (!to) return;
    try { const r = await api.post('/admin/mail/test', { to }); toast(r.transport === 'file' ? `Đã tạo thư thử tới ${to} (chế độ ghi ra tệp)` : `Đã gửi thư thử tới ${to}`, 'success'); await done(); } catch (err) { toastError(err); }
  });
  const clear = $('[data-mail-clearpass]', host);
  if (clear) clear.addEventListener('click', async () => {
    if (!(await confirmDialog('Xóa mật khẩu SMTP đã lưu? Gửi email sẽ lỗi nếu máy chủ thư yêu cầu đăng nhập.', { danger: true, okText: 'Xóa mật khẩu' }))) return;
    try { await api.put('/admin/mail', { clear_pass: true }); await done('Đã xóa mật khẩu SMTP'); } catch (err) { toastError(err); }
  });
  const retry = $('[data-mail-retry]', host);
  if (retry) retry.addEventListener('click', async () => {
    try { const r = await api.post('/admin/mail/retry'); await done(`Đã xếp lại ${r.retried} thư vào hàng đợi`); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Ngày lễ
async function holidaysTab(el, ctx) {
  const can = store.can('admin.settings.manage');
  const year = Number(ctx.query.year) || new Date().getFullYear();
  const rows = await api.get('/admin/holidays', { year });
  el.innerHTML = String(html`<div class="filters"><select data-year>${[year - 1, year, year + 1, year + 2].map((y) => html`<option ${y === year ? raw('selected') : ''}>${y}</option>`)}</select>
    <span class="small muted">Ngày nghỉ lễ, Tết, nghỉ bù — dùng để tính ngày làm việc, hạn xử lý, ngày nghỉ phép. Cập nhật theo thông báo hằng năm.</span>
    ${can ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Thêm ngày nghỉ</button>` : ''}</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Ngày</th><th>Thứ</th><th>Tên ngày nghỉ</th><th></th></tr></thead>
    <tbody>${rows.length ? rows.map((h) => html`<tr><td>${fmtDate(h.date)}</td><td>${['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(h.date).getDay()]}</td><td>${h.name}</td><td>${can ? html`<button class="btn xs ghost" data-del="${h.id}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`) : html`<tr><td colspan="4" class="muted">Chưa có ngày nghỉ</td></tr>`}</tbody></table></div>`);
  $('[data-year]', el).addEventListener('change', (e) => ctx.setQuery({ year: e.target.value }, { replace: true }));
  on(el, 'click', '[data-act=new]', async () => {
    if (await formModal({ title: 'Thêm ngày nghỉ', size: 'sm', fields: [{ name: 'date', label: 'Ngày', type: 'date', required: true, full: true }, { name: 'name', label: 'Tên', required: true, full: true, placeholder: 'VD: Tết Nguyên đán, Nghỉ bù Giỗ Tổ…' }], onSubmit: (v) => api.post('/admin/holidays', v) })) ctx.navigate(ctx.path + qs(ctx.query));
  });
  on(el, 'click', '[data-del]', async (e, t) => { await api.del(`/admin/holidays/${t.dataset.del}`); ctx.navigate(ctx.path + qs(ctx.query)); });
}

// ------------------------------------------------------------------ Nhật ký
async function auditTab(el, ctx) {
  const q = ctx.query; const page = Number(q.page) || 1;
  const params = { user_id: q.user_id, entity: q.entity, action: q.action, from: q.from, to: q.to, q: q.q };
  const data = await api.get('/admin/audit', { ...params, page, size: 50 });
  el.innerHTML = String(html`<div class="filters">
      <input type="search" placeholder="Tìm nội dung" value="${q.q || ''}" data-f="q">
      <select data-f="user_id"><option value="">Mọi người dùng</option>${store.users.map((u) => html`<option value="${u.id}" ${String(u.id) === q.user_id ? raw('selected') : ''}>${u.full_name}</option>`)}</select>
      <input type="text" placeholder="Hành động (VD: auth, task)" value="${q.action || ''}" data-f="action" style="min-width:160px">
      <input type="date" value="${q.from || ''}" data-f="from"> <input type="date" value="${q.to || ''}" data-f="to">
      <button class="btn ml-auto" data-act="csv">${icon('download', 'sm')} Xuất CSV</button></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Nội dung</th><th>IP</th></tr></thead>
    <tbody>${data.items.map((a) => html`<tr class="clickable" data-aid="${a.id}"><td class="nowrap small">${fmtDateTime(a.created_at)}</td><td>${a.user_name || html`<span class="muted">—</span>`}</td>
      <td><code class="small">${a.action}</code>${a.entity ? html`<div class="small muted">${a.entity}${a.entity_id ? ` #${a.entity_id}` : ''}</div>` : ''}</td><td>${a.summary || ''}</td><td class="small muted">${a.ip || ''}</td></tr>`)}</tbody></table></div>
    <div data-pager>${pager({ page, size: 50, total: data.total })}</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => {
    const patch = { page: '' }; $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.value; }); ctx.setQuery(patch, { replace: true });
  }));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-act=csv]', () => download(`/api/admin/audit${qs({ ...params, format: 'csv' })}`));
  on(el, 'click', '[data-aid]', async (e, t) => {
    const a = await api.get(`/admin/audit/${t.dataset.aid}`);
    let pretty = a.data; try { pretty = JSON.stringify(JSON.parse(a.data), null, 2); } catch (_) { /* giữ nguyên */ }
    modal({ title: 'Chi tiết nhật ký', size: 'lg', body: html`<div class="detail-grid mb"><div class="k">Thời gian</div><div>${fmtDateTime(a.created_at)}</div><div class="k">Hành động</div><div>${a.action}</div><div class="k">Đối tượng</div><div>${a.entity || ''} ${a.entity_id || ''}</div><div class="k">Nội dung</div><div>${a.summary || ''}</div><div class="k">IP</div><div>${a.ip || ''}</div></div>
      ${pretty ? html`<pre class="card card-body small" style="overflow:auto;max-height:50vh">${pretty}</pre>` : ''}`, footer: html`<button class="btn" data-close>Đóng</button>` });
  });
}

// ------------------------------------------------------------------ Lịch sử đăng nhập
async function loginsTab(el, ctx) {
  const q = ctx.query; const page = Number(q.page) || 1;
  const params = { user_id: q.user_id, success: q.success, from: q.from, to: q.to, ip: q.ip, q: q.q };
  const data = await api.get('/admin/login-history', { ...params, page, size: 50 });
  const sel = (v, cur) => (String(v) === String(cur ?? '') ? raw('selected') : '');
  el.innerHTML = String(html`<div class="filters">
      <input type="search" placeholder="Tên đăng nhập hoặc họ tên" value="${q.q || ''}" data-f="q">
      <select data-f="user_id"><option value="">Mọi người dùng</option>${store.users.map((u) => html`<option value="${u.id}" ${sel(u.id, q.user_id)}>${u.full_name}</option>`)}</select>
      <select data-f="success"><option value="">Mọi kết quả</option><option value="1" ${sel(1, q.success)}>Thành công</option><option value="0" ${sel(0, q.success)}>Thất bại</option></select>
      <input type="text" placeholder="Địa chỉ IP" value="${q.ip || ''}" data-f="ip" style="min-width:140px">
      <input type="date" value="${q.from || ''}" data-f="from" aria-label="Từ ngày"> <input type="date" value="${q.to || ''}" data-f="to" aria-label="Đến ngày">
      <button class="btn ml-auto" data-act="csv">${icon('download', 'sm')} Xuất CSV</button></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Thời gian</th><th>Tài khoản</th><th>Kết quả</th><th>Phương thức</th><th>IP</th><th>Trình duyệt</th></tr></thead>
    <tbody>${data.items.length ? data.items.map((h) => html`<tr><td class="nowrap small">${fmtDateTime(h.created_at)}</td>
      <td>${h.user_id && store.user(h.user_id) ? userCell(h.user_id, '@' + (h.username || '')) : html`<span>${h.full_name || ''}</span> <span class="muted small">@${h.username || '?'}</span>`}</td>
      <td>${h.success ? badge('Thành công', 'green') : badge('Thất bại', 'red')}${h.reason ? html`<div class="small muted">${h.reason}</div>` : ''}</td>
      <td class="small">${LOGIN_METHODS[h.method] || h.method || ''}</td><td class="small nowrap">${h.ip || ''}</td><td class="small">${h.browser || ''}</td></tr>`)
    : html`<tr><td colspan="6" class="muted">Không có bản ghi phù hợp</td></tr>`}</tbody></table></div>
    <div data-pager>${pager({ page, size: 50, total: data.total })}</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => {
    const patch = { page: '' }; $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.value; }); ctx.setQuery(patch, { replace: true });
  }));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-act=csv]', () => download(`/api/admin/login-history${qs({ ...params, format: 'csv' })}`));
}

// ------------------------------------------------------------------ Phiên đăng nhập
async function sessionsTab(el, ctx) {
  const rows = await api.get('/admin/sessions');
  el.innerHTML = String(html`<div class="small muted mb">Các phiên đăng nhập còn hiệu lực. Thu hồi phiên để buộc người dùng đăng nhập lại (VD: khi nghi ngờ lộ mật khẩu, máy tính bị mất).</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Người dùng</th><th>Bắt đầu</th><th>Hoạt động gần nhất</th><th>Hết hạn</th><th>IP / Trình duyệt</th><th></th></tr></thead>
    <tbody>${rows.map((s) => html`<tr><td>${userCell(s.user_id)}${s.current ? badge('Phiên hiện tại', 'green') : ''}</td><td class="small">${fmtDateTime(s.created_at)}</td><td class="small">${fmtDateTime(s.last_seen_at)}</td><td class="small">${fmtDateTime(s.expires_at)}</td>
      <td class="small"><div>${s.ip}</div><div class="muted ellipsis" style="max-width:320px">${s.user_agent}</div></td><td>${s.current ? '' : html`<button class="btn xs danger" data-revoke="${s.id}">Thu hồi</button>`}</td></tr>`)}</tbody></table></div>`);
  on(el, 'click', '[data-revoke]', async (e, t) => { await api.del(`/admin/sessions/${t.dataset.revoke}`); toast('Đã thu hồi phiên', 'success'); ctx.navigate(ctx.path); });
}

// ------------------------------------------------------------------ Sao lưu
async function backupsTab(el, ctx) {
  const { items, jobs } = await api.get('/admin/backups');
  const KIND = { manual: ['Thủ công', 'blue'], auto: ['Tự động', 'green'], 'pre-restore': ['Trước phục hồi', 'orange'] };
  el.innerHTML = String(html`<div class="grid side"><div>
      <div class="row mb"><h3 class="mt0">Các bản sao lưu</h3><button class="btn primary ml-auto" data-act="create">${icon('database', 'sm')} Sao lưu ngay</button></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Tên bản sao lưu</th><th>Loại</th><th>Thời điểm</th><th class="num">Dung lượng</th><th></th></tr></thead>
      <tbody>${items.length ? items.map((b) => html`<tr><td><code class="small">${b.name}</code>${b.note ? html`<div class="small muted">${b.note}</div>` : ''}</td><td>${badge(...(KIND[b.kind] || [b.kind, 'gray']))}</td>
        <td class="small">${fmtDateTime(b.created_at)}</td><td class="num small">${fmtSize(b.size)}</td>
        <td class="nowrap"><button class="btn xs" data-dl="${b.name}" title="Tải tệp CSDL">${icon('download', 'sm')}</button>
          ${store.can('*') ? html`<button class="btn xs warning" data-restore="${b.name}">${icon('refresh', 'sm')} Phục hồi</button>` : ''}
          <button class="btn xs ghost" data-del="${b.name}">${icon('trash', 'sm')}</button></td></tr>`) : html`<tr><td colspan="5" class="muted">Chưa có bản sao lưu</td></tr>`}</tbody></table></div></div>
    <div class="card card-body"><h3>Hướng dẫn</h3><ul class="small" style="padding-left:18px">
      <li>Mỗi bản sao lưu gồm toàn bộ cơ sở dữ liệu và tệp đính kèm, lưu trong thư mục <code>data/backups</code> của máy chủ.</li>
      <li>Nên sao chép định kỳ thư mục sao lưu sang ổ đĩa/thiết bị khác (ổ mạng, ổ cứng ngoài) để phòng sự cố phần cứng.</li>
      <li>Phục hồi sẽ thay toàn bộ dữ liệu hiện tại; hệ thống tự tạo một bản sao lưu “Trước phục hồi” để có thể quay lại.</li>
      <li>Cấu hình giờ sao lưu tự động tại thẻ <a href="#/admin/settings">Cấu hình</a>.</li></ul>
      <h3 class="mt">Tác vụ tự động</h3><div class="small">${jobs.map((j) => html`<div>• <code>${j.name}</code> ${j.kind === 'daily' ? `hằng ngày lúc ${j.at}` : `mỗi ${Math.round(j.ms / 60000)} phút`}</div>`)}</div></div></div>`);
  on(el, 'click', '[data-act=create]', async (e, t) => {
    const note = await promptDialog({ title: 'Tạo bản sao lưu', label: 'Ghi chú (không bắt buộc)', okText: 'Sao lưu' });
    if (note === null) return;
    t.disabled = true;
    try { const b = await api.post('/admin/backups', { note }); toast(`Đã sao lưu: ${b.name}`, 'success'); ctx.navigate(ctx.path); } catch (err) { toastError(err); t.disabled = false; }
  });
  on(el, 'click', '[data-dl]', (e, t) => download(`/api/admin/backups/${encodeURIComponent(t.dataset.dl)}/download`));
  on(el, 'click', '[data-del]', async (e, t) => {
    if (!(await confirmDialog(`Xóa bản sao lưu ${t.dataset.del}?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/admin/backups/${encodeURIComponent(t.dataset.del)}`); ctx.navigate(ctx.path); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-restore]', async (e, t) => {
    const v = await promptDialog({ title: 'Phục hồi dữ liệu', label: `Toàn bộ dữ liệu hiện tại sẽ được thay bằng bản ${t.dataset.restore}. Gõ PHUC HOI để xác nhận.`, required: true, okText: 'Phục hồi' });
    if (v === null) return;
    try { const r = await api.post(`/admin/backups/${encodeURIComponent(t.dataset.restore)}/restore`, { confirm: v }); toast(`Đã phục hồi. Bản an toàn: ${r.safetyBackup}`, 'success'); setTimeout(() => location.reload(), 1500); } catch (err) { toastError(err); }
  });
}

const RENDER = { users: usersTab, departments: departmentsTab, positions: positionsTab, roles: rolesTab, settings: settingsTab, holidays: holidaysTab, audit: auditTab, logins: loginsTab, sessions: sessionsTab, backups: backupsTab };

async function adminPage(el, ctx) {
  const avail = TABS.filter((t) => (t.perms || [t.perm]).some((p) => store.can(p)));
  const tab = avail.find((t) => t.key === ctx.params.tab) ? ctx.params.tab : (avail[0] || {}).key;
  ctx.setTitle('Quản trị hệ thống');
  el.innerHTML = String(html`${pageHead({ title: 'Quản trị hệ thống', sub: 'Tài khoản, cơ cấu tổ chức, phân quyền, cấu hình, nhật ký và sao lưu' })}
    ${tabs(avail.map((t) => ({ ...t, href: `#/admin/${t.key}` })), tab)}<div data-tab></div>`);
  if (!tab) { $('[data-tab]', el).innerHTML = String(empty('Bạn không có quyền quản trị')); return; }
  await RENDER[tab]($('[data-tab]', el), ctx);
}

export default { routes: [{ path: '/admin/:tab?', render: adminPage }] };
