<template>
  <div>
    <PageHeader title="Quản lý Tài sản" subtitle="Sổ tài sản công, cấp phát – điều chuyển, kiểm kê và hao mòn">
      <template #actions>
        <BaseButton variant="secondary" size="sm" @click="refresh"><AppIcon name="refresh" :size="15" /><span>Tải lại</span></BaseButton>
        <template v-if="meta?.perm?.manage">
          <BaseButton variant="secondary" @click="openMove('allocate', [])">Lập biên bản</BaseButton>
          <BaseButton @click="openForm(null)"><AppIcon name="plus" :size="16" /><span>Ghi tăng tài sản</span></BaseButton>
        </template>
      </template>
    </PageHeader>

    <div v-if="codeLookup.loading" class="info-banner" role="status">
      <AppIcon name="search" :size="15" />
      <span>Đang tra cứu tài sản theo mã QR <b>{{ codeLookup.code }}</b>…</span>
    </div>
    <div v-else-if="codeLookup.error" class="error-banner" role="alert" style="margin-bottom: 12px">
      <span><strong>Không mở được tài sản mã “{{ codeLookup.code }}”:</strong> {{ codeLookup.error }}</span>
      <BaseButton variant="secondary" size="sm" @click="clearCodeLookup">Về sổ tài sản</BaseButton>
    </div>

    <StateView :state="state" :message="error" @retry="load()">
      <template v-if="meta">
        <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục tài sản" @update:model-value="switchTab" />

        <AssetListTab v-if="tab === 'list'" :meta="meta" :version="version" @open="openAsset" @move="openMove" />
        <MineTab v-else-if="tab === 'mine'" :version="version" @open="openAsset" @open-move="openMoveDetail" @report="(a) => openMove('report', [a])" @open-dept="go({ tab: 'list', scope: 'dept', asset: null, move: null })" @changed="version++" />
        <MovesTab v-else-if="tab === 'moves'" :meta="meta" :version="version" @open="openMoveDetail" />
        <template v-else-if="tab === 'audits'">
          <AuditDetail v-if="auditId" :key="auditId" :audit-id="auditId" :meta="meta" @back="go({ audit: null })" />
          <AuditsTab v-else :meta="meta" :version="version" @open="openAudit" />
        </template>
        <ReportsTab v-else-if="tab === 'reports'" :meta="meta" :sub="reportSub" @update:sub="(r) => go({ tab: 'reports', r })" />
        <ImportTab v-else-if="tab === 'import'" @changed="refresh" />
        <CatalogTab v-else-if="tab === 'catalog'" :meta="meta" @changed="load(true)" />
        <SettingsTab v-else-if="tab === 'settings'" :meta="meta" @changed="load(true)" />

        <AssetDrawer
          :asset-id="assetId"
          :meta="meta"
          :version="version"
          @close="go({ asset: null })"
          @edit="openForm"
          @move="(type, a) => openMove(type, [a])"
          @open-move="openMoveDetail"
          @open-audit="openAudit"
          @changed="version++"
        />
        <MoveDrawer :move-id="moveId" @close="go({ move: null })" @changed="version++" @open-asset="openAsset" />
        <AssetFormModal :open="form.open" :asset="form.asset" :meta="meta" @close="form.open = false" @saved="onAssetSaved" />
        <MoveFormModal :open="move.open" :type="move.type" :assets="move.assets" :meta="meta" @close="move.open = false" @saved="onMoveSaved" />
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import AssetListTab from './assets/AssetListTab.vue';
import MineTab from './assets/MineTab.vue';
import MovesTab from './assets/MovesTab.vue';
import AuditsTab from './assets/AuditsTab.vue';
import AuditDetail from './assets/AuditDetail.vue';
import ReportsTab from './assets/ReportsTab.vue';
import ImportTab from './assets/ImportTab.vue';
import CatalogTab from './assets/CatalogTab.vue';
import SettingsTab from './assets/SettingsTab.vue';
import AssetDrawer from './assets/AssetDrawer.vue';
import MoveDrawer from './assets/MoveDrawer.vue';
import AssetFormModal from './assets/AssetFormModal.vue';
import MoveFormModal from './assets/MoveFormModal.vue';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { assetsApi } from '@/api/assets';
import { FILTER_KEYS, useLoader } from './assets/assetsShared';

const { route, router, getParam } = useUrlQuery();
const { data: meta, state, error, load } = useLoader(() => assetsApi.meta());
load();

// Hỗ trợ cả ?asset=/?move=/?audit= và liên kết thông báo /assets/{id}, /assets/code/{mã}, /assets/moves/{id}, /assets/audits/{id}, /assets/reports.
const seg = computed(() => route.path.replace(/^\/assets\/?/, '').split('/').filter(Boolean));
const fromPath = (name) => (seg.value[0] === name ? Number(seg.value[1]) || null : null);
const qrCode = computed(() => {
  if (seg.value[0] !== 'code' || !seg.value[1]) return '';
  try { return decodeURIComponent(seg.value[1]).trim(); } catch { return seg.value[1].trim(); }
});
const assetId = computed(() => Number(getParam('asset')) || (/^\d+$/.test(seg.value[0] || '') ? Number(seg.value[0]) : null));
const moveId = computed(() => Number(getParam('move')) || fromPath('moves'));
const auditId = computed(() => Number(getParam('audit')) || fromPath('audits'));

const codeLookup = reactive({ loading: false, error: '', code: '' });
async function resolveQrCode(code) {
  if (!code) {
    codeLookup.loading = false;
    codeLookup.error = '';
    codeLookup.code = '';
    return;
  }
  codeLookup.loading = true;
  codeLookup.error = '';
  codeLookup.code = code;
  try {
    const res = await assetsApi.lookup(code);
    if (res?.id && /^\d+$/.test(String(res.id))) {
      codeLookup.loading = false;
      router.replace({ path: '/assets', query: { asset: String(res.id) } });
      return;
    }
    codeLookup.error = 'Không tìm thấy tài sản tương ứng với mã này.';
  } catch (e) {
    codeLookup.error = e?.message || 'Không tra cứu được mã tài sản.';
  } finally {
    codeLookup.loading = false;
  }
}
function clearCodeLookup() {
  codeLookup.error = '';
  codeLookup.code = '';
  router.replace({ path: '/assets' });
}
watch(qrCode, (c) => { resolveQrCode(c); }, { immediate: true });

const tabs = computed(() => {
  const p = meta.value?.perm || {};
  // Ẩn/hiện đúng theo cờ máy chủ trả.
  const list = p.all || p.manage || !!p.deptIds?.length;
  const audits = p.all || p.manage || !!meta.value?.audit_member;
  return [
    { key: 'mine', label: 'Của tôi' },
    ...(list ? [{ key: 'list', label: 'Sổ tài sản' }] : []),
    { key: 'moves', label: 'Biến động' },
    ...(audits ? [{ key: 'audits', label: 'Kiểm kê' }] : []),
    ...(p.report ? [{ key: 'reports', label: 'Báo cáo' }] : []),
    ...(p.manage ? [{ key: 'import', label: 'Nhập Excel/CSV' }, { key: 'catalog', label: 'Danh mục' }, { key: 'settings', label: 'Cấu hình' }] : [])
  ];
});
const tab = computed(() => {
  const p = meta.value?.perm || {};
  const home = p.manage || p.deptIds?.length ? 'list' : 'mine';
  const want = ['mine', 'moves', 'audits', 'reports'].includes(seg.value[0]) ? seg.value[0] : getParam('tab') || (auditId.value ? 'audits' : home);
  return tabs.value.some((t) => t.key === want) ? want : tabs.value.some((t) => t.key === home) ? home : 'mine';
});
const reportSub = computed(() => {
  const r = getParam('r') || (seg.value[0] === 'reports' ? getParam('tab') : '');
  return ['summary', 'fixed-register', 'tools', 'movements', 'depreciation'].includes(r) ? r : 'summary';
});

const version = ref(0);
const form = reactive({ open: false, asset: null });
const move = reactive({ open: false, type: 'allocate', assets: [] });

// Luôn đưa về /assets?..., chuyển id nằm trong đường dẫn (liên kết thông báo) sang query.
function go(patch) {
  const next = { ...route.query };
  if (seg.value.length) Object.assign(next, { tab: tab.value, r: tab.value === 'reports' ? reportSub.value : null, asset: assetId.value, move: moveId.value, audit: auditId.value });
  Object.assign(next, patch);
  for (const k of Object.keys(next)) if (!next[k]) delete next[k];
  router.replace({ path: '/assets', query: next });
}
const switchTab = (key) => go({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, null])), tab: key, audit: null, asset: null, move: null, r: null });
const openAsset = (id) => go({ asset: id, move: null });
const openMoveDetail = (id) => go({ move: id, asset: null });
const openAudit = (id) => go({ tab: 'audits', audit: id, asset: null, move: null });

function openForm(asset) {
  form.asset = asset;
  form.open = true;
}
function openMove(type, assets) {
  move.type = type;
  move.assets = assets;
  move.open = true;
}
function onAssetSaved(id) {
  form.open = false;
  version.value++;
  if (id) openAsset(id);
}
function onMoveSaved(id) {
  move.open = false;
  version.value++;
  openMoveDetail(id);
}
function refresh() {
  version.value++;
  load(true);
}
</script>
