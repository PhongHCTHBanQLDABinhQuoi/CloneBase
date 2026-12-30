<template>
  <BaseModal :open="open" :title="user ? `Sửa tài khoản @${user.username}` : 'Tạo tài khoản'" width="720px" @close="$emit('close')">
    <form autocomplete="off" @submit.prevent="submit">
      <p class="faint" style="margin-top: 0">Mục có dấu * là bắt buộc. Tài khoản mới phải đổi mật khẩu ở lần đăng nhập đầu.</p>
      <div class="adm-grid">
        <div class="field-group"><label>Tên đăng nhập *</label><NInput v-model:value="f.username" :maxlength="50" placeholder="3–50 ký tự: chữ không dấu, số, _ . -" /></div>
        <div class="field-group"><label>Họ và tên *</label><NInput v-model:value="f.full_name" :maxlength="120" /></div>
        <div class="field-group"><label>Loại tài khoản</label><NSelect v-model:value="f.account_type" :options="typeOptions" /></div>
        <div v-if="!user && f.account_type !== 'service'" class="field-group">
          <label>Mật khẩu khởi tạo</label>
          <NInput v-model:value="password" type="password" show-password-on="click" placeholder="Để trống: người dùng tự đặt qua liên kết" :input-props="{ autocomplete: 'new-password' }" />
        </div>
        <template v-if="f.account_type === 'guest' || f.account_type === 'service'">
          <div class="field-group"><label>Ngày hết hạn{{ f.account_type === 'guest' ? ' *' : '' }}</label><NDatePicker v-model:formatted-value="f.expires_at" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
          <div class="field-group"><label>Đơn vị của khách</label><NInput v-model:value="f.guest_org" :maxlength="200" /></div>
          <div class="field-group" style="grid-column: 1 / -1"><label>Chức năng được dùng</label><NSelect v-model:value="f.allowed_modules" multiple filterable :options="moduleOptions" /></div>
        </template>
        <div class="field-group"><label>Email</label><NInput v-model:value="f.email" :maxlength="120" /></div>
        <div class="field-group"><label>Điện thoại</label><NInput v-model:value="f.phone" :maxlength="30" /></div>
        <div class="field-group">
          <label>Mã nhân viên</label>
          <NInput v-model:value="f.employee_code" :maxlength="30" />
          <button v-if="!f.employee_code" type="button" class="uf-suggest" @click="suggestCode">Gợi ý mã tiếp theo</button>
        </div>
        <div class="field-group"><label>Giới tính</label><NSelect v-model:value="f.gender" clearable filterable tag :options="genderOptions" /></div>
        <div class="field-group"><label>Ngày sinh</label><NDatePicker v-model:formatted-value="f.birth_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Ngày vào làm</label><NDatePicker v-model:formatted-value="f.joined_at" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Phòng ban</label><DeptSelect v-model="f.department_id" /></div>
        <div class="field-group"><label>Chức danh</label><NSelect v-model:value="f.position_id" clearable filterable :options="positionOptions" /></div>
        <div class="field-group"><label>Chức vụ / vị trí</label><NInput v-model:value="f.title" :maxlength="200" /></div>
        <div class="field-group"><label>Quản lý trực tiếp</label><UserSelect v-model="f.manager_id" :exclude-ids="user ? [user.id] : []" /></div>
        <div class="field-group">
          <label>Nhóm đánh giá (QĐ 09){{ f.account_type === 'staff' ? ' *' : '' }}</label>
          <NSelect v-model:value="f.job_group" clearable :options="jobOptions" />
          <span class="faint">Quyết định mẫu phiếu đánh giá xếp loại.</span>
        </div>
        <div class="field-group"><label>Vị trí hỗ trợ</label><NSelect v-model:value="f.support_kind" clearable :options="supportOptions" placeholder="Chỉ cho nhóm hỗ trợ, phục vụ" /></div>
        <div class="field-group"><label>Thứ tự sắp xếp</label><NInputNumber v-model:value="f.sort_order" clearable :precision="0" style="width: 100%" /></div>
        <div v-if="canRoles" class="field-group"><label>Vai trò</label><NSelect v-model:value="f.roles" multiple :options="roleOptions" /></div>
      </div>
      <div class="adm-row" style="margin-bottom: 12px">
        <NCheckbox v-model:checked="f.is_manager">Là người quản lý</NCheckbox>
        <NCheckbox v-model:checked="f.hide_birth_date">Ẩn ngày sinh trên danh bạ</NCheckbox>
      </div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú quản trị</label><NInput v-model:value="f.note" type="textarea" :rows="2" :maxlength="1000" /></div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">{{ user ? 'Lưu thay đổi' : 'Tạo tài khoản' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { adminApi } from '@/api/admin';
import { hrmApi } from '@/api/hrm';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { ACCOUNT_TYPES, JOB_GROUPS, SUPPORT_KINDS, toOptions, useAction } from './shared';

const props = defineProps({
  open: { type: Boolean, default: false },
  user: { type: Object, default: null },
  roles: { type: Array, default: () => [] },
  modules: { type: Array, default: () => [] },
  canRoles: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'saved']);

const dir = useDirectoryStore();
const { busy, run, toast } = useAction();
const typeOptions = toOptions(ACCOUNT_TYPES);
const jobOptions = toOptions(JOB_GROUPS);
const supportOptions = toOptions(SUPPORT_KINDS);
const genderOptions = ['Nam', 'Nữ'].map((v) => ({ value: v, label: v }));
const auth = useAuthStore();
// Chỉ quản trị hệ thống được gán/gỡ vai trò `admin`; người khác chỉ thấy (khóa) khi tài khoản đã có sẵn.
const roleOptions = computed(() => props.roles
  .filter((r) => auth.user?.is_admin || r.code !== 'admin' || props.user?.roles?.includes('admin'))
  .map((r) => ({ value: r.code, label: r.name, disabled: r.code === 'admin' && !auth.user?.is_admin })));
const moduleOptions = computed(() => props.modules.filter((m) => m.guest_allowed).map((m) => ({ value: m.id, label: m.name })));
const positionOptions = computed(() => dir.positions.map((p) => ({ value: p.id, label: p.name })));

async function suggestCode() {
  // Cần quyền quản lý hồ sơ nhân sự; không có thì máy chủ từ chối.
  try { f.employee_code = (await hrmApi.nextEmployeeCode()).code; } catch (e) { toast.push(e.message, 'danger'); }
}
const TEXT = ['username', 'full_name', 'email', 'phone', 'employee_code', 'title', 'support_kind', 'guest_org', 'note'];
const PICK = ['gender', 'birth_date', 'joined_at', 'expires_at', 'department_id', 'position_id', 'manager_id', 'job_group', 'sort_order'];
const f = reactive({});
const password = ref('');
let initial = {};

function snapshot() {
  const out = {};
  for (const k of TEXT) out[k] = (f[k] || '').trim();
  for (const k of PICK) out[k] = f[k] === '' || f[k] === undefined ? null : f[k];
  out.account_type = f.account_type;
  out.is_manager = !!f.is_manager;
  out.hide_birth_date = !!f.hide_birth_date;
  out.allowed_modules = [...(f.allowed_modules || [])];
  out.roles = [...(f.roles || [])].sort();
  return out;
}

watch(() => props.open, (open) => {
  password.value = '';
  if (!open) return;
  dir.load();
  const u = props.user || {};
  for (const k of TEXT) f[k] = u[k] ?? '';
  for (const k of PICK) f[k] = u[k] || (u[k] === 0 ? 0 : null);
  f.account_type = u.account_type || 'staff';
  f.is_manager = !!u.is_manager;
  f.hide_birth_date = props.user ? !!u.hide_birth_date : true;
  f.allowed_modules = [...(u.allowed_modules || [])];
  f.roles = [...(u.roles || (props.user ? [] : ['staff']))];
  initial = snapshot();
}, { immediate: true });

async function submit() {
  if (busy.value) return;
  const now = snapshot();
  if (!now.username || !now.full_name) return toast.push('Nhập tên đăng nhập và họ tên', 'warn');
  if (!props.user && now.account_type === 'guest' && !now.expires_at) return toast.push('Tài khoản khách phải có ngày hết hạn', 'warn');

  // Bắt buộc khi tạo mới; khi sửa thì không được bỏ trống giá trị đã khai.
  if (now.account_type === 'staff' && !now.job_group && (!props.user || initial.job_group)) return toast.push('Chọn nhóm đánh giá (QĐ 09)', 'warn');

  // Chỉ gửi trường đã đổi: máy chủ giới hạn một số trường của tài khoản quản trị.
  const body = {};
  for (const [k, v] of Object.entries(now)) {
    const changed = JSON.stringify(v) !== JSON.stringify(initial[k]);
    if (props.user ? changed : v !== '' && v !== null) body[k] = v;
  }
  if (!props.canRoles) delete body.roles;
  if (now.account_type === 'staff') {
    delete body.allowed_modules;
    if (!props.user) delete body.guest_org;
  }
  if (!props.user && password.value) body.password = password.value;
  if (!Object.keys(body).length) return emit('close');

  let out = null;
  const ok = await run(
    async () => { out = await (props.user ? adminApi.updateUser(props.user.id, body) : adminApi.createUser(body)); },
    props.user ? 'Đã lưu tài khoản' : 'Đã tạo tài khoản'
  );
  if (ok) {
    password.value = '';
    dir.load(true);
    emit('saved', out);
  }
}
</script>

<style scoped>
.uf-suggest { background: none; border: 0; padding: 4px 0; color: var(--accent); cursor: pointer; font-size: 12.5px; }
</style>
