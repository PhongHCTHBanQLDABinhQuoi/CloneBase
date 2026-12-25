<template>
  <div class="rte-wrap" :class="{ disabled }">
    <div v-if="!disabled" class="rte-toolbar" role="toolbar" aria-label="Định dạng văn bản">
      <button type="button" class="rte-btn" title="In đậm" @mousedown.prevent="cmd('bold')"><b>B</b></button>
      <button type="button" class="rte-btn" title="In nghiêng" @mousedown.prevent="cmd('italic')"><i>I</i></button>
      <button type="button" class="rte-btn" title="Gạch chân" @mousedown.prevent="cmd('underline')"><u>U</u></button>
      <span class="rte-sep" />
      <button type="button" class="rte-btn" title="Danh sách chấm" @mousedown.prevent="cmd('insertUnorderedList')">
        <AppIcon name="list" :size="14" />
      </button>
      <button type="button" class="rte-btn" title="Danh sách số" @mousedown.prevent="cmd('insertOrderedList')">1.</button>
    </div>
    <div
      ref="editorRef"
      class="rte-editor"
      :contenteditable="!disabled"
      :data-placeholder="placeholder"
      @input="onInput"
      @paste.prevent="onPaste"
    />
  </div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';
import { sanitizeHtml } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: 'Nhập nội dung...' },
  disabled: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue']);
const editorRef = ref(null);
let syncing = false;

function setHtml(val) {
  if (!editorRef.value) return;
  const clean = sanitizeHtml(val || '');
  if (editorRef.value.innerHTML !== clean) {
    syncing = true;
    editorRef.value.innerHTML = clean;
    syncing = false;
  }
}

onMounted(() => setHtml(props.modelValue));
watch(() => props.modelValue, (v) => {
  if (!syncing) setHtml(v);
});

function cmd(name) {
  editorRef.value?.focus();
  document.execCommand(name, false, null);
  onInput();
}

function onPaste(e) {
  const text = e.clipboardData?.getData('text/plain') || '';
  document.execCommand('insertText', false, text);
}

function onInput() {
  if (!editorRef.value) return;
  syncing = true;
  emit('update:modelValue', sanitizeHtml(editorRef.value.innerHTML));
  syncing = false;
}
</script>

<style scoped>
.rte-wrap {
  border: 1px solid var(--border-strong);
  border-radius: var(--r-sm);
  background: var(--surface);
  overflow: hidden;
}
.rte-wrap.disabled {
  background: var(--surface-2);
  opacity: 0.85;
}
.rte-toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-2);
}
.rte-btn {
  min-width: 28px;
  height: 26px;
  padding: 0 6px;
  border-radius: var(--r-xs);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-soft);
  font-size: 12.5px;
  display: grid;
  place-items: center;
}
.rte-btn:hover {
  background: var(--surface);
  border-color: var(--border);
  color: var(--ink);
}
.rte-sep {
  width: 1px;
  height: 16px;
  background: var(--border);
  margin: 0 4px;
}
.rte-editor {
  min-height: 96px;
  max-height: 320px;
  overflow-y: auto;
  padding: 8px 11px;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--ink);
}
.rte-editor:focus-visible {
  outline: 2px solid var(--focus-outline, var(--accent));
  outline-offset: -2px;
}
.rte-editor:empty::before {
  content: attr(data-placeholder);
  color: var(--ink-faint);
  pointer-events: none;
}
</style>
