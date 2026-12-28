<template>
  <div class="mt-stack">
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="data" class="mt-stack">
        <div v-if="data.can_manage" class="mt-card mt-stack">
          <h4 class="mt-h">Thêm mẫu Word</h4>
          <div class="mt-row">
            <NSelect v-model:value="f.doc_type" :options="optionsOf(data.doc_types)" class="mt-sel" placeholder="Loại văn bản" />
            <NSelect v-model:value="f.meeting_kind" :options="optionsOf(data.kinds)" class="mt-sel" clearable placeholder="Mọi loại họp" />
            <NInput v-model:value="f.name" class="mt-sel" maxlength="200" placeholder="Tên mẫu" />
            <input ref="fileInput" type="file" accept=".docx" aria-label="Tệp mẫu .docx" @change="(e) => (file = e.target.files[0] || null)" />
            <BaseButton size="sm" :loading="busy" :disabled="!f.doc_type || !f.name.trim() || !file" @click="upload">Tải lên</BaseButton>
          </div>
        </div>

        <details class="mt-card">
          <summary>Bảng tra biến dùng trong mẫu Word</summary>
          <p v-pre class="faint">Biến đơn đặt trong {{ }}; danh sách lặp đặt gọn trong một dòng bảng, mở bằng {{#tên}} và đóng bằng {{/tên}}.</p>
          <div v-for="g in groups" :key="g.label">
            <h4 class="mt-h">{{ g.label }}</h4>
            <div class="mt-row">
              <button v-for="c in g.codes" :key="c" type="button" class="tp-code" :aria-label="`Sao chép ${c}`" @click="copy(c)">{{ c }}</button>
            </div>
          </div>
          <p class="faint">Bấm vào mã để sao chép.</p>
        </details>

        <p v-if="!data.rows.length" class="faint">Chưa có mẫu nào.</p>
        <div v-for="t in data.rows" :key="t.id" class="mt-card mt-between">
          <div>
            <div class="mt-title-cell">{{ t.name }}</div>
            <div class="faint">{{ data.doc_types[t.doc_type] }} · {{ data.kinds[t.meeting_kind] || 'Mọi loại họp' }} · {{ t.original_name }} · {{ t.created_by_name }}</div>
          </div>
          <div class="mt-row">
            <BaseButton v-if="t.file_id" variant="ghost" size="sm" @click="download(t)">Tải về</BaseButton>
            <BaseButton v-if="data.can_manage" variant="danger" size="sm" @click="remove(t)">Xóa</BaseButton>
          </div>
        </div>
      </div>
    </StateView>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { meetingsApi } from '@/api/meetings';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { copyToClipboard } from '@/utils/format';
import { optionsOf, useAct, useConfirm } from './util';

defineProps({ meta: { type: Object, required: true } });
const { busy, run, toast } = useAct();
const confirm = useConfirm();

const data = ref(null);
const loading = ref(true);
const error = ref('');
const f = reactive({ doc_type: null, meeting_kind: null, name: '' });
const file = ref(null);
const fileInput = ref(null);
// Máy chủ trả tên trần; vòng lặp có dạng "#ten_vong: cột, cột".
const GROUPS = [
  ['Cơ quan và số, ký hiệu', ['co_quan_chu_quan', 'ten_co_quan', 'so_ky_hieu', 'dia_danh_ngay', 'ten_loai', 'trich_yeu']],
  ['Cuộc họp', ['tieu_de', 'loai_cuoc_hop', 'thu', 'ngay', 'thoi_gian', 'gio_bat_dau', 'gio_ket_thuc', 'dia_diem', 'chu_tri', 'chuc_vu_chu_tri', 'thu_ky', 'thanh_phan', 'khach_moi']],
  ['Nội dung', ['noi_dung', 'bien_ban', 'thong_bao', 'so_co_mat', 'vang_mat']],
  ['Chữ ký và nơi nhận', ['tl', 'chuc_vu_ky', 'nguoi_ky', 'noi_nhan']]
];
const wrap = (name) => `{{${name}}}`;
const groups = computed(() => {
  const all = data.value?.placeholders || [];
  const plain = all.filter((p) => !p.startsWith('#'));
  const out = GROUPS.map(([label, names]) => ({ label, codes: names.filter((n) => plain.includes(n)).map(wrap) }));
  const known = GROUPS.flatMap((g) => g[1]);
  out.push({ label: 'Biến khác', codes: plain.filter((n) => !known.includes(n)).map(wrap) });
  for (const p of all.filter((x) => x.startsWith('#'))) {
    const [name, cols = ''] = p.slice(1).split(': ');
    out.push({ label: `Danh sách lặp: ${name}`, codes: [wrap(`#${name}`), ...cols.split(', ').filter(Boolean).map(wrap), wrap(`/${name}`)] });
  }
  return out.filter((g) => g.codes.length);
});
async function copy(code) {
  const ok = await copyToClipboard(code);
  toast.push(ok ? `Đã sao chép ${code}` : 'Không sao chép được.', ok ? 'ok' : 'danger');
}
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : 'ready'));

async function load() {
  error.value = '';
  try {
    data.value = await meetingsApi.templates();
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
async function upload() {
  const res = await run(async () => {
    const up = await api.upload([file.value]);
    const fileId = up?.[0]?.id;
    if (!fileId) throw new Error('Không tải được tệp mẫu.');
    return meetingsApi.createTemplate({ doc_type: f.doc_type, meeting_kind: f.meeting_kind, name: f.name.trim(), file_id: fileId });
  });
  if (!res) return;
  const n = res?.placeholders?.length;
  toast.push(n !== undefined ? `Đã thêm mẫu (nhận diện ${n} biến).` : 'Đã thêm mẫu.', 'ok');
  f.name = '';
  file.value = null;
  if (fileInput.value) fileInput.value.value = '';
  load();
}
function download(t) { run(() => api.download(`/api/files/${t.file_id}`, t.original_name || 'mau.docx')); }
function remove(t) {
  confirm.ask({ title: 'Xóa mẫu', message: `Xóa mẫu “${t.name}”?`, okText: 'Xóa', danger: true }, async () => {
    const ok = await run(() => meetingsApi.deleteTemplate(t.id), 'Đã xóa mẫu');
    if (ok) load();
    return ok;
  });
}

onMounted(load);
</script>

<style scoped>
.tp-code { border: 1px solid var(--border); border-radius: var(--r-xs); background: var(--surface-2); color: var(--ink); font-family: ui-monospace, Consolas, monospace; font-size: 12px; padding: 4px 8px; }
</style>
