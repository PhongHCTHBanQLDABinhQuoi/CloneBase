<template>
  <div>
    <PageHeader title="Ủy quyền" subtitle="Giao người khác xử lý thay đề xuất, nghỉ phép và quy trình trong thời gian vắng mặt">
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="reload">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openForm()">
          <AppIcon name="plus" :size="16" />
          <span>Tạo ủy quyền</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div v-for="s in suggestions" :key="s.id" class="dl-suggest" role="status">
      <span>Bạn có đơn <b>{{ s.type_name }}</b> đã duyệt từ <span class="tabular">{{ fmtDate(s.from_date) }}</span> đến <span class="tabular">{{ fmtDate(s.to_date) }}</span> mà chưa ủy quyền cho ai.</span>
      <BaseButton size="sm" variant="secondary" @click="openForm({ preset: { from: s.from_date, to: s.to_date, note: s.type_name } })">Tạo ủy quyền cho đợt này</BaseButton>
    </div>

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

    <div v-if="activeReceived.length || activeGiven.length || upcomingList.length" class="dl-now">
      <article v-for="d in activeReceived" :key="`r-${d.id}`" class="dl-card dl-card-rec">
        <div class="dl-card-main">
          <div>
            Bạn đang <b>xử lý thay {{ d.principal_name || '—' }}</b> đến <span class="tabular">{{ fmtDateTime(d.end_at) }}</span>
          </div>
          <div class="dl-chips">
            <span v-for="c in d.scopes || []" :key="c" :class="['dl-scope-chip', `sc-${c}`]">{{ scopeLabels[c] || c }}</span>
          </div>
          <div v-if="d.note" class="faint dl-note">{{ d.note }}</div>
        </div>
        <div class="dl-card-acts">
          <BaseButton v-if="(d.scopes || []).includes('requests')" variant="secondary" size="sm" @click="$router.push('/requests?scope=todo')">Đề xuất chờ duyệt</BaseButton>
          <BaseButton v-if="(d.scopes || []).includes('timeoff')" variant="secondary" size="sm" @click="$router.push('/timeoff?scope=approve')">Đơn nghỉ chờ duyệt</BaseButton>
          <BaseButton v-if="(d.scopes || []).includes('workflow')" variant="secondary" size="sm" @click="$router.push('/workflow?scope=mine')">Phiếu quy trình chờ xử lý</BaseButton>
        </div>
      </article>

      <article v-for="d in activeGiven" :key="`g-${d.id}`" class="dl-card dl-card-giv">
        <div class="dl-card-main">
          <div>
            Bạn đang <b>ủy quyền cho {{ d.delegate_name || '—' }}</b> đến <span class="tabular">{{ fmtDateTime(d.end_at) }}</span>
          </div>
          <div class="dl-chips">
            <span v-for="c in d.scopes || []" :key="c" :class="['dl-scope-chip', `sc-${c}`]">{{ scopeLabels[c] || c }}</span>
          </div>
          <div v-if="d.note" class="faint dl-note">{{ d.note }}</div>
        </div>
        <BaseButton v-if="d.can_cancel" variant="danger" size="sm" @click="cancelTarget = d">Hủy trước hạn</BaseButton>
      </article>

      <div v-for="d in upcomingList" :key="`u-${d.id}`" class="dl-upcoming">
        <span>Sắp có hiệu lực: <b>{{ d.principal_name }}</b> ủy quyền cho <b>{{ d.delegate_name }}</b>, từ <span class="tabular">{{ fmtDateTime(d.start_at) }}</span> đến <span class="tabular">{{ fmtDateTime(d.end_at) }}</span>.</span>
        <BaseButton v-if="d.can_cancel" variant="ghost" size="sm" @click="cancelTarget = d">Thu hồi</BaseButton>
      </div>
    </div>

    <div v-if="warnings.length" class="dl-warn-banner dl-gap" role="status">
      <span>{{ warnings.join(' ') }}</span>
      <BaseButton variant="ghost" size="sm" @click="warnings = []">Đã hiểu</BaseButton>
    </div>

    <FilterBar v-model="q" placeholder="Tìm theo tên hoặc ghi chú..." @update:model-value="debouncedLoad">
      <NSelect v-model:value="status" :options="statusOptions" clearable placeholder="Trạng thái" aria-label="Lọc trạng thái" class="dl-sel" @update:value="onFilterChange" />
      <NSelect v-model:value="scopeCode" :options="scopeOptions" clearable placeholder="Phạm vi" aria-label="Lọc phạm vi" class="dl-sel" @update:value="onFilterChange" />
      <UserSelect v-if="scope === 'all'" v-model="userId" placeholder="Người liên quan" include-inactive class="dl-sel" @update:model-value="loadList" />
      <span v-if="!loading && !errorMsg" class="faint tabular" style="font-size: 12.5px; white-space: nowrap">{{ rows.length }} ủy quyền</span>
      <BaseButton variant="ghost" size="sm" :loading="exporting === 'csv'" @click="exportFile('csv')">
        <AppIcon name="fileDown" :size="14" /><span>CSV</span>
      </BaseButton>
      <BaseButton variant="ghost" size="sm" :loading="exporting === 'xlsx'" @click="exportFile('xlsx')">
        <AppIcon name="fileDown" :size="14" /><span>Excel</span>
      </BaseButton>
    </FilterBar>

    <StateView
      :state="viewState" icon="key" :message="errorMsg"
      :title="viewState === 'empty' ? emptyTitle : ''"
      @retry="loadList"
    >
      <template #action>
        <BaseButton v-if="viewState === 'empty' && hasFilter" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
        <BaseButton v-else-if="viewState === 'empty'" size="sm" @click="openForm()">
          <AppIcon name="plus" :size="14" /><span>Tạo ủy quyền</span>
        </BaseButton>
      </template>
      <DataTable :columns="columns" :rows="rows" :selected-key="detailId" @row-click="(row) => openDetail(row.id)">
        <template #cell-principal_name="{ row }">
          <div class="dl-user">
            <UserAvatar :name="row.principal_name" :url="dir.user(row.principal_id)?.avatar_url" :color="dir.user(row.principal_id)?.avatar_color" aria-hidden="true" />
            <div>
              <b>{{ row.principal_name || '—' }}</b>
              <div class="faint">{{ row.principal_department_name || '' }}</div>
            </div>
          </div>
        </template>
        <template #cell-delegate_name="{ row }">
          <div class="dl-user">
            <UserAvatar :name="row.delegate_name" :url="dir.user(row.delegate_id)?.avatar_url" :color="dir.user(row.delegate_id)?.avatar_color" aria-hidden="true" />
            <div>
              <b>{{ row.delegate_name || '—' }}</b>
              <div class="faint">{{ row.delegate_department_name || '' }}</div>
            </div>
          </div>
        </template>
        <template #cell-scopes="{ row }">
          <div class="dl-chips">
            <span v-for="c in row.scopes || []" :key="c" :class="['dl-scope-chip', `sc-${c}`]">{{ scopeLabels[c] || c }}</span>
            <span v-if="!(row.scopes || []).length">—</span>
          </div>
          <div v-if="row.note" class="faint dl-note">{{ row.note }}</div>
          <div v-if="row.created_by && row.created_by !== row.principal_id && row.created_by_name" class="faint dl-sub">
            Tạo hộ bởi {{ row.created_by_name }}
          </div>
        </template>
        <template #cell-start_at="{ row }">
          <div class="tabular">{{ fmtDateTime(row.start_at) }}</div>
          <div class="faint tabular">đến {{ fmtDateTime(row.end_at) }}</div>
        </template>
        <template #cell-state="{ row }">
          <StatusChip :tone="STATE_TONES[row.state] || 'todo'">{{ stateLabels[row.state] || row.state }}</StatusChip>
          <div v-if="row.state === 'cancelled'" class="faint dl-sub">
            <div v-if="row.cancelled_by_name">Hủy bởi {{ row.cancelled_by_name }}</div>
            <div v-if="row.cancelled_at" class="tabular">{{ fmtDateTime(row.cancelled_at) }}</div>
            <div v-if="row.cancel_reason">“{{ row.cancel_reason }}”</div>
          </div>
        </template>
        <template #cell-_actions="{ row }">
          <BaseButton v-if="row.can_cancel" variant="ghost" size="sm" @click.stop="cancelTarget = row">Hủy</BaseButton>
        </template>
      </DataTable>
    </StateView>

    <p class="faint dl-footer-rule">
      Quy tắc: không tự ủy quyền cho chính mình, không ủy quyền vòng tròn, người nhận ủy quyền không duyệt thay đề xuất, đơn nghỉ của chính mình.
    </p>

    <ConfirmModal
      :open="!!cancelTarget"
      title="Hủy ủy quyền"
      :message="cancelTarget ? `Hủy ủy quyền của ${cancelTarget.principal_name} cho ${cancelTarget.delegate_name}?` : ''"
      reason-mode="optional"
      reason-label="Lý do hủy (không bắt buộc)"
      ok-text="Xác nhận hủy"
      danger
      :loading="cancelling"
      @close="cancelTarget = null"
      @confirm="doCancelRow"
    />

    <DelegationFormModal
      :open="formOpen" :can-manage="canManage" :scope-options="scopeOptions" :edit="editing" :preset="preset"
      @close="formOpen = false" @saved="onSaved"
    />
    <DelegationDetailDrawer
      ref="drawer" @edit="(d) => openForm({ edit: d })"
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
import { fmtDate, fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import { useDirectoryStore } from '@/stores/directory';
import DelegationFormModal from './delegation/DelegationFormModal.vue';
import DelegationDetailDrawer from './delegation/DelegationDetailDrawer.vue';
import { STATE_LABELS, STATE_TONES } from './delegation/delegationState';

const toast = useToastStore();
const dir = useDirectoryStore();
const { route, setQuery, getParam } = useUrlQuery();

// 'related' = không gửi scope: máy chủ trả bản ghi tôi ủy quyền / được nhận / tạo hộ
const SCOPE_KEYS = ['related', 'mine', 'received', 'all'];
const readScope = () => (SCOPE_KEYS.includes(getParam('scope')) ? getParam('scope') : 'related');

const scope = ref(readScope());
const q = ref(getParam('q', ''));
const status = ref(getParam('status', '') || null);
const scopeCode = ref(getParam('scope_code', '') || null);
const userId = ref(null);
const cancelTarget = ref(null);
const cancelling = ref(false);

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
const editing = ref(null);
const preset = ref(null);
const suggestions = ref([]);
const drawer = ref(null);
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
  { key: 'principal_name', label: 'Người ủy quyền', minWidth: 165 },
  { key: 'delegate_name', label: 'Người nhận', minWidth: 165 },
  { key: 'scopes', label: 'Phạm vi', minWidth: 190, sortable: false },
  { key: 'start_at', label: 'Thời hạn', width: 175 },
  { key: 'state', label: 'Trạng thái', width: 160 },
  { key: '_actions', label: '', width: 76, sortable: false }
];

const activeGiven = computed(() => (current.value?.given || []).filter((d) => d.state === 'active'));
const activeReceived = computed(() => (current.value?.received || []).filter((d) => d.state === 'active'));
const upcomingList = computed(() => [...(current.value?.given || []), ...(current.value?.received || [])].filter((d) => d.state === 'upcoming'));
const upcomingCount = computed(() => upcomingList.value.length);
const emptyTitle = computed(() => {
  if (hasFilter.value) return 'Không có bản ghi phù hợp';
  if (scope.value === 'received') return 'Chưa có ai ủy quyền cho bạn';
  if (scope.value === 'mine') return 'Bạn chưa tạo ủy quyền nào';
  return 'Chưa có ủy quyền nào';
});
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

function openForm(opts = {}) {
  editing.value = opts.edit || null;
  preset.value = opts.preset || null;
  formOpen.value = true;
}

// Gợi ý chỉ là tiện ích: lỗi thì ẩn, không chặn trang.
async function loadSuggestions() {
  suggestions.value = await delegationApi.suggestions().catch(() => []);
}

function reload() {
  loadSuggestions();
  if (!meta.value) loadMeta();
  loadCurrent();
  loadList();
}

function onFilterChange() {
  setQuery({ status: status.value || '', scope_code: scopeCode.value || '', q: q.value.trim() });
  loadList();
}

function debouncedLoad() {
  clearTimeout(timer);
  timer = setTimeout(onFilterChange, 300);
}

// Ghi địa chỉ một lần: hai lệnh setQuery liền nhau sẽ đè mất tham số của nhau.
function switchScope(next, patch = {}) {
  scope.value = next;
  setQuery({ ...patch, scope: next === 'related' ? '' : next });
  loadList();
}

function showOnly(nextScope, nextStatus) {
  status.value = nextStatus;
  switchScope(nextScope, { status: nextStatus || '' });
}

function resetFilters() {
  q.value = '';
  status.value = null;
  scopeCode.value = null;
  userId.value = null;
  setQuery({ status: '', scope_code: '', q: '' });
  loadList();
}

async function doCancelRow(reason) {
  if (!cancelTarget.value) return;
  cancelling.value = true;
  try {
    await delegationApi.cancel(cancelTarget.value.id, reason || undefined);
    toast.push('Đã hủy ủy quyền.', 'ok');
    cancelTarget.value = null;
    reload();
  } catch (e) {
    toast.push(e.message || 'Không hủy được ủy quyền.', 'danger');
  } finally {
    cancelling.value = false;
  }
}

function openDetail(id) {
  detailId.value = id;
  setQuery({ id });
}

function onSaved(res) {
  formOpen.value = false;
  warnings.value = res?.warnings || [];
  if (res?.edited) {
    toast.push('Đã lưu thay đổi ủy quyền.', 'ok');
    drawer.value?.reload();
    reload();
    return;
  }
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

onMounted(() => {
  dir.load();
  reload();
  if (getParam('new') === '1') {
    setQuery({ new: '' });
    openForm();
  }
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
.stat-btn { border: none; background: transparent; padding: 0; text-align: left; cursor: pointer; }
.dl-gap { margin-bottom: 16px; }
.dl-sel { width: 190px; }
.dl-now { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; }
.dl-card { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 11px 14px; border-radius: var(--r-sm); background: var(--surface); border: 1px solid var(--border); border-left-width: 4px; font-size: 13px; }
.dl-card-rec { border-left-color: var(--accent); }
.dl-card-giv { border-left-color: var(--ok); }
.dl-card-main { flex: 1 1 260px; display: flex; flex-direction: column; gap: 4px; }
.dl-card-acts { display: flex; gap: 6px; flex-wrap: wrap; }
.dl-suggest { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; padding: 10px 14px; border-radius: var(--r-sm); background: var(--info-soft); border-left: 3px solid var(--info); font-size: 13px; }
.dl-upcoming { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px; border-radius: var(--r-sm); background: var(--warn-soft); border: 1px solid var(--warn-border); border-left: 4px solid var(--warn); font-size: 12.5px; color: var(--ink); }
.dl-warn-banner { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; border-radius: var(--r-sm); background: var(--warn-soft); border: 1px solid var(--warn-border); color: var(--warn); font-size: 13px; }
.dl-user { display: flex; align-items: center; gap: 8px; }
.dl-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.dl-scope-chip { font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface-2); color: var(--ink-soft); }
.dl-scope-chip.sc-requests { background: #f3e8ff; border-color: #d8b4fe; color: #6b21a8; }
.dl-scope-chip.sc-timeoff { background: #ffedd5; border-color: #fdba74; color: #9a3412; }
.dl-scope-chip.sc-workflow { background: #dcfce7; border-color: #86efac; color: #166534; }
.dl-note { font-size: 12px; margin-top: 2px; }
.dl-sub { font-size: 11.5px; margin-top: 2px; }
.dl-footer-rule { margin-top: 14px; font-size: 12px; }
@media (max-width: 720px) { .stat-grid { grid-template-columns: 1fr; } .dl-sel { width: 100%; } .dl-card-acts, .dl-card > button { width: 100%; } }
</style>
