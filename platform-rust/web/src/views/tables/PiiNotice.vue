<template>
  <div class="pii" :class="{ warn: hits.length }" role="status">
    <template v-if="hits.length">
      <b>Cân nhắc trước khi lưu:</b> nội dung có vẻ thu thập {{ hits.join(', ') }}. Bảng dữ liệu không dùng để lưu
      căn cước, số tài khoản hay thông tin người dân — hãy dùng phân hệ chuyên trách có kiểm soát truy cập.
    </template>
    <template v-else>Không thu thập căn cước, số tài khoản hay thông tin người dân trong Bảng dữ liệu.</template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { piiHits } from '@/utils/pii';

const props = defineProps({ texts: { type: Array, default: () => [] } });
const hits = computed(() => piiHits(props.texts));
</script>

<style scoped>
.pii { font-size: 12.5px; color: var(--ink-soft); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; margin-bottom: 12px; }
.pii.warn { color: var(--ink); border-color: #ea8a0c; background: color-mix(in srgb, #ea8a0c 12%, transparent); }
</style>
