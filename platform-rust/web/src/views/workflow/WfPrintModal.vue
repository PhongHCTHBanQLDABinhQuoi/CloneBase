<template>
  <BaseModal :open="!!template" :title="`Mẫu in Word — ${template?.name || ''}`" width="760px" @close="$emit('close')">
    <StateView :state="loading ? 'loading' : error ? 'error' : 'ready'" :message="error" @retry="load">
      <div v-if="!rows.length" class="faint">Chưa có mẫu in.</div>
      <div v-for="p in rows" :key="p.id" class="wp-row">
        <template v-if="edit?.id === p.id">
          <div class="wp-edit">
            <NInput v-model:value="edit.name" placeholder="Tên mẫu" />
            <NInput v-model:value="edit.description" placeholder="Mô tả" />
            <NInputNumber v-model:value="edit.sort_order" placeholder="Thứ tự" />
            <NCheckbox v-model:checked="edit.is_active">Đang dùng</NCheckbox>
            <NCheckbox v-model:checked="edit.include_comments">In kèm thảo luận</NCheckbox>
            <BaseButton size="sm" :loading="saving" @click="saveEdit">Lưu</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="edit = null">Hủy</BaseButton>
          </div>
        </template>
        <template v-else>
          <div>
            <b>{{ p.name }}</b> <StatusChip v-if="!p.is_active" tone="todo">Ngừng dùng</StatusChip>
            <div class="faint">{{ p.original_name }}<span v-if="p.size"> · {{ fmtSize(p.size) }}</span><span v-if="p.description"> · {{ p.description }}</span><span v-if="p.include_comments"> · kèm thảo luận</span></div>
          </div>
          <span v-if="canManage">
            <BaseButton size="sm" variant="ghost" @click="edit = { ...p, is_active: !!p.is_active, include_comments: !!p.include_comments }">Sửa</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="removing = p">Xóa</BaseButton>
          </span>
        </template>
      </div>

      <div class="wp-actions">
        <BaseButton variant="secondary" size="sm" @click="sample"><AppIcon name="download" :size="14" /><span>Tải mẫu gợi ý</span></BaseButton>
      </div>

      <template v-if="canManage">
        <h4>Thêm mẫu in</h4>
        <div class="field-group"><label>Tên mẫu in *</label><NInput v-model:value="form.name" :maxlength="200" /></div>
        <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" :maxlength="1000" /></div>
        <div class="field-group"><label>Tệp Word (.docx) *</label><input type="file" accept=".docx" @change="pick" /></div>
        <div class="field-group"><NCheckbox v-model:checked="form.include_comments">In kèm thảo luận</NCheckbox></div>
        <BaseButton size="sm" :loading="saving" @click="add">Thêm mẫu in</BaseButton>
        <div v-if="unknown.length" class="faint">Biến trong tệp không được hệ thống nhận: {{ unknown.join(', ') }}</div>
      </template>

      <h4>Biến dùng trong mẫu</h4>
      <div class="wp-vars">
        <div v-for="v in vars" :key="v.var"><code v-text="`{{${v.var}}}`" /> — {{ v.label }}</div>
      </div>
    </StateView>
    <template #footer><BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton></template>
  </BaseModal>

  <ConfirmModal :open="!!removing" title="Xóa mẫu in" :message="`Xóa mẫu in “${removing?.name || ''}”?`" danger ok-text="Xóa" @close="removing = null" @confirm="remove" />
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import { api } from '@/api/client';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import { fmtSize } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({
  template: { type: Object, default: null },
  canManage: { type: Boolean, default: false }
});
defineEmits(['close']);
const toast = useToastStore();
const rows = ref([]);
const vars = ref([]);
const unknown = ref([]);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const edit = ref(null);
const removing = ref(null);
const file = ref(null);
const form = reactive({ name: '', description: '', include_comments: false });

async function load() {
  if (!props.template) return;
  loading.value = true;
  error.value = '';
  try {
    const r = await workflowApi.printTemplates(props.template.id);
    rows.value = r.templates || [];
    vars.value = r.vars || [];
  } catch (e) { error.value = e.message; } finally { loading.value = false; }
}
watch(() => props.template?.id, () => { edit.value = null; unknown.value = []; file.value = null; Object.assign(form, { name: '', description: '', include_comments: false }); load(); });

const pick = (e) => { file.value = e.target.files?.[0] || null; };
async function act(fn, ok) {
  saving.value = true;
  try { await fn(); toast.push(ok, 'ok'); await load(); } catch (e) { toast.push(e.message, 'danger', 5000); } finally { saving.value = false; }
}
async function sample() {
  try { await workflowApi.printSample(props.template.id); } catch (e) { toast.push(e.message, 'danger'); }
}
function add() {
  if (!form.name.trim() || !file.value) return toast.push('Nhập tên mẫu và chọn tệp .docx', 'warn');
  return act(async () => {
    const up = await api.upload([file.value]);
    const res = await workflowApi.addPrintTemplate(props.template.id, { name: form.name.trim(), description: form.description || undefined, file_id: up[0].id, include_comments: form.include_comments });
    unknown.value = res.unknown || [];
    Object.assign(form, { name: '', description: '', include_comments: false });
  }, 'Đã thêm mẫu in');
}
const saveEdit = () => act(async () => {
  const e = edit.value;
  await workflowApi.updatePrintTemplate(e.id, { name: e.name, description: e.description || '', is_active: e.is_active, include_comments: e.include_comments, sort_order: e.sort_order ?? 0 });
  edit.value = null;
}, 'Đã lưu mẫu in');
function remove() {
  const p = removing.value;
  removing.value = null;
  return act(() => workflowApi.removePrintTemplate(p.id), 'Đã xóa mẫu in');
}
</script>

<style scoped>
.wp-row { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.wp-edit { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.wp-actions { margin: 10px 0; }
.wp-vars { max-height: 220px; overflow-y: auto; font-size: 12.5px; }
h4 { margin: 14px 0 8px; font-size: 13px; }
</style>
