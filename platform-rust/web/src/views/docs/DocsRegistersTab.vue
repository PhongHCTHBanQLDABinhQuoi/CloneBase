<template>
  <div>
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <NSelect v-model:value="book" :options="bookOpts" style="width: 220px" @update:value="rows = []; load()" />
      <NSelect v-if="book === 'internal'" v-model:value="bookId" :options="intBooks" clearable placeholder="Mọi sổ nội bộ" style="width: 200px" @update:value="load" />
      <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <BaseButton variant="primary" size="sm" @click="load">Xem sổ</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="exportCsv">Xuất Excel</BaseButton>
      <BaseButton v-if="book !== 'tracking'" variant="secondary" size="sm" @click="exportDocx">Tải Word</BaseButton>
      <BaseButton variant="secondary" size="sm" :disabled="!rows.length" @click="printBook">In sổ</BaseButton>
    </div>
    <StateView :state="viewState" icon="scroll" title="Không có bản ghi trong khoảng ngày" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" :scroll-x="scrollX" @row-click="openRow">
        <template v-for="c in cols.filter((x) => x.date)" :key="c.key" #[`cell-${c.key}`]="{ value }">{{ fmtDate(value) }}</template>
      </DataTable>
    </StateView>
    <Teleport to="body">
      <div v-if="printing" class="drg-print">
        <h2>{{ bookOpts.find((b) => b.value === book)?.label }}</h2>
        <p>{{ org.orgName }} — Từ ngày {{ fmtDate(from) }} đến ngày {{ fmtDate(to) }}</p>
        <table>
          <thead><tr><th v-for="c in cols" :key="c.key">{{ c.label }}</th></tr></thead>
          <tbody><tr v-for="(r, i) in rows" :key="i"><td v-for="c in cols" :key="c.key">{{ c.date ? (r[c.key] ? fmtDate(r[c.key]) : '') : r[c.key] }}</td></tr></tbody>
        </table>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useOrgInfo } from '@/components/print/orgInfo';
import { NDatePicker, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso, yearStartIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';

const toast = useToastStore();
const router = useRouter();
const org = useOrgInfo();
const bookId = ref(null);
const intBooks = ref([]);
const printing = ref(false);
const query = () => ({ from: from.value, to: to.value, ...(book.value === 'internal' && bookId.value ? { book_id: bookId.value } : {}) });
const ROUTE_OF = { incoming: 'incoming', tracking: 'incoming', outgoing: 'outgoing', internal: 'internal' };
const openRow = (r) => { if (r?.id) router.push(`/docs/${ROUTE_OF[book.value]}/${r.id}`); };
function endPrint() { printing.value = false; document.body.classList.remove('drg-printing'); }
async function printBook() {
  printing.value = true;
  document.body.classList.add('drg-printing');
  await nextTick();
  window.addEventListener('afterprint', endPrint, { once: true });
  window.print();
}
onBeforeUnmount(endPrint);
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
  try { const r = await docsApi.register(book.value, query()); rows.value = r?.rows || (Array.isArray(r) ? r : []); }
  catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function exportCsv() { try { await docsApi.registerExport(book.value, query()); } catch (e) { toast.push(e.message, 'error'); } }
async function exportDocx() { try { await docsApi.registerDocx(book.value, query()); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(async () => {
  load();
  intBooks.value = (await docsApi.intBooks().catch(() => [])).map((b) => ({ value: b.id, label: b.name }));
});
</script>

<style>
.drg-print { display: none; }
@media print {
  body.drg-printing > *:not(.drg-print) { display: none !important; }
  body.drg-printing .drg-print { display: block; color: #000; font-size: 11px; }
  body.drg-printing .drg-print table { width: 100%; border-collapse: collapse; }
  body.drg-printing .drg-print th, body.drg-printing .drg-print td { border: 1px solid #000; padding: 3px 5px; text-align: left; vertical-align: top; }
}
</style>
