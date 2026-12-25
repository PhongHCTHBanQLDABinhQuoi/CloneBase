<template>
  <div>
    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem cấu hình" :description="forbidden" />
    </div>
    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được cấu hình:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>
    <SkeletonBlock v-else-if="loading" :count="4" :height="80" />

    <template v-else-if="form">
      <p v-if="!canEdit" class="faint">Bạn chỉ được xem cấu hình; người quản lý công tác tiếp công dân mới được sửa.</p>

      <div class="sec-kicker">Thời hạn theo loại đơn</div>
      <p class="faint st-hint">
        Thời hạn mặc định tính theo <strong>ngày làm việc</strong> — đổi được ở ô “Đơn vị” của từng loại đơn.
        Pháp luật có thể thay đổi: Phòng HC-TH rà soát và cập nhật lại căn cứ pháp lý bên dưới mỗi khi có văn bản mới.
        Mốc hiện hành: <strong>Luật số 136/2025/QH15</strong>, hiệu lực 01/7/2026.
      </p>
      <BaseCard v-for="(t, k) in form.types" :key="k" class="st-card">
        <strong>{{ t.label }}</strong>
        <div class="st-grid">
          <label v-for="n in NUMS" :key="n.key">
            <span>{{ n.label }}</span>
            <NInputNumber v-model:value="t[n.key]" :min="n.min" :max="n.max" :show-button="false" :disabled="!canEdit" />
          </label>
          <label>
            <span>Đơn vị xử lý ban đầu</span>
            <NSelect v-model:value="t.initial_unit" :options="UNITS" :disabled="!canEdit" />
          </label>
          <label>
            <span>Đơn vị giải quyết</span>
            <NSelect v-model:value="t.resolve_unit" :options="UNITS" :disabled="!canEdit" />
          </label>
        </div>
        <label class="st-block">
          <span>Căn cứ pháp lý</span>
          <NInput v-model:value="t.basis" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" :maxlength="1500" :disabled="!canEdit" />
        </label>
      </BaseCard>

      <div class="sec-kicker">Nhắc hạn, tra cứu, ký văn bản</div>
      <BaseCard class="st-card">
        <div class="st-grid">
          <label><span>Nhắc trước hạn (ngày làm việc)</span><NInputNumber v-model:value="form.remind_days" :min="0" :max="30" :show-button="false" :disabled="!canEdit" /></label>
          <label><span>Số lượt tra cứu tối đa</span><NInputNumber v-model:value="form.lookup_limit" :min="1" :max="100" :show-button="false" :disabled="!canEdit" /></label>
          <label><span>Khung giới hạn tra cứu (phút)</span><NInputNumber v-model:value="form.lookup_window_min" :min="1" :max="1440" :show-button="false" :disabled="!canEdit" /></label>
          <label><span>Kỳ số liệu báo cáo</span><NSelect v-model:value="form.report_period" :options="PERIODS" :disabled="!canEdit" /></label>
          <label><span>Địa danh trên văn bản</span><NInput v-model:value="form.place" :maxlength="120" :disabled="!canEdit" placeholder="" /></label>
          <label><span>Chức vụ người ký</span><NInput v-model:value="form.signer_title" :maxlength="120" :disabled="!canEdit" placeholder="" /></label>
          <label><span>Họ tên người ký</span><NInput v-model:value="form.signer_name" :maxlength="120" :disabled="!canEdit" placeholder="" /></label>
          <label><span>Ký hiệu văn bản</span><NInput v-model:value="form.doc_symbol" :maxlength="120" :disabled="!canEdit" placeholder="" /></label>
        </div>
        <div class="st-checks">
          <NCheckbox v-model:checked="form.shift_holiday" :disabled="!canEdit">Hạn rơi vào ngày nghỉ thì dời sang ngày làm việc kế tiếp</NCheckbox>
          <NCheckbox v-model:checked="form.create_task_default" :disabled="!canEdit">Mặc định tạo công việc khi giao xử lý</NCheckbox>
          <NCheckbox v-model:checked="form.public_lookup" :disabled="!canEdit">Mở trang tra cứu tình trạng đơn cho công dân</NCheckbox>
        </div>
        <p v-if="meta?.lookup_url" class="faint">Trang tra cứu công khai (chỉ hiển thị tình trạng và mốc ngày):
          <a v-if="safeLookupUrl" :href="safeLookupUrl" target="_blank" rel="noopener noreferrer">{{ meta.lookup_url }}</a>
          <span v-else>{{ meta.lookup_url }}</span>
        </p>
      </BaseCard>

      <div class="sec-kicker">Thẩm quyền, lĩnh vực</div>
      <BaseCard class="st-card">
        <label class="st-block">
          <span>Thẩm quyền — mỗi dòng: mã | nội dung (bắt buộc có mã "ban")</span>
          <NInput v-model:value="authText" type="textarea" :autosize="{ minRows: 5, maxRows: 12 }" :disabled="!canEdit" placeholder="" />
        </label>
        <label class="st-block">
          <span>Lĩnh vực — mỗi dòng một lĩnh vực</span>
          <NInput v-model:value="fieldText" type="textarea" :autosize="{ minRows: 5, maxRows: 12 }" :disabled="!canEdit" placeholder="" />
        </label>
      </BaseCard>

      <div v-if="saveError" class="error-banner" role="alert"><span>{{ saveError }}</span></div>
      <div v-if="canEdit" class="st-actions">
        <BaseButton :loading="saving" @click="save">Lưu cấu hình</BaseButton>
        <BaseButton variant="secondary" :loading="running" @click="runJob">Chạy nhắc hạn ngay</BaseButton>
      </div>
    </template>
  </div>
</template>

<script setup>
// Cấu hình phân hệ: thời hạn, nhắc hạn, tra cứu công khai, danh mục. Sửa theo cờ `can_edit` của API.
import { computed, onMounted, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { citizenApi } from '@/api/citizen';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';

const props = defineProps({ meta: { type: Object, default: null } });
const emit = defineEmits(['saved']);
const toast = useToastStore();

// Chỉ dựng liên kết khi địa chỉ dùng lược đồ http/https. Giá trị như `javascript:` (có thể do cấu hình
// bị đặt sai) KHÔNG được dựng thành thẻ <a> trên trang có dữ liệu công dân. new URL() chuẩn hóa nên
// chặn được cả mẹo chèn tab/xuống dòng vào "javascript:".
const safeLookupUrl = computed(() => {
  const raw = props.meta?.lookup_url;
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const u = new URL(raw, window.location.href);
    return u.protocol === 'http:' || u.protocol === 'https:' ? raw : '';
  } catch (_) {
    return '';
  }
});

const NUMS = [
  { key: 'initial_days', label: 'Xử lý ban đầu', min: 1, max: 90 },
  { key: 'initial_max_days', label: 'Tối đa khi kéo dài', min: 1, max: 120 },
  { key: 'resolve_days', label: 'Giải quyết', min: 1, max: 365 },
  { key: 'complex_days', label: 'Vụ việc phức tạp', min: 0, max: 365 },
  { key: 'ext_days', label: 'Gia hạn mỗi lần', min: 0, max: 365 },
  { key: 'ext_max', label: 'Số lần gia hạn', min: 0, max: 5 }
];
const UNITS = [{ value: 'work', label: 'ngày làm việc' }, { value: 'cal', label: 'ngày lịch' }];
const PERIODS = [{ value: 'calendar', label: 'Theo tháng dương lịch' }, { value: 'cutoff15', label: 'Từ 15 tháng trước đến 14 cuối kỳ' }];
const PLAIN = ['remind_days', 'lookup_limit', 'lookup_window_min', 'report_period', 'place', 'signer_title', 'signer_name', 'doc_symbol', 'shift_holiday', 'create_task_default', 'public_lookup'];

const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const form = ref(null);
const canEdit = ref(false);
const authText = ref('');
const fieldText = ref('');
const saving = ref(false);
const saveError = ref('');
const running = ref(false);

function fill(config) {
  form.value = JSON.parse(JSON.stringify(config || {}));
  authText.value = (config?.authorities || []).map((a) => `${a.value} | ${a.label}`).join('\n');
  fieldText.value = (config?.fields || []).join('\n');
}

async function load() {
  loading.value = true;
  loadError.value = '';
  forbidden.value = '';
  try {
    const res = await citizenApi.config();
    canEdit.value = !!res?.can_edit;
    fill(res?.config);
  } catch (e) {
    form.value = null;
    if (e?.status === 403) forbidden.value = e.message;
    else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    loading.value = false;
  }
}

async function save() {
  saveError.value = '';
  const body = { types: form.value.types };
  for (const k of PLAIN) if (form.value[k] !== null && form.value[k] !== undefined) body[k] = form.value[k];
  body.authorities = authText.value.split('\n').map((l) => {
    const [value, ...rest] = l.split('|');
    return { value: value.trim(), label: rest.join('|').trim() };
  }).filter((a) => a.value && a.label);
  body.fields = fieldText.value.split('\n').map((l) => l.trim()).filter(Boolean);
  saving.value = true;
  try {
    const res = await citizenApi.saveConfig(body);
    if (res?.config) fill(res.config);
    toast.push('Đã lưu cấu hình', 'ok');
    emit('saved');
  } catch (e) {
    saveError.value = e?.message || 'Không lưu được cấu hình';
  } finally {
    saving.value = false;
  }
}

async function runJob() {
  running.value = true;
  try {
    const res = await citizenApi.runDeadlines();
    toast.push(`Đã nhắc ${res?.reminded ?? 0} đơn sắp đến hạn, cảnh báo ${res?.overdue ?? 0} đơn quá hạn`, 'ok');
  } catch (e) {
    toast.push(e?.message || 'Không chạy được tác vụ', 'danger');
  } finally {
    running.value = false;
  }
}

onMounted(load);
defineExpose({ reload: load });
</script>

<style scoped src="./citizen.css"></style>
<style scoped>
.st-hint {
  margin: -4px 0 10px;
  font-size: 13px;
  line-height: 1.55;
  max-width: 78ch;
}
.st-card { margin-bottom: 10px; }
.st-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px 14px; margin-top: 10px; }
.st-grid label, .st-block { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--ink-soft); justify-content: flex-end; }
.st-block { margin-top: 10px; }
.st-checks { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
.st-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
</style>
