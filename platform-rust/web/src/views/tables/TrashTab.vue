<template>
  <div>
    <div class="info-banner" style="margin-bottom: 10px">
      Bản ghi trong thùng rác sẽ tự động xóa vĩnh viễn sau 90 ngày.
    </div>
    <div class="bar">
      <span class="faint">{{ total }} bản ghi trong thùng rác</span>
      <BaseButton v-if="table.perm.manage && total" variant="danger" size="sm" @click="ask(null)">Dọn thùng rác</BaseButton>
    </div>
    <StateView :state="loading ? 'loading' : error ? 'error' : rows.length ? 'ready' : 'empty'" icon="trash" title="Thùng rác trống" :message="error" @retry="load">
      <DataTable :columns="columns" :rows="rows" :clickable="false" :pagination="false">
        <template #cell-label="{ row }">{{ row.label || `Bản ghi ${row.seq}` }}</template>
        <template #cell-deleted_at="{ row }">{{ fmtDateTime(row.deleted_at) }}</template>
        <template #cell-_actions="{ row }">
          <BaseButton variant="secondary" size="sm" :disabled="acting" @click="restore(row)">Khôi phục</BaseButton>
          <BaseButton v-if="table.perm.manage" variant="ghost" size="sm" :disabled="acting" @click="ask(row)">Xóa vĩnh viễn</BaseButton>
        </template>
      </DataTable>
    </StateView>
    <NPagination v-if="total > SIZE" :page="page" :page-size="SIZE" :item-count="total" class="pager" @update:page="(p) => { page = p; load(); }" />
    <ConfirmModal
      :open="confirmOpen"
      title="Xóa vĩnh viễn"
      :message="target ? `Xóa vĩnh viễn “${target.label || `Bản ghi ${target.seq}`}”? Không khôi phục được.` : `Xóa vĩnh viễn toàn bộ ${total} bản ghi trong thùng rác? Không khôi phục được.`"
      ok-text="Xóa vĩnh viễn"
      danger
      :loading="acting"
      @close="confirmOpen = false"
      @confirm="purge"
    />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { NPagination } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const SIZE = 50;
const props = defineProps({ table: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const toast = useToastStore();

const rows = ref([]);
const total = ref(0);
const page = ref(1);
const loading = ref(true);
const error = ref('');
const acting = ref(false);
const confirmOpen = ref(false);
const target = ref(null);

const columns = [
  { key: 'seq', label: 'STT', width: 80, sortable: false },
  { key: 'label', label: 'Bản ghi', sortable: false },
  { key: 'deleted_at', label: 'Xóa lúc', width: 160, sortable: false },
  { key: '_actions', label: '', width: 260 }
];

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await tablesApi.records(props.table.id, { trash: 1, page: page.value, size: SIZE });
    rows.value = res.records || [];
    total.value = res.total || 0;
    if (!rows.value.length && total.value && page.value > 1) {
      page.value -= 1;
      return load();
    }
  } catch (e) {
    error.value = e.message;
  }
  loading.value = false;
}
async function act(fn, message) {
  acting.value = true;
  try {
    await fn();
    toast.push(message, 'ok');
    confirmOpen.value = false;
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    acting.value = false;
  }
}
const restore = (row) => act(() => tablesApi.restoreRecord(props.table.id, row.id), 'Đã khôi phục bản ghi');
function ask(row) {
  target.value = row;
  confirmOpen.value = true;
}
const purge = () => act(() => (target.value ? tablesApi.purgeRecord(props.table.id, target.value.id) : tablesApi.emptyTrash(props.table.id)), 'Đã xóa vĩnh viễn');

onMounted(load);
</script>

<style scoped>
.bar { display: flex; gap: 12px; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.pager { margin-top: 12px; }
</style>
