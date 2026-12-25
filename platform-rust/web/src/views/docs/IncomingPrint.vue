<template>
  <!-- Xem trước Phiếu giải quyết văn bản đến rồi in bằng trình duyệt; khung ứng dụng bị ẩn khi in. -->
  <Teleport v-if="open && doc" to="body">
    <div class="ivp-portal" role="dialog" aria-modal="true" aria-label="Xem trước phiếu giải quyết văn bản đến">
      <div class="ivp-bar">
        <b>Phiếu giải quyết văn bản đến số {{ doc.number }}/{{ doc.year }}</b>
        <div class="ivp-acts">
          <button type="button" class="ivp-btn ivp-primary" @click="doPrint">In</button>
          <button ref="closeBtn" type="button" class="ivp-btn" @click="$emit('close')">Đóng</button>
        </div>
      </div>
      <div class="ivp-scroll">
        <div class="ivp-sheet">
          <div class="ivp-center">
            <div>{{ String(org.parentOrg).toUpperCase() }}</div>
            <div><b>{{ String(org.orgName).toUpperCase() }}</b></div>
          </div>
          <h2>PHIẾU GIẢI QUYẾT VĂN BẢN ĐẾN</h2>
          <table>
            <tbody>
              <tr><th>Số đến / ngày đến</th><td>{{ doc.number }}/{{ doc.year }} — {{ fmtDate(doc.received_date) }}</td></tr>
              <tr><th>Số, ký hiệu / ngày văn bản</th><td>{{ doc.symbol || '—' }} — {{ fmtDate(doc.doc_date) }}</td></tr>
              <tr><th>Cơ quan ban hành</th><td>{{ doc.issuer }}</td></tr>
              <tr><th>Trích yếu</th><td>{{ secret ? '(văn bản mật)' : doc.summary }}</td></tr>
              <tr><th>Hạn xử lý</th><td>{{ fmtDate(doc.due_date) }}</td></tr>
              <tr class="ivp-tall"><th>Ý kiến chỉ đạo của lãnh đạo</th><td>{{ doc.direction || '' }}<div v-if="doc.directed_by_name" class="ivp-sign">{{ doc.directed_by_name }}</div></td></tr>
              <tr class="ivp-tall"><th>Ý kiến lãnh đạo phòng</th><td>{{ doc.dept_note || '' }}</td></tr>
              <tr class="ivp-tall"><th>Đề xuất của người giải quyết</th><td>{{ doc.handler_note || '' }}</td></tr>
              <tr class="ivp-tall"><th>Kết quả giải quyết</th><td>{{ doc.result || '' }}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { fmtDate } from '@/utils/format';
import { useOrgInfo } from '@/components/print/orgInfo';

const props = defineProps({ open: { type: Boolean, default: false }, doc: { type: Object, default: null } });
const emit = defineEmits(['close']);
const org = useOrgInfo();
const closeBtn = ref(null);
const secret = computed(() => props.doc?.secrecy && props.doc.secrecy !== 'normal');

function doPrint() {
  document.body.classList.add('ivp-printing');
  const done = () => { document.body.classList.remove('ivp-printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  requestAnimationFrame(() => { window.print(); setTimeout(done, 1500); });
}
const onKey = (e) => { if (e.key === 'Escape') emit('close'); };
watch(() => props.open, async (o) => {
  if (o) { document.addEventListener('keydown', onKey); await nextTick(); closeBtn.value?.focus(); }
  else document.removeEventListener('keydown', onKey);
});
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<style>
.ivp-portal { position: fixed; inset: 0; z-index: 2500; display: flex; flex-direction: column; background: #475569; }
.ivp-bar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; padding: 10px 16px; background: #0f172a; color: #fff; font-size: 13.5px; }
.ivp-acts { display: flex; gap: 8px; }
.ivp-btn { padding: 6px 14px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.3); background: transparent; color: #fff; font-weight: 600; cursor: pointer; }
.ivp-primary { background: #0284c7; border-color: #0284c7; }
.ivp-scroll { flex: 1; overflow: auto; padding: 16px; }
.ivp-sheet { max-width: 210mm; margin: 0 auto; padding: 14mm 12mm; background: #fff; color: #000; font-family: "Times New Roman", Times, serif; font-size: 12pt; }
.ivp-center { text-align: center; }
.ivp-sheet h2 { text-align: center; font-size: 14pt; margin: 14px 0 10px; }
.ivp-sheet table { width: 100%; border-collapse: collapse; }
.ivp-sheet th, .ivp-sheet td { border: 1px solid #000; padding: 6px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; white-space: pre-wrap; }
.ivp-sheet th { width: 32%; }
.ivp-tall td { height: 70px; }
.ivp-sign { text-align: right; margin-top: 12px; }
@media print {
  body.ivp-printing > *:not(.ivp-portal) { display: none !important; }
  body.ivp-printing .ivp-portal { position: static; display: block; background: #fff; }
  body.ivp-printing .ivp-bar { display: none !important; }
  body.ivp-printing .ivp-scroll { padding: 0; overflow: visible; }
  body.ivp-printing .ivp-sheet { max-width: none; padding: 0; }
}
</style>
