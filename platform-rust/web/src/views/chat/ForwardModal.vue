<template>
  <BaseModal :open="open" title="Chuyển tiếp tin nhắn" @close="$emit('close')">
    <p class="faint">Nội dung và tệp đính kèm được gửi lại kèm dòng “Chuyển tiếp từ ...”. Tối đa 20 nơi nhận.</p>
    <blockquote>{{ message?.body || '[Tệp đính kèm]' }}</blockquote>
    <div class="field-group">
      <label>Hội thoại, nhóm</label>
      <NSelect v-model:value="convIds" :options="options" multiple filterable :filter="filter" placeholder="Chọn hội thoại..." />
    </div>
    <div class="field-group">
      <label>Hoặc nhắn riêng tới</label>
      <UserSelect v-model="userIds" multiple :exclude-ids="[meId]" />
    </div>
    <div class="field-group">
      <label>Lời nhắn kèm (không bắt buộc)</label>
      <NInput v-model:value="note" type="textarea" :rows="2" maxlength="1000" />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Chuyển tiếp</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { matchText } from './chatUtils';

const props = defineProps({
  open: { type: Boolean, default: false },
  message: { type: Object, default: null },
  conversations: { type: Array, default: () => [] },
  meId: { type: Number, default: 0 }
});
const emit = defineEmits(['close']);
const toast = useToastStore();
const busy = ref(false);
const convIds = ref([]);
const userIds = ref([]);
const note = ref('');

const options = computed(() =>
  props.conversations
    .filter((c) => c.kind !== 'bot' && !(c.admin_only_post && c.my_role !== 'admin'))
    .map((c) => ({ value: c.id, label: c.kind === 'direct' ? `${c.name} (cá nhân)` : c.name }))
);
const filter = (pattern, option) => matchText(option.label, pattern);

watch(() => props.open, (v) => {
  if (v) { convIds.value = []; userIds.value = []; note.value = ''; }
});

async function submit() {
  if (!convIds.value.length && !userIds.value.length) return toast.push('Chọn ít nhất một hội thoại hoặc người nhận', 'warn');
  busy.value = true;
  try {
    const r = await chatApi.forward(props.message.id, { conversation_ids: convIds.value, user_ids: userIds.value, note: note.value });
    toast.push(`Đã chuyển tiếp tới ${r.items.length} hội thoại`, 'ok');
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
blockquote { margin: 0 0 12px; border-left: 3px solid var(--accent); padding: 4px 10px; background: var(--surface-2); max-height: 110px; overflow-y: auto; white-space: pre-wrap; font-size: 13px; }
p { margin: 0 0 8px; }
</style>
