<template>
  <div>
    <div class="kpi-bar">
      <select v-model.number="year" aria-label="Năm" @change="apply"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select>
      <select v-model.number="quarter" aria-label="Quý" @change="apply"><option v-for="q in 4" :key="q" :value="q">Quý {{ q }}</option></select>
      <span class="kpi-spacer" />
      <template v-if="data">
        <BaseButton variant="secondary" size="sm" @click="printOpen = true">In Phụ lục I</BaseButton>
        <BaseButton v-if="data.can.export" variant="secondary" size="sm" :loading="busy" @click="run(() => kpiApi.exportQuarter({ year, quarter }))">Xuất Phụ lục I</BaseButton>
        <BaseButton v-if="data.can.close" size="sm" @click="close">Chốt tổng hợp</BaseButton>
        <BaseButton v-if="data.can.approve" variant="ok" size="sm" @click="approve">Phê duyệt quý</BaseButton>
        <BaseButton v-if="data.can.reopen" variant="warn" size="sm" @click="reopen('Mở lại tổng hợp quý')">Mở lại</BaseButton>
        <BaseButton v-if="data.can.revoke" variant="danger" size="sm" @click="reopen('Thu hồi phê duyệt kết quả quý')">Thu hồi phê duyệt</BaseButton>
      </template>
    </div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="data">
        <div class="kpi-bar">
          <h3>{{ data.name }}</h3>
          <StatusChip :tone="data.quarterPeriod?.approved_at ? 'done' : data.quarterPeriod?.closed_at ? 'review' : 'doing'">
            {{ data.quarterPeriod?.approved_at ? 'Đã phê duyệt' : data.quarterPeriod?.closed_at ? 'Đã chốt, chờ phê duyệt' : 'Đang tổng hợp' }}
          </StatusChip>
          <BaseButton v-for="p in data.monthPeriods" :key="p.id" variant="ghost" size="sm" @click="go({ tab: 'periods', id: p.id })">{{ p.name }}</BaseButton>
          <span v-if="data.appealDeadline" class="faint">Hạn kiến nghị {{ fmtDate(data.appealDeadline) }}</span>
        </div>
        <div v-if="data.rows.length" class="kpi-tiles">
          <StatTile v-for="o in rankOptions" :key="o.value" :label="o.label" :value="data.rows.filter((r) => r.rank === o.value).length" />
        </div>
        <p v-if="!data.rows.length" class="faint">Chưa có kết quả trong phạm vi bạn được xem.</p>
        <div v-else class="table-wrap">
          <table class="kpi-table">
            <thead><tr><th>STT</th><th>Họ và tên</th><th v-for="m in data.months" :key="m" class="r">T{{ m }}</th><th class="r">Bình quân</th><th>Theo điểm</th><th>Xếp loại</th><th class="r">TNTT</th><th>Căn cứ / ghi chú</th><th v-if="data.can.approve">Quyết định khác</th></tr></thead>
            <tbody>
              <template v-for="g in byDept" :key="g.name">
              <tr class="kpi-group"><td :colspan="data.months.length + (data.can.approve ? 8 : 7)">{{ g.name }} ({{ g.rows.length }})</td></tr>
              <tr v-for="r in g.rows" :key="r.user_id">
                <td>{{ r.stt }}</td>
                <td><b>{{ r.full_name }}</b></td>
                <td v-for="m in r.months" :key="m.month" class="r">
                  <button v-if="m.evaluation_id" type="button" class="kpi-link" @click="go({ tab: 'eval', id: m.evaluation_id })">{{ m.score == null ? 'Xem' : num(m.score) }}</button>
                  <span v-else>—</span>
                </td>
                <td class="r">{{ num(r.average) }}</td>
                <td>{{ rankLabel(r.baseRank) }}</td>
                <td><StatusChip :tone="rankTone(r.rank)">{{ rankLabel(r.rank) }}</StatusChip></td>
                <td class="r">{{ r.rank ? `${num(r.tntt)}%` : '—' }}</td>
                <td class="faint kpi-crit">
                  <div v-for="(t, i) in [...(r.reasons || []), ...(r.notes || [])]" :key="i">{{ t }}</div>
                  <BaseButton v-if="data.can.appeal && r.id && r.user_id === auth.user?.id" variant="warn" size="sm" @click="appeal(r)">Kiến nghị</BaseButton>
                </td>
                <td v-if="data.can.approve">
                  <template v-if="r.user_id !== data.directorId && overrides[r.user_id]">
                    <select v-model="overrides[r.user_id].rank" :aria-label="`Quyết định xếp loại ${r.full_name}`"><option value="">Theo kết quả tính</option><option v-for="o in rankOptions" :key="o.value" :value="o.value">{{ o.label }}</option></select>
                    <input v-if="overrides[r.user_id].rank" v-model="overrides[r.user_id].reason" type="text" placeholder="Căn cứ" aria-label="Căn cứ" />
                  </template>
                </td>
              </tr>
              </template>
            </tbody>
          </table>
        </div>

        <BaseCard v-if="data.appeals.length" class="kpi-block">
          <h3>Kiến nghị</h3>
          <div v-for="ap in data.appeals" :key="ap.id" class="kpi-item">
            <p><b>{{ ap.user_name }}</b> · {{ fmtDateTime(ap.created_at) }}<br /><span class="kpi-pre">{{ ap.content }}</span></p>
            <p v-if="ap.status === 'answered'" class="faint">{{ RESULTS[ap.result] }} — {{ ap.responder_name }}: {{ ap.response }}</p>
            <template v-else-if="data.can.respond && ap.user_id !== auth.user?.id">
              <BaseButton v-if="replyTo !== ap.id" variant="secondary" size="sm" @click="replyTo = ap.id">Trả lời</BaseButton>
              <div v-else class="kpi-form">
                <label>Kết quả<select v-model="reply.result"><option v-for="(l, k) in RESULTS" :key="k" :value="k">{{ l }}</option></select></label>
                <label class="kpi-wide">Nội dung trả lời<textarea v-model="reply.response" rows="3" maxlength="5000" /></label>
                <BaseButton size="sm" :loading="busy" :disabled="!reply.response.trim()" @click="sendReply">Gửi trả lời</BaseButton>
              </div>
            </template>
            <StatusChip v-else tone="review">Chờ trả lời</StatusChip>
          </div>
        </BaseCard>
      </template>
    </StateView>
    <KpiConfirm ref="confirm" />
    <KpiQuarterPrint :open="printOpen" :data="data" @close="printOpen = false" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import StatTile from '@/components/ui/StatTile.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import KpiConfirm from './KpiConfirm.vue';
import KpiQuarterPrint from './KpiQuarterPrint.vue';
import { kpiApi } from '@/api/kpi';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { num, rankLabel, rankOptions, rankTone, thisQuarter, thisYear, useKpiNav, useLoad, useRun } from './kpiShared';

const RESULTS = { accepted: 'Chấp nhận kiến nghị', partial: 'Chấp nhận một phần', rejected: 'Không chấp nhận' };
const auth = useAuthStore();
const go = useKpiNav();
const { busy, run } = useRun();
const { getParam, setQuery } = useUrlQuery();
const year = ref(Number(getParam('year')) || thisYear());
const quarter = ref(Number(getParam('quarter')) || thisQuarter());
const years = Array.from({ length: thisYear() - 2025 + 2 }, (_, i) => 2025 + i);
const overrides = reactive({});
const { data, view, load } = useLoad(async () => {
  const r = await kpiApi.quarter({ year: year.value, quarter: quarter.value });
  for (const k of Object.keys(overrides)) delete overrides[k];
  for (const row of r.rows) overrides[row.user_id] = { rank: '', reason: '' };
  return r;
});
const byDept = computed(() => {
  const groups = [];
  let stt = 0;
  for (const r of data.value?.rows || []) {
    const name = r.department_name || 'Chưa xếp phòng';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, rows: [] }));
    g.rows.push(r);
  }
  for (const g of groups) g.rows = g.rows.map((r) => ({ ...r, stt: ++stt }));
  return groups;
});
const confirm = ref(null);
const printOpen = ref(false);
const reload = () => load({ silent: true });
function apply() { setQuery({ year: year.value, quarter: quarter.value }); load(); }
function close() {
  confirm.value.ask({ title: 'Chốt tổng hợp quý và trình phê duyệt?', done: 'Đã chốt tổng hợp.', run: async () => { await kpiApi.quarterAction('close', { year: year.value, quarter: quarter.value }); await reload(); } });
}
function approve() {
  const list = Object.entries(overrides).filter(([, o]) => o.rank).map(([user_id, o]) => ({ user_id: Number(user_id), rank: o.rank, reason: o.reason }));
  confirm.value.ask({
    title: 'Phê duyệt và công bố kết quả quý?',
    message: list.length ? `Có ${list.length} quyết định điều chỉnh xếp loại (chỉ áp dụng mức thấp hơn kết quả tính).` : '',
    done: 'Đã phê duyệt kết quả quý.',
    run: async () => { await kpiApi.quarterAction('approve', { year: year.value, quarter: quarter.value, overrides: list }); await reload(); }
  });
}
function reopen(title) {
  confirm.value.ask({ title, reasonMode: 'required', danger: true, done: 'Đã thực hiện.', run: async (reason) => { await kpiApi.quarterAction('reopen', { year: year.value, quarter: quarter.value, reason }); await reload(); } });
}
function appeal(r) {
  confirm.value.ask({ title: 'Kiến nghị kết quả quý', reasonMode: 'required', reasonLabel: 'Nội dung kiến nghị', done: 'Đã gửi kiến nghị.', run: async (content) => { await kpiApi.appealQuarter(r.id, content); await reload(); } });
}
const replyTo = ref(null);
const reply = reactive({ result: 'accepted', response: '' });
async function sendReply() {
  if (await run(() => kpiApi.respondAppeal(replyTo.value, { ...reply }), 'Đã trả lời kiến nghị.')) { replyTo.value = null; reply.response = ''; reload(); }
}
onMounted(load);
</script>
