<template>
  <div>
    <NSelect
      :value="modelValue"
      :options="options"
      :loading="searching"
      multiple
      filterable
      remote
      clearable
      placeholder="Gõ mã, tên hoặc số seri để tìm"
      @search="search"
      @update:value="(v) => $emit('update:modelValue', v)"
    />
    <div class="codes">
      <NInput v-model:value="codes" type="textarea" :rows="2" placeholder="Hoặc quét / dán nhiều mã, mỗi dòng một mã (ngăn bằng dấu phẩy, chấm phẩy cũng được)" :input-props="{ 'aria-label': 'Quét hoặc dán mã tài sản' }" />
      <BaseButton variant="secondary" size="sm" :loading="resolving" :disabled="!codes.trim()" @click="addCodes">Thêm theo mã</BaseButton>
    </div>
    <div v-if="errors.length" class="error-banner" role="alert">
      <div v-for="e in errors" :key="e">{{ e }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import { assetsApi } from '@/api/assets';

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  seed: { type: Array, default: () => [] } // tài sản chọn sẵn [{id, code, name}]
});
const emit = defineEmits(['update:modelValue']);

const known = ref(new Map(props.seed.map((a) => [a.id, a])));
const found = ref([]);
const searching = ref(false);
const resolving = ref(false);
const codes = ref('');
const errors = ref([]);

const label = (a) => `${a.code} — ${a.name}`;
const options = computed(() => {
  const ids = new Set(found.value.map((a) => a.id));
  const kept = (props.modelValue || []).filter((id) => !ids.has(id)).map((id) => known.value.get(id)).filter(Boolean);
  return [...kept, ...found.value].map((a) => ({ value: a.id, label: label(a) }));
});

let timer = null;
let seq = 0;
function search(q) {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const mine = ++seq;
    searching.value = true;
    try {
      const res = await assetsApi.list({ q: q.trim(), size: 30 });
      if (mine !== seq) return;
      found.value = res.items;
      res.items.forEach((a) => known.value.set(a.id, a));
    } catch (e) {
      errors.value = [e.message];
    } finally {
      if (mine === seq) searching.value = false;
    }
  }, 300);
}
search('');
onBeforeUnmount(() => clearTimeout(timer));

async function addCodes() {
  const list = [...new Set(codes.value.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];
  const picked = [...(props.modelValue || [])];
  const bad = [];
  const badCodes = [];
  resolving.value = true;
  for (const c of list) {
    try {
      const a = await assetsApi.lookup(c);
      known.value.set(a.id, a);
      if (!picked.includes(a.id)) picked.push(a.id);
    } catch (e) {
      bad.push(`Mã "${c}": ${e.status === 404 ? 'không tìm thấy' : e.message}`);
      badCodes.push(c);
    }
  }
  resolving.value = false;
  errors.value = bad;
  codes.value = badCodes.join('\n'); // giữ lại mã sai để sửa
  emit('update:modelValue', picked);
}
</script>

<style scoped>
.codes { display: flex; gap: 8px; align-items: flex-start; margin-top: 8px; }
</style>
