<template>
  <div class="field-group">
    <label :for="id">Dự án liên quan</label>
    <NSelect
      v-if="available"
      :value="projectRef"
      :options="options"
      :loading="loading"
      filterable
      remote
      clearable
      placeholder="Chọn dự án trong hệ thống"
      :input-props="{ id }"
      @search="search"
      @update:value="pick"
    />
    <NInput
      v-if="!projectRef"
      :value="name"
      :maxlength="300"
      :placeholder="available ? 'Hoặc ghi tên dự án ngoài danh mục' : ''"
      :input-props="available ? { 'aria-label': 'Tên dự án ngoài danh mục' } : { id }"
      :style="available ? { marginTop: '6px' } : null"
      @update:value="(v) => $emit('update:name', v)"
    />
  </div>
</template>

<script setup>
// Dự án liên quan: chọn từ `GET /api/citizen/projects` (project_ref) hoặc ghi tên tự do (project_name).
import { computed, onMounted, ref } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { citizenApi } from '@/api/citizen';

const props = defineProps({
  id: { type: String, default: 'ct-project' },
  projectRef: { type: String, default: null },
  name: { type: String, default: '' }
});
const emit = defineEmits(['update:projectRef', 'update:name']);

const available = ref(false);
const loading = ref(false);
const items = ref([]);
const options = computed(() => {
  const list = items.value.map((x) => ({ value: x.ref, label: x.label }));
  if (props.projectRef && !list.some((o) => o.value === props.projectRef)) list.unshift({ value: props.projectRef, label: props.name || props.projectRef });
  return list;
});

let seq = 0;
async function search(q = '') {
  const n = ++seq;
  loading.value = true;
  try {
    const res = await citizenApi.projects(q);
    if (n !== seq) return;
    available.value = !!res?.available;
    items.value = res?.items || [];
  } catch {
    if (n === seq) items.value = [];
  } finally {
    if (n === seq) loading.value = false;
  }
}
function pick(v) {
  emit('update:projectRef', v || null);
  emit('update:name', v ? options.value.find((o) => o.value === v)?.label || '' : '');
}
onMounted(() => search(''));
</script>
