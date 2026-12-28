<template>
  <BaseModal :open="open" :title="title" width="760px" @close="$emit('close')">
    <form id="mt-form" class="mt-form" @submit.prevent="submit">
      <div class="field-group"><label>Tiêu đề *</label><NInput v-model:value="f.title" maxlength="300" /></div>
      <div class="field-row">
        <div class="field-group"><label>Loại cuộc họp *</label><NSelect v-model:value="f.kind" :options="optionsOf(meta.kinds)" @update:value="onKind" /></div>
        <div class="field-group">
          <label>{{ mode === 'series' ? 'Áp dụng từ ngày' : repeat ? 'Ngày bắt đầu lặp' : 'Ngày bắt đầu *' }}</label>
          <input v-model="f.date" type="date" class="mt-input" :disabled="mode === 'following'" :min="mode === 'series' || repeat ? todayIso() : undefined" required @change="onDateChange" />
        </div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Giờ bắt đầu *</label><input v-model="f.start_time" type="time" class="mt-input" required @change="onStartTimeChange" /></div>
        <div class="field-group">
          <label>Kết thúc *</label>
          <div class="mt-row">
            <input v-model="f.end_time" type="time" class="mt-input" required aria-label="Giờ kết thúc" @change="updateDur" />
            <input v-if="mode === 'edit' || (mode === 'create' && !repeat)" v-model="f.end_date" type="date" class="mt-input" :min="f.date" aria-label="Ngày kết thúc (nếu nhiều ngày)" />
          </div>
        </div>
      </div>
      <div v-if="!repeat && mode !== 'series' && f.date" class="field-group">
        <NCheckbox v-model:checked="showGrid">Tìm giờ trống (xem lịch bận của người được mời)</NCheckbox>
        <FreeBusyGrid
          v-if="showGrid" :date="f.date" :user-ids="gridUsers" :room-id="f.room_id" :exclude-id="meeting?.id || null"
          :start="f.start_time" :end="f.end_time" @pick="pickStart"
        />
      </div>
      <div class="field-row">
        <div class="field-group"><label>Phòng họp</label><NSelect v-model:value="f.room_id" clearable :options="roomOpts" placeholder="Không dùng phòng" /></div>
        <div class="field-group"><label>Địa điểm khác</label><NInput v-model:value="f.location" maxlength="300" :disabled="!!f.room_id" placeholder="Khi không dùng phòng họp" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Chủ trì</label><UserSelect v-model="f.chair_id" placeholder="Mặc định là tôi" /></div>
        <div class="field-group"><label>Chủ trì ngoài danh sách</label><NInput v-model:value="f.chair_text" maxlength="200" :disabled="!!f.chair_id" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Thư ký</label><UserSelect v-model="f.secretary_id" /></div>
        <div class="field-group"><label>Phòng phụ trách</label><DeptSelect v-model="f.department_id" /></div>
      </div>
      <div class="field-group"><label>Thành phần tham dự</label><UserSelect v-model="f.member_ids" multiple :disabled="f.all_staff" /></div>
      <div class="field-row">
        <div class="field-group"><label>Thêm cả phòng</label><DeptSelect v-model="f.member_dept_ids" multiple :disabled="f.all_staff" /></div>
        <div v-if="repeat || mode === 'series'" class="field-group">
          <label>Theo vai trò</label><NSelect v-model:value="f.member_roles" multiple :options="optionsOf(meta.series?.roles)" />
        </div>
      </div>
      <div class="mt-row">
        <NCheckbox v-model:checked="f.all_staff">Toàn cơ quan</NCheckbox>
        <NCheckbox v-model:checked="f.in_week_schedule">Đưa vào lịch công tác tuần (mọi người xem được)</NCheckbox>
      </div>
      <div class="field-group"><label>Nhãn thành phần trên lịch tuần</label><NInput v-model:value="f.participants_text" maxlength="1000" placeholder="Để trống để tự ghép từ danh sách" /></div>
      <div class="field-group"><label>Khách mời (mỗi dòng một khách)</label><NInput v-model:value="f.guests" type="textarea" :rows="2" maxlength="3000" /></div>
      <div class="field-group"><label>Nội dung dự kiến</label><NInput v-model:value="f.agenda" type="textarea" :rows="3" maxlength="20000" /></div>

      <div v-if="mode === 'create'" class="field-group">
        <label for="mt-files">Tài liệu đính kèm</label>
        <input id="mt-files" type="file" multiple @change="(e) => (files = Array.from(e.target.files || []))" />
      </div>

      <NCheckbox v-if="mode === 'create'" v-model:checked="repeat">Lặp lại</NCheckbox>
      <div v-if="repeat || mode === 'series'" class="mt-card mt-soft mt-stack">
        <div class="mt-row">
          <NSelect v-model:value="f.freq" :options="optionsOf(meta.series?.freqs)" class="mt-sel" aria-label="Kiểu lặp" />
          <template v-if="f.freq !== 'daily'">
            <span>Cách</span><NInputNumber v-model:value="f.interval_n" :min="1" :max="12" class="mt-num-in" />
            <span>{{ f.freq === 'weekly' ? 'tuần' : 'tháng' }} một lần</span>
          </template>
        </div>
        <NCheckboxGroup v-if="f.freq === 'weekly'" v-model:value="f.weekdays">
          <div class="mt-row"><NCheckbox v-for="(w, i) in WEEKDAY_NAMES" :key="i" :value="i + 1" :label="w" /></div>
        </NCheckboxGroup>
        <div v-if="f.freq === 'monthly'" class="mt-row">
          <NSelect v-model:value="f.monthly_mode" :options="monthlyOpts" class="mt-sel" aria-label="Kiểu lặp hằng tháng" />
          <NInputNumber v-if="f.monthly_mode === 'day'" v-model:value="f.month_day" :min="1" :max="31" placeholder="Ngày" class="mt-num-in" />
          <template v-else>
            <NSelect v-model:value="f.nth" :options="nthOpts" class="mt-sel" placeholder="Tuần thứ" />
            <NSelect v-model:value="f.nth_weekday" :options="weekdayOpts" class="mt-sel" placeholder="Thứ" />
          </template>
        </div>
        <div class="mt-row">
          <NSelect v-model:value="f.end_mode" :options="endOpts" class="mt-sel" aria-label="Điều kiện kết thúc" />
          <input v-if="f.end_mode === 'until'" v-model="f.until_date" type="date" class="mt-input" aria-label="Lặp đến ngày" />
          <NInputNumber v-if="f.end_mode === 'count'" v-model:value="f.count_limit" :min="1" :max="1000" placeholder="Số lần" class="mt-num-in" />
          <NCheckbox v-if="f.freq !== 'daily'" v-model:checked="f.skip_holidays">Bỏ qua ngày lễ</NCheckbox>
        </div>
        <div v-if="preview?.invalid" class="mt-warn">{{ preview.invalid }}</div>
        <div v-else-if="preview" class="faint">
          <div>{{ preview.rule_text }} — {{ preview.total }} lần trong {{ preview.horizon_days }} ngày tới, {{ preview.member_count }} người.</div>
          <div v-if="preview.dates?.length">Ngày họp: {{ preview.dates.slice(0, 12).map((d) => fmtDate(d)).join(', ') }}<template v-if="preview.dates.length > 12">…</template></div>
          <div v-if="preview.skipped_holidays?.length">Bỏ qua ngày lễ: {{ preview.skipped_holidays.map((h) => `${fmtDate(h.date)} ${h.name || ''}`).join(', ') }}</div>
          <div v-if="preview.capacity_warning" class="mt-warn">{{ preview.capacity_warning }}</div>
          <div v-if="preview.conflicts?.length" class="mt-warn">
            Trùng phòng {{ preview.conflicts.length }} lần:
            <div v-for="c in preview.conflicts.slice(0, 8)" :key="c.date">{{ fmtDate(c.date) }} {{ hm(c.conflict_start) }}–{{ hm(c.conflict_end) }} {{ c.conflict_title || '' }}</div>
          </div>
        </div>
      </div>

      <div v-if="check && (check.room_conflict || check.capacity_warning || check.member_conflicts?.length)" class="mt-warn" role="status">
        <div v-if="check.room_conflict">
          Phòng đã có lịch {{ fmtDateTime(check.room_conflict.start_at) }} – {{ fmtDateTime(check.room_conflict.end_at) }}: {{ check.room_conflict.title }}
        </div>
        <div v-if="check.capacity_warning">{{ check.capacity_warning }}</div>
        <div v-for="(c, i) in (check.member_conflicts || []).slice(0, 8)" :key="i">
          {{ c.user_name }} bận {{ hm(c.start_at) }}–{{ hm(c.end_at) }} {{ fmtDate(c.start_at) }}: {{ c.title }}
        </div>
      </div>
      <div v-if="error" class="error-banner" role="alert">{{ error }}</div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton type="submit" form="mt-form" :loading="saving">{{ mode === 'create' ? 'Tạo' : 'Lưu thay đổi' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { NCheckbox, NCheckboxGroup, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { meetingsApi } from '@/api/meetings';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime, todayIso } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import FreeBusyGrid from './FreeBusyGrid.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { WEEKDAY_NAMES, addDays, hm, optionsOf, showSeriesResult } from './util';

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: 'create' }, // create | edit | following | series
  meeting: { type: Object, default: null },
  series: { type: Object, default: null },
  prefill: { type: Object, default: null },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const blank = () => ({
  title: '', kind: 'topic', date: todayIso(), end_date: '', start_time: '08:00', end_time: '09:30',
  room_id: null, location: '', chair_id: null, chair_text: '', secretary_id: null, department_id: null,
  member_ids: [], member_dept_ids: [], member_roles: [], all_staff: false, in_week_schedule: false,
  participants_text: '', guests: '', agenda: '',
  freq: 'weekly', interval_n: 1, weekdays: [1], monthly_mode: 'day', month_day: null, nth: null, nth_weekday: null,
  end_mode: 'never', until_date: '', count_limit: null, skip_holidays: true
});
const f = reactive(blank());
const repeat = ref(false);
const showGrid = ref(false);
const gridUsers = computed(() => [...new Set([f.chair_id, f.secretary_id, ...f.member_ids].filter(Boolean))]);
function pickStart(t) {
  f.start_time = t;
  onStartTimeChange();
}
const files = ref([]);
const check = ref(null);
const preview = ref(null);
const error = ref('');
const saving = ref(false);
let membersAtOpen = '';
let agendaAtOpen = '';
let timer = null;
let seq = 0;

const title = computed(() => ({
  create: 'Tạo cuộc họp',
  edit: 'Sửa cuộc họp',
  following: 'Sửa lần này và các lần sau',
  series: 'Sửa cuộc họp lặp lại'
}[props.mode]));

const roomOpts = computed(() => (props.meta.rooms || [])
  .filter((r) => r.active || r.id === f.room_id)
  .map((r) => ({ value: r.id, label: r.capacity ? `${r.name} (${r.capacity} chỗ)` : r.name })));
const monthlyOpts = [{ value: 'day', label: 'Theo ngày trong tháng' }, { value: 'nth', label: 'Theo thứ trong tuần' }];
const nthOpts = [1, 2, 3, 4, 5].map((n) => ({ value: n, label: `Tuần thứ ${n}` })).concat({ value: -1, label: 'Tuần cuối' });
const weekdayOpts = WEEKDAY_NAMES.map((label, i) => ({ value: i + 1, label }));
const endOpts = [{ value: 'never', label: 'Không thời hạn' }, { value: 'until', label: 'Đến ngày' }, { value: 'count', label: 'Theo số lần' }];

const memberKey = () => JSON.stringify([[...f.member_ids].sort(), [...f.member_dept_ids].sort(), f.all_staff]);

function fillTemplate(src) {
  for (const k of ['title', 'kind', 'location', 'chair_text', 'participants_text', 'guests', 'agenda']) f[k] = src[k] || (k === 'kind' ? 'topic' : '');
  for (const k of ['room_id', 'chair_id', 'secretary_id', 'department_id']) f[k] = src[k] || null;
  f.all_staff = !!src.all_staff;
  f.in_week_schedule = !!src.in_week_schedule;
}

let lastDurMin = 90;
function toMin(t) {
  const [h, m] = String(t || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}
function fromMin(mins) {
  const c = Math.max(0, Math.min(23 * 60 + 59, mins));
  return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`;
}
function updateDur() {
  const s = toMin(f.start_time);
  const e = toMin(f.end_time);
  if (s !== null && e !== null && e > s) lastDurMin = e - s;
}
function onStartTimeChange() {
  const s = toMin(f.start_time);
  if (s !== null && lastDurMin > 0) f.end_time = fromMin(s + lastDurMin);
}
// Giờ tròn kế tiếp nếu còn trong giờ làm việc; giờ nghỉ trưa thì đầu buổi chiều; hết giờ thì đầu sáng hôm sau.
function defaultDateTime() {
  const hours = props.meta?.workHours || {};
  const [mStart, mEnd] = (hours.morning || ['07:30', '11:30']).map(toMin);
  const [aStart, aEnd] = (hours.afternoon || ['13:00', '17:00']).map(toMin);
  const next = (new Date().getHours() + 1) * 60;
  let day = todayIso();
  let start = next;
  if (next < mStart) start = mStart;
  else if (next >= mEnd && next < aStart) start = aStart;
  else if (next >= aEnd) {
    day = addDays(day, 1);
    start = mStart;
  }
  return { date: day, start_time: fromMin(start), end_time: fromMin(start + 60) };
}

// Đổi ngày bắt đầu của lịch nhiều ngày thì ngày kết thúc dời theo cùng khoảng cách.
let lastDate = '';
function onDateChange() {
  if (f.end_date && lastDate && f.date) {
    const gap = Math.round((new Date(`${f.date}T00:00:00`) - new Date(`${lastDate}T00:00:00`)) / 86400000);
    f.end_date = addDays(f.end_date, gap);
  }
  lastDate = f.date;
}

function init() {
  Object.assign(f, blank());
  repeat.value = false;
  files.value = [];
  check.value = null;
  preview.value = null;
  error.value = '';
  const m = props.meeting;
  const s = props.series;
  if (m) {
    fillTemplate({ ...m, agenda: m.agenda_text });
    f.date = m.start_at.slice(0, 10);
    f.end_date = m.end_at.slice(0, 10) === f.date ? '' : m.end_at.slice(0, 10);
    f.start_time = hm(m.start_at);
    f.end_time = hm(m.end_at);
    f.member_ids = (m.members || []).map((x) => x.user_id);
  } else if (s) {
    fillTemplate(s);
    f.start_time = s.start_time;
    f.end_time = s.end_time;
    for (const k of ['member_ids', 'member_dept_ids', 'member_roles', 'weekdays']) f[k] = [...(s[k] || [])];
    f.freq = s.freq;
    f.interval_n = s.interval_n || 1;
    f.monthly_mode = s.monthly_mode || 'day';
    f.month_day = s.month_day ?? null;
    f.nth = s.nth ?? null;
    f.nth_weekday = s.nth_weekday ?? null;
    f.end_mode = s.end_mode || 'never';
    f.until_date = s.until_date || '';
    f.count_limit = s.count_limit ?? null;
    f.skip_holidays = !!s.skip_holidays;
  } else {
    const dt = defaultDateTime();
    f.date = dt.date;
    f.start_time = dt.start_time;
    f.end_time = dt.end_time;
    if (props.prefill) {
      if (props.prefill.date) f.date = props.prefill.date;
      if (props.prefill.room_id) f.room_id = props.prefill.room_id;
      if (props.prefill.repeat) {
        repeat.value = true;
        f.freq = 'weekly';
        f.in_week_schedule = true;
      }
      if (props.prefill.copy) {
        fillTemplate({ ...props.prefill.copy, agenda: props.prefill.copy.agenda_text });
        f.start_time = hm(props.prefill.copy.start_at) || f.start_time;
        f.end_time = hm(props.prefill.copy.end_at) || f.end_time;
        f.member_ids = (props.prefill.copy.members || []).map((x) => x.user_id);
      }
    }
  }
  updateDur();
  lastDate = f.date;
  membersAtOpen = memberKey();
  agendaAtOpen = f.agenda;
}

function onKind(k) {
  if (props.mode !== 'create') return;
  if (k === 'flag_ceremony') {
    f.all_staff = true;
    f.in_week_schedule = true;
    if (!f.title.trim()) f.title = 'Lễ chào cờ đầu tuần';
  } else if (k === 'weekly_briefing') {
    f.in_week_schedule = true;
    if (!f.title.trim()) f.title = 'Giao ban công tác tuần';
  } else if (k === 'business_trip') {
    f.room_id = null;
  }
}

function templateBody() {
  return {
    title: f.title.trim(), kind: f.kind,
    room_id: f.room_id, location: f.room_id ? null : f.location.trim(),
    chair_id: f.chair_id, chair_text: f.chair_id ? null : f.chair_text.trim(),
    secretary_id: f.secretary_id, department_id: f.department_id,
    guests: f.guests, agenda: f.agenda, participants_text: f.participants_text,
    all_staff: f.all_staff, in_week_schedule: f.in_week_schedule
  };
}
function ruleBody() {
  return {
    freq: f.freq, interval_n: f.interval_n || 1, weekdays: f.weekdays,
    monthly_mode: f.freq === 'monthly' ? f.monthly_mode : null,
    month_day: f.month_day, nth: f.nth, nth_weekday: f.nth_weekday,
    end_mode: f.end_mode, until_date: f.end_mode === 'until' ? f.until_date : null,
    count_limit: f.end_mode === 'count' ? f.count_limit : null,
    skip_holidays: f.skip_holidays
  };
}
const peopleBody = () => ({ member_ids: f.member_ids, member_dept_ids: f.member_dept_ids });
const times = () => ({
  start_at: `${f.date} ${f.start_time}`,
  end_at: `${(!repeat.value && f.end_date) || f.date} ${f.end_time}`
});

function seriesBody() {
  const base = { ...templateBody(), ...ruleBody(), ...peopleBody(), member_roles: f.member_roles };
  return props.mode === 'series'
    ? { ...base, start_time: f.start_time, end_time: f.end_time, from_date: f.date }
    : { ...base, ...times() };
}

async function refreshCheck() {
  const my = ++seq;
  if (!props.open || !f.date || !f.start_time || !f.end_time) return;
  try {
    if (repeat.value || props.mode === 'series') {
      const body = seriesBody();
      if (props.mode === 'series') Object.assign(body, { series_id: props.series.id, start_date: f.date });
      body.title = body.title || 'Cuộc họp';
      const r = await meetingsApi.seriesPreview(body);
      if (my === seq) { preview.value = r; check.value = null; }
    } else {
      const r = await meetingsApi.check({
        ...times(), ...peopleBody(), room_id: f.room_id, chair_id: f.chair_id, secretary_id: f.secretary_id,
        all_staff: f.all_staff, exclude_id: props.meeting?.id
      });
      if (my === seq) { check.value = r; preview.value = null; }
    }
  } catch {
    // Cảnh báo trùng lịch chỉ là trợ giúp; máy chủ vẫn kiểm lại khi lưu.
    if (my === seq) { check.value = null; preview.value = null; }
  }
}

watch(() => props.open, (v) => { if (v) init(); }, { immediate: true });
watch(
  () => JSON.stringify([f.date, f.end_date, f.start_time, f.end_time, f.room_id, f.chair_id, f.secretary_id, memberKey(), f.member_roles, ruleBody(), repeat.value, props.open]),
  () => { clearTimeout(timer); timer = setTimeout(refreshCheck, 450); }
);
onBeforeUnmount(() => clearTimeout(timer));

function reportSave(r) {
  const warn = r?.warnings?.length || 0;
  const conflicts = r?.conflicts?.length || 0;
  const parts = [];
  if (r?.created !== undefined) parts.push(`tạo ${r.created}`);
  if (r?.updated !== undefined) parts.push(`cập nhật ${r.updated}`);
  if (r?.removed !== undefined) parts.push(`gỡ ${r.removed}`);
  if (r?.cancelled !== undefined) parts.push(`hủy ${r.cancelled}`);
  const summary = parts.length ? ` (${parts.join(', ')})` : '';
  // Thao tác trên chuỗi: trùng phòng / trùng lịch phải xử lý tay nên hiện thành bảng.
  if ((repeat.value || props.mode === 'series' || props.mode === 'following') && (conflicts || warn)) {
    const scopeNote = props.mode === 'create' ? '' : ' Thay đổi chỉ áp dụng cho các lần họp chưa diễn ra.';
    showSeriesResult({ title: 'Đã lưu cuộc họp lặp lại', summary: `Đã lưu${summary}.${scopeNote}`, conflicts: r.conflicts || [], warnings: r.warnings || [] });
    return;
  }
  if (conflicts) toast.push(`Đã lưu${summary}. ${conflicts} lần họp trùng phòng — xem chi tiết chuỗi để bố trí lại phòng.`, 'warn', 7000);
  else if (warn) toast.push(`Đã lưu${summary}. Có ${warn} trường hợp thành viên trùng lịch.`, 'warn', 6000);
  else toast.push(`Đã lưu${summary}`, 'ok');
}

async function submit() {
  if (saving.value) return;
  error.value = '';
  if (!f.title.trim() || !f.date) { error.value = 'Cần nhập tiêu đề và ngày.'; return; }
  saving.value = true;
  try {
    let fileIds = [];
    if (props.mode === 'create' && files.value.length) {
      const up = await api.upload(files.value);
      fileIds = (up || []).map((x) => x.id);
    }
    let r;
    let out = {};
    if (props.mode === 'series') {
      r = await meetingsApi.updateSeries(props.series.id, seriesBody());
      out = { seriesId: props.series.id };
    } else if (repeat.value) {
      r = await meetingsApi.createSeries({ ...seriesBody(), file_ids: fileIds });
      out = { seriesId: r.id };
    } else if (props.mode === 'create') {
      r = await meetingsApi.create({ ...templateBody(), ...peopleBody(), ...times(), file_ids: fileIds });
      out = { id: r.id };
    } else {
      // Chỉ gửi thành phần khi người dùng thực sự đổi (tránh ghi đè thành phần của chuỗi).
      const body = { ...templateBody(), ...times() };
      if (memberKey() !== membersAtOpen) Object.assign(body, peopleBody());
      if (f.agenda === agendaAtOpen) delete body.agenda;
      if (props.mode === 'following') body.scope = 'following';
      r = await meetingsApi.update(props.meeting.id, body);
      out = { id: props.meeting.id };
    }
    reportSave(r);
    emit('saved', out);
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.mt-form { max-height: 68vh; overflow-y: auto; padding-right: 4px; display: flex; flex-direction: column; gap: 8px; }
.mt-form .field-group { margin-bottom: 6px; }
.mt-num-in { width: 110px; }
</style>
