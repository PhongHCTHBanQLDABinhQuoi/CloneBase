<template>
  <div class="hk">
    <h4>Khóa gọi webhook</h4>
    <p class="faint">Hệ thống ngoài gửi POST kèm khóa này để chạy luật, nội dung JSON gồm <code>title</code> và <code>body</code>. Tạo khóa mới thì khóa cũ hết hiệu lực.</p>
    <template v-if="hook">
      <p class="hk-warn" role="alert">Chép ngay: khóa chỉ hiện một lần.</p>
      <pre class="au-pre">{{ sample }}</pre>
      <BaseButton variant="secondary" size="sm" @click="copy">Sao chép lệnh</BaseButton>
    </template>
    <BaseButton v-else size="sm" :loading="busy" @click="create">Tạo khóa</BaseButton>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { automationApi } from '@/api/automation';
import BaseButton from '@/components/ui/BaseButton.vue';
import { useToastStore } from '@/stores/toast';

const props = defineProps({ ruleId: { type: Number, required: true } });
const toast = useToastStore();
const hook = ref(null);
const busy = ref(false);
watch(() => props.ruleId, () => { hook.value = null; });

const sample = computed(() => hook.value && `curl -X POST ${window.location.origin}${hook.value.path} \\\n  -H "X-Hook-Token: ${hook.value.token}" \\\n  -d '{"title":"...","body":"..."}'`);

async function create() {
  busy.value = true;
  try { hook.value = await automationApi.createHook(props.ruleId); }
  catch (e) { toast.push(e.message, 'danger'); }
  finally { busy.value = false; }
}
async function copy() {
  try { await navigator.clipboard.writeText(sample.value); toast.push('Đã sao chép', 'ok'); }
  catch { toast.push('Không sao chép được, hãy bôi đen và chép tay', 'warn'); }
}
</script>

<style scoped>
.hk { margin: 12px 0; }
.hk h4 { margin: 0 0 4px; }
.hk-warn { color: var(--danger); font-size: 13px; }
.hk pre { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
