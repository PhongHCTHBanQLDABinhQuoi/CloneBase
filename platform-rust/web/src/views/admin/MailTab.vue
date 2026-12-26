<template>
  <StateView :state="list.state" :message="list.message" @retry="list.load">
    <div class="adm-split">
      <BaseCard>
        <h3 class="adm-h">Máy chủ thư (SMTP)</h3>
        <div class="adm-grid">
          <div class="field-group"><label>Máy chủ</label><NInput v-model:value="f.host" :maxlength="200" /></div>
          <div class="field-group"><label>Cổng</label><NInputNumber v-model:value="f.port" :min="1" :max="65535" :precision="0" style="width: 100%" /></div>
          <div class="field-group"><label>Bảo mật</label><NSelect v-model:value="f.secure" :options="secureOptions" /></div>
          <div class="field-group"><label>Tài khoản SMTP</label><NInput v-model:value="f.user" :maxlength="200" :input-props="{ autocomplete: 'off' }" /></div>
          <div class="field-group">
            <label>Mật khẩu SMTP</label>
            <NInput v-model:value="pass" type="password" :placeholder="list.data?.pass_set ? 'Đã đặt — để trống để giữ nguyên' : 'Chưa đặt'" :disabled="clearPass" :input-props="{ autocomplete: 'new-password' }" />
          </div>
          <div class="field-group"><label>Địa chỉ người gửi</label><NInput v-model:value="f.from_addr" :maxlength="200" /></div>
          <div class="field-group"><label>Tên người gửi</label><NInput v-model:value="f.from_name" :maxlength="120" /></div>
          <div class="field-group"><label>Địa chỉ truy cập hệ thống</label><NInput v-model:value="f.app_url" :maxlength="300" placeholder="https://..." /></div>
        </div>
        <div class="adm-row" style="justify-content: space-between">
          <NCheckbox v-if="list.data?.pass_set" v-model:checked="clearPass">Xóa mật khẩu đã lưu</NCheckbox>
          <span v-else />
          <BaseButton :loading="busy" @click="save">Lưu</BaseButton>
        </div>
      </BaseCard>

      <BaseCard>
        <h3 class="adm-h">Tình trạng gửi thư</h3>
        <div class="adm-row" style="margin-bottom: 10px">
          <StatusChip :tone="list.data?.configured ? 'done' : 'review'">{{ list.data?.configured ? 'Đã cấu hình' : 'Chưa cấu hình, hệ thống chưa gửi email' }}</StatusChip>
          <StatusChip v-if="list.data?.pass_set" tone="info">Mật khẩu SMTP đã đặt</StatusChip>
        </div>
        <div v-if="list.data?.transport === 'file'" class="adm-note" role="alert">
          <b>Chế độ kiểm thử:</b> thư được ghi ra tệp, không gửi thật tới người nhận.
        </div>
        <div class="adm-kv"><span>Đã gửi 24 giờ</span><span>{{ list.data?.stats?.sent24h ?? 0 }}</span></div>
        <div class="adm-kv"><span>Đang chờ</span><span>{{ list.data?.stats?.pending ?? 0 }}</span></div>
        <div class="adm-kv"><span>Lỗi</span><span>{{ list.data?.stats?.failed ?? 0 }}</span></div>
        <div v-if="list.data?.stats?.last_error" class="adm-kv"><span>Lỗi gần nhất</span><span>{{ list.data.stats.last_error }}</span></div>
        <div class="field-group" style="margin-top: 14px"><label>Gửi thư thử tới (để trống: email của bạn)</label><NInput v-model:value="to" /></div>
        <div class="adm-row">
          <BaseButton variant="secondary" :loading="busy" @click="test">Gửi thử</BaseButton>
          <BaseButton variant="warn" :disabled="!list.data?.stats?.failed" @click="retry">Gửi lại thư lỗi</BaseButton>
        </div>
        <p class="faint">Gửi thử dùng cấu hình đã lưu.</p>
      </BaseCard>
    </div>
  </StateView>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StateView from '@/components/shared/StateView.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { adminApi } from '@/api/admin';
import { useAction, useConfirm, useLoader } from './shared';

const secureOptions = [{ value: 'starttls', label: 'STARTTLS' }, { value: 'tls', label: 'TLS' }, { value: 'none', label: 'Không mã hóa' }];
const KEYS = ['host', 'port', 'secure', 'user', 'from_addr', 'from_name', 'app_url'];
const list = useLoader(() => adminApi.mail());
const f = reactive({});
const pass = ref('');
const clearPass = ref(false);
const to = ref('');
const { busy, run } = useAction();
const confirm = useConfirm();

async function reload() {
  await list.load();
  if (list.data) for (const k of KEYS) f[k] = list.data[k] ?? '';
}
async function save() {
  const body = {};
  for (const k of KEYS) if (f[k] !== (list.data?.[k] ?? '') && f[k] !== null) body[k] = f[k];
  if (clearPass.value) body.clear_pass = true;
  else if (pass.value) body.pass = pass.value;
  const ok = await run(() => adminApi.saveMail(body), 'Đã lưu cấu hình thư');
  if (ok) {
    pass.value = '';
    clearPass.value = false;
    reload();
  }
}
async function test() {
  await run(() => adminApi.testMail(to.value.trim()), 'Đã gửi thư thử');
}
function retry() {
  confirm.ask({
    title: 'Gửi lại thư lỗi',
    message: 'Đưa toàn bộ thư lỗi trở lại hàng đợi?',
    danger: false,
    action: () => run(async () => {
      await adminApi.retryMail();
      reload();
    }, 'Đã xếp lại thư lỗi')
  });
}

onMounted(reload);
</script>
