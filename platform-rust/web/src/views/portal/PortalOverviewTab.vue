<template>
  <div class="po-stack">
    <!-- Profile & Reporting Line -->
    <section v-if="profile" class="po-profile">
      <div class="po-prof-main">
        <div class="po-id">
          <span class="po-av">{{ userInitials(profile.full_name || profile.username) }}</span>
          <div>
            <h2>{{ profile.full_name || profile.username }}</h2>
            <div class="muted">{{ profile.title || profile.position_name || 'Cán bộ / Viên chức' }}</div>
            <div class="faint">{{ deptText }}</div>
          </div>
        </div>
        <dl class="po-kv">
          <dt>Tên đăng nhập</dt><dd>@{{ profile.username }}</dd>
          <template v-if="profile.employee_code"><dt>Mã nhân sự</dt><dd class="mono">{{ profile.employee_code }}</dd></template>
          <dt>Phòng / tổ</dt><dd>{{ deptText || 'Chưa cập nhật' }}<span v-if="profile.colleagues" class="faint"> ({{ profile.colleagues }} đồng nghiệp)</span></dd>
          <dt>Ngày vào làm</dt>
          <dd>
            <template v-if="profile.seniority?.since">{{ fmtDate(profile.seniority.since) }}<span v-if="profile.seniority.basis && profile.seniority.basis !== 'Ngày vào làm'" class="faint"> ({{ profile.seniority.basis }})</span></template>
            <span v-else class="faint">Chưa cập nhật</span>
          </dd>
          <dt>Thâm niên</dt><dd><b>{{ profile.seniority?.text || 'Chưa cập nhật' }}</b></dd>
          <template v-if="profile.phone"><dt>Điện thoại</dt><dd>{{ profile.phone }}</dd></template>
          <template v-if="profile.email"><dt>Email</dt><dd>{{ profile.email }}</dd></template>
          <template v-if="profile.roles?.length"><dt>Vai trò</dt><dd>{{ profile.roles.join(', ') }}</dd></template>
          <template v-if="profile.direct_reports"><dt>Quản lý trực tiếp</dt><dd>{{ profile.direct_reports }} nhân sự</dd></template>
        </dl>
      </div>

      <div class="po-managers">
        <h4>Người quản lý của tôi</h4>
        <div v-if="profile.manager" class="po-person">
          <span class="po-av sm">{{ userInitials(profile.manager.full_name) }}</span>
          <div style="min-width: 0; flex: 1">
            <div class="faint">{{ profile.manager_is_declared ? 'Quản lý trực tiếp' : 'Quản lý trực tiếp (trưởng phòng)' }}</div>
            <b>{{ profile.manager.full_name }}</b>
            <div class="faint">{{ profile.manager.title || profile.manager.position_name || '' }}</div>
          </div>
        </div>
        <div v-else class="faint">Chưa khai báo quản lý trực tiếp.</div>

        <div v-if="profile.dept_head" class="po-person">
          <span class="po-av sm">{{ userInitials(profile.dept_head.full_name) }}</span>
          <div style="min-width: 0; flex: 1">
            <div class="faint">Phụ trách phòng</div>
            <b>{{ profile.dept_head.full_name }}</b>
            <div class="faint">{{ profile.dept_head.title || profile.dept_head.position_name || '' }}</div>
          </div>
        </div>

        <div v-if="profile.leader" class="po-person">
          <span class="po-av sm">{{ userInitials(profile.leader.full_name) }}</span>
          <div style="min-width: 0; flex: 1">
            <div class="faint">Lãnh đạo Ban phụ trách</div>
            <b>{{ profile.leader.full_name }}</b>
            <div class="faint">{{ profile.leader.title || profile.leader.position_name || '' }}</div>
          </div>
        </div>
      </div>
    </section>

    <!-- Blocks Grid -->
    <div v-if="blocks.length" class="po-tools">
      <BaseButton variant="secondary" size="sm" :aria-pressed="editing" @click="editing = !editing">
        <AppIcon name="sliders" :size="14" /><span>{{ editing ? 'Xong' : 'Tùy chỉnh khối' }}</span>
      </BaseButton>
      <BaseButton v-if="editing && (hidden.length || order.length)" variant="secondary" size="sm" :disabled="saving" @click="save([], [])">Về mặc định</BaseButton>
    </div>
    <div v-if="editing && hiddenBlocks.length" class="po-hidden">
      <span class="faint">Đang ẩn:</span>
      <button v-for="b in hiddenBlocks" :key="b.key" type="button" :disabled="saving" @click="show(b.key)">
        <AppIcon name="eye" :size="13" /> Hiện “{{ b.title }}”
      </button>
    </div>

    <div v-if="blocks.length" class="po-grid">
      <section
        v-for="(b, idx) in shown"
        :key="b.key"
        :class="['po-block', { editing }]"
        :draggable="editing"
        @dragstart="dragKey = b.key"
        @dragover.prevent="editing"
        @drop.prevent="dropOn(b.key)"
      >
        <div v-if="editing" class="po-edit">
          <AppIcon name="grip" :size="14" />
          <button type="button" :disabled="saving || idx === 0" :aria-label="`Đưa khối ${b.title} lên trước`" @click="move(idx, -1)"><AppIcon name="arrowUp" :size="14" /></button>
          <button type="button" :disabled="saving || idx === shown.length - 1" :aria-label="`Đưa khối ${b.title} ra sau`" @click="move(idx, 1)"><AppIcon name="arrowDown" :size="14" /></button>
          <button type="button" :disabled="saving" :aria-label="`Ẩn khối ${b.title}`" @click="hide(b.key)"><AppIcon name="eyeOff" :size="14" /> Ẩn</button>
        </div>
        <div class="po-bhead">
          <h3>{{ b.title }}</h3>
          <RouterLink v-if="b.link" :to="normLink(b.link)" class="po-link">
            <span>Mở</span>
            <AppIcon name="chevronRight" :size="14" />
          </RouterLink>
        </div>

        <div v-if="b.error" class="po-err">
          <AppIcon name="alertTriangle" :size="14" />
          <span>{{ b.error }}. Các khối khác vẫn hiển thị bình thường.</span>
        </div>

        <template v-else>
          <div v-for="(it, i) in b.items || []" :key="i" class="po-stat-row">
            <span class="muted">{{ it.label }}</span>
            <RouterLink v-if="it.link" :to="normLink(it.link)" :class="['po-val', `t-${it.tone || ''}`]">{{ it.value }}</RouterLink>
            <span v-else :class="['po-val', `t-${it.tone || ''}`]">{{ it.value }}</span>
          </div>

          <div v-if="(b.list || []).length" class="po-list">
            <component
              v-for="(x, j) in b.list"
              :key="j"
              :is="x.link ? RouterLink : 'div'"
              :to="x.link ? normLink(x.link) : undefined"
              class="po-list-item"
            >
              <div style="min-width: 0; flex: 1">
                <div class="po-li-t">{{ x.title }}</div>
                <div v-if="x.subtitle" class="faint po-li-s">{{ x.subtitle }}</div>
              </div>
              <StatusChip v-if="x.badge" :tone="mapTone(x.badgeColor)">{{ x.badge }}</StatusChip>
            </component>
          </div>

          <div v-if="!(b.items || []).length && !(b.list || []).length" class="faint" style="margin-top: 6px">
            {{ b.empty || 'Chưa có dữ liệu.' }}
          </div>
          <div v-if="b.note" class="faint" style="margin-top: 8px">{{ b.note }}</div>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { fmtDate, userInitials } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { portalApi } from '@/api/portal';
import { useToastStore } from '@/stores/toast';

const props = defineProps({
  profile: { type: Object, default: null },
  blocks: { type: Array, default: () => [] }
});

const deptText = computed(() => [props.profile?.department_name, props.profile?.parent_department_name].filter(Boolean).join(', '));
const toast = useToastStore();
const editing = ref(false);
const saving = ref(false);
const hidden = ref([]);
const order = ref([]);
const dragKey = ref('');

// Khối người dùng đã xếp đứng trước theo đúng thứ tự; khối mới xuất hiện giữ thứ tự máy chủ ở phía sau.
const sorted = computed(() => {
  const rank = (b) => {
    const i = order.value.indexOf(b.key);
    return i < 0 ? order.value.length + props.blocks.indexOf(b) : i;
  };
  return [...props.blocks].sort((a, b) => rank(a) - rank(b));
});
const shown = computed(() => sorted.value.filter((b) => !hidden.value.includes(b.key)));
const hiddenBlocks = computed(() => sorted.value.filter((b) => hidden.value.includes(b.key)));

async function save(nextHidden, nextOrder) {
  saving.value = true;
  try {
    const res = await portalApi.savePrefs({ hidden_blocks: nextHidden, block_order: nextOrder });
    hidden.value = res?.hidden_blocks || [];
    order.value = res?.block_order || [];
  } catch (e) {
    toast.push(e.message || 'Không lưu được cách bày khối.', 'danger');
  } finally {
    saving.value = false;
  }
}
const hide = (key) => save([...hidden.value, key], order.value);
const show = (key) => save(hidden.value.filter((k) => k !== key), order.value);
function reorder(keys) {
  return save(hidden.value, [...keys, ...hiddenBlocks.value.map((b) => b.key)]);
}
function move(i, d) {
  const keys = shown.value.map((b) => b.key);
  [keys[i], keys[i + d]] = [keys[i + d], keys[i]];
  reorder(keys);
}
function dropOn(target) {
  if (!editing.value || !dragKey.value || dragKey.value === target) return;
  const keys = shown.value.map((b) => b.key).filter((k) => k !== dragKey.value);
  keys.splice(keys.indexOf(target), 0, dragKey.value);
  dragKey.value = '';
  reorder(keys);
}

onMounted(async () => {
  try {
    const p = await portalApi.prefs();
    hidden.value = p?.hidden_blocks || [];
    order.value = p?.block_order || [];
  } catch {
    // Không đọc được tùy chọn: hiện đủ khối theo thứ tự mặc định.
  }
});

function normLink(link) {
  const s = String(link || '/portal').replace(/^#/, '');
  return s.startsWith('/') ? s : `/${s}`;
}
function mapTone(c) {
  if (c === 'red') return 'danger';
  if (c === 'orange' || c === 'amber') return 'review';
  if (c === 'green') return 'done';
  if (c === 'blue') return 'info';
  return 'todo';
}
</script>

<style scoped>
.po-stack { display: flex; flex-direction: column; gap: 16px; }
.po-profile {
  display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 24px;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; box-shadow: var(--sh-1);
}
.po-id { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }
.po-id h2 { margin: 0 0 2px; font-size: 19px; }
.po-av { width: 52px; height: 52px; border-radius: 50%; background: var(--accent); color: #fff; font-weight: 700; font-size: 17px; display: grid; place-items: center; flex-shrink: 0; }
.po-av.sm { width: 34px; height: 34px; font-size: 12px; }
.po-kv { display: grid; grid-template-columns: 140px 1fr; gap: 6px 12px; margin: 0; font-size: 13px; }
.po-kv dt { color: var(--ink-faint); }
.po-kv dd { margin: 0; }
.po-managers h4 { margin: 0 0 10px; font-size: 14px; }
.po-person { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-top: 1px solid var(--border); font-size: 13px; }
.po-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; align-items: start; }
.po-block { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; box-shadow: var(--sh-1); }
.po-bhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--border); margin-bottom: 6px; }
.po-bhead h3 { margin: 0; font-size: 14.5px; }
.po-link { display: inline-flex; align-items: center; gap: 2px; font-size: 12.5px; font-weight: 600; color: var(--accent-strong); }
.po-err { display: flex; align-items: flex-start; gap: 6px; font-size: 12.5px; color: var(--warn); background: var(--warn-soft); padding: 8px 10px; border-radius: var(--r-sm); }
.po-stat-row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.po-val { font-weight: 700; }
.po-val.t-red { color: var(--danger); }
.po-val.t-orange { color: var(--warn); }
.po-val.t-green { color: var(--ok); }
.po-val.t-blue { color: var(--accent-strong); }
.po-list { display: flex; flex-direction: column; margin-top: 4px; }
.po-list-item { display: flex; align-items: center; gap: 8px; padding: 7px 4px; border-bottom: 1px solid var(--border); }
.po-list-item:last-child { border-bottom: none; }
.po-list-item:hover { background: var(--row-hover); }
.po-li-t { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.po-li-s { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 1024px) { .po-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 768px) {
  .po-profile, .po-grid { grid-template-columns: minmax(0, 1fr); }
  .po-kv { grid-template-columns: 115px 1fr; }
}
.po-tools { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: -6px; }
.po-hidden { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.po-hidden button { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 4px 10px; border: 1px dashed var(--border-strong); border-radius: var(--r-pill); background: var(--surface); font-size: 12.5px; }
.po-block.editing { border-style: dashed; cursor: grab; }
.po-edit { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; color: var(--ink-faint); }
.po-edit button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 32px; min-height: 32px; border: 1px solid var(--border); border-radius: var(--r-xs); background: var(--surface); font-size: 12px; }
.po-edit button:disabled { opacity: 0.4; }
</style>
