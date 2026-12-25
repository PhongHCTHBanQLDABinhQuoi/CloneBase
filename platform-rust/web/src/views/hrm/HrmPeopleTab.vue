<template>
  <div class="hp">
    <div class="hp-tiles">
      <StatTile label="Tổng hồ sơ (theo lọc)" :value="total ?? rows.length" icon="users" />
      <StatTile label="Đang làm việc (trang này)" :value="rows.filter((r) => (r.work_status || 'working') === 'working').length" icon="userCheck" tone="ok" />
      <StatTile label="HĐ hết hạn ≤ 30 ngày (trang này)" :value="expiring" icon="file" tone="warn" />
      <StatTile label="Đề xuất chờ duyệt" :value="pendingChanges ?? '—'" icon="inbox" tone="info" />
    </div>

    <FilterBar v-model="filters.q" placeholder="Tìm họ tên, mã, vị trí, ngạch..." @update:model-value="debounced">
      <DeptSelect v-model="filters.department_id" style="width: 190px" placeholder="Phòng ban" @update:model-value="apply" />
      <NSelect v-model:value="filters.staff_type" :options="toOptions(STAFF_TYPES)" clearable placeholder="Loại nhân sự" style="width: 170px" @update:value="apply" />
      <NSelect v-model:value="filters.work_status" :options="toOptions(WORK_STATUS)" clearable placeholder="Tình trạng" style="width: 160px" @update:value="apply" />
      <NSelect v-model:value="filters.job_position_id" :options="positionOpts" clearable filterable placeholder="Vị trí việc làm" style="width: 190px" @update:value="apply" />
      <NSelect v-model:value="filters.cf" :options="cfOpts" clearable placeholder="Trường tùy chỉnh" style="width: 170px" @update:value="pickCf" />
      <template v-if="cfField">
        <NSelect v-if="cfValueOpts" :key="filters.cf" v-model:value="filters.cfv" :options="cfValueOpts" clearable placeholder="Giá trị" style="width: 160px" @update:value="apply" />
        <NDatePicker v-else-if="cfField.field_type === 'date'" v-model:formatted-value="filters.cfv" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 150px" @update:formatted-value="apply" />
        <NInput v-else v-model:value="filters.cfv" clearable placeholder="Giá trị" style="width: 140px" @update:value="debounced" />
      </template>
      <label class="hp-check"><NCheckbox v-model:checked="filters.all" @update:checked="apply" /> Cả người đã nghỉ/khóa</label>
      <BaseButton variant="ghost" size="sm" @click="exportFile('csv')"><AppIcon name="download" :size="14" /><span>Trích ngang CSV</span></BaseButton>
      <BaseButton variant="ghost" size="sm" title="Excel cần máy chủ Node đang chạy" @click="exportFile('xlsx')"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
    </FilterBar>

    <p v-if="viewState === 'ready'" class="faint">{{ total ?? rows.length }} người · tệp xuất là tài liệu nội bộ, có dữ liệu nhân sự</p>
    <StateView :state="viewState" icon="users" title="Không có hồ sơ trong phạm vi quyền xem" :message="error" @retry="load">
      <DataTable :columns="cols" :rows="rows" :scroll-x="1380" :pagination="false" @row-click="(r) => $emit('open', r.id)">
        <template #cell-full_name="{ row }">
          <div class="hp-who">
            <span class="hp-ava" :style="row.avatar_color ? { background: row.avatar_color } : null">{{ initials(row.full_name || row.username) }}</span>
            <div>
              <b>{{ row.full_name || row.username || '—' }}</b>
              <StatusChip v-if="row.status && row.status !== 'active'" tone="cancelled">Đã khóa</StatusChip>
              <div class="faint">{{ row.employee_code || row.username || '' }}</div>
            </div>
          </div>
        </template>
        <template #cell-job_position_name="{ row }">
          <div>{{ row.title || row.position_name || '—' }}</div>
          <div class="faint">{{ row.job_position_name || row.job_position || '' }}</div>
        </template>
        <template #cell-staff_type="{ row }">{{ STAFF_TYPES[row.staff_type] || '—' }}</template>
        <template #cell-rank_title="{ row }">
          <div>{{ row.rank_title || '—' }}</div>
          <div class="faint">{{ [row.salary_step && `bậc ${row.salary_step}`, row.salary_coef && `hệ số ${row.salary_coef}`].filter(Boolean).join(', ') }}</div>
        </template>
        <template #cell-next_raise="{ row }"><span :class="raiseClass(row.next_raise)">{{ fmtDate(row.next_raise) }}</span></template>
        <template #cell-contract_end="{ row }">
          <span v-if="row.contract_end" :class="contractClass(row.contract_end)">{{ fmtDate(row.contract_end) }}</span>
          <span v-else>{{ row.contract_type ? 'Không thời hạn' : '—' }}</span>
          <div class="faint">{{ row.contract_type }}</div>
        </template>
        <template #cell-birth_date="{ row }">
          <div>{{ fmtDate(row.birth_date) }}</div>
          <div class="faint">{{ row.gender }}</div>
        </template>
        <template #cell-work_status="{ row }">
          <StatusChip :tone="WORK_TONE[row.work_status || 'working']">{{ WORK_STATUS[row.work_status || 'working'] || row.work_status }}</StatusChip>
        </template>
      </DataTable>
      <!-- Giữ ô chọn cỡ trang cả khi tổng nhỏ hơn cỡ trang: lọc hẹp lại mà mất ô chọn thì người dùng
           không đổi về cỡ trang khác được nữa. -->
      <div v-if="(total ?? 0) > 20 || size !== DEFAULT_SIZE" class="hp-pager">
        <NPagination v-model:page="page" v-model:page-size="size" :item-count="total || 0" :page-sizes="[20, 50, 100, 200]" show-size-picker @update:page="load()" @update:page-size="apply" />
      </div>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NDatePicker, NInput, NPagination, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import { STAFF_TYPES, WORK_STATUS, WORK_TONE, contractClass, raiseClass, toOptions, useLoader } from './hrmShared';

defineProps({ pendingChanges: { type: Number, default: null } });
defineEmits(['open']);
const toast = useToastStore();

const filters = reactive({ q: '', department_id: null, staff_type: null, work_status: null, job_position_id: null, cf: null, cfv: '', all: false });
const positionOpts = ref([]);
const cfOpts = ref([]);
const page = ref(1);
const DEFAULT_SIZE = 50;
const size = ref(DEFAULT_SIZE);
const total = ref(null);
let timer = null;

function query() {
  return {
    q: filters.q.trim(), department_id: filters.department_id, staff_type: filters.staff_type, work_status: filters.work_status,
    job_position_id: filters.job_position_id, cf: filters.cf, cfv: filters.cf ? filters.cfv : '', status: filters.all ? 'all' : '',
    limit: size.value, offset: (page.value - 1) * size.value
  };
}
const loader = useLoader(async () => {
  const r = await hrmApi.peopleMeta(query());
  total.value = r.total;
  return r.data;
}, []);
const { error, load } = loader;
const rows = computed(() => loader.data.value || []);
const viewState = loader.view(() => !rows.value.length);
const expiring = computed(() => {
  const limit = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  return rows.value.filter((r) => r.contract_end && r.contract_end >= todayIso() && r.contract_end <= limit).length;
});

const cols = [
  { key: 'full_name', label: 'Họ và tên', minWidth: 220 },
  { key: 'department_name', label: 'Phòng ban', width: 150 },
  { key: 'job_position_name', label: 'Chức vụ / vị trí việc làm', width: 180 },
  { key: 'staff_type', label: 'Loại nhân sự', width: 130 },
  { key: 'rank_title', label: 'Ngạch – bậc – hệ số', width: 170 },
  { key: 'next_raise', label: 'Nâng bậc dự kiến', width: 120 },
  { key: 'contract_end', label: 'Hợp đồng đến', width: 140 },
  { key: 'birth_date', label: 'Ngày sinh – giới tính', width: 130 },
  { key: 'work_status', label: 'Tình trạng', width: 130 }
];
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();

const cfDefs = ref([]);
const cfField = computed(() => cfDefs.value.find((x) => x.id === filters.cf) || null);
const cfValueOpts = computed(() => {
  const fd = cfField.value;
  if (!fd) return null;
  if (fd.field_type === 'bool') return [{ value: '1', label: 'Có' }, { value: '0', label: 'Không' }];
  if (['select', 'multiselect'].includes(fd.field_type)) return (fd.options || []).map((o) => ({ value: o, label: o }));
  return null;
});
function pickCf() { filters.cfv = null; apply(); }

// Đổi bộ lọc / cỡ trang: quay về trang 1 rồi nạp lại.
const apply = () => { page.value = 1; load(); };
function debounced() { clearTimeout(timer); timer = setTimeout(apply, 300); }
async function exportFile(format) {
  // Trích ngang phải lấy TẤT CẢ hồ sơ trong phạm vi lọc — bỏ limit/offset của phân trang.
  const { limit, offset, ...clean } = query();
  try { await hrmApi.exportPeople(clean, format); } catch (e) { toast.push(e.message, 'danger'); }
}

onMounted(async () => {
  load();
  const [p, c] = await Promise.allSettled([hrmApi.positions(), hrmApi.customFields.list(0)]);
  if (p.status === 'fulfilled') positionOpts.value = (p.value?.rows || []).map((x) => ({ value: x.id, label: `${x.code} – ${x.name}` }));
  if (c.status === 'fulfilled') {
    cfDefs.value = c.value?.rows || [];
    cfOpts.value = cfDefs.value.map((x) => ({ value: x.id, label: x.label }));
  }
});
defineExpose({ reload: load });
</script>

<style scoped>
.hp-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.hp-who { display: flex; gap: 8px; align-items: center; }
.hp-ava { flex: none; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 700; background: var(--accent); color: #fff; }
.hp-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-soft); }
.hp-pager { display: flex; justify-content: flex-end; margin-top: 12px; }
@media (max-width: 900px) { .hp-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
