<template>
  <div>
    <div class="info-banner tpl-info">
      <AppIcon name="file" :size="16" />
      <span>
        Mẫu văn bản là tệp Word (.docx) có biến dạng <span class="mono">{{ braces('ten_bien') }}</span>. Khi lập văn bản cho một đơn, hệ thống điền biến
        từ dữ liệu của đơn (số CCCD không đưa vào văn bản; danh tính được che theo quyền người lập).
      </span>
    </div>

    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem mẫu văn bản" :description="forbidden" />
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được danh sách mẫu văn bản:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="64" />

    <EmptyState v-else-if="!kindRows.length" icon="file" title="Chưa có loại văn bản nào" description="Máy chủ chưa khai báo loại văn bản của phân hệ." />

    <div v-else class="tpl-list">
      <BaseCard v-for="k in kindRows" :key="k.code">
        <div class="tpl-row">
          <div class="tpl-main">
            <div class="tpl-title">
              <strong>{{ shortLabel(k.label) }}</strong>
              <StatusChip :tone="k.tpl ? 'done' : 'todo'">{{ k.tpl ? 'Đã có mẫu' : 'Chưa có mẫu' }}</StatusChip>
            </div>
            <div v-if="k.label !== shortLabel(k.label)" class="faint">{{ k.label }}</div>
            <template v-if="k.tpl">
              <div class="tpl-file">
                <AppIcon name="file" :size="14" />
                <span>{{ k.tpl.original_name || k.tpl.name }}</span>
                <span class="faint"> · {{ fmtSize(k.tpl.size) }} · cập nhật {{ fmtDateTime(k.tpl.updated_at || k.tpl.created_at) }}{{ k.tpl.updated_by_name ? `, ${k.tpl.updated_by_name}` : '' }}</span>
              </div>
              <div v-if="(k.tpl.vars || []).length" class="faint tpl-vars">Biến trong mẫu: <span class="mono">{{ k.tpl.vars.join(', ') }}</span></div>
              <div v-if="(k.tpl.unknown || []).length" class="tpl-warn">
                <AppIcon name="alert" :size="14" />
                <span>Biến không có trong danh mục (sẽ để trống khi lập văn bản): <span class="mono">{{ k.tpl.unknown.join(', ') }}</span></span>
              </div>
            </template>
          </div>
          <div class="tpl-act">
            <BaseButton variant="ghost" size="sm" :loading="busyKey === `d:${k.code}`" @click="downloadDefault(k)">Tải mẫu gốc</BaseButton>
            <BaseButton v-if="k.tpl" variant="secondary" size="sm" :loading="busyKey === `t:${k.code}`" @click="downloadTpl(k)">Tải mẫu đang dùng</BaseButton>
            <BaseButton v-if="canManage" size="sm" :loading="busyKey === `u:${k.code}`" @click="pickFile(k)">
              <AppIcon name="plus" :size="14" />
              <span>{{ k.tpl ? 'Thay mẫu' : 'Tải mẫu lên' }}</span>
            </BaseButton>
            <BaseButton v-if="canManage && k.tpl" variant="ghost" size="sm" aria-label="Xóa mẫu" @click="askDelete(k)"><AppIcon name="x" :size="14" /></BaseButton>
          </div>
        </div>
      </BaseCard>
    </div>

    <template v-if="vars.length && !loading && !forbidden && !loadError">
      <div class="sec-kicker">Cú pháp soạn mẫu Word</div>
      <BaseCard>
        <ol class="tpl-guide">
          <li>Bấm "Tải mẫu gốc", mở bằng Word và chỉnh thể thức, câu chữ.</li>
          <li>Giữ nguyên các biến dạng <span class="mono">{{ braces('ten_bien') }}</span>; hệ thống thay biến bằng dữ liệu của đơn khi lập văn bản.</li>
          <li>Bảng lặp (danh sách người đứng đơn): đặt <span class="mono">{{ braces('#ds_nguoi_dung_don') }} … {{ braces('/ds_nguoi_dung_don') }}</span> trong một dòng của bảng; dòng đó được lặp cho từng người.</li>
          <li>Lưu dạng .docx rồi bấm "Tải mẫu lên".</li>
        </ol>
      </BaseCard>

      <div class="sec-kicker">Danh mục biến dùng trong mẫu</div>
      <BaseCard>
        <div class="var-grid">
          <div v-for="v in vars" :key="v.key" class="var-item">
            <span class="mono">{{ braces(v.key) }}</span>
            <span class="faint">{{ v.label }}</span>
          </div>
        </div>
      </BaseCard>
    </template>

    <input ref="fileInput" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="sr-file" tabindex="-1" aria-hidden="true" @change="onFile" />

    <FormDialog
      :open="delOpen"
      title="Xóa mẫu văn bản"
      :intro="`Xóa mẫu .docx của loại “${shortLabel(delKind?.label || '')}”? Sau khi xóa, không lập được văn bản loại này cho đến khi tải mẫu khác lên.`"
      intro-tone="warn"
      :fields="[]"
      submit-text="Xóa mẫu"
      variant="danger"
      :busy="acting"
      :error="delError"
      form-id="ct-template-del"
      @close="delOpen = false"
      @submit="submitDelete"
    />
  </div>
</template>

<script setup>
// Mẫu văn bản .docx của phân hệ: tải mẫu gốc, tải/thay/xóa mẫu đang dùng (theo cờ `can_manage` của API).
import { computed, onMounted, ref } from 'vue';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import FormDialog from './FormDialog.vue';
import { downloadFile, fmtDateTime, fmtSize, shortLabel, uploadForm } from './shared';

defineProps({
  meta: { type: Object, default: null }
});

const toast = useToastStore();

const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const kinds = ref({});
const items = ref([]);
const vars = ref([]);
const canManage = ref(false);
const busyKey = ref('');
const acting = ref(false);
const fileInput = ref(null);
const uploadKind = ref(null);
const delOpen = ref(false);
const delKind = ref(null);
const delError = ref('');

// Mỗi loại văn bản dùng mẫu mới nhất (API trả theo thứ tự mới nhất trước).
const kindRows = computed(() => Object.entries(kinds.value || {}).map(([code, label]) => ({
  code, label, tpl: items.value.find((t) => t.code === code) || null
})));

function braces(k) {
  return `{{${k}}}`;
}
async function load() {
  loadError.value = '';
  forbidden.value = '';
  loading.value = true;
  try {
    const res = await api.get('/api/citizen/templates');
    kinds.value = res?.kinds || {};
    items.value = Array.isArray(res?.items) ? res.items : [];
    canManage.value = !!res?.can_manage;
  } catch (e) {
    items.value = [];
    kinds.value = {};
    if (e?.status === 403) forbidden.value = e?.message || 'Tài khoản chưa được cấp quyền phân hệ Tiếp công dân – Đơn thư.';
    else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    loading.value = false;
  }
  if (!vars.value.length && !forbidden.value && !loadError.value) {
    try {
      const v = await api.get('/api/citizen/templates/vars');
      vars.value = Array.isArray(v) ? v : [];
    } catch {
      vars.value = [];
    }
  }
}

async function download(key, url, fallback) {
  busyKey.value = key;
  try {
    const name = await downloadFile(url, fallback);
    toast.push(`Đã tải ${name}`, 'ok');
  } catch (e) {
    toast.push(e?.message || 'Không tải được tệp mẫu', 'danger');
  } finally {
    busyKey.value = '';
  }
}
function downloadDefault(k) {
  download(`d:${k.code}`, `/api/citizen/templates/default/${k.code}`, `mau-goc-${k.code}.docx`);
}
function downloadTpl(k) {
  download(`t:${k.code}`, `/api/citizen/templates/${k.tpl.id}/download`, `mau-${k.code}.docx`);
}

function pickFile(k) {
  uploadKind.value = k;
  if (fileInput.value) {
    fileInput.value.value = '';
    fileInput.value.click();
  }
}

async function onFile(ev) {
  const file = ev.target?.files?.[0];
  const k = uploadKind.value;
  if (!file || !k) return;
  if (!/\.docx$/i.test(file.name)) {
    toast.push('Mẫu văn bản phải là tệp Word .docx', 'danger');
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    toast.push('Tệp mẫu quá lớn (tối đa 10 MB)', 'danger');
    return;
  }
  busyKey.value = `u:${k.code}`;
  try {
    const fd = new FormData();
    fd.append('code', k.code);
    fd.append('name', shortLabel(k.label));
    fd.append('file', file);
    const res = await uploadForm('/api/citizen/templates', fd);
    toast.push(`Đã tải mẫu lên (${(res?.vars || []).length} biến)`, 'ok');
    await load();
  } catch (e) {
    toast.push(e?.status === 403 ? (e?.message || 'Bạn không đủ quyền tải mẫu văn bản') : (e?.message || 'Không tải được mẫu lên'), 'danger', 6000);
  } finally {
    busyKey.value = '';
  }
}

function askDelete(k) {
  delKind.value = k;
  delError.value = '';
  delOpen.value = true;
}
async function submitDelete() {
  const k = delKind.value;
  if (!k?.tpl) return;
  delError.value = '';
  acting.value = true;
  try {
    await api.del(`/api/citizen/templates/${k.tpl.id}`);
    toast.push('Đã xóa mẫu văn bản', 'ok');
    delOpen.value = false;
    await load();
  } catch (e) {
    delError.value = e?.status === 403 ? (e?.message || 'Bạn không đủ quyền xóa mẫu văn bản') : (e?.message || 'Không xóa được mẫu');
  } finally {
    acting.value = false;
  }
}

onMounted(load);
defineExpose({ reload: load });
</script>

<style scoped src="./citizen.css"></style>
<style scoped>
.tpl-guide { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; }
</style>
<style scoped>
.tpl-info {
  flex-wrap: nowrap;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 14px;
}
.tpl-info :deep(svg) {
  flex-shrink: 0;
  margin-top: 2px;
}
.tpl-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tpl-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}
.tpl-main {
  flex: 1;
  min-width: 240px;
  font-size: 13.5px;
}
.tpl-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 14.5px;
}
.tpl-file {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
  overflow-wrap: anywhere;
}
.tpl-vars {
  margin-top: 4px;
  overflow-wrap: anywhere;
}
.tpl-warn {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 6px;
  color: var(--warn);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}
.tpl-act {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
}
.var-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 6px 18px;
  font-size: 12.5px;
}
.var-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  overflow-wrap: anywhere;
}
.sr-file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
</style>
