<template>
  <BaseModal :open="open" :title="conv ? 'Sửa thông tin nhóm/kênh' : 'Tạo nhóm / kênh'" width="600px" @close="$emit('close')">
    <div class="field-group">
      <label>Tên nhóm/kênh *</label>
      <NInput v-model:value="form.name" maxlength="150" />
    </div>
    <div class="field-group">
      <label>Mô tả</label>
      <NInput v-model:value="form.description" type="textarea" :rows="2" maxlength="1000" placeholder="Mục đích, phạm vi trao đổi của kênh" />
    </div>
    <div class="field-group">
      <label>Màu ảnh đại diện</label>
      <div class="colors">
        <button v-for="c in COLORS" :key="c" type="button" :class="{ on: form.color === c }" :style="{ background: c }" :aria-label="`Màu ${c}`" :aria-pressed="form.color === c" @click="form.color = c" />
      </div>
    </div>
    <div class="field-group">
      <NCheckbox v-model:checked="form.admin_only_post">Chỉ quản trị kênh được đăng (kênh thông báo)</NCheckbox>
    </div>
    <div v-if="!conv" class="field-group">
      <label>Thành viên</label>
      <UserSelect v-model="form.member_ids" multiple :exclude-ids="[meId]" />
    </div>
    <template v-if="scopeOptions.length">
      <div class="field-group">
        <label>Đồng bộ thành viên tự động</label>
        <NSelect v-model:value="form.auto_scope" :options="scopeOptions" clearable placeholder="Không, chọn thành viên thủ công" />
      </div>
      <template v-if="form.auto_scope === 'dept'">
        <div class="field-group">
          <label>Phòng ban *</label>
          <NSelect v-model:value="form.department_id" :options="deptOptions" filterable />
        </div>
        <div class="field-group"><NCheckbox v-model:checked="form.include_subdepts">Gồm cả tổ/phòng trực thuộc</NCheckbox></div>
      </template>
      <div v-if="form.auto_scope === 'roles'" class="field-group">
        <label>Vai trò *</label>
        <NSelect v-model:value="form.auto_roles" :options="ROLE_OPTIONS" multiple />
      </div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">{{ conv ? 'Lưu' : 'Tạo' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { COLORS, ROLE_OPTIONS, SCOPE_LABELS } from './chatUtils';

const props = defineProps({ open: { type: Boolean, default: false }, conv: { type: Object, default: null } });
const emit = defineEmits(['close', 'saved']);

const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const busy = ref(false);
const form = reactive({});
let initialAuto = '';

const meId = computed(() => auth.user?.id || 0);
const manageAll = computed(() => auth.hasPerm('chat.manage_all'));
const deptOptions = computed(() => {
  const managed = dir.managedDeptIds(meId.value);
  const list = dir.depts.filter((d) => manageAll.value || managed.includes(Number(d.id))).map((d) => ({ value: d.id, label: d.name }));
  const c = props.conv;
  if (c?.department_id && !list.some((o) => o.value === c.department_id)) list.push({ value: c.department_id, label: c.department_name || `#${c.department_id}` });
  return list;
});
// Máy chủ quyết định: toàn cơ quan / vai trò cần chat.manage_all; theo phòng cần manage_all hoặc quản lý phòng đó.
const scopeOptions = computed(() => {
  const keys = [];
  if (deptOptions.value.length) keys.push('dept');
  if (manageAll.value) keys.push('org', 'roles');
  if (props.conv?.auto_scope && !keys.includes(props.conv.auto_scope)) keys.push(props.conv.auto_scope);
  return keys.map((value) => ({ value, label: `${SCOPE_LABELS[value]} (tự đồng bộ)` }));
});

const autoBody = () => ({
  auto_scope: form.auto_scope || null,
  department_id: form.auto_scope === 'dept' ? form.department_id : null,
  include_subdepts: form.include_subdepts,
  auto_roles: form.auto_scope === 'roles' ? form.auto_roles : []
});

watch(() => props.open, (v) => {
  if (!v) return;
  dir.load();
  const c = props.conv;
  Object.assign(form, c
    ? {
        name: c.name, description: c.description || '', color: c.color || COLORS[0], admin_only_post: c.admin_only_post, member_ids: [],
        auto_scope: c.auto_scope || null, department_id: c.department_id ?? null, include_subdepts: c.include_subdepts, auto_roles: [...(c.auto_roles || [])]
      }
    : {
        name: '', description: '', color: COLORS[Math.floor(Math.random() * COLORS.length)], admin_only_post: false, member_ids: [],
        auto_scope: null, department_id: null, include_subdepts: true, auto_roles: ['director', 'manager']
      });
  initialAuto = JSON.stringify(autoBody());
});

async function submit() {
  if (!form.name.trim()) return toast.push('Tên nhóm/kênh là bắt buộc', 'warn');
  if (form.auto_scope === 'dept' && !form.department_id) return toast.push('Chọn phòng ban', 'warn');
  if (form.auto_scope === 'roles' && !form.auto_roles.length) return toast.push('Chọn ít nhất một vai trò', 'warn');
  busy.value = true;
  try {
    const body = { name: form.name.trim(), description: form.description, color: form.color, admin_only_post: form.admin_only_post };
    // Khi sửa, chỉ gửi phần thành viên tự động nếu người dùng thực sự đổi (tránh bị từ chối quyền không cần thiết).
    if (!props.conv || JSON.stringify(autoBody()) !== initialAuto) Object.assign(body, autoBody());
    const r = props.conv ? await chatApi.update(props.conv.id, body) : await chatApi.create({ ...body, member_ids: form.member_ids });
    toast.push(props.conv ? 'Đã lưu' : `Đã tạo “${r.name}”`, 'ok');
    emit('saved', r);
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.colors { display: flex; gap: 8px; flex-wrap: wrap; }
.colors button { width: 28px; height: 28px; border-radius: 50%; border: 2px solid var(--surface); }
.colors button.on { box-shadow: 0 0 0 2px var(--ink); }
</style>
