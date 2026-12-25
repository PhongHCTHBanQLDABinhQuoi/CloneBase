<template>
  <div>
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <NSelect v-model:value="book" :options="bookOpts" style="width: 220px" @update:value="rows = []; load()" />
      <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <BaseButton variant="primary" size="sm" @click="load">Xem sổ</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="exportCsv">Xuất CSV</BaseButton>
      <BaseButton v-if="book !== 'tracking'" variant="secondary" size="sm" @click="exportDocx">Tải Word</BaseButton>
    </div>
    <StateView :state="viewState" icon="scroll" title="Không có bản ghi trong khoảng ngày" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" :clickable="false" :scroll-x="scrollX">
        <template v-for="c in cols.filter((x) => x.date)" :key="c.key" #[`cell-${c.key}`]="{ value }">{{ fmtDate(value) }}</template>
      </DataTable>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso, yearStartIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';

const toast = useToastStore();
const book = ref('incoming');
const from = ref(yearStartIso());
const to = ref(todayIso());
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const bookOpts = [
  { value: 'incoming', label: 'Sổ đăng ký văn bản đến' },
  { value: 'outgoing', label: 'Sổ đăng ký văn bản đi' },
  { value: 'internal', label: 'Sổ văn bản nội bộ' },
  { value: 'tracking', label: 'Sổ theo dõi giải quyết' }
];
const col = (key, label, width, extra) => ({ key, label, width, ...extra });
const dateCol = (key, label) => col(key, label, 110, { date: true });
const summaryCol = col('type_summary', 'Tên loại và trích yếu', undefined, { minWidth: 260 });
const outCols = [
  col('symbol', 'Số, ký hiệu', 140), dateCol('issued_date', 'Ngày tháng'), summaryCol, col('signer', 'Người ký', 160),
  col('recipients', 'Nơi nhận', 180), col('archive', 'Đơn vị nhận bản lưu', 140), col('note', 'Ghi chú', 150)
];
const BOOK_COLS = {
  incoming: [
    dateCol('received_date', 'Ngày đến'), col('number', 'Số đến', 80), col('issuer', 'Tác giả', 170), col('symbol', 'Số, ký hiệu', 130),
    dateCol('doc_date', 'Ngày văn bản'), summaryCol, col('recipients', 'Đơn vị hoặc người nhận', 200), dateCol('transfer_date', 'Ngày chuyển'), col('note', 'Ghi chú', 120)
  ],
  outgoing: outCols,
  internal: [col('book_name', 'Sổ', 140), ...outCols],
  tracking: [
    col('number', 'Số đến', 80), col('doc_info', 'Văn bản', undefined, { minWidth: 260 }), col('recipients', 'Đơn vị hoặc người nhận', 200),
    dateCol('due_date', 'Thời hạn'), col('progress', 'Tiến độ', 180), col('reply_symbol', 'Văn bản trả lời', 140), col('note', 'Ghi chú', 100)
  ]
};
const cols = computed(() => BOOK_COLS[book.value]);
const scrollX = computed(() => cols.value.reduce((s, c) => s + (c.width || c.minWidth), 0));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { const r = await docsApi.register(book.value, { from: from.value, to: to.value }); rows.value = r?.rows || (Array.isArray(r) ? r : []); }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function exportCsv() { try { await docsApi.registerExport(book.value, { from: from.value, to: to.value }); } catch (e) { toast.push(e.message, 'error'); } }
async function exportDocx() { try { await docsApi.registerDocx(book.value, { from: from.value, to: to.value }); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>
