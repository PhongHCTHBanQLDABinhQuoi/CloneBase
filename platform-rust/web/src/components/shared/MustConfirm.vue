<template>
  <section v-if="items.length" class="mc">
    <h3>Quan trọng, cần xác nhận đã đọc ({{ items.length }})</h3>
    <div v-for="p in items" :key="p.id" class="mc-row">
      <RouterLink :to="`/news/${p.id}`">{{ p.title }}</RouterLink>
      <BaseButton size="sm" :loading="busy === p.id" @click="confirm(p.id)">Xác nhận đã đọc</BaseButton>
    </div>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api/client';
import BaseButton from '@/components/ui/BaseButton.vue';
import { useToastStore } from '@/stores/toast';

const toast = useToastStore();
const items = ref([]);
const busy = ref(0);
async function load() {
  // Phân hệ Bảng tin chưa bật thì không có khối này.
  try { items.value = (await api.get('/api/news/must-confirm')).items || []; } catch { items.value = []; }
}
async function confirm(id) {
  busy.value = id;
  try {
    await api.post(`/api/news/${id}/confirm`, {});
    toast.push('Đã xác nhận', 'ok');
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = 0;
  }
}
onMounted(load);
</script>

<style scoped>
.mc { border: 1px solid var(--danger); border-radius: var(--r); padding: 10px 14px; margin-bottom: 12px; }
.mc h3 { margin: 0 0 6px; font-size: 14px; }
.mc-row { display: flex; gap: 10px; align-items: center; justify-content: space-between; padding: 6px 0; flex-wrap: wrap; }
</style>
