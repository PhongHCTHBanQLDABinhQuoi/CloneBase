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
            <BaseButton variant="secondary" @click="printOpen = true"><AppIcon name="printer" :size="14" /><span>In mục lục</span></BaseButton>
            <BaseButton v-if="arc.perm?.items" variant="secondary" @click="addItemOpen = true">+ Thêm văn bản</BaseButton>
            <BaseButton v-if="arc.perm?.close" variant="primary" @click="doClose">Đóng hồ sơ</BaseButton>
            <BaseButton v-if="arc.perm?.submit" variant="primary" @click="submitModal = true">Nộp lưu</BaseButton>
            <BaseButton v-if="arc.perm?.lend" variant="secondary" @click="lendModal = true">Cho mượn</BaseButton>
            <BaseButton v-if="arc.perm?.reopen" variant="ghost" @click="reopenModal = true">Mở lại</BaseButton>
            <BaseButton v-if="arc.perm?.remove" variant="danger" @click="delModal = true">Xóa</BaseButton>
          </div>
        </header>

        <section class="da-card"><StepBar :steps="steps" /></section>

        <section class="da-card">
          <h3>Mục lục văn bản ({{ (arc.items || []).length }})</h3>
          <DataTable :columns="itemCols" :rows="arc.items || []" :clickable="false" :pagination="false">
            <template #cell-symbol="{ row }">{{ row.symbol || row.label }}</template>
            <template #cell-date="{ row }">{{ fmtDate(row.date) }}</template>
            <template #cell-_actions="{ row }">
              <div v-if="arc.perm?.items" style="display: flex; gap: 2px">
                <BaseButton variant="ghost" size="sm" @click="moveItem(row.id, 'up')"><AppIcon name="arrowUp" :size="13" /></BaseButton>
                <BaseButton variant="ghost" size="sm" @click="moveItem(row.id, 'down')"><AppIcon name="arrowDown" :size="13" /></BaseButton>
                <BaseButton variant="ghost" size="sm" @click="delItem(row.id)"><AppIcon name="trash" :size="13" /></BaseButton>
              </div>
            </template>
          </DataTable>
        </section>

        <section v-if="(arc.loans || []).length" class="da-card">
          <h3>Lịch sử mượn – trả</h3>
          <div v-for="l in arc.loans" :key="l.id" class="da-loan">
            <span><b>{{ l.borrower_name }}</b> · {{ fmtDate(l.borrowed_at) }} → {{ fmtDate(l.due_date) }}<template v-if="l.returned_at"> · đã trả {{ fmtDate(l.returned_at) }}</template></span>
            <BaseButton v-if="!l.returned_at && arc.perm?.give_back" variant="secondary" size="sm" @click="returnLoan(l.id)">Nhận trả</BaseButton>
          </div>
        </section>
      </div>
    </StateView>

    <BaseModal :open="addItemOpen" title="Thêm văn bản vào hồ sơ" width="480px" @close="addItemOpen = false">
      <div class="field-group"><label>Loại sổ</label><NSelect v-model:value="itemForm.doc_kind" :options="[{ value: 'in', label: 'VB đến' }, { value: 'out', label: 'VB đi' }, { value: 'internal', label: 'VB nội bộ' }]" @update:value="searchDocs('')" /></div>
      <div class="field-group"><label>Chọn văn bản</label><NSelect v-model:value="itemForm.doc_id" :options="docOpts" filterable remote @search="searchDocs" @focus="() => searchDocs('')" /></div>
      <template #footer><BaseButton variant="ghost" @click="addItemOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!itemForm.doc_id" @click="submitAddItem">Thêm</BaseButton></template>
    </BaseModal>

    <BaseModal :open="submitModal" title="Nhận nộp lưu vào kho" width="440px" @close="submitModal = false">
      <div class="field-group"><label>Kho lưu trữ *</label><NInput v-model:value="subForm.storage" /></div>
      <div class="field-row"><div class="field-group"><label>Kệ</label><NInput v-model:value="subForm.shelf" /></div><div class="field-group"><label>Hộp</label><NInput v-model:value="subForm.box" /></div></div>
      <template #footer><BaseButton variant="ghost" @click="submitModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!subForm.storage.trim()" @click="doSubmit">Xác nhận nộp lưu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="lendModal" title="Cho mượn hồ sơ" width="440px" @close="lendModal = false">
      <div class="field-group"><label>Người mượn *</label><UserSelect v-model="lendForm.borrower_id" /></div>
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
import { NDatePicker, NInput, NSelect } from 'naive-ui';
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
const itemForm = reactive({ doc_kind: 'in', doc_id: null });
const docOpts = ref([]);
const submitModal = ref(false);
const subForm = reactive({ storage: '', shelf: '', box: '', note: '' });
const lendModal = ref(false);
const lendForm = reactive({ borrower_id: null, due_date: todayIso(), purpose: '' });
const reopenModal = ref(false);
const delModal = ref(false);
const printOpen = ref(false);

const itemCols = [
  { key: 'stt', label: 'TT', width: 55 },
  { key: 'symbol', label: 'Số ký hiệu', width: 130 },
  { key: 'date', label: 'Ngày', width: 110 },
  { key: 'summary', label: 'Trích yếu', minWidth: 220 },
  { key: 'sheets', label: 'Số tờ', width: 75, align: 'right' },
  { key: '_actions', label: '', width: 120, sortable: false }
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
  const r = await docsApi.arcDocOptions({ kind: itemForm.doc_kind, q: q || '' }).catch(() => []);
  docOpts.value = (Array.isArray(r) ? r : []).map((x) => ({ value: x.id, label: x.label }));
}
async function submitAddItem() { try { await docsApi.arcAddItem(arc.value.id, { ...itemForm }); addItemOpen.value = false; itemForm.doc_id = null; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function moveItem(iid, dir) { try { await docsApi.arcMoveItem(arc.value.id, iid, dir); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function delItem(iid) { try { await docsApi.arcDeleteItem(arc.value.id, iid); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doClose() { try { await docsApi.arcClose(arc.value.id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doSubmit() { try { await docsApi.arcSubmit(arc.value.id, { ...subForm }); submitModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doLend() { try { await docsApi.arcLend(arc.value.id, { ...lendForm }); lendModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function returnLoan(lid) { try { await docsApi.arcReturnLoan(arc.value.id, lid, { returned_at: todayIso() }); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReopen(n) { try { await docsApi.arcReopen(arc.value.id, n); reopenModal.value = false; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doDelete() { try { await docsApi.arcDelete(arc.value.id); router.replace('/docs?tab=archive'); } catch (e) { toast.push(e.message, 'error'); } }
watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.da-a { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.da-page { display: flex; flex-direction: column; gap: 14px; }
.da-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.da-head h1 { font-size: 21px; margin: 6px 0 3px; }
.da-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.da-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.da-card h3 { margin: 0 0 10px; font-size: 14.5px; }
.da-loan { display: flex; justify-content: space-between; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
</style>
