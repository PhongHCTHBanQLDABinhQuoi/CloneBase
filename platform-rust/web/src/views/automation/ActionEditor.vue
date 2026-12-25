<template>
  <template v-if="action.type === 'create_task'">
    <p v-if="!meta.has.can_task" class="au-err">Bạn không có quyền giao việc nên không lưu được hành động này.</p>
    <div class="field-group"><label>Tiêu đề công việc *</label><NInput v-model:value="c.title" :maxlength="500" placeholder="Có thể dùng biến, VD: Thực hiện theo đề xuất {{code}}" /></div>
    <div class="field-group"><label>Mô tả</label><NInput v-model:value="c.description" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" :maxlength="4000" /></div>
    <div class="field-group">
      <label>Người chủ trì *</label>
      <RecipientEditor v-model="c.assignee" :roles="meta.roles" :fields="allFields" />
    </div>
    <div class="au-row">
      <div class="field-group"><label>Hạn hoàn thành</label><NSelect :value="c.due.kind" :options="dueOptions" @update:value="changeDue" /></div>
      <div v-if="c.due.kind === 'days'" class="field-group"><label>Số ngày làm việc</label><NInputNumber v-model:value="c.due.days" :min="0" :max="365" :precision="0" /></div>
      <div v-if="c.due.kind === 'var'" class="field-group"><label>Trường ngày</label><FieldInput v-model="c.due.field" :suggestions="allFields" placeholder="VD: obj.due_date" /></div>
      <div class="field-group"><label>Độ ưu tiên</label><NSelect v-model:value="c.priority" :options="priorityOptions" /></div>
    </div>
    <RecipientList v-model="c.followers" label="Người theo dõi" :roles="meta.roles" :fields="allFields" />
    <NCheckbox v-model:checked="c.require_approval">Công việc cần duyệt hoàn thành</NCheckbox>
  </template>

  <template v-else-if="action.type === 'notify'">
    <RecipientList v-model="c.recipients" label="Người nhận *" :roles="meta.roles" :fields="allFields" />
    <div class="field-group"><label>Tiêu đề thông báo *</label><NInput v-model:value="c.title" :maxlength="300" /></div>
    <div class="field-group"><label>Nội dung</label><NInput v-model:value="c.body" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" :maxlength="1000" /></div>
    <div class="field-group">
      <label>Đường dẫn khi bấm thông báo</label>
      <NInput v-model:value="c.link" :maxlength="300" placeholder="Để trống: mở đối tượng của sự kiện. VD: /requests/{{id}}" />
      <span class="faint">Đường dẫn trong hệ thống, bắt đầu bằng "/"</span>
    </div>
  </template>

  <template v-else-if="action.type === 'workflow'">
    <p v-if="!meta.has.workflow" class="au-err">Module Quy trình chưa cài đặt.</p>
    <p class="au-warn">Chạy thủ công và chạy lại hành động này chưa được hỗ trợ.</p>
    <div class="au-row">
      <div class="field-group"><label>Thao tác</label><NSelect v-model:value="c.op" :options="wfOptions" /></div>
      <div class="field-group"><label>Mã số phiếu (id)</label><NInput v-model:value="c.job" :maxlength="100" placeholder="{{id}}" /></div>
    </div>
    <div v-if="c.op === 'fail'" class="field-group"><label>Lý do thất bại *</label><NInput v-model:value="c.reason" :maxlength="300" /></div>
    <div class="field-group"><label>Ghi chú</label><NInput v-model:value="c.note" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" :maxlength="1000" /></div>
    <div v-if="c.op === 'advance'" class="field-group">
      <label>Người xử lý bước sau (không bắt buộc)</label>
      <RecipientEditor v-if="c.assignee" v-model="c.assignee" :roles="meta.roles" :fields="allFields" removable @remove="c.assignee = null" />
      <div v-else><BaseButton variant="secondary" size="sm" @click="c.assignee = { kind: 'user', id: null }">Chỉ định</BaseButton></div>
    </div>
    <p class="faint">Người lưu luật phải đang xử lý hoặc quản lý quy trình của phiếu; nếu không, hành động bị từ chối và ghi lỗi.</p>
  </template>

  <template v-else-if="action.type === 'create_record'">
    <div class="field-group">
      <label>Bảng dữ liệu (bạn có quyền Biên tập) *</label>
      <NSelect :value="c.table_id" :options="meta.tables.map((t) => ({ value: t.id, label: t.name }))" filterable placeholder="Chọn bảng" @update:value="changeTable" />
    </div>
    <p v-if="colError" class="au-err">{{ colError }}</p>
    <div v-for="col in cols" :key="col.id" class="field-group">
      <label>{{ col.name }}{{ col.is_primary || col.required ? ' *' : '' }}</label>
      <NInput :value="valueOf(col.id)" :maxlength="2000" placeholder="Giá trị hoặc biến, VD: {{title}}" @update:value="(v) => setValue(col.id, v)" />
    </div>
  </template>

  <template v-else-if="action.type === 'chat'">
    <div class="field-group">
      <label>Kênh tin nhắn (bạn là thành viên) *</label>
      <NSelect v-model:value="c.conversation_id" :options="meta.conversations.map((x) => ({ value: x.id, label: x.name || `#${x.id}` }))" filterable placeholder="Chọn kênh" />
    </div>
    <div class="field-group"><label>Nội dung tin nhắn *</label><NInput v-model:value="c.body" type="textarea" :autosize="{ minRows: 3, maxRows: 8 }" :maxlength="4000" /></div>
    <NCheckbox v-model:checked="c.card">Gửi dạng thẻ, có nút mở phiếu</NCheckbox>
    <NCheckbox v-if="c.card" v-model:checked="c.confirm">Thêm nút “Xác nhận”, hiện số người đã bấm</NCheckbox>
  </template>

  <template v-else-if="action.type === 'webhook'">
    <div class="field-group"><label>Địa chỉ webhook (https:// hoặc http:// nội bộ) *</label><NInput v-model:value="c.url" :maxlength="500" /></div>
    <p v-if="/^https:/i.test(c.url || '')" class="au-warn">Chạy thủ công và chạy lại webhook HTTPS chưa được hỗ trợ.</p>
    <div class="field-group">
      <label>Khóa ký HMAC-SHA256 (tối thiểu 16 ký tự)</label>
      <NInput v-model:value="c.secret" :maxlength="200" :input-props="{ autocomplete: 'off' }" :placeholder="c.secret_set ? 'Đã có khóa: để trống để giữ nguyên' : 'Để trống: hệ thống tự tạo khóa ngẫu nhiên'" />
      <div v-if="c.secret_set && ruleId && action.id" class="au-secret">
        <BaseButton v-if="!secret" variant="secondary" size="sm" :loading="secretBusy" @click="showSecret">Xem khóa đang lưu</BaseButton>
        <template v-else>
          <code>{{ secret }}</code>
          <BaseButton variant="ghost" size="sm" @click="copySecret">Sao chép</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="secret = ''">Ẩn</BaseButton>
        </template>
      </div>
      <span class="faint">Máy nhận kiểm tra tiêu đề X-QTDH-Signature = "sha256=" + HMAC-SHA256(khóa, X-QTDH-Timestamp + "." + nội dung). Lần xem khóa được ghi nhật ký.</span>
    </div>
    <div class="field-group">
      <label>Trường dữ liệu bổ sung (tên không dấu, số, gạch dưới)</label>
      <div v-for="(f, j) in c.fields" :key="j" class="au-kvrow">
        <NInput v-model:value="f.key" :maxlength="40" placeholder="ten_truong" />
        <NInput v-model:value="f.value" :maxlength="1000" placeholder="Giá trị hoặc biến" />
        <BaseButton variant="ghost" size="sm" aria-label="Bỏ trường" @click="c.fields.splice(j, 1)"><AppIcon name="x" :size="14" /></BaseButton>
      </div>
      <div><BaseButton variant="secondary" size="sm" :disabled="c.fields.length >= 30" @click="c.fields.push({ key: '', value: '' })">Thêm trường</BaseButton></div>
    </div>
  </template>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { automationApi } from '@/api/automation';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import RecipientEditor from './RecipientEditor.vue';
import RecipientList from './RecipientList.vue';
import FieldInput from './FieldInput.vue';
import { PRIORITY, toOptions, WF_OPS } from './meta';

const props = defineProps({
  /** Đối tượng reactive do trình soạn sở hữu; chỉnh trực tiếp action.config. */
  action: { type: Object, required: true },
  meta: { type: Object, required: true },
  allFields: { type: Array, default: () => [] },
  ruleId: { type: Number, default: null }
});
const toast = useToastStore();
const c = computed(() => props.action.config);

const priorityOptions = toOptions(PRIORITY);
const wfOptions = toOptions(WF_OPS);
const dueOptions = [
  { value: 'none', label: 'Không đặt hạn' },
  { value: 'days', label: 'Sau số ngày làm việc' },
  { value: 'var', label: 'Theo trường ngày trong dữ liệu' }
];
function changeDue(kind) {
  c.value.due = kind === 'days' ? { kind, days: 3 } : kind === 'var' ? { kind, field: '' } : { kind };
}

const cols = ref([]);
const colError = ref('');
async function loadCols(tid) {
  cols.value = [];
  colError.value = '';
  if (!tid) return;
  try {
    const t = await automationApi.table(tid);
    if (c.value.table_id !== tid) return;
    cols.value = (t.columns || []).filter((x) => !['formula', 'file'].includes(x.type));
  } catch (e) {
    colError.value = e.message;
  }
}
function changeTable(tid) {
  c.value.table_id = tid;
  c.value.values = [];
}
watch(() => (props.action.type === 'create_record' ? c.value.table_id : null), loadCols, { immediate: true });
const valueOf = (id) => c.value.values.find((v) => v.col_id === id)?.value || '';
function setValue(id, value) {
  const rest = c.value.values.filter((v) => v.col_id !== id);
  c.value.values = value ? [...rest, { col_id: id, value }] : rest;
}

const secret = ref('');
const secretBusy = ref(false);
async function showSecret() {
  secretBusy.value = true;
  try {
    secret.value = (await automationApi.secret(props.ruleId, props.action.id))?.secret || '';
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    secretBusy.value = false;
  }
}
async function copySecret() {
  const ok = await copyToClipboard(secret.value);
  toast.push(ok ? 'Đã sao chép khóa ký' : 'Không sao chép được', ok ? 'ok' : 'danger');
}
</script>

<style scoped>
.au-row { display: flex; flex-wrap: wrap; gap: 10px; }
.au-row > * { flex: 1; min-width: 180px; }
.au-kvrow { display: grid; grid-template-columns: 1fr 2fr auto; gap: 6px; margin-bottom: 6px; }
.au-secret { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 6px; }
.au-secret code { overflow-wrap: anywhere; }
.au-err { color: var(--danger); font-size: 13px; }
.au-warn { color: var(--warn); font-size: 13px; }
</style>
