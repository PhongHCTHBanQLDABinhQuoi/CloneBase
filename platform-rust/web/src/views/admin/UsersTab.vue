<template>
  <FilterBar v-model="q" placeholder="Tìm họ tên, tài khoản, email, điện thoại..." @update:model-value="debounced">
    <NSelect v-model:value="filters.status" placeholder="Trạng thái" aria-label="Trạng thái" :options="statusOptions" class="adm-sel" @update:value="applyFilters" />
    <NSelect v-model:value="filters.type" clearable placeholder="Loại tài khoản" :options="typeOptions" class="adm-sel" @update:value="applyFilters" />
    <NSelect v-model:value="filters.role" clearable placeholder="Vai trò" :options="roleOptions" class="adm-sel" @update:value="applyFilters" />
    <DeptSelect v-model="filters.department_id" placeholder="Phòng ban" class="adm-sel" @update:model-value="applyFilters" />
  </FilterBar>

  <div class="adm-bar">
    <div class="adm-row">
      <span class="faint">{{ rows.length }} tài khoản · {{ rows.filter((u) => u.status === 'active').length }} đang hoạt động</span>
      <template v-if="canManage && checked.length">
        <b>Đã chọn {{ checked.length }}:</b>
        <NSelect v-model:value="bulk.action" placeholder="Thao tác hàng loạt" :options="bulkOptions" class="adm-sel" />
        <DeptSelect v-if="bulk.action === 'set_department'" v-model="bulk.department_id" class="adm-sel" />
        <NSelect v-if="bulk.action === 'add_role' || bulk.action === 'remove_role'" v-model:value="bulk.role" placeholder="Vai trò" :options="bulkRoleOptions" class="adm-sel" />
        <BaseButton size="sm" variant="warn" :disabled="!bulkReady" @click="askBulk">Thực hiện</BaseButton>
      </template>
    </div>
    <div class="adm-row">
      <BaseButton size="sm" variant="secondary" :loading="busy" @click="exportCsv">Xuất CSV</BaseButton>
      <BaseButton v-if="canManage" size="sm" variant="secondary" @click="importOpen = true">Nhập từ tệp</BaseButton>
      <BaseButton v-if="canManage" size="sm" @click="openForm(null)"><AppIcon name="plus" :size="15" /><span>Tạo tài khoản</span></BaseButton>
    </div>
  </div>

  <div v-if="bulkResult?.skipped?.length" class="adm-note">
    Đã xử lý {{ bulkResult.done }} tài khoản. Bỏ qua: {{ bulkResult.skipped.join('; ') }}
  </div>

  <StateView :state="list.state === 'ready' && !rows.length ? 'empty' : list.state" :message="list.message" icon="users" title="" @retry="list.load">
    <DataTable v-model:checked-keys="checked" :columns="cols" :rows="rows" :checkable="canManage" :loading="list.loading" :selected-key="selectedId" @row-click="(r) => setQuery({ id: r.id })">
      <template #cell-full_name="{ row }">
        <div class="adm-person">
          <UserAvatar :name="row.full_name" :url="row.avatar_url" :color="row.avatar_color" :size="28" />
          <div style="min-width: 0">
            <b>{{ row.full_name }}</b>
            <span v-if="row.account_type === 'guest'" class="adm-tag warn">Khách{{ row.guest_org ? ` · ${row.guest_org}` : '' }}</span>
            <span v-else-if="row.account_type === 'service'" class="adm-tag">Dịch vụ</span>
            <div class="faint">@{{ row.username }}</div>
          </div>
        </div>
      </template>
      <template #cell-department_name="{ row }">
        {{ row.department_name || '—' }} <span v-if="row.is_manager" class="adm-tag">Quản lý</span>
      </template>
      <template #cell-position_name="{ row }">
        {{ row.position_name || '—' }}
        <div v-if="row.title" class="faint">{{ row.title }}</div>
        <div v-if="row.manager_name" class="faint">QL trực tiếp: {{ row.manager_name }}</div>
      </template>
      <template #cell-roles="{ row }">
        <span v-for="c in row.roles || []" :key="c" class="adm-role" :style="{ color: ROLE_COLORS[c] || ROLE_COLORS.staff }">{{ roleName(c) }}</span>
        <span v-if="!(row.roles || []).length">—</span>
      </template>
      <template #cell-last_login_at="{ row }">{{ canManage ? fmtDateTime(row.last_login_at, 'Chưa đăng nhập') : '—' }}</template>
      <template #cell-status="{ row }">
        <StatusChip :tone="row.status !== 'active' ? 'cancelled' : isLocked(row) ? 'review' : 'done'">
          {{ row.status !== 'active' ? 'Vô hiệu' : isLocked(row) ? 'Tạm khóa' : 'Hoạt động' }}
        </StatusChip>
        <span v-if="row.twofa" class="adm-tag">2 lớp</span>
        <div v-if="row.must_change_password && row.account_type !== 'service'" class="faint">Chờ đổi MK</div>
        <div v-if="row.expires_at" :class="['faint', { 'adm-overdue': String(row.expires_at).slice(0, 10) < today }]">Hết hạn {{ fmtDate(row.expires_at) }}</div>
      </template>
      <template #cell-_actions="{ row }">
        <div class="adm-row" style="flex-wrap: nowrap">
          <BaseButton size="sm" variant="secondary" @click="openForm(row)">Sửa</BaseButton>
          <NDropdown trigger="click" :options="rowMenu(row)" @select="(k) => onRowMenu(k, row)">
            <BaseButton size="sm" variant="ghost" :aria-label="`Thao tác khác với ${row.full_name}`"><AppIcon name="more" :size="15" /></BaseButton>
          </NDropdown>
        </div>
      </template>
    </DataTable>
  </StateView>

  <UserDrawer
    :open="selectedId !== null && list.state === 'ready'"
    :user="selected"
    :roles="roles"
    :can-manage="canManage"
    @close="setQuery({ id: '' })"
    @edit="openForm"
    @changed="list.load"
  />
  <UserFormModal :open="formOpen" :user="editing" :roles="roles" :modules="modules" :can-roles="canRoles" @close="formOpen = false" @saved="onSaved" />
  <UserImportModal :open="importOpen" @close="importOpen = false" @saved="onImported" />
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
  <SecretModal :items="secrets" title="Mật khẩu tạm" @close="secrets = []" />
  <SecretModal :items="links" :title="LINK_TITLE" @close="links = []" />
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NDropdown, NSelect } from 'naive-ui';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import { fmtDate, fmtDateTime, todayIso } from '@/utils/format';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserDrawer from './UserDrawer.vue';
import UserFormModal from './UserFormModal.vue';
import UserImportModal from './UserImportModal.vue';
import SecretModal from './SecretModal.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { useUrlState } from '@/composables/useUrlState';
import { ACCOUNT_TYPES, ROLE_COLORS, isLocked, listOf, toOptions, lockAccount, useAction, useConfirm, useLoader, LINK_TITLE, linkItems } from './shared';

const auth = useAuthStore();
const { setQuery, getParam } = useUrlQuery();
const { state: urlState, sync: syncUrl } = useUrlState(
  { q: '', status: '', type: '', role: '', department_id: '' },
  { types: { department_id: 'string' } }
);
const canManage = computed(() => auth.hasPerm('admin.users.manage'));
const canRoles = computed(() => auth.hasPerm('admin.roles.manage'));
const isSysadmin = computed(() => !!auth.user?.is_admin);

const q = ref(urlState.q || '');
const filters = reactive({
  status: urlState.status || 'active',
  type: urlState.type || null,
  role: urlState.role || null,
  department_id: urlState.department_id ? Number(urlState.department_id) || null : null
});
const query = () => ({ q: q.value.trim(), ...filters, status: filters.status === 'all' ? '' : filters.status });
const list = useLoader(async () => listOf(await adminApi.users(query())));
function applyFilters() {
  syncUrl({
    q: q.value.trim(),
    status: filters.status || '',
    type: filters.type || '',
    role: filters.role || '',
    department_id: filters.department_id ? String(filters.department_id) : ''
  });
  list.load();
}
const rows = computed(() => list.data || []);
const roles = ref([]);
const modules = ref([]);
const checked = ref([]);

const selectedId = computed(() => (getParam('id') ? Number(getParam('id')) : null));
const selected = computed(() => rows.value.find((u) => u.id === selectedId.value) || null);

const statusOptions = [{ value: 'active', label: 'Đang hoạt động' }, { value: 'disabled', label: 'Vô hiệu' }, { value: 'all', label: 'Mọi trạng thái' }];
const typeOptions = toOptions(ACCOUNT_TYPES);
const roleOptions = computed(() => roles.value.map((r) => ({ value: r.code, label: r.name })));
const bulkRoleOptions = computed(() => roleOptions.value.filter((r) => isSysadmin.value || r.value !== 'admin'));
const cols = computed(() => [
  { key: 'full_name', label: 'Họ và tên', minWidth: 220 },
  { key: 'department_name', label: 'Phòng ban', width: 150 },
  { key: 'position_name', label: 'Chức danh / Vị trí', width: 170 },
  { key: 'roles', label: 'Vai trò', width: 150, sortable: false },
  { key: 'last_login_at', label: 'Đăng nhập gần nhất', width: 140 },
  { key: 'status', label: 'Trạng thái', width: 150 },
  ...(canManage.value ? [{ key: '_actions', label: '', width: 120 }] : [])
]);
const today = todayIso();
const roleName = (c) => roles.value.find((r) => r.code === c)?.name || c;
const isProtected = (u) => u.id !== auth.user?.id && !isSysadmin.value && !!u.roles?.includes('admin');
function rowMenu(u) {
  const o = [{ key: 'open', label: 'Xem chi tiết' }];
  if (!isProtected(u)) o.push({ key: 'reset', label: 'Đặt lại mật khẩu' });
  if (u.status !== 'active') o.push({ key: 'enable', label: 'Kích hoạt lại' });
  else {
    if (isLocked(u)) o.push({ key: 'unlock', label: 'Mở khóa đăng nhập' });
    if (u.id !== auth.user?.id && !isProtected(u)) o.push({ key: 'disable', label: 'Vô hiệu tài khoản' });
  }
  return o;
}
function onRowMenu(key, u) {
  if (key === 'open') return setQuery({ id: u.id });
  const who = `@${u.username} (${u.full_name})`;
  const act = (title, message, fn, done, danger = true) =>
    confirm.ask({ title, message, danger, action: () => run(async () => { await fn(); list.load(); }, done) });
  if (key === 'reset') {
    return act('Đặt lại mật khẩu', `Đặt mật khẩu tạm mới cho ${who} và đăng xuất mọi phiên?`, async () => {
      const out = await adminApi.resetPassword(u.id);
      if (out?.password) secrets.value = [{ label: who, value: out.password }];
    }, 'Đã đặt lại mật khẩu');
  }
  if (key === 'disable') {
    return confirm.ask({ title: 'Vô hiệu tài khoản', message: `Vô hiệu ${who} và đăng xuất mọi phiên?`, action: () => lockAccount(confirm, (force) => adminApi.setStatus(u.id, 'disabled', force), () => { toast.push('Đã vô hiệu', 'ok'); list.load(); }, toast) });
  }
  act('Mở khóa', `Cho phép ${who} đăng nhập lại?`, () => adminApi.setStatus(u.id, 'active'), 'Đã mở khóa', false);
}

const { busy, run, toast } = useAction();
const confirm = useConfirm();
const secrets = ref([]);
const links = ref([]);
const bulk = reactive({ action: null, department_id: null, role: null });
const bulkResult = ref(null);
const bulkOptions = computed(() => {
  const o = [
    { value: 'disable', label: 'Khóa' },
    { value: 'enable', label: 'Mở khóa' },
    { value: 'reset_password', label: 'Đặt lại mật khẩu' },
    { value: 'password_link', label: 'Cấp liên kết đặt mật khẩu' },
    { value: 'set_department', label: 'Chuyển phòng ban' }
  ];
  if (canRoles.value) o.push({ value: 'add_role', label: 'Gán vai trò' }, { value: 'remove_role', label: 'Gỡ vai trò' });
  return o;
});
const bulkReady = computed(() => {
  if (!bulk.action) return false;
  if (bulk.action === 'set_department') return !!bulk.department_id;
  if (bulk.action.endsWith('_role')) return !!bulk.role;
  return true;
});

function askBulk() {
  const label = bulkOptions.value.find((o) => o.value === bulk.action)?.label;
  const body = { ids: checked.value.slice(), action: bulk.action };
  if (bulk.action === 'set_department') body.department_id = bulk.department_id;
  if (bulk.action.endsWith('_role')) body.role = bulk.role;
  const names = body.ids.map((id) => rows.value.find((u) => u.id === id)?.full_name || `#${id}`);
  const shown = names.slice(0, 5).join(', ') + (names.length > 5 ? ` và ${names.length - 5} người khác` : '');
  confirm.ask({
    title: `${label} hàng loạt`,
    message: `Áp dụng "${label}" cho ${body.ids.length} tài khoản: ${shown}?`,
    action: () => run(async () => {
      const out = await adminApi.bulkUsers(body);
      bulkResult.value = out;
      secrets.value = listOf(out?.passwords).map((p) => ({ label: `${p.full_name} (@${p.username})`, value: p.password }));
      links.value = linkItems(out?.links);
      checked.value = [];
      bulk.action = null;
      list.load();
    }, 'Đã thực hiện thao tác hàng loạt')
  });
}

const formOpen = ref(false);
const importOpen = ref(false);
const editing = ref(null);
function openForm(u) {
  editing.value = u;
  if (u) setQuery({ id: '' });
  formOpen.value = true;
}
function onSaved(out) {
  formOpen.value = false;
  links.value = linkItems(out?.links);
  list.load();
}
function onImported(out) {
  links.value = linkItems(out?.links);
  list.load();
}
function exportCsv() {
  run(() => adminApi.exportUsers(query()));
}

let timer = null;
function debounced() {
  clearTimeout(timer);
  timer = setTimeout(applyFilters, 300);
}
onBeforeUnmount(() => clearTimeout(timer));
watch(rows, (r) => {
  const ids = new Set(r.map((u) => u.id));
  checked.value = checked.value.filter((id) => ids.has(id));
});
onMounted(async () => {
  list.load();
  const [r, m] = await Promise.allSettled([adminApi.roles(), adminApi.modules()]);
  if (r.status === 'fulfilled') roles.value = listOf(r.value);
  if (m.status === 'fulfilled') modules.value = listOf(m.value);
});
</script>
