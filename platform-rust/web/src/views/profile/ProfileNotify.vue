<template>
  <section class="card">
    <h3>Thông báo qua email</h3>
    <StateView :state="state" :message="error" :rows="3" @retry="load">
      <p v-if="!prefs.enabled" class="faint">Hệ thống chưa cấu hình máy chủ thư nên chưa gửi email. Liên hệ quản trị hệ thống.</p>
      <template v-else>
        <p class="faint">Chọn nhóm thông báo muốn nhận thêm qua email. Thông báo trong hệ thống vẫn hiện đầy đủ.</p>
        <p v-if="!prefs.email" class="pn-warn">
          Bạn chưa khai báo email nên chưa nhận được thư. <RouterLink to="/profile">Cập nhật ở thẻ Thông tin</RouterLink>.
        </p>
        <p v-else class="faint">Thư gửi tới: <b>{{ prefs.email }}</b></p>
        <div class="pn-actions">
          <BaseButton variant="secondary" size="sm" @click="selected = prefs.categories.map((c) => c.key)">Chọn tất cả</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="selected = []">Bỏ chọn tất cả</BaseButton>
        </div>
        <div class="pn-list">
          <label v-for="c in prefs.categories" :key="c.key">
            <input v-model="selected" type="checkbox" :value="c.key" />
            <span>{{ c.label }}</span>
          </label>
        </div>
        <BaseButton variant="primary" :loading="saving" @click="save">Lưu lựa chọn</BaseButton>
      </template>
    </StateView>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';

const toast = useToastStore();
const prefs = ref({ enabled: false, email: null, categories: [] });
const selected = ref([]);
const state = ref('loading');
const error = ref('');
const saving = ref(false);

async function load() {
  state.value = 'loading';
  try {
    prefs.value = await api.get('/api/me/notify-prefs');
    selected.value = [...(prefs.value.selected || [])];
    state.value = 'ready';
  } catch (e) {
    error.value = e?.message || 'Không tải được lựa chọn.';
    state.value = 'error';
  }
}

async function save() {
  saving.value = true;
  try {
    const r = await api.put('/api/me/notify-prefs', { categories: selected.value });
    selected.value = r?.selected || selected.value;
    toast.push('Đã lưu lựa chọn nhận email.', 'success');
  } catch (e) {
    toast.push(e?.message || 'Không lưu được.', 'error');
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; max-width: 640px; }
.pn-actions { display: flex; gap: 8px; margin-bottom: 10px; }
.pn-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; }
.pn-list label { display: flex; gap: 8px; align-items: center; min-height: 28px; }
.pn-warn { color: var(--warn); }
</style>
