<template>
  <div class="trp-card">
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <NSelect v-model:value="year" :options="yearOpts" style="width: 110px" @update:value="load" />
      <NSelect v-model:value="month" :options="monthOpts" clearable placeholder="Cả năm" style="width: 130px" @update:value="load" />
      <DeptSelect v-model="deptId" placeholder="Tất cả phòng" style="width: 210px" @update:model-value="load" />
      <NSelect v-model:value="mode" :options="[{ value: 'type', label: 'Xem theo loại' }, { value: 'month', label: 'Xem theo 12 tháng' }]" style="width: 180px" />
      <BaseButton variant="secondary" size="sm" @click="exportExcel">Xuất Excel</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="printPage">In</BaseButton>
    </div>
    <div class="trp-tiles">
      <StatTile label="Số người có nghỉ / công tác" :value="rows.filter((r) => r.total).length" />
      <StatTile label="Ngày nghỉ" :value="sum('nonWorking')" tone="info" />
      <StatTile label="Ngày công tác" :value="sum('business')" tone="ok" />
      <StatTile label="Tổng ngày" :value="sum('total')" tone="warn" />
    </div>
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div class="scroll">
        <table class="tbl tabular">
          <thead>
            <tr>
              <th>Họ tên</th><th>Phòng</th>
              <th v-for="c in dynCols" :key="c.key">{{ c.label }}</th>
              <th>Nghỉ</th><th>Công tác</th><th>Tổng</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id">
              <td>{{ r.full_name }}</td><td>{{ r.department_name }}</td>
              <td v-for="c in dynCols" :key="c.key">{{ (mode === 'type' ? r.byType : r.byMonth)?.[c.key] || '' }}</td>
              <td>{{ r.nonWorking }}</td><td>{{ r.business }}</td><td><b>{{ r.total }}</b></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="mode === 'type'" class="faint"><span v-for="c in dynCols" :key="c.key" style="margin-right: 14px"><b>{{ c.label }}</b>: {{ c.name }}</span></p>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const toast = useToastStore();
const cy = new Date().getFullYear();
const year = ref(cy);
const yearOpts = [cy - 1, cy, cy + 1].map((y) => ({ value: y, label: `Năm ${y}` }));
const month = ref(null);
const monthOpts = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `Tháng ${i + 1}` }));
const mode = ref('type');
const deptId = ref(null);
const rows = ref([]);
const types = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));
const dynCols = computed(() => {
  if (mode.value === 'month') {
    const list = month.value ? [month.value] : Array.from({ length: 12 }, (_, i) => i + 1);
    // Máy chủ trả khóa tháng dạng "MM".
    return list.map((m) => ({ key: String(m).padStart(2, '0'), label: `T${m}`, name: '' }));
  }
  const used = new Set(rows.value.flatMap((r) => Object.keys(r.byType || {})));
  return types.value.filter((t) => used.has(t.code)).map((t) => ({ key: t.code, label: t.code, name: t.name }));
});
const sum = (k) => Math.round(rows.value.reduce((n, r) => n + (Number(r[k]) || 0), 0) * 100) / 100;
const params = () => ({ year: year.value, month: month.value || undefined, department_id: deptId.value || undefined });

async function load() {
  loading.value = true; errorMsg.value = '';
  try { const r = await timeoffApi.report(params()); rows.value = r?.rows || []; types.value = r?.types || []; }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function exportExcel() { try { await timeoffApi.exportReport(params()); } catch (e) { toast.push(e.message, 'error'); } }
function printPage() { window.print(); }
onMounted(load);
</script>

<style scoped>
.trp-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.trp-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 14px; }
.scroll { overflow: auto; }
.tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.tbl th, .tbl td { padding: 5px 8px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
</style>
