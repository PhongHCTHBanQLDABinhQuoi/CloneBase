<template>
  <span class="ob-person">
    <UserAvatar :name="name || '?'" :url="user?.avatar_url || null" :color="user?.avatar_color || null" :size="size" />
    <span class="ob-person-text"><span>{{ name || '—' }}</span><small v-if="sub" class="faint">{{ sub }}</small></span>
  </span>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { useDirectoryStore } from '@/stores/directory';
import UserAvatar from '@/components/ui/UserAvatar.vue';

// Ảnh đại diện lấy từ danh bạ theo mã người; không có ảnh thì UserAvatar hiện chữ cái đầu.
const props = defineProps({
  userId: { type: [Number, String], default: null },
  name: { type: String, default: '' },
  sub: { type: String, default: '' },
  size: { type: Number, default: 24 }
});
const dir = useDirectoryStore();
const user = computed(() => dir.user(props.userId));
onMounted(() => dir.load());
</script>

<style scoped>
.ob-person { display: inline-flex; align-items: center; gap: 7px; min-width: 0; vertical-align: middle; }
.ob-person-text { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
</style>
