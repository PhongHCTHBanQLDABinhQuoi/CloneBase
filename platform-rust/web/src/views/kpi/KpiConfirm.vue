<template>
  <ConfirmModal
    :open="!!cfg"
    :title="cfg?.title || ''"
    :message="cfg?.message || ''"
    :ok-text="cfg?.okText || 'Xác nhận'"
    :danger="!!cfg?.danger"
    :loading="busy"
    :reason-mode="cfg?.reasonMode || 'none'"
    :reason-label="cfg?.reasonLabel || 'Lý do'"
    @close="cfg = null"
    @confirm="onConfirm"
  />
</template>

<script setup>
import { shallowRef } from 'vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useRun } from './kpiShared';

const cfg = shallowRef(null);
const { busy, run } = useRun();

async function onConfirm(reason) {
  const c = cfg.value;
  if (c && (await run(() => c.run(reason), c.done))) cfg.value = null;
}

defineExpose({ ask: (c) => { cfg.value = c; } });
</script>
