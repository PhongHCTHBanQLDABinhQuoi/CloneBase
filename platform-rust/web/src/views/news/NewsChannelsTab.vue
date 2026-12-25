<template>
  <div>
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 10px; flex-wrap: wrap">
      <h3 style="margin: 0; font-size: 15px">Kênh nội bộ ({{ channels.length }})</h3>
      <BaseButton v-if="canCreate" variant="primary" size="sm" @click="openNew"><AppIcon name="plus" :size="14" /><span>Tạo kênh</span></BaseButton>
    </div>
    <DataTable :columns="cols" :rows="channels" @row-click="(c) => $emit('select', c.id)">
      <template #cell-name="{ row }">
        <b>{{ row.name }}</b>
        <div class="faint">{{ row.description || '—' }}</div>
      </template>
      <template #cell-my_role="{ row }">
        <StatusChip :tone="row.my_role === 'owner' ? 'accent' : row.is_member ? 'done' : 'todo'">
          {{ row.my_role === 'owner' ? 'Quản lý kênh' : row.is_member ? 'Thành viên' : 'Không là thành viên' }}
        </StatusChip>
      </template>
      <template #cell-_actions="{ row }">
        <div style="display: flex; gap: 4px" @click.stop>
          <BaseButton v-if="row.can_manage" variant="ghost" size="sm" @click="openEdit(row)">Sửa</BaseButton>
          <BaseButton v-if="row.is_member && row.my_role !== 'owner'" variant="ghost" size="sm" @click="leaveCh(row.id)">Rời</BaseButton>
          <BaseButton v-if="row.can_manage" variant="ghost" size="sm" @click="delTarget = row">Xóa</BaseButton>
        </div>
      </template>
    </DataTable>

    <BaseModal :open="modalOpen" :title="editId ? 'Sửa kênh nội bộ' : 'Tạo kênh mới'" width="540px" @close="modalOpen = false">
      <div class="field-group"><label>Tên kênh *</label><NInput v-model:value="form.name" /></div>
      <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Thành viên</label><UserSelect v-model="form.member_ids" multiple /></div>
      <div class="field-group"><label>Người quản lý kênh</label><UserSelect v-model="form.owner_ids" multiple /></div>
      <NCheckbox v-model:checked="form.review_required">Bật duyệt bài trước khi đăng trong kênh</NCheckbox>
      <div v-if="form.review_required" class="field-group" style="margin-top: 8px"><label>Người duyệt</label><UserSelect v-model="form.reviewer_ids" multiple /></div>
      <template #footer><BaseButton variant="ghost" @click="modalOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!form.name.trim()" @click="save">Lưu kênh</BaseButton></template>
    </BaseModal>

    <ConfirmModal :open="!!delTarget" title="Xóa kênh nội bộ" :message="delTarget ? `Xóa kênh “${delTarget.name}”?` : ''" ok-text="Xóa" danger @close="delTarget = null" @confirm="doDelete" />
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue';
import { NCheckbox, NInput } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

defineProps({
  channels: { type: Array, default: () => [] },
  canCreate: { type: Boolean, default: false }
});
const emit = defineEmits(['changed', 'select']);
const toast = useToastStore();

const modalOpen = ref(false);
const editId = ref(null);
const delTarget = ref(null);
const form = reactive({ name: '', description: '', member_ids: [], owner_ids: [], review_required: false, reviewer_ids: [] });
const cols = [
  { key: 'name', label: 'Tên kênh', minWidth: 220 },
  { key: 'member_count', label: 'Thành viên', width: 100, align: 'right' },
  { key: 'my_role', label: 'Vai trò của tôi', width: 155 },
  { key: '_actions', label: '', width: 165, sortable: false }
];

function openNew() { editId.value = null; Object.assign(form, { name: '', description: '', member_ids: [], owner_ids: [], review_required: false, reviewer_ids: [] }); modalOpen.value = true; }
async function openEdit(c) {
  editId.value = c.id;
  try {
    const d = await newsApi.channelDetail(c.id);
    Object.assign(form, {
      name: d.name || '', description: d.description || '',
      member_ids: d.member_ids || [], owner_ids: d.owner_ids || [],
      review_required: Boolean(d.review_required), reviewer_ids: d.reviewer_ids || []
    });
  } catch { Object.assign(form, { name: c.name || '', description: c.description || '' }); }
  modalOpen.value = true;
}
async function save() {
  try {
    if (editId.value) await newsApi.updateChannel(editId.value, { ...form });
    else await newsApi.createChannel({ ...form });
    modalOpen.value = false; toast.push('Đã lưu kênh.', 'success'); emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
}
async function leaveCh(id) { try { await newsApi.leaveChannel(id); toast.push('Đã rời kênh.', 'success'); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function doDelete() { try { await newsApi.deleteChannel(delTarget.value.id); delTarget.value = null; toast.push('Đã xóa kênh.', 'success'); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
</script>
