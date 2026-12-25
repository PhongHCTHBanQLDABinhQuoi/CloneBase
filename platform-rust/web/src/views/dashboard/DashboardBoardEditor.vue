<template>
  <BaseModal :open="open" :title="board ? `Sửa bảng: ${board.name}` : 'Tạo bảng điều hành tùy chỉnh'" width="720px" @close="$emit('close')">
    <div class="dbe-scroll">
      <div class="field-row">
        <div class="field-group"><label>Tên bảng *</label><NInput v-model:value="form.name" placeholder="VD: Theo dõi tiến độ phòng..." /></div>
        <div class="field-group"><label>Kỳ mặc định</label><NSelect v-model:value="form.preset" :options="presetOpts" /></div>
      </div>
      <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>

      <h4 class="dbe-h">Widget trên bảng ({{ widgets.length }})</h4>
      <div v-if="!widgets.length" class="faint" style="margin-bottom: 10px">Chưa có widget nào. Chọn từ thư viện bên dưới.</div>
      <div v-else class="dbe-list">
        <div v-for="(w, i) in widgets" :key="`${w.key}-${i}`" class="dbe-row">
          <b style="flex: 1">{{ labelOf(w.key) }}</b>
          <NSelect v-model:value="w.size" size="small" :options="[{ value: 'half', label: 'Nửa rộng' }, { value: 'full', label: 'Cả rộng' }]" style="width: 115px" />
          <BaseButton variant="ghost" size="sm" :disabled="i === 0" @click="move(i, -1)"><AppIcon name="arrowUp" :size="13" /></BaseButton>
          <BaseButton variant="ghost" size="sm" :disabled="i === widgets.length - 1" @click="move(i, 1)"><AppIcon name="arrowDown" :size="13" /></BaseButton>
          <BaseButton variant="ghost" size="sm" @click="widgets.splice(i, 1)"><AppIcon name="trash" :size="13" /></BaseButton>
          <div v-if="w.key === 'query' && w.query" class="dbe-query">
            <label>Tên<NInput v-model:value="w.query.title" size="small" maxlength="80" /></label>
            <label>Nguồn<NSelect :value="w.query.source" size="small" :options="sources.map((s) => ({ value: s.key, label: s.label }))" @update:value="(v) => setSource(w, v)" /></label>
            <label>Nhóm theo<NSelect v-model:value="w.query.group" size="small" :options="groupsOf(w.query.source)" /></label>
            <label>Biểu đồ<NSelect v-model:value="w.query.chart" size="small" :options="CHART_OPTS" /></label>
          </div>
        </div>
      </div>

      <h4 class="dbe-h">Thư viện widget (bấm để thêm)</h4>
      <div class="dbe-lib">
        <button
          v-for="x in library"
          :key="x.key"
          type="button"
          class="dbe-lib-item"
          :class="{ dim: x.available === false }"
          @click="addWidget(x.key)"
        >
          <b>{{ x.label }}</b>
          <span class="faint">{{ x.description }}</span>
          <span v-if="x.available === false" class="faint">Bạn chưa có quyền xem; người được chia sẻ có quyền vẫn xem được.</span>
        </button>
      </div>

      <h4 class="dbe-h">Chia sẻ</h4>
      <p class="faint" style="margin: 0 0 8px; font-size: 12.5px">Người được chia sẻ chỉ xem; mỗi người thấy số liệu theo quyền của chính họ.</p>
      <div class="field-row">
        <div class="field-group"><label>Chia sẻ cho người</label><UserSelect v-model="form.share_users" multiple /></div>
        <div class="field-group"><label>Chia sẻ cho phòng</label><DeptSelect v-model="form.share_depts" multiple /></div>
      </div>
    </div>

    <div v-if="err" class="dbe-err">{{ err }}</div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="save">Lưu bảng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { dashboardApi } from '@/api/dashboard';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  board: { type: Object, default: null },
  library: { type: Array, default: () => [] },
  sources: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const form = reactive({ name: '', preset: 'month', description: '', share_users: [], share_depts: [] });
const widgets = ref([]);
const err = ref('');
const saving = ref(false);
const presetOpts = [
  { value: 'month', label: 'Tháng này' },
  { value: 'last_month', label: 'Tháng trước' },
  { value: 'quarter', label: 'Quý này' },
  { value: 'year', label: 'Năm nay' },
  { value: 'd30', label: '30 ngày qua' },
  { value: 'd90', label: '90 ngày qua' }
];
const labelOf = (k) => props.library.find((x) => x.key === k)?.label || k;

function addWidget(key) {
  if (widgets.value.length >= 24) { toast.push('Tối đa 24 widget mỗi bảng.', 'warning'); return; }
  const size = ['tasks_by_dept', 'kpi_tiles', 'projects'].includes(key) ? 'full' : 'half';
  if (key !== 'query') { widgets.value.push({ key, size }); return; }
  const s = props.sources[0];
  if (!s) { toast.push('Chưa tải được danh sách nguồn dữ liệu.', 'warning'); return; }
  widgets.value.push({ key, size, query: { source: s.key, group: s.groups[0].key, chart: 'bar', title: '' } });
}
const CHART_OPTS = [{ value: 'bar', label: 'Thanh ngang' }, { value: 'donut', label: 'Vòng tròn' }, { value: 'table', label: 'Bảng số' }];
const groupsOf = (src) => (props.sources.find((s) => s.key === src)?.groups || []).map((g) => ({ value: g.key, label: g.label }));
function setSource(w, v) {
  w.query.source = v;
  if (!groupsOf(v).some((g) => g.value === w.query.group)) w.query.group = groupsOf(v)[0]?.value;
}
function move(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= widgets.value.length) return;
  const arr = [...widgets.value];
  const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  widgets.value = arr;
}

watch(() => props.open, (o) => {
  if (!o) return;
  err.value = '';
  const b = props.board;
  if (b) {
    Object.assign(form, {
      name: b.name || '', preset: b.preset || 'month', description: b.description || '',
      share_users: [...(b.share_users || [])], share_depts: [...(b.share_depts || [])]
    });
    widgets.value = (b.widgets || []).map((w) => ({ ...w, ...(w.query ? { query: { ...w.query } } : {}) }));
  } else {
    Object.assign(form, { name: '', preset: 'month', description: '', share_users: [], share_depts: [] });
    widgets.value = [{ key: 'my_work', size: 'full' }];
  }
});

const sameIds = (a, b) => a.length === b.length && a.every((id) => b.includes(id));

async function save() {
  err.value = '';
  if (!form.name.trim()) { err.value = 'Vui lòng nhập tên bảng.'; return; }
  if (!widgets.value.length) { err.value = 'Vui lòng thêm ít nhất một widget.'; return; }
  saving.value = true;
  const body = { name: form.name.trim(), preset: form.preset, description: form.description, widgets: widgets.value };
  // Chỉ gửi danh sách chia sẻ khi thật sự đổi — không gửi thì máy chủ giữ nguyên.
  for (const k of ['share_users', 'share_depts']) {
    if (!props.board || !sameIds(form[k], props.board[k] || [])) body[k] = form[k];
  }
  try {
    const r = props.board ? await dashboardApi.updateBoard(props.board.id, body) : await dashboardApi.createBoard(body);
    toast.push(props.board ? 'Đã cập nhật bảng.' : 'Đã tạo bảng điều hành.', 'success');
    emit('saved', props.board ? props.board.id : r?.id);
  } catch (e) { err.value = e.message || 'Không lưu được bảng.'; }
  finally { saving.value = false; }
}
</script>

<style scoped>
.dbe-scroll { max-height: 68vh; overflow-y: auto; padding-right: 4px; }
.dbe-h { margin: 14px 0 8px; font-size: 13.5px; }
.dbe-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.dbe-query { flex-basis: 100%; display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
.dbe-query label { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; color: var(--ink-soft); }
.dbe-row { flex-wrap: wrap; display: flex; align-items: center; gap: 6px; padding: 7px 10px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13px; }
.dbe-lib { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.dbe-lib-item { text-align: left; display: flex; flex-direction: column; gap: 2px; padding: 9px 11px; border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface); font-size: 12.5px; }
.dbe-lib-item:hover { border-color: var(--accent); background: var(--accent-soft); }
.dbe-lib-item.dim { opacity: 0.6; }
.dbe-err { color: var(--danger); font-size: 13px; margin-top: 8px; }
@media (max-width: 640px) { .dbe-lib { grid-template-columns: 1fr; } }
</style>
