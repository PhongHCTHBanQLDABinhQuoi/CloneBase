<template>
  <div>
    <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 14px">
      <button v-for="s in subs" :key="s.key" type="button" :class="['nkb-chip', { active: sub === s.key }]" @click="sub = s.key; load()">{{ s.label }}</button>
      <span v-if="sub === 'articles'" style="margin-left: auto; display: inline-flex; gap: 8px; flex-wrap: wrap">
        <BaseButton v-if="canManageKb" variant="secondary" size="sm" @click="catsOpen = true">Chuyên mục tri thức</BaseButton>
        <BaseButton v-if="canManageKb" variant="primary" size="sm" @click="openNewKb">Viết bài tri thức</BaseButton>
      </span>
      <BaseButton v-if="sub === 'library' && canManageLib" variant="primary" size="sm" style="margin-left: auto" @click="openNewLib">Thêm tài liệu</BaseButton>
    </div>

    <!-- Articles -->
    <template v-if="sub === 'articles'">
      <div class="nkb-tags" role="group" aria-label="Kiểu xem">
        <button type="button" :class="['nkb-tag', { active: !treeView }]" :aria-pressed="!treeView" @click="treeView = false; loadKb()">Danh sách</button>
        <button type="button" :class="['nkb-tag', { active: treeView }]" :aria-pressed="treeView" @click="treeView = true">Dạng cây</button>
      </div>
      <NewsKbTree v-if="treeView" @open="openKb" />
      <template v-else>
      <FilterBar v-model="q" placeholder="Tìm bài tri thức..." @update:model-value="loadKb()">
        <NSelect v-model:value="catId" :options="kbCats.map((c) => ({ value: c.id, label: c.name }))" clearable placeholder="Chuyên mục" style="width: 180px" @update:value="loadKb()" />
        <NCheckbox v-model:checked="onlyMine" @update:checked="loadKb()">Của tôi</NCheckbox>
        <NCheckbox v-model:checked="onlyDraft" @update:checked="loadKb()">Nháp</NCheckbox>
        <NCheckbox v-model:checked="onlyFollowing" @update:checked="loadKb()">Đang theo dõi</NCheckbox>
        <NSelect :value="tag || null" :options="popularTags.map((t) => ({ value: t.tag, label: `${t.tag} (${t.count})` }))" clearable filterable placeholder="Nhãn" style="width: 160px" @update:value="(v) => { tag = v || ''; loadKb(); }" />
      </FilterBar>
      <div v-if="popularTags.length" class="nkb-tags" role="group" aria-label="Nhãn phổ biến">
        <span class="faint">Nhãn phổ biến:</span>
        <button v-for="t in popularTags" :key="t.tag" type="button" :class="['nkb-tag', { active: tag === t.tag }]" :aria-pressed="tag === t.tag" @click="tag = tag === t.tag ? '' : t.tag; loadKb()">{{ t.tag }} ({{ t.count }})</button>
      </div>
      <StateView :state="kbState" icon="book" title="Chưa có bài tri thức nào" :message="errorMsg" @retry="loadKb">
        <div class="nkb-grid">
          <article v-for="a in articles" :key="a.id" class="nkb-card" @click="openKb(a.id)">
            <div style="display: flex; justify-content: space-between; gap: 6px">
              <StatusChip v-if="a.status === 'draft'" tone="todo">Nháp</StatusChip>
              <StatusChip v-else tone="info">{{ a.category_name || 'Tri thức' }}</StatusChip>
              <span class="faint tabular">v{{ a.version || 1 }}</span>
            </div>
            <h4><button type="button" class="nkb-open" @click.stop="openKb(a.id)">{{ a.title }}</button></h4>
            <p class="faint">{{ a.match || a.excerpt || '' }}</p>
            <div v-if="a.tags?.length" class="nkb-tags" style="margin: 0"><span v-for="t in a.tags" :key="t" class="nkb-tag">{{ t }}</span></div>
            <div class="faint">{{ a.author_name || '' }} · {{ a.view_count || 0 }} lượt xem · {{ a.follower_count || 0 }} theo dõi<template v-if="a.file_count"> · {{ a.file_count }} tệp</template></div>
          </article>
        </div>
        <NPagination v-if="kbTotal > KB_SIZE" :page="kbPage" :page-size="KB_SIZE" :item-count="kbTotal" style="margin-top: 12px; justify-content: center" @update:page="loadKb" />
      </StateView>
      </template>
    </template>

    <!-- Library -->
    <template v-else-if="sub === 'library'">
      <FilterBar v-model="libQ" placeholder="Tìm theo tên, mô tả, nội dung tệp..." @update:model-value="loadLib()">
        <NSelect v-model:value="libType" :options="libTypes.map((t) => ({ value: t, label: t }))" clearable placeholder="Loại tài liệu" style="width: 170px" @update:value="loadLib()" />
        <NSelect v-model:value="libFormat" :options="['PDF', 'Word', 'Excel', 'PowerPoint'].map((t) => ({ value: t, label: t }))" clearable placeholder="Định dạng" style="width: 140px" @update:value="loadLib()" />
      </FilterBar>
      <StateView :state="libState" icon="folder" title="Chưa có tài liệu phù hợp" :message="errorMsg" @retry="loadLib()">
        <div class="nkb-grid">
          <article v-for="l in libItems" :key="l.id" class="nkb-card nkb-lib">
            <img v-if="l.cover_file_id" class="nkb-cover" :src="`/api/files/${l.cover_file_id}?inline=1`" alt="" loading="lazy" />
            <div v-else class="nkb-cover nkb-fmt">{{ l.format || 'Tệp' }}</div>
            <div style="display: flex; gap: 4px; flex-wrap: wrap">
              <StatusChip v-if="l.doc_type" tone="info">{{ l.doc_type }}</StatusChip>
              <StatusChip tone="todo">{{ l.format }}</StatusChip>
            </div>
            <h4>{{ l.title }}</h4>
            <p v-if="l.match || l.description" class="faint">{{ l.match || l.description }}</p>
            <div class="faint">
              <template v-if="l.issued_date">Ban hành {{ fmtDate(l.issued_date) }} · </template>{{ fmtSize(l.size) }} · {{ l.download_count || 0 }} lượt tải
            </div>
            <div style="display: flex; gap: 4px; flex-wrap: wrap">
              <a v-if="l.format === 'PDF'" class="nkb-view" :href="`/api/news/library/${l.id}/download?inline=1`" target="_blank" rel="noopener">Xem</a>
              <BaseButton variant="ghost" size="sm" @click="downloadLib(l)">Tải</BaseButton>
              <BaseButton v-if="canManageLib" variant="ghost" size="sm" @click="openEditLib(l)">Sửa</BaseButton>
              <BaseButton v-if="canManageLib" variant="ghost" size="sm" @click="delLibTarget = l">Xóa</BaseButton>
            </div>
          </article>
        </div>
        <NPagination v-if="libTotal > LIB_SIZE" :page="libPage" :page-size="LIB_SIZE" :item-count="libTotal" style="margin-top: 12px; justify-content: center" @update:page="loadLib" />
      </StateView>
    </template>

    <!-- Leaderboard (FIXED: score field!) -->
    <template v-else>
      <div style="display: flex; gap: 10px; align-items: center; margin-bottom: 12px; flex-wrap: wrap">
        <NSelect v-model:value="lbPeriod" :options="[{ value: 'month', label: 'Theo tháng' }, { value: 'year', label: 'Theo năm' }]" style="width: 140px" @update:value="loadLb" />
        <NDatePicker v-if="lbPeriod === 'month'" v-model:formatted-value="lbMonth" type="month" value-format="yyyy-MM" format="MM/yyyy" :clearable="false" aria-label="Chọn tháng" style="width: 140px" @update:formatted-value="loadLb" />
        <NDatePicker v-else v-model:formatted-value="lbYear" type="year" value-format="yyyy" format="yyyy" :clearable="false" aria-label="Chọn năm" style="width: 120px" @update:formatted-value="loadLb" />
        <span class="faint">Điểm thưởng hiện tại của tôi: <b class="tabular">{{ pointsMe?.balance ?? 0 }}</b></span>
      </div>
      <DataTable :columns="lbCols" :rows="leaderboard" :clickable="false" :pagination="false" />
      <p v-if="weights" class="faint">Tổng điểm = trả lời được chấp nhận × {{ weights.accepted }} + bình chọn nhận × {{ weights.vote }} + bài tri thức × {{ weights.kb }} + điểm thưởng nhận.</p>
      <h4 class="nkb-h">Biến động điểm thưởng của tôi</h4>
      <DataTable :columns="ptCols" :rows="pointRows" :clickable="false" empty-text="Chưa có biến động điểm." />
    </template>

    <!-- KB Editor -->
    <BaseModal :open="kbModal" :title="kbForm.id ? 'Sửa bài tri thức' : 'Viết bài tri thức mới'" width="760px" @close="kbModal = false">
      <div class="field-group"><label>Tiêu đề *</label><NInput v-model:value="kbForm.title" /></div>
      <div class="field-row">
        <div class="field-group"><label>Chuyên mục</label><NSelect v-model:value="kbForm.category_id" :options="kbCats.map((c) => ({ value: c.id, label: c.name }))" clearable /></div>
        <div class="field-group"><label>Trạng thái</label><NSelect v-model:value="kbForm.status" :options="[{ value: 'published', label: 'Xuất bản' }, { value: 'draft', label: 'Nháp' }]" /></div>
      </div>
      <div class="field-group"><label>Nhãn (gõ rồi nhấn Enter, tối đa 15)</label><NDynamicTags v-model:value="kbForm.tags" :max="15" /></div>
      <div class="field-group">
        <label>Tệp đính kèm</label>
        <div class="nkb-tags" style="margin: 0">
          <span v-for="fl in kbFiles" :key="fl.id" class="nkb-tag">{{ fl.original_name }} <button type="button" class="nkb-x" :aria-label="`Bỏ tệp ${fl.original_name}`" @click="kbFiles = kbFiles.filter((x) => x.id !== fl.id)">×</button></span>
          <input type="file" multiple aria-label="Chọn tệp đính kèm" @change="onPickKbFiles" />
        </div>
      </div>
      <div class="field-group"><label>Nội dung (định dạng)</label><RichTextEditor v-model="kbForm.body" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ghi chú thay đổi (lưu phiên bản)</label><NInput v-model:value="kbForm.note" /></div>
      <template #footer><BaseButton variant="ghost" @click="kbModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="saveKb">Lưu bài</BaseButton></template>
    </BaseModal>

    <!-- KB Detail Drawer -->
    <DetailDrawer :open="!!kbDetail" :title="kbDetail?.title || ''" width="680" @close="kbDetail = null">
      <div v-if="kbDetail" style="display: flex; flex-direction: column; gap: 12px">
        <div class="faint">v{{ kbDetail.version || 1 }} · {{ kbDetail.author_name }} · {{ kbDetail.view_count || 0 }} lượt xem · {{ kbDetail.follower_count || 0 }} người theo dõi</div>
        <div v-if="kbDetail.tags?.length" class="nkb-tags" style="margin: 0"><span v-for="t in kbDetail.tags" :key="t" class="nkb-tag">{{ t }}</span></div>
        <div v-if="kbDetail.source_post" class="faint">Đúc kết từ câu hỏi <router-link :to="{ path: '/news', query: { post: kbDetail.source_post.id } }">{{ kbDetail.source_post.title }}</router-link></div>
        <div class="nkb-html" v-html="sanitizeHtml(kbDetail.body || '')" />
        <NewsKbPlace :article-id="kbDetail.id" :version="kbDetail.version || 0" :can-edit="Boolean(kbDetail.perm?.edit)" />
        <details v-if="kbDetail.versions?.length" class="nkb-versions">
          <summary>Lịch sử phiên bản ({{ kbDetail.versions.length }})</summary>
          <ul>
            <li v-for="v in kbDetail.versions" :key="v.id">
              <span>v{{ v.version }} · {{ fmtDateTime(v.created_at) }} · {{ v.created_by_name }}<template v-if="v.note"> — {{ v.note }}</template></span>
              <BaseButton variant="ghost" size="sm" @click="openVersion(v.id)">Xem</BaseButton>
            </li>
          </ul>
        </details>
        <AttachmentsPanel entity="news_kb" :entity-id="kbDetail.id" :can-upload="Boolean(kbDetail.perm?.edit)" />
        <CommentsPanel entity="news_kb" :entity-id="kbDetail.id" />
      </div>
      <template #footer v-if="kbDetail">
        <BaseButton :variant="kbDetail.following ? 'primary' : 'secondary'" :aria-pressed="!!kbDetail.following" @click="toggleKbFollow">{{ kbDetail.following ? 'Bỏ theo dõi' : 'Theo dõi' }}</BaseButton>
        <BaseButton v-if="kbDetail.perm?.edit && kbDetail.status === 'draft'" variant="primary" @click="publishKb">Đăng bài</BaseButton>
        <BaseButton v-if="kbDetail.perm?.edit" variant="secondary" @click="editKb(kbDetail)">Sửa</BaseButton>
        <BaseButton v-if="kbDetail.perm?.delete" variant="danger" @click="delKbTarget = kbDetail">Xóa</BaseButton>
      </template>
    </DetailDrawer>

    <BaseModal :open="!!version" :title="version ? `Phiên bản v${version.version}: ${version.title}` : ''" width="720px" @close="version = null">
      <div v-if="version" class="nkb-html" v-html="sanitizeHtml(version.body || '')" />
      <template #footer>
        <BaseButton variant="ghost" @click="version = null">Đóng</BaseButton>
        <BaseButton v-if="kbDetail?.perm?.edit" variant="primary" @click="restoreVersion">Khôi phục thành bản hiện hành</BaseButton>
      </template>
    </BaseModal>
    <NewsKbCategories v-if="catsOpen" :categories="kbCats" @close="catsOpen = false" @changed="loadKb" />

    <!-- Add / edit Library Doc -->
    <BaseModal :open="libModal" :title="libForm.id ? 'Sửa tài liệu thư viện' : 'Thêm tài liệu thư viện'" width="480px" @close="libModal = false">
      <div class="field-group"><label>Tên tài liệu *</label><NInput v-model:value="libForm.title" /></div>
      <div class="field-row">
        <div class="field-group"><label>Loại tài liệu</label><NSelect v-model:value="libForm.doc_type" :options="libTypes.map((t) => ({ value: t, label: t }))" clearable placeholder="Chọn loại..." /></div>
        <div class="field-group"><label>Ngày ban hành</label><NDatePicker v-model:formatted-value="libForm.issued_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div class="field-group"><label>Mô tả</label><NInput v-model:value="libForm.description" type="textarea" :rows="2" /></div>
      <div class="field-group"><label>Tệp {{ libForm.id ? '(chọn để thay tệp)' : '*' }}</label><input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" aria-label="Tệp tài liệu" @change="onPickLibFile($event, 'file_id')" /></div>
      <div class="field-group"><label>Ảnh bìa (JPG, PNG, WebP)</label><input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Ảnh bìa" @change="onPickLibFile($event, 'cover_file_id')" /></div>
      <template #footer><BaseButton variant="ghost" @click="libModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!libForm.title.trim() || (!libForm.id && !libForm.file_id)" @click="saveLib">{{ libForm.id ? 'Lưu' : 'Thêm tài liệu' }}</BaseButton></template>
    </BaseModal>

    <ConfirmModal :open="!!delKbTarget" title="Xóa bài tri thức" ok-text="Xóa" danger @close="delKbTarget = null" @confirm="doDeleteKb" />
    <ConfirmModal :open="!!delLibTarget" title="Xóa tài liệu" ok-text="Xóa" danger @close="delLibTarget = null" @confirm="doDeleteLib" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NDynamicTags, NInput, NPagination, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime, fmtSize, sanitizeHtml, todayIso } from '@/utils/format';
import NewsKbCategories from './NewsKbCategories.vue';
import NewsKbTree from './NewsKbTree.vue';
import NewsKbPlace from './NewsKbPlace.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import RichTextEditor from '@/components/shared/RichTextEditor.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';

const props = defineProps({ initialKbId: { type: [Number, String], default: null } });
const toast = useToastStore();

const subs = [
  { key: 'articles', label: 'Bài tri thức' },
  { key: 'library', label: 'Thư viện tài liệu' },
  { key: 'leaderboard', label: 'Bảng xếp hạng' }
];
const sub = ref('articles');
const loading = ref(false);
const errorMsg = ref('');

const articles = ref([]);
const kbCats = ref([]);
const canManageKb = ref(false);
const q = ref('');
const catId = ref(null);
const onlyMine = ref(false);
const treeView = ref(false);
const onlyDraft = ref(false);
const onlyFollowing = ref(false);
const KB_SIZE = 24;
const LIB_SIZE = 24;
const kbPage = ref(1);
const kbTotal = ref(0);
const kbFiles = ref([]);
const libPage = ref(1);
const libTotal = ref(0);
const libTypes = ref([]);
const libType = ref(null);
const libFormat = ref(null);
const lbMonth = ref(todayIso().slice(0, 7));
const lbYear = ref(todayIso().slice(0, 4));
const weights = ref(null);
const POINT_LABEL = { bounty_hold: 'Treo thưởng', bounty_award: 'Nhận thưởng', bounty_revoke: 'Thu lại', bounty_refund: 'Hoàn điểm' };
const kbModal = ref(false);
const kbForm = reactive({ id: null, title: '', category_id: null, status: 'published', body: '', note: '', tags: [] });
const kbDetail = ref(null);
const delKbTarget = ref(null);
const popularTags = ref([]);
const tag = ref('');
const version = ref(null);
const catsOpen = ref(false);

const libItems = ref([]);
const canManageLib = ref(false);
const libQ = ref('');
const libModal = ref(false);
const libForm = reactive({ id: null, title: '', doc_type: null, description: '', issued_date: null, file_id: null, cover_file_id: null });
const delLibTarget = ref(null);

const lbPeriod = ref('month');
const leaderboard = ref([]);
const pointsMe = ref(null);

const ptCols = [
  { key: 'when', label: 'Thời điểm', width: 140 },
  { key: 'kind', label: 'Loại', width: 120 },
  { key: 'post_title', label: 'Câu hỏi', minWidth: 180 },
  { key: 'amount', label: 'Điểm', width: 80, align: 'right' }
];
const pointRows = computed(() => (pointsMe.value?.items || []).map((x) => ({
  ...x, when: fmtDateTime(x.created_at), kind: POINT_LABEL[x.reason] || x.reason, amount: x.delta > 0 ? `+${x.delta}` : x.delta
})));
const lbCols = [
  { key: 'rank', label: 'Hạng', width: 70, align: 'center' },
  { key: 'full_name', label: 'Nhân sự', minWidth: 180 },
  { key: 'accepted', label: 'Được chấp nhận', width: 130, align: 'right' },
  { key: 'votes', label: 'Bình chọn', width: 95, align: 'right' },
  { key: 'kb', label: 'Bài tri thức', width: 105, align: 'right' },
  { key: 'bounty', label: 'Thưởng', width: 85, align: 'right' },
  { key: 'score', label: 'Tổng điểm', width: 100, align: 'right' }
];
const kbState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !articles.value.length ? 'empty' : 'ready'));
const libState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !libItems.value.length ? 'empty' : 'ready'));

async function loadKb(p = 1) {
  kbPage.value = typeof p === 'number' ? p : 1;
  loading.value = true; errorMsg.value = '';
  try {
    newsApi.kbTags().then((t) => { popularTags.value = Array.isArray(t) ? t.slice(0, 20) : []; }).catch(() => {});
    const [r, c] = await Promise.all([
      newsApi.kbList({ tag: tag.value, q: q.value.trim(), category_id: catId.value || '', mine: onlyMine.value ? 1 : '', status: onlyDraft.value ? 'draft' : '', following: onlyFollowing.value ? 1 : '', page: kbPage.value, size: KB_SIZE }),
      newsApi.kbCategories().catch(() => [])
    ]);
    articles.value = r?.items || (Array.isArray(r) ? r : []);
    kbTotal.value = r?.total ?? articles.value.length;
    canManageKb.value = Boolean(r?.can_manage);
    kbCats.value = Array.isArray(c) ? c : [];
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function loadLib(p = 1) {
  libPage.value = typeof p === 'number' ? p : 1;
  loading.value = true; errorMsg.value = '';
  try {
    const r = await newsApi.libraryList({ q: libQ.value.trim(), doc_type: libType.value || '', format: libFormat.value || '', page: libPage.value, size: LIB_SIZE });
    libItems.value = r?.items || (Array.isArray(r) ? r : []);
    canManageLib.value = Boolean(r?.can_manage);
    libTotal.value = r?.total ?? libItems.value.length;
    libTypes.value = r?.types || [];
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
async function loadLb() {
  const when = lbPeriod.value === 'month' ? { month: lbMonth.value } : { year: lbYear.value };
  const [lb, pm] = await Promise.allSettled([newsApi.leaderboard({ period: lbPeriod.value, ...when }), newsApi.pointsMe()]);
  if (lb.status === 'fulfilled') { leaderboard.value = lb.value?.items || []; weights.value = lb.value?.weights || null; }
  if (pm.status === 'fulfilled') pointsMe.value = pm.value;
}
function load() { if (sub.value === 'articles') loadKb(); else if (sub.value === 'library') loadLib(); else loadLb(); }

function openNewKb() { Object.assign(kbForm, { id: null, title: '', category_id: null, status: 'published', body: '', note: '', tags: [] }); kbFiles.value = []; kbModal.value = true; }
async function onPickKbFiles(e) {
  if (!e.target.files?.length) return;
  try { kbFiles.value = kbFiles.value.concat((await api.upload(e.target.files)) || []); } catch (er) { toast.push(er.message, 'error'); }
  e.target.value = '';
}
function editKb(a) { kbDetail.value = null; Object.assign(kbForm, { id: a.id, title: a.title, category_id: a.category_id, status: a.status, body: a.body || '', note: '', tags: [...(a.tags || [])] }); kbFiles.value = []; kbModal.value = true; }
async function toggleKbFollow() {
  try { await newsApi.kbFollow(kbDetail.value.id, !kbDetail.value.following); kbDetail.value.following = !kbDetail.value.following; }
  catch (e) { toast.push(e.message, 'error'); }
}
async function publishKb() {
  const id = kbDetail.value.id;
  try { await newsApi.kbUpdate(id, { status: 'published', note: 'Đăng bản nháp' }); toast.push('Đã đăng bài.', 'success'); await openKb(id); loadKb(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function openVersion(vid) {
  try { version.value = await newsApi.kbVersion(kbDetail.value.id, vid); } catch (e) { toast.push(e.message, 'error'); }
}
async function restoreVersion() {
  const id = kbDetail.value.id;
  try { await newsApi.kbRestoreVersion(id, version.value.id); version.value = null; toast.push('Đã khôi phục phiên bản.', 'success'); await openKb(id); loadKb(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function openKb(id) { try { kbDetail.value = await newsApi.kbDetail(id); } catch (e) { toast.push(e.message, 'error'); } }
async function saveKb() {
  try {
    const body = { ...kbForm, file_ids: kbFiles.value.map((x) => x.id) };
    if (kbForm.id) await newsApi.kbUpdate(kbForm.id, body);
    else await newsApi.kbCreate(body);
    kbModal.value = false; toast.push('Đã lưu bài tri thức.', 'success'); loadKb();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function doDeleteKb() { try { await newsApi.kbDelete(delKbTarget.value.id); delKbTarget.value = null; kbDetail.value = null; loadKb(); } catch (e) { toast.push(e.message, 'error'); } }

function openNewLib() { Object.assign(libForm, { id: null, title: '', doc_type: null, description: '', issued_date: null, file_id: null, cover_file_id: null }); libModal.value = true; }
function openEditLib(l) { Object.assign(libForm, { id: l.id, title: l.title, doc_type: l.doc_type || null, description: l.description || '', issued_date: l.issued_date ? String(l.issued_date).slice(0, 10) : null, file_id: null, cover_file_id: null }); libModal.value = true; }
async function onPickLibFile(e, key) {
  const file = e.target.files?.[0]; if (!file) return;
  try { const r = await api.upload([file]); libForm[key] = r?.[0]?.id || null; } catch (er) { toast.push(er.message, 'error'); }
}
async function saveLib() {
  const { id, file_id, cover_file_id, ...rest } = libForm;
  const body = { ...rest, doc_type: rest.doc_type || '', issued_date: rest.issued_date || '', ...(file_id ? { file_id } : {}), ...(cover_file_id ? { cover_file_id } : {}) };
  try {
    if (id) await newsApi.libraryUpdate(id, body); else await newsApi.libraryCreate(body);
    libModal.value = false; toast.push('Đã lưu tài liệu.', 'success'); loadLib(id ? libPage.value : 1);
  } catch (e) { toast.push(e.message, 'error'); }
}
async function downloadLib(l) { try { await api.download(`/api/news/library/${l.id}/download`, l.original_name || `tai-lieu-${l.id}`); } catch (e) { toast.push(e.message, 'error'); } }
async function doDeleteLib() { try { await newsApi.libraryDelete(delLibTarget.value.id); delLibTarget.value = null; loadLib(); } catch (e) { toast.push(e.message, 'error'); } }

watch(() => props.initialKbId, (id) => { if (id) openKb(id); });
onMounted(load);
watch(() => props.initialKbId, (id) => { if (id) openKb(id); }, { immediate: true });
</script>

<style scoped>
.nkb-chip { padding: 6px 13px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.nkb-chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.nkb-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.nkb-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; cursor: pointer; display: flex; flex-direction: column; gap: 6px; }
.nkb-card:hover { border-color: var(--accent); }
.nkb-card h4 { margin: 0; font-size: 14px; }
.nkb-card p { margin: 0; font-size: 12.5px; }
.nkb-open { border: none; background: none; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.nkb-lib { cursor: default; }
.nkb-cover { width: 100%; height: 120px; object-fit: cover; border-radius: var(--r-sm); }
.nkb-fmt { display: grid; place-items: center; background: var(--surface-3); color: var(--ink-soft); font-weight: 700; }
.nkb-view { font-size: 13px; align-self: center; padding: 0 8px; }
.nkb-h { margin: 16px 0 8px; font-size: 13.5px; }
.nkb-x { border: none; background: none; padding: 0 2px; cursor: pointer; color: var(--ink-soft); }
.nkb-html { font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
.nkb-tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 12px; }
.nkb-tag { padding: 3px 10px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); font-size: 12px; color: var(--ink-soft); }
.nkb-tag.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.nkb-versions summary { cursor: pointer; font-weight: 600; font-size: 13px; }
.nkb-versions ul { list-style: none; margin: 6px 0 0; padding: 0; }
.nkb-versions li { display: flex; justify-content: space-between; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12.5px; padding: 4px 0; border-bottom: 1px solid var(--border); }
@media (max-width: 900px) { .nkb-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .nkb-grid { grid-template-columns: 1fr; } }
</style>
