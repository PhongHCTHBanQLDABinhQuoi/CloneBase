<template>
  <div>
    <FilterBar :searchable="false">
      <NDatePicker v-model:formatted-value="month" type="month" value-format="yyyy-MM" format="MM/yyyy" style="width: 140px" />
      <NSelect v-model:value="kind" clearable :options="kinds" placeholder="Mọi loại tài nguyên" style="width: 190px" />
      <BaseButton variant="secondary" size="sm" :loading="exporting === 'sum'" @click="exportFile(false)"><AppIcon name="fileSpreadsheet" :size="14" /><span>Excel tổng hợp</span></BaseButton>
      <BaseButton variant="secondary" size="sm" :loading="exporting === 'detail'" @click="exportFile(true)"><AppIcon name="download" :size="14" /><span>Excel nhật ký chi tiết</span></BaseButton>
    </FilterBar>

    <StateView :state="state" :message="errorMsg" :title="state === 'empty' ? 'Không có dữ liệu sử dụng trong tháng' : ''" icon="chart" @retry="load">
      <template v-if="data">
        <div class="rp-tiles">
          <StatTile label="Lượt sử dụng đã duyệt" :value="fmtNumber(data.totals.count)" icon="list" />
          <StatTile label="Giờ sử dụng" :value="fmtNumber(data.totals.hours)" icon="clock" tone="info" />
          <StatTile label="Km xe công" :value="fmtNumber(data.totals.km)" icon="chart" tone="ok" />
          <StatTile label="Cuộc họp đặt phòng" :value="fmtNumber(data.totals.meetings)" icon="users" tone="warn" />
        </div>
        <div v-if="data.totals.fuel_liters || data.totals.fuel_cost" class="rp-fuel">
          Nhiên liệu xe công: <b>{{ fmtNumber(data.totals.fuel_liters) }}</b> lít, chi phí <b>{{ fmtNumber(data.totals.fuel_cost) }}</b> đồng
        </div>
        <DataTable :columns="columns" :rows="rows" row-key="key" :clickable="false" :scroll-x="1280">
          <template #cell-name="{ row }"><b>{{ row.name }}</b><div class="faint">{{ row.code }}</div></template>
          <template #cell-not_returned="{ value }">
            <span v-if="value === null || value === undefined" class="faint">—</span>
            <span v-else :class="['tabular', { 'rp-danger': Number(value) > 0 }]">{{ fmtNumber(value) }}</span>
          </template>
        </DataTable>
        <div class="faint rp-note">Tính các lượt đặt đã duyệt hoặc đã hoàn thành có thời gian bắt đầu trong tháng; số km lấy từ nhật ký trả xe. Phòng họp tính thêm các cuộc họp đặt phòng.</div>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import { fmtNumber, todayIso } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';

defineProps({ kinds: { type: Array, required: true } });
const toast = useToastStore();

const month = ref(todayIso().slice(0, 7));
const kind = ref(null);
const data = ref(null);
const loading = ref(true);
const errorMsg = ref('');
const exporting = ref('');

const rows = computed(() => (data.value?.rows || []).map((r) => ({ ...r, key: `${r.kind}:${r.resource_id}` })));
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

const num = (key, label, width = 100) => ({ key, label, width, align: 'right' });
const columns = [
  { key: 'kind_label', label: 'Loại', width: 100 },
  { key: 'name', label: 'Tài nguyên', minWidth: 180 },
  num('count', 'Số lượt', 90),
  num('completed', 'Hoàn thành'),
  num('hours', 'Số giờ', 90),
  num('km', 'Km', 90),
  num('fuel_liters', 'Nhiên liệu (lít)', 120),
  num('fuel_cost', 'Chi phí (đồng)', 120),
  num('users', 'Người dùng'),
  num('not_returned', 'Chưa trả', 90),
  num('meetings', 'Cuộc họp', 90),
  num('meeting_hours', 'Giờ họp', 90)
];

let seq = 0;
async function load() {
  const my = ++seq;
  loading.value = true;
  errorMsg.value = '';
  try {
    const r = await bookingApi.report({ month: month.value, kind: kind.value });
    if (my === seq) data.value = r;
  } catch (e) {
    if (my === seq) { errorMsg.value = e.message; data.value = null; }
  } finally {
    if (my === seq) loading.value = false;
  }
}

async function exportFile(detail) {
  exporting.value = detail ? 'detail' : 'sum';
  try {
    await bookingApi.exportReport({ month: month.value, kind: kind.value, format: 'xlsx', detail: detail ? '1' : '' });
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    exporting.value = '';
  }
}

watch([month, kind], load);
onMounted(load);
</script>

<style scoped>
.rp-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
.rp-fuel { font-size: 13px; margin-bottom: 12px; }
.rp-note { font-size: 12.5px; margin-top: 8px; }
.rp-danger { color: var(--danger); font-weight: 700; }
@media (max-width: 820px) { .rp-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
