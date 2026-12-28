<template>
  <div>
    <div class="bar">
      <span class="faint">{{ table.columns.length }} / {{ meta.limits?.columns ?? '—' }} cột</span>
      <BaseButton v-if="table.perm.manage" size="sm" @click="edit(null)"><AppIcon name="plus" :size="14" /><span>Thêm cột</span></BaseButton>
    </div>
    <div v-for="(c, i) in table.columns" :key="c.id" class="item">
      <div class="info">
        <b>{{ c.name }}</b>
        <span class="faint">{{ c.type_label }}<template v-if="c.is_primary"> · cột chính</template><template v-if="c.required"> · bắt buộc</template><template v-if="c.hidden"> · ẩn mặc định</template><template v-if="c.options?.acl"> · giới hạn quyền cột</template></span>
        <span v-if="detail(c)" class="faint">{{ detail(c) }}</span>
        <span v-if="c.description" class="faint">{{ c.description }}</span>
      </div>
      <div v-if="table.perm.manage" class="acts">
        <BaseButton variant="ghost" size="sm" aria-label="Lên" :disabled="busy || i <= 1 || c.is_primary" @click="move(i, -1)"><AppIcon name="arrowUp" :size="14" /></BaseButton>
        <BaseButton variant="ghost" size="sm" aria-label="Xuống" :disabled="busy || i === table.columns.length - 1 || c.is_primary" @click="move(i, 1)"><AppIcon name="arrowDown" :size="14" /></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="edit(c)">Sửa</BaseButton>
        <BaseButton v-if="!c.is_primary" variant="ghost" size="sm" aria-label="Xóa cột" @click="target = c"><AppIcon name="trash" :size="14" /></BaseButton>
      </div>
    </div>

    <ColumnModal :open="modalOpen" :table="table" :column="editing" :meta="meta" @close="modalOpen = false" @saved="onSaved" />
    <ConfirmModal :open="!!target" title="Xóa cột" :message="`Xóa cột “${target?.name}” cùng dữ liệu của cột ở mọi bản ghi?`" ok-text="Xóa cột" danger :loading="busy" @close="target = null" @confirm="remove" />
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import ColumnModal from './ColumnModal.vue';

const props = defineProps({ table: { type: Object, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const toast = useToastStore();
const modalOpen = ref(false);
const editing = ref(null);
const target = ref(null);
const busy = ref(false);

function detail(c) {
  const o = c.options || {};
  if (c.type === 'formula') return `= ${o.formula}`;
  if (c.type === 'lookup' || c.type === 'rollup') {
    const link = props.table.columns.find((x) => x.id === o.link_col)?.name || '?';
    return c.no_access ? `theo “${link}” (không có quyền xem nguồn)` : `theo “${link}”${o.agg ? ` · ${o.agg}` : ''}`;
  }
  if (c.type === 'link') return `→ ${o.table_name}`;
  if (c.type === 'select' || c.type === 'multiselect') return (o.choices || []).map((x) => x.label).join(', ');
  return '';
}
function edit(c) {
  editing.value = c;
  modalOpen.value = true;
}
function onSaved() {
  modalOpen.value = false;
  emit('changed');
}
async function move(i, step) {
  const ids = props.table.columns.map((c) => c.id);
  [ids[i], ids[i + step]] = [ids[i + step], ids[i]];
  busy.value = true;
  try {
    await tablesApi.reorderColumns(props.table.id, ids);
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
async function remove() {
  busy.value = true;
  try {
    const res = await tablesApi.deleteColumn(props.table.id, target.value.id);
    toast.push(res.forms_updated ? `Đã xóa cột; cập nhật ${res.forms_updated} biểu mẫu` : 'Đã xóa cột', 'ok');
    target.value = null;
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.item { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--border); }
.info { display: flex; flex-direction: column; min-width: 0; font-size: 13.5px; }
.acts { display: flex; gap: 4px; }
</style>
