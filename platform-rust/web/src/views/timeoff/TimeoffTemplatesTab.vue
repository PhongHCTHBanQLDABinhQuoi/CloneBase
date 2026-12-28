<template>
  <div class="ttpl-card">
    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <h3 style="margin: 0; font-size: 15px; flex: 1">Mẫu in đơn Word</h3>
      <BaseButton variant="secondary" size="sm" @click="downloadSample">Tải mẫu gợi ý</BaseButton>
      <BaseButton v-if="isManage" variant="primary" size="sm" @click="openForm(null)">Thêm mẫu</BaseButton>
    </div>
    <DataTable :columns="cols" :rows="rows" :clickable="false">
      <template #cell-name="{ row }"><b>{{ row.name }}</b><div v-if="row.description" class="faint">{{ row.description }}</div></template>
      <template #cell-type_codes="{ row }">{{ (row.type_codes || []).map(typeName).join(', ') || 'Mọi loại' }}</template>
      <template #cell-file="{ row }"><a v-if="row.file" :href="`/api/files/${row.file.id}`">{{ row.file.original_name }}</a><span v-else>—</span></template>
      <template #cell-vars="{ row }">{{ (row.placeholders || []).length }}</template>
      <template #cell-is_default="{ row }">{{ row.is_default ? 'Mặc định' : '—' }}</template>
      <template #cell-active="{ row }">{{ row.active === 0 ? 'Ngừng' : 'Đang dùng' }}</template>
      <template #cell-_actions="{ row }">
        <div v-if="isManage" style="display: flex; gap: 4px">
          <BaseButton variant="ghost" size="sm" @click="openForm(row)">Sửa</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="toDelete = row">Xóa</BaseButton>
        </div>
      </template>
    </DataTable>

    <details class="ttpl-vars">
      <summary>Bảng tra cứu biến dùng trong mẫu ({{ vars.length }})</summary>
      <p class="faint">{{ syntaxText }}</p>
      <div class="scroll">
        <table class="tbl">
          <thead><tr><th>Biến</th><th>Ý nghĩa</th><th>Ví dụ</th></tr></thead>
          <tbody><tr v-for="v in vars" :key="v.key"><td class="mono">{{ braces(v.key) }}</td><td>{{ v.label }}</td><td>{{ v.example }}</td></tr></tbody>
        </table>
      </div>
    </details>

    <BaseModal :open="modalOpen" :title="editId ? 'Sửa mẫu in' : 'Thêm mẫu in'" width="540px" @close="modalOpen = false">
      <div class="field-group"><label>Tên mẫu *</label><NInput v-model:value="form.name" /></div>
      <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Áp dụng cho loại (trống = mọi loại)</label><NSelect v-model:value="form.type_codes" multiple :options="types.map((t) => ({ value: t.code, label: t.name }))" /></div>
      <div class="field-group"><label>{{ editId ? 'Thay tệp .docx (không bắt buộc)' : 'Tệp .docx *' }}</label><input type="file" accept=".docx" aria-label="Tệp mẫu .docx" @change="(e) => (file = e.target.files?.[0] || null)" /></div>
      <NCheckbox v-model:checked="form.is_default">Mẫu mặc định</NCheckbox>
      <NCheckbox v-model:checked="form.active" style="margin-left: 16px">Đang sử dụng</NCheckbox>
      <template #footer><BaseButton variant="ghost" @click="modalOpen = false">Hủy</BaseButton><BaseButton variant="primary" :loading="busy" :disabled="!form.name.trim() || (!editId && !file)" @click="save">Lưu</BaseButton></template>
    </BaseModal>
    <ConfirmModal :open="!!toDelete" title="Xóa mẫu in" :message="toDelete?.name || ''" danger @close="toDelete = null" @confirm="del" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({ types: { type: Array, default: () => [] } });
const auth = useAuthStore();
const toast = useToastStore();
const isManage = computed(() => auth.hasPerm('timeoff.manage') || auth.user?.is_admin);
const rows = ref([]);
const vars = ref([]);
const syntax = ref('');
const syntaxText = computed(() => (typeof syntax.value === 'string' ? syntax.value : ''));
const modalOpen = ref(false);
const editId = ref(null);
const file = ref(null);
const busy = ref(false);
const toDelete = ref(null);
const form = reactive({ name: '', description: '', type_codes: [], is_default: false, active: true });
const cols = [
  { key: 'name', label: 'Tên mẫu', minWidth: 200 }, { key: 'type_codes', label: 'Áp dụng cho', minWidth: 140 }, { key: 'file', label: 'Tệp', minWidth: 140 },
  { key: 'vars', label: 'Số biến', width: 80 }, { key: 'is_default', label: 'Mặc định', width: 90 }, { key: 'active', label: 'Trạng thái', width: 100 },
  { key: '_actions', label: '', width: 120, sortable: false }
];
const typeName = (code) => props.types.find((t) => t.code === code)?.name || code;
const braces = (k) => `{{${k}}}`;

async function load() {
  try { rows.value = await timeoffApi.templates(isManage.value ? 1 : 0); } catch (e) { toast.push(e.message, 'error'); }
}
async function downloadSample() { try { await timeoffApi.downloadSample(); } catch (e) { toast.push(e.message, 'error'); } }
function openForm(r) {
  editId.value = r?.id || null;
  file.value = null;
  Object.assign(form, { name: r?.name || '', description: r?.description || '', type_codes: [...(r?.type_codes || [])], is_default: Boolean(r?.is_default), active: r ? r.active !== 0 : true });
  modalOpen.value = true;
}
async function save() {
  busy.value = true;
  try {
    const body = { ...form, name: form.name.trim() };
    if (file.value) {
      const up = await api.upload([file.value]);
      body.file_id = up?.[0]?.id;
    }
    const r = editId.value ? await timeoffApi.updateTemplate(editId.value, body) : await timeoffApi.createTemplate(body);
    if (r?.unknown?.length) toast.push(`Biến chưa hỗ trợ: ${r.unknown.join(', ')}`, 'warning', 6000);
    else toast.push('Đã lưu mẫu.', 'success');
    modalOpen.value = false;
    load();
  } catch (e) { toast.push(e.message, 'error'); }
  finally { busy.value = false; }
}
async function del() {
  try { await timeoffApi.deleteTemplate(toDelete.value.id); toDelete.value = null; load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
onMounted(async () => {
  load();
  try { const r = await timeoffApi.templateVariables(); vars.value = r?.variables || []; syntax.value = r?.syntax || ''; } catch { vars.value = []; }
});
</script>

<style scoped>
.ttpl-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.ttpl-vars { margin-top: 14px; }
.ttpl-vars summary { cursor: pointer; font-weight: 600; }
.scroll { overflow: auto; max-height: 50vh; }
.tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.tbl th, .tbl td { padding: 5px 8px; border-bottom: 1px solid var(--border); text-align: left; }
</style>
