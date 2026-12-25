<template>
  <div>
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <BaseButton variant="primary" size="sm" @click="load">Xem thống kê</BaseButton>
      <BaseButton v-for="p in QUICK" :key="p.key" variant="ghost" size="sm" @click="quick(p.key)">{{ p.label }}</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="printPage"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
    </div>
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="stats" class="dst-tiles">
        <StatTile label="VB đến trong kỳ" :value="stats.incoming?.total ?? 0" />
        <StatTile label="VB đi đã phát hành" :value="stats.outgoing?.total ?? 0" tone="done" />
        <StatTile label="VB đến hoàn thành" :value="stats.incoming?.done ?? 0" tone="info" />
        <StatTile label="VB đến quá hạn" :value="stats.incoming?.overdue ?? 0" tone="danger" />
      </div>
      <div v-if="stats" class="dst-charts">
        <section v-for="c in charts" :key="c.title" class="dst-card">
          <h3>{{ c.title }}</h3>
          <p v-if="!c.rows.length" class="faint">Không có dữ liệu trong kỳ.</p>
          <ul v-else class="dst-bars">
            <li v-for="r in c.rows" :key="r.label"><span class="dst-name">{{ r.label }}</span><span class="dst-track" aria-hidden="true"><span :style="{ width: `${(r.count / c.rows[0].count) * 100}%` }" /></span><b class="tabular">{{ r.count }}</b></li>
          </ul>
        </section>
      </div>
      <section v-if="(stats?.overdue_list || []).length" class="dst-card">
        <h3>Văn bản đến quá hạn xử lý</h3>
        <DataTable :columns="cols" :rows="stats.overdue_list" @row-click="(r) => router.push(`/docs/incoming/${r.id}`)">
          <template #cell-number="{ row }">{{ row.number }}/{{ row.year }}</template>
          <template #cell-due_date="{ row }">{{ fmtDate(row.due_date) }}</template>
          <template #cell-main="{ row }">{{ row.main_dept_name || row.main_user_name || '—' }}</template>
          <template #cell-days="{ row }"><b class="dst-late">{{ row.days }} ngày</b></template>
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
  { key: 'main', label: 'Chủ trì', width: 160 },
  { key: 'due_date', label: 'Hạn', width: 110 },
  { key: 'days', label: 'Quá hạn', width: 100, align: 'right' }
];
const QUICK = [{ key: 'month', label: 'Tháng này' }, { key: 'quarter', label: 'Quý này' }, { key: 'year', label: 'Năm nay' }];
function quick(k) {
  const today = todayIso();
  const month = Number(today.slice(5, 7));
  const start = k === 'month' ? month : k === 'quarter' ? Math.floor((month - 1) / 3) * 3 + 1 : 1;
  from.value = `${today.slice(0, 4)}-${String(start).padStart(2, '0')}-01`;
  to.value = today;
  load();
}
const charts = computed(() => {
  const i = stats.value?.incoming || {};
  const o = stats.value?.outgoing || {};
  return [
    { title: 'Văn bản đến theo loại', rows: i.by_type || [] },
    { title: 'Văn bản đi theo loại', rows: o.by_type || [] },
    { title: 'Văn bản đến theo phòng chủ trì', rows: i.by_dept || [] },
    { title: 'Văn bản đi theo phòng soạn', rows: o.by_dept || [] },
    { title: 'Văn bản đến theo trạng thái', rows: i.by_status || [] },
    { title: 'Cơ quan gửi nhiều nhất', rows: i.by_issuer || [] }
  ];
});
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
.dst-charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.dst-bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; }
.dst-bars li { display: grid; grid-template-columns: minmax(0, 40%) minmax(0, 1fr) 34px; gap: 8px; align-items: center; }
.dst-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dst-track { height: 9px; background: var(--surface-2); border-radius: var(--r-pill); overflow: hidden; }
.dst-track span { display: block; height: 100%; background: var(--accent); }
.dst-late { color: var(--danger); }
@media (max-width: 820px) { .dst-charts { grid-template-columns: minmax(0, 1fr); } }
.dst-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.dst-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.dst-card h3 { margin: 0 0 10px; font-size: 14.5px; }
@media (max-width: 820px) { .dst-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
