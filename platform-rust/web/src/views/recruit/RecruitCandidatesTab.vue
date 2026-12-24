<template>
  <div>
    <RecruitCampaignPicker>
      <a v-if="canAdd && !rc.auth.previewMode" class="rc-link" style="font-size: 12.5px" :href="`/api/recruit/campaigns/${rc.selectedId}/import-template`" target="_blank" rel="noopener">Tệp mẫu nhập (CSV)</a>
      <BaseButton v-if="canAdd" size="sm" @click="openAdd">
        <AppIcon name="plus" :size="15" />
        <span>Thêm ứng viên</span>
      </BaseButton>
    </RecruitCampaignPicker>

    <EmptyState
      v-if="!rc.allCampaigns.length"
      icon="briefcase"
      title="Chưa có đợt tuyển dụng nào"
      description="Hồ sơ ứng viên được quản lý theo từng đợt tuyển dụng."
    />
    <EmptyState v-else-if="!rc.selectedId" icon="users" title="Chọn một đợt tuyển dụng" description="Chọn đợt ở ô phía trên để xem danh sách ứng viên của đợt đó." />

    <template v-else>
      <SkeletonBlock v-if="rc.ctxLoading" :count="4" :height="58" />

      <div v-else-if="rc.ctxError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách ứng viên:</strong> {{ rc.ctxError }}</span>
        <BaseButton variant="secondary" size="sm" @click="rc.loadCtx()">Thử lại</BaseButton>
      </div>

      <EmptyState v-else-if="rc.candsDenied" icon="shield" title="Bạn không đủ quyền xem hồ sơ ứng viên của đợt này" :description="rc.candsDenied" />

      <template v-else-if="rc.cands">
        <FilterBar v-model="search" placeholder="Tìm theo họ tên, vị trí, chuyên ngành...">
          <NSelect v-model:value="stageFilter" :options="stageOptions" aria-label="Lọc theo vòng hoặc trạng thái" class="rc-filter-sel" />
          <NSelect v-if="positionOptions.length > 2" v-model:value="positionFilter" :options="positionOptions" aria-label="Lọc theo vị trí dự tuyển" class="rc-filter-sel" />
        </FilterBar>

        <EmptyState
          v-if="!filtered.length"
          icon="users"
          :title="items.length ? 'Không có ứng viên phù hợp bộ lọc' : 'Đợt chưa có hồ sơ ứng viên'"
          :description="items.length ? 'Đổi từ khóa hoặc điều kiện lọc.' : (canAdd ? 'Tiếp nhận hồ sơ đầu tiên cho đợt này.' : 'Hồ sơ sẽ hiển thị khi được tiếp nhận vào đợt.')"
        >
          <template #action>
            <div class="rc-chips" style="justify-content: center">
              <BaseButton v-if="items.length" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
              <BaseButton v-else-if="canAdd" size="sm" @click="openAdd">
                <AppIcon name="plus" :size="15" />
                <span>Thêm ứng viên</span>
              </BaseButton>
            </div>
          </template>
        </EmptyState>

        <DataTable v-else :columns="columns" :rows="filtered" :selected-key="rc.ui.candidateId" @row-click="(row) => rc.openCandidate(row.id)">
          <template #cell-full_name="{ row }">
            <div class="rc-cell-primary">{{ row.full_name }}</div>
            <div class="faint rc-cell-sub">{{ [row.education_level, row.major].filter(Boolean).join(' · ') || '—' }}</div>
          </template>
          <template #cell-position_name="{ row }">{{ row.position_name || '—' }}</template>
          <template #cell-round_seq="{ row }">
            <div>{{ roundName(row) }}</div>
            <div class="rc-cell-sub">
              <StatusChip :tone="currentResult(row)[1]">{{ currentResult(row)[0] }}</StatusChip>
            </div>
          </template>
          <template #cell-total_score="{ row }">
            <span class="tabular">{{ row.total_score === null || row.total_score === undefined ? '—' : fmtNum(row.total_score) }}</span>
          </template>
          <template #cell-status="{ row }">
            <div class="rc-chips">
              <StatusChip :tone="candidateState(row)[1]">{{ candidateState(row)[0] }}</StatusChip>
              <StatusChip v-if="row.priority_code" tone="info">{{ row.priority_code }}</StatusChip>
              <StatusChip v-if="row.duplicates" tone="review">Có thể trùng</StatusChip>
            </div>
          </template>
        </DataTable>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import RecruitCampaignPicker from './RecruitCampaignPicker.vue';
import { candidateState, fmtNum, roundResultState, stageOpen } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const search = ref('');
const stageFilter = ref('all');
const positionFilter = ref(0);

const items = computed(() => rc.cands?.items || []);
const rounds = computed(() => rc.cands?.rounds || []);
const canAdd = computed(() => !!rc.ctx?.access?.manageCandidates && stageOpen(rc.ctx?.status) && (rc.ctx?.positions || []).length > 0);

const stageOptions = computed(() => [
  { label: 'Mọi vòng, mọi trạng thái', value: 'all' },
  ...rounds.value.map((r) => ({ label: `Đang ở vòng ${r.seq}`, value: `r${r.seq}` })),
  { label: 'Bị loại', value: 'rejected' },
  { label: 'Trúng tuyển', value: 'passed' },
  { label: 'Không trúng tuyển', value: 'not_passed' },
  { label: 'Đồng điểm', value: 'tie' }
]);
const positionOptions = computed(() => [
  { label: 'Mọi vị trí', value: 0 },
  ...(rc.cands?.positions || []).map((p) => ({ label: p.position_name, value: p.id }))
]);

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return items.value.filter((x) => {
    if (stageFilter.value !== 'all' && candidateState(x)[2] !== stageFilter.value) return false;
    if (positionFilter.value && x.cpos_id !== positionFilter.value) return false;
    if (!q) return true;
    return `${x.full_name || ''} ${x.position_name || ''} ${x.major || ''} ${x.education_level || ''}`.toLowerCase().includes(q);
  });
});

const columns = [
  { key: 'full_name', label: 'Ứng viên' },
  { key: 'position_name', label: 'Vị trí dự tuyển' },
  { key: 'round_seq', label: 'Vòng hiện tại' },
  { key: 'total_score', label: 'Tổng điểm', align: 'right', width: '110px' },
  { key: 'status', label: 'Trạng thái' }
];

function roundOf(x) {
  return rounds.value.find((r) => r.seq === x.round_seq) || null;
}
function roundName(x) {
  const r = roundOf(x);
  return r ? r.name : `Vòng ${x.round_seq}`;
}
function currentResult(x) {
  const r = roundOf(x);
  return roundResultState(r ? (x.results || []).find((res) => res.round_id === r.id) : null, r);
}
function resetFilters() {
  search.value = '';
  stageFilter.value = 'all';
  positionFilter.value = 0;
}
function openAdd() {
  rc.ui.candidateForm.candidate = null;
  rc.ui.candidateForm.open = true;
}

watch(() => rc.selectedId, resetFilters);
</script>
