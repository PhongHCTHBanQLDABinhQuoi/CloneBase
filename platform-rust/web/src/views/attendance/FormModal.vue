<template>
  <BaseModal :open="open" :title="title" :width="width" @close="$emit('close')">
    <form class="fm" @submit.prevent="submit">
      <div v-for="f in visible" :key="f.key" :class="['field-group', { wide: ['textarea', 'users', 'multi', 'check', 'files'].includes(f.type) || f.wide }]">
        <label v-if="f.type !== 'check'">{{ f.label }}<span v-if="f.required" class="req"> *</span></label>
        <NSelect v-if="f.type === 'select' || f.type === 'multi'" v-model:value="model[f.key]" :options="f.options" :multiple="f.type === 'multi'" :clearable="!f.required" filterable :placeholder="f.placeholder || 'Chọn...'" />
        <UserSelect v-else-if="f.type === 'user' || f.type === 'users'" v-model="model[f.key]" :multiple="f.type === 'users'" :only-ids="f.onlyIds || null" />
        <NInput v-else-if="f.type === 'textarea'" v-model:value="model[f.key]" type="textarea" :rows="f.rows || 3" :placeholder="f.placeholder || ''" />
        <NCheckbox v-else-if="f.type === 'check'" v-model:checked="model[f.key]">{{ f.label }}</NCheckbox>
        <input v-else-if="f.type === 'files'" class="inp" type="file" multiple :aria-label="f.label" @change="(e) => (model[f.key] = [...e.target.files])" />
        <input v-else v-model="model[f.key]" class="inp" :max="f.max" :min="f.min" :type="f.type || 'text'" :step="f.type === 'number' ? 'any' : undefined" :aria-label="f.label" :placeholder="f.placeholder || ''" />
        <div v-if="f.hint" class="faint">{{ f.hint }}</div>
      </div>
    </form>
    <slot :model="model" />
    <template #footer>
      <slot name="extra" :model="model" />
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">{{ okText }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { useToastStore } from '@/stores/toast';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  fields: { type: Array, required: true },
  initial: { type: Object, default: null },
  okText: { type: String, default: 'Lưu' },
  busy: { type: Boolean, default: false },
  width: { type: String, default: '600px' }
});
const emit = defineEmits(['close', 'submit']);
const toast = useToastStore();
const model = reactive({});

watch(() => props.open, (o) => {
  if (!o) return;
  Object.keys(model).forEach((k) => delete model[k]);
  for (const f of props.fields) {
    const v = props.initial?.[f.key] ?? f.default;
    if (f.type === 'check') model[f.key] = !!v && v !== '0';
    else if (f.type === 'files') model[f.key] = [];
    else if (f.type === 'multi' || f.type === 'users') model[f.key] = Array.isArray(v) ? [...v] : [];
    else model[f.key] = v ?? (f.type === 'select' || f.type === 'user' ? null : '');
  }
}, { immediate: true });

const visible = computed(() => props.fields.filter((f) => !f.show || f.show(model)));

function submit() {
  const out = {};
  for (const f of visible.value) {
    const v = model[f.key];
    if (f.required && (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length))) {
      toast.push(`Vui lòng nhập “${f.label}”.`, 'danger');
      return;
    }
    if (f.max && v && v > f.max) {
      toast.push(`“${f.label}” không được sau ${f.max.split('-').reverse().join('/')}.`, 'danger');
      return;
    }
    out[f.key] = f.type === 'number' && v !== '' && v !== null ? Number(v) : v;
  }
  emit('submit', out);
}
</script>

<style scoped>
.fm { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
.fm .wide { grid-column: 1 / -1; }
.inp { width: 100%; height: 34px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: var(--r-xs); background: var(--surface); color: var(--ink); }
.req { color: var(--danger); }
@media (max-width: 640px) { .fm { grid-template-columns: 1fr; } }
</style>
