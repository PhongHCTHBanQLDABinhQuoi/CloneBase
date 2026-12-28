<template>
  <div>
    <StateView v-if="loading" state="loading" />
    <StateView v-else-if="error" state="error" :message="error" @retry="load" />

    <template v-else-if="data">
      <p v-if="!data.can_edit" class="ipm-note">Chỉ xem — sửa cấu hình cần quyền quản lý hoặc tài chính dự án.</p>

      <BaseCard v-if="rule" class="ipm-block">
        <h3 class="ipm-card-title ipm-report-h">Căn cứ giải ngân</h3>
        <NCheckbox :checked="rule.required" :disabled="!rule.can_edit || busy === 'rule'" @update:checked="saveRule">
          Bắt buộc gắn phiếu đề xuất đã duyệt khi ghi nhận giải ngân
        </NCheckbox>
        <p v-if="!rule.can_edit" class="faint">Chỉ Phòng Kế hoạch – Tài chính được đổi quy định này.</p>
      </BaseCard>

      <BaseCard class="ipm-block">
        <div class="ipm-card-head">
          <h3 class="ipm-card-title">Danh mục</h3>
          <NSelect v-model:value="catKey" :options="catOptions" aria-label="Chọn danh mục" class="ipm-cat-sel" />
        </div>
        <template v-if="cat">
          <p class="faint">{{ cat.basis }}<template v-if="cat.customized"> · Đã tùy chỉnh.</template></p>
          <div v-for="(it, i) in items" :key="i" class="ipm-cat-row">
            <NSelect v-if="cat.phased" v-model:value="it.phase" :options="phaseOptions" :disabled="!data.can_edit" aria-label="Giai đoạn" />
            <NInput v-model:value="it.code" :disabled="!data.can_edit" :maxlength="30" placeholder="Mã" />
            <NInput v-model:value="it.name" :disabled="!data.can_edit" :maxlength="300" placeholder="Tên" />
            <NInput v-model:value="it.note" :disabled="!data.can_edit" :maxlength="500" placeholder="Ghi chú, căn cứ" />
            <template v-if="data.can_edit">
              <BaseButton variant="ghost" size="sm" :disabled="i === 0" aria-label="Chuyển lên" @click="moveItem(i, -1)">↑</BaseButton>
              <BaseButton variant="ghost" size="sm" :disabled="i === items.length - 1" aria-label="Chuyển xuống" @click="moveItem(i, 1)">↓</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="items.splice(i, 1)">Bỏ</BaseButton>
            </template>
          </div>
          <div v-if="data.can_edit" class="ipm-row-actions">
            <BaseButton variant="secondary" size="sm" @click="items.push({ code: '', name: '', note: '', phase: cat.phased ? 'prepare' : undefined })">Thêm mục</BaseButton>
            <BaseButton size="sm" :loading="busy === 'cat'" @click="saveCatalog">Lưu danh mục</BaseButton>
            <BaseButton v-if="cat.customized" variant="danger" size="sm" @click="askReset = true">Khôi phục mặc định</BaseButton>
          </div>
        </template>
      </BaseCard>

      <BaseCard class="ipm-block">
        <h3 class="ipm-card-title ipm-report-h">Tham số nhắc hạn, giải ngân</h3>
        <div class="field-group">
          <label for="ipm-gdays">Nhắc bảo lãnh trước (ngày, cách nhau dấu phẩy, tối đa 5 mốc)</label>
          <NInput v-model:value="opts.guarantee" :disabled="!data.can_edit" :input-props="{ id: 'ipm-gdays' }" />
          <div class="faint">{{ data.options_basis.guarantee_remind_days }}</div>
        </div>
        <div class="field-group">
          <label>Chỉ tiêu giải ngân lũy kế theo tháng (%)</label>
          <div class="ipm-target-grid">
            <NInputNumber v-for="(t, i) in opts.targets" :key="i" v-model:value="opts.targets[i]" :min="0" :max="100" :show-button="false" :disabled="!data.can_edit" :input-props="{ 'aria-label': `Tháng ${i + 1}` }">
              <template #prefix>T{{ i + 1 }}</template>
            </NInputNumber>
          </div>
          <div class="faint">{{ data.options_basis.disburse_targets }}</div>
        </div>
        <div class="ipm-target-grid">
          <div class="field-group">
            <label>Biên độ cảnh báo (điểm %)</label>
            <NInputNumber v-model:value="opts.tolerance" :min="0" :max="50" :show-button="false" :disabled="!data.can_edit" />
          </div>
          <div class="field-group">
            <label>Nhắc mốc tiến độ trước (ngày)</label>
            <NInputNumber v-model:value="opts.milestone" :min="0" :max="60" :precision="0" :show-button="false" :disabled="!data.can_edit" />
          </div>
        </div>
        <BaseButton v-if="data.can_edit" size="sm" :loading="busy === 'opts'" @click="saveOptions">Lưu tham số</BaseButton>
      </BaseCard>

      <BaseCard>
        <h3 class="ipm-card-title ipm-report-h">Cột báo cáo giám sát, đánh giá đầu tư</h3>
        <p class="faint">Cột được chọn xếp theo thứ tự đang hiển thị; để trống nhãn là dùng tên mặc định.</p>
        <div v-for="(c, i) in cols" :key="c.key" class="ipm-col-row">
          <NCheckbox v-model:checked="c.on" :disabled="!data.can_edit">{{ c.label }}</NCheckbox>
          <NInput v-model:value="c.custom" :disabled="!data.can_edit || !c.on" :maxlength="200" placeholder="Nhãn tùy chỉnh" size="small" />
          <span v-if="data.can_edit">
            <BaseButton variant="ghost" size="sm" :disabled="i === 0" @click="move(i, -1)">↑</BaseButton>
            <BaseButton variant="ghost" size="sm" :disabled="i === cols.length - 1" @click="move(i, 1)">↓</BaseButton>
          </span>
        </div>
        <BaseButton v-if="data.can_edit" size="sm" :loading="busy === 'cols'" @click="saveColumns">Lưu cột báo cáo</BaseButton>
      </BaseCard>
    </template>

    <ConfirmModal
      :open="askReset"
      title="Khôi phục danh mục mặc định"
      message="Các mục đã tùy chỉnh của danh mục này sẽ bị thay bằng danh mục mặc định."
      ok-text="Khôi phục"
      danger
      :loading="busy === 'reset'"
      @close="askReset = false"
      @confirm="resetCatalog"
    />
  </div>
</template>

<script setup>
import { computed, inject, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { useToastStore } from '@/stores/toast';
import { ipmApi } from '@/api/ipm';
import { enumOptions, errText } from './ipmUtil';

const ipm = inject('ipmCtx');
const toast = useToastStore();

const data = ref(null);
const loading = ref(true);
const error = ref('');
const busy = ref('');
const askReset = ref(false);
const catKey = ref('groups');
const items = ref([]);
const opts = reactive({ guarantee: '', targets: [], tolerance: null, milestone: null });
const cols = ref([]);

const phaseOptions = computed(() => enumOptions(ipm.meta.value, 'phases'));
const cat = computed(() => (data.value ? data.value.catalogs.find((c) => c.key === catKey.value) : null));
const catOptions = computed(() => ((data.value && data.value.catalogs) || []).map((c) => ({ label: c.label, value: c.key })));

// Người không được xem giá trị sẽ nhận 403: ẩn hẳn thẻ.
const rule = ref(null);
ipmApi.paymentApproval().then((r) => (rule.value = r)).catch(() => {});
async function saveRule(required) {
  busy.value = 'rule';
  try {
    await ipmApi.savePaymentApproval({ required });
    rule.value = { ...rule.value, required };
    toast.push('Đã lưu quy định giải ngân', 'ok');
  } catch (e) {
    toast.push(errText(e), 'danger', 4500);
  } finally {
    busy.value = '';
  }
}

function fillItems() {
  items.value = ((cat.value && cat.value.items) || []).map((x) => ({ ...x, note: x.note || '' }));
}

function fill(d) {
  data.value = d;
  const o = d.options || {};
  opts.guarantee = (o.guarantee_remind_days || []).join(', ');
  opts.targets = [...(o.disburse_targets || [])];
  opts.tolerance = o.disburse_tolerance ?? null;
  opts.milestone = o.milestone_remind_days ?? null;
  const { all, selected, labels } = d.monitor;
  const ordered = [...selected.map((k) => all.find((c) => c.key === k)).filter(Boolean), ...all.filter((c) => !selected.includes(c.key))];
  cols.value = ordered.map((c) => ({ key: c.key, label: c.label, on: selected.includes(c.key), custom: labels[c.key] || '' }));
  fillItems();
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    fill(await ipmApi.settings());
  } catch (e) {
    error.value = errText(e, 'Không tải được cấu hình');
  } finally {
    loading.value = false;
  }
}

async function save(key, run, okText) {
  busy.value = key;
  try {
    await run();
    toast.push(okText, 'ok');
    fill(await ipmApi.settings());
    // Danh mục nằm trong `meta` — tải lại để biểu mẫu, bộ lọc dùng ngay.
    await ipm.reload();
    askReset.value = false;
  } catch (e) {
    toast.push(errText(e, 'Không lưu được cấu hình'), 'danger', 5000);
  } finally {
    busy.value = '';
  }
}

const saveCatalog = () => save('cat', () => ipmApi.saveCatalog(catKey.value, items.value), 'Đã lưu danh mục');
const resetCatalog = () => save('reset', () => ipmApi.resetCatalog(catKey.value), 'Đã khôi phục danh mục mặc định');
const saveOptions = () => save('opts', () => ipmApi.saveOptions({
  guarantee_remind_days: opts.guarantee.split(/[,;\s]+/).filter(Boolean).map(Number),
  disburse_targets: opts.targets,
  disburse_tolerance: opts.tolerance,
  milestone_remind_days: opts.milestone
}), 'Đã lưu tham số');
const saveColumns = () => save('cols', () => ipmApi.saveMonitorColumns({
  keys: cols.value.filter((c) => c.on).map((c) => c.key),
  labels: Object.fromEntries(cols.value.filter((c) => c.on && c.custom.trim()).map((c) => [c.key, c.custom.trim()]))
}), 'Đã lưu cột báo cáo');

function move(i, step) {
  const list = cols.value;
  [list[i], list[i + step]] = [list[i + step], list[i]];
}

function moveItem(i, step) {
  const list = items.value;
  [list[i], list[i + step]] = [list[i + step], list[i]];
}

watch(catKey, fillItems);
onMounted(load);
</script>
