<template>
  <div class="composer" @dragover="onDragOver" @drop="onDrop">
    <div v-if="replyTo" class="replybar">
      <div>
        <b>Trả lời {{ replyTo.user_name }}</b>
        <span>{{ replyTo.body || (replyTo.files?.length ? '[Tệp đính kèm]' : '') }}</span>
      </div>
      <button type="button" class="icon" aria-label="Bỏ trả lời" @click="$emit('cancel-reply')"><AppIcon name="x" :size="14" /></button>
    </div>

    <div v-if="pending.length || uploading" class="pending">
      <span v-for="f in pending" :key="f.id" class="pchip">
        <AppIcon name="paperclip" :size="12" />
        <span class="name">{{ f.original_name }}</span>
        <span class="faint">{{ fmtSize(f.size) }}</span>
        <button type="button" aria-label="Bỏ tệp" @click="pending = pending.filter((x) => x.id !== f.id)"><AppIcon name="x" :size="12" /></button>
      </span>
      <span v-if="uploading" class="faint">Đang tải lên...</span>
    </div>

    <div v-if="suggest.length" class="mentions" role="listbox">
      <button v-for="(u, i) in suggest" :key="u.user_id" type="button" role="option" :class="{ hl: i === hl }" @mousedown.prevent="pickMention(u)">
        <ChatAvatar :name="u.full_name" :color="u.avatar_color" :size="22" />
        <span class="name">{{ u.full_name }}</span>
        <span class="faint">@{{ u.username }}</span>
      </button>
    </div>

    <div class="line">
      <label class="icon" title="Đính kèm tệp, ảnh (có thể dán ảnh hoặc kéo thả)">
        <AppIcon name="paperclip" :size="17" />
        <input type="file" multiple hidden @change="onFiles" />
      </label>
      <button v-if="allowPoll" type="button" class="icon" title="Tạo bình chọn" aria-label="Tạo bình chọn" @click="$emit('poll')"><AppIcon name="chart" :size="17" /></button>
      <textarea
        ref="ta"
        v-model="text"
        rows="1"
        aria-label="Nội dung tin nhắn"
        placeholder="Nhập tin nhắn... (Enter để gửi, Shift+Enter xuống dòng, @ để nhắc tên)"
        maxlength="5000"
        @input="onInput"
        @click="updateMention"
        @keydown="onKey"
        @paste="onPaste"
        @blur="closeMention"
      />
      <BaseButton :loading="sending" :disabled="!!uploading || (!text.trim() && !pending.length)" @click="submit">
        <AppIcon name="send" :size="15" /><span>Gửi</span>
      </BaseButton>
    </div>
  </div>
</template>

<script setup>
import { nextTick, ref, onBeforeUnmount, onMounted, watch } from 'vue';
import { chatApi } from '@/api/chat';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import { fmtSize, normText } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import ChatAvatar from './ChatAvatar.vue';

const props = defineProps({
  members: { type: Array, default: () => [] },
  meId: { type: Number, default: 0 },
  replyTo: { type: Object, default: null },
  allowPoll: { type: Boolean, default: false },
  /** async ({ body, file_ids }) => boolean — true khi gửi xong thì xóa ô soạn */
  send: { type: Function, required: true },
  /** Có mã hội thoại thì bản nháp được lưu lên máy chủ để gõ tiếp ở thiết bị khác. */
  conversationId: { type: Number, default: null }
});
const emit = defineEmits(['cancel-reply', 'typing', 'poll', 'edit-last']);

const toast = useToastStore();
const ta = ref(null);
const text = ref('');
const pending = ref([]);
const uploading = ref(0);
const sending = ref(false);
const suggest = ref([]);
const hl = ref(0);
let range = null;
let lastTyping = 0;

let draftTimer = null;
let saved = '';
function flushDraft() {
  clearTimeout(draftTimer);
  if (!props.conversationId || text.value === saved) return;
  saved = text.value;
  chatApi.saveDraft(props.conversationId, saved).catch(() => {});
}
watch(text, () => {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(flushDraft, 1200);
});
onMounted(async () => {
  if (!props.conversationId) return;
  try {
    const d = await chatApi.draft(props.conversationId);
    if (d.body && !text.value) {
      saved = d.body;
      text.value = d.body;
      await nextTick();
      autosize();
    }
  } catch { /* không đọc được nháp: ô soạn trống */ }
});
onBeforeUnmount(flushDraft);

function focus() { ta.value?.focus(); }
defineExpose({ focus });

async function upload(list) {
  if (!list?.length) return;
  const files = Array.from(list);
  if (pending.value.length + files.length > 20) return toast.push('Tối đa 20 tệp mỗi tin nhắn', 'warn');
  uploading.value++;
  try {
    const res = await api.upload(files);
    pending.value = [...pending.value, ...(Array.isArray(res) ? res : [])];
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    uploading.value--;
  }
}
function onFiles(e) { upload(e.target.files); e.target.value = ''; }
function onPaste(e) {
  const files = e.clipboardData?.files;
  if (files?.length) { e.preventDefault(); upload(files); }
}
function onDragOver(e) { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }
function onDrop(e) {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  upload(e.dataTransfer.files);
}

function autosize() {
  const el = ta.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(160, el.scrollHeight + 2)}px`;
}
function onInput() {
  autosize();
  if (text.value.trim() && Date.now() - lastTyping > 3000) {
    lastTyping = Date.now();
    emit('typing');
  }
  updateMention();
}
function closeMention() { suggest.value = []; range = null; }
function updateMention() {
  const pos = ta.value.selectionStart;
  const m = text.value.slice(0, pos).match(/(^|\s)@([a-z0-9_.]*)$/i);
  if (!m) return closeMention();
  const tok = normText(m[2]);
  suggest.value = props.members
    .filter((u) => u.user_id !== props.meId && (!tok || normText(u.username).startsWith(tok) || normText(u.full_name).split(/\s+/).some((w) => w.startsWith(tok))))
    .slice(0, 8);
  range = { start: pos - m[2].length - 1, end: pos };
  hl.value = Math.min(hl.value, Math.max(0, suggest.value.length - 1));
}
async function pickMention(u) {
  if (!u || !range) return;
  const ins = `@${u.username} `;
  text.value = text.value.slice(0, range.start) + ins + text.value.slice(range.end);
  const p = range.start + ins.length;
  closeMention();
  await nextTick();
  focus();
  ta.value.setSelectionRange(p, p);
}
function onKey(e) {
  if (suggest.value.length) {
    const n = suggest.value.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      hl.value = (hl.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(suggest.value[hl.value]); return; }
    if (e.key === 'Escape') { e.preventDefault(); closeMention(); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); return; }
  if (e.key === 'ArrowUp' && !text.value) { e.preventDefault(); emit('edit-last'); return; }
  if (e.key === 'Escape' && props.replyTo) emit('cancel-reply');
}
async function submit() {
  const body = text.value.replace(/\s+$/, '');
  if (sending.value || uploading.value || (!body.trim() && !pending.value.length)) return;
  sending.value = true;
  const ok = await props.send({ body, file_ids: pending.value.map((f) => f.id) });
  sending.value = false;
  if (ok) {
    text.value = '';
    flushDraft();
    pending.value = [];
    closeMention();
    await nextTick();
    autosize();
  }
  focus();
}
</script>

<style scoped>
.composer { position: relative; border-top: 1px solid var(--border); padding: 8px 12px; background: var(--surface-2); }
.line { display: flex; align-items: flex-end; gap: 6px; }
textarea { flex: 1; min-width: 0; resize: none; min-height: 36px; max-height: 160px; padding: 7px 10px; border: 1px solid var(--border-strong); border-radius: var(--r-sm); background: var(--surface); }
.icon { width: 36px; height: 36px; display: grid; place-items: center; border: 0; background: transparent; border-radius: var(--r-sm); color: var(--ink-soft); cursor: pointer; flex-shrink: 0; }
.icon:hover { background: var(--surface-3); }
.replybar { display: flex; align-items: center; gap: 8px; border-left: 3px solid var(--accent); padding: 4px 8px; margin-bottom: 6px; font-size: 12px; background: var(--surface); border-radius: 4px; }
.replybar > div { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.replybar span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink-faint); }
.pending { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; align-items: center; }
.pchip { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--border); border-radius: var(--r-pill); padding: 2px 4px 2px 8px; font-size: 12px; background: var(--surface); }
.pchip .name { max-width: 170px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pchip button { border: 0; background: transparent; display: grid; place-items: center; width: 20px; height: 20px; }
.mentions { position: absolute; left: 12px; right: 12px; bottom: 100%; max-height: 240px; overflow-y: auto; background: var(--surface-elevated); border: 1px solid var(--border); border-radius: var(--r); box-shadow: var(--sh-2); padding: 4px; z-index: 5; }
.mentions button { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: transparent; padding: 6px 8px; border-radius: var(--r-xs); text-align: left; }
.mentions button.hl, .mentions button:hover { background: var(--row-selected); }
.mentions .name { flex: 1; min-width: 0; }
.faint { color: var(--ink-faint); font-size: 12px; }
</style>
