<template>
  <div class="cm">
    <div class="cm-kind">
      <AppIcon :name="card.kind === 'meeting' ? 'calendar' : 'send'" :size="13" />
      {{ card.kind === 'meeting' ? 'Cuộc họp' : 'Đề xuất' }}
    </div>
    <div v-if="loading" class="faint">Đang tải…</div>
    <div v-else-if="error" class="faint" role="status">{{ error }}</div>
    <template v-else>
      <button type="button" class="cm-title" @click="$emit('navigate', link)">{{ title }}</button>
      <div class="faint">{{ sub }}</div>
      <div class="cm-actions">
        <template v-if="card.kind === 'request' && data.perm?.approve">
          <BaseButton size="sm" :loading="busy" @click="decide('approve')">Duyệt</BaseButton>
          <BaseButton size="sm" variant="secondary" :disabled="busy" @click="rejecting = !rejecting">Từ chối</BaseButton>
        </template>
        <template v-else-if="card.kind === 'meeting' && canRespond">
          <BaseButton size="sm" :loading="busy" :disabled="data.my_response === 'accept'" @click="respond('accept')">Tham dự</BaseButton>
          <BaseButton size="sm" variant="secondary" :disabled="busy" @click="rejecting = !rejecting">Vắng mặt</BaseButton>
        </template>
        <BaseButton size="sm" variant="ghost" @click="$emit('navigate', link)">Mở</BaseButton>
      </div>
      <form v-if="rejecting" class="cm-reason" @submit.prevent="card.kind === 'request' ? decide('reject') : respond('decline')">
        <input v-model.trim="note" maxlength="500" placeholder="Lý do (bắt buộc)" aria-label="Lý do" required />
        <BaseButton size="sm" type="submit" :loading="busy" :disabled="!note">Gửi</BaseButton>
      </form>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

// Nội dung và nút bấm tải theo QUYỀN CỦA NGƯỜI XEM; tin nhắn chỉ lưu mã đối tượng.
const props = defineProps({ card: { type: Object, required: true } });
defineEmits(['navigate']);
const toast = useToastStore();
const data = ref(null);
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const rejecting = ref(false);
const note = ref('');

const base = computed(() => (props.card.kind === 'meeting' ? '/meetings' : '/requests'));
const link = computed(() => `${base.value}/${props.card.id}`);
const title = computed(() => [data.value?.code, data.value?.title].filter(Boolean).join(' · '));
const STATUS = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối', returned: 'Trả lại', cancelled: 'Đã hủy', invalidated: 'Đã vô hiệu', scheduled: 'Đã lên lịch' };
const RESPONSE = { accept: 'Bạn đã nhận tham dự', decline: 'Bạn đã báo vắng', pending: 'Bạn chưa phản hồi' };
const sub = computed(() => {
  const d = data.value;
  if (!d) return '';
  if (props.card.kind === 'meeting') return [d.start_at && fmtDateTime(d.start_at), STATUS[d.status], RESPONSE[d.my_response]].filter(Boolean).join(' · ');
  return [d.requester_name, STATUS[d.status] || d.status].filter(Boolean).join(' · ');
});
const canRespond = computed(() => data.value?.status === 'scheduled' && !!data.value?.my_response);

async function load() {
  try {
    data.value = await api.get(`/api${link.value}`);
  } catch (e) {
    error.value = e.status === 403 ? 'Bạn không có quyền xem nội dung thẻ này.' : e.status === 404 ? 'Đối tượng không còn tồn tại.' : e.message;
  } finally {
    loading.value = false;
  }
}
async function run(fn, done) {
  busy.value = true;
  try {
    await fn();
    toast.push(done, 'ok');
    rejecting.value = false;
    note.value = '';
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
const decide = (action) => run(() => api.post(`/api${link.value}/${action}`, { note: note.value }), action === 'approve' ? 'Đã phê duyệt' : 'Đã từ chối');
const respond = (response) => run(() => api.post(`/api${link.value}/respond`, { response, note: note.value || undefined }), 'Đã ghi nhận phản hồi');
onMounted(load);
</script>

<style scoped>
.cm { border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: var(--r-sm); background: var(--surface); padding: 8px 12px; max-width: 420px; margin-top: 4px; }
.cm-kind { display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; color: var(--ink-faint); }
.cm-title { display: block; border: 0; background: transparent; padding: 2px 0; font-size: 13.5px; font-weight: 700; text-align: left; color: var(--ink); }
.cm-actions, .cm-reason { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.cm-reason input { flex: 1; min-width: 140px; height: 32px; padding: 0 8px; border: 1px solid var(--border-strong); border-radius: var(--r-sm); }
.faint { color: var(--ink-faint); font-size: 12.5px; }
</style>
