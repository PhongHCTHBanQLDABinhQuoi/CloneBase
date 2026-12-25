<template>
  <div>
    <PageHeader :title="doc?.name || 'Tài liệu soạn thảo'" :subtitle="doc?.location || ''">
      <template #actions>
        <BaseButton variant="ghost" @click="$emit('close')"><AppIcon name="arrowLeft" :size="15" /><span>Quay lại</span></BaseButton>
        <template v-if="doc">
          <BaseButton v-if="canEdit" variant="secondary" @click="renameOpen = true">Đổi tên</BaseButton>
          <BaseButton variant="secondary" @click="openVersions"><AppIcon name="history" :size="15" /><span>Phiên bản</span></BaseButton>
          <BaseButton v-if="canEdit && !ro" variant="secondary" @click="snapOpen = true"><AppIcon name="save" :size="15" /><span>Lưu phiên bản</span></BaseButton>
          <BaseButton variant="ghost" @click="toggleFav"><AppIcon name="star" :size="15" /><span>{{ doc.favorite ? 'Bỏ yêu thích' : 'Yêu thích' }}</span></BaseButton>
          <BaseButton variant="ghost" @click="copyLink"><AppIcon name="link" :size="15" /><span>Liên kết</span></BaseButton>
          <BaseButton variant="ghost" @click="copyText"><AppIcon name="copy" :size="15" /><span>Chép văn bản</span></BaseButton>
          <BaseButton variant="secondary" @click="print"><AppIcon name="printer" :size="15" /><span>In</span></BaseButton>
          <NDropdown trigger="click" :options="exportOptions" @select="exportWord">
            <BaseButton><AppIcon name="download" :size="15" /><span>Xuất Word</span></BaseButton>
          </NDropdown>
        </template>
      </template>
    </PageHeader>

    <nav v-if="doc?.folder_link" class="drv-back" aria-label="Thư mục chứa">
      <RouterLink :to="doc.folder_link">Tài liệu › {{ doc.location || 'Thư mục chứa' }}</RouterLink>
    </nav>

    <StateView :state="state" :message="loadError" @retry="load">
      <div class="drv-status" role="status">
        <span v-if="saveError" class="drv-err">{{ saveError }}</span>
        <span v-else-if="ro" class="faint">{{ canEdit ? 'Chỉ đọc' : 'Bạn có quyền xem' }} · phiên bản {{ version }}<template v-if="savedAt"> · lưu lần cuối {{ fmtDateTime(savedAt) }}</template></span>
        <span v-else-if="saving" class="faint">Đang lưu...</span>
        <span v-else-if="dirty" class="faint">Có thay đổi chưa lưu</span>
        <span v-else class="faint">Đã lưu {{ hhmm(savedAt) }}</span>
        <BaseButton v-if="saveError && dirty && !ro" variant="secondary" size="sm" @click="save">Lưu lại</BaseButton>
      </div>
      <div v-if="banner" class="drv-banner">
        <AppIcon name="lock" :size="15" />
        <span>{{ banner }} Bạn đang xem ở chế độ chỉ đọc.</span>
        <BaseButton variant="secondary" size="sm" @click="retry">Thử sửa lại</BaseButton>
      </div>

      <div class="drv-editor">
        <div v-if="!ro" class="drv-toolbar" role="toolbar" aria-label="Định dạng văn bản">
          <select aria-label="Kiểu đoạn" @change="onBlock">
            <option value="">Kiểu đoạn</option>
            <option value="p">Đoạn văn</option>
            <option value="h1">Tiêu đề 1</option>
            <option value="h2">Tiêu đề 2</option>
            <option value="h3">Tiêu đề 3</option>
            <option value="h4">Tiêu đề 4</option>
            <option value="blockquote">Trích dẫn</option>
            <option value="pre">Mã / định dạng sẵn</option>
          </select>
          <button v-for="b in TOOLS" :key="b.cmd" type="button" :title="b.title" @mousedown.prevent="exec(b.cmd)">{{ b.label }}</button>
          <button type="button" title="Chèn bảng" @mousedown.prevent="openInsert('table')">Bảng</button>
          <button type="button" title="Chèn liên kết" @mousedown.prevent="openInsert('link')">Liên kết</button>
          <button type="button" title="Bỏ liên kết đang chọn" @mousedown.prevent="exec('unlink')">Bỏ liên kết</button>
        </div>
        <div
          ref="body"
          class="drv-doc"
          :contenteditable="!ro"
          spellcheck="true"
          @input="onInput"
          @keyup="saveSelection"
          @mouseup="saveSelection"
          @blur="saveSelection"
          @paste="onPaste"
          @drop="onDrop"
          @click="onClick"
        />
      </div>
      <p class="faint">
        Nội dung được tự lưu sau mỗi lần sửa. Liên kết mở bằng Ctrl + nhấp chuột khi đang sửa.
        Khi bạn đang sửa, người khác chỉ xem được (khóa tự hết hạn sau {{ doc?.lock_minutes }} phút không thao tác).
      </p>
    </StateView>

    <BaseModal :open="insert === 'table'" title="Chèn bảng" width="380px" @close="insert = null">
      <div class="field-group"><label>Số dòng</label><NInputNumber v-model:value="tableRows" :min="1" :max="50" /></div>
      <div class="field-group"><label>Số cột</label><NInputNumber v-model:value="tableCols" :min="1" :max="12" /></div>
      <NCheckbox v-model:checked="tableHead">Dòng đầu là tiêu đề cột</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="insert = null">Hủy</BaseButton>
        <BaseButton @click="insertTable">Chèn</BaseButton>
      </template>
    </BaseModal>

    <DriveNameModal
      :open="insert === 'link'"
      title="Chèn liên kết"
      label="Địa chỉ (https://..., mailto:..., hoặc đường dẫn nội bộ bắt đầu bằng /)"
      placeholder="https://"
      ok-text="Chèn"
      :maxlength="2000"
      @close="insert = null"
      @confirm="insertLink"
    />
    <DriveNameModal :open="renameOpen" title="Đổi tên tài liệu" label="Tên mới" :initial="doc?.name || ''" @close="renameOpen = false" @confirm="rename" />
    <ConfirmModal
      :open="snapOpen"
      title="Lưu phiên bản"
      reason-mode="optional"
      reason-label="Ghi chú phiên bản"
      reason-placeholder="VD: Bản trình Giám đốc lần 1"
      ok-text="Lưu phiên bản"
      @close="snapOpen = false"
      @confirm="snapshot"
    />
    <ConfirmModal
      :open="discardOpen"
      title="Bỏ thay đổi chưa lưu"
      message="Thử sửa lại sẽ nạp bản mới nhất từ máy chủ và thay thế phần bạn chưa lưu. Hãy chép lại nội dung cần giữ trước khi tiếp tục."
      ok-text="Nạp bản mới"
      danger
      @close="discardOpen = false"
      @confirm="discardAndRetry"
    />

    <BaseModal :open="versionsOpen" title="Lịch sử phiên bản" width="680px" @close="versionsOpen = false">
      <StateView :state="versionsState" icon="history" :title="versionsState === 'empty' ? 'Chưa có phiên bản' : ''" :message="versionsError" @retry="openVersions">
        <div v-for="(v, i) in versions" :key="v.id" class="drv-ver">
          <StatusChip :tone="i === 0 ? 'done' : 'todo'">v{{ v.version }}</StatusChip>
          <div class="drv-ver-main">
            <div>{{ v.note || 'Phiên bản' }}</div>
            <div class="faint">{{ v.created_by_name || '—' }} · {{ fmtDateTime(v.created_at) }} · {{ fmtSize(v.size) }}</div>
          </div>
          <BaseButton variant="secondary" size="sm" @click="viewVersion(v)">Xem</BaseButton>
          <BaseButton v-if="canEdit && !ro && i > 0" variant="ghost" size="sm" @click="restoring = v">Khôi phục</BaseButton>
        </div>
      </StateView>
    </BaseModal>
    <BaseModal :open="!!preview" :title="preview ? `Phiên bản ${preview.version}, ${preview.created_by_name || ''}` : ''" width="820px" @close="preview = null">
      <!-- nội dung đã qua sanitizeDocHtml (danh sách trắng) -->
      <div v-if="preview" class="drv-doc drv-preview" v-html="preview.html" />
    </BaseModal>
    <ConfirmModal
      :open="!!restoring"
      title="Khôi phục phiên bản"
      message="Khôi phục phiên bản này thành nội dung hiện hành? Nội dung hiện tại vẫn được giữ trong lịch sử."
      ok-text="Khôi phục"
      @close="restoring = null"
      @confirm="restore"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { NCheckbox, NDropdown, NInputNumber } from 'naive-ui';
import { useRouter } from 'vue-router';
import { driveApi } from '@/api/drive';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DriveNameModal from './DriveNameModal.vue';
import { SAFE_HREF, escapeHtml, printDoc, sanitizeDocHtml } from './docHtml';
import { fmtSize, hhmm } from './driveUtils';
import { sendKeepalive, useSoftLock } from './useSoftLock';

const props = defineProps({ fileId: { type: Number, required: true } });
defineEmits(['close']);
const toast = useToastStore();
const router = useRouter();
const id = props.fileId;

const TOOLS = [
  { cmd: 'bold', label: 'B', title: 'Đậm (Ctrl+B)' },
  { cmd: 'italic', label: 'I', title: 'Nghiêng (Ctrl+I)' },
  { cmd: 'underline', label: 'U', title: 'Gạch chân (Ctrl+U)' },
  { cmd: 'strikeThrough', label: 'S', title: 'Gạch ngang' },
  { cmd: 'subscript', label: 'x₂', title: 'Chỉ số dưới' },
  { cmd: 'superscript', label: 'x²', title: 'Chỉ số trên' },
  { cmd: 'insertUnorderedList', label: '• Danh sách', title: 'Danh sách dấu chấm' },
  { cmd: 'insertOrderedList', label: '1. Số', title: 'Danh sách đánh số' },
  { cmd: 'insertHorizontalRule', label: 'Kẻ ngang', title: 'Chèn đường kẻ ngang' },
  { cmd: 'removeFormat', label: 'Xóa định dạng', title: 'Xóa định dạng chữ đang chọn' },
  { cmd: 'undo', label: 'Hoàn tác', title: 'Hoàn tác (Ctrl+Z)' },
  { cmd: 'redo', label: 'Làm lại', title: 'Làm lại (Ctrl+Y)' }
];

const doc = ref(null);
const state = ref('loading');
const loadError = ref('');
const body = ref(null);
const ro = ref(true);
const dirty = ref(false);
const saving = ref(false);
const saveError = ref('');
const banner = ref('');
const savedAt = ref(null);
const version = ref(1);
let rev = 0;
let timer = null;
let inflight = null;

const canEdit = computed(() => !!doc.value?.can?.edit);

const lock = useSoftLock(id, {
  isDirty: () => dirty.value,
  onLost: (e) => toReadOnly(e.message),
  onLeave: leave
});

function setHtml(html) {
  if (body.value) body.value.innerHTML = sanitizeDocHtml(html);
}
const getHtml = () => sanitizeDocHtml(body.value?.innerHTML || '');

function toReadOnly(message) {
  ro.value = true;
  clearTimeout(timer);
  banner.value = message;
}

function applyDoc(d) {
  doc.value = d;
  rev = d.rev;
  savedAt.value = d.saved_at;
  version.value = d.version;
}

async function load() {
  state.value = 'loading';
  try {
    applyDoc(await driveApi.doc(id));
    state.value = 'ready';
    await nextTick();
    setHtml(doc.value.html);
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
      document.execCommand('styleWithCSS', false, false);
    } catch { /* trình duyệt cũ */ }
    await tryLock();
  } catch (e) {
    loadError.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
  }
}
onMounted(load);

async function tryLock() {
  if (!canEdit.value) return;
  try {
    if (!(await lock.acquire())) return;
    // Nạp lại nội dung mới nhất trước khi cho sửa
    const fresh = await driveApi.doc(id);
    if (fresh.rev !== rev || dirty.value) setHtml(fresh.html);
    applyDoc(fresh);
    dirty.value = false;
    saveError.value = '';
    banner.value = '';
    ro.value = false;
  } catch (e) {
    toReadOnly(e.message);
  }
}

const discardOpen = ref(false);
function retry() {
  if (dirty.value) discardOpen.value = true;
  else tryLock();
}
function discardAndRetry() {
  discardOpen.value = false;
  tryLock();
}

function onInput() {
  if (ro.value) return;
  dirty.value = true;
  clearTimeout(timer);
  timer = setTimeout(save, 1500);
}

async function save() {
  clearTimeout(timer);
  if (inflight) await inflight;
  if (ro.value || !dirty.value) return;
  const html = getHtml();
  saving.value = true;
  dirty.value = false;
  inflight = (async () => {
    try {
      const r = await driveApi.saveDoc(id, { html, rev });
      rev = r.rev;
      savedAt.value = r.saved_at;
      if (r.version) version.value = r.version;
      saveError.value = '';
      // Máy chủ làm sạch khác bản gửi: chỉ thay khi không làm nhảy con trỏ
      if (r.sanitized !== undefined && !dirty.value && document.activeElement !== body.value) setHtml(r.sanitized);
    } catch (e) {
      dirty.value = true;
      if (e.status === 409) toReadOnly(e.message);
      else saveError.value = `Chưa lưu được: ${e.message}`;
      if (e.status === 413) toast.push(e.message, 'danger', 8000);
    } finally {
      saving.value = false;
      inflight = null;
    }
  })();
  await inflight;
}

/** Rời trình soạn: lưu nốt (release) hoặc mở khóa. Bản đang bị xung đột (chỉ đọc) thì không ghi đè. */
async function leave(keepalive) {
  clearTimeout(timer);
  const editing = !ro.value;
  const html = editing ? getHtml() : ''; // đọc ngay, trước khi vùng soạn bị gỡ
  let pending = editing && dirty.value ? { html, release: true } : null;
  if (keepalive) {
    if (pending) sendKeepalive('PUT', `/api/drive/docs/${id}/content`, { ...pending, rev });
    else sendKeepalive('POST', `/api/drive/files/${id}/unlock`);
    return;
  }
  try {
    if (inflight) await inflight;
    // Lượt lưu đang chạy bị lỗi thì gửi lại (trừ khi vừa bị xung đột)
    if (!pending && editing && !ro.value && dirty.value) pending = { html, release: true };
    if (pending) await driveApi.saveDoc(id, { ...pending, rev });
    else await driveApi.unlock(id);
  } catch (e) {
    toast.push(`Tài liệu chưa được lưu hết: ${e.message}`, 'danger', 8000);
  }
}

// ── Định dạng ──
let selection = null;
function saveSelection() {
  const s = window.getSelection();
  if (s.rangeCount && body.value?.contains(s.anchorNode)) selection = s.getRangeAt(0).cloneRange();
}
function exec(cmd, val = null) {
  if (ro.value) return;
  body.value.focus();
  if (selection) {
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(selection);
  }
  document.execCommand(cmd, false, val);
  saveSelection();
  onInput();
}
function onBlock(e) {
  if (e.target.value) exec('formatBlock', `<${e.target.value}>`);
  e.target.value = '';
}
function onPaste(e) {
  e.preventDefault();
  if (ro.value) return;
  document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') || '');
  onInput();
}
function onDrop(e) {
  e.preventDefault();
}
function onClick(e) {
  const a = e.target.closest('a[href]');
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute('href');
  if ((ro.value || e.ctrlKey || e.metaKey) && SAFE_HREF.test(href)) window.open(href, '_blank', 'noopener');
}

const insert = ref(null);
const tableRows = ref(3);
const tableCols = ref(3);
const tableHead = ref(true);
function openInsert(kind) {
  saveSelection();
  insert.value = kind;
}
function insertTable() {
  const rows = Math.min(50, Math.max(1, tableRows.value || 1));
  const cols = Math.min(12, Math.max(1, tableCols.value || 1));
  let t = '<table><tbody>';
  for (let i = 0; i < rows; i++) {
    t += '<tr>';
    for (let j = 0; j < cols; j++) t += tableHead.value && i === 0 ? `<th>Cột ${j + 1}</th>` : '<td><br></td>';
    t += '</tr>';
  }
  insert.value = null;
  // chờ hộp thoại đóng rồi mới trả lại con trỏ cho vùng soạn
  setTimeout(() => exec('insertHTML', `${t}</tbody></table><p><br></p>`), 250);
}
function insertLink(url) {
  if (!SAFE_HREF.test(url)) {
    toast.push('Liên kết không hợp lệ. Chỉ chấp nhận http, https, mailto, tel hoặc đường dẫn nội bộ', 'warn');
    return;
  }
  insert.value = null;
  setTimeout(() => {
    if (selection && !selection.collapsed) exec('createLink', url);
    else exec('insertHTML', `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>&nbsp;`);
  }, 250);
}

// ── Thao tác tài liệu ──
const renameOpen = ref(false);
async function rename(name) {
  try {
    await driveApi.updateFile(id, { name });
    doc.value.name = name;
    renameOpen.value = false;
    toast.push('Đã đổi tên', 'ok');
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
async function toggleFav() {
  try {
    const r = await driveApi.favorite('file', id, !doc.value.favorite);
    doc.value.favorite = r.favorite;
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
async function copyLink() {
  const url = new URL(router.resolve({ path: '/drive', query: { doc: id } }).href, window.location.origin).href;
  const ok = await copyToClipboard(url);
  toast.push(ok ? 'Đã sao chép liên kết nội bộ (chỉ người có quyền mới mở được)' : 'Không sao chép được liên kết', ok ? 'ok' : 'danger');
}
async function copyText() {
  await save();
  try {
    const r = await driveApi.docText(id);
    const ok = await copyToClipboard(r.text);
    toast.push(ok ? 'Đã sao chép văn bản thuần' : 'Không sao chép được', ok ? 'ok' : 'danger');
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
function print() {
  if (!printDoc(doc.value.name, getHtml())) toast.push('Trình duyệt đã chặn cửa sổ in. Hãy cho phép cửa sổ bật lên.', 'warn');
}
const exportOptions = [
  { key: 'plain', label: 'Chỉ nội dung' },
  { key: 'title', label: 'Kèm tên tài liệu làm tiêu đề' }
];
async function exportWord(kind) {
  await save();
  try {
    await driveApi.exportDoc(id, doc.value.name, kind === 'title');
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

const snapOpen = ref(false);
async function snapshot(note) {
  snapOpen.value = false;
  await save();
  if (ro.value) return;
  try {
    const r = await driveApi.saveDocVersion(id, note);
    version.value = r.version;
    toast.push(`Đã lưu phiên bản ${r.version}`, 'ok');
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

const versionsOpen = ref(false);
const versions = ref([]);
const versionsState = ref('loading');
const versionsError = ref('');
const preview = ref(null);
const restoring = ref(null);
async function openVersions() {
  versionsOpen.value = true;
  versionsState.value = 'loading';
  try {
    await save();
    versions.value = await driveApi.docVersions(id);
    versionsState.value = versions.value.length ? 'ready' : 'empty';
  } catch (e) {
    versionsError.value = e.message;
    versionsState.value = 'error';
  }
}
async function viewVersion(v) {
  try {
    const r = await driveApi.docVersion(id, v.id);
    preview.value = { ...r, html: sanitizeDocHtml(r.html) };
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
async function restore() {
  const v = restoring.value;
  restoring.value = null;
  await save();
  try {
    const r = await driveApi.restoreDocVersion(id, v.id);
    const fresh = await driveApi.doc(id);
    applyDoc(fresh);
    setHtml(fresh.html);
    dirty.value = false;
    toast.push(`Đã khôi phục (phiên bản ${r.version})`, 'ok');
    await openVersions();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
</script>

<style scoped>
.drv-back { font-size: 13px; margin-bottom: 8px; overflow-wrap: anywhere; }
.drv-status { display: flex; align-items: center; gap: 10px; min-height: 28px; margin-bottom: 8px; font-size: 13px; }
.drv-err { color: var(--danger); }
.drv-banner { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; border: 1px solid #d98b1f; border-radius: 10px; padding: 9px 12px; margin-bottom: 10px; font-size: 13.5px; }
.drv-editor { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
.drv-toolbar { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px; border-bottom: 1px solid var(--border); }
.drv-toolbar button, .drv-toolbar select { border: 1px solid var(--border); background: transparent; color: var(--ink); border-radius: 6px; padding: 4px 9px; font-size: 13px; cursor: pointer; }
.drv-toolbar button:hover { background: var(--accent-soft); }
.drv-toolbar select option { color: #000; }
.drv-doc { min-height: 480px; padding: 24px; line-height: 1.55; overflow-wrap: anywhere; overflow-x: auto; }
.drv-doc:focus-visible { outline: 2px solid var(--focus-outline, var(--accent)); outline-offset: -2px; }
.drv-preview { min-height: 0; max-height: 65vh; overflow: auto; padding: 4px; }
.drv-doc :deep(table) { border-collapse: collapse; width: 100%; margin: 8px 0; }
.drv-doc :deep(td), .drv-doc :deep(th) { border: 1px solid var(--border); padding: 5px 8px; vertical-align: top; }
.drv-doc :deep(blockquote) { margin: 8px 0; padding-left: 12px; border-left: 3px solid var(--border); }
.drv-doc :deep(pre) { white-space: pre-wrap; }
.drv-doc :deep(a) { color: var(--accent-strong); text-decoration: underline; }
.drv-ver { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.drv-ver-main { flex: 1; min-width: 0; font-size: 13.5px; }
</style>
