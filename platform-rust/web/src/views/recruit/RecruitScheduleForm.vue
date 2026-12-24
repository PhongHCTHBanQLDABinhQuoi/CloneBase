<template>
  <BaseModal :open="rc.ui.scheduleForm" title="Lập lịch kiểm tra, phỏng vấn" width="640px" @close="close">
    <form id="rc-schedule-form" @submit.prevent="submit">
      <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>
      <div class="field-group">
        <label for="rc-sc-title">Nội dung *</label>
        <NInput v-model:value="form.title" maxlength="300" placeholder="VD: Phỏng vấn vị trí Chuyên viên quản lý dự án" :input-props="{ id: 'rc-sc-title', required: true }" />
      </div>
      <div class="field-group">
        <label for="rc-sc-round">Vòng</label>
        <NSelect v-model:value="form.round_id" :options="roundOptions" clearable placeholder="Không gắn với vòng nào" :input-props="{ id: 'rc-sc-round' }" />
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-sc-start">Bắt đầu *</label>
          <NInput v-model:value="form.start_at" placeholder="" :input-props="{ id: 'rc-sc-start', type: 'datetime-local', required: true }" />
        </div>
        <div class="field-group">
          <label for="rc-sc-end">Kết thúc</label>
          <NInput v-model:value="form.end_at" placeholder="" :input-props="{ id: 'rc-sc-end', type: 'datetime-local' }" />
        </div>
      </div>
      <div class="field-group">
        <label for="rc-sc-loc">Địa điểm</label>
        <NInput v-model:value="form.location" maxlength="300" placeholder="VD: Phòng họp Ban QLDA" :input-props="{ id: 'rc-sc-loc' }" />
      </div>
      <div class="field-group">
        <label for="rc-sc-graders">Người chấm (thành viên hội đồng của đợt)</label>
        <NSelect
          v-model:value="form.grader_ids"
          :options="graderOptions"
          multiple
          :placeholder="graderOptions.length ? 'Chọn người chấm' : 'Đợt chưa có hội đồng'"
          :disabled="!graderOptions.length"
          :input-props="{ id: 'rc-sc-graders' }"
        />
      </div>
      <div class="field-group">
        <label for="rc-sc-cands">Ứng viên dự</label>
        <NCheckbox v-if="form.round_id" v-model:checked="form.all_in_round" style="margin-bottom: 6px">
          Tự thêm tất cả ứng viên đang ở vòng đã chọn ({{ inRoundCount }} người)
        </NCheckbox>
        <NSelect
          v-if="!(form.round_id && form.all_in_round)"
          v-model:value="form.candidate_ids"
          :options="candidateOptions"
          multiple
          filterable
          :placeholder="candidateOptions.length ? 'Chọn ứng viên' : 'Đợt chưa có ứng viên đang xét'"
          :disabled="!candidateOptions.length"
          :input-props="{ id: 'rc-sc-cands' }"
        />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="rc-sc-note">Ghi chú cho hội đồng</label>
        <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="2000" placeholder="" :input-props="{ id: 'rc-sc-note' }" />
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="close">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-schedule-form" :loading="saving">Lập lịch</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const form = reactive({ title: '', round_id: null, start_at: '', end_at: '', location: '', grader_ids: [], all_in_round: true, candidate_ids: [], note: '' });
const error = ref('');
const saving = ref(false);

const rounds = computed(() => rc.ctx?.rounds || []);
const roundOptions = computed(() => rounds.value.map((r) => ({ value: r.id, label: r.name })));
const graderOptions = computed(() => (rc.ctx?.council || []).map((m) => ({ value: m.user_id, label: `${m.full_name} (${rc.labels.roles[m.role] || m.role})` })));
const activeCands = computed(() => (rc.cands?.items || []).filter((x) => x.status === 'active'));
const candidateOptions = computed(() => activeCands.value.map((x) => ({ value: x.id, label: `${x.full_name} (Vòng ${x.round_seq})` })));
const inRoundCount = computed(() => {
  const r = rounds.value.find((x) => x.id === form.round_id);
  return r ? activeCands.value.filter((x) => x.round_seq === r.seq).length : 0;
});

watch(() => rc.ui.scheduleForm, (open) => {
  if (!open) return;
  error.value = '';
  // Gợi ý vòng: vòng thấp nhất còn ứng viên đang xét mà không phải vòng xét hồ sơ.
  const seqs = new Set(activeCands.value.map((x) => x.round_seq));
  const guess = rounds.value.find((r) => seqs.has(r.seq) && r.kind !== 'screening') || null;
  Object.assign(form, { title: '', round_id: guess?.id ?? null, start_at: '', end_at: '', location: '', grader_ids: [], all_in_round: true, candidate_ids: [], note: '' });
});

function close() {
  rc.ui.scheduleForm = false;
}

async function submit() {
  error.value = '';
  const title = (form.title || '').trim();
  if (!title) { error.value = 'Vui lòng nhập nội dung lịch.'; return; }
  if (!form.start_at) { error.value = 'Vui lòng chọn thời gian bắt đầu.'; return; }
  if (form.end_at && form.end_at <= form.start_at) { error.value = 'Giờ kết thúc phải sau giờ bắt đầu.'; return; }
  const cid = rc.selectedId;
  if (!cid) return;
  const allInRound = !!(form.round_id && form.all_in_round);
  const body = {
    title,
    round_id: form.round_id || null,
    start_at: form.start_at,
    end_at: form.end_at || '',
    location: (form.location || '').trim(),
    note: (form.note || '').trim(),
    grader_ids: form.grader_ids,
    ...(allInRound ? { all_in_round: true } : { candidate_ids: form.candidate_ids })
  };
  saving.value = true;
  const r = await rc.mutate({ method: 'post', url: `/api/recruit/campaigns/${cid}/schedules`, body, ok: 'Đã lập lịch', fail: 'Chưa lập được lịch' });
  saving.value = false;
  if (r.error) { error.value = r.message; return; }
  close();
  if (r.ok) await rc.refresh();
}
</script>
