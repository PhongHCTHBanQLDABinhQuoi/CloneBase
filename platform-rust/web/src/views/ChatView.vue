<template>
  <div>
    <PageHeader
      title="Tin nhắn nội bộ"
      subtitle="Trao đổi trực tiếp, kênh nhóm chuyên môn và chia sẻ hồ sơ nhanh"
      badge="chat"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadConversations">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
      <span><strong>Không tải được cuộc trò chuyện:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadConversations">Thử lại</BaseButton>
    </div>

    <div class="chat-shell">
      <aside :class="['chat-list-pane', { 'mob-hide': !!activeConv }]">
        <div class="chat-search">
          <NInput v-model:value="search" clearable placeholder="Tìm cuộc trò chuyện...">
            <template #prefix><AppIcon name="search" :size="14" /></template>
          </NInput>
        </div>

        <SkeletonBlock v-if="loading" :count="4" :height="54" style="padding: 12px" />
        <div v-else-if="filteredConvs.length" class="conv-list">
          <button
            v-for="c in filteredConvs"
            :key="c.id"
            type="button"
            :class="['conv-item', { active: activeConv?.id === c.id }]"
            @click="selectConv(c)"
          >
            <span class="conv-av">{{ convInitials(c.title || c.name) }}</span>
            <div class="conv-meta">
              <div class="conv-top">
                <b>{{ c.title || c.name || 'Kênh nội bộ' }}</b>
                <span v-if="c.unread_count" class="unread-dot tabular">{{ c.unread_count }}</span>
              </div>
              <div class="conv-last">{{ c.last_message || 'Nhấn để mở trao đổi' }}</div>
            </div>
          </button>
        </div>
        <EmptyState v-else icon="comment" title="Chưa có cuộc trò chuyện" description="Các kênh trao đổi nội bộ sẽ hiển thị tại đây." style="margin: 12px" />
      </aside>

      <section :class="['chat-main-pane', { 'mob-hide': !activeConv }]">
        <template v-if="activeConv">
          <header class="chat-head">
            <button type="button" class="back-btn" aria-label="Quay lại danh sách" @click="activeConv = null">
              <AppIcon name="list" :size="16" />
            </button>
            <div>
              <strong>{{ activeConv.title || activeConv.name }}</strong>
              <div class="faint">{{ activeConv.member_count ? `${activeConv.member_count} thành viên` : 'Trao đổi nội bộ' }}</div>
            </div>
          </header>

          <div class="msg-scroll">
            <div v-if="msgError" class="error-banner" role="alert" style="margin-bottom: 12px">
              <span><strong>Không tải được tin nhắn:</strong> {{ msgError }}</span>
              <BaseButton variant="secondary" size="sm" @click="selectConv(activeConv)">Thử lại</BaseButton>
            </div>
            <SkeletonBlock v-else-if="msgLoading" :count="3" :height="48" />
            <div v-else-if="messages.length" class="msg-list">
              <div v-for="m in messages" :key="m.id" :class="['msg-bubble', { mine: m.is_mine || (auth.user?.id && m.sender_id === auth.user.id) }]">
                <div class="msg-who">
                  <b>{{ m.sender_name || m.user_name || 'Thành viên' }}</b>
                  <span class="mono">{{ String(m.created_at || '').slice(11, 16) }}</span>
                </div>
                <div class="msg-body">{{ m.body || m.content }}</div>
              </div>
            </div>
            <EmptyState v-else icon="comment" title="Chưa có tin nhắn" description="Gửi tin nhắn đầu tiên để bắt đầu trao đổi." />
          </div>

          <form class="chat-compose" @submit.prevent="sendMsg">
            <NInput v-model:value="draft" placeholder="Nhập nội dung tin nhắn..." :input-props="{ 'aria-label': 'Nội dung tin nhắn' }" />
            <BaseButton type="submit" :loading="sending" :disabled="!draft.trim()">
              <AppIcon name="send" :size="15" />
              <span>Gửi</span>
            </BaseButton>
          </form>
        </template>
        <EmptyState v-else icon="comment" title="Chọn một cuộc trò chuyện" description="Chọn kênh bên trái để xem lịch sử tin nhắn." style="margin: auto 24px" />
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';

const auth = useAuthStore();
const toast = useToastStore();

const search = ref('');
const loading = ref(false);
const loadError = ref('');
const conversations = ref([]);
const activeConv = ref(null);
const msgLoading = ref(false);
const msgError = ref('');
const messages = ref([]);
const draft = ref('');
const sending = ref(false);

const filteredConvs = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return conversations.value;
  return conversations.value.filter((c) => `${c.title || c.name || ''} ${c.last_message || ''}`.toLowerCase().includes(q));
});

function convInitials(name) {
  return String(name || 'N').trim().split(/\s+/).map((w) => w[0] || '').slice(0, 2).join('').toUpperCase() || 'C';
}

function loadSample() {
  conversations.value = [
    { id: 1, title: 'Kênh điều phối hành chính (mẫu)', member_count: 8, unread_count: 1, last_message: 'Vui lòng rà soát danh mục hồ sơ trước 16h.' },
    { id: 2, title: 'Nhóm kỹ thuật dự án (mẫu)', member_count: 6, unread_count: 0, last_message: 'Đã cập nhật bản vẽ hiện trạng.' }
  ];
  if (!activeConv.value) selectConv(conversations.value[0]);
}

async function loadConversations() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const res = await api.get('/api/chat/conversations');
    conversations.value = Array.isArray(res) ? res : (res?.conversations || res?.items || []);
    if (conversations.value.length && !activeConv.value) {
      await selectConv(conversations.value[0]);
    }
  } catch (e) {
    loadError.value = e?.message || 'Lỗi tải cuộc trò chuyện';
  } finally {
    loading.value = false;
  }
}

async function selectConv(c) {
  activeConv.value = c;
  if (auth.previewMode) {
    messages.value = [
      { id: 101, sender_name: 'Phòng HC-TH', created_at: '2026-12-11T09:10', body: 'Nội dung trao đổi minh họa phi-PII cho chế độ xem mẫu.', is_mine: false },
      { id: 102, sender_name: 'Chế độ xem mẫu', created_at: '2026-12-11T09:14', body: 'Đã tiếp nhận và kiểm tra.', is_mine: true }
    ];
    return;
  }
  msgLoading.value = true;
  msgError.value = '';
  try {
    const res = await api.get(`/api/chat/conversations/${c.id}/messages`);
    messages.value = Array.isArray(res) ? res : (res?.messages || res?.items || []);
    c.unread_count = 0;
    api.post(`/api/chat/conversations/${c.id}/read`, {}).catch(() => {});
  } catch (e) {
    msgError.value = e?.message || 'Lỗi tải lịch sử tin nhắn';
    messages.value = [];
  } finally {
    msgLoading.value = false;
  }
}

async function sendMsg() {
  const txt = draft.value.trim();
  if (!txt || !activeConv.value) return;
  if (auth.previewMode) {
    messages.value.push({ id: Date.now(), sender_name: 'Chế độ xem mẫu', created_at: '2026-12-11T10:00', body: txt, is_mine: true });
    draft.value = '';
    return;
  }
  sending.value = true;
  try {
    await api.post(`/api/chat/conversations/${activeConv.value.id}/messages`, { body: txt, content: txt });
    draft.value = '';
    await selectConv(activeConv.value);
  } catch (e) {
    toast.push(e?.message || 'Không gửi được tin nhắn', 'danger');
  } finally {
    sending.value = false;
  }
}

onMounted(loadConversations);
</script>

<style scoped>
.chat-shell {
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr);
  height: calc(100vh - 210px);
  min-height: 460px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  box-shadow: var(--sh-1);
  overflow: hidden;
}
.chat-list-pane {
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.chat-search {
  padding: 12px;
  border-bottom: 1px solid var(--border);
}
.conv-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px;
}
.conv-item {
  width: 100%;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  transition: background var(--t-fast);
}
.conv-item:hover { background: var(--surface-3); }
.conv-item.active { background: var(--row-selected); }
.conv-av {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 700;
  font-size: 12px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.conv-meta { flex: 1; min-width: 0; }
.conv-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 13.5px; color: var(--ink); }
.conv-top b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.conv-last { font-size: 12px; color: var(--ink-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
.unread-dot { min-width: 18px; height: 18px; padding: 0 5px; border-radius: var(--r-pill); background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.chat-main-pane { display: flex; flex-direction: column; min-height: 0; }
.chat-head { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--border); background: var(--surface-2); }
.back-btn { display: none; width: 40px; height: 40px; cursor: pointer; border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface); place-items: center; }
.msg-scroll { flex: 1; overflow-y: auto; padding: 16px; }
.msg-list { display: flex; flex-direction: column; gap: 10px; }
.msg-bubble { max-width: 78%; padding: 10px 14px; border-radius: 12px; background: var(--surface-2); border: 1px solid var(--border); }
.msg-bubble.mine { align-self: flex-end; background: var(--accent-soft); border-color: rgba(3, 105, 161, 0.25); }
.msg-who { display: flex; align-items: center; gap: 8px; font-size: 12px; margin-bottom: 4px; }
.msg-body { font-size: 13.5px; color: var(--ink); }
.chat-compose { display: flex; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); background: var(--surface-2); }
@media (max-width: 768px) {
  .chat-shell { grid-template-columns: 1fr; height: auto; min-height: 520px; }
  .mob-hide { display: none; }
  .back-btn { display: grid; }
}
</style>
