<template>
  <div class="panel">
    <div class="row head">
      <b>Điều kiện lọc</b>
      <NSelect v-model:value="state.match" :options="[{ value: 'all', label: 'Thỏa tất cả' }, { value: 'any', label: 'Thỏa một trong' }]" size="small" style="width: 150px" />
    </div>
    <div v-for="(f, i) in state.filters" :key="i" class="row">
      <NSelect :value="f.col" :options="colOptions" filterable size="small" class="w-col" @update:value="(v) => setCol(f, v)" />
      <NSelect :value="f.op" :options="opOptions(colOf(f).type)" size="small" class="w-op" @update:value="(v) => setOp(f, v)" />
      <template v-if="!NO_VALUE_OPS.includes(f.op)">
        <template v-if="colOf(f).type === 'date'">
          <NDatePicker :formatted-value="f.value || null" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" size="small" class="w-val" @update:formatted-value="(v) => (f.value = v)" />
          <NDatePicker v-if="f.op === 'between'" :formatted-value="f.value2 || null" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" size="small" class="w-val" @update:formatted-value="(v) => (f.value2 = v)" />
        </template>
        <NSelect v-else-if="colOf(f).type === 'select' || colOf(f).type === 'multiselect'" v-model:value="f.value" :multiple="f.op === 'in'" :options="(colOf(f).options?.choices || []).map((c) => ({ value: c.label, label: c.label }))" size="small" class="w-val" />
        <NSelect v-else-if="colOf(f).type === 'user'" v-model:value="f.value" :options="userOptions" filterable size="small" class="w-val" />
        <div v-else-if="colOf(f).type === 'link'" class="w-val">
          <LinkPicker v-model="f.value" :table-id="colOf(f).options.table_id" />
        </div>
        <NInput v-else v-model:value="f.value" size="small" class="w-val" @keydown.enter="emit('apply')" />
      </template>
      <BaseButton variant="ghost" size="sm" aria-label="Bỏ điều kiện" @click="state.filters.splice(i, 1)"><AppIcon name="x" :size="13" /></BaseButton>
    </div>
    <BaseButton variant="secondary" size="sm" :disabled="state.filters.length >= 30" @click="addFilter">Thêm điều kiện</BaseButton>

    <div class="row head"><b>Sắp xếp (tối đa 3)</b></div>
    <div v-for="(s, i) in state.sort" :key="i" class="row">
      <NSelect v-model:value="s.col" :options="colOptions" filterable size="small" class="w-col" />
      <NSelect v-model:value="s.dir" :options="[{ value: 'asc', label: 'Tăng dần' }, { value: 'desc', label: 'Giảm dần' }]" size="small" class="w-op" />
      <BaseButton variant="ghost" size="sm" aria-label="Bỏ sắp xếp" @click="state.sort.splice(i, 1)"><AppIcon name="x" :size="13" /></BaseButton>
    </div>
    <BaseButton variant="secondary" size="sm" :disabled="state.sort.length >= 3" @click="state.sort.push({ col: colOptions[0].value, dir: 'asc' })">Thêm sắp xếp</BaseButton>

    <div class="row foot">
      <BaseButton size="sm" @click="emit('apply')">Áp dụng</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="clear">Xóa lọc và sắp xếp</BaseButton>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { useDirectoryStore } from '@/stores/directory';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import LinkPicker from './LinkPicker.vue';
import { NO_VALUE_OPS, SYS_COLS, opOptions } from './helpers';

const props = defineProps({
  columns: { type: Array, required: true },
  state: { type: Object, required: true } // { filters, sort, match } — sửa tại chỗ
});
const emit = defineEmits(['apply']);
const dir = useDirectoryStore();

const allCols = computed(() => [...props.columns, ...SYS_COLS]);
const colOptions = computed(() => allCols.value.map((c) => ({ value: c.key, label: c.name })));
const userOptions = computed(() => [{ value: 'me', label: 'Tôi' }, ...dir.users.map((u) => ({ value: String(u.id), label: u.full_name || u.username }))]);
const colOf = (f) => allCols.value.find((c) => c.key === f.col) || allCols.value[0];

function setCol(f, col) {
  f.col = col;
  setOp(f, opOptions(colOf(f).type)[0].value);
}
function setOp(f, op) {
  f.op = op;
  f.value = op === 'in' ? [] : null;
  delete f.value2;
}
function addFilter() {
  const c = allCols.value[0];
  props.state.filters.push({ col: c.key, op: opOptions(c.type)[0].value, value: null });
}
function clear() {
  props.state.filters.splice(0);
  props.state.sort.splice(0);
  emit('apply');
}
</script>

<style scoped>
.panel { border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-bottom: 12px; background: var(--surface); }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
.head { margin-top: 8px; }
.foot { margin: 12px 0 0; }
.w-col { width: 200px; }
.w-op { width: 150px; }
.w-val { width: 210px; }
</style>
