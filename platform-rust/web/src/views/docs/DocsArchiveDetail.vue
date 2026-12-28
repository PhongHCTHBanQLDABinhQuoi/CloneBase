<template>
  
    <div style="margin-bottom: 10px">
      <RouterLink to="/docs?tab=archive" class="da-a"><AppIcon name="arrowLeft" :size="14" /><span>Kho lưu trữ</span></RouterLink>
    </div>
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="arc" class="da-page">
        <header class="da-head">
          <div>
            <StatusChip :tone="statusMeta(ARCHIVE_STATUS, arc.status).tone">{{ statusMeta(ARCHIVE_STATUS, arc.status).label }}</StatusChip>
            <h1>{{ arc.code }} — {{ arc.title }}</h1>
            <div class="faint">Năm {{ arc.year }} · {{ arc.dept_name }} · {{ arc.storage || 'Chưa nộp kho' }}</div>
          </div>
          <div class="da-actions">
            <BaseButton v-if="arc.perm?.edit" variant="secondary" @click="openEdit">Sửa hồ sơ</BaseButton>
            <BaseButton variant="secondary" @click="printOpen = true"><AppIcon name="printer" :size="14" /><span>In mục lục</span></BaseButton>
            <BaseButton v-if="arc.perm?.items" variant="secondary" @click="openAdd">+ Thêm văn bản</BaseButton>
            <BaseButton v-if="arc.perm?.close" variant="primary" @click="doClose">Đóng hồ sơ</BaseButton>
            <BaseButton v-if="arc.perm?.submit" variant="primary" @click="submitModal = true">Nộp lưu</BaseButton>
            <BaseButton v-if="arc.perm?.lend" variant="secondary" @click="openLend">Cho mượn</BaseButton>
            <BaseButton v-if="arc.perm?.reopen" variant="ghost" @click="reopenModal = true">Mở lại</BaseButton>
            <BaseButton v-if="arc.perm?.remove" variant="danger" @click="delModal = true">Xóa</BaseButton>
          </div>
        </header>

        <div v-if="arc.loan" :class="['da-banner', { late: arc.loan.overdue }]" role="status">
          Hồ sơ đang cho <b>{{ arc.loan.borrower_name }}</b> mượn, hạn trả {{ fmtDate(arc.loan.due_date) }}{{ arc.loan.overdue ? ' — đã quá hạn' : '' }}.
        </div>
        <section class="da-card"><StepBar :steps="steps" /></section>
        <section class="da-card">
          <h3>Thông tin hồ sơ</h3>
          <dl class="da-kv">
            <dt>Đơn vị lập</dt><dd>{{ arc.dept_name || '—' }}</dd>
            <dt>Người lập</dt><dd>{{ arc.owner_name || '—' }}</dd>
            <dt>Thời hạn bảo quản</dt><dd>{{ arc.retention_text || '—' }}</dd>
            <dt>Thời gian</dt><dd>{{ arc.start_date ? fmtDate(arc.start_date) : '—' }} đến {{ arc.end_date ? fmtDate(arc.end_date) : '—' }}</dd>
            <dt>Số văn bản / số tờ</dt><dd>{{ arc.item_count }} văn bản · {{ arc.sheets ?? '—' }} tờ<span v-if="arc.total_pages" class="faint"> ({{ arc.total_pages }} tờ theo mục lục)</span></dd>
            <dt>Vị trí lưu</dt><dd>{{ [arc.storage, arc.shelf, arc.box].filter(Boolean).join(' · ') || '—' }}</dd>
            <dt>Ghi chú</dt><dd>{{ arc.note || '—' }}</dd>
          </dl>
        </section>

        <section class="da-card">
          <h3>Mục lục văn bản ({{ (arc.items || []).length }})</h3>
          <DataTable :columns="itemCols" :rows="arc.items || []" :clickable="false" :pagination="false">
            <template #cell-symbol="{ row }">{{ row.symbol || row.label }}</template>
            <template #cell-date="{ row }">{{ fmtDate(row.date) }}</template>
            <template #cell-_actions="{ row }">
              <div v-if="arc.perm?.items" style="display: flex; gap: 2px">
                <BaseButton variant="ghost" size="sm" aria-label="Đưa lên" @click="moveItem(row.id, 'up')"><AppIcon name="arrowUp" :size="13" /></BaseButton>
                <BaseButton variant="ghost" size="sm" aria-label="Đưa xuống" @click="moveItem(row.id, 'down')"><AppIcon name="arrowDown" :size="13" /></BaseButton>
                <BaseButton variant="ghost" size="sm" @click="openItem(row)">Sửa tờ, ghi chú</BaseButton>
                <BaseButton variant="ghost" size="sm" aria-label="Bỏ khỏi mục lục" @click="delItem(row.id)"><AppIcon name="trash" :size="13" /></BaseButton>
              </div>
            </template>
          </DataTable>
        </section>

        <section v-if="(arc.loans || []).length" class="da-card">
          <h3>Lịch sử mượn – trả</h3>
          <div v-for="l in arc.loans" :key="l.id" class="da-loan">
            <span><b>{{ l.borrower_name }}</b> · {{ fmtDate(l.borrowed_at) }} → {{ fmtDate(l.due_date) }}<template v-if="l.returned_at"> · đã trả {{ fmtDate(l.returned_at) }}</template><template v-if="l.overdue"> · <b class="da-late">quá hạn</b></template>
              <span v-if="l.purpose" class="faint"> · {{ l.purpose }}</span><span v-if="l.return_note" class="faint"> · Khi trả: {{ l.return_note }}</span></span>
            <span v-if="!l.returned_at" style="display: inline-flex; gap: 6px">
              <BaseButton v-if="arc.perm?.manage" variant="ghost" size="sm" @click="remindLoan(l.id)">Nhắc trả</BaseButton>
              <BaseButton v-if="arc.perm?.give_back" variant="secondary" size="sm" @click="openReturn(l.id)">Nhận trả</BaseButton>
            </span>
          </div>
        </section>
        <AttachmentsPanel entity="doc_archive_file" :entity-id="arc.id" title="Tệp kèm hồ sơ" :can-upload="Boolean(arc.perm?.edit)" />
        <section class="da-card"><h3>Lịch sử thao tác</h3><ApprovalTimeline :items="arc.history || []" /></section>
      </div>
    </StateView>

    <BaseModal :open="addItemOpen" title="Thêm văn bản vào hồ sơ" width="620px" @close="addItemOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Loại sổ</label><NSelect v-model:value="itemForm.doc_kind" :options="[{ value: 'in', label: 'VB đến' }, { value: 'out', label: 'VB đi' }, { value: 'internal', label: 'VB nội bộ' }]" @update:value="() => { itemForm.doc_ids = []; searchDocs(''); }" /></div>
        <div class="field-group"><label>Năm</label><NInputNumber v-model:value="itemForm.year" :min="2000" :max="2100" clearable style="width: 100%" @update:value="() => searchDocs('')" /></div>
      </div>
      <div class="field-group"><label>Chọn văn bản (chọn được nhiều)</label><NSelect v-model:value="itemForm.doc_ids" multiple :options="docOpts" filterable remote @search="searchDocs" @focus="() => searchDocs('')" /></div>
      <div class="field-row">
        <div class="field-group"><label>Số tờ (mỗi văn bản)</label><NInputNumber v-model:value="itemForm.pages" :min="0" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Ghi chú</label><NInput v-model:value="itemForm.note" /></div>
      </div>
      <template #footer><BaseButton variant="ghost" @click="addItemOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!itemForm.doc_ids.length" @click="submitAddItem">Thêm{{ itemForm.doc_ids.length ? ` ${itemForm.doc_ids.length} văn bản` : '' }}</BaseButton></template>
    </BaseModal>

    <BaseModal :open="!!editingItem" title="Sửa số tờ, ghi chú" width="420px" @close="editingItem = null">
      <div class="field-group"><label>Số tờ</label><NInputNumber v-model:value="itemEdit.pages" :min="0" clearable style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="itemEdit.note" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="editingItem = null">Hủy</BaseButton><BaseButton variant="primary" @click="saveItem">Lưu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="editOpen" title="Sửa hồ sơ" width="720px" @close="editOpen = false">
      <ArchiveForm v-if="editOpen" :form="editForm" :meta="meta" :manage="!!arc?.perm?.manage" />
      <template #footer><BaseButton variant="ghost" @click="editOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!editForm.title?.trim()" @click="saveEdit">Lưu thay đổi</BaseButton></template>
    </BaseModal>

    <BaseModal :open="!!returnId" title="Nhận trả hồ sơ" width="420px" @close="returnId = null">
      <div class="field-group"><label>Ngày trả</label><NDatePicker v-model:formatted-value="returnForm.returned_at" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Tình trạng khi trả</label><NInput v-model:value="returnForm.note" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="returnId = null">Hủy</BaseButton><BaseButton variant="primary" @click="returnLoan">Nhận trả</BaseButton></template>
    </BaseModal>

    <BaseModal :open="submitModal" title="Nhận nộp lưu vào kho" width="440px" @close="submitModal = false">
      <div class="field-group"><label>Kho lưu trữ *</label><NInput v-model:value="subForm.storage" /></div>
      <div class="field-row"><div class="field-group"><label>Kệ</label><NInput v-model:value="subForm.shelf" /></div><div class="field-group"><label>Hộp</label><NInput v-model:value="subForm.box" /></div></div>
      <template #footer><BaseButton variant="ghost" @click="submitModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!subForm.storage.trim()" @click="doSubmit">Xác nhận nộp lưu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="lendModal" title="Cho mượn hồ sơ" width="440px" @close="lendModal = false">
      <div class="field-group"><label>Người mượn *</label><UserSelect v-model="lendForm.borrower_id" /></div>
      <div class="field-group"><label>Ngày mượn</label><NDatePicker v-model:formatted-value="lendForm.borrowed_at" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <div class="field-group"><label>Hạn trả</label><NDatePicker v-model:formatted-value="lendForm.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Mục đích</label><NInput v-model:value="lendForm.purpose" /></div>
      <template #footer><BaseButton variant="ghost" @click="lendModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!lendForm.borrower_id" @click="doLend">Cho mượn</BaseButton></template>
    </BaseModal>

    <ConfirmModal :open="reopenModal" title="Mở lại hồ sơ" reason-mode="required" ok-text="Mở lại" @close="reopenModal = false" @confirm="doReopen" />
    <ConfirmModal :open="delModal" title="Xóa hồ sơ rỗng" ok-text="Xóa" danger @close="delModal = false" @confirm="doDelete" />
    <DocsArchiveIndexPrint :open="printOpen" :arc="arc" @close="printOpen = false" />
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import ArchiveForm from './ArchiveForm.vue';
import { archiveBody, archiveForm } from './archiveForm';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import { ARCHIVE_STATUS, statusMeta } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DocsArchiveIndexPrint from './DocsArchiveIndexPrint.vue';

const route = useRoute();
const router = useRouter();
const toast = useToastStore();
const arc = ref(null);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');

const addItemOpen = ref(false);
const itemForm = reactive({ doc_kind: 'in', year: null, doc_ids: [], pages: null, note: '' });
const editingItem = ref(null);
const itemEdit = reactive({ pages: null, note: '' });
const editOpen = ref(false);
const editForm = reactive({});
const meta = ref(null);
const returnId = ref(null);
const returnForm = reactive({ returned_at: todayIso(), note: '' });
const docOpts = ref([]);
const submitModal = ref(false);
const subForm = reactive({ storage: '', shelf: '', box: '', note: '' });
const lendModal = ref(false);
const lendForm = reactive({ borrower_id: null, borrowed_at: todayIso(), due_date: todayIso(), purpose: '' });
const reopenModal = ref(false);
const delModal = ref(false);
const printOpen = ref(false);

const itemCols = [
  { key: 'stt', label: 'TT', width: 55 },
  { key: 'symbol', label: 'Số ký hiệu', width: 130 },
  { key: 'date', label: 'Ngày', width: 110 },
  { key: 'summary', label: 'Trích yếu', minWidth: 220 },
  { key: 'sheets', label: 'Tờ số', width: 80, align: 'right' },
  { key: 'pages', label: 'Số tờ', width: 75, align: 'right' },
  { key: 'note', label: 'Ghi chú', width: 130 },
  { key: '_actions', label: '', width: 230, sortable: false }
];
const steps = computed(() => {
  const s = arc.value?.status;
  return [
    { key: 'open', label: 'Đang lập', state: s === 'open' ? 'active' : 'done' },
    { key: 'closed', label: 'Đã đóng', state: s === 'closed' ? 'active' : s === 'submitted' ? 'done' : 'todo' },
    { key: 'submitted', label: 'Đã nộp lưu', state: s === 'submitted' ? 'done' : 'todo' }
  ];
});
const viewState = computed(() => (loading.value ? 'loading' : errStatus.value === 403 ? 'forbidden' : errStatus.value === 404 ? 'not-found' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errStatus.value = 0; errorMsg.value = '';
  try { arc.value = await docsApi.arcDetail(route.params.id); }
  catch (e) { errStatus.value = e.status || 0; errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function searchDocs(q) {
  const r = await docsApi.arcDocOptions({ kind: itemForm.doc_kind, q: q || '', year: itemForm.year || '' }).catch(() => []);
  docOpts.value = (Array.isArray(r) ? r : []).map((x) => ({ value: x.id, label: x.label }));
}
function openAdd() {
  Object.assign(itemForm, { doc_kind: 'in', year: null, doc_ids: [], pages: null, note: '' });
  addItemOpen.value = true;
  searchDocs('');
}
// Máy chủ nhận từng văn bản một: thêm lần lượt, dừng ở lỗi đầu tiên và báo rõ đã thêm được bao nhiêu.
async function submitAddItem() {
  let done = 0;
  try {
    for (const doc_id of itemForm.doc_ids) {
      await docsApi.arcAddItem(arc.value.id, { doc_kind: itemForm.doc_kind, doc_id, pages: itemForm.pages, note: itemForm.note });
      done += 1;
    }
    addItemOpen.value = false;
    toast.push(`Đã thêm ${done} văn bản.`, 'success');
  } catch (e) { toast.push(done ? `Đã thêm ${done}, dừng vì: ${e.message}` : e.message, 'error'); }
  load();
}
function openItem(row) {
  editingItem.value = row.id;
  Object.assign(itemEdit, { pages: row.item_pages ?? null, note: row.note || '' });
}
async function saveItem() { try { await docsApi.arcUpdateItem(arc.value.id, editingItem.value, { ...itemEdit }); editingItem.value = null; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function openEdit() {
  meta.value = meta.value || await docsApi.meta().catch(() => null);
  Object.assign(editForm, archiveForm(arc.value));
  editOpen.value = true;
}
async function saveEdit() { try { await docsApi.arcUpdate(arc.value.id, archiveBody(editForm)); editOpen.value = false; toast.push('Đã lưu hồ sơ.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
function openLend() {
  Object.assign(lendForm, { borrower_id: null, borrowed_at: todayIso(), due_date: todayIso(), purpose: '' });
  lendModal.value = true;
}
function openReturn(lid) {
  Object.assign(returnForm, { returned_at: todayIso(), note: '' });
  returnId.value = lid;
}
async function remindLoan(lid) { try { await docsApi.arcRemindLoan(arc.value.id, lid); toast.push('Đã gửi nhắc trả.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function moveItem(iid, dir) { try { await docsApi.arcMoveItem(arc.value.id, iid, dir); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function delItem(iid) { try { await docsApi.arcDeleteItem(arc.value.id, iid); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doClose() { try { await docsApi.arcClose(arc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doSubmit() { try { await docsApi.arcSubmit(arc.value.id, { ...subForm }); submitModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doLend() { try { await docsApi.arcLend(arc.value.id, { ...lendForm }); lendModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function returnLoan() { try { await docsApi.arcReturnLoan(arc.value.id, returnId.value, { ...returnForm }); returnId.value = null; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReopen(n) { try { await docsApi.arcReopen(arc.value.id, n); reopenModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doDelete() { try { await docsApi.arcDelete(arc.value.id); router.replace('/docs?tab=archive'); } catch (e) { toast.push(e.message, 'error'); } }
watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.da-banner { padding: 10px 14px; border-radius: var(--r-sm); background: var(--accent-soft); border: 1px solid var(--accent); font-size: 13px; }
.da-banner.late { background: var(--danger-soft); border-color: var(--danger-border); color: var(--danger); }
.da-late { color: var(--danger); }
.da-kv { display: grid; grid-template-columns: 150px 1fr; gap: 7px 12px; font-size: 13.5px; margin: 0; }
.da-kv dt { color: var(--ink-faint); }
.da-kv dd { margin: 0; }
.da-a { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.da-page { display: flex; flex-direction: column; gap: 14px; }
.da-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.da-head h1 { font-size: 21px; margin: 6px 0 3px; }
.da-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.da-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.da-card h3 { margin: 0 0 10px; font-size: 14.5px; }
.da-loan { display: flex; justify-content: space-between; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
</style>
