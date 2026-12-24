<template>
  <div class="info-banner au-note">Chọn một mẫu để mở trình soạn luật đã điền sẵn; xem lại người nhận, điều kiện rồi lưu. Luật chạy dưới danh nghĩa người lưu.</div>
  <StateView :state="viewState" icon="list" title="Chưa có mẫu luật" :message="errorMsg" @retry="load">
    <div class="au-grid">
      <BaseCard v-for="t in list" :key="t.key">
        <h3>{{ t.title }}</h3>
        <p class="muted">{{ t.description }}</p>
        <p class="au-line"><b>Khi:</b> {{ eventLabel(meta, t.rule.event) }}</p>
        <p class="au-line"><b>Điều kiện:</b> {{ conditionText(meta, t.rule.conditions) }}</p>
        <p class="au-line"><b>Thì:</b> {{ t.rule.actions.map((a) => meta.actions[a.type] || a.type).join(', ') }}</p>
        <BaseButton size="sm" @click="use(t)"><AppIcon name="plus" :size="14" /><span>Dùng mẫu này</span></BaseButton>
      </BaseCard>
    </div>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { automationApi } from '@/api/automation';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import { conditionText, eventLabel } from './meta';

defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['use']);

const list = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !list.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const r = await automationApi.templates();
    list.value = Array.isArray(r) ? r : [];
  } catch (e) {
    errorMsg.value = e.message;
  } finally {
    loading.value = false;
  }
}
function use(t) {
  emit('use', { ...JSON.parse(JSON.stringify(t.rule)), template_key: t.key, description: t.description });
}
onMounted(load);
</script>

<style scoped>
.au-note { margin-bottom: 12px; }
.au-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.au-grid h3 { margin: 0 0 6px; font-size: 14.5px; }
.au-line { margin: 0 0 6px; font-size: 13px; }
@media (max-width: 560px) { .au-grid { grid-template-columns: 1fr; } }
</style>
