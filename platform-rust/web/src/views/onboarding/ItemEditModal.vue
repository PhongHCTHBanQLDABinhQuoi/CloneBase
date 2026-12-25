<template>
  <!-- mode: add (đầu mục phát sinh) | assign (giao lại, đổi hạn) -->
  <BaseModal :open="open" :title="mode === 'add' ? 'Thêm đầu mục phát sinh' : 'Giao đầu mục, đổi hạn'" @close="close">
    <template v-if="mode === 'add'">
      <div class="field-group"><label>Nội dung đầu mục *</label><NInput v-model:value="form.title" :maxlength="400" /></div>
      <div class="field-group"><label>Hướng dẫn</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
    </template>
    <p v-else><b>{{ item?.title }}</b></p>
    <div class="field-group">
      <label>Người phụ trách</label>
      <UserSelect v-model="form.owner_id" :disabled="mode === 'assign' && !item?.can?.assign" />
    </div>
    <div class="field-group">
      <label>Hạn *</label>
      <NDatePicker v-model:formatted-value="form.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
    </div>
    <NCheckbox v-if="mode === 'add'" v-model:checked="form.require_approval">Người khởi tạo duyệt kết quả công việc</NCheckbox>
    <NCheckbox v-else-if="item?.can?.assign && item.owner_id && !item.task_id" v-model:checked="form.recreate">Tạo lại công việc cho người phụ trách hiện tại</NCheckbox>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { todayLocal } from './onboardingShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: 'add' },
  processId: { type: Number, required: true },
  item: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const saving = ref(false);
const form = reactive({ title: '', description: '', owner_id: null, due_date: null, require_approval: false, recreate: false });

watch(() => props.open, (v) => {
  if (!v) return;
  const it = props.mode === 'assign' ? props.item : null;
  Object.assign(form, {
    title: '', description: '', owner_id: it?.owner_id || null,
    due_date: it?.due_date || todayLocal(), require_approval: false, recreate: false
  });
}, { immediate: true });

function close() { if (!saving.value) emit('close'); }
async function submit() {
  if (!form.due_date) return toast.push('Vui lòng chọn hạn', 'warn');
  let call;
  if (props.mode === 'add') {
    if (!form.title.trim()) return toast.push('Vui lòng nhập nội dung đầu mục', 'warn');
    call = () => onboardingApi.addItem(props.processId, {
      title: form.title.trim(), description: form.description.trim() || null,
      owner_id: form.owner_id || null, due_date: form.due_date, require_approval: form.require_approval
    });
  } else {
    // Chỉ gửi trường đã đổi: máy chủ coi việc gửi owner_id là yêu cầu giao lại.
    const body = {};
    if (props.item.can?.assign && ((form.owner_id || null) !== (props.item.owner_id || null) || form.recreate)) body.owner_id = form.owner_id || null;
    if (form.due_date !== props.item.due_date) body.due_date = form.due_date;
    if (!Object.keys(body).length) return emit('close');
    call = () => onboardingApi.updateItem(props.item.id, body);
  }
  saving.value = true;
  try {
    await call();
    toast.push('Đã lưu đầu mục', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
  return undefined;
}
</script>
