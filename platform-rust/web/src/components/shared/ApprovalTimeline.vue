<template>
  <div class="at-wrap">
    <div v-if="!items.length" class="at-empty">{{ emptyText }}</div>
    <ol v-else class="at-list">
      <li v-for="(h, idx) in items" :key="h.id || idx" class="at-item">
        <span class="at-dot" :class="h.tone || 'default'" />
        <div class="at-content">
          <div class="at-text">
            <b v-if="h.user_name || h.actor_name">{{ h.user_name || h.actor_name }}</b>
            <span>{{ h.text || h.summary || h.action || '' }}</span>
          </div>
          <div v-if="h.note" class="at-note">{{ h.note }}</div>
          <div class="at-time">{{ fmtDateTime(h.created_at || h.at) }}</div>
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { fmtDateTime } from '@/utils/format';

defineProps({
  items: { type: Array, default: () => [] },
  emptyText: { type: String, default: 'Chưa có lịch sử xử lý.' }
});
</script>

<style scoped>
.at-empty {
  font-size: 12.5px;
  color: var(--ink-faint);
}
.at-list {
  list-style: none;
  margin: 0;
  padding: 0 0 0 8px;
  border-left: 2px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.at-item {
  position: relative;
  padding-left: 14px;
}
.at-dot {
  position: absolute;
  left: -14px;
  top: 5px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--accent);
  border: 2px solid var(--surface);
  box-shadow: 0 0 0 1px var(--border-strong);
}
.at-dot.done { background: var(--ok); }
.at-dot.warn { background: var(--warn); }
.at-dot.danger { background: var(--danger); }
.at-text {
  font-size: 13px;
  color: var(--ink);
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  line-height: 1.4;
}
.at-note {
  margin-top: 3px;
  font-size: 12.5px;
  color: var(--ink-soft);
  padding: 4px 8px;
  border-radius: var(--r-xs);
  background: var(--surface-2);
  border-left: 2px solid var(--border-strong);
}
.at-time {
  font-size: 11.5px;
  color: var(--ink-faint);
  margin-top: 2px;
}
</style>
