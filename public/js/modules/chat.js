// Giao diện module TIN NHẮN NỘI BỘ (tương đương Base Message):
//  - Trang /chat: cột trái danh sách hội thoại (tìm, lọc, Nhắn tin mới, Tạo nhóm), cột phải khung tin nhắn.
//  - /chat/admin: quản lý kênh (quyền chat.manage_all) — chỉ danh sách & thành viên, không xem nội dung.
//  - onShell: nút chat nổi góc dưới phải (huy hiệu số chưa đọc) → danh sách nhanh + cửa sổ chat nhỏ; huy hiệu ở mục "Tin nhắn".
// Nội dung tin nhắn luôn hiển thị qua textToHtml (tự thoát ký tự) — không chèn HTML do người dùng nhập.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, $, on, el, icon, avatar, avatars, badge, fmtDate, fmtTime, fmtDateTime, textToHtml, toast, toastError, formModal,
  confirmDialog, promptDialog, modal, dropdownMenu, empty, loading, unaccent, debounce, fmtSize, copyText, pageHead, parseDate,
  todayStr, addDays, WEEKDAYS,
} from '../core/ui.js';
import { fileLink, simpleTable } from '../core/components.js';

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '✅'];
const COLORS = ['#2F5D8A', '#1F6F78', '#2E7D4F', '#A77B12', '#A8191E', '#5B4B8A', '#0891b2', '#db2777', '#4f46e5', '#65a30d'];
const AUTO = { org: 'Toàn cơ quan', dept: 'Theo phòng ban', roles: 'Theo vai trò' };
const ROLE_OPTS = [
  { value: 'director', label: 'Ban Giám đốc' }, { value: 'manager', label: 'Trưởng/Phó phòng' }, { value: 'hr', label: 'Tổ chức – Nhân sự' },
  { value: 'clerk', label: 'Văn thư' }, { value: 'staff', label: 'Viên chức – Người lao động' },
];
const IMG = /^image\/(png|jpe?g|gif|webp|bmp)$/i;
const meId = () => (store.me ? store.me.id : 0);
const canManageAll = () => store.can('chat.manage_all');
const roleLabel = (code) => (ROLE_OPTS.find((r) => r.value === code) || { label: code }).label;

// ------------------------------------------------------------------ Kênh sự kiện thời gian thực (window 'qtdh:chat')
const subs = new Set();
/** Đăng ký nhận sự kiện; host bị gỡ khỏi trang thì tự hủy đăng ký. */
function subscribe(host, fn) {
  const s = { host, fn, born: Date.now(), seen: false };
  subs.add(s);
  return () => subs.delete(s);
}
window.addEventListener('qtdh:chat', (e) => {
  const d = e.detail || {};
  for (const s of [...subs]) {
    if (s.host) {
      if (s.host.isConnected) s.seen = true;
      else if (s.seen || Date.now() - s.born > 15000) { subs.delete(s); continue; }
    }
    try { s.fn(d.type, d.data || {}); } catch (err) { console.warn('[chat]', err); }
  }
});

// ------------------------------------------------------------------ Trạng thái dùng chung
const S = { unread: 0, convs: [], fab: null, panel: null, panelView: null, views: new Set() };

const refreshUnread = debounce(async () => {
  if (!store.me) return;
  try { const r = await api.get('/chat/unread'); S.unread = r.unread || 0; paintBadges(); } catch (_) { /* bỏ qua */ }
}, 250);

function paintBadges() {
  const n = S.unread; const txt = n > 99 ? '99+' : String(n);
  const dot = S.fab && $('[data-chat-count]', S.fab);
  if (dot) { dot.style.display = n ? '' : 'none'; dot.textContent = txt; }
  const navA = document.querySelector('.sidebar a.nav-item[href="#/chat"]');
  if (navA) {
    let b = $('[data-chat-navbadge]', navA);
    if (!b) { b = el(html`<span class="badge red" data-chat-navbadge style="margin-left:auto"></span>`); navA.appendChild(b); }
    b.style.display = n ? '' : 'none'; b.textContent = txt;
  }
}
/** Đọc hội thoại xong, máy chủ đánh dấu thông báo chuông của hội thoại đó là đã đọc → cập nhật chấm đỏ chuông. */
async function refreshNotifDot() {
  const dot = document.querySelector('[data-notif-count]');
  if (!dot) return;
  try { const { unread } = await api.get('/notifications/count'); dot.hidden = !unread; dot.textContent = unread > 99 ? '99+' : unread; } catch (_) { /* bỏ qua */ }
}
async function loadConvs() { S.convs = await api.get('/chat/conversations'); return S.convs; }
function isConvVisible(cid) {
  if (document.visibilityState !== 'visible') return false;
  for (const v of S.views) if (v.cid === cid && v.isShown()) return true;
  return false;
}

// ------------------------------------------------------------------ Tiện ích hiển thị
const cleanName = (n) => String(n || '').replace(/^\s*\d+\s*[.)]\s*/, '').trim() || String(n || '?');
const shortName = (name) => { const p = String(name || '').trim().split(/\s+/); return p.length > 1 ? p.slice(-2).join(' ') : p[0]; };
const dayKey = (s) => String(s || '').slice(0, 10);
function dayLabel(s) {
  const k = dayKey(s); const t = todayStr();
  if (k === t) return 'Hôm nay';
  if (k === addDays(t, -1)) return 'Hôm qua';
  const d = parseDate(k);
  return d ? `${WEEKDAYS[d.getDay()]}, ${fmtDate(k)}` : k;
}
function shortTime(s) {
  if (!s) return '';
  const k = dayKey(s); const t = todayStr();
  if (k === t) return fmtTime(s);
  if (k.slice(0, 4) === t.slice(0, 4)) return `${k.slice(8, 10)}/${k.slice(5, 7)}`;
  return fmtDate(s);
}
const minutesBetween = (a, b) => { const x = parseDate(a); const y = parseDate(b); return x && y ? (y - x) / 60000 : 1e9; };
function onlineWrap(av, online) {
  if (!online) return av;
  return html`<span style="position:relative;display:inline-flex;flex:none">${av}<span title="Đang trực tuyến" style="position:absolute;right:-1px;bottom:-1px;width:10px;height:10px;border-radius:50%;background:var(--success);border:2px solid var(--surface)"></span></span>`;
}
function convAvatar(c, size = '') {
  if (c.kind === 'direct') {
    const p = c.partner || { full_name: c.name };
    return onlineWrap(avatar({ full_name: p.full_name, avatar_color: p.avatar_color }, size), p.online);
  }
  return avatar({ full_name: cleanName(c.name), avatar_color: c.color }, size);
}
function lastPreview(c) {
  const lm = c.last_message;
  if (!lm) return c.description || 'Chưa có tin nhắn';
  if (lm.kind === 'system') return lm.body || '';
  const who = lm.user_id === meId() ? 'Bạn: ' : (c.kind === 'group' && lm.user_name ? `${shortName(lm.user_name)}: ` : '');
  if (lm.recalled) return `${who}Tin nhắn đã được thu hồi`;
  return who + (lm.body ? lm.body.replace(/\s+/g, ' ') : (lm.has_files ? '[Tệp đính kèm]' : ''));
}
const autoText = (c) => (c.auto_scope ? `${AUTO[c.auto_scope] || c.auto_scope}${c.department_name ? `: ${c.department_name}` : ''}${c.auto_scope === 'roles' ? `: ${(Array.isArray(c.auto_roles) ? c.auto_roles : String(c.auto_roles || '').split(',')).filter(Boolean).map(roleLabel).join(', ')}` : ''}` : '');
const reactNames = (r) => r.user_ids.map((id) => (store.user(id) || {}).full_name || `#${id}`).join(', ');

function quoteHtml(r) {
  return html`<div class="event gray" data-jump="${r.id}" title="Xem tin nhắn gốc" style="margin:3px 0 4px;max-width:60ch">
    <div class="small bold">${icon('undo', 'sm')} ${r.user_name}</div>
    <div class="small ellipsis">${r.recalled ? 'Tin nhắn đã được thu hồi' : (r.body || (r.has_files ? '[Tệp đính kèm]' : ''))}</div></div>`;
}
function filesHtml(files) {
  if (!files || !files.length) return '';
  const imgs = files.filter((f) => IMG.test(f.mime || ''));
  const others = files.filter((f) => !IMG.test(f.mime || ''));
  return html`${imgs.length ? html`<div class="row wrap" style="gap:6px;margin-top:4px">${imgs.map((f) => html`<a href="/api/files/${f.id}?inline=1" target="_blank" rel="noopener" title="${f.original_name}"><img src="/api/files/${f.id}?inline=1" alt="${f.original_name}" loading="lazy" style="display:block;max-width:min(260px,100%);max-height:200px;border-radius:6px;border:1px solid var(--border)"></a>`)}</div>` : ''}
    ${others.length ? html`<div class="files-list" style="margin-top:4px;max-width:440px">${others.map(fileLink)}</div>` : ''}`;
}
function searchResults(rows, withConv) {
  if (!rows.length) return empty('Không tìm thấy tin nhắn phù hợp', 'search');
  return html`<div class="list">${rows.map((r) => html`<div class="list-item" data-hit="${r.id}" data-hitconv="${r.conversation_id}" style="cursor:pointer;align-items:flex-start">
    ${avatar({ full_name: r.user_name, avatar_color: r.avatar_color })}
    <div class="grow"><div class="small"><b>${r.user_name || ''}</b>${withConv ? html` <span class="muted">trong</span> <b>${r.conversation_name}</b>` : ''} <span class="muted">· ${fmtDateTime(r.created_at)}</span></div>
      <div class="pre small">${r.body}</div></div></div>`)}</div>`;
}
/** Khung chat chiếm hết chiều cao còn lại của vùng nội dung (lề dưới 16px, không làm vùng nội dung cuộn). */
function fitHeight(card) {
  const fit = () => {
    if (!card.isConnected) return;
    const content = card.closest('.content');
    const pb = content ? parseFloat(getComputedStyle(content).paddingBottom) || 0 : 0;
    const top = card.getBoundingClientRect().top;
    card.style.marginBottom = `${-Math.max(0, pb - 16)}px`;
    card.style.height = `${Math.max(420, Math.floor(window.innerHeight - top - 16))}px`;
  };
  const onResize = () => { if (!card.isConnected) { window.removeEventListener('resize', onResize); return; } fit(); };
  requestAnimationFrame(fit); setTimeout(fit, 80);
  window.addEventListener('resize', onResize);
}

// ------------------------------------------------------------------ Hộp thoại dùng chung
async function startDirect(userId) {
  const r = await api.post('/chat/direct', { user_id: userId });
  return r.id;
}
async function openNewDirect(onOpen) {
  const r = await formModal({
    title: 'Nhắn tin mới', size: 'sm', submitText: 'Bắt đầu trò chuyện',
    fields: [{ name: 'user_id', label: 'Người nhận', type: 'user', required: true, full: true, filter: (u) => u.id !== meId() && u.status === 'active' }],
    onSubmit: async (v) => api.post('/chat/direct', { user_id: v.user_id }),
  });
  if (r && r.id) { if (onOpen) onOpen(r.id); else location.hash = `/chat/${r.id}`; }
}

/** Tạo / sửa nhóm-kênh. Trả về chi tiết hội thoại (hoặc null khi hủy). */
async function openGroupForm({ conv = null } = {}) {
  const manageAll = canManageAll();
  const managed = (store.me && store.me.managedDeptIds) || [];
  const deptOpts = store.depts.filter((d) => manageAll || managed.includes(d.id)).map((d) => ({ value: d.id, label: d.name }));
  const scopeOpts = [
    deptOpts.length && { value: 'dept', label: 'Theo phòng ban (tự đồng bộ)' },
    manageAll && { value: 'org', label: 'Toàn cơ quan (tự đồng bộ)' },
    manageAll && { value: 'roles', label: 'Theo vai trò (tự đồng bộ)' },
  ].filter(Boolean);
  if (conv && conv.auto_scope && !scopeOpts.some((o) => o.value === conv.auto_scope)) scopeOpts.push({ value: conv.auto_scope, label: AUTO[conv.auto_scope] });
  if (conv && conv.department_id && !deptOpts.some((o) => o.value === conv.department_id)) deptOpts.push({ value: conv.department_id, label: conv.department_name || `#${conv.department_id}` });
  const withAuto = scopeOpts.length > 0;
  const fields = [
    { name: 'name', label: conv ? 'Tên nhóm/kênh' : 'Tên nhóm/kênh', required: true, full: true, placeholder: 'VD: 4. Báo cáo giao nhận hồ sơ P.KTHT', maxlength: 150 },
    { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2, full: true, placeholder: 'Mục đích, phạm vi trao đổi của kênh' },
    { name: 'color', label: 'Màu ảnh đại diện', type: 'color' },
    { name: 'admin_only_post', label: 'Quyền đăng tin', type: 'checkbox', checkLabel: 'Chỉ quản trị kênh được đăng (kênh thông báo)' },
    !conv && { name: 'member_ids', label: 'Thành viên', type: 'users', help: 'Bạn là quản trị nhóm. Có thể thêm thành viên sau.', filter: (u) => u.id !== meId() && u.username !== 'admin' },
    withAuto && { name: 'sec_auto', label: 'Thành viên tự động', type: 'section' },
    withAuto && { name: 'auto_scope', label: 'Đồng bộ thành viên', type: 'select', options: scopeOpts, placeholder: 'Không — chọn thành viên thủ công', full: true },
    withAuto && { name: 'department_id', label: 'Phòng ban', type: 'select', numeric: true, options: deptOpts, validate: (v, all) => (all.auto_scope === 'dept' && !v ? 'Chọn phòng ban' : '') },
    withAuto && { name: 'include_subdepts', label: 'Phạm vi', type: 'checkbox', checkLabel: 'Gồm cả tổ/phòng trực thuộc' },
    withAuto && { name: 'auto_roles', label: 'Vai trò', type: 'checks', options: ROLE_OPTS, validate: (v, all) => (all.auto_scope === 'roles' && !(v || []).length ? 'Chọn ít nhất một vai trò' : '') },
  ].filter(Boolean);
  const values = conv
    ? { name: conv.name, description: conv.description || '', color: conv.color || COLORS[0], admin_only_post: conv.admin_only_post, auto_scope: conv.auto_scope || '', department_id: conv.department_id, include_subdepts: conv.include_subdepts, auto_roles: conv.auto_roles || [] }
    : { color: COLORS[Math.floor(Math.random() * COLORS.length)], include_subdepts: true, auto_roles: ['director', 'manager'] };
  return formModal({
    title: conv ? 'Sửa thông tin nhóm/kênh' : 'Tạo nhóm / kênh', size: 'lg', fields, values, submitText: conv ? 'Lưu' : 'Tạo',
    intro: conv ? null : html`<div class="small muted">Nhóm thường dùng cho trao đổi công việc. Kênh tự đồng bộ thành viên theo phòng ban/toàn cơ quan/vai trò (VD: “8. P. Hành chính - Tổng hợp”).</div>`,
    onChange: (v, form) => {
      if (!withAuto) return;
      form.show('department_id', v.auto_scope === 'dept');
      form.show('include_subdepts', v.auto_scope === 'dept');
      form.show('auto_roles', v.auto_scope === 'roles');
    },
    onSubmit: async (v) => {
      const body = { name: v.name, description: v.description, color: v.color, admin_only_post: !!v.admin_only_post };
      if (withAuto) {
        body.auto_scope = v.auto_scope || null;
        body.department_id = v.auto_scope === 'dept' ? v.department_id : null;
        body.include_subdepts = !!v.include_subdepts;
        body.auto_roles = v.auto_scope === 'roles' ? (v.auto_roles || []) : [];
      }
      if (conv) { const r = await api.put(`/chat/conversations/${conv.id}`, body); toast('Đã lưu', 'success'); return r; }
      body.member_ids = v.member_ids || [];
      const r = await api.post('/chat/conversations', body);
      toast(`Đã tạo “${r.name}”`, 'success');
      return r;
    },
  });
}

/** Thông tin hội thoại + thành viên (dùng cho thành viên và cho quản trị chat.manage_all). */
async function openConvInfo(cid, { onChanged, onGone } = {}) {
  const m = modal({ title: 'Thông tin hội thoại', size: 'lg', body: loading(), footer: html`<button class="btn" data-close>Đóng</button>` });
  let c = null; let filter = '';
  const changed = () => { if (onChanged) onChanged(); };
  function memberRows() {
    const nq = unaccent(filter.trim());
    const rows = c.members.filter((u) => !nq || unaccent(`${u.full_name} ${u.username} ${u.department_name || ''}`).includes(nq));
    if (!rows.length) return html`<div class="muted small" style="padding:10px">Không có thành viên phù hợp</div>`;
    return html`${rows.map((u) => html`<div class="list-item" style="padding:8px 12px">${onlineWrap(avatar({ full_name: u.full_name, avatar_color: u.avatar_color }), u.online)}
      <div class="grow"><div class="ellipsis"><b>${u.full_name}</b> <span class="small muted">@${u.username}</span></div>
        <div class="small muted ellipsis">${[u.title, u.department_name].filter(Boolean).join(', ')}</div></div>
      ${u.role === 'admin' ? badge('Quản trị kênh', 'violet') : ''}${u.source !== 'manual' ? badge('Tự động', 'gray') : ''}
      ${u.user_id !== meId() ? html`<button class="btn xs ghost" data-dm="${u.user_id}" title="Nhắn tin riêng">${icon('message', 'sm')}</button>` : ''}
      ${c.perms.manage && u.user_id !== meId() ? html`<button class="btn xs ghost" data-mact="${u.user_id}" title="Tác vụ">${icon('more', 'sm')}</button>` : ''}</div>`)}`;
  }
  function render() {
    if (c.kind === 'direct') {
      const p = c.partner || {}; const u = store.user(p.user_id) || {};
      m.setTitle('Thông tin trò chuyện');
      m.body.innerHTML = String(html`<div class="row mb" style="gap:12px">${onlineWrap(avatar({ full_name: p.full_name, avatar_color: p.avatar_color }, 'lg'), p.online)}
        <div><h3 style="margin:0">${p.full_name || ''}</h3><div class="muted">${p.title || ''}</div><div class="small muted">${p.department_name || ''}</div></div></div>
        <div class="detail-grid"><div class="k">Tên đăng nhập</div><div>@${p.username || ''}</div>
        <div class="k">Trạng thái</div><div>${p.online ? 'Đang trực tuyến' : 'Ngoại tuyến'}</div>
        <div class="k">Điện thoại</div><div>${u.phone || '—'}</div><div class="k">Email</div><div>${u.email || '—'}</div></div>`);
      return;
    }
    m.setTitle(c.name);
    m.body.innerHTML = String(html`<div class="row mb" style="gap:12px;align-items:flex-start">${avatar({ full_name: cleanName(c.name), avatar_color: c.color }, 'lg')}
      <div style="flex:1;min-width:0"><h3 style="margin:0">${c.name}</h3>${c.description ? html`<div class="muted pre">${c.description}</div>` : ''}
        <div class="row wrap" style="gap:4px;margin-top:6px">${c.auto_scope ? badge(`Tự động: ${autoText(c)}`, 'cyan') : badge('Thành viên thủ công', 'gray')}
          ${c.admin_only_post ? badge('Chỉ quản trị đăng', 'orange') : ''}${!c.is_member ? badge('Bạn không là thành viên — không xem được nội dung', 'gray') : ''}</div>
        <div class="small muted" style="margin-top:6px">Tạo bởi ${c.created_by_name || '—'}, ${fmtDateTime(c.created_at)}</div></div>
      ${c.perms.manage ? html`<button class="btn sm" data-iact="edit">${icon('edit', 'sm')} Sửa</button>` : ''}</div>
      <div class="row between mb"><div class="bold">Thành viên (${c.member_count})</div>
        ${c.perms.add_members ? html`<button class="btn sm primary" data-iact="add">${icon('plus', 'sm')} Thêm thành viên</button>` : ''}</div>
      ${c.member_count > 8 ? html`<input type="search" placeholder="Lọc thành viên…" data-mfilter value="${filter}" style="margin-bottom:8px">` : ''}
      <div class="list" data-mlist style="max-height:46vh;overflow-y:auto;border:1px solid var(--border);border-radius:8px">${memberRows()}</div>
      <div class="row mt" style="gap:6px">${c.perms.leave ? html`<button class="btn sm" data-iact="leave">${icon('log-out', 'sm')} Rời nhóm</button>` : ''}
        ${c.perms.delete ? html`<button class="btn sm danger ml-auto" data-iact="delete">${icon('trash', 'sm')} Xóa kênh</button>` : ''}</div>`);
  }
  async function load() {
    try { c = await api.get(`/chat/conversations/${cid}`); render(); } catch (e) { m.body.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); }
  }
  on(m.body, 'input', '[data-mfilter]', (e, t) => { filter = t.value; $('[data-mlist]', m.body).innerHTML = String(memberRows()); });
  on(m.body, 'click', '[data-dm]', async (e, t) => {
    try { const id = await startDirect(Number(t.dataset.dm)); m.close(); location.hash = `/chat/${id}`; } catch (err) { toastError(err); }
  });
  on(m.body, 'click', '[data-mact]', (e, t) => {
    const uid = Number(t.dataset.mact); const u = c.members.find((x) => x.user_id === uid); if (!u) return;
    dropdownMenu(t, [
      u.role === 'admin'
        ? { label: 'Bỏ quyền quản trị kênh', icon: 'user', onClick: () => setRole(uid, 'member') }
        : { label: 'Chỉ định làm quản trị kênh', icon: 'user-check', onClick: () => setRole(uid, 'admin') },
      u.source === 'manual'
        ? { label: 'Mời ra khỏi nhóm', icon: 'log-out', danger: true, onClick: () => removeMember(u) }
        : { header: 'Thành viên tự động — không xóa thủ công' },
    ]);
  });
  async function setRole(uid, role) {
    try { await api.put(`/chat/conversations/${cid}/members/${uid}`, { role }); await load(); changed(); } catch (err) { toastError(err); }
  }
  async function removeMember(u) {
    if (!(await confirmDialog(`Mời ${u.full_name} ra khỏi “${c.name}”?`, { danger: true, okText: 'Mời ra' }))) return;
    try { await api.del(`/chat/conversations/${cid}/members/${u.user_id}`); await load(); changed(); } catch (err) { toastError(err); }
  }
  on(m.body, 'click', '[data-iact]', async (e, t) => {
    const act = t.dataset.iact;
    try {
      if (act === 'add') {
        const r = await formModal({
          title: 'Thêm thành viên', size: 'sm', submitText: 'Thêm',
          fields: [{ name: 'user_ids', label: 'Chọn người', type: 'users', required: true, full: true, filter: (u) => u.username !== 'admin' && !c.members.some((x) => x.user_id === u.id) }],
          onSubmit: async (v) => api.post(`/chat/conversations/${cid}/members`, { user_ids: v.user_ids }),
        });
        if (r) { toast('Đã thêm thành viên', 'success'); await load(); changed(); }
      } else if (act === 'edit') {
        const r = await openGroupForm({ conv: c });
        if (r) { await load(); changed(); }
      } else if (act === 'leave') {
        if (!(await confirmDialog(`Rời “${c.name}”? Bạn sẽ không xem được tin nhắn của nhóm nữa.`, { danger: true, okText: 'Rời nhóm' }))) return;
        await api.post(`/chat/conversations/${cid}/leave`);
        m.close(); toast('Đã rời nhóm', 'success'); if (onGone) onGone(); else changed();
      } else if (act === 'delete') {
        if (!(await confirmDialog(`Xóa kênh “${c.name}”? Mọi thành viên sẽ không còn truy cập được kênh này.`, { danger: true, okText: 'Xóa kênh' }))) return;
        await api.del(`/chat/conversations/${cid}`);
        m.close(); toast('Đã xóa kênh', 'success'); if (onGone) onGone(); else changed();
      }
    } catch (err) { toastError(err); }
  });
  await load();
}

// ------------------------------------------------------------------ Danh sách hội thoại (trang & khung nổi)
function mountConvList(host, { activeId = null, onOpen } = {}) {
  let q = ''; let filter = 'all';
  host.innerHTML = '';
  const root = el(html`<div style="display:flex;flex-direction:column;flex:1;min-height:0;height:100%">
    <div style="padding:8px 10px;border-bottom:1px solid var(--border)">
      <input type="search" placeholder="Tìm hội thoại, đồng nghiệp…" data-q autocomplete="off">
      <div class="btn-group" style="margin-top:6px">${[['all', 'Tất cả'], ['unread', 'Chưa đọc'], ['group', 'Nhóm'], ['direct', 'Cá nhân']].map(([k, l]) => html`<button class="btn xs ${k === 'all' ? 'active' : ''}" data-filter="${k}">${l}</button>`)}</div>
    </div>
    <div data-items style="flex:1;overflow-y:auto;min-height:0">${loading()}</div></div>`);
  host.appendChild(root);
  const items = $('[data-items]', root);
  function convItem(c) {
    const unread = c.unread || 0;
    return html`<a class="list-item" href="#/chat/${c.id}" data-cid="${c.id}" style="padding:9px 12px;${c.id === activeId ? 'background:var(--primary-50)' : ''}">
      ${convAvatar(c)}
      <div class="grow">
        <div class="row" style="gap:6px"><span class="title" style="flex:1;min-width:0;${unread ? '' : 'font-weight:500'}">${c.name}</span>
          ${c.pinned ? html`<span class="muted" title="Đã ghim">${icon('pin', 'sm')}</span>` : ''}${c.muted ? html`<span class="small" title="Đã tắt thông báo">🔕</span>` : ''}
          <span class="small muted nowrap">${shortTime(c.last_message_at)}</span></div>
        <div class="row" style="gap:6px"><span class="small ellipsis ${unread ? 'bold' : 'muted'}" style="flex:1;min-width:0">${lastPreview(c)}</span>
          ${c.mention ? badge('@', 'red') : ''}${unread ? badge(unread > 99 ? '99+' : unread, c.muted ? 'gray' : 'red') : ''}</div>
      </div></a>`;
  }
  function render() {
    const nq = unaccent(q.trim());
    const list = (S.convs || []).filter((c) => {
      if (filter === 'unread' && !c.unread) return false;
      if (filter === 'group' && c.kind !== 'group') return false;
      if (filter === 'direct' && c.kind !== 'direct') return false;
      if (nq && !unaccent(`${c.name} ${c.partner ? c.partner.username : ''}`).includes(nq)) return false;
      return true;
    });
    let people = [];
    if (nq && filter !== 'group') {
      const withDirect = new Set((S.convs || []).filter((c) => c.kind === 'direct' && c.partner).map((c) => c.partner.id));
      const toks = nq.split(/\s+/).filter(Boolean);
      people = store.users.filter((u) => u.status === 'active' && u.id !== meId() && u.username !== 'admin' && !withDirect.has(u.id)
        && toks.every((tk) => unaccent(`${u.full_name} ${u.username}`).split(/\s+/).some((w) => w.startsWith(tk)))).slice(0, 8);
    }
    items.innerHTML = String(html`${list.length ? html`<div class="list">${list.map(convItem)}</div>` : (people.length ? '' : empty(nq ? 'Không tìm thấy hội thoại' : (filter === 'unread' ? 'Không có tin nhắn chưa đọc' : 'Chưa có hội thoại nào'), 'message'))}
      ${people.length ? html`<div class="small muted" style="padding:8px 12px 4px">Nhắn tin mới với</div><div class="list">${people.map((u) => html`<a class="list-item" href="#/chat" data-uid="${u.id}" style="padding:8px 12px">${avatar(u)}<div class="grow"><div class="title" style="font-weight:500">${u.full_name}</div><div class="small muted ellipsis">${u.title || u.position_name || ''}${u.department_name ? `, ${u.department_name}` : ''}</div></div></a>`)}</div>` : ''}`);
  }
  async function reload() {
    try { await loadConvs(); } catch (e) { items.innerHTML = String(html`<div class="small text-danger" style="padding:12px">${e.message}</div>`); return; }
    render();
  }
  const reloadSoon = debounce(reload, 300);
  on(root, 'input', '[data-q]', (e, t) => { q = t.value; render(); });
  on(root, 'click', '[data-filter]', (e, t) => {
    filter = t.dataset.filter;
    root.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('active', b === t));
    render();
  });
  on(root, 'click', '[data-cid]', (e, t) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    activeId = Number(t.dataset.cid); render(); onOpen(activeId);
  });
  on(root, 'click', '[data-uid]', async (e, t) => {
    e.preventDefault();
    try {
      const id = await startDirect(Number(t.dataset.uid));
      q = ''; $('[data-q]', root).value = ''; activeId = id;
      await reload(); onOpen(id);
    } catch (err) { toastError(err); }
  });
  subscribe(root, (type, d) => {
    if (type === 'typing') return;
    if (type === 'read' && d.user_id !== meId()) return;
    if (type === 'message.update' && !(d.message && d.message.recalled)) return;
    reloadSoon();
  });
  if (S.convs && S.convs.length) render();
  reload();
  return { reload, setActive: (id) => { activeId = id; render(); } };
}

// ------------------------------------------------------------------ Khung hội thoại (trang & cửa sổ nhỏ)
function mountConversation(host, cid, { compact = false, msgId = null, onBack = null, onClose = null, onLeft = null } = {}) {
  const st = {
    conv: null, msgs: [], hasBefore: false, hasAfter: false, loadingOlder: false, loadingNewer: false, stick: true, newBtn: false,
    replyTo: null, pending: [], uploading: 0, typers: new Map(), sending: false, destroyed: false, lastTypingSent: 0, composerMode: null, member: false,
  };
  host.innerHTML = '';
  const root = el(html`<div style="display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;height:100%">${loading()}</div>`);
  host.appendChild(root);
  const born = Date.now(); let seen = false;
  let unsub = null; let presenceTimer = null; let typingTimer = null; let mention = null;
  const pad = compact ? '10px' : '16px';
  const scrollEl = () => $('[data-scroll]', root);
  const listEl = () => $('[data-list]', root);
  const isShown = () => root.isConnected && root.offsetParent !== null;
  function alive() {
    if (st.destroyed) return false;
    if (root.isConnected) { seen = true; return true; }
    if (seen || Date.now() - born > 15000) { destroy(); return false; }
    return true;
  }
  const ctrl = { cid, destroy, isShown, alive: () => alive(), jumpTo: (id) => jumpTo(id) };
  S.views.add(ctrl);

  function destroy() {
    if (st.destroyed) return;
    st.destroyed = true;
    if (unsub) unsub();
    clearInterval(presenceTimer); clearTimeout(typingTimer);
    document.removeEventListener('visibilitychange', onVis);
    S.views.delete(ctrl);
  }
  const onVis = () => { if (document.visibilityState === 'visible' && alive()) { maybeRead(); refreshPresence(); } };
  const canPost = () => !!(st.conv && st.conv.perms && st.conv.perms.post);
  const canEdit = (m) => { const h = st.conv.edit_window_hours; const d = parseDate(m.created_at); return !h || (d && Date.now() - d.getTime() < h * 3600 * 1000); };

  // ---------------- Khung
  function renderFrame() {
    root.innerHTML = String(html`
      <div class="card-head" data-head style="padding:${compact ? '8px 10px' : '10px 14px'}"></div>
      <div data-pinbar></div>
      <div data-scroll style="flex:1;overflow-y:auto;min-height:0;padding:4px ${pad} 4px">
        <div data-older class="small muted" style="text-align:center;padding:4px"></div>
        <div class="comments" data-list></div>
        <div data-seen class="small muted" style="text-align:right;padding:2px 0 4px"></div>
      </div>
      <div data-typing class="small muted" style="padding:0 ${pad};min-height:22px;line-height:22px"></div>
      <div data-composer style="border-top:1px solid var(--border);padding:8px ${compact ? '8px' : '12px'};position:relative"></div>`);
    renderHead(); renderPinbar(); renderComposer();
    scrollEl().addEventListener('scroll', onScroll);
    scrollEl().addEventListener('load', () => { if (st.stick) toBottom(); }, true); // ảnh tải xong làm đổi chiều cao
  }
  function renderNonMember() {
    const c = st.conv;
    root.innerHTML = String(html`<div class="card-head">${onBack ? html`<button class="btn xs ghost" data-hact="back" title="Quay lại">${icon('arrow-left', 'sm')}</button>` : ''}
      ${convAvatar(c)}<div class="bold ellipsis" style="flex:1">${c.name}</div></div>
      <div class="card-body">${empty('Bạn không phải thành viên của kênh này. Quyền quản trị chỉ cho phép xem danh sách và quản lý thành viên — không xem nội dung tin nhắn.', 'lock')}
      <div class="row" style="justify-content:center"><button class="btn primary" data-hact="info">${icon('users', 'sm')} Thành viên & thông tin kênh</button></div></div>`);
  }
  function renderHead() {
    const c = st.conv; const head = $('[data-head]', root); if (!head) return;
    const onlineCount = c.kind === 'group' ? c.members.filter((m) => m.online && m.user_id !== meId()).length : 0;
    const sub = c.kind === 'direct'
      ? (c.partner ? `${c.partner.online ? 'Đang trực tuyến' : 'Ngoại tuyến'}${c.partner.title ? `, ${c.partner.title}` : ''}` : '')
      : `${c.member_count} thành viên${onlineCount ? `, ${onlineCount} đang trực tuyến` : ''}${c.auto_scope ? `, ${autoText(c)}` : ''}${c.admin_only_post ? ', Chỉ quản trị đăng' : ''}`;
    head.innerHTML = String(html`
      ${onBack ? html`<button class="btn xs ghost" data-hact="back" title="Quay lại">${icon('arrow-left', 'sm')}</button>` : ''}
      ${convAvatar(c)}
      <div style="flex:1;min-width:0;cursor:pointer" data-hact="info" title="Thông tin hội thoại"><div class="bold ellipsis">${c.name}${c.muted ? ' 🔕' : ''}</div><div class="small muted ellipsis">${sub}</div></div>
      <div class="actions" style="gap:2px">
        ${compact ? '' : html`<button class="btn xs ghost" data-hact="search" title="Tìm trong hội thoại">${icon('search', 'sm')}</button>
          <button class="btn xs ghost" data-hact="pins" title="Tin nhắn đã ghim">${icon('pin', 'sm')}${c.pinned_count ? ` ${c.pinned_count}` : ''}</button>
          <button class="btn xs ghost" data-hact="files" title="Tệp, ảnh đã chia sẻ">${icon('paperclip', 'sm')}</button>
          <button class="btn xs ghost" data-hact="info" title="${c.kind === 'group' ? 'Thành viên & thông tin' : 'Thông tin'}">${icon(c.kind === 'group' ? 'users' : 'user', 'sm')}</button>`}
        ${compact ? html`<a class="btn xs ghost" href="#/chat/${c.id}" title="Mở trong trang Tin nhắn">${icon('external-link', 'sm')}</a>` : ''}
        <button class="btn xs ghost" data-hact="more" title="Tùy chọn">${icon('more', 'sm')}</button>
        ${onClose ? html`<button class="btn xs ghost" data-hact="close" title="Đóng">${icon('x', 'sm')}</button>` : ''}
      </div>`);
  }
  async function renderPinbar() {
    const bar = $('[data-pinbar]', root); if (!bar) return;
    if (!st.conv.pinned_count) { bar.innerHTML = ''; return; }
    let pins = [];
    try { pins = await api.get(`/chat/conversations/${cid}/pins`); } catch (_) { return; }
    if (!pins.length) { bar.innerHTML = ''; return; }
    const p = pins[0];
    bar.innerHTML = String(html`<div class="row small" style="gap:8px;padding:6px ${pad};border-bottom:1px solid var(--border);background:var(--surface-2)">
      ${icon('pin', 'sm')}<span class="ellipsis" style="flex:1;min-width:0;cursor:pointer" data-jump="${p.id}" title="Đến tin nhắn"><b>${p.user_name}:</b> ${p.body || (p.files.length ? '[Tệp đính kèm]' : '')}</span>
      ${pins.length > 1 ? html`<button class="btn xs ghost" data-hact="pins">+${pins.length - 1} tin ghim</button>` : ''}</div>`);
  }

  // ---------------- Tin nhắn
  function msgHtml(m, prev) {
    const me = meId();
    const sep = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
    const sepHtml = sep ? html`<div class="small muted" style="text-align:center;margin:12px 0 6px"><span class="badge gray">${dayLabel(m.created_at)}</span></div>` : '';
    if (m.kind === 'system') {
      return html`<div data-mid="${m.id}">${sepHtml}<div class="small muted" style="text-align:center;padding:4px 0">${m.body}, ${fmtTime(m.created_at)}</div></div>`;
    }
    const cont = !sep && prev && prev.kind === 'text' && prev.user_id === m.user_id && minutesBetween(prev.created_at, m.created_at) < 5;
    const mine = m.user_id === me;
    const content = m.recalled
      ? html`<div class="cm-text muted" style="font-style:italic">Tin nhắn đã được thu hồi</div>`
      : html`${m.reply_to ? quoteHtml(m.reply_to) : ''}${m.body ? html`<div class="cm-text">${textToHtml(m.body)}</div>` : ''}${filesHtml(m.files)}`;
    const meta = [m.edited && !m.recalled ? 'đã sửa' : '', m.pinned ? 'đã ghim' : ''].filter(Boolean).join(', ');
    return html`<div data-mid="${m.id}">${sepHtml}<div class="cm" style="border-bottom:0;padding:${cont ? '1px' : '8px'} 0 1px">
      ${cont ? html`<span style="width:28px;flex:none"></span>` : avatar({ full_name: m.user_name, avatar_color: m.avatar_color })}
      <div class="cm-body">
        ${cont ? '' : html`<div class="cm-head"><b style="${mine ? 'color:var(--primary)' : ''}">${m.user_name}</b> <span class="muted" title="${fmtDateTime(m.created_at)}">· ${fmtTime(m.created_at)}</span></div>`}
        ${content}
        ${meta ? html`<div class="small muted">${m.pinned ? icon('pin', 'sm') : ''} ${meta}</div>` : ''}
        ${m.reactions && m.reactions.length ? html`<div class="row wrap" style="gap:4px;margin-top:4px">${m.reactions.map((r) => html`<button class="btn xs ${r.user_ids.includes(me) ? '' : 'ghost'}" data-react="${r.emoji}" title="${reactNames(r)}" style="border-color:${r.user_ids.includes(me) ? 'var(--primary)' : 'var(--border)'}">${r.emoji} ${r.count}</button>`)}</div>` : ''}
      </div>
      ${m.recalled ? '' : html`<button class="btn xs ghost" data-mmenu title="${fmtDateTime(m.created_at)} — trả lời, cảm xúc, ghim…" style="align-self:flex-start;opacity:.65">${icon('more', 'sm')}</button>`}
    </div></div>`;
  }
  function renderAll() {
    const list = listEl(); if (!list) return;
    list.innerHTML = st.msgs.length
      ? st.msgs.map((m, i) => String(msgHtml(m, st.msgs[i - 1]))).join('')
      : String(empty('Chưa có tin nhắn nào. Hãy gửi lời chào!', 'message'));
    renderOlder(); renderSeen();
  }
  function appendMsgs(newOnes) {
    if (!newOnes.length) return;
    const wasEmpty = !st.msgs.length;
    let prev = st.msgs[st.msgs.length - 1];
    st.msgs.push(...newOnes);
    if (wasEmpty) { renderAll(); return; }
    let h = '';
    for (const m of newOnes) { h += String(msgHtml(m, prev)); prev = m; }
    listEl().insertAdjacentHTML('beforeend', h);
    renderSeen();
  }
  function prependMsgs(older) {
    if (!older.length) return;
    const oldFirst = st.msgs[0];
    st.msgs.unshift(...older);
    if (!oldFirst) { renderAll(); return; }
    let h = ''; let prev = null;
    for (const m of older) { h += String(msgHtml(m, prev)); prev = m; }
    listEl().insertAdjacentHTML('afterbegin', h);
    replaceMsg(oldFirst); // cập nhật dấu ngày / gộp người gửi của tin đầu cũ
  }
  /** Thay một tin nhắn đã hiển thị; trả về bản cũ (hoặc null nếu chưa tải). */
  function replaceMsg(m) {
    const i = st.msgs.findIndex((x) => x.id === m.id);
    if (i < 0) return null;
    const old = st.msgs[i];
    st.msgs[i] = m;
    const node = listEl() && $(`[data-mid="${m.id}"]`, listEl());
    if (node) node.replaceWith(el(msgHtml(m, st.msgs[i - 1])));
    if (i === st.msgs.length - 1) renderSeen();
    return old;
  }
  function renderOlder() {
    const o = $('[data-older]', root); if (!o) return;
    o.innerHTML = String(st.loadingOlder ? html`<span class="spinner"></span>`
      : st.hasBefore ? html`<button class="btn xs ghost" data-older-btn>${icon('chevron-up', 'sm')} Tải tin nhắn cũ hơn</button>`
        : (st.msgs.length ? html`<span>Bắt đầu cuộc trò chuyện</span>` : ''));
  }
  function renderSeen() {
    const box = $('[data-seen]', root); if (!box) return;
    let last = null;
    for (let i = st.msgs.length - 1; i >= 0; i--) if (st.msgs[i].kind === 'text') { last = st.msgs[i]; break; }
    if (!last || last.user_id !== meId() || st.hasAfter) { box.innerHTML = ''; return; }
    const readers = st.conv.members.filter((m) => m.user_id !== meId() && m.last_read_id >= last.id);
    if (st.conv.kind === 'direct') box.innerHTML = String(readers.length ? html`${icon('check', 'sm')} Đã xem` : html`Đã gửi`);
    else box.innerHTML = String(readers.length ? html`<span title="${readers.map((r) => r.full_name).join(', ')}">${avatars(readers.map((r) => r.user_id), 6)} ${readers.length} người đã xem</span>` : html`Đã gửi`);
  }
  function renderTyping() {
    const box = $('[data-typing]', root); if (!box) return;
    const nowMs = Date.now();
    for (const [k, v] of st.typers) if (v.until < nowMs) st.typers.delete(k);
    const names = [...st.typers.values()].map((v) => shortName(v.name));
    box.innerHTML = String(html`${st.newBtn ? html`<button class="btn xs" data-tobottom style="float:right;margin-top:1px">${icon('arrow-down', 'sm')} Tin nhắn mới</button>` : ''}${names.length ? `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` và ${names.length - 3} người khác` : ''} đang soạn tin…` : ''}`);
    clearTimeout(typingTimer);
    if (st.typers.size) typingTimer = setTimeout(renderTyping, 1500);
  }
  const showNewBtn = () => { st.newBtn = true; renderTyping(); };
  const hideNewBtn = () => { if (st.newBtn) { st.newBtn = false; renderTyping(); } };
  function toBottom() {
    const s = scrollEl(); if (!s) return;
    s.scrollTop = s.scrollHeight;
    requestAnimationFrame(() => { s.scrollTop = s.scrollHeight; });
    st.stick = true; hideNewBtn();
  }
  function flash(id) {
    const s = scrollEl(); const node = listEl() && $(`[data-mid="${id}"]`, listEl());
    if (!s || !node) return false;
    s.scrollTop += node.getBoundingClientRect().top - s.getBoundingClientRect().top - s.clientHeight / 3;
    const cm = $('.cm', node) || node;
    cm.style.transition = 'background .8s'; cm.style.background = 'var(--warning-50)';
    setTimeout(() => { cm.style.background = ''; }, 1800);
    return true;
  }
  async function jumpTo(id) {
    if (flash(id)) { st.stick = false; return; }
    try {
      const r = await api.get(`/chat/conversations/${cid}/messages`, { around: id, limit: 40 });
      st.msgs = r.items; st.hasBefore = r.has_more_before; st.hasAfter = r.has_more_after; st.stick = false;
      renderAll();
      requestAnimationFrame(() => flash(id));
    } catch (e) { toastError(e); }
  }
  async function loadInitial(around) {
    try {
      const r = await api.get(`/chat/conversations/${cid}/messages`, around ? { around, limit: 40 } : { limit: 40 });
      st.msgs = r.items; st.hasBefore = r.has_more_before; st.hasAfter = r.has_more_after;
    } catch (e) { const l = listEl(); if (l) l.innerHTML = String(empty(e.message, 'alert')); return; }
    renderAll();
    if (around && st.msgs.some((m) => m.id === around)) {
      st.stick = false;
      requestAnimationFrame(() => flash(around)); setTimeout(() => flash(around), 120);
    } else { toBottom(); setTimeout(() => { if (st.stick) toBottom(); }, 120); }
    maybeRead();
  }
  async function loadOlder() {
    if (st.loadingOlder || !st.hasBefore || !st.msgs.length) return;
    st.loadingOlder = true; renderOlder();
    try {
      const r = await api.get(`/chat/conversations/${cid}/messages`, { before: st.msgs[0].id, limit: 30 });
      const s = scrollEl(); const h0 = s.scrollHeight; const t0 = s.scrollTop;
      prependMsgs(r.items.filter((m) => !st.msgs.some((x) => x.id === m.id)));
      st.hasBefore = r.has_more_before;
      s.scrollTop = s.scrollHeight - h0 + t0;
    } catch (e) { toastError(e); } finally { st.loadingOlder = false; renderOlder(); }
  }
  async function loadNewer() {
    if (st.loadingNewer || !st.hasAfter || !st.msgs.length) return;
    st.loadingNewer = true;
    try {
      const r = await api.get(`/chat/conversations/${cid}/messages`, { after: st.msgs[st.msgs.length - 1].id, limit: 50 });
      appendMsgs(r.items.filter((m) => !st.msgs.some((x) => x.id === m.id)));
      st.hasAfter = r.has_more_after;
      if (!st.hasAfter) renderSeen();
    } catch (e) { toastError(e); } finally { st.loadingNewer = false; }
  }
  function onScroll() {
    const s = scrollEl(); if (!s) return;
    st.stick = s.scrollHeight - s.scrollTop - s.clientHeight < 60;
    if (st.stick) { hideNewBtn(); if (st.hasAfter) loadNewer(); else maybeRead(); }
    if (s.scrollTop < 80 && st.hasBefore) loadOlder();
  }
  const maybeRead = debounce(async () => {
    if (!alive() || !st.member || document.visibilityState !== 'visible' || st.hasAfter || !st.stick || !isShown()) return;
    const last = st.msgs[st.msgs.length - 1];
    if (!last || last.id <= (st.conv.last_read_id || 0)) return;
    st.conv.last_read_id = last.id;
    try {
      const r = await api.post(`/chat/conversations/${cid}/read`, { message_id: last.id });
      if (r.notifications_cleared) refreshNotifDot();
      refreshUnread();
    } catch (_) { /* bỏ qua */ }
  }, 400);

  // ---------------- Soạn tin
  function renderComposer(onlyIfChanged = false) {
    const box = $('[data-composer]', root); if (!box) return;
    const mode = canPost() ? 'post' : 'ro';
    if (onlyIfChanged && st.composerMode === mode) return;
    st.composerMode = mode;
    if (mode === 'ro') {
      box.innerHTML = String(html`<div class="small muted" style="text-align:center;padding:6px">${icon('lock', 'sm')} Chỉ quản trị kênh được gửi tin nhắn trong kênh này. Bạn vẫn có thể thả cảm xúc.</div>`);
      return;
    }
    box.innerHTML = String(html`<div data-replybar></div><div data-pending class="row wrap" style="gap:4px"></div>
      <div class="row" style="align-items:flex-end;gap:6px">
        <label class="btn ghost sm" title="Đính kèm tệp, ảnh (có thể dán ảnh hoặc kéo thả tệp vào khung)" style="padding:7px 8px">${icon('paperclip', 'sm')}<input type="file" multiple hidden data-file></label>
        <textarea data-input rows="1" placeholder="${compact ? 'Nhập tin nhắn… (@ để nhắc tên)' : 'Nhập tin nhắn… (Enter để gửi, Shift+Enter xuống dòng, @ để nhắc tên)'}" style="min-height:38px;max-height:160px;resize:none;flex:1"></textarea>
        <button class="btn primary" data-send title="Gửi (Enter)" style="padding:8px 12px">${icon('send', 'sm')}</button>
      </div>`);
    const ta = $('[data-input]', box);
    ta.addEventListener('keydown', onKeyDown);
    ta.addEventListener('input', onInput);
    ta.addEventListener('click', () => updateMention(ta));
    ta.addEventListener('blur', () => setTimeout(closeMention, 150));
    ta.addEventListener('paste', (e) => {
      const files = e.clipboardData && e.clipboardData.files;
      if (files && files.length) { e.preventDefault(); upload(files); }
    });
    $('[data-file]', box).addEventListener('change', (e) => { upload(e.target.files); e.target.value = ''; });
    $('[data-send]', box).addEventListener('click', send);
    renderReply(); renderPending();
  }
  const focusInput = () => { const ta = $('[data-input]', root); if (ta) ta.focus(); };
  function renderReply() {
    const box = $('[data-replybar]', root); if (!box) return;
    const r = st.replyTo;
    box.innerHTML = r ? String(html`<div class="row small" style="gap:8px;padding:4px 8px;margin-bottom:6px;border-left:3px solid var(--primary);background:var(--surface-2);border-radius:4px">
      ${icon('undo', 'sm')}<div style="flex:1;min-width:0"><b>Trả lời ${r.user_name}</b><div class="ellipsis muted">${r.body || (r.files && r.files.length ? '[Tệp đính kèm]' : '')}</div></div>
      <button class="btn xs ghost" data-cancelreply title="Bỏ trả lời">${icon('x', 'sm')}</button></div>`) : '';
  }
  function renderPending() {
    const box = $('[data-pending]', root); if (!box) return;
    box.innerHTML = String(html`${st.pending.map((f) => html`<span class="chip" style="padding:2px 4px 2px 8px">${icon(IMG.test(f.mime || '') ? 'eye' : 'paperclip', 'sm')} <span class="ellipsis" style="max-width:180px">${f.original_name}</span> <span class="muted">${fmtSize(f.size)}</span><span class="x" data-rmpend="${f.id}" title="Bỏ tệp">×</span></span>`)}${st.uploading ? html`<span class="small muted"><span class="spinner"></span> Đang tải lên…</span>` : ''}`);
    box.style.marginBottom = st.pending.length || st.uploading ? '6px' : '0';
  }
  async function upload(fileList) {
    if (!fileList || !fileList.length || !canPost()) return;
    const files = [...fileList];
    st.uploading++; renderPending();
    try { const res = await api.upload(files); st.pending.push(...res); } catch (e) { toastError(e); } finally { st.uploading--; renderPending(); }
    focusInput();
  }
  function onInput(e) {
    const ta = e.target;
    ta.style.height = 'auto'; ta.style.height = `${Math.min(160, ta.scrollHeight + 2)}px`;
    if (ta.value.trim() && Date.now() - st.lastTypingSent > 3000) {
      st.lastTypingSent = Date.now();
      api.post(`/chat/conversations/${cid}/typing`).catch(() => {});
    }
    updateMention(ta);
  }
  function updateMention(ta) {
    const pos = ta.selectionStart; const m = ta.value.slice(0, pos).match(/(^|\s)@([a-z0-9_.]*)$/i);
    if (!m) { closeMention(); return; }
    const tok = unaccent(m[2]);
    const items = st.conv.members.filter((u) => u.user_id !== meId() && (!tok || String(u.username).toLowerCase().startsWith(tok)
      || unaccent(u.full_name).split(/\s+/).some((w) => w.startsWith(tok)))).slice(0, 8);
    if (!items.length) { closeMention(); return; }
    mention = { start: pos - m[2].length - 1, end: pos, items, hl: mention ? Math.min(mention.hl, items.length - 1) : 0 };
    renderMention();
  }
  function renderMention() {
    const box = $('[data-composer]', root); if (!box || !mention) return;
    let dd = $('[data-mention]', box);
    if (!dd) { dd = el(html`<div class="dropdown" data-mention style="left:8px;right:8px;bottom:calc(100% + 4px);max-height:240px;overflow-y:auto"></div>`); box.appendChild(dd); }
    dd.innerHTML = String(html`<div class="dd-label">Nhắc tên thành viên</div>${mention.items.map((u, i) => html`<div class="dd-item ${i === mention.hl ? 'hl' : ''}" data-mpick="${i}">${avatar({ full_name: u.full_name, avatar_color: u.avatar_color }, 'sm')}<span class="ellipsis" style="flex:1;min-width:0">${u.full_name}</span><span class="small muted">@${u.username}</span></div>`)}`);
  }
  function closeMention() { mention = null; const dd = $('[data-mention]', root); if (dd) dd.remove(); }
  function pickMention(i) {
    const u = mention && mention.items[i]; const ta = $('[data-input]', root);
    if (!u || !ta) return;
    const ins = `@${u.username} `;
    ta.value = ta.value.slice(0, mention.start) + ins + ta.value.slice(mention.end);
    const p = mention.start + ins.length;
    closeMention(); ta.focus(); ta.setSelectionRange(p, p);
  }
  function onKeyDown(e) {
    if (mention) {
      const n = mention.items.length;
      if (e.key === 'ArrowDown') { mention.hl = (mention.hl + 1) % n; renderMention(); e.preventDefault(); return; }
      if (e.key === 'ArrowUp') { mention.hl = (mention.hl - 1 + n) % n; renderMention(); e.preventDefault(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { pickMention(mention.hl); e.preventDefault(); return; }
      if (e.key === 'Escape') { closeMention(); e.preventDefault(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); return; }
    if (e.key === 'ArrowUp' && !e.target.value) {
      // Mũi tên lên khi ô trống: sửa tin gần nhất của mình
      const last = [...st.msgs].reverse().find((m) => m.user_id === meId() && m.kind === 'text' && !m.recalled && m.body);
      if (last && canEdit(last)) { e.preventDefault(); editMsg(last); }
      return;
    }
    if (e.key === 'Escape' && st.replyTo) { st.replyTo = null; renderReply(); }
  }
  async function send() {
    const ta = $('[data-input]', root); if (!ta || st.sending) return;
    const body = ta.value.replace(/\s+$/, '');
    if (!body.trim() && !st.pending.length) return;
    if (st.uploading) { toast('Đang tải tệp lên, vui lòng chờ…', 'warning'); return; }
    st.sending = true;
    const btn = $('[data-send]', root); if (btn) btn.disabled = true;
    try {
      const m = await api.post(`/chat/conversations/${cid}/messages`, { body, reply_to_id: st.replyTo ? st.replyTo.id : null, file_ids: st.pending.map((f) => f.id) });
      ta.value = ''; ta.style.height = ''; st.pending = []; st.replyTo = null; renderPending(); renderReply(); closeMention();
      if (st.hasAfter) await loadInitial(null);
      else if (!st.msgs.some((x) => x.id === m.id)) appendMsgs([m]);
      st.conv.last_read_id = Math.max(st.conv.last_read_id || 0, m.id);
      toBottom();
    } catch (e) { toastError(e); } finally { st.sending = false; if (btn) btn.disabled = false; ta.focus(); }
  }

  // ---------------- Thao tác tin nhắn
  const msgOf = (t) => { const n = t.closest('[data-mid]'); return n ? st.msgs.find((x) => x.id === Number(n.dataset.mid)) : null; };
  async function react(m, emoji) {
    try { replaceMsg(await api.post(`/chat/messages/${m.id}/react`, { emoji })); } catch (e) { toastError(e); }
  }
  async function pinMsg(m, pinned) {
    try { replaceMsg(await api.post(`/chat/messages/${m.id}/pin`, { pinned })); reloadDetail(); toast(pinned ? 'Đã ghim tin nhắn' : 'Đã bỏ ghim', 'success'); } catch (e) { toastError(e); }
  }
  async function editMsg(m) {
    const v = await promptDialog({ title: 'Sửa tin nhắn', label: 'Nội dung', value: m.body || '', multiline: true, required: !(m.files && m.files.length), okText: 'Lưu' });
    if (v === null || v === m.body) return;
    try { replaceMsg(await api.put(`/chat/messages/${m.id}`, { body: v })); } catch (e) { toastError(e); }
  }
  async function recallMsg(m) {
    if (!(await confirmDialog('Thu hồi tin nhắn này? Nội dung và tệp đính kèm sẽ bị gỡ với mọi người trong hội thoại.', { title: 'Thu hồi tin nhắn', danger: true, okText: 'Thu hồi' }))) return;
    try { replaceMsg(await api.post(`/chat/messages/${m.id}/recall`)); } catch (e) { toastError(e); }
  }
  function messageMenu(t, m) {
    const mine = m.user_id === meId();
    const dd = dropdownMenu(t, [
      canPost() && { label: 'Trả lời', icon: 'undo', onClick: () => { st.replyTo = m; renderReply(); focusInput(); } },
      st.conv.perms.pin && { label: m.pinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn', icon: 'pin', onClick: () => pinMsg(m, !m.pinned) },
      m.body && { label: 'Sao chép nội dung', icon: 'copy', onClick: () => copyText(m.body) },
      mine && canEdit(m) && m.body !== null && { label: 'Sửa tin nhắn', icon: 'edit', onClick: () => editMsg(m) },
      mine && canEdit(m) && { label: 'Thu hồi', icon: 'trash', danger: true, onClick: () => recallMsg(m) },
      { sep: true },
      { header: `Gửi lúc ${fmtDateTime(m.created_at)}${m.edited ? ', đã sửa' : ''}` },
    ]);
    const row = el(html`<div class="row" style="gap:2px;padding:2px 2px 6px;border-bottom:1px solid var(--border);margin-bottom:4px">${REACTIONS.map((x) => html`<button class="btn xs ghost" data-emo="${x}" title="Thả cảm xúc" style="font-size:17px;padding:2px 5px">${x}</button>`)}</div>`);
    dd.el.prepend(row);
    on(row, 'click', '[data-emo]', (ev, b) => { dd.close(); react(m, b.dataset.emo); });
    // Không để menu tràn khỏi mép dưới màn hình
    const r = t.getBoundingClientRect(); const h = dd.el.offsetHeight;
    if (r.bottom + h + 8 > window.innerHeight) dd.el.style.top = `${Math.max(8, r.top - h - 4) + window.scrollY}px`;
  }

  // ---------------- Hộp thoại theo hội thoại
  function openSearch() {
    const m = modal({ title: `Tìm trong: ${st.conv.name}`, size: 'lg', body: html`<input type="search" placeholder="Nhập từ khóa (gõ có dấu hoặc không dấu)…" data-sq><div data-sr class="mt"></div>` });
    const input = $('[data-sq]', m.el); const out = $('[data-sr]', m.el);
    const run = debounce(async () => {
      const q = input.value.trim();
      if (q.length < 2) { out.innerHTML = String(html`<div class="small muted">Nhập ít nhất 2 ký tự</div>`); return; }
      try { out.innerHTML = String(searchResults(await api.get(`/chat/conversations/${cid}/search`, { q }), false)); } catch (e) { out.innerHTML = String(html`<div class="text-danger small">${e.message}</div>`); }
    }, 300);
    input.addEventListener('input', run); input.focus();
    on(out, 'click', '[data-hit]', (e, t) => { m.close(); jumpTo(Number(t.dataset.hit)); });
  }
  async function openPins() {
    const m = modal({ title: 'Tin nhắn đã ghim', size: 'lg', body: loading() });
    const load = async () => {
      const rows = await api.get(`/chat/conversations/${cid}/pins`);
      m.body.innerHTML = String(rows.length ? html`<div class="list">${rows.map((p) => html`<div class="list-item" style="align-items:flex-start">
        ${avatar({ full_name: p.user_name, avatar_color: p.avatar_color })}
        <div class="grow" style="cursor:pointer" data-hit="${p.id}"><div class="small"><b>${p.user_name}</b> <span class="muted">· ${fmtDateTime(p.created_at)}</span></div>
          ${p.body ? html`<div class="pre">${textToHtml(p.body)}</div>` : ''}${p.files.length ? html`<div class="small muted">${icon('paperclip', 'sm')} ${p.files.length} tệp</div>` : ''}</div>
        ${st.conv.perms.pin ? html`<button class="btn xs ghost" data-unpin="${p.id}" title="Bỏ ghim">${icon('x', 'sm')}</button>` : ''}</div>`)}</div>` : empty('Chưa có tin nhắn được ghim', 'pin'));
    };
    on(m.body, 'click', '[data-hit]', (e, t) => { if (e.target.closest('a')) return; m.close(); jumpTo(Number(t.dataset.hit)); });
    on(m.body, 'click', '[data-unpin]', async (e, t) => {
      try { replaceMsg(await api.post(`/chat/messages/${t.dataset.unpin}/pin`, { pinned: false })); reloadDetail(); await load(); } catch (err) { toastError(err); }
    });
    try { await load(); } catch (e) { m.body.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); }
  }
  async function openFiles() {
    const m = modal({ title: 'Tệp, ảnh đã chia sẻ', size: 'lg', body: loading() });
    try {
      const files = await api.get(`/chat/conversations/${cid}/files`);
      const imgs = files.filter((f) => IMG.test(f.mime || '')); const others = files.filter((f) => !IMG.test(f.mime || ''));
      m.body.innerHTML = String(files.length ? html`
        ${imgs.length ? html`<div class="bold mb">Ảnh (${imgs.length})</div><div class="row wrap mb" style="gap:6px">${imgs.map((f) => html`<a href="/api/files/${f.id}?inline=1" target="_blank" rel="noopener" title="${f.original_name} — ${f.uploaded_by_name || ''}"><img src="/api/files/${f.id}?inline=1" alt="${f.original_name}" loading="lazy" style="width:110px;height:110px;object-fit:cover;border-radius:6px;border:1px solid var(--border)"></a>`)}</div>` : ''}
        ${others.length ? html`<div class="bold mb">Tệp (${others.length})</div><div class="files-list">${others.map((f) => html`${fileLink(f)}<div class="small muted" style="margin:-2px 0 4px 26px">${f.uploaded_by_name || ''}, ${fmtDateTime(f.created_at)}</div>`)}</div>` : ''}`
        : empty('Chưa có tệp nào được chia sẻ', 'paperclip'));
    } catch (e) { m.body.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); }
  }
  async function toggleFlag(kind, value) {
    try {
      await api.post(`/chat/conversations/${cid}/${kind}`, kind === 'pin' ? { pinned: value } : { muted: value });
      toast(kind === 'pin' ? (value ? 'Đã ghim hội thoại lên đầu danh sách' : 'Đã bỏ ghim hội thoại') : (value ? 'Đã tắt thông báo hội thoại' : 'Đã bật thông báo'), 'success');
      reloadDetail(); refreshUnread();
    } catch (e) { toastError(e); }
  }
  const openInfo = () => openConvInfo(cid, { onChanged: reloadDetail, onGone: () => { if (onLeft) onLeft(); } });
  function moreMenu(t) {
    const c = st.conv;
    dropdownMenu(t, [
      compact && { label: 'Tìm trong hội thoại', icon: 'search', onClick: openSearch },
      compact && { label: `Tin nhắn đã ghim${c.pinned_count ? ` (${c.pinned_count})` : ''}`, icon: 'pin', onClick: openPins },
      compact && { label: 'Tệp, ảnh đã chia sẻ', icon: 'paperclip', onClick: openFiles },
      compact && { label: c.kind === 'group' ? 'Thành viên & thông tin' : 'Thông tin', icon: 'users', onClick: openInfo },
      compact && { sep: true },
      { label: c.pinned ? 'Bỏ ghim hội thoại' : 'Ghim hội thoại lên đầu', icon: 'pin', onClick: () => toggleFlag('pin', !c.pinned) },
      { label: c.muted ? 'Bật thông báo' : 'Tắt thông báo', icon: 'bell', onClick: () => toggleFlag('mute', !c.muted) },
      c.perms.add_members && { label: 'Thêm thành viên', icon: 'plus', onClick: openInfo },
      c.perms.manage && { label: 'Sửa thông tin kênh', icon: 'edit', onClick: async () => { if (await openGroupForm({ conv: c })) reloadDetail(); } },
      (c.perms.leave || c.perms.delete) && { sep: true },
      c.perms.leave && { label: 'Rời nhóm', icon: 'log-out', danger: true, onClick: openInfo },
      c.perms.delete && { label: 'Xóa kênh', icon: 'trash', danger: true, onClick: openInfo },
    ]);
  }

  // ---------------- Sự kiện giao diện (gắn một lần trên root)
  on(root, 'click', '[data-hact]', (e, t) => {
    const a = t.dataset.hact;
    if (a === 'back' && onBack) onBack();
    else if (a === 'close' && onClose) onClose();
    else if (a === 'search') openSearch();
    else if (a === 'pins') openPins();
    else if (a === 'files') openFiles();
    else if (a === 'info') openInfo();
    else if (a === 'more') moreMenu(t);
  });
  on(root, 'click', '[data-mmenu]', (e, t) => { const m = msgOf(t); if (m) messageMenu(t, m); });
  on(root, 'click', '[data-react]', (e, t) => { const m = msgOf(t); if (m) react(m, t.dataset.react); });
  on(root, 'click', '[data-jump]', (e, t) => jumpTo(Number(t.dataset.jump)));
  on(root, 'click', '[data-older-btn]', () => loadOlder());
  on(root, 'click', '[data-tobottom]', () => { if (st.hasAfter) loadInitial(null); else toBottom(); });
  on(root, 'click', '[data-cancelreply]', () => { st.replyTo = null; renderReply(); focusInput(); });
  on(root, 'click', '[data-rmpend]', (e, t) => { st.pending = st.pending.filter((f) => String(f.id) !== t.dataset.rmpend); renderPending(); });
  on(root, 'mousedown', '[data-mpick]', (e, t) => { e.preventDefault(); pickMention(Number(t.dataset.mpick)); });
  root.addEventListener('dragover', (e) => { if (canPost() && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  root.addEventListener('drop', (e) => {
    if (!canPost() || !e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault(); upload(e.dataTransfer.files);
  });

  // ---------------- Thời gian thực
  function onRemoved() {
    if (st.destroyed) return;
    destroy();
    root.innerHTML = String(html`<div class="card-body">${empty('Bạn không còn là thành viên của hội thoại này hoặc hội thoại đã bị xóa.', 'lock')}</div>`);
    if (onLeft) setTimeout(onLeft, 1500);
  }
  const reloadDetail = debounce(async () => {
    if (!alive()) return;
    try {
      const c = await api.get(`/chat/conversations/${cid}`);
      st.conv = c;
      if (!c.is_member) { if (st.member) onRemoved(); else renderNonMember(); return; }
      if (!st.member) { await becomeMember(); return; }
      renderHead(); renderPinbar(); renderComposer(true); renderSeen();
    } catch (e) { if (e.status === 403 || e.status === 404) onRemoved(); }
  }, 300);
  async function refreshPresence() {
    if (!alive() || !st.member || document.visibilityState !== 'visible') return;
    const ids = st.conv.members.map((m) => m.user_id).filter((id) => id !== meId()).slice(0, 300);
    if (!ids.length) return;
    try {
      const r = await api.get('/chat/presence', { ids: ids.join(',') });
      const set = new Set(r.online);
      st.conv.members.forEach((m) => { m.online = set.has(m.user_id); });
      if (st.conv.partner) st.conv.partner.online = set.has(st.conv.partner.user_id);
      renderHead();
    } catch (_) { /* bỏ qua */ }
  }
  function onEvent(type, d) {
    if (!alive() || d.conversation_id !== cid || !st.member) return;
    if (type === 'message.new') {
      const m = d.message;
      if (!m || st.msgs.some((x) => x.id === m.id)) return;
      if (st.hasAfter) { showNewBtn(); return; }
      const stick = st.stick;
      if (m.user_id && st.typers.delete(m.user_id)) renderTyping();
      appendMsgs([m]);
      if (m.kind === 'system') reloadDetail();
      if (stick || m.user_id === meId()) toBottom(); else showNewBtn();
      maybeRead();
    } else if (type === 'message.update') {
      const old = replaceMsg(d.message);
      if (!old || old.pinned !== d.message.pinned) reloadDetail();
    } else if (type === 'typing') {
      if (d.user_id === meId()) return;
      st.typers.set(d.user_id, { name: d.full_name, until: Date.now() + 5000 });
      renderTyping();
    } else if (type === 'read') {
      const mb = st.conv.members.find((x) => x.user_id === d.user_id);
      if (mb) { mb.last_read_id = Math.max(mb.last_read_id || 0, d.last_read_id); renderSeen(); }
      if (d.user_id === meId()) st.conv.last_read_id = Math.max(st.conv.last_read_id || 0, d.last_read_id);
    } else if (type === 'conversation.update') {
      reloadDetail();
    } else if (type === 'conversation.removed') {
      onRemoved();
    }
  }
  async function becomeMember() {
    st.member = true;
    renderFrame();
    if (!unsub) unsub = subscribe(root, onEvent); // đăng ký trước khi tải để không lỡ tin đến trong lúc tải
    await loadInitial(msgId);
    document.addEventListener('visibilitychange', onVis);
    if (!presenceTimer) presenceTimer = setInterval(refreshPresence, 60000);
  }
  (async () => {
    try { st.conv = await api.get(`/chat/conversations/${cid}`); } catch (e) {
      root.innerHTML = String(html`<div class="card-body">${onBack ? html`<button class="btn sm ghost" data-hact="back">${icon('arrow-left', 'sm')} Quay lại</button>` : ''}${empty(e.message, 'lock')}</div>`);
      return;
    }
    if (st.destroyed) return;
    if (!st.conv.is_member) { renderNonMember(); return; }
    await becomeMember();
  })();
  return ctrl;
}

// ------------------------------------------------------------------ Trang /chat
function globalSearchModal() {
  const m = modal({ title: 'Tìm trong mọi tin nhắn', size: 'lg', body: html`<input type="search" placeholder="Nhập từ khóa (gõ có dấu hoặc không dấu)…" data-sq><div data-sr class="mt"></div>` });
  const input = $('[data-sq]', m.el); const out = $('[data-sr]', m.el);
  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { out.innerHTML = String(html`<div class="small muted">Nhập ít nhất 2 ký tự</div>`); return; }
    try { out.innerHTML = String(searchResults(await api.get('/chat/search', { q }), true)); } catch (e) { out.innerHTML = String(html`<div class="text-danger small">${e.message}</div>`); }
  }, 300);
  input.addEventListener('input', run); input.focus();
  on(out, 'click', '[data-hit]', (e, t) => { m.close(); location.hash = `/chat/${t.dataset.hitconv}?msg=${t.dataset.hit}`; });
}

async function chatPage(host, ctx) {
  ctx.setTitle('Tin nhắn');
  const mobile = window.innerWidth <= 760;
  let cid = ctx.params.id ? Number(ctx.params.id) : null;
  if (ctx.params.id && !(cid > 0)) { host.innerHTML = String(empty('Hội thoại không hợp lệ', 'alert')); return; }
  const msgId = ctx.query.msg ? Number(ctx.query.msg) : null;
  host.innerHTML = String(html`<div class="card" data-chatpage style="display:grid;grid-template-columns:${mobile ? 'minmax(0,1fr)' : '330px minmax(0,1fr)'};height:calc(100vh - 150px);min-height:420px;overflow:hidden">
    <div data-side style="border-right:1px solid var(--border);display:${mobile && cid ? 'none' : 'flex'};flex-direction:column;min-height:0;min-width:0">
      <div class="card-head" style="padding:10px 12px"><h3>Tin nhắn</h3><div class="actions">
        <button class="btn xs ghost" data-pact="search" title="Tìm trong mọi tin nhắn">${icon('search', 'sm')}</button>
        ${canManageAll() ? html`<a class="btn xs ghost" href="#/chat/admin" title="Quản lý kênh">${icon('settings', 'sm')}</a>` : ''}
        <button class="btn xs" data-pact="direct" title="Nhắn tin mới">${icon('message', 'sm')} Nhắn tin</button>
        <button class="btn xs primary" data-pact="group" title="Tạo nhóm / kênh">${icon('plus', 'sm')} Nhóm</button></div></div>
      <div data-convlist style="flex:1;min-height:0;display:flex;flex-direction:column"></div>
    </div>
    <div data-main style="display:${mobile && !cid ? 'none' : 'flex'};flex-direction:column;min-height:0;min-width:0"></div></div>`);
  const card = host.firstElementChild;
  const main = $('[data-main]', host);
  let view = null;
  const placeholder = () => html`<div style="margin:auto;text-align:center;padding:24px">${empty('Chọn một hội thoại ở cột bên trái hoặc bắt đầu cuộc trò chuyện mới', 'message')}
    <div class="row" style="justify-content:center;gap:8px"><button class="btn" data-pact="direct">${icon('message', 'sm')} Nhắn tin mới</button><button class="btn primary" data-pact="group">${icon('plus', 'sm')} Tạo nhóm</button></div></div>`;
  function openConv(id, { push = true, msg = null } = {}) {
    if (mobile) { if (push) location.hash = `/chat/${id}`; else mount(id, msg); return; }
    if (id === cid && view && view.alive() && !msg) return;
    if (push) history.pushState(null, '', `#/chat/${id}`);
    mount(id, msg);
  }
  function mount(id, msg) {
    if (view) view.destroy();
    cid = id;
    view = mountConversation(main, id, {
      msgId: msg,
      onBack: mobile ? () => { location.hash = '/chat'; } : null,
      onLeft: () => { location.hash = '/chat'; },
    });
    list.setActive(id);
  }
  const list = mountConvList($('[data-convlist]', host), { activeId: cid, onOpen: (id) => openConv(id) });
  on(host, 'click', '[data-pact]', async (e, t) => {
    const a = t.dataset.pact;
    if (a === 'search') globalSearchModal();
    else if (a === 'direct') openNewDirect((id) => { list.reload(); openConv(id); });
    else if (a === 'group') { const r = await openGroupForm(); if (r && r.id) { list.reload(); openConv(r.id); } }
  });
  if (cid) mount(cid, msgId); else main.innerHTML = String(placeholder());
  fitHeight(card);
}

// ------------------------------------------------------------------ Trang /chat/admin (quyền chat.manage_all)
async function adminPage(host, ctx) {
  ctx.setTitle('Quản lý kênh tin nhắn');
  if (!canManageAll()) { host.innerHTML = String(empty('Bạn không có quyền quản lý kênh tin nhắn', 'lock')); return; }
  async function load() {
    const data = await api.get('/chat/admin/channels');
    host.innerHTML = String(html`${pageHead({
      title: 'Quản lý kênh tin nhắn', crumbs: html`<a href="#/chat">Tin nhắn</a> / Quản lý kênh`,
      sub: `Danh sách kênh nhóm và thành viên. Quyền quản trị không cho xem nội dung tin nhắn (kể cả ${data.direct_count} hội thoại cá nhân).`,
      actions: html`<button class="btn primary" data-aact="new">${icon('plus', 'sm')} Tạo kênh</button>`,
    })}
    ${simpleTable([
      { label: 'Kênh', render: (r) => html`<div class="row">${avatar({ full_name: cleanName(r.name), avatar_color: r.color }, 'sm')}<div style="min-width:0"><div class="bold">${r.name}</div>${r.description ? html`<div class="small muted ellipsis" style="max-width:420px">${r.description}</div>` : ''}</div></div>` },
      { label: 'Thành viên', cls: 'num', render: (r) => r.member_count },
      { label: 'Đồng bộ thành viên', render: (r) => (r.auto_scope ? badge(autoText(r), 'cyan') : html`<span class="small muted">Thủ công</span>`) },
      { label: 'Quyền đăng', render: (r) => (r.admin_only_post ? badge('Chỉ quản trị', 'orange') : html`<span class="small">Mọi thành viên</span>`) },
      { label: 'Quản trị kênh', render: (r) => html`<span class="small">${r.admin_names || '—'}</span>` },
      { label: 'Hoạt động gần nhất', render: (r) => html`<span class="small nowrap">${r.last_message_at ? fmtDateTime(r.last_message_at) : '—'}</span>` },
      { label: '', render: (r) => html`<div class="row nowrap" style="gap:4px">${r.is_member ? html`<a class="btn xs" href="#/chat/${r.id}">Mở</a>` : ''}<button class="btn xs" data-ainfo="${r.id}">${icon('users', 'sm')} Thành viên</button></div>` },
    ], data.items, { emptyText: 'Chưa có kênh nào' })}`);
  }
  on(host, 'click', '[data-ainfo]', (e, t) => openConvInfo(Number(t.dataset.ainfo), { onChanged: load, onGone: load }));
  on(host, 'click', '[data-aact]', async () => { const r = await openGroupForm(); if (r) load(); });
  await load();
}

// ------------------------------------------------------------------ Khung chat nổi (mọi trang) + huy hiệu
let shellBound = false;
const onChatRoute = () => /^#\/chat(\/|\?|$)/.test(location.hash);
function updateFab() {
  if (!S.fab) return;
  const hide = onChatRoute();
  S.fab.style.display = hide ? 'none' : '';
  if (hide) closePanel();
}
function closePanel() {
  if (!S.panel) return;
  S.panel.style.display = 'none';
  if (S.panelView) { S.panelView.destroy(); S.panelView = null; }
  S.panel.innerHTML = '';
}
function showPanelList() {
  if (S.panelView) { S.panelView.destroy(); S.panelView = null; }
  S.panel.innerHTML = String(html`<div class="card-head" style="padding:10px 12px"><h3>Tin nhắn</h3><div class="actions">
      <button class="btn xs ghost" data-fact="direct" title="Nhắn tin mới">${icon('plus', 'sm')}</button>
      <a class="btn xs ghost" href="#/chat" title="Mở trang Tin nhắn">${icon('external-link', 'sm')}</a>
      <button class="btn xs ghost" data-fact="close" title="Đóng">${icon('x', 'sm')}</button></div></div>
    <div data-flist style="flex:1;min-height:0;display:flex;flex-direction:column"></div>`);
  mountConvList($('[data-flist]', S.panel), { onOpen: (id) => showPanelConv(id) });
}
function showPanelConv(cid) {
  if (S.panelView) S.panelView.destroy();
  S.panel.innerHTML = '<div data-fconv style="flex:1;min-height:0;display:flex;flex-direction:column"></div>';
  S.panelView = mountConversation($('[data-fconv]', S.panel), cid, { compact: true, onBack: showPanelList, onClose: closePanel, onLeft: showPanelList });
}
function openPanel(cid = null) {
  if (!S.panel) return;
  S.panel.style.display = 'flex';
  if (cid) showPanelConv(cid); else showPanelList();
}
const reloadConvsSoon = debounce(() => { if (store.me) loadConvs().catch(() => {}); }, 1000);
function shellEvent(type, d) {
  if (type === 'message.new' || type === 'conversation.update' || type === 'conversation.removed'
    || (type === 'read' && d.user_id === meId()) || (type === 'message.update' && d.message && d.message.recalled)) refreshUnread();
  if (type === 'conversation.update' || type === 'conversation.removed') reloadConvsSoon(); // giữ trạng thái tắt thông báo mới nhất
  // Tin 1-1 mới khi không mở hội thoại đó: hiện thông báo nổi (không tạo thông báo chuông)
  const m = d.message;
  if (type === 'message.new' && d.kind === 'direct' && m && m.kind === 'text' && m.user_id !== meId() && !isConvVisible(d.conversation_id)) {
    const conv = (S.convs || []).find((c) => c.id === d.conversation_id);
    if (conv && conv.muted) return;
    const text = m.body ? (m.body.length > 90 ? `${m.body.slice(0, 89)}…` : m.body) : '[Tệp đính kèm]';
    toast(`${m.user_name}: ${text}`, 'info', 5000);
  }
}

export function onShell({ app }) {
  document.querySelectorAll('[data-chat-fab],[data-chat-panel]').forEach((n) => n.remove());
  const fab = el(html`<button class="icon-btn" data-chat-fab title="Tin nhắn" aria-label="Tin nhắn" style="position:fixed;right:22px;bottom:22px;width:54px;height:54px;border-radius:50%;background:var(--primary);color:#fff;box-shadow:var(--shadow-lg);z-index:90">${icon('message', 'lg')}<span class="dot" data-chat-count style="display:none;top:-2px;right:-2px">0</span></button>`);
  const panel = el(html`<div class="card" data-chat-panel style="position:fixed;right:22px;bottom:88px;width:380px;max-width:calc(100vw - 24px);height:580px;max-height:calc(100vh - 110px);z-index:91;display:none;flex-direction:column;overflow:hidden;box-shadow:var(--shadow-lg)"></div>`);
  (app || document.body).appendChild(fab);
  (app || document.body).appendChild(panel);
  S.fab = fab; S.panel = panel;
  fab.addEventListener('click', () => { if (panel.style.display === 'none') openPanel(); else closePanel(); });
  on(panel, 'click', '[data-fact]', (e, t) => {
    if (t.dataset.fact === 'close') closePanel();
    else if (t.dataset.fact === 'direct') openNewDirect((id) => showPanelConv(id));
  });
  updateFab();
  refreshUnread();
  loadConvs().catch(() => {});
  if (!shellBound) {
    shellBound = true;
    window.addEventListener('hashchange', updateFab);
    subscribe(null, shellEvent);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshUnread(); });
    // Phòng khi mất sự kiện lúc SSE kết nối lại
    setInterval(() => { if (store.me && document.visibilityState === 'visible') refreshUnread(); }, 120000);
  }
}

export default {
  routes: [
    { path: '/chat', render: chatPage },
    { path: '/chat/admin', render: adminPage },
    { path: '/chat/:id', render: chatPage },
  ],
  onShell,
};
