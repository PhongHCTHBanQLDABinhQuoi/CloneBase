<template>
  <BaseModal :open="open" :title="replaces ? `Trình ký hồ sơ thay thế cho ${replaces.code}` : 'Trình ký điện tử'" width="1140px" @close="close">
    <p class="faint cr-top">{{ cfg?.disclaimer }}</p>
    <p v-if="cfg?.font && !cfg.font.ok" class="cr-err">{{ cfg.font.warning }}</p>
    <p v-if="replaces" class="cr-note">Hồ sơ cũ sẽ bị vô hiệu ngay khi trình ký hồ sơ mới.</p>

    <div class="cr-grid">
      <div class="cr-view">
        <div v-if="fileId && placeable.length" class="cr-cur">
          <b>Đặt chữ ký cho:</b>
          <NSelect v-model:value="curKey" :options="curOptions" size="small" style="flex: 1; min-width: 200px" />
          <span class="faint">Bấm lên trang để đặt ô; bấm × để xóa.</span>
        </div>
        <PdfViewer v-if="fileId" :file-id="fileId" :boxes="boxes" placeable @place="place" @remove="removeBox" />
        <div v-else class="cr-empty faint">Chưa chọn tệp PDF</div>
      </div>

      <div class="cr-form">
        <div class="field-group">
          <label>Tệp PDF *</label>
          <template v-if="preset?.files">
            <NSelect :value="fileId" :options="preset.files" placeholder="Chọn tệp" aria-label="Tệp PDF" @update:value="chooseFile" />
            <div v-if="!preset.files.length" class="faint">Hãy đính kèm tệp PDF và khóa tệp trước khi trình ký.</div>
          </template>
          <div v-else-if="fileId" class="cr-file"><b>{{ fileName || `Tệp #${fileId}` }}</b><span v-if="source" class="faint">Từ {{ cfg?.sourceTypes?.[source.type] || source.type }} #{{ source.id }}</span></div>
          <div v-if="!preset?.files && !preset?.lockFile" class="cr-row">
            <label class="cr-upload">
              <input type="file" accept="application/pdf,.pdf" :disabled="uploading" @change="onUpload" />
              <span>{{ uploading ? 'Đang tải lên…' : 'Tải PDF lên' }}</span>
            </label>
            <BaseButton variant="secondary" size="sm" @click="togglePicker">Chọn từ đề xuất / quy trình / văn bản</BaseButton>
          </div>
        </div>
        <div v-if="pickerOpen" class="cr-picker">
          <NSelect v-model:value="group" :options="groupOpts" size="small" @update:value="loadSources" />
          <StateView :state="srcState" :message="srcError" title="Không có tệp PDF phù hợp" icon="file" :rows="2" @retry="loadSources">
            <button v-for="s in sources" :key="s.id" type="button" class="cr-src" @click="pickSource(s)">
              <b>{{ s.original_name }}</b>
              <span class="faint">{{ s.source_label }} #{{ s.source_id }}{{ s.source_title ? ` – ${s.source_title}` : '' }} · {{ fmtSize(s.size) }}</span>
            </button>
          </StateView>
        </div>

        <div class="field-group"><label for="cr-title">Tiêu đề *</label><NInput v-model:value="title" :maxlength="300" :input-props="{ id: 'cr-title' }" /></div>
        <div class="field-group">
          <label>Thứ tự ký</label>
          <NRadioGroup v-model:value="order"><NRadio value="sequential">Tuần tự</NRadio><NRadio value="parallel">Song song</NRadio></NRadioGroup>
        </div>

        <div class="field-group">
          <label>Người ký / xác nhận *</label>
          <div v-for="(s, i) in signers" :key="s.key" class="cr-signer" :style="{ borderLeftColor: s.color }">
            <UserSelect :model-value="s.user_id" :exclude-ids="signers.filter((x) => x !== s).map((x) => x.user_id).filter(Boolean)" :only-ids="s.role === 'number' ? numberUsers : null" :placeholder="s.role === 'number' ? 'Chọn văn thư...' : 'Chọn người...'" @update:model-value="(v) => (s.user_id = v)" />
            <div class="cr-row">
              <NSelect :value="s.role" :options="roleOptsFor(s)" size="small" :consistent-menu-width="false" style="width: 150px" aria-label="Vai trò" @update:value="(v) => setRole(s, v)" />
              <span class="faint">{{ s.role === 'approve' ? 'không đặt chữ ký' : s.role === 'number' ? numberHint(s) : s.placements.length ? `${s.placements.length} vị trí` : 'chưa đặt vị trí' }}</span>
              <span class="cr-spacer" />
              <BaseButton variant="ghost" size="sm" :disabled="i === 0" aria-label="Lên" @click="move(i, -1)"><AppIcon name="arrowUp" :size="14" /></BaseButton>
              <BaseButton variant="ghost" size="sm" :disabled="i === signers.length - 1" aria-label="Xuống" @click="move(i, 1)"><AppIcon name="arrowDown" :size="14" /></BaseButton>
              <BaseButton variant="ghost" size="sm" aria-label="Bỏ người này" @click="signers.splice(i, 1)"><AppIcon name="x" :size="14" /></BaseButton>
            </div>
          </div>
          <BaseButton variant="secondary" size="sm" :disabled="signers.length >= 30" @click="addSigner()">Thêm người</BaseButton>
        </div>

        <div class="field-group"><label>Người theo dõi</label><UserSelect v-model="watchers" multiple /></div>
        <div class="field-group"><label>Hạn ký</label><NDatePicker v-model:formatted-value="due" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" /></div>
        <div class="field-group">
          <label>Thời hạn mỗi lượt (giờ làm việc)</label>
          <NInputNumber v-model:value="slaHours" :min="1" :max="720" clearable :placeholder="`Theo thiết lập chung: ${cfg?.slaHours ?? '—'}`" />
        </div>
        <div v-if="cfg?.providers?.length" class="field-group">
          <label>Hình thức ký</label>
          <NSelect v-model:value="provider" :options="cfg.providers.map((p) => ({ value: p.code, label: p.configured ? p.name : `${p.name} (chưa cấu hình)`, disabled: !p.configured }))" />
        </div>
        <div class="field-group"><label>Nội dung trình</label><NInput v-model:value="description" type="textarea" :rows="3" :maxlength="5000" /></div>
      </div>
    </div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="uploading" @click="submit(false)">Trình ký</BaseButton>
    </template>
  </BaseModal>
  <ConfirmModal :open="!!unplaced" title="Chưa đặt vị trí chữ ký" :message="`${unplaced} chưa được đặt vị trí. Hệ thống sẽ tự đặt ở cuối trang cuối. Tiếp tục trình ký?`" ok-text="Tiếp tục" :loading="saving" @close="unplaced = ''" @confirm="submit(true)" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NDatePicker, NInput, NInputNumber, NRadio, NRadioGroup, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { esignApi } from '@/api/esign';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtSize } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import PdfViewer from './PdfViewer.vue';
import { BOX_SIZE, NUMBER_DATE_BOX, ROLES, SIGNER_COLORS } from './constants';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null },
  // { file_id, file_name, title, source_type, source_id, replaces: {id, code}, signers: [{user_id, role}],
  //   lockFile: không cho đổi tệp, files: [{value, label}] = chỉ chọn trong các tệp này }
  preset: { type: Object, default: null },
  // Phân hệ gọi có tuyến trình ký riêng (đề xuất, quy trình) truyền hàm gửi của mình; bỏ trống = POST /api/esign.
  submitWith: { type: Function, default: null }
});
const emit = defineEmits(['close', 'created']);
const toast = useToastStore();
const dir = useDirectoryStore();
// Nhúng từ phân hệ khác thì không có sẵn meta, hộp thoại tự tải.
const ownMeta = ref(null);
const cfg = computed(() => props.meta || ownMeta.value);

const fileId = ref(null);
const fileName = ref('');
const source = ref(null);
const replaces = ref(null);
const title = ref('');
const order = ref('sequential');
const signers = ref([]);
const watchers = ref([]);
const due = ref(null);
const slaHours = ref(null);
const provider = ref('internal');
const description = ref('');
const curKey = ref(null);
const uploading = ref(false);
const saving = ref(false);
const unplaced = ref('');
const pickerOpen = ref(false);
const group = ref('');
const sources = ref([]);
const srcLoading = ref(false);
const srcError = ref('');
let seq = 0;

// "Cấp số, ngày ban hành" chỉ giao được cho văn thư (meta.numberUsers) và chỉ một người mỗi hồ sơ.
const numberUsers = computed(() => cfg.value?.numberUsers || []);
const canNumber = computed(() => numberUsers.value.length > 0);
const roleKeys = computed(() => ['sign', 'initial', 'approve', ...(canNumber.value ? ['number'] : [])]);
const roleOptsFor = (s) => roleKeys.value.map((k) => ({ value: k, label: ROLES[k].label, disabled: k === 'number' && signers.value.some((x) => x !== s && x.role === 'number') }));
const groupOpts = [{ value: '', label: 'Mọi nguồn' }, { value: 'request', label: 'Đề xuất' }, { value: 'workflow', label: 'Quy trình' }, { value: 'docs', label: 'Văn bản' }];
const placeable = computed(() => signers.value.filter((s) => s.role !== 'approve'));
const nameOf = (s) => (s.user_id ? dir.userName(s.user_id) : '(chưa chọn người)');
const curOptions = computed(() => placeable.value.map((s) => ({ value: s.key, label: `${ROLES[s.role].label} – ${nameOf(s)} (${s.placements.length} vị trí)` })));
const boxes = computed(() => placeable.value.flatMap((s) => s.placements.map((p, i) => ({ ...p, key: `${s.key}:${i}`, color: s.color, solid: s.key === curKey.value, removable: true, label: s.role === 'number' ? (i === 0 ? 'Ô Số' : 'Ô Ngày ban hành') : `${ROLES[s.role].label}: ${nameOf(s)}` }))));
const numberHint = (s) => ['chưa đặt: hệ thống đặt ô Số, ô Ngày ở đầu trang 1', 'đã đặt ô Số, bấm tiếp để đặt ô Ngày', 'đã đặt ô Số và ô Ngày'][s.placements.length];
const srcState = computed(() => (srcLoading.value ? 'loading' : srcError.value ? 'error' : sources.value.length ? 'ready' : 'empty'));

watch(placeable, (list) => {
  if (!list.some((s) => s.key === curKey.value)) curKey.value = list[0]?.key ?? null;
});

function addSigner(uid = null, role = 'sign') {
  seq += 1;
  const s = { key: `s${seq}`, user_id: uid, role, placements: [], color: SIGNER_COLORS[(seq - 1) % SIGNER_COLORS.length] };
  signers.value.push(s);
  if (role !== 'approve') curKey.value = s.key;
}

watch(() => props.open, (v) => {
  if (!v) return;
  dir.load();
  const p = props.preset || {};
  fileId.value = p.file_id ? Number(p.file_id) : null;
  fileName.value = p.file_name || '';
  source.value = p.source_type && p.source_id ? { type: p.source_type, id: Number(p.source_id) } : null;
  replaces.value = p.replaces || null;
  title.value = p.title || '';
  order.value = 'sequential';
  signers.value = [];
  (p.signers?.length ? p.signers : [{}]).forEach((s) => addSigner(s.user_id || null, roleKeys.value.includes(s.role) ? s.role : 'sign'));
  curKey.value = placeable.value[0]?.key ?? null;
  watchers.value = [];
  due.value = null;
  slaHours.value = null;
  provider.value = 'internal';
  description.value = '';
  unplaced.value = '';
  pickerOpen.value = false;
  if (!props.meta && !ownMeta.value) esignApi.meta().then((m) => { ownMeta.value = m; }).catch((e) => toast.push(e.message, 'danger'));
}, { immediate: true }); // liên kết sâu ?new=1 có thể mở hộp thoại ngay lúc component được gắn

function setFile(id, name, src, suggested) {
  fileId.value = id;
  fileName.value = name;
  source.value = src;
  signers.value.forEach((s) => { s.placements = []; });
  if (!title.value.trim()) title.value = String(suggested || name || '').replace(/\.pdf$/i, '').slice(0, 300);
}
function chooseFile(id) {
  setFile(id, props.preset.files.find((f) => f.value === id)?.label || '', source.value, '');
}
async function onUpload(e) {
  const f = e.target.files?.[0];
  if (!f) return;
  const input = e.target;
  if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') {
    input.value = '';
    return toast.push('Chỉ chọn tệp PDF', 'warn');
  }
  const max = cfg.value?.uploadMaxMb;
  if (max && f.size > max * 1024 * 1024) {
    input.value = '';
    return toast.push(`Tệp vượt quá ${max} MB`, 'warn');
  }
  uploading.value = true;
  try {
    const [res] = await api.upload([f]);
    setFile(res.id, res.original_name || f.name, null);
  } catch (err) {
    toast.push(err.message, 'danger');
  } finally {
    uploading.value = false;
    input.value = '';
  }
}
function togglePicker() {
  pickerOpen.value = !pickerOpen.value;
  if (pickerOpen.value) loadSources();
}
async function loadSources() {
  srcLoading.value = true;
  srcError.value = '';
  try { sources.value = await esignApi.sourceFiles({ group: group.value }); } catch (e) { srcError.value = e.message; } finally { srcLoading.value = false; }
}
function pickSource(s) {
  setFile(s.id, s.original_name, { type: s.source_type, id: s.source_id }, s.source_title);
  pickerOpen.value = false;
}
function setRole(s, role) {
  const wasNumber = s.role === 'number';
  s.role = role;
  if (role === 'number' && s.user_id && !numberUsers.value.includes(s.user_id)) s.user_id = null;
  if (role === 'approve' || role === 'number' || wasNumber) s.placements = [];
  else s.placements = s.placements.map((p) => {
    const b = BOX_SIZE[role];
    return { ...p, ...b, x: Math.min(p.x, 1 - b.w), y: Math.min(p.y, 1 - b.h) };
  });
}
function move(i, d) {
  const list = signers.value;
  [list[i], list[i + d]] = [list[i + d], list[i]];
}
function place({ page, rx, ry }) {
  const s = signers.value.find((x) => x.key === curKey.value);
  if (!s || s.role === 'approve') return toast.push('Thêm người ký (Ký / Ký nháy) trước khi đặt vị trí', 'warn');
  if (s.role === 'number' && s.placements.length >= 2) return toast.push('Bước cấp số chỉ có ô Số và ô Ngày ban hành', 'warn');
  if (s.placements.length >= 50) return toast.push('Tối đa 50 vị trí cho mỗi người', 'warn');
  const { w, h } = s.role === 'number' && s.placements.length === 1 ? NUMBER_DATE_BOX : BOX_SIZE[s.role];
  const clamp = (v, max) => +Math.max(0, Math.min(max, v)).toFixed(4);
  s.placements.push({ page, x: clamp(rx - w / 2, 1 - w), y: clamp(ry - h / 2, 1 - h), w, h });
}
function removeBox(key) {
  const [k, i] = key.split(':');
  signers.value.find((x) => x.key === k)?.placements.splice(Number(i), 1);
}

function close() {
  if (!saving.value) emit('close');
}
async function submit(confirmed) {
  if (saving.value) return;
  if (!fileId.value) return toast.push('Vui lòng chọn tệp PDF', 'warn');
  if (!title.value.trim()) return toast.push('Vui lòng nhập tiêu đề', 'warn');
  if (!signers.value.some((s) => s.role === 'sign')) return toast.push('Cần ít nhất một người có vai trò Ký.', 'warn');
  const list = signers.value;
  if (!list.length || list.some((s) => !s.user_id)) return toast.push('Chọn người cho mọi dòng người ký, hoặc bỏ dòng trống', 'warn');
  const missing = list.filter((s) => (s.role === 'sign' || s.role === 'initial') && !s.placements.length);
  if (!confirmed && missing.length) {
    unplaced.value = missing.map(nameOf).join(', ');
    return;
  }
  saving.value = true;
  try {
    const r = await (props.submitWith || esignApi.create)({
      file_id: fileId.value,
      title: title.value.trim(),
      description: description.value.trim() || null,
      sign_order: order.value,
      signers: list.map((s) => ({ user_id: s.user_id, role: s.role, placements: s.placements })),
      watchers: watchers.value,
      due_date: due.value || null,
      source_type: source.value?.type || null,
      source_id: source.value?.id || null,
      sla_hours: slaHours.value,
      provider: provider.value,
      replaces_id: replaces.value?.id || null
    });
    toast.push(`Đã trình ký — mã hồ sơ ${r?.code || ''}`, 'ok');
    emit('created', r);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
    unplaced.value = '';
  }
}
</script>

<style scoped>
.cr-top { margin-top: 0; }
.cr-note { color: var(--warn); font-size: 13px; }
.cr-err { color: var(--danger); font-size: 13px; }
.cr-grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 16px; }
.cr-view { min-width: 0; }
.cr-cur, .cr-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.cr-cur { margin-bottom: 8px; }
.cr-empty { border: 1px dashed var(--border-strong); border-radius: var(--r); padding: 60px 12px; text-align: center; }
.cr-form { max-height: 74vh; overflow: auto; padding-right: 4px; min-width: 0; }
.cr-file { display: flex; flex-direction: column; margin-bottom: 6px; overflow-wrap: anywhere; }
.cr-upload { display: inline-flex; align-items: center; padding: 4px 12px; border: 1px solid var(--border-strong); border-radius: var(--r-sm); cursor: pointer; font-size: 13px; position: relative; }
.cr-upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
.cr-upload:focus-within { outline: 2px solid var(--accent); }
.cr-picker { border: 1px solid var(--border); border-radius: var(--r); padding: 8px; margin-bottom: 12px; max-height: 260px; overflow: auto; }
.cr-src { display: flex; flex-direction: column; width: 100%; text-align: left; background: transparent; border: 0; border-bottom: 1px solid var(--border); padding: 7px 4px; cursor: pointer; overflow-wrap: anywhere; }
.cr-signer { border: 1px solid var(--border); border-left-width: 4px; border-radius: var(--r-sm); padding: 8px; margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px; }
.cr-spacer { flex: 1; }
@media (max-width: 900px) {
  .cr-grid { grid-template-columns: 1fr; }
  .cr-form { order: -1; max-height: none; }
}
</style>
