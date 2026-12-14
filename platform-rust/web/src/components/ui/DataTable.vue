<template>
  <div class="dt-shell">
    <NDataTable
      :columns="naiveColumns"
      :data="rows"
      :row-key="(row) => row[rowKey] ?? JSON.stringify(row)"
      :row-props="rowProps"
      :pagination="rows.length > 10 ? { pageSize: 10 } : false"
      :bordered="false"
      :single-line="false"
      :scroll-x="620"
    />
  </div>
</template>

<script setup>
import { computed, useSlots } from 'vue';
import { NDataTable } from 'naive-ui';

const props = defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  rowKey: { type: String, default: 'id' },
  clickable: { type: Boolean, default: true },
  selectedKey: { type: [String, Number], default: null }
});

const emit = defineEmits(['row-click']);
const slots = useSlots();

const naiveColumns = computed(() =>
  props.columns.map((col) => {
    const slotFn = slots[`cell-${col.key}`];
    const colDef = {
      key: col.key,
      title: col.label,
      align: col.align === 'right' ? 'right' : 'left',
      width: col.width ? parseInt(String(col.width), 10) || undefined : undefined,
      render: (row) => (slotFn ? slotFn({ row, value: row[col.key] }) : row[col.key] ?? '—')
    };
    if (col.sortable !== false) {
      colDef.sorter = (a, b) => {
        const va = a?.[col.key];
        const vb = b?.[col.key];
        if (typeof va === 'number' && typeof vb === 'number') return va - vb;
        return String(va ?? '').localeCompare(String(vb ?? ''), 'vi');
      };
    }
    return colDef;
  })
);

function rowProps(row) {
  const classes = [];
  if (props.clickable) classes.push('dt-clickable');
  if (props.selectedKey !== null && row?.[props.rowKey] === props.selectedKey) {
    classes.push('dt-selected');
  }
  return {
    class: classes.join(' '),
    tabindex: props.clickable ? 0 : undefined,
    style: props.clickable ? 'cursor: pointer' : undefined,
    onClick: () => {
      if (props.clickable) emit('row-click', row);
    },
    onKeydown: (e) => {
      if (!props.clickable) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        emit('row-click', row);
      }
    }
  };
}
</script>

<style scoped>
.dt-shell {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  box-shadow: var(--sh-1);
  overflow: hidden;
}
.dt-shell :deep(.n-data-table-wrapper) {
  border-radius: var(--r-lg);
}
</style>
