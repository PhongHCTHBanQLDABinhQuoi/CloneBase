<template>
  <StateView :state="state" :message="error" @retry="load">
    <div v-if="data" class="grid">
      <BaseCard>
        <h3>Bản tin của tôi</h3>
        <p>Mỗi sáng ngày làm việc (từ {{ data.time }} đến {{ data.until }}), trợ lý gửi tin nhắn riêng tóm tắt việc đến hạn hôm nay, việc quá hạn, đề xuất chờ bạn duyệt (chỉ số lượng) và lịch họp hôm nay.{{ data.skip_empty ? ' Ngày không có số liệu thì không gửi.' : '' }}</p>
        <StatusChip v-if="!data.system_enabled" tone="review">Quản trị đang tạm tắt trợ lý cho toàn hệ thống</StatusChip>
        <div class="line">
          <NSwitch :value="data.enabled" :loading="toggling" @update:value="toggle" />
          <span>Nhận bản tin điều hành buổi sáng</span>
        </div>
        <div class="faint">{{ data.custom ? 'Bạn đã tự chọn.' : `Đang theo mặc định (${data.default_enabled ? 'bật' : 'tắt'}).` }}</div>
        <div class="line">
          <BaseButton :loading="busy === 'preview'" @click="preview"><AppIcon name="send" :size="14" /><span>Gửi thử bản tin cho tôi</span></BaseButton>
          <BaseButton v-if="data.conversation_id" variant="secondary" @click="$emit('open', data.conversation_id)">Mở hội thoại trợ lý</BaseButton>
        </div>
      </BaseCard>

      <BaseCard v-if="data.can_manage">
        <h3>Cấu hình toàn hệ thống</h3>
        <div class="field-row">
          <div class="field-group"><label>Gửi từ</label><NTimePicker v-model:formatted-value="cfg.time" value-format="HH:mm" format="HH:mm" /></div>
          <div class="field-group"><label>Muộn nhất</label><NTimePicker v-model:formatted-value="cfg.until" value-format="HH:mm" format="HH:mm" /></div>
        </div>
        <div class="field-group">
          <NCheckbox v-model:checked="cfg.enabled">Bật cho toàn hệ thống</NCheckbox>
          <NCheckbox v-model:checked="cfg.skip_empty">Không gửi khi không có số liệu</NCheckbox>
        </div>
        <div class="field-group">
          <label>Vai trò mặc định được nhận (để trống: giữ cấu hình hiện tại)</label>
          <NSelect v-model:value="cfg.roles" multiple clearable :options="ROLE_OPTIONS" />
        </div>
        <div class="line">
          <BaseButton :loading="busy === 'save'" @click="save">Lưu cấu hình</BaseButton>
          <BaseButton variant="secondary" @click="askRun = true">Gửi ngay cho mọi người đã bật</BaseButton>
        </div>
      </BaseCard>
    </div>
    <ConfirmModal :open="askRun" title="Gửi bản tin ngay" message="Gửi ngay bản tin cho mọi người đang bật trợ lý (kể cả người đã nhận hôm nay sẽ nhận thêm một bản)?" :loading="busy === 'run'" @close="askRun = false" @confirm="run" />
  </StateView>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NSelect, NSwitch, NTimePicker } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { ROLE_OPTIONS } from './chatUtils';

const emit = defineEmits(['open']);
const toast = useToastStore();
const data = ref(null);
const error = ref('');
const busy = ref('');
const toggling = ref(false);
const askRun = ref(false);
const cfg = reactive({ time: null, until: null, enabled: true, skip_empty: true, roles: [] });
const state = computed(() => (data.value ? 'ready' : error.value ? 'error' : 'loading'));

async function load() {
  error.value = '';
  try {
    data.value = await chatApi.assistant();
    Object.assign(cfg, { time: data.value.time, until: data.value.until, enabled: data.value.system_enabled, skip_empty: data.value.skip_empty });
  } catch (e) { error.value = e.message; }
}
async function toggle(v) {
  toggling.value = true;
  try {
    await chatApi.setAssistant(v);
    toast.push(v ? 'Đã bật bản tin buổi sáng' : 'Đã tắt bản tin buổi sáng', 'ok');
    await load();
  } catch (e) { toast.push(e.message, 'danger'); } finally { toggling.value = false; }
}
async function preview() {
  busy.value = 'preview';
  try {
    const r = await chatApi.previewAssistant();
    emit('open', r.conversation_id);
  } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = ''; }
}
async function save() {
  busy.value = 'save';
  try {
    const body = { time: cfg.time, until: cfg.until, enabled: cfg.enabled, skip_empty: cfg.skip_empty };
    if (cfg.roles.length) body.roles = cfg.roles;
    await chatApi.assistantSettings(body);
    toast.push('Đã lưu cấu hình trợ lý', 'ok');
    await load();
  } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = ''; }
}
async function run() {
  busy.value = 'run';
  try {
    const r = await chatApi.runAssistant();
    toast.push(`Đã gửi ${r.sent} bản tin`, 'ok');
    askRun.value = false;
  } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = ''; }
}
onMounted(load);
</script>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; align-items: start; }
h3 { font-size: 15px; margin-bottom: 8px; }
p { font-size: 13.5px; color: var(--ink-soft); }
.line { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 12px 0 4px; }
</style>
