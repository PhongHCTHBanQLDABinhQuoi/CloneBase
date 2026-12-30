<template>
  <BaseModal :open="open" title="Nhập tài khoản từ tệp CSV" width="680px" @close="$emit('close')">
    <p class="faint" style="margin-top: 0">
      Dòng đầu là tên cột: <code>{{ COLUMNS.join(', ') }}</code>. Bắt buộc <code>username</code>, <code>full_name</code>.
      <code>department</code>, <code>position</code> ghi mã hoặc tên; <code>manager</code> ghi tên đăng nhập. Phân cách bằng dấu phẩy, chấm phẩy hoặc tab.
    </p>
    <input type="file" accept=".csv,.txt,.tsv" aria-label="Chọn tệp CSV" style="margin-bottom: 8px" @change="pick" />
    <NInput v-model:value="text" type="textarea" :rows="7" placeholder="Hoặc dán nội dung tại đây" />
    <div class="adm-row" style="margin: 10px 0">
      <NCheckbox v-model:checked="updateExisting">Cập nhật tài khoản đã tồn tại</NCheckbox>
      <span class="faint">{{ rows.length }} dòng dữ liệu</span>
    </div>
    <div v-if="result">
      <div class="adm-note">Đã tạo {{ result.created }}, cập nhật {{ result.updated }}, gán quản lý {{ result.managers }}.</div>
      <div v-if="result.errors?.length || result.skipped?.length" class="adm-list" style="max-height: 180px">
        <div v-for="(e, i) in result.errors" :key="`e${i}`" class="adm-item">Lỗi — {{ e }}</div>
        <div v-for="(s, i) in result.skipped" :key="`s${i}`" class="adm-item">Bỏ qua — {{ s }}</div>
      </div>
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :loading="busy" :disabled="!rows.length" @click="submit">Nhập {{ rows.length || '' }} dòng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NInput } from 'naive-ui';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { adminApi } from '@/api/admin';
import { useAction } from './shared';

const COLUMNS = ['username', 'full_name', 'department', 'position', 'manager', 'title', 'email', 'phone', 'employee_code', 'job_group', 'support_kind'];

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const text = ref('');
const updateExisting = ref(false);
const result = ref(null);

watch(() => props.open, () => {
  text.value = '';
  result.value = null;
  updateExisting.value = false;
});

function parseCsv(src) {
  const s = src.replace(/^\uFEFF/, '');
  const head = s.split('\n')[0] || '';
  const sep = head.includes('\t') ? '\t' : head.includes(';') ? ';' : ',';
  const out = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}

const rows = computed(() => {
  const [head, ...body] = parseCsv(text.value);
  if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase());
  if (!keys.includes('username')) return [];
  return body
    .filter((r) => r.some((c) => c.trim()))
    .map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] || '').trim()]).filter(([k, v]) => COLUMNS.includes(k) && v)));
});

async function pick(e) {
  const file = e.target.files?.[0];
  if (file) text.value = await file.text();
  e.target.value = '';
}

async function submit() {
  await run(async () => {
    result.value = await adminApi.importUsers({ rows: rows.value, update_existing: updateExisting.value });
    emit('saved', result.value);
  });
}
</script>
