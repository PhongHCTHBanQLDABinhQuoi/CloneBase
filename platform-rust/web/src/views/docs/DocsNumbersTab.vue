<template>
  <div>
    <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <button v-for="s in scopes" :key="s.key" type="button" :class="['dn-chip', { active: scope === s.key }]" @click="scope = s.key; load()">
        {{ s.label }} <span v-if="counts[s.key]">({{ counts[s.key] }})</span>
      </button>
      <BaseButton variant="primary" size="sm" style="margin-left: auto" @click="reqOpen = true">
        <AppIcon name="plus" :size="14" /><span>Xin giữ số</span>
      </BaseButton>
    </div>

    <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px">
      <NInput v-model:value="filter.q" placeholder="Tìm trích yếu, số ký hiệu..." clearable style="width: 240px" />
      <NSelect v-model:value="filter.kind" :options="KINDS" clearable placeholder="Sổ" style="width: 160px" @update:value="load" />
      <NSelect v-model:value="filter.status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 170px" />
    </div>

    <StateView :state="viewState" icon="scroll" title="Chưa có yêu cầu giữ số nào" :message="errorMsg" @retry="load">
      <!-- Màn hình hẹp: yêu cầu chờ duyệt thành thẻ, duyệt được bằng một tay. -->
      <ul v-if="shown.some((r) => r.can_decide)" class="dn-cards" aria-label="Yêu cầu chờ tôi duyệt">
        <li v-for="r in shown.filter((x) => x.can_decide)" :key="r.id" class="dn-card">
          <b>{{ r.summary }}</b>
          <div class="faint">{{ seriesLabel(r) }} · {{ r.type_name }} · {{ dir.userName(r.requested_by) }}</div>
          <div class="dn-card-acts">
            <BaseButton variant="primary" @click="openApprove(r)">Duyệt cấp số</BaseButton>
            <BaseButton variant="danger" @click="rejectTarget = r">Từ chối</BaseButton>
          </div>
        </li>
      </ul>
      <DataTable :columns="cols" :rows="shown" :clickable="false">
        <template #cell-series="{ row }">{{ seriesLabel(row) }}</template>
        <template #cell-dept_id="{ row }">{{ dir.dept(row.dept_id)?.name || '—' }}</template>
        <template #cell-summary="{ row }"><div>{{ row.summary }}<div class="faint">{{ row.type_name }}<template v-if="row.expected_date"> · dự kiến {{ fmtDate(row.expected_date) }}</template></div></div></template>
        <template #cell-requested_by="{ row }">{{ dir.userName(row.requested_by) }}</template>
        <template #cell-status="{ row }"><StatusChip :tone="row.status === 'approved' ? 'done' : row.status === 'rejected' ? 'danger' : 'review'">{{ row.status_label }}</StatusChip></template>
        <template #cell-_actions="{ row }">
          <div style="display: flex; gap: 4px">
            <BaseButton v-if="row.can_decide" variant="primary" size="sm" @click="openApprove(row)">Duyệt</BaseButton>
            <BaseButton v-if="row.can_decide" variant="danger" size="sm" @click="rejectTarget = row">Từ chối</BaseButton>
            <BaseButton v-if="row.can_use" variant="secondary" size="sm" @click="useNum(row)">Tạo văn bản</BaseButton>
            <BaseButton v-if="row.can_cancel" variant="ghost" size="sm" @click="cancelTarget = row">Hủy</BaseButton>
          </div>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="reqOpen" title="Gửi yêu cầu giữ số văn bản" width="480px" @close="reqOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Loại sổ</label><NSelect v-model:value="form.kind" :options="[{ value: 'out', label: 'Văn bản đi' }, { value: 'internal', label: 'Văn bản nội bộ' }]" /></div>
        <div class="field-group"><label>Đơn vị *</label><DeptSelect v-model="form.dept_id" /></div>
      </div>
      <div class="field-row">
        <div v-if="form.kind === 'internal'" class="field-group"><label>Sổ văn bản *</label><NSelect v-model:value="form.book_id" :options="bookOpts" @update:value="onBook" /></div>
        <div class="field-group"><label>Loại văn bản *</label><NSelect v-model:value="form.type_code" :options="typeOpts" filterable /></div>
      </div>
      <div class="field-group"><label>Trích yếu dự kiến *</label><NInput v-model:value="form.summary" type="textarea" :rows="2" /></div>
      <div class="field-row">
        <div class="field-group"><label>Độ mật</label><NSelect v-model:value="form.secrecy" :options="secrecyOpts" /></div>
        <div class="field-group"><label>Ngày dự kiến</label><NDatePicker v-model:formatted-value="form.expected_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div class="field-group"><label>Ghi chú</label><NInput v-model:value="form.note" /></div>
      <p v-if="hint" class="faint" role="status" style="margin: 0 0 8px">Số gợi ý: <b class="mono">{{ hint }}</b></p>
      <NCheckbox v-if="canIssue" v-model:checked="form.immediate">Cấp số ngay (không chờ duyệt)</NCheckbox>
      <template #footer><BaseButton variant="ghost" @click="reqOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="form.kind === 'internal' && !form.book_id" @click="createReq">Gửi yêu cầu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="!!approveTarget" title="Duyệt cấp số" width="440px" @close="approveTarget = null">
      <div class="field-row">
        <div class="field-group"><label>Số</label><NInputNumber v-model:value="approveForm.number" :min="1" :max="999999" style="width: 100%" @update:value="check" /></div>
        <div class="field-group"><label>Năm</label><NInputNumber v-model:value="approveForm.year" :min="2000" :max="2100" style="width: 100%" @update:value="check" /></div>
      </div>
      <p v-if="checked" role="status" :class="checked.ok ? 'faint' : 'dn-bad'" style="margin-top: 0">{{ checked.ok ? `Sẽ cấp: ${checked.symbol}` : checked.reason }}</p>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="approveForm.note" /></div>
      <template #footer><BaseButton variant="ghost" @click="approveTarget = null">Hủy</BaseButton><BaseButton variant="primary" :disabled="checked && !checked.ok" @click="doApprove">Cấp số</BaseButton></template>
    </BaseModal>
    <ConfirmModal :open="!!rejectTarget" title="Từ chối giữ số" reason-mode="required" ok-text="Từ chối" danger @close="rejectTarget = null" @confirm="doReject" />
    <ConfirmModal :open="!!cancelTarget" title="Hủy số đã xin" reason-mode="required" ok-text="Hủy" danger @close="cancelTarget = null" @confirm="doCancel" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { fmtDate } from '@/utils/format';
import { useAuthStore } from '@/stores/auth';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlQuery } from '@/composables/useUrlQuery';

const props = defineProps({ meta: { type: Object, default: null } });
const dir = useDirectoryStore();
const toast = useToastStore();
const scope = ref('pending');
const counts = ref({});
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const reqOpen = ref(false);
const rejectTarget = ref(null);
const cancelTarget = ref(null);
const form = reactive({ kind: 'out', book_id: null, type_code: 'CV', dept_id: null, secrecy: 'normal', summary: '', note: '', expected_date: null, immediate: false });
const auth = useAuthStore();
const filter = reactive({ q: '', kind: null, status: null });
const KINDS = [{ value: 'out', label: 'Văn bản đi' }, { value: 'internal', label: 'Văn bản nội bộ' }];
const statusOpts = computed(() => [...new Map(rows.value.map((r) => [r.status, r.status_label])).entries()].map(([value, label]) => ({ value, label })));
const plain = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const shown = computed(() => rows.value.filter((r) => (!filter.status || r.status === filter.status) && (!filter.q || plain(`${r.summary} ${r.symbol}`).includes(plain(filter.q)))));
const secrecyOpts = computed(() => Object.entries(props.meta?.secrecy || { normal: 'Thường' }).map(([value, label]) => ({ value, label })));
const canIssue = computed(() => auth.hasPerm(form.kind === 'internal' ? 'docs.internal.issue' : 'docs.outgoing.issue'));
const hint = ref('');
watch(() => [reqOpen.value, form.kind, form.type_code, form.dept_id, form.book_id, form.secrecy], async () => {
  hint.value = '';
  if (!reqOpen.value || !form.type_code || !form.dept_id || (form.kind === 'internal' && !form.book_id)) return;
  try {
    const r = await docsApi.numSuggest({ kind: form.kind, type_code: form.type_code, dept_id: form.dept_id, secrecy: form.secrecy, ...(form.book_id ? { book_id: form.book_id } : {}) });
    hint.value = r?.symbol || '';
  } catch { /* chỉ là gợi ý */ }
});
const approveTarget = ref(null);
const approveForm = reactive({ number: null, year: null, note: '' });
const checked = ref(null);
const suggestFor = (r, extra) => docsApi.numSuggest({ kind: r.kind, type_code: r.type_code, dept_id: r.dept_id, secrecy: r.secrecy, ...(r.book_id ? { book_id: r.book_id } : {}), except: r.id, ...extra });
async function openApprove(row) {
  try {
    const r = await suggestFor(row, row.year ? { year: row.year } : {});
    Object.assign(approveForm, { number: r.number, year: r.year, note: '' });
    checked.value = { ok: true, symbol: r.symbol };
    approveTarget.value = row;
  } catch (e) { toast.push(e.message, 'error'); }
}
async function check() {
  if (!approveTarget.value || !approveForm.number || !approveForm.year) { checked.value = null; return; }
  try { checked.value = (await suggestFor(approveTarget.value, { number: approveForm.number, year: approveForm.year }))?.check || null; }
  catch (e) { checked.value = { ok: false, reason: e.message }; }
}
const scopes = [{ key: 'pending', label: 'Chờ duyệt' }, { key: 'mine', label: 'Tôi yêu cầu' }, { key: 'all', label: 'Tất cả' }];
const cols = [
  { key: 'series', label: 'Sổ / dãy số', width: 135 },
  { key: 'summary', label: 'Trích yếu', minWidth: 220 },
  { key: 'dept_id', label: 'Đơn vị', width: 140 },
  { key: 'requested_by', label: 'Người yêu cầu', width: 140 },
  { key: 'symbol', label: 'Số ký hiệu', width: 130 },
  { key: 'status', label: 'Trạng thái', width: 110 },
  { key: '_actions', label: 'Thao tác', width: 230, sortable: false }
];
const bookOpts = computed(() => (props.meta?.books || []).map((b) => ({ value: b.id, label: b.name })));
// Sổ nội bộ chỉ nhận một số loại văn bản; loại chỉ dùng cho văn bản đến (scope 'in') không xin số được.
const typeOpts = computed(() => {
  const codes = form.kind === 'internal' ? (props.meta?.books || []).find((b) => b.id === form.book_id)?.type_codes || [] : [];
  return (props.meta?.types || []).filter((t) => t.scope !== 'in' && (!codes.length || codes.includes(t.code))).map((t) => ({ value: t.code, label: t.name }));
});
function onBook() {
  if (!typeOpts.value.some((o) => o.value === form.type_code)) form.type_code = typeOpts.value[0]?.value || null;
}
watch(() => form.kind, onBook);
function seriesLabel(r) {
  if (r.kind === 'internal') return (props.meta?.books || []).find((b) => b.id === r.book_id)?.name || 'Sổ nội bộ';
  if (r.series === 'MAT') return 'Dãy số văn bản mật';
  if (r.series && r.series !== 'CHUNG') return `Dãy số riêng ${(props.meta?.types || []).find((t) => t.code === r.series)?.name || r.series}`;
  return 'Dãy số chung văn bản đi';
}
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !shown.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [c, r] = await Promise.all([docsApi.numCounts().catch(() => ({})), docsApi.numList({ scope: scope.value === 'all' ? '' : scope.value, ...(filter.kind ? { kind: filter.kind } : {}) })]);
    counts.value = c || {}; rows.value = Array.isArray(r) ? r : (r?.items || []);
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
const { setQuery } = useUrlQuery();
const useNum = (row) => setQuery({ tab: row.kind === 'internal' ? 'internal' : 'outgoing', new: '1', reservation: String(row.id) }, { replace: false });
async function createReq() {
  try { const r = await docsApi.numCreate({ ...form }); reqOpen.value = false; toast.push(`Đã gửi yêu cầu giữ số ${r?.symbol || ''}.`, 'success'); load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function doApprove() { try { const r = await docsApi.numApprove(approveTarget.value.id, { ...approveForm }); approveTarget.value = null; toast.push(`Đã duyệt cấp số ${r?.symbol || ''}.`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReject(reason) { try { await docsApi.numReject(rejectTarget.value.id, reason); rejectTarget.value = null; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doCancel(reason) { try { await docsApi.numCancel(cancelTarget.value.id, reason); cancelTarget.value = null; load(); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(() => { dir.load(); load(); });
</script>

<style scoped>
.dn-bad { color: var(--danger); }
.dn-cards { display: none; }
@media (max-width: 768px) {
  .dn-cards { display: flex; flex-direction: column; gap: 10px; list-style: none; margin: 0 0 12px; padding: 0; }
  .dn-card { border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); padding: 12px; }
  .dn-card-acts { display: flex; gap: 8px; margin-top: 10px; }
  .dn-card-acts > * { flex: 1; min-height: 44px; }
}
.dn-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dn-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
</style>
