<template>
  <div>
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <BaseButton variant="primary" size="sm" @click="load">Xem thống kê</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="printPage"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
    </div>
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="stats" class="dst-tiles">
        <StatTile label="VB đến trong kỳ" :value="stats.incoming?.total ?? 0" />
        <StatTile label="VB đi đã phát hành" :value="stats.outgoing?.total ?? 0" tone="done" />
        <StatTile label="VB đến hoàn thành" :value="stats.incoming?.done ?? 0" tone="info" />
        <StatTile label="VB đến quá hạn" :value="stats.incoming?.overdue ?? 0" tone="danger" />
      </div>
      <section v-if="(stats?.overdue_list || []).length" class="dst-card">
        <h3>Văn bản đến quá hạn xử lý</h3>
        <DataTable :columns="cols" :rows="stats.overdue_list" @row-click="(r) => router.push(`/docs/incoming/${r.id}`)">
          <template #cell-number="{ row }">{{ row.number }}/{{ row.year }}</template>
          <template #cell-due_date="{ row }">{{ fmtDate(row.due_date) }}</template>
        </DataTable>
      </section>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NDatePicker } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { fmtDate, todayIso, yearStartIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';

const router = useRouter();
const from = ref(yearStartIso());
const to = ref(todayIso());
const stats = ref(null);
const loading = ref(true);
const errorMsg = ref('');
const cols = [
  { key: 'number', label: 'Số đến', width: 90 },
  { key: 'issuer', label: 'Cơ quan gửi', width: 180 },
  { key: 'summary', label: 'Trích yếu', minWidth: 240 },
  { key: 'due_date', label: 'Hạn', width: 110 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { stats.value = await docsApi.stats({ from: from.value, to: to.value }); }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
function printPage() { window.print(); }
onMounted(load);
</script>

<style scoped>
.dst-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.dst-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.dst-card h3 { margin: 0 0 10px; font-size: 14.5px; }
@media (max-width: 820px) { .dst-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
