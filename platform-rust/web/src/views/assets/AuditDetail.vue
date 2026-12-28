<template>
  <BaseButton variant="ghost" size="sm" @click="$emit('back')"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách đợt</span></BaseButton>
  <StateView :state="state" :message="error" @retry="load()">
    <template v-if="au">
      <div class="head">
        <div>
          <h3>{{ au.code }} — {{ au.name }}</h3>
          <div class="faint">
            {{ fmtDate(au.audit_date) }} · Tổ trưởng: {{ au.leader_name || '—' }} · Tổ: {{ teamNames }}<br />
            Phạm vi: {{ scopeText || 'Toàn bộ tài sản còn trên sổ' }}
          </div>
          <div v-if="au.note" class="muted">{{ au.note }}</div>
          <div v-if="au.conclusion" class="muted"><b>Kết luận:</b> {{ au.conclusion }}</div>
        </div>
        <div class="acts">
          <StatusChip :tone="au.status === 'open' ? 'doing' : 'done'">{{ au.status === 'open' ? 'Đang kiểm' : 'Đã chốt' }}</StatusChip>
          <BaseButton variant="ghost" size="sm" :loading="busy" @click="run(() => assetsApi.exportAudit(au.id))"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
          <BaseButton variant="ghost" size="sm" @click="printing = true"><AppIcon name="printer" :size="14" /><span>In biên bản</span></BaseButton>
          <template v-if="au.perm?.manage && au.status === 'open'">
            <BaseButton variant="secondary" size="sm" @click="modal = 'edit'">Sửa</BaseButton>
            <BaseButton variant="danger" size="sm" @click="modal = 'delete'">Xóa đợt</BaseButton>
          </template>
          <BaseButton v-if="au.perm?.close && au.status === 'open'" size="sm" @click="modal = 'close'">Chốt đợt</BaseButton>
          <BaseButton v-if="au.perm?.manage && au.status === 'closed'" variant="secondary" size="sm" @click="modal = 'reopen'">Mở lại</BaseButton>
        </div>
      </div>

      <div class="stat-grid">
        <StatTile label="Cần kiểm" :value="au.stats.total" tone="accent" />
        <StatTile label="Đã kiểm" :value="au.stats.checked" tone="info" :hint="`Còn ${au.stats.pending}`" />
        <StatTile label="Có" :value="au.stats.found" tone="ok" />
        <StatTile label="Không có" :value="au.stats.missing" tone="danger" :hint="fmtMoney(au.stats.missing_cost)" />
        <StatTile label="Hỏng" :value="au.stats.broken" tone="warn" :hint="fmtMoney(au.stats.broken_cost)" />
        <StatTile label="Thừa" :value="au.stats.surplus" tone="info" :hint="fmtMoney(au.stats.surplus_cost)" />
      </div>

      <div v-if="au.perm?.work && au.status === 'open'" class="bar">
        <NInput ref="scanInput" v-model:value="scanCode" class="scan" size="large" placeholder="Quét / nhập mã rồi Enter" :input-props="{ 'aria-label': 'Quét mã tài sản' }" @keydown.enter="scan" />
        <NRadioGroup v-model:value="scanResult">
          <NRadio value="found">Có</NRadio>
          <NRadio value="broken">Hỏng</NRadio>
        </NRadioGroup>
        <BaseButton :loading="busy" @click="scan">Ghi nhận</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="camera = true">Quét bằng máy ảnh</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="modal = 'surplus'">Thêm tài sản thừa</BaseButton>
      </div>
      <div v-if="lastScan" :class="lastScan.ok ? 'info-banner' : 'error-banner'" role="status">{{ lastScan.text }}</div>

      <FilterBar :model-value="f.q" @update:model-value="(v) => sync({ q: v })" placeholder="Lọc theo mã, tên, phòng, người sử dụng...">
        <div class="acts" role="group" aria-label="Lọc theo kết quả">
          <BaseButton v-for="o in resultOpts" :key="o.key" size="sm" :variant="f.result === o.key ? 'accent' : 'secondary'" :aria-pressed="f.result === o.key" @click="sync({ result: o.key })">{{ o.label }} ({{ o.count }})</BaseButton>
        </div>
      </FilterBar>

      <AstTable :columns="cols" :rows="pageRows" cards :clickable="canWork" :row-class="(r) => `r-${r.result}`" empty-text="Không có tài sản nào theo bộ lọc." @row-click="(r) => (item = r)">
        <template #cell-name="{ row }"><b>{{ row.name || row.surplus_name }}</b><div class="faint">{{ row.code || 'Chưa có trên sổ' }}</div></template>
        <template #cell-book_dept_name="{ row }">{{ row.book_dept_name || '—' }}<div class="faint">{{ row.book_holder_name || '' }}</div></template>
        <template #cell-qty="{ row }">
          <span class="tabular">{{ row.book_qty }} / </span>
          <NInputNumber v-if="canWork && row.in_scope" :key="`${row.id}-${row.counted_qty}`" class="qty" size="small" :default-value="row.counted_qty" :min="0" :precision="0" :show-button="false" placeholder="—" :input-props="{ 'aria-label': `Số lượng thực tế ${row.code}` }" :update-value-on-input="false" @update:value="(v) => setQty(row, v)" />
          <span v-else class="tabular">{{ row.counted_qty ?? '—' }}</span>
        </template>
        <template #cell-result="{ row }">
          <StatusChip :tone="RESULT_TONE[row.result]">{{ row.result_label }}</StatusChip>
          <div class="faint">{{ row.checked_by_name || '' }}</div>
        </template>
        <template #cell-_actions="{ row }">
          <div v-if="canWork" class="acts">
            <template v-if="row.in_scope">
              <BaseButton v-if="row.result !== 'found'" variant="ok" size="sm" @click="mark(row, 'found')">Có</BaseButton>
              <BaseButton v-if="row.result !== 'broken'" variant="warn" size="sm" @click="mark(row, 'broken')">Hỏng</BaseButton>
              <BaseButton v-if="row.result !== 'missing'" variant="secondary" size="sm" @click="mark(row, 'missing')">Không</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="item = row">Sửa</BaseButton>
            </template>
            <BaseButton v-else variant="danger" size="sm" @click="removing = row">Xóa</BaseButton>
          </div>
        </template>
      </AstTable>
      <div v-if="rows.length > PAGE" class="pager"><NPagination v-model:page="page" :page-size="PAGE" :item-count="rows.length" /></div>

      <AttachmentsPanel entity="asset_audit" :entity-id="au.id" :can-upload="['manage', 'team'].includes(au.role)" title="Biên bản đã ký, ảnh kiểm kê" />
      <CommentsPanel entity="asset_audit" :entity-id="au.id" />
      <AuditPrint :open="printing" :audit="au" :members="members" :scope="scopeText" @close="printing = false" />
    </template>
  </StateView>

  <CameraScanModal :open="camera && canWork" :last="lastScan?.text || ''" @close="camera = false" @code="scanFromCamera" />
  <FieldsModal :open="!!item" title="Kết quả kiểm kê" :fields="itemFields" :initial="item" :loading="busy" @close="item = null" @submit="saveItem" />
  <FieldsModal :open="modal === 'surplus'" title="Thêm tài sản thừa (chưa có trên sổ)" :fields="surplusFields" :loading="busy" @close="modal = ''" @submit="addSurplus" />
  <FieldsModal :open="modal === 'edit'" title="Sửa đợt kiểm kê" :fields="editFields" :initial="editInitial" :loading="busy" @close="modal = ''" @submit="saveAudit" />
  <FieldsModal :open="modal === 'close'" title="Chốt đợt kiểm kê" :message="closeMessage" :fields="closeFields" :initial="au" :loading="busy" ok-text="Chốt đợt" @close="modal = ''" @submit="close" />
  <ConfirmModal :open="modal === 'delete'" title="Xóa đợt kiểm kê" message="Xóa đợt kiểm kê đang mở này?" ok-text="Xóa" danger :loading="busy" @close="modal = ''" @confirm="removeAudit" />
  <ConfirmModal :open="modal === 'reopen'" title="Mở lại đợt kiểm kê" message="Mở lại để tiếp tục ghi nhận?" ok-text="Mở lại" :loading="busy" @close="modal = ''" @confirm="reopen" />
  <ConfirmModal :open="!!removing" title="Xóa mục thừa" :message="removing ? `Xóa mục “${removing.name || removing.surplus_name}”?` : ''" ok-text="Xóa" danger :loading="busy" @close="removing = null" @confirm="removeItem" />
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NInput, NInputNumber, NPagination, NRadio, NRadioGroup } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import AstTable from './AstTable.vue';
import AuditPrint from './AuditPrint.vue';
import CameraScanModal from './CameraScanModal.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlState } from '@/composables/useUrlState';
import { normText } from '@/utils/format';
import { RESULT_TONE, fmtDate, fmtMoney, opts, useAction, useLoader } from './assetsShared';

const props = defineProps({
  auditId: { type: [Number, String], required: true },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['back']);
const dir = useDirectoryStore();
const { busy, run, toast } = useAction();
const { data: au, state, error, load } = useLoader(() => assetsApi.audit(props.auditId));

const modal = ref('');
const item = ref(null);
const removing = ref(null);
const { state: f, sync } = useUrlState({ q: '', result: 'all' }, { validators: { result: ['all', 'pending', 'found', 'missing', 'broken', 'surplus'] } });
const PAGE = 50;
const page = ref(1);
const printing = ref(false);
const lastScan = ref(null);
const scanCode = ref('');
const scanResult = ref('found');
const scanInput = ref(null);

onMounted(() => dir.load());
watch(() => props.auditId, () => load(), { immediate: true });

const members = computed(() => (au.value.team || []).filter((id) => id !== au.value.leader_id).map((id) => dir.userName(id)));
const teamNames = computed(() => (au.value.team || []).map((id) => dir.userName(id)).join(', ') || '—');
const canWork = computed(() => !!au.value?.perm?.work && au.value.status === 'open');
const scopeText = computed(() => {
  const s = au.value.scope || {};
  return [s.depts?.join(', '), s.categories?.join(', '), s.locations?.join(', '), s.kind].filter(Boolean).join(' · ');
});
// "Có" gồm cả tài sản còn nhưng hỏng.
const MATCH = { all: () => true, pending: (r) => r.result === 'pending', found: (r) => ['found', 'broken'].includes(r.result), missing: (r) => r.result === 'missing', broken: (r) => r.result === 'broken', surplus: (r) => r.result === 'surplus' };
const resultOpts = computed(() => [['all', 'Tất cả'], ['pending', 'Chưa kiểm'], ['found', 'Có'], ['missing', 'Không có'], ['broken', 'Hỏng'], ['surplus', 'Thừa']]
  .map(([key, label]) => ({ key, label, count: (au.value?.items || []).filter(MATCH[key]).length })));
const rows = computed(() => {
  const s = normText(f.q);
  return (au.value?.items || []).filter((r) => MATCH[f.result](r)
    && (!s || normText([r.code, r.name, r.surplus_name, r.book_dept_name, r.book_holder_name].join(' ')).includes(s)));
});
watch(() => [f.q, f.result], () => { page.value = 1; });
const pageRows = computed(() => rows.value.slice((page.value - 1) * PAGE, page.value * PAGE));
const cols = [
  { key: 'name', label: 'Tài sản' }, { key: 'book_dept_name', label: 'Theo sổ' }, { key: 'qty', label: 'SL sổ / thực' },
  { key: 'result', label: 'Kết quả' }, { key: 'note', label: 'Ghi chú' }, { key: '_actions', label: '' }
];

const itemFields = computed(() => {
  const inScope = !!item.value?.in_scope;
  const f = [
    { name: 'result', label: 'Kết quả', type: 'select', required: true, options: opts(props.meta.auditResult).filter((o) => (inScope ? o.value !== 'surplus' : o.value === 'surplus')) },
    { name: 'counted_qty', label: 'Số lượng thực tế', type: 'number' }
  ];
  if (!inScope && item.value && !item.value.asset_id) f.push({ name: 'surplus_name', label: 'Tên tài sản thừa', full: true, max: 300 });
  f.push({ name: 'note', label: 'Ghi chú', type: 'textarea', max: 1000 });
  return f;
});
const surplusFields = [
  { name: 'name', label: 'Tên tài sản', required: true, full: true, max: 300 },
  { name: 'quantity', label: 'Số lượng', type: 'number', min: 1, maxValue: 100000 },
  { name: 'value', label: 'Giá trị ước tính', type: 'money' },
  { name: 'note', label: 'Ghi chú', type: 'textarea', max: 1000 }
];
const editFields = [
  { name: 'name', label: 'Tên đợt', required: true, full: true, max: 300 },
  { name: 'audit_date', label: 'Ngày kiểm kê', type: 'date' },
  { name: 'leader_id', label: 'Tổ trưởng', type: 'user' },
  { name: 'team_ids', label: 'Thành viên tổ', type: 'user', multiple: true, full: true },
  { name: 'note', label: 'Ghi chú', type: 'textarea', max: 2000 },
  { name: 'conclusion', label: 'Kết luận', type: 'textarea', max: 5000 }
];
const editInitial = computed(() => (au.value ? { ...au.value, team_ids: au.value.team } : null));
const closeMessage = computed(() => (au.value?.stats?.pending ? `Còn ${au.value.stats.pending} tài sản chưa kiểm.` : 'Sau khi chốt, kết quả được ghi vào lịch sử tài sản.'));
const closeFields = computed(() => {
  const f = [{ name: 'conclusion', label: 'Kết luận', type: 'textarea', max: 5000 }];
  if (au.value?.perm?.manage) f.push({ name: 'apply_broken', label: 'Chuyển tài sản hỏng sang tình trạng Hỏng trên sổ', type: 'bool', full: true });
  if (au.value?.stats?.pending) f.push({ name: 'force', label: 'Vẫn chốt dù còn tài sản chưa kiểm', type: 'bool', full: true });
  return f;
});

const camera = ref(false);
function scanFromCamera(text) {
  scanCode.value = text;
  scan();
}

async function scan() {
  // Tem QR chứa đường dẫn `…/#/assets/code/<mã>`: lấy phần mã.
  const raw = scanCode.value.trim();
  const inUrl = raw.match(/assets\/code\/([^/?#]+)/);
  const code = inUrl ? decodeURIComponent(inUrl[1]) : raw;
  if (!code) return;
  const res = await run(() => assetsApi.scan(au.value.id, { code, result: scanResult.value }));
  if (!res) {
    lastScan.value = { ok: false, text: `Mã "${code}": không ghi nhận được.` };
    return;
  }
  const msg = { checked: 'Đã ghi nhận', already: 'Đã kiểm trước đó, cập nhật lại', already_surplus: 'Đã có trong mục thừa', surplus_added: 'Ngoài phạm vi — ghi vào mục thừa' }[res.state] || 'Đã ghi nhận';
  lastScan.value = { ok: true, text: `${res.asset.code} – ${res.asset.name}: ${msg}` };
  scanCode.value = '';
  await load(true);
  scanInput.value?.focus();
}
async function mark(row, result) {
  if (await run(() => assetsApi.updateItem(au.value.id, row.id, { result }))) load(true);
}
// Số lượng 0 → không có; >0 khi đang "chưa kiểm"/"không có" → có.
async function setQty(row, v) {
  if (v === null || v === undefined || v === row.counted_qty) return;
  const result = v === 0 ? 'missing' : ['missing', 'pending'].includes(row.result) ? 'found' : row.result;
  if (await run(() => assetsApi.updateItem(au.value.id, row.id, { result, counted_qty: v }))) load(true);
}
async function saveItem(body) {
  const payload = { ...body };
  if (payload.counted_qty === null) delete payload.counted_qty;
  if (await run(() => assetsApi.updateItem(au.value.id, item.value.id, payload), 'Đã lưu')) {
    item.value = null;
    load(true);
  }
}
async function addSurplus(body) {
  const payload = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null));
  if (await run(() => assetsApi.addSurplus(au.value.id, payload), 'Đã thêm mục thừa')) {
    modal.value = '';
    load(true);
  }
}
async function saveAudit(body) {
  if (await run(() => assetsApi.updateAudit(au.value.id, body), 'Đã lưu')) {
    modal.value = '';
    load(true);
  }
}
async function close(body) {
  const payload = { apply_broken: !!body.apply_broken, force: !!body.force };
  if (body.conclusion) payload.conclusion = body.conclusion;
  if (await run(() => assetsApi.closeAudit(au.value.id, payload), 'Đã chốt đợt kiểm kê')) {
    modal.value = '';
    load(true);
  }
}
async function reopen() {
  if (await run(() => assetsApi.reopenAudit(au.value.id), 'Đã mở lại')) {
    modal.value = '';
    load(true);
  }
}
async function removeAudit() {
  if (await run(() => assetsApi.removeAudit(au.value.id), 'Đã xóa đợt kiểm kê')) {
    modal.value = '';
    emit('back');
  }
}
async function removeItem() {
  if (await run(() => assetsApi.removeItem(au.value.id, removing.value.id), 'Đã xóa mục')) {
    removing.value = null;
    load(true);
  }
}
</script>

<style scoped>
.head { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin: 10px 0 14px; }
.head h3 { margin: 0 0 4px; }
.acts { display: flex; gap: 6px; align-items: flex-start; flex-wrap: wrap; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 14px; }
.bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.scan { width: 300px; }
.qty { display: inline-block; width: 76px; }
.pager { display: flex; justify-content: flex-end; margin: 12px 0; }
@media (max-width: 768px) { .scan { width: 100%; } }
</style>
