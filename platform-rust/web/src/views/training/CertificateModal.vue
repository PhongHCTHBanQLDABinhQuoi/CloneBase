<template>
  <BaseModal :open="!!enrollmentId" title="Chứng nhận hoàn thành" width="720px" @close="$emit('close')">
    <StateView :state="state" :message="message" @retry="load">
      <div v-if="data" class="tr-cert">
        <div class="tr-cert-org">{{ data.org?.parent }}<br /><strong>{{ data.org?.name }}</strong></div>
        <h2>{{ data.template.title }}</h2>
        <div>{{ data.template.subtitle }}</div>
        <p class="tr-pre">{{ body }}</p>
        <div class="tr-cert-foot">
          <span>Số: {{ data.certificate_no }}</span>
          <span>
            {{ data.template.place }}, ngày {{ fmtDate(data.completed_at) }}<br />
            <strong>{{ data.template.signer_title }}</strong><br /><br /><br />
            {{ data.template.signer_name }}
          </span>
        </div>
      </div>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :disabled="!data" @click="print"><AppIcon name="printer" :size="15" /><span>In</span></BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { useLoader } from './trainingShared';

const props = defineProps({ enrollmentId: { type: Number, default: null } });
defineEmits(['close']);
const toast = useToastStore();
const { data, state, message, load } = useLoader(() => trainingApi.certificate(props.enrollmentId));
watch(() => props.enrollmentId, (id) => { if (id) load(); }, { immediate: true });

const body = computed(() => String(data.value?.template?.body || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => data.value?.data?.[k] ?? ''));

function print() {
  const w = window.open('', '_blank', 'width=1000,height=720');
  if (!w) {
    toast.push('Trình duyệt đã chặn cửa sổ in', 'warn');
    return;
  }
  const d = data.value;
  const doc = w.document;
  doc.title = `Chứng nhận ${d.certificate_no}`;
  const style = doc.createElement('style');
  style.textContent = '@page{size:A4 landscape;margin:14mm}body{font-family:"Times New Roman",serif;text-align:center;margin:0;padding:24px;border:3px double #000}h1{font-size:34px;margin:26px 0 6px}p{white-space:pre-line;font-size:18px;line-height:1.8}.f{display:flex;justify-content:space-between;align-items:flex-start;text-align:center;margin-top:30px;white-space:pre-line}';
  doc.head.appendChild(style);
  // Dựng bằng textContent: dữ liệu từ máy chủ không bao giờ được hiểu là HTML.
  const add = (tag, text, parent = doc.body, cls = '') => {
    const el = doc.createElement(tag);
    el.textContent = text ?? '';
    if (cls) el.className = cls;
    parent.appendChild(el);
    return el;
  };
  add('div', d.org?.parent);
  add('strong', d.org?.name);
  add('h1', d.template.title);
  add('div', d.template.subtitle);
  add('p', body.value);
  const foot = add('div', '', doc.body, 'f');
  add('div', `Số: ${d.certificate_no}`, foot);
  add('div', `${d.template.place}, ngày ${fmtDate(d.completed_at)}\n${d.template.signer_title}\n\n\n\n${d.template.signer_name}`, foot);
  w.focus();
  w.print();
}
</script>
