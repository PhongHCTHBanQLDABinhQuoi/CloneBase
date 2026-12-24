<template>
  <div v-if="field.type === 'richtext' && value" class="wv-rich" v-html="sanitizeHtml(value)" />
  <div v-else-if="field.type === 'table'" class="wv-scroll">
    <span v-if="!rows.length">—</span>
    <table v-else>
      <thead><tr><th v-for="c in field.columns || []" :key="c.key">{{ c.label }}</th></tr></thead>
      <tbody>
        <tr v-for="(r, i) in rows" :key="i"><td v-for="c in field.columns || []" :key="c.key">{{ cellText(c, r[c.key]) }}</td></tr>
      </tbody>
      <tfoot v-if="hasTotal">
        <tr><td v-for="c in field.columns || []" :key="c.key"><b v-if="c.total">{{ fmtNumber(total(c.key)) }}</b></td></tr>
      </tfoot>
    </table>
  </div>
  <div v-else-if="field.type === 'file'">
    <span v-if="!ids.length">—</span>
    <div v-for="id in ids" :key="id"><a :href="`/api/files/${id}`">{{ filesMeta[id]?.original_name || `Tệp #${id}` }}</a></div>
  </div>
  <span v-else>{{ valueText(field, value, dir) }}</span>
</template>

<script setup>
import { computed } from 'vue';
import { useDirectoryStore } from '@/stores/directory';
import { fmtNumber, sanitizeHtml } from '@/utils/format';
import { cellText, valueText } from './wfUtils';

const props = defineProps({
  field: { type: Object, required: true },
  value: { type: null, default: null },
  filesMeta: { type: Object, default: () => ({}) }
});
const dir = useDirectoryStore();
const rows = computed(() => (Array.isArray(props.value) ? props.value : []));
const ids = computed(() => (Array.isArray(props.value) ? props.value : []));
const hasTotal = computed(() => (props.field.columns || []).some((c) => c.total));
const total = (k) => rows.value.reduce((s, r) => s + (Number(r[k]) || 0), 0);
</script>

<style scoped>
.wv-scroll { overflow-x: auto; }
table { border-collapse: collapse; font-size: 12.5px; }
th, td { border: 1px solid var(--border); padding: 3px 8px; text-align: left; }
.wv-rich :deep(p) { margin: 0 0 4px; }
</style>
