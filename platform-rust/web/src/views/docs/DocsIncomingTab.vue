<template>
  <div>
    <div class="dt-scopes">
      <button v-for="s in scopes" :key="s.key" type="button" :class="['dt-chip', { active: scope === s.key }]" @click="scope = s.key; load()">
        {{ s.label }} <span v-if="counts[s.key]" class="tabular">({{ counts[s.key] }})</span>
      </button>
      <BaseButton v-if="meta?.perms?.manage" variant="primary" size="sm" style="margin-left: auto" @click="createOpen = true">
        <AppIcon name="plus" :size="14" /><span>Vào sổ VB đến</span>
      </BaseButton>
    </div>

    <FilterBar v-model="q" placeholder="Tìm trích yếu, số ký hiệu, cơ quan, số đến..." @update:model-value="debouncedLoad">
      <NSelect v-model:value="filters.year" :options="yearOpts" clearable placeholder="Năm sổ" style="width: 115px" @update:value="load" />
      <NSelect v-model:value="filters.type_code" :options="typeOpts" clearable filterable placeholder="Loại văn bản" style="width: 160px" @update:value="load" />
      <NSelect v-model:value="filters.status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 155px" @update:value="load" />
      <NSelect v-model:value="filters.urgency" :options="urgencyOpts" clearable placeholder="Độ khẩn" style="width: 130px" @update:value="load" />
      <NCheckbox v-model:checked="filters.overdue" @update:checked="load">Quá hạn</NCheckbox>
      <ColumnPicker :all="allCols" :selected="selected" @toggle="toggle" />
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
    </FilterBar>
    <DocAdvancedSearch kind="in" :meta="meta" :value="adv" @apply="load" />
    <div v-if="viewState === 'ready'" class="faint dt-total">{{ rows.length }} văn bản</div>

    <StateView :state="viewState" icon="file" title="Không có văn bản đến nào" :message="errorMsg" @retry="load">
      <!-- Màn hình hẹp: văn bản chờ bút phê thành thẻ; quyền bút phê do trang chi tiết (máy chủ) quyết. -->
      <ul v-if="waiting.length" class="dt-cards" aria-label="Văn bản chờ bút phê">
        <li v-for="r in waiting" :key="r.id" class="dt-card">
          <b>{{ r.summary }}</b>
          <div class="faint">Số đến {{ r.number }}/{{ r.year }}<template v-if="r.issuer"> · {{ r.issuer }}</template><template v-if="r.due_date"> · hạn {{ fmtDate(r.due_date) }}</template></div>
          <BaseButton variant="primary" @click="router.push({ path: `/docs/incoming/${r.id}`, query: { act: 'direct' } })">Xem và bút phê</BaseButton>
        </li>
      </ul>
      <DataTable :columns="columns" :rows="tableRows" @row-click="(r) => router.push(`/docs/incoming/${r.id}`)">
        <template #cell-number="{ row }"><span class="mono">{{ row.number }}/{{ row.year }}</span></template>
        <template #cell-received_date="{ row }">{{ fmtDate(row.received_date) }}</template>
        <template #cell-summary="{ row }">
          <div>
            <StatusChip v-if="row.secrecy && row.secrecy !== 'normal'" tone="danger"><AppIcon name="lock" :size="11" /> {{ meta?.secrecy?.[row.secrecy] || row.secrecy }}</StatusChip>
            <b> {{ row.summary }}</b>
            <span class="dt-chips">
              <StatusChip v-if="row.urgency && row.urgency !== 'normal'" tone="review">{{ meta?.urgency?.[row.urgency] || row.urgency }}</StatusChip>
              <StatusChip v-for="t in row.tags || []" :key="t" tone="info">{{ t }}</StatusChip>
            </span>
            <div class="faint">{{ row.type_name || '' }}<span v-if="row.file_count"> · {{ row.file_count }} tệp</span></div>
          </div>
        </template>
        <template #cell-due_date="{ row }">
          <span :class="{ 'dt-late': row.overdue }">{{ fmtDate(row.due_date) }}</span>
          <StatusChip v-if="row.overdue" tone="danger">Quá hạn</StatusChip>
        </template>
        <template #cell-symbol="{ row }">
          <div>{{ row.symbol || '—' }}</div>
          <div v-if="row.doc_date" class="faint">{{ fmtDate(row.doc_date) }}</div>
        </template>
        <template #cell-main="{ row }">
          <div>{{ row.main_dept_name || row.main_user_name || '—' }}</div>
          <div v-if="row.main_dept_name && row.main_user_name" class="faint">{{ row.main_user_name }}</div>
        </template>
        <template #cell-urgency="{ row }">{{ meta?.urgency?.[row.urgency] || row.urgency }}</template>
        <template #cell-secrecy="{ row }">{{ meta?.secrecy?.[row.secrecy] || row.secrecy }}</template>
        <template #cell-effective_date="{ row }">{{ row.effective_date ? fmtDate(row.effective_date) : '—' }}</template>
        <template #cell-validity="{ row }">{{ meta?.validity?.[row.validity] || '—' }}</template>
        <template #cell-tags="{ row }">{{ (row.tags || []).join(', ') || '—' }}</template>
        <template #cell-status="{ row }">
          <StatusChip :tone="statusMeta(DOC_IN_STATUS, row.status).tone">{{ statusMeta(DOC_IN_STATUS, row.status).label }}</StatusChip>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="createOpen" title="Vào sổ văn bản đến" width="720px" @close="createOpen = false">
      <IncomingForm v-if="createOpen" :form="form" :meta="meta" show-next />
      <div class="field-row">
        <div class="field-group"><label>Trình ngay cho lãnh đạo</label><UserSelect v-model="form.leader_id" :only-ids="meta?.leaderIds || null" /></div>
        <div class="field-group"><label>Ghi chú trình</label><NInput v-model:value="form.submit_note" :disabled="!form.leader_id" /></div>
      </div>
      <CustomFieldInputs v-model="form.custom" :fields="fieldsFor(meta, 'in', form.type_code)" />
      <div v-if="meta?.tags?.length" class="field-group"><label>Nhãn</label><NSelect v-model:value="form.tag_ids" multiple filterable :options="tagOptions(meta)" /></div>
      <div class="field-group"><label>Tệp đính kèm</label><input type="file" multiple @change="onPickFiles" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="saving" @click="save">Lưu vào sổ</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import { DOC_IN_STATUS, statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DocAdvancedSearch from './DocAdvancedSearch.vue';
import ColumnPicker from './ColumnPicker.vue';
import IncomingForm from './IncomingForm.vue';
import CustomFieldInputs from './CustomFieldInputs.vue';
import { useDocColumns } from './useDocColumns';
import { advQuery, fieldsFor, tagOptions } from './docsFields';

const props = defineProps({ meta: { type: Object, default: null } });
const router = useRouter();
const toast = useToastStore();

const counts = ref({});
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const scope = ref('todo');
const q = ref('');
const filters = reactive({ status: null, urgency: null, overdue: false, year: null, type_code: null });
const thisYear = Number(todayIso().slice(0, 4));
const yearOpts = Array.from({ length: 6 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) }));
const createOpen = ref(false);
const saving = ref(false);
const fileIds = ref([]);
let timer = null;

const emptyForm = () => ({
  received_date: todayIso(), channel: null, symbol: '', doc_date: todayIso(), type_code: 'CV', pages: null,
  issuer: '', summary: '', urgency: 'normal', secrecy: 'normal', due_date: props.meta?.defaultDue || null, leader_id: null, submit_note: '',
  effective_date: null, expiry_date: null, note: '', viewer_ids: [],
  secret_until: null, secret_marks: [], custom: {}, tag_ids: []
});
const form = reactive(emptyForm());
watch(createOpen, (o) => { if (o) { Object.assign(form, emptyForm()); fileIds.value = []; } });
const adv = reactive({});

const scopes = [
  { key: 'todo', label: 'Chờ tôi chỉ đạo/xử lý' },
  { key: 'mine', label: 'Tôi được giao' },
  { key: 'info', label: 'Chuyển để biết' },
  { key: 'all', label: 'Tất cả được xem' }
];
const statusOpts = [{ value: 'open', label: 'Đang mở' }, ...Object.entries(DOC_IN_STATUS).map(([value, m]) => ({ value, label: m.label }))];
const urgencyOpts = computed(() => Object.entries(props.meta?.urgency || { normal: 'Thường', urgent: 'Khẩn', very_urgent: 'Hỏa tốc' }).map(([value, label]) => ({ value, label })));
const typeOpts = computed(() => (props.meta?.types || []).map((t) => ({ value: t.code, label: t.name })));
const BASE_COLS = [
  { key: 'number', label: 'Số đến', width: 95 },
  { key: 'received_date', label: 'Ngày đến', width: 105 },
  { key: 'symbol', label: 'Số ký hiệu – ngày VB', width: 140 },
  { key: 'issuer', label: 'Cơ quan ban hành', width: 180 },
  { key: 'summary', label: 'Trích yếu', minWidth: 250 },
  { key: 'main', label: 'Chủ trì xử lý', width: 160 },
  { key: 'due_date', label: 'Hạn xử lý', width: 105 },
  { key: 'status', label: 'Trạng thái', width: 135 }
];
const allCols = computed(() => [
  ...BASE_COLS,
  { key: 'type_name', label: 'Loại', width: 130, optional: true },
  { key: 'urgency', label: 'Độ khẩn', width: 95, optional: true },
  { key: 'secrecy', label: 'Độ mật', width: 95, optional: true },
  { key: 'effective_date', label: 'Ngày hiệu lực', width: 120, optional: true },
  { key: 'validity', label: 'Hiệu lực', width: 120, optional: true },
  { key: 'tags', label: 'Nhãn', width: 160, optional: true },
  ...(props.meta?.customFields?.in || []).map((f) => ({ key: `cf_${f.code}`, label: f.label, width: 150, optional: true }))
]);
const { columns, selected, toggle } = useDocColumns('in', allCols);
const tableRows = computed(() => rows.value.map((r) => {
  const out = { ...r };
  for (const [k, v] of Object.entries(r.custom || {})) out[`cf_${k}`] = v;
  return out;
}));
const waiting = computed(() => rows.value.filter((r) => r.status === 'pending_direction').slice(0, 20));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

function queryObj() {
  return { scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim(), status: filters.status || '', urgency: filters.urgency || '', overdue: filters.overdue ? '1' : '', year: filters.year || '', type_code: filters.type_code || '', ...advQuery(adv) };
}
async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [c, r] = await Promise.all([docsApi.inCounts().catch(() => ({})), docsApi.inList(queryObj())]);
    counts.value = c || {};
    rows.value = Array.isArray(r) ? r : (r?.items || []);
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
function debouncedLoad() { clearTimeout(timer); timer = setTimeout(load, 300); }
async function onPickFiles(e) {
  if (!e.target.files?.length) return;
  try { const r = await api.upload(e.target.files); fileIds.value = (r || []).map((x) => x.id); } catch (err) { toast.push(err.message, 'error'); }
}
async function save() {
  if (!form.issuer.trim() || !form.summary.trim()) { toast.push('Vui lòng nhập cơ quan ban hành và trích yếu.', 'warning'); return; }
  saving.value = true;
  try {
    const r = await docsApi.inCreate({ ...form, file_ids: fileIds.value });
    createOpen.value = false; fileIds.value = [];
    toast.push(`Đã vào sổ số ${r?.number}/${r?.year}.`, 'success');
    if (r?.id) router.push(`/docs/incoming/${r.id}`); else load();
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}
async function exportCsv() { try { await docsApi.inExport(queryObj()); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(() => {
  if (props.meta?.perms?.manage || props.meta?.perms?.viewAll) scope.value = 'all';
  load();
});
</script>

<style scoped>
.dt-scopes { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 12px; }
.dt-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dt-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.dt-total { text-align: right; font-size: 12.5px; margin-bottom: 6px; }
.dt-chips { display: inline-flex; flex-wrap: wrap; gap: 4px; margin-left: 6px; }
.dt-late { color: var(--danger); font-weight: 600; }
.dt-cards { display: none; }
@media (max-width: 768px) {
  .dt-cards { display: flex; flex-direction: column; gap: 10px; list-style: none; margin: 0 0 12px; padding: 0; }
  .dt-card { display: flex; flex-direction: column; gap: 6px; border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); padding: 12px; }
  .dt-card > button { min-height: 44px; }
}
</style>
