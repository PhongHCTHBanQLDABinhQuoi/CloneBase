<template>
  <BaseModal :open="open" title="Tạo công việc từ tin nhắn" width="620px" @close="$emit('close')">
    <div class="field-group">
      <label>Tên công việc *</label>
      <NInput v-model:value="form.title" maxlength="500" />
    </div>
    <div class="field-row">
      <div class="field-group">
        <label>Người chủ trì *</label>
        <UserSelect v-model="form.assignee_id" />
      </div>
      <div class="field-group">
        <label>Người phối hợp</label>
        <UserSelect v-model="form.collaborators" multiple />
      </div>
      <div class="field-group">
        <label>Hạn hoàn thành</label>
        <NDatePicker v-model:formatted-value="form.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
      </div>
      <div class="field-group">
        <label>Mức ưu tiên</label>
        <NSelect v-model:value="form.priority" :options="priorities" />
      </div>
    </div>
    <div class="field-group">
      <label>Mô tả</label>
      <NInput v-model:value="form.description" type="textarea" :rows="5" />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Giao việc</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import { TASK_PRIORITY } from '@/utils/status';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  message: { type: Object, default: null },
  conversationName: { type: String, default: '' },
  meId: { type: Number, default: 0 }
});
const emit = defineEmits(['close', 'created']);
const toast = useToastStore();
const busy = ref(false);
const form = reactive({ title: '', assignee_id: null, collaborators: [], due_date: null, priority: 'normal', description: '' });
const priorities = Object.entries(TASK_PRIORITY).map(([value, m]) => ({ value, label: m.label }));

watch(() => props.open, (v) => {
  const m = props.message;
  if (!v || !m) return;
  Object.assign(form, {
    title: (String(m.body || '').split('\n').find((x) => x.trim()) || 'Công việc từ tin nhắn').slice(0, 200),
    assignee_id: m.user_id && m.user_id !== props.meId ? m.user_id : props.meId,
    collaborators: [],
    due_date: null,
    priority: 'normal',
    description: `${m.body || ''}\n\nNguồn: tin nhắn của ${m.user_name} trong “${props.conversationName}”, ${fmtDateTime(m.created_at)}.`
  });
});

async function submit() {
  if (!form.title.trim() || !form.assignee_id) return toast.push('Nhập tên công việc và người chủ trì', 'warn');
  busy.value = true;
  const mid = props.message.id;
  try {
    await chatApi.createTask(mid, { ...form, due_date: form.due_date || '' });
    toast.push('Đã giao việc, liên kết đã gắn vào tin nhắn', 'ok');
    emit('created', mid);
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>
