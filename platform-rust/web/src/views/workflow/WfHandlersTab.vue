<template>
  <FilterBar :searchable="false" class="no-print">
    <NDatePicker v-model:formatted-value="f.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ (đầu năm)" style="width: 140px" @update:formatted-value="load" />
    <NDatePicker v-model:formatted-value="f.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến (hôm nay)" style="width: 140px" @update:formatted-value="load" />
    <NSelect v-model:value="f.template_id" :options="templates.map((t) => ({ value: t.id, label: t.name }))" clearable filterable placeholder="Quy trình" style="width: 220px" @update:value="load" />
    <DeptSelect v-model="f.department_id" placeholder="Phòng" style="width: 200px" @update:model-value="load" />
    <BaseButton variant="ghost" size="sm" @click="exportAs('xlsx')">Excel</BaseButton>
    <BaseButton variant="ghost" size="sm" @click="exportAs('csv')">CSV</BaseButton>
    <BaseButton variant="ghost" size="sm" @click="printPage"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
  </FilterBar>

  <StateView :state="state" icon="chart" title="" :message="state === 'error' ? error : 'Chưa có lượt xử lý trong kỳ.'" @retry="load">
    <div v-if="totals" class="wh-tiles">
      <StatTile label="Đang xử lý" :value="totals.active" tone="info" />
      <StatTile label="Đang quá hạn" :value="totals.active_overdue" tone="danger" />
      <StatTile label="Lượt đã xử lý" :value="totals.processed" tone="ok" />
      <StatTile label="Đúng hạn" :value="totals.rate === null ? '—' : `${totals.rate}%`" />
    </div>
    <DataTable :columns="COLS" :rows="rows" row-key="user_id" @row-click="openHandler">
      <template #cell-rate="{ value }">{{ value === null || value === undefined ? '—' : `${value}%` }}</template>
    </DataTable>
    <p class="faint" style="margin-top: 10px">
      Cách tính “lượt xử lý”: mỗi lần phiếu dừng ở một bước và được chuyển đi (chuyển bước, trả về, hoàn thành, thất bại, hủy) trong kỳ; không tính lượt “giao lại”; lượt do người được ủy quyền làm thay vẫn tính cho người được giao.
    </p>
  </StateView>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { NDatePicker, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

defineProps({ templates: { type: Array, default: () => [] } });
const emit = defineEmits(['open-handler']);
const { getParam } = useUrlQuery();
const toast = useToastStore();
const f = reactive({ from: null, to: null, template_id: Number(getParam('tpl')) || null, department_id: null });
const rows = ref([]);
const totals = ref(null);
const loading = ref(true);
const error = ref('');
let seq = 0;

const num = (key, label) => ({ key, label, align: 'right', width: 100 });
const COLS = [
  { key: 'name', label: 'Người xử lý', minWidth: 170 }, { key: 'department_name', label: 'Phòng', width: 160 },
  num('active', 'Đang giữ'), num('active_overdue', 'Đang trễ'), num('no_due', 'Không hạn'), num('processed', 'Đã xử lý'), num('on_time', 'Đúng hạn'),
  num('late', 'Quá hạn'), num('rate', '% đúng hạn'), num('avg_hours', 'TB giờ'), num('delegated', 'Xử lý thay')
];
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const r = await workflowApi.handlerStats({ ...f });
    if (mine !== seq) return;
    rows.value = r.rows || [];
    totals.value = r.totals || null;
  } catch (e) {
    if (mine === seq) error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
const openHandler = (row) => emit('open-handler', { userId: row.user_id, templateId: f.template_id });
function printPage() { window.print(); }
async function exportAs(format) {
  try { await workflowApi.exportHandlerStats({ ...f }, format); } catch (e) { toast.push(e.message, 'danger'); }
}
onMounted(load);
</script>

<style scoped>
.wh-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
@media (max-width: 800px) { .wh-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
