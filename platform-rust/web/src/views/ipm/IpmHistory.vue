<template>
  <div class="ipm-sec">
    <div class="ipm-sec-head">
      <span class="ipm-sec-kicker">Lịch sử thay đổi</span>
      <BaseButton variant="secondary" size="sm" :loading="loading" :aria-expanded="items !== null" @click="toggle">
        {{ items === null ? 'Xem lịch sử' : 'Ẩn lịch sử' }}
      </BaseButton>
    </div>
    <div v-if="error" class="error-banner" role="alert"><span>{{ error }}</span></div>
    <template v-if="items !== null">
      <div v-if="!items.length" class="ipm-empty-line">Chưa có thay đổi nào được ghi.</div>
      <div v-else class="ipm-item-list">
        <div v-for="h in items" :key="h.id" class="ipm-item">
          <div>{{ h.summary }}</div>
          <div class="ipm-item-meta tabular">{{ fmtDateTime(h.created_at) }} · {{ h.user_name || 'Hệ thống' }}</div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { ipmApi } from '@/api/ipm';
import { errText } from './ipmUtil';
import { fmtDateTime } from '@/utils/format';

const props = defineProps({
  kind: { type: String, required: true }, // projects | contracts
  recordId: { type: Number, required: true }
});
const items = ref(null);
const loading = ref(false);
const error = ref('');

async function toggle() {
  error.value = '';
  if (items.value !== null) {
    items.value = null;
    return;
  }
  const id = props.recordId;
  loading.value = true;
  try {
    const res = await ipmApi.history(props.kind, id);
    if (id === props.recordId) items.value = res.items || [];
  } catch (e) {
    error.value = errText(e, 'Không tải được lịch sử');
  } finally {
    loading.value = false;
  }
}
watch(
  () => props.recordId,
  () => {
    items.value = null;
    error.value = '';
  }
);
</script>
