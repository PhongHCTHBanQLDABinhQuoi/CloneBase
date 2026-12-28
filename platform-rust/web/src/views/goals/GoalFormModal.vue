<template>
  <BaseModal :open="open" :title="goal ? 'Sửa mục tiêu' : 'Tạo mục tiêu'" width="720px" @close="$emit('close')">
    <form id="goal-form" class="gf" @submit.prevent="submit">
      <label class="gf-full">Tên mục tiêu *
        <NInput v-model:value="form.title" :maxlength="300" placeholder="Mục tiêu cần đạt trong kỳ" />
      </label>
      <label>Kỳ mục tiêu *
        <NSelect v-model:value="form.period_id" :options="periodOptions" placeholder="Chọn kỳ" />
      </label>
      <label>Cấp mục tiêu *
        <NSelect v-model:value="form.level" :options="levelOptions" />
      </label>
      <label v-if="form.level === 'dept'">Phòng *
        <NSelect v-model:value="form.department_id" :options="deptOptions" placeholder="Chọn phòng" />
      </label>
      <label>Người phụ trách *
        <UserSelect v-model="form.owner_id" :clearable="false" />
      </label>
      <label class="gf-full">Căn chỉnh vào mục tiêu cha
        <NSelect v-model:value="form.parent_id" :options="parentOptions" :loading="parentsLoading" filterable clearable placeholder="Không căn chỉnh (mục tiêu gốc)" />
        <span v-if="parentsError" class="gf-err">{{ parentsError }}</span>
      </label>
      <label class="gf-full">Mô tả, ý nghĩa
        <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" />
      </label>
      <label>Cách tính tiến độ
        <NSelect v-model:value="form.progress_mode" :options="toOptions(PROGRESS_MODE)" />
      </label>
      <label>Trọng số trong mục tiêu cha
        <NInputNumber v-model:value="form.weight" :min="0" :max="1000" />
      </label>
      <label>Nhắc check-in
        <NSelect v-model:value="form.checkin_freq" :options="toOptions(FREQ)" />
      </label>
      <label>Phạm vi xem
        <NSelect v-model:value="form.visibility" :options="toOptions(VISIBILITY)" />
      </label>
    </form>
    <p v-if="error" class="gf-err" role="alert">{{ error }}</p>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="submit">{{ goal ? 'Lưu' : 'Tạo mục tiêu' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { goalsApi } from '@/api/goals';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { FREQ, LEVEL, LEVEL_RANK, PROGRESS_MODE, VISIBILITY, toOptions } from './goalsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, required: true },
  goal: { type: Object, default: null },
  initial: { type: Object, default: () => ({}) }
});
const emit = defineEmits(['close', 'saved']);

const auth = useAuthStore();
const dir = useDirectoryStore();
const form = reactive({});
const saving = ref(false);
const error = ref('');
const parents = ref([]);
const parentsLoading = ref(false);
const parentsError = ref('');

const perms = computed(() => props.meta.perms || {});
const allowedDeptIds = computed(() =>
  perms.value.create_dept_ids === 'all' ? dir.depts.map((d) => Number(d.id)) : (perms.value.create_dept_ids || []).map(Number)
);
const levelOptions = computed(() => {
  const keys = [];
  if (perms.value.create_org || props.goal?.level === 'org') keys.push('org');
  if (perms.value.create_dept_ids === 'all' || allowedDeptIds.value.length || props.goal?.level === 'dept') keys.push('dept');
  keys.push('personal');
  return keys.map((value) => ({ value, label: LEVEL[value].label }));
});
const deptOptions = computed(() =>
  dir.depts
    .filter((d) => allowedDeptIds.value.includes(Number(d.id)) || Number(d.id) === Number(props.goal?.department_id))
    .map((d) => ({ value: Number(d.id), label: d.name }))
);
const periodOptions = computed(() =>
  (props.meta.periods || [])
    .filter((p) => p.id === props.goal?.period_id || (!p.tree_locked && (p.status === 'open' || perms.value.manage)))
    .map((p) => ({ value: p.id, label: p.status === 'closed' ? `${p.name} (đã đóng)` : p.name }))
);

const parentOptions = computed(() => {
  const self = props.goal?.id;
  const excluded = new Set(self ? [self] : []);
  let grew = !!self;
  while (grew) {
    grew = false;
    for (const g of parents.value) {
      if (g.parent_id && excluded.has(g.parent_id) && !excluded.has(g.id)) {
        excluded.add(g.id);
        grew = true;
      }
    }
  }
  // Xếp theo cây và thụt lề theo độ sâu để thấy mục tiêu nào nằm dưới mục tiêu nào.
  const byId = new Map(parents.value.map((g) => [g.id, g]));
  const path = (g) => { const p = []; for (let x = g, n = 0; x && n < 12; x = byId.get(x.parent_id), n += 1) p.unshift(x.id); return p; };
  const ordered = parents.value.map((g) => ({ g, p: path(g) })).sort((a, b) => {
    for (let i = 0; i < Math.min(a.p.length, b.p.length); i += 1) if (a.p[i] !== b.p[i]) return a.p[i] - b.p[i];
    return a.p.length - b.p.length;
  });
  const depth = new Map(ordered.map((x) => [x.g.id, x.p.length - 1]));
  const out = ordered.map((x) => x.g)
    .filter((g) => !excluded.has(g.id) && g.status !== 'cancelled' && LEVEL_RANK[g.level] <= LEVEL_RANK[form.level])
    .map((g) => ({ value: g.id, label: `${'\u2003'.repeat(depth.get(g.id))}${depth.get(g.id) ? '└ ' : ''}${g.period_name}: ${LEVEL[g.level]?.label || g.level}, ${g.title}` }));
  const current = form.parent_id;
  if (current && !out.some((o) => o.value === current)) {
    const a = (props.goal?.ancestors || []).find((x) => x.id === current) || (props.initial.parent?.id === current ? props.initial.parent : null);
    out.unshift({ value: current, label: a ? a.title : `Mục tiêu #${current}` });
  }
  return out;
});

async function loadParents() {
  parentsLoading.value = true;
  parentsError.value = '';
  try {
    const res = await goalsApi.list({ period_id: 'all' });
    parents.value = res?.rows || [];
  } catch (e) {
    parentsError.value = `Không tải được danh sách mục tiêu cha: ${e.message}`;
  } finally {
    parentsLoading.value = false;
  }
}

function reset() {
  error.value = '';
  const g = props.goal;
  const me = Number(auth.user?.id) || null;
  const myDept = Number(dir.user(me)?.department_id) || null;
  const periodId = props.initial.period_id || props.meta.current_period_id;
  Object.assign(form, {
    title: g?.title || '',
    period_id: g?.period_id ?? (periodOptions.value.some((p) => p.value === periodId) ? periodId : periodOptions.value[0]?.value ?? null),
    level: g?.level || props.initial.level || 'personal',
    department_id: g?.department_id ?? (allowedDeptIds.value.includes(myDept) ? myDept : null),
    owner_id: g?.owner_id ?? me,
    parent_id: g ? g.parent_id ?? null : props.initial.parent?.id ?? null,
    description: g?.description || '',
    progress_mode: g?.progress_mode || 'auto',
    weight: g?.weight ?? 1,
    checkin_freq: g?.checkin_freq || 'weekly',
    visibility: g?.visibility || 'public'
  });
}

watch(() => props.open, async (v) => {
  if (!v) return;
  parents.value = [];
  await dir.load();
  reset();
  loadParents();
});

async function submit() {
  if (saving.value) return;
  error.value = '';
  if (!form.title.trim()) return void (error.value = 'Vui lòng nhập tên mục tiêu.');
  if (!form.period_id) return void (error.value = 'Chưa có kỳ mục tiêu phù hợp.');
  if (form.level === 'dept' && !form.department_id) return void (error.value = 'Vui lòng chọn phòng.');
  if (!form.owner_id) return void (error.value = 'Vui lòng chọn người phụ trách.');
  const body = {
    ...form,
    title: form.title.trim(),
    department_id: form.level === 'dept' ? form.department_id : null,
    weight: form.weight ?? 1
  };
  saving.value = true;
  try {
    if (props.goal) {
      await goalsApi.update(props.goal.id, body);
      emit('saved', props.goal.id);
    } else {
      const res = await goalsApi.create(body);
      emit('saved', res?.id);
    }
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.gf { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.gf label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); }
.gf-full { grid-column: 1 / -1; }
.gf-err { color: var(--danger); font-size: 13px; }
@media (max-width: 620px) { .gf { grid-template-columns: 1fr; } }
</style>
