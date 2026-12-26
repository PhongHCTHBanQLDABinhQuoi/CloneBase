<template>
  <div>
    <ul class="dt">
      <li v-for="n in nodes" :key="n.row.id" :style="{ paddingLeft: `${n.depth * 18}px` }">
        <button
          type="button" :class="['dt-row', { over: over === n.row.id }]" :disabled="!canManage" :draggable="canManage"
          @click="$emit('open', n.row)" @dragstart="start($event, n.row)" @dragend="stop" @dragover="allow($event, n.row)" @dragleave="over = null" @drop.prevent="drop(n.row)"
        >
          <span class="dt-name">
            <template v-if="n.depth">↳ </template>{{ n.row.name }}
            <span v-if="DEPT_KINDS[n.row.kind]" class="faint"> · {{ DEPT_KINDS[n.row.kind] }}</span>
            <span v-if="n.row.description" class="dt-sub faint">{{ n.row.description }}</span>
            <!-- Ba vai này quyết định ai duyệt ở bước "Trưởng phòng" và "Lãnh đạo phụ trách". -->
            <span class="dt-sub">
              Trưởng: <b>{{ dir.userName(n.row.head_user_id) }}</b> · Phó: <b>{{ dir.userName(n.row.deputy_user_id) }}</b> ·
              Lãnh đạo phụ trách: <b>{{ dir.userName(n.row.leader_user_id) }}</b>
            </span>
          </span>
          <span class="faint">{{ n.row.code }}</span>
          <span class="tabular" :title="'Nhân sự'">{{ n.row.member_count ?? 0 }}</span>
        </button>
      </li>
    </ul>
    <div v-if="drag && drag.parent_id" class="dt-root" @dragover.prevent @drop.prevent="drop(null)">Thả vào đây để đưa lên cấp cao nhất</div>
    <p v-if="canManage" class="faint">Kéo một đơn vị thả lên đơn vị khác để đổi cấp trên, hoặc bấm vào để sửa.</p>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useDirectoryStore } from '@/stores/directory';
import { DEPT_KINDS } from './shared';

const props = defineProps({ rows: { type: Array, required: true }, canManage: Boolean });
const emit = defineEmits(['open', 'move']);
const dir = useDirectoryStore();
const drag = ref(null);
const over = ref(null);

const nodes = computed(() => {
  const ids = new Set(props.rows.map((r) => r.id));
  const kids = new Map();
  for (const r of props.rows) {
    const p = ids.has(r.parent_id) ? r.parent_id : 0;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(r);
  }
  const out = [];
  const walk = (p, depth) => { for (const row of kids.get(p) || []) { out.push({ row, depth }); walk(row.id, depth + 1); } };
  walk(0, 0);
  return out;
});

/** Không cho thả vào chính nó hoặc đơn vị cấp dưới của nó (máy chủ cũng chặn). */
function inside(target, src) {
  for (let cur = target, i = 0; cur && i <= props.rows.length; i += 1) {
    if (cur.id === src.id) return true;
    cur = props.rows.find((r) => r.id === cur.parent_id);
  }
  return false;
}
function start(e, row) { drag.value = row; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(row.id)); }
function stop() { drag.value = null; over.value = null; }
function allow(e, row) {
  if (!drag.value || inside(row, drag.value) || drag.value.parent_id === row.id) return;
  e.preventDefault();
  over.value = row.id;
}
function drop(parent) {
  const row = drag.value;
  stop();
  if (row) emit('move', { row, parent });
}
</script>

<style scoped>
.dt { list-style: none; margin: 0; padding: 0; }
.dt-row { display: flex; width: 100%; gap: 10px; align-items: center; text-align: left; padding: 8px 10px; border: 1px solid transparent; border-bottom-color: var(--border); background: transparent; color: var(--ink); cursor: pointer; }
.dt-row:disabled { cursor: default; }
.dt-row:hover:not(:disabled) { background: var(--row-hover); }
.dt-row.over { border-color: var(--accent); background: var(--row-hover); }
.dt-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dt-sub { display: block; font-size: 12px; }
.dt-root { margin-top: 8px; padding: 12px; border: 1px dashed var(--accent); border-radius: var(--r-xs); text-align: center; font-size: 12.5px; }
</style>
