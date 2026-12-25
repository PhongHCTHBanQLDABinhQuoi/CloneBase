<template>
  <BaseModal :open="open" title="Ghi danh học viên" @close="$emit('close')">
    <div v-if="courseStatus && courseStatus !== 'published'" class="info-banner" style="margin-bottom: 10px">
      <span class="faint">Khóa học chưa mở (đang soạn thảo): học viên được ghi danh sẽ chưa nhận thông báo cho tới khi bạn mở khóa học.</span>
    </div>
    <div class="field-group"><label>Cách ghi danh</label><NSelect v-model:value="mode" :options="MODES" @update:value="ids = []" /></div>
    <div v-if="mode === 'users'" class="field-group"><label>Người học</label><UserSelect v-model="ids" multiple /></div>
    <div v-else-if="mode === 'department'" class="field-group"><label>Phòng (gồm cả đơn vị trực thuộc)</label><DeptSelect v-model="ids" multiple /></div>
    <div v-else-if="mode === 'position'" class="field-group">
      <label>Chức danh</label>
      <NSelect v-model:value="ids" multiple filterable :options="dir.positions.map((p) => ({ value: p.id, label: p.name }))" />
    </div>
    <p v-else class="faint">Ghi danh toàn bộ tài khoản đang hoạt động.</p>
    <div class="field-group">
      <label>Hạn hoàn thành (để trống dùng hạn mặc định của khóa)</label>
      <NDatePicker v-model:formatted-value="due" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable :is-date-disabled="past" />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="!!busy" :disabled="mode !== 'all' && !ids.length" @click="save">Ghi danh</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { useDirectoryStore } from '@/stores/directory';
import { trainingApi } from '@/api/training';
import { useAction } from './trainingShared';

const props = defineProps({ open: Boolean, courseId: { type: Number, required: true }, courseStatus: { type: String, default: '' } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const dir = useDirectoryStore();
const MODES = [
  { value: 'users', label: 'Chọn từng người' }, { value: 'department', label: 'Theo phòng' },
  { value: 'position', label: 'Theo chức danh' }, { value: 'all', label: 'Toàn cơ quan' }
];
const mode = ref('users');
const ids = ref([]);
const due = ref(null);
const past = (ts) => ts < new Date().setHours(0, 0, 0, 0);

watch(() => props.open, (open) => {
  if (!open) return;
  dir.load();
  mode.value = 'users';
  ids.value = [];
  due.value = null;
});

async function save() {
  const ok = await run(
    'enroll',
    () => trainingApi.enroll(props.courseId, { mode: mode.value, ids: ids.value, due_date: due.value }),
    (r) => `Thêm ${r.added}, ghi danh lại ${r.reactivated}, đã có ${r.existing}`
  );
  if (ok) emit('saved');
}
</script>
