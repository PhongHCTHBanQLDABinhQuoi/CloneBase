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
        <div v-if="d.form?.warning" class="info-banner kpi-block">{{ d.form.warning }}</div>
        <div v-if="d.authorityNote" class="info-banner">{{ d.authorityNote }}</div>
        <div v-if="ev.return_note" class="error-banner kpi-block">Bị trả lại{{ d.people.returned_by ? ` bởi ${d.people.returned_by}` : '' }}: {{ ev.return_note }}</div>

        <div class="kpi-tiles">
          <StatTile label="Điểm đạt được" :value="num(latest?.total)" icon="target" />
          <StatTile label="Trừ bổ sung" :value="num(d.calc.deductions?.extra)" icon="alert" tone="warn" />
          <p v-if="strip" class="faint">Đã phê duyệt kỳ này: <b>{{ num(strip.value) }}</b> điểm<template v-if="strip.delta != null">, {{ signed(strip.delta) }} so với kỳ trước</template><template v-if="strip.dept != null">; bình quân phòng {{ num(strip.dept) }}</template>.</p>
          <StatTile label="Điểm chính thức" :value="latest?.complete ? num(latest.official) : '—'" icon="check" tone="ok" :hint="d.calc.frozen ? 'Đã chốt' : 'Tạm tính'" />
          <StatTile label="Xếp loại" :value="rankLabel(latest?.classification?.rank)" icon="star" tone="info" :hint="latest?.classification ? `Mức chi TNTT ${latest.classification.tntt}%` : ''" />
        </div>
        <p v-if="d.calc.latest" class="faint">Kết quả theo cột: {{ COLS.find((c) => c.key === d.calc.latest)?.label }} · thang {{ num(d.form?.total) }} điểm</p>
        <BaseCard v-if="hasGrounds" class="kpi-block">
          <h3 class="kpi-warn">Căn cứ điều chỉnh từ sổ theo dõi vi phạm</h3>
          <p v-if="d.calc.deductions?.extra">Trừ bổ sung: <b>{{ num(d.calc.deductions.extra) }}</b> điểm<span v-if="d.calc.deductions.extraCapped"> (tổng vượt khung {{ num(d.calc.deductions.extraRaw) }} — đã trừ tối đa theo quy chế)</span></p>
          <p v-for="(r, i) in d.calc.flags?.demoteReasons || []" :key="`f${i}`">Hạ 01 bậc xếp loại: {{ r }}</p>
          <p v-if="d.calc.flags?.criticisms || d.calc.flags?.criticismsQuarter">Văn bản phê bình trong tháng: {{ d.calc.flags.criticisms || 0 }} (lũy kế quý: {{ d.calc.flags.criticismsQuarter ?? d.calc.flags.criticisms ?? 0 }})</p>
          <p v-if="d.calc.flags?.discipline" class="kpi-warn"><b>Bị kỷ luật / khởi tố / tạm giữ → Không hoàn thành nhiệm vụ</b></p>
        </BaseCard>
        <p v-for="(r, i) in latest?.classification?.reasons || []" :key="i" class="kpi-warn">{{ r }}</p>

        <BaseCard class="kpi-block">
          <dl class="kpi-info">
            <dt>Họ và tên</dt><dd>{{ ev.full_name }}</dd>
            <dt>Chức vụ</dt><dd>{{ ev.title || ev.position_name || '—' }}</dd>
            <dt>Phòng</dt><dd>{{ ev.department_name || '—' }}</dd>
            <dt>Kỳ, hạn nộp</dt><dd>{{ d.period.name }} · {{ fmtDate(d.period.deadline) }}</dd>
            <dt>Ngày làm việc</dt><dd>{{ d.suggestions?.workDays != null ? `thực tế ${num(d.suggestions.actualDays)} / ${num(d.suggestions.workDays)} ngày (không tính ${num(d.suggestions.nonWorkingDays)} ngày)` : '—' }}</dd>
            <dt>Người nhận xét</dt><dd>{{ ev.is_director ? 'Không áp dụng' : (d.deptReviewers || []).map((x) => x.full_name).join(', ') || '—' }}</dd>
            <template v-if="ev.submitted_at"><dt>Nộp phiếu</dt><dd>{{ fmtDateTime(ev.submitted_at) }} <StatusChip v-if="late" tone="review">Nộp muộn</StatusChip></dd></template>
            <template v-if="d.people?.approver"><dt>{{ ev.is_director ? 'Ghi nhận' : 'Phê duyệt' }}</dt><dd>{{ d.people.approver }} · {{ fmtDateTime(ev.approved_at) }}</dd></template>
            <template v-if="a.appealDeadline"><dt>Hạn kiến nghị</dt><dd>{{ fmtDate(a.appealDeadline) }}</dd></template>
          </dl>
        </BaseCard>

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
                      <button v-if="isMonth" type="button" class="kpi-link" :aria-label="`Xem căn cứ tiêu chí ${cr.no}`" @click="openEvidence(cr)">Xem căn cứ</button>
                      <div v-if="deducted(cr.key)" class="kpi-warn">Đã trừ theo sổ vi phạm: {{ num(deducted(cr.key)) }}</div>
                      <div v-if="d.suggestions?.items?.[cr.key]?.note" class="faint">Gợi ý: {{ num(d.suggestions.items[cr.key].value) }} — {{ d.suggestions.items[cr.key].note }}
                        <button v-if="column && usable(cr, d.suggestions.items[cr.key].value)" type="button" class="kpi-link" :aria-label="`Dùng gợi ý cho tiêu chí ${cr.no}`" @click="scores[cr.key] = d.suggestions.items[cr.key].value">Dùng gợi ý</button>
                      </div>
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
                        <button v-if="isMonth && d.calc.columns?.[c.key]?.items?.[cr.key]?.effective != null" type="button" class="kpi-link" :aria-label="`Căn cứ của điểm ${c.label}, tiêu chí ${cr.no}`" @click="openEvidence(cr)">{{ num(d.calc.columns[c.key].items[cr.key].effective) }}</button>
                        <template v-else>{{ num(d.calc.columns?.[c.key]?.items?.[cr.key]?.effective) }}</template>
                        <div v-if="d.calc.columns?.[c.key]?.items?.[cr.key]?.capped" class="faint">nhập {{ num(d.calc.columns[c.key].items[cr.key].entered) }}</div>
                      </template>
                    </td>
                  </tr>
                </template>
                <tr class="kpi-group"><td>Điểm chính thức (sau trừ bổ sung)</td><td class="r">{{ num(d.form?.total) }}</td><td v-for="c in shownCols" :key="c.key" class="r">{{ d.calc.columns?.[c.key]?.complete ? num(d.calc.columns[c.key].official) : '—' }}</td></tr>
                <tr><td>Xếp loại theo cột</td><td></td><td v-for="c in shownCols" :key="c.key" class="r">{{ d.calc.columns?.[c.key]?.complete ? rankLabel(d.calc.columns[c.key].classification?.rank) : '—' }}</td></tr>
              </tbody>
            </table>
          </div>
          <p v-if="preview" class="kpi-preview" aria-live="polite">
            Xem trước cột đang chấm: tổng <b>{{ num(preview.total) }}</b><template v-for="g in ['I', 'II', 'III']" :key="g"> · {{ g }}: {{ num(preview.groups[g]) }}</template>
            · chính thức <b>{{ num(preview.official) }}</b>
            <template v-if="preview.rank"> · {{ rankLabel(preview.rank) }} · TNTT {{ preview.tntt }}%</template>
            <template v-else> · chưa đủ điểm để xếp loại</template>
            <span class="faint"> (chưa lưu — máy chủ tính lại khi lưu)</span>
          </p>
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
        </div>

        <BaseCard v-if="d.suggestions" class="kpi-block">
          <div class="kpi-bar">
            <h3>Dữ liệu gợi ý</h3>
            <span class="kpi-spacer" />
            <BaseButton v-if="isMonth" variant="secondary" size="sm" @click="openEvidence(null)">Xem toàn bộ căn cứ</BaseButton>
            <BaseButton v-if="!d.calc.frozen" variant="ghost" size="sm" :loading="recalc" @click="refresh">Tính lại gợi ý</BaseButton>
          </div>
          <p class="faint" aria-live="polite">{{ d.calc.frozen ? 'Số liệu chốt khi phê duyệt.' : `Tính lúc ${fmtDateTime(computedAt)}. Điểm đang nhập chưa lưu được giữ nguyên.` }}</p>
          <template v-if="d.suggestions.stats">
            <dl class="kpi-info">
              <dt>Công việc có hạn trong kỳ</dt><dd>{{ d.suggestions.stats.total }}</dd>
              <dt>Hoàn thành</dt><dd>{{ d.suggestions.stats.completed }} ({{ d.suggestions.stats.completionRate ?? '—' }}%)</dd>
              <dt>Đúng tiến độ</dt><dd>{{ d.suggestions.stats.onTime }} ({{ d.suggestions.stats.onTimeRate ?? '—' }}%)</dd>
              <dt>Sớm hạn</dt><dd>{{ d.suggestions.stats.early }} ({{ d.suggestions.stats.earlyRate ?? '—' }}%)</dd>
              <dt>Quá hạn chưa xong</dt><dd :class="{ 'kpi-warn': d.suggestions.stats.overdueOpen }">{{ d.suggestions.stats.overdueOpen }}</dd>
              <dt>Đạt chất lượng</dt><dd>{{ d.suggestions.stats.qualityOk }}/{{ d.suggestions.stats.qualityRated || d.suggestions.stats.completed }} ({{ d.suggestions.stats.qualityRate ?? '—' }}%)</dd>
            </dl>
            <RouterLink :to="`/tasks?scope=all&status=all&assignee_id=${ev.user_id}&due_from=${d.period.from_date}&due_to=${d.period.to_date}`">Xem công việc</RouterLink>
          </template>
          <p v-else class="faint">Không có dữ liệu Công việc.</p>
          <template v-if="d.suggestions.ideas?.length"><p><b>Sáng kiến được áp dụng</b></p><p v-for="(x, i) in d.suggestions.ideas" :key="i">• {{ x.title }}</p></template>
        </BaseCard>

        <BaseCard class="kpi-block">
          <div class="kpi-bar"><h3>Vi phạm trong tháng ({{ d.calc.violations?.length || 0 }})</h3><span class="kpi-spacer" /><RouterLink :to="`/kpi?tab=violations&month=${String(d.period.from_date).slice(0, 7)}&user_id=${ev.user_id}`">Sổ vi phạm</RouterLink></div>
          <p v-if="!d.calc.violations?.length" class="faint">Không có vi phạm được ghi nhận.</p>
          <p v-for="v in d.calc.violations" :key="v.id">{{ fmtDate(v.date) }} · {{ v.label }} × {{ v.times }} — {{ v.excused ? 'không trừ điểm' : `trừ ${num(v.points)}/lần` }}<span v-if="v.calc && !v.excused" class="faint"> → trừ trong khung tiêu chí {{ num(v.calc.applied) }}<template v-if="v.calc.extra">, trừ bổ sung {{ num(v.calc.extra) }}</template></span></p>
        </BaseCard>

        <BaseCard v-if="d.peer" class="kpi-block">
          <h3>Ý kiến đồng nghiệp ({{ d.peer.count }})</h3>
          <p>Bình quân tổng điểm: {{ num(d.peer.avgTotal) }} / {{ num(d.peer.maxTotal) }}<span class="faint"> (điểm tối đa {{ num(d.peer.maxTotal) }})</span></p>
          <ul v-if="peerRows.length"><li v-for="x in peerRows" :key="x.key">{{ x.label }}: <b>{{ num(x.value) }}</b></li></ul>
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
          <CommentsPanel entity="kpi_evaluation" :entity-id="id" />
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
    <KpiEvidence :open="evidenceOpen" :evaluation-id="id" :criterion="evidenceCriterion" :violations="d?.calc?.violations || []" @close="evidenceOpen = false" />
    <KpiEvalPrint :open="printOpen" :data="d" @close="printOpen = false" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import KpiConfirm from './KpiConfirm.vue';
import KpiEvalPrint from './KpiEvalPrint.vue';
import KpiEvidence from './KpiEvidence.vue';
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
const evidenceOpen = ref(false);
const evidenceCriterion = ref(null);
function openEvidence(cr) {
  evidenceCriterion.value = cr;
  evidenceOpen.value = true;
}

const computedAt = ref(new Date().toISOString());
const { data: d, view, load } = useLoad(async () => {
  const r = await kpiApi.evaluation(props.id);
  computedAt.value = new Date().toISOString();
  fill(r);
  return r;
});
const isMonth = computed(() => d.value?.period?.kind === 'month');
// So sánh với kỳ trước và bình quân phòng: số đã phê duyệt, máy chủ tự che phần người xem không được thấy.
const strip = ref(null);
watch(
  () => (isMonth.value ? `${d.value.evaluation.user_id}|${d.value.period.year}|${d.value.period.month}` : ''),
  async (key) => {
    strip.value = null;
    if (!key) return;
    const [userId, year, month] = key.split('|').map(Number);
    try {
      const r = await kpiApi.compare({ scope: 'user', kind: 'month', user_id: userId, from_year: year, to_year: year });
      const periodKey = `${year}-${String(month).padStart(2, '0')}`;
      const at = (k) => r.series?.find((s) => s.key === k)?.points?.find((p) => p.key === periodKey);
      const mine = at('user');
      const dept = at('dept');
      const next = {
        value: mine?.value ?? null,
        delta: mine?.delta ?? null,
        dept: dept && !dept.suppressed ? dept.value : null
      };
      strip.value = next.value == null ? null : next;
    } catch {
      strip.value = null;
    }
  },
  { immediate: true }
);
const signed = (n) => `${n > 0 ? '+' : ''}${num(n)}`;
// Chỉ thay phần gợi ý, không nạp lại cả phiếu để không mất điểm đang nhập.
const recalc = ref(false);
async function refresh() {
  recalc.value = true;
  await run(async () => {
    const r = await kpiApi.evaluation(props.id);
    d.value = { ...d.value, suggestions: r.suggestions, calc: r.calc };
    computedAt.value = new Date().toISOString();
  }, 'Đã tính lại gợi ý.');
  recalc.value = false;
}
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
  const director = { submitted: 'Trưởng phòng (không áp dụng)', approved: 'Ghi nhận kết quả' };
  return list.map((key, i) => ({ key, label: (ev.value.is_director && director[key]) || props.meta.statuses?.[key] || key, state: i < at || ev.value.status === 'approved' ? 'done' : i === at ? 'active' : 'todo' }));
});

const late = computed(() => !!(ev.value.submitted_at && d.value?.period?.deadline && String(ev.value.submitted_at).slice(0, 10) > d.value.period.deadline));
const hasGrounds = computed(() => {
  const f = d.value?.calc?.flags || {};
  return !!(d.value?.calc?.deductions?.extra || f.demoteReasons?.length || f.criticisms || f.criticismsQuarter || f.discipline);
});
const peerRows = computed(() => Object.entries(d.value?.peer?.byCriterion || {}).map(([key, v]) => ({
  key, label: d.value.form?.criteria?.find((c) => c.key === key)?.label || key, value: v
})));
const usable = (c, v) => v != null && (c.type !== 'level' || c.levels.some((l) => l.value === v));

// Xem trước ngay khi gõ: cộng trong trình duyệt theo đúng cách máy chủ tính (kpi.rs: classify). Máy chủ vẫn là nơi quyết định khi lưu.
const RANKS = ['KHT', 'HT', 'HTT', 'HTXS'];
const TNTT = { HTXS: 100, HTT: 80, HT: 0, KHT: 0 };
const preview = computed(() => {
  if (!column.value || !d.value?.form) return null;
  const groupsSum = { I: 0, II: 0, III: 0 };
  let total = 0;
  let complete = true;
  for (const c of d.value.form.criteria) {
    const v = scores[c.key];
    if (typeof v !== 'number') { complete = false; continue; }
    const got = Math.max(0, Math.min(v, Math.max(0, c.max - deducted(c.key))));
    total += got;
    groupsSum[c.group] += got;
  }
  const round = (n) => Math.round(n * 100) / 100;
  const official = round(Math.max(0, total - (d.value.calc.deductions?.extra || 0)));
  let rank = null;
  if (complete) {
    const min = (k, v) => props.meta.ranks?.[k]?.min ?? v;
    rank = official >= min('HTXS', 90) ? 'HTXS' : official >= min('HTT', 75) ? 'HTT' : official >= min('HT', 50) ? 'HT' : 'KHT';
    const f = d.value.calc.flags || {};
    const quarter = Math.max(f.criticismsQuarter || 0, f.criticisms || 0);
    if (f.discipline) rank = 'KHT';
    else {
      if (quarter >= 2 && RANKS.indexOf(rank) > 1) rank = 'HT';
      else if ((f.criticisms || 0) >= 1 && rank === 'HTXS') rank = 'HTT';
      if (f.demote) rank = RANKS[Math.max(0, RANKS.indexOf(rank) - 1)];
    }
    if (column.value === 'final' && override.value && RANKS.indexOf(override.value) < RANKS.indexOf(rank)) rank = override.value;
  }
  return { total: round(total), official, groups: Object.fromEntries(Object.entries(groupsSum).map(([k, v]) => [k, round(v)])), rank, tntt: TNTT[rank] ?? 0 };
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
  confirm.value.ask({ title: 'Loại phiếu này khỏi kỳ?', danger: true, reasonMode: 'required', reasonLabel: 'Lý do loại phiếu', done: 'Đã loại phiếu.', run: async (reason) => { await kpiApi.deleteEvaluation(props.id, reason); go({ tab: 'periods', id: d.value.period.id }); } });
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

<style scoped>
.kpi-info { display: grid; grid-template-columns: 160px 1fr; gap: 4px 12px; margin: 0; font-size: 13px; }
.kpi-info dt { color: var(--ink-faint); }
.kpi-info dd { margin: 0; }
.kpi-link { border: none; background: none; color: var(--accent); text-decoration: underline; padding: 0 4px; font: inherit; cursor: pointer; }
.kpi-preview { padding: 8px 10px; border: 1px dashed var(--border-strong); border-radius: var(--r-sm); font-size: 13px; }
@media (max-width: 480px) { .kpi-info { grid-template-columns: 1fr; } }
</style>
