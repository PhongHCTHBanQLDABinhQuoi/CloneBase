<template>
  <BaseModal :open="open" title="Tìm nhanh" width="600px" @close="close">
    <div class="cp">
      <input
        ref="input"
        v-model="q"
        type="search"
        class="cp-input"
        placeholder="Tìm ứng dụng, thao tác, công việc, đề xuất, văn bản…"
        aria-label="Tìm nhanh"
        role="combobox"
        aria-expanded="true"
        aria-controls="cp-list"
        :aria-activedescendant="items.length ? `cp-${active}` : undefined"
        autocomplete="off"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="pick(items[active])"
      />
      <p v-if="error" class="cp-note" role="alert">{{ error }}</p>
      <p v-else-if="!items.length" class="cp-note">{{ loading ? 'Đang tìm…' : 'Không tìm thấy kết quả.' }}</p>
      <ul id="cp-list" class="cp-list" role="listbox">
        <li
          v-for="(r, i) in items"
          :id="`cp-${i}`"
          :key="`${r.type}-${r.link}-${i}`"
          role="option"
          :aria-selected="i === active"
          :class="['cp-item', { on: i === active }]"
          @mousemove="active = i"
          @click="pick(r)"
        >
          <span class="cp-type">{{ r.type }}</span>
          <span class="cp-title">{{ r.title }}</span>
          <span v-if="r.subtitle" class="cp-sub">{{ r.subtitle }}</span>
        </li>
      </ul>
      <p class="cp-hint">↑ ↓ để chọn · Enter để mở · Esc để đóng</p>
    </div>
  </BaseModal>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { portalApi } from '@/api/portal';
import { useAuthStore } from '@/stores/auth';
import BaseModal from '@/components/ui/BaseModal.vue';

const router = useRouter();
const auth = useAuthStore();
const open = ref(false);
const q = ref('');
const items = ref([]);
const active = ref(0);
const loading = ref(false);
const error = ref('');
const input = ref(null);
let timer = null;
let seq = 0;

async function run() {
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await portalApi.search(q.value.trim());
    if (mine !== seq) return;
    items.value = res?.items || [];
    active.value = 0;
  } catch (e) {
    if (mine === seq) {
      items.value = [];
      error.value = e.message || 'Không tìm được.';
    }
  } finally {
    if (mine === seq) loading.value = false;
  }
}

watch(q, () => {
  clearTimeout(timer);
  timer = setTimeout(run, 220);
});

function move(d) {
  if (!items.value.length) return;
  active.value = (active.value + d + items.value.length) % items.value.length;
  nextTick(() => document.getElementById(`cp-${active.value}`)?.scrollIntoView({ block: 'nearest' }));
}
function close() {
  open.value = false;
}
function pick(r) {
  if (!r?.link) return;
  close();
  router.push(r.link);
}
async function show() {
  if (!auth.isAuthenticated || auth.previewMode) return;
  open.value = true;
  q.value = '';
  run();
  await nextTick();
  setTimeout(() => input.value?.focus(), 60);
}
function onKey(e) {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (open.value) close();
    else show();
  }
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  clearTimeout(timer);
  window.removeEventListener('keydown', onKey);
});
</script>

<style scoped>
.cp-input { width: 100%; height: 42px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: var(--r-sm); background: var(--surface); font-size: 14px; }
.cp-list { list-style: none; margin: 8px 0 0; padding: 0; max-height: 52vh; overflow-y: auto; }
.cp-item { display: grid; grid-template-columns: 92px minmax(0, 1fr); column-gap: 8px; align-items: baseline; min-height: 40px; padding: 8px 10px; border-radius: var(--r-xs); cursor: pointer; }
.cp-item.on { background: var(--accent-soft); }
.cp-type { font-size: 11.5px; font-weight: 700; color: var(--ink-faint); }
.cp-title { font-size: 13.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-sub { grid-column: 2; font-size: 12px; color: var(--ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-note { padding: 14px 4px; margin: 0; font-size: 13px; color: var(--ink-faint); text-align: center; }
.cp-hint { margin: 8px 0 0; font-size: 11.5px; color: var(--ink-faint); }
</style>
