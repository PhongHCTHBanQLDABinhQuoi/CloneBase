<template>
  <div>
    <div class="dar-views" role="tablist" aria-label="Kho lưu trữ">
      <button v-for="v in VIEWS" :key="v.key" type="button" role="tab" :aria-selected="view === v.key" :class="['dar-view', { active: view === v.key }]" @click="setView(v.key)">{{ v.label }}</button>
    </div>
    <DocLoansPanel v-if="view === 'loans'" />
    <template v-else>
    <div style="display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px">
      <FilterBar v-model="q" placeholder="Tìm mã, tiêu đề hồ sơ..." style="flex: 1; margin-bottom: 0" @update:model-value="load">
        <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
      </FilterBar>
      <BaseButton variant="primary" size="sm" @click="createOpen = true"><AppIcon name="plus" :size="14" /><span>Lập hồ sơ mới</span></BaseButton>
    </div>
    <StateView :state="viewState" icon="folder" title="Chưa có hồ sơ lưu trữ nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => router.push(`/docs/archive/${r.id}`)">
        <template #cell-status="{ row }"><StatusChip :tone="statusMeta(ARCHIVE_STATUS, row.status).tone">{{ statusMeta(ARCHIVE_STATUS, row.status).label }}</StatusChip></template>
      </DataTable>
    </StateView>
    <BaseModal :open="createOpen" title="Lập hồ sơ lưu trữ" width="480px" @close="createOpen = false">
      <div class="field-group"><label>Tiêu đề hồ sơ *</label><NInput v-model:value="form.title" /></div>
      <div class="field-row">
        <div class="field-group"><label>Mã hồ sơ (trống = tự cấp)</label><NInput v-model:value="form.code" /></div>
        <div class="field-group"><label>Năm</label><NInputNumber v-model:value="form.year" :min="2000" :max="2100" style="width: 100%" /></div>
      </div>
      <div class="field-group"><label>Đơn vị lập</label><DeptSelect v-model="form.dept_id" /></div>
      <template #footer><BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton><BaseButton variant="primary" @click="save">Tạo hồ sơ</BaseButton></template>
    </BaseModal>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NInput, NInputNumber } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { ARCHIVE_STATUS, statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { useUrlQuery } from '@/composables/useUrlQuery';
import DocLoansPanel from './DocLoansPanel.vue';

const router = useRouter();
const { getParam, setQuery } = useUrlQuery();
const VIEWS = [{ key: 'files', label: 'Hồ sơ' }, { key: 'loans', label: 'Phiếu mượn' }];
const view = ref(getParam('view') === 'loans' ? 'loans' : 'files');
function setView(v) {
  view.value = v;
  setQuery({ view: v === 'files' ? '' : v });
}
const toast = useToastStore();
const q = ref('');
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const createOpen = ref(false);
const form = reactive({ title: '', code: '', year: new Date().getFullYear(), dept_id: null, retention_permanent: true });
const cols = [
  { key: 'code', label: 'Mã hồ sơ', width: 120 },
  { key: 'title', label: 'Tiêu đề', minWidth: 240 },
  { key: 'year', label: 'Năm', width: 75, align: 'center' },
  { key: 'dept_name', label: 'Đơn vị lập', width: 160 },
  { key: 'item_count', label: 'Số VB', width: 75, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 125 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { const r = await docsApi.arcList({ q: q.value.trim() }); rows.value = Array.isArray(r) ? r : (r?.items || []); }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function save() {
  try { const r = await docsApi.arcCreate({ ...form }); createOpen.value = false; if (r?.id) router.push(`/docs/archive/${r.id}`); else load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function exportCsv() { try { await docsApi.arcExport({ q: q.value.trim() }); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>

<style scoped>
.dar-views { display: flex; gap: 6px; margin-bottom: 12px; }
.dar-view { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dar-view.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
</style>
