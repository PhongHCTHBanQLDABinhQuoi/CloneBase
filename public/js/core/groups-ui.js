// Giao diện NHÓM NGƯỜI DÙNG ngoài phòng ban (tổ công tác, ban chỉ đạo, hội đồng…): danh sách, tạo/sửa, thành viên, vai trò thừa hưởng.
// Dùng chung cho Danh bạ (thẻ "Nhóm công tác") và Quản trị hệ thống (thẻ "Nhóm người dùng").
import { api } from './api.js';
import { store } from './store.js';
import {
  html, $, on, icon, badge, userCell, fmtDate, formModal, modal, confirmDialog, toast, toastError, empty, userPicker, unaccent,
} from './ui.js';

export const GROUP_KINDS = [
  { value: 'taskforce', label: 'Tổ công tác' }, { value: 'steering', label: 'Ban chỉ đạo' }, { value: 'council', label: 'Hội đồng' },
  { value: 'committee', label: 'Tiểu ban' }, { value: 'other', label: 'Nhóm khác' },
];

/** Hộp thoại tạo / sửa nhóm. roles: danh sách vai trò [{code,name}] khi người dùng có quyền gán vai trò. Trả về true khi đã lưu. */
export async function groupForm(group = null, { roles = null } = {}) {
  const canAll = store.can('admin.groups.manage');
  const detail = group ? await api.get(`/groups/${group.id}`) : null;
  const managers = detail ? detail.members.filter((m) => m.role === 'manager').map((m) => m.user_id) : [];
  const members = detail ? detail.members.filter((m) => m.role !== 'manager').map((m) => m.user_id) : [];
  const fields = [
    { name: 'name', label: 'Tên nhóm', required: true, full: true, placeholder: 'VD: Tổ công tác giải phóng mặt bằng dự án…' },
    { name: 'kind', label: 'Loại nhóm', type: 'select', options: GROUP_KINDS, required: true, disabled: !!group && !canAll },
    { name: 'code', label: 'Mã nhóm (viết tắt)' },
    { name: 'decision_ref', label: 'Căn cứ thành lập', placeholder: 'VD: Quyết định số …/QĐ-BQLDA', full: true },
    { name: 'start_date', label: 'Ngày bắt đầu', type: 'date' }, { name: 'end_date', label: 'Ngày kết thúc', type: 'date' },
    { name: 'description', label: 'Nhiệm vụ của nhóm', type: 'textarea', rows: 3 },
    { name: 'manager_ids', label: 'Người quản lý nhóm', type: 'users', help: 'Được thêm, gỡ thành viên của nhóm' },
    { name: 'member_ids', label: 'Thành viên', type: 'users' },
    roles ? { name: 'roles', label: 'Vai trò hệ thống thành viên được thừa hưởng', type: 'checks', options: roles.filter((r) => r.code !== 'admin').map((r) => ({ value: r.code, label: r.name })),
      help: 'Thành viên nhóm có thêm các quyền của vai trò được chọn trong thời gian thuộc nhóm. Không gán được vai trò Quản trị hệ thống.' } : null,
  ].filter(Boolean);
  const values = detail ? { ...detail, manager_ids: managers, member_ids: members, roles: detail.roles.map((r) => r.code) } : { kind: 'taskforce', manager_ids: [], member_ids: [] };
  const r = await formModal({
    title: group ? `Sửa nhóm: ${group.name}` : 'Tạo nhóm người dùng', size: 'lg', fields, values,
    onSubmit: (v) => {
      if (v.start_date && v.end_date && v.end_date < v.start_date) throw new Error('Ngày kết thúc phải sau ngày bắt đầu');
      const body = { ...v };
      if (!roles) delete body.roles;
      if (group && !canAll) delete body.kind;
      return group ? api.put(`/groups/${group.id}`, body) : api.post('/groups', body);
    },
  });
  if (r) { toast(group ? 'Đã lưu nhóm' : 'Đã tạo nhóm', 'success'); await store.loadGroups(true); return true; }
  return false;
}

/** Hộp thoại thành viên nhóm: xem; người quản lý nhóm / quản trị thêm, gỡ, đổi vai trò trong nhóm. */
export async function groupMembersModal(groupId, { onChange } = {}) {
  let changed = false;
  let picker = null;
  const m = modal({
    title: 'Thành viên nhóm', size: 'lg', body: html`<div data-gm>${empty('Đang tải…', 'users')}</div>`, footer: html`<button class="btn" data-close>Đóng</button>`,
    onClose: () => { if (changed && onChange) onChange(); },
  });
  const host = $('[data-gm]', m.el);
  async function load() {
    let g;
    try { g = await api.get(`/groups/${groupId}`); } catch (e) { host.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); return; }
    m.setTitle(`Thành viên: ${g.name}`);
    const can = g.can_manage;
    host.innerHTML = String(html`<div class="row wrap mb">${badge(g.kind_label, 'blue')}${g.decision_ref ? html`<span class="small muted">${g.decision_ref}</span>` : ''}
        ${g.start_date || g.end_date ? html`<span class="small muted">Thời gian: ${fmtDate(g.start_date) || '…'} đến ${fmtDate(g.end_date) || '…'}</span>` : ''}
        ${g.roles.length ? html`<span class="small">Vai trò thừa hưởng: ${g.roles.map((r) => badge(r.name, 'violet'))}</span>` : ''}</div>
      ${g.description ? html`<p class="small">${g.description}</p>` : ''}
      ${can ? html`<div class="card card-body mb"><div class="bold small mb">Thêm thành viên</div><div data-add-picker></div>
        <div class="row mt"><label class="check small"><input type="checkbox" data-add-manager> Là người quản lý nhóm</label><button class="btn primary sm ml-auto" data-add>${icon('plus', 'sm')} Thêm vào nhóm</button></div></div>` : ''}
      ${g.members.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng, đơn vị</th><th>Vai trò trong nhóm</th><th>Nhiệm vụ trong nhóm</th>${can ? html`<th></th>` : ''}</tr></thead>
        <tbody>${g.members.map((x) => html`<tr><td>${userCell(store.user(x.user_id) || { full_name: x.full_name })}${x.status !== 'active' ? html` ${badge('Đã nghỉ', 'gray')}` : ''}${x.account_type === 'guest' ? html` <span class="badge guest">Khách</span>` : ''}</td>
          <td class="small">${x.department_name || ''}</td><td>${x.role === 'manager' ? badge('Quản lý nhóm', 'blue') : 'Thành viên'}</td><td class="small">${x.position || ''}</td>
          ${can ? html`<td class="nowrap"><button class="btn xs ghost" data-pos="${x.user_id}" title="Ghi nhiệm vụ trong nhóm">${icon('edit', 'sm')}</button>
            <button class="btn xs ghost" data-role="${x.user_id}" data-cur="${x.role}">${x.role === 'manager' ? 'Bỏ quản lý' : 'Đặt quản lý'}</button>
            <button class="btn xs ghost" data-rm="${x.user_id}" title="Gỡ khỏi nhóm">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table></div>`
    : empty('Nhóm chưa có thành viên', 'users')}`);
    if (can) {
      picker = userPicker($('[data-add-picker]', host), { multi: true, placeholder: 'Tìm người cần thêm…', filter: (u) => !g.members.some((x) => x.user_id === u.id) });
    }
  }
  on(host, 'click', '[data-add]', async () => {
    const ids = picker ? picker.getValue() : [];
    if (!ids.length) { toast('Chọn người cần thêm', 'warning'); return; }
    try {
      await api.post(`/groups/${groupId}/members`, { user_ids: ids, role: $('[data-add-manager]', host).checked ? 'manager' : 'member' });
      changed = true; toast(`Đã thêm ${ids.length} người`, 'success'); await load();
    } catch (e) { toastError(e); }
  });
  on(host, 'click', '[data-rm]', async (e, t) => {
    const u = store.user(t.dataset.rm);
    if (!(await confirmDialog(`Gỡ ${u ? u.full_name : 'người này'} khỏi nhóm?`, { danger: true, okText: 'Gỡ khỏi nhóm' }))) return;
    try { await api.del(`/groups/${groupId}/members/${t.dataset.rm}`); changed = true; await load(); } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-role]', async (e, t) => {
    try { await api.post(`/groups/${groupId}/members`, { user_ids: [Number(t.dataset.role)], role: t.dataset.cur === 'manager' ? 'member' : 'manager' }); changed = true; await load(); } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-pos]', async (e, t) => {
    const r = await formModal({ title: 'Nhiệm vụ trong nhóm', size: 'sm', fields: [{ name: 'position', label: 'Nhiệm vụ (VD: Tổ trưởng, Thư ký)', full: true }] });
    if (!r) return;
    try { await api.post(`/groups/${groupId}/members`, { user_ids: [Number(t.dataset.pos)], position: r.position }); changed = true; await load(); } catch (err) { toastError(err); }
  });
  await load();
  return m;
}

/** Bảng danh sách nhóm (có tìm kiếm). opts: { manage: hiện nút tạo/sửa/xóa (quyền admin.groups.manage), roles, reload } */
export async function mountGroups(el, { manage = false, roles = null, reload, openId = null } = {}) {
  let groups = [];
  try { groups = await store.loadGroups(true); } catch (e) { el.innerHTML = String(html`<div class="card card-body text-danger">${e.message}</div>`); return; }
  let q = '';
  const draw = () => {
    const nq = unaccent(q.trim());
    const list = groups.filter((g) => !nq || unaccent(`${g.name} ${g.code || ''} ${g.kind_label}`).includes(nq));
    $('[data-glist]', el).innerHTML = String(list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên nhóm</th><th>Loại</th><th class="num">Thành viên</th><th>Người quản lý</th><th>Vai trò thừa hưởng</th><th>Thời gian</th><th></th></tr></thead>
      <tbody>${list.map((g) => html`<tr class="clickable" data-open="${g.id}"><td><b>${g.name}</b>${g.code ? html` <span class="small muted">(${g.code})</span>` : ''}${g.my_role ? html` ${badge(g.my_role === 'manager' ? 'Tôi quản lý' : 'Tôi là thành viên', 'cyan')}` : ''}
          ${g.decision_ref ? html`<div class="small muted">${g.decision_ref}</div>` : ''}</td>
        <td>${g.kind_label}</td><td class="num">${g.member_count}</td>
        <td class="small">${g.manager_ids.map((id) => (store.user(id) || {}).full_name).filter(Boolean).join(', ') || html`<span class="muted">Chưa có</span>`}</td>
        <td>${g.roles.length ? g.roles.map((r) => badge(r.name, 'violet')) : html`<span class="small muted">Không</span>`}</td>
        <td class="small nowrap">${g.start_date || g.end_date ? `${fmtDate(g.start_date) || '…'} đến ${fmtDate(g.end_date) || '…'}` : ''}</td>
        <td class="nowrap">${g.can_manage ? html`<button class="btn xs" data-edit="${g.id}">${icon('edit', 'sm')} Sửa</button>` : ''}
          ${manage && store.can('admin.groups.manage') ? html` <button class="btn xs ghost" data-del="${g.id}" title="Xóa nhóm">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty(groups.length ? 'Không có nhóm phù hợp' : 'Chưa có nhóm người dùng nào', 'users')}</div>`);
  };
  el.innerHTML = String(html`<div class="filters"><input type="search" placeholder="Tìm tên nhóm" data-gq>
      <span class="small muted">Nhóm ngoài phòng ban: tổ công tác, ban chỉ đạo, hội đồng. Dùng để chọn nhanh người khi giao việc, mời họp (nút "Chọn theo nhóm").</span>
      ${manage && store.can('admin.groups.manage') ? html`<button class="btn primary ml-auto" data-new>${icon('plus', 'sm')} Tạo nhóm</button>` : ''}</div>
    <div data-glist></div>`);
  draw();
  const refresh = async () => { if (reload) reload(); else { groups = await store.loadGroups(true); draw(); } };
  $('[data-gq]', el).addEventListener('input', (e) => { q = e.target.value; draw(); });
  on(el, 'click', '[data-new]', async () => { if (await groupForm(null, { roles })) refresh(); });
  on(el, 'click', '[data-edit]', async (e, t) => {
    e.stopPropagation();
    const g = groups.find((x) => x.id === Number(t.dataset.edit));
    if (g && await groupForm(g, { roles: store.can('admin.roles.manage') ? roles : null })) refresh();
  });
  on(el, 'click', '[data-del]', async (e, t) => {
    e.stopPropagation();
    const g = groups.find((x) => x.id === Number(t.dataset.del));
    if (!g || !(await confirmDialog(`Xóa nhóm "${g.name}"? Thành viên không còn thừa hưởng vai trò của nhóm.`, { danger: true, okText: 'Xóa nhóm' }))) return;
    try { await api.del(`/groups/${g.id}`); toast('Đã xóa nhóm', 'success'); refresh(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-open]', (e, t) => { if (e.target.closest('button')) return; groupMembersModal(Number(t.dataset.open), { onChange: refresh }); });
  if (openId && groups.some((g) => g.id === Number(openId))) groupMembersModal(Number(openId), { onChange: refresh });
}
