<template>
  <div class="tt-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px">
      <h3 style="margin: 0; font-size: 15px">Danh mục loại nghỉ / công tác</h3>
      <BaseButton v-if="isManage" variant="primary" size="sm" @click="openNew"><AppIcon name="plus" :size="14" /><span>Thêm loại</span></BaseButton>
    </div>
    <DataTable :columns="cols" :rows="types" :clickable="false">
      <template #cell-kind="{ row }">{{ row.kind === 'business' ? 'Công tác' : 'Nghỉ' }}</template>
      <template #cell-paid="{ row }"><StatusChip :tone="row.paid ? 'done' : 'todo'">{{ row.paid ? 'Có' : 'Không' }}</StatusChip></template>
      <template #cell-_actions="{ row }">
        <div v-if="isManage" style="display: flex; gap: 4px">
          <BaseButton variant="ghost" size="sm" @click="openEdit(row)">Sửa</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="del(row.id)">Xóa</BaseButton>
        </div>
      </template>
    </DataTable>

    <BaseModal :open="modalOpen" :title="editId ? 'Sửa loại nghỉ' : 'Thêm loại nghỉ'" width="540px" @close="modalOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Mã *</label><NInput v-model:value="form.code" /></div>
        <div class="field-group"><label>Tên loại *</label><NInput v-model:value="form.name" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Nhóm</label><NSelect v-model:value="form.kind" :options="[{ value: 'leave', label: 'Nghỉ' }, { value: 'business', label: 'Công tác' }]" /></div>
        <div class="field-group"><label>Trừ quỹ</label><NSelect v-model:value="form.fund_mode" :options="[{ value: 'none', label: 'Không trừ' }, { value: 'pool', label: 'Phép năm' }, { value: 'comp', label: 'Nghỉ bù' }]" /></div>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 12px 18px; margin-bottom: 10px">
        <NCheckbox v-model:checked="form.paid">Hưởng lương</NCheckbox>
        <NCheckbox v-model:checked="form.require_attachment">Cần giấy tờ</NCheckbox>
        <NCheckbox v-model:checked="form.allow_hourly">Cho nghỉ theo giờ</NCheckbox>
      </div>
      <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="modalOpen = false">Hủy</BaseButton><BaseButton variant="primary" @click="save">Lưu</BaseButton></template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

defineProps({ types: { type: Array, default: () => [] } });
const emit = defineEmits(['changed']);
const auth = useAuthStore();
const toast = useToastStore();
const isManage = computed(() => auth.hasPerm('timeoff.manage') || auth.user?.is_admin);

const modalOpen = ref(false);
const editId = ref(null);
const form = reactive({ code: '', name: '', kind: 'leave', fund_mode: 'none', paid: true, require_attachment: false, allow_hourly: false, description: '' });
const cols = [
  { key: 'code', label: 'Mã', width: 90 },
  { key: 'name', label: 'Tên loại', minWidth: 200 },
  { key: 'kind', label: 'Nhóm', width: 100 },
  { key: 'paid', label: 'Hưởng lương', width: 110 },
  { key: 'advance_days', label: 'Nộp trước', width: 95, align: 'right' },
  { key: '_actions', label: '', width: 120, sortable: false }
];

function openNew() { editId.value = null; Object.assign(form, { code: '', name: '', kind: 'leave', fund_mode: 'none', paid: true, require_attachment: false, allow_hourly: false, description: '' }); modalOpen.value = true; }
function openEdit(r) { editId.value = r.id; Object.assign(form, { code: r.code, name: r.name, kind: r.kind || 'leave', fund_mode: r.fund_mode || 'none', paid: Boolean(r.paid), require_attachment: Boolean(r.require_attachment), allow_hourly: Boolean(r.allow_hourly), description: r.description || '' }); modalOpen.value = true; }
async function save() {
  try {
    if (editId.value) await timeoffApi.updateType(editId.value, { ...form });
    else await timeoffApi.createType({ ...form });
    modalOpen.value = false; emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
}
async function del(id) { try { await timeoffApi.deleteType(id); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
</script>

<style scoped>
.tt-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
</style>
