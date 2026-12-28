<template>
  <BaseModal :open="open" title="Cảnh báo hạn luật định" width="620px" @close="$emit('close')">
    <SkeletonBlock v-if="loading" :count="4" :height="40" />
    <div v-else-if="error" class="error-banner" role="alert">
      <span>{{ error }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>
    <p v-else-if="!items.length" class="faint">Không có hồ sơ nào cần lưu ý về thời hạn.</p>
    <ul v-else class="al-list">
      <li v-for="(a, i) in items" :key="i">
        <button type="button" class="al-row" @click="$emit('pick', a.id)">
          <StatusChip :tone="TONE[a.level] || 'todo'">{{ LABEL[a.level] || 'Lưu ý' }}</StatusChip>
          <span class="al-main">
            <strong class="mono">{{ a.code }}</strong> <span class="faint">{{ a.project_code }}</span>
            <span class="al-text">{{ a.text }}</span>
          </span>
        </button>
      </li>
    </ul>
  </BaseModal>
</template>

<script setup>
// Cảnh báo niêm yết dự thảo, thông báo thu hồi đất, hạn chi trả. Máy chủ chỉ trả mã hồ sơ, không trả tên người dân.
import { ref, watch } from 'vue';
import { gpmbApi } from '@/api/gpmb';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { errText } from './gpmbShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  projectId: { type: Number, default: null }
});
defineEmits(['close', 'pick']);

const LABEL = { violation: 'Trái thời hạn', overdue: 'Quá hạn', soon: 'Sắp đến' };
const TONE = { violation: 'danger', overdue: 'danger', soon: 'review' };
const items = ref([]);
const loading = ref(false);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await gpmbApi.alerts(props.projectId ? { project_id: props.projectId } : {});
    items.value = res.items || [];
  } catch (e) {
    error.value = errText(e, 'Không tải được cảnh báo');
  } finally {
    loading.value = false;
  }
}
watch(
  () => props.open,
  (o) => {
    if (o) load();
  }
);
</script>

<style scoped>
.al-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 60vh;
  overflow: auto;
}
.al-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  width: 100%;
  padding: 10px 4px;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: none;
  text-align: left;
  font: inherit;
  color: var(--ink);
  cursor: pointer;
}
.al-main {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.al-text {
  display: block;
  font-size: 13px;
}
</style>
