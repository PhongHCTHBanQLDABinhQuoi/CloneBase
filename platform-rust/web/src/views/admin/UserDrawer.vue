<template>
  <DetailDrawer :open="open" :title="user?.full_name || 'Chi tiết tài khoản'" width="560" @close="$emit('close')">
    <StateView v-if="!user" state="not-found" />
    <template v-else>
      <div v-for="[k, v] in fields" :key="k" class="adm-kv"><span>{{ k }}</span><span>{{ v }}</span></div>
      <p v-if="!canManage" class="faint">Trạng thái bảo mật và ghi chú quản trị chỉ hiển thị cho người quản lý tài khoản.</p>
      <p v-else-if="protectedAccount" class="faint">Tài khoản quản trị: một số thao tác chỉ quản trị hệ thống thực hiện được.</p>
    </template>
    <template v-if="user && canManage" #footer>
      <BaseButton size="sm" @click="$emit('edit', user)">Sửa</BaseButton>
      <BaseButton v-if="!protectedAccount" size="sm" variant="secondary" @click="resetOpen = true">Đặt lại mật khẩu</BaseButton>
      <BaseButton v-if="user.status !== 'active'" size="sm" variant="ok" @click="enable">Mở khóa</BaseButton>
      <BaseButton v-if="user.status === 'active' && isLocked(user)" size="sm" variant="ok" @click="enable">Mở khóa đăng nhập</BaseButton>
      <BaseButton v-if="user.status === 'active' && !self && !protectedAccount" size="sm" variant="warn" @click="disable">Khóa</BaseButton>
      <BaseButton v-if="user.twofa && !protectedAccount" size="sm" variant="secondary" @click="reset2fa">Đặt lại 2 lớp</BaseButton>
      <BaseButton v-if="isSysadmin && !self" size="sm" variant="danger" @click="remove">Xóa</BaseButton>
    </template>
  </DetailDrawer>

  <BaseModal :open="resetOpen" title="Đặt lại mật khẩu" width="440px" @close="closeReset">
    <p style="margin-top: 0">Mọi phiên đăng nhập của <b>{{ user?.full_name }}</b> sẽ bị đăng xuất và người này phải đổi mật khẩu khi đăng nhập lại.</p>
    <div class="field-group" style="margin-bottom: 0">
      <label>Mật khẩu tạm (để trống để máy chủ tự sinh)</label>
      <NInput v-model:value="newPassword" type="password" show-password-on="click" :input-props="{ autocomplete: 'new-password' }" :placeholder="passwordHint" />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="closeReset">Hủy</BaseButton>
      <BaseButton variant="danger" :loading="busy" @click="reset">Đặt lại</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
  <SecretModal :items="secrets" title="Mật khẩu tạm" @close="secrets = []" />
</template>

<script setup>
import { usePasswordHint } from '@/composables/usePasswordHint';
import { computed, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import SecretModal from './SecretModal.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { ACCOUNT_TYPES, JOB_GROUPS, isLocked, lockAccount, useAction, useConfirm } from './shared';

const props = defineProps({
  open: { type: Boolean, default: false },
  user: { type: Object, default: null },
  roles: { type: Array, default: () => [] },
  canManage: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'edit', 'changed']);

const auth = useAuthStore();
const { busy, run, toast } = useAction();
const confirm = useConfirm();
const resetOpen = ref(false);
const newPassword = ref('');
const secrets = ref([]);

// Cờ is_admin do máy chủ trả; máy chủ vẫn là nơi chặn.
const isSysadmin = computed(() => !!auth.user?.is_admin);
const self = computed(() => props.user?.id === auth.user?.id);
const protectedAccount = computed(() => !self.value && !isSysadmin.value && !!props.user?.roles?.includes('admin'));

watch(() => props.user?.id, closeReset);

const fields = computed(() => {
  const u = props.user;
  if (!u) return [];
  const roleName = (c) => props.roles.find((r) => r.code === c)?.name || c;
  const list = [
    ['Tên đăng nhập', `@${u.username}`],
    ['Loại tài khoản', ACCOUNT_TYPES[u.account_type] || u.account_type],
    ['Trạng thái', u.status === 'active' ? 'Đang hoạt động' : 'Đã khóa'],
    ['Vai trò', (u.roles || []).map(roleName).join(', ') || '—'],
    ['Phòng ban', u.department_name || '—'],
    ['Chức danh', u.position_name || '—'],
    ['Chức vụ / vị trí', u.title || '—'],
    ['Nhóm công việc', JOB_GROUPS[u.job_group] || '—'],
    ['Quản lý trực tiếp', u.manager_name || '—'],
    ['Mã nhân viên', u.employee_code || '—'],
    ['Email', u.email || '—'],
    ['Điện thoại', u.phone || '—'],
    ['Ngày sinh', fmtDate(u.birth_date)],
    ['Ngày vào làm', fmtDate(u.joined_at)]
  ];
  if (u.account_type !== 'staff') list.push(['Hết hạn', fmtDate(u.expires_at)], ['Đơn vị khách', u.guest_org || '—'], ['Chức năng được dùng', (u.allowed_modules || []).join(', ') || '—']);
  if (props.canManage) {
    list.push(
      ['Xác thực hai lớp', u.twofa ? 'Đã bật' : 'Chưa bật'],
      ['Phải đổi mật khẩu', u.must_change_password ? 'Có' : 'Không'],
      ['Tạm khóa đăng nhập đến', fmtDateTime(u.locked_until)],
      ['Đăng nhập gần nhất', fmtDateTime(u.last_login_at)],
      ['Ghi chú', u.note || '—']
    );
  }
  return list;
});

async function act(fn, msg) {
  const ok = await run(fn, msg);
  if (ok) emit('changed');
  return ok;
}
function closeReset() {
  resetOpen.value = false;
  newPassword.value = '';
}
async function reset() {
  const u = props.user;
  await act(async () => {
    const out = await adminApi.resetPassword(u.id, newPassword.value);
    closeReset();
    if (out?.password) secrets.value = [{ label: `${u.full_name} (@${u.username})`, value: out.password }];
  }, 'Đã đặt lại mật khẩu');
}
function enable() {
  const u = props.user;
  confirm.ask({ title: 'Mở khóa tài khoản', message: `Cho phép @${u.username} đăng nhập lại?`, danger: false, action: () => act(() => adminApi.setStatus(u.id, 'active'), 'Đã mở khóa') });
}
function disable() {
  const u = props.user;
  confirm.ask({ title: 'Khóa tài khoản', message: `Khóa @${u.username} (${u.full_name}) và đăng xuất mọi phiên?`, okText: 'Khóa', action: () => lockAccount(confirm, (force) => adminApi.setStatus(u.id, 'disabled', force), () => { toast.push('Đã khóa tài khoản', 'ok'); emit('changed'); }, toast) });
}
function reset2fa() {
  const u = props.user;
  confirm.ask({ title: 'Đặt lại xác thực hai lớp', message: `Gỡ xác thực hai lớp và mã dự phòng của @${u.username}? Hãy chắc chắn đã xác minh đúng người yêu cầu.`, okText: 'Đặt lại', action: () => act(() => adminApi.reset2fa(u.id), 'Đã đặt lại xác thực hai lớp') });
}
function remove() {
  const u = props.user;
  confirm.ask({
    title: 'Xóa tài khoản',
    message: `Xóa @${u.username} (${u.full_name})? Tài khoản bị vô hiệu và không khôi phục được từ giao diện.`,
    okText: 'Xóa tài khoản',
    action: async () => {
      const ok = await act(() => adminApi.deleteUser(u.id), 'Đã xóa tài khoản');
      if (ok) emit('close');
      return ok;
    }
  });
}
const passwordHint = usePasswordHint();
</script>
