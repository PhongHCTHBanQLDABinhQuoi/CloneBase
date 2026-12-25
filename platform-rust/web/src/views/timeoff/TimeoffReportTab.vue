<template>
  <div class="trp-card">
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <NSelect v-model:value="year" :options="yearOpts" style="width: 110px" @update:value="load" />
      <DeptSelect v-model="deptId" placeholder="Tất cả phòng" style="width: 210px" @update:model-value="load" />
      <BaseButton variant="secondary" size="sm" @click="exportExcel">Xuất Excel</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="printPage">In</BaseButton>
    </div>
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" :clickable="false" />
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const toast = useToastStore();
const cy = new Date().getFullYear();
const year = ref(cy);
const yearOpts = [cy - 1, cy, cy + 1].map((y) => ({ value: y, label: `Năm ${y}` }));
const deptId = ref(null);
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const cols = [
  { key: 'full_name', label: 'Họ tên', minWidth: 180 },
  { key: 'department_name', label: 'Phòng', width: 150 },
  { key: 'nonWorking', label: 'Nghỉ', align: 'right', width: 85 },
  { key: 'business', label: 'Công tác', align: 'right', width: 95 },
  { key: 'total', label: 'Tổng', align: 'right', width: 85 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { const r = await timeoffApi.report({ year: year.value, department_id: deptId.value || undefined }); rows.value = r?.rows || []; }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function exportExcel() { try { await timeoffApi.exportReport({ year: year.value, department_id: deptId.value || undefined }); } catch (e) { toast.push(e.message, 'error'); } }
function printPage() { window.print(); }
onMounted(load);
</script>

<style scoped>
.trp-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
</style>
