<template>
  <BaseModal :open="open" title="Tạo mẫu chữ ký" width="640px" @close="$emit('close')">
    <div class="field-row">
      <div class="field-group">
        <label for="sg-kind">Loại</label>
        <NSelect v-model:value="kindSel" :options="kindOpts" :input-props="{ id: 'sg-kind' }" />
      </div>
      <div class="field-group">
        <label for="sg-name">Tên mẫu</label>
        <NInput v-model:value="name" :maxlength="100" placeholder="VD: Chữ ký chính" :input-props="{ id: 'sg-name' }" />
      </div>
    </div>
    <NCheckbox v-model:checked="isDefault">Đặt làm mặc định</NCheckbox>
    <div class="sg-modes">
      <BaseButton size="sm" :variant="mode === 'draw' ? 'accent' : 'secondary'" @click="mode = 'draw'">Vẽ chữ ký</BaseButton>
      <BaseButton size="sm" :variant="mode === 'upload' ? 'accent' : 'secondary'" @click="mode = 'upload'">Tải ảnh PNG/JPG</BaseButton>
    </div>
    <div v-show="mode === 'draw'">
      <canvas ref="cv" width="720" height="260" class="sg-canvas" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="up" />
      <div class="sg-tools">
        <span class="faint">Ký vào khung bằng chuột, bút hoặc ngón tay.</span>
        <NSelect v-model:value="ink" :options="inkOpts" size="small" style="width: 120px" aria-label="Màu mực" />
        <NSelect v-model:value="widthPx" :options="widthOpts" size="small" style="width: 115px" aria-label="Độ đậm nét" />
        <BaseButton variant="ghost" size="sm" @click="clear">Vẽ lại</BaseButton>
      </div>
    </div>
    <div v-show="mode === 'upload'">
      <input type="file" accept="image/png,image/jpeg" aria-label="Chọn ảnh chữ ký" @change="onFile" />
      <div style="margin: 8px 0"><NCheckbox v-model:checked="transparent" @update:checked="refresh">Làm trong suốt nền trắng</NCheckbox></div>
      <div class="sg-preview"><img v-if="upload" :src="upload" alt="Xem trước chữ ký" /></div>
    </div>
    <p class="faint">Ảnh chữ ký lưu riêng tư, chỉ bạn xem được; chỉ đóng lên tài liệu khi chính bạn ký và nhập lại mật khẩu.</p>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="save">Lưu chữ ký</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  kind: { type: String, default: 'signature' }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const kindOpts = [{ value: 'signature', label: 'Chữ ký' }, { value: 'initial', label: 'Ký nháy (chữ ký tắt)' }];
const inkOpts = [{ value: '#0b2a8a', label: 'Mực xanh' }, { value: '#111111', label: 'Mực đen' }];
const widthOpts = [{ value: 2, label: 'Nét mảnh' }, { value: 3, label: 'Nét vừa' }, { value: 5, label: 'Nét đậm' }];
const kindSel = ref('signature');
const name = ref('');
const isDefault = ref(true);
const mode = ref('draw');
const ink = ref('#0b2a8a');
const widthPx = ref(3);
const cv = ref(null);
const upload = ref('');
const transparent = ref(true);
const saving = ref(false);
let raw = '';
let last = null;
let dirty = false;

watch(() => props.open, async (v) => {
  if (!v) return;
  kindSel.value = props.kind;
  name.value = '';
  isDefault.value = true;
  mode.value = 'draw';
  upload.value = '';
  raw = '';
  dirty = false;
  await nextTick();
  clear();
});

function pos(e) {
  const r = cv.value.getBoundingClientRect();
  return { x: ((e.clientX - r.left) * cv.value.width) / r.width, y: ((e.clientY - r.top) * cv.value.height) / r.height };
}
function stroke(a, b) {
  const g = cv.value.getContext('2d');
  g.strokeStyle = ink.value;
  g.lineWidth = widthPx.value;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
  dirty = true;
}
function down(e) {
  cv.value.setPointerCapture(e.pointerId);
  last = pos(e);
  stroke(last, { x: last.x + 0.1, y: last.y });
}
function move(e) {
  if (!last) return;
  const p = pos(e);
  stroke(last, p);
  last = p;
}
function up() { last = null; }
function clear() {
  cv.value?.getContext('2d').clearRect(0, 0, cv.value.width, cv.value.height);
  dirty = false;
}

/** Cắt sát vùng có nét (pixel không trong suốt), chừa lề nhỏ. */
function crop(canvas) {
  const { width: w, height: h } = canvas;
  const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 8) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0) return '';
  x0 = Math.max(0, x0 - 8); y0 = Math.max(0, y0 - 8); x1 = Math.min(w - 1, x1 + 8); y1 = Math.min(h - 1, y1 + 8);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
function toPng(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      if (!transparent.value) return resolve(c.toDataURL('image/png'));
      const d = g.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) {
        if (d.data[i] > 225 && d.data[i + 1] > 225 && d.data[i + 2] > 225) d.data[i + 3] = 0;
      }
      g.putImageData(d, 0, 0);
      return resolve(crop(c) || c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Không đọc được ảnh'));
    img.src = dataUrl;
  });
}
async function refresh() {
  if (!raw) return;
  try { upload.value = await toPng(raw); } catch (e) { toast.push(e.message, 'danger'); }
}
function onFile(e) {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  if (!/^image\/(png|jpeg)$/.test(f.type)) return toast.push('Chỉ chọn ảnh PNG hoặc JPG', 'warn');
  if (f.size > 5 * 1024 * 1024) return toast.push('Ảnh quá lớn (tối đa 5 MB)', 'warn');
  const reader = new FileReader();
  reader.onload = () => { raw = String(reader.result); refresh(); };
  reader.readAsDataURL(f);
}

async function save() {
  const data = mode.value === 'draw' ? (dirty ? crop(cv.value) : '') : upload.value;
  if (!data) return toast.push(mode.value === 'draw' ? 'Vui lòng vẽ chữ ký vào khung' : 'Vui lòng chọn ảnh chữ ký', 'warn');
  saving.value = true;
  try {
    const r = await esignApi.createSignature({ kind: kindSel.value, name: name.value.trim(), data_url: data, is_default: isDefault.value });
    toast.push('Đã lưu mẫu chữ ký', 'ok');
    emit('saved', r);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.sg-modes { display: flex; gap: 8px; margin: 12px 0; flex-wrap: wrap; }
.sg-canvas { width: 100%; height: auto; background: #fff; border: 1px dashed var(--border-strong); border-radius: var(--r); touch-action: none; cursor: crosshair; }
.sg-tools { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: space-between; margin-top: 6px; }
.sg-preview { min-height: 90px; display: flex; align-items: center; justify-content: center; background: #fff; border: 1px solid var(--border); border-radius: var(--r); }
.sg-preview img { max-width: 100%; max-height: 120px; }
</style>
