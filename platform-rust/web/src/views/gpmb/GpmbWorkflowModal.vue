<template>
  <BaseModal :open="open" title="Liên kết phiếu quy trình bồi thường" width="640px" @close="$emit('close')">
    <div class="wf-bar">
      <NInput v-model:value="q" clearable placeholder="Tìm theo mã, số hiệu, tiêu đề phiếu" :input-props="{ 'aria-label': 'Tìm phiếu quy trình', type: 'search' }" />
      <NCheckbox v-model:checked="all">Mọi quy trình</NCheckbox>
    </div>
    <StateView v-if="error" state="error" :message="error" @retry="load" />
    <StateView v-else-if="loading" state="loading" :rows="3" />
    <StateView v-else-if="!jobs.length" state="empty" title="Không có phiếu phù hợp" message="Chỉ hiện các phiếu bạn được xem trong phân hệ Quy trình (tối đa 40 phiếu mới nhất)." />
    <ul v-else class="wf-list">
      <li v-for="j in jobs" :key="j.id">
        <div class="wf-info">
          <div><span class="mono">{{ j.code || `Phiếu #${j.id}` }}</span> <span v-if="j.counter_no" class="faint">({{ j.counter_no }})</span></div>
          <div>{{ j.title }}</div>
          <div class="faint">{{ j.template_name }}<template v-if="j.step_name"> · {{ j.step_name }}</template></div>
          <div v-if="j.linked_case" class="faint">Đang liên kết với hồ sơ {{ j.linked_case }}</div>
        </div>
        <BaseButton size="sm" variant="secondary" :disabled="j.id === currentId || saving" @click="$emit('pick', j.id)">
          {{ j.id === currentId ? 'Đang liên kết' : 'Chọn' }}
        </BaseButton>
      </li>
    </ul>
    <template #footer>
      <BaseButton v-if="currentId" variant="danger" :loading="saving" @click="unlinkOpen = true">Bỏ liên kết</BaseButton>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="unlinkOpen"
    title="Bỏ liên kết phiếu quy trình"
    message="Hồ sơ này sẽ không còn gắn với phiếu quy trình nào. Phiếu vẫn giữ nguyên, chỉ gỡ liên kết hai chiều."
    ok-text="Bỏ liên kết"
    danger
    :loading="saving"
    @close="unlinkOpen = false"
    @confirm="doUnlink"
  />
</template>

<script setup>
import { ref, watch } from 'vue';
import { NCheckbox, NInput } from 'naive-ui';
import { gpmbApi } from '@/api/gpmb';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { errText } from './gpmbShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  currentId: { type: Number, default: null },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'pick']);

const unlinkOpen = ref(false);
function doUnlink() {
  unlinkOpen.value = false;
  emit('pick', null);
}

const q = ref('');
const all = ref(false);
const jobs = ref([]);
const loading = ref(false);
const error = ref('');
let seq = 0;
let timer = null;

async function load() {
  const s = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await gpmbApi.wfJobs({ q: q.value.trim(), all: all.value ? 1 : '' });
    if (s === seq) jobs.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (s === seq) error.value = errText(e, 'Không tải được danh sách phiếu');
  } finally {
    if (s === seq) loading.value = false;
  }
}

watch(() => props.open, (v) => {
  if (v) {
    q.value = '';
    load();
  }
});
watch(all, () => { if (props.open) load(); });
watch(q, () => {
  if (!props.open) return;
  clearTimeout(timer);
  timer = setTimeout(load, 350);
});
</script>

<style scoped>
.wf-bar {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 10px;
}
.wf-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 55vh;
  overflow-y: auto;
}
.wf-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.wf-info {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
