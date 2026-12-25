<template>
  <div class="tl-card">
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <NSelect v-model:value="year" :options="yearOpts" style="width: 110px" @update:value="load" />
      <BaseButton variant="secondary" size="sm" @click="exportExcel">Xuất Excel sổ biến động</BaseButton>
    </div>
    <StateView :state="viewState" icon="history" title="Chưa có biến động phép nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" :clickable="false">
        <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
      </DataTable>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';

const toast = useToastStore();
const cy = new Date().getFullYear();
const year = ref(cy);
const yearOpts = [cy - 1, cy, cy + 1].map((y) => ({ value: y, label: `Năm ${y}` }));
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const cols = [
  { key: 'created_at', label: 'Thời điểm', width: 150 },
  { key: 'fund_label', label: 'Quỹ', width: 120 },
  { key: 'kind_label', label: 'Loại biến động', width: 145 },
  { key: 'days', label: '± Ngày', width: 85, align: 'right' },
  { key: 'note', label: 'Nội dung', minWidth: 200 },
  { key: 'actor_name', label: 'Người thực hiện', width: 140 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { const r = await timeoffApi.ledger({ year: year.value }); rows.value = r?.rows || []; }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function exportExcel() { try { await timeoffApi.exportLedgerReport({ year: year.value }); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>

<style scoped>
.tl-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
</style>
