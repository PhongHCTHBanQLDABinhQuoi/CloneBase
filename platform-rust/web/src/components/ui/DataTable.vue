<template>
  <div class="dt-shell">
    <DataTable
      :value="rows"
      :data-key="rowKey"
      :row-hover="clickable"
      :row-class="rowClass"
      :paginator="rows.length > 10"
      :rows="10"
      :rows-per-page-options="[10, 20, 50]"
      scrollable
      responsive-layout="scroll"
      @row-click="onRowClick"
    >
      <Column
        v-for="col in columns"
        :key="col.key"
        :field="col.key"
        :header="col.label"
        :sortable="col.sortable !== false"
        :style="col.width ? { width: col.width, minWidth: col.width } : undefined"
        :header-class="col.align === 'right' ? 'dt-right' : undefined"
        :body-class="col.align === 'right' ? 'dt-right tabular' : undefined"
      >
        <template #body="{ data }">
          <slot :name="`cell-${col.key}`" :row="data" :value="data[col.key]">
            {{ data[col.key] ?? '—' }}
          </slot>
        </template>
      </Column>
    </DataTable>
  </div>
</template>

<script setup>
import DataTable from 'primevue/datatable';
import Column from 'primevue/column';

const props = defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  rowKey: { type: String, default: 'id' },
  clickable: { type: Boolean, default: true },
  selectedKey: { type: [String, Number], default: null }
});

const emit = defineEmits(['row-click']);

function rowClass(data) {
  const classes = [];
  if (props.clickable) classes.push('dt-clickable');
  if (props.selectedKey !== null && data?.[props.rowKey] === props.selectedKey) {
    classes.push('dt-selected');
  }
  return classes.join(' ');
}

function onRowClick(event) {
  if (props.clickable && event?.data) {
    emit('row-click', event.data);
  }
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
.dt-shell :deep(.p-datatable-table) {
  min-width: 600px;
}
.dt-shell :deep(tr.dt-clickable) {
  cursor: pointer;
}
.dt-shell :deep(tr.dt-selected > td) {
  background: var(--row-selected) !important;
}
.dt-shell :deep(.dt-right) {
  text-align: right;
  justify-content: flex-end;
}
.dt-shell :deep(.dt-right .p-datatable-column-header-content) {
  justify-content: flex-end;
}
.dt-shell :deep(.p-paginator) {
  background: var(--surface-2);
  border-top: 1px solid var(--border);
  padding: 8px 14px;
}
</style>
