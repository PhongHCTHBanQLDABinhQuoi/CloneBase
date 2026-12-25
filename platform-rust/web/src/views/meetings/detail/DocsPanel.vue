<template>
  <div class="mt-stack">
    <div class="mt-row">
      <NSelect v-model:value="doc" :options="docOpts" class="mt-sel" aria-label="Loại văn bản" @update:value="load" />
      <BaseButton variant="secondary" size="sm" :disabled="!data" @click="print"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
      <NSelect v-if="tplOpts.length" v-model:value="templateId" :options="tplOpts" class="mt-sel" placeholder="Mẫu Word" />
      <BaseButton v-if="tplOpts.length" variant="secondary" size="sm" :loading="busy" :disabled="!templateId" @click="docx">Xuất Word</BaseButton>
    </div>
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="data" class="table-wrap">
        <article ref="sheet" class="pv-sheet">
          <table class="pv-plain">
            <tbody>
              <tr>
                <td class="pv-center">{{ (data.org.parent || '').toUpperCase() }}<br /><b>{{ (data.org.name || '').toUpperCase() }}</b><br />{{ data.number }}</td>
                <td class="pv-center"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br /><b>Độc lập - Tự do - Hạnh phúc</b><br /><i>{{ data.date_line }}</i></td>
              </tr>
            </tbody>
          </table>
          <h2 class="pv-center">{{ data.title }}</h2>
          <p v-if="data.subtitle" class="pv-center"><b>{{ data.subtitle }}</b></p>
          <p v-if="data.doc === 'invite'">Trân trọng kính mời đến dự: <b>{{ data.meeting.title }}</b></p>
          <p v-if="data.doc === 'invite' && data.guests?.length">
            Kính mời: {{ data.guests.map((g) => g.name || g).join(', ') }}
          </p>
          <p>Thời gian: {{ data.meeting.time }}, {{ data.meeting.weekday }}, ngày {{ data.meeting.date }}</p>
          <p>Địa điểm: {{ data.meeting.place }}</p>
          <p>Chủ trì: {{ data.meeting.chair_title }} {{ data.meeting.chair }}</p>
          <p v-if="data.meeting.secretary">Thư ký: {{ data.meeting.secretary }}</p>
          <p>Thành phần: {{ data.meeting.participants }}</p>
          <template v-if="data.doc === 'minutes'">
            <p>Hôm nay, vào lúc {{ data.meeting.time }}, ngày {{ data.meeting.date }}, tại {{ data.meeting.place }}, đã diễn ra cuộc họp “{{ data.meeting.title }}”.</p>
            <p><b>I. THÀNH PHẦN THAM DỰ</b></p>
            <p>Có mặt: {{ data.present }}<template v-if="data.absent.length">; vắng: {{ data.absent.join(', ') }}</template></p>
          </template>
          <template v-if="data.doc !== 'notice' && (data.agenda.length || data.meeting.agenda_text)">
            <p><b>{{ data.doc === 'minutes' ? 'II. NỘI DUNG' : 'Nội dung:' }}</b></p>
            <ol v-if="data.agenda.length">
              <li v-for="a in data.agenda" :key="a.stt">{{ a.title }}<template v-if="a.presenter"> — {{ a.presenter }}</template><template v-if="a.duration"> ({{ a.duration }} phút)</template></li>
            </ol>
            <p v-else class="pv-pre">{{ data.meeting.agenda_text }}</p>
          </template>
          <template v-if="data.doc === 'minutes'">
            <p class="pv-pre">{{ data.meeting.minutes }}</p>
          </template>
          <template v-if="data.doc !== 'invite'">
            <div v-if="data.doc === 'notice' && data.approved === false" class="mt-warn" style="margin-bottom: 10px">
              Kết luận chưa được chủ trì phê duyệt — đây là bản dự thảo.
            </div>
            <p v-if="data.meeting.notice_text" class="pv-pre">{{ data.meeting.notice_text }}</p>
            <template v-if="data.conclusions.length">
              <p><b>{{ data.doc === 'minutes' ? 'III. KẾT LUẬN' : 'Kết luận:' }}</b></p>
              <ol>
                <li v-for="c in data.conclusions" :key="c.stt">{{ c.content }}<template v-if="c.assignee"> — {{ c.assignee }}</template><template v-if="c.due"> (hạn {{ c.due }})</template></li>
              </ol>
            </template>
            <p v-if="data.doc === 'minutes'"><i>Biên bản kết thúc cùng ngày, đã đọc lại cho mọi người cùng nghe và thống nhất./.</i></p>
          </template>
          <p v-if="data.doc === 'invite'">Đề nghị Quý đại biểu sắp xếp thời gian đến dự đúng giờ.</p>
          <table class="pv-plain">
            <tbody>
              <tr v-if="data.signer.left">
                <td class="pv-center"><b>{{ data.signer.left.title }}</b><br /><br /><br /><br />{{ data.signer.left.name }}</td>
                <td class="pv-center"><b>{{ data.signer.right.title }}</b><br /><br /><br /><br />{{ data.signer.right.name }}</td>
              </tr>
              <tr v-else>
                <td><b><i>Nơi nhận:</i></b><div v-for="r in data.recipients" :key="r">- {{ r }}</div></td>
                <td class="pv-center"><b>{{ data.signer.tl }}</b><br /><b>{{ data.signer.title }}</b><br /><br /><br /><br /><b>{{ data.signer.name }}</b></td>
              </tr>
            </tbody>
          </table>
        </article>
      </div>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import { useAct } from '../util';

const props = defineProps({ m: { type: Object, required: true } });
const { busy, run, toast } = useAct();

const docOpts = computed(() => {
  const list = [{ value: 'invite', label: 'Giấy mời' }, { value: 'minutes', label: 'Biên bản cuộc họp' }];
  if (props.m.conclusion_visible) list.push({ value: 'notice', label: 'Thông báo kết luận' });
  return list;
});
const doc = ref('invite');
const data = ref(null);
const loading = ref(false);
const error = ref('');
const errorStatus = ref(0);
const templates = ref([]);
const templateId = ref(null);
const sheet = ref(null);
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : errorStatus.value === 403 ? 'forbidden' : error.value ? 'error' : 'ready'));
const tplOpts = computed(() => templates.value
  .filter((t) => t.active && t.doc_type === doc.value && (!t.meeting_kind || t.meeting_kind === props.m.kind))
  .map((t) => ({ value: t.id, label: t.name })));

async function load() {
  const my = ++seq;
  templateId.value = null;
  loading.value = true;
  error.value = '';
  errorStatus.value = 0;
  data.value = null;
  try {
    const r = await meetingsApi.printData(props.m.id, doc.value);
    if (my === seq) data.value = r;
  } catch (e) {
    if (my === seq) { error.value = e.message; errorStatus.value = e.status; }
  } finally {
    if (my === seq) loading.value = false;
  }
}

function print() {
  const win = window.open('', '_blank');
  if (!win) {
    toast.push('Trình duyệt đang chặn cửa sổ in.', 'warn');
    return;
  }
  const style = win.document.createElement('style');
  style.textContent = 'body{font:13pt "Times New Roman",serif;margin:2cm;color:#000}h2{font-size:14pt}table{width:100%;border-collapse:collapse}td{vertical-align:top;width:50%;padding:4px}.pv-center{text-align:center}.pv-pre{white-space:pre-wrap}';
  win.document.head.appendChild(style);
  win.document.title = data.value.title;
  win.document.body.appendChild(win.document.importNode(sheet.value, true));
  win.focus();
  win.print();
}
function docx() { run(() => meetingsApi.docx(props.m.id, templateId.value)); }

onMounted(async () => {
  load();
  try {
    templates.value = (await meetingsApi.templates())?.rows || [];
  } catch {
    templates.value = [];
  }
});
</script>

<style scoped>
.pv-sheet { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r); padding: 24px; font-size: 13.5px; min-width: 520px; }
.pv-plain { width: 100%; }
.pv-plain td { width: 50%; vertical-align: top; padding: 6px; }
.pv-center { text-align: center; }
.pv-pre { white-space: pre-wrap; }
</style>
