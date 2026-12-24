<template>
  <div>
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <NSelect v-model:value="book" :options="bookOpts" style="width: 220px" @update:value="load" />
      <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <BaseButton variant="primary" size="sm" @click="load">Xem sổ</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="exportCsv">Xuất CSV</BaseButton>
      <BaseButton v-if="book !== 'tracking'" variant="secondary" size="sm" @click="exportDocx">Tải Word</BaseButton>
    </div>
    <StateView :state="viewState" icon="scroll" title="Không có bản ghi trong khoảng ngày" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" :clickable="false" />
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { todayIso, yearStartIso } from '@/utils/format';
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
const cols = [
  { key: 'number', label: 'Số', width: 80 },
  { key: 'symbol', label: 'Số ký hiệu', width: 140 },
  { key: 'date', label: 'Ngày', width: 110 },
  { key: 'summary', label: 'Trích yếu', minWidth: 260 },
  { key: 'issuer', label: 'Nơi gửi / soạn', width: 180 }
];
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
