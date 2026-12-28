<template>
  
    <div style="margin-bottom: 10px">
      <RouterLink to="/docs?tab=internal" class="din-a"><AppIcon name="arrowLeft" :size="14" /><span>Văn bản nội bộ</span></RouterLink>
    </div>
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="doc" class="din-page">
        <header class="din-head">
          <div>
            <StatusChip :tone="statusMeta(INT_STATUS, doc.status).tone">{{ statusMeta(INT_STATUS, doc.status).label }}</StatusChip>
            <h1>{{ doc.symbol || 'Chưa cấp số' }}</h1>
            <div class="faint">{{ doc.book_name }} · {{ doc.dept_name }}</div>
          </div>
          <div class="din-actions">
            <BaseButton v-if="doc.perm?.confirm" variant="primary" @click="doConfirm">Xác nhận đã đọc</BaseButton>
            <BaseButton v-if="doc.perm?.submit" variant="primary" @click="doSubmit">Trình ban hành</BaseButton>
            <BaseButton v-if="doc.perm?.issue" variant="primary" @click="issueModal = true">Cấp số &amp; ban hành</BaseButton>
            <BaseButton v-if="doc.perm?.edit" variant="secondary" @click="openEdit">Sửa</BaseButton>
            <BaseButton v-if="doc.perm?.amend" variant="secondary" @click="openAmend">Sửa sau ban hành</BaseButton>
            <BaseButton v-if="doc.perm?.return_back" variant="secondary" @click="returnModal = true">Trả lại</BaseButton>
            <BaseButton v-if="doc.perm?.track" variant="secondary" @click="openReads">Tình hình đọc</BaseButton>
            <BaseButton v-if="doc.perm?.remove" variant="danger" @click="delModal = true">Xóa</BaseButton>
          </div>
        </header>
        <div v-if="doc.status === 'returned'" class="din-warn"><b>Bị trả lại:</b> {{ doc.return_reason || '—' }}</div>
        <div v-if="doc.perm?.confirm" class="din-note" role="status">Văn bản được gửi đến bạn — cần xác nhận đã đọc{{ doc.read_deadline ? ` trước ${fmtDate(doc.read_deadline)}` : '' }}.</div>
        <section class="din-card"><StepBar :steps="steps" /></section>
        <div class="din-grid">
          <div class="din-main">
            <section class="din-card">
              <h3>{{ doc.summary }}</h3>
              <div v-if="doc.content" class="din-pre">{{ doc.content }}</div>
            </section>
            <section class="din-card">
              <h3>Thông tin văn bản</h3>
              <dl class="din-kv">
                <dt>Sổ – loại</dt><dd>{{ doc.book_name }} · {{ doc.type_name }}</dd>
                <dt>Ngày ban hành</dt><dd>{{ doc.issued_date ? fmtDate(doc.issued_date) : '—' }}</dd>
                <dt>Đơn vị soạn</dt><dd>{{ doc.dept_name || '—' }}</dd>
                <dt>Người soạn</dt><dd>{{ doc.drafter_name || '—' }}</dd>
                <dt>Người ký</dt><dd>{{ doc.signer_name || '—' }}</dd>
                <dt>Độ khẩn</dt><dd>{{ meta?.urgency?.[doc.urgency] || '—' }}</dd>
                <dt>Hiệu lực</dt><dd>{{ doc.effective_date ? fmtDate(doc.effective_date) : '—' }}{{ doc.expiry_date ? ` đến ${fmtDate(doc.expiry_date)}` : '' }}</dd>
                <dt>Hạn đọc</dt><dd>{{ doc.read_deadline ? fmtDate(doc.read_deadline) : '—' }}</dd>
                <dt>Phiên bản</dt><dd>{{ doc.version || 1 }}</dd>
                <dt>Phòng nhận</dt><dd>{{ (doc.recipient_dept_ids || []).map((i) => dir.deptName(i)).join(', ') || '—' }}</dd>
                <dt>Cá nhân nhận</dt><dd>{{ (doc.recipient_user_ids || []).map((i) => dir.userName(i)).join(', ') || '—' }}</dd>
                <dt>Ghi chú</dt><dd>{{ doc.note || '—' }}</dd>
              </dl>
            </section>
            <section v-if="(doc.versions || []).length" class="din-card">
              <h3>Lịch sử sửa đổi sau ban hành ({{ doc.versions.length }})</h3>
              <div v-for="(ver, vi) in doc.versions" :key="ver.id || vi" class="din-ver">
                <div class="din-ver-head">
                  <b>Lần {{ ver.version || (doc.versions.length - vi) }}</b>
                  <span class="faint">{{ ver.user_name }} · {{ fmtDateTime(ver.created_at) }}</span>
                </div>
                <div class="faint">Lý do: {{ ver.reason }}</div>
                <div v-if="(ver.changes || []).length" class="table-wrap">
                  <table class="din-tbl">
                    <thead><tr><th>Trường</th><th>Trước</th><th>Sau</th></tr></thead>
                    <tbody><tr v-for="(ch, ci) in ver.changes" :key="ci"><td>{{ ch.label }}</td><td>{{ ch.before || '—' }}</td><td><b>{{ ch.after || '—' }}</b></td></tr></tbody>
                  </table>
                </div>
              </div>
            </section>
            <DocLinksCard kind="internal" :doc-id="doc.id" />
            <CommentsPanel entity="doc_internal" :entity-id="doc.id" />
          </div>
          <aside class="din-side">
            <DocTagsCard kind="internal" :doc-id="doc.id" />
            <DocArchiveCard kind="internal" :doc-id="doc.id" :can-add="doc.status === 'issued'" />
            <AttachmentsPanel entity="doc_internal" :entity-id="doc.id" :can-upload="Boolean(doc.perm?.upload)" />
            <section class="din-card"><h4>Lịch sử</h4><ApprovalTimeline :items="doc.history || []" /></section>
          </aside>
        </div>
      </div>
    </StateView>
    <BaseModal :open="issueModal" title="Cấp số & ban hành văn bản nội bộ" width="400px" @close="issueModal = false">
      <div class="field-group" style="margin-bottom: 0"><label>Ngày ban hành *</label><NDatePicker v-model:formatted-value="issueDate" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <template #footer><BaseButton variant="ghost" @click="issueModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="doIssue">Ban hành</BaseButton></template>
    </BaseModal>

    <BaseModal :open="editModal" title="Sửa văn bản nội bộ" width="760px" @close="editModal = false">
      <InternalForm v-if="editModal" :form="editForm" :meta="meta" :books="books" :locked="!!doc?.number" />
      <CustomFieldInputs v-if="editModal" v-model="editForm.custom" :fields="fieldsFor(meta, 'internal', editForm.type_code)" />
      <template #footer><BaseButton variant="ghost" @click="editModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!editForm.summary?.trim()" @click="doEdit">Lưu thay đổi</BaseButton></template>
    </BaseModal>

    <BaseModal :open="amendModal" title="Sửa đổi sau ban hành" width="560px" @close="amendModal = false">
      <div class="field-group"><label>Lý do sửa đổi *</label><NInput v-model:value="amendForm.reason" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="amendForm.summary" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Nội dung</label><NInput v-model:value="amendForm.content" type="textarea" :rows="4" /></div>
      <div class="field-row">
        <div class="field-group"><label>Người ký</label><UserSelect v-model="amendForm.signer_id" /></div>
        <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="amendForm.urgency" :options="opts(meta?.urgency)" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Hạn đọc</label><NDatePicker v-model:formatted-value="amendForm.read_deadline" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Ngày có hiệu lực</label><NDatePicker v-model:formatted-value="amendForm.effective_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Phòng nhận</label><DeptSelect v-model="amendForm.recipient_dept_ids" multiple /></div>
        <div class="field-group"><label>Cá nhân nhận</label><UserSelect v-model="amendForm.recipient_user_ids" multiple /></div>
      </div>
      <div class="field-group"><label>Tệp bổ sung</label><input type="file" multiple aria-label="Tệp bổ sung" @change="onPickFiles" /></div>
      <div style="display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 10px">
        <NCheckbox v-model:checked="amendForm.notify">Thông báo cho người nhận</NCheckbox>
        <NCheckbox v-model:checked="amendForm.reconfirm">Yêu cầu xác nhận lại đã đọc</NCheckbox>
      </div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="amendForm.note" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="amendModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!amendForm.reason.trim() || !amendForm.summary.trim()" @click="doAmend">Lưu sửa đổi</BaseButton></template>
    </BaseModal>

    <ConfirmModal :open="returnModal" title="Trả lại văn bản nội bộ" reason-mode="required" ok-text="Trả lại" danger @close="returnModal = false" @confirm="doReturn" />
    <ConfirmModal :open="delModal" title="Xóa dự thảo" ok-text="Xóa" danger @close="delModal = false" @confirm="doDelete" />
    <BaseModal :open="readsOpen" title="Tình hình đọc văn bản" width="760px" @close="readsOpen = false">
      <div v-if="reads">
        <p style="margin-top: 0">
          Đã đọc: <b>{{ reads.read }}/{{ reads.total }}</b> ({{ pct(reads.read) }}%)
          <template v-if="reads.require_confirm"> · Đã xác nhận: <b>{{ reads.confirmed }}/{{ reads.total }}</b> ({{ pct(reads.confirmed) }}%)</template>
          <template v-if="reads.read_deadline"> · Hạn đọc {{ fmtDate(reads.read_deadline) }}</template>
        </p>
        <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px">
          <button v-for="g in readGroups" :key="g.key" type="button" :class="['din-chip', { active: readFilter === g.key }]" :aria-pressed="readFilter === g.key" @click="readFilter = g.key">{{ g.label }} ({{ g.rows.length }})</button>
          <BaseButton variant="secondary" size="sm" style="margin-left: auto" @click="doRemind">Nhắc chưa đọc</BaseButton>
        </div>
        <DataTable :columns="readCols" :rows="shownReads" row-key="user_id" :clickable="false" :pagination="false">
          <template #cell-read_at="{ row }">{{ row.read_at ? fmtDateTime(row.read_at) : '—' }}</template>
          <template #cell-confirmed_at="{ row }">{{ row.confirmed_at ? fmtDateTime(row.confirmed_at) : '—' }}</template>
          <template #cell-remind_count="{ row }">{{ row.remind_count || 0 }}</template>
        </DataTable>
      </div>
    </BaseModal>

</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { api } from '@/api/client';
import { useDirectoryStore } from '@/stores/directory';
import StepBar from '@/components/shared/StepBar.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import InternalForm from './InternalForm.vue';
import CustomFieldInputs from './CustomFieldInputs.vue';
import { fieldsFor, opts } from './docsFields';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime, todayIso } from '@/utils/format';
import { DOC_INT_STATUS, statusMeta } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import DocLinksCard from './DocLinksCard.vue';
import DocTagsCard from './DocTagsCard.vue';
import DocArchiveCard from './DocArchiveCard.vue';

// Máy chủ dùng mã 'pending' cho trạng thái chờ cấp số, ban hành.
const INT_STATUS = DOC_INT_STATUS;
const route = useRoute();
const router = useRouter();
const toast = useToastStore();
const doc = ref(null);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');
const returnModal = ref(false);
const delModal = ref(false);
const issueModal = ref(false);
const issueDate = ref(todayIso());
const editModal = ref(false);
const editForm = reactive({ summary: '' });
const amendModal = ref(false);
const amendForm = reactive({ reason: '', summary: '', content: '', note: '', notify: true, reconfirm: false, signer_id: null, urgency: 'normal', read_deadline: null, effective_date: null, recipient_dept_ids: [], recipient_user_ids: [], file_ids: [] });
const dir = useDirectoryStore();
const meta = ref(null);
const books = ref([]);
const readFilter = ref('all');
const readGroups = computed(() => {
  const all = reads.value?.items || [];
  return [
    { key: 'all', label: 'Tất cả', rows: all },
    { key: 'unread', label: 'Chưa đọc', rows: all.filter((x) => !x.read_at) },
    { key: 'read', label: 'Đã đọc', rows: all.filter((x) => x.read_at) },
    { key: 'unconfirmed', label: 'Chưa xác nhận', rows: all.filter((x) => !x.confirmed_at) },
    { key: 'confirmed', label: 'Đã xác nhận', rows: all.filter((x) => x.confirmed_at) }
  ];
});
const shownReads = computed(() => readGroups.value.find((g) => g.key === readFilter.value)?.rows || []);
const pct = (n) => (reads.value?.total ? Math.round((n * 100) / reads.value.total) : 0);
const steps = computed(() => {
  const st = doc.value?.status;
  const at = st === 'issued' ? 2 : st === 'pending' ? 1 : 0;
  const allRead = st === 'issued' && doc.value?.rec_total > 0 && (doc.value.require_confirm ? doc.value.rec_confirmed : doc.value.rec_read) >= doc.value.rec_total;
  return [
    { key: 'draft', label: 'Dự thảo', state: at > 0 ? 'done' : 'active' },
    { key: 'pending', label: 'Chờ ban hành', state: at > 1 ? 'done' : at === 1 ? 'active' : 'todo' },
    { key: 'issued', label: 'Đã ban hành', state: at === 2 ? 'done' : 'todo' },
    { key: 'read', label: 'Đọc / xác nhận', state: allRead ? 'done' : at === 2 ? 'active' : 'todo' }
  ];
});
async function onPickFiles(e) {
  if (!e.target.files?.length) return;
  try { amendForm.file_ids = ((await api.upload(e.target.files)) || []).map((x) => x.id); } catch (err) { toast.push(err.message, 'error'); }
}
const readsOpen = ref(false);
const reads = ref(null);
const readCols = [
  { key: 'full_name', label: 'Nhân sự', minWidth: 160 },
  { key: 'department_name', label: 'Phòng', width: 140 },
  { key: 'read_at', label: 'Đọc lúc', width: 130 },
  { key: 'confirmed_at', label: 'Xác nhận', width: 130 },
  { key: 'remind_count', label: 'Số lần nhắc', width: 100, align: 'center' }
];
const viewState = computed(() => (loading.value ? 'loading' : errStatus.value === 403 ? 'forbidden' : errStatus.value === 404 ? 'not-found' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errStatus.value = 0; errorMsg.value = '';
  dir.load();
  try {
    const [m, b, d] = await Promise.all([docsApi.meta().catch(() => null), docsApi.intBooks().catch(() => []), docsApi.intDetail(route.params.id)]);
    meta.value = m;
    books.value = Array.isArray(b) ? b : [];
    doc.value = d;
  }
  catch (e) { errStatus.value = e.status || 0; errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function doConfirm() { try { await docsApi.intConfirm(doc.value.id); toast.push('Đã xác nhận đã đọc.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doSubmit() { try { await docsApi.intSubmit(doc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doIssue() { try { await docsApi.intIssue(doc.value.id, issueDate.value || todayIso()); issueModal.value = false; toast.push('Đã cấp số và ban hành.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
function openEdit() {
  const d = doc.value;
  Object.assign(editForm, {
    book_id: d.book_id, type_code: d.type_code, dept_id: d.dept_id, summary: d.summary || '', content: d.content || '', signer_id: d.signer_id || null,
    urgency: d.urgency || 'normal', read_deadline: d.read_deadline || null, effective_date: d.effective_date || null, expiry_date: d.expiry_date || null,
    recipient_dept_ids: [...(d.recipient_dept_ids || [])], recipient_user_ids: [...(d.recipient_user_ids || [])], require_confirm: !!d.require_confirm,
    note: d.note || '', custom: { ...(d.custom || {}) }
  });
  editModal.value = true;
}
async function doEdit() {
  try { await docsApi.intUpdate(doc.value.id, { ...editForm }); editModal.value = false; toast.push('Đã lưu thay đổi.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
function openAmend() {
  const d = doc.value;
  Object.assign(amendForm, {
    reason: '', summary: d.summary || '', content: d.content || '', note: d.note || '', notify: true, reconfirm: false, signer_id: d.signer_id || null,
    urgency: d.urgency || 'normal', read_deadline: d.read_deadline || null, effective_date: d.effective_date || null,
    recipient_dept_ids: [...(d.recipient_dept_ids || [])], recipient_user_ids: [...(d.recipient_user_ids || [])], file_ids: []
  });
  amendModal.value = true;
}
async function doAmend() {
  try { await docsApi.intAmend(doc.value.id, { ...amendForm }); amendModal.value = false; toast.push('Đã lưu sửa đổi sau ban hành.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doReturn(r) { try { await docsApi.intReturn(doc.value.id, r); returnModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doDelete() { try { await docsApi.intDelete(doc.value.id); router.replace('/docs?tab=internal'); } catch (e) { toast.push(e.message, 'error'); } }
async function openReads() { readFilter.value = 'all'; readsOpen.value = true; reads.value = await docsApi.intReads(doc.value.id).catch(() => null); }
async function doRemind() { try { const r = await docsApi.intRemind(doc.value.id); toast.push(`Đã nhắc ${r?.count || 0} người.`, 'success'); } catch (e) { toast.push(e.message, 'error'); } }
watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.din-warn { padding: 10px 14px; border-radius: var(--r-sm); background: var(--danger-soft); border: 1px solid var(--danger-border); color: var(--danger); font-size: 13px; }
.din-note { padding: 10px 14px; border-radius: var(--r-sm); background: var(--accent-soft); border: 1px solid var(--accent); font-size: 13px; }
.din-kv { display: grid; grid-template-columns: 140px 1fr; gap: 7px 12px; font-size: 13.5px; margin: 0; }
.din-kv dt { color: var(--ink-faint); }
.din-kv dd { margin: 0; }
.din-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.din-tbl th, .din-tbl td { border: 1px solid var(--border); padding: 4px 6px; text-align: left; }
.din-chip { padding: 4px 10px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); font-size: 12.5px; }
.din-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); font-weight: 600; }
.din-a { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.din-page { display: flex; flex-direction: column; gap: 14px; }
.din-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.din-head h1 { font-size: 21px; margin: 6px 0 3px; }
.din-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.din-grid { display: grid; grid-template-columns: minmax(0, 1fr) 310px; gap: 16px; }
.din-main, .din-side { display: flex; flex-direction: column; gap: 14px; }
.din-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.din-card h3 { margin: 0 0 8px; font-size: 15px; }
.din-card h4 { margin: 0 0 8px; font-size: 13.5px; }
.din-pre { white-space: pre-wrap; font-size: 13.5px; }
.din-ver { padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.din-ver:last-child { border-bottom: 0; }
.din-ver-head { display: flex; justify-content: space-between; gap: 8px; }
@media (max-width: 920px) { .din-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
