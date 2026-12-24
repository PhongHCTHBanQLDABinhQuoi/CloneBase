<template>
  <section>
    <h4>Webhook đầu vào</h4>
    <div class="faint">Gửi POST JSON {"text": "..."} kèm header X-Requested-With tới đường dẫn để đăng tin vào kênh. Đường dẫn là bí mật.</div>

    <div v-if="secret" class="secret" role="status">
      <b>Chỉ hiển thị một lần, hãy sao chép ngay:</b>
      <code>{{ secret }}</code>
      <div class="row">
        <BaseButton size="sm" variant="secondary" @click="copy"><AppIcon name="copy" :size="13" /><span>Sao chép</span></BaseButton>
        <BaseButton size="sm" variant="ghost" @click="secret = ''">Ẩn</BaseButton>
      </div>
    </div>

    <div class="row add">
      <NInput v-model:value="name" size="small" maxlength="60" placeholder="Tên hiển thị của bot" />
      <BaseButton size="sm" :loading="busy" :disabled="!name.trim()" @click="create">Tạo</BaseButton>
    </div>

    <StateView :state="state" :message="error" :rows="2" icon="link" title="Chưa có webhook" @retry="load">
      <div v-for="w in items" :key="w.id" class="hook">
        <div>
          <b>{{ w.name }}</b> <span class="faint">...{{ w.token_hint }}</span>
          <StatusChip v-if="w.revoked_at" tone="cancelled">Đã thu hồi</StatusChip>
          <div class="faint">{{ w.created_by_name }} · {{ fmtDateTime(w.created_at) }} · đã gọi {{ w.use_count || 0 }} lần{{ w.last_used_at ? `, gần nhất ${fmtDateTime(w.last_used_at)}` : '' }}</div>
        </div>
        <BaseButton v-if="!w.revoked_at" size="sm" variant="ghost" @click="target = w">Thu hồi</BaseButton>
      </div>
    </StateView>

    <ConfirmModal :open="!!target" title="Thu hồi webhook" :message="`Thu hồi “${target?.name}”? Đường dẫn sẽ ngừng hoạt động.`" danger :loading="busy" @close="target = null" @confirm="revoke" />
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NInput } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({ conversationId: { type: Number, required: true } });
const toast = useToastStore();
const items = ref([]);
const loading = ref(true);
const error = ref('');
const name = ref('');
const secret = ref('');
const busy = ref(false);
const target = ref(null);
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : items.value.length ? 'ready' : 'empty'));

async function load() {
  error.value = '';
  try { items.value = await chatApi.webhooks(props.conversationId); } catch (e) { error.value = e.message; } finally { loading.value = false; }
}
async function create() {
  busy.value = true;
  try {
    const r = await chatApi.createWebhook(props.conversationId, name.value.trim());
    secret.value = `${location.origin}${r.path}`;
    name.value = '';
    await load();
  } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = false; }
}
async function copy() {
  toast.push((await copyToClipboard(secret.value)) ? 'Đã sao chép' : 'Không sao chép được', 'info');
}
async function revoke() {
  busy.value = true;
  try {
    await chatApi.revokeWebhook(props.conversationId, target.value.id);
    target.value = null;
    toast.push('Đã thu hồi', 'ok');
    await load();
  } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = false; }
}
onMounted(load);
</script>

<style scoped>
h4 { font-size: 13px; margin: 16px 0 6px; }
.row { display: flex; gap: 6px; align-items: center; }
.add { margin: 8px 0; }
.secret { margin-top: 8px; border: 1px solid var(--warn-border); background: var(--warn-soft); border-radius: var(--r-sm); padding: 8px; font-size: 12.5px; display: flex; flex-direction: column; gap: 6px; }
code { overflow-wrap: anywhere; font-family: var(--mono); }
.hook { display: flex; justify-content: space-between; gap: 8px; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
</style>
