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
        <div class="din-grid">
          <div class="din-main">
            <section class="din-card">
              <h3>{{ doc.summary }}</h3>
              <div v-if="doc.content" class="din-pre">{{ doc.content }}</div>
            </section>
            <section v-if="(doc.versions || []).length" class="din-card">
              <h3>Lịch sử sửa đổi sau ban hành ({{ doc.versions.length }})</h3>
              <div v-for="(ver, vi) in doc.versions" :key="ver.id || vi" class="din-ver">
                <div class="din-ver-head">
                  <b>Lần {{ ver.version || (doc.versions.length - vi) }}</b>
                  <span class="faint">{{ ver.user_name }} · {{ fmtDateTime(ver.created_at) }}</span>
                </div>
                <div class="faint">Lý do: {{ ver.reason }}</div>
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

    <BaseModal :open="editModal" title="Sửa văn bản nội bộ" width="560px" @close="editModal = false">
      <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="editForm.summary" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Nội dung</label><NInput v-model:value="editForm.content" type="textarea" :rows="5" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="editForm.note" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="editModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!editForm.summary.trim()" @click="doEdit">Lưu thay đổi</BaseButton></template>
    </BaseModal>

    <BaseModal :open="amendModal" title="Sửa đổi sau ban hành" width="560px" @close="amendModal = false">
      <div class="field-group"><label>Lý do sửa đổi *</label><NInput v-model:value="amendForm.reason" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="amendForm.summary" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Nội dung</label><NInput v-model:value="amendForm.content" type="textarea" :rows="4" /></div>
      <div style="display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 10px">
        <NCheckbox v-model:checked="amendForm.notify">Thông báo cho người nhận</NCheckbox>
        <NCheckbox v-model:checked="amendForm.reconfirm">Yêu cầu xác nhận lại đã đọc</NCheckbox>
      </div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="amendForm.note" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="amendModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!amendForm.reason.trim() || !amendForm.summary.trim()" @click="doAmend">Lưu sửa đổi</BaseButton></template>
    </BaseModal>

    <ConfirmModal :open="returnModal" title="Trả lại văn bản nội bộ" reason-mode="required" ok-text="Trả lại" danger @close="returnModal = false" @confirm="doReturn" />
    <ConfirmModal :open="delModal" title="Xóa dự thảo" ok-text="Xóa" danger @close="delModal = false" @confirm="doDelete" />
    <BaseModal :open="readsOpen" title="Tình hình đọc văn bản" width="600px" @close="readsOpen = false">
      <div v-if="reads" style="margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center">
        <span>Đã đọc: <b>{{ reads.read }}/{{ reads.total }}</b> · Đã xác nhận: <b>{{ reads.confirmed }}</b></span>
        <BaseButton variant="secondary" size="sm" @click="doRemind">Nhắc chưa đọc</BaseButton>
      </div>
      <DataTable :columns="readCols" :rows="reads?.items || []" row-key="user_id" :clickable="false" :pagination="false">
        <template #cell-read_at="{ row }">{{ fmtDateTime(row.read_at) }}</template>
        <template #cell-confirmed_at="{ row }">{{ fmtDateTime(row.confirmed_at) }}</template>
      </DataTable>
    </BaseModal>
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NInput } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime, todayIso } from '@/utils/format';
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
const editForm = reactive({ summary: '', content: '', note: '' });
const amendModal = ref(false);
const amendForm = reactive({ reason: '', summary: '', content: '', note: '', notify: true, reconfirm: false });
const readsOpen = ref(false);
const reads = ref(null);
const readCols = [
  { key: 'full_name', label: 'Nhân sự', minWidth: 160 },
  { key: 'department_name', label: 'Phòng', width: 140 },
  { key: 'read_at', label: 'Đọc lúc', width: 130 },
  { key: 'confirmed_at', label: 'Xác nhận', width: 130 }
];
const viewState = computed(() => (loading.value ? 'loading' : errStatus.value === 403 ? 'forbidden' : errStatus.value === 404 ? 'not-found' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errStatus.value = 0; errorMsg.value = '';
  try { doc.value = await docsApi.intDetail(route.params.id); }
  catch (e) { errStatus.value = e.status || 0; errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function doConfirm() { try { await docsApi.intConfirm(doc.value.id); toast.push('Đã xác nhận đã đọc.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doSubmit() { try { await docsApi.intSubmit(doc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doIssue() { try { await docsApi.intIssue(doc.value.id, issueDate.value || todayIso()); issueModal.value = false; toast.push('Đã cấp số và ban hành.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
function openEdit() {
  Object.assign(editForm, { summary: doc.value.summary || '', content: doc.value.content || '', note: doc.value.note || '' });
  editModal.value = true;
}
async function doEdit() {
  try { await docsApi.intUpdate(doc.value.id, { ...editForm }); editModal.value = false; toast.push('Đã lưu thay đổi.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
function openAmend() {
  Object.assign(amendForm, { reason: '', summary: doc.value.summary || '', content: doc.value.content || '', note: doc.value.note || '', notify: true, reconfirm: false });
  amendModal.value = true;
}
async function doAmend() {
  try { await docsApi.intAmend(doc.value.id, { ...amendForm }); amendModal.value = false; toast.push('Đã lưu sửa đổi sau ban hành.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doReturn(r) { try { await docsApi.intReturn(doc.value.id, r); returnModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doDelete() { try { await docsApi.intDelete(doc.value.id); router.replace('/docs?tab=internal'); } catch (e) { toast.push(e.message, 'error'); } }
async function openReads() { readsOpen.value = true; reads.value = await docsApi.intReads(doc.value.id).catch(() => null); }
async function doRemind() { try { const r = await docsApi.intRemind(doc.value.id); toast.push(`Đã nhắc ${r?.count || 0} người.`, 'success'); } catch (e) { toast.push(e.message, 'error'); } }
watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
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
@media (max-width: 920px) { .din-grid { grid-template-columns: 1fr; } }
</style>
