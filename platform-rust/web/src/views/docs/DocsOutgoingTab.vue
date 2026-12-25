<template>
  <div>
    <div class="dt-scopes">
      <button v-for="s in scopes" :key="s.key" type="button" :class="['dt-chip', { active: scope === s.key }]" @click="scope = s.key; load()">
        {{ s.label }} <span v-if="counts[s.key]" class="tabular">({{ counts[s.key] }})</span>
      </button>
      <BaseButton variant="primary" size="sm" style="margin-left: auto" @click="openCreate()">
        <AppIcon name="plus" :size="14" /><span>Soạn văn bản đi</span>
      </BaseButton>
    </div>

    <FilterBar v-model="q" placeholder="Tìm số ký hiệu, trích yếu..." @update:model-value="debouncedLoad">
      <NSelect v-model:value="status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 170px" @update:value="load" />
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
    </FilterBar>
    <DocAdvancedSearch kind="out" :meta="meta" :value="adv" @apply="load" />

    <StateView :state="viewState" icon="send" title="Chưa có văn bản đi nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => router.push(`/docs/outgoing/${r.id}`)">
        <template #cell-symbol="{ row }"><span class="mono">{{ row.symbol || 'Chưa cấp số' }}</span></template>
        <template #cell-issued_date="{ row }">{{ fmtDate(row.issued_date) }}</template>
        <template #cell-status="{ row }"><StatusChip :tone="statusMeta(DOC_OUT_STATUS, row.status).tone">{{ statusMeta(DOC_OUT_STATUS, row.status).label }}</StatusChip></template>
      </DataTable>
    </StateView>

    <BaseModal :open="createOpen" title="Soạn dự thảo văn bản đi" width="660px" @close="createOpen = false">
      <p v-if="reservation" class="dt-reserved" role="note">Soạn từ số đã giữ <b class="mono">{{ reservation.symbol }}</b> — loại, phòng soạn và độ mật theo số đã cấp.</p>
      <div class="field-row">
        <div class="field-group"><label>Loại văn bản *</label><NSelect v-model:value="form.type_code" :options="typeOpts" :disabled="!!reservation" filterable /></div>
        <div class="field-group"><label>Phòng soạn *</label><DeptSelect v-model="form.dept_id" :disabled="!!reservation" /></div>
      </div>
      <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="form.summary" type="textarea" :rows="3" /></div>
      <div class="field-row">
        <div class="field-group"><label>Hình thức ký</label><NSelect v-model:value="form.sign_mode" :options="signModeOpts" /></div>
        <div class="field-group"><label>Người ký *</label><UserSelect v-model="form.signer_id" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Người ký nháy</label><UserSelect v-model="form.reviewer_id" /></div>
        <div class="field-group"><label>Nơi nhận</label><NInput v-model:value="form.recipients" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="form.urgency" :options="opts(meta?.urgency)" /></div>
        <div class="field-group"><label>Độ mật</label><NSelect v-model:value="form.secrecy" :options="opts(meta?.secrecy)" :disabled="!!reservation" /></div>
      </div>
      <SecretFields v-if="form.secrecy !== 'normal'" v-model:until="form.secret_until" v-model:marks="form.secret_marks" :meta="meta" :secrecy="form.secrecy" />
      <CustomFieldInputs v-model="form.custom" :fields="fieldsFor(meta, 'out', form.type_code)" />
      <div v-if="meta?.tags?.length" class="field-group"><label>Nhãn</label><NSelect v-model:value="form.tag_ids" multiple filterable :options="tagOptions(meta)" /></div>
      <div class="field-group"><label>Tệp dự thảo</label><input type="file" multiple aria-label="Tệp dự thảo" @change="onPickFiles" /></div>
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
import { fmtDate } from '@/utils/format';
import { DOC_OUT_STATUS, statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { api } from '@/api/client';
import DocAdvancedSearch from './DocAdvancedSearch.vue';
import SecretFields from './SecretFields.vue';
import CustomFieldInputs from './CustomFieldInputs.vue';
import { advQuery, fieldsFor, opts, tagOptions } from './docsFields';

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
const emptyForm = () => ({ type_code: 'CV', dept_id: null, summary: '', sign_mode: 'gd', signer_id: null, reviewer_id: null, recipients: '', urgency: 'normal', secrecy: 'normal', reply_to_incoming_id: null, secret_until: null, secret_marks: [], custom: {}, tag_ids: [] });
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
const statusOpts = Object.entries(DOC_OUT_STATUS).map(([value, m]) => ({ value, label: m.label }));
const typeOpts = computed(() => (props.meta?.types || []).filter((t) => t.scope !== 'in').map((t) => ({ value: t.code, label: t.name })));
const signModeOpts = computed(() => Object.entries(props.meta?.signModes || { gd: 'Giám đốc ký', kt: 'KT. Giám đốc', tl: 'TL. Giám đốc' }).map(([value, label]) => ({ value, label })));
const cols = [
  { key: 'symbol', label: 'Số ký hiệu', width: 135 },
  { key: 'issued_date', label: 'Ngày ban hành', width: 115 },
  { key: 'type_name', label: 'Loại', width: 120 },
  { key: 'summary', label: 'Trích yếu', minWidth: 240 },
  { key: 'dept_name', label: 'Phòng soạn', width: 150 },
  { key: 'signer_name', label: 'Người ký', width: 140 },
  { key: 'status', label: 'Trạng thái', width: 150 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

function queryObj() { return { scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim(), status: status.value || '', ...advQuery(adv) }; }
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
  createOpen.value = true;
}

// Liên kết sâu ?new=1[&reply=<id văn bản đến>] (nút "Soạn văn bản đi trả lời" ở chi tiết văn bản đến).
function openFromQuery() {
  if (getParam('new') !== '1') return;
  const reservationId = Number(getParam('reservation')) || null;
  openCreate(Number(getParam('reply')) || null);
  if (reservationId) useReservation(reservationId);
  setQuery({ new: '', reply: '', reservation: '' });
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
