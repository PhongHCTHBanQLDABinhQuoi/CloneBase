<template>
  <div class="pane">
    <header class="head">
      <button type="button" class="icon back" aria-label="Quay lại danh sách" @click="$emit('back')"><AppIcon name="arrowLeft" :size="17" /></button>
      <template v-if="conv">
        <ChatAvatar :name="conv.name" :color="conv.kind === 'direct' ? conv.partner?.avatar_color : conv.color" :online="partnerOnline" />
        <button type="button" class="title" title="Thông tin hội thoại" @click="$emit('panel', 'info')">
          <b>{{ conv.name }}</b>
          <span>{{ subtitle }}</span>
        </button>
        <template v-if="conv.is_member">
          <button type="button" class="icon" title="Tìm trong hội thoại" aria-label="Tìm trong hội thoại" @click="$emit('panel', 'search')"><AppIcon name="search" :size="16" /></button>
          <button type="button" class="icon" title="Tin nhắn đã ghim" aria-label="Tin nhắn đã ghim" @click="$emit('panel', 'pins')">
            <AppIcon name="pin" :size="16" /><small v-if="conv.pinned_count">{{ conv.pinned_count }}</small>
          </button>
          <button type="button" class="icon" title="Tệp, ảnh đã chia sẻ" aria-label="Tệp đã chia sẻ" @click="$emit('panel', 'files')"><AppIcon name="paperclip" :size="16" /></button>
        </template>
        <button type="button" class="icon" title="Thành viên và thông tin" aria-label="Thành viên và thông tin" @click="$emit('panel', 'info')">
          <AppIcon :name="conv.kind === 'group' ? 'users' : 'user'" :size="16" />
        </button>
        <button v-if="conv.is_member && !conv.is_bot" type="button" class="icon" title="Thẻ, chủ đề, nhãn, liên kết mời" aria-label="Công cụ hội thoại" @click="toolsOpen = true"><AppIcon name="grid" :size="16" /></button>
        <NDropdown v-if="headMenu.length" trigger="click" :options="headMenu" @select="onHeadMenu">
          <button type="button" class="icon" aria-label="Tùy chọn"><AppIcon name="more" :size="16" /></button>
        </NDropdown>
      </template>
    </header>

    <StateView v-if="!conv" :state="loadState" :message="loadError" style="margin: 16px" @retry="init" />

    <div v-else-if="!conv.is_member" class="nonmember">
      <StateView state="forbidden" title="Bạn không phải thành viên" message="Quyền quản trị chỉ cho phép xem danh sách và quản lý thành viên, không xem nội dung tin nhắn.">
        <template #action><BaseButton @click="$emit('panel', 'info')">Thành viên và thông tin kênh</BaseButton></template>
      </StateView>
    </div>

    <template v-else>
      <button v-if="pins.length" type="button" class="pinbar" @click="jumpTo(pins[0].id)">
        <AppIcon name="pin" :size="13" />
        <span><b>{{ pins[0].user_name }}:</b> {{ pins[0].body || (pins[0].files?.length ? '[Tệp đính kèm]' : '') }}</span>
        <em v-if="pins.length > 1">+{{ pins.length - 1 }} tin ghim</em>
      </button>

      <TabsBar v-if="!conv.is_bot" :conversation-id="conversationId" :can-add="!!conv.perms?.post" @navigate="(to) => $emit('navigate', to)" />

      <div ref="scroller" class="scroll" @scroll="onScroll" @load.capture="onImageLoad">
        <StateView :state="msgState" :message="msgError" icon="comment" title="Chưa có tin nhắn" @retry="loadInitial()">
          <div class="older">
            <BaseButton v-if="hasBefore" variant="ghost" size="sm" :loading="loadingOlder" @click="loadOlder">Tải tin nhắn cũ hơn</BaseButton>
            <span v-else>Bắt đầu cuộc trò chuyện</span>
          </div>
          <MessageItem
            v-for="(m, i) in messages"
            :key="m.id"
            :m="m"
            :me-id="meId"
            :show-day="i === 0 || String(messages[i - 1].created_at).slice(0, 10) !== String(m.created_at).slice(0, 10)"
            :cont="isContinuation(i)"
            :flash="flashId === m.id"
            :menu="menuFor(m)"
            :can-close-poll="m.poll?.created_by === meId || conv.my_role === 'admin'"
            @action="onAction"
            @react="react"
            @card-confirm="cardConfirm"
            @vote="vote"
            @close-poll="(msg) => (confirm = { kind: 'poll', m: msg })"
            @jump="jumpTo"
            @thread="(id) => $emit('thread', id)"
            @navigate="(to) => $emit('navigate', to)"
          />
          <div v-if="seenText" class="seen" :title="seenTitle">
            <span>{{ seenText }}</span>
            <ChatAvatar v-for="r in (readers || []).slice(0, 5)" :key="r.user_id" :name="r.full_name" :color="r.avatar_color" :size="18" />
            <span v-if="(readers || []).length > 5">+{{ readers.length - 5 }}</span>
          </div>
        </StateView>
      </div>

      <div class="status">
        <span>{{ typingText }}</span>
        <BaseButton v-if="newBelow || hasAfter" size="sm" variant="secondary" @click="goBottom">
          <AppIcon name="arrowDown" :size="13" /><span>{{ newBelow ? 'Tin nhắn mới' : 'Về cuối' }}</span>
        </BaseButton>
      </div>

      <MessageComposer
        v-if="conv.perms?.post"
        ref="composer"
        :members="conv.members"
        :me-id="meId"
        :reply-to="replyTo"
        :allow-poll="conv.kind === 'group'"
        :send="send"
        :conversation-id="conversationId"
        @cancel-reply="replyTo = null"
        @typing="sendTyping"
        @poll="pollOpen = true"
        @edit-last="editLast"
      />
      <div v-else class="readonly">
        <template v-if="conv.is_bot">
          Trợ lý điều hành gửi bản tin tự động mỗi sáng ngày làm việc.
          <button type="button" @click="$emit('navigate', '/chat?tab=assistant')">Bật, tắt hoặc gửi thử</button>
        </template>
        <template v-else>Chỉ quản trị kênh được gửi tin nhắn trong kênh này. Bạn vẫn có thể thả cảm xúc.</template>
      </div>
    </template>

    <GroupToolsModal
      v-if="conv?.is_member"
      :open="toolsOpen"
      :conv="conv"
      @close="toolsOpen = false"
      @sent="onSent"
      @changed="$emit('changed')"
      @open-conversation="(id) => $emit('navigate', `/chat?c=${id}`)"
    />
    <PollModal :open="pollOpen" :conversation-id="conversationId" @close="pollOpen = false" @created="onSent" />
    <ForwardModal :open="!!forwardMsg" :message="forwardMsg" :conversations="conversations" :me-id="meId" @close="forwardMsg = null" />
    <TaskModal :open="!!taskMsg" :message="taskMsg" :conversation-name="conv?.name || ''" :me-id="meId" @close="taskMsg = null" @created="refreshMessage" />
    <RequestModal :open="!!requestMsg" :message="requestMsg" :conversation-name="conv?.name || ''" @close="requestMsg = null" @created="onRequestCreated" />
    <BaseModal :open="!!editing" title="Sửa tin nhắn" @close="editing = null">
      <NInput v-model:value="editText" type="textarea" :rows="5" maxlength="5000" show-count />
      <template #footer>
        <BaseButton variant="ghost" @click="editing = null">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="saveEdit">Lưu</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal
      :open="!!confirm"
      :title="confirm?.kind === 'poll' ? 'Đóng bình chọn' : 'Thu hồi tin nhắn'"
      :message="confirm?.kind === 'poll' ? 'Sau khi đóng không ai bình chọn được nữa.' : 'Nội dung và tệp đính kèm sẽ bị gỡ với mọi người trong hội thoại.'"
      :ok-text="confirm?.kind === 'poll' ? 'Đóng bình chọn' : 'Thu hồi'"
      :danger="confirm?.kind !== 'poll'"
      :loading="busy"
      @close="confirm = null"
      @confirm="runConfirm"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { NDropdown, NInput } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import ChatAvatar from './ChatAvatar.vue';
import MessageItem from './MessageItem.vue';
import MessageComposer from './MessageComposer.vue';
import PollModal from './PollModal.vue';
import ForwardModal from './ForwardModal.vue';
import TaskModal from './TaskModal.vue';
import RequestModal from './RequestModal.vue';
import TabsBar from './TabsBar.vue';
import GroupToolsModal from './GroupToolsModal.vue';
import { REACTIONS, reactionLabel, SCOPE_LABELS, mergeMessage, msOf, shortName, useChatEvents } from './chatUtils';

const props = defineProps({
  conversationId: { type: Number, required: true },
  conversations: { type: Array, default: () => [] },
  online: { type: Set, required: true },
  meId: { type: Number, default: 0 },
  targetMessage: { type: Number, default: null },
  openThread: { type: Boolean, default: false }
});
const emit = defineEmits(['back', 'panel', 'thread', 'navigate', 'detail', 'changed', 'gone']);

const auth = useAuthStore();
const toast = useToastStore();
const cid = props.conversationId;

const conv = ref(null);
const loadState = ref('loading');
const loadError = ref('');
const messages = ref([]);
const msgLoading = ref(true);
const msgError = ref('');
const hasBefore = ref(false);
const hasAfter = ref(false);
const loadingOlder = ref(false);
const pins = ref([]);
const scroller = ref(null);
const composer = ref(null);
const replyTo = ref(null);
const newBelow = ref(false);
const flashId = ref(null);
const typers = ref(new Map());
const pollOpen = ref(false);
const toolsOpen = ref(false);
const forwardMsg = ref(null);
const taskMsg = ref(null);
const requestMsg = ref(null);
const editing = ref(null);
const editText = ref('');
const confirm = ref(null);
const busy = ref(false);
let stick = true;
let loadingNewer = false;
let readTimer = null;
let typingTimer = null;
let flashTimer = null;
let detailTimer = null;
let alive = true;

const msgState = computed(() => (msgLoading.value ? 'loading' : msgError.value ? 'error' : messages.value.length ? 'ready' : 'empty'));
const partnerOnline = computed(() => conv.value?.kind === 'direct' && props.online.has(conv.value.partner?.user_id));
const subtitle = computed(() => {
  const c = conv.value;
  if (c.is_bot) return 'Trợ lý tự động';
  if (c.kind === 'direct') return [partnerOnline.value ? 'Đang trực tuyến' : 'Ngoại tuyến', c.partner?.title].filter(Boolean).join(' · ');
  const n = c.members.filter((m) => m.user_id !== props.meId && props.online.has(m.user_id)).length;
  return [
    `${c.member_count} thành viên`,
    n && `${n} đang trực tuyến`,
    c.auto_scope && SCOPE_LABELS[c.auto_scope],
    c.admin_only_post && 'Chỉ quản trị đăng',
    c.muted && 'Đã tắt thông báo'
  ].filter(Boolean).join(' · ');
});
const headMenu = computed(() => {
  const c = conv.value;
  if (!c?.is_member) return [];
  return [
    { key: 'pin', label: c.pinned ? 'Bỏ ghim hội thoại' : 'Ghim hội thoại lên đầu' },
    { key: 'mute', label: c.muted ? 'Bật thông báo' : 'Tắt thông báo' }
  ];
});

const lastText = computed(() => [...messages.value].reverse().find((m) => m.kind === 'text'));
const readers = computed(() => {
  const last = lastText.value;
  if (!last || last.user_id !== props.meId || hasAfter.value) return null;
  return conv.value.members.filter((m) => m.user_id !== props.meId && m.last_read_id >= last.id);
});
const seenText = computed(() => {
  if (!readers.value) return '';
  if (!readers.value.length) return 'Đã gửi';
  return conv.value.kind === 'direct' ? 'Đã xem' : `${readers.value.length} người đã xem`;
});
const seenTitle = computed(() => (readers.value || []).map((r) => r.full_name).join(', '));
const typingText = computed(() => {
  const names = [...typers.value.values()].map((v) => shortName(v.name));
  if (!names.length) return '';
  return `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` và ${names.length - 3} người khác` : ''} đang soạn tin...`;
});

function isContinuation(i) {
  const m = messages.value[i];
  const p = messages.value[i - 1];
  return !!p && p.kind === 'text' && m.kind === 'text' && p.user_id === m.user_id
    && String(p.created_at).slice(0, 10) === String(m.created_at).slice(0, 10) && msOf(m.created_at) - msOf(p.created_at) < 300000;
}
function canModify(m) {
  if (m.user_id !== props.meId || m.kind !== 'text' || m.recalled) return false;
  const h = conv.value.edit_window_hours;
  return !h || Date.now() - msOf(m.created_at) < h * 3600000;
}
function menuFor(m) {
  if (m.kind === 'system') return [];
  const post = conv.value.perms?.post;
  const notPoll = m.kind !== 'poll';
  return [
    { key: 'emoji', label: 'Thả cảm xúc', children: REACTIONS.map((e) => ({ key: `r:${e}`, label: reactionLabel(e) })) },
    post && notPoll && { key: 'reply', label: 'Trả lời trích dẫn' },
    { key: 'thread', label: m.thread_count ? `Xem luồng (${m.thread_count} trả lời)` : 'Trả lời trong luồng' },
    { key: 'forward', label: 'Chuyển tiếp' },
    { key: 'save', label: m.saved ? 'Bỏ lưu tin' : 'Lưu tin' },
    notPoll && auth.hasPerm('tasks.create') && { key: 'task', label: 'Tạo công việc từ tin này' },
    notPoll && { key: 'request', label: 'Lập đề xuất từ tin này' },
    conv.value.perms?.pin && { key: 'pin', label: m.pinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn' },
    m.user_id === props.meId && !m.urgent && !m.recalled && { key: 'urgent', label: 'Nhắc khẩn mọi người' },
    { key: 'link', label: 'Sao chép liên kết tin' },
    m.body && { key: 'copy', label: 'Sao chép nội dung' },
    canModify(m) && m.body !== null && { key: 'edit', label: 'Sửa tin nhắn' },
    canModify(m) && { key: 'recall', label: 'Thu hồi' }
  ].filter(Boolean);
}

const fail = (e) => toast.push(e.message, 'danger');

function replaceMessage(next) {
  const i = messages.value.findIndex((x) => x.id === next.id);
  if (i < 0) return null;
  const old = messages.value[i];
  messages.value.splice(i, 1, mergeMessage(old, next));
  return old;
}
async function refreshMessage(id) {
  try { replaceMessage(await chatApi.message(id)); } catch { /* giữ bản đang hiển thị */ }
}
async function loadPins() {
  if (!conv.value?.is_member || !conv.value.pinned_count) { pins.value = []; return; }
  try { pins.value = await chatApi.pins(cid); } catch { pins.value = []; }
}
async function refreshDetail() {
  try {
    const c = await chatApi.detail(cid);
    const was = conv.value?.is_member;
    conv.value = c;
    emit('detail', c);
    if (was && !c.is_member) return emit('gone');
    if (!was && c.is_member) await loadInitial();
    loadPins();
  } catch (e) {
    if (e.status === 403 || e.status === 404) emit('gone');
  }
}
function refreshDetailSoon() {
  clearTimeout(detailTimer);
  detailTimer = setTimeout(refreshDetail, 300);
}

async function scrollBottom() {
  await nextTick();
  const s = scroller.value;
  if (!s) return;
  s.scrollTop = s.scrollHeight;
  requestAnimationFrame(() => { s.scrollTop = s.scrollHeight; });
  stick = true;
  newBelow.value = false;
}
async function flash(id) {
  await nextTick();
  scroller.value?.querySelector(`[data-mid="${id}"]`)?.scrollIntoView({ block: 'center' });
  flashId.value = id;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flashId.value = null; }, 1800);
}
async function loadInitial(around = null) {
  msgError.value = '';
  msgLoading.value = !messages.value.length;
  try {
    const r = await chatApi.messages(cid, around ? { around, limit: 40 } : { limit: 40 });
    messages.value = r.items;
    hasBefore.value = r.has_more_before;
    hasAfter.value = r.has_more_after;
  } catch (e) {
    msgError.value = e.message;
    return;
  } finally {
    msgLoading.value = false;
  }
  if (around && messages.value.some((m) => m.id === around)) {
    stick = false;
    flash(around);
  } else {
    await scrollBottom();
  }
  markRead();
}
async function jumpTo(id) {
  if (messages.value.some((m) => m.id === id)) { stick = false; return flash(id); }
  try {
    const r = await chatApi.messages(cid, { around: id, limit: 40 });
    messages.value = r.items;
    hasBefore.value = r.has_more_before;
    hasAfter.value = r.has_more_after;
    stick = false;
    flash(id);
  } catch (e) { fail(e); }
}
async function loadOlder() {
  if (loadingOlder.value || !hasBefore.value || !messages.value.length) return;
  loadingOlder.value = true;
  try {
    const r = await chatApi.messages(cid, { before: messages.value[0].id, limit: 30 });
    const s = scroller.value;
    const h0 = s.scrollHeight;
    const t0 = s.scrollTop;
    messages.value = [...r.items.filter((m) => !messages.value.some((x) => x.id === m.id)), ...messages.value];
    hasBefore.value = r.has_more_before;
    await nextTick();
    s.scrollTop = s.scrollHeight - h0 + t0;
  } catch (e) { fail(e); } finally { loadingOlder.value = false; }
}
async function loadNewer() {
  if (loadingNewer || !hasAfter.value || !messages.value.length) return;
  loadingNewer = true;
  try {
    const r = await chatApi.messages(cid, { after: messages.value[messages.value.length - 1].id, limit: 50 });
    messages.value = [...messages.value, ...r.items.filter((m) => !messages.value.some((x) => x.id === m.id))];
    hasAfter.value = r.has_more_after;
    markRead();
  } catch (e) { fail(e); } finally { loadingNewer = false; }
}
function onScroll() {
  const s = scroller.value;
  if (!s || msgLoading.value) return;
  stick = s.scrollHeight - s.scrollTop - s.clientHeight < 60;
  if (stick) {
    newBelow.value = false;
    if (hasAfter.value) loadNewer();
    else markRead();
  }
  if (s.scrollTop < 80 && hasBefore.value) loadOlder();
}
// Ảnh tải xong làm đổi chiều cao: giữ vị trí cuối nếu đang ở cuối
function onImageLoad() {
  if (stick) scrollBottom();
}
async function goBottom() {
  if (hasAfter.value) await loadInitial();
  else { await scrollBottom(); markRead(); }
}
function markRead() {
  clearTimeout(readTimer);
  readTimer = setTimeout(async () => {
    if (!alive || document.visibilityState !== 'visible' || hasAfter.value || !stick || !scroller.value?.offsetParent) return;
    const last = messages.value[messages.value.length - 1];
    if (!last || last.id <= (conv.value.last_read_id || 0)) return;
    conv.value.last_read_id = last.id;
    try {
      await chatApi.read(cid, last.id);
      emit('changed');
      window.dispatchEvent(new CustomEvent('qtdh:notif-read'));
    } catch { /* sẽ đánh dấu lại lần sau */ }
  }, 400);
}

async function onSent(m) {
  if (hasAfter.value) await loadInitial();
  else {
    if (!messages.value.some((x) => x.id === m.id)) messages.value.push(m);
    await scrollBottom();
  }
  conv.value.last_read_id = Math.max(conv.value.last_read_id || 0, m.id);
  emit('changed');
}
async function send({ body, file_ids }) {
  try {
    const m = await chatApi.send(cid, { body, file_ids, reply_to_id: replyTo.value?.id ?? null });
    replyTo.value = null;
    await onSent(m);
    return true;
  } catch (e) {
    fail(e);
    return false;
  }
}
const sendTyping = () => chatApi.typing(cid).catch(() => {});

async function react(m, emoji) {
  try { replaceMessage(await chatApi.react(m.id, emoji)); } catch (e) { fail(e); }
}
async function cardConfirm(m) {
  try { replaceMessage(await chatApi.cardConfirm(m.id)); } catch (e) { fail(e); }
}
async function vote(m, ids) {
  try { replaceMessage(await chatApi.vote(m.id, ids)); toast.push('Đã ghi nhận bình chọn', 'ok'); } catch (e) { fail(e); }
}
function startEdit(m) {
  editing.value = m;
  editText.value = m.body || '';
}
function editLast() {
  const last = [...messages.value].reverse().find((m) => canModify(m) && m.body);
  if (last) startEdit(last);
}
async function saveEdit() {
  if (editText.value === editing.value.body) { editing.value = null; return; }
  busy.value = true;
  try {
    replaceMessage(await chatApi.edit(editing.value.id, editText.value));
    editing.value = null;
  } catch (e) { fail(e); } finally { busy.value = false; }
}
async function runConfirm() {
  const { kind, m } = confirm.value;
  busy.value = true;
  try {
    replaceMessage(kind === 'poll' ? await chatApi.closePoll(m.id) : await chatApi.recall(m.id));
    confirm.value = null;
    if (kind !== 'poll') refreshDetail();
  } catch (e) { fail(e); } finally { busy.value = false; }
}
async function togglePin(m) {
  try {
    replaceMessage(await chatApi.pinMessage(m.id, !m.pinned));
    toast.push(m.pinned ? 'Đã bỏ ghim' : 'Đã ghim tin nhắn', 'ok');
    refreshDetail();
  } catch (e) { fail(e); }
}
async function toggleSave(m) {
  try {
    const r = await chatApi.save(m.id, !m.saved);
    replaceMessage({ ...m, saved: r.saved });
    toast.push(r.saved ? 'Đã lưu tin, xem lại ở thẻ Tin đã lưu' : 'Đã bỏ lưu', 'ok');
  } catch (e) { fail(e); }
}
async function onAction(key, m) {
  if (key.startsWith('r:')) return react(m, key.slice(2));
  if (key === 'reply') { replyTo.value = m; composer.value?.focus(); }
  else if (key === 'thread') emit('thread', m.id);
  else if (key === 'forward') forwardMsg.value = m;
  else if (key === 'save') toggleSave(m);
  else if (key === 'task') taskMsg.value = m;
  else if (key === 'request') requestMsg.value = m;
  else if (key === 'pin') togglePin(m);
  else if (key === 'urgent') {
    try { replaceMessage(await chatApi.urgent(m.id)); toast.push('Đã nhắc khẩn', 'ok'); } catch (e) { fail(e); }
  }
  else if (key === 'edit') startEdit(m);
  else if (key === 'recall') confirm.value = { kind: 'recall', m };
  else if (key === 'link' || key === 'copy') {
    const text = key === 'link' ? `${location.origin}${import.meta.env.BASE_URL}chat?c=${cid}&msg=${m.id}` : m.body;
    toast.push((await copyToClipboard(text)) ? 'Đã sao chép' : 'Không sao chép được', 'info');
  }
}
async function onHeadMenu(key) {
  const c = conv.value;
  try {
    if (key === 'pin') await chatApi.pin(cid, !c.pinned);
    else await chatApi.mute(cid, !c.muted);
    await refreshDetail();
    emit('changed');
  } catch (e) { fail(e); }
}
function onRequestCreated(id) {
  emit('navigate', `/requests/${id}`);
}

useChatEvents((type, d) => {
  if (!conv.value || d.conversation_id !== cid) return;
  if (type === 'conversation.removed') return emit('gone');
  if (type === 'conversation.update') return refreshDetailSoon();
  if (!conv.value.is_member) return;
  if (type === 'message.new') {
    const m = d.message;
    if (!m || m.thread_root_id || messages.value.some((x) => x.id === m.id)) return;
    if (hasAfter.value) { newBelow.value = true; return; }
    typers.value.delete(m.user_id);
    const follow = stick || m.user_id === props.meId;
    messages.value.push(m);
    if (m.kind === 'system') refreshDetailSoon();
    if (follow) scrollBottom().then(markRead);
    else newBelow.value = true;
  } else if (type === 'message.update' && d.message) {
    const cur = messages.value.find((x) => x.id === d.message.id);
    if (cur && (d.message.kind === 'poll' || d.message.links?.length)) return refreshMessage(d.message.id);
    const old = replaceMessage(d.message);
    if (!old || old.pinned !== d.message.pinned) refreshDetailSoon();
  } else if (type === 'typing' && d.user_id !== props.meId) {
    typers.value.set(d.user_id, { name: d.full_name, until: Date.now() + 5000 });
  } else if (type === 'read') {
    const mb = conv.value.members.find((x) => x.user_id === d.user_id);
    if (mb) mb.last_read_id = Math.max(mb.last_read_id || 0, d.last_read_id);
    if (d.user_id === props.meId) conv.value.last_read_id = Math.max(conv.value.last_read_id || 0, d.last_read_id);
  }
});

function onVisible() {
  if (document.visibilityState !== 'visible' || !conv.value?.is_member) return;
  // Bù tin đến trong lúc tab bị ẩn / mất kết nối SSE
  if (!hasAfter.value && messages.value.length) {
    hasAfter.value = true;
    loadNewer().then(() => { if (stick) scrollBottom(); });
  }
}
async function init() {
  loadState.value = 'loading';
  try {
    conv.value = await chatApi.detail(cid);
    emit('detail', conv.value);
  } catch (e) {
    loadError.value = e.message;
    loadState.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
    return;
  }
  if (!conv.value.is_member) return;
  loadPins();
  let around = props.targetMessage;
  if (around) {
    try {
      const loc = await chatApi.locate(around);
      if (loc.thread_root_id) { around = loc.thread_root_id; emit('thread', around); }
      else if (props.openThread) emit('thread', around);
    } catch { around = null; }
  }
  await loadInitial(around);
}

defineExpose({ jumpTo, refreshDetail, refreshMessage });

onMounted(() => {
  init();
  document.addEventListener('visibilitychange', onVisible);
  typingTimer = setInterval(() => {
    for (const [k, v] of typers.value) if (v.until < Date.now()) typers.value.delete(k);
  }, 1500);
});
onBeforeUnmount(() => {
  alive = false;
  clearTimeout(readTimer);
  clearTimeout(flashTimer);
  clearTimeout(detailTimer);
  clearInterval(typingTimer);
  document.removeEventListener('visibilitychange', onVisible);
});
</script>

<style scoped>
.pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; height: 100%; }
.head { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border-bottom: 1px solid var(--border); background: var(--surface-2); min-height: 57px; }
.title { flex: 1; min-width: 0; display: flex; flex-direction: column; text-align: left; border: 0; background: transparent; padding: 0; }
.title b, .title span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.title span { font-size: 12px; color: var(--ink-faint); }
.icon { display: inline-flex; align-items: center; justify-content: center; gap: 2px; min-width: 32px; height: 32px; border: 0; background: transparent; border-radius: var(--r-xs); color: var(--ink-soft); }
.icon:hover { background: var(--surface-3); color: var(--ink); }
.back { display: none; }
.pinbar { display: flex; align-items: center; gap: 8px; border: 0; border-bottom: 1px solid var(--border); background: var(--surface-2); padding: 6px 14px; font-size: 12.5px; text-align: left; }
.pinbar span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pinbar em { font-style: normal; color: var(--accent-strong); white-space: nowrap; }
.scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 14px; }
.older { text-align: center; font-size: 12px; color: var(--ink-faint); padding: 4px 0; }
.seen { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: 3px; text-align: right; font-size: 12px; color: var(--ink-faint); padding: 4px 0; }
.status { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 14px; min-height: 24px; font-size: 12px; color: var(--ink-faint); }
.readonly { border-top: 1px solid var(--border); padding: 14px; text-align: center; font-size: 13px; color: var(--ink-faint); }
.readonly button { border: 0; background: transparent; color: var(--accent-strong); text-decoration: underline; }
.nonmember { padding: 16px; }
@media (max-width: 768px) {
  .back { display: inline-flex; }
}
</style>
