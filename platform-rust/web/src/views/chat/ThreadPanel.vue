<template>
  <div class="panel">
    <header>
      <b>Luồng trả lời</b>
      <button type="button" aria-label="Đóng luồng" @click="$emit('close')"><AppIcon name="x" :size="16" /></button>
    </header>
    <div ref="scroller" class="content">
      <StateView :state="state" :message="error" @retry="load">
        <template v-if="root">
          <MessageItem :m="root" :me-id="meId" in-thread :can-close-poll="false" @react="react" @card-confirm="cardConfirm" @vote="vote" @navigate="(to) => $emit('navigate', to)" @jump="(id) => $emit('jump', { id })" />
          <div class="count">{{ items.length }} trả lời</div>
          <MessageItem v-for="m in items" :key="m.id" :m="m" :me-id="meId" in-thread :menu="menuFor(m)" @react="react" @card-confirm="cardConfirm" @action="onAction" @navigate="(to) => $emit('navigate', to)" />
        </template>
      </StateView>
    </div>
    <MessageComposer v-if="root && canPost" :members="members" :me-id="meId" :send="send" />
    <div v-else-if="root" class="readonly">Bạn không được gửi tin trong hội thoại này.</div>
    <ConfirmModal :open="!!recalling" title="Thu hồi tin nhắn" message="Nội dung và tệp đính kèm sẽ bị gỡ với mọi người trong hội thoại." danger @close="recalling = null" @confirm="recall" />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import MessageItem from './MessageItem.vue';
import MessageComposer from './MessageComposer.vue';
import { REACTIONS, reactionLabel, mergeMessage, msOf, useChatEvents } from './chatUtils';

const props = defineProps({
  rootId: { type: Number, required: true },
  meId: { type: Number, default: 0 },
  canPost: { type: Boolean, default: false },
  members: { type: Array, default: () => [] },
  editWindowHours: { type: Number, default: 24 }
});
defineEmits(['close', 'navigate', 'jump']);

const toast = useToastStore();
const root = ref(null);
const items = ref([]);
const error = ref('');
const scroller = ref(null);
const recalling = ref(null);
const state = computed(() => (root.value ? 'ready' : error.value ? 'error' : 'loading'));

async function bottom() {
  await nextTick();
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
}
async function load() {
  error.value = '';
  try {
    const r = await chatApi.thread(props.rootId);
    root.value = r.root;
    items.value = r.items;
    bottom();
  } catch (e) { error.value = e.message; }
}
function replace(next) {
  if (root.value?.id === next.id) root.value = mergeMessage(root.value, next);
  const i = items.value.findIndex((x) => x.id === next.id);
  if (i >= 0) items.value.splice(i, 1, mergeMessage(items.value[i], next));
}
function menuFor(m) {
  const mine = m.user_id === props.meId && m.kind === 'text' && (!props.editWindowHours || Date.now() - msOf(m.created_at) < props.editWindowHours * 3600000);
  return [
    { key: 'emoji', label: 'Thả cảm xúc', children: REACTIONS.map((e) => ({ key: `r:${e}`, label: reactionLabel(e) })) },
    mine && { key: 'recall', label: 'Thu hồi' }
  ].filter(Boolean);
}
async function send({ body, file_ids }) {
  try {
    const m = await chatApi.send(root.value.conversation_id, { body, file_ids, thread_root_id: root.value.id });
    if (!items.value.some((x) => x.id === m.id)) items.value.push(m);
    bottom();
    return true;
  } catch (e) {
    toast.push(e.message, 'danger');
    return false;
  }
}
async function react(m, emoji) {
  try { replace(await chatApi.react(m.id, emoji)); } catch (e) { toast.push(e.message, 'danger'); }
}
async function cardConfirm(m) {
  try { replace(await chatApi.cardConfirm(m.id)); } catch (e) { toast.push(e.message, 'danger'); }
}
async function vote(m, ids) {
  try { replace(await chatApi.vote(m.id, ids)); } catch (e) { toast.push(e.message, 'danger'); }
}
function onAction(key, m) {
  if (key.startsWith('r:')) react(m, key.slice(2));
  else if (key === 'recall') recalling.value = m;
}
async function recall() {
  try {
    replace(await chatApi.recall(recalling.value.id));
    recalling.value = null;
  } catch (e) { toast.push(e.message, 'danger'); }
}

useChatEvents((type, d) => {
  if (!root.value || d.conversation_id !== root.value.conversation_id || !d.message) return;
  if (type === 'message.new' && d.message.thread_root_id === root.value.id) {
    if (!items.value.some((x) => x.id === d.message.id)) { items.value.push(d.message); bottom(); }
  } else if (type === 'message.update') {
    replace(d.message);
  }
});
onMounted(load);
</script>

<style scoped>
.panel { display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--surface); }
header { display: flex; align-items: center; justify-content: space-between; padding: 9px 12px; border-bottom: 1px solid var(--border); background: var(--surface-2); min-height: 57px; }
header button { border: 0; background: transparent; width: 32px; height: 32px; display: grid; place-items: center; }
.content { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; }
.count { font-size: 12px; color: var(--ink-faint); border-bottom: 1px solid var(--border); padding: 8px 0 4px; }
.readonly { padding: 12px; font-size: 13px; color: var(--ink-faint); text-align: center; border-top: 1px solid var(--border); }
</style>
