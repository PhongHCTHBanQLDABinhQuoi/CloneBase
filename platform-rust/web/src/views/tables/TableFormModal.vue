<template>
  <BaseModal :open="open" :title="table ? 'Sửa thông tin bảng' : 'Tạo bảng dữ liệu'" @close="emit('close')">
    <PiiNotice :texts="[form.name, form.description]" />
    <div class="field-group"><label>Tên bảng *</label><NInput v-model:value="form.name" :maxlength="150" /></div>
    <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" :maxlength="2000" /></div>
    <div class="field-group"><label>Người quản lý (để trống = bạn)</label><UserSelect v-model="form.owner_id" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="!form.name.trim()" @click="save">{{ table ? 'Lưu' : 'Tạo bảng' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import PiiNotice from './PiiNotice.vue';

const props = defineProps({ open: { type: Boolean, default: false }, table: { type: Object, default: null } });
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const saving = ref(false);
const form = reactive({ name: '', description: '', owner_id: null });

watch(() => props.open, (open) => {
  if (!open) return;
  form.name = props.table?.name || '';
  form.description = props.table?.description || '';
  form.owner_id = props.table?.owner_id ?? null;
});

async function save() {
  saving.value = true;
  try {
    const body = { name: form.name.trim(), description: form.description };
    if (form.owner_id && form.owner_id !== props.table?.owner_id) body.owner_id = form.owner_id;
    let id = props.table?.id;
    if (id) await tablesApi.update(id, body);
    else id = (await tablesApi.create(body)).id;
    toast.push('Đã lưu bảng', 'ok');
    emit('saved', id);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>
