<template>
  <div class="mp-body">
    <div class="ps-orghead">
      <div>
        <div>{{ (d.org.parent || '').toUpperCase() }}</div>
        <div class="ps-bold">{{ (d.org.name || '').toUpperCase() }}</div>
        <div class="ps-rule" />
        <div class="ps-doc-no">{{ d.number }}</div>
      </div>
      <div>
        <div class="ps-bold">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
        <div class="ps-bold">Độc lập - Tự do - Hạnh phúc</div>
        <div class="ps-rule ps-rule-wide" />
        <div class="ps-italic">{{ d.date_line }}</div>
      </div>
    </div>

    <h3 class="ps-doc-title">{{ d.title }}</h3>
    <p v-if="d.subtitle" class="ps-center ps-bold">{{ d.subtitle }}</p>

    <template v-if="d.doc === 'invite'">
      <p class="mp-p">{{ d.org.name }} trân trọng kính mời:</p>
      <p class="mp-p">{{ mt.participants || '……………………………………………………' }}</p>
      <p v-if="mt.guests_text" class="mp-p ps-pre">{{ mt.guests_text }}</p>
      <p v-for="(g, i) in d.guests" :key="i" class="mp-p">- {{ [`${g.title || ''} ${g.name}`.trim(), g.org].filter(Boolean).join(', ') }}</p>
      <p class="mp-p"><b>Đến dự:</b> {{ mt.kind_name.toLowerCase() }} “{{ mt.title }}”.</p>
      <template v-if="d.agenda.length">
        <p class="mp-p"><b>Nội dung:</b></p>
        <p v-for="a in d.agenda" :key="a.stt" class="mp-p">{{ a.stt }}. {{ a.title }}<template v-if="a.presenter"> (trình bày: {{ a.presenter }})</template></p>
      </template>
      <p v-else-if="mt.agenda_text" class="mp-p ps-pre"><b>Nội dung:</b> {{ mt.agenda_text }}</p>
      <p class="mp-p"><b>Thời gian:</b> {{ mt.time }}, {{ mt.weekday }}, ngày {{ mt.date }}.</p>
      <p class="mp-p"><b>Địa điểm:</b> {{ mt.place || d.org.address }}.</p>
      <p v-if="mt.chair" class="mp-p"><b>Chủ trì:</b> {{ mt.chair_title }} {{ mt.chair }}.</p>
      <p class="mp-p">Đề nghị Quý đại biểu đến dự đúng thời gian. Rất mong sự có mặt của Quý đại biểu./.</p>
    </template>

    <template v-else-if="d.doc === 'minutes'">
      <p class="mp-p">Hôm nay, vào lúc {{ hm(mt.start_at) }} {{ mt.weekday }}, ngày {{ mt.date }}, tại {{ mt.place }}.</p>
      <p class="mp-p"><b>I. THÀNH PHẦN THAM DỰ</b></p>
      <p class="mp-p">Chủ trì: {{ mt.chair_title }} {{ mt.chair }}. Thư ký: {{ mt.secretary || '……………' }}.</p>
      <p class="mp-p">Thành phần: {{ mt.participants }}. Có mặt {{ d.present }}/{{ d.members.length }} người<template v-if="d.absent.length">; vắng: {{ d.absent.join(', ') }}</template>.</p>
      <p class="mp-p"><b>II. NỘI DUNG</b></p>
      <p v-for="a in d.agenda" :key="a.stt" class="mp-p">{{ a.stt }}. {{ a.title }}<template v-if="a.presenter"> ({{ a.presenter }} trình bày)</template></p>
      <p class="mp-p ps-pre">{{ mt.minutes || '……………………………………………………………………' }}</p>
      <p class="mp-p"><b>III. KẾT LUẬN</b></p>
      <p v-for="c in d.conclusions" :key="c.stt" class="mp-p">{{ line(c) }}</p>
      <p v-if="!d.conclusions.length" class="mp-p">……………………………………………………………………</p>
      <p class="mp-p">Biên bản kết thúc lúc {{ hm(mt.end_at) }} cùng ngày, đã đọc lại cho mọi người cùng nghe và thống nhất./.</p>
    </template>

    <template v-else>
      <p v-if="!d.approved" class="mp-draft no-print">Kết luận chưa được chủ trì phê duyệt — đây là bản dự thảo.</p>
      <p v-if="mt.notice_text" class="ps-pre ps-justify">{{ mt.notice_text }}</p>
      <template v-else>
        <p class="mp-p">Ngày {{ mt.date }}, tại {{ mt.place }}, {{ mt.chair_title }} {{ mt.chair }} chủ trì {{ mt.kind_name.toLowerCase() }} “{{ mt.title }}”. Tham dự có: {{ mt.participants }}.</p>
        <p class="mp-p">Sau khi nghe báo cáo và ý kiến của các thành viên dự họp, {{ mt.chair }} kết luận như sau:</p>
        <p v-for="c in d.conclusions" :key="c.stt" class="mp-p">{{ line(c) }}</p>
        <p class="mp-p">{{ d.org.hcth_name }} thông báo để các phòng, cá nhân liên quan biết, thực hiện./.</p>
      </template>
    </template>

    <PrintSignatures v-if="d.signer.left" :columns="minuteSigners" />
    <div v-else class="mp-foot">
      <div class="ps-receivers">
        <div class="ps-bold ps-italic">Nơi nhận:</div>
        <div v-for="r in d.recipients" :key="r">- {{ r }}</div>
      </div>
      <PrintSignatures :columns="[{ title: d.signer.tl || d.signer.title, subTitle: d.signer.tl ? d.signer.title : '', name: d.signer.name }]" />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSignatures } from '@/components/print';
import '@/components/print/print.css';
import { hm } from './util';

/** Giấy mời / biên bản / thông báo kết luận theo thể thức NĐ 30, từ /print-data. */
const props = defineProps({ d: { type: Object, required: true } });
const mt = computed(() => props.d.meeting);
const minuteSigners = computed(() => [props.d.signer.left, props.d.signer.right].map((s) => ({ title: s.title, note: '(Ký, ghi rõ họ tên)', name: s.name })));
const line = (c) => `${c.stt}. ${c.content}${c.assignee ? ` Giao ${c.assignee} thực hiện${c.due ? `, hoàn thành trước ngày ${c.due}` : ''}.` : ''}`;
</script>

<style scoped>
.mp-p { text-align: justify; text-indent: 1.27cm; margin: 5px 0; }
.mp-draft { border: 1px dashed #b45309; color: #92400e; padding: 6px 10px; }
.mp-foot { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; break-inside: avoid; }
</style>
