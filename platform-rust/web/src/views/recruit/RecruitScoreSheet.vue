<template>
  <BaseModal :open="st.open" :title="data ? `Phiếu chấm: ${data.candidate.full_name}` : 'Phiếu chấm'" width="620px" @close="close">
    <SkeletonBlock v-if="loading" :count="4" :height="40" />
    <div v-else-if="loadError" class="error-banner" role="alert">
      <span>{{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>
    <form v-else-if="data" id="rc-sheet-form" @submit.prevent="save(false)">
      <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>
      <div class="faint" style="margin-bottom: 10px">
        {{ data.round.name }} · {{ data.candidate.position_name || '—' }} · Điểm đạt từ {{ fmtNum(data.round.pass_score) }}/{{ fmtNum(data.round.max_score) }}
      </div>
      <div v-if="!data.can_score" class="info-banner" role="status">
        <AppIcon name="alert" :size="16" />
        <span>{{ lockedReason }}</span>
      </div>
      <EmptyState v-if="!data.criteria.length" icon="list" title="Vòng chưa có tiêu chí chấm" description="Người quản lý tuyển dụng cần cấu hình tiêu chí trước khi hội đồng chấm." />
      <template v-else>
        <div v-for="c in data.criteria" :key="c.id" class="rc-score-row">
          <label :for="`rc-sh-${c.id}`">
            <span class="rc-cell-primary">{{ c.name }}</span>
            <span class="faint" style="display: block">Tối đa {{ fmtNum(c.max_score) }} điểm<template v-if="c.description"> · {{ c.description }}</template></span>
          </label>
          <NInputNumber
            v-model:value="items[c.id]"
            :min="0"
            :max="c.max_score"
            :show-button="false"
            :disabled="!data.can_score"
            placeholder="Điểm"
            :input-props="{ id: `rc-sh-${c.id}` }"
          />
        </div>
        <div class="rc-score-total">
          <span>Tổng điểm</span>
          <span class="tabular">{{ fmtNum(total) }} / {{ fmtNum(data.round.max_score) }}</span>
        </div>
        <div class="field-group" style="margin: 10px 0 0">
          <label for="rc-sh-comment">Nhận xét</label>
          <NInput
            v-model:value="comment"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 5 }"
            maxlength="2000"
            :disabled="!data.can_score"
            placeholder=""
            :input-props="{ id: 'rc-sh-comment' }"
          />
        </div>
      </template>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="close">Đóng</BaseButton>
      <template v-if="data && data.can_score && data.criteria.length">
        <BaseButton variant="secondary" :loading="saving" @click="save(false)">Lưu nháp</BaseButton>
        <BaseButton :loading="saving" @click="save(true)">
          <AppIcon name="check" :size="15" />
          <span>Nộp phiếu</span>
        </BaseButton>
      </template>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput, NInputNumber } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import { errText, fmtNum } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const st = rc.ui.sheet;

const data = ref(null);
const loading = ref(false);
const loadError = ref('');
const error = ref('');
const saving = ref(false);
const items = reactive({});
const comment = ref('');

const url = computed(() => `/api/recruit/candidates/${st.candidateId}/rounds/${st.roundId}/sheet`);
const round2 = (v) => Math.round(Number(v) * 100) / 100;
const total = computed(() => round2((data.value?.criteria || []).reduce((s, c) => s + (Number(items[c.id]) || 0), 0)));
const lockedReason = computed(() => {
  if (data.value?.sheet?.status === 'submitted') return 'Phiếu đã nộp. Đề nghị thư ký hội đồng trả lại phiếu nếu cần sửa.';
  if (data.value?.candidate?.status !== 'active') return 'Ứng viên đã bị loại nên không chấm tiếp được.';
  return 'Bạn chỉ xem được phiếu này: chỉ thành viên hội đồng của đợt chấm điểm khi đợt đang nhận hồ sơ hoặc đang xét chọn.';
});

async function load() {
  loading.value = true;
  loadError.value = '';
  error.value = '';
  data.value = null;
  try {
    const d = await rc.get(url.value);
    for (const k of Object.keys(items)) delete items[k];
    for (const c of d.criteria || []) {
      const v = d.sheet?.items?.[c.id];
      items[c.id] = v === undefined || v === null ? null : Number(v);
    }
    comment.value = d.sheet?.comment || '';
    data.value = d;
  } catch (e) {
    loadError.value = errText(e, 'Không tải được phiếu chấm');
  } finally {
    loading.value = false;
  }
}

watch(() => st.open, (open) => {
  if (open) load();
});

function close() {
  st.open = false;
}

async function save(submit) {
  if (!data.value) return;
  error.value = '';
  const filled = {};
  for (const c of data.value.criteria) {
    const v = items[c.id];
    if (v !== null && v !== undefined && v !== '') filled[c.id] = round2(v);
  }
  if (submit) {
    if (Object.keys(filled).length < data.value.criteria.length) { error.value = 'Chấm đủ tất cả tiêu chí trước khi nộp phiếu.'; return; }
    const yes = await rc.confirm({
      title: 'Nộp phiếu chấm?',
      message: `Tổng điểm ${fmtNum(total.value)}/${fmtNum(data.value.round.max_score)}. Sau khi nộp, bạn không tự sửa được phiếu; chỉ thư ký hội đồng trả lại phiếu mới chấm lại được.`,
      label: 'Nộp phiếu'
    });
    if (!yes) return;
  }
  saving.value = true;
  const r = await rc.mutate({
    method: 'put',
    url: url.value,
    body: { items: filled, comment: (comment.value || '').trim(), ...(submit ? { submit: true } : {}) },
    ok: (d) => (d?.status === 'submitted' ? `Đã nộp phiếu chấm: ${fmtNum(d.total)} điểm` : `Đã lưu nháp: ${fmtNum(d?.total)} điểm`),
    fail: 'Chưa lưu được phiếu chấm'
  });
  saving.value = false;
  if (r.error) { error.value = r.message; return; }
  close();
  if (r.ok) await rc.refresh();
}
</script>
