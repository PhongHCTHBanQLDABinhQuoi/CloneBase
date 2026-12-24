<template>
  <div>
    <PageHeader
      title="Quy trình nghiệp vụ"
      subtitle="Điều phối phiếu nhiều bước, checklist bước, liên kết đề xuất / công việc / eSign, lưu trữ và thống kê hiệu suất"
      badge="workflow"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Khởi tạo phiếu</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Việc của tôi" :value="counts.mine ?? activeCount" icon="workflow" tone="accent" hint="Đang chờ xử lý" />
      <StatTile label="Quá hạn bước" :value="counts.overdue ?? 0" icon="alert" tone="warn" hint="Cần ưu tiên xử lý" />
      <StatTile label="Hoàn thành" :value="counts.tabs?.done ?? doneCount" icon="check" tone="ok" hint="Đã kết thúc luồng" />
      <StatTile label="Mẫu quy trình" :value="templates.length" icon="list" tone="info" hint="Luồng chuẩn hóa" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục quy trình" />

    <!-- TAB: REPORTS -->
    <template v-if="activeTab === 'reports'">
      <div class="report-grid">
        <BaseCard>
          <div class="card-head">
            <div>
              <h3 class="sec-h">Thống kê theo người xử lý</h3>
              <p class="faint" style="margin: 2px 0 0">Tổng hợp số lượt xử lý, đúng hạn và trễ hạn</p>
            </div>
          </div>
          <SkeletonBlock v-if="loading" :count="3" :height="48" />
          <EmptyState v-else-if="!handlerStats.length" icon="chart" title="Chưa có dữ liệu thống kê" description="Thống kê được tổng hợp khi có lượt xử lý phiếu." />
          <DataTable v-else :columns="handlerCols" :rows="handlerStats" :clickable="false">
            <template #cell-full_name="{ row }">
              <div class="cell-primary">{{ row.full_name || row.username || '—' }}</div>
              <div class="faint cell-sub">{{ row.department_name || 'Đơn vị' }}</div>
            </template>
            <template #cell-avg_hours="{ value }"><span class="mono">{{ value != null ? `${value}g` : '—' }}</span></template>
          </DataTable>
        </BaseCard>

        <BaseCard>
          <div class="card-head">
            <div>
              <h3 class="sec-h">Thống kê theo mẫu quy trình</h3>
              <p class="faint" style="margin: 2px 0 0">Phân tích thời gian xử lý trung bình từng bước</p>
            </div>
            <NSelect v-model:value="reportTemplateId" :options="templateOptions" placeholder="Chọn mẫu..." class="filter-sel" style="width: 220px" @update:value="loadTemplateStats" />
          </div>
          <div v-if="tplStats?.totals" class="kpi-strip">
            <StatusChip tone="info">Tổng: {{ tplStats.totals.total ?? 0 }}</StatusChip>
            <StatusChip tone="doing">Đang mở: {{ tplStats.totals.active ?? 0 }}</StatusChip>
            <StatusChip tone="done">Hoàn thành: {{ tplStats.totals.done ?? 0 }}</StatusChip>
            <StatusChip tone="warn">Quá hạn: {{ tplStats.totals.overdue ?? 0 }}</StatusChip>
          </div>
          <EmptyState v-if="!tplStats?.steps?.length" icon="workflow" title="Chọn mẫu để xem thống kê" description="Dữ liệu từng bước sẽ hiển thị tại đây." />
          <DataTable v-else :columns="stepStatCols" :rows="tplStats.steps" :clickable="false" />
        </BaseCard>
      </div>
    </template>

    <!-- TAB: JOBS / MINE / ARCHIVED / TEMPLATES -->
    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm mã phiếu, tiêu đề, tên quy trình, nhãn...">
        <NSelect v-if="activeTab !== 'templates'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
        <NSelect v-if="activeTab !== 'templates' && tagsCatalog.length" v-model:value="tagFilter" :options="tagFilterOptions" aria-label="Lọc nhãn" class="filter-sel" />
      </FilterBar>

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được dữ liệu quy trình:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

      <EmptyState
        v-else-if="!filteredRows.length"
        icon="workflow"
        :title="search || statusFilter !== 'all' || tagFilter !== 'all' ? 'Không có phiếu phù hợp' : 'Chưa có dữ liệu trong mục này'"
        description="Nhấn Khởi tạo phiếu để mở luồng xử lý từ mẫu quy trình có sẵn."
      >
        <template #action>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <BaseButton v-if="search || statusFilter !== 'all' || tagFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
            <BaseButton size="sm" @click="openCreate">Khởi tạo phiếu</BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable
        v-else
        :columns="activeColumns"
        :rows="filteredRows"
        :selected-key="detail?.id ?? null"
        @row-click="openDetail"
      >
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title || row.name }}</div>
          <div class="faint cell-sub">{{ row.code || `#${row.id}` }}{{ row.template_name ? ` · ${row.template_name}` : '' }}{{ row.assignee_name ? ` · ${row.assignee_name}` : '' }}</div>
        </template>
        <template #cell-step_due_at="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
        <template #cell-status="{ row }">
          <div style="display: flex; gap: 6px; flex-wrap: wrap">
            <StatusChip :tone="statusTone(row.status)">{{ row.status_label || statusLabel(row.status) }}</StatusChip>
            <StatusChip v-if="row.urgent" tone="danger">Khẩn</StatusChip>
            <StatusChip v-if="row.overdue" tone="warn">Quá hạn</StatusChip>
          </div>
        </template>
      </DataTable>
    </template>

    <!-- DETAIL DRAWER -->
    <DetailDrawer :open="drawerOpen" :title="detail?.title || detail?.name || 'Chi tiết quy trình'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || detail?.name || 'Chi tiết quy trình' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="mono">{{ detail.code || `#${detail.id}` }}</span>
            <StatusChip v-if="detail.status" :tone="statusTone(detail.status)">{{ detail.status_label || statusLabel(detail.status) }}</StatusChip>
            <StatusChip v-if="detail.urgent" tone="danger">Khẩn</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <!-- TEMPLATE DETAIL -->
        <template v-if="activeTab === 'templates'">
          <div class="kv-list">
            <div class="kv"><span class="kv-k">Mã mẫu</span><span class="kv-v mono">{{ detail.code || detail.code_prefix || '—' }}</span></div>
            <div v-if="detail.department_name" class="kv"><span class="kv-k">Đơn vị</span><span class="kv-v">{{ detail.department_name }}</span></div>
            <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
          </div>
          <div v-if="detail.steps?.length" style="margin-top: 16px">
            <div class="sec-kicker">Các bước quy trình ({{ detail.steps.length }})</div>
            <div class="sub-box">
              <div v-for="st in detail.steps" :key="st.id" class="sub-row">
                <strong>Bước {{ st.step_no }}: {{ st.name }}</strong>
                <span class="faint mono">{{ st.duration_days ? `${st.duration_days} ngày` : '—' }}</span>
              </div>
            </div>
          </div>
        </template>

        <!-- JOB DETAIL -->
        <template v-else>
          <div class="kv-list">
            <div v-if="detail.template?.name || detail.template_name" class="kv"><span class="kv-k">Quy trình</span><span class="kv-v">{{ detail.template?.name || detail.template_name }}</span></div>
            <div v-if="detail.current_step?.name" class="kv"><span class="kv-k">Bước hiện tại</span><span class="kv-v">Bước {{ detail.current_step.step_no }} · {{ detail.current_step.name }}</span></div>
            <div v-if="detail.assignee_name" class="kv"><span class="kv-k">Người xử lý</span><span class="kv-v">{{ detail.assignee_name }}</span></div>
            <div v-if="detail.creator_name" class="kv"><span class="kv-k">Người tạo</span><span class="kv-v">{{ detail.creator_name }}</span></div>
            <div v-if="detail.step_due_at" class="kv"><span class="kv-k">Hạn bước</span><span class="kv-v mono">{{ formatDateTime(detail.step_due_at) }}</span></div>
            <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
          </div>

          <!-- DYNAMIC FORM DATA -->
          <div v-if="detailFieldEntries.length" style="margin-top: 16px">
            <div class="sec-kicker">Thông tin biểu mẫu</div>
            <div class="kv-list">
              <div v-for="item in detailFieldEntries" :key="item.key" class="kv">
                <span class="kv-k">{{ item.label }}</span>
                <span class="kv-v">{{ item.value }}</span>
              </div>
            </div>
          </div>

          <!-- TAGS -->
          <div style="margin-top: 16px">
            <div class="sec-head-row">
              <span class="sec-kicker" style="margin: 0">Nhãn phân loại</span>
              <BaseButton v-if="detail.perm?.tags" size="sm" variant="ghost" @click="openTagsModal">Quản lý nhãn</BaseButton>
            </div>
            <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px">
              <StatusChip v-for="tg in (detail.tags || [])" :key="tg" tone="info">{{ tg }}</StatusChip>
              <span v-if="!(detail.tags || []).length" class="faint">Chưa gắn nhãn</span>
            </div>
          </div>

          <!-- CHECKLIST -->
          <div style="margin-top: 16px">
            <div class="sec-kicker">Việc cần làm ở bước hiện tại ({{ (detail.checklist || []).length }})</div>
            <div v-if="detail.checklist?.length" class="sub-box">
              <div v-for="c in detail.checklist" :key="c.id" class="sub-row" style="justify-content: flex-start; gap: 8px">
                <NCheckbox :checked="!!c.done" :disabled="!detail.perm?.checklist" @update:checked="(v) => toggleChecklist(c, v)">
                  <span :class="{ 'chk-done': c.done }">{{ c.content }}</span>
                </NCheckbox>
              </div>
            </div>
            <div v-else class="faint">Chưa có mục checklist ở bước này.</div>
            <div v-if="detail.perm?.checklist" style="display: flex; gap: 8px; margin-top: 8px">
              <NInput v-model:value="newChecklistText" placeholder="Thêm việc cần làm ở bước này..." @keyup.enter="addChecklist" />
              <BaseButton size="sm" variant="secondary" :loading="acting" @click="addChecklist">Thêm</BaseButton>
            </div>
          </div>

          <!-- REQUEST LINKS & ESIGN -->
          <div style="margin-top: 16px">
            <div class="sec-head-row">
              <span class="sec-kicker" style="margin: 0">Liên kết Đề xuất &amp; Công việc</span>
              <div style="display: flex; gap: 6px">
                <BaseButton v-if="detail.perm?.link_request" size="sm" variant="ghost" @click="openLinkReqModal">Liên kết đề xuất</BaseButton>
                <BaseButton v-if="detail.perm?.task" size="sm" variant="ghost" @click="openCreateTaskModal">Giao việc</BaseButton>
              </div>
            </div>
            <div v-if="detail.request_links?.length" class="sub-box" style="margin-top: 6px">
              <div v-for="lk in detail.request_links" :key="lk.id" class="sub-row">
                <span>{{ lk.code || `#${lk.request_id}` }} · {{ lk.title || 'Đề xuất' }}</span>
                <BaseButton v-if="detail.perm?.link_request" size="sm" variant="ghost" :loading="acting" @click="unlinkRequest(lk.id)">Gỡ</BaseButton>
              </div>
            </div>
            <div v-else class="faint" style="margin-top: 4px">Chưa có đề xuất liên kết.</div>
          </div>

          <div v-if="detail.esign_docs?.length" style="margin-top: 16px">
            <div class="sec-kicker">Hồ sơ trình ký eSign ({{ detail.esign_docs.length }})</div>
            <div class="sub-box">
              <div v-for="ed in detail.esign_docs" :key="ed.id" class="sub-row">
                <span>{{ ed.title || `#${ed.id}` }}</span>
                <StatusChip tone="info">{{ ed.status || 'Đang ký' }}</StatusChip>
              </div>
            </div>
          </div>

          <!-- HISTORY -->
          <div v-if="detail.history?.length" style="margin-top: 18px">
            <div class="sec-kicker">Lịch sử luân chuyển</div>
            <div class="hist-list">
              <div v-for="(h, i) in detail.history" :key="i" class="hist-row">
                <span class="hist-dot" aria-hidden="true"></span>
                <div class="hist-content">
                  <div class="hist-actor">
                    <b>{{ h.user_name || h.action }}</b>
                    <span class="mono">{{ String(h.created_at || '').slice(0, 16).replace('T', ' ') }}</span>
                  </div>
                  <div v-if="h.text || h.note" class="hist-note">{{ h.text || h.note }}</div>
                </div>
              </div>
            </div>
          </div>
        </template>
      </div>

      <template #footer>
        <template v-if="detail && activeTab !== 'templates'">
          <BaseButton v-if="detail.status === 'active' && detail.perm?.handle && detail.next_step" variant="ok" size="sm" :loading="acting" @click="doJobAct('forward')">
            <AppIcon name="check" :size="15" />
            <span>Chuyển bước kế</span>
          </BaseButton>
          <BaseButton v-if="detail.status === 'active' && detail.perm?.handle && detail.can_complete" variant="accent" size="sm" :loading="acting" @click="doJobAct('complete')">Hoàn tất</BaseButton>
          <BaseButton v-if="detail.status === 'active' && detail.perm?.handle && detail.prev_steps?.length" variant="secondary" size="sm" :loading="acting" @click="openActionModal('back')">Trả bước trước</BaseButton>
          <BaseButton v-if="detail.perm?.edit" variant="secondary" size="sm" :loading="acting" @click="openEditJob(detail)">Sửa phiếu</BaseButton>
          <BaseButton v-if="detail.perm?.followers" variant="secondary" size="sm" :loading="acting" @click="openFollowersModal">Theo dõi</BaseButton>
          <BaseButton v-if="detail.perm?.archive" variant="secondary" size="sm" :loading="acting" @click="toggleArchive(true)">Lưu trữ</BaseButton>
          <BaseButton v-if="detail.perm?.unarchive" variant="secondary" size="sm" :loading="acting" @click="toggleArchive(false)">Bỏ lưu trữ</BaseButton>
          <BaseButton v-if="detail.perm?.reopen" variant="accent" size="sm" :loading="acting" @click="doJobAct('reopen')">Mở lại</BaseButton>
          <BaseButton v-if="detail.perm?.cancel" variant="danger" size="sm" :loading="acting" @click="openActionModal('cancel')">Hủy phiếu</BaseButton>
          <span v-if="!detail.perm?.handle && !detail.perm?.edit && !detail.perm?.cancel && !detail.perm?.archive && !detail.perm?.reopen" class="faint">Thao tác bước kiểm soát bởi máy chủ</span>
        </template>
        <template v-else-if="detail && activeTab === 'templates' && metaInfo.canManageTemplates">
          <BaseButton size="sm" variant="secondary" :loading="acting" @click="toggleTemplateArchive(detail)">{{ detail.archived_at ? 'Bỏ lưu trữ mẫu' : 'Lưu trữ mẫu' }}</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <!-- MODAL: CREATE / EDIT JOB -->
    <BaseModal :open="createOpen" :title="editingJobId ? 'Chỉnh sửa phiếu quy trình' : 'Khởi tạo phiếu quy trình'" @close="closeJobModal">
      <form id="wf-create-form" @submit.prevent="submitJobForm">
        <div v-if="!editingJobId" class="field-group">
          <label for="wf-tpl">Mẫu quy trình *</label>
          <NSelect v-model:value="form.template_id" :options="templateOptions" placeholder="Chọn quy trình áp dụng..." :input-props="{ id: 'wf-tpl' }" />
        </div>
        <div class="field-group">
          <label for="wf-title">Tiêu đề phiếu *</label>
          <NInput v-model:value="form.title" placeholder="VD: Thẩm định hồ sơ thanh toán đợt 1" :input-props="{ id: 'wf-title', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="wf-desc">Nội dung chi tiết</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Ghi chú hồ sơ đính kèm..." :input-props="{ id: 'wf-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="closeJobModal">Hủy</BaseButton>
        <BaseButton type="submit" form="wf-create-form" :loading="creating">{{ editingJobId ? 'Lưu thay đổi' : 'Khởi tạo' }}</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: ACTION BACK / CANCEL -->
    <BaseModal :open="actionModal.open" :title="actionModal.act === 'cancel' ? 'Hủy phiếu quy trình' : 'Trả phiếu về bước trước'" width="440px" @close="actionModal.open = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="wf-act-text">{{ actionModal.act === 'cancel' ? 'Lý do hủy phiếu *' : 'Lý do trả về *' }}</label>
        <NInput v-model:value="actionModal.text" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" :input-props="{ id: 'wf-act-text' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="actionModal.open = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="confirmActionModal">Xác nhận</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: TAGS -->
    <BaseModal :open="tagsModalOpen" title="Gắn nhãn phiếu quy trình" width="440px" @close="tagsModalOpen = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="wf-tags-in">Các nhãn (cách nhau bằng dấu phẩy, tối đa 10)</label>
        <NInput v-model:value="tagsInput" placeholder="VD: Khẩn, Quý IV, Xây lắp" :input-props="{ id: 'wf-tags-in' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="tagsModalOpen = false">Đóng</BaseButton>
        <BaseButton :loading="acting" @click="saveTags">Lưu nhãn</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: FOLLOWERS -->
    <BaseModal :open="followersModalOpen" title="Người theo dõi phiếu" width="460px" @close="followersModalOpen = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="wf-fol-sel">Chọn cán bộ theo dõi</label>
        <NSelect v-model:value="followerIds" multiple filterable :options="userOptions" placeholder="Chọn cán bộ..." :input-props="{ id: 'wf-fol-sel' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="followersModalOpen = false">Đóng</BaseButton>
        <BaseButton :loading="acting" @click="saveFollowers">Lưu danh sách</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: LINK REQUEST -->
    <BaseModal :open="linkReqModalOpen" title="Liên kết với Đề xuất" width="440px" @close="linkReqModalOpen = false">
      <div class="field-group">
        <label for="wf-lk-req">Chọn đề xuất *</label>
        <NSelect v-model:value="linkReqForm.request_id" filterable :options="requestOptions" placeholder="Chọn phiếu đề xuất..." :input-props="{ id: 'wf-lk-req' }" />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="wf-lk-note">Ghi chú liên kết</label>
        <NInput v-model:value="linkReqForm.note" :input-props="{ id: 'wf-lk-note' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="linkReqModalOpen = false">Đóng</BaseButton>
        <BaseButton :loading="acting" @click="submitLinkRequest">Liên kết</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: CREATE TASK FROM JOB -->
    <BaseModal :open="taskModalOpen" title="Giao việc từ phiếu quy trình" width="480px" @close="taskModalOpen = false">
      <form id="wf-task-form" @submit.prevent="submitCreateTask">
        <div class="field-group">
          <label for="wft-title">Tiêu đề công việc *</label>
          <NInput v-model:value="wfTaskForm.title" :input-props="{ id: 'wft-title', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="wft-user">Người chủ trì *</label>
            <NSelect v-model:value="wfTaskForm.assignee_id" filterable :options="userOptions" :input-props="{ id: 'wft-user' }" />
          </div>
          <div class="field-group">
            <label for="wft-due">Hạn hoàn thành</label>
            <NInput v-model:value="wfTaskForm.due_date" :input-props="{ id: 'wft-due', type: 'date' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="wft-desc">Mô tả</label>
          <NInput v-model:value="wfTaskForm.description" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :input-props="{ id: 'wft-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="taskModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="wf-task-form" :loading="acting">Giao việc</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';

const auth = useAuthStore();
const toast = useToastStore();

const activeTab = ref('jobs');
const search = ref('');
const statusFilter = ref('all');
const tagFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const jobs = ref([]);
const templates = ref([]);
const counts = ref({ tabs: {} });
const metaInfo = ref({});
const tagsCatalog = ref([]);
const handlerStats = ref([]);
const reportTemplateId = ref(null);
const tplStats = ref(null);
const users = ref([]);
const requestsList = ref([]);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const newChecklistText = ref('');

const createOpen = ref(false);
const editingJobId = ref(null);
const creating = ref(false);
const form = reactive({ template_id: null, title: '', description: '' });

const actionModal = reactive({ open: false, act: 'back', text: '' });
const tagsModalOpen = ref(false);
const tagsInput = ref('');
const followersModalOpen = ref(false);
const followerIds = ref([]);
const linkReqModalOpen = ref(false);
const linkReqForm = reactive({ request_id: null, note: '' });
const taskModalOpen = ref(false);
const wfTaskForm = reactive({ title: '', assignee_id: null, due_date: '', description: '' });

const navTabs = computed(() => [
  { key: 'jobs', label: 'Tất cả phiếu', count: counts.value.tabs?.all ?? (jobs.value.length || null) },
  { key: 'mine', label: 'Của tôi', count: counts.value.mine || null },
  { key: 'archived', label: 'Lưu trữ', count: counts.value.tabs?.archived || null },
  { key: 'templates', label: 'Mẫu quy trình', count: templates.value.length || null },
  { key: 'reports', label: 'Báo cáo' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang xử lý', value: 'active' },
  { label: 'Hoàn thành', value: 'done' },
  { label: 'Thất bại', value: 'failed' },
  { label: 'Đã hủy', value: 'cancelled' }
];

const tagFilterOptions = computed(() => [
  { label: 'Mọi nhãn', value: 'all' },
  ...tagsCatalog.value.map((t) => ({ label: `${t.tag} (${t.count})`, value: t.tag }))
]);

const jobColumns = [
  { key: 'title', label: 'Hồ sơ quy trình' },
  { key: 'step_due_at', label: 'Hạn bước' },
  { key: 'status', label: 'Trạng thái' }
];
const tplColumns = [
  { key: 'name', label: 'Tên mẫu quy trình' },
  { key: 'code', label: 'Mã mẫu' },
  { key: 'status', label: 'Trạng thái' }
];
const handlerCols = [
  { key: 'full_name', label: 'Cán bộ xử lý' },
  { key: 'active', label: 'Đang giữ', align: 'right', width: '90px' },
  { key: 'processed', label: 'Đã xử lý', align: 'right', width: '90px' },
  { key: 'late', label: 'Trễ hạn', align: 'right', width: '80px' },
  { key: 'avg_hours', label: 'TB giờ', align: 'right', width: '80px' }
];
const stepStatCols = [
  { key: 'name', label: 'Bước quy trình' },
  { key: 'open', label: 'Đang ở bước', align: 'right', width: '100px' },
  { key: 'processed', label: 'Đã qua', align: 'right', width: '85px' },
  { key: 'late', label: 'Trễ hạn', align: 'right', width: '85px' },
  { key: 'avg_hours', label: 'TB (giờ)', align: 'right', width: '90px' }
];

const activeColumns = computed(() => (activeTab.value === 'templates' ? tplColumns : jobColumns));
const activeCount = computed(() => jobs.value.filter((j) => j.status === 'active').length);
const doneCount = computed(() => jobs.value.filter((j) => j.status === 'done').length);
const templateOptions = computed(() => templates.value.map((t) => ({ label: t.name, value: t.id })));
const userOptions = computed(() => users.value.map((u) => ({ label: u.full_name || u.username, value: u.id })));
const requestOptions = computed(() => requestsList.value.map((r) => ({ label: `${r.code || `#${r.id}`} · ${r.title}`, value: r.id })));

const detailFieldEntries = computed(() => {
  if (!detail.value?.data || typeof detail.value.data !== 'object') return [];
  const fMap = {};
  for (const f of (detail.value.fields || [])) fMap[f.key] = f.label || f.key;
  return Object.entries(detail.value.data)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => ({ key: k, label: fMap[k] || k, value: Array.isArray(v) ? v.join(', ') : String(v) }));
});

const filteredRows = computed(() => {
  const list = activeTab.value === 'templates' ? templates.value : jobs.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value !== 'templates' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ active: 'Đang xử lý', done: 'Hoàn thành', failed: 'Thất bại', cancelled: 'Đã hủy' })[s] || s || 'Hoạt động';
}
function statusTone(s) {
  return ({ active: 'doing', done: 'done', failed: 'danger', cancelled: 'cancelled' })[s] || 'done';
}
function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}
function formatDateTime(s) {
  if (!s) return '—';
  return String(s).length > 10 ? `${formatDate(s)} ${String(s).slice(11, 16)}` : formatDate(s);
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
  tagFilter.value = 'all';
}

function loadSample() {
  counts.value = { mine: 1, overdue: 0, tabs: { all: 1, done: 0, archived: 0 } };
  templates.value = [{ id: 1, name: 'Quy trình thanh quyết toán 4 bước (mẫu)', code: 'QT-TT', status: 'done' }];
  jobs.value = [
    {
      id: 1,
      code: 'QT-TT-2026-0004',
      title: 'Thẩm định dự toán gói tư vấn khảo sát (mẫu)',
      template: { name: 'Quy trình thanh quyết toán 4 bước' },
      step_due_at: '2026-12-18',
      status: 'active',
      current_step: { step_no: 2, name: 'Kiểm tra hồ sơ kỹ thuật' },
      tags: ['Khẩn'],
      checklist: [{ id: 1, content: 'Kiểm tra dự toán khối lượng', done: false }],
      perm: { handle: true, edit: true, checklist: true, tags: true, cancel: true },
      next_step: { id: 3, name: 'Trình duyệt' },
      history: [{ user_name: 'Nhân sự mẫu', created_at: '2026-12-11T09:00', text: 'Chuyển bước 2' }]
    }
  ];
  handlerStats.value = [{ user_id: 1, full_name: 'Cán bộ mẫu (phi-PII)', department_name: 'Phòng KT-DA', active: 1, processed: 4, late: 0, avg_hours: 12.5 }];
}

async function loadTab() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    if (activeTab.value === 'templates') {
      const res = await api.get('/api/workflow/templates');
      templates.value = Array.isArray(res) ? res : (res?.items || []);
    } else if (activeTab.value === 'reports') {
      const r = await api.get('/api/workflow/stats/handlers');
      handlerStats.value = Array.isArray(r) ? r : (r?.items || r?.rows || []);
      if (!reportTemplateId.value && templates.value.length) reportTemplateId.value = templates.value[0].id;
      if (reportTemplateId.value) await loadTemplateStats(reportTemplateId.value);
    } else {
      const params = new URLSearchParams();
      if (activeTab.value === 'mine') params.set('scope', 'mine');
      if (activeTab.value === 'archived') params.set('tab', 'archived');
      if (tagFilter.value !== 'all') params.set('tag', tagFilter.value);
      const qs = params.toString();
      const res = await api.get(`/api/workflow/jobs${qs ? `?${qs}` : ''}`);
      jobs.value = Array.isArray(res) ? res : (res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không tải được dữ liệu quy trình');
  } finally {
    loading.value = false;
  }
}

async function loadTemplateStats(tid) {
  if (!tid || auth.previewMode) return;
  try { tplStats.value = await api.get(`/api/workflow/templates/${tid}/stats`); } catch { tplStats.value = null; }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  api.get('/api/workflow/meta').then((m) => { if (m) metaInfo.value = m; }).catch(() => {});
  api.get('/api/workflow/counts').then((c) => { if (c) counts.value = c; }).catch(() => {});
  api.get('/api/workflow/tags').then((t) => { tagsCatalog.value = Array.isArray(t) ? t : (t?.items || []); }).catch(() => {});
  api.get('/api/workflow/templates').then((t) => { templates.value = Array.isArray(t) ? t : (t?.items || []); }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  drawerOpen.value = true;
  newChecklistText.value = '';
  if (auth.previewMode) { detail.value = row; return; }
  detailLoading.value = true;
  try {
    const ep = activeTab.value === 'templates' ? `/api/workflow/templates/${row.id}` : `/api/workflow/jobs/${row.id}`;
    detail.value = await api.get(ep);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  editingJobId.value = null;
  form.title = '';
  form.description = '';
  if (!form.template_id && templates.value.length) form.template_id = templates.value[0].id;
  createOpen.value = true;
}

function openEditJob(row) {
  editingJobId.value = row.id;
  form.template_id = row.template_id || row.template?.id || null;
  form.title = row.title || '';
  form.description = row.description || '';
  createOpen.value = true;
}

function closeJobModal() { createOpen.value = false; editingJobId.value = null; }

async function submitJobForm() {
  if (auth.previewMode) { closeJobModal(); toast.push('Chế độ xem mẫu: đã đóng.', 'ok'); return; }
  if (!form.title.trim() || (!editingJobId.value && !form.template_id)) {
    toast.push('Vui lòng chọn mẫu quy trình và nhập tiêu đề.', 'danger');
    return;
  }
  creating.value = true;
  try {
    if (editingJobId.value) {
      await api.put(`/api/workflow/jobs/${editingJobId.value}`, { title: form.title.trim(), description: form.description || '' });
      toast.push('Đã cập nhật phiếu quy trình', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/workflow/jobs', { template_id: form.template_id, title: form.title.trim(), description: form.description || undefined });
      toast.push('Đã khởi tạo phiếu quy trình', 'ok');
    }
    closeJobModal();
    await loadAll();
  } catch (e) { toast.push(e?.message || 'Không lưu được phiếu', 'danger'); } finally { creating.value = false; }
}

function openActionModal(act) { actionModal.act = act; actionModal.text = ''; actionModal.open = true; }
async function confirmActionModal() {
  const txt = actionModal.text.trim();
  if (!txt) { toast.push('Vui lòng nhập lý do thực hiện.', 'danger'); return; }
  const payload = actionModal.act === 'cancel' ? { reason: txt } : { note: txt };
  await doJobAct(actionModal.act, payload);
  actionModal.open = false;
}

async function doJobAct(act, body = {}) {
  if (!detail.value?.id) return;
  if (auth.previewMode) { drawerOpen.value = false; toast.push('Chế độ xem mẫu: đã mô phỏng cập nhật.', 'ok'); return; }
  acting.value = true;
  try {
    await api.post(`/api/workflow/jobs/${detail.value.id}/${act}`, body);
    toast.push('Đã cập nhật phiếu quy trình', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) { toast.push(e?.message || 'Thao tác không thành công', 'danger'); } finally { acting.value = false; }
}

async function toggleArchive(want) {
  if (!detail.value?.id) return;
  await doJobAct('archive', { archived: want });
}

async function toggleTemplateArchive(tpl) {
  if (!tpl?.id) return;
  acting.value = true;
  try {
    await api.post(`/api/workflow/templates/${tpl.id}/archive`, { archived: !tpl.archived_at });
    toast.push('Đã cập nhật lưu trữ mẫu', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function addChecklist() {
  if (!detail.value?.id || !newChecklistText.value.trim()) return;
  acting.value = true;
  try {
    const res = await api.post(`/api/workflow/jobs/${detail.value.id}/checklist`, { content: newChecklistText.value.trim() });
    detail.value.checklist = [...(detail.value.checklist || []), { id: res?.id || Date.now(), content: newChecklistText.value.trim(), done: false }];
    newChecklistText.value = '';
  } catch (e) { toast.push(e?.message || 'Không thêm được checklist', 'danger'); } finally { acting.value = false; }
}

async function toggleChecklist(c, done) {
  if (!detail.value?.id) return;
  c.done = done;
  if (auth.previewMode) return;
  try {
    await api.put(`/api/workflow/jobs/${detail.value.id}/checklist/${c.id}`, { done });
  } catch (e) { c.done = !done; toast.push(e?.message || 'Lỗi cập nhật checklist', 'danger'); }
}

function openTagsModal() { tagsInput.value = (detail.value?.tags || []).join(', '); tagsModalOpen.value = true; }
async function saveTags() {
  if (!detail.value?.id) return;
  const tags = tagsInput.value.split(',').map((s) => s.trim()).filter(Boolean);
  acting.value = true;
  try {
    const res = await api.put(`/api/workflow/jobs/${detail.value.id}/tags`, { tags });
    detail.value.tags = res?.tags || tags;
    tagsModalOpen.value = false;
    loadAll();
  } catch (e) { toast.push(e?.message || 'Không lưu được nhãn', 'danger'); } finally { acting.value = false; }
}

async function ensureUsersLoaded() {
  if (users.value.length || auth.previewMode) return;
  try {
    const r = await api.get('/api/_platform/users');
    users.value = Array.isArray(r) ? r : (r?.users || r?.items || []);
  } catch { users.value = []; }
}

async function openFollowersModal() {
  await ensureUsersLoaded();
  followerIds.value = Array.isArray(detail.value?.followers) ? [...detail.value.followers] : [];
  followersModalOpen.value = true;
}
async function saveFollowers() {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    await api.put(`/api/workflow/jobs/${detail.value.id}/followers`, { user_ids: followerIds.value });
    detail.value.followers = [...followerIds.value];
    followersModalOpen.value = false;
    toast.push('Đã cập nhật người theo dõi', 'ok');
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function openLinkReqModal() {
  linkReqForm.request_id = null;
  linkReqForm.note = '';
  linkReqModalOpen.value = true;
  if (!requestsList.value.length && !auth.previewMode) {
    try {
      const r = await api.get('/api/requests');
      requestsList.value = Array.isArray(r) ? r : (r?.requests || r?.items || []);
    } catch { requestsList.value = []; }
  }
}
async function submitLinkRequest() {
  if (!detail.value?.id || !linkReqForm.request_id) return;
  acting.value = true;
  try {
    await api.post(`/api/workflow/jobs/${detail.value.id}/link-request`, { request_id: linkReqForm.request_id, note: linkReqForm.note || undefined });
    detail.value = await api.get(`/api/workflow/jobs/${detail.value.id}`);
    linkReqModalOpen.value = false;
    toast.push('Đã liên kết với đề xuất', 'ok');
  } catch (e) { toast.push(e?.message || 'Không liên kết được', 'danger'); } finally { acting.value = false; }
}
async function unlinkRequest(lid) {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    await api.del(`/api/workflow/jobs/${detail.value.id}/link-request/${lid}`);
    detail.value.request_links = (detail.value.request_links || []).filter((x) => x.id !== lid);
    toast.push('Đã gỡ liên kết', 'ok');
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function openCreateTaskModal() {
  await ensureUsersLoaded();
  wfTaskForm.title = detail.value?.title ? `Xử lý: ${detail.value.title}` : '';
  wfTaskForm.assignee_id = auth.user?.id || null;
  wfTaskForm.due_date = '';
  wfTaskForm.description = '';
  taskModalOpen.value = true;
}
async function submitCreateTask() {
  if (!detail.value?.id || !wfTaskForm.title.trim() || !wfTaskForm.assignee_id) return;
  acting.value = true;
  try {
    await api.post(`/api/workflow/jobs/${detail.value.id}/tasks`, {
      title: wfTaskForm.title.trim(),
      assignee_id: wfTaskForm.assignee_id,
      due_date: wfTaskForm.due_date || undefined,
      description: wfTaskForm.description || undefined
    });
    taskModalOpen.value = false;
    toast.push('Đã giao việc từ phiếu quy trình', 'ok');
  } catch (e) { toast.push(e?.message || 'Không giao việc được', 'danger'); } finally { acting.value = false; }
}

watch([activeTab, tagFilter], loadTab);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 185px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.report-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.sec-h { font-size: 15.5px; font-weight: 700; margin: 0; }
.kpi-strip { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); word-break: break-word; }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 8px; }
.sec-head-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.sub-box { border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); padding: 4px 10px; }
.sub-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.sub-row:last-child { border-bottom: none; }
.chk-done { text-decoration: line-through; color: var(--ink-faint); }
.hist-list { display: flex; flex-direction: column; gap: 12px; position: relative; padding-left: 16px; }
.hist-list::before { content: ''; position: absolute; left: 5px; top: 6px; bottom: 6px; width: 1.5px; background: var(--border-strong); }
.hist-row { position: relative; }
.hist-dot { position: absolute; left: -15px; top: 5px; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); }
.hist-actor { display: flex; gap: 8px; font-size: 13px; }
.hist-note { font-size: 13px; color: var(--ink-soft); margin-top: 2px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .report-grid { grid-template-columns: 1fr; } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
