<template>
  <div>
    <div class="rc-tools">
      <BaseButton variant="ghost" size="sm" @click="$emit('back')">Quay lại hồ sơ</BaseButton>
      <span class="rc-spacer" />
      <BaseButton v-if="x" variant="secondary" size="sm" @click="pdf">Tải PDF</BaseButton>
      <BaseButton v-if="x" size="sm" @click="print">In biên bản</BaseButton>
    </div>
    <StateView :state="state" :message="errorMsg" :rows="6" @retry="load">
      <article v-if="x" class="rc-doc">
        <div class="rc-center">{{ String(x.orgParent || '').toUpperCase() }}<br /><b>{{ String(x.orgName || '').toUpperCase() }}</b></div>
        <h2 class="rc-center">BIÊN BẢN KÝ ĐIỆN TỬ NỘI BỘ</h2>
        <div class="rc-center">Mã hồ sơ {{ x.code }}, trạng thái: {{ x.status }}</div>
        <dl>
          <template v-for="[k, v] in info" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template>
        </dl>
        <h3>1. Các bước ký, xác nhận</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>STT</th><th>Người thực hiện</th><th>Vai trò</th><th>Đến lượt</th><th>Thực hiện</th><th>Xử lý</th><th>IP</th><th>Kết quả</th></tr></thead>
            <tbody>
              <tr v-for="(s, i) in x.steps" :key="i">
                <td>{{ i + 1 }}</td><td>{{ s.name }}<div>{{ s.title }}</div></td><td>{{ s.role }}</td><td>{{ s.activated || '—' }}</td><td>{{ s.acted || '—' }}</td>
                <td>{{ s.duration || '—' }}<b v-if="s.late"> (quá hạn)</b></td><td>{{ s.ip || '—' }}</td><td>{{ s.result }}<div v-if="s.note">{{ s.note }}</div></td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3>2. Mã băm SHA-256 các phiên bản</h3>
        <div v-for="v in x.versions" :key="v.label" class="rc-ver">{{ v.label }}<div class="rc-break mono">{{ v.sha256 }}</div></div>
        <h3>3. Nhật ký thao tác</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Nội dung</th><th>IP</th></tr></thead>
            <tbody><tr v-for="(e, i) in x.events" :key="i"><td>{{ e.time }}</td><td>{{ e.user || 'Hệ thống' }}</td><td class="rc-break">{{ e.text }}</td><td>{{ e.ip || '—' }}</td></tr></tbody>
          </table>
        </div>
        <p>{{ x.disclaimer }}</p>
        <p>Biên bản lập tự động lúc {{ x.generatedAt }}, theo yêu cầu của {{ x.generatedBy }}.</p>
      </article>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { esignApi } from '@/api/esign';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';

const props = defineProps({ id: { type: Number, required: true } });
defineEmits(['back']);
const toast = useToastStore();

const x = ref(null);
const loading = ref(true);
const errorMsg = ref('');
const errorStatus = ref(0);
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? (errorStatus.value === 403 ? 'forbidden' : errorStatus.value === 404 ? 'not-found' : 'error') : 'ready'));
const info = computed(() => {
  const d = x.value;
  if (!d) return [];
  return [
    ['Tài liệu', d.title], ['Người trình ký', d.creator], ['Thời điểm trình', d.createdAt], ['Hoàn thành', d.completedAt || '—'],
    ['Thứ tự ký', d.signOrder], ['Nơi ký', d.source], ['Hình thức ký', d.provider], ['Thời hạn mỗi lượt', `${d.sla_hours} giờ làm việc`],
    d.number_text ? ['Số, ngày ban hành', `${d.number_text}, ${fmtDate(d.number_date)}`] : null,
    d.replaces ? ['Thay thế cho', d.replaces] : null, d.replacedBy ? ['Được thay thế bởi', d.replacedBy] : null,
    ['Đường dẫn xác minh', d.verifyUrl]
  ].filter(Boolean);
});

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    x.value = await esignApi.record(props.id);
  } catch (e) {
    errorMsg.value = e.message;
    errorStatus.value = e.status;
  } finally {
    loading.value = false;
  }
}
async function pdf() {
  try { await esignApi.recordPdf(props.id, x.value?.code); } catch (e) { toast.push(e.message, 'danger'); }
}
const print = () => window.print();
onMounted(load);
</script>

<style scoped>
.rc-tools { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.rc-spacer { flex: 1; }
.rc-doc { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 20px; font-size: 13px; }
.rc-center { text-align: center; }
dl { display: grid; grid-template-columns: 160px minmax(0, 1fr); gap: 6px 10px; }
dd { margin: 0; overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid var(--border); padding: 5px 7px; text-align: left; vertical-align: top; }
.rc-ver { margin-bottom: 8px; }
.rc-break { overflow-wrap: anywhere; }
@media (max-width: 560px) { dl { grid-template-columns: 1fr; } }
</style>
<style>
@media print {
  body * { visibility: hidden; }
  .rc-doc, .rc-doc * { visibility: visible; }
  .rc-doc { position: absolute; left: 0; top: 0; width: 100%; border: 0 !important; }
}
</style>
