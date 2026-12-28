<template>
  <aside class="drv-tree">
    <div class="drv-tree-head">Cây thư mục</div>
    <div class="drv-tree-body">
      <button
        type="button"
        :class="['drv-node', { active: !currentId, over: over === 0 }]"
        @click="$emit('open', null)"
        @dragover="onOver($event, 0)"
        @dragleave="over = null"
        @drop="onDrop($event, null)"
      >
        <AppIcon name="home" :size="14" />
        <span class="drv-node-name">{{ rootLabel }}</span>
      </button>
      <button
        v-for="n in visible"
        :key="n.id"
        type="button"
        :class="['drv-node', { active: n.id === currentId, over: over === n.id }]"
        @dragover="onOver($event, n.id)"
        @dragleave="over = null"
        @drop="onDrop($event, n.id)"
        :style="{ paddingLeft: `${10 + n.depth * 14}px` }"
        @click="$emit('open', n.id)"
      >
        <AppIcon name="folder" :size="14" />
        <span class="drv-node-name">{{ n.name }}</span>
        <span v-if="n.kids && !n.expanded" class="faint tabular">{{ n.kids }}</span>
      </button>
    </div>
  </aside>
</template>

<script setup>
import { computed, ref } from 'vue';
import { DRAG_TYPE } from './driveUtils';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  rows: { type: Array, default: () => [] }, // [{ id, parent_id, name }]
  currentId: { type: Number, default: null },
  rootLabel: { type: String, default: 'Gốc' }
});
const emit = defineEmits(['open', 'move']);

/** Kéo mục từ danh sách thả vào thư mục trên cây. Bàn phím dùng "Di chuyển..." trong menu. */
const over = ref(null);
function onOver(e, id) {
  if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
  e.preventDefault();
  over.value = id;
}
function onDrop(e, id) {
  const raw = e.dataTransfer.getData(DRAG_TYPE);
  over.value = null;
  if (!raw) return;
  e.preventDefault();
  emit('move', { folderId: id, items: JSON.parse(raw) });
}

/** Chỉ mở nhánh chứa thư mục đang xem. */
const visible = computed(() => {
  const kids = new Map();
  const byId = new Map();
  for (const r of props.rows) {
    const k = r.parent_id || 0;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(r);
    byId.set(r.id, r);
  }
  const open = new Set();
  let c = byId.get(props.currentId);
  let guard = 0;
  while (c && guard++ < 64) {
    open.add(c.id);
    c = byId.get(c.parent_id);
  }
  const out = [];
  const walk = (parent, depth) => {
    if (depth > 64) return;
    for (const r of kids.get(parent) || []) {
      const expanded = open.has(r.id);
      out.push({ id: r.id, name: r.name, depth, expanded, kids: (kids.get(r.id) || []).length });
      if (expanded) walk(r.id, depth + 1);
    }
  };
  walk(0, 1);
  return out;
});
</script>

<style scoped>
.drv-tree { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; align-self: start; min-width: 0; }
.drv-tree-head { padding: 9px 12px; font-weight: 700; font-size: 13px; border-bottom: 1px solid var(--border); }
.drv-tree-body { max-height: 60vh; overflow: auto; padding: 4px; }
.drv-node { display: flex; align-items: center; gap: 7px; width: 100%; border: 0; background: transparent; color: var(--ink); text-align: left; padding: 6px 10px; border-radius: 6px; font-size: 13px; cursor: pointer; }
.drv-node:hover { background: var(--accent-soft); }
.drv-node.over { outline: 2px dashed var(--accent); outline-offset: -2px; }
.drv-node.active { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.drv-node-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
