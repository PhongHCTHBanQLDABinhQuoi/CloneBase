<template>
  <div v-if="meta.perm?.manage" class="bar">
    <BaseButton size="sm" @click="creating = true"><AppIcon name="plus" :size="14" /><span>Tạo đợt kiểm kê</span></BaseButton>
  </div>
  <StateView :state="state === 'ready' && !data?.length ? 'empty' : state" title="Chưa có đợt kiểm kê nào" icon="check" :message="error" @retry="load()">
    <DataTable :columns="cols" :rows="data || []" @row-click="(r) => $emit('open', r.id)">
      <template #cell-name="{ row }"><div><b>{{ row.name }}</b><div class="faint">{{ row.code }}</div></div></template>
      <template #cell-audit_date="{ row }">{{ fmtDate(row.audit_date) }}</template>
      <template #cell-progress="{ row }"><span class="tabular">{{ row.checked_count }}/{{ row.item_count }}</span></template>
      <template #cell-diff="{ row }">Thiếu {{ row.missing_count }} · Hỏng {{ row.broken_count }} · Thừa {{ row.surplus_count }}</template>
      <template #cell-status="{ row }"><StatusChip :tone="row.status === 'open' ? 'doing' : 'done'">{{ row.status === 'open' ? 'Đang kiểm' : 'Đã chốt' }}</StatusChip></template>
    </DataTable>
  </StateView>
  <FieldsModal :open="creating" title="Tạo đợt kiểm kê" :fields="fields" :initial="{ audit_date: todayIso() }" :loading="busy" ok-text="Tạo đợt" width="720px" @close="creating = false" @submit="create" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { todayIso } from '@/utils/format';
import { fmtDate, opts, rowOpts, useAction, useLoader } from './assetsShared';

const props = defineProps({
  meta: { type: Object, required: true },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['open']);
const { busy, run } = useAction();
const { data, state, error, load } = useLoader(() => assetsApi.audits());
const creating = ref(false);

const cols = [
  { key: 'name', label: 'Đợt kiểm kê', minWidth: 220 }, { key: 'audit_date', label: 'Ngày' }, { key: 'leader_name', label: 'Tổ trưởng' },
  { key: 'progress', label: 'Đã kiểm', sortable: false }, { key: 'diff', label: 'Chênh lệch', sortable: false }, { key: 'status', label: 'Trạng thái' }
];
const fields = computed(() => [
  { name: 'name', label: 'Tên đợt kiểm kê', required: true, full: true, max: 300 },
  { name: 'audit_date', label: 'Ngày kiểm kê', type: 'date' },
  { name: 'kind', label: 'Phân loại', type: 'select', options: opts(props.meta.kind) },
  { name: 'leader_id', label: 'Tổ trưởng', type: 'user' },
  { name: 'team_ids', label: 'Thành viên tổ', type: 'user', multiple: true },
  { name: 'dept_ids', label: 'Phạm vi phòng', type: 'dept', multiple: true, hint: 'Trống = tất cả' },
  { name: 'category_ids', label: 'Phạm vi loại tài sản', type: 'select', multiple: true, options: rowOpts(props.meta.categories) },
  { name: 'location_ids', label: 'Phạm vi địa điểm', type: 'select', multiple: true, options: rowOpts(props.meta.locations) },
  { name: 'note', label: 'Ghi chú', type: 'textarea', max: 2000 }
]);

async function create(body) {
  const payload = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null));
  const res = await run(() => assetsApi.createAudit(payload), 'Đã tạo đợt kiểm kê');
  if (!res) return;
  creating.value = false;
  load(true);
  emit('open', res.id);
}
watch(() => props.version, () => load(true));
load();
</script>

<style scoped>
.bar { display: flex; justify-content: flex-end; margin-bottom: 10px; }
</style>
