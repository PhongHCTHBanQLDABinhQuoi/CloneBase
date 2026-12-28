<template>
  <BaseModal :open="open" title="Chuyển người trúng tuyển thành nhân sự" width="560px" @close="$emit('close')">
    <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>

    <div v-if="done" class="rc-kv-list">
      <div v-if="done.username" class="rc-kv"><span class="rc-kv-k">Tên đăng nhập</span><span class="rc-kv-v mono">{{ done.username }}</span></div>
      <div v-if="done.password" class="rc-kv">
        <span class="rc-kv-k">Mật khẩu tạm</span>
        <span class="rc-kv-v" style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
          <span class="mono">{{ done.password }}</span>
          <BaseButton size="sm" variant="secondary" @click="copyTempPwd">{{ copied ? 'Đã chép' : 'Sao chép' }}</BaseButton>
        </span>
      </div>
      <div v-if="done.password" class="rc-hint">Mật khẩu chỉ hiện một lần — vui lòng giao trực tiếp cho người mới và yêu cầu đổi khi đăng nhập.</div>
      <div v-if="done.onboarding_note" class="rc-hint">{{ done.onboarding_note }}</div>
      <div v-if="done.user_id" class="rc-kv">
        <span class="rc-kv-k">Hồ sơ nhân sự</span>
        <span class="rc-kv-v">
          <template v-if="done.profile">Đã lập · </template>
          <router-link class="rc-link" :to="`/hrm?uid=${done.user_id}`">Mở hồ sơ nhân sự</router-link>
        </span>
      </div>
      <div v-if="!done.username">Đã liên kết với tài khoản có sẵn.</div>
    </div>

    <StateView v-else :state="info ? 'ready' : error ? 'error' : 'loading'" :message="error" @retry="load">
      <template v-if="info">
        <div class="field-group">
          <label>Tài khoản</label>
          <NSelect v-model:value="form.existing_user_id" :options="accountOptions" />
          <span v-if="!info.can_create_account" class="rc-hint">Bạn không có quyền tạo tài khoản, chỉ liên kết được tài khoản có sẵn.</span>
        </div>
        <div v-if="!form.existing_user_id" class="field-group"><label>Tên đăng nhập *</label><NInput v-model:value="form.username" maxlength="50" /></div>
        <div class="field-group"><label>Phòng</label><DeptSelect v-model="form.department_id" /></div>
        <div class="field-group"><label>Chức vụ, vị trí</label><NInput v-model:value="form.title" maxlength="200" /></div>
        <div class="field-row">
          <div class="field-group"><label>Ngày vào làm *</label><NInput v-model:value="form.joined_at" placeholder="" :input-props="{ type: 'date' }" /></div>
          <div class="field-group"><label>Loại nhân sự</label><NSelect v-model:value="form.staff_type" :options="STAFF" /></div>
        </div>
        <NCheckbox v-if="info.has_hrm" v-model:checked="form.create_profile">Lập hồ sơ nhân sự</NCheckbox>
        <div v-if="info.templates?.length" class="field-group" style="margin-top: 10px">
          <label>Khởi tạo hội nhập theo mẫu</label>
          <NSelect v-model:value="form.onboarding_template_id" :options="info.templates.map((t) => ({ value: t.id, label: t.name }))" clearable placeholder="Không khởi tạo" />
        </div>
      </template>
    </StateView>

    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton v-if="!done" :disabled="!info" :loading="busy" @click="submit">Chuyển thành nhân sự</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import { errText } from './recruitShared';
import { useRecruit } from './useRecruit';

const props = defineProps({ open: { type: Boolean, default: false }, candidateId: { type: Number, default: null } });
const emit = defineEmits(['close', 'done']);
const rc = useRecruit();
const STAFF = [{ value: 'vien_chuc', label: 'Viên chức' }, { value: 'hdld', label: 'Hợp đồng lao động' }, { value: 'hd111', label: 'Hợp đồng 111' }];

const info = ref(null);
const done = ref(null);
const copied = ref(false);
const error = ref('');
const busy = ref(false);

async function copyTempPwd() {
  if (!done.value?.password) return;
  try {
    await navigator.clipboard.writeText(done.value.password);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 2000);
  } catch {
    error.value = 'Không sao chép được, vui lòng bôi đen và chép thủ công.';
  }
}
const form = reactive({ existing_user_id: 0, username: '', department_id: null, title: '', joined_at: '', staff_type: 'vien_chuc', create_profile: true, onboarding_template_id: null });

const accountOptions = computed(() => [
  ...(info.value?.can_create_account ? [{ value: 0, label: 'Tạo tài khoản mới' }] : []),
  ...(info.value?.existing || []).map((u) => ({ value: u.id, label: `Liên kết: ${u.full_name} (${u.username})` }))
]);

async function load() {
  error.value = '';
  info.value = null;
  try {
    const d = await rc.get(`/api/recruit/candidates/${props.candidateId}/transfer`);
    Object.assign(form, {
      existing_user_id: d.can_create_account ? 0 : d.existing?.[0]?.id ?? null, username: d.suggested_username || '', department_id: d.department_id || null,
      title: d.title || '', joined_at: rc.meta?.today || '', staff_type: d.staff_type, create_profile: !!d.has_hrm, onboarding_template_id: d.default_template_id || null
    });
    info.value = d;
  } catch (e) {
    error.value = errText(e, 'Không tải được thông tin chuyển nhân sự');
  }
}
async function submit() {
  error.value = '';
  if (!form.joined_at) { error.value = 'Chọn ngày vào làm.'; return; }
  if (form.existing_user_id === null) { error.value = 'Chọn tài khoản để liên kết.'; return; }
  const body = { ...form, department_id: form.department_id || 0, onboarding_template_id: form.onboarding_template_id || 0 };
  busy.value = true;
  const r = await rc.mutate({ url: `/api/recruit/candidates/${props.candidateId}/transfer`, body, ok: 'Đã chuyển thành nhân sự', fail: 'Chưa chuyển được' });
  busy.value = false;
  if (r.error) { error.value = r.message; return; }
  done.value = r.data;
  emit('done');
  await rc.refresh();
}
watch(() => props.open, (v) => {
  done.value = null;
  info.value = null;
  if (v) load();
});
</script>
