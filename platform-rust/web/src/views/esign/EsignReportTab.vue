<template>
  <div>
    <div class="rp-tools">
      <label>Từ ngày <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" size="small" @update:formatted-value="load" /></label>
      <label>Đến ngày <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" size="small" @update:formatted-value="load" /></label>
      <span class="rp-spacer" />
      <BaseButton v-if="meta?.perms?.settings" variant="secondary" size="sm" :loading="running" @click="runSla">Kiểm tra thời hạn ngay</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="exportAs('xlsx')">Xuất Excel</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="exportAs('csv')">CSV</BaseButton>
    </div>
    <StateView :state="state" :message="errorMsg" @retry="load">
      <template v-if="r">
        <p class="faint">Thời hạn mỗi lượt ký: {{ r.sla_hours }} giờ làm việc ({{ r.work_hours }})</p>
        <div class="rp-tiles">
          <StatTile label="Hồ sơ trong kỳ" :value="r.docs_total" :hint="`Hoàn thành ${r.docs.completed}, từ chối ${r.docs.rejected}, vô hiệu ${r.docs.voided}`" icon="file" />
          <StatTile label="TB mỗi lượt" :value="fmtHours(r.avg_action_hours)" hint="giờ làm việc" icon="clock" tone="ok" />
          <StatTile label="TB một hồ sơ" :value="fmtHours(r.avg_doc_hours)" icon="check" tone="info" />
          <StatTile label="Lượt chờ quá hạn" :value="r.pending_overdue" :hint="`trên ${r.pending} lượt chờ`" icon="alert" tone="danger" />
        </div>
        <h3>Theo người ký</h3>
        <DataTable v-if="r.people.length" :columns="peopleCols" :rows="r.people" row-key="user_id" :clickable="false" :scroll-x="1100">
          <template #cell-avg_hours="{ value }">{{ fmtHours(value) }}</template>
        </DataTable>
        <p v-else class="faint">Chưa có lượt ký trong kỳ.</p>
        <h3>Lượt ký đang quá hạn</h3>
        <div v-if="r.overdue.length" class="table-wrap">
          <table class="rp-table">
            <thead><tr><th>Hồ sơ</th><th>Người đang chờ</th><th>Vai trò</th><th>Đến lượt lúc</th><th>Hạn lượt</th><th>Quá (giờ)</th></tr></thead>
            <tbody>
              <tr v-for="o in r.overdue" :key="`${o.doc_id}-${o.user_id}`">
                <td><button type="button" class="rp-link" @click="$emit('open', o.doc_id)">{{ o.code }}</button><div class="faint">{{ o.title || '(nội dung hạn chế)' }}</div></td>
                <td>{{ o.name }}</td><td>{{ roleMeta(o.role).label }}</td><td>{{ fmtDateTime(o.activated_at) }}</td><td>{{ fmtDateTime(o.sla_due_at) }}</td><td>{{ fmtHours(o.late_hours) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="faint">Không có lượt ký quá hạn.</p>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NDatePicker } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime, todayIso, yearStartIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtHours, roleMeta } from './constants';

defineProps({ meta: { type: Object, default: null } });
defineEmits(['open']);
const toast = useToastStore();

const from = ref(yearStartIso());
const to = ref(todayIso());
const r = ref(null);
const loading = ref(true);
const errorMsg = ref('');
const errorStatus = ref(0);
const running = ref(false);
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? (errorStatus.value === 403 ? 'forbidden' : 'error') : 'ready'));
const peopleCols = [
  { key: 'name', label: 'Họ và tên', minWidth: 160 },
  { key: 'dept', label: 'Phòng', minWidth: 130 },
  ...[['total', 'Đã xử lý'], ['signed', 'Ký'], ['initial', 'Ký nháy'], ['approved', 'Xác nhận'], ['numbered', 'Cấp số'], ['rejected', 'Từ chối'], ['avg_hours', 'Trung bình'], ['late', 'Xử lý quá hạn'], ['pending', 'Đang chờ'], ['pending_overdue', 'Chờ quá hạn']]
    .map(([key, label]) => ({ key, label, align: 'right', width: 90 }))
];

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    r.value = await esignApi.report({ from: from.value, to: to.value });
  } catch (e) {
    r.value = null;
    errorMsg.value = e.message;
    errorStatus.value = e.status;
  } finally {
    loading.value = false;
  }
}
async function exportAs(format) {
  try { await esignApi.exportReport({ from: from.value, to: to.value }, format); } catch (e) { toast.push(e.message, 'danger'); }
}
async function runSla() {
  running.value = true;
  try {
    const x = await esignApi.runSla();
    toast.push(`Đã nhắc ${x.reminded} lượt sắp hết hạn, báo ${x.overdue} lượt quá hạn`, 'ok');
    load();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    running.value = false;
  }
}
onMounted(load);
</script>

<style scoped>
.rp-tools { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; font-size: 13px; }
.rp-tools label { display: flex; align-items: center; gap: 6px; }
.rp-spacer { flex: 1; }
.rp-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.rp-table { width: 100%; border-collapse: collapse; font-size: 13px; background: var(--surface); }
.rp-table th, .rp-table td { border-bottom: 1px solid var(--border); padding: 8px; text-align: left; vertical-align: top; }
.rp-link { background: none; border: 0; padding: 0; color: var(--accent); font-weight: 700; cursor: pointer; }
@media (max-width: 820px) { .rp-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
