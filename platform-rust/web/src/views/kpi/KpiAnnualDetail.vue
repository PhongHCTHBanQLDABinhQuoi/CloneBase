<template>
  <div>
    <div class="kpi-bar"><BaseButton variant="ghost" size="sm" @click="go({ tab: 'annual', year: d?.annual.year })">← Đánh giá năm</BaseButton></div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="d">
        <div class="kpi-bar">
          <h3>{{ x.full_name }} — Năm {{ x.year }}</h3>
          <StatusChip :tone="ANNUAL_TONES[x.status]">{{ d.statuses[x.status] }}</StatusChip>
        </div>
        <p class="faint">{{ x.department_name }} · {{ x.title || x.position_name }}</p>
        <StepBar :steps="steps" />
        <div v-if="d.authorityNote" class="info-banner">{{ d.authorityNote }}</div>
        <div v-if="x.return_note" class="error-banner kpi-block">Bị trả lại{{ d.people.returned_by ? ` bởi ${d.people.returned_by}` : '' }}: {{ x.return_note }}</div>
        <div class="kpi-tiles">
          <StatTile label="Điểm năm" :value="num(x.score)" />
          <StatTile label="Theo tính toán" :value="rankLabel(x.computed_rank)" tone="info" />
          <StatTile label="Xếp loại năm" :value="rankLabel(x.final_rank)" tone="ok" />
        </div>
        <BaseCard class="kpi-block">
          <div class="table-wrap">
            <table class="kpi-table">
              <thead><tr><th>Kỳ</th><th class="r">Điểm</th><th>Xếp loại</th></tr></thead>
              <tbody>
                <tr v-for="q in x.quarters" :key="`q${q.quarter}`" class="kpi-group"><td>Quý {{ q.quarter }}</td><td class="r">{{ num(q.score) }}</td><td>{{ rankLabel(q.rank) }}</td></tr>
                <tr v-for="m in x.months" :key="`m${m.month}`"><td>Tháng {{ m.month }}</td><td class="r">{{ num(m.score) }}</td><td>{{ rankLabel(m.rank) }}</td></tr>
              </tbody>
            </table>
          </div>
          <p v-for="(t, i) in [...(x.reasons || []), ...(x.notes || [])]" :key="i" class="kpi-warn">{{ t }}</p>
        </BaseCard>
        <BaseCard class="kpi-block">
          <div class="kpi-form">
            <label class="kpi-wide">Báo cáo tự đánh giá<textarea v-if="a.self" v-model="f.self_report" rows="7" maxlength="20000" /><span v-else class="kpi-pre">{{ x.self_report || '—' }}</span></label>
            <label>Tự xếp loại<select v-if="a.self" v-model="f.self_rank"><option value="">Chọn</option><option v-for="o in rankOptions" :key="o.value" :value="o.value">{{ o.label }}</option></select><span v-else>{{ rankLabel(x.self_rank) }}</span></label>
            <label class="kpi-wide">Nhận xét của lãnh đạo trực tiếp<textarea v-if="a.review" v-model="f.leader_comment" rows="4" maxlength="10000" /><span v-else class="kpi-pre">{{ x.leader_comment || '—' }}</span></label>
            <label>Lãnh đạo đề xuất<select v-if="a.review" v-model="f.leader_rank"><option value="">Chọn</option><option v-for="o in rankOptions" :key="o.value" :value="o.value">{{ o.label }}</option></select><span v-else>{{ rankLabel(x.leader_rank) }}</span></label>
            <template v-if="a.approve">
              <label>Xếp loại phê duyệt<select v-model="f.final_rank"><option value="">Chọn</option><option v-for="o in rankOptions" :key="o.value" :value="o.value">{{ o.label }}</option></select></label>
              <label class="kpi-wide">Căn cứ (bắt buộc khi khác mức đề xuất)<input v-model="f.note" type="text" maxlength="4000" /></label>
            </template>
            <p v-else-if="x.approve_note" class="kpi-wide">Căn cứ phê duyệt: {{ x.approve_note }}</p>
          </div>
          <p v-if="d.leaders.length" class="faint">Lãnh đạo nhận xét: {{ d.leaders.map((l) => l.full_name).join(', ') }}</p>
        </BaseCard>
        <div class="kpi-bar kpi-actions">
          <template v-if="a.self">
            <BaseButton variant="secondary" :loading="busy" @click="self(false)">Lưu nháp</BaseButton>
            <BaseButton :loading="busy" @click="self(true)">Nộp phiếu</BaseButton>
          </template>
          <BaseButton v-if="a.review" :loading="busy" @click="review">Gửi nhận xét</BaseButton>
          <BaseButton v-if="a.approve" variant="ok" :loading="busy" :disabled="!f.final_rank" @click="approve">Phê duyệt</BaseButton>
          <BaseButton v-if="a.return" variant="warn" @click="ask('return', 'Trả lại phiếu (về người tự đánh giá)', 'Đã trả lại.')">Trả lại</BaseButton>
          <BaseButton v-if="a.return && x.status === 'reviewed'" variant="warn" @click="ask('return', 'Trả về lãnh đạo trực tiếp', 'Đã trả lại.', 'self_submitted')">Trả về bước nhận xét</BaseButton>
          <BaseButton v-if="a.revoke" variant="danger" @click="ask('revoke', 'Thu hồi phê duyệt', 'Đã thu hồi.')">Thu hồi phê duyệt</BaseButton>
          <BaseButton v-if="x.status !== 'approved' && (a.role.owner || meta.perms.manage)" variant="secondary" :loading="busy" @click="send(() => kpiApi.annualAction(id, 'recompute'), 'Đã tính lại điểm.')">Tính lại điểm</BaseButton>
          <BaseButton variant="secondary" @click="printOpen = true">In phiếu đánh giá</BaseButton>
        </div>
        <BaseCard class="kpi-block">
          <h3>Lịch sử xử lý</h3>
          <p v-for="h in d.history" :key="h.id"><span class="faint">{{ fmtDateTime(h.created_at) }}</span> · <b>{{ h.user_name }}</b> {{ h.text }}</p>
        </BaseCard>
      </template>
    </StateView>
    <KpiConfirm ref="confirm" />
    <KpiAnnualEvalPrint :open="printOpen" :data="d" @close="printOpen = false" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import KpiConfirm from './KpiConfirm.vue';
import KpiAnnualEvalPrint from './KpiAnnualEvalPrint.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDateTime } from '@/utils/format';
import { ANNUAL_TONES, num, rankLabel, rankOptions, useKpiNav, useLoad, useRun } from './kpiShared';

const props = defineProps({ id: { type: Number, required: true }, meta: { type: Object, required: true } });
const go = useKpiNav();
const { busy, run } = useRun();
const f = reactive({ self_report: '', self_rank: '', leader_comment: '', leader_rank: '', final_rank: '', note: '' });
const { data: d, view, load } = useLoad(async () => {
  const r = await kpiApi.annualDetail(props.id);
  const x = r.annual;
  Object.assign(f, { self_report: x.self_report || '', self_rank: x.self_rank || '', leader_comment: x.leader_comment || '', leader_rank: x.leader_rank || '', final_rank: x.proposed_rank || '', note: '' });
  return r;
});
const x = computed(() => d.value?.annual || {});
const steps = computed(() => {
  const at = { draft: 0, self_submitted: 1, reviewed: 2, approved: 3 }[x.value.status] ?? 0;
  return ['Cá nhân tự đánh giá', 'Lãnh đạo trực tiếp nhận xét', 'Phê duyệt'].map((label, i) => ({ key: label, label, state: i < at ? 'done' : i === at ? 'active' : 'todo' }));
});
const a = computed(() => d.value?.actions || {});
const reload = () => load({ silent: true });
async function send(fn, message) { if (await run(fn, message)) reload(); }
const confirm = ref(null);
const printOpen = ref(false);
function self(submit) {
  const body = { self_report: f.self_report, self_rank: f.self_rank, submit };
  if (!submit) return send(() => kpiApi.annualSelf(props.id, body), 'Đã lưu nháp.');
  return confirm.value.ask({ title: 'Nộp phiếu tự đánh giá năm?', done: 'Đã nộp phiếu.', run: async () => { await kpiApi.annualSelf(props.id, body); await reload(); } });
}
const review = () => send(() => kpiApi.annualReview(props.id, { leader_comment: f.leader_comment, leader_rank: f.leader_rank }), 'Đã gửi nhận xét.');
function approve() {
  const body = { final_rank: f.final_rank, note: f.note };
  confirm.value.ask({ title: 'Phê duyệt xếp loại năm?', done: 'Đã phê duyệt.', run: async () => { await kpiApi.annualAction(props.id, 'approve', body); await reload(); } });
}
function ask(action, title, done, to = 'draft') {
  confirm.value.ask({ title, done, reasonMode: 'required', danger: true, run: async (note) => { await kpiApi.annualAction(props.id, action, { note, to }); await reload(); } });
}
onMounted(load);
</script>
