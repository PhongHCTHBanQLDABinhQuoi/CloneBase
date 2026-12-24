<template>
  <div class="mt-stack">
    <SubNav :model-value="scope" :tabs="scopes" aria-label="Phạm vi danh sách" @update:model-value="setScope" />
    <FilterBar v-model="filters.q" placeholder="Tìm tiêu đề, nội dung, địa điểm..." @update:model-value="debounced">
      <NSelect v-model:value="filters.when" :options="whenOpts" class="mt-sel" aria-label="Thời điểm" @update:value="load" />
      <NSelect v-model:value="filters.kind" :options="optionsOf(meta.kinds)" clearable placeholder="Loại họp" class="mt-sel" @update:value="load" />
      <NSelect v-model:value="filters.status" :options="statusOpts" clearable placeholder="Trạng thái" class="mt-sel" @update:value="load" />
      <NSelect v-model:value="filters.room_id" :options="roomOpts" clearable placeholder="Phòng họp" class="mt-sel" @update:value="load" />
      <DeptSelect v-model="filters.dept_id" class="mt-sel" @update:model-value="load" />
      <input v-model="filters.from" type="date" class="mt-input" aria-label="Từ ngày" @change="load" />
      <input v-model="filters.to" type="date" class="mt-input" aria-label="Đến ngày" @change="load" />
      <BaseButton variant="secondary" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Xuất CSV</span></BaseButton>
    </FilterBar>

    <StateView :state="state" :message="error" title="" icon="video" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => $emit('open', r.id)">
        <template #cell-title="{ row }">
          <div class="mt-title-cell">{{ row.title }}</div>
          <div class="faint">{{ row.kind_name }}<template v-if="row.series_id"> · Lặp lại</template></div>
        </template>
        <template #cell-start_at="{ row }"><span class="tabular">{{ whenText(row) }}</span></template>
        <template #cell-place="{ row }">
          <div>{{ row.place || '—' }}</div>
          <div class="faint">{{ row.chair_name || row.chair_text || '' }}</div>
        </template>
        <template #cell-member_count="{ row }">
          <span class="tabular">{{ row.accept_count }}/{{ row.member_count }}</span>
        </template>
        <template #cell-status="{ row }">
          <div class="mt-row">
            <StatusChip :tone="MEETING_STATUS[row.status]?.tone">{{ MEETING_STATUS[row.status]?.label || row.status }}</StatusChip>
            <StatusChip v-if="row.my_response" :tone="RESPONSE[row.my_response]?.tone">{{ RESPONSE[row.my_response]?.label }}</StatusChip>
          </div>
        </template>
      </DataTable>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import SubNav from '@/components/ui/SubNav.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { MEETING_STATUS, RESPONSE, optionsOf, useAct, whenText } from './util';

const props = defineProps({
  meta: { type: Object, required: true },
  scope: { type: String, default: 'mine' }
});
const emit = defineEmits(['open', 'update:scope']);
const { run } = useAct();

const scopes = [
  { key: 'mine', label: 'Của tôi' },
  { key: 'invites', label: 'Lời mời chờ phản hồi' },
  { key: 'created', label: 'Tôi tổ chức' },
  { key: 'org', label: 'Lịch cơ quan' },
  { key: 'all', label: 'Tất cả' }
];
const whenOpts = [
  { value: 'upcoming', label: 'Sắp và đang diễn ra' },
  { value: 'past', label: 'Đã diễn ra' },
  { value: '', label: 'Mọi thời điểm' }
];
const statusOpts = Object.entries(MEETING_STATUS).map(([value, v]) => ({ value, label: v.label }));
const roomOpts = computed(() => (props.meta.rooms || []).map((r) => ({ value: r.id, label: r.name })));
const cols = [
  { key: 'title', label: 'Cuộc họp', minWidth: 220 },
  { key: 'start_at', label: 'Thời gian', width: 190 },
  { key: 'place', label: 'Địa điểm / Chủ trì', width: 180 },
  { key: 'member_count', label: 'Nhận dự', width: 100, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 200 }
];

const filters = reactive({ q: '', when: 'upcoming', kind: null, status: null, room_id: null, dept_id: null, from: '', to: '' });
const rows = ref([]);
const loading = ref(true);
const error = ref('');
let seq = 0;
let timer = null;

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));
const query = () => ({
  ...filters,
  q: filters.q.trim(),
  scope: props.scope === 'all' ? '' : props.scope
});

async function load() {
  const my = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const r = await meetingsApi.list(query());
    if (my === seq) rows.value = Array.isArray(r) ? r : [];
  } catch (e) {
    if (my === seq) error.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}
function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
function setScope(s) { emit('update:scope', s); }
function exportCsv() { run(() => meetingsApi.exportList(query())); }

watch(() => props.scope, load);
onMounted(load);
onBeforeUnmount(() => clearTimeout(timer));
</script>
