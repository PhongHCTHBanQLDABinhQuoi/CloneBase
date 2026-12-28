<template>
  <div>
    <div class="dar-views" role="tablist" aria-label="Kho lưu trữ">
      <button v-for="v in VIEWS" :key="v.key" type="button" role="tab" :aria-selected="view === v.key" :class="['dar-view', { active: view === v.key }]" @click="setView(v.key)">{{ v.label }}</button>
    </div>
    <DocLoansPanel v-if="view === 'loans'" />
    <template v-else>
    <div class="dar-layout">
      <nav class="dar-tree" aria-label="Lọc theo nhóm hồ sơ">
        <button type="button" :class="{ active: isPick({}) }" @click="choose({})">Tất cả</button>
        <button type="button" :class="{ active: isPick({ mine: '1' }) }" @click="choose({ mine: '1' })">Hồ sơ tôi lập</button>
        <template v-for="y in tree.years" :key="y.year">
          <h5>Năm {{ y.year }}</h5>
          <button type="button" :class="{ active: isPick({ year: y.year }) }" @click="choose({ year: y.year })"><span>Cả năm</span><span class="faint">{{ y.total }}</span></button>
          <button v-for="s in STATES" :key="s.key" type="button" :class="{ active: isPick({ year: y.year, status: s.key }) }" @click="choose({ year: y.year, status: s.key })"><span>{{ s.label }}</span><span class="faint">{{ y[s.key] }}</span></button>
        </template>
        <h5>Mượn – trả</h5>
        <button type="button" :class="{ active: isPick({ loan: 'borrowed' }) }" @click="choose({ loan: 'borrowed' })"><span>Đang cho mượn</span><span class="faint">{{ tree.loans || 0 }}</span></button>
        <button type="button" :class="{ active: isPick({ loan: 'overdue' }) }" @click="choose({ loan: 'overdue' })"><span>Quá hạn trả</span><span class="faint">{{ tree.overdue || 0 }}</span></button>
      </nav>
      <div style="min-width: 0">
        <FilterBar v-model="q" placeholder="Tìm mã, tiêu đề hồ sơ..." @update:model-value="load">
          <NSelect v-model:value="filters.year" :options="tree.years.map((y) => ({ value: y.year, label: String(y.year) }))" clearable placeholder="Năm" style="width: 105px" @update:value="load" />
          <NSelect v-model:value="filters.status" :options="STATES.map((s) => ({ value: s.key, label: s.label }))" clearable placeholder="Trạng thái" style="width: 140px" @update:value="load" />
          <DeptSelect v-model="filters.dept_id" placeholder="Đơn vị lập" style="width: 170px" @update:model-value="load" />
          <NCheckbox :checked="filters.mine === '1'" @update:checked="(v) => { filters.mine = v ? '1' : ''; load(); }">Của tôi</NCheckbox>
          <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Xuất danh mục</span></BaseButton>
          <BaseButton variant="primary" size="sm" @click="openCreate"><AppIcon name="plus" :size="14" /><span>Lập hồ sơ mới</span></BaseButton>
        </FilterBar>
        <StateView :state="viewState" icon="folder" title="Chưa có hồ sơ lưu trữ nào" :message="errorMsg" @retry="load">
          <DataTable :columns="cols" :rows="rows" @row-click="(r) => router.push(`/docs/archive/${r.id}`)">
            <template #cell-owner="{ row }"><div>{{ row.dept_name || '—' }}<div class="faint">{{ row.owner_name }}</div></div></template>
            <template #cell-retention_text="{ row }">{{ row.retention_text || '—' }}</template>
            <template #cell-place="{ row }">{{ [row.storage, row.shelf, row.box].filter(Boolean).join(' · ') || '—' }}</template>
            <template #cell-status="{ row }">
              <StatusChip :tone="statusMeta(ARCHIVE_STATUS, row.status).tone">{{ statusMeta(ARCHIVE_STATUS, row.status).label }}</StatusChip>
              <StatusChip v-if="row.loan" :tone="row.loan.overdue ? 'danger' : 'review'">{{ row.loan.overdue ? 'Quá hạn trả' : 'Đang cho mượn' }}</StatusChip>
            </template>
          </DataTable>
        </StateView>
      </div>
    </div>
    <BaseModal :open="createOpen" title="Lập hồ sơ lưu trữ" width="720px" @close="createOpen = false">
      <ArchiveForm v-if="createOpen" :form="form" :meta="meta" :manage="!!tree.can_manage" />
      <template #footer><BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!form.title.trim()" @click="save">Tạo hồ sơ</BaseButton></template>
    </BaseModal>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NCheckbox, NSelect } from 'naive-ui';
import ArchiveForm from './ArchiveForm.vue';
import { archiveBody, emptyArchive } from './archiveForm';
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
const form = reactive(emptyArchive());
const meta = ref(null);
const tree = ref({ years: [], loans: 0, overdue: 0, can_manage: false });
const STATES = [{ key: 'open', label: 'Đang lập' }, { key: 'closed', label: 'Đã đóng' }, { key: 'submitted', label: 'Đã nộp lưu' }];
const filters = reactive({ year: null, status: null, dept_id: null, mine: '', loan: '' });
const isPick = (p) => ['year', 'status', 'mine', 'loan'].every((k) => (filters[k] || '') === (p[k] || ''));
function choose(p) {
  Object.assign(filters, { year: null, status: null, mine: '', loan: '' }, p);
  load();
}
const query = () => ({ q: q.value.trim(), year: filters.year || '', status: filters.status || '', dept_id: filters.dept_id || '', mine: filters.mine, loan: filters.loan });
function openCreate() {
  Object.assign(form, emptyArchive());
  createOpen.value = true;
}
const cols = [
  { key: 'code', label: 'Mã hồ sơ', width: 120 },
  { key: 'title', label: 'Tiêu đề', minWidth: 240 },
  { key: 'year', label: 'Năm', width: 75, align: 'center' },
  { key: 'owner', label: 'Đơn vị – người lập', width: 170 },
  { key: 'retention_text', label: 'Bảo quản', width: 100 },
  { key: 'item_count', label: 'Số VB', width: 75, align: 'right' },
  { key: 'place', label: 'Vị trí lưu', width: 140 },
  { key: 'status', label: 'Trạng thái', width: 150 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [r, t] = await Promise.all([docsApi.arcList(query()), docsApi.arcTree().catch(() => null)]);
    rows.value = Array.isArray(r) ? r : (r?.items || []);
    if (t) tree.value = t;
  }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function save() {
  try { const r = await docsApi.arcCreate(archiveBody(form)); createOpen.value = false; if (r?.id) router.push(`/docs/archive/${r.id}`); else load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function exportCsv() { try { await docsApi.arcExport(query()); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(async () => {
  load();
  meta.value = await docsApi.meta().catch(() => null);
});
</script>

<style scoped>
.dar-layout { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 14px; align-items: start; }
.dar-tree { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.dar-tree h5 { margin: 8px 0 2px; font-size: 11.5px; text-transform: uppercase; color: var(--ink-faint); }
.dar-tree button { display: flex; justify-content: space-between; gap: 8px; text-align: left; padding: 5px 9px; border: 0; border-radius: var(--r-sm); background: transparent; color: var(--ink); cursor: pointer; }
.dar-tree button.active { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
@media (max-width: 800px) { .dar-layout { grid-template-columns: 1fr; } .dar-tree { max-height: 180px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--r-sm); padding: 6px; } }
.dar-views { display: flex; gap: 6px; margin-bottom: 12px; }
.dar-view { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dar-view.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
</style>
