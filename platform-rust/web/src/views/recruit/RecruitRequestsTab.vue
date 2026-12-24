<template>
  <div>
    <FilterBar v-model="q" placeholder="Tìm theo vị trí, lý do...">
      <NSelect v-model:value="scope" :options="scopeOptions" aria-label="Phạm vi đề nghị" class="rc-filter-sel" />
      <NSelect v-model:value="status" :options="statusOptions" aria-label="Trạng thái" class="rc-filter-sel" />
      <BaseButton v-if="rc.perms.request" size="sm" @click="openForm(null)">
        <AppIcon name="plus" :size="15" />
        <span>Lập đề nghị</span>
      </BaseButton>
    </FilterBar>

    <StateView :state="state" icon="send" title="Không có đề nghị tuyển dụng" :message="error" @retry="load">
      <DataTable :columns="columns" :rows="rows" @row-click="(r) => (detailId = r.id)">
        <template #cell-position_name="{ row }">
          <div class="rc-cell-primary">{{ row.position_name }} × {{ row.quantity }}</div>
          <div class="faint rc-cell-sub">{{ row.department_name || '—' }} · {{ row.requested_by_name || '—' }}</div>
        </template>
        <template #cell-method="{ row }">{{ rc.labels.methods[row.method] || row.method }}</template>
        <template #cell-needed_by="{ row }">{{ fmtDate(row.needed_by) || '—' }}</template>
        <template #cell-status="{ row }"><StatusChip :tone="TONE[row.status] || 'todo'">{{ statusLabel(row.status) }}</StatusChip></template>
      </DataTable>
    </StateView>

    <DetailDrawer :open="!!detail" :title="detail?.position_name || 'Đề nghị'" :width="560" @close="detailId = null">
      <div v-if="detail" class="rc-kv-list">
        <div class="rc-kv"><span class="rc-kv-k">Trạng thái</span><span class="rc-kv-v"><StatusChip :tone="TONE[detail.status] || 'todo'">{{ statusLabel(detail.status) }}</StatusChip></span></div>
        <div class="rc-kv"><span class="rc-kv-k">Phòng</span><span class="rc-kv-v">{{ detail.department_name || '—' }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Số lượng</span><span class="rc-kv-v">{{ detail.quantity }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Hình thức đề xuất</span><span class="rc-kv-v">{{ rc.labels.methods[detail.method] || detail.method }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Lý do, sự cần thiết</span><span class="rc-kv-v">{{ detail.reason }}</span></div>
        <div v-if="detail.requirements" class="rc-kv"><span class="rc-kv-k">Yêu cầu</span><span class="rc-kv-v">{{ detail.requirements }}</span></div>
        <div v-if="detail.needed_by" class="rc-kv"><span class="rc-kv-k">Cần trước</span><span class="rc-kv-v">{{ fmtDate(detail.needed_by) }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Người lập</span><span class="rc-kv-v">{{ detail.requested_by_name }} · {{ fmtDateTime(detail.created_at) }}</span></div>
        <div v-if="detail.decided_by_name" class="rc-kv"><span class="rc-kv-k">Người duyệt</span><span class="rc-kv-v">{{ detail.decided_by_name }} · {{ fmtDateTime(detail.decided_at) }}</span></div>
        <div v-if="detail.decision_note" class="rc-kv"><span class="rc-kv-k">Ý kiến</span><span class="rc-kv-v">{{ detail.decision_note }}</span></div>
        <div v-if="detail.plan_title" class="rc-kv"><span class="rc-kv-k">Kế hoạch</span><span class="rc-kv-v">{{ detail.plan_title }}</span></div>
      </div>
      <div v-if="detail && canPickPlan" class="field-group" style="margin-top: 16px">
        <label>{{ detail.status === 'pending' ? 'Khi duyệt, đưa luôn vào kế hoạch (không bắt buộc)' : 'Đưa vào kế hoạch đang soạn' }}</label>
        <NSelect v-model:value="planId" :options="planOptions" clearable placeholder="Chọn kế hoạch" />
      </div>
      <template #footer>
        <template v-if="detail">
          <template v-if="detail.can_decide">
            <BaseButton variant="ok" size="sm" @click="decide(true)">Duyệt</BaseButton>
            <BaseButton variant="danger" size="sm" @click="decide(false)">Không duyệt</BaseButton>
          </template>
          <template v-if="detail.can_edit">
            <BaseButton variant="secondary" size="sm" @click="openForm(detail)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="cancel">Hủy đề nghị</BaseButton>
          </template>
          <BaseButton v-if="detail.status === 'approved' && !detail.plan_item_id && rc.perms.admin" size="sm" :disabled="!planId" @click="toPlan">Đưa vào kế hoạch</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="form.open" :title="form.id ? 'Sửa đề nghị' : 'Đề nghị tuyển dụng'" width="600px" @close="form.open = false">
      <div v-if="formError" class="rc-form-error" role="alert">{{ formError }}</div>
      <div class="field-group"><label>Phòng *</label><NSelect v-model:value="form.department_id" :options="deptOptions" filterable placeholder="Chọn phòng" /></div>
      <div v-if="rc.meta?.positions?.length" class="field-group">
        <label>Vị trí việc làm theo danh mục</label>
        <NSelect v-model:value="form.position_ref" :options="rc.meta.positions.map((p) => ({ value: p.id, label: p.name }))" clearable filterable @update:value="pickPosition" />
      </div>
      <div class="field-group"><label>Tên vị trí *</label><NInput v-model:value="form.position_name" maxlength="300" /></div>
      <div class="field-row">
        <div class="field-group"><label>Số lượng *</label><NInputNumber v-model:value="form.quantity" :min="1" :max="100" /></div>
        <div class="field-group"><label>Hình thức *</label><NSelect v-model:value="form.method" :options="optionsOf(rc.labels.methods)" /></div>
      </div>
      <div class="field-group"><label>Cần trước ngày</label><NInput v-model:value="form.needed_by" placeholder="" :input-props="{ type: 'date' }" /></div>
      <div class="field-group"><label>Lý do, sự cần thiết *</label><NInput v-model:value="form.reason" type="textarea" :rows="3" maxlength="3000" /></div>
      <div class="field-group"><label>Yêu cầu</label><NInput v-model:value="form.requirements" type="textarea" :rows="2" maxlength="3000" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="form.open = false">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="save">Gửi</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { useDirectoryStore } from '@/stores/directory';
import { errText, fmtDate, fmtDateTime, optionsOf } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const dir = useDirectoryStore();
const TONE = { pending: 'review', approved: 'done', rejected: 'danger', cancelled: 'cancelled' };

const scope = ref(rc.counts.requests ? 'pending' : 'mine');
const status = ref('');
const q = ref('');
const rows = ref([]);
const plans = ref([]);
const loading = ref(true);
const error = ref('');
const detailId = ref(null);
const planId = ref(null);
const busy = ref(false);
const formError = ref('');
const form = reactive({ open: false, id: null, department_id: null, position_ref: null, position_name: '', quantity: 1, method: 'xet_tuyen', needed_by: '', reason: '', requirements: '' });
let timer = null;
let seq = 0;

const detail = computed(() => rows.value.find((r) => r.id === detailId.value) || null);
const scopeOptions = computed(() => [
  { value: 'mine', label: 'Của tôi / phòng tôi' },
  ...(rc.perms.leader || rc.perms.admin ? [{ value: 'pending', label: 'Chờ duyệt' }] : []),
  ...(rc.perms.leader || rc.perms.admin || rc.perms.view ? [{ value: 'all', label: 'Toàn bộ' }] : [])
]);
const statusOptions = computed(() => [{ value: '', label: 'Mọi trạng thái' }, ...optionsOf(rc.meta?.req_status)]);
const statusLabel = (s) => rc.meta?.req_status?.[s] || s;
const deptOptions = computed(() => {
  const only = rc.meta?.request_dept_ids;
  return dir.depts.filter((d) => !Array.isArray(only) || only.includes(d.id)).map((d) => ({ value: d.id, label: d.name }));
});
const canPickPlan = computed(() => rc.perms.admin && (detail.value?.can_decide || (detail.value?.status === 'approved' && !detail.value?.plan_item_id)));
const planOptions = computed(() => plans.value.filter((p) => ['draft', 'rejected'].includes(p.status)).map((p) => ({ value: p.id, label: `${p.title} (${p.year})` })));
const columns = [
  { key: 'position_name', label: 'Vị trí đề nghị' },
  { key: 'method', label: 'Hình thức', width: '200px' },
  { key: 'needed_by', label: 'Cần trước', width: '120px' },
  { key: 'status', label: 'Trạng thái', width: '130px' }
];
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : rows.value.length ? 'ready' : 'empty'));

async function load() {
  const my = ++seq;
  error.value = '';
  const qs = new URLSearchParams({ scope: scope.value });
  if (status.value) qs.set('status', status.value);
  if (q.value.trim()) qs.set('q', q.value.trim());
  try {
    const list = await rc.get(`/api/recruit/requests?${qs}`);
    if (my === seq) rows.value = list;
  } catch (e) {
    if (my === seq) { rows.value = []; error.value = errText(e, 'Không tải được đề nghị'); }
  } finally {
    if (my === seq) loading.value = false;
  }
}
async function send(req) {
  busy.value = true;
  const r = await rc.mutate(req);
  busy.value = false;
  if (r.ok) {
    await load();
    await rc.refresh();
  }
  return r;
}
function openForm(x) {
  formError.value = '';
  Object.assign(form, {
    open: true, id: x?.id || null, department_id: x?.department_id || (deptOptions.value.length === 1 ? deptOptions.value[0].value : null),
    position_ref: x?.position_ref || null, position_name: x?.position_name || '', quantity: x?.quantity || 1, method: x?.method || 'xet_tuyen',
    needed_by: x?.needed_by || '', reason: x?.reason || '', requirements: x?.requirements || ''
  });
}
function pickPosition(v) {
  const p = (rc.meta?.positions || []).find((x) => x.id === v);
  if (p) form.position_name = p.name;
}
async function save() {
  if (!form.department_id || !form.position_name.trim() || !form.reason.trim()) { formError.value = 'Nhập phòng, vị trí và lý do.'; return; }
  const { open, id, ...body } = form;
  body.position_ref = body.position_ref || 0;
  const r = await send(id ? { method: 'put', url: `/api/recruit/requests/${id}`, body, ok: 'Đã lưu đề nghị' } : { url: '/api/recruit/requests', body, ok: 'Đã gửi đề nghị' });
  if (r.error) { formError.value = r.message; return; }
  form.open = false;
}
async function decide(approve) {
  const x = detail.value;
  const yes = await rc.confirm({
    title: approve ? 'Duyệt đề nghị?' : 'Không duyệt đề nghị?', message: `${x.position_name} × ${x.quantity}`, label: approve ? 'Duyệt' : 'Không duyệt', variant: approve ? 'ok' : 'danger',
    reason: { label: approve ? 'Ý kiến (không bắt buộc)' : 'Lý do không duyệt', required: !approve, maxlength: 2000 }
  });
  if (!yes) return;
  const body = { note: yes.reason, ...(approve && planId.value ? { plan_id: planId.value } : {}) };
  rc.toastError(await send({ url: `/api/recruit/requests/${x.id}/${approve ? 'approve' : 'reject'}`, body, ok: approve ? 'Đã duyệt đề nghị' : 'Đã trả lại đề nghị' }));
}
async function cancel() {
  const x = detail.value;
  if (!(await rc.confirm({ title: 'Hủy đề nghị?', message: x.position_name, label: 'Hủy đề nghị', variant: 'danger' }))) return;
  rc.toastError(await send({ url: `/api/recruit/requests/${x.id}/cancel`, ok: 'Đã hủy đề nghị' }));
}
async function toPlan() {
  rc.toastError(await send({ url: `/api/recruit/requests/${detail.value.id}/to-plan`, body: { plan_id: planId.value }, ok: 'Đã đưa vào kế hoạch' }));
}

watch([scope, status], load);
watch(q, () => { clearTimeout(timer); timer = setTimeout(load, 300); });
watch(detailId, () => { planId.value = null; });
onMounted(async () => {
  dir.load();
  load();
  if (rc.perms.admin) {
    try { plans.value = await rc.get('/api/recruit/plans'); } catch { plans.value = []; }
  }
});
onBeforeUnmount(() => clearTimeout(timer));
</script>
