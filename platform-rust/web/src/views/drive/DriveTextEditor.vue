<template>
  <div>
    <PageHeader :title="file?.name || 'Tệp văn bản'" :subtitle="meta?.location || ''">
      <template #actions>
        <BaseButton variant="ghost" @click="tryClose"><AppIcon name="arrowLeft" :size="15" /><span>Quay lại</span></BaseButton>
        <BaseButton v-if="isCsv" variant="secondary" @click="showCsv"><AppIcon name="table" :size="15" /><span>Xem dạng bảng</span></BaseButton>
        <BaseButton v-if="meta?.current_file_id" variant="secondary" @click="download"><AppIcon name="download" :size="15" /><span>Tải xuống</span></BaseButton>
        <BaseButton v-if="file?.can_edit" :disabled="ro || !dirty" :loading="saving" @click="askSave"><AppIcon name="save" :size="15" /><span>Lưu (Ctrl+S)</span></BaseButton>
      </template>
    </PageHeader>

    <StateView :state="state" :message="loadError" @retry="load">
      <div class="drv-status faint" role="status">
        <span v-if="ro">Chỉ đọc · phiên bản {{ version }}</span>
        <span v-else-if="dirty">Có thay đổi chưa lưu</span>
        <span v-else>Đã lưu · phiên bản {{ version }}</span>
      </div>
      <div v-if="!banner && ro && file?.lock && !file.lock.mine" class="drv-banner">
        <AppIcon name="lock" :size="15" />
        <span>{{ file.lock.user_name }} đang giữ khóa sửa đến {{ fmtDateTime(file.lock.expires_at) }}.</span>
      </div>
      <p v-if="file?.can_edit && file.lock_minutes" class="faint">Khóa sửa tự hết hạn sau {{ file.lock_minutes }} phút không thao tác.</p>
      <div v-if="banner" class="drv-banner">
        <AppIcon name="lock" :size="15" />
        <span>{{ banner }}</span>
        <BaseButton variant="secondary" size="sm" @click="tryLock">Thử sửa lại</BaseButton>
      </div>
      <textarea
        v-model="text"
        class="drv-text"
        spellcheck="false"
        :readonly="ro"
        aria-label="Nội dung tệp"
        @input="dirty = true"
        @keydown.ctrl.s.prevent="askSave"
        @keydown.meta.s.prevent="askSave"
      />
      <p class="faint">Mỗi lần lưu tạo một phiên bản mới (xem, khôi phục trong chi tiết tệp). Tệp {{ isCsv ? 'CSV dùng dấu phẩy hoặc chấm phẩy phân cách cột' : 'văn bản thuần, mã UTF-8' }}.</p>
    </StateView>

    <ConfirmModal
      :open="saveOpen"
      title="Lưu phiên bản mới"
      reason-mode="optional"
      reason-label="Ghi chú thay đổi"
      ok-text="Lưu"
      :loading="saving"
      @close="saveOpen = false"
      @confirm="save"
    />
    <ConfirmModal
      :open="leaveOpen"
      title="Rời trang khi chưa lưu"
      message="Thay đổi chưa lưu sẽ bị mất."
      ok-text="Rời trang"
      danger
      @close="leaveOpen = false"
      @confirm="$emit('close')"
    />
    <BaseModal :open="!!csv" :title="`Xem dạng bảng: ${file?.name || ''}`" width="900px" @close="csv = null">
      <div v-if="csv && csv.length" class="drv-scroll">
        <table class="drv-table">
          <tbody>
            <tr v-for="(r, i) in csv" :key="i">
              <component :is="i === 0 ? 'th' : 'td'" v-for="(c, j) in r" :key="j">{{ c }}</component>
            </tr>
          </tbody>
        </table>
        <div v-if="csv.length >= 500" class="faint">Chỉ hiển thị 500 dòng đầu</div>
      </div>
      <div v-else class="faint">Tệp trống</div>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { driveApi } from '@/api/drive';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { fmtDateTime } from '@/utils/format';
import { fileUrl, parseCsv, triggerDownload } from './driveUtils';
import { sendKeepalive, useSoftLock } from './useSoftLock';

const props = defineProps({ fileId: { type: Number, required: true } });
const emit = defineEmits(['close']);
const toast = useToastStore();
const id = props.fileId;

const file = ref(null);
const meta = ref(null);
const state = ref('loading');
const loadError = ref('');
const text = ref('');
const version = ref(1);
const ro = ref(true);
const dirty = ref(false);
const saving = ref(false);
const banner = ref('');
const saveOpen = ref(false);
const leaveOpen = ref(false);
const csv = ref(null);
const isCsv = computed(() => /\.csv$/i.test(file.value?.name || ''));

const lock = useSoftLock(id, {
  isDirty: () => dirty.value,
  onLost: (e) => {
    ro.value = true;
    banner.value = e.message;
  },
  onLeave: (keepalive) => {
    if (keepalive) sendKeepalive('POST', `/api/drive/files/${id}/unlock`);
    else driveApi.unlock(id).catch(() => {});
  }
});

function apply(f) {
  file.value = f;
  text.value = f.text;
  version.value = f.version;
  dirty.value = false;
}

async function load() {
  state.value = 'loading';
  try {
    const [f, m] = await Promise.all([driveApi.text(id), driveApi.file(id).catch(() => null)]);
    meta.value = m;
    apply(f);
    state.value = 'ready';
    await tryLock();
  } catch (e) {
    loadError.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
  }
}
onMounted(load);

async function tryLock() {
  if (!file.value?.can_edit) return;
  try {
    if (!(await lock.acquire())) return;
    // Có phiên bản mới hơn và chưa sửa gì → nạp lại trước khi cho sửa
    if (!dirty.value) apply(await driveApi.text(id));
    banner.value = '';
    ro.value = false;
  } catch (e) {
    ro.value = true;
    banner.value = e.message;
  }
}

function askSave() {
  if (!ro.value && dirty.value) saveOpen.value = true;
}

async function save(note) {
  saving.value = true;
  try {
    const r = await driveApi.saveText(id, { text: text.value, note, bom: file.value.bom, version: version.value });
    version.value = r.version;
    dirty.value = false;
    saveOpen.value = false;
    toast.push(`Đã lưu phiên bản ${r.version}`, 'ok');
    meta.value = await driveApi.file(id).catch(() => meta.value);
  } catch (e) {
    saveOpen.value = false;
    toast.push(e.message, 'danger', 6000);
  } finally {
    saving.value = false;
  }
}

function tryClose() {
  if (dirty.value) leaveOpen.value = true;
  else emit('close');
}
function showCsv() {
  csv.value = parseCsv(text.value).slice(0, 500);
}
function download() {
  triggerDownload(fileUrl(meta.value.current_file_id));
}
</script>

<style scoped>
.drv-status { min-height: 24px; margin-bottom: 8px; }
.drv-banner { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; border: 1px solid #d98b1f; border-radius: 10px; padding: 9px 12px; margin-bottom: 10px; font-size: 13.5px; }
.drv-text { width: 100%; min-height: 60vh; box-sizing: border-box; padding: 14px; border: 1px solid var(--border); border-radius: 10px; background: transparent; color: var(--ink); font: 13.5px/1.5 ui-monospace, Consolas, monospace; resize: vertical; }
.drv-scroll { max-height: 65vh; overflow: auto; }
.drv-table { border-collapse: collapse; font-size: 13px; width: 100%; }
.drv-table th, .drv-table td { border: 1px solid var(--border); padding: 4px 8px; text-align: left; }
</style>
