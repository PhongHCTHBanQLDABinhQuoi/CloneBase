<template>
  <StateView v-if="error" :state="forbidden ? 'forbidden' : 'error'" :message="error" @retry="load" />
  <StateView v-else-if="!settings" state="loading" :rows="3" :row-height="80" />
  <template v-else>
    <div class="set-grid">
      <BaseCard>
        <div class="set-head">
          <h3 class="rep-h">Tham số</h3>
          <BaseButton v-if="canEdit && !editing" variant="secondary" size="sm" @click="startOptions"><AppIcon name="pen" :size="14" /><span>Sửa</span></BaseButton>
        </div>
        <div v-if="!editing" class="kv-list">
          <div v-for="o in optionRows" :key="o.key" class="kv">
            <span class="kv-k">{{ o.label }}</span>
            <span class="kv-v">
              <strong class="tabular">{{ o.value }}</strong>
              <div v-if="o.basis" class="faint set-basis">{{ o.basis }}</div>
            </span>
          </div>
        </div>
        <form v-else @submit.prevent="saveOptions">
          <div class="field-group">
            <NCheckbox v-model:checked="opts.restrict_team">Giới hạn cập nhật theo Tổ phụ trách</NCheckbox>
          </div>
          <div class="field-group">
            <label for="gs-teams">Tổ phụ trách (để trống: dùng mặc định)</label>
            <NSelect v-model:value="opts.team_dept_ids" :options="deptOptions" multiple filterable clearable placeholder="Mặc định" :input-props="{ id: 'gs-teams' }" />
          </div>
          <div v-for="d in DAY_FIELDS" :key="d.key" class="field-group">
            <label :for="`gs-${d.key}`">{{ d.label }} (ngày, 0–{{ d.max }})</label>
            <NInputNumber v-model:value="opts[d.key]" :min="0" :max="d.max" :precision="0" :input-props="{ id: `gs-${d.key}` }" />
          </div>
          <div class="set-acts">
            <BaseButton variant="ghost" size="sm" @click="editing = false">Hủy</BaseButton>
            <BaseButton type="submit" size="sm" :loading="busy">Lưu tham số</BaseButton>
          </div>
        </form>
      </BaseCard>

      <BaseCard>
        <h3 class="rep-h">Tổ phụ trách</h3>
        <div v-if="(settings.teams || []).length" class="chip-row">
          <StatusChip v-for="t in settings.teams" :key="t.id" tone="accent">{{ t.name }}</StatusChip>
        </div>
        <p v-else class="faint">Chưa cấu hình Tổ phụ trách. Hồ sơ hiện không bị giới hạn theo Tổ.</p>
      </BaseCard>
    </div>

    <BaseCard>
      <div class="set-cat-head">
        <h3 class="rep-h">Danh mục</h3>
        <NSelect v-model:value="catKey" :options="catOptions" aria-label="Chọn danh mục" class="set-sel" />
        <template v-if="activeCat">
          <StatusChip :tone="activeCat.customized ? 'review' : 'todo'">{{ activeCat.customized ? 'Đã tùy chỉnh' : 'Mặc định' }}</StatusChip>
          <template v-if="canEdit && !items">
            <BaseButton variant="secondary" size="sm" @click="startCatalog"><AppIcon name="pen" :size="14" /><span>Sửa danh mục</span></BaseButton>
            <BaseButton v-if="activeCat.customized" variant="ghost" size="sm" @click="resetOpen = true">Khôi phục mặc định</BaseButton>
          </template>
        </template>
      </div>
      <p v-if="activeCat && activeCat.basis" class="faint set-basis">{{ activeCat.basis }}</p>

      <form v-if="items && activeCat" @submit.prevent="saveCatalog">
        <div v-for="(it, i) in items" :key="it._k" class="cat-row">
          <NInput v-if="!activeCat.stepList" v-model:value="it.code" :disabled="!it._new" maxlength="30" placeholder="Mã" class="cat-code" :input-props="{ 'aria-label': 'Mã' }" />
          <NInput v-else v-model:value="it.no" maxlength="10" placeholder="Số" class="cat-code" :input-props="{ 'aria-label': 'Số thứ tự bước' }" />
          <NInput v-model:value="it.name" maxlength="300" placeholder="Tên" class="cat-name" :input-props="{ 'aria-label': 'Tên' }" />
          <NSelect v-if="activeCat.stepList" v-model:value="it.milestone" :options="milestoneOptions" clearable placeholder="Mốc báo cáo" class="cat-ms" />
          <NInput v-else v-model:value="it.note" maxlength="500" placeholder="Ghi chú" class="cat-note" :input-props="{ 'aria-label': 'Ghi chú' }" />
          <BaseButton variant="ghost" size="sm" :disabled="i === 0" aria-label="Chuyển lên" @click="move(i, -1)">↑</BaseButton>
          <BaseButton variant="ghost" size="sm" :disabled="i === items.length - 1" aria-label="Chuyển xuống" @click="move(i, 1)">↓</BaseButton>
          <BaseButton variant="ghost" size="sm" aria-label="Bỏ dòng" @click="items.splice(i, 1)"><AppIcon name="x" :size="14" /></BaseButton>
        </div>
        <div class="set-acts">
          <BaseButton variant="secondary" size="sm" :disabled="items.length >= 200" @click="addItem"><AppIcon name="plus" :size="14" /><span>Thêm dòng</span></BaseButton>
          <BaseButton variant="ghost" size="sm" @click="items = null">Hủy</BaseButton>
          <BaseButton type="submit" size="sm" :loading="busy">Lưu danh mục</BaseButton>
        </div>
      </form>
      <DataTable v-else-if="activeCat" :columns="catColumns" :rows="activeCat.items || []" row-key="code" :clickable="false">
        <template #cell-milestone="{ value }">{{ (settings.milestones && settings.milestones[value]) || '' }}</template>
      </DataTable>
    </BaseCard>

    <ConfirmModal
      :open="resetOpen"
      title="Khôi phục danh mục mặc định"
      :message="activeCat ? `Bỏ mọi tùy chỉnh của danh mục “${activeCat.label}” và dùng lại danh mục mặc định?` : ''"
      ok-text="Khôi phục"
      danger
      :loading="busy"
      @close="resetOpen = false"
      @confirm="resetCatalog"
    />
  </template>
</template>

<script setup>
// Danh mục, tham số: GET /api/gpmb/settings; nút sửa chỉ hiện theo cờ `can_edit` máy chủ trả.
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { gpmbApi } from '@/api/gpmb';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { errText, mapOptions } from './gpmbShared';

const emit = defineEmits(['saved']);
const toast = useToastStore();

const DAY_FIELDS = [
  { key: 'payment_days', label: 'Thời hạn chi trả sau phê duyệt phương án', max: 365 },
  { key: 'listing_days', label: 'Thời gian niêm yết dự thảo phương án', max: 365 },
  { key: 'notice_days_agri', label: 'Thông báo thu hồi đất nông nghiệp', max: 730 },
  { key: 'notice_days_nonagri', label: 'Thông báo thu hồi đất phi nông nghiệp', max: 730 }
];

const settings = ref(null);
const error = ref('');
const forbidden = ref(false);
const busy = ref(false);
const catKey = ref('steps');
const items = ref(null);
const editing = ref(false);
const opts = reactive({});
const resetOpen = ref(false);
let rowKey = 0;

const canEdit = computed(() => !!(settings.value && settings.value.can_edit));
const catOptions = computed(() => ((settings.value && settings.value.catalogs) || []).map((c) => ({ label: `${c.label} (${(c.items || []).length})`, value: c.key })));
const activeCat = computed(() => ((settings.value && settings.value.catalogs) || []).find((c) => c.key === catKey.value) || null);
const milestoneOptions = computed(() => mapOptions(settings.value && settings.value.milestones));
const deptOptions = computed(() => ((settings.value && settings.value.departments) || []).map((d) => ({ label: d.name, value: d.id })));
const catColumns = computed(() =>
  activeCat.value && activeCat.value.stepList
    ? [
        { key: 'no', label: 'Số', width: '80px', sortable: false },
        { key: 'name', label: 'Bước', sortable: false },
        { key: 'milestone', label: 'Mốc báo cáo', width: '240px', sortable: false }
      ]
    : [
        { key: 'code', label: 'Mã', width: '120px', sortable: false },
        { key: 'name', label: 'Tên', sortable: false },
        { key: 'note', label: 'Ghi chú', width: '280px', sortable: false }
      ]
);
const optionRows = computed(() => {
  const s = settings.value;
  if (!s) return [];
  const o = s.options || {};
  const b = s.options_basis || {};
  return [
    { key: 'restrict_team', label: 'Giới hạn cập nhật theo Tổ phụ trách', value: o.restrict_team ? 'Có' : 'Không', basis: b.restrict_team },
    ...DAY_FIELDS.map((d) => ({ key: d.key, label: d.label, value: o[d.key] === null || o[d.key] === undefined ? '—' : `${o[d.key]} ngày`, basis: b[d.key] }))
  ];
});

async function load() {
  error.value = '';
  forbidden.value = false;
  try {
    settings.value = await gpmbApi.settings();
  } catch (e) {
    settings.value = null;
    forbidden.value = e?.status === 403;
    error.value = e?.message || 'Lỗi kết nối máy chủ';
  }
}

function startOptions() {
  const o = settings.value.options || {};
  Object.assign(opts, {
    restrict_team: !!o.restrict_team,
    team_dept_ids: Array.isArray(o.team_dept_ids) ? o.team_dept_ids.map(Number) : [],
    ...Object.fromEntries(DAY_FIELDS.map((d) => [d.key, o[d.key] ?? 0]))
  });
  editing.value = true;
}

async function run(fn, okMsg, after) {
  busy.value = true;
  try {
    await fn();
    toast.push(okMsg, 'ok');
    after();
    await load();
    emit('saved');
  } catch (e) {
    toast.push(errText(e, 'Không lưu được'), 'danger', 4500);
  } finally {
    busy.value = false;
  }
}

function saveOptions() {
  const body = { restrict_team: opts.restrict_team, team_dept_ids: opts.team_dept_ids.length ? opts.team_dept_ids : null };
  for (const d of DAY_FIELDS) body[d.key] = opts[d.key] ?? 0;
  return run(() => gpmbApi.saveOptions(body), 'Đã lưu tham số', () => { editing.value = false; });
}

function startCatalog() {
  items.value = (activeCat.value.items || []).map((x) => ({ ...x, milestone: x.milestone || null, note: x.note || '', _new: false, _k: ++rowKey }));
}
function addItem() {
  items.value.push({ code: '', name: '', no: '', milestone: null, note: '', _new: true, _k: ++rowKey });
}
function move(i, d) {
  const [x] = items.value.splice(i, 1);
  items.value.splice(i + d, 0, x);
}
function saveCatalog() {
  const clean = items.value.map(({ _new, _k, ...x }) => ({ ...x, milestone: x.milestone || '', note: (x.note || '').trim() }));
  const key = catKey.value;
  return run(() => gpmbApi.saveCatalog(key, clean), 'Đã lưu danh mục', () => { items.value = null; });
}
function resetCatalog() {
  const key = catKey.value;
  return run(() => gpmbApi.resetCatalog(key), 'Đã khôi phục mặc định', () => { resetOpen.value = false; });
}

watch(catKey, () => { items.value = null; });
onMounted(load);
defineExpose({ reload: load });
</script>

<style scoped>
.set-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 14px;
}
.set-head,
.set-cat-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.set-head {
  justify-content: space-between;
}
.rep-h {
  font-size: 15px;
  font-weight: 700;
  margin: 0;
  color: var(--ink);
}
.set-sel {
  width: 280px;
  max-width: 100%;
}
.set-basis {
  font-size: 12.5px;
  margin: 4px 0 10px;
}
.set-acts {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  flex-wrap: wrap;
  margin-top: 10px;
}
.chip-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 10px;
}
.kv {
  display: flex;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.kv-k {
  width: 220px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  min-width: 0;
}
.cat-row {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-bottom: 6px;
}
.cat-code {
  width: 110px;
  flex-shrink: 0;
}
.cat-name {
  flex: 1;
  min-width: 0;
}
.cat-ms {
  width: 220px;
  flex-shrink: 0;
}
.cat-note {
  width: 260px;
  flex-shrink: 0;
}
@media (max-width: 1023px) {
  .set-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 640px) {
  .kv {
    flex-direction: column;
    gap: 2px;
  }
  .kv-k {
    width: auto;
  }
  .cat-row {
    flex-wrap: wrap;
  }
}
</style>
