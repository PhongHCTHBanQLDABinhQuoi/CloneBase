<template>
  <div>
    <FilterBar :searchable="false">
      <NSelect v-model:value="year" :options="yearOptions" aria-label="Lọc báo cáo theo năm" class="rc-filter-sel" />
        <a class="rc-export" :href="exportUrl('csv')" target="_blank" rel="noopener">
          <AppIcon name="table" :size="15" />
          <span>Xuất CSV</span>
        </a>
        <a class="rc-export" :href="exportUrl('xlsx')" target="_blank" rel="noopener">
          <AppIcon name="table" :size="15" />
          <span>Xuất Excel</span>
        </a>
    </FilterBar>

    <EmptyState
      v-if="forbidden"
      icon="shield"
      title="Bạn không đủ quyền xem báo cáo tuyển dụng"
      description="Báo cáo tổng hợp dành cho người có quyền xem tuyển dụng và lãnh đạo Ban."
    />
    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được báo cáo:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load()">Thử lại</BaseButton>
    </div>
    <SkeletonBlock v-else-if="loading" :count="4" :height="56" />

    <template v-else>
      <div class="rc-sum-grid" role="group" aria-label="Tổng hợp">
        <div class="rc-sum"><span class="rc-sum-k">Số đợt</span><span class="rc-sum-v tabular">{{ totals.campaigns ?? 0 }}</span></div>
        <div class="rc-sum"><span class="rc-sum-k">Chỉ tiêu</span><span class="rc-sum-v tabular">{{ totals.quota ?? 0 }}</span></div>
        <div class="rc-sum"><span class="rc-sum-k">Số hồ sơ</span><span class="rc-sum-v tabular">{{ totals.total ?? 0 }}</span></div>
        <div class="rc-sum"><span class="rc-sum-k">Trúng tuyển</span><span class="rc-sum-v tabular">{{ totals.hired ?? 0 }}</span></div>
        <div class="rc-sum"><span class="rc-sum-k">Thời gian tuyển trung bình</span><span class="rc-sum-v tabular">{{ totals.avg_days === null || totals.avg_days === undefined ? '—' : `${totals.avg_days} ngày` }}</span></div>
      </div>

      <EmptyState v-if="!rows.length" icon="chart" title="Chưa có số liệu tuyển dụng" :description="year ? 'Không có đợt tuyển dụng nào trong năm đã chọn.' : 'Số liệu sẽ có khi lập đợt tuyển dụng.'" />

      <DataTable v-else :columns="columns" :rows="rows" @row-click="(row) => rc.openCampaign(row.id)">
        <template #cell-title="{ row }">
          <div class="rc-cell-primary">{{ row.title }}</div>
          <div class="faint rc-cell-sub">{{ row.code || '—' }} · {{ row.method_label }} · Năm {{ row.year }}</div>
        </template>
        <template #cell-status="{ row }">
          <StatusChip :tone="CAMPAIGN_TONE[row.status] || 'todo'">{{ row.status_label }}</StatusChip>
        </template>
        <template #cell-total="{ row }">
          <span class="tabular"><strong>{{ row.total }}</strong> / {{ row.quota }}</span>
        </template>
        <template #cell-rounds="{ row }">
          <div v-for="r in row.rounds || []" :key="r.seq" class="tabular" :title="r.name">Vòng {{ r.seq }}: {{ r.passed }}/{{ r.reached }} đạt</div>
          <span v-if="!(row.rounds || []).length" class="faint">—</span>
        </template>
        <template #cell-hired="{ row }">
          <span class="tabular"><strong>{{ row.hired }}</strong></span>
          <div v-if="row.rejected" class="faint rc-cell-sub tabular">{{ row.rejected }} bị loại</div>
        </template>
        <template #cell-hire_rate="{ row }"><span class="tabular">{{ pct(row.hire_rate) }}</span></template>
        <template #cell-fill_rate="{ row }"><span class="tabular">{{ pct(row.fill_rate) }}</span></template>
        <template #cell-competition="{ row }"><span class="tabular">{{ row.competition === null || row.competition === undefined ? '—' : fmtNum(row.competition) }}</span></template>
        <template #cell-days="{ row }"><span class="tabular">{{ row.days === null || row.days === undefined ? '—' : row.days }}</span></template>
      </DataTable>
      <p class="rc-hint" style="margin: 10px 0 0">Báo cáo chỉ gồm số liệu tổng hợp, không có dữ liệu cá nhân của ứng viên.</p>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { CAMPAIGN_TONE, errText, fmtNum } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const year = ref(0);
const rows = ref([]);
const totals = ref({});
const loading = ref(false);
const loadError = ref('');
const forbidden = ref(false);
let seq = 0;

const yearOptions = computed(() => {
  const years = [...new Set(rc.allCampaigns.map((c) => Number(c.year)).filter(Boolean))].sort((a, b) => b - a);
  return [{ label: 'Mọi năm', value: 0 }, ...years.map((y) => ({ label: `Năm ${y}`, value: y }))];
});
const columns = [
  { key: 'title', label: 'Đợt tuyển dụng' },
  { key: 'status', label: 'Trạng thái', width: '190px' },
  { key: 'total', label: 'Hồ sơ / Chỉ tiêu', align: 'right', width: '130px' },
  { key: 'rounds', label: 'Qua các vòng', width: '170px', sortable: false },
  { key: 'hired', label: 'Trúng tuyển', align: 'right', width: '110px' },
  { key: 'hire_rate', label: 'Tỷ lệ trúng', align: 'right', width: '110px' },
  { key: 'fill_rate', label: 'Đạt chỉ tiêu', align: 'right', width: '110px' },
  { key: 'competition', label: 'Tỷ lệ chọi', align: 'right', width: '100px' },
  { key: 'days', label: 'Số ngày', align: 'right', width: '90px' }
];

function pct(v) {
  return v === null || v === undefined ? '—' : `${fmtNum(v)}%`;
}
function exportUrl(format) {
  return `/api/recruit/reports?format=${format}${year.value ? `&year=${year.value}` : ''}`;
}

async function load(silent = false) {
  const my = ++seq;
  if (!silent) loading.value = true;
  loadError.value = '';
  forbidden.value = false;
  try {
    const d = await rc.get(`/api/recruit/reports${year.value ? `?year=${year.value}` : ''}`);
    if (my !== seq) return;
    rows.value = d?.rows || [];
    totals.value = d?.totals || {};
  } catch (e) {
    if (my !== seq) return;
    forbidden.value = e?.status === 403;
    loadError.value = errText(e, 'Lỗi kết nối máy chủ');
  } finally {
    if (my === seq) loading.value = false;
  }
}

watch(year, () => load());
watch(() => rc.version, () => load(true));
onMounted(() => load());
</script>

<style scoped>
.rc-sum-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.rc-sum {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.rc-sum-k {
  font-size: 12px;
  color: var(--ink-faint);
  font-weight: 500;
}
.rc-sum-v {
  font-size: 18px;
  font-weight: 700;
  color: var(--ink);
}
.rc-export {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  transition: background-color var(--t-fast), border-color var(--t-fast);
}
.rc-export:hover {
  background: var(--row-hover);
  border-color: var(--accent);
}
@media (max-width: 1023px) {
  .rc-sum-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .rc-sum-grid { grid-template-columns: 1fr; }
}
</style>
