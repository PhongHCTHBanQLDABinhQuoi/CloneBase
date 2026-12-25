<template>
  <div>
    <PageHeader title="Tin nhắn nội bộ" :subtitle="unreadText">
      <template #actions>
        <BaseButton variant="secondary" size="sm" @click="searchOpen = true"><AppIcon name="search" :size="14" /><span>Tìm mọi tin nhắn</span></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="directOpen = true"><AppIcon name="comment" :size="14" /><span>Nhắn tin mới</span></BaseButton>
        <BaseButton size="sm" @click="groupOpen = true"><AppIcon name="plus" :size="14" /><span>Tạo nhóm / kênh</span></BaseButton>
      </template>
    </PageHeader>

    <SubNav :model-value="tab" :tabs="tabs" @update:model-value="(k) => go({ tab: k === 'chat' ? '' : k })" />

    <div v-if="tab === 'chat'" :class="['shell', { 'with-panel': activeId && (panel || threadId), open: !!activeId }]">
      <aside class="col-list">
        <ChatSidebar
          :conversations="conversations"
          :active-id="activeId"
          :me-id="meId"
          :online="online"
          :loading="loading"
          :error="error"
          @open="openConversation"
          @reload="loadList"
          @start-direct="startDirect"
        />
      </aside>

      <section class="col-main">
        <ConversationPane
          v-if="activeId"
          :key="`${activeId}:${targetMessage || ''}`"
          ref="pane"
          :conversation-id="activeId"
          :conversations="conversations"
          :online="online"
          :me-id="meId"
          :target-message="targetMessage"
          :open-thread="getParam('thread') === '1'"
          @back="go({})"
          @panel="togglePanel"
          @thread="showThread"
          @navigate="navigate"
          @detail="(c) => (detail = c)"
          @changed="refreshList"
          @gone="onGone"
        />
        <StateView v-else state="empty" icon="comment" title="Chọn một cuộc trò chuyện" message="Chọn hội thoại ở cột bên trái hoặc bắt đầu cuộc trò chuyện mới." style="margin: auto 20px" />
      </section>

      <section v-if="activeId && (panel || threadId)" class="col-panel">
        <ThreadPanel
          v-if="threadId && detail?.id === activeId"
          :key="threadId"
          :root-id="threadId"
          :me-id="meId"
          :can-post="!!detail.perms?.post"
          :members="detail.members"
          :edit-window-hours="detail.edit_window_hours"
          @close="threadId = null"
          @navigate="navigate"
          @jump="jump"
        />
        <SidePanel
          v-else-if="panel"
          :key="`${activeId}:${panel}`"
          :mode="panel"
          :conversation-id="activeId"
          :online="online"
          :me-id="meId"
          :can-unpin="!!detail?.perms?.pin"
          @close="panel = ''"
          @changed="onPanelChanged"
          @gone="onGone"
          @open="openConversation"
          @jump="jump"
          @unpinned="onUnpinned"
        />
      </section>
    </div>

    <SavedTab v-else-if="tab === 'saved'" @pick="openHit" />
    <AssistantTab v-else-if="tab === 'assistant'" @open="(id) => { refreshList(); openConversation(id); }" />
    <AdminTab v-else-if="tab === 'admin'" :me-id="meId" @open="openConversation" />

    <BaseModal :open="directOpen" title="Nhắn tin mới" width="440px" @close="directOpen = false">
      <div class="field-group">
        <label>Người nhận</label>
        <UserSelect v-model="directUser" :exclude-ids="[meId]" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="directOpen = false">Hủy</BaseButton>
        <BaseButton :disabled="!directUser" @click="startDirect(directUser)">Bắt đầu trò chuyện</BaseButton>
      </template>
    </BaseModal>

    <GroupFormModal :open="groupOpen" @close="groupOpen = false" @saved="onCreated" />

    <BaseModal :open="searchOpen" title="Tìm trong mọi tin nhắn" width="640px" @close="searchOpen = false">
      <NInput v-model:value="searchText" clearable placeholder="Nhập ít nhất 2 ký tự (có dấu hoặc không)" @update:value="searchSoon" />
      <div v-if="searchText.trim().length >= 2" class="search-result">
        <StateView :state="searchState" :message="searchError" icon="search" title="Không tìm thấy tin nhắn phù hợp" @retry="runSearch">
          <HitList :items="searchItems" with-conversation @pick="openHit" />
        </StateView>
      </div>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import ChatSidebar from './chat/ChatSidebar.vue';
import ConversationPane from './chat/ConversationPane.vue';
import SidePanel from './chat/SidePanel.vue';
import ThreadPanel from './chat/ThreadPanel.vue';
import SavedTab from './chat/SavedTab.vue';
import AssistantTab from './chat/AssistantTab.vue';
import AdminTab from './chat/AdminTab.vue';
import GroupFormModal from './chat/GroupFormModal.vue';
import HitList from './chat/HitList.vue';
import { useChatEvents } from './chat/chatUtils';

const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const { route, router, getParam } = useUrlQuery();

const meId = computed(() => Number(auth.user?.id) || 0);
// Hỗ trợ cả /chat?c=12&msg=5 và (khi router có thêm) /chat/12?msg=5
const activeId = computed(() => Number(route.params.id || getParam('c')) || null);
const targetMessage = computed(() => Number(getParam('msg')) || null);
const tab = computed(() => {
  const t = getParam('tab', 'chat');
  if (t === 'admin' && !auth.hasPerm('chat.manage_all')) return 'chat';
  return ['chat', 'saved', 'assistant', 'admin'].includes(t) ? t : 'chat';
});

const conversations = ref([]);
const loading = ref(true);
const error = ref('');
const online = ref(new Set());
const detail = ref(null);
const panel = ref('');
const threadId = ref(null);
const pane = ref(null);
const directOpen = ref(false);
const directUser = ref(null);
const groupOpen = ref(false);
const searchOpen = ref(false);
const searchText = ref('');
const searchItems = ref([]);
const searchLoading = ref(false);
const searchError = ref('');
let listTimer = null;
let searchTimer = null;
let presenceTimer = null;
let goneId = null;

const unreadCount = computed(() => conversations.value.reduce((n, c) => n + (c.muted ? 0 : c.unread || 0), 0));
const unreadText = computed(() => {
  const convs = conversations.value.filter((c) => !c.muted && c.unread).length;
  return unreadCount.value ? `${unreadCount.value} tin chưa đọc trong ${convs} hội thoại` : 'Trao đổi trực tiếp và kênh nhóm nội bộ';
});
const tabs = computed(() => [
  { key: 'chat', label: 'Trò chuyện', count: unreadCount.value },
  { key: 'saved', label: 'Tin đã lưu' },
  { key: 'assistant', label: 'Trợ lý điều hành' },
  ...(auth.hasPerm('chat.manage_all') ? [{ key: 'admin', label: 'Quản lý kênh' }] : [])
]);
const searchState = computed(() => (searchLoading.value ? 'loading' : searchError.value ? 'error' : searchItems.value.length ? 'ready' : 'empty'));

function go(query) {
  return router.push({ path: '/chat', query });
}
function openConversation(id) {
  if (id === activeId.value && tab.value === 'chat') return;
  go({ c: String(id) });
}
function openHit(r) {
  searchOpen.value = false;
  go({ c: String(r.conversation_id), msg: String(r.id) });
}
function jump(r) {
  pane.value?.jumpTo(r.id);
  // Màn hẹp: khung phụ che khung tin, đóng lại để thấy tin
  if (window.innerWidth < 1100) { panel.value = ''; threadId.value = null; }
}
function navigate(to) {
  if (!to) return;
  const target = router.resolve(to);
  // Tuyến chưa có trong router (rơi về catch-all) → mở trang gốc của phân hệ
  const missing = target.matched.some((m) => m.path.includes('pathMatch'));
  router.push(missing ? `/${String(to).split(/[/?]/)[1]}` : to);
}
function togglePanel(mode) {
  threadId.value = null;
  panel.value = panel.value === mode ? '' : mode;
}
function showThread(id) {
  panel.value = '';
  threadId.value = id;
}

async function loadList() {
  error.value = '';
  try {
    conversations.value = await chatApi.list();
    refreshPresence();
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
function refreshList() {
  clearTimeout(listTimer);
  listTimer = setTimeout(loadList, 300);
}
async function refreshPresence() {
  if (document.visibilityState !== 'visible') return;
  const ids = new Set(conversations.value.filter((c) => c.partner).map((c) => c.partner.id));
  for (const m of detail.value?.members || []) ids.add(m.user_id);
  ids.delete(meId.value);
  if (!ids.size) return;
  try {
    const r = await chatApi.presence([...ids].slice(0, 300).join(','));
    online.value = new Set(r.online || []);
  } catch { /* không có máy chủ presence: hiển thị ngoại tuyến */ }
}
async function startDirect(userId) {
  try {
    const r = await chatApi.direct(userId);
    directOpen.value = false;
    directUser.value = null;
    await loadList();
    openConversation(r.id);
  } catch (e) { toast.push(e.message, 'danger'); }
}
function onCreated(c) {
  refreshList();
  openConversation(c.id);
}
function onGone() {
  // Khung tin, khung phụ và sự kiện thời gian thực có thể cùng báo một lần rời/xóa
  if (activeId.value && goneId === activeId.value) return;
  goneId = activeId.value;
  panel.value = '';
  threadId.value = null;
  detail.value = null;
  refreshList();
  if (tab.value === 'chat' && activeId.value) {
    toast.push('Hội thoại đã được đóng với bạn', 'info');
    go({});
  }
}
function onPanelChanged() {
  pane.value?.refreshDetail();
  refreshList();
}
function onUnpinned(id) {
  pane.value?.refreshMessage(id);
  pane.value?.refreshDetail();
}

async function runSearch() {
  const q = searchText.value.trim();
  if (q.length < 2) return;
  searchLoading.value = true;
  searchError.value = '';
  try {
    const r = await chatApi.search(q);
    if (q === searchText.value.trim()) searchItems.value = r;
  } catch (e) { searchError.value = e.message; } finally { searchLoading.value = false; }
}
function searchSoon() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 300);
}

useChatEvents((type, d) => {
  if (type === 'typing') return;
  if (type === 'read' && d.user_id !== meId.value) return;
  if (type === 'message.update' && !d.message?.recalled) return;
  refreshList();
});

watch(activeId, (id) => {
  if (id) goneId = null;
  panel.value = '';
  threadId.value = null;
  detail.value = null;
});
watch(detail, (c, old) => { if (c && c.id !== old?.id) refreshPresence(); });

// Liên kết chỉ có mã tin (/chat?msg=123): định vị hội thoại chứa tin rồi mở
async function locateTarget() {
  if (tab.value !== 'chat' || activeId.value || !targetMessage.value) return;
  try {
    const loc = await chatApi.locate(targetMessage.value);
    router.replace({ path: '/chat', query: { c: String(loc.conversation_id), msg: String(targetMessage.value) } });
  } catch (e) { toast.push(e.message, 'danger'); }
}

// Liên kết mời (/ui/chat?invite=…): vào nhóm rồi bỏ mã khỏi thanh địa chỉ.
async function joinFromLink() {
  const token = getParam('invite');
  if (!token) return;
  try {
    const r = await chatApi.joinInvite(token);
    await loadList();
    router.replace({ path: '/chat', query: { c: String(r.conversation_id) } });
    toast.push(r.joined ? 'Bạn đã vào nhóm' : 'Bạn đã ở trong nhóm này', 'ok');
  } catch (e) {
    router.replace({ path: '/chat' });
    toast.push(e.message, 'danger');
  }
}

onMounted(() => {
  dir.load();
  loadList();
  locateTarget();
  joinFromLink();
  presenceTimer = setInterval(refreshPresence, 60000);
});
onBeforeUnmount(() => {
  clearTimeout(listTimer);
  clearTimeout(searchTimer);
  clearInterval(presenceTimer);
});
</script>

<style scoped>
.shell {
  position: relative;
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  height: calc(100vh - 250px);
  min-height: 460px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  box-shadow: var(--sh-1);
  overflow: hidden;
}
.shell.with-panel { grid-template-columns: 280px minmax(0, 1fr) 320px; }
.col-list { border-right: 1px solid var(--border); min-height: 0; }
.col-main { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.col-panel { border-left: 1px solid var(--border); min-height: 0; min-width: 0; }
.search-result { margin-top: 10px; max-height: 55vh; overflow-y: auto; }
@media (max-width: 1099px) {
  .shell.with-panel { grid-template-columns: 280px minmax(0, 1fr); }
  .col-panel { position: absolute; top: 0; right: 0; bottom: 0; width: min(360px, 100%); background: var(--surface); box-shadow: var(--sh-3); z-index: 6; }
}
@media (max-width: 768px) {
  .shell, .shell.with-panel { grid-template-columns: minmax(0, 1fr); height: calc(100vh - 220px); }
  .shell:not(.open) .col-main { display: none; }
  .shell.open .col-list { display: none; }
  .col-panel { width: 100%; }
}
</style>
