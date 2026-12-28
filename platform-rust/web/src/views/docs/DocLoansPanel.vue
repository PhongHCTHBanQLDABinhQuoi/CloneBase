<template>
  <div>
    <div class="dlp-chips" role="tablist" aria-label="Nhóm phiếu mượn">
      <button v-for="g in groups" :key="g.key" type="button" role="tab" :aria-selected="group === g.key" :class="['dlp-chip', { active: group === g.key }]" @click="group = g.key; load()">{{ g.label }}</button>
    </div>
    <StateView :state="viewState" icon="folder" title="Không có phiếu mượn nào" :message="error" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => router.push(`/docs/archive/${r.file_id}`)">
        <template #cell-code="{ row }"><span class="mono">{{ row.code }}</span></template>
        <template #cell-borrowed_at="{ row }">{{ fmtDate(row.borrowed_at) }}</template>
        <template #cell-due_date="{ row }"><span :class="{ 'dlp-late': row.overdue }">{{ fmtDate(row.due_date) }}</span></template>
        <template #cell-status="{ row }">
          <StatusChip :tone="row.overdue ? 'danger' : row.status === 'returned' ? 'done' : 'review'">{{ row.overdue ? 'Quá hạn' : row.status === 'returned' ? 'Đã trả' : 'Đang mượn' }}</StatusChip>
        </template>
      </DataTable>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { docsApi } from '@/api/docs';
import { fmtDate } from '@/utils/format';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';

const router = useRouter();
const manage = ref(false);
const group = ref('mine');
const rows = ref([]);
const loading = ref(true);
const error = ref('');
const groups = computed(() => [
  ...(manage.value ? [{ key: 'borrowed', label: 'Đang mượn' }, { key: 'overdue', label: 'Quá hạn' }, { key: 'returned', label: 'Đã trả' }] : []),
  { key: 'mine', label: 'Tôi mượn' }
]);
const cols = [
  { key: 'code', label: 'Mã hồ sơ', width: 115 },
  { key: 'title', label: 'Tiêu đề', minWidth: 200 },
  { key: 'borrower_name', label: 'Người mượn', width: 160 },
  { key: 'borrowed_at', label: 'Ngày mượn', width: 110 },
  { key: 'due_date', label: 'Hạn trả', width: 105 },
  { key: 'status', label: 'Tình trạng', width: 115 }
];
const viewState = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; error.value = '';
  try {
    const query = group.value === 'mine' ? { mine: '1', status: 'all' } : { status: group.value };
    const r = await docsApi.arcLoans(query);
    rows.value = Array.isArray(r) ? r : [];
  } catch (e) { error.value = e.message; }
  finally { loading.value = false; }
}
onMounted(async () => {
  try { manage.value = !!(await docsApi.arcTree())?.can_manage; } catch { manage.value = false; }
  if (manage.value) group.value = 'borrowed';
  load();
});
</script>

<style scoped>
.dlp-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.dlp-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dlp-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.dlp-late { color: var(--danger); font-weight: 600; }
</style>
