<template>
  <BaseModal :open="open" :title="title" width="780px" @close="$emit('close')">
    <form id="ct-petition-form" novalidate @submit.prevent="submit">
      <div class="pf-sec">Tiếp nhận</div>
      <div class="field-row">
        <div class="field-group">
          <label for="pf-date">Ngày nhận đơn *</label>
          <NInput v-model:value="f.received_date" placeholder="" :disabled="lockedType" :input-props="{ id: 'pf-date', type: 'date', max: today }" />
        </div>
        <div class="field-group">
          <label for="pf-source">Nguồn tiếp nhận *</label>
          <NSelect v-model:value="f.source" :options="sourceOpts" :input-props="{ id: 'pf-source' }" />
        </div>
      </div>
      <template v-if="f.source === 'transfer'">
        <div class="field-group">
          <label for="pf-sorg">Cơ quan, tổ chức chuyển đến</label>
          <NInput v-model:value="f.source_org" :maxlength="300" placeholder="" :input-props="{ id: 'pf-sorg' }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="pf-sno">Số văn bản chuyển đơn</label>
            <NInput v-model:value="f.source_doc_no" :maxlength="100" placeholder="" :input-props="{ id: 'pf-sno' }" />
          </div>
          <div class="field-group">
            <label for="pf-sdate">Ngày văn bản chuyển đơn</label>
            <NInput v-model:value="f.source_doc_date" placeholder="" :input-props="{ id: 'pf-sdate', type: 'date' }" />
          </div>
        </div>
      </template>

      <div class="pf-sec">Người đứng đơn</div>
      <div class="field-row">
        <div class="field-group">
          <label for="pf-pkind">Loại người đứng đơn *</label>
          <NSelect v-model:value="f.petitioner_kind" :options="pkindOpts" :input-props="{ id: 'pf-pkind' }" />
        </div>
        <div v-if="f.petitioner_kind !== 'individual'" class="field-group">
          <label for="pf-gsize">Số người đứng đơn</label>
          <NInputNumber v-model:value="f.group_size" :min="1" :max="100000" :show-button="false" placeholder="" :input-props="{ id: 'pf-gsize' }" />
        </div>
      </div>
      <div v-if="hidden" class="pf-note warn">
        <AppIcon name="shield" :size="15" />
        <span>Danh tính người đứng đơn được giữ bí mật; bạn không xem, không sửa được thông tin này.</span>
      </div>
      <template v-else>
        <PeopleEditor v-model="people" with-rep :name-required="!f.anonymous" add-label="Thêm người đứng đơn" id-prefix="pf-person" />
        <div class="field-group">
          <NCheckbox v-model:checked="f.anonymous">Đơn nặc danh, không ghi họ tên người viết</NCheckbox>
        </div>
      </template>

      <div class="pf-sec">Nội dung, phân loại</div>
      <div class="field-row">
        <div class="field-group">
          <label for="pf-cat">Phân loại đơn *</label>
          <NSelect v-model:value="f.category" :options="catOpts" :disabled="lockedType" :input-props="{ id: 'pf-cat' }" />
          <div v-if="lockedType" class="faint">Không đổi ngày nhận, phân loại sau khi đơn đã thụ lý.</div>
        </div>
        <div v-if="f.category === 'khieu_nai'" class="field-group">
          <label for="pf-round">Lần khiếu nại</label>
          <NSelect v-model:value="f.complaint_round" :options="roundOpts" :disabled="lockedType" :input-props="{ id: 'pf-round' }" />
        </div>
      </div>
      <div v-if="f.category === 'khieu_nai'" class="field-group">
        <label for="pf-known">Ngày nhận, biết quyết định hoặc hành vi bị khiếu nại</label>
        <NInput v-model:value="f.decision_known_date" placeholder="" :input-props="{ id: 'pf-known', type: 'date' }" />
        <div class="faint">Dùng để đối chiếu thời hiệu khiếu nại.</div>
        <div v-if="outOfTime" class="pf-note warn" role="alert" style="margin: 6px 0 0">
          <AppIcon name="alert" :size="15" />
          <span>{{ OUT_OF_TIME }}</span>
        </div>
      </div>
      <div class="field-group">
        <NCheckbox v-model:checked="f.is_multi">Đơn có nhiều nội dung khác nhau (hướng dẫn tách theo Mẫu số 05 Thông tư 05/2021/TT-TTCP)</NCheckbox>
        <NCheckboxGroup v-if="f.is_multi" v-model:value="f.categories" class="pf-checks">
          <NCheckbox v-for="o in catOpts" :key="o.value" :value="o.value">{{ o.label }}</NCheckbox>
        </NCheckboxGroup>
      </div>
      <div class="field-group">
        <NCheckbox v-if="f.category !== 'to_cao'" v-model:checked="f.confidential">Người gửi đơn yêu cầu giữ bí mật danh tính</NCheckbox>
        <div v-else class="faint">Đơn tố cáo luôn được giữ bí mật danh tính người tố cáo.</div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="pf-field">Lĩnh vực</label>
          <NSelect v-model:value="f.field" :options="fieldOpts" clearable placeholder="Chọn lĩnh vực" :input-props="{ id: 'pf-field' }" />
        </div>
        <ProjectField id="pf-proj" v-model:project-ref="f.project_ref" v-model:name="f.project_name" />
      </div>
      <div class="field-group">
        <label for="pf-summary">Tóm tắt nội dung đơn *</label>
        <NInput v-model:value="f.summary" type="textarea" :autosize="{ minRows: 4, maxRows: 10 }" placeholder="" :input-props="{ id: 'pf-summary' }" />
      </div>
      <div v-if="dups.length" class="pf-note warn pf-dups" role="status">
        <div><strong>Có thể trùng với đơn đã vào sổ</strong> (gửi nhiều lần, trùng nội dung):</div>
        <NRadioGroup v-model:value="dupOf" name="pf-dup">
          <div v-for="d in dups" :key="d.id" class="pf-dup">
            <NRadio :value="d.id">
              <span class="mono">{{ d.code }}</span>
              · {{ fmtDate(d.received_date) }} · {{ L(meta, 'category', d.category) }} · {{ L(meta, 'status', d.status) }}
              <span class="faint"> — {{ (d.reasons || []).join(', ').toLowerCase() }}{{ d.similarity ? `; nội dung giống ${d.similarity}%` : '' }}</span>
            </NRadio>
          </div>
          <div class="pf-dup"><NRadio :value="0">Không trùng</NRadio></div>
        </NRadioGroup>
      </div>

      <div class="pf-sec">Điều kiện xử lý, thẩm quyền</div>
      <div class="field-group">
        <label>Điều kiện xử lý đơn (Thông tư 05/2021/TT-TTCP)</label>
        <NCheckboxGroup v-model:value="f.conditions" class="pf-checks col">
          <NCheckbox v-for="c in condList" :key="c.key" :value="c.key">{{ c.label }}</NCheckbox>
        </NCheckboxGroup>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="pf-auth">Thẩm quyền giải quyết</label>
          <NSelect v-model:value="f.authority" :options="meta?.authorities || []" clearable placeholder="Chưa xác định" :input-props="{ id: 'pf-auth' }" />
        </div>
        <div v-if="f.authority && f.authority !== 'ban'" class="field-group">
          <label for="pf-aorg">Cơ quan, người có thẩm quyền</label>
          <NInput v-model:value="f.authority_org" :maxlength="300" placeholder="" :input-props="{ id: 'pf-aorg' }" />
        </div>
      </div>
      <div v-if="deadline" class="pf-note">
        <AppIcon name="clock" :size="15" />
        <div>
          <div>
            <template v-if="!petition">Hạn xử lý ban đầu dự kiến: <strong>{{ fmtDate(deadline.initial_due) }}</strong> </template>
            ({{ deadline.initial_days }} {{ unitLabel(deadline.initial_unit) }} kể từ ngày nhận đơn); giải quyết {{ deadline.resolve_days }}
            {{ unitLabel(deadline.resolve_unit) }} kể từ ngày thụ lý.
          </div>
          <div class="faint">{{ deadline.basis }}</div>
        </div>
      </div>
      <div class="field-group">
        <label for="pf-note">Ghi chú</label>
        <NInput v-model:value="f.note" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" :maxlength="5000" placeholder="" :input-props="{ id: 'pf-note' }" />
      </div>

      <template v-if="!petition">
        <div class="pf-sec">Giao xử lý (có thể giao sau)</div>
        <div class="field-row">
          <div class="field-group">
            <label for="pf-handler">Người xử lý</label>
            <NSelect v-model:value="f.handler_id" :options="userOptions" clearable filterable placeholder="Chưa giao" :input-props="{ id: 'pf-handler' }" />
          </div>
          <div class="field-group">
            <label for="pf-dept">Phòng xử lý</label>
            <NSelect v-model:value="f.handler_dept_id" :options="deptOptions" clearable filterable placeholder="Chưa chọn" :input-props="{ id: 'pf-dept' }" />
          </div>
        </div>
        <div v-if="meta?.has_tasks && f.handler_id" class="field-group">
          <NCheckbox v-model:checked="f.create_task">Tạo công việc cho người xử lý (không ghi thông tin công dân vào công việc)</NCheckbox>
        </div>
      </template>

      <div v-if="error" class="error-banner" role="alert" style="margin-top: 6px"><span>{{ error }}</span></div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton type="submit" form="ct-petition-form" :loading="saving">{{ petition ? 'Lưu thay đổi' : 'Vào sổ đơn thư' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
// Biểu mẫu tiếp nhận (vào sổ) và sửa đơn thư. Dữ liệu người đứng đơn chỉ gửi trong thân POST/PUT, không lưu cục bộ.
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NCheckboxGroup, NInput, NInputNumber, NRadio, NRadioGroup, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PeopleEditor from './PeopleEditor.vue';
import ProjectField from './ProjectField.vue';
import { L, fmtDate, optsOf, personBody, personRow, todayStr, unitLabel } from './shared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null },
  petition: { type: Object, default: null }, // chi tiết đơn khi sửa
  fromReception: { type: Object, default: null }, // chi tiết lượt tiếp khi vào sổ từ lượt tiếp
  userOptions: { type: Array, default: () => [] },
  deptOptions: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'saved']);

const toast = useToastStore();
const today = todayStr();

const f = reactive({});
const people = ref([]);
const dups = ref([]);
const dupOf = ref(0);
const deadline = ref(null);
const error = ref('');
const saving = ref(false);

const hidden = computed(() => !!props.petition?.identity_hidden);
const lockedType = computed(() => !!props.petition && props.petition.status !== 'new');
const title = computed(() => {
  if (props.petition) return `Sửa đơn ${props.petition.code || ''}`;
  if (props.fromReception) return `Vào sổ đơn từ lượt tiếp ${props.fromReception.code || ''}`;
  return 'Tiếp nhận đơn — vào sổ đơn thư';
});

const sourceOpts = computed(() => optsOf(props.meta?.labels?.source));
const pkindOpts = computed(() => optsOf(props.meta?.labels?.petitioner_kind));
const catOpts = computed(() => optsOf(props.meta?.labels?.category));
const fieldOpts = computed(() => (props.meta?.fields || []).map((x) => ({ value: x, label: x })));
const roundOpts = [{ value: 1, label: 'Khiếu nại lần đầu' }, { value: 2, label: 'Khiếu nại lần hai' }];
const condList = computed(() => (props.meta?.conditions || []).filter((c) => !c.only || c.only === f.category));

function reset() {
  const p = props.petition;
  const r = props.fromReception;
  const m = props.meta || {};
  Object.assign(f, {
    received_date: p?.received_date || (r?.received_at ? String(r.received_at).slice(0, 10) : today),
    source: p?.source || 'direct',
    source_org: p?.source_org || '',
    source_doc_no: p?.source_doc_no || '',
    source_doc_date: p?.source_doc_date || '',
    petitioner_kind: p?.petitioner_kind || (r?.is_group ? 'group' : 'individual'),
    group_size: p?.group_size ?? r?.group_size ?? null,
    anonymous: !!p?.anonymous,
    category: p?.category || (r && m.labels?.category?.[r.category] ? r.category : 'kien_nghi'),
    complaint_round: Number(p?.complaint_round) === 2 ? 2 : 1,
    decision_known_date: p?.decision_known_date || '',
    is_multi: !!p?.is_multi,
    categories: Array.isArray(p?.categories) ? [...p.categories] : [],
    confidential: p ? !!p.confidential : !!r?.confidential,
    field: p?.field || r?.field || null,
    project_ref: p?.project_ref || r?.project_ref || null,
    project_name: p?.project_name || r?.project_name || '',
    summary: p?.summary || r?.content || '',
    conditions: p
      ? Object.entries(p.conditions || {}).filter(([, v]) => v).map(([k]) => k)
      : (m.conditions || []).map((c) => c.key),
    authority: p?.authority || null,
    authority_org: p?.authority_org || '',
    note: p?.note || '',
    handler_id: null,
    handler_dept_id: null,
    create_task: !!m.create_task_default
  });
  if (p) {
    people.value = hidden.value ? [] : (p.petitioners || []).map(personRow);
  } else if (r) {
    const reps = Array.isArray(r.representatives) ? r.representatives : [];
    people.value = r.is_group && reps.length
      ? reps.map((x) => personRow({ ...x, is_representative: true }))
      : [personRow({ full_name: r.full_name, id_number: r.id_number, address: r.address, phone: r.phone })];
  } else {
    people.value = [personRow()];
  }
  dups.value = [];
  dupOf.value = p?.duplicate_of || 0;
  deadline.value = null;
  error.value = '';
  loadDeadline();
}

watch(() => props.open, (o) => { if (o) reset(); });

// ── xem trước thời hạn (tham số chỉ là loại đơn + ngày, không có dữ liệu công dân) ──
let dlTimer = null;
function loadDeadline() {
  clearTimeout(dlTimer);
  if (!f.category || !f.received_date) return;
  dlTimer = setTimeout(async () => {
    try {
      const qs = new URLSearchParams({ category: f.category, round: String(f.category === 'khieu_nai' ? f.complaint_round : 1), from: f.received_date });
      deadline.value = await api.get(`/api/citizen/deadline-preview?${qs.toString()}`);
    } catch {
      deadline.value = null;
    }
  }, 300);
}
watch(() => [f.category, f.complaint_round, f.received_date], () => { if (props.open) loadDeadline(); });

// ── phát hiện đơn trùng (dữ liệu gửi trong thân POST) ──
let dupTimer = null;
function peopleBody() {
  return people.value.map((x) => personBody(x, true)).filter((x) => x.full_name || x.address);
}
function checkDups() {
  clearTimeout(dupTimer);
  if (!props.open || hidden.value) return;
  dupTimer = setTimeout(async () => {
    const list = peopleBody();
    if (!list.some((x) => x.full_name) && !(f.summary || '').trim()) {
      dups.value = [];
      return;
    }
    try {
      const res = await api.post('/api/citizen/petitions/check-duplicates', {
        petitioners: list, summary: f.summary || '', category: f.category, exclude_id: props.petition?.id ?? null
      });
      dups.value = Array.isArray(res) ? res : [];
      if (dupOf.value && !dups.value.some((d) => d.id === dupOf.value) && dupOf.value !== props.petition?.duplicate_of) dupOf.value = 0;
    } catch {
      dups.value = [];
    }
  }, 700);
}
watch([people, () => f.summary, () => f.category], checkDups, { deep: true });

// Điều 9 Luật Khiếu nại: thời hiệu 90 ngày kể từ ngày nhận, biết quyết định hoặc hành vi bị khiếu nại.
const OUT_OF_TIME = 'Lưu ý: ngày nhận đơn đã quá 90 ngày kể từ ngày biết quyết định, hành vi bị khiếu nại (Điều 9 Luật Khiếu nại) nhưng vẫn đánh dấu còn thời hiệu.';
const outOfTime = computed(() => {
  if (f.category !== 'khieu_nai' || !f.decision_known_date || !f.received_date || !(f.conditions || []).includes('in_time')) return false;
  return (Date.parse(f.received_date) - Date.parse(f.decision_known_date)) / 86400000 > 90;
});

function validate() {
  if (!f.received_date) return 'Nhập ngày nhận đơn';
  if (f.received_date > today) return 'Ngày nhận đơn không được sau ngày hôm nay';
  if (!f.source) return 'Chọn nguồn tiếp nhận';
  if (!f.category) return 'Chọn phân loại đơn';
  if (!(f.summary || '').trim()) return 'Nhập tóm tắt nội dung đơn';
  if (!hidden.value && !f.anonymous) {
    const list = peopleBody();
    if (!list.length) return 'Nhập ít nhất một người đứng đơn (hoặc đánh dấu đơn không rõ họ tên)';
    if (list.some((x) => !x.full_name)) return 'Nhập họ tên người đứng đơn';
  }
  if (people.value.some((x) => x.id_number && !/^[0-9A-Za-z*]+$/.test(String(x.id_number).trim()))) return 'Số căn cước chỉ gồm chữ số, chữ cái';
  return '';
}

async function submit() {
  error.value = validate();
  if (error.value) return;
  const p = props.petition;
  const isKn = f.category === 'khieu_nai';
  const transfer = f.source === 'transfer';
  const body = {
    received_date: f.received_date,
    source: f.source,
    source_org: transfer ? (f.source_org || '').trim() || null : null,
    source_doc_no: transfer ? (f.source_doc_no || '').trim() || null : null,
    source_doc_date: transfer ? f.source_doc_date || null : null,
    petitioner_kind: f.petitioner_kind,
    group_size: f.petitioner_kind !== 'individual' ? f.group_size || null : null,
    category: f.category,
    complaint_round: isKn ? f.complaint_round : 1,
    decision_known_date: isKn ? f.decision_known_date || null : null,
    is_multi: !!f.is_multi,
    categories: f.is_multi ? f.categories : [],
    confidential: f.category === 'to_cao' ? true : !!f.confidential,
    field: f.field || null,
    summary: (f.summary || '').trim(),
    conditions: Object.fromEntries(condList.value.filter((c) => f.conditions.includes(c.key)).map((c) => [c.key, true])),
    authority: f.authority || null,
    authority_org: f.authority && f.authority !== 'ban' ? (f.authority_org || '').trim() || null : null,
    duplicate_of: dupOf.value || null,
    note: (f.note || '').trim() || null
  };
  if (!p || (f.project_ref || null) !== (p.project_ref || null) || (f.project_name || '') !== (p.project_name || '')) {
    body.project_ref = f.project_ref || null;
    body.project_name = (f.project_name || '').trim() || null;
  }
  if (!hidden.value) {
    body.anonymous = !!f.anonymous;
    body.petitioners = peopleBody();
  }
  if (!p && f.handler_dept_id) body.handler_dept_id = f.handler_dept_id;
  if (outOfTime.value) toast.push(OUT_OF_TIME, 'default', 8000);
  saving.value = true;
  try {
    if (p) {
      if (p.status !== 'new') {
        delete body.received_date;
        delete body.category;
        delete body.complaint_round;
      }
      await api.put(`/api/citizen/petitions/${p.id}`, body);
      toast.push('Đã lưu thông tin đơn', 'ok');
      emit('saved', { id: p.id });
    } else {
      if (f.handler_id) {
        body.handler_id = f.handler_id;
        body.create_task = !!f.create_task;
      }
      const url = props.fromReception ? `/api/citizen/receptions/${props.fromReception.id}/petition` : '/api/citizen/petitions';
      const res = await api.post(url, body);
      toast.push(`Đã vào sổ đơn ${res?.code || ''}${Number(res?.times_sent) > 1 ? ` (gửi lần thứ ${res.times_sent})` : ''}`, 'ok');
      emit('saved', res || {});
    }
  } catch (e) {
    error.value = e?.status === 403 ? (e?.message || 'Bạn không đủ quyền thực hiện thao tác này') : (e?.message || 'Không lưu được đơn');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.pf-sec {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
  margin: 6px 0 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.pf-sec:first-child {
  border-top: 0;
  padding-top: 0;
  margin-top: 0;
}
.pf-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 14px;
  border-radius: var(--r-sm);
  font-size: 13px;
  background: var(--info-soft);
  border: 1px solid var(--info-border);
  color: var(--info);
}
.pf-note.warn {
  background: var(--warn-soft);
  border-color: var(--warn-border);
  color: var(--warn);
}
.pf-note :deep(svg) {
  flex-shrink: 0;
  margin-top: 2px;
}
.pf-dups {
  flex-direction: column;
  gap: 6px;
}
.pf-dup {
  padding: 2px 0;
}
.pf-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 6px;
}
.pf-checks.col {
  flex-direction: column;
  margin-top: 0;
}
.pf-inline {
  justify-content: flex-end;
}
</style>
