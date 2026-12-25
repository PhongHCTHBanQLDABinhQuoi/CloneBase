<template>
  <!-- Bảng phiếu chấm của một vòng (round) hoặc bảng kết quả xét chọn của đợt (mode = result). -->
  <BaseModal :open="!!mode" :title="mode === 'result' ? 'Bảng kết quả xét chọn' : `Tổng hợp phiếu chấm: ${round?.name || ''}`" width="860px" @close="$emit('close')">
    <template v-if="mode === 'result' && rc.ctx?.access?.allSheets" #footer>
      <BaseButton variant="secondary" @click="printOpen = true">
        <AppIcon name="printer" :size="14" />
        <span>In biên bản (A4 ngang)</span>
      </BaseButton>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
    </template>
    <StateView :state="error ? 'error' : data ? 'ready' : 'loading'" :message="error" @retry="load">
      <div v-if="data && mode === 'sheets'" style="overflow-x: auto">
        <div v-if="!data.rows.length" class="rc-muted-note">Chưa có ứng viên ở vòng này.</div>
        <table v-else class="rc-table">
          <thead>
            <tr><th>Ứng viên</th><th v-for="g in data.graders" :key="g.id">{{ g.full_name }}</th><th>Kết quả vòng</th></tr>
          </thead>
          <tbody>
            <tr v-for="x in data.rows" :key="x.id">
              <td><b>{{ x.full_name }}</b><div class="faint">{{ x.position_name }}</div></td>
              <td v-for="g in data.graders" :key="g.id" class="tabular">{{ sheetText(x, g) }}</td>
              <td><StatusChip :tone="roundResultState(x.result, data.round)[1]">{{ roundResultState(x.result, data.round)[0] }}</StatusChip></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else-if="data">
        <div class="info-banner" role="status" style="margin-bottom: 12px">
          <AppIcon name="info" :size="16" />
          <span>
            Vòng tính kết quả: <b>{{ data.final_round?.name || 'chưa đặt' }}</b>
            <template v-if="data.final_round?.pass_score !== undefined"> · Điểm đạt: <b>{{ fmtNum(data.final_round.pass_score) }}</b></template>
            · {{ data.use_priority ? 'Có cộng điểm ưu tiên' : 'Không cộng điểm ưu tiên' }}
            <template v-if="!['finalized', 'announced', 'closed'].includes(data.campaign?.status)"> · <b>Chưa xác định kết quả trúng tuyển.</b></template>
          </span>
        </div>
        <section v-for="p in data.positions" :key="p.id" class="rc-sec">
          <div class="rc-sec-head"><span class="rc-sec-kicker">{{ p.position_name }} · chỉ tiêu {{ p.quota }}</span></div>
          <div style="overflow-x: auto">
            <table class="rc-table">
              <thead>
                <tr><th>Hạng</th><th>Ứng viên</th><th>Năm sinh</th><th v-for="r in data.rounds" :key="r.id">{{ r.name }}</th><th>Ưu tiên</th><th>Tổng</th><th>Kết quả</th><th>Lý do loại</th></tr>
              </thead>
              <tbody>
                <tr v-for="x in p.candidates" :key="x.id" :class="{ 'rc-row-passed': x.result === 'passed' }">
                  <td class="tabular">{{ x.rank_no ?? '—' }}</td>
                  <td>{{ x.full_name }}</td>
                  <td class="tabular">{{ x.birth_date ? String(x.birth_date).slice(0, 4) : '—' }}</td>
                  <td v-for="(rr, i) in x.round_results" :key="i" class="tabular">{{ cell(rr) }}</td>
                  <td class="tabular">{{ fmtNum(x.priority_points) }}</td>
                  <td class="tabular">{{ fmtNum(x.total_score) }}</td>
                  <td><StatusChip :tone="candidateState(x)[1]">{{ candidateState(x)[0] }}</StatusChip></td>
                  <td class="faint">{{ x.reject_reason || x.reject_note || '—' }}</td>
                </tr>
                <tr v-if="!p.candidates.length"><td :colspan="data.rounds.length + 7" class="faint">Chưa có ứng viên.</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </StateView>
  </BaseModal>
  <RecruitResultPrint :open="printOpen" :campaign-id="rc.ctx?.id" @close="printOpen = false" />
</template>

<script setup>
import { ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import RecruitResultPrint from './RecruitResultPrint.vue';
import { candidateState, errText, fmtNum, roundResultState } from './recruitShared';
import { useRecruit } from './useRecruit';

const props = defineProps({ mode: { type: String, default: '' }, round: { type: Object, default: null } });
defineEmits(['close']);
const rc = useRecruit();
const data = ref(null);
const error = ref('');
const printOpen = ref(false);

function sheetText(x, g) {
  const s = x.sheets.find((i) => i.grader_id === g.id);
  if (!s) return '—';
  return s.status === 'submitted' ? fmtNum(s.total) : `${fmtNum(s.total)} (nháp)`;
}
function cell(rr) {
  if (rr.passed === null || rr.passed === undefined) return '—';
  const mark = rr.passed ? 'Đạt' : 'Không đạt';
  return rr.score === null || rr.score === undefined ? mark : `${fmtNum(rr.score)} · ${mark}`;
}
async function load() {
  data.value = null;
  error.value = '';
  if (!props.mode) return;
  const cid = rc.ctx.id;
  try {
    data.value = await rc.get(props.mode === 'result' ? `/api/recruit/campaigns/${cid}/result` : `/api/recruit/campaigns/${cid}/rounds/${props.round.id}/scores`);
  } catch (e) {
    error.value = errText(e, 'Không tải được bảng điểm');
  }
}
watch(() => props.mode, load);
</script>

<style scoped>
.rc-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.rc-table th, .rc-table td { border-bottom: 1px solid var(--border); padding: 6px 8px; text-align: left; vertical-align: top; }
.rc-row-passed { background: var(--ok-soft); }
</style>
