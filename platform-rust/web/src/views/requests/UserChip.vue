<template>
  <span class="uc">
    <UserAvatar :name="name" :url="person?.avatar_url" :color="person?.avatar_color" :size="size" />
    <span>{{ name }}</span>
  </span>
</template>

<script setup>
import { computed } from 'vue';
import { useDirectoryStore } from '@/stores/directory';
import UserAvatar from '@/components/ui/UserAvatar.vue';

// Ảnh đại diện + tên, lấy từ danh bạ.
const props = defineProps({
  userId: { type: [Number, String], default: null },
  fallback: { type: String, default: '' },
  size: { type: Number, default: 20 }
});
const dir = useDirectoryStore();
dir.load();
const person = computed(() => dir.user(props.userId));
const name = computed(() => person.value?.full_name || props.fallback || dir.userName(props.userId));
</script>

<style scoped>
.uc { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
</style>
