<template>
  <DetailDrawer :open="!!rc.ui.candidateId" :title="x?.full_name || 'Hồ sơ ứng viên'" :width="600" @close="rc.ui.candidateId = null">
    <template #header>
      <div>
        <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ x?.full_name || 'Hồ sơ ứng viên' }}</h3>
        <div v-if="x" class="rc-chips" style="margin-top: 6px">
          <span class="faint">{{ x.position_name || '—' }}</span>
          <StatusChip :tone="state[1]">{{ state[0] }}</StatusChip>
          <StatusChip v-if="x.anonymized_at" tone="review">Đã ẩn danh</StatusChip>
          <StatusChip v-if="x.status === 'active' && !x.result && currentRound" tone="todo">{{ shortRound(currentRound) }}</StatusChip>
        </div>
      </div>
    </template>

    <SkeletonBlock v-if="loading && !x" :count="5" :height="46" />
    <EmptyState
      v-else-if="forbidden"
      icon="shield"
      title="Bạn không đủ quyền xem hồ sơ này"
      description="Hồ sơ ứng viên là dữ liệu cá nhân: chỉ người có quyền quản lý tuyển dụng và thành viên hội đồng của đợt được xem."
    />
    <div v-else-if="loadError && !x" class="error-banner" role="alert">
      <span><strong>Không tải được hồ sơ:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load()">Thử lại</BaseButton>
    </div>

    <div v-else-if="x">
      <div v-if="x.anonymized_at" class="info-banner" role="status">
        <AppIcon name="shield" :size="16" />
        <span>Hồ sơ đã được ẩn danh khi hết thời hạn lưu ({{ fmtDate(x.anonymized_at) }}).</span>
      </div>
      <div v-if="x.duplicates?.length" class="rc-warn-banner" role="status">
        <strong>Có thể trùng với hồ sơ khác:</strong>
        <ul>
          <li v-for="d in x.duplicates" :key="d.id">
            <button type="button" class="rc-dup-link" @click="openDuplicate(d)">{{ d.full_name }}</button>
            · {{ d.same_campaign ? 'cùng đợt này' : d.campaign_title }} ({{ (d.reasons || []).join(', ') }})
          </li>
        </ul>
      </div>

      <div class="rc-kv-list">
        <div class="rc-kv"><span class="rc-kv-k">Đợt tuyển dụng</span><span class="rc-kv-v">{{ x.campaign?.title }}<span class="faint"> · {{ x.campaign?.code }}</span></span></div>
        <div class="rc-kv"><span class="rc-kv-k">Vị trí dự tuyển</span><span class="rc-kv-v">{{ x.position_name || '—' }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Ngày sinh</span><span class="rc-kv-v tabular">{{ fmtDate(x.birth_date) || '—' }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Giới tính</span><span class="rc-kv-v">{{ x.gender || '—' }}</span></div>
        <!-- Liên hệ, đồng ý xử lý dữ liệu, nguồn hồ sơ, ghi chú, thời điểm loại: máy chủ chỉ trả cho người quản lý hồ sơ;
             thành viên hội đồng không nhận các trường này nên các dòng tương ứng được ẩn. -->
        <div v-if="'phone' in x" class="rc-kv"><span class="rc-kv-k">Điện thoại</span><span class="rc-kv-v tabular">{{ x.phone || '—' }}</span></div>
        <div v-if="'email' in x" class="rc-kv"><span class="rc-kv-k">Email</span><span class="rc-kv-v">{{ x.email || '—' }}</span></div>
        <div v-if="'address' in x" class="rc-kv"><span class="rc-kv-k">Địa chỉ liên hệ</span><span class="rc-kv-v">{{ x.address || '—' }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Trình độ</span><span class="rc-kv-v">{{ x.education_level || '—' }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Chuyên ngành</span><span class="rc-kv-v">{{ x.major || '—' }}</span></div>
        <div v-if="x.school" class="rc-kv"><span class="rc-kv-k">Cơ sở đào tạo</span><span class="rc-kv-v">{{ x.school }}</span></div>
        <div v-if="x.priority_code" class="rc-kv"><span class="rc-kv-k">Đối tượng ưu tiên</span><span class="rc-kv-v"><strong>{{ x.priority_code }}</strong><template v-if="x.priority_label"> · {{ x.priority_label }}</template></span></div>
        <div v-if="'consent' in x" class="rc-kv">
          <span class="rc-kv-k">Đồng ý xử lý dữ liệu</span>
          <span class="rc-kv-v">{{ x.consent ? `Đã đồng ý${x.consent_at ? ' · ' + fmtDateTime(x.consent_at) : ''}` : 'Chưa ghi nhận' }}</span>
        </div>
        <div v-if="'source' in x" class="rc-kv"><span class="rc-kv-k">Nguồn hồ sơ</span><span class="rc-kv-v">{{ x.source === 'import' ? 'Nhập từ tệp' : 'Tiếp nhận trực tiếp' }} · <span class="mono">{{ fmtDateTime(x.created_at) }}</span></span></div>
        <div v-if="'note' in x && x.note" class="rc-kv"><span class="rc-kv-k">Ghi chú</span><span class="rc-kv-v">{{ x.note }}</span></div>
        <template v-if="x.status === 'rejected'">
          <div class="rc-kv"><span class="rc-kv-k">Lý do loại</span><span class="rc-kv-v">{{ x.reject_reason || '—' }}<template v-if="x.reject_note"> · {{ x.reject_note }}</template></span></div>
          <div class="rc-kv"><span class="rc-kv-k">Bị loại lúc</span><span class="rc-kv-v">Vòng {{ x.rejected_round ?? x.round_seq }}<template v-if="x.rejected_at"> · <span class="mono">{{ fmtDateTime(x.rejected_at) }}</span></template></span></div>
        </template>
        <template v-if="x.result">
          <div class="rc-kv">
            <span class="rc-kv-k">Kết quả</span>
            <span class="rc-kv-v"><strong>{{ rc.labels.results[x.result] || x.result }}</strong><template v-if="x.rank_no"> · xếp hạng {{ x.rank_no }}</template></span>
          </div>
          <div class="rc-kv">
            <span class="rc-kv-k">Điểm</span>
            <span class="rc-kv-v tabular">Vòng cuối {{ fmtNum(x.final_score) }} · ưu tiên +{{ fmtNum(x.priority_points ?? 0) }} · tổng {{ fmtNum(x.total_score) }}</span>
          </div>
          <div v-if="x.result_note" class="rc-kv"><span class="rc-kv-k">Ghi chú kết quả</span><span class="rc-kv-v">{{ x.result_note }}</span></div>
        </template>
        <div v-if="x.hired_user" class="rc-kv">
          <span class="rc-kv-k">Đã chuyển thành nhân sự</span>
          <span class="rc-kv-v">
            <router-link class="rc-link" :to="`/hrm?user=${x.hired_user.id || x.hired_user_id}`">{{ x.hired_user.full_name }} ({{ x.hired_user.username }})</router-link>
          </span>
        </div>
      </div>

      <!-- Các vòng -->
      <section class="rc-sec" aria-label="Các vòng xét chọn">
        <div class="rc-sec-head"><span class="rc-sec-kicker">Các vòng xét chọn</span></div>
        <div v-for="r in x.rounds || []" :key="r.id" class="rc-round">
          <div class="rc-round-head">
            <div style="min-width: 0; flex: 1 1 220px">
              <div class="rc-round-name">{{ r.name }}</div>
              <div class="faint">
                {{ rc.labels.scoring[r.scoring] || r.scoring }}
                <template v-if="r.scoring !== 'pass_fail'"> · đạt từ {{ fmtNum(r.pass_score) }}/{{ fmtNum(r.max_score) }}</template>
              </div>
            </div>
            <div class="rc-chips">
              <StatusChip v-if="x.status === 'active' && x.round_seq === r.seq" tone="accent">Đang ở vòng này</StatusChip>
              <StatusChip :tone="roundResultState(r.result, r)[1]">{{ roundResultState(r.result, r)[0] }}</StatusChip>
            </div>
          </div>
          <div v-if="r.result?.note" class="rc-hist-note" style="margin-bottom: 8px">Ghi chú: {{ r.result.note }}</div>
          <!-- Thành viên hội đồng chấm độc lập: máy chủ chỉ trả điểm tổng hợp của vòng sau khi đợt đã xác định kết quả. -->
          <div v-if="scoreWithheld(r)" class="rc-hist-note" style="margin-bottom: 8px">Điểm tổng hợp của vòng chưa công bố cho thành viên hội đồng.</div>

          <div v-if="sheetsOf(r).length && r.scoring === 'sheet' && r.criteria?.length" style="overflow-x: auto; margin-bottom: 8px">
            <table class="rc-crit-table">
              <thead>
                <tr>
                  <th>Người chấm</th>
                  <th v-for="cr in r.criteria" :key="cr.id" style="text-align: right" :title="cr.description || cr.name">{{ cr.name }} ({{ fmtNum(cr.max_score) }})</th>
                  <th style="text-align: right">Tổng</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in sheetsOf(r)" :key="s.id">
                  <td>
                    <div><b>{{ s.grader_name || 'Người chấm' }}</b></div>
                    <div v-if="s.comment" class="faint">{{ s.comment }}</div>
                  </td>
                  <td v-for="cr in r.criteria" :key="cr.id" class="tabular" style="text-align: right">{{ sheetCritScore(s, cr.id) }}</td>
                  <td class="tabular" style="text-align: right"><b>{{ fmtNum(s.total) }}</b></td>
                  <td><StatusChip :tone="s.status === 'submitted' ? 'done' : 'todo'">{{ s.status === 'submitted' ? 'Đã nộp' : 'Đang nháp' }}</StatusChip></td>
                  <td><BaseButton v-if="canReopen(s)" variant="ghost" size="sm" :loading="busy === `reopen-${s.id}`" @click="reopenSheet(s)">Trả lại</BaseButton></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else-if="sheetsOf(r).length" class="rc-list" style="margin-bottom: 8px">
            <div v-for="s in sheetsOf(r)" :key="s.id" class="rc-item">
              <div class="rc-item-main">
                <div class="rc-item-title">{{ s.grader_name || 'Người chấm' }}</div>
                <div v-if="s.comment" class="faint">{{ s.comment }}</div>
              </div>
              <div class="rc-item-side">
                <span class="tabular"><strong>{{ fmtNum(s.total) }}</strong> điểm</span>
                <StatusChip :tone="s.status === 'submitted' ? 'done' : 'todo'">{{ s.status === 'submitted' ? 'Đã nộp' : 'Đang nháp' }}</StatusChip>
                <BaseButton v-if="canReopen(s)" variant="ghost" size="sm" :loading="busy === `reopen-${s.id}`" @click="reopenSheet(s)">Trả lại phiếu</BaseButton>
              </div>
            </div>
          </div>

          <div class="rc-sec-actions">
            <BaseButton v-if="canEnterResult(r)" variant="secondary" size="sm" @click="openResult(r)">
              <AppIcon name="pen" :size="14" />
              <span>{{ r.result ? 'Sửa kết quả vòng' : 'Nhập kết quả vòng' }}</span>
            </BaseButton>
            <BaseButton v-if="canScore(r)" variant="secondary" size="sm" @click="rc.openSheet(x.id, r.id)">
              <AppIcon name="pen" :size="14" />
              <span>{{ mySheet(r) ? 'Chấm tiếp phiếu của tôi' : 'Chấm phiếu' }}</span>
            </BaseButton>
            <BaseButton v-else-if="r.scoring === 'sheet' && mySheet(r)" variant="ghost" size="sm" @click="rc.openSheet(x.id, r.id)">Xem phiếu của tôi</BaseButton>
          </div>
        </div>
      </section>

      <!-- Tệp hồ sơ dự tuyển (dữ liệu cá nhân: không xem trước tự động) -->
      <section v-if="acc.candidates" class="rc-sec" aria-label="Tệp hồ sơ dự tuyển">
        <p class="rc-hint" style="margin: 0 0 6px">Tệp hồ sơ chứa dữ liệu cá nhân — không tự động xem trước và không chia sẻ ra ngoài.</p>
        <AttachmentsPanel
          entity="rc_candidate"
          :entity-id="x.id"
          :can-upload="canAttach"
          title="Tệp hồ sơ dự tuyển"
          empty-text="Chưa có tệp hồ sơ đính kèm."
        />
      </section>

      <!-- Lịch sử -->
      <section v-if="x.history?.length" class="rc-sec" aria-label="Lịch sử hồ sơ">
        <div class="rc-sec-head"><span class="rc-sec-kicker">Lịch sử hồ sơ</span></div>
        <div class="rc-hist">
          <div v-for="h in x.history" :key="h.id" class="rc-hist-row">
            <span class="rc-hist-dot" aria-hidden="true"></span>
            <div class="rc-hist-actor">
              <b>{{ h.user_name || 'Hệ thống' }}</b>
              <span class="mono">{{ fmtDateTime(h.created_at) }}</span>
            </div>
            <div class="rc-hist-note">{{ h.text }}</div>
          </div>
        </div>
      </section>
    </div>

    <template #footer>
      <template v-if="x && acc.manageCandidates">
        <NDropdown v-if="canStage && x.status === 'active' && moveOptions.length" trigger="click" :options="moveOptions" @select="moveTo">
          <span>
            <BaseButton size="sm" :loading="busy === 'move'">
              <AppIcon name="chevronRight" :size="15" />
              <span>Chuyển vòng</span>
            </BaseButton>
          </span>
        </NDropdown>
        <BaseButton v-if="canStage && x.status === 'rejected'" variant="ok" size="sm" :loading="busy === 'restore'" @click="restore">
          <AppIcon name="refresh" :size="15" />
          <span>Khôi phục hồ sơ</span>
        </BaseButton>
        <BaseButton v-if="canTransfer" variant="ok" size="sm" @click="transferOpen = true">Chuyển thành nhân sự</BaseButton>
        <BaseButton v-if="canEdit" variant="secondary" size="sm" @click="edit">Sửa hồ sơ</BaseButton>
        <BaseButton v-if="canStage && x.status === 'active'" variant="danger" size="sm" @click="openReject">
          <AppIcon name="x" :size="15" />
          <span>Loại hồ sơ</span>
        </BaseButton>
        <NDropdown v-if="moreOptions.length" trigger="click" :options="moreOptions" @select="handleMore">
          <span>
            <BaseButton variant="secondary" size="sm" :loading="['delete', 'decide'].includes(busy)">
              <AppIcon name="sliders" :size="15" />
              <span>Thao tác khác</span>
            </BaseButton>
          </span>
        </NDropdown>
        <span v-if="!canEdit && !canStage && !canTransfer && !moreOptions.length" class="faint">Đợt đã khóa, hồ sơ chỉ xem</span>
      </template>
      <span v-else-if="x" class="faint">Chỉ xem theo phạm vi quyền của thành viên hội đồng</span>
    </template>
  </DetailDrawer>

  <RecruitTransferModal :open="transferOpen" :candidate-id="x?.id ?? null" @close="transferOpen = false" @done="load(true)" />

  <!-- Loại hồ sơ -->
  <BaseModal :open="rejectOpen" :title="`Loại hồ sơ: ${x?.full_name || ''}`" width="480px" @close="rejectOpen = false">
    <form id="rc-reject-form" @submit.prevent="submitReject">
      <div v-if="formError" class="rc-form-error" role="alert">{{ formError }}</div>
      <div class="field-group">
        <label for="rc-rj-reason">Lý do loại *</label>
        <NSelect v-model:value="rejectForm.reason_id" :options="reasonOptions" placeholder="Chọn lý do trong danh mục" :input-props="{ id: 'rc-rj-reason' }" />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="rc-rj-note">Ghi chú</label>
        <NInput v-model:value="rejectForm.note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="2000" placeholder="" :input-props="{ id: 'rc-rj-note' }" />
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="rejectOpen = false">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-reject-form" variant="danger" :loading="busy === 'reject'">Loại hồ sơ</BaseButton>
    </template>
  </BaseModal>

  <!-- Nhập kết quả vòng -->
  <BaseModal :open="!!resultRound" :title="`Nhập kết quả: ${resultRound?.name || ''}`" width="480px" @close="resultRound = null">
    <form v-if="resultRound" id="rc-result-form" @submit.prevent="submitResult">
      <div v-if="formError" class="rc-form-error" role="alert">{{ formError }}</div>
      <div v-if="resultRound.scoring === 'direct'" class="field-group">
        <label for="rc-rs-score">Điểm (thang {{ fmtNum(resultRound.max_score) }}) *</label>
        <NInputNumber
          v-model:value="resultForm.score"
          :min="0"
          :max="resultRound.max_score"
          :show-button="false"
          :input-props="{ id: 'rc-rs-score' }"
          style="width: 180px"
        />
        <span class="rc-hint">Đạt từ {{ fmtNum(resultRound.pass_score) }} điểm.</span>
      </div>
      <div v-else class="field-group">
        <span id="rc-rs-passed-label" style="font-size: 12.5px; color: var(--ink-soft); font-weight: 600">Kết quả *</span>
        <NRadioGroup v-model:value="resultForm.passed" aria-labelledby="rc-rs-passed-label">
          <NSpace>
            <NRadio :value="true">Đạt</NRadio>
            <NRadio :value="false">Không đạt</NRadio>
          </NSpace>
        </NRadioGroup>
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="rc-rs-note">Ghi chú</label>
        <NInput v-model:value="resultForm.note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="1000" placeholder="" :input-props="{ id: 'rc-rs-note' }" />
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="resultRound = null">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-result-form" :loading="busy === 'result'">Lưu kết quả</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NDropdown, NInput, NInputNumber, NRadio, NRadioGroup, NSelect, NSpace } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import { LOCKED, SCORING_OPEN, candidateState, errText, fmtDate, fmtDateTime, fmtNum, roundResultState, shortRound, stageOpen } from './recruitShared';
import { useRecruit } from './useRecruit';
import RecruitTransferModal from './RecruitTransferModal.vue';

const rc = useRecruit();

const x = ref(null);
const loading = ref(false);
const loadError = ref('');
const forbidden = ref(false);
const busy = ref('');
const formError = ref('');

const rejectOpen = ref(false);
const rejectForm = reactive({ reason_id: null, note: '' });
const resultRound = ref(null);
const resultForm = reactive({ score: null, passed: null, note: '' });

const acc = computed(() => x.value?.access || {});
const campStatus = computed(() => x.value?.campaign?.status || '');
const state = computed(() => candidateState(x.value));
const currentRound = computed(() => (x.value?.rounds || []).find((r) => r.seq === x.value.round_seq) || null);
const canStage = computed(() => !!acc.value.manageCandidates && stageOpen(campStatus.value));
const canEdit = computed(() => !!acc.value.manageCandidates && !LOCKED.includes(campStatus.value) && !x.value?.anonymized_at);
const canAttach = computed(() => !!acc.value.manageCandidates && !['closed', 'cancelled'].includes(campStatus.value) && !x.value?.anonymized_at);
const transferOpen = ref(false);
const canTransfer = computed(() => !!acc.value.manageCandidates && ['announced', 'closed'].includes(campStatus.value) && x.value?.result === 'passed' && !x.value?.hired_user_id);
const myId = computed(() => rc.auth.user?.id);

const reasonOptions = computed(() => (rc.meta?.reasons || []).map((r) => ({ value: r.id, label: r.name })));
const moveOptions = computed(() => (x.value?.rounds || []).filter((r) => r.seq !== x.value.round_seq).map((r) => ({ key: r.seq, label: r.name })));
const moreOptions = computed(() => {
  const o = [];
  if (acc.value.manageCandidates && campStatus.value === 'finalized' && x.value?.result === 'tie') {
    o.push({ key: 'decide-passed', label: 'Quyết định: trúng tuyển' }, { key: 'decide-not_passed', label: 'Quyết định: không trúng tuyển' });
  }
  if (canStage.value) o.push({ key: 'delete', label: 'Xóa hồ sơ (nhập nhầm)' });
  return o;
});

function sheetsOf(r) {
  return (x.value?.sheets || []).filter((s) => s.round_id === r.id);
}
function sheetCritScore(s, critId) {
  const val = s?.items?.[critId] ?? s?.items?.[String(critId)];
  return val === null || val === undefined || val === '' ? '—' : fmtNum(val);
}
async function openDuplicate(d) {
  if (!d?.id) return;
  if (d.campaign_id && d.campaign_id !== rc.selectedId) {
    await rc.selectCampaign(d.campaign_id);
  }
  rc.openCandidate(d.id);
}
function mySheet(r) {
  return sheetsOf(r).find((s) => s.grader_id === myId.value) || null;
}
function reached(r) {
  return x.value.status === 'active' && x.value.round_seq >= r.seq;
}
/** Vòng đã có kết quả đạt/không đạt nhưng máy chủ chưa trả điểm cho người không xem được toàn bộ phiếu chấm. */
function scoreWithheld(r) {
  const res = r.result;
  return !acc.value.allSheets && r.scoring !== 'pass_fail' && !!res && res.passed !== null && res.passed !== undefined && (res.score === null || res.score === undefined);
}
function canEnterResult(r) {
  return r.scoring !== 'sheet' && !!acc.value.secretary && stageOpen(campStatus.value) && reached(r);
}
function canScore(r) {
  return r.scoring === 'sheet' && !!acc.value.score && SCORING_OPEN.includes(campStatus.value) && reached(r) && mySheet(r)?.status !== 'submitted';
}
function canReopen(s) {
  return s.status === 'submitted' && !!acc.value.secretary && SCORING_OPEN.includes(campStatus.value);
}

async function load(silent = false) {
  const id = rc.ui.candidateId;
  if (!id) return;
  if (!silent) loading.value = true;
  loadError.value = '';
  forbidden.value = false;
  try {
    const d = await rc.get(`/api/recruit/candidates/${id}`);
    if (rc.ui.candidateId !== id) return;
    x.value = d;
  } catch (e) {
    if (rc.ui.candidateId !== id) return;
    x.value = null;
    forbidden.value = e?.status === 403;
    loadError.value = errText(e, 'Lỗi kết nối máy chủ');
  } finally {
    if (rc.ui.candidateId === id) loading.value = false;
  }
}

watch(() => rc.ui.candidateId, (id) => {
  x.value = null;
  if (id) load();
});
watch(() => rc.version, () => {
  if (rc.ui.candidateId) load(true);
});

async function run(key, req) {
  busy.value = key;
  const r = await rc.mutate(req);
  busy.value = '';
  return r;
}
async function runToast(key, req) {
  const r = await run(key, req);
  rc.toastError(r);
  if (r.ok) await rc.refresh();
  return r;
}

async function moveTo(seq) {
  const r = (x.value.rounds || []).find((y) => y.seq === seq);
  await runToast('move', { url: `/api/recruit/candidates/${x.value.id}/move`, body: { round_seq: seq }, ok: `Đã chuyển ứng viên sang ${r?.name || `vòng ${seq}`}`, fail: 'Chưa chuyển được vòng' });
}

async function restore() {
  const yes = await rc.confirm({ title: 'Khôi phục hồ sơ?', message: `${x.value.full_name} sẽ trở lại vòng ${x.value.rejected_round ?? x.value.round_seq} và tiếp tục được xét.`, label: 'Khôi phục' });
  if (!yes) return;
  await runToast('restore', { url: `/api/recruit/candidates/${x.value.id}/restore`, ok: 'Đã khôi phục hồ sơ', fail: 'Chưa khôi phục được hồ sơ' });
}

async function edit() {
  // Biểu mẫu sửa cần danh sách vị trí của đúng đợt chứa hồ sơ này.
  if (rc.selectedId !== x.value.campaign_id) await rc.selectCampaign(x.value.campaign_id);
  rc.ui.candidateForm.candidate = x.value;
  rc.ui.candidateForm.open = true;
}

function openReject() {
  formError.value = '';
  rejectForm.reason_id = null;
  rejectForm.note = '';
  rejectOpen.value = true;
}
async function submitReject() {
  formError.value = '';
  if (!rejectForm.reason_id) { formError.value = 'Vui lòng chọn lý do loại.'; return; }
  const r = await run('reject', {
    url: `/api/recruit/candidates/${x.value.id}/reject`,
    body: { reason_id: rejectForm.reason_id, note: (rejectForm.note || '').trim() },
    ok: 'Đã loại hồ sơ', fail: 'Chưa loại được hồ sơ'
  });
  if (r.error) { formError.value = r.message; return; }
  rejectOpen.value = false;
  if (r.ok) await rc.refresh();
}

function openResult(r) {
  formError.value = '';
  resultForm.score = r.scoring === 'direct' && r.result ? Number(r.result.score) : null;
  resultForm.passed = r.scoring === 'pass_fail' && r.result ? !!r.result.passed : null;
  resultForm.note = r.result?.note || '';
  resultRound.value = r;
}
async function submitResult() {
  const r = resultRound.value;
  formError.value = '';
  const body = { note: (resultForm.note || '').trim() };
  if (r.scoring === 'direct') {
    if (resultForm.score === null || resultForm.score === undefined) { formError.value = 'Vui lòng nhập điểm.'; return; }
    body.score = Math.round(Number(resultForm.score) * 100) / 100;
  } else {
    if (resultForm.passed === null) { formError.value = 'Vui lòng chọn đạt hoặc không đạt.'; return; }
    body.passed = resultForm.passed;
  }
  const res = await run('result', {
    method: 'put',
    url: `/api/recruit/candidates/${x.value.id}/rounds/${r.id}/result`,
    body,
    ok: (d) => `Đã ghi kết quả vòng: ${d?.passed ? 'đạt' : 'không đạt'}`,
    fail: 'Chưa ghi được kết quả vòng'
  });
  if (res.error) { formError.value = res.message; return; }
  resultRound.value = null;
  if (res.ok) await rc.refresh();
}

async function reopenSheet(s) {
  const yes = await rc.confirm({ title: 'Trả lại phiếu chấm?', message: `Phiếu của ${s.grader_name || 'người chấm'} sẽ trở về trạng thái nháp để chấm lại; người chấm nhận được thông báo.`, label: 'Trả lại phiếu' });
  if (!yes) return;
  await runToast(`reopen-${s.id}`, { url: `/api/recruit/scores/${s.id}/reopen`, ok: 'Đã trả lại phiếu chấm', fail: 'Chưa trả lại được phiếu' });
}

async function handleMore(key) {
  const cand = x.value;
  if (key === 'delete') {
    const yes = await rc.confirm({ title: 'Xóa hồ sơ ứng viên?', message: `Hồ sơ “${cand.full_name}” sẽ bị xóa khỏi đợt. Chỉ dùng khi nhập nhầm; ứng viên không đạt thì dùng “Loại hồ sơ”.`, label: 'Xóa hồ sơ', variant: 'danger' });
    if (!yes) return;
    const r = await run('delete', { method: 'del', url: `/api/recruit/candidates/${cand.id}`, ok: 'Đã xóa hồ sơ ứng viên', fail: 'Chưa xóa được hồ sơ' });
    rc.toastError(r);
    if (r.error) return;
    rc.ui.candidateId = null;
    if (r.ok) await rc.refresh();
  } else if (key === 'decide-passed' || key === 'decide-not_passed') {
    const result = key === 'decide-passed' ? 'passed' : 'not_passed';
    const yes = await rc.confirm({
      title: `Quyết định ${result === 'passed' ? 'trúng tuyển' : 'không trúng tuyển'} cho ứng viên đồng điểm?`,
      message: `${cand.full_name}: người đứng đầu quyết định kết quả khi đồng tổng điểm và điểm vòng cuối.`,
      label: 'Ghi quyết định',
      reason: { label: 'Căn cứ quyết định', required: true, maxlength: 1000 }
    });
    if (!yes) return;
    await runToast('decide', { url: `/api/recruit/candidates/${cand.id}/decide`, body: { result, note: yes.reason }, ok: 'Đã ghi quyết định kết quả', fail: 'Chưa ghi được quyết định' });
  }
}
</script>
