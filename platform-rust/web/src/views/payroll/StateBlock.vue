<template>
  <SkeletonBlock v-if="loading" :count="skeletonCount" :height="skeletonHeight" />
  <EmptyState
    v-else-if="error && error.forbidden"
    icon="shield"
    title="Bạn không đủ quyền xem mục này"
    :description="forbiddenText"
  />
  <div v-else-if="error" class="error-banner" role="alert">
    <span><strong>{{ label }}:</strong> {{ error.message }}</span>
    <BaseButton variant="secondary" size="sm" @click="$emit('retry')">Thử lại</BaseButton>
  </div>
  <slot v-else />
</template>

<script setup>
import { computed } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';

const props = defineProps({
  loading: { type: Boolean, default: false },
  error: { type: Object, default: null }, // kết quả errInfo(e)
  label: { type: String, default: 'Không tải được dữ liệu' },
  skeletonCount: { type: Number, default: 4 },
  skeletonHeight: { type: Number, default: 58 }
});
defineEmits(['retry']);

const forbiddenText = computed(() => {
  const msg = props.error?.message ? `${props.error.message}. ` : '';
  return `${msg}Số liệu lương chỉ hiển thị cho người được cấp quyền tường minh (kể cả tài khoản quản trị). Liên hệ bộ phận phụ trách tiền lương nếu bạn cần quyền này.`;
});
</script>
