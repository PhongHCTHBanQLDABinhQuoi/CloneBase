<template>
  <BaseCard>
    <h3 class="adm-h">Giới hạn truy cập theo địa chỉ mạng</h3>
    <p class="faint">Mỗi dòng một địa chỉ hoặc dải, ví dụ 10.1.0.0/16. Để trống là không giới hạn.</p>
    <p class="faint">Địa chỉ của bạn theo máy chủ: <b>{{ yourIp || '—' }}</b></p>
    <p v-if="local" class="warn" role="alert">Máy chủ đang thấy bạn là địa chỉ nội bộ. Nếu người dùng đi qua proxy hoặc đường hầm, cần bật TRUST_PROXY, nếu không giới hạn này không có tác dụng.</p>
    <NInput v-model:value="text" type="textarea" :rows="4" :input-props="{ 'aria-label': 'Danh sách địa chỉ được phép' }" />
    <BaseButton style="margin-top: 8px" :loading="busy" @click="save">Lưu giới hạn</BaseButton>
  </BaseCard>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import { adminApi } from '@/api/admin';
import { useAction } from './shared';

const text = ref('');
const yourIp = ref('');
const local = computed(() => yourIp.value === '127.0.0.1' || yourIp.value === '::1');
const { busy, run } = useAction();
async function load() {
  await run(async () => {
    const r = await adminApi.ipAllowlist();
    text.value = r.entries.join('\n');
    yourIp.value = r.your_ip || '';
  });
}
const save = () => run(() => adminApi.saveIpAllowlist(text.value.split('\n').map((s) => s.trim()).filter(Boolean)), 'Đã lưu giới hạn truy cập');
onMounted(load);
</script>

<style scoped>
.warn { color: var(--danger); font-size: 13px; }
</style>
