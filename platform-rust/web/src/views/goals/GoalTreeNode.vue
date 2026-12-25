<template>
  <div>
    <div class="gn" :style="{ paddingLeft: `${12 + depth * 24}px` }">
      <div class="gn-main">
        <button
          v-if="node.kids.length"
          type="button"
          class="gn-toggle"
          :aria-expanded="!closed"
          aria-label="Thu gọn hoặc mở rộng mục tiêu con"
          @click="$emit('toggle', node.id)"
        >
          <AppIcon :name="closed ? 'chevronRight' : 'chevronDown'" :size="14" />
        </button>
        <span v-else class="gn-toggle" />
        <StatusChip :tone="LEVEL[node.level]?.tone">{{ LEVEL[node.level]?.label || node.level }}</StatusChip>
        <div class="gn-text">
          <button type="button" class="gn-title" @click="$emit('open', node.id)">{{ node.title }}</button>
          <div class="faint gn-meta">{{ meta }}</div>
        </div>
      </div>
      <div class="gn-owner">{{ node.owner_name || '—' }}</div>
      <div class="gn-progress"><ProgressBar :value="node.progress" :confidence="node.confidence" /></div>
      <div class="gn-state">
        <StatusChip v-if="node.status !== 'active'" :tone="GOAL_STATUS[node.status]?.tone">{{ GOAL_STATUS[node.status]?.label || node.status }}</StatusChip>
        <StatusChip v-else-if="node.confidence" :tone="CONFIDENCE[node.confidence]?.tone">{{ CONFIDENCE[node.confidence]?.label }}</StatusChip>
        <StatusChip v-if="node.needs_checkin" tone="review">Đến hạn check-in</StatusChip>
      </div>
    </div>
    <template v-if="!closed">
      <GoalTreeNode
        v-for="c in node.kids"
        :key="c.id"
        :node="c"
        :depth="depth + 1"
        :collapsed="collapsed"
        @open="(id) => $emit('open', id)"
        @toggle="(id) => $emit('toggle', id)"
      />
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ProgressBar from './ProgressBar.vue';
import { CONFIDENCE, GOAL_STATUS, LEVEL } from './goalsShared';

const props = defineProps({
  node: { type: Object, required: true },
  depth: { type: Number, default: 0 },
  collapsed: { type: Set, required: true }
});
defineEmits(['open', 'toggle']);

const closed = computed(() => props.collapsed.has(props.node.id));
const meta = computed(() =>
  [
    props.node.level !== 'org' ? props.node.department_name : '',
    `${props.node.kr_count ?? 0} kết quả then chốt`,
    props.node.kids.length ? `${props.node.kids.length} mục tiêu con` : '',
    props.node.note
  ].filter(Boolean).join(', ')
);
</script>

<style scoped>
.gn { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 10px 14px; border-bottom: 1px solid var(--border); }
.gn-main { flex: 1 1 320px; display: flex; align-items: center; gap: 8px; min-width: 0; }
.gn-toggle { width: 24px; flex: none; border: none; background: transparent; color: var(--ink-soft); padding: 2px; cursor: pointer; }
span.gn-toggle { cursor: default; }
.gn-text { min-width: 0; }
.gn-title { border: none; background: transparent; padding: 0; font-weight: 600; color: var(--ink); text-align: left; cursor: pointer; }
.gn-title:hover { color: var(--accent); }
.gn-meta { font-size: 12px; }
.gn-owner { flex: 0 0 150px; font-size: 13px; }
.gn-progress { flex: 0 0 180px; }
.gn-state { flex: 0 0 170px; display: flex; flex-wrap: wrap; gap: 4px; }
@media (max-width: 640px) { .gn-owner, .gn-progress, .gn-state { flex: 1 1 100%; } }
</style>
