<template>
  <div ref="host" class="pv">
    <div v-if="loading && !pages.length" class="pv-msg" aria-busy="true">Đang tải tài liệu PDF…</div>
    <div v-if="error" class="pv-msg" role="alert">
      <p>Không hiển thị được bản xem trước: {{ error }}</p>
      <p v-if="placeable" class="faint">Vẫn trình ký được — vị trí chữ ký sẽ được hệ thống tự đặt ở cuối trang cuối.</p>
      <div class="pv-actions">
        <BaseButton variant="secondary" size="sm" @click="render">Thử lại</BaseButton>
        <a v-if="!src" :href="esignApi.fileUrl(fileId)" target="_blank" rel="noopener">Mở tệp trong tab mới</a>
      </div>
    </div>
    <template v-for="p in pages" :key="p.no">
      <div class="faint pv-cap">Trang {{ p.no }}/{{ numPages }}</div>
      <div class="pv-page" :style="{ maxWidth: `${p.width}px`, aspectRatio: `${p.width} / ${p.height}` }">
        <canvas :ref="(el) => setCanvas(p.no, el)" />
        <div :class="['pv-layer', { placeable }]" @click="onClick($event, p.no)">
          <div
            v-for="b in boxesOf(p.no)"
            :key="b.key"
            class="pv-box"
            :style="{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, color: b.color, borderColor: b.color, borderStyle: b.solid ? 'solid' : 'dashed' }"
          >
            <span>{{ b.label }}</span>
            <button v-if="b.removable" type="button" class="pv-x" aria-label="Xóa vị trí này" @click.stop="$emit('remove', b.key)">×</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { esignApi } from '@/api/esign';

const props = defineProps({
  fileId: { type: [Number, String], default: null },
  // Nguồn PDF khác tệp ký số (vd bản xem văn bản mật có dấu chìm): không kèm liên kết mở tab mới.
  src: { type: String, default: '' },
  boxes: { type: Array, default: () => [] },
  placeable: { type: Boolean, default: false }
});
const emit = defineEmits(['place', 'remove', 'loaded']);

const host = ref(null);
const pages = shallowRef([]);
const numPages = ref(0);
const loading = ref(false);
const error = ref('');
const canvases = new Map();
let token = 0;
let doc = null;

const boxesOf = (no) => props.boxes.filter((b) => b.page === no);
function setCanvas(no, el) {
  if (el) canvases.set(no, el);
}

// pdf.js do máy chủ phát cùng nguồn (hợp CSP script-src 'self'); không đóng gói vào bản build.
async function loadPdfjs() {
  const base = '/vendor/pdfjs';
  const lib = await import(/* @vite-ignore */ `${base}/pdf.min.mjs`);
  lib.GlobalWorkerOptions.workerSrc = `${base}/pdf.worker.min.mjs`;
  return lib;
}

async function render() {
  const mine = ++token;
  loading.value = true;
  error.value = '';
  pages.value = [];
  numPages.value = 0;
  canvases.clear();
  doc?.destroy?.();
  doc = null;
  try {
    const lib = await loadPdfjs();
    const next = await lib.getDocument({ url: props.src || esignApi.fileUrl(props.fileId), isEvalSupported: false, withCredentials: true }).promise;
    if (mine !== token) { next.destroy?.(); return; }
    doc = next;
    numPages.value = next.numPages;
    emit('loaded', next.numPages);
    const width = Math.max(300, Math.min(820, host.value?.clientWidth || 760));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let i = 1; i <= next.numPages; i++) {
      const page = await next.getPage(i);
      if (mine !== token) return;
      const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      pages.value = [...pages.value, { no: i, width: vp.width, height: vp.height }];
      await nextTick();
      const canvas = canvases.get(i);
      if (!canvas || mine !== token) return;
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }).promise;
    }
  } catch (e) {
    if (mine === token) error.value = e?.message || 'lỗi không xác định';
  } finally {
    if (mine === token) loading.value = false;
  }
}

function onClick(e, page) {
  if (!props.placeable) return;
  const r = e.currentTarget.getBoundingClientRect();
  emit('place', { page, rx: (e.clientX - r.left) / r.width, ry: (e.clientY - r.top) / r.height });
}

watch(() => props.src || props.fileId, render);
onMounted(render);
onBeforeUnmount(() => {
  token++;
  doc?.destroy?.();
});
</script>

<style scoped>
.pv { overflow: auto; max-height: 72vh; background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--r); padding: 12px; min-width: 0; }
.pv-msg { text-align: center; padding: 30px 12px; color: var(--ink-soft); font-size: 13.5px; }
.pv-actions { display: flex; gap: 12px; justify-content: center; align-items: center; }
.pv-cap { text-align: center; margin-bottom: 4px; }
.pv-page { position: relative; width: 100%; margin: 0 auto 14px; background: #fff; box-shadow: 0 1px 4px rgba(16, 24, 40, 0.2); }
.pv-page canvas { display: block; width: 100%; height: 100%; }
.pv-layer { position: absolute; inset: 0; }
.pv-layer.placeable { cursor: crosshair; }
.pv-box { position: absolute; box-sizing: border-box; border-width: 2px; border-radius: 4px; background: rgba(255, 255, 255, 0.55); display: flex; align-items: center; justify-content: center; text-align: center; font-size: 11px; font-weight: 600; line-height: 1.2; overflow: hidden; padding: 2px; }
.pv-x { position: absolute; top: -1px; right: 2px; border: 0; background: transparent; color: inherit; font-size: 15px; line-height: 1; cursor: pointer; }
</style>
