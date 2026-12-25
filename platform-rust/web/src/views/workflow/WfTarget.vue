<template>
  <div v-if="target.assignee_type === 'user'" class="field-group"><label>Người cụ thể *</label><UserSelect v-model="target.assignee_user_id" /></div>
  <div v-else-if="target.assignee_type === 'role'" class="field-group"><label>Vai trò *</label><NSelect v-model:value="target.assignee_role" :options="roles.map((r) => ({ value: r.code, label: r.name }))" /></div>
  <div v-else-if="target.assignee_type === 'department'" class="field-group"><label>Phòng *</label><DeptSelect v-model="target.assignee_dept_id" /></div>
  <div v-else />
</template>

<script setup>
import { NSelect } from 'naive-ui';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

defineProps({
  /** Đối tượng có assignee_type — sửa tại chỗ. */
  target: { type: Object, required: true },
  roles: { type: Array, default: () => [] }
});
</script>
