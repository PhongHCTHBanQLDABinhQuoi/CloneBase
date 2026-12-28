<template>
  <BaseModal :open="true" :title="item ? 'Sửa vi phạm' : 'Ghi nhận vi phạm'" width="680px" @close="$emit('close')">
    <div class="kpi-form">
      <label v-if="!item" class="kpi-wide">Lọc theo phòng<DeptSelect v-model="deptId" /></label>
      <label class="kpi-wide">Người vi phạm<UserSelect v-model="f.user_id" :department-id="deptId" :disabled="!!item" /></label>
      <label>Ngày vi phạm<input v-model="f.date" type="date" :max="todayIso()" /></label>
      <label>Số lần<input v-model.number="f.times" type="number" min="1" max="31" /></label>
      <p v-if="formError" class="kpi-wide kpi-warn">{{ formError }}</p>
      <p v-else-if="formOf" class="kpi-wide faint">{{ formOf.form_name }}</p>
      <label class="kpi-wide">Hành vi
        <select v-model="f.code" :disabled="!formOf">
          <option value="">{{ formOf ? 'Chọn hành vi' : 'Chọn người và ngày trước' }}</option>
          <option v-for="c in codes" :key="c.code" :value="c.code">{{ c.label }} [{{ codeNote(c) }}]</option>
        </select>
      </label>
      <label v-if="cat?.choose" class="kpi-wide">Tiêu chí bị trừ
        <select v-model="f.criterion_key"><option value="">Chọn tiêu chí</option><option v-for="c in criteria" :key="c.key" :value="c.key">{{ c.no }}. {{ c.label }}</option></select>
      </label>
      <label v-if="cat && (cat.min || cat.code === 'khac')">Điểm trừ mỗi lần<input v-model.number="f.points" type="number" min="0" step="0.5" /></label>
      <label class="kpi-wide">Mô tả<textarea v-model="f.description" rows="3" /></label>
      <label v-if="!item" class="kpi-wide">Tệp minh chứng<input type="file" multiple @change="pickFiles" /><span v-if="files.length" class="faint">{{ files.map((x) => x.original_name || x.name).join(', ') }}</span></label>
      <label class="kpi-check"><input v-model="f.criticism" type="checkbox" /> Có văn bản phê bình</label>
      <label class="kpi-check"><input v-model="f.reminder" type="checkbox" /> Nhắc nhở</label>
      <template v-if="canDecide">
        <label class="kpi-check"><input v-model="f.demote" type="checkbox" /> Hạ 01 bậc xếp loại</label>
        <label class="kpi-check"><input v-model="f.discipline" type="checkbox" /> Kỷ luật / khởi tố / tạm giữ</label>
        <label class="kpi-check"><input v-model="f.excused" type="checkbox" /> Không trừ điểm (khách quan)</label>
        <label v-if="f.excused" class="kpi-wide">Căn cứ không trừ điểm<input v-model="f.excuse_note" type="text" /></label>
      </template>
    </div>
    <template #footer>
      <BaseButton variant="secondary" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="!formOf || !f.code" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { api } from '@/api/client';
import { kpiApi } from '@/api/kpi';
import { todayIso } from '@/utils/format';
import { num, useRun } from './kpiShared';

const props = defineProps({ item: { type: Object, default: null }, catalog: { type: Array, default: () => [] }, canDecide: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useRun();
const it = props.item || {};
const f = reactive({
  user_id: it.user_id || null, date: it.date || todayIso(), code: it.code || '', criterion_key: it.criterion_key || '', points: it.points ?? null,
  times: it.times || 1, description: it.description || '', criticism: !!it.criticism, reminder: !!it.reminder,
  demote: !!it.demote, discipline: !!it.discipline, excused: !!it.excused, excuse_note: it.excuse_note || ''
});
const deptId = ref(null);
const files = ref([]);
async function pickFiles(e) {
  if (!e.target.files?.length) return;
  try { files.value = files.value.concat((await api.upload(e.target.files)) || []); }
  catch (err) { formError.value = err.message; }
  e.target.value = '';
}
const formOf = ref(null);
const formError = ref('');
let seq = 0;

watch(() => [f.user_id, f.date], async () => {
  const mine = ++seq;
  formOf.value = null;
  formError.value = '';
  if (!f.user_id || !f.date) return;
  try {
    const r = await kpiApi.formOf({ user_id: f.user_id, date: f.date });
    if (mine !== seq) return;
    if (r.can_record) formOf.value = r;
    else formError.value = 'Bạn không được ghi vi phạm cho người này.';
  } catch (e) {
    if (mine === seq) formError.value = e.message;
  }
}, { immediate: true });

function codeNote(c) {
  const main = c.noCriterion ? 'xếp loại Không hoàn thành'
    : c.points === 'full' ? 'trừ toàn bộ điểm tiêu chí'
      : c.code === 'khac' ? 'Giám đốc quyết định'
        : c.min ? `tối thiểu ${num(c.points)}đ` : `${num(c.points)}đ/lần`;
  return c.p1B != null ? `${main}; Mẫu 1B: ${num(c.p1B)}đ/lần` : main;
}
const codes = computed(() => props.catalog.filter((c) => formOf.value?.codes.includes(c.code)));
const cat = computed(() => props.catalog.find((c) => c.code === f.code) || null);
const criteria = computed(() => (formOf.value?.criteria || []).filter((c) => cat.value?.choose === '*' || c.group === cat.value?.choose));

watch(() => f.code, () => {
  f.criterion_key = '';
  f.points = null;
  f.criticism = !!cat.value?.criticism;
  f.reminder = !!cat.value?.reminder;
  f.discipline = !!cat.value?.discipline;
});

async function save() {
  const body = { user_id: f.user_id, date: f.date, code: f.code, times: f.times, description: f.description, criticism: f.criticism, reminder: f.reminder };
  if (cat.value?.choose) body.criterion_key = f.criterion_key;
  if (typeof f.points === 'number' && (cat.value?.min || f.code === 'khac')) body.points = f.points;
  if (!props.item && files.value.length) body.file_ids = files.value.map((x) => x.id);
  if (props.canDecide) Object.assign(body, { demote: f.demote, discipline: f.discipline, excused: f.excused, excuse_note: f.excuse_note });
  if (await run(() => (props.item ? kpiApi.updateViolation(props.item.id, body) : kpiApi.createViolation(body)), 'Đã lưu vào sổ vi phạm.')) emit('saved');
}
</script>
