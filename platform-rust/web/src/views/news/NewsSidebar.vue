<template>
  <aside class="ns-col">
    <!-- Về đơn vị -->
    <section v-if="pages.length" class="ns-card">
      <div class="ns-head"><h4>Về đơn vị</h4></div>
      <div class="ns-list">
        <button v-for="p in pages" :key="p.key" type="button" class="ns-item" @click="$emit('open-unit', p.key)">
          <span class="ns-item-lbl">{{ p.title }}</span>
          <StatusChip v-if="isRecent(p.updated_at)" tone="accent">Mới</StatusChip>
        </button>
      </div>
    </section>

    <!-- Kênh của tôi -->
    <section class="ns-card">
      <div class="ns-head">
        <h4>Kênh của tôi</h4>
        <div style="display: flex; gap: 4px">
          <button v-if="sidebar?.can_create_channel" type="button" class="ns-link" @click="$emit('create-channel')">+ Tạo</button>
          <button type="button" class="ns-link" @click="$emit('manage-channels')">Quản lý</button>
        </div>
      </div>
      <div class="ns-list">
        <button type="button" :class="['ns-item', { active: !activeChannelId }]" @click="$emit('select-channel', null)">
          <span class="ns-item-lbl">Bảng tin chung</span>
        </button>
        <button
          v-for="ch in sidebar?.channels || []"
          :key="ch.id"
          type="button"
          :class="['ns-item', { active: Number(activeChannelId) === Number(ch.id) }]"
          @click="$emit('select-channel', ch.id)"
        >
          <span class="ns-item-lbl">{{ ch.name }}</span>
          <span v-if="ch.unread" class="ns-badge tabular">{{ ch.unread }}</span>
        </button>
      </div>
    </section>

    <!-- Sự kiện sắp tới -->
    <section v-if="(sidebar?.events || []).length" class="ns-card">
      <div class="ns-head"><h4>Sự kiện sắp tới</h4></div>
      <div class="ns-list">
        <button v-for="ev in sidebar.events" :key="ev.id" type="button" class="ns-ev" @click="$emit('open-post', ev.id)">
          <div class="ns-ev-date tabular">
            <b>{{ dayOf(ev.start_at) }}</b>
            <small>T{{ monthOf(ev.start_at) }}</small>
          </div>
          <div class="ns-ev-body">
            <div class="ns-ev-title">{{ ev.title }}</div>
            <div class="faint">{{ ev.location || timeOf(ev.start_at) }}</div>
          </div>
        </button>
      </div>
    </section>

    <!-- Bình chọn chờ bạn -->
    <section v-if="(sidebar?.polls || []).length" class="ns-card">
      <div class="ns-head"><h4>Bình chọn chờ bạn</h4></div>
      <div class="ns-list">
        <button v-for="pl in sidebar.polls" :key="pl.id" type="button" class="ns-item" @click="$emit('open-post', pl.id)">
          <div class="ns-poll-wrap">
            <div class="ns-item-lbl">{{ pl.title }}</div>
            <div v-if="pl.deadline" class="faint">Hạn: {{ fmtDate(pl.deadline) }}</div>
          </div>
        </button>
      </div>
    </section>

    <!-- Sinh nhật sắp tới (CHỈ ngày/tháng, tuyệt đối không hiện năm sinh) -->
    <section class="ns-card">
      <div class="ns-head"><h4>Sinh nhật sắp tới</h4></div>
      <div v-if="!(sidebar?.birthdays || []).length" class="faint">Không có sinh nhật trong {{ sidebar?.birthday_days || 14 }} ngày tới.</div>
      <ul v-else class="ns-simple">
        <li v-for="b in sidebar.birthdays" :key="b.id || b.user_id">
          <span>{{ b.full_name }}</span>
          <span class="faint tabular">{{ formatDayMonth(b.day_month || b.birthday || b.date) }}</span>
        </li>
      </ul>
      <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border)">
        <NCheckbox :checked="Boolean(sidebar?.prefs?.hide_birthday)" @update:checked="toggleHideBirthday">
          <span class="faint">Không hiện sinh nhật của tôi</span>
        </NCheckbox>
      </div>
    </section>

    <!-- Thành viên mới -->
    <section v-if="(sidebar?.new_members || []).length" class="ns-card">
      <div class="ns-head"><h4>Thành viên mới ({{ sidebar?.new_member_count || sidebar.new_members.length }})</h4></div>
      <ul class="ns-simple">
        <li v-for="m in sidebar.new_members" :key="m.id">
          <span>{{ m.full_name }}</span>
          <span class="faint">{{ m.department_name || '' }}</span>
        </li>
      </ul>
    </section>
  </aside>
</template>

<script setup>
import { NCheckbox } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import StatusChip from '@/components/ui/StatusChip.vue';

defineProps({
  sidebar: { type: Object, default: () => ({}) },
  pages: { type: Array, default: () => [] },
  activeChannelId: { type: [Number, String], default: null }
});

const emit = defineEmits(['open-unit', 'select-channel', 'create-channel', 'manage-channels', 'open-post', 'prefs-changed']);
const toast = useToastStore();

function isRecent(dt) {
  if (!dt) return false;
  const ms = Date.now() - new Date(String(dt).replace(' ', 'T')).getTime();
  return ms >= 0 && ms <= 7 * 86400 * 1000;
}
function dayOf(s) { return String(s || '').slice(8, 10) || '--'; }
function monthOf(s) { return Number(String(s || '').slice(5, 7)) || '-'; }
function timeOf(s) { return String(s || '').slice(11, 16) || ''; }
function formatDayMonth(val) {
  const s = String(val || '');
  const m = s.match(/(\d{2})[-/](\d{2})$/) || s.match(/^\d{4}-(\d{2})-(\d{2})/);
  if (!m) return s.slice(0, 5);
  return s.match(/^\d{4}-/) ? `${m[2]}/${m[1]}` : `${m[1]}/${m[2]}`;
}

async function toggleHideBirthday(val) {
  try {
    await newsApi.savePrefs({ hide_birthday: val });
    toast.push('Đã lưu tùy chọn hiển thị sinh nhật.', 'success');
    emit('prefs-changed');
  } catch (e) { toast.push(e.message || 'Không lưu được tùy chọn.', 'error'); }
}
</script>

<style scoped>
.ns-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ns-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 13px 14px; }
.ns-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.ns-head h4 { margin: 0; font-size: 13px; font-weight: 700; color: var(--ink); }
.ns-link { border: none; background: transparent; color: var(--accent-strong); font-size: 12px; font-weight: 600; padding: 0; }
.ns-list { display: flex; flex-direction: column; gap: 4px; }
.ns-item {
  width: 100%; border: none; background: transparent; text-align: left;
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  padding: 6px 8px; border-radius: var(--r-xs); font-size: 13px; color: var(--ink-soft);
}
.ns-item:hover { background: var(--row-hover); color: var(--ink); }
.ns-item.active { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.ns-item-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.ns-badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: var(--r-pill); background: var(--danger); color: #fff; font-size: 10.5px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.ns-ev {
  width: 100%; border: none; background: var(--surface-2); border-radius: var(--r-sm);
  display: flex; align-items: center; gap: 9px; padding: 7px 8px; text-align: left;
}
.ns-ev:hover { background: var(--accent-soft); }
.ns-ev-date {
  width: 38px; height: 38px; border-radius: var(--r-xs); background: var(--surface); border: 1px solid var(--border);
  display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1.05; flex-shrink: 0;
}
.ns-ev-date b { font-size: 14px; color: var(--accent-strong); }
.ns-ev-date small { font-size: 10px; color: var(--ink-faint); }
.ns-ev-body { min-width: 0; flex: 1; }
.ns-ev-title { font-size: 12.5px; font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ns-poll-wrap { min-width: 0; flex: 1; }
.ns-simple { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; }
.ns-simple li { display: flex; justify-content: space-between; gap: 8px; }
</style>
