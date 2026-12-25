<template>
  
    <div style="margin-bottom: 10px">
      <RouterLink to="/docs?tab=outgoing" class="dod-a"><AppIcon name="arrowLeft" :size="14" /><span>Văn bản đi</span></RouterLink>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="doc" class="dod-page">
        <header class="dod-head">
          <div>
            <div class="dod-badges">
              <StatusChip :tone="statusMeta(DOC_OUT_STATUS, doc.status).tone">{{ statusMeta(DOC_OUT_STATUS, doc.status).label }}</StatusChip>
              <StatusChip v-if="doc.secrecy && doc.secrecy !== 'normal'" tone="danger">{{ secrecyLabel }}</StatusChip>
            </div>
            <h1>{{ doc.symbol || 'Chưa cấp số' }}</h1>
            <div class="faint">{{ doc.type_name }} · {{ doc.dept_name }}</div>
          </div>
          <div class="dod-actions">
            <BaseButton v-if="doc.perm?.submit" variant="primary" @click="doSubmit">Trình ký</BaseButton>
            <BaseButton v-if="doc.perm?.review" variant="primary" @click="reviewModal = true">Ký nháy</BaseButton>
            <BaseButton v-if="doc.perm?.sign" variant="primary" @click="signModal = true">Ký duyệt</BaseButton>
            <BaseButton v-if="doc.perm?.number" variant="primary" @click="numberModal = true">Cấp số</BaseButton>
            <BaseButton v-if="doc.perm?.issue" variant="primary" @click="issueModal = true">Phát hành</BaseButton>
            <BaseButton v-if="doc.perm?.edit" variant="secondary" @click="openEdit">Sửa</BaseButton>
            <BaseButton v-if="doc.perm?.amend" variant="secondary" @click="openAmend">Sửa sau ban hành</BaseButton>
            <BaseButton v-if="doc.perm?.return_back" variant="secondary" @click="returnModal = true">Trả lại</BaseButton>
            <BaseButton v-if="doc.perm?.withdraw" variant="ghost" @click="doWithdraw">Rút lại</BaseButton>
            <BaseButton variant="ghost" @click="copyLink">Sao chép liên kết</BaseButton>
            <BaseButton variant="secondary" @click="printDocx"><AppIcon name="fileDown" :size="14" /><span>Word</span></BaseButton>
            <BaseButton v-if="doc.perm?.remove" variant="danger" @click="delModal = true">Xóa</BaseButton>
          </div>
        </header>

        <div v-if="doc.status === 'returned'" class="dod-warn">
          <b>Bị trả lại:</b> {{ doc.return_reason || '—' }}
        </div>

        <section class="dod-card"><StepBar :steps="steps" /></section>

        <div class="dod-grid">
          <div class="dod-main">
            <section class="dod-card">
              <h3>Thông tin dự thảo / văn bản</h3>
              <dl class="dod-kv">
                <dt>Trích yếu</dt><dd><b>{{ doc.summary }}</b></dd>
                <dt>Ký hiệu dự kiến</dt><dd class="mono">{{ doc.symbol || previewSymbol || '—' }}</dd>
                <dt>Ngày ban hành</dt><dd>{{ fmtDate(doc.issued_date) }}</dd>
                <dt>Phòng soạn</dt><dd>{{ doc.dept_name || '—' }}</dd>
                <dt>Người soạn</dt><dd>{{ doc.drafter_name || '—' }}</dd>
                <dt>Hình thức ký</dt><dd>{{ signModeLabel }}</dd>
                <dt>Nơi nhận</dt><dd>{{ doc.recipients || '—' }}</dd>
                <dt>Số bản</dt><dd>{{ doc.copies || '—' }}</dd>
                <template v-if="doc.reply_to"><dt>Trả lời VB đến</dt><dd><RouterLink v-if="doc.reply_to.can_view" :to="`/docs/incoming/${doc.reply_to.id}`" class="dod-a">{{ doc.reply_to.symbol || `Số ${doc.reply_to.number}/${doc.reply_to.year}` }}</RouterLink><span v-else class="faint">Một văn bản đến (không có quyền xem)</span></dd></template>
              </dl>
            </section>

            <section v-if="(doc.versions || []).length" class="dod-card">
              <h3>Lịch sử sửa đổi sau ban hành ({{ doc.versions.length }})</h3>
              <div v-for="(ver, vi) in doc.versions" :key="ver.id || vi" class="dod-ver">
                <div class="dod-ver-head">
                  <b>Lần {{ ver.version || (doc.versions.length - vi) }}</b>
                  <span class="faint">{{ ver.user_name }} · {{ fmtDateTime(ver.created_at) }}</span>
                </div>
                <div class="faint" style="margin-bottom: 4px">Lý do: {{ ver.reason }}</div>
                <div v-if="(ver.changes || []).length" class="table-wrap">
                  <table class="dod-ver-tbl">
                    <thead><tr><th>Trường</th><th>Trước</th><th>Sau</th></tr></thead>
                    <tbody>
                      <tr v-for="(ch, ci) in ver.changes" :key="ci">
                        <td>{{ ch.label }}</td><td>{{ ch.before ?? '—' }}</td><td><b>{{ ch.after ?? '—' }}</b></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            <DocLinksCard kind="out" :doc-id="doc.id" />
            <CommentsPanel entity="doc_outgoing" :entity-id="doc.id" />
          </div>

          <aside class="dod-side">
            <SecretNotice :doc="doc" :meta="meta" />
            <DocTagsCard kind="out" :doc-id="doc.id" />
            <DocArchiveCard kind="out" :doc-id="doc.id" :can-add="doc.status === 'issued'" />
            <DocsOutgoingEsignSends :doc="doc" @changed="load" />
            <AttachmentsPanel entity="doc_outgoing_signed" :entity-id="doc.id" title="Bản đã ký (phát hành)" :can-upload="Boolean(doc.perm?.upload_signed)" @change="refresh" />
            <AttachmentsPanel entity="doc_outgoing" :entity-id="doc.id" title="Tệp dự thảo & kèm theo" :can-upload="Boolean(doc.perm?.upload_draft)" @change="refresh" />
            <section class="dod-card">
              <h4>Lịch sử xử lý</h4>
              <ApprovalTimeline :items="doc.history || []" />
            </section>
          </aside>
        </div>
      </div>
    </StateView>

    <ConfirmModal :open="reviewModal" title="Ký nháy dự thảo" reason-mode="optional" reason-label="Ý kiến" ok-text="Ký nháy" @close="reviewModal = false" @confirm="doReview" />
    <ConfirmModal :open="signModal" title="Ký duyệt văn bản" reason-mode="optional" reason-label="Ý kiến" ok-text="Ký duyệt" @close="signModal = false" @confirm="doSign" />
    <ConfirmModal :open="returnModal" title="Trả lại người soạn" reason-mode="required" reason-label="Lý do trả lại" ok-text="Trả lại" danger @close="returnModal = false" @confirm="doReturn" />
    <ConfirmModal :open="delModal" title="Xóa dự thảo" message="Bạn có chắc muốn xóa dự thảo văn bản đi này?" ok-text="Xóa" danger @close="delModal = false" @confirm="doDelete" />

    <BaseModal :open="numberModal" title="Cấp số văn bản" width="400px" @close="numberModal = false">
      <div class="field-group" style="margin-bottom: 0"><label>Ngày ban hành</label><NDatePicker v-model:formatted-value="issueForm.issued_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <template #footer><BaseButton variant="ghost" @click="numberModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="doNumber">Cấp số</BaseButton></template>
    </BaseModal>

    <BaseModal :open="editModal" :title="doc?.perm?.edit_full ? 'Sửa dự thảo văn bản đi' : 'Sửa nơi nhận, số bản'" width="580px" @close="editModal = false">
      <template v-if="doc?.perm?.edit_full">
        <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="editForm.summary" type="textarea" :rows="2" /></div>
        <div class="field-row">
          <div class="field-group"><label>Hình thức ký</label><NSelect v-model:value="editForm.sign_mode" :options="signModeOpts" /></div>
          <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="editForm.urgency" :options="urgencyOpts" /></div>
        </div>
      </template>
      <div class="field-row">
        <div class="field-group"><label>Số bản</label><NInputNumber v-model:value="editForm.copies" :min="1" style="width: 100%" /></div>
        <div class="field-group" v-if="doc?.perm?.edit_full"><label>Độ mật</label><NSelect v-model:value="editForm.secrecy" :options="secrecyOpts" /></div>
      </div>
      <div class="field-group"><label>Nơi nhận</label><NInput v-model:value="editForm.recipients" type="textarea" :rows="2" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="editForm.note" type="textarea" :rows="2" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="editModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="doc?.perm?.edit_full && !editForm.summary.trim()" @click="doEdit">Lưu thay đổi</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="amendModal" title="Sửa đổi sau ban hành (giữ nguyên số)" width="580px" @close="amendModal = false">
      <div class="field-group"><label>Lý do sửa đổi *</label><NInput v-model:value="amendForm.reason" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="amendForm.summary" type="textarea" :rows="2" /></div>
      <div class="field-row">
        <div class="field-group"><label>Ngày ban hành *</label><NDatePicker v-model:formatted-value="amendForm.issued_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
        <div class="field-group"><label>Số bản</label><NInputNumber v-model:value="amendForm.copies" :min="1" style="width: 100%" /></div>
      </div>
      <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="amendForm.urgency" :options="urgencyOpts" /></div>
      <div class="field-group"><label>Nơi nhận</label><NInput v-model:value="amendForm.recipients" type="textarea" :rows="2" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="amendForm.note" type="textarea" :rows="2" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="amendModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!amendForm.reason.trim() || !amendForm.summary.trim() || !amendForm.issued_date" @click="doAmend">Lưu sửa đổi</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="issueModal" title="Phát hành văn bản đi" width="460px" @close="issueModal = false">
      <div v-if="!doc?.signed_count" class="dod-warn" style="margin-bottom: 10px">
        Chưa có bản đã ký ở mục "Bản đã ký (phát hành)" — hãy tải tệp trước khi phát hành.
      </div>
      <div class="field-group"><label>Ngày ban hành</label><NDatePicker v-model:formatted-value="issueForm.issued_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <div class="field-group"><label>Số bản</label><NInputNumber v-model:value="issueForm.copies" :min="1" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Nơi nhận</label><NInput v-model:value="issueForm.recipients" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="issueModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!doc?.signed_count" @click="doIssue">Phát hành</BaseButton></template>
    </BaseModal>
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDate, fmtDateTime, todayIso } from '@/utils/format';
import { DOC_OUT_STATUS, statusMeta } from '@/utils/status';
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
import DocLinksCard from './DocLinksCard.vue';
import DocTagsCard from './DocTagsCard.vue';
import DocArchiveCard from './DocArchiveCard.vue';
import SecretNotice from './SecretNotice.vue';
import DocsOutgoingEsignSends from './DocsOutgoingEsignSends.vue';

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const meta = ref(null);
const doc = ref(null);
const previewSymbol = ref('');
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');

const reviewModal = ref(false);
const signModal = ref(false);
const returnModal = ref(false);
const numberModal = ref(false);
const issueModal = ref(false);
const editModal = ref(false);
const amendModal = ref(false);
const delModal = ref(false);
const issueForm = reactive({ issued_date: todayIso(), copies: 1, recipients: '' });
const editForm = reactive({ summary: '', sign_mode: 'gd', urgency: 'normal', secrecy: 'normal', copies: 1, recipients: '', note: '' });
const amendForm = reactive({ reason: '', summary: '', issued_date: todayIso(), copies: 1, urgency: 'normal', recipients: '', note: '' });

const secrecyLabel = computed(() => meta.value?.secrecy?.[doc.value?.secrecy] || doc.value?.secrecy || '');
const signModeLabel = computed(() => meta.value?.signModes?.[doc.value?.sign_mode] || doc.value?.sign_mode || '—');
const signModeOpts = computed(() => Object.entries(meta.value?.signModes || { gd: 'Giám đốc ký' }).map(([value, label]) => ({ value, label })));
const urgencyOpts = computed(() => Object.entries(meta.value?.urgency || { normal: 'Thường' }).map(([value, label]) => ({ value, label })));
const secrecyOpts = computed(() => Object.entries(meta.value?.secrecy || { normal: 'Thường' }).map(([value, label]) => ({ value, label })));

const ORDER = ['draft', 'reviewing', 'signing', 'signed', 'issued'];
const steps = computed(() => {
  const idx = ORDER.indexOf(doc.value?.status);
  return [
    { key: 'draft', label: 'Dự thảo', state: idx >= 0 ? 'done' : 'active' },
    { key: 'reviewing', label: 'Ký nháy', state: idx >= 2 ? 'done' : idx === 1 ? 'active' : 'todo' },
    { key: 'signing', label: 'Ký duyệt', state: idx >= 3 ? 'done' : idx === 2 ? 'active' : 'todo' },
    { key: 'signed', label: 'Cấp số', state: idx >= 4 ? 'done' : idx === 3 ? 'active' : 'todo' },
    { key: 'issued', label: 'Phát hành', state: doc.value?.status === 'issued' ? 'done' : 'todo' }
  ];
});
const viewState = computed(() => (loading.value ? 'loading' : errStatus.value === 403 ? 'forbidden' : errStatus.value === 404 ? 'not-found' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errStatus.value = 0; errorMsg.value = '';
  try {
    const [m, d] = await Promise.all([docsApi.meta().catch(() => null), docsApi.outDetail(route.params.id)]);
    meta.value = m;
    doc.value = d;
    issueForm.recipients = d?.recipients || '';
    issueForm.copies = d?.copies || 1;
    issueForm.issued_date = d?.issued_date || todayIso();
    previewSymbol.value = '';
    if (d && !d.symbol) {
      docsApi.outPreviewSymbol({ type_code: d.type_code, dept_id: d.dept_id, secrecy: d.secrecy })
        .then((r) => { previewSymbol.value = r?.symbol || ''; })
        .catch(() => {});
    }
  } catch (e) { errStatus.value = e.status || 0; errorMsg.value = e.message || 'Không tải được văn bản.'; }
  finally { loading.value = false; }
}
// Sau khi tải/xóa tệp: cập nhật số tệp (mở khóa "Phát hành") mà không dựng lại cả trang.
async function refresh() { try { doc.value = await docsApi.outDetail(doc.value.id); } catch (e) { toast.push(e.message, 'error'); } }
async function doSubmit() { try { await docsApi.outSubmit(doc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doWithdraw() { try { await docsApi.outWithdraw(doc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReview(note) { try { await docsApi.outReview(doc.value.id, note); reviewModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doSign(note) { try { await docsApi.outSign(doc.value.id, { note }); signModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReturn(reason) { try { await docsApi.outReturn(doc.value.id, reason); returnModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doNumber() { try { const r = await docsApi.outNumber(doc.value.id, issueForm.issued_date); numberModal.value = false; toast.push(`Đã cấp số ${r?.symbol || ''}.`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doIssue() { try { await docsApi.outIssue(doc.value.id, { ...issueForm }); issueModal.value = false; toast.push('Đã phát hành văn bản.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
function openEdit() {
  const d = doc.value;
  Object.assign(editForm, {
    summary: d.summary || '',
    sign_mode: d.sign_mode || 'gd',
    urgency: d.urgency || 'normal',
    secrecy: d.secrecy || 'normal',
    copies: d.copies || 1,
    recipients: d.recipients || '',
    note: d.note || ''
  });
  editModal.value = true;
}
async function doEdit() {
  const body = doc.value?.perm?.edit_full
    ? { ...editForm }
    : { copies: editForm.copies, recipients: editForm.recipients, note: editForm.note };
  try { await docsApi.outUpdate(doc.value.id, body); editModal.value = false; toast.push('Đã lưu thay đổi.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
function openAmend() {
  const d = doc.value;
  Object.assign(amendForm, {
    reason: '',
    summary: d.summary || '',
    issued_date: d.issued_date || todayIso(),
    copies: d.copies || 1,
    urgency: d.urgency || 'normal',
    recipients: d.recipients || '',
    note: d.note || ''
  });
  amendModal.value = true;
}
async function doAmend() {
  try { const r = await docsApi.outAmend(doc.value.id, { ...amendForm }); amendModal.value = false; toast.push(`Đã lưu sửa đổi sau ban hành (lần ${r?.version || ''}).`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function copyLink() {
  const ok = await copyToClipboard(window.location.href);
  toast.push(ok ? 'Đã sao chép liên kết.' : 'Không sao chép được.', ok ? 'success' : 'error');
}
async function doDelete() { try { await docsApi.outDelete(doc.value.id); router.replace('/docs?tab=outgoing'); } catch (e) { toast.push(e.message, 'error'); } }
async function printDocx() { try { await docsApi.outPrintDocx(doc.value.id); } catch (e) { toast.push(e.message, 'error'); } }
watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.dod-a { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.dod-page { display: flex; flex-direction: column; gap: 14px; }
.dod-head { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
.dod-head h1 { font-size: 21px; margin: 6px 0 3px; }
.dod-badges, .dod-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.dod-warn { padding: 10px 14px; border-radius: var(--r-sm); background: var(--danger-soft); border: 1px solid var(--danger-border); color: var(--danger); font-size: 13px; }
.dod-grid { display: grid; grid-template-columns: minmax(0, 1fr) 310px; gap: 16px; align-items: start; }
.dod-main, .dod-side { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.dod-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.dod-card h3 { margin: 0 0 10px; font-size: 14.5px; }
.dod-card h4 { margin: 0 0 10px; font-size: 13.5px; }
.dod-kv { display: grid; grid-template-columns: 140px 1fr; gap: 7px 12px; font-size: 13.5px; margin: 0; }
.dod-kv dt { color: var(--ink-faint); }
.dod-kv dd { margin: 0; }
.dod-ver { padding: 8px 0; border-bottom: 1px solid var(--border); }
.dod-ver:last-child { border-bottom: 0; }
.dod-ver-head { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 2px; font-size: 13px; }
.dod-ver-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.dod-ver-tbl th, .dod-ver-tbl td { border: 1px solid var(--border); padding: 4px 6px; text-align: left; }
@media (max-width: 920px) { .dod-grid { grid-template-columns: 1fr; } }
</style>
