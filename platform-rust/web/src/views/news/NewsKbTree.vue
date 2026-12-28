<template>
  <StateView :state="state" icon="book" title="Chưa có bài tri thức nào" :message="errorMsg" @retry="load">
    <ul class="nkt">
      <li v-for="a in flat" :key="a.id" :style="{ paddingLeft: `${a.depth * 20}px` }">
        <button v-if="a.kids" type="button" class="nkt-fold" :aria-expanded="!closed.has(a.id)" :aria-label="`${closed.has(a.id) ? 'Mở' : 'Gập'} nhánh ${a.title}`" @click="toggle(a.id)">{{ closed.has(a.id) ? '▸' : '▾' }}</button>
        <span v-else class="nkt-fold" aria-hidden="true">·</span>
        <button type="button" class="nkt-title" @click="$emit('open', a.id)">{{ a.title }}</button>
        <StatusChip v-if="a.status === 'draft'" tone="todo">Nháp</StatusChip>
        <StatusChip v-if="a.require_ack && !a.acked && a.status === 'published'" tone="review">Cần xác nhận đọc</StatusChip>
      </li>
    </ul>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { newsApi } from '@/api/news';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';

defineEmits(['open']);
const items = ref([]);
const closed = ref(new Set());
const loading = ref(true);
const errorMsg = ref('');
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !items.value.length ? 'empty' : 'ready'));

const flat = computed(() => {
  const kids = new Map();
  for (const a of items.value) {
    const p = a.parent_id || 0;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(a);
  }
  const out = [];
  const walk = (p, depth) => {
    for (const a of kids.get(p) || []) {
      out.push({ ...a, depth, kids: kids.has(a.id) });
      if (!closed.value.has(a.id)) walk(a.id, depth + 1);
    }
  };
  walk(0, 0);
  return out;
});
function toggle(id) {
  const s = new Set(closed.value);
  if (!s.delete(id)) s.add(id);
  closed.value = s;
}
async function load() {
  loading.value = true; errorMsg.value = '';
  try { items.value = (await newsApi.kbTree()).items || []; }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
onMounted(load);
</script>

<style scoped>
.nkt { list-style: none; margin: 0; padding: 8px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); }
.nkt li { display: flex; align-items: center; gap: 6px; min-height: 34px; }
.nkt-fold { width: 24px; text-align: center; flex: none; border: 0; background: none; color: var(--ink-soft); }
.nkt-title { text-align: left; font-weight: 600; color: var(--ink); min-width: 0; overflow-wrap: anywhere; border: 0; background: none; padding: 4px 2px; }
.nkt-title:hover { color: var(--accent); text-decoration: underline; }
</style>
