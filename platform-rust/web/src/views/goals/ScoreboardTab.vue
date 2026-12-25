<template>
  <div>
    <div class="sb-bar">
      <SubNav :model-value="type" :tabs="[{ key: 'personal', label: 'Cá nhân' }, { key: 'dept', label: 'Phòng' }]" @update:model-value="(v) => $emit('update:type', v)" />
      <div class="sb-actions">
        <BaseButton v-if="rows.length" variant="secondary" size="sm" @click="exportXlsx">
          <AppIcon name="download" :size="14" /><span>Xuất Excel</span>
        </BaseButton>
        <BaseButton v-if="config?.can_manage" variant="ghost" size="sm" @click="openConfig">
          <AppIcon name="settings" :size="14" /><span>Cấu hình</span>
        </BaseButton>
      </div>
    </div>
    <p v-if="config" class="faint">{{ config.note }} Hệ số tạm tính hiện tại: {{ config.unreviewed_score === null ? 'không tính' : `${config.unreviewed_score}%` }}.</p>

    <StateView v-if="!periodId" state="empty" title="Chọn một kỳ mục tiêu để xem bảng điểm" icon="chart" />
    <StateView v-else :state="state" :message="error" title="" icon="chart" @retry="load">
      <DataTable :columns="columns" :rows="rows" row-key="key" @row-click="(r) => (selected = r)">
        <template #cell-rank="{ row }"><b>{{ row.rank ?? '—' }}</b></template>
        <template #cell-progress="{ row }"><ProgressBar :value="row.progress" /></template>
        <template #cell-review_avg="{ row }">{{ pct(row.review_avg) }}</template>
        <template #cell-points="{ row }">
          <b>{{ row.points === null ? '—' : fmtNumber(row.points) }}</b>
          <div v-if="row.provisional" class="faint">tạm tính</div>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="!!selected" :title="selected?.name || 'Chi tiết điểm'" width="640px" @close="selected = null">
      <div v-for="g in selected?.goals || []" :key="g.id" class="sb-goal">
        <button type="button" class="sb-link" @click="$emit('open', g.id); selected = null">{{ g.title }}</button>
        <div class="faint">Tiến độ {{ pct(g.progress) }}, đánh giá {{ g.review_score === null ? 'chưa có' : pct(g.review_score) }}, điểm {{ g.points === null ? '—' : fmtNumber(g.points) }}</div>
      </div>
    </BaseModal>

    <BaseModal :open="configOpen" title="Cấu hình bảng điểm" width="440px" @close="configOpen = false">
      <label class="sb-field">Hệ số tạm tính khi chưa được đánh giá (%)
        <NInputNumber v-model:value="score" :min="0" :max="100" clearable />
      </label>
      <p class="faint">Để trống: mục tiêu chưa được đánh giá không tính vào bảng điểm.</p>
      <template #footer>
        <BaseButton variant="ghost" @click="configOpen = false">Hủy</BaseButton>
        <BaseButton :loading="saving" @click="saveConfig">Lưu</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInputNumber } from 'naive-ui';
import { goalsApi } from '@/api/goals';
import { useToastStore } from '@/stores/toast';
import { fmtNumber, normText } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import ProgressBar from './ProgressBar.vue';
import { pct } from './goalsShared';

const props = defineProps({
  periodId: { type: Number, default: null },
  type: { type: String, default: 'personal' },
  search: { type: String, default: '' }
});
defineEmits(['open', 'update:type']);

const toast = useToastStore();
const data = ref([]);
const config = ref(null);
const loading = ref(false);
const error = ref('');
const selected = ref(null);
const configOpen = ref(false);
const score = ref(null);
const saving = ref(false);
let seq = 0;

const rows = computed(() => {
  const s = normText(props.search.trim());
  return s ? data.value.filter((x) => normText(`${x.name} ${x.department_name || ''}`).includes(s)) : data.value;
});
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : rows.value.length ? 'ready' : 'empty'));
const columns = computed(() => [
  { key: 'rank', label: 'Hạng', width: 70 },
  { key: 'name', label: props.type === 'dept' ? 'Phòng' : 'Họ và tên', minWidth: 170 },
  ...(props.type === 'dept' ? [] : [{ key: 'department_name', label: 'Phòng', width: 150 }]),
  { key: 'goal_count', label: 'Số mục tiêu', width: 110, align: 'right' },
  { key: 'reviewed_count', label: 'Đã đánh giá', width: 115, align: 'right' },
  { key: 'progress', label: 'Tiến độ', width: 180 },
  { key: 'review_avg', label: 'Đánh giá TB', width: 115, align: 'right' },
  { key: 'points', label: 'Điểm', width: 90, align: 'right' }
]);

async function load() {
  const mine = ++seq;
  selected.value = null;
  if (!props.periodId) return;
  loading.value = true;
  error.value = '';
  try {
    const res = await goalsApi.scoreboard(props.periodId, props.type);
    if (mine === seq) data.value = res?.rows || [];
  } catch (e) {
    if (mine === seq) error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
async function loadConfig() {
  try {
    config.value = await goalsApi.config();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
function openConfig() {
  score.value = config.value?.unreviewed_score ?? null;
  configOpen.value = true;
}
async function saveConfig() {
  saving.value = true;
  try {
    await goalsApi.saveConfig({ unreviewed_score: score.value });
    configOpen.value = false;
    toast.push('Đã lưu cấu hình', 'ok');
    await Promise.all([loadConfig(), load()]);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
async function exportXlsx() {
  try {
    await goalsApi.exportScoreboard(props.periodId, props.type);
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

watch(() => [props.periodId, props.type], load, { immediate: true });
loadConfig();
</script>

<style scoped>
.sb-bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; }
.sb-actions { display: flex; gap: 8px; }
.sb-goal { padding: 8px 0; border-bottom: 1px solid var(--border); }
.sb-link { border: none; background: transparent; padding: 0; text-align: left; font-weight: 600; color: var(--accent); cursor: pointer; }
.sb-field { display: flex; flex-direction: column; gap: 5px; font-size: 13px; }
</style>
