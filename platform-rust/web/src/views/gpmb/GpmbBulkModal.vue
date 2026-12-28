<template>
  <BaseModal :open="open" :title="`Thao tác hàng loạt (${ids.length} hồ sơ)`" width="520px" @close="$emit('close')">
    <form class="bk" @submit.prevent="submit">
      <label class="bk-f">
        <span>Tổ phụ trách</span>
        <NSelect v-model:value="team" :options="teamOptions" />
      </label>
      <label class="bk-f">
        <span>Cán bộ phụ trách</span>
        <NSelect v-model:value="officer" :options="officerOptions" filterable />
      </label>
      <label class="bk-f">
        <span>Ghi nhận hoàn thành bước</span>
        <NSelect v-model:value="step" :options="stepOptions" filterable />
      </label>
      <label v-if="step !== KEEP" class="bk-f">
        <span>Ngày hoàn thành</span>
        <input v-model="doneDate" class="inp" type="date" :max="meta && meta.today" required />
      </label>
      <p class="faint">Mục để "Giữ nguyên" sẽ không đổi. Ngày đã ghi nhận trước đó không bị ghi đè. Hồ sơ ngoài phạm vi của bạn được bỏ qua.</p>
      <div class="bk-act">
        <BaseButton variant="ghost" type="button" @click="$emit('close')">Đóng</BaseButton>
        <BaseButton type="submit" :loading="busy" :disabled="!changed">Áp dụng</BaseButton>
      </div>
    </form>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { gpmbApi } from '@/api/gpmb';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { errText, stepLabel, todayLocal } from './gpmbShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  ids: { type: Array, required: true },
  meta: { type: Object, default: null },
  users: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'done']);

const KEEP = 'keep';
const toast = useToastStore();
const team = ref(KEEP);
const officer = ref(KEEP);
const step = ref(KEEP);
const doneDate = ref('');
const busy = ref(false);

const keep = { label: 'Giữ nguyên', value: KEEP };
const teamOptions = computed(() => [keep, { label: 'Bỏ phân Tổ', value: 0 }, ...((props.meta && props.meta.teams) || []).map((t) => ({ label: t.name, value: t.id }))]);
const officerOptions = computed(() => [keep, { label: 'Bỏ phân công', value: 0 }, ...props.users.map((u) => ({ label: u.full_name, value: u.id }))]);
const stepOptions = computed(() => [keep, ...((props.meta && props.meta.catalogs && props.meta.catalogs.steps) || []).map((x) => ({ label: stepLabel(x), value: x.code }))]);
const changed = computed(() => [team.value, officer.value, step.value].some((v) => v !== KEEP));

watch(
  () => props.open,
  (o) => {
    if (!o) return;
    team.value = officer.value = step.value = KEEP;
    doneDate.value = (props.meta && props.meta.today) || todayLocal();
  }
);

async function submit() {
  if (!changed.value || busy.value) return;
  const body = { ids: props.ids };
  if (team.value !== KEEP) body.team_dept_id = team.value || null;
  if (officer.value !== KEEP) body.officer_id = officer.value || null;
  if (step.value !== KEEP) body.step = { key: step.value, done_date: doneDate.value };
  busy.value = true;
  try {
    const res = await gpmbApi.bulk(body);
    const skipped = (res.skipped || []).length;
    toast.push(`Đã cập nhật ${res.done} hồ sơ${skipped ? `, bỏ qua ${skipped} hồ sơ ngoài phạm vi` : ''}`, skipped ? 'danger' : 'ok', 4500);
    emit('done');
  } catch (e) {
    toast.push(errText(e), 'danger', 4500);
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.bk {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.bk-f {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.bk-act {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
