<template>
  <StateView :state="state" :message="error" @retry="load">
    <div class="ps-filter">
      <NInput v-model:value="q" clearable placeholder="Tìm mã, tên vị trí..." style="width: 240px" />
      <NSelect v-model:value="groupKind" :options="toOptions(data?.groups)" clearable placeholder="Nhóm vị trí" style="width: 230px" />
    </div>
    <HrmCrud
      title="Vị trí việc làm"
      item-label="vị trí việc làm"
      :rows="rows"
      :cols="cols"
      :fields="fields"
      :can-add="canManage"
      :can-edit="canManage"
      :can-delete="canManage"
      has-row-actions
      :scroll-x="1200"
      :create="hrmApi.createPosition"
      :update="(row, b) => hrmApi.updatePosition(row.id, b)"
      :destroy="(row) => hrmApi.deletePosition(row.id)"
      @changed="load"
    >
      <template #tools>
        <BaseButton size="sm" variant="ghost" @click="showReport">Báo cáo định biên</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="download(hrmApi.exportPositions)"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
        <BaseButton size="sm" variant="ghost" title="Excel cần máy chủ Node đang chạy" @click="download(hrmApi.exportPositionReport)"><AppIcon name="download" :size="14" /><span>Định biên (Excel)</span></BaseButton>
      </template>
      <template #row-actions="{ row }">
        <BaseButton size="sm" variant="ghost" @click="open(row.id)">Chi tiết</BaseButton>
        <BaseButton v-if="canManage" size="sm" variant="ghost" @click="toggling = row">{{ Number(row.active) ? 'Vô hiệu' : 'Dùng lại' }}</BaseButton>
      </template>
    </HrmCrud>

    <BaseModal :open="!!detail" :title="detail ? `${detail.code} – ${detail.name}` : ''" width="760px" @close="detail = null">
      <template v-if="detail">
        <p class="faint">{{ detail.group_name }}<span v-if="detail.rank_title"> · {{ detail.rank_title }} {{ detail.rank_grade || '' }} {{ detail.rank_code || '' }}</span></p>
        <template v-if="detail.description"><h4>Mô tả công việc</h4><p class="ps-pre">{{ detail.description }}</p></template>
        <template v-if="detail.competency"><h4>Khung năng lực</h4><p class="ps-pre">{{ detail.competency }}</p></template>

        <h4>Định biên theo phòng</h4>
        <p class="faint">Định biên đặt theo phòng cấp cao nhất; nhân sự ở tổ thuộc phòng được cộng về phòng. Để trống = không đặt định biên.</p>
        <table class="ps-table">
          <thead><tr><th>Phòng</th><th>Định biên</th><th>Hiện có</th></tr></thead>
          <tbody>
            <tr v-for="d in quotaRows" :key="d.department_id">
              <td>{{ d.name }}</td>
              <td>
                <NInputNumber v-if="canManage && d.department_id" v-model:value="d.quota" :min="0" :max="500" :precision="0" size="small" style="width: 110px" />
                <span v-else>{{ d.quota ?? '—' }}</span>
              </td>
              <td>{{ d.current }}</td>
            </tr>
          </tbody>
        </table>
        <BaseButton v-if="canManage" size="sm" variant="secondary" :loading="busy" @click="saveQuotas">Lưu định biên</BaseButton>

        <h4>Người đang giữ vị trí ({{ detail.people?.length || 0 }})</h4>
        <p v-if="!detail.people?.length" class="faint">Không có người trong phạm vi bạn được xem.</p>
        <ul v-else><li v-for="p in detail.people" :key="p.id"><a href="#" @click.prevent="emit('open', p.id); detail = null">{{ p.full_name }}</a> <span class="faint">· {{ p.department_name }}</span></li></ul>

        <p v-if="canManage && detail.active" class="faint">Vị trí việc làm trong hồ sơ của người được chọn sẽ bị thay bằng vị trí này.</p>
        <div v-if="canManage && detail.active" class="ps-assign">
          <UserSelect v-model="assignIds" multiple placeholder="Gán thêm nhân sự..." style="flex: 1; min-width: 220px" />
          <BaseButton size="sm" :disabled="!assignIds.length" :loading="busy" @click="assign">Gán vị trí</BaseButton>
        </div>
      </template>
    </BaseModal>

    <BaseModal :open="!!report" title="Báo cáo định biên" width="820px" @close="report = null">
      <template v-if="report">
        <div class="ps-cards">
          <div v-for="d in report.departments" :key="d.department_id ?? 0" class="ps-card">
            <div class="faint">{{ d.department_name }}</div>
            <b :class="{ 'hrm-danger': d.lack > 0 }">{{ d.current }}/{{ d.quota }}</b>
          </div>
          <div class="ps-card"><div class="faint">Nhân sự chưa gán vị trí</div><b>{{ report.unassigned }}</b></div>
        </div>
        <table class="ps-table">
          <thead><tr><th>Phòng</th><th>Định biên</th><th>Hiện có</th><th>Thiếu</th><th>Thừa</th></tr></thead>
          <tbody><tr v-for="d in report.departments" :key="d.department_id ?? 0"><td>{{ d.department_name }}</td><td>{{ d.quota }}</td><td>{{ d.current }}</td><td>{{ d.lack }}</td><td>{{ d.excess }}</td></tr></tbody>
        </table>
        <h4>Chi tiết theo vị trí</h4>
        <table class="ps-table">
          <thead><tr><th>Phòng</th><th>Vị trí</th><th>Định biên</th><th>Hiện có</th><th>Chênh lệch</th></tr></thead>
          <tbody><tr v-for="(r, i) in report.rows" :key="i"><td>{{ r.department_name }}</td><td>{{ r.code }} – {{ r.name }}</td><td>{{ r.quota ?? '—' }}</td><td>{{ r.current }}</td><td>{{ r.diff ?? '—' }}</td></tr></tbody>
        </table>
      </template>
    </BaseModal>
    <ConfirmModal
      :open="!!toggling"
      :title="Number(toggling?.active) ? 'Vô hiệu hóa vị trí' : 'Dùng lại vị trí'"
      :message="Number(toggling?.active) ? 'Vị trí không còn chọn được khi gán, tuyển dụng; dữ liệu cũ giữ nguyên.' : 'Cho phép chọn lại vị trí này khi gán, tuyển dụng.'"
      :loading="busy"
      @close="toggling = null"
      @confirm="toggle"
    />
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import { toOptions, useAction, useLoader } from './hrmShared';

const props = defineProps({ canManage: { type: Boolean, default: false }, initialId: { type: Number, default: null } });
const emit = defineEmits(['open']);
const { busy, run, toast } = useAction();

const detail = ref(null);
const report = ref(null);
const quotaRows = ref([]);
const assignIds = ref([]);
const { data, state, error, load } = useLoader(() => hrmApi.positions(1));
const q = ref('');
const groupKind = ref(null);
const toggling = ref(null);
const rows = computed(() => {
  const key = (q.value || '').trim().toLowerCase();
  return (data.value?.rows || []).filter((r) => (!groupKind.value || r.group_kind === groupKind.value) && (!key || `${r.code} ${r.name}`.toLowerCase().includes(key)));
});
/** Chênh lệch định biên chỉ có nghĩa khi vị trí đã đặt định biên. */
function quotaChip(r) {
  if (!r.quotas?.some((x) => x.quota !== null && x.quota !== undefined)) return { label: 'Chưa có định biên', tone: 'todo' };
  if (r.diff < 0) return { label: `Thiếu ${-r.diff}`, tone: 'danger' };
  if (r.diff > 0) return { label: `Thừa ${r.diff}`, tone: 'review' };
  return { label: 'Đủ', tone: 'done' };
}
async function toggle() {
  const row = toggling.value;
  const ok = await run(() => hrmApi.updatePosition(row.id, { active: Number(row.active) ? 0 : 1 }), 'Đã lưu.');
  if (ok) { toggling.value = null; load(); }
}

const cols = [
  { key: 'code', label: 'Mã', width: 90 },
  { key: 'name', label: 'Tên vị trí', sub: (r) => (Number(r.active) ? '' : 'Đã vô hiệu hóa') },
  { key: 'rank_title', label: 'Chức danh nghề nghiệp', format: (r) => r.rank_title || '—', sub: (r) => [r.rank_grade && `Hạng ${r.rank_grade}`, r.rank_code].filter(Boolean).join(' · ') },
  { key: 'group_name', label: 'Nhóm' },
  { key: 'quota_total', label: 'Định biên', width: 100 },
  { key: 'current_total', label: 'Hiện có', width: 90 },
  { key: 'diff', label: 'Thiếu / thừa', width: 140, chip: quotaChip }
];
const fields = computed(() => [
  { key: 'code', label: 'Mã vị trí', type: 'text', required: true, hint: 'chữ không dấu, số, . - _' },
  { key: 'name', label: 'Tên vị trí việc làm', type: 'text', required: true },
  { key: 'group_kind', label: 'Nhóm vị trí', type: 'select', required: true, options: toOptions(data.value?.groups) },
  { key: 'rank_title', label: 'Chức danh nghề nghiệp', type: 'text' },
  { key: 'rank_grade', label: 'Hạng', type: 'text' },
  { key: 'rank_code', label: 'Mã số CDNN', type: 'text' },
  { key: 'sort_order', label: 'Thứ tự', type: 'number' },
  { key: 'active', label: 'Đang sử dụng', type: 'bool', default: 1 },
  { key: 'description', label: 'Bản mô tả công việc', type: 'textarea' },
  { key: 'competency', label: 'Khung năng lực', type: 'textarea' },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
]);

async function open(id) {
  try {
    const d = await hrmApi.position(id);
    detail.value = d;
    assignIds.value = [];
    const known = d.quotas || [];
    quotaRows.value = [
      ...(data.value?.departments || []).map((dep) => {
        const q = known.find((x) => x.department_id === dep.id);
        return { department_id: dep.id, name: dep.name, quota: q?.quota ?? null, current: q?.current ?? 0, note: q?.note ?? null };
      }),
      ...known.filter((x) => !x.department_id).map((x) => ({ department_id: null, name: x.department_name, quota: null, current: x.current }))
    ];
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
async function saveQuotas() {
  // Máy chủ thay toàn bộ định biên của vị trí; gửi đủ mọi phòng, `null` = bỏ định biên.
  const quotas = quotaRows.value.filter((d) => d.department_id).map(({ department_id, quota, note }) => ({ department_id, quota, note }));
  const ok = await run(() => hrmApi.saveQuotas(detail.value.id, quotas), 'Đã lưu định biên.');
  if (ok) { await load(); open(detail.value.id); }
}
async function assign() {
  const ok = await run(() => hrmApi.assignPosition(detail.value.id, assignIds.value), (r) => `Đã gán ${r.assigned} nhân sự.`);
  if (ok) { await load(); open(detail.value.id); }
}
async function showReport() {
  try { report.value = await hrmApi.positionReport(); } catch (e) { toast.push(e.message, 'danger'); }
}
async function download(fn) {
  try { await fn(); } catch (e) { toast.push(e.message, 'danger'); }
}
watch(() => props.initialId, (v) => { if (v && data.value) open(v); });
onMounted(async () => {
  await load();
  if (props.initialId) open(props.initialId);
});
</script>

<style scoped>
h4 { font-size: 13.5px; margin: 14px 0 6px; }
.ps-filter { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.ps-cards { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.ps-card { border: 1px solid var(--border); border-radius: var(--r); padding: 8px 12px; font-size: 13px; }
.ps-pre { white-space: pre-wrap; }
.ps-table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 8px; }
.ps-table th, .ps-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
.ps-assign { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
</style>
