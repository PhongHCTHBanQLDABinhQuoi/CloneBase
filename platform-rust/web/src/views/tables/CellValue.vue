<template>
  <span v-if="column.type === 'link'">
    <template v-if="links.length">
      <span v-for="l in links" :key="l.id" class="tag" :class="{ muted: l.hidden || l.missing || l.deleted }" :title="(l.lookups || []).map((x) => `${x.name}: ${x.text}`).join('\n')">
        {{ l.hidden ? '(không có quyền xem)' : l.missing ? `#${l.id} (không còn)` : l.label + (l.deleted ? ' (đã xóa)' : '') }}
      </span>
    </template>
    <span v-else class="faint">—</span>
  </span>
  <span v-else-if="column.type === 'file'">
    <template v-if="files.length">
      <a v-for="f in files" :key="f.id" class="tag" :href="`/api/files/${f.id}`" :title="f.original_name" @click.stop>{{ f.original_name }}</a>
    </template>
    <span v-else class="faint">—</span>
  </span>
  <span v-else-if="column.type === 'checkbox'">{{ value ? '✓' : '—' }}</span>
  <span v-else-if="column.no_access" class="faint">(không có quyền xem)</span>
  <span v-else-if="isEmptyValue(value)" class="faint">—</span>
  <template v-else-if="column.type === 'lookup' || column.type === 'rollup'">
    <span v-if="typeof value === 'number'" class="tabular">{{ fmtNum(value, column.value_options?.decimals) }}<template v-if="column.value_type === 'currency'"> {{ column.value_options?.unit }}</template></span>
    <span v-else-if="column.type === 'rollup' && column.value_type === 'date'" class="tabular">{{ fmtDate(value) }}</span>
    <span v-else class="text">{{ value }}</span>
  </template>
  <span v-else-if="column.type === 'select' || column.type === 'multiselect'">
    <span v-for="c in asList" :key="c" class="tag" :style="chipStyle(c)">{{ c }}</span>
  </span>
  <span v-else-if="column.type === 'user'">{{ asList.map((id) => dir.userName(id)).join(', ') }}</span>
  <span v-else-if="column.type === 'date'" class="tabular">{{ column.options?.with_time ? fmtDateTime(value) : fmtDate(value) }}</span>
  <span v-else-if="['number', 'currency', 'formula'].includes(column.type)" class="tabular">
    {{ fmtNum(value, column.options?.decimals) }}<template v-if="column.type === 'currency'"> {{ column.options?.unit }}</template>
  </span>
  <span v-else class="text">{{ value }}</span>
</template>

<script setup>
import { computed } from 'vue';
import { useDirectoryStore } from '@/stores/directory';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { COLOR_HEX, fmtNum, isEmptyValue } from './helpers';

const props = defineProps({
  column: { type: Object, required: true },
  record: { type: Object, required: true }
});
const dir = useDirectoryStore();
const value = computed(() => props.record.data?.[props.column.key]);
const links = computed(() => props.record.links?.[props.column.key] || []);
const files = computed(() => props.record.files?.[props.column.key] || []);
const asList = computed(() => (Array.isArray(value.value) ? value.value : [value.value]));

function chipStyle(label) {
  const hex = COLOR_HEX[props.column.options?.choices?.find((c) => c.label === label)?.color] || COLOR_HEX.gray;
  return { color: hex, borderColor: hex };
}
</script>

<style scoped>
.tag { display: inline-block; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; border: 1px solid var(--border); border-radius: var(--r-pill); padding: 1px 8px; margin: 1px 4px 1px 0; font-size: 12px; }
.muted { color: var(--ink-faint); font-style: italic; }
.text { white-space: pre-line; overflow-wrap: anywhere; }
</style>
