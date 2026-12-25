<template>
  <div class="ps-doc-header">
    <div :class="['ps-orghead', { 'has-form-code': Boolean(formCode) }]">
      <div>
        <div v-if="resolvedParent">{{ resolvedParent.toUpperCase() }}</div>
        <div class="ps-bold">{{ (leftTitle || resolvedOrg).toUpperCase() }}</div>
        <div class="ps-rule" />
        <div v-if="docNo" class="ps-doc-no">Số: {{ docNo }}</div>
      </div>
      <div>
        <div class="ps-bold">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
        <div class="ps-bold">Độc lập - Tự do - Hạnh phúc</div>
        <div class="ps-rule ps-rule-wide" />
      </div>
      <div v-if="formCode" class="ps-form-code">{{ formCode }}</div>
    </div>

    <div v-if="dateText" class="ps-place-date">
      {{ place ? `${place}, ${dateText}` : dateText }}
    </div>

    <h3 v-if="docTitle" class="ps-doc-title" v-text="docTitle" />
    <div v-if="docSubtitle" class="ps-doc-sub">{{ docSubtitle }}</div>

    <div v-if="recipients && recipients.length" class="ps-recipients">
      <div>Kính gửi:</div>
      <div v-for="(r, i) in recipients" :key="i" style="margin-left: 2.2em">- {{ r }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useOrgInfo } from './orgInfo';

const props = defineProps({
  parentOrg: { type: String, default: '' },
  orgName: { type: String, default: '' },
  leftTitle: { type: String, default: '' },
  docNo: { type: String, default: '' },
  formCode: { type: String, default: '' },
  place: { type: String, default: '' },
  dateText: { type: String, default: '' },
  docTitle: { type: String, default: '' },
  docSubtitle: { type: String, default: '' },
  recipients: { type: Array, default: () => [] }
});

const org = useOrgInfo();
const resolvedParent = computed(() => props.parentOrg || org.parentOrg);
const resolvedOrg = computed(() => props.orgName || org.orgName);
</script>

<style scoped>
.ps-recipients {
  margin: 0 0 10px 18%;
  font-size: 12.5pt;
  line-height: 1.4;
}
</style>
