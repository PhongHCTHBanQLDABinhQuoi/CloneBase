<template>
  <Teleport v-if="open" to="body">
    <div class="dip-portal" role="dialog" aria-modal="true" aria-label="Xem trước mục lục văn bản">
      <div class="dip-toolbar no-print">
        <div>
          <div class="dip-tb-title">In mục lục văn bản — {{ arc?.code || '' }}</div>
          <div class="dip-tb-sub">Khổ A4 ngang · 7 cột theo mẫu lưu trữ</div>
        </div>
        <div class="dip-tb-actions">
          <button type="button" class="dip-btn dip-btn-primary" @click="doPrint">
            <AppIcon name="printer" :size="14" /><span>In mục lục</span>
          </button>
          <button type="button" class="dip-btn" @click="$emit('close')">
            <AppIcon name="x" :size="14" /><span>Đóng</span>
          </button>
        </div>
      </div>

      <div class="dip-scroll">
        <div v-if="arc" class="dip-sheet">
          <div class="dip-center">
            <div>{{ String(arc.parent_org || org.parentOrg).toUpperCase() }}</div>
            <div class="dip-bold">{{ String(arc.org_name || org.orgName).toUpperCase() }}</div>
          </div>

          <h2>MỤC LỤC VĂN BẢN</h2>
          <div class="dip-center">Hồ sơ số: <b>{{ arc.code }}</b>, năm {{ arc.year }}</div>
          <div class="dip-center dip-bold">{{ arc.title }}</div>
          <div class="dip-center" style="margin-bottom: 12px">
            Thời gian: {{ arc.start_date ? fmtDate(arc.start_date) : '…' }} – {{ arc.end_date ? fmtDate(arc.end_date) : '…' }};
            thời hạn bảo quản: {{ retentionLabel }}<template v-if="locationLabel">; vị trí lưu: {{ locationLabel }}</template>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 6%">STT</th>
                <th style="width: 15%">Số, ký hiệu văn bản</th>
                <th style="width: 11%">Ngày tháng văn bản</th>
                <th style="width: 16%">Tác giả văn bản</th>
                <th>Trích yếu nội dung văn bản</th>
                <th style="width: 8%">Tờ số</th>
                <th style="width: 12%">Ghi chú</th>
              </tr>
              <tr>
                <th v-for="n in 7" :key="n">({{ n }})</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="it in arc.items || []" :key="it.id || it.stt">
                <td class="dip-center">{{ it.stt }}</td>
                <td>{{ it.symbol || it.label }}</td>
                <td class="dip-center">{{ fmtDate(it.date, '') }}</td>
                <td>{{ it.author || '' }}</td>
                <td>{{ it.summary }}</td>
                <td class="dip-center">{{ it.sheets || '' }}</td>
                <td>{{ it.note || '' }}</td>
              </tr>
              <tr v-if="!(arc.items || []).length">
                <td colspan="7" class="dip-center">Hồ sơ chưa có văn bản</td>
              </tr>
            </tbody>
          </table>

          <p style="margin-top: 10px">
            Mục lục này gồm {{ (arc.items || []).length }} văn bản<template v-if="arc.total_pages">, {{ arc.total_pages }} tờ</template>.
          </p>

          <div class="dip-sign">
            <div />
            <div>
              <i>Bình Quới, ngày {{ pad2(now.getDate()) }} tháng {{ pad2(now.getMonth() + 1) }} năm {{ now.getFullYear() }}</i><br />
              <b>Người lập hồ sơ</b>
              <div class="dip-sign-space" />
              <b>{{ arc.owner_name || '' }}</b>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, watch } from 'vue';
import { fmtDate, pad2 } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import { useOrgInfo } from '@/components/print/orgInfo';

const props = defineProps({
  open: { type: Boolean, default: false },
  arc: { type: Object, default: null }
});
const emit = defineEmits(['close']);

const now = new Date();
const org = useOrgInfo();
const retentionLabel = computed(() => {
  const f = props.arc;
  if (!f) return '';
  return f.retention_permanent ? 'Vĩnh viễn' : f.retention_years ? `${f.retention_years} năm` : '—';
});
const locationLabel = computed(() => {
  const f = props.arc;
  if (!f) return '';
  return [f.storage, f.shelf ? `Kệ ${f.shelf}` : '', f.box ? `Hộp ${f.box}` : ''].filter(Boolean).join(', ');
});

let styleEl = null;
function doPrint() {
  if (styleEl) styleEl.remove();
  styleEl = document.createElement('style');
  styleEl.textContent = '@media print { @page { size: A4 landscape; margin: 12mm 12mm 12mm 15mm; } }';
  document.head.appendChild(styleEl);
  document.body.classList.add('dip-printing');
  const cleanup = () => {
    document.body.classList.remove('dip-printing');
    if (styleEl) { styleEl.remove(); styleEl = null; }
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  requestAnimationFrame(() => { window.print(); setTimeout(cleanup, 1500); });
}

function onKey(e) { if (e.key === 'Escape' && props.open) emit('close'); }
watch(() => props.open, (o) => {
  if (o) document.addEventListener('keydown', onKey);
  else document.removeEventListener('keydown', onKey);
}, { immediate: true });
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<style>
.dip-portal { position: fixed; inset: 0; z-index: 2500; display: flex; flex-direction: column; background: #475569; }
.dip-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 20px; background: #0f172a; color: #f8fafc; }
.dip-tb-title { font-size: 14.5px; font-weight: 700; }
.dip-tb-sub { font-size: 12px; color: #cbd5e1; }
.dip-tb-actions { display: flex; gap: 8px; }
.dip-btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.25); background: rgba(255,255,255,0.08); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }
.dip-btn-primary { background: #0284c7; border-color: #0284c7; }
.dip-scroll { flex: 1; overflow: auto; padding: 24px 16px; }
.dip-sheet { width: 297mm; min-height: 210mm; margin: 0 auto; padding: 14mm 14mm 16mm 18mm; background: #fff; color: #000; font-family: "Times New Roman", Times, serif; font-size: 12pt; box-shadow: 0 10px 30px rgba(0,0,0,0.35); }
.dip-sheet h2 { text-align: center; margin: 16px 0 6px; font-size: 15pt; }
.dip-sheet table { width: 100%; border-collapse: collapse; margin-top: 8px; }
.dip-sheet th, .dip-sheet td { border: 1px solid #000; padding: 4px 6px; font-size: 10.5pt; vertical-align: top; }
.dip-sheet th { text-align: center; font-weight: 700; }
.dip-center { text-align: center; }
.dip-bold { font-weight: 700; }
.dip-sign { display: grid; grid-template-columns: 1fr 1fr; text-align: center; margin-top: 18px; page-break-inside: avoid; }
.dip-sign-space { height: 64px; }
@media print {
  body.dip-printing > *:not(.dip-portal) { display: none !important; }
  body.dip-printing .dip-portal { position: static; background: #fff; display: block; }
  body.dip-printing .dip-toolbar { display: none !important; }
  body.dip-printing .dip-scroll { padding: 0; overflow: visible; }
  body.dip-printing .dip-sheet { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
}
</style>
