<template>
  <nav class="tb" aria-label="Thẻ ngữ cảnh của hội thoại">
    <span v-for="t in items" :key="t.id" class="tb-tab">
      <button type="button" :title="`${t.url} · ${t.created_by_name || ''}`" @click="$emit('navigate', t.url)"><AppIcon name="link" :size="12" /> {{ t.title }}</button>
      <button v-if="t.can_delete" type="button" class="tb-x" :aria-label="`Gỡ thẻ ${t.title}`" @click="remove(t)"><AppIcon name="x" :size="11" /></button>
    </span>
    <button v-if="canAdd && items.length < max" type="button" class="tb-add" :aria-expanded="adding" @click="adding = !adding"><AppIcon name="plus" :size="12" /> Ghim thẻ</button>
    <form v-if="adding" class="tb-form" @submit.prevent="add">
      <input v-model.trim="title" maxlength="60" placeholder="Tên thẻ" aria-label="Tên thẻ" required />
      <input v-model.trim="url" maxlength="300" placeholder="Đường dẫn, ví dụ /tasks/12" aria-label="Đường dẫn trong hệ thống" required />
      <BaseButton size="sm" type="submit">Ghim</BaseButton>
    </form>
  </nav>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ conversationId: { type: Number, required: true }, canAdd: { type: Boolean, default: false } });
defineEmits(['navigate']);
const toast = useToastStore();
const items = ref([]);
const max = ref(12);
const adding = ref(false);
const title = ref('');
const url = ref('');

const apply = (r) => { items.value = r?.items || []; max.value = r?.max || 12; };
async function add() {
  // Cho dán cả địa chỉ đầy đủ của chính hệ thống này.
  let path = url.value;
  if (path.startsWith(location.origin)) path = path.slice(location.origin.length).replace(/^\/ui(?=\/)/, '');
  try {
    apply(await chatApi.addTab(props.conversationId, { title: title.value, url: path }));
    title.value = '';
    url.value = '';
    adding.value = false;
  } catch (e) { toast.push(e.message, 'danger'); }
}
async function remove(t) {
  try { apply(await chatApi.removeTab(props.conversationId, t.id)); } catch (e) { toast.push(e.message, 'danger'); }
}
onMounted(async () => {
  try { apply(await chatApi.tabs(props.conversationId)); } catch { items.value = []; }
});
</script>

<style scoped>
.tb { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 5px 12px; border-bottom: 1px solid var(--border); }
.tb-tab { display: inline-flex; border: 1px solid var(--border); border-radius: var(--r-pill); overflow: hidden; }
.tb button { display: inline-flex; align-items: center; gap: 4px; min-height: 28px; border: 0; background: transparent; padding: 0 9px; font-size: 12px; font-weight: 600; }
.tb-tab button:hover { background: var(--surface-3); }
.tb .tb-x { border-left: 1px solid var(--border); padding: 0 7px; color: var(--ink-faint); }
.tb .tb-add { color: var(--ink-faint); }
.tb-form { display: flex; flex-wrap: wrap; gap: 6px; flex-basis: 100%; }
.tb-form input { flex: 1; min-width: 130px; height: 30px; padding: 0 8px; border: 1px solid var(--border-strong); border-radius: var(--r-sm); background: var(--surface); }
</style>
