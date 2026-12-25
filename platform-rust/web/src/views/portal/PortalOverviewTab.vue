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
    <div v-if="blocks.length" class="po-grid">
      <section v-for="b in blocks" :key="b.key" class="po-block">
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
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { fmtDate, userInitials } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const props = defineProps({
  profile: { type: Object, default: null },
  blocks: { type: Array, default: () => [] }
});

const deptText = computed(() => [props.profile?.department_name, props.profile?.parent_department_name].filter(Boolean).join(', '));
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
  .po-profile, .po-grid { grid-template-columns: 1fr; }
  .po-kv { grid-template-columns: 115px 1fr; }
}
</style>
