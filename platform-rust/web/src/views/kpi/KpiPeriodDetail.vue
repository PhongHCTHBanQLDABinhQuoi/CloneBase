<template>
  <div>
    <div class="kpi-bar"><BaseButton variant="ghost" size="sm" @click="go({ tab: 'periods' })">← Danh sách kỳ</BaseButton></div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="period">
        <div class="kpi-bar">
          <h3>{{ period.name }}</h3>
          <StatusChip :tone="period.status === 'open' ? 'doing' : 'cancelled'">{{ period.status === 'open' ? 'Đang mở' : 'Đã khóa' }}</StatusChip>
          <span class="faint">Hạn nộp {{ fmtDate(period.deadline) }}</span>
          <span class="kpi-spacer" />
          <BaseButton v-if="period.peer_enabled" variant="secondary" size="sm" @click="go({ tab: 'peer', id: period.id })">Đánh giá đồng nghiệp</BaseButton>
          <BaseButton v-if="canExport" variant="secondary" size="sm" :loading="busy" @click="run(() => kpiApi.exportPeriod(id))">Xuất Excel</BaseButton>
          <template v-if="data.can.manage">
            <BaseButton variant="secondary" size="sm" @click="openEdit">Sửa kỳ</BaseButton>
            <BaseButton v-if="period.status === 'open'" variant="secondary" size="sm" @click="act('sync-users', 'Bổ sung phiếu cho người chưa có?', 'Đã bổ sung phiếu.')">Bổ sung phiếu</BaseButton>
            <BaseButton v-if="period.status === 'open'" variant="warn" size="sm" @click="act('lock', 'Khóa kỳ đánh giá này?', 'Đã khóa kỳ.')">Khóa kỳ</BaseButton>
            <BaseButton v-else variant="secondary" size="sm" @click="act('unlock', 'Mở khóa kỳ đánh giá này?', 'Đã mở khóa kỳ.')">Mở khóa</BaseButton>
            <BaseButton variant="danger" size="sm" @click="remove">Xóa kỳ</BaseButton>
          </template>
        </div>
        <p v-if="period.note" class="faint">{{ period.note }}</p>
        <div class="kpi-tiles">
          <StatTile label="Tổng số phiếu" :value="all.length" />
          <StatTile label="Chưa nộp" :value="all.filter((r) => r.status === 'draft').length" tone="warn" />
          <StatTile label="Đang xử lý" :value="all.filter((r) => !['draft', 'approved'].includes(r.status)).length" tone="info" />
          <StatTile label="Đã duyệt" :value="all.filter((r) => r.status === 'approved').length" tone="ok" />
        </div>
        <p class="faint">Theo xếp loại: <span v-for="k in ['HTXS', 'HTT', 'HT', 'KHT']" :key="k" style="margin-right: 14px">{{ rankLabel(k) }}: <b>{{ all.filter((r) => r.rank === k).length }}</b></span></p>

        <div class="kpi-bar">
          <input v-model="q" type="search" placeholder="Tìm theo tên..." aria-label="Tìm theo tên" @change="persist" />
          <select v-model="dept" aria-label="Phòng" @change="persist"><option value="">Tất cả phòng</option><option v-for="d in depts" :key="d.id" :value="String(d.id)">{{ d.name }}</option></select>
          <select v-model="status" aria-label="Trạng thái" @change="persist"><option value="">Tất cả trạng thái</option><option v-for="(label, k) in statuses" :key="k" :value="k">{{ label }}</option></select>
          <span class="kpi-spacer" />
          <BaseButton v-if="checked.length" variant="ok" size="sm" @click="bulk">Phê duyệt {{ checked.length }} phiếu</BaseButton>
        </div>
        <p v-if="!rows.length" class="faint">Không có phiếu phù hợp.</p>
        <DataTable v-else v-model:checked-keys="checked" :columns="cols" :rows="rows" :checkable="rows.some((r) => r.can_approve)" :row-selectable="(r) => r.can_approve" :scroll-x="1200" @row-click="(r) => go({ tab: 'eval', id: r.id })">
          <template #cell-full_name="{ row }">
            <div style="display: flex; gap: 8px; align-items: center">
              <UserAvatar :name="row.full_name" :color="row.avatar_color" :size="30" />
              <div><b>{{ row.full_name }}</b><div class="faint">{{ [row.title || row.position_name, row.department_name].filter(Boolean).join(' · ') }}</div><div v-if="row.is_director" class="faint">Thẩm quyền: Chủ tịch UBND phường</div></div>
            </div>
          </template>
          <template #cell-tntt="{ row }">{{ row.rank && !row.provisional ? `${num(row.tntt)}%` : '—' }}</template>
          <template #cell-status="{ row }">
            <StatusChip :tone="EVAL_TONES[row.status]">{{ statuses[row.status] || row.status }}</StatusChip>
            <div v-if="row.late || row.returned_at" class="faint">{{ row.late ? 'Nộp sau hạn' : '' }} {{ row.returned_at ? 'Đã bị trả lại' : '' }}</div>
          </template>
          <template #cell-selfOfficial="{ row }">{{ num(row.selfOfficial) }}</template>
          <template #cell-official="{ row }">{{ num(row.official) }}<span v-if="row.provisional && row.official != null" class="faint"> (tạm)</span></template>
          <template #cell-rank="{ row }">{{ rankLabel(row.rank) }}</template>
        </DataTable>

        <BaseCard v-if="skipped.length" class="kpi-block">
          <h3>Phiếu chưa phê duyệt được</h3>
          <p v-for="s in skipped" :key="s.id">{{ s.full_name || `#${s.id}` }}: {{ s.reason }}</p>
        </BaseCard>
      </template>
    </StateView>

    <BaseModal :open="editOpen" title="Sửa kỳ đánh giá" @close="editOpen = false">
      <div class="kpi-form">
        <label>Hạn nộp<input v-model="form.deadline" type="date" /></label>
        <label class="kpi-check"><input v-model="form.peer_enabled" type="checkbox" /> Lấy ý kiến đồng nghiệp</label>
        <label class="kpi-wide">Ghi chú<textarea v-model="form.note" rows="3" maxlength="2000" /></label>
      </div>
      <template #footer>
        <BaseButton variant="secondary" @click="editOpen = false">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="saveEdit">Lưu</BaseButton>
      </template>
    </BaseModal>
    <KpiConfirm ref="confirm" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StatTile from '@/components/ui/StatTile.vue';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import { useUrlQuery } from '@/composables/useUrlQuery';
import KpiConfirm from './KpiConfirm.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDate, normText } from '@/utils/format';
import { EVAL_TONES, num, rankLabel, useKpiNav, useLoad, useRun } from './kpiShared';

const props = defineProps({ id: { type: Number, required: true }, meta: { type: Object, required: true } });
const go = useKpiNav();
const { busy, run, toast } = useRun();
const { data, view, load } = useLoad(async () => {
  const r = await kpiApi.period(props.id);
  if (r.redirect) go({ tab: 'quarter', year: r.period.year, quarter: r.period.quarter });
  return r;
});
const period = computed(() => (data.value?.rows ? data.value.period : null));
const statuses = computed(() => props.meta.statuses || {});
const canExport = computed(() => data.value?.can?.viewAll || !!props.meta.perms.managedDeptIds?.length);
const { getParam, setQuery } = useUrlQuery();
const q = ref(getParam('q'));
const dept = ref(getParam('dept'));
const status = ref(getParam('status'));
const persist = () => setQuery({ q: q.value, dept: dept.value, status: status.value });
const all = computed(() => data.value?.rows || []);
const checked = ref([]);
const skipped = ref([]);
const depts = computed(() => [...new Map(all.value.filter((r) => r.department_id).map((r) => [r.department_id, { id: r.department_id, name: r.department_name }])).values()]);
const rows = computed(() => (data.value?.rows || []).filter((r) =>
  (!q.value || normText(r.full_name).includes(normText(q.value))) && (!dept.value || String(r.department_id) === dept.value) && (!status.value || r.status === status.value)));
const cols = [
  { key: 'full_name', label: 'Người được đánh giá', minWidth: 190 },
  { key: 'status', label: 'Trạng thái', minWidth: 220 },
  { key: 'form_code', label: 'Mẫu', width: 90 },
  { key: 'selfOfficial', label: 'Tự chấm', width: 90, align: 'right' },
  { key: 'official', label: 'Điểm', width: 110, align: 'right' },
  { key: 'rank', label: 'Xếp loại', width: 170 },
  { key: 'tntt', label: 'TNTT', width: 80, align: 'right' },
  { key: 'peer_count', label: 'Ý kiến ĐN', width: 100, align: 'right' }
];
const confirm = ref(null);
const editOpen = ref(false);
const form = reactive({ deadline: '', peer_enabled: false, note: '' });

function act(action, message, done) {
  confirm.value.ask({ title: message, done, run: async () => { await kpiApi.periodAction(props.id, action); await load({ silent: true }); } });
}
function remove() {
  confirm.value.ask({ title: 'Xóa kỳ đánh giá?', message: 'Các phiếu chưa nộp của kỳ cũng bị xóa.', danger: true, done: 'Đã xóa kỳ.', run: async () => { await kpiApi.deletePeriod(props.id); go({ tab: 'periods' }); } });
}
function bulk() {
  const ids = [...checked.value];
  confirm.value.ask({
    title: `Phê duyệt ${ids.length} phiếu?`,
    run: async () => {
      const r = await kpiApi.bulkApprove(ids);
      skipped.value = r.skipped || [];
      checked.value = [];
      await load({ silent: true });
      const n = r.approved?.length || 0;
      toast.push(`Đã phê duyệt ${n} phiếu.`, n ? 'ok' : 'warn');
    }
  });
}
function openEdit() {
  Object.assign(form, { deadline: period.value.deadline || '', peer_enabled: !!period.value.peer_enabled, note: period.value.note || '' });
  editOpen.value = true;
}
async function saveEdit() {
  if (await run(() => kpiApi.updatePeriod(props.id, { ...form }), 'Đã cập nhật kỳ.')) { editOpen.value = false; load({ silent: true }); }
}
onMounted(load);
</script>
