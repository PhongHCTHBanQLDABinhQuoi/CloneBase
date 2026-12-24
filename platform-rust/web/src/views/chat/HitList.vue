<template>
  <div class="hits">
    <button v-for="r in items" :key="r.id" type="button" class="hit" @click="$emit('pick', r)">
      <ChatAvatar :name="r.user_name" :color="r.avatar_color" :size="28" />
      <span class="meta">
        <span class="who">
          <b>{{ r.user_name }}</b>
          <template v-if="withConversation"> trong <b>{{ r.conversation_name }}</b></template>
          <span class="faint"> {{ fmtDateTime(r.created_at) }}</span>
          <span v-if="r.thread_root_id" class="faint"> · trong luồng</span>
        </span>
        <span class="body">{{ r.body || (r.files?.length ? '[Tệp đính kèm]' : '') }}</span>
      </span>
    </button>
  </div>
</template>

<script setup>
import { fmtDateTime } from '@/utils/format';
import ChatAvatar from './ChatAvatar.vue';

defineProps({ items: { type: Array, required: true }, withConversation: { type: Boolean, default: false } });
defineEmits(['pick']);
</script>

<style scoped>
.hits { display: flex; flex-direction: column; gap: 2px; }
.hit { display: flex; gap: 10px; text-align: left; border: 0; background: transparent; padding: 8px; border-radius: var(--r-sm); width: 100%; }
.hit:hover { background: var(--surface-3); }
.meta { min-width: 0; flex: 1; display: flex; flex-direction: column; font-size: 12.5px; }
.body { white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
</style>
