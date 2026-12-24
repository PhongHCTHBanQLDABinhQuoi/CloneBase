<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm theo ứng viên, vòng, đợt tuyển dụng...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc theo trạng thái phiếu" class="rc-filter-sel" />
    </FilterBar>

    <EmptyState
      v-if="forbidden"
      icon="shield"
      title="Bạn không đủ quyền xem phiếu chấm"
      description="Mục này dành cho thành viên hội đồng tuyển dụng của đợt."
    />
    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được phiếu chấm:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load()">Thử lại</BaseButton>
    </div>
    <SkeletonBlock v-else-if="loading" :count="3" :height="58" />

    <EmptyState
      v-else-if="!rows.length"
      icon="pen"
      :title="all.length ? 'Không có phiếu phù hợp bộ lọc' : 'Bạn chưa có phiếu chấm nào'"
      :description="all.length ? 'Đổi từ khóa hoặc trạng thái lọc.' : 'Khi được phân công chấm trong một lịch kiểm tra, phỏng vấn, ứng viên cần chấm sẽ hiện ở đây.'"
    >
      <template #action>
        <BaseButton v-if="all.length" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
      </template>
    </EmptyState>

    <DataTable v-else :columns="columns" :rows="rows" row-key="key" @row-click="(row) => rc.openSheet(row.candidate_id, row.round_id)">
      <template #cell-full_name="{ row }">
        <div class="rc-cell-primary">{{ row.full_name }}</div>
        <div class="faint rc-cell-sub">{{ row.round_name }}</div>
      </template>
      <template #cell-campaign_title="{ row }">{{ row.campaign_title }}</template>
      <template #cell-when="{ row }">
        <span class="tabular">{{ fmtDateTime(row.when) || '—' }}</span>
        <div class="faint rc-cell-sub">{{ row.whenLabel }}</div>
      </template>
      <template #cell-total="{ row }">
        <span class="tabular">{{ row.total === null ? '—' : fmtNum(row.total) }}</span>
      </template>
      <template #cell-state="{ row }">
        <StatusChip :tone="STATE[row.state][1]">{{ STATE[row.state][0] }}</StatusChip>
      </template>
    </DataTable>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { errText, fmtDateTime, fmtNum } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const STATE = { pending: ['Chờ chấm', 'review'], draft: ['Đang nháp', 'todo'], submitted: ['Đã nộp', 'done'] };
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Chờ chấm', value: 'pending' },
  { label: 'Đang nháp', value: 'draft' },
  { label: 'Đã nộp', value: 'submitted' }
];
const columns = [
  { key: 'full_name', label: 'Ứng viên / Vòng' },
  { key: 'campaign_title', label: 'Đợt tuyển dụng' },
  { key: 'when', label: 'Thời gian', width: '190px' },
  { key: 'total', label: 'Điểm của tôi', align: 'right', width: '130px' },
  { key: 'state', label: 'Trạng thái', width: '140px' }
];

const data = ref({ pending: [], sheets: [] });
const loading = ref(false);
const loadError = ref('');
const forbidden = ref(false);
const search = ref('');
const statusFilter = ref('all');

// Gộp "cần chấm theo lịch" và "phiếu đã có": một dòng cho mỗi cặp ứng viên – vòng.
const all = computed(() => {
  const out = [];
  const seen = new Set();
  for (const s of data.value.sheets || []) {
    const key = `${s.candidate_id}-${s.round_id}`;
    seen.add(key);
    const submitted = s.status === 'submitted';
    out.push({ ...s, key, state: submitted ? 'submitted' : 'draft', when: submitted ? s.submitted_at : s.updated_at, whenLabel: submitted ? 'Đã nộp lúc' : 'Lưu nháp lúc', total: s.total ?? null });
  }
  for (const p of data.value.pending || []) {
    const key = `${p.candidate_id}-${p.round_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...p, key, state: 'pending', when: p.start_at, whenLabel: 'Lịch chấm', total: null });
  }
  const order = { pending: 0, draft: 1, submitted: 2 };
  return out.sort((x, y) => order[x.state] - order[y.state]);
});
const rows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return all.value.filter((r) => {
    if (statusFilter.value !== 'all' && r.state !== statusFilter.value) return false;
    return !q || `${r.full_name || ''} ${r.round_name || ''} ${r.campaign_title || ''}`.toLowerCase().includes(q);
  });
});

async function load(silent = false) {
  if (!silent) loading.value = true;
  loadError.value = '';
  forbidden.value = false;
  try {
    const d = await rc.get('/api/recruit/scoring/mine');
    data.value = { pending: d?.pending || [], sheets: d?.sheets || [] };
  } catch (e) {
    forbidden.value = e?.status === 403;
    loadError.value = errText(e, 'Lỗi kết nối máy chủ');
  } finally {
    loading.value = false;
  }
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

watch(() => rc.version, () => load(true));
onMounted(() => load());
</script>
