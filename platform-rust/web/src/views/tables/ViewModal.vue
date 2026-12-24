<template>
  <BaseModal :open="open" :title="view ? 'Sửa chế độ xem' : 'Lưu chế độ xem'" @close="emit('close')">
    <div class="field-group">
      <label>Tên chế độ xem *</label>
      <NInput v-model:value="form.name" :maxlength="100" />
    </div>
    <template v-if="canShare">
      <div class="field-group"><NCheckbox v-model:checked="form.shared">Dùng chung cho người có quyền xem bảng</NCheckbox></div>
      <template v-if="form.shared">
        <div class="field-group">
          <label>Chỉ hiện với người (để trống cả hai = mọi người)</label>
          <UserSelect v-model="form.users" multiple />
        </div>
        <div class="field-group">
          <label>Chỉ hiện với phòng</label>
          <DeptSelect v-model="form.depts" multiple />
        </div>
        <p class="faint">Giới hạn này chỉ ẩn chế độ xem, không thu hẹp quyền xem dữ liệu.</p>
      </template>
    </template>
    <p class="faint">Lưu bộ lọc, sắp xếp, cột ẩn và kiểu hiển thị đang dùng.</p>
    <template #footer>
      <BaseButton variant="ghost" @click="emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="!form.name.trim()" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NInput } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  tableId: { type: Number, required: true },
  view: { type: Object, default: null },
  config: { type: Object, required: true },
  canShare: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const saving = ref(false);
const form = reactive({ name: '', shared: false, users: [], depts: [] });

watch(() => props.open, (open) => {
  if (!open) return;
  const aud = props.view?.config?.audience || [];
  form.name = props.view?.name || '';
  form.shared = !!props.view?.shared;
  form.users = aud.filter((a) => a.kind === 'user').map((a) => a.ref_id);
  form.depts = aud.filter((a) => a.kind === 'dept').map((a) => a.ref_id);
});

async function save() {
  saving.value = true;
  try {
    const audience = form.shared
      ? [...form.users.map((id) => ({ kind: 'user', ref_id: id })), ...form.depts.map((id) => ({ kind: 'dept', ref_id: id }))]
      : [];
    const body = { name: form.name.trim(), config: { ...props.config, audience } };
    if (props.canShare) body.shared = form.shared;
    let id = props.view?.id;
    if (id) await tablesApi.updateView(props.tableId, id, body);
    else id = (await tablesApi.createView(props.tableId, body)).id;
    toast.push('Đã lưu chế độ xem', 'ok');
    emit('saved', id);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>
