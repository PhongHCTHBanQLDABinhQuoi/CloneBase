<template>
  
    <div style="margin-bottom: 10px">
      <RouterLink to="/docs?tab=incoming" class="did-a"><AppIcon name="arrowLeft" :size="14" /><span>Văn bản đến</span></RouterLink>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="doc" class="did-page">
        <header class="did-head">
          <div>
            <div class="did-badges">
              <StatusChip v-if="doc.secrecy && doc.secrecy !== 'normal'" tone="danger"><AppIcon name="lock" :size="11" /> {{ secrecyLabel }}</StatusChip>
              <StatusChip :tone="statusMeta(DOC_IN_STATUS, doc.status).tone">{{ statusMeta(DOC_IN_STATUS, doc.status).label }}</StatusChip>
              <StatusChip v-if="doc.urgency && doc.urgency !== 'normal'" tone="review">{{ urgencyLabel }}</StatusChip>
              <StatusChip v-if="doc.overdue" tone="danger">Quá hạn</StatusChip>
            </div>
            <h1>Văn bản đến số {{ doc.number }}/{{ doc.year }}</h1>
            <div class="faint">{{ doc.symbol || 'Không số' }} · {{ doc.issuer }}</div>
          </div>
          <div class="did-actions">
            <BaseButton v-if="doc.perm?.submit" variant="primary" @click="submitModal = true">Trình lãnh đạo</BaseButton>
            <BaseButton v-if="doc.perm?.doDirect" variant="primary" @click="directModal = true">Cho bút phê</BaseButton>
            <BaseButton v-if="doc.perm?.deptOpinion" variant="primary" @click="openOpinion('dept')">Ý kiến phòng</BaseButton>
            <BaseButton v-if="doc.perm?.handlerOpinion" variant="secondary" @click="openOpinion('handler')">Đề xuất giải quyết</BaseButton>
            <BaseButton v-if="doc.perm?.complete" variant="primary" @click="completeModal = true">Hoàn thành</BaseButton>
            <BaseButton v-if="doc.perm?.edit" variant="secondary" @click="openEdit">Sửa</BaseButton>
            <BaseButton variant="secondary" @click="printDocx"><AppIcon name="fileDown" :size="14" /><span>Phiếu Word</span></BaseButton>
            <NDropdown v-if="moreOpts.length" :options="moreOpts" trigger="click" @select="onMore">
              <BaseButton variant="secondary" aria-label="Thao tác khác"><AppIcon name="more" :size="16" /></BaseButton>
            </NDropdown>
          </div>
        </header>

        <section class="did-card"><StepBar :steps="steps" /></section>

        <div class="did-grid">
          <div class="did-main">
            <section class="did-card">
              <h3>Thông tin văn bản</h3>
              <dl class="did-kv">
                <dt>Trích yếu</dt><dd><b>{{ doc.summary }}</b></dd>
                <dt>Số ký hiệu</dt><dd>{{ doc.symbol || '—' }}</dd>
                <dt>Ngày văn bản</dt><dd>{{ fmtDate(doc.doc_date) }}</dd>
                <dt>Ngày đến</dt><dd>{{ fmtDate(doc.received_date) }}</dd>
                <dt>Cơ quan ban hành</dt><dd>{{ doc.issuer || '—' }}</dd>
                <dt>Loại văn bản</dt><dd>{{ doc.type_name || doc.type_code || '—' }}</dd>
                <dt>Hạn xử lý</dt><dd :class="{ 'did-late': doc.overdue }">{{ fmtDate(doc.due_date) }}</dd>
                <dt>Ghi chú</dt><dd>{{ doc.note || '—' }}</dd>
              </dl>
            </section>

            <section v-if="doc.direction || doc.dept_note || doc.handler_note" class="did-card">
              <h3>Ý kiến chỉ đạo – phân công</h3>
              <div v-if="doc.direction" class="did-note"><b>Bút phê ({{ doc.directed_by_name || '' }}):</b> {{ doc.direction }}</div>
              <div v-if="doc.dept_note" class="did-note"><b>Ý kiến phòng:</b> {{ doc.dept_note }}</div>
              <div v-if="doc.handler_note" class="did-note"><b>Đề xuất giải quyết:</b> {{ doc.handler_note }}</div>
            </section>

            <section v-if="doc.result" class="did-card did-ok">
              <h3>Kết quả xử lý</h3>
              <div>{{ doc.result }}</div>
            </section>

            <DocLinksCard kind="in" :doc-id="doc.id" />
            <CommentsPanel entity="doc_incoming" :entity-id="doc.id" />
          </div>

          <aside class="did-side">
            <SecretNotice :doc="doc" :meta="meta" />
            <DocTagsCard kind="in" :doc-id="doc.id" />
            <DocArchiveCard kind="in" :doc-id="doc.id" />
            <SecureFilesCard v-if="doc.secrecy && doc.secrecy !== 'normal'" kind="in" :doc-id="doc.id" />
            <AttachmentsPanel v-else entity="doc_incoming" :entity-id="doc.id" :can-upload="Boolean(doc.perm?.upload)" />

            <section v-if="(doc.tasks || []).length" class="did-card">
              <h4>Công việc liên kết ({{ doc.tasks.length }})</h4>
              <div v-for="t in doc.tasks" :key="t.id" class="did-task">
                <RouterLink :to="`/tasks/${t.id}`" class="did-a">{{ t.title }}</RouterLink>
                <span class="faint">{{ t.progress || 0 }}%</span>
              </div>
            </section>

            <section class="did-card">
              <h4>Lịch sử xử lý</h4>
              <ApprovalTimeline :items="doc.history || []" />
            </section>
          </aside>
        </div>
      </div>
    </StateView>

    <!-- Modals -->
    <BaseModal :open="submitModal" title="Trình lãnh đạo chỉ đạo" width="440px" @close="submitModal = false">
      <div class="field-group"><label>Lãnh đạo *</label><UserSelect v-model="submitForm.leader_id" :only-ids="meta?.leaderIds || null" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú trình</label><NInput v-model:value="submitForm.note" type="textarea" :rows="3" /></div>
      <template #footer><BaseButton variant="ghost" @click="submitModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!submitForm.leader_id" @click="doSubmit">Trình</BaseButton></template>
    </BaseModal>

    <BaseModal :open="directModal" title="Cho bút phê & phân công" width="520px" @close="directModal = false">
      <div class="field-group"><label>Ý kiến chỉ đạo (bút phê) *</label><NInput v-model:value="dirForm.direction" type="textarea" :rows="3" /></div>
      <div class="field-row">
        <div class="field-group"><label>Chủ trì (phòng)</label><DeptSelect v-model="dirForm.main_dept_id" /></div>
        <div class="field-group"><label>Hoặc chủ trì (cá nhân)</label><UserSelect v-model="dirForm.main_user_id" /></div>
      </div>
      <div class="field-group"><label>Hạn xử lý</label><NDatePicker v-model:formatted-value="dirForm.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <div class="field-group"><label>Phối hợp (phòng)</label><DeptSelect v-model="dirForm.collab_dept_ids" multiple /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Để biết (cá nhân)</label><UserSelect v-model="dirForm.info_user_ids" multiple /></div>
      <template #footer><BaseButton variant="ghost" @click="directModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!dirForm.direction.trim()" @click="doDirect">Lưu bút phê</BaseButton></template>
    </BaseModal>

    <BaseModal :open="opinionModal" :title="opinionKind === 'dept' ? 'Ý kiến lãnh đạo phòng' : 'Đề xuất giải quyết'" width="460px" @close="opinionModal = false">
      <div class="field-group"><label>Nội dung *</label><NInput v-model:value="opForm.text" type="textarea" :rows="3" /></div>
      <template v-if="opinionKind === 'dept'">
        <div class="field-group"><label>Giao cá nhân giải quyết</label><UserSelect v-model="opForm.assignee_id" :department-id="doc?.main_dept_id" /></div>
        <div class="field-group" style="margin-bottom: 0"><label>Hạn</label><NDatePicker v-model:formatted-value="opForm.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      </template>
      <template #footer><BaseButton variant="ghost" @click="opinionModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!opForm.text.trim()" @click="doOpinion">Lưu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="editModal" title="Sửa thông tin vào sổ văn bản đến" width="600px" @close="editModal = false">
      <div class="field-row">
        <div class="field-group"><label>Ngày đến *</label><NDatePicker v-model:formatted-value="editForm.received_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
        <div class="field-group"><label>Ngày văn bản</label><NDatePicker v-model:formatted-value="editForm.doc_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Số ký hiệu</label><NInput v-model:value="editForm.symbol" /></div>
        <div class="field-group"><label>Cơ quan ban hành *</label><NInput v-model:value="editForm.issuer" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Loại văn bản</label><NSelect v-model:value="editForm.type_code" :options="typeOpts" filterable /></div>
        <div class="field-group"><label>Hạn xử lý</label><NDatePicker v-model:formatted-value="editForm.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="editForm.summary" type="textarea" :rows="2" /></div>
      <div class="field-row">
        <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="editForm.urgency" :options="urgencyOpts" /></div>
        <div class="field-group"><label>Độ mật</label><NSelect v-model:value="editForm.secrecy" :options="secrecyOpts" /></div>
      </div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="editForm.note" type="textarea" :rows="2" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="editModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!editForm.issuer.trim() || !editForm.summary.trim()" @click="doEdit">Lưu thay đổi</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="forwardModal" title="Chuyển văn bản để biết" width="480px" @close="forwardModal = false">
      <div v-if="doc?.secrecy === 'normal'" class="field-group"><label>Phòng ban</label><DeptSelect v-model="fwdForm.dept_ids" multiple /></div>
      <div v-else class="faint" style="margin-bottom: 10px">Văn bản mật: chỉ chuyển được cho từng cá nhân cụ thể.</div>
      <div class="field-group"><label>Cá nhân</label><UserSelect v-model="fwdForm.user_ids" multiple /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="fwdForm.note" type="textarea" :rows="2" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="forwardModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!fwdForm.user_ids.length && !fwdForm.dept_ids.length" @click="doForward">Chuyển</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="viewersModal" title="Người được chỉ định xem văn bản mật" width="440px" @close="viewersModal = false">
      <div class="field-group" style="margin-bottom: 0"><label>Chọn người được xem</label><UserSelect v-model="viewerIds" multiple /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="viewersModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" @click="doViewers">Lưu danh sách</BaseButton>
      </template>
    </BaseModal>

    <ConfirmModal :open="completeModal" title="Hoàn thành xử lý văn bản" reason-mode="required" reason-label="Kết quả xử lý" ok-text="Hoàn thành" @close="completeModal = false" @confirm="doComplete" />
    <ConfirmModal :open="archiveModal" title="Lưu văn bản (chỉ để biết)" reason-mode="optional" reason-label="Ghi chú" ok-text="Lưu" @close="archiveModal = false" @confirm="doArchive" />
    <ConfirmModal :open="reopenModal" title="Mở lại văn bản" reason-mode="required" reason-label="Lý do mở lại" ok-text="Mở lại" @close="reopenModal = false" @confirm="doReopen" />
    <ConfirmModal :open="delModal" title="Xóa văn bản khỏi sổ" message="Số đến sẽ không được cấp lại." reason-mode="required" reason-label="Lý do xóa" ok-text="Xóa" danger @close="delModal = false" @confirm="doDelete" />
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NDatePicker, NDropdown, NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDate } from '@/utils/format';
import { DOC_IN_STATUS, statusMeta } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import DocLinksCard from './DocLinksCard.vue';
import DocTagsCard from './DocTagsCard.vue';
import DocArchiveCard from './DocArchiveCard.vue';
import SecretNotice from './SecretNotice.vue';
import SecureFilesCard from './SecureFilesCard.vue';

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const meta = ref(null);
const doc = ref(null);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');

const submitModal = ref(false);
const submitForm = reactive({ leader_id: null, note: '' });
const directModal = ref(false);
const dirForm = reactive({ direction: '', mode: 'assign', main_dept_id: null, main_user_id: null, due_date: null, collab_dept_ids: [], info_user_ids: [] });
const opinionModal = ref(false);
const opinionKind = ref('dept');
const opForm = reactive({ text: '', assignee_id: null, due_date: null });
const completeModal = ref(false);
const archiveModal = ref(false);
const reopenModal = ref(false);
const delModal = ref(false);
const editModal = ref(false);
const editForm = reactive({ received_date: '', doc_date: null, symbol: '', issuer: '', type_code: '', due_date: null, summary: '', urgency: 'normal', secrecy: 'normal', note: '' });
const forwardModal = ref(false);
const fwdForm = reactive({ user_ids: [], dept_ids: [], note: '' });
const viewersModal = ref(false);
const viewerIds = ref([]);

const secrecyLabel = computed(() => meta.value?.secrecy?.[doc.value?.secrecy] || doc.value?.secrecy || '');
const urgencyLabel = computed(() => meta.value?.urgency?.[doc.value?.urgency] || doc.value?.urgency || '');
const typeOpts = computed(() => (meta.value?.types || []).map((t) => ({ value: t.code, label: t.name })));
const urgencyOpts = computed(() => Object.entries(meta.value?.urgency || { normal: 'Thường' }).map(([value, label]) => ({ value, label })));
const secrecyOpts = computed(() => Object.entries(meta.value?.secrecy || { normal: 'Thường' }).map(([value, label]) => ({ value, label })));

const ORDER = ['registered', 'pending_direction', 'processing', 'done'];
const steps = computed(() => {
  const st = doc.value?.status;
  if (st === 'archived') return [{ key: 'reg', label: 'Vào sổ', state: 'done' }, { key: 'arc', label: 'Lưu (để biết)', state: 'done' }];
  const idx = ORDER.indexOf(st);
  return [
    { key: 'reg', label: 'Vào sổ', state: idx >= 0 ? 'done' : 'todo' },
    { key: 'sub', label: 'Trình', state: idx >= 1 ? 'done' : idx === 0 ? 'active' : 'todo' },
    { key: 'dir', label: 'Chỉ đạo', state: idx >= 2 ? 'done' : idx === 1 ? 'active' : 'todo' },
    { key: 'pro', label: 'Xử lý', state: idx >= 3 ? 'done' : idx === 2 ? 'active' : 'todo' },
    { key: 'done', label: 'Hoàn thành', state: st === 'done' ? 'done' : 'todo' }
  ];
});

const moreOpts = computed(() => {
  const p = doc.value?.perm || {};
  const opts = [{ label: 'Soạn VB đi trả lời', key: 'reply' }, { label: 'Sao chép liên kết', key: 'copy' }];
  if (p.forward) opts.push({ label: 'Chuyển để biết', key: 'forward' });
  if (p.viewers) opts.push({ label: 'Người xem VB mật', key: 'viewers' });
  if (p.archive) opts.push({ label: 'Lưu (để biết)', key: 'archive' });
  if (p.reopen) opts.push({ label: 'Mở lại', key: 'reopen' });
  if (p.remove) opts.push({ label: 'Xóa khỏi sổ', key: 'delete' });
  return opts;
});

const viewState = computed(() => (loading.value ? 'loading' : errStatus.value === 403 ? 'forbidden' : errStatus.value === 404 ? 'not-found' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errStatus.value = 0; errorMsg.value = '';
  try {
    const [m, d] = await Promise.all([docsApi.meta().catch(() => null), docsApi.inDetail(route.params.id)]);
    meta.value = m; doc.value = d;
    submitForm.leader_id = m?.directorId || null;
  } catch (e) { errStatus.value = e.status || 0; errorMsg.value = e.message || 'Không tải được văn bản.'; }
  finally { loading.value = false; }
}

async function doSubmit() {
  try { await docsApi.inSubmit(doc.value.id, { ...submitForm }); submitModal.value = false; toast.push('Đã trình lãnh đạo.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doDirect() {
  try {
    const r = await docsApi.inDirect(doc.value.id, { ...dirForm });
    directModal.value = false;
    toast.push(r?.task_id ? `Đã lưu bút phê và tạo công việc #${r.task_id}.` : 'Đã lưu bút phê.', 'success');
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
function openOpinion(kind) { opinionKind.value = kind; opForm.text = ''; opForm.assignee_id = null; opForm.due_date = null; opinionModal.value = true; }
async function doOpinion() {
  try { await docsApi.inOpinion(doc.value.id, { kind: opinionKind.value, ...opForm }); opinionModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doComplete(result) {
  try { await docsApi.inComplete(doc.value.id, { result }); completeModal.value = false; toast.push('Đã hoàn thành xử lý.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doArchive(note) { try { await docsApi.inArchive(doc.value.id, { note }); archiveModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReopen(note) { try { await docsApi.inReopen(doc.value.id, note); reopenModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doDelete(reason) { try { await docsApi.inDelete(doc.value.id, reason); router.replace('/docs?tab=incoming'); } catch (e) { toast.push(e.message, 'error'); } }
function openEdit() {
  const d = doc.value;
  Object.assign(editForm, {
    received_date: d.received_date || '',
    doc_date: d.doc_date || null,
    symbol: d.symbol || '',
    issuer: d.issuer || '',
    type_code: d.type_code || '',
    due_date: d.due_date || null,
    summary: d.summary || '',
    urgency: d.urgency || 'normal',
    secrecy: d.secrecy || 'normal',
    note: d.note || ''
  });
  editModal.value = true;
}
async function doEdit() {
  try { await docsApi.inUpdate(doc.value.id, { ...editForm }); editModal.value = false; toast.push('Đã lưu thay đổi.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doForward() {
  try { await docsApi.inForward(doc.value.id, { ...fwdForm }); forwardModal.value = false; toast.push('Đã chuyển văn bản để biết.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doViewers() {
  try { await docsApi.inViewers(doc.value.id, viewerIds.value); viewersModal.value = false; toast.push('Đã cập nhật người xem văn bản mật.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function printDocx() { try { await docsApi.inPrintDocx(doc.value.id); } catch (e) { toast.push(e.message, 'error'); } }
async function onMore(k) {
  if (k === 'archive') archiveModal.value = true;
  else if (k === 'forward') { fwdForm.user_ids = []; fwdForm.dept_ids = []; fwdForm.note = ''; forwardModal.value = true; }
  else if (k === 'viewers') { viewerIds.value = (doc.value.viewers || []).map((v) => v.user_id || v.id || v); viewersModal.value = true; }
  else if (k === 'reopen') reopenModal.value = true;
  else if (k === 'delete') delModal.value = true;
  else if (k === 'reply') router.push({ path: '/docs', query: { tab: 'outgoing', new: '1', reply: doc.value.id } });
  else if (k === 'copy') { const ok = await copyToClipboard(window.location.href); toast.push(ok ? 'Đã sao chép liên kết.' : 'Lỗi sao chép.', ok ? 'success' : 'error'); }
}
watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.did-a { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.did-page { display: flex; flex-direction: column; gap: 14px; }
.did-head { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap; align-items: flex-start; }
.did-head h1 { font-size: 21px; margin: 6px 0 3px; }
.did-badges { display: flex; gap: 6px; flex-wrap: wrap; }
.did-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.did-grid { display: grid; grid-template-columns: minmax(0, 1fr) 310px; gap: 16px; align-items: start; }
.did-main, .did-side { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.did-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.did-card h3 { margin: 0 0 10px; font-size: 14.5px; }
.did-card h4 { margin: 0 0 10px; font-size: 13.5px; }
.did-ok { background: var(--ok-soft); border-color: var(--ok-border); }
.did-kv { display: grid; grid-template-columns: 140px 1fr; gap: 7px 12px; font-size: 13.5px; margin: 0; }
.did-kv dt { color: var(--ink-faint); }
.did-kv dd { margin: 0; }
.did-note { padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 8px; font-size: 13px; }
.did-late { color: var(--danger); font-weight: 600; }
.did-task { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
@media (max-width: 920px) { .did-grid { grid-template-columns: 1fr; } }
</style>
