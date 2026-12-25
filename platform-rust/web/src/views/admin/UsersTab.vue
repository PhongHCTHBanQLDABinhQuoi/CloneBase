<template>
  <FilterBar v-model="q" placeholder="Tìm họ tên, tài khoản, email, điện thoại..." @update:model-value="debounced">
    <NSelect v-model:value="filters.status" clearable placeholder="Trạng thái" :options="statusOptions" class="adm-sel" @update:value="applyFilters" />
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
        <b>{{ row.full_name }}</b>
        <div class="faint">@{{ row.username }}{{ row.department_name ? ` · ${row.department_name}` : '' }}</div>
      </template>
      <template #cell-roles="{ row }">{{ (row.roles || []).join(', ') || '—' }}</template>
      <template #cell-account_type="{ row }">{{ ACCOUNT_TYPES[row.account_type] || row.account_type }}</template>
      <template #cell-status="{ row }">
        <StatusChip :tone="row.status === 'active' ? 'done' : 'cancelled'">{{ row.status === 'active' ? 'Hoạt động' : 'Đã khóa' }}</StatusChip>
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
  <UserImportModal :open="importOpen" @close="importOpen = false" @saved="list.load" />
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
  <SecretModal :items="secrets" title="Mật khẩu tạm" @close="secrets = []" />
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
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
import { ACCOUNT_TYPES, listOf, toOptions, useAction, useConfirm, useLoader } from './shared';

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
  status: urlState.status || null,
  type: urlState.type || null,
  role: urlState.role || null,
  department_id: urlState.department_id ? Number(urlState.department_id) || null : null
});
const list = useLoader(async () => listOf(await adminApi.users({ q: q.value.trim(), ...filters })));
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

const statusOptions = [{ value: 'active', label: 'Hoạt động' }, { value: 'disabled', label: 'Đã khóa' }];
const typeOptions = toOptions(ACCOUNT_TYPES);
const roleOptions = computed(() => roles.value.map((r) => ({ value: r.code, label: r.name })));
const bulkRoleOptions = computed(() => roleOptions.value.filter((r) => isSysadmin.value || r.value !== 'admin'));
const cols = [
  { key: 'full_name', label: 'Họ tên / tài khoản', minWidth: 200 },
  { key: 'position_name', label: 'Chức danh', width: 150 },
  { key: 'roles', label: 'Vai trò', width: 140, sortable: false },
  { key: 'account_type', label: 'Loại', width: 140 },
  { key: 'status', label: 'Trạng thái', width: 110 }
];

const { busy, run } = useAction();
const confirm = useConfirm();
const secrets = ref([]);
const bulk = reactive({ action: null, department_id: null, role: null });
const bulkResult = ref(null);
const bulkOptions = computed(() => {
  const o = [
    { value: 'disable', label: 'Khóa' },
    { value: 'enable', label: 'Mở khóa' },
    { value: 'reset_password', label: 'Đặt lại mật khẩu' },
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
  confirm.ask({
    title: `${label} hàng loạt`,
    message: `Áp dụng "${label}" cho ${body.ids.length} tài khoản đã chọn?`,
    action: () => run(async () => {
      const out = await adminApi.bulkUsers(body);
      bulkResult.value = out;
      secrets.value = listOf(out?.passwords).map((p) => ({ label: `${p.full_name} (@${p.username})`, value: p.password }));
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
function onSaved() {
  formOpen.value = false;
  list.load();
}
function exportCsv() {
  run(() => adminApi.exportUsers({ q: q.value.trim(), ...filters }));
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
