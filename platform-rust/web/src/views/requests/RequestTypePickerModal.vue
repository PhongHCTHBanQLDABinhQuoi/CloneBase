<template>
  <BaseModal :open="open" title="Chọn loại đề xuất" width="820px" @close="$emit('close')">
    <div class="tp-search">
      <NInput v-model:value="q" clearable placeholder="Tìm tên hoặc mô tả loại đề xuất...">
        <template #prefix>
          <AppIcon name="search" :size="15" />
        </template>
      </NInput>
    </div>

    <StateView
      :state="viewState"
      icon="send"
      title="Chưa có loại đề xuất khả dụng"
      message="Hiện chưa có loại đề xuất nào bạn được phép sử dụng."
      @retry="load"
    >
      <div class="tp-groups">
        <div v-for="g in filteredGroups" :key="g.category" class="tp-group">
          <div class="tp-cat">{{ g.category }}</div>
          <div class="tp-grid">
            <button
              v-for="t in g.items"
              :key="t.id"
              type="button"
              class="tp-card"
              @click="$emit('select', t)"
            >
              <div class="tp-card-head">
                <b>{{ t.name }}</b>
                <StatusChip v-if="t.counter_enabled" tone="accent">Có bộ đếm</StatusChip>
              </div>
              <p v-if="t.description" class="tp-desc">{{ t.description }}</p>
              <div class="tp-flow">{{ summarizeFlowSteps(t.steps) }}</div>
            </button>
          </div>
        </div>
      </div>
    </StateView>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { normText } from '@/utils/format';
import { groupTypesByCategory, summarizeFlowSteps } from './requestsShared';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';

const props = defineProps({
  open: { type: Boolean, default: false }
});

defineEmits(['close', 'select']);

const types = ref([]);
const loading = ref(false);
const errorMsg = ref('');
const q = ref('');

const filteredGroups = computed(() => {
  const term = normText(q.value);
  const filtered = !term
    ? types.value
    : types.value.filter((t) => normText(`${t.name} ${t.description || ''} ${t.group_name || ''}`).includes(term));
  return groupTypesByCategory(filtered);
});

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorMsg.value) return 'error';
  if (!filteredGroups.value.length) return 'empty';
  return 'ready';
});

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await requestsApi.types({ usable: 1 });
    types.value = Array.isArray(res) ? res : [];
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được danh sách loại đề xuất.';
  } finally {
    loading.value = false;
  }
}

watch(() => props.open, (isOpen) => {
  if (isOpen) {
    q.value = '';
    load();
  }
});
</script>

<style scoped>
.tp-search { margin-bottom: 14px; }
.tp-groups { display: flex; flex-direction: column; gap: 16px; max-height: 62vh; overflow-y: auto; padding-right: 4px; }
.tp-cat { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-faint); margin-bottom: 8px; }
.tp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.tp-card {
  text-align: left;
  padding: 12px 14px;
  border-radius: var(--r);
  border: 1px solid var(--border);
  background: var(--surface-2);
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: border-color var(--t-fast), background var(--t-fast);
}
.tp-card:hover { border-color: var(--accent); background: var(--accent-soft); }
.tp-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tp-card-head b { font-size: 13.5px; color: var(--ink); }
.tp-desc { margin: 0; font-size: 12px; color: var(--ink-soft); }
.tp-flow { font-size: 11.5px; color: var(--ink-faint); margin-top: auto; }
@media (max-width: 768px) {
  .tp-grid { grid-template-columns: 1fr; }
}
</style>
