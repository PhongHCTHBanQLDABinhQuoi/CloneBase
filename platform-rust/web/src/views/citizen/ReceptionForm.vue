<template>
  <BaseModal :open="open" :title="reception ? `Sửa lượt tiếp ${reception.code || ''}` : 'Vào sổ tiếp công dân'" width="760px" @close="$emit('close')">
    <form id="ct-reception-form" novalidate @submit.prevent="submit">
      <div class="rf-sec">Buổi tiếp</div>
      <div class="field-row">
        <div class="field-group">
          <label for="rf-at">Thời gian tiếp *</label>
          <NInput v-model:value="f.received_at" placeholder="" :input-props="{ id: 'rf-at', type: 'datetime-local' }" />
        </div>
        <div class="field-group">
          <label for="rf-kind">Hình thức tiếp *</label>
          <NSelect v-model:value="f.kind" :options="kindOpts" :input-props="{ id: 'rf-kind' }" />
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rf-receiver">Người tiếp *</label>
          <NSelect v-model:value="f.receiver_id" :options="userOptions" filterable placeholder="Chọn người tiếp" :input-props="{ id: 'rf-receiver' }" />
        </div>
        <div v-if="f.kind !== 'regular'" class="field-group">
          <label for="rf-host">Lãnh đạo chủ trì</label>
          <NSelect v-model:value="f.host_id" :options="userOptions" filterable clearable placeholder="Không có" :input-props="{ id: 'rf-host' }" />
        </div>
      </div>
      <div class="field-group">
        <label for="rf-co">Người cùng tiếp</label>
        <NSelect v-model:value="f.co_receivers" :options="userOptions" multiple filterable clearable placeholder="Không có" :input-props="{ id: 'rf-co' }" />
      </div>
      <div v-if="scheduleOpts.length" class="field-group">
        <label for="rf-sched">Theo lịch tiếp</label>
        <NSelect v-model:value="f.schedule_id" :options="scheduleOpts" clearable placeholder="Không theo lịch" :input-props="{ id: 'rf-sched' }" />
      </div>

      <div class="rf-sec">Công dân</div>
      <div v-if="hidden" class="rf-note warn">
        <AppIcon name="shield" :size="15" />
        <span>Danh tính công dân được giữ bí mật; bạn không xem, không sửa được thông tin này.</span>
      </div>
      <template v-else>
        <div class="field-row">
          <div class="field-group">
            <label for="rf-name">Họ và tên</label>
            <NInput v-model:value="f.full_name" :maxlength="200" placeholder="Họ tên công dân (hoặc trưởng đoàn)" :input-props="{ id: 'rf-name', autocomplete: 'off' }" />
          </div>
          <div class="field-group">
            <label for="rf-cccd">Số CCCD, giấy tờ tùy thân</label>
            <NInput v-model:value="f.id_number" :maxlength="20" placeholder="" :input-props="{ id: 'rf-cccd', autocomplete: 'off' }" />
            <div v-if="String(f.id_number || '').includes('*')" class="faint">Số đang được che: để nguyên nếu không đổi.</div>
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="rf-addr">Địa chỉ</label>
            <NInput v-model:value="f.address" :maxlength="500" placeholder="" :input-props="{ id: 'rf-addr', autocomplete: 'off' }" />
          </div>
          <div class="field-group">
            <label for="rf-phone">Số điện thoại</label>
            <NInput v-model:value="f.phone" :maxlength="30" placeholder="" :input-props="{ id: 'rf-phone', autocomplete: 'off' }" />
          </div>
        </div>
      </template>
      <div class="field-row">
        <div class="field-group">
          <NCheckbox v-model:checked="f.is_group">Đoàn đông người (nhiều người cùng đến về một nội dung)</NCheckbox>
        </div>
        <div v-if="f.is_group" class="field-group">
          <label for="rf-gsize">Số người trong đoàn *</label>
          <NInputNumber v-model:value="f.group_size" :min="2" :max="100000" :show-button="false" placeholder="" :input-props="{ id: 'rf-gsize' }" />
        </div>
      </div>
      <template v-if="f.is_group && !hidden">
        <div class="faint" style="margin-bottom: 8px">Người đại diện: đoàn 5 đến 10 người cử 1 đến 2 người; trên 10 người không quá 5 người.</div>
        <div v-if="repsMasked" class="rf-note warn">
          <AppIcon name="shield" :size="15" />
          <span>Số CCCD của người đại diện đang được che theo quyền của bạn nên danh sách người đại diện được giữ nguyên, không sửa tại đây.</span>
        </div>
        <PeopleEditor v-else v-model="reps" add-label="Thêm người đại diện" id-prefix="rf-rep" />
      </template>

      <div class="rf-sec">Nội dung, hướng xử lý</div>
      <div class="field-row">
        <div class="field-group">
          <label for="rf-cat">Phân loại nội dung *</label>
          <NSelect v-model:value="f.category" :options="catOpts" :input-props="{ id: 'rf-cat' }" />
        </div>
        <div class="field-group">
          <label for="rf-field">Lĩnh vực</label>
          <NSelect v-model:value="f.field" :options="fieldOpts" clearable placeholder="Chọn lĩnh vực" :input-props="{ id: 'rf-field' }" />
        </div>
      </div>
      <ProjectField id="rf-proj" v-model:project-ref="f.project_ref" v-model:name="f.project_name" />
      <div class="field-group">
        <NCheckbox v-if="f.category !== 'to_cao'" v-model:checked="f.confidential">Công dân yêu cầu giữ bí mật danh tính</NCheckbox>
        <div v-else class="faint">Nội dung tố cáo luôn được giữ bí mật danh tính người tố cáo.</div>
      </div>
      <div class="field-group">
        <label for="rf-content">Nội dung công dân trình bày *</label>
        <NInput v-model:value="f.content" type="textarea" :autosize="{ minRows: 4, maxRows: 10 }" placeholder="" :input-props="{ id: 'rf-content' }" />
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rf-result">Hướng xử lý *</label>
          <NSelect v-model:value="f.result" :options="resultOpts" :input-props="{ id: 'rf-result' }" />
        </div>
        <div v-if="f.result === 'refused'" class="field-group">
          <label for="rf-refuse">Lý do từ chối tiếp *</label>
          <NSelect v-model:value="f.refuse_reason" :options="refuseOpts" placeholder="Chọn lý do" :input-props="{ id: 'rf-refuse' }" />
        </div>
        <div v-else-if="['forwarded', 'guided'].includes(f.result)" class="field-group">
          <label for="rf-toorg">Cơ quan có thẩm quyền (hướng dẫn đến)</label>
          <NInput v-model:value="f.to_org" :maxlength="300" placeholder="" :input-props="{ id: 'rf-toorg' }" />
        </div>
      </div>
      <div class="field-group">
        <label for="rf-rnote">Nội dung hướng dẫn, trả lời, ý kiến chỉ đạo</label>
        <NInput v-model:value="f.result_note" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" :maxlength="5000" placeholder="" :input-props="{ id: 'rf-rnote' }" />
      </div>

      <div v-if="error" class="error-banner" role="alert" style="margin-top: 6px"><span>{{ error }}</span></div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton type="submit" form="ct-reception-form" :loading="saving">{{ reception ? 'Lưu thay đổi' : 'Vào sổ tiếp công dân' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
// Biểu mẫu vào sổ / sửa lượt tiếp công dân. Dữ liệu công dân chỉ gửi trong thân POST/PUT.
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PeopleEditor from './PeopleEditor.vue';
import ProjectField from './ProjectField.vue';
import { nowLocalInput, optsOf, personBody, personRow } from './shared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null },
  reception: { type: Object, default: null }, // chi tiết lượt tiếp khi sửa
  userOptions: { type: Array, default: () => [] },
  preset: { type: Object, default: null } // điền sẵn khi vào sổ theo một buổi lịch tiếp
});
const emit = defineEmits(['close', 'saved']);

const auth = useAuthStore();
const toast = useToastStore();

const f = reactive({});
const reps = ref([]);
const schedules = ref([]);
const error = ref('');
const saving = ref(false);

const hidden = computed(() => !!props.reception?.identity_hidden);
// Người đại diện có số CCCD đang che: không gửi lại danh sách (tránh ghi đè số thật bằng số đã che).
const repsMasked = computed(() => (props.reception?.representatives || []).some((x) => String(x?.id_number || '').includes('*')));
const lb = computed(() => props.meta?.labels || {});
const kindOpts = computed(() => optsOf(lb.value.reception_kind));
const catOpts = computed(() => optsOf(lb.value.reception_category));
const resultOpts = computed(() => optsOf(lb.value.reception_result));
const refuseOpts = computed(() => optsOf(lb.value.refuse_reason));
const fieldOpts = computed(() => (props.meta?.fields || []).map((x) => ({ value: x, label: x })));
const scheduleOpts = computed(() => schedules.value.map((s) => ({ value: s.id, label: `${s.start_time}–${s.end_time} · ${s.title || ''}` })));

function reset() {
  const x = props.reception;
  const pre = x ? {} : (props.preset || {});
  Object.assign(f, {
    received_at: pre.received_at ? String(pre.received_at).replace(' ', 'T').slice(0, 16) : x?.received_at ? String(x.received_at).replace(' ', 'T').slice(0, 16) : nowLocalInput(),
    kind: x?.kind || pre.kind || 'regular',
    schedule_id: x?.schedule_id ?? pre.schedule_id ?? null,
    receiver_id: x?.receiver_id ?? (auth.user?.id ?? null),
    host_id: x?.host_id ?? pre.host_id ?? null,
    co_receivers: [...(x?.co_receivers || [])],
    project_ref: x?.project_ref || null,
    project_name: x?.project_name || '',
    full_name: hidden.value ? '' : (x?.full_name || ''),
    id_number: hidden.value ? '' : (x?.id_number || ''),
    address: hidden.value ? '' : (x?.address || ''),
    phone: hidden.value ? '' : (x?.phone || ''),
    is_group: !!x?.is_group,
    group_size: x?.group_size ?? null,
    category: x?.category || 'kien_nghi',
    field: x?.field || null,
    confidential: !!x?.confidential,
    content: x?.content || '',
    result: x?.result || 'guided',
    refuse_reason: x?.refuse_reason || null,
    to_org: x?.to_org || '',
    result_note: x?.result_note || ''
  });
  reps.value = hidden.value ? [] : (x?.representatives || []).map(personRow);
  error.value = '';
  loadSchedules();
}
watch(() => props.open, (o) => { if (o) reset(); });

// Lịch tiếp trong ngày (tham số chỉ là ngày).
async function loadSchedules() {
  const day = String(f.received_at || '').slice(0, 10);
  if (day.length !== 10) {
    schedules.value = [];
    return;
  }
  try {
    const qs = new URLSearchParams({ from: day, to: day });
    const res = await api.get(`/api/citizen/schedules?${qs.toString()}`);
    schedules.value = Array.isArray(res?.items) ? res.items.filter((s) => s.status !== 'cancelled' || s.id === f.schedule_id) : [];
  } catch {
    schedules.value = [];
  }
  if (f.schedule_id && !schedules.value.some((s) => s.id === f.schedule_id)) f.schedule_id = null;
}
watch(() => String(f.received_at || '').slice(0, 10), (d, old) => { if (props.open && d !== old) loadSchedules(); });

function repsBody() {
  return reps.value.map((x) => personBody(x, false)).filter((x) => x.full_name);
}

function validate() {
  if (!f.received_at) return 'Nhập thời gian tiếp';
  if (!f.kind) return 'Chọn hình thức tiếp';
  if (!f.receiver_id) return 'Chọn người tiếp';
  if (!f.category) return 'Chọn phân loại nội dung';
  if (!(f.content || '').trim()) return 'Nhập nội dung công dân trình bày';
  if (!f.result) return 'Chọn hướng xử lý';
  if (f.result === 'refused' && !f.refuse_reason) return 'Chọn lý do từ chối tiếp';
  if (f.is_group && !(Number(f.group_size) >= 2)) return 'Đoàn đông người phải có từ 02 người trở lên';
  if (!hidden.value) {
    const hasRep = f.is_group && (repsMasked.value || repsBody().length > 0);
    if (!(f.full_name || '').trim() && !hasRep && f.result !== 'refused') return 'Nhập họ tên công dân hoặc người đại diện';
    const idn = String(f.id_number || '').trim();
    if (idn && !/^[0-9A-Za-z*]+$/.test(idn)) return 'Số CCCD chỉ gồm chữ số, chữ cái';
  }
  return '';
}

async function submit() {
  error.value = validate();
  if (error.value) return;
  const x = props.reception;
  const body = {
    received_at: `${String(f.received_at).replace('T', ' ').slice(0, 16)}:00`,
    kind: f.kind,
    schedule_id: f.schedule_id || null,
    receiver_id: f.receiver_id,
    host_id: f.kind !== 'regular' ? f.host_id || null : null,
    co_receivers: f.co_receivers,
    is_group: !!f.is_group,
    group_size: f.is_group ? f.group_size : null,
    category: f.category,
    field: f.field || null,
    confidential: f.category === 'to_cao' ? true : !!f.confidential,
    content: (f.content || '').trim(),
    result: f.result,
    refuse_reason: f.result === 'refused' ? f.refuse_reason : null,
    to_org: ['forwarded', 'guided'].includes(f.result) ? (f.to_org || '').trim() || null : null,
    result_note: (f.result_note || '').trim() || null
  };
  // Chỉ gửi liên kết dự án khi tạo mới hoặc có thay đổi (dự án đã xóa không làm hỏng lần lưu khác).
  if (!x || (f.project_ref || null) !== (x.project_ref || null) || (f.project_name || '') !== (x.project_name || '')) {
    body.project_ref = f.project_ref || null;
    body.project_name = (f.project_name || '').trim() || null;
  }
  if (!hidden.value) {
    body.full_name = (f.full_name || '').trim();
    body.address = (f.address || '').trim() || null;
    body.phone = (f.phone || '').trim() || null;
    const idn = String(f.id_number || '').trim();
    // Số đang che (có dấu *) và không đổi: không gửi lại để máy chủ giữ nguyên số cũ.
    if (!idn.includes('*')) body.id_number = idn || null;
    if (!repsMasked.value) body.representatives = f.is_group ? repsBody() : [];
  }
  saving.value = true;
  try {
    const res = x ? await api.put(`/api/citizen/receptions/${x.id}`, body) : await api.post('/api/citizen/receptions', body);
    for (const w of res?.warnings || []) toast.push(w, 'default', 7000);
    toast.push(x ? 'Đã lưu lượt tiếp' : `Đã vào sổ tiếp công dân ${res?.code || ''}`, 'ok');
    emit('saved', { id: x ? x.id : res?.id });
  } catch (e) {
    error.value = e?.status === 403 ? (e?.message || 'Bạn không đủ quyền thực hiện thao tác này') : (e?.message || 'Không lưu được lượt tiếp');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.rf-sec {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
  margin: 6px 0 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.rf-sec:first-child {
  border-top: 0;
  padding-top: 0;
  margin-top: 0;
}
.rf-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 14px;
  border-radius: var(--r-sm);
  font-size: 13px;
  background: var(--warn-soft);
  border: 1px solid var(--warn-border);
  color: var(--warn);
}
</style>
