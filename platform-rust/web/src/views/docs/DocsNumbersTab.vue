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

    <StateView :state="viewState" icon="scroll" title="Chưa có yêu cầu giữ số nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" :clickable="false">
        <template #cell-status="{ row }"><StatusChip :tone="row.status === 'approved' ? 'done' : row.status === 'rejected' ? 'danger' : 'review'">{{ row.status }}</StatusChip></template>
        <template #cell-_actions="{ row }">
          <div style="display: flex; gap: 4px">
            <BaseButton v-if="row.can_decide" variant="primary" size="sm" @click="approveNum(row)">Duyệt</BaseButton>
            <BaseButton v-if="row.can_decide" variant="danger" size="sm" @click="rejectTarget = row">Từ chối</BaseButton>
            <BaseButton v-if="row.can_cancel" variant="ghost" size="sm" @click="cancelTarget = row">Hủy</BaseButton>
          </div>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="reqOpen" title="Gửi yêu cầu giữ số văn bản" width="480px" @close="reqOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Loại sổ</label><NSelect v-model:value="form.kind" :options="[{ value: 'outgoing', label: 'Văn bản đi' }, { value: 'internal', label: 'Văn bản nội bộ' }]" /></div>
        <div class="field-group"><label>Đơn vị *</label><DeptSelect v-model="form.dept_id" /></div>
      </div>
      <div class="field-group"><label>Trích yếu dự kiến *</label><NInput v-model:value="form.summary" type="textarea" :rows="2" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="form.note" /></div>
      <template #footer><BaseButton variant="ghost" @click="reqOpen = false">Hủy</BaseButton><BaseButton variant="primary" @click="createReq">Gửi yêu cầu</BaseButton></template>
    </BaseModal>

    <ConfirmModal :open="!!rejectTarget" title="Từ chối giữ số" reason-mode="required" ok-text="Từ chối" danger @close="rejectTarget = null" @confirm="doReject" />
    <ConfirmModal :open="!!cancelTarget" title="Hủy số đã xin" reason-mode="required" ok-text="Hủy" danger @close="cancelTarget = null" @confirm="doCancel" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput, NSelect } from 'naive-ui';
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

const toast = useToastStore();
const scope = ref('pending');
const counts = ref({});
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const reqOpen = ref(false);
const rejectTarget = ref(null);
const cancelTarget = ref(null);
const form = reactive({ kind: 'outgoing', type_code: 'CV', dept_id: null, secrecy: 'normal', summary: '', note: '' });
const scopes = [{ key: 'pending', label: 'Chờ duyệt' }, { key: 'mine', label: 'Tôi yêu cầu' }, { key: 'all', label: 'Tất cả' }];
const cols = [
  { key: 'series_label', label: 'Sổ / dãy số', width: 135 },
  { key: 'summary', label: 'Trích yếu', minWidth: 220 },
  { key: 'dept_name', label: 'Đơn vị', width: 140 },
  { key: 'symbol', label: 'Số ký hiệu', width: 130 },
  { key: 'status', label: 'Trạng thái', width: 110 },
  { key: '_actions', label: 'Thao tác', width: 170, sortable: false }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [c, r] = await Promise.all([docsApi.numCounts().catch(() => ({})), docsApi.numList({ scope: scope.value === 'all' ? '' : scope.value })]);
    counts.value = c || {}; rows.value = Array.isArray(r) ? r : (r?.items || []);
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function createReq() {
  try { const r = await docsApi.numCreate({ ...form }); reqOpen.value = false; toast.push(`Đã gửi yêu cầu giữ số ${r?.symbol || ''}.`, 'success'); load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function approveNum(row) { try { await docsApi.numApprove(row.id, {}); toast.push('Đã duyệt cấp số.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doReject(reason) { try { await docsApi.numReject(rejectTarget.value.id, reason); rejectTarget.value = null; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doCancel(reason) { try { await docsApi.numCancel(cancelTarget.value.id, reason); cancelTarget.value = null; load(); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>

<style scoped>
.dn-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dn-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
</style>
