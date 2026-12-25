<template>
  <div class="tb-stack">
    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center">
      <NSelect v-model:value="year" :options="yearOpts" style="width: 110px" @update:value="load" />
      <BaseButton v-if="targetUserId" variant="ghost" size="sm" @click="targetUserId = null; load()">Về quỹ phép của tôi</BaseButton>
      <template v-if="isManage">
        <BaseButton variant="secondary" size="sm" style="margin-left: auto" @click="accrueModal = true">Cấp / cộng dồn</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="carryModal = true">Kết chuyển phép</BaseButton>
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
          <dt>Phép cơ bản</dt><dd>{{ bal.base ?? 0 }}</dd>
          <dt>Cộng thâm niên</dt><dd>{{ bal.seniority ?? 0 }} ({{ bal.serviceYears ?? 0 }} năm)</dd>
          <dt>Năm trước chuyển sang</dt><dd>{{ bal.carried_over ?? 0 }} <span v-if="bal.carry_expiry" class="faint">(hạn {{ fmtDate(bal.carry_expiry) }})</span></dd>
          <dt>Điều chỉnh</dt><dd>{{ bal.adjustment ?? 0 }} <span v-if="bal.note" class="faint">({{ bal.note }})</span></dd>
          <dt>Nghỉ bù còn</dt><dd>{{ bal.comp?.available ?? 0 }} ngày ({{ bal.comp?.available_hours ?? 0 }} giờ)</dd>
        </dl>
      </section>

      <section v-if="allRows.length" class="tb-card">
        <div class="tb-card-head">
          <h3>Bảng quỹ phép toàn cơ quan / phòng</h3>
          <div style="display: flex; gap: 8px; align-items: center">
            <DeptSelect v-model="deptId" placeholder="Tất cả phòng" style="width: 190px" @update:model-value="load" />
            <BaseButton variant="secondary" size="sm" @click="exportExcel">Xuất Excel</BaseButton>
          </div>
        </div>
        <DataTable :columns="allCols" :rows="allRows" @row-click="(r) => { targetUserId = r.user_id || r.id; load(); }">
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

    <ConfirmModal :open="accrueModal" title="Chạy cấp phép / cộng dồn" message="Thực hiện cấp phép đầu năm hoặc cộng dồn tháng hiện tại?" ok-text="Chạy ngay" @close="accrueModal = false" @confirm="doAccrue" />

    <BaseModal :open="carryModal" title="Kết chuyển phép tồn sang năm sau" width="420px" @close="carryModal = false">
      <div class="field-group"><label>Từ năm</label><NInputNumber v-model:value="carryForm.from_year" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Trần tối đa mỗi người (ngày)</label><NInputNumber v-model:value="carryForm.max_days" :min="0" style="width: 100%" /></div>
      <template #footer><BaseButton variant="ghost" @click="carryModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="doCarry">Kết chuyển</BaseButton></template>
    </BaseModal>

    <BaseModal :open="settingsOpen" title="Cấu hình nghỉ phép" width="520px" @close="settingsOpen = false">
      <div class="field-row">
        <div class="field-group"><label>Phép cơ bản/năm</label><NInputNumber v-model:value="settingsForm.annual_base" style="width: 100%" /></div>
        <div class="field-group"><label>Bước thâm niên (năm)</label><NInputNumber v-model:value="settingsForm.seniority_step_years" style="width: 100%" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Trần phép tồn</label><NInputNumber v-model:value="settingsForm.carry_max" style="width: 100%" /></div>
        <div class="field-group"><label>Giờ chuẩn/ngày</label><NInputNumber v-model:value="settingsForm.hours_per_day" style="width: 100%" /></div>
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

const auth = useAuthStore();
const toast = useToastStore();
const isManage = computed(() => auth.hasPerm('timeoff.manage') || auth.user?.is_admin);

const curYear = new Date().getFullYear();
const year = ref(curYear);
const yearOpts = [curYear - 1, curYear, curYear + 1].map((y) => ({ value: y, label: `Năm ${y}` }));
const targetUserId = ref(null);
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
const settingsForm = reactive({ annual_base: 12, seniority_step_years: 5, carry_max: 5, hours_per_day: 8 });

const allCols = [
  { key: 'full_name', label: 'Họ tên', minWidth: 170 },
  { key: 'department_name', label: 'Phòng', width: 140 },
  { key: 'total', label: 'Tổng', align: 'right', width: 70 },
  { key: 'used', label: 'Đã nghỉ', align: 'right', width: 80 },
  { key: 'pending', label: 'Chờ', align: 'right', width: 65 },
  { key: 'remaining', label: 'Còn lại', align: 'right', width: 80 },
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
    if (a.status === 'fulfilled') {
      allRows.value = a.value?.rows || [];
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
async function doAccrue() { try { const r = await timeoffApi.accrue(); accrueModal.value = false; toast.push(`Đã cập nhật ${r?.changed || 0} nhân sự.`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function doCarry() { try { const r = await timeoffApi.carryOver({ ...carryForm }); carryModal.value = false; toast.push(`Đã kết chuyển ${r?.count || 0} nhân sự.`, 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function openSettings() { const s = await timeoffApi.settings().catch(() => ({})); Object.assign(settingsForm, s); settingsOpen.value = true; }
async function saveSettings() { try { await timeoffApi.saveSettings({ ...settingsForm }); settingsOpen.value = false; toast.push('Đã lưu cấu hình.', 'success'); } catch (e) { toast.push(e.message, 'error'); } }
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
@media (max-width: 820px) { .tb-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
