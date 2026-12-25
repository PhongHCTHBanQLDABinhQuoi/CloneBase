<template>
  <div>
    <StateView :state="state" :message="errorMsg" @retry="load">
      <section v-for="k in kinds" :key="k.value" class="rs-sec">
        <div class="rs-head">
          <h3>{{ k.label }} ({{ group(k.value).length }})</h3>
          <BaseButton v-if="meta.perms.manage && k.value !== 'room'" variant="secondary" size="sm" @click="openForm(k.value, null)">
            <AppIcon name="plus" :size="14" /><span>Thêm</span>
          </BaseButton>
          <RouterLink v-if="k.value === 'room'" to="/meetings" class="rs-link">Quản lý phòng họp tại mục Cuộc họp</RouterLink>
        </div>
        <div v-if="!group(k.value).length" class="faint rs-none">{{ k.value === 'room' ? 'Chưa có phòng họp' : 'Chưa có tài nguyên' }}</div>
        <DataTable v-else :columns="columns(k.value)" :rows="group(k.value)" :clickable="false" :scroll-x="980">
          <template #cell-name="{ row }">
            <b>{{ row.name }}</b>
            <div v-if="row.code || row.asset_code" class="faint">{{ [row.code, row.asset_code ? `tài sản ${row.asset_code}` : ''].filter(Boolean).join(', ') }}</div>
            <StatusChip v-if="!row.active" tone="cancelled">Tạm ngừng</StatusChip>
          </template>
          <template #cell-info="{ row }">
            <template v-if="row.kind === 'vehicle'">{{ [row.plate_no || 'Chưa có biển số', row.seats ? `${row.seats} chỗ` : ''].filter(Boolean).join(', ') }}</template>
            <template v-else-if="row.kind === 'room'">{{ row.seats ? `${row.seats} người` : '—' }}</template>
            <template v-else>{{ row.category || '—' }}</template>
          </template>
          <template #cell-driver="{ row }">
            <div>{{ row.driver_user_name || row.driver_name || 'Chưa phân công' }}</div>
            <div class="faint">{{ row.odometer !== null && row.odometer !== undefined ? `${fmtNumber(row.odometer)} km` : '' }}</div>
          </template>
          <template #cell-location="{ row }">
            <div>{{ row.location || '—' }}</div><div class="faint">{{ row.description }}</div>
          </template>
          <template #cell-approval="{ row }">
            {{ row.require_approval ? (row.manager_name ? `Cần duyệt: ${row.manager_name}` : 'Cần duyệt') : 'Tự xác nhận' }}
          </template>
          <template #cell-rules="{ row }">{{ rulesText(row.rules) || 'Không giới hạn' }}</template>
          <template #cell-_actions="{ row }">
            <div class="rs-acts">
              <BaseButton variant="ghost" size="sm" @click="emit('open-week', row.kind)">Lịch</BaseButton>
              <BaseButton v-if="row.kind !== 'room'" variant="ghost" size="sm" @click="openLog(row)">Nhật ký</BaseButton>
              <BaseButton v-if="row.can_approve" variant="ghost" size="sm" @click="openRules(row)">Quy định</BaseButton>
              <template v-if="meta.perms.manage && row.kind !== 'room'">
                <BaseButton variant="ghost" size="sm" @click="openForm(row.kind, row)"><AppIcon name="edit" :size="14" /><span>Sửa</span></BaseButton>
                <BaseButton variant="ghost" size="sm" @click="deleting = row"><AppIcon name="trash" :size="14" /><span>Xóa</span></BaseButton>
              </template>
            </div>
          </template>
        </DataTable>
      </section>

      <div v-if="meta.perms.manage && kinds.some((k) => k.value === 'room')" class="rs-setting">
        <NCheckbox :checked="meta.rooms_require_approval" :disabled="savingSetting" @update:checked="saveSetting">
          Lượt đặt phòng họp tại mục này cần người quản lý tài nguyên duyệt
        </NCheckbox>
        <div class="faint">Cuộc họp đặt phòng ở mục Cuộc họp không qua bước duyệt này; hệ thống vẫn chặn trùng giữa lượt đặt và cuộc họp.</div>
      </div>
    </StateView>

    <BookingResourceFormModal
      :open="formOpen"
      :kind="formKind"
      :resource="formItem"
      :categories="meta.categories || []"
      @close="formOpen = false"
      @saved="onSaved"
    />

    <ConfirmModal
      :open="!!deleting"
      title="Xóa tài nguyên"
      :message="deleting ? `Xóa tài nguyên “${deleting.name}”? Lịch sử lượt đặt vẫn được giữ.` : ''"
      ok-text="Xóa"
      danger
      :loading="busy"
      @close="deleting = null"
      @confirm="doDelete"
    />

    <BaseModal :open="!!ruleItem" :title="ruleItem ? `Quy định đặt: ${ruleItem.label || ruleItem.name}` : 'Quy định đặt'" width="460px" @close="ruleItem = null">
      <form id="bk-rule-form" @submit.prevent="saveRules">
        <p class="faint">Để trống là không giới hạn. Người quản lý tài nguyên không bị giới hạn số lượt, số giờ. Khoảng đệm áp dụng cả với cuộc họp đặt phòng.</p>
        <div class="field-group"><label>Số lượt tối đa mỗi tháng của mỗi người</label><NInputNumber v-model:value="rules.max_per_month" :min="1" :max="1000" :precision="0" style="width: 100%" /></div>
        <div class="field-group"><label>Số giờ tối đa mỗi lượt</label><NInputNumber v-model:value="rules.max_hours" :min="0.25" :max="744" style="width: 100%" /></div>
        <div class="field-group"><label>Khoảng đệm giữa các lượt (phút)</label><NInputNumber v-model:value="rules.buffer_min" :min="0" :max="1440" :precision="0" style="width: 100%" /></div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="ruleItem = null">Đóng</BaseButton>
        <BaseButton type="submit" form="bk-rule-form" :loading="busy">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="!!logItem" :title="logItem ? `Nhật ký sử dụng ${logItem.label || logItem.name}` : 'Nhật ký'" width="960px" @close="logItem = null">
      <StateView
        :state="logState"
        :message="logError"
        :title="logState === 'empty' ? 'Chưa có lượt nào được ghi nhật ký' : ''"
        @retry="openLog(logItem)"
      >
        <div v-if="logData" class="faint rs-none">
          {{ logData.rows.length }} lượt gần nhất<template v-if="logData.resource.kind === 'vehicle'">, tổng {{ fmtNumber(totalKm) }} km. Số km hiện tại: {{ fmtNumber(logData.resource.odometer) }}</template>.
        </div>
        <DataTable v-if="logData" :columns="logColumns" :rows="logData.rows" :scroll-x="860" @row-click="openFromLog">
          <template #cell-start_at="{ row }">{{ fmtRange(row.start_at, row.end_at) }}</template>
          <template #cell-title="{ row }"><div>{{ row.title }}</div><div class="faint">{{ row.destination }}</div></template>
          <template #cell-km="{ row }">{{ row.km_start !== null && row.km_end !== null ? fmtNumber(row.km_end - row.km_start) : '—' }}</template>
        </DataTable>
      </StateView>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NCheckbox, NInputNumber } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import { fmtNumber } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import BookingResourceFormModal from './BookingResourceFormModal.vue';
import { fmtRange, rulesText } from './bookingShared';

const props = defineProps({
  meta: { type: Object, required: true },
  kinds: { type: Array, required: true },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['open', 'open-week', 'changed', 'meta-changed']);
const toast = useToastStore();

const list = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const busy = ref(false);
const savingSetting = ref(false);
const formOpen = ref(false);
const formKind = ref('vehicle');
const formItem = ref(null);
const deleting = ref(null);
const ruleItem = ref(null);
const rules = reactive({ max_per_month: null, max_hours: null, buffer_min: null });
const logItem = ref(null);
const logData = ref(null);
const logLoading = ref(false);
const logError = ref('');

const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));
const logState = computed(() => (logLoading.value ? 'loading' : logError.value ? 'error' : logData.value && !logData.value.rows.length ? 'empty' : 'ready'));
const totalKm = computed(() => (logData.value?.rows || []).reduce((s, x) => s + (x.km_start !== null && x.km_end !== null ? x.km_end - x.km_start : 0), 0));
const logColumns = [
  { key: 'start_at', label: 'Thời gian', width: 200 },
  { key: 'title', label: 'Mục đích, điểm đến', minWidth: 200 },
  { key: 'requester_name', label: 'Người sử dụng', width: 150 },
  { key: 'km_start', label: 'Km đầu', width: 90, align: 'right' },
  { key: 'km_end', label: 'Km cuối', width: 90, align: 'right' },
  { key: 'km', label: 'Số km', width: 80, align: 'right', sortable: false },
  { key: 'return_note', label: 'Ghi chú', width: 160 }
];

const group = (k) => list.value.filter((r) => r.kind === k);

function columns(kind) {
  return [
    { key: 'name', label: 'Tên', minWidth: 180 },
    { key: 'info', label: kind === 'vehicle' ? 'Biển số, số chỗ' : kind === 'room' ? 'Sức chứa' : 'Loại', width: 150, sortable: false },
    ...(kind === 'vehicle' ? [{ key: 'driver', label: 'Lái xe, số km', width: 150, sortable: false }] : []),
    { key: 'location', label: 'Nơi để, vị trí', width: 160 },
    { key: 'approval', label: 'Duyệt', width: 130, sortable: false },
    { key: 'rules', label: 'Quy định đặt', width: 170, sortable: false },
    { key: '_actions', label: '', width: 200 }
  ];
}

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    // all=1: kèm tài nguyên đang tạm ngừng (máy chủ chỉ áp dụng cho người quản lý).
    const r = await bookingApi.resources({ all: props.meta.perms.manage ? 1 : '' });
    list.value = Array.isArray(r) ? r : [];
  } catch (e) {
    errorMsg.value = e.message;
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch(() => props.version, load);

function openForm(kind, item) {
  formKind.value = kind;
  formItem.value = item;
  formOpen.value = true;
}
function onSaved() {
  formOpen.value = false;
  emit('changed');
}

async function doDelete() {
  busy.value = true;
  try {
    await bookingApi.deleteResource(deleting.value.id);
    toast.push('Đã xóa tài nguyên', 'ok');
    deleting.value = null;
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    busy.value = false;
  }
}

function openRules(row) {
  Object.assign(rules, {
    max_per_month: row.rules?.max_per_month ?? null,
    max_hours: row.rules?.max_hours ?? null,
    buffer_min: row.rules?.buffer_min || null
  });
  ruleItem.value = row;
}
async function saveRules() {
  busy.value = true;
  try {
    await bookingApi.saveRules(ruleItem.value.kind, ruleItem.value.id, { ...rules });
    toast.push('Đã lưu quy định', 'ok');
    ruleItem.value = null;
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    busy.value = false;
  }
}

async function openLog(row) {
  logItem.value = row;
  logData.value = null;
  logError.value = '';
  logLoading.value = true;
  try {
    const r = await bookingApi.resourceLog(row.id);
    if (logItem.value === row) logData.value = r;
  } catch (e) {
    logError.value = e.message;
  } finally {
    logLoading.value = false;
  }
}
function openFromLog(row) {
  logItem.value = null;
  emit('open', row.id);
}

async function saveSetting(v) {
  savingSetting.value = true;
  try {
    await bookingApi.saveSettings({ rooms_require_approval: v });
    toast.push('Đã lưu cấu hình', 'ok');
    emit('meta-changed');
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    savingSetting.value = false;
  }
}
</script>

<style scoped>
.rs-sec { margin-bottom: 20px; }
.rs-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.rs-head h3 { margin: 0; font-size: 15px; }
.rs-link { font-size: 13px; }
.rs-none { padding: 6px 0; font-size: 13px; }
.rs-acts { display: flex; flex-wrap: wrap; gap: 2px; }
.rs-setting { padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); font-size: 13px; display: flex; flex-direction: column; gap: 6px; }
</style>
