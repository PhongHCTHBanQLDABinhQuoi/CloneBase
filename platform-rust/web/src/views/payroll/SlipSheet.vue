<template>
  <!-- Phiếu lương theo đúng hình dạng API trả (groups / net / person / org) -->
  <div class="slip">
    <div class="slip-org">
      <div v-if="slip.org && slip.org.parent" class="faint">{{ slip.org.parent }}</div>
      <div v-if="slip.org && slip.org.name" class="slip-org-name">{{ slip.org.name }}</div>
    </div>
    <div class="slip-person">
      <strong>{{ person.full_name || '—' }}</strong>
      <span class="faint">{{ [person.title, person.department_name].filter(Boolean).join(' · ') || '—' }}</span>
    </div>

    <div v-if="slip.net" class="net-box">
      <div>
        <div>{{ slip.net.name || 'Thực lĩnh' }}</div>
        <div v-if="slip.net.words" class="net-words">{{ masked ? 'Số tiền đang ẩn' : slip.net.words }}</div>
      </div>
      <strong class="tabular">{{ show(slip.net.value, 'money') }}</strong>
    </div>

    <div v-for="g in slip.groups || []" :key="g.grp" class="slip-group">
      <div class="sec-kicker">{{ g.label }}</div>
      <div v-for="it in g.items" :key="it.code" class="slip-line">
        <span class="slip-name">{{ it.name }}</span>
        <span v-if="it.error" class="line-err">Lỗi tính</span>
        <span v-else class="slip-val tabular" :class="{ 'val-text': it.kind === 'text' }">{{ show(it.value, it.kind) }}</span>
      </div>
    </div>
    <p v-if="!(slip.groups || []).length" class="faint">Phiếu lương này không có khoản mục nào được hiển thị.</p>

    <!-- Chân phiếu: giữ cả trên màn hình lẫn bản in (PrintOverlay dùng chung thành phần này). -->
    <footer class="slip-foot">
      <div>Đơn vị tiền: đồng (VND).<template v-if="sentAt"> Phiếu gửi ngày {{ sentAt }}.</template></div>
      <div>Thông tin tiền lương là <strong>thông tin riêng tư</strong> của từng người. Đề nghị không chuyển tiếp, sao chụp hoặc chia sẻ phiếu này cho người khác.</div>
    </footer>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { fmtDateTime, fmtVal } from './payrollUtil';

const props = defineProps({
  slip: { type: Object, required: true },
  masked: { type: Boolean, default: false }
});
// Che số tiền khi có người đứng cạnh; cột chữ (mã, ghi chú) vẫn đọc được.
const show = (value, kind) => (props.masked && kind !== 'text' ? '••••••' : fmtVal(value, kind));
const person = computed(() => props.slip.person || {});
const sentAt = computed(() => {
  const at = props.slip.period && props.slip.period.sent_at;
  return at ? fmtDateTime(at) : '';
});
</script>

<style scoped>
.slip-foot {
  margin-top: 16px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-soft);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.slip-org { margin-bottom: 10px; }
.slip-foot { font-size: 12px; margin-top: 6px; }
.slip-org-name { font-size: 12.5px; font-weight: 600; color: var(--ink-soft); }
.slip-person { display: flex; flex-direction: column; gap: 2px; margin-bottom: 14px; font-size: 15px; color: var(--ink); }
.net-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--r-sm);
  background: var(--accent-soft);
  color: var(--accent-strong);
  margin-bottom: 16px;
  font-size: 13.5px;
  font-weight: 600;
}
.net-box strong { font-size: 20px; letter-spacing: -0.02em; white-space: nowrap; }
.net-words { font-size: 12.5px; font-weight: 400; margin-top: 2px; }
.slip-group { margin-bottom: 18px; }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 4px; }
.slip-line { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.slip-name { flex: 1; min-width: 0; color: var(--ink); }
.slip-val { flex: 0 0 auto; max-width: 55%; text-align: right; font-weight: 600; color: var(--ink); }
.val-text { font-weight: 400; white-space: pre-wrap; overflow-wrap: anywhere; }
.line-err { font-size: 12.5px; color: var(--danger); font-weight: 600; }
</style>
