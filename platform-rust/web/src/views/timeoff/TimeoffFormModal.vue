<template>
  <BaseModal :open="open" :title="modalTitle" width="760px" @close="$emit('close')">
    <div v-if="!activeTypes.length" class="faint">Hệ thống chưa cấu hình loại nghỉ nào.</div>
    <div v-else class="to-form">
      <!-- HCTH proxy mode -->
      <div v-if="proxyMode && !isEdit" class="to-proxy-box">
        <NCheckbox v-model:checked="bulkMode" style="margin-bottom: 8px">Tạo hàng loạt cho nhiều người</NCheckbox>
        <UserSelect v-if="bulkMode" v-model="bulkUserIds" multiple placeholder="Chọn các nhân sự..." />
        <UserSelect v-else v-model="form.user_id" placeholder="Chọn nhân sự đăng ký hộ..." />
        <NCheckbox v-model:checked="form.relax_deadline" style="margin-top: 8px">Bỏ kiểm tra thời hạn nộp trước</NCheckbox>
      </div>

      <div class="field-group">
        <label>Loại nghỉ / công tác <span class="to-req">*</span></label>
        <NSelect v-model:value="form.type_id" :options="typeOpts" placeholder="Chọn loại..." />
        <div v-if="selectedType" class="to-attrs">
          <StatusChip tone="info">{{ selectedType.kind === 'business' ? 'Công tác' : 'Nghỉ' }}</StatusChip>
          <StatusChip :tone="selectedType.paid ? 'done' : 'todo'">{{ selectedType.paid ? 'Hưởng lương' : 'Không lương' }}</StatusChip>
          <StatusChip v-if="selectedType.fund_mode === 'pool'" tone="accent">Trừ phép năm</StatusChip>
          <StatusChip v-if="selectedType.fund_mode === 'comp'" tone="accent">Trừ nghỉ bù</StatusChip>
          <StatusChip v-if="selectedType.require_attachment" tone="review">Cần giấy tờ</StatusChip>
          <StatusChip v-if="selectedType.advance_days" tone="todo">Nộp trước {{ selectedType.advance_days }} ngày</StatusChip>
          <StatusChip v-if="selectedType.counts_as_working" tone="info">Tính ngày làm việc thực tế</StatusChip>
          <StatusChip v-if="selectedType.max_days" tone="todo">Tối đa {{ selectedType.max_days }} ngày/đơn</StatusChip>
          <StatusChip v-if="selectedType.max_per_month" tone="todo">Tối đa {{ selectedType.max_per_month }} đơn/tháng</StatusChip>
        </div>
        <div v-if="selectedType?.description" class="faint" style="margin-top: 4px">{{ selectedType.description }}</div>
        <div v-if="selectedType?.note" class="faint">Lưu ý: {{ selectedType.note }}</div>
      </div>

      <div v-if="selectedType?.allow_hourly" class="field-group">
        <NRadioGroup v-model:value="form.unit">
          <NRadio value="day">Theo ngày / buổi</NRadio>
          <NRadio value="hour">Theo giờ (trong 1 ngày)</NRadio>
        </NRadioGroup>
      </div>

      <div v-if="form.unit === 'hour'" class="field-row">
        <div class="field-group"><label>Ngày nghỉ *</label><NDatePicker v-model:formatted-value="form.from_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
        <div class="field-row" style="margin: 0">
          <div class="field-group"><label>Từ giờ *</label><NInput v-model:value="form.from_time" placeholder="08:00" /></div>
          <div class="field-group"><label>Đến giờ *</label><NInput v-model:value="form.to_time" placeholder="11:30" /></div>
        </div>
      </div>
      <template v-else>
        <div class="field-row">
          <div class="field-group"><label>Từ ngày *</label><NDatePicker v-model:formatted-value="form.from_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" @update:formatted-value="onFromDateChange" /></div>
          <div class="field-group"><label>Buổi bắt đầu</label><NSelect v-model:value="form.from_part" :options="partOpts" /></div>
        </div>
        <div class="field-row">
          <div class="field-group"><label>Đến ngày *</label><NDatePicker v-model:formatted-value="form.to_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
          <div class="field-group"><label>Buổi kết thúc</label><NSelect v-model:value="form.to_part" :options="partOpts" /></div>
        </div>
      </template>

      <NCheckbox v-if="selectedType && Number(selectedType.allow_urgent) !== 0" v-model:checked="form.is_urgent" style="margin-bottom: 12px">
        Nghỉ đột xuất (nộp bổ sung sau)
      </NCheckbox>

      <div v-if="selectedType?.kind === 'business'" class="field-group">
        <label>Địa điểm công tác / họp <span class="to-req">*</span></label>
        <NInput v-model:value="form.location" placeholder="Nhập địa điểm..." />
      </div>

      <div class="field-group">
        <label>Lý do / nội dung công việc <span class="to-req">*</span></label>
        <NInput v-model:value="form.reason" type="textarea" :rows="3" placeholder="Nêu rõ lý do..." />
      </div>

      <div class="field-row">
        <div class="field-group"><label>Người nhận bàn giao</label><UserSelect v-model="form.handover_user_id" :exclude-ids="[form.user_id || auth.user?.id].filter(Boolean)" /></div>
        <div class="field-group"><label>Nội dung bàn giao</label><NInput v-model:value="form.handover_note" /></div>
      </div>

      <div v-if="!bulkMode" class="field-group">
        <label>Đính kèm giấy tờ<span v-if="selectedType?.require_attachment" class="to-req"> *</span></label>
        <div class="to-files">
          <span v-for="f in uploadedFiles" :key="f.id" class="to-chip">
            <AppIcon name="paperclip" :size="12" />{{ f.original_name }}
            <button type="button" class="to-x" @click="uploadedFiles = uploadedFiles.filter((x) => x.id !== f.id)"><AppIcon name="x" :size="11" /></button>
          </span>
          <label class="to-up"><AppIcon name="upload" :size="13" /><span>Tải lên</span><input type="file" multiple hidden @change="onPickFiles" /></label>
        </div>
      </div>

      <!-- Live preview block -->
      <div v-if="!bulkMode && preview" :class="['to-prev', { err: !preview.ok }]">
        <div v-if="!preview.ok" class="bold">{{ preview.error || 'Dữ liệu chưa hợp lệ.' }}</div>
        <template v-else>
          <div class="to-prev-grid">
            <div>Thời lượng: <b>{{ preview.unit === 'hour' ? `${preview.hours} giờ (${preview.days} ngày)` : `${preview.days} ngày làm việc` }}</b></div>
            <div>Người duyệt: <b>{{ preview.approver_name || (preview.self_approve ? 'Tự đăng ký' : '—') }}</b><span v-if="LEVEL[preview.approver_level]"> · {{ LEVEL[preview.approver_level] }}</span></div>
            <div v-if="preview.approver_basis">Căn cứ: {{ preview.approver_basis }}</div>
            <div v-if="preview.return_date">Ngày trở lại: <b>{{ fmtDate(preview.return_date) }}</b></div>
            <div v-if="preview.allocation_text">Trừ quỹ: <b>{{ preview.allocation_text }}</b></div>
            <div v-if="preview.comp">Quỹ nghỉ bù còn: <b>{{ preview.comp.available }} ngày ({{ preview.comp.available_hours }} giờ)</b></div>
            <div v-for="b in preview.balances || []" :key="b.year">Phép {{ b.year }}: còn <b>{{ b.available }}</b> / {{ b.total }} (đã nghỉ {{ b.used }}, chờ {{ b.pending }})</div>
            <div v-if="preview.unit === 'hour' && preview.raw_minutes != null && Math.abs(preview.raw_minutes / 60 - preview.hours) > 0.001">Đã làm tròn từ {{ preview.raw_minutes }} phút thành {{ preview.hours }} giờ</div>
            <div v-if="preview.urgent_deadline">Hạn hoàn thiện đơn đột xuất: <b>{{ fmtDate(preview.urgent_deadline) }}</b></div>
          </div>
          <ul v-if="(preview.warnings || []).length" class="to-warns">
            <li v-for="(w, i) in preview.warnings" :key="i">{{ w }}</li>
          </ul>
        </template>
      </div>

      <div v-if="bulkResult" class="to-prev">
        <b>Kết quả: tạo được {{ bulkResult.created }}, lỗi {{ bulkResult.failed }}</b>
        <ul class="to-bulk">
          <li v-for="x in bulkResult.results || []" :key="x.user_id">
            <b>{{ dir.userName(x.user_id) }}</b>:
            <template v-if="x.ok"><RouterLink :to="`/timeoff?id=${x.id}`" @click="$emit('close')">đơn #{{ x.id }}</RouterLink> · {{ x.days }} ngày · {{ x.approver_name && x.approver_name !== dir.userName(x.user_id) ? `người duyệt ${x.approver_name}` : 'tự đăng ký' }}<span v-if="(x.warnings || []).length" class="to-warns"> · {{ x.warnings.join('; ') }}</span></template>
            <span v-else style="color: var(--danger)">{{ x.error }}</span>
          </li>
        </ul>
      </div>

      <div v-if="submitErr" class="to-err-banner">{{ submitErr }}</div>
    </div>

    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">{{ bulkResult ? 'Đóng' : 'Hủy' }}</BaseButton>
      <BaseButton v-if="!bulkResult" variant="primary" :loading="saving" :disabled="!bulkMode && preview && !preview.ok" @click="submit">
        {{ isEdit ? 'Lưu thay đổi' : bulkMode ? `Tạo cho ${bulkUserIds.length} người` : 'Gửi đơn' }}
      </BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NRadio, NRadioGroup, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  types: { type: Array, default: () => [] },
  editItem: { type: Object, default: null },
  proxyMode: { type: Boolean, default: false },
  prefillUserId: { type: [Number, String], default: null },
  prefillDate: { type: String, default: '' }
});

const emit = defineEmits(['close', 'saved', 'refresh']);
const dir = useDirectoryStore();
const bulkResult = ref(null);
const LEVEL = { head: 'Phụ trách phòng', leader: 'Lãnh đạo Ban', director: 'Giám đốc', user: 'Người chỉ định', self: 'Tự đăng ký' };
const auth = useAuthStore();
const toast = useToastStore();

const isEdit = computed(() => !!props.editItem?.id);
const bulkMode = ref(false);
const bulkUserIds = ref([]);
const uploadedFiles = ref([]);
const preview = ref(null);
const saving = ref(false);
const submitErr = ref('');
let previewSeq = 0;
let previewTimer = null;

const activeTypes = computed(() => (props.types || []).filter((t) => t.active !== 0 && t.is_active !== 0));
const typeOpts = computed(() => activeTypes.value.map((t) => ({ value: Number(t.id), label: t.name })));
const partOpts = [
  { value: 'full', label: 'Cả ngày' },
  { value: 'am', label: 'Buổi sáng' },
  { value: 'pm', label: 'Buổi chiều' }
];
const modalTitle = computed(() => (isEdit.value ? 'Sửa đơn nghỉ / công tác' : props.proxyMode ? 'Tạo hộ đơn nghỉ / công tác' : 'Đăng ký nghỉ / công tác'));

const form = reactive({
  type_id: null, user_id: null, relax_deadline: false, unit: 'day',
  from_date: todayIso(), from_part: 'full', to_date: todayIso(), to_part: 'full',
  from_time: '08:00', to_time: '11:30', is_urgent: false, location: '',
  reason: '', handover_user_id: null, handover_note: ''
});

const selectedType = computed(() => activeTypes.value.find((t) => Number(t.id) === Number(form.type_id)) || null);
// Đổi sang loại không cho theo giờ / đột xuất thì bỏ lựa chọn cũ.
watch(selectedType, (t) => {
  if (!t) return;
  if (!t.allow_hourly) form.unit = 'day';
  if (Number(t.allow_urgent) === 0) form.is_urgent = false;
});

function onFromDateChange(val) {
  if (val && (!form.to_date || form.to_date < val)) form.to_date = val;
}

function init() {
  submitErr.value = '';
  bulkResult.value = null;
  preview.value = null;
  uploadedFiles.value = [];
  bulkMode.value = false;
  bulkUserIds.value = [];
  const e = props.editItem;
  if (e) {
    Object.assign(form, {
      type_id: Number(e.type_id), user_id: Number(e.user_id), relax_deadline: false,
      unit: e.unit || 'day', from_date: e.from_date, from_part: e.from_part || 'full',
      to_date: e.to_date || e.from_date, to_part: e.to_part || 'full',
      from_time: e.from_time || '08:00', to_time: e.to_time || '11:30',
      is_urgent: Boolean(e.is_urgent), location: e.location || '', reason: e.reason || '',
      handover_user_id: e.handover_user_id || null, handover_note: e.handover_note || ''
    });
  } else {
    const d = props.prefillDate || todayIso();
    Object.assign(form, {
      type_id: activeTypes.value[0]?.id ? Number(activeTypes.value[0].id) : null,
      user_id: props.prefillUserId ? Number(props.prefillUserId) : null,
      relax_deadline: false, unit: 'day', from_date: d, from_part: 'full', to_date: d, to_part: 'full',
      from_time: '08:00', to_time: '11:30', is_urgent: false, location: '',
      reason: '', handover_user_id: null, handover_note: ''
    });
  }
  schedulePreview();
}

function schedulePreview() {
  clearTimeout(previewTimer);
  if (!props.open || bulkMode.value || !form.type_id || !form.from_date) return;
  previewTimer = setTimeout(async () => {
    const seq = ++previewSeq;
    try {
      const r = await timeoffApi.preview({
        type_id: form.type_id,
        unit: form.unit,
        from_date: form.from_date,
        from_part: form.from_part,
        to_date: form.unit === 'hour' ? form.from_date : form.to_date,
        to_part: form.to_part,
        from_time: form.unit === 'hour' ? form.from_time : undefined,
        to_time: form.unit === 'hour' ? form.to_time : undefined,
        is_urgent: form.is_urgent ? 1 : 0,
        handover_user_id: form.handover_user_id || undefined,
        // Đơn đang sửa có thể đã đính kèm sẵn; máy chủ vẫn kiểm lại khi lưu.
        has_files: uploadedFiles.value.length || isEdit.value ? 1 : 0,
        exclude_id: props.editItem?.id || undefined,
        user_id: isEdit.value ? form.user_id : props.proxyMode && form.user_id ? form.user_id : undefined,
        relax: props.proxyMode && form.relax_deadline ? 1 : 0
      });
      if (seq === previewSeq) preview.value = r;
    } catch (e) {
      if (seq === previewSeq) preview.value = { ok: false, error: e.message };
    }
  }, 250);
}

async function onPickFiles(e) {
  if (!e.target.files?.length) return;
  try { const r = await api.upload(e.target.files); uploadedFiles.value = uploadedFiles.value.concat(r || []); }
  catch (err) { toast.push(err.message, 'error'); }
  e.target.value = '';
}

async function submit() {
  submitErr.value = '';
  if (!form.type_id || !form.reason.trim()) {
    submitErr.value = 'Vui lòng chọn loại nghỉ và nhập lý do.';
    return;
  }
  if (selectedType.value?.kind === 'business' && !form.location.trim()) {
    submitErr.value = 'Vui lòng nhập địa điểm công tác.';
    return;
  }
  if (!isEdit.value && props.proxyMode && !bulkMode.value && !form.user_id) {
    submitErr.value = 'Vui lòng chọn người được đăng ký hộ.';
    return;
  }
  saving.value = true;
  const body = {
    type_id: form.type_id,
    unit: form.unit,
    from_date: form.from_date,
    from_part: form.from_part,
    to_date: form.unit === 'hour' ? form.from_date : form.to_date,
    to_part: form.to_part,
    from_time: form.unit === 'hour' ? form.from_time : undefined,
    to_time: form.unit === 'hour' ? form.to_time : undefined,
    is_urgent: form.is_urgent,
    location: selectedType.value?.kind === 'business' ? form.location.trim() : null,
    reason: form.reason.trim(),
    handover_user_id: form.handover_user_id || null,
    handover_note: form.handover_note.trim() || null,
    file_ids: bulkMode.value ? undefined : uploadedFiles.value.map((f) => f.id)
  };
  try {
    if (isEdit.value) {
      await timeoffApi.update(props.editItem.id, body);
      toast.push('Đã cập nhật đơn.', 'success');
      emit('saved', props.editItem.id);
    } else if (bulkMode.value) {
      if (!bulkUserIds.value.length) { submitErr.value = 'Vui lòng chọn ít nhất một người.'; saving.value = false; return; }
      const r = await timeoffApi.bulkCreate({ ...body, user_ids: bulkUserIds.value, relax_deadline: form.relax_deadline });
      bulkResult.value = r;
      emit('refresh');
    } else {
      const r = await timeoffApi.create({
        ...body,
        user_id: props.proxyMode ? form.user_id : undefined,
        relax_deadline: props.proxyMode ? form.relax_deadline : undefined
      });
      toast.push(r?.status !== 'approved' && r?.approver_name ? `Đã gửi đơn tới ${r.approver_name}.` : 'Đã ghi nhận đơn (tự đăng ký).', 'success');
      if (r?.warnings?.length) toast.push(r.warnings.join(' · '), 'warning', 7000);
      emit('saved', r?.id);
    }
  } catch (e) { submitErr.value = e.message || 'Không gửi được đơn.'; }
  finally { saving.value = false; }
}

watch(() => props.open, (o) => { if (o) init(); });
watch([form, uploadedFiles, bulkMode], schedulePreview, { deep: true });
</script>

<style scoped>
.to-form { max-height: 68vh; overflow-y: auto; padding-right: 4px; }
.to-proxy-box { padding: 11px 13px; border-radius: var(--r); background: var(--surface-2); border: 1px solid var(--border); margin-bottom: 12px; }
.to-attrs { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
.to-req { color: var(--danger); }
.to-files { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.to-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: var(--r-xs); background: var(--surface-2); border: 1px solid var(--border); font-size: 12px; }
.to-x { border: none; background: transparent; padding: 0; color: var(--ink-faint); }
.to-up { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border: 1px dashed var(--border-strong); border-radius: var(--r-sm); font-size: 12.5px; cursor: pointer; }
.to-prev { padding: 11px 13px; border-radius: var(--r); background: var(--ok-soft); border: 1px solid var(--ok-border); font-size: 13px; margin-top: 8px; }
.to-prev.err { background: var(--danger-soft); border-color: var(--danger-border); color: var(--danger); }
.to-prev-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 12px; }
.to-warns { margin: 6px 0 0; padding-left: 18px; color: var(--warn); font-size: 12.5px; }
.to-bulk { margin: 6px 0 0; padding-left: 18px; }
.to-err-banner { margin-top: 10px; padding: 9px 12px; border-radius: var(--r-sm); background: var(--danger-soft); color: var(--danger); font-size: 13px; }
@media (max-width: 768px) { .to-prev-grid { grid-template-columns: 1fr; } }
</style>
