<template>
  <div>
    <PageHeader :title="table?.name || 'Bảng dữ liệu'" :subtitle="subtitle" badge="tables">
      <template #actions>
        <BaseButton variant="secondary" size="sm" @click="emit('back')"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách bảng</span></BaseButton>
        <template v-if="table?.perm.manage">
          <BaseButton variant="secondary" size="sm" @click="formOpen = true">Sửa thông tin</BaseButton>
          <BaseButton variant="danger" size="sm" @click="askDelete">Xóa bảng</BaseButton>
        </template>
      </template>
    </PageHeader>

    <StateView :state="state" :message="error" @retry="load">
      <template v-if="table">
        <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục của bảng" @update:model-value="(t) => setQuery({ tab: t === 'records' ? '' : t, record: '' })" />
        <RecordsTab v-if="tab === 'records'" :key="table.id" :table="table" @changed="refresh" />
        <TrashTab v-else-if="tab === 'trash'" :table="table" @changed="refresh" />
        <ColumnsTab v-else-if="tab === 'columns'" :table="table" :meta="meta" @changed="refresh" />
        <MembersTab v-else-if="tab === 'members'" :table="table" :meta="meta" @changed="refresh" @lost-access="emit('back')" />
        <FormsTab v-else-if="tab === 'forms'" :table="table" :meta="meta" @changed="refresh" />
      </template>
    </StateView>

    <TableFormModal :open="formOpen" :table="table" @close="formOpen = false" @saved="onSaved" />
    <ConfirmModal :open="deleteOpen" title="Xóa bảng dữ liệu" :message="deleteMessage" :ok-text="force ? 'Xóa bắt buộc' : 'Xóa bảng'" danger :loading="deleting" @close="deleteOpen = false" @confirm="remove" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import RecordsTab from './RecordsTab.vue';
import TrashTab from './TrashTab.vue';
import ColumnsTab from './ColumnsTab.vue';
import MembersTab from './MembersTab.vue';
import FormsTab from './FormsTab.vue';
import TableFormModal from './TableFormModal.vue';
import { ROLE_LABELS } from './helpers';

const props = defineProps({ tableId: { type: Number, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['back']);
const toast = useToastStore();
const { setQuery, getParam } = useUrlQuery();

const table = ref(null);
const state = ref('loading');
const error = ref('');
const formOpen = ref(false);
const deleteOpen = ref(false);
const deleteMessage = ref('');
const force = ref(false);
const deleting = ref(false);

const subtitle = computed(() => {
  const t = table.value;
  if (!t) return '';
  return [t.description, `Quản lý: ${t.owner_name || '—'}`, `${t.record_count} bản ghi`, `Quyền của bạn: ${ROLE_LABELS[t.my_role] || t.my_role}`].filter(Boolean).join(' · ');
});
const tabs = computed(() => {
  const p = table.value?.perm || {};
  const list = [{ key: 'records', label: 'Dữ liệu' }];
  if (p.edit) list.push({ key: 'trash', label: 'Thùng rác', count: table.value.trash_count });
  list.push({ key: 'columns', label: 'Cột' }, { key: 'members', label: 'Phân quyền' });
  if (p.manage) list.push({ key: 'forms', label: 'Biểu mẫu công khai' });
  return list;
});
const tab = computed(() => {
  const t = getParam('tab', 'records');
  return tabs.value.some((x) => x.key === t) ? t : 'records';
});

async function load() {
  const id = props.tableId;
  table.value = null;
  state.value = 'loading';
  error.value = '';
  try {
    const res = await tablesApi.get(id);
    if (id !== props.tableId) return;
    table.value = res;
    state.value = 'ready';
  } catch (e) {
    if (id !== props.tableId) return;
    error.value = e.message;
    state.value = e.status === 404 ? 'not-found' : e.status === 403 ? 'forbidden' : 'error';
  }
}
// Làm mới tại chỗ để không mất bộ lọc đang dùng ở tab hiện tại.
async function refresh() {
  try {
    table.value = await tablesApi.get(props.tableId);
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
function onSaved() {
  formOpen.value = false;
  refresh();
}
function askDelete() {
  force.value = false;
  deleteMessage.value = `Xóa bảng “${table.value.name}”? Các biểu mẫu công khai của bảng sẽ bị đóng.`;
  deleteOpen.value = true;
}
async function remove() {
  deleting.value = true;
  try {
    await tablesApi.remove(props.tableId, force.value);
    toast.push('Đã xóa bảng', 'ok');
    deleteOpen.value = false;
    emit('back');
  } catch (e) {
    if (e.status === 400 && !force.value) {
      force.value = true;
      deleteMessage.value = e.message;
    } else {
      toast.push(e.message, 'danger');
    }
  } finally {
    deleting.value = false;
  }
}

watch(() => props.tableId, load, { immediate: true });
</script>
