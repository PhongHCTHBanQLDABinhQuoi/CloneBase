<template>
  <div>
    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <button v-for="s in scopes" :key="s.key" type="button" :class="['dt-chip', { active: scope === s.key }]" @click="scope = s.key; load()">{{ s.label }}</button>
      <BaseButton variant="primary" size="sm" style="margin-left: auto" @click="createOpen = true"><AppIcon name="plus" :size="14" /><span>Soạn VB nội bộ</span></BaseButton>
    </div>
    <FilterBar v-model="q" placeholder="Tìm số ký hiệu, trích yếu..." @update:model-value="load">
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
    </FilterBar>
    <StateView :state="viewState" icon="file" title="Chưa có văn bản nội bộ nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => router.push(`/docs/internal/${r.id}`)">
        <template #cell-symbol="{ row }"><span class="mono">{{ row.symbol || 'Chưa cấp số' }}</span></template>
        <template #cell-read="{ row }">{{ row.rec_total == null ? '—' : `${row.rec_read}/${row.rec_total}` }}</template>
        <template #cell-status="{ row }"><StatusChip :tone="statusMeta(INT_STATUS, row.status).tone">{{ statusMeta(INT_STATUS, row.status).label }}</StatusChip></template>
      </DataTable>
    </StateView>

    <BaseModal :open="createOpen" title="Soạn văn bản nội bộ" width="600px" @close="createOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Sổ văn bản *</label><NSelect v-model:value="form.book_id" :options="books.map((b) => ({ value: b.id, label: b.name }))" /></div>
        <div class="field-group"><label>Đơn vị soạn *</label><DeptSelect v-model="form.dept_id" /></div>
      </div>
      <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="form.summary" /></div>
      <div class="field-group"><label>Nội dung</label><NInput v-model:value="form.content" type="textarea" :rows="3" /></div>
      <div class="field-group"><label>Phòng nhận</label><DeptSelect v-model="form.recipient_dept_ids" multiple /></div>
      <div class="field-group"><label>Cá nhân nhận</label><UserSelect v-model="form.recipient_user_ids" multiple /></div>
      <NCheckbox v-model:checked="form.require_confirm">Yêu cầu xác nhận đã đọc</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" @click="save">Lưu dự thảo</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { DOC_INT_STATUS, statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

// Máy chủ dùng mã 'pending' cho trạng thái chờ cấp số, ban hành.
const INT_STATUS = DOC_INT_STATUS;
const props = defineProps({ meta: { type: Object, default: null } });
const router = useRouter();
const toast = useToastStore();
const scope = ref('received');
const q = ref('');
const rows = ref([]);
const books = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const createOpen = ref(false);
const form = reactive({ book_id: null, type_code: 'TB', dept_id: null, summary: '', content: '', urgency: 'normal', recipient_dept_ids: [], recipient_user_ids: [], require_confirm: false });
const scopes = computed(() => {
  const s = [{ key: 'received', label: 'Gửi đến tôi' }, { key: 'unread', label: 'Chưa đọc' }, { key: 'mine', label: 'Tôi soạn' }];
  if (props.meta?.perms?.intIssue) s.push({ key: 'issue', label: 'Chờ ban hành' });
  s.push({ key: 'all', label: 'Tất cả' });
  return s;
});
const cols = [
  { key: 'symbol', label: 'Số ký hiệu', width: 135 },
  { key: 'book_name', label: 'Sổ', width: 140 },
  { key: 'summary', label: 'Trích yếu', minWidth: 230 },
  { key: 'dept_name', label: 'Đơn vị soạn', width: 150 },
  { key: 'read', label: 'Đã đọc', width: 90, align: 'center' },
  { key: 'status', label: 'Trạng thái', width: 145 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [r, b] = await Promise.all([docsApi.intList({ scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim() }), docsApi.intBooks().catch(() => [])]);
    rows.value = Array.isArray(r) ? r : (r?.items || []);
    books.value = Array.isArray(b) ? b : [];
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function save() {
  try { const r = await docsApi.intCreate({ ...form }); createOpen.value = false; if (r?.id) router.push(`/docs/internal/${r.id}`); else load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function exportCsv() { try { await docsApi.intExport({ scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim() }); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>

<style scoped>
.dt-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dt-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
</style>
