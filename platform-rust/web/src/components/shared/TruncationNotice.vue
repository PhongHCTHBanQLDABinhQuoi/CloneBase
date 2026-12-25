<template>
  <div v-if="show" class="trunc" role="status">
    <AppIcon name="alertTriangle" :size="16" />
    <span>
      Đang hiển thị <b>{{ fmt(shown) }}</b><template v-if="total != null"> trên tổng <b>{{ fmt(total) }}</b></template>
      bản ghi. Danh sách đã bị cắt bớt — hãy thu hẹp bộ lọc (thời gian, phòng ban, từ khóa…) để xem đủ.
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  // Có bị cắt bớt không (đọc từ header X-Truncated)
  truncated: { type: Boolean, default: false },
  // Số bản ghi đang hiển thị
  shown: { type: Number, default: 0 },
  // Tổng số thật (đã lọc theo quyền), đọc từ header X-Total-Count
  total: { type: Number, default: null }
});

const show = computed(() => props.truncated);
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('vi-VN'));
</script>

<style scoped>
.trunc {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding: 8px 12px;
  background: var(--warn-soft);
  border: 1px solid var(--warn-border);
  color: var(--warn);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.4;
}
</style>
