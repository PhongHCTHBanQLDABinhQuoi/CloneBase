<template>
  <section class="dlc-card">
    <div class="dlc-head">
      <h4>Hiệu lực & liên kết văn bản</h4>
      <span v-if="data?.can_manage" style="display: inline-flex; gap: 4px">
        <BaseButton variant="ghost" size="sm" @click="openValidity">Sửa hiệu lực</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="addOpen = true">+ Liên kết</BaseButton>
      </span>
    </div>
    <div v-if="loading" class="faint">Đang tải...</div>
    <template v-else-if="data">
      <div class="dlc-row">
        <StatusChip :tone="data.validity === 'expired' ? 'danger' : data.validity === 'active' ? 'done' : 'todo'">
          {{ VALIDITY[data.validity] || 'Chưa xác định' }}
        </StatusChip>
        <span v-if="data.effective_date" class="faint">Hiệu lực: {{ fmtDate(data.effective_date) }}</span>
        <span v-if="data.expiry_date" class="faint">Hết hiệu lực: {{ fmtDate(data.expiry_date) }}</span>
      </div>
      <div v-if="!(data.relations || []).length" class="faint" style="margin-top: 8px">Chưa có quan hệ văn bản nào.</div>
      <ul v-else class="dlc-list">
        <li v-for="rel in data.relations" :key="rel.id" class="dlc-item">
          <div style="flex: 1; min-width: 0">
            <span class="mono">{{ rel.label }}</span>
            <template v-if="rel.other?.can_view === true">
              <b> {{ rel.other?.label }}</b>
              <div class="faint">{{ rel.other?.summary }}</div>
            </template>
            <span v-else class="faint"> (không có quyền xem)</span>
          </div>
          <button v-if="data.can_manage" type="button" class="dlc-x" @click="removeRel(rel.id)"><AppIcon name="x" :size="13" /></button>
        </li>
      </ul>
    </template>

    <BaseModal :open="validityOpen" title="Sửa hiệu lực văn bản" width="420px" @close="validityOpen = false">
      <div class="field-group"><label>Ngày có hiệu lực</label><NDatePicker v-model:formatted-value="validity.effective_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ngày hết hiệu lực</label><NDatePicker v-model:formatted-value="validity.expiry_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      <template #footer><BaseButton variant="ghost" @click="validityOpen = false">Hủy</BaseButton><BaseButton variant="primary" @click="saveValidity">Lưu</BaseButton></template>
    </BaseModal>
    <BaseModal :open="addOpen" title="Thêm liên kết văn bản" width="460px" @close="addOpen = false">
      <div class="field-group"><label>Tìm văn bản</label><NSelect v-model:value="pickedKey" :options="optList" filterable remote placeholder="Nhập số ký hiệu hoặc trích yếu..." @search="searchOpts" @focus="() => searchOpts('')" /></div>
      <div class="field-group"><label>Quan hệ</label><NSelect v-model:value="relType" :options="relOpts" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="note" /></div>
      <template #footer><BaseButton variant="ghost" @click="addOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!pickedKey" @click="submitAdd">Thêm</BaseButton></template>
    </BaseModal>
  </section>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const props = defineProps({
  kind: { type: String, required: true }, // in | out | internal
  docId: { type: [Number, String], required: true }
});

const toast = useToastStore();
const loading = ref(false);
const data = ref(null);
const addOpen = ref(false);
const optList = ref([]);
const pickedKey = ref(null);
const relType = ref('replace');
const VALIDITY = { active: 'Còn hiệu lực', pending: 'Chưa có hiệu lực', expired: 'Hết hiệu lực' };
const note = ref('');
const relOpts = [
  { value: 'replace', label: 'Thay thế' },
  { value: 'amend', label: 'Sửa đổi, bổ sung' },
  { value: 'repeal', label: 'Bãi bỏ' }
];

const validityOpen = ref(false);
const validity = reactive({ effective_date: null, expiry_date: null });
function openValidity() {
  Object.assign(validity, { effective_date: data.value?.effective_date || null, expiry_date: data.value?.expiry_date || null });
  validityOpen.value = true;
}
async function saveValidity() {
  try { await docsApi.setValidity(props.kind, props.docId, { ...validity }); validityOpen.value = false; toast.push('Đã lưu hiệu lực.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function load() {
  if (!props.docId) return;
  loading.value = true;
  try { data.value = await docsApi.links(props.kind, props.docId); } catch { data.value = null; }
  finally { loading.value = false; }
}
async function searchOpts(q) {
  try {
    const r = await docsApi.linkOptions(q || '');
    optList.value = (Array.isArray(r) ? r : []).map((x) => ({ value: `${x.kind}:${x.id}`, label: x.label }));
  } catch { optList.value = []; }
}
async function submitAdd() {
  const [toKind, toId] = String(pickedKey.value).split(':');
  try {
    await docsApi.addLink(props.kind, props.docId, { to_kind: toKind, to_id: Number(toId), rel_type: relType.value, note: note.value });
    addOpen.value = false; pickedKey.value = null; note.value = ''; load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function removeRel(rid) {
  try { await docsApi.removeLink(props.kind, props.docId, rid); load(); } catch (e) { toast.push(e.message, 'error'); }
}
watch(() => [props.kind, props.docId], load, { immediate: true });
</script>

<style scoped>
.dlc-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; }
.dlc-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.dlc-head h4 { margin: 0; font-size: 13.5px; }
.dlc-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dlc-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.dlc-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 9px; border-radius: var(--r-sm); background: var(--surface-2); font-size: 12.5px; }
.dlc-x { border: none; background: transparent; color: var(--ink-faint); padding: 2px; }
</style>
