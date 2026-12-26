<template>
  <div class="ct">
    <div v-if="groups.length > 1" class="ct-line">
      <span class="faint">Giữa các nhóm:</span>
      <NSelect :value="modelValue.match || 'all'" :options="MATCH_GROUP" size="small" class="ct-w" aria-label="Cách kết hợp các nhóm" @update:value="(v) => patchRoot({ match: v })" />
    </div>
    <div v-for="(g, gi) in groups" :key="gi" class="ct-group">
      <div class="ct-line">
        <b class="ct-name">Nhóm {{ gi + 1 }}</b>
        <NSelect :value="g.match || 'all'" :options="MATCH_ITEM" size="small" class="ct-w" aria-label="Cách kết hợp trong nhóm" @update:value="(v) => patchGroup(gi, { match: v })" />
        <BaseButton variant="ghost" size="sm" @click="removeGroup(gi)">Xóa nhóm</BaseButton>
      </div>
      <div v-for="(it, ii) in g.items" :key="ii" class="ct-line ct-item">
        <NSelect :value="kindOf(it)" :options="KINDS" size="small" class="ct-s" aria-label="Loại điều kiện" @update:value="(v) => setItem(gi, ii, blank(v))" />
        <template v-if="kindOf(it) === 'dept'">
          <NSelect :value="it.op || 'in'" :options="DEPT_OPS" size="small" class="ct-s" aria-label="Thuộc hay không thuộc" @update:value="(v) => patchItem(gi, ii, { op: v })" />
          <DeptSelect :model-value="it.ids || []" multiple class="ct-grow" @update:model-value="(v) => patchItem(gi, ii, { ids: v })" />
        </template>
        <template v-else-if="kindOf(it) === 'expr'">
          <NInput :value="it.expr" size="small" class="ct-grow" placeholder="Công thức, VD: so_luong * don_gia" aria-label="Công thức" @update:value="(v) => patchItem(gi, ii, { expr: v })" />
          <NSelect :value="it.op" :options="NUM_OPS" size="small" class="ct-s" aria-label="Phép so sánh" @update:value="(v) => patchItem(gi, ii, { op: v })" />
          <ConditionValue :model-value="it.value" :op="it.op" @update:model-value="(v) => patchItem(gi, ii, { value: v })" />
          <span v-if="it.expr && validateFormula(it.expr)" class="ct-err">{{ validateFormula(it.expr) }}</span>
        </template>
        <template v-else>
          <NSelect :value="it.field || null" :options="fieldOpts" size="small" class="ct-w" placeholder="Chọn trường" aria-label="Trường" @update:value="(v) => setItem(gi, ii, { kind: 'field', field: v, op: '=', value: '' })" />
          <NSelect :value="it.op" :options="opsFor(fieldOf(it.field))" size="small" class="ct-s" aria-label="Phép so sánh" @update:value="(v) => patchItem(gi, ii, { op: v })" />
          <ConditionValue :model-value="it.value" :field="fieldOf(it.field)" :op="it.op" @update:model-value="(v) => patchItem(gi, ii, { value: v })" />
        </template>
        <BaseButton variant="ghost" size="sm" aria-label="Xóa điều kiện" title="Xóa điều kiện" @click="removeItem(gi, ii)"><AppIcon name="x" :size="12" /></BaseButton>
      </div>
      <BaseButton variant="ghost" size="sm" @click="addItem(gi)">+ Thêm điều kiện</BaseButton>
    </div>
    <div>
      <BaseButton variant="ghost" size="sm" @click="addGroup">+ {{ groups.length ? 'Thêm nhóm VÀ/HOẶC' : addLabel }}</BaseButton>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { validateFormula } from '@/utils/formula';
import { condOpsFor, TREE_FIELD_TYPES } from './requestsShared';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import ConditionValue from './ConditionValue.vue';

// Cây điều kiện đúng dạng máy chủ đọc: { match, groups: [{ match, items: [{ kind, ... }] }] }; null = không điều kiện.
const props = defineProps({
  modelValue: { type: Object, default: null },
  fields: { type: Array, default: () => [] },
  addLabel: { type: String, default: 'Thêm điều kiện nâng cao' }
});
const emit = defineEmits(['update:modelValue']);

const MATCH_GROUP = [{ value: 'all', label: 'thỏa TẤT CẢ nhóm (VÀ)' }, { value: 'any', label: 'thỏa MỘT nhóm (HOẶC)' }];
const MATCH_ITEM = [{ value: 'all', label: 'thỏa tất cả (VÀ)' }, { value: 'any', label: 'thỏa một (HOẶC)' }];
const KINDS = [{ value: 'field', label: 'Theo trường' }, { value: 'expr', label: 'Công thức' }, { value: 'dept', label: 'Phòng/tổ người lập' }];
const DEPT_OPS = [{ value: 'in', label: 'thuộc' }, { value: 'not_in', label: 'không thuộc' }];
const NUM_OPS = condOpsFor({ type: 'number' });

const groups = computed(() => props.modelValue?.groups || []);
const fieldOpts = computed(() => props.fields.filter((f) => f.key && TREE_FIELD_TYPES.includes(f.type)).map((f) => ({ value: f.key, label: f.label || f.key })));
const fieldOf = (key) => props.fields.find((f) => f.key === key) || null;
const opsFor = (f) => condOpsFor(f);
const kindOf = (it) => it.kind || (it.expr ? 'expr' : 'field');

function blank(kind) {
  if (kind === 'dept') return { kind, op: 'in', ids: [] };
  if (kind === 'expr') return { kind, expr: '', op: '>=', value: '' };
  return { kind: 'field', field: null, op: '=', value: '' };
}
function commit(list, match = props.modelValue?.match || 'all') {
  emit('update:modelValue', list.length ? { match, groups: list } : null);
}
const patchRoot = (patch) => commit(groups.value, patch.match);
const patchGroup = (gi, patch) => commit(groups.value.map((g, i) => (i === gi ? { ...g, ...patch } : g)));
const setItem = (gi, ii, item) => patchGroup(gi, { items: groups.value[gi].items.map((x, i) => (i === ii ? item : x)) });
const patchItem = (gi, ii, patch) => setItem(gi, ii, { ...groups.value[gi].items[ii], ...patch });
const addItem = (gi) => patchGroup(gi, { items: [...groups.value[gi].items, blank('field')] });
function removeItem(gi, ii) {
  const items = groups.value[gi].items.filter((_, i) => i !== ii);
  if (items.length) patchGroup(gi, { items });
  else removeGroup(gi);
}
const removeGroup = (gi) => commit(groups.value.filter((_, i) => i !== gi));
const addGroup = () => commit([...groups.value, { match: 'all', items: [blank('field')] }]);
</script>

<style scoped>
.ct { display: flex; flex-direction: column; gap: 8px; width: 100%; min-width: 0; }
.ct-group { border: 1px dashed var(--border-strong); border-radius: var(--r-sm); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; background: var(--surface); }
.ct-line { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ct-name { font-size: 12.5px; }
.ct-s { width: 160px; max-width: 100%; }
.ct-w { width: 210px; max-width: 100%; }
.ct-grow { flex: 1; min-width: 200px; }
.ct-err { color: var(--danger); font-size: 12px; }
</style>
