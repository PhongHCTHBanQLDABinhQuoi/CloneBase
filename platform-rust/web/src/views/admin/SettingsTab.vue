<template>
  <StateView :state="list.state" :message="list.message" @retry="list.load">
    <p v-if="!canManage" class="faint">Bạn chỉ có quyền xem cấu hình.</p>
    <div class="adm-split">
      <BaseCard v-for="g in groups" :key="g.title">
        <h3 class="adm-h">{{ g.title }}</h3>
        <div v-for="it in g.items" :key="it.key" class="field-group">
          <label>{{ it.label }}</label>
          <NSwitch v-if="it.type === 'bool'" :value="!!f[it.key]" :disabled="!canManage" @update:value="(v) => (f[it.key] = v)" />
          <NInputNumber v-else-if="it.type === 'int'" v-model:value="f[it.key]" :min="it.min" :max="it.max" :precision="0" :disabled="!canManage" clearable style="width: 100%" />
          <UserSelect v-else-if="it.type === 'user'" v-model="f[it.key]" :disabled="!canManage" />
          <NSelect v-else-if="it.type === 'roles'" v-model:value="f[it.key]" multiple :options="roleOptions" :disabled="!canManage" />
          <NInput v-else v-model:value="f[it.key]" :placeholder="it.type === 'time' ? 'HH:MM' : ''" :disabled="!canManage" />
        </div>
      </BaseCard>

      <PasswordPolicyCard :can-manage="canManage" />
      <IpAllowCard v-if="canManage" />

      <BaseCard v-if="canManage">
        <h3 class="adm-h">Biểu trưng đơn vị</h3>
        <img v-if="meta.logoUrl" :src="meta.logoUrl" alt="Biểu trưng hiện tại" style="max-height: 80px; max-width: 100%; margin-bottom: 10px; display: block" />
        <p><span class="adm-tag">{{ meta.logoUrl ? 'Đang dùng biểu trưng riêng' : 'Đang dùng biểu trưng mặc định' }}</span></p>
        <p class="faint">Ảnh vuông JPG, PNG hoặc WebP, tối đa 1 MB, nên dùng cỡ 320×320.</p>
        <div class="adm-row">
          <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Chọn ảnh biểu trưng" :disabled="busy" @change="upload" />
          <BaseButton v-if="meta.logoUrl" size="sm" variant="danger" @click="removeLogo">Dùng mặc định</BaseButton>
        </div>
      </BaseCard>
    </div>
    <div v-if="canManage" class="adm-row" style="justify-content: flex-end; margin-top: 14px">
      <BaseButton variant="ghost" :disabled="!changed" @click="fill">Hoàn tác</BaseButton>
      <BaseButton :loading="busy" :disabled="!changed" @click="save">Lưu cấu hình</BaseButton>
    </div>
  </StateView>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput, NInputNumber, NSelect, NSwitch } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import PasswordPolicyCard from './PasswordPolicyCard.vue';
import IpAllowCard from './IpAllowCard.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { useMetaStore } from '@/stores/meta';
import { listOf, useAction, useConfirm, useLoader } from './shared';

const item = (key, label, type = 'text', min, max) => ({ key, label, type, min, max });
const groups = [
  { title: 'Đơn vị', items: [
    item('org.name', 'Tên đơn vị'), item('org.short_name', 'Tên viết tắt'), item('org.parent', 'Cơ quan chủ quản'), item('org.app_name', 'Tên hệ thống'),
    item('org.address', 'Địa chỉ'), item('org.phone', 'Điện thoại'), item('org.email', 'Email'), item('org.tax_code', 'Mã số thuế'), item('org.director_user_id', 'Người đứng đầu', 'user')
  ] },
  { title: 'Giờ làm việc', items: [
    item('work.morning_start', 'Bắt đầu buổi sáng', 'time'), item('work.morning_end', 'Kết thúc buổi sáng', 'time'),
    item('work.afternoon_start', 'Bắt đầu buổi chiều', 'time'), item('work.afternoon_end', 'Kết thúc buổi chiều', 'time'), item('work.saturday', 'Làm việc thứ Bảy', 'bool')
  ] },
  { title: 'Bảo mật và hồ sơ', items: [
    item('security.require_2fa_roles', 'Vai trò bắt buộc xác thực hai lớp', 'roles'), item('security.login_history_days', 'Số ngày lưu lịch sử đăng nhập', 'int', 30, 3650),
    item('profile.lock_phone', 'Khóa tự sửa số điện thoại', 'bool'), item('profile.lock_birth_date', 'Khóa tự sửa ngày sinh', 'bool')
  ] },
  { title: 'API và sao lưu', items: [
    item('api.rate_per_minute', 'Lượt gọi API tối đa mỗi phút', 'int', 10, 5000), item('api.log_days', 'Số ngày lưu nhật ký API', 'int', 7, 3650),
    item('backup.auto', 'Sao lưu tự động hằng ngày', 'bool'), item('backup.time', 'Giờ sao lưu', 'time'), item('backup.keep', 'Số bản tự động giữ lại', 'int', 1, 365)
  ] }
];
const all = groups.flatMap((g) => g.items);

const auth = useAuthStore();
const canManage = computed(() => auth.hasPerm('admin.settings.manage'));
const roleOptions = ref([]);
const f = reactive({});

function normalize(it, v) {
  if (it.type === 'bool') return !!v && v !== '0' && v !== 'false';
  if (it.type === 'int' || it.type === 'user') return v === null || v === undefined || v === '' ? null : Number(v);
  if (it.type === 'roles') return listOf(v);
  return v === null || v === undefined ? '' : String(v);
}
function fill() {
  for (const it of all) f[it.key] = normalize(it, list.data?.[it.key]);
}
const list = useLoader(() => adminApi.settings());
async function reload() {
  await list.load();
  if (list.data) fill();
}
const changes = computed(() => {
  const out = {};
  for (const it of all) {
    if (JSON.stringify(f[it.key]) !== JSON.stringify(normalize(it, list.data?.[it.key]))) out[it.key] = f[it.key];
  }
  return out;
});
const changed = computed(() => Object.keys(changes.value).length > 0);

const { busy, run, toast } = useAction();
const confirm = useConfirm();
async function save() {
  const body = changes.value;
  const badTime = all.some((it) => it.type === 'time' && it.key in body && body[it.key] && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(body[it.key]));
  if (badTime) return toast.push('Giờ phải theo dạng HH:MM', 'warn');
  const ok = await run(() => adminApi.saveSettings(body), 'Đã lưu cấu hình');
  if (ok) reload();
}

const meta = useMetaStore();
async function upload(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 1024 * 1024) return toast.push('Ảnh vượt quá 1 MB', 'warn');
  // Đọc lại thông tin đơn vị để ảnh ở thanh bên đổi ngay.
  if (await run(() => adminApi.uploadLogo(file), 'Đã thay biểu trưng')) await meta.load(true);
}
function removeLogo() {
  confirm.ask({
    title: 'Dùng lại biểu trưng mặc định',
    message: 'Xóa biểu trưng hiện tại?',
    action: async () => {
      const ok = await run(() => adminApi.deleteLogo(), 'Đã dùng lại mặc định');
      if (ok) await meta.load(true);
      return ok;
    }
  });
}

onMounted(async () => {
  meta.load(true);
  reload();
  try {
    roleOptions.value = listOf(await adminApi.roles()).map((r) => ({ value: r.code, label: r.name }));
  } catch {
    roleOptions.value = [];
  }
});
</script>
