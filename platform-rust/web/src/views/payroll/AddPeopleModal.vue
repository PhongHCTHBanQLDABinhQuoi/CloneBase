<template>
  <!-- Thêm từng người vào bảng lương: loại người đã có trong bảng và tài khoản quản trị mặc định -->
  <BaseModal :open="true" title="Thêm người vào bảng lương" width="520px" @close="$emit('close')">
    <div class="field-group">
      <label>Chọn người</label>
      <NSelect v-model:value="ids" multiple filterable :options="options" :loading="directory.loading" placeholder="Gõ tên để tìm" />
      <span v-if="directory.loaded && !options.length" class="faint">Mọi nhân sự đang làm việc đã có trong bảng.</span>
    </div>
    <div v-if="error" class="error-banner" role="alert"><span>{{ error }}</span></div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :loading="busy" :disabled="!ids.length" @click="save">Thêm {{ ids.length || '' }} người</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { useDirectoryStore } from '@/stores/directory';
import { usePayroll } from './payrollApi';

const props = defineProps({
  periodId: { type: Number, required: true },
  existing: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'done']);
const pr = usePayroll();
const directory = useDirectoryStore();

const ids = ref([]);
const busy = ref(false);
const error = ref('');
const options = computed(() => {
  const have = new Set(props.existing);
  return directory.activeUsers
    .filter((u) => !have.has(u.id))
    .map((u) => {
      const dep = u.department_name || (u.department_id ? directory.dept(u.department_id)?.name : '');
      return { value: u.id, label: dep ? `${u.full_name} — ${dep}` : u.full_name };
    });
});

async function save() {
  busy.value = true;
  error.value = '';
  try {
    const res = await pr.post(`/periods/${props.periodId}/rows`, { user_ids: ids.value });
    pr.toast.push(Number(res?.added) > 0 ? `Đã thêm ${res.added} người vào bảng lương` : 'Không có người mới được thêm', 'ok');
    emit('done');
  } catch (e) {
    error.value = e?.message || 'Không thêm được';
  } finally {
    busy.value = false;
  }
}

onMounted(() => directory.load());
</script>
