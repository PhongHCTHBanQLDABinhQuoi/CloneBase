<template>
  <div>
    <div class="dt-scopes">
      <button v-for="s in scopes" :key="s.key" type="button" :class="['dt-chip', { active: scope === s.key }]" @click="scope = s.key; load()">
        {{ s.label }} <span v-if="counts[s.key]" class="tabular">({{ counts[s.key] }})</span>
      </button>
      <BaseButton variant="secondary" size="sm" style="margin-left: auto" @click="router.push({ path: '/docs', query: { tab: 'numbers' } })">Xin số</BaseButton>
      <BaseButton variant="primary" size="sm" @click="openCreate()">
        <AppIcon name="plus" :size="14" /><span>Soạn văn bản đi</span>
      </BaseButton>
    </div>

    <FilterBar v-model="q" placeholder="Tìm số ký hiệu, trích yếu..." @update:model-value="debouncedLoad">
      <NSelect v-model:value="filters.year" :options="yearOpts" clearable placeholder="Năm" style="width: 105px" @update:value="load" />
      <NSelect v-model:value="filters.type_code" :options="typeOpts" clearable filterable placeholder="Loại văn bản" style="width: 160px" @update:value="load" />
      <DeptSelect v-model="filters.dept_id" placeholder="Phòng soạn" style="width: 170px" @update:model-value="load" />
      <NSelect v-model:value="status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 170px" @update:value="load" />
      <ColumnPicker :all="allCols" :selected="selected" @toggle="toggle" />
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
    </FilterBar>
    <DocAdvancedSearch kind="out" :meta="meta" :value="adv" @apply="load" />

    <StateView :state="viewState" icon="send" title="Chưa có văn bản đi nào" :message="errorMsg" @retry="load">
      <DataTable :columns="columns" :rows="tableRows" @row-click="(r) => router.push(`/docs/outgoing/${r.id}`)">
        <template #cell-symbol="{ row }"><span class="mono">{{ row.symbol || 'Chưa cấp số' }}</span></template>
        <template #cell-issued_date="{ row }">{{ fmtDate(row.issued_date) }}</template>
        <template #cell-summary="{ row }">
          <div>
            <StatusChip v-if="row.secrecy && row.secrecy !== 'normal'" tone="danger">{{ meta?.secrecy?.[row.secrecy] || row.secrecy }}</StatusChip>
            <b> {{ row.summary }}</b>
            <span class="dt-chips">
              <StatusChip v-if="row.urgency && row.urgency !== 'normal'" tone="review">{{ meta?.urgency?.[row.urgency] || row.urgency }}</StatusChip>
              <StatusChip v-for="t in row.tags || []" :key="t" tone="info">{{ t }}</StatusChip>
            </span>
            <div class="faint">Soạn: {{ row.drafter_name || '—' }}<template v-if="row.reply_to_label"> · Trả lời VB đến {{ row.reply_to_label }}</template></div>
          </div>
        </template>
        <template #cell-signer_name="{ row }">{{ SIGN_PREFIX[row.sign_mode] || '' }}{{ row.signer_name || '—' }}</template>
        <template #cell-recipients="{ row }">{{ row.recipients || '—' }}</template>
        <template #cell-urgency="{ row }">{{ meta?.urgency?.[row.urgency] || row.urgency }}</template>
        <template #cell-secrecy="{ row }">{{ meta?.secrecy?.[row.secrecy] || row.secrecy }}</template>
        <template #cell-effective_date="{ row }">{{ row.effective_date ? fmtDate(row.effective_date) : '—' }}</template>
        <template #cell-status="{ row }"><StatusChip :tone="statusMeta(DOC_OUT_STATUS, row.status).tone">{{ statusMeta(DOC_OUT_STATUS, row.status).label }}</StatusChip></template>
      </DataTable>
    </StateView>

    <BaseModal :open="createOpen" title="Soạn dự thảo văn bản đi" width="760px" @close="createOpen = false">
      <p v-if="reservation" class="dt-reserved" role="note">Soạn từ số đã giữ <b class="mono">{{ reservation.symbol }}</b> — loại, phòng soạn và độ mật theo số đã cấp.</p>
      <p v-if="replyNote" class="dt-reserved" role="note">{{ replyNote }}</p>
      <div v-if="!reservation && usable.length" class="field-group">
        <label>Dùng số đã giữ</label>
        <NSelect :value="null" :options="usable.map((r) => ({ value: r.id, label: `${r.symbol} — ${r.summary || r.type_code}` }))" placeholder="Chọn số đã được duyệt giữ (không bắt buộc)" @update:value="useReservation" />
      </div>
      <OutgoingForm v-if="createOpen" :form="form" :meta="meta" :locked="!!reservation" show-preview />
      <CustomFieldInputs v-model="form.custom" :fields="fieldsFor(meta, 'out', form.type_code)" />
      <div v-if="meta?.tags?.length" class="field-group"><label>Nhãn</label><NSelect v-model:value="form.tag_ids" multiple filterable :options="tagOptions(meta)" /></div>
      <div class="field-group"><label>Tệp dự thảo</label><input type="file" multiple aria-label="Tệp dự thảo" @change="onPickFiles" /></div>
      <p v-if="form.internal_user_ids.length || form.note" class="faint">
        <template v-if="form.internal_user_ids.length">Người nhận nội bộ điền sẵn: {{ form.internal_user_ids.length }} người. </template>{{ form.note }}
      </p>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton variant="secondary" @click="save(false)">Lưu dự thảo</BaseButton>
        <BaseButton variant="primary" @click="save(true)">Lưu & trình ký</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDate, todayIso } from '@/utils/format';
import { DOC_OUT_STATUS, statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { api } from '@/api/client';
import DocAdvancedSearch from './DocAdvancedSearch.vue';
import OutgoingForm from './OutgoingForm.vue';
import ColumnPicker from './ColumnPicker.vue';
import { useDocColumns } from './useDocColumns';
import CustomFieldInputs from './CustomFieldInputs.vue';
import { advQuery, fieldsFor, tagOptions } from './docsFields';

const props = defineProps({ meta: { type: Object, default: null } });
const router = useRouter();
const { getParam, setQuery } = useUrlQuery();
const toast = useToastStore();

const counts = ref({});
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const scope = ref('mine');
const q = ref('');
const status = ref(null);
const createOpen = ref(false);
let timer = null;

const adv = reactive({});
const reservation = ref(null);
const fileIds = ref([]);
const emptyForm = () => ({ type_code: 'CV', dept_id: null, summary: '', sign_mode: 'gd', signer_id: null, reviewer_id: null, recipients: '', copies: 1, internal_dept_ids: [], internal_user_ids: [], note: '', effective_date: null, expiry_date: null, urgency: 'normal', secrecy: 'normal', reply_to_incoming_id: null, secret_until: null, secret_marks: [], custom: {}, tag_ids: [] });
const form = reactive(emptyForm());
const scopes = computed(() => {
  const s = [
    { key: 'todo', label: 'Chờ tôi xử lý' },
    { key: 'mine', label: 'Tôi soạn' }
  ];
  if (props.meta?.perms?.issue) s.push({ key: 'issue', label: 'Chờ cấp số, phát hành' });
  s.push({ key: 'received', label: 'Gửi đến tôi' }, { key: 'all', label: 'Tất cả' });
  return s;
});
const statusOpts = [{ value: 'open', label: 'Chưa phát hành' }, ...Object.entries(DOC_OUT_STATUS).map(([value, m]) => ({ value, label: m.label }))];
const filters = reactive({ year: null, type_code: null, dept_id: null });
const thisYear = Number(todayIso().slice(0, 4));
const yearOpts = Array.from({ length: 6 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) }));
const SIGN_PREFIX = { tl: 'TL. ', kt: 'KT. ' };
const usable = ref([]);
const replyNote = ref('');
const typeOpts = computed(() => (props.meta?.types || []).filter((t) => t.scope !== 'in').map((t) => ({ value: t.code, label: t.name })));
const BASE_COLS = [
  { key: 'symbol', label: 'Số ký hiệu', width: 135 },
  { key: 'issued_date', label: 'Ngày ban hành', width: 115 },
  { key: 'type_name', label: 'Loại', width: 120 },
  { key: 'summary', label: 'Trích yếu', minWidth: 240 },
  { key: 'dept_name', label: 'Phòng soạn', width: 150 },
  { key: 'signer_name', label: 'Người ký', width: 140 },
  { key: 'status', label: 'Trạng thái', width: 150 }
];
const allCols = computed(() => [
  ...BASE_COLS,
  { key: 'recipients', label: 'Nơi nhận', width: 180, optional: true },
  { key: 'urgency', label: 'Độ khẩn', width: 95, optional: true },
  { key: 'secrecy', label: 'Độ mật', width: 95, optional: true },
  { key: 'effective_date', label: 'Ngày hiệu lực', width: 120, optional: true },
  ...(props.meta?.customFields?.out || []).map((x) => ({ key: `cf_${x.code}`, label: x.label, width: 150, optional: true }))
]);
const { columns, selected, toggle } = useDocColumns('out', allCols);
const tableRows = computed(() => rows.value.map((r) => {
  const out = { ...r };
  for (const [k, v] of Object.entries(r.custom || {})) out[`cf_${k}`] = v;
  return out;
}));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

function queryObj() { return { scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim(), status: status.value || '', year: filters.year || '', type_code: filters.type_code || '', dept_id: filters.dept_id || '', ...advQuery(adv) }; }
async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [c, r] = await Promise.all([docsApi.outCounts().catch(() => ({})), docsApi.outList(queryObj())]);
    counts.value = c || {}; rows.value = Array.isArray(r) ? r : (r?.items || []);
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
function debouncedLoad() { clearTimeout(timer); timer = setTimeout(load, 300); }
async function save(submitNow) {
  if (!form.summary.trim() || !form.dept_id || !form.signer_id) { toast.push('Vui lòng nhập trích yếu, phòng soạn và người ký.', 'warning'); return; }
  try {
    const r = await docsApi.outCreate({ ...form, submit: submitNow, file_ids: fileIds.value, reservation_id: reservation.value?.id || null });
    createOpen.value = false;
    Object.assign(form, emptyForm());
    fileIds.value = [];
    reservation.value = null;
    if (r?.submit_error) toast.push(`Đã lưu dự thảo nhưng chưa trình được: ${r.submit_error}`, 'warning');
    else toast.push(submitNow ? 'Đã soạn và trình ký.' : 'Đã lưu dự thảo.', 'success');
    if (r?.id) router.push(`/docs/outgoing/${r.id}`); else load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function exportCsv() { try { await docsApi.outExport(queryObj()); } catch (e) { toast.push(e.message, 'error'); } }

/** Mở hộp soạn thảo; `replyTo` = id văn bản đến được trả lời (máy chủ nhận ở khóa `reply_to_incoming_id`). */
function openCreate(replyTo = null) {
  Object.assign(form, emptyForm());
  fileIds.value = [];
  reservation.value = null;
  form.reply_to_incoming_id = replyTo;
  replyNote.value = '';
  createOpen.value = true;
  docsApi.numList({}).then((l) => { usable.value = (Array.isArray(l) ? l : []).filter((x) => x.kind === 'out' && x.can_use); }).catch(() => { usable.value = []; });
  if (replyTo) prefillReply(replyTo);
}
/** Điền "V/v trả lời …" từ số ký hiệu và cơ quan; không chép trích yếu (có thể là văn bản mật). */
async function prefillReply(id) {
  try {
    const d = await docsApi.inDetail(id);
    replyNote.value = `Đang trả lời văn bản đến số ${d.number}/${d.year}${d.symbol ? ` (${d.symbol})` : ''} của ${d.issuer}.`;
    if (!form.summary) form.summary = `V/v trả lời văn bản ${d.symbol || `số đến ${d.number}/${d.year}`} của ${d.issuer}`;
  } catch (e) { toast.push(e.message, 'error'); }
}

// Liên kết sâu ?new=1[&reply=<id văn bản đến>] (nút "Soạn văn bản đi trả lời" ở chi tiết văn bản đến).
function openFromQuery() {
  if (getParam('new') !== '1') return;
  const reservationId = Number(getParam('reservation')) || null;
  openCreate(Number(getParam('reply')) || null);
  if (reservationId) useReservation(reservationId);
  // Dự thảo lập từ phân hệ khác (Thông báo kết luận cuộc họp): điền sẵn loại, trích yếu, ghi chú, người nhận nội bộ.
  if (getParam('type_code')) form.type_code = getParam('type_code');
  if (getParam('subject')) form.summary = getParam('subject').slice(0, 3000);
  form.note = getParam('note');
  form.internal_user_ids = getParam('internal_ids').split(',').map(Number).filter((n) => n > 0);
  setQuery({ new: '', reply: '', reservation: '', type_code: '', subject: '', note: '', internal_ids: '' });
}
/** Điền và khóa loại, phòng soạn, độ mật theo số đã được duyệt giữ. */
async function useReservation(id) {
  try {
    const list = await docsApi.numList({});
    const r = (Array.isArray(list) ? list : []).find((x) => x.id === id && x.kind === 'out' && x.can_use);
    if (!r) { toast.push('Số đã giữ này không còn dùng được.', 'warning'); createOpen.value = false; return; }
    reservation.value = r;
    Object.assign(form, { type_code: r.type_code, dept_id: r.dept_id, secrecy: r.secrecy || 'normal', summary: r.summary === '(Văn bản mật)' ? '' : r.summary || '' });
  } catch (e) { toast.push(e.message, 'error'); createOpen.value = false; }
}
async function onPickFiles(e) {
  if (!e.target.files?.length) return;
  try { const r = await api.upload(e.target.files); fileIds.value = (r || []).map((x) => x.id); } catch (err) { toast.push(err.message, 'error'); }
}

onMounted(() => {
  load();
  openFromQuery();
});
</script>

<style scoped>
.dt-scopes { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 12px; }
.dt-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dt-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.dt-reserved { margin: 0 0 10px; padding: 8px 10px; border-radius: var(--r-sm); background: var(--accent-soft); font-size: 13px; }
</style>
