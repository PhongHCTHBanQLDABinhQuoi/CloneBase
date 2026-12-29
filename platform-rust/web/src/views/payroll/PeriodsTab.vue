<template>
  <PeriodDetail
    v-if="openId"
    :key="openId"
    :period-id="openId"
    @back="openId = null"
    @open="(id) => (openId = id)"
    @changed="store.reloadPeriods()"
    @removed="onRemoved"
  />

  <div v-else>
    <FilterBar v-model="search" placeholder="Tìm theo tên kỳ lương, mẫu bảng lương, ghi chú...">
      <NSelect v-model:value="yearFilter" :options="yearOptions" aria-label="Lọc theo năm" class="filter-sel" />
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc theo trạng thái" class="filter-sel" />
      <NSelect v-model:value="kindFilter" :options="kindOptions" aria-label="Lọc theo loại kỳ" class="filter-sel" />
      <BaseButton v-if="perms.manage" @click="openCreate">
        <AppIcon name="plus" :size="16" />
        <span>Lập kỳ lương</span>
      </BaseButton>
    </FilterBar>

    <StateBlock
      :loading="store.periodsLoading && !store.periods"
      :error="store.periodsError"
      label="Không tải được danh sách kỳ lương"
      @retry="store.reloadPeriods()"
    >
      <EmptyState
        v-if="!filtered.length"
        icon="banknote"
        :title="hasFilter ? 'Không có kỳ lương phù hợp bộ lọc' : 'Chưa có kỳ lương nào'"
        :description="perms.manage ? 'Lập kỳ lương mới từ một mẫu bảng lương, hoặc đổi điều kiện lọc.' : 'Kỳ lương sẽ hiện ở đây khi bộ phận phụ trách lập bảng lương.'"
      >
        <template #action>
          <div class="empty-actions">
            <BaseButton v-if="hasFilter" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
            <BaseButton v-if="perms.manage" size="sm" @click="openCreate">
              <AppIcon name="plus" :size="15" />
              <span>Lập kỳ lương</span>
            </BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable v-else :columns="columns" :rows="filtered" @row-click="(row) => (openId = row.id)">
        <template #cell-name="{ row }">
          <div class="cell-primary">{{ row.name }}</div>
          <div class="faint cell-sub">{{ row.template_name || 'Mẫu đã bị xóa' }}<template v-if="row.note"> · {{ row.note }}</template></div>
        </template>
        <template #cell-ky="{ row }">
          <span class="tabular">{{ monthLabel(row) }}</span>
          <StatusChip v-if="row.kind === 'summary'" tone="accent" style="margin-left: 6px">Tổng hợp</StatusChip>
        </template>
        <template #cell-row_count="{ row }">
          <span class="tabular">{{ row.row_count ?? '—' }}</span>
        </template>
        <template #cell-status="{ row }">
          <div class="chip-row">
            <StatusChip :tone="statusTone(PERIOD_STATUS, row.status)">{{ statusLabel(PERIOD_STATUS, row.status) }}</StatusChip>
            <StatusChip v-if="row.error_count > 0" tone="danger">{{ row.error_count }} dòng lỗi</StatusChip>
            <StatusChip v-if="row.missing_count > 0" tone="review">{{ row.missing_count }} dòng thiếu dữ liệu</StatusChip>
          </div>
        </template>
        <template #cell-created_at="{ row }">
          <div>{{ row.created_by_name || '—' }}</div>
          <div class="faint tabular">Lập {{ fmtDateTime(row.created_at) }}</div>
          <div v-if="row.submitted_at" class="faint tabular">Trình {{ fmtDateTime(row.submitted_at) }}</div>
          <div v-if="row.due_at && !row.approved_at" class="faint tabular">Hạn duyệt {{ fmtDateTime(row.due_at) }}</div>
          <div v-if="row.approved_at" class="faint tabular">Duyệt {{ fmtDateTime(row.approved_at) }}</div>
          <div v-if="row.sent_at" class="faint tabular">Gửi phiếu {{ fmtDateTime(row.sent_at) }}</div>
        </template>
      </DataTable>
    </StateBlock>

    <!-- Lập kỳ lương -->
    <BaseModal :open="createOpen" title="Lập kỳ lương" @close="createOpen = false">
      <form id="payroll-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="pr-tpl">Mẫu bảng lương *</label>
          <NSelect
            v-model:value="form.template_id"
            :options="templateOptions"
            :loading="templatesLoading"
            placeholder="Chọn mẫu bảng lương"
            :input-props="{ id: 'pr-tpl' }"
          />
          <span v-if="templatesError" class="field-err">{{ templatesError }}</span>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="pr-month">Tháng *</label>
            <NSelect v-model:value="form.month" :options="monthOptions" :input-props="{ id: 'pr-month' }" />
          </div>
          <div class="field-group">
            <label for="pr-year">Năm *</label>
            <NInputNumber v-model:value="form.year" :min="2000" :max="2100" :show-button="false" :input-props="{ id: 'pr-year' }" />
          </div>
        </div>
        <div class="field-group">
          <NCheckbox v-model:checked="form.summary">Kỳ tổng hợp (cộng dồn từ các kỳ đã duyệt)</NCheckbox>
          <NSelect v-if="form.summary" v-model:value="form.source_ids" multiple filterable :options="sourceOptions" placeholder="Chọn kỳ nguồn" />
        </div>
        <div class="field-group">
          <label for="pr-name">Tên kỳ lương</label>
          <NInput v-model:value="form.name" maxlength="200" :placeholder="namePlaceholder" :input-props="{ id: 'pr-name' }" />
        </div>
        <div class="field-group">
          <label for="pr-note">Ghi chú</label>
          <NInput v-model:value="form.note" type="textarea" maxlength="2000" :autosize="{ minRows: 2, maxRows: 4 }" :input-props="{ id: 'pr-note' }" />
        </div>
        <NCheckbox v-model:checked="form.add_all">Thêm sẵn toàn bộ nhân sự đang làm việc vào bảng lương</NCheckbox>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="payroll-create-form" :loading="creating">Lập kỳ lương</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, inject, reactive, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import PeriodDetail from './PeriodDetail.vue';
import StateBlock from './StateBlock.vue';
import { PAYROLL_STORE, usePayroll } from './payrollApi';
import { PERIOD_STATUS, fmtDateTime, monthLabel, statusLabel, statusTone, yearOptionsFrom } from './payrollUtil';

const props = defineProps({
  initialPeriodId: { type: Number, default: null }
});

const pr = usePayroll();
const perms = pr.perms;
const store = inject(PAYROLL_STORE);

const openId = ref(props.initialPeriodId);
const search = ref('');
const yearFilter = ref('all');
const statusFilter = ref('all');
const kindFilter = ref('all');
const kindOptions = [
  { label: 'Mọi loại kỳ', value: 'all' },
  { label: 'Hằng tháng', value: 'monthly' },
  { label: 'Tổng hợp', value: 'summary' }
];

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  ...Object.entries(PERIOD_STATUS).map(([value, [label]]) => ({ label, value }))
];
const yearOptions = computed(() => yearOptionsFrom((store.periods || []).map((p) => p.year)));

// Mốc gần nhất theo trạng thái: đã gửi phiếu → ngày gửi, đã duyệt → ngày duyệt, chờ duyệt → ngày trình.
// Chỉ hiện một mốc để cột không bị dài; mốc đầy đủ nằm trong chi tiết kỳ.
const columns = [
  { key: 'name', label: 'Kỳ lương' },
  { key: 'ky', label: 'Tháng', width: '150px' },
  { key: 'row_count', label: 'Số người', align: 'right', width: '110px' },
  { key: 'status', label: 'Trạng thái' },
  { key: 'created_at', label: 'Người lập, mốc thời gian', width: '210px' }
];

const hasFilter = computed(() => !!search.value.trim() || yearFilter.value !== 'all' || statusFilter.value !== 'all' || kindFilter.value !== 'all');

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return (store.periods || [])
    .filter((p) => {
      if (yearFilter.value !== 'all' && Number(p.year) !== yearFilter.value) return false;
      if (statusFilter.value !== 'all' && p.status !== statusFilter.value) return false;
      if (kindFilter.value !== 'all' && (p.kind || 'monthly') !== kindFilter.value) return false;
      if (!q) return true;
      return `${p.name || ''} ${p.template_name || ''} ${p.note || ''} ${monthLabel(p)}`.toLowerCase().includes(q);
    })
    .map((p) => ({ ...p, ky: Number(p.year) * 100 + Number(p.month) }));
});

function resetFilters() {
  search.value = '';
  yearFilter.value = 'all';
  statusFilter.value = 'all';
  kindFilter.value = 'all';
}

function onRemoved() {
  openId.value = null;
  store.reloadPeriods();
}

// ── Lập kỳ lương ─────────────────────────────────────────────────────────────
const now = new Date();
const createOpen = ref(false);
const creating = ref(false);
const templates = ref([]);
const templatesLoading = ref(false);
const templatesError = ref('');
const form = reactive({ template_id: null, month: now.getMonth() + 1, year: now.getFullYear(), name: '', note: '', add_all: true, summary: false, source_ids: [] });
const sourceOptions = computed(() =>
  (store.periods || []).filter((p) => p.status === 'approved' || p.status === 'sent').map((p) => ({ value: p.id, label: `${p.name} (${monthLabel(p)})` }))
);

const monthOptions = Array.from({ length: 12 }, (_, i) => ({ label: `Tháng ${i + 1}`, value: i + 1 }));
const templateOptions = computed(() => templates.value.map((t) => ({ label: `${t.name} (${t.column_count} cột)`, value: t.id })));
const namePlaceholder = computed(() => `Để trống sẽ đặt "Bảng lương tháng ${String(form.month || '').padStart(2, '0')}/${form.year || ''}"`);

async function openCreate() {
  createOpen.value = true;
  templatesError.value = '';
  templatesLoading.value = true;
  try {
    const res = await pr.get('/templates');
    templates.value = Array.isArray(res) ? res : [];
    if (!templates.value.some((t) => t.id === form.template_id)) form.template_id = templates.value[0]?.id ?? null;
    if (!templates.value.length) templatesError.value = 'Chưa có mẫu bảng lương nào. Hãy tạo mẫu trước khi lập kỳ lương.';
  } catch (e) {
    templates.value = [];
    templatesError.value = e?.status === 403 ? 'Bạn không đủ quyền xem mẫu bảng lương.' : e?.message || 'Không tải được danh sách mẫu';
  } finally {
    templatesLoading.value = false;
  }
}

async function submitCreate() {
  if (pr.blockedInPreview()) {
    createOpen.value = false;
    return;
  }
  if (!form.template_id || !form.month || !form.year) {
    pr.toast.push('Vui lòng chọn mẫu bảng lương, tháng và năm.', 'danger');
    return;
  }
  if (form.summary && !form.source_ids.length) {
    pr.toast.push('Kỳ tổng hợp cần chọn ít nhất một kỳ nguồn.', 'danger');
    return;
  }
  creating.value = true;
  try {
    const body = { template_id: form.template_id, month: form.month, year: form.year, add_all: !!form.add_all };
    const name = (form.name || '').trim();
    const note = (form.note || '').trim();
    if (form.summary) Object.assign(body, { kind: 'summary', source_ids: form.source_ids });
    if (name) body.name = name;
    if (note) body.note = note;
    const res = await pr.post('/periods', body);
    const added = Number(res?.added) || 0;
    pr.toast.push(added ? `Đã lập kỳ lương và thêm ${added} người` : 'Đã lập kỳ lương', 'ok');
    const warns = Array.isArray(res?.sync?.warnings) ? res.sync.warnings.length : 0;
    if (res?.sync?.error || warns) pr.toast.push('Dữ liệu nguồn chưa lấy đủ — xem cảnh báo trong chi tiết kỳ lương.', 'warn', 4500);
    createOpen.value = false;
    form.name = '';
    form.note = '';
    form.summary = false;
    form.source_ids = [];
    store.reloadPeriods();
    if (res?.id) openId.value = res.id;
  } catch (e) {
    pr.toast.push(e?.message || 'Không lập được kỳ lương', 'danger');
  } finally {
    creating.value = false;
  }
}
</script>

<style scoped>
.filter-sel { width: 170px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.chip-row { display: flex; gap: 6px; flex-wrap: wrap; }
.empty-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
.field-err { font-size: 12.5px; color: var(--danger); }
@media (max-width: 560px) {
  .filter-sel { width: 100%; }
}
</style>
