<template>
  <div>
    <div class="kpi-bar">
      <BaseButton variant="ghost" size="sm" @click="go({ tab: 'home' })">← Của tôi</BaseButton>
      <BaseButton v-if="d" variant="ghost" size="sm" @click="go({ tab: 'periods', id: d.period.id })">Kỳ {{ d.period.name }}</BaseButton>
    </div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="d">
        <div class="kpi-bar">
          <h3>{{ ev.full_name }} — {{ d.period.name }}</h3>
          <StatusChip :tone="EVAL_TONES[ev.status]">{{ meta.statuses?.[ev.status] || ev.status }}</StatusChip>
        </div>
        <p class="faint">{{ ev.department_name }} · {{ d.form?.name }} · Hạn nộp {{ fmtDate(d.period.deadline) }}</p>
        <StepBar :steps="steps" />
        <div v-if="d.authorityNote" class="info-banner">{{ d.authorityNote }}</div>
        <div v-if="ev.return_note" class="error-banner kpi-block">Bị trả lại{{ d.people.returned_by ? ` bởi ${d.people.returned_by}` : '' }}: {{ ev.return_note }}</div>

        <div class="kpi-tiles">
          <StatTile label="Điểm đạt được" :value="num(latest?.total)" icon="target" />
          <StatTile label="Trừ bổ sung" :value="num(d.calc.deductions?.extra)" icon="alert" tone="warn" />
          <StatTile label="Điểm chính thức" :value="latest?.complete ? num(latest.official) : '—'" icon="check" tone="ok" :hint="d.calc.frozen ? 'Đã chốt' : 'Tạm tính'" />
          <StatTile label="Xếp loại" :value="rankLabel(latest?.classification?.rank)" icon="star" tone="info" />
        </div>
        <p v-for="(r, i) in latest?.classification?.reasons || []" :key="i" class="kpi-warn">{{ r }}</p>
        <p v-for="(r, i) in d.calc.flags?.demoteReasons || []" :key="`f${i}`" class="kpi-warn">{{ r }}</p>

        <BaseCard class="kpi-block">
          <div class="kpi-bar">
            <h3>Bảng chấm điểm</h3>
            <span class="kpi-spacer" />
            <BaseButton v-if="column && hasSuggestions" variant="secondary" size="sm" @click="applySuggestions">Điền gợi ý vào ô trống</BaseButton>
          </div>
          <div class="table-wrap">
            <table class="kpi-table">
              <thead><tr><th>Tiêu chí</th><th class="r">Tối đa</th><th v-for="c in shownCols" :key="c.key" class="r">{{ c.label }}</th></tr></thead>
              <tbody>
                <template v-for="g in groups" :key="g.key">
                  <tr class="kpi-group"><td>{{ g.key }}. {{ meta.groups?.[g.key] }}</td><td class="r">{{ num(d.form?.groupMax?.[g.key]) }}</td>
                    <td v-for="c in shownCols" :key="c.key" class="r">{{ num(d.calc.columns?.[c.key]?.groups?.[g.key]) }}</td></tr>
                  <tr v-for="cr in g.items" :key="cr.key">
                    <td class="kpi-crit">
                      <div>{{ cr.no }}. {{ cr.label }}</div>
                      <div class="faint">{{ cr.ref }}</div>
                      <div v-if="deducted(cr.key)" class="kpi-warn">Đã trừ theo sổ vi phạm: {{ num(deducted(cr.key)) }}</div>
                      <div v-if="d.suggestions?.items?.[cr.key]?.note" class="faint">Gợi ý: {{ num(d.suggestions.items[cr.key].value) }} — {{ d.suggestions.items[cr.key].note }}</div>
                      <input v-if="column === 'self'" v-model="notes[cr.key]" type="text" maxlength="1000" placeholder="Minh chứng / ghi chú" :aria-label="`Ghi chú tiêu chí ${cr.no}`" />
                      <div v-else-if="ev.self_notes?.[cr.key]" class="faint">Ghi chú cá nhân: {{ ev.self_notes[cr.key] }}</div>
                    </td>
                    <td class="r">{{ num(cr.max) }}</td>
                    <td v-for="c in shownCols" :key="c.key" class="r">
                      <template v-if="c.key === column">
                        <select v-if="cr.type === 'level'" v-model="scores[cr.key]" :aria-label="`Điểm tiêu chí ${cr.no}`">
                          <option :value="null">—</option>
                          <option v-for="l in cr.levels" :key="l.value" :value="l.value">{{ num(l.value) }} · {{ l.label }}</option>
                        </select>
                        <input v-else v-model.number="scores[cr.key]" type="number" min="0" :max="cr.max" step="0.5" class="kpi-score" :aria-label="`Điểm tiêu chí ${cr.no}`" />
                      </template>
                      <template v-else>
                        {{ num(d.calc.columns?.[c.key]?.items?.[cr.key]?.effective) }}
                        <div v-if="d.calc.columns?.[c.key]?.items?.[cr.key]?.capped" class="faint">nhập {{ num(d.calc.columns[c.key].items[cr.key].entered) }}</div>
                      </template>
                    </td>
                  </tr>
                </template>
                <tr class="kpi-group"><td>Điểm chính thức (sau trừ bổ sung)</td><td class="r">{{ num(d.form?.total) }}</td><td v-for="c in shownCols" :key="c.key" class="r">{{ d.calc.columns?.[c.key]?.complete ? num(d.calc.columns[c.key].official) : '—' }}</td></tr>
              </tbody>
            </table>
          </div>
          <p v-if="column" class="faint">Tổng cột đang chấm cập nhật sau khi bấm Lưu.</p>
          <p v-if="d.suggestions?.actualDays != null" class="faint">Ngày làm việc thực tế: {{ num(d.suggestions.actualDays) }} / {{ num(d.suggestions.workDays) }}</p>
          <p v-for="(n, i) in d.suggestions?.notes || []" :key="i" class="faint">{{ n }}</p>
        </BaseCard>

        <BaseCard class="kpi-block">
          <div class="kpi-form">
            <label class="kpi-wide">Báo cáo tự đánh giá
              <textarea v-if="column === 'self'" v-model="report" rows="6" maxlength="20000" />
              <span v-else class="kpi-pre">{{ ev.self_report || '—' }}</span>
            </label>
            <label v-for="c in commentBlocks" :key="c.column" class="kpi-wide">{{ c.label }}
              <textarea v-if="column === c.column" v-model="comment" rows="4" maxlength="5000" />
              <span v-else class="kpi-pre">{{ ev[c.field] || '—' }}</span>
            </label>
            <template v-if="column === 'final'">
              <label>Quyết định xếp loại khác kết quả tính (chỉ áp dụng mức thấp hơn)
                <select v-model="override"><option value="">Theo kết quả tính</option><option v-for="o in rankOptions" :key="o.value" :value="o.value">{{ o.label }}</option></select>
              </label>
              <label v-if="override">Căn cứ<input v-model="overrideReason" type="text" maxlength="2000" /></label>
            </template>
            <p v-else-if="ev.rank_override" class="kpi-wide">Quyết định xếp loại: {{ rankLabel(ev.rank_override) }} — {{ ev.override_reason }}</p>
          </div>
          <p v-if="d.deptReviewers?.length" class="faint">Người nhận xét: {{ d.deptReviewers.map((x) => x.full_name).join(', ') }}</p>
          <p v-if="d.people.approver" class="faint">Người phê duyệt: {{ d.people.approver }} · {{ fmtDateTime(ev.approved_at) }}</p>
        </BaseCard>

        <div class="kpi-bar kpi-actions">
          <BaseButton v-if="column" variant="secondary" :loading="busy" @click="save">Lưu nháp</BaseButton>
          <BaseButton v-if="a.submit" :loading="busy" @click="submit">Nộp phiếu</BaseButton>
          <BaseButton v-if="a.forward" :loading="busy" @click="forward">Chuyển tiếp</BaseButton>
          <BaseButton v-if="a.approve" variant="ok" :loading="busy" @click="approve">Phê duyệt</BaseButton>
          <BaseButton v-if="a.returnTargets?.length" variant="warn" @click="openReturn">Trả lại</BaseButton>
          <BaseButton v-if="a.revoke" variant="danger" @click="revoke">Thu hồi phê duyệt</BaseButton>
          <BaseButton v-if="a.appeal" variant="warn" @click="appeal">Kiến nghị kết quả</BaseButton>
          <BaseButton v-if="a.remove" variant="danger" @click="remove">Loại phiếu khỏi kỳ</BaseButton>
          <BaseButton variant="secondary" @click="printOpen = true">In Mẫu {{ d.form?.mau || '1A' }}</BaseButton>
          <span v-if="a.appealDeadline" class="faint">Hạn kiến nghị: {{ fmtDate(a.appealDeadline) }}</span>
        </div>

        <BaseCard v-if="d.calc.violations?.length" class="kpi-block">
          <h3>Vi phạm trong kỳ</h3>
          <p v-for="v in d.calc.violations" :key="v.id">{{ fmtDate(v.date) }} · {{ v.label }} × {{ v.times }} — {{ v.excused ? 'không trừ điểm' : `trừ ${num(v.points)}/lần` }}</p>
        </BaseCard>

        <BaseCard v-if="d.peer" class="kpi-block">
          <h3>Ý kiến đồng nghiệp ({{ d.peer.count }})</h3>
          <p>Bình quân tổng điểm: {{ num(d.peer.avgTotal) }} / {{ num(d.peer.maxTotal) }}</p>
          <p v-for="(c, i) in d.peer.comments" :key="i"><b>{{ c.reviewer_name }}</b> ({{ num(c.total) }}): {{ c.comment }}</p>
        </BaseCard>

        <BaseCard v-if="d.appeals?.length" class="kpi-block">
          <h3>Kiến nghị</h3>
          <div v-for="ap in d.appeals" :key="ap.id" class="kpi-item">
            <p><b>{{ ap.user_name }}</b> · {{ fmtDateTime(ap.created_at) }}<br /><span class="kpi-pre">{{ ap.content }}</span></p>
            <p v-if="ap.status === 'answered'" class="faint">{{ RESULTS[ap.result] }} — {{ ap.responder_name }}: {{ ap.response }}</p>
            <template v-else-if="a.respondAppeal">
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

        <BaseCard class="kpi-block">
          <AttachmentsPanel entity="kpi_evaluation" :entity-id="id" :can-upload="!!a.attach" title="Minh chứng đính kèm" />
        </BaseCard>
        <BaseCard class="kpi-block">
          <h3>Lịch sử xử lý</h3>
          <p v-if="!d.history?.length" class="faint">Chưa có lịch sử.</p>
          <p v-for="h in d.history" :key="h.id"><span class="faint">{{ fmtDateTime(h.created_at) }}</span> · <b>{{ h.user_name }}</b> {{ h.text }}</p>
        </BaseCard>
      </template>
    </StateView>

    <BaseModal :open="returnOpen" title="Trả lại phiếu" @close="returnOpen = false">
      <div class="kpi-form">
        <label class="kpi-wide">Trả về bước<select v-model="ret.to"><option v-for="t in a.returnTargets || []" :key="t" :value="t">{{ meta.statuses?.[t] || t }}</option></select></label>
        <label class="kpi-wide">Lý do<textarea v-model="ret.reason" rows="3" maxlength="3000" /></label>
      </div>
      <template #footer>
        <BaseButton variant="secondary" @click="returnOpen = false">Hủy</BaseButton>
        <BaseButton variant="warn" :loading="busy" :disabled="!ret.reason.trim()" @click="sendReturn">Trả lại</BaseButton>
      </template>
    </BaseModal>
    <KpiConfirm ref="confirm" />
    <KpiEvalPrint :open="printOpen" :data="d" @close="printOpen = false" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import KpiConfirm from './KpiConfirm.vue';
import KpiEvalPrint from './KpiEvalPrint.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { EVAL_TONES, num, rankLabel, rankOptions, useKpiNav, useLoad, useRun } from './kpiShared';

const props = defineProps({ id: { type: Number, required: true }, meta: { type: Object, required: true } });
const go = useKpiNav();
const { busy, run } = useRun();

const RESULTS = { accepted: 'Chấp nhận kiến nghị', partial: 'Chấp nhận một phần', rejected: 'Không chấp nhận' };
const COLS = [
  { key: 'self', label: 'Tự chấm', src: ['self_scores'] },
  { key: 'dept', label: 'Trưởng phòng', src: ['dept_scores', 'self_scores'] },
  { key: 'hr', label: 'HCTH', src: ['hr_scores', 'dept_scores', 'self_scores'] },
  { key: 'final', label: 'Thực tế', src: ['final_scores', 'hr_scores', 'dept_scores', 'self_scores'] }
];
const commentBlocks = [
  { column: 'dept', field: 'dept_comment', label: 'Nhận xét của trưởng phòng' },
  { column: 'hr', field: 'hr_comment', label: 'Ý kiến Phòng HCTH' },
  { column: 'final', field: 'director_comment', label: 'Ý kiến người phê duyệt' }
];

const scores = reactive({});
const notes = reactive({});
const report = ref('');
const comment = ref('');
const override = ref('');
const overrideReason = ref('');
const printOpen = ref(false);

const { data: d, view, load } = useLoad(async () => {
  const r = await kpiApi.evaluation(props.id);
  fill(r);
  return r;
});
const ev = computed(() => d.value?.evaluation || {});
const a = computed(() => d.value?.actions || {});
const columnOf = (act) => (act?.editSelf ? 'self' : act?.editDept ? 'dept' : act?.editHr ? 'hr' : act?.editFinal ? 'final' : null);
const column = computed(() => columnOf(a.value));
const latest = computed(() => d.value?.calc?.columns?.[d.value.calc.latest] || null);
const shownCols = computed(() => COLS.filter((c) => c.key === column.value || d.value?.calc?.columns?.[c.key]));
const groups = computed(() => ['I', 'II', 'III'].map((key) => ({ key, items: (d.value?.form?.criteria || []).filter((c) => c.group === key) })));
const hasSuggestions = computed(() => Object.values(d.value?.suggestions?.items || {}).some((s) => s.value != null));
const deducted = (key) => d.value?.calc?.deductions?.byCriterion?.[key] || 0;
const steps = computed(() => {
  const list = d.value ? props.meta.steps || [] : [];
  const at = list.indexOf(ev.value.status);
  return list.map((key, i) => ({ key, label: props.meta.statuses?.[key] || key, state: i < at || ev.value.status === 'approved' ? 'done' : i === at ? 'active' : 'todo' }));
});

function fill(r) {
  const e = r.evaluation;
  const col = COLS.find((c) => c.key === columnOf(r.actions));
  const base = col ? col.src.map((k) => e[k]).find(Boolean) || {} : {};
  for (const c of r.form?.criteria || []) {
    scores[c.key] = base[c.key] ?? null;
    notes[c.key] = e.self_notes?.[c.key] || '';
  }
  report.value = e.self_report || '';
  comment.value = col ? e[commentBlocks.find((b) => b.column === col.key)?.field] || '' : '';
  override.value = e.rank_override || '';
  overrideReason.value = e.override_reason || '';
}

function payload() {
  const s = {};
  for (const c of d.value.form.criteria) s[c.key] = typeof scores[c.key] === 'number' ? scores[c.key] : null;
  if (column.value === 'self') return { scores: s, notes: { ...notes }, report: report.value };
  const out = { scores: s, comment: comment.value };
  if (column.value === 'final') Object.assign(out, { rank_override: override.value, override_reason: overrideReason.value });
  return out;
}
function applySuggestions() {
  for (const c of d.value.form.criteria) {
    const v = d.value.suggestions.items?.[c.key]?.value;
    if (v == null || typeof scores[c.key] === 'number') continue;
    if (c.type === 'level' && !c.levels.some((l) => l.value === v)) continue;
    scores[c.key] = v;
  }
}
const reload = () => load({ silent: true });
async function save() {
  if (await run(() => kpiApi.saveScores(props.id, { column: column.value, ...payload() }), 'Đã lưu.')) reload();
}
async function doAction(action, body, message) {
  if (await run(() => kpiApi.evalAction(props.id, action, body), message)) reload();
}
const confirm = ref(null);
function submit() {
  const body = payload();
  confirm.value.ask({ title: 'Nộp phiếu tự đánh giá?', message: 'Sau khi nộp, bạn không sửa được trừ khi phiếu bị trả lại.', done: 'Đã nộp phiếu.', run: async () => { await kpiApi.evalAction(props.id, 'submit', body); await reload(); } });
}
const forward = () => doAction('forward', payload(), 'Đã chuyển bước tiếp theo.');
function approve() {
  const body = payload();
  confirm.value.ask({ title: 'Phê duyệt và công bố kết quả?', done: 'Đã phê duyệt.', run: async () => { await kpiApi.evalAction(props.id, 'approve', body); await reload(); } });
}
function revoke() {
  confirm.value.ask({ title: 'Thu hồi phê duyệt', reasonMode: 'required', danger: true, done: 'Đã thu hồi.', run: async (reason) => { await kpiApi.evalAction(props.id, 'revoke', { reason }); await reload(); } });
}
function appeal() {
  confirm.value.ask({ title: 'Kiến nghị về kết quả đánh giá', reasonMode: 'required', reasonLabel: 'Nội dung kiến nghị', done: 'Đã gửi kiến nghị.', run: async (content) => { await kpiApi.appealEvaluation(props.id, content); await reload(); } });
}
function remove() {
  confirm.value.ask({ title: 'Loại phiếu này khỏi kỳ?', danger: true, done: 'Đã loại phiếu.', run: async () => { await kpiApi.deleteEvaluation(props.id); go({ tab: 'periods', id: d.value.period.id }); } });
}
const returnOpen = ref(false);
const ret = reactive({ to: '', reason: '' });
function openReturn() { ret.to = a.value.returnTargets[0]; ret.reason = ''; returnOpen.value = true; }
async function sendReturn() {
  if (await run(() => kpiApi.evalAction(props.id, 'return', { ...ret }), 'Đã trả lại phiếu.')) { returnOpen.value = false; reload(); }
}
const replyTo = ref(null);
const reply = reactive({ result: 'accepted', response: '' });
async function sendReply() {
  if (await run(() => kpiApi.respondAppeal(replyTo.value, { ...reply }), 'Đã trả lời kiến nghị.')) { replyTo.value = null; reply.response = ''; reload(); }
}
onMounted(load);
</script>
