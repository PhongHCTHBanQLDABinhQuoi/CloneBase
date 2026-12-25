<template>
  <Teleport v-if="open" to="body">
    <div class="ps-portal" role="dialog" aria-modal="true" :aria-label="title || 'Xem trước bản in'">
      <div class="ps-toolbar no-print">
        <div class="ps-toolbar-left">
          <div class="ps-toolbar-title">{{ title || 'Xem trước bản in A4' }}</div>
          <div class="ps-toolbar-sub">
            {{ subtitle || `Khổ A4 ${landscape ? 'ngang' : 'dọc'} · Thể thức Nghị định 30/2020/NĐ-CP` }}
          </div>
        </div>
        <div class="ps-toolbar-actions">
          <slot name="toolbar" />
          <button
            type="button"
            class="ps-btn ps-btn-primary"
            :disabled="loading || !!error || printDisabled"
            @click="print"
          >
            <AppIcon name="printer" :size="15" />
            <span>In</span>
          </button>
          <button type="button" class="ps-btn" @click="$emit('close')">
            <AppIcon name="x" :size="15" />
            <span>Đóng</span>
          </button>
        </div>
      </div>

      <div class="ps-scroll">
        <div v-if="loading" class="ps-state">Đang chuẩn bị bản in…</div>
        <div v-else-if="error" class="ps-state ps-state-error">{{ error }}</div>
        <div v-else :class="['ps-sheet', landscape ? 'ps-landscape' : 'ps-portrait']">
          <slot name="header">
            <PrintDocHeader
              v-if="showHeader"
              :parent-org="parentOrg"
              :org-name="orgName"
              :left-title="leftTitle"
              :doc-no="docNo"
              :form-code="formCode"
              :place="place"
              :date-text="dateText"
              :doc-title="docTitle"
              :doc-subtitle="docSubtitle"
              :recipients="recipients"
            />
          </slot>
          <slot />
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { onBeforeUnmount, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import PrintDocHeader from './PrintDocHeader.vue';
import { triggerPrint } from './orgInfo';
import './print.css';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  fileTitle: { type: String, default: '' },
  landscape: { type: Boolean, default: false },
  margin: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  printDisabled: { type: Boolean, default: false },
  showHeader: { type: Boolean, default: true },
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

const emit = defineEmits(['close']);

function print() {
  triggerPrint({
    landscape: props.landscape,
    margin: props.margin,
    fileTitle: props.fileTitle || props.title
  });
}

function onKeydown(e) {
  if (e.key === 'Escape' && props.open) {
    emit('close');
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (typeof document === 'undefined') return;
    if (isOpen) {
      document.addEventListener('keydown', onKeydown);
      document.body.style.overflow = 'hidden';
    } else {
      document.removeEventListener('keydown', onKeydown);
      document.body.style.overflow = '';
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  if (typeof document === 'undefined') return;
  document.removeEventListener('keydown', onKeydown);
  document.body.style.overflow = '';
});

defineExpose({ print });
</script>
