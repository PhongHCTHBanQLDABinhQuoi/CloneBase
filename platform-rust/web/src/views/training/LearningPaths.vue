<template>
  <div class="tr-item tr-col lp">
    <h3 class="tr-h">Lộ trình học bắt buộc theo vị trí</h3>
    <p class="faint">Hoàn thành quy trình hội nhập thì người mới được ghi danh các khóa dành cho mọi người và cho vị trí việc làm của họ.</p>
    <div class="field-group">
      <label>Áp dụng cho</label>
      <NSelect v-model:value="pos" :options="posOptions" filterable />
    </div>
    <div class="field-group">
      <label>Khóa học bắt buộc</label>
      <NSelect v-model:value="ids" :options="courseOptions" multiple filterable placeholder="Chọn khóa đang mở" />
    </div>
    <div class="tr-toolbar">
      <span class="tr-grow" />
      <BaseButton :loading="busy" :disabled="!data" @click="save">Lưu lộ trình</BaseButton>
    </div>
    <p v-if="error" class="faint" role="alert">{{ error }}</p>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import { trainingApi } from '@/api/training';
import { useToastStore } from '@/stores/toast';

const toast = useToastStore();
const data = ref(null);
const pos = ref(0);
const ids = ref([]);
const busy = ref(false);
const error = ref('');

const posOptions = computed(() => [{ value: 0, label: 'Mọi người mới' }, ...(data.value?.positions || []).map((p) => ({ value: p.id, label: p.name }))]);
const courseOptions = computed(() => (data.value?.courses || []).map((c) => ({ value: c.id, label: c.title })));
const current = () => (data.value?.rows || []).filter((r) => (r.job_position_id || 0) === pos.value && r.status === 'published').map((r) => r.course_id);

async function load() {
  error.value = '';
  try {
    data.value = await trainingApi.paths();
    ids.value = current();
  } catch (e) { error.value = e.message; }
}
async function save() {
  busy.value = true;
  try {
    await trainingApi.savePaths({ job_position_id: pos.value || null, course_ids: ids.value });
    toast.push('Đã lưu lộ trình', 'ok');
    await load();
  } catch (e) { toast.push(e.message, 'danger'); }
  finally { busy.value = false; }
}
watch(pos, () => { ids.value = current(); });
onMounted(load);
</script>

<style scoped>
.lp, .lp > * { min-width: 0; max-width: 100%; }
.lp :deep(.n-select) { width: 100%; }
.lp .field-group { width: 100%; }
</style>
