<template>
  <div class="au-rec">
    <NSelect class="au-kind" :value="r.kind" :options="kindOptions" @update:value="changeKind" />
    <UserSelect v-if="r.kind === 'user'" class="au-target" :model-value="r.id" @update:model-value="(v) => patch({ id: v })" />
    <template v-else-if="r.kind === 'dept'">
      <DeptSelect class="au-target" :model-value="r.id" @update:model-value="(v) => patch({ id: v })" />
      <NSelect class="au-target" :value="r.scope === 'head' ? 'head' : 'all'" :options="scopeOptions" @update:value="(v) => patch({ scope: v })" />
    </template>
    <NSelect v-else-if="r.kind === 'role'" class="au-target" :value="r.code || null" :options="roleOptions" filterable placeholder="Chọn vai trò" @update:value="(v) => patch({ code: v })" />
    <FieldInput v-else class="au-target" :model-value="r.field" :suggestions="fields" placeholder="VD: actor_id, obj.created_by" @update:model-value="(v) => patch({ field: v })" />
    <BaseButton v-if="removable" variant="ghost" size="sm" aria-label="Bỏ người nhận" @click="$emit('remove')"><AppIcon name="x" :size="14" /></BaseButton>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { NSelect } from 'naive-ui';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FieldInput from './FieldInput.vue';
import { RECIPIENT_KINDS, toOptions } from './meta';

const props = defineProps({
  modelValue: { type: Object, default: null },
  roles: { type: Array, default: () => [] },
  fields: { type: Array, default: () => [] },
  removable: { type: Boolean, default: false }
});
const emit = defineEmits(['update:modelValue', 'remove']);

const r = computed(() => props.modelValue || { kind: 'user', id: null });
const kindOptions = toOptions(RECIPIENT_KINDS);
const scopeOptions = [{ value: 'head', label: 'Trưởng phòng (hoặc phó)' }, { value: 'all', label: 'Toàn bộ nhân sự phòng' }];
const roleOptions = computed(() => props.roles.map((x) => ({ value: x.code, label: x.name })));

function patch(p) { emit('update:modelValue', { ...r.value, ...p }); }
function changeKind(kind) { emit('update:modelValue', kind === 'dept' ? { kind, id: null, scope: 'head' } : { kind }); }
</script>

<style scoped>
.au-rec { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
.au-kind { width: 250px; max-width: 100%; }
.au-target { flex: 1; min-width: 200px; }
</style>
