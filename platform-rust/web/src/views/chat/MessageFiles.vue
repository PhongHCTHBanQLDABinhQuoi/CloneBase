<template>
  <div v-if="files?.length" class="files">
    <a v-for="f in files.filter(isImage)" :key="f.id" :href="chatFileUrl(f.id, true)" target="_blank" rel="noopener" :title="f.original_name">
      <img :src="chatFileUrl(f.id, true)" :alt="f.original_name" loading="lazy" />
    </a>
    <a v-for="f in files.filter((x) => !isImage(x))" :key="f.id" :href="chatFileUrl(f.id)" target="_blank" rel="noopener" class="file">
      <AppIcon name="paperclip" :size="14" />
      <span class="name">{{ f.original_name }}</span>
      <span class="size">{{ fmtSize(f.size) }}</span>
    </a>
  </div>
</template>

<script setup>
import { fmtSize } from '@/utils/format';
import { chatFileUrl } from '@/api/chat';
import AppIcon from '@/components/ui/AppIcon.vue';
import { isImage } from './chatUtils';

defineProps({ files: { type: Array, default: () => [] } });
</script>

<style scoped>
.files { display: flex; flex-wrap: wrap; gap: 6px; max-width: 100%; }
img { display: block; max-width: min(260px, 100%); max-height: 200px; border-radius: var(--r-xs); border: 1px solid var(--border); }
.file { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); border-radius: var(--r-xs); padding: 5px 10px; font-size: 12.5px; max-width: 100%; background: var(--surface); }
.name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px; }
.size { color: var(--ink-faint); }
</style>
