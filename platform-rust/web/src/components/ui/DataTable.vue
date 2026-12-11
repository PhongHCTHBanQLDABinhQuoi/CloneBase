<template>
  <div class="dt-card">
    <div class="table-wrap">
      <table class="dt">
        <thead>
          <tr>
            <th
              v-for="col in columns"
              :key="col.key"
              :class="{ right: col.align === 'right' }"
              :style="col.width ? { width: col.width } : undefined"
            >
              {{ col.label }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, idx) in rows"
            :key="row[rowKey] ?? idx"
            :class="{ clickable, selected: selectedKey !== null && row[rowKey] === selectedKey }"
            @click="clickable && $emit('row-click', row)"
          >
            <td
              v-for="col in columns"
              :key="col.key"
              :class="{ right: col.align === 'right', tabular: col.align === 'right' }"
            >
              <slot :name="`cell-${col.key}`" :row="row" :value="row[col.key]">
                {{ row[col.key] ?? '—' }}
              </slot>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  rowKey: { type: String, default: 'id' },
  clickable: { type: Boolean, default: true },
  selectedKey: { type: [String, Number], default: null }
});

defineEmits(['row-click']);
</script>

<style scoped>
.dt-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r);
  box-shadow: var(--sh-1);
  overflow: hidden;
}
.dt {
  width: 100%;
  border-collapse: collapse;
  min-width: 580px;
}
.dt th {
  padding: 11px 14px;
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--ink-soft);
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
}
.dt td {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
  vertical-align: middle;
}
.dt tbody tr:nth-child(even) {
  background: rgba(246, 248, 251, 0.55);
}
.dt tbody tr:last-child td {
  border-bottom: 0;
}
.dt tbody tr.clickable {
  cursor: pointer;
  transition: background 0.12s;
}
.dt tbody tr.clickable:hover {
  background: var(--accent-soft);
}
.dt tbody tr.selected {
  background: var(--accent-soft);
}
.dt .right {
  text-align: right;
}
</style>
