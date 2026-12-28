<template>
  <BaseModal :open="!!itemId" :title="data?.item?.title || 'Thông tin cá nhân'" width="680px" @close="close">
    <StateView :state="loading ? 'loading' : error ? 'error' : 'ready'" title="Chưa mở được biểu mẫu" :message="error" @retry="load">
      <template v-if="data">
        <p class="faint">Thông tin được gửi Phòng HCTH duyệt trước khi cập nhật vào Hồ sơ nhân sự.</p>
        <div class="info-banner" style="margin-bottom: 10px; font-size: 12.5px">
          Dữ liệu nhạy cảm (số CCCD, BHXH, mã số thuế, tài khoản ngân hàng) chỉ bạn và Phòng HCTH xem được.
        </div>
        <div v-if="data.item?.note" class="info-banner">{{ data.item.note }}</div>
        <div v-if="pendingReview" class="info-banner">Thông tin đã gửi đang chờ Phòng HCTH duyệt.</div>
        <section v-for="g in groupedFields" :key="g.name" class="ob-fg">
          <h4 class="ob-fg-title">{{ g.name }}</h4>
          <div class="ob-form">
            <div v-for="f in g.fields" :key="f.key" class="field-group">
              <label>{{ f.label }}<span v-if="f.sensitive" class="faint" style="font-size: 11px"> (bảo mật)</span></label>
              <NDatePicker v-if="f.type === 'date'" v-model:formatted-value="values[f.key]" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
              <NSelect v-else-if="f.type === 'enum' && f.values" v-model:value="values[f.key]" clearable :options="f.values.map((v) => ({ value: v, label: v }))" />
              <NInput v-else v-model:value="values[f.key]" :input-props="{ autocomplete: 'off' }" />
            </div>
          </div>
        </section>
      </template>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Đóng</BaseButton>
      <BaseButton v-if="data && !error && !pendingReview" :loading="saving" @click="submit">Gửi Phòng HCTH</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';

// Máy chủ trả mã nhóm; nhãn theo cùng cách gọi ở Hồ sơ nhân sự.
const FIELD_GROUPS = {
  personal: 'Cá nhân, liên hệ',
  sensitive: 'Giấy tờ tùy thân, BHXH, thuế, ngân hàng',
  qualification: 'Trình độ',
  employment: 'Công việc, tiền lương'
};
const props = defineProps({ itemId: { type: Number, default: null } });
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const data = ref(null);
const values = ref({});
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const pendingReview = computed(() => data.value?.change_request?.status === 'pending');
const groupedFields = computed(() => {
  const map = new Map();
  for (const f of data.value?.fields || []) {
    const name = FIELD_GROUPS[f.group] || 'Thông tin chung';
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(f);
  }
  return Array.from(map.entries()).map(([name, fields]) => ({ name, fields }));
});

async function load() {
  const id = props.itemId;
  data.value = null;
  values.value = {};
  error.value = '';
  if (!id) return;
  loading.value = true;
  try {
    const r = await onboardingApi.form(id);
    if (id !== props.itemId) return;
    data.value = r;
    values.value = Object.fromEntries((r.fields || []).map((f) => [f.key, f.value === null || f.value === undefined || f.value === '' ? null : String(f.value)]));
  } catch (e) {
    if (id === props.itemId) error.value = e.message;
  } finally {
    if (id === props.itemId) loading.value = false;
  }
}
function close() { if (!saving.value) emit('close'); }
async function submit() {
  saving.value = true;
  try {
    const body = Object.fromEntries(Object.entries(values.value).map(([k, v]) => [k, v ?? '']));
    const r = await onboardingApi.submitForm(props.itemId, body);
    toast.push(r?.done ? 'Đã xác nhận thông tin, đầu mục hoàn thành' : 'Đã gửi, chờ Phòng HCTH duyệt', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
// Xóa dữ liệu cá nhân khỏi bộ nhớ khi đóng (load() reset data/values).
watch(() => props.itemId, load, { immediate: true });
</script>

<style scoped>
.ob-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
.ob-fg + .ob-fg { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
.ob-fg-title { font-size: 13px; font-weight: 700; margin: 0 0 8px; color: var(--ink-soft); }
@media (max-width: 640px) { .ob-form { grid-template-columns: 1fr; } }
</style>
