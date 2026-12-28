<template>
  <div>
    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <button v-for="s in scopes" :key="s.key" type="button" :class="['dt-chip', { active: scope === s.key }]" @click="scope = s.key; load()">{{ s.label }}</button>
      <span style="margin-left: auto; display: inline-flex; gap: 8px; flex-wrap: wrap">
        <BaseButton v-if="meta?.perms?.intIssue" variant="secondary" size="sm" @click="booksOpen = true"><AppIcon name="settings" :size="14" /><span>Sổ văn bản</span></BaseButton>
        <BaseButton variant="primary" size="sm" @click="openCreate()"><AppIcon name="plus" :size="14" /><span>Soạn VB nội bộ</span></BaseButton>
      </span>
    </div>
    <div class="dit-layout">
      <nav class="dit-tree" aria-label="Lọc theo sổ, loại, năm">
        <button type="button" :class="{ active: !pick.key }" @click="choose('', null)">Tất cả</button>
        <template v-for="g in tree" :key="g.title">
          <h5>{{ g.title }}</h5>
          <button v-for="n in g.items" :key="n.id" type="button" :class="{ active: pick.key === g.key && pick.id === n.id }" :aria-pressed="pick.key === g.key && pick.id === n.id" @click="choose(g.key, n.id)">
            <span>{{ n.label }}</span><span class="tabular faint">{{ n.count }}</span>
          </button>
        </template>
      </nav>
      <div style="min-width: 0">
        <FilterBar v-model="q" placeholder="Tìm số ký hiệu, trích yếu..." @update:model-value="load">
          <NSelect v-model:value="status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 170px" @update:value="load" />
          <DeptSelect v-model="dept" placeholder="Đơn vị soạn" style="width: 170px" @update:model-value="load" />
          <ColumnPicker :all="allCols" :selected="selected" @toggle="toggle" />
          <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
        </FilterBar>
        <DocAdvancedSearch kind="internal" :meta="meta" :value="adv" @apply="load" />
        <StateView :state="viewState" icon="file" title="Chưa có văn bản nội bộ nào" :message="errorMsg" @retry="load">
          <DataTable :columns="columns" :rows="tableRows" @row-click="(r) => router.push(`/docs/internal/${r.id}`)">
            <template #cell-symbol="{ row }"><span class="mono">{{ row.symbol || 'Chưa cấp số' }}</span></template>
            <template #cell-issued_date="{ row }">{{ row.issued_date ? fmtDate(row.issued_date) : '—' }}</template>
            <template #cell-book_name="{ row }"><div>{{ row.book_name }}<div class="faint">{{ row.type_name }}</div></div></template>
            <template #cell-summary="{ row }">
              <div>
                <component :is="row.my_pending ? 'b' : 'span'">{{ row.summary }}</component>
                <span class="dit-chips">
                  <StatusChip v-if="row.my_pending" tone="danger">{{ row.require_confirm ? 'Chưa xác nhận' : 'Chưa đọc' }}</StatusChip>
                  <StatusChip v-if="row.urgency && row.urgency !== 'normal'" tone="review">{{ meta?.urgency?.[row.urgency] || row.urgency }}</StatusChip>
                  <StatusChip v-for="t in row.tags || []" :key="t" tone="info">{{ t }}</StatusChip>
                </span>
              </div>
            </template>
            <template #cell-read="{ row }">
              <span v-if="!row.rec_total">—</span>
              <div v-else><span class="tabular">{{ row.rec_read }}/{{ row.rec_total }}</span><progress class="dit-bar" :value="row.rec_read" :max="row.rec_total || 1" :aria-label="`Đã đọc ${row.rec_read} trên ${row.rec_total}`" /></div>
            </template>
            <template #cell-signer_name="{ row }">{{ row.signer_name || '—' }}</template>
            <template #cell-drafter_name="{ row }">{{ row.drafter_name || '—' }}</template>
            <template #cell-effective_date="{ row }">{{ row.effective_date ? fmtDate(row.effective_date) : '—' }}</template>
            <template #cell-status="{ row }"><StatusChip :tone="statusMeta(INT_STATUS, row.status).tone">{{ statusMeta(INT_STATUS, row.status).label }}</StatusChip></template>
          </DataTable>
        </StateView>
      </div>
    </div>

    <BaseModal :open="createOpen" title="Soạn văn bản nội bộ" width="760px" @close="createOpen = false">
      <p v-if="reservation" class="dt-reserved" role="note">Soạn từ số đã giữ <b class="mono">{{ reservation.symbol }}</b> — sổ, loại và đơn vị soạn theo số đã cấp.</p>
      <div v-if="!reservation && usable.length" class="field-group">
        <label>Dùng số đã giữ</label>
        <NSelect :value="null" :options="usable.map((r) => ({ value: r.id, label: `${r.symbol} — ${r.summary || r.type_code}` }))" placeholder="Chọn số đã được duyệt giữ (không bắt buộc)" @update:value="useReservation" />
      </div>
      <InternalForm v-if="createOpen" :form="form" :meta="meta" :books="books" :locked="!!reservation" show-preview />
      <CustomFieldInputs v-model="form.custom" :fields="fieldsFor(meta, 'internal', form.type_code)" />
      <div v-if="meta?.tags?.length" class="field-group"><label>Nhãn</label><NSelect v-model:value="form.tag_ids" multiple filterable :options="tagOptions(meta)" /></div>
      <div class="field-group"><label>Tệp đính kèm</label><input type="file" multiple aria-label="Tệp đính kèm" @change="onPickFiles" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton variant="secondary" @click="save({})">Lưu dự thảo</BaseButton>
        <BaseButton v-if="meta?.perms?.intIssue" variant="secondary" @click="save({ issue: true })">Cấp số &amp; ban hành ngay</BaseButton>
        <BaseButton variant="primary" @click="save({ submit: true })">Lưu &amp; trình</BaseButton>
      </template>
    </BaseModal>
    <DocBooksModal v-if="booksOpen" :meta="meta" @close="booksOpen = false" @changed="load" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { api } from '@/api/client';
import { fmtDate, todayIso } from '@/utils/format';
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
import InternalForm from './InternalForm.vue';
import ColumnPicker from './ColumnPicker.vue';
import DocAdvancedSearch from './DocAdvancedSearch.vue';
import { useDocColumns } from './useDocColumns';
import { useUrlQuery } from '@/composables/useUrlQuery';
import DocBooksModal from './DocBooksModal.vue';
import CustomFieldInputs from './CustomFieldInputs.vue';
import { advQuery, fieldsFor, tagOptions } from './docsFields';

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
const booksOpen = ref(false);
const reservation = ref(null);
const { getParam, setQuery } = useUrlQuery();
const emptyForm = () => ({ book_id: null, type_code: 'TB', dept_id: null, summary: '', content: '', signer_id: null, urgency: 'normal', read_deadline: null, effective_date: null, expiry_date: null, recipient_dept_ids: [], recipient_user_ids: [], require_confirm: false, note: '', file_ids: [], custom: {}, tag_ids: [] });
const form = reactive(emptyForm());
const scopes = computed(() => {
  const s = [{ key: 'received', label: 'Gửi đến tôi' }, { key: 'unread', label: 'Chưa đọc' }, { key: 'mine', label: 'Tôi soạn' }];
  if (props.meta?.perms?.intIssue) s.push({ key: 'issue', label: 'Chờ ban hành' });
  s.push({ key: 'all', label: 'Tất cả' });
  return s;
});
const BASE_COLS = [
  { key: 'symbol', label: 'Số ký hiệu', width: 135 },
  { key: 'issued_date', label: 'Ngày ban hành', width: 115 },
  { key: 'book_name', label: 'Sổ – loại', width: 150 },
  { key: 'summary', label: 'Trích yếu', minWidth: 230 },
  { key: 'dept_name', label: 'Đơn vị soạn', width: 150 },
  { key: 'read', label: 'Đã đọc', width: 90, align: 'center' },
  { key: 'status', label: 'Trạng thái', width: 190 }
];
const allCols = computed(() => [
  ...BASE_COLS,
  { key: 'signer_name', label: 'Người ký', width: 140, optional: true },
  { key: 'drafter_name', label: 'Người soạn', width: 140, optional: true },
  { key: 'effective_date', label: 'Ngày hiệu lực', width: 120, optional: true },
  ...(props.meta?.customFields?.internal || []).map((x) => ({ key: `cf_${x.code}`, label: x.label, width: 150, optional: true }))
]);
const { columns, selected, toggle } = useDocColumns('internal', allCols);
const tableRows = computed(() => rows.value.map((r) => {
  const out = { ...r };
  for (const [k, v] of Object.entries(r.custom || {})) out[`cf_${k}`] = v;
  return out;
}));

const status = ref(null);
const dept = ref(null);
const adv = reactive({});
const counts = ref({ books: {}, types: {}, years: {} });
const pick = reactive({ key: '', id: null });
const usable = ref([]);
const statusOpts = [{ value: 'open', label: 'Chưa ban hành' }, ...Object.entries(DOC_INT_STATUS).map(([value, m]) => ({ value, label: m.label }))];
const tree = computed(() => {
  const c = counts.value;
  const typeName = (code) => (props.meta?.types || []).find((t) => t.code === code)?.name || code;
  return [
    { key: 'book_id', title: 'Theo sổ', items: books.value.map((b) => ({ id: b.id, label: b.name, count: c.books?.[b.id] || 0 })) },
    { key: 'type_code', title: 'Theo loại', items: Object.entries(c.types || {}).map(([id, count]) => ({ id, label: typeName(id), count })) },
    { key: 'year', title: 'Theo năm', items: Object.entries(c.years || {}).sort((a, b) => b[0] - a[0]).map(([id, count]) => ({ id, label: `Năm ${id}`, count })) }
  ].filter((g) => g.items.length);
});
// Chọn một nhánh trên cây thì xem trong mọi văn bản được xem, không bó trong phạm vi đang chọn.
function choose(key, id) {
  Object.assign(pick, { key, id });
  scope.value = 'all';
  load();
}
const query = () => ({
  scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim(), status: status.value || '', dept_id: dept.value || '',
  ...(pick.key ? { [pick.key]: pick.id } : {}), ...advQuery(adv)
});
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [r, b, c] = await Promise.all([docsApi.intList(query()), docsApi.intBooks().catch(() => []), docsApi.intCounts().catch(() => null)]);
    if (c) counts.value = c;
    rows.value = Array.isArray(r) ? r : (r?.items || []);
    books.value = Array.isArray(b) ? b : [];
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function save(extra) {
  if (!form.book_id || !form.type_code || !form.dept_id || !form.summary.trim()) { toast.push('Cần chọn sổ, loại, đơn vị soạn và nhập trích yếu.', 'warning'); return; }
  if ((extra.submit || extra.issue) && !form.recipient_dept_ids.length && !form.recipient_user_ids.length) { toast.push('Chưa chọn nơi nhận nên chưa trình hoặc ban hành được.', 'warning'); return; }
  try {
    const r = await docsApi.intCreate({ ...form, ...extra, issued_date: extra.issue ? todayIso() : undefined, reservation_id: reservation.value?.id || null });
    createOpen.value = false;
    if (r?.error) toast.push(`Đã lưu dự thảo nhưng chưa thực hiện được: ${r.error}`, 'warning');
    if (r?.id) router.push(`/docs/internal/${r.id}`); else load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function onPickFiles(e) {
  if (!e.target.files?.length) return;
  try { form.file_ids = ((await api.upload(e.target.files)) || []).map((x) => x.id); } catch (err) { toast.push(err.message, 'error'); }
}
function useReservation(id) {
  const r = usable.value.find((x) => x.id === id);
  if (!r) return;
  reservation.value = r;
  Object.assign(form, { book_id: r.book_id, type_code: r.type_code, dept_id: r.dept_id, summary: r.summary === '(Văn bản mật)' ? '' : r.summary || form.summary });
}
async function exportCsv() { try { await docsApi.intExport(query()); } catch (e) { toast.push(e.message, 'error'); } }
function openCreate() {
  Object.assign(form, emptyForm());
  reservation.value = null;
  createOpen.value = true;
  docsApi.numList({}).then((l) => { usable.value = (Array.isArray(l) ? l : []).filter((x) => x.kind === 'internal' && x.can_use); }).catch(() => { usable.value = []; });
}
// Liên kết sâu ?new=1&reservation=<id> (nút "Tạo văn bản" ở Số đã giữ).
async function openFromQuery() {
  if (getParam('new') !== '1') return;
  const id = Number(getParam('reservation')) || null;
  setQuery({ new: '', reservation: '' });
  openCreate();
  if (!id) return;
  try {
    const list = await docsApi.numList({});
    const r = (Array.isArray(list) ? list : []).find((x) => x.id === id && x.kind === 'internal' && x.can_use);
    if (!r) { toast.push('Số đã giữ này không còn dùng được.', 'warning'); createOpen.value = false; return; }
    reservation.value = r;
    Object.assign(form, { book_id: r.book_id, type_code: r.type_code, dept_id: r.dept_id, summary: r.summary === '(Văn bản mật)' ? '' : r.summary || '' });
  } catch (e) { toast.push(e.message, 'error'); createOpen.value = false; }
}
onMounted(() => {
  load();
  openFromQuery();
});
</script>

<style scoped>
.dit-layout { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 14px; align-items: start; }
.dit-tree { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.dit-tree h5 { margin: 8px 0 2px; font-size: 11.5px; text-transform: uppercase; color: var(--ink-faint); }
.dit-tree button { display: flex; justify-content: space-between; gap: 8px; text-align: left; padding: 5px 9px; border: 0; border-radius: var(--r-sm); background: transparent; color: var(--ink); cursor: pointer; }
.dit-tree button.active { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.dit-chips { display: inline-flex; gap: 4px; flex-wrap: wrap; margin-left: 6px; }
.dit-bar { display: block; width: 100%; height: 5px; accent-color: var(--accent); }
@media (max-width: 800px) { .dit-layout { grid-template-columns: 1fr; } .dit-tree { max-height: 180px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--r-sm); padding: 6px; } }
.dt-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dt-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.dt-reserved { margin: 0 0 10px; padding: 8px 10px; border-radius: var(--r-sm); background: var(--accent-soft); font-size: 13px; }
</style>
