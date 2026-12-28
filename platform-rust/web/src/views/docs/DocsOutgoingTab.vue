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

    <StateView :state="viewState" icon="send" title="Chưa có văn bản đi nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => router.push(`/docs/outgoing/${r.id}`)">
        <template #cell-symbol="{ row }"><span class="mono">{{ row.symbol || 'Chưa cấp số' }}</span></template>
        <template #cell-issued_date="{ row }">{{ fmtDate(row.issued_date) }}</template>
        <template #cell-status="{ row }"><StatusChip :tone="statusMeta(DOC_OUT_STATUS, row.status).tone">{{ statusMeta(DOC_OUT_STATUS, row.status).label }}</StatusChip></template>
      </DataTable>
    </StateView>

    <BaseModal :open="createOpen" title="Soạn dự thảo văn bản đi" width="660px" @close="createOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Loại văn bản *</label><NSelect v-model:value="form.type_code" :options="typeOpts" filterable /></div>
        <div class="field-group"><label>Phòng soạn *</label><DeptSelect v-model="form.dept_id" /></div>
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

const form = reactive({ type_code: 'CV', dept_id: null, summary: '', sign_mode: 'gd', signer_id: null, reviewer_id: null, recipients: '', urgency: 'normal', secrecy: 'normal', reply_to_incoming_id: null, note: '', internal_user_ids: [] });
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

function queryObj() { return { scope: scope.value === 'all' ? '' : scope.value, q: q.value.trim(), status: status.value || '' }; }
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
    const r = await docsApi.outCreate({ ...form, submit: submitNow });
    createOpen.value = false;
    if (r?.submit_error) toast.push(`Đã lưu dự thảo nhưng chưa trình được: ${r.submit_error}`, 'warning');
    else toast.push(submitNow ? 'Đã soạn và trình ký.' : 'Đã lưu dự thảo.', 'success');
    if (r?.id) router.push(`/docs/outgoing/${r.id}`); else load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function exportCsv() { try { await docsApi.outExport(queryObj()); } catch (e) { toast.push(e.message, 'error'); } }

/** Mở hộp soạn thảo; `replyTo` = id văn bản đến được trả lời (máy chủ nhận ở khóa `reply_to_incoming_id`). */
function openCreate(replyTo = null) {
  form.reply_to_incoming_id = replyTo;
  createOpen.value = true;
}

// Liên kết sâu ?new=1[&reply=<id văn bản đến>] (nút "Soạn văn bản đi trả lời" ở chi tiết văn bản đến).
function openFromQuery() {
  if (getParam('new') !== '1') return;
  openCreate(Number(getParam('reply')) || null);
  // Dự thảo lập từ phân hệ khác (Thông báo kết luận cuộc họp): điền sẵn loại, trích yếu, ghi chú, người nhận nội bộ.
  if (getParam('type_code')) form.type_code = getParam('type_code');
  if (getParam('subject')) form.summary = getParam('subject').slice(0, 3000);
  form.note = getParam('note');
  form.internal_user_ids = getParam('internal_ids').split(',').map(Number).filter((n) => n > 0);
  setQuery({ new: '', reply: '', type_code: '', subject: '', note: '', internal_ids: '' });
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
</style>
