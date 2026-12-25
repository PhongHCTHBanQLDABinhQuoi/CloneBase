<template>
  <FilterBar v-model="q" placeholder="Tìm theo tên, mô tả, sự kiện...">
    <NSelect v-model:value="event" :options="eventOptions" clearable filterable placeholder="Mọi sự kiện" style="width: 230px" />
    <NSelect v-model:value="enabled" :options="enabledOptions" clearable placeholder="Mọi trạng thái" style="width: 160px" />
  </FilterBar>

  <StateView
    :state="rows.length ? 'ready' : 'empty'"
    icon="zap"
    :title="filtering ? 'Không có luật phù hợp' : 'Chưa có luật nào'"
    :message="filtering ? '' : 'Bấm “Tạo luật” hoặc dùng một mẫu luật dựng sẵn.'"
  >
    <template #action>
      <BaseButton v-if="!filtering" size="sm" @click="$emit('create')">Tạo luật</BaseButton>
    </template>
    <DataTable :columns="cols" :rows="rows" :scroll-x="980" @row-click="(row) => $emit('open', row.id)">
      <template #cell-name="{ row }">
        <div><b>{{ row.name }}</b><div v-if="row.description" class="faint">{{ row.description }}</div></div>
      </template>
      <template #cell-actions="{ row }">
        <div v-for="(a, i) in row.actions" :key="i" class="faint">{{ meta.actions[a.type] || a.type }}</div>
      </template>
      <template #cell-enabled="{ row }">
        <StatusChip :tone="row.enabled ? 'done' : 'todo'">{{ row.enabled ? 'Đang bật' : 'Đang tắt' }}</StatusChip>
      </template>
      <template #cell-run_count="{ row }">
        <div class="tabular">{{ row.run_count || 0 }}<div v-if="row.fail_count" class="au-err">{{ row.fail_count }} lỗi</div></div>
      </template>
      <template #cell-last_run_at="{ row }">
        <template v-if="row.last_run_at">
          <div class="faint">{{ relTime(row.last_run_at) }}</div>
          <StatusChip v-if="row.last_status" :tone="runStatus(row.last_status).tone">{{ runStatus(row.last_status).label }}</StatusChip>
        </template>
        <span v-else class="faint">Chưa chạy</span>
      </template>
      <template #cell-_actions="{ row }">
        <BaseButton variant="secondary" size="sm" :loading="busy === row.id" @click="toggle(row)">{{ row.enabled ? 'Tắt' : 'Bật' }}</BaseButton>
      </template>
    </DataTable>
  </StateView>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { automationApi } from '@/api/automation';
import { useToastStore } from '@/stores/toast';
import { normText, relTime } from '@/utils/format';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import { runStatus } from './meta';

const props = defineProps({
  rules: { type: Array, required: true },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['open', 'changed', 'create']);
const toast = useToastStore();

const q = ref('');
const event = ref(null);
const enabled = ref(null);
const busy = ref(null);

const eventOptions = computed(() => props.meta.events.map((e) => ({ value: e.name, label: e.label })));
const enabledOptions = [{ value: '1', label: 'Đang bật' }, { value: '0', label: 'Đang tắt' }];
const filtering = computed(() => !!(q.value.trim() || event.value || enabled.value));
const rows = computed(() => {
  const needle = normText(q.value.trim());
  return props.rules.filter((r) => {
    if (event.value && r.event !== event.value) return false;
    if (enabled.value && (r.enabled ? '1' : '0') !== enabled.value) return false;
    return !needle || normText(`${r.name} ${r.description || ''} ${r.event_label}`).includes(needle);
  });
});

const cols = [
  { key: 'name', label: 'Luật', minWidth: 220 },
  { key: 'event_label', label: 'Khi', width: 190 },
  { key: 'actions', label: 'Thì', width: 180, sortable: false },
  { key: 'enabled', label: 'Trạng thái', width: 110 },
  { key: 'run_count', label: 'Số lần chạy', width: 110, align: 'right' },
  { key: 'last_run_at', label: 'Lần gần nhất', width: 130 },
  { key: 'run_as_name', label: 'Chạy dưới danh nghĩa', width: 160 },
  { key: '_actions', label: '', width: 80 }
];

async function toggle(row) {
  busy.value = row.id;
  try {
    await automationApi.toggleRule(row.id, !row.enabled);
    toast.push(row.enabled ? 'Đã tắt luật' : 'Đã bật luật', 'ok');
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = null;
  }
}
</script>

<style scoped>
.au-err { color: var(--danger); font-size: 12px; }
</style>
