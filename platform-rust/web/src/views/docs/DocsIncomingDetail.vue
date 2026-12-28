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
            <BaseButton v-if="doc.perm?.complete" variant="primary" @click="openComplete">Hoàn thành</BaseButton>
            <BaseButton v-if="doc.perm?.edit" variant="secondary" @click="openEdit">Sửa</BaseButton>
            <BaseButton variant="secondary" @click="printOpen = true"><AppIcon name="printer" :size="14" /><span>In phiếu</span></BaseButton>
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
                <dt>Nguồn nhận</dt><dd>{{ meta?.channels?.[doc.channel] || '—' }}</dd>
                <dt>Số trang</dt><dd>{{ doc.pages || '—' }}</dd>
                <template v-if="doc.effective_date || doc.expiry_date"><dt>Hiệu lực</dt><dd>{{ fmtDate(doc.effective_date) }} → {{ fmtDate(doc.expiry_date) }}</dd></template>
                <dt>Loại văn bản</dt><dd>{{ doc.type_name || doc.type_code || '—' }}</dd>
                <dt>Hạn xử lý</dt><dd :class="{ 'did-late': doc.overdue }">{{ fmtDate(doc.due_date) }}</dd>
                <dt>Ghi chú</dt><dd>{{ doc.note || '—' }}</dd>
              </dl>
            </section>

            <section v-if="doc.leader_name || doc.direction || doc.dept_note || doc.handler_note || doc.assignees?.length" class="did-card">
              <h3>Ý kiến chỉ đạo – phân công</h3>
              <div v-if="doc.leader_name" class="did-note">
                <b>Trình lãnh đạo:</b> {{ doc.leader_name }}<template v-if="doc.submitted_at"> · {{ fmtDateTime(doc.submitted_at) }}</template>
                <div v-if="doc.submit_note">Ghi chú trình: {{ doc.submit_note }}</div>
              </div>
              <div v-if="doc.direction" class="did-note"><b>Bút phê ({{ doc.directed_by_name || '' }}<template v-if="doc.directed_at"> · {{ fmtDateTime(doc.directed_at) }}</template>):</b> {{ doc.direction }}</div>
              <dl v-if="assigneeGroups.length" class="did-kv did-assign">
                <template v-for="g in assigneeGroups" :key="g.role"><dt>{{ g.label }}</dt><dd>{{ g.names }}</dd></template>
              </dl>
              <div v-if="doc.dept_note" class="did-note"><b>Ý kiến phòng:</b> {{ doc.dept_note }}</div>
              <div v-if="doc.handler_note" class="did-note"><b>Đề xuất giải quyết:</b> {{ doc.handler_note }}</div>
            </section>

            <section v-if="mainTaskDone && doc.status === 'processing'" class="did-card did-ok" role="status">
              Công việc liên kết đã hoàn thành nhưng văn bản còn đang xử lý — hãy xác nhận kết quả.
            </section>

            <section v-if="(doc.tasks || []).length" class="did-card">
              <h3>Tiến độ xử lý (công việc liên kết)</h3>
              <div class="did-tasks">
                <table>
                  <thead><tr><th>Công việc</th><th>Người nhận</th><th>Hạn</th><th>Tiến độ</th><th>Trạng thái</th></tr></thead>
                  <tbody>
                    <tr v-for="t in doc.tasks" :key="t.id">
                      <td :class="{ 'did-sub': t.parent_id }"><RouterLink :to="`/tasks/${t.id}`" class="did-a">{{ t.title }}</RouterLink></td>
                      <td>{{ t.assignee_name || '—' }}</td>
                      <td class="tabular">{{ fmtDate(t.due_date) }}</td>
                      <td class="tabular">{{ t.progress || 0 }}%</td>
                      <td><StatusChip :tone="statusMeta(TASK_STATUS, t.status).tone">{{ statusMeta(TASK_STATUS, t.status).label }}</StatusChip></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section v-if="doc.result || doc.reply_outgoing || doc.replies?.length" class="did-card did-ok">
              <h3>Kết quả xử lý</h3>
              <div v-if="doc.result">{{ doc.result }}</div>
              <div v-if="doc.completed_at" class="faint">Hoàn thành lúc {{ fmtDateTime(doc.completed_at) }}</div>
              <ul v-if="replyList.length" class="did-replies">
                <li v-for="o in replyList" :key="o.id">
                  <template v-if="o.can_view === false">Đã có văn bản trả lời (bạn không được xem).</template>
                  <RouterLink v-else :to="`/docs/outgoing/${o.id}`" class="did-a">Văn bản trả lời: {{ o.symbol || 'chưa cấp số' }} — {{ o.summary }}</RouterLink>
                </li>
              </ul>
            </section>

            <DocLinksCard kind="in" :doc-id="doc.id" />
            <CommentsPanel entity="doc_incoming" :entity-id="doc.id" />
          </div>

          <aside class="did-side">
            <SecretNotice :doc="doc" :meta="meta" />
            <DocTagsCard kind="in" :doc-id="doc.id" />
            <DocArchiveCard kind="in" :doc-id="doc.id" />
            <SecureFilesCard v-if="doc.secrecy && doc.secrecy !== 'normal'" kind="in" :doc-id="doc.id" :can-edit="Boolean(doc.perm?.edit)" />
            <AttachmentsPanel v-else entity="doc_incoming" :entity-id="doc.id" :can-upload="Boolean(doc.perm?.upload)" />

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

    <BaseModal :open="directModal" title="Cho bút phê & phân công" width="560px" @close="directModal = false">
      <div class="field-group"><label>Ý kiến chỉ đạo (bút phê) *</label><NInput v-model:value="dirForm.direction" type="textarea" :rows="3" /></div>
      <NRadioGroup v-model:value="dirForm.mode" style="margin-bottom: 10px" aria-label="Hình thức">
        <NRadio value="assign">Giao xử lý</NRadio>
        <NRadio value="info">Chỉ để biết</NRadio>
      </NRadioGroup>
      <template v-if="dirForm.mode === 'assign'">
        <div class="field-row">
          <div class="field-group"><label>Chủ trì (phòng)</label><DeptSelect v-model="dirForm.main_dept_id" /></div>
          <div class="field-group"><label>Hoặc chủ trì (cá nhân)</label><UserSelect v-model="dirForm.main_user_id" /></div>
        </div>
        <div class="field-group"><label>Hạn xử lý</label><NDatePicker v-model:formatted-value="dirForm.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-row">
          <div class="field-group"><label>Phối hợp (phòng)</label><DeptSelect v-model="dirForm.collab_dept_ids" multiple /></div>
          <div class="field-group"><label>Phối hợp (cá nhân)</label><UserSelect v-model="dirForm.collab_user_ids" multiple /></div>
        </div>
      </template>
      <div class="field-row">
        <div class="field-group"><label>Để biết (phòng)</label><DeptSelect v-model="dirForm.info_dept_ids" multiple /></div>
        <div class="field-group"><label>Để biết (cá nhân)</label><UserSelect v-model="dirForm.info_user_ids" multiple /></div>
      </div>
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

    <BaseModal :open="editModal" title="Sửa thông tin vào sổ văn bản đến" width="720px" @close="editModal = false">
      <IncomingForm v-if="editModal" :form="editForm" :meta="meta" />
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

    <BaseModal :open="completeModal" title="Hoàn thành xử lý văn bản" width="520px" @close="completeModal = false">
      <div v-if="openTasks.length" class="did-note did-warn" role="alert">Còn {{ openTasks.length }} công việc liên kết chưa xong: {{ openTasks.map((t) => t.title).join('; ') }}.</div>
      <div class="field-group"><label>Kết quả xử lý *</label><NInput v-model:value="doneForm.result" type="textarea" :rows="3" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Văn bản đi trả lời (nếu có)</label><NSelect v-model:value="doneForm.reply_outgoing_id" :options="outOpts" filterable clearable placeholder="Chọn văn bản đi..." /></div>
      <template #footer><BaseButton variant="ghost" @click="completeModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!doneForm.result.trim()" @click="doComplete">Hoàn thành</BaseButton></template>
    </BaseModal>
    <IncomingPrint :open="printOpen" :doc="doc" @close="printOpen = false" />
    <ConfirmModal :open="archiveModal" title="Lưu văn bản (chỉ để biết)" reason-mode="optional" reason-label="Ghi chú" ok-text="Lưu" @close="archiveModal = false" @confirm="doArchive" />
    <ConfirmModal :open="reopenModal" title="Mở lại văn bản" reason-mode="required" reason-label="Lý do mở lại" ok-text="Mở lại" @close="reopenModal = false" @confirm="doReopen" />
    <ConfirmModal :open="delModal" title="Xóa văn bản khỏi sổ" message="Số đến sẽ không được cấp lại." reason-mode="required" reason-label="Lý do xóa" ok-text="Xóa" danger @close="delModal = false" @confirm="doDelete" />
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NDatePicker, NDropdown, NInput, NRadio, NRadioGroup, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDate, fmtDateTime } from '@/utils/format';
import { DOC_IN_STATUS, TASK_STATUS, statusMeta } from '@/utils/status';
import IncomingForm from './IncomingForm.vue';
import IncomingPrint from './IncomingPrint.vue';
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
const dirForm = reactive({ direction: '', mode: 'assign', main_dept_id: null, main_user_id: null, due_date: null, collab_dept_ids: [], collab_user_ids: [], info_dept_ids: [], info_user_ids: [] });
const printOpen = ref(false);
const outOpts = ref([]);
const doneForm = reactive({ result: '', reply_outgoing_id: null });
const opinionModal = ref(false);
const opinionKind = ref('dept');
const opForm = reactive({ text: '', assignee_id: null, due_date: null });
const completeModal = ref(false);
const archiveModal = ref(false);
const reopenModal = ref(false);
const delModal = ref(false);
const editModal = ref(false);
const editForm = reactive({ received_date: '', channel: null, doc_date: null, symbol: '', issuer: '', type_code: '', pages: null, due_date: null, summary: '', urgency: 'normal', secrecy: 'normal', note: '', effective_date: null, expiry_date: null, viewer_ids: [], secret_until: null, secret_marks: [] });
const forwardModal = ref(false);
const fwdForm = reactive({ user_ids: [], dept_ids: [], note: '' });
const viewersModal = ref(false);
const viewerIds = ref([]);

const secrecyLabel = computed(() => meta.value?.secrecy?.[doc.value?.secrecy] || doc.value?.secrecy || '');
const urgencyLabel = computed(() => meta.value?.urgency?.[doc.value?.urgency] || doc.value?.urgency || '');
const ROLE_LABEL = { main: 'Chủ trì', collab: 'Phối hợp', handler: 'Người giải quyết', info: 'Để biết' };
const assigneeGroups = computed(() => Object.entries(ROLE_LABEL)
  .map(([role, label]) => ({ role, label, names: (doc.value?.assignees || []).filter((a) => a.role === role).map((a) => [a.dept_name, a.user_name].filter(Boolean).join(' – ')).join('; ') }))
  .filter((g) => g.names));
const openTasks = computed(() => (doc.value?.tasks || []).filter((t) => !['done', 'cancelled'].includes(t.status)));
const mainTaskDone = computed(() => (doc.value?.tasks || []).some((t) => !t.parent_id && t.status === 'done'));
const replyList = computed(() => {
  const list = [...(doc.value?.replies || [])];
  const linked = doc.value?.reply_outgoing;
  if (linked && !list.some((x) => x.id === linked.id)) list.push(linked);
  return list;
});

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
    // Mở từ thẻ duyệt nhanh trên điện thoại.
    if (route.query.act === 'direct' && d.perm?.doDirect) directModal.value = true;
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
async function openComplete() {
  Object.assign(doneForm, { result: '', reply_outgoing_id: doc.value.replies?.[0]?.id || null });
  completeModal.value = true;
  try {
    const list = await docsApi.outOptions('');
    outOpts.value = (Array.isArray(list) ? list : []).map((x) => ({ value: x.id, label: x.label || `${x.symbol || 'chưa cấp số'} – ${x.summary || ''}` }));
  } catch { outOpts.value = []; }
}
async function doComplete() {
  try { await docsApi.inComplete(doc.value.id, { ...doneForm }); completeModal.value = false; toast.push('Đã hoàn thành xử lý.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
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
    channel: d.channel || null,
    pages: d.pages || null,
    effective_date: d.effective_date || null,
    expiry_date: d.expiry_date || null,
    viewer_ids: [...(d.viewers || [])],
    secret_until: d.secret_until || null,
    secret_marks: [...(d.secret_marks || [])],
    summary: d.summary || '',
    urgency: d.urgency || 'normal',
    secrecy: d.secrecy || 'normal',
    note: d.note || ''
  });
  editModal.value = true;
}
async function doEdit() {
  try { const body = { ...editForm };
    // Không gửi ô trống để khỏi xóa nhầm giá trị máy chủ tự tính.
    if (!body.channel) delete body.channel;
    if (body.secrecy === 'normal') { delete body.viewer_ids; delete body.secret_until; delete body.secret_marks; }
    await docsApi.inUpdate(doc.value.id, body); editModal.value = false; toast.push('Đã lưu thay đổi.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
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
.did-assign { margin-bottom: 8px; }
.did-warn { background: var(--warn-soft); color: var(--warn); }
.did-tasks { overflow-x: auto; }
.did-tasks table { width: 100%; border-collapse: collapse; font-size: 13px; }
.did-tasks th, .did-tasks td { text-align: left; padding: 5px 8px 5px 0; border-bottom: 1px solid var(--border); }
.did-sub { padding-left: 18px !important; }
.did-replies { margin: 6px 0 0; padding-left: 18px; }
.did-late { color: var(--danger); font-weight: 600; }
.did-task { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
@media (max-width: 920px) { .did-grid { grid-template-columns: 1fr; } }
</style>
