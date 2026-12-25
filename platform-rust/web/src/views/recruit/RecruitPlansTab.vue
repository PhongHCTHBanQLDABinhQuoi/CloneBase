<template>
  <div>
    <FilterBar :searchable="false">
      <NSelect v-model:value="year" :options="yearOptions" aria-label="Lọc theo năm" class="rc-filter-sel" />
      <BaseButton v-if="rc.perms.admin" size="sm" @click="openPlanForm(null)">
        <AppIcon name="plus" :size="15" />
        <span>Lập kế hoạch năm</span>
      </BaseButton>
    </FilterBar>

    <StateView :state="state" icon="table" title="Chưa có kế hoạch tuyển dụng" :message="error" @retry="load">
      <DataTable :columns="columns" :rows="rows" @row-click="(r) => openPlan(r.id)">
        <template #cell-title="{ row }">
          <div class="rc-cell-primary">{{ row.title }}</div>
          <div class="faint rc-cell-sub">Năm {{ row.year }} · {{ row.created_by_name || '—' }}</div>
        </template>
        <template #cell-item_count="{ row }"><span class="tabular">{{ row.item_count }} vị trí · {{ row.total_quantity }} người</span></template>
        <template #cell-decided="{ row }">
          <template v-if="row.decided_by_name">
            <div>{{ row.decided_by_name }}</div>
            <div v-if="row.decided_at" class="faint rc-cell-sub tabular">{{ fmtDateTime(row.decided_at) }}</div>
          </template>
          <span v-else class="faint">—</span>
        </template>
        <template #cell-status="{ row }"><StatusChip :tone="TONE[row.status] || 'todo'">{{ statusLabel(row.status) }}</StatusChip></template>
      </DataTable>
    </StateView>

    <DetailDrawer :open="!!plan" :title="plan?.title || 'Kế hoạch'" :width="660" @close="plan = null">
      <template v-if="plan">
        <div class="rc-chips" style="margin-bottom: 10px">
          <StatusChip :tone="TONE[plan.status] || 'todo'">{{ statusLabel(plan.status) }}</StatusChip>
          <a class="rc-link" :href="`/api/recruit/plans/${plan.id}/export?format=xlsx`" target="_blank" rel="noopener">Xuất Excel</a>
          <a class="rc-link" :href="`/api/recruit/plans/${plan.id}/export?format=csv`" target="_blank" rel="noopener">Xuất CSV</a>
        </div>
        <div class="rc-kv-list">
          <div class="rc-kv"><span class="rc-kv-k">Năm</span><span class="rc-kv-v tabular">{{ plan.year }}</span></div>
          <div v-if="plan.note" class="rc-kv"><span class="rc-kv-k">Ghi chú</span><span class="rc-kv-v">{{ plan.note }}</span></div>
          <div v-if="plan.submitted_by_name" class="rc-kv"><span class="rc-kv-k">Người trình</span><span class="rc-kv-v">{{ plan.submitted_by_name }} · {{ fmtDateTime(plan.submitted_at) }}</span></div>
          <div v-if="plan.decided_by_name" class="rc-kv"><span class="rc-kv-k">Người quyết định</span><span class="rc-kv-v">{{ plan.decided_by_name }} · {{ fmtDateTime(plan.decided_at) }}</span></div>
          <div v-if="plan.decision_no" class="rc-kv"><span class="rc-kv-k">Số quyết định</span><span class="rc-kv-v">{{ plan.decision_no }}</span></div>
          <div v-if="plan.decision_note" class="rc-kv"><span class="rc-kv-k">Ý kiến</span><span class="rc-kv-v">{{ plan.decision_note }}</span></div>
        </div>

        <section class="rc-sec" aria-label="Vị trí trong kế hoạch">
          <div class="rc-sec-head">
            <span class="rc-sec-kicker">Vị trí tuyển dụng ({{ plan.items.length }})</span>
            <BaseButton v-if="plan.can_edit" variant="secondary" size="sm" @click="openItem(null)">Thêm vị trí</BaseButton>
          </div>
          <div v-if="plan.items.length" class="rc-list">
            <div v-for="it in plan.items" :key="it.id" class="rc-item">
              <div class="rc-item-main">
                <div class="rc-item-title">
                  {{ it.position_name }} × {{ it.quantity }}
                  <span v-if="it.request_id" class="faint" style="font-weight: 400; font-size: 12px"> · Từ đề nghị của phòng</span>
                </div>
                <div class="faint">{{ [it.department_name, rc.labels.methods[it.method], it.expected_time, it.requirements, it.note].filter(Boolean).join(' · ') }}</div>
              </div>
              <div v-if="plan.can_edit" class="rc-item-side">
                <BaseButton variant="ghost" size="sm" @click="openItem(it)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="removeItem(it)">Xóa</BaseButton>
              </div>
            </div>
            <div class="rc-item" style="background: var(--surface); font-weight: 700">
              <div class="rc-item-main">Tổng cộng</div>
              <div class="rc-item-side tabular">{{ plan.items.length }} vị trí · {{ totalPlanQty }} người</div>
            </div>
          </div>
          <div v-else class="rc-muted-note">Kế hoạch chưa có vị trí nào.</div>
        </section>

        <section class="rc-sec" aria-label="Tệp đính kèm kế hoạch">
          <AttachmentsPanel
            entity="rc_plan"
            :entity-id="plan.id"
            :can-upload="!!rc.perms.admin"
            title="Tệp đính kèm (tờ trình, quyết định)"
            empty-text="Chưa có tệp đính kèm cho kế hoạch này."
          />
        </section>

        <section v-if="plan.campaigns?.length" class="rc-sec" aria-label="Đợt tuyển dụng theo kế hoạch">
          <div class="rc-sec-head"><span class="rc-sec-kicker">Đợt đã lập theo kế hoạch</span></div>
          <div class="rc-list">
            <div v-for="k in plan.campaigns" :key="k.id" class="rc-item">
              <button type="button" class="rc-item-btn rc-item-main" @click="rc.openCampaign(k.id)">
                <span class="rc-item-title">{{ k.title }}</span>
                <span class="faint" style="display: block">{{ k.code }} · {{ rc.labels.status[k.status] || k.status }}</span>
              </button>
            </div>
          </div>
        </section>
      </template>
      <template #footer>
        <template v-if="plan">
          <template v-if="plan.can_edit">
            <BaseButton size="sm" :loading="busy" @click="submitPlan">Trình duyệt</BaseButton>
            <BaseButton variant="secondary" size="sm" @click="openPlanForm(plan)">Sửa</BaseButton>
            <BaseButton variant="danger" size="sm" @click="removePlan">Xóa</BaseButton>
          </template>
          <template v-if="plan.can_decide">
            <BaseButton variant="ok" size="sm" @click="openApproveModal">Duyệt</BaseButton>
            <BaseButton variant="danger" size="sm" @click="decide(false)">Không duyệt</BaseButton>
          </template>
          <BaseButton v-if="plan.status === 'approved' && rc.perms.admin" size="sm" @click="createCampaignFromPlan">
            <AppIcon name="plus" :size="14" />
            <span>Lập đợt tuyển dụng</span>
          </BaseButton>
          <span v-if="!plan.can_edit && !plan.can_decide && !(plan.status === 'approved' && rc.perms.admin)" class="faint">Chỉ xem</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="planForm.open" :title="planForm.id ? 'Sửa kế hoạch' : 'Lập kế hoạch năm'" @close="planForm.open = false">
      <div v-if="formError" class="rc-form-error" role="alert">{{ formError }}</div>
      <div class="field-group"><label>Năm *</label><NInputNumber v-model:value="planForm.year" :min="2000" :max="2100" :show-button="false" /></div>
      <div class="field-group"><label>Tên kế hoạch *</label><NInput v-model:value="planForm.title" maxlength="300" /></div>
      <div class="field-group"><label>Ghi chú</label><NInput v-model:value="planForm.note" type="textarea" :rows="3" maxlength="5000" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="planForm.open = false">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="savePlan">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="itemForm.open" :title="itemForm.id ? 'Sửa vị trí' : 'Thêm vị trí'" width="600px" @close="itemForm.open = false">
      <div v-if="formError" class="rc-form-error" role="alert">{{ formError }}</div>
      <div v-if="rc.meta?.positions?.length" class="field-group">
        <label>Vị trí việc làm theo danh mục</label>
        <NSelect v-model:value="itemForm.position_ref" :options="rc.meta.positions.map((p) => ({ value: p.id, label: p.name }))" clearable filterable @update:value="pickPosition" />
      </div>
      <div class="field-group"><label>Tên vị trí *</label><NInput v-model:value="itemForm.position_name" maxlength="300" /></div>
      <div class="field-group"><label>Phòng</label><DeptSelect v-model="itemForm.department_id" /></div>
      <div class="field-row">
        <div class="field-group"><label>Số lượng *</label><NInputNumber v-model:value="itemForm.quantity" :min="1" :max="500" /></div>
        <div class="field-group"><label>Hình thức *</label><NSelect v-model:value="itemForm.method" :options="optionsOf(rc.labels.methods)" /></div>
      </div>
      <div class="field-group"><label>Thời gian dự kiến</label><NInput v-model:value="itemForm.expected_time" maxlength="100" /></div>
      <div class="field-group"><label>Yêu cầu, điều kiện</label><NInput v-model:value="itemForm.requirements" type="textarea" :rows="2" maxlength="3000" /></div>
      <div class="field-group"><label>Ghi chú</label><NInput v-model:value="itemForm.note" maxlength="2000" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="itemForm.open = false">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="saveItem">Lưu</BaseButton>
      </template>
    </BaseModal>
    <BaseModal :open="approveOpen" title="Duyệt kế hoạch tuyển dụng" width="480px" @close="approveOpen = false">
      <div v-if="formError" class="rc-form-error" role="alert">{{ formError }}</div>
      <div class="field-group"><label for="rc-pl-decno">Số quyết định phê duyệt</label><NInput v-model:value="approveForm.decision_no" maxlength="100" placeholder="VD: 123/QĐ-BQLDA" :input-props="{ id: 'rc-pl-decno' }" /></div>
      <div class="field-group" style="margin-bottom: 0"><label for="rc-pl-decnote">Ý kiến (không bắt buộc)</label><NInput v-model:value="approveForm.note" type="textarea" :rows="3" maxlength="2000" :input-props="{ id: 'rc-pl-decnote' }" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="approveOpen = false">Hủy</BaseButton>
        <BaseButton variant="ok" :loading="busy" @click="submitApprove">Duyệt kế hoạch</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import { errText, fmtDateTime, optionsOf } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const TONE = { draft: 'todo', submitted: 'review', approved: 'done', rejected: 'danger' };

const rows = ref([]);
const loading = ref(true);
const error = ref('');
const year = ref(0);
const plan = ref(null);
const busy = ref(false);
const formError = ref('');
const approveOpen = ref(false);
const approveForm = reactive({ decision_no: '', note: '' });
const planForm = reactive({ open: false, id: null, year: null, title: '', note: '' });
const itemForm = reactive({ open: false, id: null, position_ref: null, position_name: '', department_id: null, quantity: 1, method: 'xet_tuyen', expected_time: '', requirements: '', note: '' });

const thisYear = new Date().getFullYear();
const yearOptions = [{ label: 'Mọi năm', value: 0 }, ...[1, 0, -1, -2, -3].map((d) => ({ label: `Năm ${thisYear + d}`, value: thisYear + d }))];
const columns = [
  { key: 'title', label: 'Kế hoạch' },
  { key: 'item_count', label: 'Nhu cầu', width: '180px' },
  { key: 'decided', label: 'Người duyệt / Ngày', width: '180px' },
  { key: 'status', label: 'Trạng thái', width: '150px' }
];
const totalPlanQty = computed(() => (plan.value?.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0));
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : rows.value.length ? 'ready' : 'empty'));
const statusLabel = (s) => rc.meta?.plan_status?.[s] || s;

async function load() {
  error.value = '';
  try {
    rows.value = await rc.get(`/api/recruit/plans${year.value ? `?year=${year.value}` : ''}`);
  } catch (e) {
    error.value = errText(e, 'Không tải được kế hoạch');
  } finally {
    loading.value = false;
  }
}
async function openPlan(id) {
  try {
    plan.value = await rc.get(`/api/recruit/plans/${id}`);
  } catch (e) {
    plan.value = null;
    rc.toast.push(errText(e, 'Không tải được kế hoạch'), 'danger');
  }
}

/** Ghi rồi tải lại danh sách và kế hoạch đang mở. */
async function send(req) {
  busy.value = true;
  const r = await rc.mutate(req);
  busy.value = false;
  if (r.ok) {
    await load();
    if (plan.value) await openPlan(plan.value.id);
    await rc.refresh();
  }
  return r;
}

function openPlanForm(p) {
  formError.value = '';
  Object.assign(planForm, { open: true, id: p?.id || null, year: p?.year || thisYear, title: p?.title || '', note: p?.note || '' });
}
async function savePlan() {
  if (!planForm.title.trim() || !planForm.year) { formError.value = 'Nhập năm và tên kế hoạch.'; return; }
  const body = { year: planForm.year, title: planForm.title.trim(), note: planForm.note || '' };
  const id = planForm.id;
  const r = await send(id ? { method: 'put', url: `/api/recruit/plans/${id}`, body, ok: 'Đã lưu kế hoạch' } : { url: '/api/recruit/plans', body, ok: 'Đã lập kế hoạch' });
  if (r.error) { formError.value = r.message; return; }
  planForm.open = false;
  if (!id && r.data?.id) await openPlan(r.data.id);
}
function openItem(it) {
  formError.value = '';
  Object.assign(itemForm, {
    open: true, id: it?.id || null, position_ref: it?.position_ref || null, position_name: it?.position_name || '', department_id: it?.department_id || null,
    quantity: it?.quantity || 1, method: it?.method || 'xet_tuyen', expected_time: it?.expected_time || '', requirements: it?.requirements || '', note: it?.note || ''
  });
}
function pickPosition(v) {
  const p = (rc.meta?.positions || []).find((x) => x.id === v);
  if (p) itemForm.position_name = p.name;
}
async function saveItem() {
  if (!itemForm.position_name.trim()) { formError.value = 'Nhập tên vị trí.'; return; }
  const { open, id, ...body } = itemForm;
  body.position_ref = body.position_ref || 0;
  body.department_id = body.department_id || 0;
  const base = `/api/recruit/plans/${plan.value.id}/items`;
  const r = await send(id ? { method: 'put', url: `${base}/${id}`, body, ok: 'Đã lưu vị trí' } : { url: base, body, ok: 'Đã thêm vị trí' });
  if (r.error) { formError.value = r.message; return; }
  itemForm.open = false;
}
async function removeItem(it) {
  if (!(await rc.confirm({ title: 'Bỏ vị trí khỏi kế hoạch?', message: it.position_name, label: 'Xóa', variant: 'danger' }))) return;
  rc.toastError(await send({ method: 'del', url: `/api/recruit/plans/${plan.value.id}/items/${it.id}`, ok: 'Đã bỏ vị trí' }));
}
async function submitPlan() {
  if (!(await rc.confirm({ title: 'Trình duyệt kế hoạch?', message: 'Kế hoạch đã trình không sửa được cho tới khi có quyết định.', label: 'Trình duyệt' }))) return;
  rc.toastError(await send({ url: `/api/recruit/plans/${plan.value.id}/submit`, ok: 'Đã trình duyệt kế hoạch' }));
}
function openApproveModal() {
  formError.value = '';
  approveForm.decision_no = plan.value?.decision_no || '';
  approveForm.note = '';
  approveOpen.value = true;
}
async function submitApprove() {
  formError.value = '';
  const r = await send({
    url: `/api/recruit/plans/${plan.value.id}/approve`,
    body: { decision_no: (approveForm.decision_no || '').trim(), note: (approveForm.note || '').trim() },
    ok: 'Đã duyệt kế hoạch'
  });
  if (r.error) { formError.value = r.message; return; }
  approveOpen.value = false;
}
function createCampaignFromPlan() {
  if (!plan.value) return;
  rc.ui.campaignForm.campaign = null;
  rc.ui.campaignForm.presetPlanId = plan.value.id;
  rc.ui.campaignForm.open = true;
}
async function decide(approve) {
  const yes = await rc.confirm({
    title: approve ? 'Duyệt kế hoạch?' : 'Không duyệt kế hoạch?', label: approve ? 'Duyệt' : 'Không duyệt', variant: approve ? 'ok' : 'danger',
    reason: { label: approve ? 'Ý kiến (không bắt buộc)' : 'Lý do không duyệt', required: !approve, maxlength: 2000 }
  });
  if (!yes) return;
  rc.toastError(await send({ url: `/api/recruit/plans/${plan.value.id}/${approve ? 'approve' : 'reject'}`, body: { note: yes.reason }, ok: approve ? 'Đã duyệt kế hoạch' : 'Đã trả lại kế hoạch' }));
}
async function removePlan() {
  if (!(await rc.confirm({ title: 'Xóa kế hoạch?', message: plan.value.title, label: 'Xóa', variant: 'danger' }))) return;
  const r = await rc.mutate({ method: 'del', url: `/api/recruit/plans/${plan.value.id}`, ok: 'Đã xóa kế hoạch' });
  rc.toastError(r);
  if (r.ok) {
    plan.value = null;
    await load();
    await rc.refresh();
  }
}

watch(year, load);
// Chuyển hướng /recruit/plans/{id} → ?tab=plans&id={id}.
const route = useRoute();
watch(() => route.query.id, (id) => {
  if (route.path === '/recruit' && route.query.tab === 'plans' && Number(id)) openPlan(Number(id));
}, { immediate: true });
onMounted(load);
</script>
