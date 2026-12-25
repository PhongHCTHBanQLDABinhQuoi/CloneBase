<template>
  <div v-if="ids.length" class="tb-bar">
    <span>Đã chọn <b>{{ ids.length }}</b> công việc</span>
    <BaseButton v-for="a in ACTIONS" :key="a.key" :variant="a.key === 'delete' ? 'danger' : 'secondary'" size="sm" @click="start(a.key)">{{ a.label }}</BaseButton>
    <BaseButton variant="ghost" size="sm" @click="$emit('clear')">Bỏ chọn</BaseButton>
  </div>

  <BaseModal :open="!!kind" :title="title" width="480px" @close="close">
    <template v-if="kind === 'status'">
      <div class="field-group"><label>Trạng thái mới</label><NSelect v-model:value="f.status" :options="STATUS_OPTS" /></div>
      <div v-if="f.status === 'done'" class="field-group">
        <label>Đánh giá chất lượng</label>
        <NSelect v-model:value="f.quality" :options="QUALITY_OPTS" />
        <div class="faint">Chỉ ghi vào những việc cần duyệt mà bạn là người duyệt.</div>
      </div>
      <div v-if="f.status === 'done' || f.status === 'cancelled'" class="field-group">
        <label>{{ f.status === 'cancelled' ? 'Lý do hủy *' : 'Ghi chú' }}</label>
        <NInput v-model:value="f.note" type="textarea" :rows="3" :maxlength="2000" />
      </div>
    </template>

    <template v-else-if="kind === 'due'">
      <div class="field-group"><label>Cách đổi hạn</label><NSelect v-model:value="f.due_mode" :options="DUE_OPTS" /></div>
      <div v-if="f.due_mode === 'set'" class="field-group">
        <label>Hạn mới *</label>
        <NDatePicker v-model:formatted-value="f.due_date" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" />
      </div>
      <div v-else class="field-group">
        <label>Số ngày dời * (số âm để kéo sớm lên)</label>
        <NInputNumber v-model:value="f.shift_days" :min="-365" :max="365" :precision="0" style="width: 100%" />
      </div>
    </template>

    <div v-else-if="kind === 'assignee'" class="field-group"><label>Người chủ trì mới *</label><UserSelect v-model="f.assignee_id" /></div>
    <div v-else-if="kind === 'followers'" class="field-group"><label>Thêm người theo dõi *</label><UserSelect v-model="f.user_ids" multiple /></div>

    <template v-else-if="kind === 'move'">
      <div class="field-group">
        <label>Dự án đích *</label>
        <NSelect v-model:value="f.project_id" :options="projectOpts" filterable placeholder="Chọn dự án" @update:value="loadSections" />
      </div>
      <div v-if="f.project_id > 0" class="field-group">
        <label>Nhóm việc</label>
        <NSelect v-model:value="f.section_id" :options="sections" :loading="loadingSections" clearable placeholder="Chưa phân nhóm" />
      </div>
    </template>

    <template v-else-if="kind === 'labels'">
      <div class="field-group"><label>Cách gắn</label><NSelect v-model:value="f.label_mode" :options="LABEL_MODES" /></div>
      <div class="field-group"><label>Nhãn</label><NSelect v-model:value="f.labels" multiple :options="labels.map((l) => ({ value: l.id, label: l.name }))" /></div>
    </template>

    <template v-else-if="kind === 'flags'">
      <div class="field-group"><label>Khẩn cấp</label><NSelect v-model:value="f.is_urgent" :options="FLAG_OPTS" /></div>
      <div class="field-group"><label>Quan trọng</label><NSelect v-model:value="f.is_important" :options="FLAG_OPTS" /></div>
    </template>

    <p v-else-if="kind === 'delete'">Xóa {{ ids.length }} công việc đã chọn kèm các việc con? Chỉ xóa được việc bạn giao hoặc thuộc dự án bạn quản lý.</p>

    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Đóng</BaseButton>
      <BaseButton :variant="kind === 'delete' ? 'danger' : 'primary'" :loading="saving" @click="submit">{{ kind === 'delete' ? 'Xóa' : 'Áp dụng' }}</BaseButton>
    </template>
  </BaseModal>

  <BaseModal :open="!!result" title="Kết quả thao tác hàng loạt" width="640px" @close="result = null">
    <template v-if="result">
      <p>Thành công <b>{{ result.ok }}</b> · không thực hiện được <b>{{ result.failed.length }}</b></p>
      <div class="tb-scroll">
        <table class="tb-table">
          <thead><tr><th>Mã</th><th>Công việc</th><th>Lý do</th></tr></thead>
          <tbody>
            <tr v-for="x in result.failed" :key="x.id"><td class="mono">{{ x.code }}</td><td>{{ x.title || '—' }}</td><td>{{ x.error }}</td></tr>
          </tbody>
        </table>
      </div>
    </template>
    <template #footer><BaseButton @click="result = null">Đóng</BaseButton></template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { showWarnings } from './tasksShared';

const props = defineProps({
  ids: { type: Array, default: () => [] },
  projects: { type: Array, default: () => [] },
  labels: { type: Array, default: () => [] }
});
const emit = defineEmits(['clear', 'done']);
const toast = useToastStore();

const ACTIONS = [
  { key: 'status', label: 'Đổi trạng thái', title: 'Đổi trạng thái' },
  { key: 'due', label: 'Đổi hạn', title: 'Đổi hạn hoàn thành' },
  { key: 'assignee', label: 'Người chủ trì', title: 'Đổi người chủ trì' },
  { key: 'followers', label: 'Theo dõi', title: 'Thêm người theo dõi' },
  { key: 'move', label: 'Chuyển dự án', title: 'Chuyển dự án / nhóm việc' },
  { key: 'labels', label: 'Nhãn', title: 'Cập nhật nhãn' },
  { key: 'flags', label: 'Cờ', title: 'Cờ khẩn cấp, quan trọng' },
  { key: 'delete', label: 'Xóa', title: 'Xóa công việc' }
];
const STATUS_OPTS = [
  { value: 'doing', label: 'Bắt đầu thực hiện' },
  { value: 'todo', label: 'Về chưa thực hiện' },
  { value: 'done', label: 'Hoàn thành' },
  { value: 'cancelled', label: 'Hủy công việc' },
  { value: 'reopen', label: 'Mở lại' }
];
const QUALITY_OPTS = [{ value: 'dat', label: 'Đạt' }, { value: 'khong_dat', label: 'Không đạt' }];
const DUE_OPTS = [{ value: 'set', label: 'Đặt hạn mới' }, { value: 'shift', label: 'Dời hạn hiện tại theo số ngày' }];
const LABEL_MODES = [{ value: 'add', label: 'Thêm nhãn' }, { value: 'remove', label: 'Bỏ nhãn' }, { value: 'set', label: 'Thay toàn bộ (để trống: gỡ hết)' }];
const FLAG_OPTS = [{ value: -1, label: 'Giữ nguyên' }, { value: 1, label: 'Bật' }, { value: 0, label: 'Tắt' }];

const kind = ref('');
const saving = ref(false);
const result = ref(null);
const sections = ref([]);
const loadingSections = ref(false);
const f = reactive({});

const title = computed(() => `${ACTIONS.find((a) => a.key === kind.value)?.title || ''} (${props.ids.length} việc)`);
const projectOpts = computed(() => [{ value: 0, label: '— Bỏ khỏi dự án —' }, ...props.projects.map((p) => ({ value: p.id, label: p.name }))]);

function start(key) {
  Object.assign(f, {
    status: 'doing', quality: 'dat', note: '', due_mode: 'set', due_date: null, shift_days: null,
    assignee_id: null, user_ids: [], project_id: null, section_id: null, label_mode: 'add', labels: [], is_urgent: -1, is_important: -1
  });
  sections.value = [];
  kind.value = key;
}
function close() { if (!saving.value) kind.value = ''; }

async function loadSections(pid) {
  f.section_id = null;
  sections.value = [];
  if (!(pid > 0)) return;
  loadingSections.value = true;
  try {
    const r = await tasksApi.projectDetail(pid);
    if (f.project_id === pid) sections.value = (r.sections || []).map((s) => ({ value: s.id, label: s.name }));
  } catch (e) {
    toast.push(e.message, 'error');
  } finally {
    loadingSections.value = false;
  }
}

/** Thân yêu cầu theo đúng lược đồ POST /api/tasks/bulk; thiếu dữ liệu thì trả chuỗi báo lỗi. */
function payload() {
  const body = { ids: [...props.ids], action: kind.value };
  switch (kind.value) {
    case 'status':
      body.status = f.status;
      if (f.status === 'done') body.quality = f.quality;
      if (f.status === 'cancelled' && !f.note.trim()) return 'Nhập lý do hủy';
      if ((f.status === 'done' || f.status === 'cancelled') && f.note.trim()) body.note = f.note.trim();
      break;
    case 'due':
      body.due_mode = f.due_mode;
      if (f.due_mode === 'set') {
        if (!f.due_date) return 'Chọn hạn mới';
        body.due_date = f.due_date;
      } else {
        if (!f.shift_days) return 'Nhập số ngày dời';
        body.shift_days = f.shift_days;
      }
      break;
    case 'assignee':
      if (!f.assignee_id) return 'Chọn người chủ trì mới';
      body.assignee_id = f.assignee_id;
      break;
    case 'followers':
      if (!f.user_ids.length) return 'Chọn người theo dõi';
      body.user_ids = f.user_ids;
      break;
    case 'move':
      if (f.project_id === null) return 'Chọn dự án đích';
      // Máy chủ hiểu thiếu project_id là "bỏ khỏi dự án" nên luôn gửi rõ.
      body.project_id = f.project_id || null;
      body.section_id = f.project_id ? f.section_id || null : null;
      break;
    case 'labels':
      if (f.label_mode !== 'set' && !f.labels.length) return 'Chọn nhãn';
      body.label_mode = f.label_mode;
      body.labels = f.labels;
      break;
    case 'flags':
      if (f.is_urgent < 0 && f.is_important < 0) return 'Chọn ít nhất một cờ để thay đổi';
      if (f.is_urgent >= 0) body.is_urgent = !!f.is_urgent;
      if (f.is_important >= 0) body.is_important = !!f.is_important;
      break;
    default:
  }
  return body;
}

async function submit() {
  const body = payload();
  if (typeof body === 'string') return toast.push(body, 'warning');
  saving.value = true;
  try {
    const r = await tasksApi.bulk(body);
    kind.value = '';
    const failed = r?.failed || [];
    if (failed.length) result.value = { ok: r.ok || 0, failed };
    else toast.push(`Đã xử lý ${r?.ok || 0} công việc.`, 'success');
    const warnings = [...new Set((r?.done || []).flatMap((x) => x.warnings || []))];
    showWarnings(toast, { warnings: warnings.slice(0, 3) });
    emit('done');
  } catch (e) {
    toast.push(e.message, 'error');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.tb-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 14px; border-radius: var(--r); background: var(--accent-soft); margin-bottom: 12px; font-size: 13px; }
.tb-scroll { max-height: 50vh; overflow: auto; }
.tb-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tb-table th, .tb-table td { border-bottom: 1px solid var(--border); padding: 5px 8px; text-align: left; vertical-align: top; }
</style>
