<template>
  <div v-if="visible" class="fc-wrap no-print">
    <div v-if="open" class="fc-panel" role="dialog" aria-label="Nhắn tin nhanh">
      <header class="fc-head">
        <div class="fc-head-left">
          <button v-if="activeId" type="button" class="fc-icon-btn" aria-label="Danh sách cuộc trò chuyện" @click="activeId = null">
            <AppIcon name="chevronLeft" :size="16" />
          </button>
          <b>{{ activeId ? (activeConv?.name || 'Tin nhắn') : 'Nhắn tin nhanh' }}</b>
        </div>
        <div class="fc-head-right">
          <button type="button" class="fc-icon-btn" title="Mở toàn màn hình" aria-label="Mở toàn màn hình" @click="goFull">
            <AppIcon name="external" :size="15" />
          </button>
          <button type="button" class="fc-icon-btn" title="Thu gọn" aria-label="Thu gọn" @click="open = false">
            <AppIcon name="x" :size="16" />
          </button>
        </div>
      </header>

      <div v-if="!activeId" class="fc-list">
        <div v-if="loadingList && !convs.length" class="fc-empty">Đang tải…</div>
        <div v-else-if="!convs.length" class="fc-empty">Chưa có cuộc trò chuyện nào.</div>
        <button
          v-for="c in convs"
          :key="c.id"
          type="button"
          class="fc-conv"
          @click="openConv(c.id)"
        >
          <div class="fc-conv-main">
            <span class="fc-conv-name">{{ c.name || 'Hội thoại' }}</span>
            <span v-if="c.last_message" class="fc-conv-sub">{{ lastPreview(c, myId) }}</span>
          </div>
          <span v-if="c.unread" class="fc-badge">{{ c.unread }}</span>
        </button>
      </div>

      <template v-else>
        <div ref="scrollEl" class="fc-msgs">
          <div v-if="loadingMsgs" class="fc-empty">Đang tải tin nhắn…</div>
          <div
            v-for="m in messages"
            :key="m.id"
            :class="['fc-msg', { mine: m.user_id === myId }]"
          >
            <div v-if="m.user_id !== myId" class="fc-msg-sender">{{ m.user_name || m.bot_name }}</div>
            <div class="fc-msg-body">{{ m.recalled ? 'Tin nhắn đã được thu hồi' : m.body }}</div>
          </div>
        </div>
        <form class="fc-compose" @submit.prevent="send">
          <input v-model="draft" type="text" placeholder="Nhập tin nhắn…" maxlength="2000" aria-label="Nội dung tin nhắn" />
          <button type="submit" class="fc-send" :disabled="sending || !draft.trim()" aria-label="Gửi">
            <AppIcon name="send" :size="15" />
          </button>
        </form>
      </template>
    </div>

    <button
      type="button"
      class="fc-fab"
      :aria-label="unread ? `Tin nhắn (${unread} chưa đọc)` : 'Mở nhắn tin nhanh'"
      @click="toggle"
    >
      <AppIcon name="comment" :size="20" />
      <span v-if="unread" class="fc-fab-badge">{{ unread > 99 ? '99+' : unread }}</span>
    </button>
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { chatApi } from '@/api/chat';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import { lastPreview, useChatEvents } from './chatUtils';

const props = defineProps({
  unread: { type: Number, default: 0 }
});

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();

const open = ref(false);
const convs = ref([]);
const loadingList = ref(false);
const activeId = ref(null);
const messages = ref([]);
const loadingMsgs = ref(false);
const draft = ref('');
const sending = ref(false);
const scrollEl = ref(null);

const myId = computed(() => Number(auth.user?.id));
const visible = computed(() => auth.isAuthenticated && !auth.previewMode && !route.path.startsWith('/chat'));
const activeConv = computed(() => convs.value.find((c) => c.id === activeId.value) || null);

async function loadList() {
  loadingList.value = true;
  try {
    const res = await chatApi.list();
    convs.value = Array.isArray(res) ? res : (res?.items || []);
  } catch {
    convs.value = [];
  } finally {
    loadingList.value = false;
  }
}

async function openConv(id) {
  activeId.value = id;
  loadingMsgs.value = true;
  messages.value = [];
  try {
    const res = await chatApi.messages(id, { limit: 30 });
    const list = Array.isArray(res) ? res : (res?.messages || res?.items || []);
    messages.value = list;
    const last = list[list.length - 1];
    if (last?.id) chatApi.read(id, last.id).catch(() => {});
  } catch {
    messages.value = [];
  } finally {
    loadingMsgs.value = false;
    await nextTick();
    if (scrollEl.value) scrollEl.value.scrollTop = scrollEl.value.scrollHeight;
  }
}

async function send() {
  const body = draft.value.trim();
  if (!body || !activeId.value || sending.value) return;
  sending.value = true;
  try {
    const msg = await chatApi.send(activeId.value, { body });
    draft.value = '';
    if (msg) await append(msg);
  } catch (e) {
    toast.push(e?.message || 'Không gửi được tin nhắn.', 'danger');
  } finally {
    sending.value = false;
  }
}

function toggle() {
  open.value = !open.value;
  if (open.value) loadList();
}

function goFull() {
  const target = activeId.value ? `/chat/${activeId.value}` : '/chat';
  open.value = false;
  router.push(target);
}

/** Thêm tin vào khung đang mở; tin của chính mình có thể đến qua SSE trước khi POST trả về. */
async function append(m) {
  if (messages.value.some((x) => x.id === m.id)) return;
  messages.value.push(m);
  await nextTick();
  if (scrollEl.value) scrollEl.value.scrollTop = scrollEl.value.scrollHeight;
}

// Sự kiện: message.new / message.update {conversation_id, message}, read {user_id}, typing, conversation.*
useChatEvents(async (type, d) => {
  if (!visible.value || type === 'typing') return;
  const m = d.message;
  if (!open.value) {
    if (type !== 'message.new' || !m || m.kind === 'system' || m.user_id === myId.value) return;
    await loadList();
    const c = convs.value.find((x) => x.id === d.conversation_id);
    // Chỉ báo nổi tin 1-1, bỏ hội thoại đã tắt thông báo.
    if (c?.kind !== 'direct' || c.muted) return;
    toast.push(`Tin nhắn mới: ${m.user_name || m.bot_name || ''}: ${m.body || '[Tệp đính kèm]'}`.slice(0, 160), 'info', 4000);
    return;
  }
  if (!activeId.value) {
    if (type !== 'read' || d.user_id === myId.value) loadList();
    return;
  }
  if (d.conversation_id !== activeId.value || !m) return;
  if (type === 'message.new' && !m.thread_root_id) {
    await append(m);
    chatApi.read(activeId.value, m.id).catch(() => {});
  } else if (type === 'message.update') {
    const i = messages.value.findIndex((x) => x.id === m.id);
    if (i >= 0) messages.value[i] = m;
  }
});
</script>

<style scoped>
.fc-wrap { position: fixed; right: 20px; bottom: 20px; z-index: 900; display: flex; flex-direction: column; align-items: flex-end; gap: 10px; }
.fc-fab { position: relative; width: 50px; height: 50px; border-radius: 50%; border: 0; background: var(--accent); color: #fff; display: grid; place-items: center; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25); cursor: pointer; }
.fc-fab:hover { background: var(--accent-strong); }
.fc-fab-badge { position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 99px; background: var(--danger); color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.fc-panel { width: 340px; max-width: calc(100vw - 32px); height: 420px; max-height: calc(100vh - 110px); border-radius: 14px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 16px 40px rgba(15, 23, 42, 0.22); display: flex; flex-direction: column; overflow: hidden; }
.fc-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid var(--border); background: var(--surface-2); }
.fc-head-left, .fc-head-right { display: flex; align-items: center; gap: 6px; min-width: 0; }
.fc-icon-btn { width: 30px; height: 30px; border-radius: 7px; border: 0; background: transparent; color: var(--ink-soft); display: grid; place-items: center; cursor: pointer; }
.fc-icon-btn:hover { background: var(--surface-3); color: var(--ink); }
.fc-list { flex: 1; overflow: auto; }
.fc-empty { padding: 24px; text-align: center; color: var(--ink-faint); font-size: 13px; }
.fc-conv { width: 100%; border: 0; border-bottom: 1px solid var(--border); background: transparent; padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: left; cursor: pointer; }
.fc-conv:hover { background: var(--surface-2); }
.fc-conv-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.fc-conv-name { font-weight: 600; font-size: 13px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fc-conv-sub { font-size: 12px; color: var(--ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fc-badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 99px; background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; flex-shrink: 0; }
.fc-msgs { flex: 1; overflow: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.fc-msg { align-self: flex-start; max-width: 82%; padding: 6px 10px; border-radius: 10px; background: var(--surface-2); font-size: 13px; }
.fc-msg.mine { align-self: flex-end; background: var(--accent); color: #fff; }
.fc-msg-sender { font-size: 11px; font-weight: 600; color: var(--ink-faint); margin-bottom: 2px; }
.fc-msg-body { word-break: break-word; white-space: pre-wrap; }
.fc-compose { display: flex; gap: 6px; padding: 8px; border-top: 1px solid var(--border); }
.fc-compose input { flex: 1; min-width: 0; border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; font-size: 13px; background: var(--surface); color: var(--ink); }
.fc-send { width: 34px; height: 34px; border-radius: 8px; border: 0; background: var(--accent); color: #fff; display: grid; place-items: center; cursor: pointer; }
.fc-send:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
