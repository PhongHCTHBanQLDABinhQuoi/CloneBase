<template>
  <AppShell>
    <div style="margin-bottom: 10px">
      <RouterLink to="/docs?tab=outgoing" class="dod-a"><AppIcon name="arrowLeft" :size="14" /><span>Văn bản đi</span></RouterLink>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="doc" class="dod-page">
        <header class="dod-head">
          <div>
            <div class="dod-badges">
              <StatusChip :tone="statusMeta(DOC_OUT_STATUS, doc.status).tone">{{ statusMeta(DOC_OUT_STATUS, doc.status).label }}</StatusChip>
              <StatusChip v-if="doc.secrecy && doc.secrecy !== 'normal'" tone="danger">{{ doc.secrecy }}</StatusChip>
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
            <BaseButton v-if="doc.perm?.return_back" variant="secondary" @click="returnModal = true">Trả lại</BaseButton>
            <BaseButton v-if="doc.perm?.withdraw" variant="ghost" @click="doWithdraw">Rút lại</BaseButton>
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
                <dt>Ký hiệu dự kiến</dt><dd class="mono">{{ doc.symbol || doc.preview_symbol || '—' }}</dd>
                <dt>Ngày ban hành</dt><dd>{{ fmtDate(doc.issued_date) }}</dd>
                <dt>Phòng soạn</dt><dd>{{ doc.dept_name || '—' }}</dd>
                <dt>Người soạn</dt><dd>{{ doc.drafter_name || '—' }}</dd>
                <dt>Hình thức ký</dt><dd>{{ doc.sign_mode || '—' }}</dd>
                <dt>Nơi nhận</dt><dd>{{ doc.recipients || '—' }}</dd>
                <dt>Số bản</dt><dd>{{ doc.copies || '—' }}</dd>
              </dl>
            </section>
            <DocLinksCard kind="out" :doc-id="doc.id" />
            <CommentsPanel entity="doc_outgoing" :entity-id="doc.id" />
          </div>

          <aside class="dod-side">
            <AttachmentsPanel entity="doc_outgoing_signed" :entity-id="doc.id" title="Bản đã ký (phát hành)" :can-upload="Boolean(doc.perm?.upload_signed)" />
            <AttachmentsPanel entity="doc_outgoing" :entity-id="doc.id" title="Tệp dự thảo & kèm theo" :can-upload="Boolean(doc.perm?.upload_draft)" />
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

    <BaseModal :open="issueModal" title="Phát hành văn bản đi" width="460px" @close="issueModal = false">
      <div class="field-group"><label>Ngày ban hành</label><NDatePicker v-model:formatted-value="issueForm.issued_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <div class="field-group"><label>Số bản</label><NInputNumber v-model:value="issueForm.copies" :min="1" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Nơi nhận</label><NInput v-model:value="issueForm.recipients" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="issueModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="doIssue">Phát hành</BaseButton></template>
    </BaseModal>
  </AppShell>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NDatePicker, NInput, NInputNumber } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import { DOC_OUT_STATUS, statusMeta } from '@/utils/status';
import AppShell from '@/components/layout/AppShell.vue';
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

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const doc = ref(null);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');

const reviewModal = ref(false);
const signModal = ref(false);
const returnModal = ref(false);
const numberModal = ref(false);
const issueModal = ref(false);
const delModal = ref(false);
const issueForm = reactive({ issued_date: todayIso(), copies: 1, recipients: '' });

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
    doc.value = await docsApi.outDetail(route.params.id);
    issueForm.recipients = doc.value?.recipients || '';
    issueForm.copies = doc.value?.copies || 1;
  } catch (e) { errStatus.value = e.status || 0; errorMsg.value = e.message || 'Không tải được văn bản.'; }
  finally { loading.value = false; }
}
async function doSubmit() { try { await docsApi.outSubmit(doc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doWithdraw() { try { await docsApi.outWithdraw(doc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReview(note) { try { await docsApi.outReview(doc.value.id, note); reviewModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doSign(note) { try { await docsApi.outSign(doc.value.id, { note }); signModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReturn(reason) { try { await docsApi.outReturn(doc.value.id, reason); returnModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doNumber() { try { const r = await docsApi.outNumber(doc.value.id, issueForm.issued_date); numberModal.value = false; toast.push(`Đã cấp số ${r?.symbol || ''}.`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doIssue() { try { await docsApi.outIssue(doc.value.id, { ...issueForm }); issueModal.value = false; toast.push('Đã phát hành văn bản.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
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
@media (max-width: 920px) { .dod-grid { grid-template-columns: 1fr; } }
</style>
