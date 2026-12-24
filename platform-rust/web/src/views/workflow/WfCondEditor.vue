<template>
  <div class="wc">
    <div v-if="model.groups.length > 1" class="wc-row">
      <span class="faint">Giữa các nhóm:</span><NSelect :value="model.match" :options="MATCH" size="small" style="width: 170px" @update:value="model.match = $event" />
    </div>
    <div v-for="(g, gi) in model.groups" :key="gi" class="wc-group">
      <div class="wc-row">
        <span class="faint">Trong nhóm:</span><NSelect v-model:value="g.match" :options="MATCH" size="small" style="width: 170px" />
        <BaseButton variant="ghost" size="sm" @click="model.groups.splice(gi, 1)">Xóa nhóm</BaseButton>
      </div>
      <div v-for="(it, ii) in g.items" :key="ii" class="wc-row">
        <NSelect v-model:value="it.kind" :options="KINDS" size="small" style="width: 120px" @update:value="reset(it)" />
        <template v-if="it.kind === 'tag'">
          <NSelect v-model:value="it.op" :options="TAG_OPS" size="small" style="width: 120px" />
          <NInput v-model:value="it.value" size="small" placeholder="Nhãn" style="width: 160px" />
        </template>
        <template v-else>
          <NSelect v-if="it.kind === 'field'" v-model:value="it.field" :options="fieldOptions" size="small" style="width: 170px" @update:value="it.value = null" />
          <NInput v-else v-model:value="it.expr" size="small" placeholder="Công thức, vd: so_tien / 1000" style="width: 200px" />
          <NSelect v-model:value="it.op" :options="opOptions" size="small" style="width: 120px" />
          <NSelect v-if="choices(it)" v-model:value="it.value" :options="choices(it)" size="small" style="width: 160px" />
          <NInput v-else :value="it.value === null || it.value === undefined ? '' : String(it.value)" size="small" placeholder="Giá trị" style="width: 160px" @update:value="it.value = $event" />
        </template>
        <BaseButton variant="ghost" size="sm" aria-label="Xóa điều kiện" @click="g.items.splice(ii, 1)"><AppIcon name="x" :size="12" /></BaseButton>
      </div>
      <BaseButton variant="ghost" size="sm" @click="g.items.push(newItem())">Thêm điều kiện</BaseButton>
    </div>
    <BaseButton variant="ghost" size="sm" @click="model.groups.push({ match: 'all', items: [newItem()] })">Thêm nhóm</BaseButton>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({
  /** Cây điều kiện { match, groups } — được sửa tại chỗ (thuộc bản nháp của trình thiết kế). */
  cond: { type: Object, required: true },
  fields: { type: Array, default: () => [] },
  ops: { type: Object, default: () => ({}) }
});
const model = computed(() => props.cond);
const MATCH = [{ value: 'all', label: 'Thỏa tất cả' }, { value: 'any', label: 'Thỏa một trong' }];
const KINDS = [{ value: 'field', label: 'Trường' }, { value: 'expr', label: 'Công thức' }, { value: 'tag', label: 'Nhãn' }];
const TAG_OPS = [{ value: 'has', label: 'Có nhãn' }, { value: 'not_has', label: 'Không có' }];
const opOptions = computed(() => Object.entries(props.ops).map(([value, label]) => ({ value, label })));
const fieldOptions = computed(() => props.fields.filter((f) => !['title', 'file', 'table', 'richtext', 'users', 'datetime'].includes(f.type)).map((f) => ({ value: f.key, label: f.label || f.key })));
const newItem = () => ({ kind: 'field', field: null, op: '=', value: null });

function choices(it) {
  if (it.kind !== 'field') return null;
  const f = props.fields.find((x) => x.key === it.field);
  if (f?.type === 'checkbox') return [{ value: true, label: 'Có' }, { value: false, label: 'Không' }];
  if (['select', 'select_multi'].includes(f?.type)) return String(f.optionsText ?? (f.options || []).join('\n')).split('\n').map((x) => x.trim()).filter(Boolean).map((o) => ({ value: o, label: o }));
  return null;
}
function reset(it) {
  it.field = null;
  it.expr = '';
  it.value = null;
  it.op = it.kind === 'tag' ? 'has' : '=';
}
</script>

<style scoped>
.wc-group { border: 1px dashed var(--border); border-radius: var(--r-sm); padding: 8px; margin: 6px 0; }
.wc-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 6px; }
</style>
