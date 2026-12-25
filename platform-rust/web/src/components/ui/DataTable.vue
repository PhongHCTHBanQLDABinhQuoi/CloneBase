<template>
  <div class="dt-shell">
    <div v-if="$slots.toolbar" class="dt-toolbar">
      <slot name="toolbar" />
    </div>
    <NDataTable
      :columns="naiveColumns"
      :data="rows"
      :loading="loading"
      :row-key="(row) => row[rowKey] ?? JSON.stringify(row)"
      :row-props="rowProps"
      :checked-row-keys="checkedKeys"
      :pagination="effectivePagination"
      :bordered="false"
      :single-line="false"
      :scroll-x="scrollX"
      @update:checked-row-keys="onCheckedChange"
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
  selectedKey: { type: [String, Number], default: null },
  checkable: { type: Boolean, default: false },
  checkedKeys: { type: Array, default: () => [] },
  rowSelectable: { type: Function, default: null },
  loading: { type: Boolean, default: false },
  pageSize: { type: Number, default: 20 },
  pagination: { type: [Boolean, Object], default: null },
  scrollX: { type: Number, default: 760 }
});

const emit = defineEmits(['row-click', 'update:checkedKeys']);
const slots = useSlots();

const effectivePagination = computed(() => {
  if (props.pagination !== null) return props.pagination;
  return props.rows.length > props.pageSize ? { pageSize: props.pageSize, showSizePicker: true, pageSizes: [10, 20, 50, 100] } : false;
});

const naiveColumns = computed(() => {
  const cols = [];
  if (props.checkable) {
    cols.push({
      type: 'selection',
      width: 40,
      disabled: props.rowSelectable ? (row) => !props.rowSelectable(row) : undefined
    });
  }
  for (const col of props.columns) {
    const slotFn = slots[`cell-${col.key}`];
    const colDef = {
      key: col.key,
      title: col.label,
      align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left',
      width: col.width ? parseInt(String(col.width), 10) || undefined : undefined,
      minWidth: col.minWidth ? parseInt(String(col.minWidth), 10) || undefined : undefined,
      ellipsis: col.ellipsis ? { tooltip: true } : undefined,
      render: (row) => (slotFn ? slotFn({ row, value: row[col.key] }) : row[col.key] ?? '—')
    };
    if (col.sortable !== false && col.key !== '_actions') {
      colDef.sorter = (a, b) => {
        const va = a?.[col.key];
        const vb = b?.[col.key];
        if (typeof va === 'number' && typeof vb === 'number') return va - vb;
        return String(va ?? '').localeCompare(String(vb ?? ''), 'vi');
      };
    }
    cols.push(colDef);
  }
  return cols;
});

function onCheckedChange(keys) {
  emit('update:checkedKeys', keys);
}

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
    onClick: (e) => {
      if (!props.clickable) return;
      if (e.target.closest('button, a, input, label, .n-checkbox, [data-stop-row]')) return;
      emit('row-click', row);
    },
    onKeydown: (e) => {
      if (!props.clickable) return;
      if (e.target.closest('button, a, input, label')) return;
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
.dt-toolbar {
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-2);
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.dt-shell :deep(.n-data-table-wrapper) {
  border-radius: var(--r-lg);
}
</style>
