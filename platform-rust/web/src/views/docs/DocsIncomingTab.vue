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
      <NSelect v-model:value="filters.status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 155px" @update:value="load" />
      <NSelect v-model:value="filters.urgency" :options="urgencyOpts" clearable placeholder="Độ khẩn" style="width: 130px" @update:value="load" />
      <NCheckbox v-model:checked="filters.overdue" @update:checked="load">Quá hạn</NCheckbox>
      <ColumnPicker :all="allCols" :selected="selected" @toggle="toggle" />
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
    </FilterBar>
    <DocAdvancedSearch kind="in" :meta="meta" :value="adv" @apply="load" />

    <StateView :state="viewState" icon="file" title="Không có văn bản đến nào" :message="errorMsg" @retry="load">
      <DataTable :columns="columns" :rows="tableRows" @row-click="(r) => router.push(`/docs/incoming/${r.id}`)">
        <template #cell-number="{ row }"><span class="mono">{{ row.number }}/{{ row.year }}</span></template>
        <template #cell-received_date="{ row }">{{ fmtDate(row.received_date) }}</template>
        <template #cell-summary="{ row }">
          <div>
            <StatusChip v-if="row.secrecy && row.secrecy !== 'normal'" tone="danger"><AppIcon name="lock" :size="11" /> {{ meta?.secrecy?.[row.secrecy] || row.secrecy }}</StatusChip>
            <b> {{ row.summary }}</b>
            <div class="faint">{{ row.type_name || '' }}<span v-if="row.file_count"> · {{ row.file_count }} tệp</span></div>
          </div>
        </template>
        <template #cell-due_date="{ row }">
          <span :class="{ 'dt-late': row.overdue }">{{ fmtDate(row.due_date) }}</span>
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

    <BaseModal :open="createOpen" title="Vào sổ văn bản đến" width="680px" @close="createOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Ngày đến *</label><NDatePicker v-model:formatted-value="form.received_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
        <div class="field-group"><label>Số ký hiệu</label><NInput v-model:value="form.symbol" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Ngày văn bản</label><NDatePicker v-model:formatted-value="form.doc_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
        <div class="field-group"><label>Loại văn bản *</label><NSelect v-model:value="form.type_code" :options="typeOpts" filterable /></div>
      </div>
      <div class="field-group"><label>Cơ quan ban hành *</label><NInput v-model:value="form.issuer" /></div>
      <div class="field-group"><label>Trích yếu nội dung *</label><NInput v-model:value="form.summary" type="textarea" :rows="3" /></div>
      <div class="field-row">
        <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="form.urgency" :options="urgencyOpts" /></div>
        <div class="field-group"><label>Độ mật</label><NSelect v-model:value="form.secrecy" :options="secrecyOpts" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Hạn xử lý</label><NDatePicker v-model:formatted-value="form.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
        <div class="field-group"><label>Trình ngay cho lãnh đạo</label><UserSelect v-model="form.leader_id" :only-ids="meta?.leaderIds || null" /></div>
      </div>
      <SecretFields v-if="form.secrecy !== 'normal'" v-model:until="form.secret_until" v-model:marks="form.secret_marks" :meta="meta" :secrecy="form.secrecy" />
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
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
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
import SecretFields from './SecretFields.vue';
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
const filters = reactive({ status: null, urgency: null, overdue: false });
const createOpen = ref(false);
const saving = ref(false);
const fileIds = ref([]);
let timer = null;

const form = reactive({
  received_date: todayIso(), symbol: '', doc_date: todayIso(), type_code: 'CV',
  issuer: '', summary: '', urgency: 'normal', secrecy: 'normal', due_date: null, leader_id: null,
  secret_until: null, secret_marks: [], custom: {}, tag_ids: []
});
const adv = reactive({});

const scopes = [
  { key: 'todo', label: 'Chờ tôi chỉ đạo/xử lý' },
  { key: 'mine', label: 'Tôi được giao' },
  { key: 'info', label: 'Chuyển để biết' },
  { key: 'all', label: 'Tất cả được xem' }
];
const statusOpts = [{ value: 'open', label: 'Đang mở' }, ...Object.entries(DOC_IN_STATUS).map(([value, m]) => ({ value, label: m.label }))];
const urgencyOpts = computed(() => Object.entries(props.meta?.urgency || { normal: 'Thường', urgent: 'Khẩn', very_urgent: 'Hỏa tốc' }).map(([value, label]) => ({ value, label })));
const secrecyOpts = computed(() => Object.entries(props.meta?.secrecy || { normal: 'Thường', secret: 'Mật', top_secret: 'Tuyệt mật' }).map(([value, label]) => ({ value, label })));
const typeOpts = computed(() => (props.meta?.types || []).map((t) => ({ value: t.code, label: t.name })));
const BASE_COLS = [
  { key: 'number', label: 'Số đến', width: 95 },
  { key: 'received_date', label: 'Ngày đến', width: 105 },
  { key: 'symbol', label: 'Số ký hiệu', width: 130 },
  { key: 'issuer', label: 'Cơ quan ban hành', width: 180 },
  { key: 'summary', label: 'Trích yếu', minWidth: 250 },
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
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

function queryObj() {
  return { scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim(), status: filters.status || '', urgency: filters.urgency || '', overdue: filters.overdue ? '1' : '', ...advQuery(adv) };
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
.dt-late { color: var(--danger); font-weight: 600; }
</style>
