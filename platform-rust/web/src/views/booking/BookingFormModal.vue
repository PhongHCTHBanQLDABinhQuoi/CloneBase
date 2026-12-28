<template>
  <BaseModal :open="open" :title="booking ? 'Sửa lượt đặt' : 'Đặt lịch tài nguyên'" width="720px" @close="onClose">
    <StateView :state="loadState" :message="loadError" title="" icon="box" :rows="4" @retry="init">
      <form id="bk-form" @submit.prevent="submit">
        <BookingConflictHelp
          v-if="!isBatch && single && (conflicts?.any || conflictError)"
          :kind="single.kind" :resource-id="single.id" :start="f.start_at" :end="f.end_at" :exclude="booking?.id || null" :message="conflictError"
          @time="(s) => { f.start_at = s.start_at; f.end_at = s.end_at; }" @resource="(k) => (f.resource = k)"
        />
        <div class="field-group">
          <label>Tài nguyên *</label>
          <NSelect v-model:value="f.resource" filterable :options="resourceOptions" placeholder="Chọn xe, thiết bị hoặc phòng họp..." />
          <div v-if="selectedRules" class="faint bk-hint">Quy định: {{ selectedRules }}</div>
        </div>
        <div class="field-group">
          <label>Mục đích sử dụng *</label>
          <NInput v-model:value="f.title" :maxlength="300" placeholder="VD: Kiểm tra hiện trường dự án" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label>Bắt đầu *</label>
            <NDatePicker v-model:formatted-value="f.start_at" type="datetime" value-format="yyyy-MM-dd HH:mm:ss" format="dd/MM/yyyy HH:mm" style="width: 100%" />
          </div>
          <div class="field-group">
            <label>Kết thúc *</label>
            <NDatePicker v-model:formatted-value="f.end_at" type="datetime" value-format="yyyy-MM-dd HH:mm:ss" format="dd/MM/yyyy HH:mm" style="width: 100%" />
          </div>
        </div>

        <!-- Kiểm tra trùng lịch / xem trước nhiều lượt -->
        <div class="bk-avail" aria-live="polite">
          <span v-if="checking" class="faint">Đang kiểm tra lịch...</span>
          <span v-else-if="checkError" class="bk-bad">{{ checkError }}</span>
          <template v-else-if="preview">
            <div :class="preview.problems ? 'bk-warn' : 'bk-ok'">
              {{ preview.ok }} lượt đặt được<template v-if="preview.problems">, {{ preview.problems }} lượt không đặt được</template>
              <template v-if="preview.repeat_text"> ({{ preview.repeat_text }})</template>
            </div>
            <div class="bk-occ">
              <div v-for="(x, i) in preview.items.slice(0, 40)" :key="i" :class="{ 'bk-bad': !x.ok }">
                {{ x.resource_label }}: {{ fmtRange(x.start_at, x.end_at) }} — {{ x.ok ? (x.auto_approve ? 'xác nhận ngay' : 'chờ duyệt') : x.reason }}
              </div>
              <div v-if="preview.items.length > 40" class="faint">và {{ preview.items.length - 40 }} lượt khác</div>
            </div>
          </template>
          <template v-else-if="conflicts">
            <template v-if="conflicts.any">
              <div class="bk-bad">Trùng lịch:</div>
              <div v-for="(x, i) in conflicts.items" :key="i">
                {{ fmtRange(x.start_at, x.end_at) }}, {{ x.title }}<template v-if="x.by">, {{ x.by }}</template> ({{ x.status }})
              </div>
            </template>
            <span v-else class="bk-ok">Khung giờ còn trống</span>
          </template>
          <span v-else class="faint">{{ checkHint }}</span>
        </div>

        <template v-if="isCar">
          <div class="field-row">
            <div class="field-group">
              <label>Điểm đến *</label>
              <NInput v-model:value="f.destination" :maxlength="300" placeholder="Địa điểm công tác" />
            </div>
            <div class="field-group">
              <label>Điểm đón</label>
              <NInput v-model:value="f.pickup" :maxlength="300" placeholder="Mặc định: trụ sở Ban" />
            </div>
          </div>
          <div class="field-group">
            <label>Số người đi</label>
            <NInputNumber v-model:value="f.passengers" :min="1" :max="100" :precision="0" placeholder="Để trống: tính theo người đi cùng" style="width: 100%" />
          </div>
        </template>

        <div v-for="x in customFields" :key="x.id" class="field-group">
          <label :for="`bk-cf-${x.id}`">{{ x.label }}{{ x.required ? ' *' : '' }}<span v-if="customKinds > 1" class="faint"> ({{ KIND_LABELS[x.kind] }})</span></label>
          <select v-if="x.type === 'select'" :id="`bk-cf-${x.id}`" v-model="f.custom[x.id]" class="bk-native">
            <option value="">— Chọn —</option>
            <option v-for="o in (x.options || '').split('\n').map((s) => s.trim()).filter(Boolean)" :key="o" :value="o">{{ o }}</option>
          </select>
          <input v-else :id="`bk-cf-${x.id}`" v-model="f.custom[x.id]" class="bk-native" :type="x.type === 'number' ? 'number' : x.type === 'date' ? 'date' : 'text'" step="any" maxlength="1000" />
        </div>

        <div class="field-group">
          <label>Người tham gia, đi cùng</label>
          <UserSelect v-model="f.participants" multiple placeholder="Chọn người đi cùng..." />
        </div>
        <div class="field-group">
          <label>Khách, người ngoài cơ quan</label>
          <NInput v-model:value="f.participants_text" :maxlength="1000" />
        </div>
        <div class="field-group">
          <label>Ghi chú</label>
          <NInput v-model:value="f.note" type="textarea" :maxlength="3000" :autosize="{ minRows: 2, maxRows: 4 }" />
        </div>
        <div v-if="!booking && canProxy" class="field-group">
          <label>Đăng ký thay cho</label>
          <UserSelect v-model="f.requester_id" placeholder="Để trống nếu tự đăng ký" />
        </div>

        <template v-if="!booking">
          <div class="bk-section">Đặt thêm tài nguyên, đặt lặp lại</div>
          <div class="field-group">
            <label>Đặt cùng lúc thêm tài nguyên (tối đa 10)</label>
            <NSelect v-model:value="f.more" multiple filterable :options="resourceOptions.filter((o) => o.value !== f.resource)" />
          </div>
          <div class="field-row">
            <div class="field-group">
              <label>Lặp lại</label>
              <NSelect v-model:value="f.repeat" clearable :options="repeatOptions" placeholder="Không lặp lại" />
            </div>
            <div v-if="f.repeat" class="field-group">
              <label>Đến ngày *</label>
              <NDatePicker v-model:formatted-value="f.until" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" />
            </div>
          </div>
          <template v-if="f.repeat === 'weekly'">
            <div class="field-row">
              <div class="field-group">
                <label>Chu kỳ (tuần)</label>
                <NInputNumber v-model:value="f.interval" :min="1" :max="8" :precision="0" style="width: 100%" />
              </div>
              <div class="field-group">
                <label>Vào các thứ</label>
                <NSelect v-model:value="f.weekdays" multiple :options="weekdayOptions" placeholder="Theo thứ của ngày bắt đầu" />
              </div>
            </div>
            <NCheckbox v-model:checked="f.skip_holidays">Bỏ qua ngày nghỉ lễ</NCheckbox>
          </template>
          <NCheckbox v-if="f.repeat === 'daily'" v-model:checked="f.working_days_only">Chỉ ngày làm việc (bỏ thứ Bảy, Chủ nhật, ngày lễ)</NCheckbox>
          <NCheckbox v-if="isBatch" v-model:checked="f.skip_conflicts">Bỏ qua các lượt bị trùng hoặc vượt quy định, đặt các lượt còn lại</NCheckbox>
        </template>
      </form>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="onClose">Hủy</BaseButton>
      <BaseButton type="submit" form="bk-form" :loading="saving" :disabled="loadState !== 'ready'">{{ booking ? 'Lưu' : 'Đặt lịch' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BookingConflictHelp from './BookingConflictHelp.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { ISO_WEEKDAYS, KIND_LABELS, fmtRange, localStamp, resKey, rulesText, toPickerValue } from './bookingShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  booking: { type: Object, default: null }, // chi tiết lượt đặt khi sửa
  initial: { type: Object, default: null } // { resource_kind, resource_id, start_at, end_at }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const resources = ref([]);
const loadState = ref('loading');
const loadError = ref('');
const saving = ref(false);
const checking = ref(false);
const checkError = ref('');
const conflicts = ref(null);
const preview = ref(null);
const f = reactive({});

const repeatOptions = [{ value: 'daily', label: 'Hằng ngày' }, { value: 'weekly', label: 'Hằng tuần' }];
const weekdayOptions = ISO_WEEKDAYS.map(([value, label]) => ({ value, label }));

const byKey = computed(() => new Map(resources.value.map((r) => [resKey(r), r])));
const resourceOptions = computed(() => resources.value.map((r) => ({
  value: resKey(r),
  label: `${KIND_LABELS[r.kind] || r.kind}: ${r.label || r.name}${r.seats ? `, ${r.seats} ${r.kind === 'room' ? 'người' : 'chỗ'}` : ''}`
})));
const picked = computed(() => [...new Set([f.resource, ...(f.more || [])].filter(Boolean))].map((k) => byKey.value.get(k)).filter(Boolean));
const isCar = computed(() => picked.value.some((r) => r.kind === 'vehicle'));
const isBatch = computed(() => !props.booking && (picked.value.length > 1 || !!f.repeat));
const single = computed(() => byKey.value.get(f.resource) || null);
const allFields = ref([]);
const conflictError = ref('');
const customFields = computed(() => allFields.value.filter((x) => picked.value.some((r) => r.kind === x.kind)));
const customKinds = computed(() => new Set(picked.value.map((r) => r.kind)).size);
const canProxy = computed(() => picked.value.length > 0 && picked.value.every((r) => r.can_approve));
const selectedRules = computed(() => rulesText(byKey.value.get(f.resource)?.rules));
const checkHint = computed(() => (isBatch.value && f.repeat && !f.until ? 'Chọn ngày kết thúc lặp lại' : 'Chọn tài nguyên và thời gian để kiểm tra lịch trống'));

function reset() {
  const b = props.booking;
  const i = props.initial || {};
  const soon = new Date();
  soon.setHours(soon.getHours() + 1, 0, 0, 0);
  const start = toPickerValue(b?.start_at || i.start_at) || localStamp(soon);
  const later = new Date(start.replace(' ', 'T'));
  later.setHours(later.getHours() + 2);
  const src = b || i;
  Object.assign(f, {
    resource: src.resource_kind && src.resource_id ? `${src.resource_kind}:${src.resource_id}` : null,
    title: b?.title || '',
    start_at: start,
    end_at: toPickerValue(b?.end_at || i.end_at) || localStamp(later),
    destination: b?.destination || '',
    pickup: b?.pickup || '',
    passengers: b?.passengers ?? null,
    participants: [...(b?.participants || [])],
    participants_text: b?.participants_text || '',
    note: b?.note || '',
    requester_id: null,
    more: [],
    repeat: null,
    until: null,
    interval: 1,
    weekdays: [],
    working_days_only: true,
    skip_holidays: true,
    skip_conflicts: false,
    custom: {}
  });
  conflictError.value = '';
  conflicts.value = null;
  preview.value = null;
  checkError.value = '';
}

async function init() {
  loadState.value = 'loading';
  loadError.value = '';
  reset();
  try {
    let list = await bookingApi.resources();
    list = Array.isArray(list) ? list : [];
    const b = props.booking;
    if (b) {
      // Sửa lượt đặt chỉ được đổi sang tài nguyên cùng loại.
      list = list.filter((r) => r.kind === b.resource_kind);
      if (!list.some((r) => r.id === b.resource_id) && b.resource) list.unshift({ ...b.resource, kind: b.resource_kind, id: b.resource_id });
    }
    resources.value = list;
    allFields.value = await bookingApi.fields().catch(() => []);
    if (b) {
      const x = await bookingApi.extras(b.id).catch(() => null);
      for (const c of x?.custom || []) f.custom[c.field_id] = c.value;
    }
    loadState.value = list.length ? 'ready' : 'empty';
    if (!list.length) loadError.value = 'Chưa có tài nguyên nào đang sử dụng.';
  } catch (e) {
    loadError.value = e.message;
    loadState.value = 'error';
  }
}

function repeatBody() {
  if (!f.repeat) return null;
  return {
    freq: f.repeat,
    until: f.until,
    interval: f.interval || 1,
    weekdays: f.weekdays,
    working_days_only: f.working_days_only,
    skip_holidays: f.skip_holidays
  };
}

let timer = null;
let seq = 0;
async function runCheck() {
  const my = ++seq;
  conflictError.value = '';
  conflicts.value = null;
  preview.value = null;
  checkError.value = '';
  checking.value = false;
  if (!props.open || loadState.value !== 'ready' || !f.resource || !f.start_at || !f.end_at) return;
  if (f.end_at <= f.start_at) {
    checkError.value = 'Thời gian kết thúc phải sau thời gian bắt đầu';
    return;
  }
  if (isBatch.value && f.repeat && !f.until) return;
  checking.value = true;
  try {
    if (isBatch.value) {
      const r = await bookingApi.batchPreview({
        resources: picked.value.map((x) => ({ kind: x.kind, id: x.id })),
        title: f.title.trim() || 'Đặt lịch',
        start_at: f.start_at,
        end_at: f.end_at,
        repeat: repeatBody(),
        // Chỉ để xem trước; khi đặt thật vẫn bắt buộc nhập điểm đến.
        destination: f.destination.trim() || (isCar.value ? 'Chưa ghi' : null),
        passengers: isCar.value ? f.passengers : null,
        participants: f.participants,
        requester_id: canProxy.value ? f.requester_id : null
      });
      if (my === seq) preview.value = r;
    } else {
      const [kind, rid] = f.resource.split(':');
      const r = await bookingApi.conflicts({ kind, resource_id: rid, start_at: f.start_at, end_at: f.end_at, exclude: props.booking?.id });
      if (my === seq) conflicts.value = r;
    }
  } catch (e) {
    if (my === seq) checkError.value = e.message;
  } finally {
    if (my === seq) checking.value = false;
  }
}

watch(() => props.open, (v) => { if (v) init(); }, { immediate: true });
watch(
  () => [loadState.value, f.resource, f.more, f.start_at, f.end_at, f.repeat, f.until, f.interval, f.weekdays, f.working_days_only, f.skip_holidays, f.destination, f.passengers, f.participants, f.requester_id],
  () => { clearTimeout(timer); timer = setTimeout(runCheck, 350); }
);
onBeforeUnmount(() => clearTimeout(timer));

function onClose() {
  if (!saving.value) emit('close');
}

async function submit() {
  const r = byKey.value.get(f.resource);
  const fail = (m) => toast.push(m, 'danger');
  if (!r) return fail('Chọn tài nguyên');
  if (!f.title.trim()) return fail('Mục đích sử dụng là bắt buộc');
  if (!f.start_at || !f.end_at) return fail('Cần nhập đầy đủ ngày giờ bắt đầu và kết thúc');
  if (f.end_at <= f.start_at) return fail('Thời gian kết thúc phải sau thời gian bắt đầu');
  if (isCar.value && !f.destination.trim()) return fail('Cần nhập điểm đến khi đặt xe');
  if (isBatch.value && f.repeat && !f.until) return fail('Chọn ngày kết thúc lặp lại');

  const body = {
    resource_kind: r.kind,
    resource_id: r.id,
    title: f.title.trim(),
    start_at: f.start_at,
    end_at: f.end_at,
    participants: f.participants,
    participants_text: f.participants_text.trim() || null,
    note: f.note.trim() || null
  };
  if (isCar.value) {
    Object.assign(body, { destination: f.destination.trim(), pickup: f.pickup.trim() || null, passengers: f.passengers });
  }
  if (!props.booking && canProxy.value && f.requester_id) body.requester_id = f.requester_id;
  const missing = customFields.value.find((x) => x.required && !String(f.custom[x.id] ?? '').trim());
  if (missing) return fail(`${missing.label} là bắt buộc`);
  body.custom = Object.fromEntries(customFields.value.map((x) => [x.id, String(f.custom[x.id] ?? '')]));

  saving.value = true;
  try {
    if (props.booking) {
      await bookingApi.update(props.booking.id, body);
      toast.push('Đã lưu lượt đặt', 'ok');
      emit('saved', props.booking.id);
    } else if (isBatch.value) {
      const res = await bookingApi.batchCreate({
        ...body,
        resources: picked.value.map((x) => ({ kind: x.kind, id: x.id })),
        repeat: repeatBody(),
        skip_conflicts: f.skip_conflicts
      });
      toast.push(`Đã đặt ${res.created} lượt${res.pending ? `, ${res.pending} lượt chờ duyệt` : ''}${res.skipped ? `, bỏ qua ${res.skipped} lượt` : ''}`, 'ok', 6000);
      emit('saved', res.ids?.[0]);
    } else {
      const res = await bookingApi.create(body);
      toast.push(res.status === 'approved' ? 'Đã đặt lịch, lịch được xác nhận ngay' : 'Đã gửi đăng ký, chờ người quản lý tài nguyên duyệt', 'ok');
      emit('saved', res.id);
    }
  } catch (e) {
    if (e.status === 409 && !isBatch.value) conflictError.value = e.message;
    else toast.push(e.message, 'danger', 6000);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.bk-avail { font-size: 12.5px; margin: 0 0 14px; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); }
.bk-occ { max-height: 160px; overflow-y: auto; margin-top: 4px; }
.bk-ok { color: var(--ok); font-weight: 600; }
.bk-warn { color: var(--warn); font-weight: 600; }
.bk-bad { color: var(--danger); }
.bk-native { width: 100%; padding: 6px 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); color: var(--ink); }
.bk-hint { font-size: 12px; margin-top: 4px; }
.bk-section { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin: 16px 0 10px; }
</style>
