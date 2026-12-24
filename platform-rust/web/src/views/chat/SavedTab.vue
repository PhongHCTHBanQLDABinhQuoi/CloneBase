<template>
  <StateView :state="state" :message="error" icon="star" title="Chưa lưu tin nhắn nào" @retry="load">
    <div class="list">
      <div v-for="m in items" :key="m.id" class="row">
        <HitList :items="[m]" with-conversation @pick="$emit('pick', m)" />
        <BaseButton size="sm" variant="ghost" @click="unsave(m)">Bỏ lưu</BaseButton>
      </div>
    </div>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import HitList from './HitList.vue';

defineEmits(['pick']);
const toast = useToastStore();
const items = ref([]);
const loading = ref(true);
const error = ref('');
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : items.value.length ? 'ready' : 'empty'));

async function load() {
  error.value = '';
  try { items.value = await chatApi.saved(); } catch (e) { error.value = e.message; } finally { loading.value = false; }
}
async function unsave(m) {
  try {
    await chatApi.save(m.id, false);
    items.value = items.value.filter((x) => x.id !== m.id);
  } catch (e) { toast.push(e.message, 'danger'); }
}
onMounted(load);
</script>

<style scoped>
.list { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 6px; }
.row { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid var(--border); }
.row:last-child { border-bottom: 0; }
.row > :first-child { flex: 1; min-width: 0; }
</style>
