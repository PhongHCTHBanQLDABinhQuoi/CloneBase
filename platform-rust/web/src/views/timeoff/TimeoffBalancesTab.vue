<template>
  <div class="tb-stack">
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center">
      <NSelect v-model:value="year" :options="yearOpts" style="width: 110px" @update:value="load" />
      <BaseButton v-if="targetUserId" variant="ghost" size="sm" @click="targetUserId = null; load()">Về quỹ phép của tôi</BaseButton>
      <template v-if="isManage">
        <BaseButton variant="secondary" size="sm" style="margin-left: auto" @click="accrueModal = true">Cấp / cộng dồn</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="carryModal = true">Kết chuyển phép</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="importOpen = true">Nhập từ Excel</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="openSettings">Cấu hình</BaseButton>
      </template>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <section v-if="bal" class="tb-card">
        <h3>Quỹ phép năm {{ year }} — {{ bal.full_name || 'Của tôi' }}</h3>
        <div class="tb-tiles tabular">
          <StatTile label="Tổng được hưởng" :value="bal.total ?? 0" />
          <StatTile label="Đã nghỉ" :value="bal.used ?? 0" tone="info" />
          <StatTile label="Chờ duyệt" :value="bal.pending ?? 0" tone="review" />
          <StatTile label="Còn lại" :value="bal.remaining ?? 0" :tone="(bal.remaining ?? 0) < 0 ? 'danger' : 'done'" />
        </div>
        <dl class="tb-kv tabular">
          <dt>Ngày vào làm</dt><dd>{{ bal.joined_at ? fmtDate(bal.joined_at) : '—' }} ({{ bal.serviceYears ?? 0 }} năm thâm niên)</dd>
          <dt>Phép cơ bản</dt><dd>{{ bal.base ?? 0 }}</dd>
          <dt>Cộng thâm niên</dt><dd>{{ bal.seniority ?? 0 }}</dd>
          <dt>Số tháng tính tỷ lệ</dt><dd>{{ bal.months ?? '—' }}</dd>
          <dt>HCTH ấn định</dt><dd>{{ bal.base_override ?? 'không ấn định' }}</dd>
          <dt>Được hưởng</dt><dd>{{ bal.annual_full ?? bal.annual ?? 0 }}<span v-if="bal.accrual_mode === 'monthly'" class="faint"> (đã cộng dồn đến nay {{ bal.annual ?? 0 }})</span></dd>
          <dt>Năm trước chuyển sang</dt><dd>{{ bal.carried_over ?? 0 }} <span v-if="bal.carry_expiry" class="faint">(hạn {{ fmtDate(bal.carry_expiry) }}{{ bal.carry_expired ? ', đã hết hạn' : '' }})</span></dd>
          <dt>Phép tồn: dùng / còn / hết hạn</dt><dd>{{ bal.carried_used ?? 0 }} / {{ bal.carried_left ?? 0 }} / {{ bal.carried_expired ?? 0 }}</dd>
          <dt>Điều chỉnh</dt><dd>{{ bal.adjustment ?? 0 }} <span v-if="bal.note" class="faint">({{ bal.note }})</span></dd>
          <dt>Còn đăng ký được sau hạn phép tồn</dt><dd>{{ bal.available_after_expiry ?? '—' }}</dd>
        </dl>
      </section>

      <section v-if="bal" class="tb-card">
        <h3>Đơn trừ phép trong năm ({{ (bal.requests || []).length }})</h3>
        <div v-if="(bal.requests || []).length" class="tb-scroll">
          <table class="tb-tbl tabular">
            <thead><tr><th>Thời gian</th><th>Loại</th><th>Trừ quỹ</th><th>Số ngày</th><th>Trạng thái</th></tr></thead>
            <tbody>
              <tr v-for="r in bal.requests" :key="r.id">
                <td><RouterLink :to="`/timeoff?id=${r.id}`">{{ fmtDate(r.from_date) }}{{ r.unit === 'hour' ? ` ${r.from_time}–${r.to_time}` : r.to_date !== r.from_date ? ` → ${fmtDate(r.to_date)}` : '' }}</RouterLink></td>
                <td>{{ r.type_name }}</td><td>{{ r.allocation_text || '—' }}</td><td>{{ r.days_in_year }}</td>
                <td>{{ statusMeta(TIMEOFF_STATUS, r.status).label }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="faint">Không có đơn trừ phép.</p>
        <p v-if="(bal.by_type || []).length" class="faint">Đã duyệt theo loại: <span v-for="t in bal.by_type" :key="t.type_code" style="margin-right: 14px">{{ t.type_name }}: <b>{{ t.days }}</b> ngày</span></p>
      </section>

      <TimeoffCompCard v-if="bal" :comp="bal.comp" :user-id="targetUserId || Number(auth.user?.id)" :can-manage="isManage" @changed="load" />

      <section v-if="allRows.length || deptId" class="tb-card">
        <div class="tb-card-head">
          <h3>Bảng quỹ phép toàn cơ quan / phòng</h3>
          <div style="display: flex; gap: 8px; align-items: center">
            <DeptSelect v-model="deptId" placeholder="Tất cả phòng" style="width: 190px" @update:model-value="load" />
            <BaseButton variant="secondary" size="sm" @click="exportExcel">Xuất Excel</BaseButton>
          </div>
        </div>
        <DataTable :columns="allCols" :scroll-x="1300" :rows="allRows" @row-click="(r) => { targetUserId = r.user_id || r.id; load(); }">
          <template #cell-_actions="{ row }">
            <BaseButton v-if="canEditAll" variant="ghost" size="sm" @click.stop="openEditBal(row)">Điều chỉnh</BaseButton>
          </template>
        </DataTable>
      </section>
    </StateView>

    <BaseModal :open="!!editTarget" title="Điều chỉnh quỹ phép" width="440px" @close="editTarget = null">
      <div class="field-group"><label>Ấn định phép năm</label><NInputNumber v-model:value="editForm.base_override" clearable style="width: 100%" /></div>
      <div class="field-group"><label>Năm trước chuyển sang</label><NInputNumber v-model:value="editForm.carried_over" style="width: 100%" /></div>
      <div class="field-group"><label>Điều chỉnh ±</label><NInputNumber v-model:value="editForm.adjustment" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú căn cứ</label><NInput v-model:value="editForm.note" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="editTarget = null">Hủy</BaseButton><BaseButton variant="primary" @click="saveBal">Lưu</BaseButton></template>
    </BaseModal>

    <TimeoffImportModal :open="importOpen" :year="year" @close="importOpen = false" @applied="importOpen = false; load()" />
    <ConfirmModal :open="accrueModal" title="Chạy cấp phép / cộng dồn" message="Thực hiện cấp phép đầu năm hoặc cộng dồn tháng hiện tại?" ok-text="Chạy ngay" @close="accrueModal = false" @confirm="doAccrue" />

    <BaseModal :open="carryModal" title="Kết chuyển phép tồn sang năm sau" width="420px" @close="carryModal = false">
      <div class="field-group"><label>Từ năm</label><NInputNumber v-model:value="carryForm.from_year" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Trần tối đa mỗi người (ngày)</label><NInputNumber v-model:value="carryForm.max_days" :min="0" style="width: 100%" /></div>
      <template #footer><BaseButton variant="ghost" @click="carryModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="doCarry">Kết chuyển</BaseButton></template>
    </BaseModal>

    <BaseModal :open="settingsOpen" title="Cấu hình nghỉ phép" width="620px" @close="settingsOpen = false">
      <div class="tb-form">
        <div v-for="f in SETTING_FIELDS" :key="f[0]" class="field-group">
          <label>{{ f[1] }}</label>
          <NInputNumber v-if="f[2] === 'n'" v-model:value="settingsForm[f[0]]" :clearable="f[0] === 'carry_max'" style="width: 100%" />
          <NSelect v-else-if="f[2] === 'accrual'" v-model:value="settingsForm[f[0]]" :options="[{ value: 'annual', label: 'Cấp đủ đầu năm' }, { value: 'monthly', label: 'Cộng dồn hằng tháng' }]" />
          <NInput v-else v-model:value="settingsForm[f[0]]" :placeholder="f[3]" />
        </div>
        <div class="field-group tb-wide">
          <label>Thứ tự trừ 3 quỹ</label>
          <div v-for="(k, i) in settingsForm.deduct_order" :key="k" class="tb-order">
            <span>{{ i + 1 }}. {{ settingsForm.funds?.[k] || k }}</span>
            <BaseButton size="sm" variant="ghost" :disabled="!i" :aria-label="`Đưa ${settingsForm.funds?.[k] || k} lên trước`" @click="moveUp(i)">↑ Lên</BaseButton>
          </div>
        </div>
      </div>
      <template #footer><BaseButton variant="ghost" @click="settingsOpen = false">Hủy</BaseButton><BaseButton variant="primary" @click="saveSettings">Lưu cấu hình</BaseButton></template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatTile from '@/components/ui/StatTile.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import TimeoffCompCard from './TimeoffCompCard.vue';
import TimeoffImportModal from './TimeoffImportModal.vue';
import { statusMeta, TIMEOFF_STATUS } from '@/utils/status';

const auth = useAuthStore();
const toast = useToastStore();
const isManage = computed(() => auth.hasPerm('timeoff.manage') || auth.user?.is_admin);

const curYear = new Date().getFullYear();
const year = ref(curYear);
const yearOpts = [curYear - 1, curYear, curYear + 1].map((y) => ({ value: y, label: `Năm ${y}` }));
const targetUserId = ref(Number(new URLSearchParams(window.location.search).get('user_id')) || null);
const deptId = ref(null);
const bal = ref(null);
const allRows = ref([]);
const canEditAll = ref(false);
const loading = ref(true);
const errorMsg = ref('');

const editTarget = ref(null);
const editForm = reactive({ base_override: null, carried_over: 0, adjustment: 0, note: '' });
const accrueModal = ref(false);
const carryModal = ref(false);
const carryForm = reactive({ from_year: curYear - 1, max_days: 5 });
const settingsOpen = ref(false);
const settingsForm = reactive({ deduct_order: [], funds: {} });
const importOpen = ref(false);
const SETTING_FIELDS = [
  ['annual_base', 'Phép cơ bản / năm', 'n'], ['seniority_step_years', 'Bước thâm niên (năm)', 'n'],
  ['urgent_late_days', 'Hạn nộp bổ sung đơn đột xuất (ngày)', 'n'], ['carry_expiry', 'Hạn dùng phép tồn (ngày/tháng, trống = không hạn)', 't', '31/03'],
  ['accrual_mode', 'Chính sách cấp phép', 'accrual'], ['carry_max', 'Trần phép tồn (trống = không trần)', 'n'],
  ['comp_expiry_months', 'Hạn dùng nghỉ bù (tháng, 0 = không hạn)', 'n'], ['hours_per_day', 'Giờ chuẩn / ngày', 'n'],
  ['hour_rounding', 'Bước làm tròn nghỉ giờ (phút)', 'n'], ['work_start', 'Giờ vào làm', 't', '08:00'],
  ['work_end', 'Giờ tan làm', 't', '17:00'], ['break_start', 'Nghỉ trưa từ', 't', '12:00'], ['break_end', 'Nghỉ trưa đến', 't', '13:00']
];
function moveUp(i) {
  const a = [...settingsForm.deduct_order];
  [a[i - 1], a[i]] = [a[i], a[i - 1]];
  settingsForm.deduct_order = a;
}

const allCols = [
  { key: 'full_name', label: 'Họ tên', minWidth: 170 },
  { key: 'department_name', label: 'Phòng', width: 140 },
  { key: 'joined_at', label: 'Vào làm', width: 100 },
  { key: 'base', label: 'Cơ bản', align: 'right', width: 70 },
  { key: 'seniority', label: 'Thâm niên', align: 'right', width: 85 },
  { key: 'annual', label: 'Được hưởng', align: 'right', width: 90 },
  { key: 'carried_over', label: 'Năm trước', align: 'right', width: 85 },
  { key: 'adjustment', label: 'Điều chỉnh', align: 'right', width: 85 },
  { key: 'total', label: 'Tổng', align: 'right', width: 70 },
  { key: 'used', label: 'Đã nghỉ', align: 'right', width: 80 },
  { key: 'pending', label: 'Chờ', align: 'right', width: 65 },
  { key: 'remaining', label: 'Còn lại', align: 'right', width: 80 },
  { key: 'comp_available', label: 'Nghỉ bù', align: 'right', width: 80 },
  { key: '_actions', label: '', width: 100, sortable: false }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [b, a] = await Promise.allSettled([
      timeoffApi.balance({ year: year.value, user_id: targetUserId.value || undefined }),
      timeoffApi.balanceAll({ year: year.value, department_id: deptId.value || undefined })
    ]);
    if (b.status === 'fulfilled') bal.value = b.value;
    else { bal.value = null; errorMsg.value = b.reason?.message || 'Không tải được quỹ phép.'; }
    if (a.status === 'fulfilled') {
      allRows.value = (a.value?.rows || []).map((x) => ({ ...x, joined_at: x.joined_at ? fmtDate(x.joined_at) : '—' }));
      canEditAll.value = Boolean(a.value?.can_edit);
    } else allRows.value = [];
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
function openEditBal(r) {
  editTarget.value = r;
  Object.assign(editForm, { base_override: r.base_override ?? null, carried_over: r.carried_over ?? 0, adjustment: r.adjustment ?? 0, note: r.note || '' });
}
async function saveBal() {
  try { await timeoffApi.updateBalance(editTarget.value.user_id || editTarget.value.id, { year: year.value, ...editForm }); editTarget.value = null; toast.push('Đã điều chỉnh quỹ phép.', 'success'); load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function doAccrue() { try { const r = await timeoffApi.accrue(); accrueModal.value = false; toast.push(`${r?.mode === 'monthly' ? 'Cộng dồn' : 'Cấp phép'}: cập nhật ${r?.changed || 0} nhân sự, ${r?.expired || 0} khoản hết hạn.`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doCarry() { try { const r = await timeoffApi.carryOver({ ...carryForm }); carryModal.value = false; toast.push(`Đã kết chuyển ${r?.count || 0} nhân sự.`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function openSettings() {
  try {
    Object.assign(settingsForm, await timeoffApi.settings());
    settingsOpen.value = true;
  } catch (e) { toast.push(e.message, 'error'); }
}
async function saveSettings() { try { const { funds, ...body } = settingsForm; await timeoffApi.saveSettings(body); settingsOpen.value = false; toast.push('Đã lưu cấu hình.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function exportExcel() { try { await timeoffApi.exportBalances({ year: year.value, department_id: deptId.value || undefined }); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>

<style scoped>
.tb-stack { display: flex; flex-direction: column; gap: 14px; }
.tb-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px 18px; }
.tb-card h3 { margin: 0 0 12px; font-size: 15px; }
.tb-card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.tb-card-head h3 { margin: 0; }
.tb-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.tb-kv { display: grid; grid-template-columns: 160px 1fr; gap: 6px 12px; font-size: 13px; margin: 0; }
.tb-kv dt { color: var(--ink-faint); }
.tb-kv dd { margin: 0; }
.tb-scroll { overflow-x: auto; }
.tb-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.tb-tbl th, .tb-tbl td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: left; }
.tb-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
.tb-wide { grid-column: 1 / -1; }
.tb-order { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
@media (max-width: 560px) { .tb-form, .tb-kv { grid-template-columns: 1fr; } }
@media (max-width: 820px) { .tb-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
