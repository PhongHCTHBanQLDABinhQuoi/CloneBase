<template>
  <BaseModal :open="open" title="Lập đề xuất từ tin nhắn" @close="$emit('close')">
    <p class="faint">Tạo đề xuất nháp với nội dung tin nhắn; bạn bổ sung các trường bắt buộc và gửi trong trang đề xuất.</p>
    <StateView :state="state" :message="error" :rows="2" title="" @retry="load">
      <div class="field-group">
        <label>Loại đề xuất *</label>
        <NSelect v-model:value="typeId" :options="types.map((t) => ({ value: t.id, label: t.name }))" filterable />
      </div>
      <div class="field-group">
        <label>Tiêu đề đề xuất *</label>
        <NInput v-model:value="title" maxlength="500" />
      </div>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="state !== 'ready'" @click="submit">Tạo nháp và mở đề xuất</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  message: { type: Object, default: null },
  conversationName: { type: String, default: '' }
});
const emit = defineEmits(['close', 'created']);
const toast = useToastStore();
const state = ref('loading');
const error = ref('');
const types = ref([]);
const typeId = ref(null);
const title = ref('');
const busy = ref(false);

async function load() {
  state.value = 'loading';
  try {
    const res = await api.get('/api/requests/types', { query: { usable: 1 } });
    types.value = Array.isArray(res) ? res : res?.items || [];
    typeId.value = types.value[0]?.id ?? null;
    if (!types.value.length) error.value = 'Bạn chưa được sử dụng loại đề xuất nào.';
    state.value = types.value.length ? 'ready' : 'error';
  } catch (e) {
    error.value = e.message;
    state.value = 'error';
  }
}
watch(() => props.open, (v) => {
  if (!v || !props.message) return;
  title.value = (String(props.message.body || '').split('\n').find((x) => x.trim()) || 'Đề xuất từ tin nhắn').slice(0, 200);
  load();
});

async function submit() {
  if (!typeId.value || !title.value.trim()) return toast.push('Chọn loại và nhập tiêu đề đề xuất', 'warn');
  busy.value = true;
  const m = props.message;
  try {
    const t = await api.get(`/api/requests/types/${typeId.value}`);
    const fields = Array.isArray(t?.fields) ? t.fields : [];
    const target = fields.find((x) => x.type === 'textarea') || fields.find((x) => x.type === 'text');
    const data = {};
    if (target?.key) data[target.key] = `${m.body || ''}\n\nNguồn: tin nhắn của ${m.user_name} trong “${props.conversationName}”, ${fmtDateTime(m.created_at)}.`;
    const created = await api.post('/api/requests', { type_id: typeId.value, title: title.value.trim(), data, submit: false });
    try {
      await chatApi.linkRequest(m.id, created.id);
      toast.push('Đã tạo đề xuất nháp', 'ok');
    } catch (e) {
      toast.push(`Đã tạo đề xuất nháp nhưng chưa gắn được vào tin: ${e.message}`, 'warn', 5000);
    }
    emit('close');
    emit('created', created.id);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
p { margin: 0 0 10px; }
</style>
