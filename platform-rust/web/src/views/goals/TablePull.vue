<template>
  <div class="tp">
    <button v-if="!open" type="button" class="tp-link" @click="start">Lấy số từ Bảng dữ liệu</button>
    <template v-else>
      <div class="tp-row">
        <NSelect v-model:value="tableId" :options="tableOptions" filterable placeholder="Chọn bảng" aria-label="Bảng dữ liệu" class="tp-sel" />
        <NSelect v-model:value="column" :options="columnOptions" :disabled="!columnOptions.length" placeholder="Chọn cột số" aria-label="Cột số" class="tp-sel" />
        <BaseButton size="sm" variant="secondary" :loading="busy" :disabled="!column" @click="sum">Tính tổng</BaseButton>
      </div>
      <p v-if="error" class="tp-err" role="alert">{{ error }}</p>
      <p v-else-if="result" class="faint" aria-live="polite">
        Tổng {{ result.count }} bản ghi bạn được xem: <b>{{ result.value.toLocaleString('vi-VN') }}</b>
        <button type="button" class="tp-link" @click="use">Dùng số này</button>
      </p>
      <p class="faint">Số được đưa vào ô giá trị; mọi người xem mục tiêu sẽ thấy con số này.</p>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import { tablesApi } from '@/api/tables';

// Quyền xem bảng do máy chủ của phân hệ Bảng dữ liệu kiểm ở từng lời gọi.
const PAGE = 1000;
const MAX_PAGES = 10;

const emit = defineEmits(['use']);
const open = ref(false);
const tables = ref([]);
const tableId = ref(null);
const columns = ref([]);
const column = ref(null);
const result = ref(null);
const error = ref('');
const busy = ref(false);

const tableOptions = computed(() => tables.value.map((t) => ({ value: t.id, label: t.name })));
const columnOptions = computed(() => columns.value.map((c) => ({ value: c.key, label: c.name })));

async function start() {
  open.value = true;
  error.value = '';
  try {
    const r = await tablesApi.list();
    tables.value = Array.isArray(r) ? r : r?.tables || r?.items || [];
    if (!tables.value.length) error.value = 'Bạn chưa được xem bảng nào.';
  } catch (e) {
    error.value = e.message;
  }
}

watch(tableId, async (id) => {
  column.value = null;
  columns.value = [];
  result.value = null;
  error.value = '';
  if (!id) return;
  try {
    const t = await tablesApi.get(id);
    columns.value = (t.columns || []).filter((c) => ['number', 'currency', 'formula'].includes(c.type));
    if (!columns.value.length) error.value = 'Bảng này không có cột số.';
  } catch (e) {
    error.value = e.message;
  }
});
watch(column, () => { result.value = null; });

async function sum() {
  busy.value = true;
  error.value = '';
  result.value = null;
  try {
    let value = 0;
    let count = 0;
    let total = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const r = await tablesApi.records(tableId.value, { page, size: PAGE });
      total = r.total;
      for (const rec of r.records) {
        const n = Number(rec.data?.[column.value]);
        if (Number.isFinite(n)) value += n;
      }
      count += r.records.length;
      if (count >= total || !r.records.length) break;
    }
    // Không đưa tổng của một phần dữ liệu vào chỉ tiêu.
    if (count < total) error.value = `Bảng có ${total.toLocaleString('vi-VN')} bản ghi, quá lớn để cộng ở đây.`;
    else result.value = { value: Math.round(value * 100) / 100, count };
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

function use() {
  emit('use', result.value.value);
  open.value = false;
}
</script>

<style scoped>
.tp { display: flex; flex-direction: column; gap: 6px; }
.tp p { margin: 0; font-size: 12.5px; }
.tp-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.tp-sel { flex: 1 1 160px; min-width: 0; }
.tp-link { background: none; border: none; padding: 0; color: var(--accent); cursor: pointer; font-size: 12.5px; align-self: flex-start; }
.tp-err { color: var(--danger); }
</style>
