<template>
  <div>
    <PageHeader title="Ủy quyền" subtitle="Giao người khác xử lý thay đề xuất, nghỉ phép và quy trình trong thời gian vắng mặt">
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="reload">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="formOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo ủy quyền</span>
        </BaseButton>
      </template>
    </PageHeader>

    <SubNav :model-value="scope" :tabs="tabs" aria-label="Phạm vi xem ủy quyền" @update:model-value="switchScope" />

    <div v-if="current" class="stat-grid">
      <button type="button" class="stat-btn" @click="showOnly('mine', 'active')">
        <StatTile label="Tôi đang ủy quyền" :value="activeGiven.length" icon="send" tone="info" />
      </button>
      <button type="button" class="stat-btn" @click="showOnly('received', 'active')">
        <StatTile label="Tôi đang xử lý thay" :value="activeReceived.length" icon="inbox" tone="ok" />
      </button>
      <button type="button" class="stat-btn" @click="showOnly('related', 'upcoming')">
        <StatTile label="Sắp hiệu lực" :value="upcomingCount" icon="clock" tone="warn" />
      </button>
    </div>
    <div v-else-if="currentError" class="error-banner dl-gap" role="alert">
      <span>Không tải được tình trạng hiệu lực: {{ currentError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadCurrent">Thử lại</BaseButton>
    </div>

    <div v-if="activeReceived.length" class="info-banner dl-rec-banner">
      <div style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 200px">
        <AppIcon name="info" :size="16" />
        <span>Bạn đang xử lý thay: <b>{{ principalNames }}</b>.</span>
      </div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap">
        <BaseButton variant="secondary" size="sm" @click="$router.push('/requests')">Đề xuất chờ duyệt</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="$router.push('/timeoff')">Đơn nghỉ phép</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="$router.push('/workflow')">Phiếu quy trình</BaseButton>
      </div>
    </div>
    <div v-if="warnings.length" class="error-banner dl-gap" role="alert">
      <span>{{ warnings.join(' ') }}</span>
      <BaseButton variant="ghost" size="sm" @click="warnings = []">Đã hiểu</BaseButton>
    </div>

    <FilterBar v-model="q" placeholder="Tìm theo tên hoặc ghi chú..." @update:model-value="debouncedLoad">
      <NSelect v-model:value="status" :options="statusOptions" clearable placeholder="Trạng thái" aria-label="Lọc trạng thái" class="dl-sel" @update:value="loadList" />
      <NSelect v-model:value="scopeCode" :options="scopeOptions" clearable placeholder="Phạm vi" aria-label="Lọc phạm vi" class="dl-sel" @update:value="loadList" />
      <UserSelect v-if="scope === 'all'" v-model="userId" placeholder="Người liên quan" include-inactive class="dl-sel" @update:model-value="loadList" />
      <!-- Máy chủ chỉ xuất được CSV (?format=csv); ?format=xlsx trả JSON nên đã bỏ nút Excel. -->
      <BaseButton variant="ghost" size="sm" :loading="exporting === 'csv'" @click="exportFile('csv')">
        <AppIcon name="fileDown" :size="14" /><span>CSV (mở được bằng Excel)</span>
      </BaseButton>
    </FilterBar>

    <StateView
      :state="viewState" icon="key" :message="errorMsg"
      :title="viewState === 'empty' ? (hasFilter ? 'Không có bản ghi phù hợp' : 'Chưa có ủy quyền nào') : ''"
      @retry="loadList"
    >
      <template #action>
        <BaseButton v-if="viewState === 'empty' && hasFilter" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
      </template>
      <DataTable :columns="columns" :rows="rows" :selected-key="detailId" @row-click="(row) => openDetail(row.id)">
        <template #cell-principal_name="{ row }">
          <b>{{ row.principal_name || '—' }}</b>
          <div class="faint">{{ row.principal_department_name || '' }}</div>
        </template>
        <template #cell-delegate_name="{ row }">
          <b>{{ row.delegate_name || '—' }}</b>
          <div class="faint">{{ row.delegate_department_name || '' }}</div>
        </template>
        <template #cell-scopes="{ row }">
          {{ (row.scopes || []).map((c) => scopeLabels[c] || c).join(', ') || '—' }}
        </template>
        <template #cell-start_at="{ row }">
          <div class="tabular">{{ fmtDateTime(row.start_at) }}</div>
          <div class="faint tabular">đến {{ fmtDateTime(row.end_at) }}</div>
        </template>
        <template #cell-state="{ row }">
          <StatusChip :tone="STATE_TONES[row.state] || 'todo'">{{ stateLabels[row.state] || row.state }}</StatusChip>
        </template>
      </DataTable>
    </StateView>

    <DelegationFormModal
      :open="formOpen" :can-manage="canManage" :scope-options="scopeOptions"
      @close="formOpen = false" @saved="onSaved"
    />
    <DelegationDetailDrawer
      :delegation-id="detailId" :scope-labels="scopeLabels" :state-labels="stateLabels"
      @close="openDetail(null)" @changed="reload"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { delegationApi } from '@/api/delegation';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DelegationFormModal from './delegation/DelegationFormModal.vue';
import DelegationDetailDrawer from './delegation/DelegationDetailDrawer.vue';
import { STATE_LABELS, STATE_TONES } from './delegation/delegationState';

const toast = useToastStore();
const { route, setQuery, getParam } = useUrlQuery();

// 'related' = không gửi scope: máy chủ trả bản ghi tôi ủy quyền / được nhận / tạo hộ
const SCOPE_KEYS = ['related', 'mine', 'received', 'all'];
const readScope = () => (SCOPE_KEYS.includes(getParam('scope')) ? getParam('scope') : 'related');

const scope = ref(readScope());
const q = ref('');
const status = ref(null);
const scopeCode = ref(null);
const userId = ref(null);

const meta = ref(null);
const current = ref(null);
const currentError = ref('');
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const errorStatus = ref(0);
const exporting = ref('');
const warnings = ref([]);
const formOpen = ref(false);
const detailId = ref(Number(getParam('id')) || null);
let seq = 0;
let timer = null;

const canManage = computed(() => meta.value?.canManage === true);
const scopeLabels = computed(() => meta.value?.scopes || {});
const stateLabels = computed(() => meta.value?.statuses || STATE_LABELS);
const scopeOptions = computed(() => Object.entries(scopeLabels.value).map(([value, label]) => ({ value, label })));
const statusOptions = computed(() => [
  ...Object.entries(stateLabels.value).map(([value, label]) => ({ value, label })),
  { value: 'open', label: 'Đang và sắp hiệu lực' }
]);

const tabs = computed(() => {
  const list = [
    { key: 'related', label: 'Liên quan đến tôi' },
    { key: 'mine', label: 'Tôi ủy quyền' },
    { key: 'received', label: 'Tôi được nhận' }
  ];
  if (canManage.value) list.push({ key: 'all', label: 'Toàn cơ quan' });
  return list;
});

const columns = [
  { key: 'principal_name', label: 'Người ủy quyền', minWidth: 160 },
  { key: 'delegate_name', label: 'Người nhận', minWidth: 160 },
  { key: 'scopes', label: 'Phạm vi', minWidth: 180, sortable: false },
  { key: 'start_at', label: 'Thời hạn', width: 185 },
  { key: 'state', label: 'Trạng thái', width: 150 }
];

const activeGiven = computed(() => (current.value?.given || []).filter((d) => d.state === 'active'));
const activeReceived = computed(() => (current.value?.received || []).filter((d) => d.state === 'active'));
const upcomingCount = computed(() => [...(current.value?.given || []), ...(current.value?.received || [])].filter((d) => d.state === 'upcoming').length);
const principalNames = computed(() => [...new Set(activeReceived.value.map((d) => d.principal_name || '—'))].join(', '));

const hasFilter = computed(() => !!(q.value.trim() || status.value || scopeCode.value || (scope.value === 'all' && userId.value)));
const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorStatus.value === 403) return 'forbidden';
  if (errorMsg.value) return 'error';
  return rows.value.length ? 'ready' : 'empty';
});

function listQuery() {
  return {
    scope: scope.value === 'related' ? '' : scope.value,
    status: status.value,
    scope_code: scopeCode.value,
    user_id: scope.value === 'all' ? userId.value : null,
    q: q.value.trim()
  };
}

async function loadList() {
  clearTimeout(timer);
  const mine = ++seq;
  loading.value = true;
  errorMsg.value = '';
  errorStatus.value = 0;
  try {
    const res = await delegationApi.list(listQuery());
    if (mine === seq) rows.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (mine === seq) {
      errorMsg.value = e.message || 'Không tải được danh sách ủy quyền.';
      errorStatus.value = e.status || 0;
    }
  } finally {
    if (mine === seq) loading.value = false;
  }
}

async function loadCurrent() {
  currentError.value = '';
  try {
    current.value = await delegationApi.current();
  } catch (e) {
    current.value = null;
    currentError.value = e.message;
  }
}

async function loadMeta() {
  try {
    meta.value = await delegationApi.meta();
  } catch (e) {
    toast.push(e.message || 'Không tải được cấu hình ủy quyền.', 'danger');
  }
}

function reload() {
  if (!meta.value) loadMeta();
  loadCurrent();
  loadList();
}

function debouncedLoad() {
  clearTimeout(timer);
  timer = setTimeout(loadList, 300);
}

function switchScope(next) {
  scope.value = next;
  setQuery({ scope: next === 'related' ? '' : next });
  loadList();
}

function showOnly(nextScope, nextStatus) {
  status.value = nextStatus;
  switchScope(nextScope);
}

function resetFilters() {
  q.value = '';
  status.value = null;
  scopeCode.value = null;
  userId.value = null;
  loadList();
}

function openDetail(id) {
  detailId.value = id;
  setQuery({ id });
}

function onSaved(res) {
  formOpen.value = false;
  warnings.value = res?.warnings || [];
  toast.push(res?.state === 'upcoming' ? 'Đã tạo ủy quyền, sẽ hiệu lực theo lịch.' : 'Đã tạo ủy quyền, hiệu lực ngay.', 'ok');
  reload();
}

async function exportFile(format) {
  exporting.value = format;
  try {
    await delegationApi.export(listQuery(), format);
  } catch (e) {
    toast.push(e.message || 'Không xuất được tệp.', 'danger');
  } finally {
    exporting.value = '';
  }
}

// Liên kết thông báo (/delegation?scope=received) khi đang ở sẵn trang này
watch(() => route.query.scope, () => {
  if (route.name !== 'delegation' || readScope() === scope.value) return;
  scope.value = readScope();
  loadList();
});

onMounted(reload);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
.stat-btn { border: none; background: transparent; padding: 0; text-align: left; cursor: pointer; }
.dl-gap { margin-bottom: 16px; }
.dl-sel { width: 190px; }
@media (max-width: 720px) { .stat-grid { grid-template-columns: 1fr; } .dl-sel { width: 100%; } }
</style>
