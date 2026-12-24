<template>
  <BaseModal :open="open" :title="`Nhập từ Excel: ${period?.name || ''}`" width="760px" @close="$emit('close')">
    <p>Mỗi dòng là một mục tiêu hoặc một kết quả then chốt. Hệ thống kiểm tra quyền tạo, người phụ trách và mục tiêu cha trước khi ghi.</p>
    <div class="im-actions">
      <BaseButton variant="secondary" size="sm" @click="template">
        <AppIcon name="download" :size="14" /><span>Tải tệp mẫu</span>
      </BaseButton>
      <input type="file" accept=".xlsx" aria-label="Chọn tệp Excel" :disabled="busy" @change="check" />
    </div>
    <p v-if="busy" class="faint">Đang xử lý…</p>
    <p v-if="error" class="im-err" role="alert">{{ error }}</p>
    <div v-if="result?.errors?.length" class="im-err im-scroll">
      <div v-for="(m, i) in result.errors" :key="i">{{ m }}</div>
    </div>
    <template v-else-if="result">
      <p><b>Hợp lệ:</b> {{ result.goals }} mục tiêu, {{ result.krs }} kết quả then chốt</p>
      <div class="im-scroll">
        <table class="im-table">
          <thead><tr><th>Mã</th><th>Cấp</th><th>Mục tiêu</th><th>Phụ trách</th><th>KR</th></tr></thead>
          <tbody>
            <tr v-for="x in result.items" :key="x.code">
              <td>{{ x.code }}</td><td>{{ LEVEL[x.level]?.label || x.level }}</td><td>{{ x.title }}</td><td>{{ x.owner }}</td><td class="tabular">{{ x.krs }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :disabled="!result || !!result.errors?.length" :loading="busy" @click="commit">Nhập vào kỳ</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { api } from '@/api/client';
import { goalsApi } from '@/api/goals';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { LEVEL } from './goalsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  period: { type: Object, default: null }
});
const emit = defineEmits(['close', 'done']);

const toast = useToastStore();
const fileId = ref(null);
const result = ref(null);
const busy = ref(false);
const error = ref('');

watch(() => props.open, () => {
  fileId.value = null;
  result.value = null;
  error.value = '';
});

async function template() {
  try {
    await goalsApi.importTemplate();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

async function check(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;
  busy.value = true;
  error.value = '';
  result.value = null;
  try {
    const uploaded = await api.upload([file]);
    fileId.value = uploaded?.[0]?.id;
    result.value = await goalsApi.importGoals({ file_id: fileId.value, period_id: props.period.id, dry_run: true });
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function commit() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const res = await goalsApi.importGoals({ file_id: fileId.value, period_id: props.period.id });
    if (res?.errors?.length) {
      result.value = res;
      return;
    }
    toast.push(`Đã nhập ${res.created_goals} mục tiêu, ${res.created_krs} kết quả then chốt`, 'ok');
    emit('done');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.im-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.im-scroll { max-height: 40vh; overflow: auto; }
.im-err { color: var(--danger); font-size: 13px; }
.im-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.im-table th, .im-table td { border-bottom: 1px solid var(--border); padding: 6px 8px; text-align: left; }
</style>
