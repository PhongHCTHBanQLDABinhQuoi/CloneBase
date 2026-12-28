<template>
  
    <PageHeader title="Nghỉ phép – Công tác" subtitle="Đăng ký nghỉ phép, công tác, theo dõi quỹ phép và lịch vắng mặt">
      <template #actions>
        <BaseButton v-if="isManage" variant="secondary" @click="openProxy">Tạo hộ đơn</BaseButton>
        <BaseButton variant="primary" @click="openCreate">
          <AppIcon name="plus" :size="15" />
          <span>Đăng ký nghỉ / công tác</span>
        </BaseButton>
      </template>
    </PageHeader>

    <!-- Sub-nav -->
    <div class="to-nav" role="tablist">
      <button v-for="t in navTabs" :key="t.key" type="button" role="tab" :class="['to-ntab', { active: tab === t.key }]" @click="switchTab(t.key)">
        {{ t.label }}
      </button>
    </div>

    <template v-if="tab === 'list'">
      <!-- 4 clickable stat tiles -->
      <div class="to-tiles">
        <button type="button" class="to-tile-btn" @click="switchTab('balances')">
          <StatTile label="Phép năm còn lại" :value="myBal?.remaining ?? '—'" tone="done" />
        </button>
        <button type="button" class="to-tile-btn" @click="scope = 'mine'; filters.status = 'pending'; loadList()">
          <StatTile label="Đơn của tôi chờ duyệt" :value="counts.mine ?? 0" tone="review" />
        </button>
        <button type="button" class="to-tile-btn" @click="scope = 'approve'; filters.status = 'pending'; loadList()">
          <StatTile label="Chờ tôi duyệt" :value="counts.approve ?? 0" tone="accent" />
        </button>
        <button type="button" class="to-tile-btn" @click="switchTab('calendar')">
          <StatTile label="Vắng mặt hôm nay" :value="todayCount" tone="info" />
        </button>
      </div>

      <!-- Scope tabs -->
      <div class="to-scopes">
        <button v-for="s in scopeTabs" :key="s.key" type="button" :class="['to-chip', { active: scope === s.key }]" @click="scope = s.key; filters.status = s.key === 'approve' ? 'pending' : null; apply()">
          {{ s.label }} <span v-if="counts[s.key]" class="tabular">({{ counts[s.key] }})</span>
        </button>
      </div>

      <FilterBar v-model="q" placeholder="Tìm tên, lý do, địa điểm..." @update:model-value="debouncedLoad">
        <NSelect v-model:value="filters.status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 145px" @update:value="apply" />
        <NSelect v-model:value="filters.type_id" :options="types.map((t) => ({ value: t.id, label: t.name }))" clearable placeholder="Loại nghỉ" style="width: 170px" @update:value="apply" />
        <DeptSelect v-if="scope === 'dept' || scope === 'all'" v-model="filters.department_id" placeholder="Phòng" style="width: 180px" @update:model-value="apply" />
        <NDatePicker v-model:formatted-value="filters.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" style="width: 135px" @update:formatted-value="apply" />
        <NDatePicker v-model:formatted-value="filters.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" style="width: 135px" @update:formatted-value="apply" />
        <UserSelect v-if="scope !== 'mine'" v-model="filters.user_id" placeholder="Lọc theo người" style="width: 200px" @update:model-value="apply" />
        <BaseButton variant="ghost" size="sm" @click="exportExcel"><AppIcon name="fileSpreadsheet" :size="14" /><span>Excel</span></BaseButton>
      </FilterBar>

      <div v-if="filters.user_id" class="to-scopes">
        <button type="button" class="to-chip active" :aria-label="`Bỏ lọc ${dir.userName(filters.user_id)}`" @click="filters.user_id = null; apply()">{{ dir.userName(filters.user_id) }} ×</button>
      </div>

      <StateView :state="viewState" icon="calendar" title="Chưa có đơn nghỉ / công tác nào" :message="errorMsg" @retry="loadList">
        <div v-if="canBulk" class="to-bulk">
          <span class="faint">{{ picked.length ? `Đã chọn ${picked.length} đơn` : 'Chọn đơn để duyệt một lần' }}</span>
          <BaseButton size="sm" variant="ok" :disabled="!picked.length" @click="bulkOpen = true">Duyệt {{ picked.length || '' }} đơn đã chọn</BaseButton>
        </div>
        <div v-if="bulkFailed.length" class="error-banner" role="alert">
          <p>{{ bulkFailed.length }} đơn chưa duyệt được:</p>
          <p v-for="f in bulkFailed" :key="f.id"><button type="button" class="to-chip" @click="openDetail({ id: f.id })">{{ f.name }}</button> {{ f.error }}</p>
        </div>
        <DataTable v-model:checked-keys="picked" :columns="cols" :rows="rows" :scroll-x="1100" :checkable="canBulk" :row-selectable="(row) => row.status === 'pending'" @row-click="openDetail">
          <template #cell-user_name="{ row }">
            <div><b>{{ row.user_name }}</b><div class="faint">{{ row.department_name || '' }}</div></div>
          </template>
          <template #cell-type_name="{ row }">
            <span :class="['to-type', `to-c-${row.type_color || 'gray'}`]">{{ row.type_name }}</span>
            <div v-if="row.location" class="faint">{{ row.location }}</div>
          </template>
          <template #cell-approver_name="{ row }">{{ row.approver_name || '—' }}<div v-if="row.on_behalf_of" class="faint">Duyệt thay (ủy quyền)</div></template>
          <template #cell-created_at="{ row }">{{ fmtDate(row.created_at) }}<div v-if="row.created_by && row.created_by !== row.user_id" class="faint">Tạo hộ bởi {{ row.created_by_name }}</div></template>
          <template #cell-time="{ row }">
            <template v-if="row.unit === 'hour'">{{ fmtDate(row.from_date) }} ({{ row.from_time }}–{{ row.to_time }})</template>
            <template v-else>{{ fmtDate(row.from_date) }}{{ row.from_part && row.from_part !== 'full' ? ` (${PART_LABELS[row.from_part]})` : '' }} → {{ fmtDate(row.to_date) }}{{ row.to_part && row.to_part !== 'full' ? ` (${PART_LABELS[row.to_part]})` : '' }}</template>
          </template>
          <template #cell-duration="{ row }">
            <span class="tabular">{{ row.unit === 'hour' ? `${row.hours} giờ (${row.days} ngày)` : `${row.days} ngày` }}</span>
          </template>
          <template #cell-status="{ row }">
            <StatusChip :tone="statusMeta(TIMEOFF_STATUS, row.status).tone">{{ statusMeta(TIMEOFF_STATUS, row.status).label }}</StatusChip>
            <div class="to-flags">
              <StatusChip v-if="row.is_urgent" tone="danger">Đột xuất</StatusChip>
              <StatusChip v-if="row.is_late" tone="review">Nộp muộn</StatusChip>
              <StatusChip v-if="row.self_registered" tone="info">Tự đăng ký</StatusChip>
            </div>
          </template>
        </DataTable>
      </StateView>
    </template>

    <PersonalHub v-else-if="tab === 'me'" />
    <TimeoffCalendarTab v-else-if="tab === 'calendar'" @open="(id) => openDetail({ id })" />
    <TimeoffOverviewTab v-else-if="tab === 'overview'" :key="overviewKey" @proxy-create="onOverviewProxy" />
    <TimeoffBalancesTab v-else-if="tab === 'balances'" />
    <TimeoffLedgerTab v-else-if="tab === 'ledger'" />
    <TimeoffReportTab v-else-if="tab === 'report'" />
    <TimeoffTypesTab v-else-if="tab === 'types'" :types="types" @changed="loadMeta" />
    <TimeoffTemplatesTab v-else-if="tab === 'templates'" :types="types" />

    <ConfirmModal :open="bulkOpen" :title="`Duyệt ${picked.length} đơn?`" message="Mỗi đơn được kiểm quyền và quỹ phép riêng; đơn không đủ điều kiện sẽ được báo lại." reason-mode="optional" reason-label="Ghi chú chung" ok-text="Duyệt" :loading="bulkBusy" @close="bulkOpen = false" @confirm="bulkApprove" />

    <TimeoffFormModal
      :open="formOpen"
      :types="types"
      :edit-item="editItem"
      :proxy-mode="proxyMode"
      :prefill-user-id="prefillUserId"
      :prefill-date="prefillDate"
      @close="formOpen = false"
      @saved="onSaved"
      @refresh="reloadAll"
    />

    <TimeoffDetailDrawer
      :open="!!detailId"
      :request-id="detailId"
      @close="detailId = null"
      @changed="reloadAll"
      @edit="onEditFromDrawer"
    />
  
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDate, PART_LABELS } from '@/utils/format';
import { statusMeta, TIMEOFF_STATUS } from '@/utils/status';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import TimeoffFormModal from './timeoff/TimeoffFormModal.vue';
import TimeoffDetailDrawer from './timeoff/TimeoffDetailDrawer.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import PersonalHub from './timeoff/PersonalHub.vue';
import TimeoffCalendarTab from './timeoff/TimeoffCalendarTab.vue';
import TimeoffOverviewTab from './timeoff/TimeoffOverviewTab.vue';
import TimeoffBalancesTab from './timeoff/TimeoffBalancesTab.vue';
import TimeoffLedgerTab from './timeoff/TimeoffLedgerTab.vue';
import TimeoffReportTab from './timeoff/TimeoffReportTab.vue';
import TimeoffTypesTab from './timeoff/TimeoffTypesTab.vue';
import TimeoffTemplatesTab from './timeoff/TimeoffTemplatesTab.vue';

const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const { route, setQuery, getParam } = useUrlQuery();

const isManage = computed(() => auth.hasPerm('timeoff.manage') || auth.user?.is_admin);
const canViewAll = computed(() => auth.hasPerm('timeoff.view_all') || isManage.value);
const managesDept = computed(() => dir.managedDeptIds(auth.user?.id).length > 0);

const navTabs = [
  { key: 'list', label: 'Danh sách đơn' },
  { key: 'me', label: 'Của tôi' },
  { key: 'calendar', label: 'Lịch vắng mặt' },
  { key: 'overview', label: 'Lịch tổng quan' },
  { key: 'balances', label: 'Quỹ phép' },
  { key: 'ledger', label: 'Sổ biến động' },
  { key: 'report', label: 'Báo cáo' },
  { key: 'types', label: 'Loại nghỉ' },
  { key: 'templates', label: 'Mẫu in đơn' }
];
const tab = ref(navTabs.some((t) => t.key === getParam('tab')) ? getParam('tab') : 'list');
const scope = ref(getParam('scope', getParam('user_id') && canViewAll.value ? 'all' : 'mine'));
const q = ref(getParam('q', ''));
const filters = reactive({ status: getParam('status', '') || null, type_id: Number(getParam('type_id')) || null, department_id: Number(getParam('department_id')) || null, from: getParam('from', '') || null, to: getParam('to', '') || null, user_id: Number(getParam('user_id')) || null });

const types = ref([]);
const overviewKey = ref(0);
const counts = ref({});
const myBal = ref(null);
const todayCount = ref(0);
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');

const formOpen = ref(false);
const editItem = ref(null);
const proxyMode = ref(false);
const prefillUserId = ref(null);
const prefillDate = ref('');
const detailId = ref(null);
let timer = null;

const scopeTabs = computed(() => {
  const s = [
    { key: 'mine', label: 'Đơn của tôi' },
    { key: 'approve', label: 'Cần tôi duyệt' }
  ];
  if (managesDept.value) s.push({ key: 'dept', label: 'Phòng tôi' });
  if (canViewAll.value) s.push({ key: 'all', label: 'Toàn cơ quan' });
  return s;
});
const statusOpts = Object.entries(TIMEOFF_STATUS).map(([value, m]) => ({ value, label: m.label }));
const cols = [
  { key: 'user_name', label: 'Người đăng ký', minWidth: 180 },
  { key: 'type_name', label: 'Loại nghỉ', width: 145 },
  { key: 'time', label: 'Thời gian', width: 185, sortable: false },
  { key: 'duration', label: 'Thời lượng', width: 100, align: 'right', sortable: false },
  { key: 'approver_name', label: 'Người duyệt', width: 145 },
  { key: 'status', label: 'Trạng thái', width: 125 },
  { key: 'created_at', label: 'Ngày nộp', width: 130 }
];
const picked = ref([]);
const bulkOpen = ref(false);
const bulkBusy = ref(false);
const bulkFailed = ref([]);
const canBulk = computed(() => scope.value === 'approve' && rows.value.some((r) => r.status === 'pending'));
// Đổi bộ lọc hay phạm vi thì bỏ chọn, tránh duyệt nhầm đơn không còn trên màn hình.
watch(rows, () => { picked.value = []; });
watch(scope, () => { bulkFailed.value = []; });
async function bulkApprove(note) {
  bulkBusy.value = true;
  try {
    const names = new Map(rows.value.map((r) => [r.id, `${r.user_name} · ${r.type_name}`]));
    const res = await timeoffApi.bulkApprove(picked.value, note || '');
    bulkOpen.value = false;
    toast.push(`Đã duyệt ${res.approved.length} đơn.`, res.failed.length ? 'warn' : 'ok');
    res.warnings.forEach((w) => toast.push(w.warning, 'warn', 6000));
    bulkFailed.value = res.failed.map((f) => ({ ...f, name: names.get(f.id) || `#${f.id}` }));
    reloadAll();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    bulkBusy.value = false;
  }
}
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

function queryObj() {
  return {
    scope: scope.value, q: q.value.trim(), status: filters.status || '',
    type_id: filters.type_id || '', department_id: filters.department_id || '',
    from: filters.from || '', to: filters.to || '', user_id: filters.user_id || ''
  };
}
function switchTab(next) { tab.value = next; setQuery({ tab: next === 'list' ? '' : next }); }
function apply() { setQuery({ tab: tab.value === 'list' ? '' : tab.value, ...queryObj() }); loadList(); }
function debouncedLoad() { clearTimeout(timer); timer = setTimeout(apply, 300); }

async function loadMeta() {
  const [tp, ct, bl, td] = await Promise.allSettled([
    timeoffApi.types(1),
    timeoffApi.counts(),
    timeoffApi.balance({ year: new Date().getFullYear() }),
    timeoffApi.today()
  ]);
  if (tp.status === 'fulfilled') types.value = Array.isArray(tp.value) ? tp.value : [];
  if (ct.status === 'fulfilled') counts.value = ct.value || {};
  if (bl.status === 'fulfilled') myBal.value = bl.value;
  if (td.status === 'fulfilled') todayCount.value = (td.value?.items || []).length;
}
async function loadList() {
  loading.value = true; errorMsg.value = '';
  try { const r = await timeoffApi.list(queryObj()); rows.value = Array.isArray(r) ? r : (r?.items || []); }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function reloadAll() {
  overviewKey.value += 1; await loadMeta(); await loadList(); }
function openCreate() { editItem.value = null; proxyMode.value = false; prefillUserId.value = null; prefillDate.value = ''; formOpen.value = true; }
function openProxy() { editItem.value = null; proxyMode.value = true; prefillUserId.value = null; prefillDate.value = ''; formOpen.value = true; }
function onOverviewProxy({ userId, date }) { editItem.value = null; proxyMode.value = true; prefillUserId.value = userId; prefillDate.value = date; formOpen.value = true; }
function openDetail(row) { detailId.value = row.id; }
function onEditFromDrawer(item) { detailId.value = null; editItem.value = item; proxyMode.value = false; formOpen.value = true; }
function onSaved(id) { formOpen.value = false; reloadAll(); if (id) detailId.value = id; }
// Liên kết từ thông báo (/timeoff/{id}, /timeoff/balances, ?scope=) kể cả khi đang đứng sẵn ở trang này.
function openFromQuery() {
  const id = Number(getParam('id'));
  if (id) detailId.value = id;
}
watch(() => [getParam('tab'), getParam('scope'), getParam('id'), getParam('user_id')], ([nextTab, nextScope, , nextUser], [prevTab]) => {
  if (route.path !== '/timeoff') return;
  if ((Number(nextUser) || null) !== filters.user_id) { filters.user_id = Number(nextUser) || null; loadList(); }
  if (nextTab !== prevTab) tab.value = navTabs.some((t) => t.key === nextTab) ? nextTab : 'list';
  if (nextScope && nextScope !== scope.value) { scope.value = nextScope; loadList(); }
  openFromQuery();
});
watch(detailId, (id) => { if (!id && getParam('id')) setQuery({ id: '' }); });
async function exportExcel() { try { await timeoffApi.exportList(queryObj()); } catch (e) { toast.push(e.message, 'error'); } }

onMounted(async () => {
  openFromQuery();
  await dir.load();
  await reloadAll();
  if (getParam('new') === '1') openCreate();
});
</script>

<style scoped>
.to-nav { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.to-ntab { padding: 6px 13px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.to-ntab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.to-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.to-tile-btn { border: none; background: transparent; padding: 0; text-align: left; }
.to-flags { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 3px; }
.to-type { padding: 2px 8px; border-radius: var(--r-xs); font-weight: 600; font-size: 12px; }
.to-c-blue { background: rgba(37, 99, 235, 0.16); } .to-c-green { background: rgba(22, 163, 74, 0.18); } .to-c-orange { background: rgba(234, 88, 12, 0.18); }
.to-c-red { background: rgba(220, 38, 38, 0.16); } .to-c-gray { background: rgba(100, 116, 139, 0.2); } .to-c-violet { background: rgba(124, 58, 237, 0.16); } .to-c-cyan { background: rgba(8, 145, 178, 0.18); }
.to-scopes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.to-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.to-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
@media (max-width: 820px) { .to-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.to-bulk { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 10px; margin-bottom: 8px; }
</style>
