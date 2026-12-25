<template>
  <ConfirmModal
    :open="!!move && !!action"
    :title="cfg.title"
    :ok-text="cfg.title"
    :message="cfg.message"
    :danger="action !== 'confirm' || cfg.lost"
    :reason-mode="action === 'reject' ? 'required' : 'optional'"
    :reason-label="cfg.reason"
    :initial-reason="cfg.initial"
    :loading="busy"
    @close="$emit('close')"
    @confirm="act"
  />
</template>

<script setup>
import { computed } from 'vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { assetsApi } from '@/api/assets';
import { useAuthStore } from '@/stores/auth';
import { useAction } from './assetsShared';

// Xác nhận / từ chối / hủy một biên bản — dùng chung cho ngăn biên bản, trang "Của tôi" và ngăn tài sản.
const props = defineProps({
  move: { type: Object, default: null }, // { id, type, code, to_user_id?, to_user_name?, report_kind?, created_by? }
  action: { type: String, default: '' } // confirm | reject | cancel
});
const emit = defineEmits(['close', 'done']);
const auth = useAuthStore();
const { busy, run } = useAction();

const cfg = computed(() => {
  const m = props.move || {};
  const me = auth.user?.id;
  const report = m.type === 'report';
  const lost = report && m.report_kind === 'lost';
  if (props.action === 'reject') return { title: report ? 'Không xác nhận' : 'Từ chối nhận', message: m.code, reason: 'Lý do', initial: '', lost };
  if (props.action === 'cancel') {
    const mine = report && m.created_by === me;
    return { title: mine ? 'Rút báo cáo' : 'Hủy biên bản', message: mine ? `Rút báo cáo ${m.code}?` : `Hủy biên bản ${m.code}? Tài sản trở về trạng thái trước khi lập.`, reason: 'Ghi chú', initial: '', lost };
  }
  if (report) {
    return {
      title: lost ? 'Xác nhận báo mất' : 'Xác nhận báo hỏng',
      message: lost ? `${m.code}: tài sản sẽ được GHI GIẢM trên sổ.` : `${m.code}: tài sản sẽ chuyển sang tình trạng Hỏng.`,
      reason: 'Ý kiến xử lý', initial: '', lost
    };
  }
  const onBehalf = m.to_user_id && m.to_user_id !== me;
  return {
    title: onBehalf ? `Xác nhận thay ${m.to_user_name || 'người nhận'}` : 'Xác nhận đã nhận',
    message: m.code,
    reason: onBehalf ? 'Ghi chú' : 'Tình trạng tài sản khi nhận',
    initial: onBehalf ? 'Đã ký biên bản giấy' : '',
    lost
  };
});

async function act(note) {
  if (await run(() => assetsApi.moveAction(props.move.id, props.action, note ? { note } : {}), 'Đã thực hiện')) emit('done');
}
</script>
