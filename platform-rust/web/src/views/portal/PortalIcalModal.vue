<template>
  <BaseModal :open="open" title="Đăng ký lịch trên điện thoại / Outlook (iCal)" width="540px" @close="$emit('close')">
    <p class="faint" style="margin-top: 0">
      Đường dẫn đăng ký giúp ứng dụng lịch (Google Calendar, Outlook, iPhone) tự cập nhật lịch công tác cá nhân của bạn (60 ngày trước đến 12 tháng sau).
      <b>Đường dẫn chứa mã bí mật — không chia sẻ cho người khác.</b>
    </p>
    <p class="faint">Trong ứng dụng lịch, chọn “Thêm lịch từ URL” (hoặc “Đăng ký lịch”) rồi dán đường dẫn.</p>

    <div v-if="createdUrl" class="pi-secret">
      <div class="bold" style="font-size: 12.5px; margin-bottom: 5px">Đường dẫn đăng ký (chỉ hiển thị một lần):</div>
      <code class="mono pi-url">{{ createdUrl }}</code>
      <div style="margin-top: 8px">
        <BaseButton variant="secondary" size="sm" @click="copyUrl"><AppIcon name="copy" :size="13" /><span>Sao chép</span></BaseButton>
      </div>
    </div>

    <StateView :state="viewState" :message="errorMsg" :rows="2" @retry="load">
      <dl v-if="status" class="pi-kv">
        <dt>Trạng thái</dt>
        <dd><StatusChip :tone="status.active ? 'done' : 'todo'">{{ status.active ? 'Đang có hiệu lực' : 'Chưa tạo' }}</StatusChip></dd>
        <template v-if="status.active">
          <template v-if="status.prefix"><dt>Mã đang dùng</dt><dd><code class="mono">{{ status.prefix.slice(0, 6) }}…</code></dd></template>
          <dt>Tạo lúc</dt><dd>{{ fmtDateTime(status.created_at) }}</dd>
          <dt>Đọc gần nhất</dt><dd>{{ status.last_used_at ? `${fmtDateTime(status.last_used_at)} (${status.use_count || 0} lượt)` : 'Chưa có lượt đọc' }}</dd>
        </template>
      </dl>
    </StateView>

    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton v-if="status?.active" variant="danger" :loading="acting" @click="revokeOpen = true">Thu hồi</BaseButton>
      <BaseButton variant="primary" :loading="acting" @click="createNew">
        {{ status?.active ? 'Tạo đường dẫn mới' : 'Tạo đường dẫn đăng ký' }}
      </BaseButton>
    </template>

    <ConfirmModal
      :open="revokeOpen"
      title="Thu hồi đường dẫn đăng ký lịch"
      message="Ứng dụng lịch đang dùng đường dẫn cũ sẽ không cập nhật được nữa."
      ok-text="Thu hồi"
      danger
      @close="revokeOpen = false"
      @confirm="doRevoke"
    />
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { portalApi } from '@/api/portal';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'changed']);
const toast = useToastStore();

const loading = ref(false);
const acting = ref(false);
const errorMsg = ref('');
const status = ref(null);
const createdUrl = ref('');
const revokeOpen = ref(false);

const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { status.value = await portalApi.icalGet(); }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function createNew() {
  acting.value = true;
  try {
    const r = await portalApi.icalNew();
    status.value = r;
    createdUrl.value = r?.url || '';
    // Đọc lại trạng thái để hiện đúng phần đầu của mã mới.
    status.value = await portalApi.icalGet().catch(() => r);
    toast.push('Đã tạo đường dẫn đăng ký lịch.', 'success');
    emit('changed', r);
  } catch (e) { toast.push(e.message, 'error'); }
  finally { acting.value = false; }
}
async function doRevoke() {
  acting.value = true;
  try {
    await portalApi.icalRevoke();
    revokeOpen.value = false; createdUrl.value = '';
    toast.push('Đã thu hồi đường dẫn.', 'success');
    await load(); emit('changed', status.value);
  } catch (e) { toast.push(e.message, 'error'); }
  finally { acting.value = false; }
}
async function copyUrl() {
  const ok = await copyToClipboard(createdUrl.value);
  toast.push(ok ? 'Đã sao chép đường dẫn.' : 'Không sao chép được.', ok ? 'success' : 'error');
}

watch(() => props.open, (o) => { if (o) { createdUrl.value = ''; load(); } });
</script>

<style scoped>
.pi-secret { padding: 12px; border-radius: var(--r-sm); background: var(--warn-soft); border: 1px solid var(--warn-border); margin-bottom: 14px; }
.pi-url { display: block; word-break: break-all; font-size: 12px; }
.pi-kv { display: grid; grid-template-columns: 125px 1fr; gap: 6px 12px; font-size: 13px; margin: 0; }
.pi-kv dt { color: var(--ink-faint); }
.pi-kv dd { margin: 0; }
</style>
