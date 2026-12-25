<template>
  <BaseModal :open="open" title="Tạo bình chọn" @close="$emit('close')">
    <div class="field-group">
      <label>Câu hỏi bình chọn *</label>
      <NInput v-model:value="form.question" maxlength="500" />
    </div>
    <div class="field-group">
      <label>Các lựa chọn (mỗi dòng một lựa chọn, 2–20) *</label>
      <NInput v-model:value="form.options" type="textarea" :rows="5" />
    </div>
    <div class="field-group">
      <NCheckbox v-model:checked="form.multi">Cho phép chọn nhiều lựa chọn</NCheckbox>
      <NCheckbox v-model:checked="form.anonymous">Ẩn danh (không hiện ai chọn gì)</NCheckbox>
    </div>
    <div class="field-group">
      <label>Hạn bình chọn (không bắt buộc)</label>
      <NDatePicker v-model:formatted-value="form.deadline" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Đăng bình chọn</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ open: { type: Boolean, default: false }, conversationId: { type: Number, required: true } });
const emit = defineEmits(['close', 'created']);
const toast = useToastStore();
const busy = ref(false);
const form = reactive({ question: '', options: '', multi: false, anonymous: false, deadline: null });

watch(() => props.open, (v) => {
  if (v) Object.assign(form, { question: '', options: '', multi: false, anonymous: false, deadline: null });
});

async function submit() {
  const options = form.options.split('\n').map((x) => x.trim()).filter(Boolean);
  if (!form.question.trim() || options.length < 2) return toast.push('Nhập câu hỏi và ít nhất 2 lựa chọn', 'warn');
  busy.value = true;
  try {
    const m = await chatApi.createPoll(props.conversationId, {
      question: form.question.trim(), options, multi: form.multi, anonymous: form.anonymous, deadline: form.deadline || ''
    });
    emit('created', m);
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>
