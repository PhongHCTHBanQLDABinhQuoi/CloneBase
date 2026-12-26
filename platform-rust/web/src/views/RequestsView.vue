<template>
  
    <PageHeader title="Đề xuất – Tờ trình" subtitle="Lập tờ trình theo biểu mẫu và phê duyệt nhiều cấp">
      <template #actions>
        <RouterLink to="/requests/report">
          <BaseButton variant="secondary">
            <AppIcon name="chart" :size="14" />
            <span>Thống kê</span>
          </BaseButton>
        </RouterLink>
        <RouterLink to="/requests/types">
          <BaseButton variant="secondary">Loại đề xuất</BaseButton>
        </RouterLink>
        <BaseButton variant="primary" @click="pickerOpen = true">
          <AppIcon name="plus" :size="15" />
          <span>Tạo đề xuất</span>
        </BaseButton>
      </template>
    </PageHeader>

    <!-- 9 scoped tabs -->
    <div class="rq-tabs" role="tablist">
      <button
        v-for="t in visibleTabs"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="activeScope === t.key"
        :class="['rq-tab', { active: activeScope === t.key }]"
        @click="switchScope(t.key)"
      >
        <span>{{ t.label }}</span>
        <span v-if="counts[t.key]" class="rq-cnt tabular">{{ counts[t.key] }}</span>
      </button>
    </div>

    <!-- Filters -->
    <FilterBar v-model="q" placeholder="Tìm mã, bộ đếm, tiêu đề, nội dung..." @update:model-value="debouncedLoad">
      <NSelect
        v-model:value="filters.category"
        :options="categoryOptions"
        clearable
        placeholder="Danh mục"
        style="width: 160px"
        @update:value="onCategoryChange"
      />
      <NSelect
        v-model:value="filters.type_id"
        :options="typeOptions"
        clearable
        filterable
        placeholder="Loại đề xuất"
        style="width: 190px"
        @update:value="applyFilters"
      />
      <NSelect
        v-model:value="filters.status"
        :options="statusOptions"
        clearable
        placeholder="Trạng thái"
        style="width: 160px"
        @update:value="applyFilters"
      />
      <NSelect
        v-if="labelOptions.length"
        v-model:value="filters.label_id"
        :options="labelOptions"
        clearable
        placeholder="Nhãn"
        style="width: 140px"
        @update:value="applyFilters"
      />
      <NDatePicker
        v-model:formatted-value="filters.from"
        type="date"
        value-format="yyyy-MM-dd"
        format="dd/MM/yyyy"
        clearable
        placeholder="Từ ngày"
        style="width: 135px"
        @update:formatted-value="applyFilters"
      />
      <NDatePicker
        v-model:formatted-value="filters.to"
        type="date"
        value-format="yyyy-MM-dd"
        format="dd/MM/yyyy"
        clearable
        placeholder="Đến ngày"
        style="width: 135px"
        @update:formatted-value="applyFilters"
      />
      <NCheckbox v-model:checked="filters.urgent" @update:checked="applyFilters">Khẩn</NCheckbox>
      <BaseButton v-if="filters.department_id" variant="secondary" size="sm" title="Bỏ lọc phòng" @click="filters.department_id = null; applyFilters()">
        <span>Phòng: {{ dir.deptName(filters.department_id) }}</span>
        <AppIcon name="x" :size="12" />
      </BaseButton>
      <BaseButton variant="ghost" size="sm" title="Xuất Excel" @click="doExportList">
        <AppIcon name="fileSpreadsheet" :size="14" />
        <span>Excel</span>
      </BaseButton>
      <BaseButton variant="ghost" size="sm" title="Xuất Excel theo nhóm trạng thái" @click="doExportGroup">
        <span>Excel nhóm</span>
      </BaseButton>
    </FilterBar>

    <!-- Bulk approve bar -->
    <div v-if="canBulk && selectedIds.length > 0" class="rq-bulk-bar">
      <span>Đã chọn <b>{{ selectedIds.length }}</b> đề xuất</span>
      <BaseButton variant="primary" size="sm" @click="bulkModal = true">Duyệt hàng loạt</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="selectedIds = []">Bỏ chọn</BaseButton>
    </div>

    <StateView
      :state="viewState"
      icon="send"
      :title="emptyTitle"
      :message="errorMsg"
      @retry="loadList"
    >
      <template #action>
        <BaseButton variant="primary" @click="pickerOpen = true">
          <AppIcon name="plus" :size="14" />
          <span>Tạo đề xuất mới</span>
        </BaseButton>
      </template>

      <DataTable
        :columns="columns"
        :rows="rows"
        :checkable="canBulk"
        v-model:checked-keys="selectedIds"
        :row-selectable="(r) => Boolean(r.can_act)"
        :scroll-x="960"
        @row-click="(r) => router.push(`/requests/${r.id}`)"
      >
        <template #cell-starred="{ row }">
          <button
            type="button"
            class="star-btn"
            :aria-label="row.starred ? 'Bỏ đánh dấu sao' : 'Đánh dấu sao'"
            @click.stop="toggleStar(row)"
          >
            <AppIcon name="star" :size="15" :style="row.starred ? 'color: #d97706; fill: #fbbf24' : ''" />
          </button>
        </template>
        <template #cell-title="{ row }">
          <div class="rq-title-cell">
            <div class="rq-t-row">
              <StatusChip v-if="row.urgent" tone="danger">Khẩn</StatusChip>
              <b class="rq-t-txt">{{ row.title }}</b>
            </div>
            <div class="rq-meta-row faint">
              <span v-if="row.code" class="mono">{{ row.code }}</span>
              <span v-if="row.counter_label" class="mono">{{ row.counter_label }}</span>
              <span>{{ row.type_name }}</span>
              <span v-if="row.comment_count">{{ row.comment_count }} bình luận</span>
            </div>
            <div v-if="row.on_behalf_ids?.length" class="rq-behalf">
              Duyệt thay {{ row.on_behalf_ids.map((id) => dir.userName(id)).join(', ') }} (ủy quyền)
            </div>
            <div v-if="row.label_ids?.length" class="rq-lbl-row">
              <span
                v-for="lid in row.label_ids"
                :key="lid"
                class="rq-lbl-chip"
                :style="labelStyleById(lid)"
              >{{ labelNameById(lid) }}</span>
            </div>
          </div>
        </template>
        <template #cell-requester="{ row }">
          <div>{{ row.requester_name || dir.userName(row.requester_id) }}</div>
          <div class="faint">{{ row.department_name || '' }}</div>
        </template>
        <template #cell-step="{ row }">
          <div v-if="row.step_total">
            <span class="tabular bold">{{ row.step_no || 0 }}/{{ row.step_total }}</span>
            <span v-if="row.step_name" class="faint"> · {{ row.step_name }}</span>
          </div>
          <div v-if="row.current_approver_ids?.length" class="rq-approvers">
            <UserChip v-for="id in row.current_approver_ids" :key="id" :user-id="id" />
          </div>
          <div v-if="row.step_due_at" :class="['faint', { 'rq-overdue': row.overdue }]">
            Hạn {{ fmtDate(row.step_due_at) }}
          </div>
        </template>
        <template #cell-submitted_at="{ row }">
          <div>{{ fmtDate(row.submitted_at || row.created_at) }}</div>
          <div v-if="row.step_activated_at && row.status === 'pending'" class="faint">Chờ {{ relTime(row.step_activated_at) }}</div>
        </template>
        <template #cell-status="{ row }">
          <div class="rq-st-cell">
            <StatusChip :tone="statusMeta(REQUEST_STATUS, row.status).tone">
              {{ statusMeta(REQUEST_STATUS, row.status).label }}
            </StatusChip>
            <StatusChip v-if="row.overdue" tone="danger">Quá hạn</StatusChip>
          </div>
        </template>
      </DataTable>
    </StateView>

    <!-- Picker + Form modals -->
    <RequestTypePickerModal :open="pickerOpen" @close="pickerOpen = false" @select="onPickType" />
    <RequestFormModal
      :open="formOpen"
      :request-type="selectedType"
      @close="formOpen = false"
      @saved="(id) => { formOpen = false; router.push(`/requests/${id}`); }"
    />

    <!-- Bulk approve modal -->
    <BaseModal :open="bulkModal" title="Duyệt hàng loạt" width="520px" @close="closeBulk">
      <div v-if="!bulkResult">
        <p class="faint" style="margin-top: 0">Phê duyệt <b>{{ selectedIds.length }}</b> đề xuất đã chọn với cùng một ý kiến:</p>
        <NInput v-model:value="bulkNote" type="textarea" :rows="3" placeholder="Ý kiến chung (không bắt buộc)..." />
      </div>
      <div v-else class="rq-bulk-res">
        <div class="bold" style="margin-bottom: 8px">
          Đạt: {{ bulkResult.approved || 0 }} · Không thực hiện: {{ bulkResult.failed || 0 }}
        </div>
        <div v-for="r in bulkResult.results || []" :key="r.id" class="rq-bres-row">
          <StatusChip :tone="r.ok ? 'done' : 'danger'">{{ r.ok ? 'Đạt' : 'Lỗi' }}</StatusChip>
          <span style="flex: 1">
            {{ r.code }} · {{ r.title }}
            <span v-if="r.on_behalf_name" class="faint"> (thay mặt {{ r.on_behalf_name }})</span>
            <span v-if="r.error" class="rq-overdue"> — {{ r.error }}</span>
          </span>
        </div>
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="closeBulk">Đóng</BaseButton>
        <BaseButton v-if="!bulkResult" variant="primary" :loading="bulkSaving" @click="submitBulk">Xác nhận duyệt</BaseButton>
      </template>
    </BaseModal>
  
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { useAbort } from '@/composables/useAbort';
import { fmtDate, relTime } from '@/utils/format';
import { labelColorStyle, statusMeta } from '@/utils/status';
import { REQUEST_STATUS } from './requests/requestsShared';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import RequestTypePickerModal from './requests/RequestTypePickerModal.vue';
import RequestFormModal from './requests/RequestFormModal.vue';
import UserChip from './requests/UserChip.vue';

const router = useRouter();
const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const { setQuery, getParam } = useUrlQuery();
const { createController } = useAbort();

const meta = ref(null);
const counts = ref({});
const allTypes = ref([]);
const allLabels = ref([]);
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const errStatus = ref(0);

const activeScope = ref(getParam('scope', ''));
const q = ref(getParam('q', ''));
const filters = reactive({
  category: getParam('category', '') || null,
  type_id: getParam('type_id', '') ? Number(getParam('type_id')) : null,
  status: getParam('status', '') || null,
  label_id: getParam('label_id', '') ? Number(getParam('label_id')) : null,
  from: getParam('from', '') || null,
  to: getParam('to', '') || null,
  urgent: getParam('urgent', '') === '1',
  department_id: getParam('department_id', '') ? Number(getParam('department_id')) : null
});

const pickerOpen = ref(false);
const formOpen = ref(false);
const selectedType = ref(null);

const selectedIds = ref([]);
const bulkModal = ref(false);
const bulkNote = ref('');
const bulkSaving = ref(false);
const bulkResult = ref(null);
let searchTimer = null;

const managesAnyDept = computed(() => dir.managedDeptIds(auth.user?.id).length > 0);
const canBulk = computed(() => activeScope.value === 'todo' || activeScope.value === 'overdue');

const visibleTabs = computed(() => {
  const list = [
    { key: 'todo', label: 'Cần tôi duyệt' },
    { key: 'overdue', label: 'Quá hạn' },
    { key: 'mine', label: 'Tôi tạo' },
    { key: 'follow', label: 'Tôi theo dõi' },
    { key: 'done', label: 'Tôi đã xử lý' },
    { key: 'starred', label: 'Đã đánh dấu' },
    { key: 'draft', label: 'Nháp' }
  ];
  if (managesAnyDept.value) list.push({ key: 'dept', label: 'Phòng tôi' });
  if (meta.value?.canViewAll) list.push({ key: 'all', label: 'Tất cả' });
  if (activeScope.value === 'visible') list.push({ key: 'visible', label: 'Trong phạm vi xem' });
  return list;
});

const categoryOptions = computed(() => {
  const cats = new Set(allTypes.value.map((t) => (t.group_name || '').trim() || 'Khác'));
  return Array.from(cats).map((c) => ({ value: c, label: c }));
});
const typeOptions = computed(() =>
  allTypes.value
    .filter((t) => !filters.category || ((t.group_name || '').trim() || 'Khác') === filters.category)
    .map((t) => ({ value: t.id, label: t.name }))
);
const labelOptions = computed(() => allLabels.value.map((l) => ({ value: l.id, label: l.name })));
const labelMap = computed(() => new Map(allLabels.value.map((l) => [Number(l.id), l])));
const labelNameById = (id) => labelMap.value.get(Number(id))?.name || `#${id}`;
const labelStyleById = (id) => labelColorStyle(labelMap.value.get(Number(id))?.color);
const statusOptions = [
  { value: 'open', label: 'Đang xử lý' },
  ...Object.entries(REQUEST_STATUS).map(([value, m]) => ({ value, label: m.label }))
];

const columns = [
  { key: 'starred', label: '', width: 38, sortable: false },
  { key: 'title', label: 'Đề xuất', minWidth: 260 },
  { key: 'requester', label: 'Người đề xuất', width: 170 },
  { key: 'step', label: 'Bước hiện tại', width: 190, sortable: false },
  { key: 'submitted_at', label: 'Ngày gửi', width: 120 },
  { key: 'status', label: 'Trạng thái', width: 140 }
];

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errStatus.value === 403) return 'forbidden';
  if (errorMsg.value) return 'error';
  if (!rows.value.length) return 'empty';
  return 'ready';
});

const emptyTitle = computed(() => ({
  todo: 'Không có đề xuất nào chờ bạn duyệt',
  overdue: 'Không có đề xuất quá hạn',
  draft: 'Chưa có đề xuất nháp nào',
  starred: 'Chưa có đề xuất nào được đánh dấu sao'
}[activeScope.value] || 'Chưa có đề xuất nào phù hợp'));

function currentQueryObj() {
  return {
    scope: activeScope.value || 'mine',
    q: q.value.trim(),
    category: filters.category || '',
    type_id: filters.type_id || '',
    status: filters.status || '',
    label_id: filters.label_id || '',
    from: filters.from || '',
    to: filters.to || '',
    urgent: filters.urgent ? '1' : '',
    department_id: filters.department_id || ''
  };
}

async function loadCountsAndMeta() {
  const [m, c, t, l] = await Promise.allSettled([
    requestsApi.meta(),
    requestsApi.counts(),
    requestsApi.types({ all: 1 }),
    requestsApi.labels('')
  ]);
  if (m.status === 'fulfilled') meta.value = m.value;
  if (c.status === 'fulfilled') counts.value = c.value || {};
  if (t.status === 'fulfilled') allTypes.value = Array.isArray(t.value) ? t.value : [];
  if (l.status === 'fulfilled') allLabels.value = Array.isArray(l.value) ? l.value : [];
}

async function loadList() {
  loading.value = true;
  errorMsg.value = '';
  errStatus.value = 0;
  selectedIds.value = [];
  const ctrl = createController();
  try {
    const res = await requestsApi.list(currentQueryObj(), { signal: ctrl.signal });
    rows.value = Array.isArray(res) ? res : (res?.items || []);
  } catch (e) {
    if (e.name === 'AbortError') return;
    errStatus.value = e.status || 0;
    errorMsg.value = e.message || 'Không tải được danh sách đề xuất.';
  } finally {
    loading.value = false;
  }
}

function switchScope(s) {
  activeScope.value = s;
  setQuery(currentQueryObj());
  loadList();
}

function onCategoryChange() {
  if (filters.type_id && !typeOptions.value.some((o) => o.value === filters.type_id)) {
    filters.type_id = null;
  }
  applyFilters();
}

function applyFilters() {
  setQuery(currentQueryObj());
  loadList();
}

function debouncedLoad() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(applyFilters, 300);
}

async function toggleStar(row) {
  try {
    const next = !row.starred;
    await requestsApi.star(row.id, next);
    row.starred = next;
    if (activeScope.value === 'starred' && !next) {
      rows.value = rows.value.filter((x) => x.id !== row.id);
    }
  } catch (e) { toast.push(e.message || 'Không đánh dấu sao được.', 'error'); }
}

async function onPickType(t) {
  pickerOpen.value = false;
  try {
    selectedType.value = await requestsApi.typeDetail(t.id);
    formOpen.value = true;
  } catch (e) { toast.push(e.message || 'Không tải được cấu hình loại.', 'error'); }
}

async function submitBulk() {
  bulkSaving.value = true;
  try {
    bulkResult.value = await requestsApi.bulkApprove(selectedIds.value, bulkNote.value.trim());
    loadCountsAndMeta();
    loadList();
  } catch (e) {
    toast.push(e.message || 'Không duyệt hàng loạt được.', 'error');
  } finally {
    bulkSaving.value = false;
  }
}

function closeBulk() {
  bulkModal.value = false;
  bulkNote.value = '';
  bulkResult.value = null;
}

async function doExportList() {
  try { await requestsApi.exportList(currentQueryObj()); } catch (e) { toast.push(e.message || 'Lỗi xuất Excel.', 'error'); }
}
async function doExportGroup() {
  try { await requestsApi.exportGroup(currentQueryObj()); } catch (e) { toast.push(e.message || 'Lỗi xuất Excel nhóm.', 'error'); }
}

onMounted(async () => {
  await dir.load();
  await loadCountsAndMeta();
  if (!activeScope.value) {
    activeScope.value = (counts.value?.todo || 0) > 0 ? 'todo' : 'mine';
  }
  await loadList();
  if (getParam('new') === '1') {
    const tid = getParam('type');
    if (tid) {
      try {
        selectedType.value = await requestsApi.typeDetail(tid);
        formOpen.value = true;
      } catch { pickerOpen.value = true; }
    } else {
      pickerOpen.value = true;
    }
  }
});

watch(() => activeScope.value, () => { selectedIds.value = []; });
</script>

<style scoped>
.rq-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.rq-tab {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 12px; border-radius: var(--r-pill);
  border: 1px solid var(--border); background: var(--surface);
  color: var(--ink-soft); font-size: 13px; font-weight: 600;
}
.rq-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.rq-cnt { font-size: 11px; padding: 1px 6px; border-radius: var(--r-pill); background: var(--surface-3); color: var(--ink); }
.rq-tab.active .rq-cnt { background: rgba(255, 255, 255, 0.25); color: #fff; }
.rq-bulk-bar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 10px 14px; border-radius: var(--r);
  background: var(--accent-soft); border: 1px solid rgba(3, 105, 161, 0.25);
  margin-bottom: 12px; font-size: 13px;
}
.star-btn { border: none; background: transparent; color: var(--ink-faint); padding: 2px; display: grid; place-items: center; }
.rq-title-cell { display: flex; flex-direction: column; gap: 2px; }
.rq-t-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.rq-t-txt { font-size: 13.5px; color: var(--ink); }
.rq-meta-row { display: flex; flex-wrap: wrap; gap: 8px; font-size: 11.5px; }
.rq-approvers { display: flex; flex-direction: column; gap: 3px; margin-top: 3px; }
.rq-behalf { font-size: 11.5px; color: var(--info); font-weight: 600; }
.rq-overdue { color: var(--danger); font-weight: 600; }
.rq-st-cell { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.rq-bulk-res { display: flex; flex-direction: column; gap: 6px; max-height: 45vh; overflow-y: auto; }
.rq-bres-row { display: flex; align-items: center; gap: 8px; font-size: 13px; }
</style>
