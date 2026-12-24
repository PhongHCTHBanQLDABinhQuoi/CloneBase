<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm toàn sổ: số vào sổ, họ tên, số CCCD, nội dung...">
      <NSelect v-model:value="viewFilter" :options="viewOptions" aria-label="Lọc theo tình trạng xử lý" class="filter-sel wide" />
      <NSelect v-model:value="catFilter" :options="catOptions" aria-label="Lọc theo loại đơn" class="filter-sel" />
    </FilterBar>

    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem sổ đơn thư" :description="forbidden" />
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được sổ đơn thư:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="inbox"
      :title="hasFilter ? 'Không tìm thấy đơn phù hợp' : (seeAll ? 'Chưa có đơn nào trong sổ đơn thư' : 'Chưa có đơn nào được giao cho bạn')"
      :description="hasFilter ? 'Thử đổi từ khóa hoặc điều kiện lọc.' : (canCreate ? 'Tiếp nhận đơn mới để bắt đầu theo dõi thời hạn xử lý.' : 'Đơn do bạn vào sổ hoặc được giao xử lý sẽ hiển thị tại đây.')"
    >
      <template #action>
        <div class="ct-empty-act">
          <BaseButton v-if="hasFilter" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton v-if="canCreate" size="sm" @click="openCreate">
            <AppIcon name="plus" :size="15" />
            <span>Tiếp nhận đơn</span>
          </BaseButton>
        </div>
      </template>
    </EmptyState>

    <template v-else>
      <DataTable :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
        <template #cell-code="{ row }">
          <div class="cell-primary mono-strong">{{ row.code }}</div>
          <div class="faint cell-sub tabular">{{ fmtDate(row.received_date) }}</div>
        </template>
        <template #cell-petitioner="{ row }">
          <div class="cell-primary">{{ row.petitioner || '—' }}</div>
          <div class="faint cell-sub cell-clip">{{ row.summary }}</div>
          <div v-if="row.confidential || Number(row.times_sent) > 1" class="chip-row">
            <StatusChip v-if="row.confidential" tone="danger" icon="shield">Giữ bí mật</StatusChip>
            <StatusChip v-if="Number(row.times_sent) > 1" tone="review">Gửi lần {{ row.times_sent }}</StatusChip>
          </div>
        </template>
        <template #cell-category="{ row }">
          <StatusChip :tone="catTone(row.category)">{{ catLabel(meta, row) }}</StatusChip>
        </template>
        <template #cell-status="{ row }">
          <StatusChip :tone="statusTone(row.status)">{{ L(meta, 'status', row.status) }}</StatusChip>
          <div v-if="row.result_kind" class="faint cell-sub">{{ L(meta, 'result', row.result_kind) }}</div>
        </template>
        <template #cell-due="{ row }">
          <template v-if="row.due">
            <div class="tabular">{{ fmtDate(row.due) }}</div>
            <StatusChip v-if="dueLabel(row.due_state)" :tone="dueTone(row.due_state)">{{ dueLabel(row.due_state) }}</StatusChip>
          </template>
          <template v-else-if="row.closed_at">
            <span class="faint">Kết thúc {{ fmtDate(row.closed_at) }}</span>
            <div v-if="row.on_time === false"><StatusChip tone="danger">Trễ hạn</StatusChip></div>
          </template>
          <span v-else class="faint">—</span>
        </template>
        <template #cell-handler_name="{ row }">
          <span v-if="row.handler_name">{{ row.handler_name }}</span>
          <span v-else class="faint">Chưa giao</span>
        </template>
      </DataTable>
      <p v-if="total > rows.length" class="faint ct-foot-note">
        Đang hiển thị {{ rows.length }}/{{ total }} đơn mới nhất theo bộ lọc; thu hẹp bằng bộ lọc tình trạng, loại đơn để xem các đơn còn lại.
      </p>
    </template>

    <!-- Ngăn chi tiết đơn -->
    <DetailDrawer :open="drawerOpen" :width="680" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 class="dr-title">Đơn {{ detail?.code || '' }}</h3>
          <div v-if="detail" class="chip-row" style="margin-top: 6px">
            <StatusChip :tone="statusTone(detail.status)">{{ L(meta, 'status', detail.status) }}</StatusChip>
            <StatusChip :tone="catTone(detail.category)">{{ catLabel(meta, detail) }}</StatusChip>
            <StatusChip v-if="dueLabel(detail.due_state)" :tone="dueTone(detail.due_state)">{{ dueLabel(detail.due_state) }}</StatusChip>
            <StatusChip v-if="detail.confidential" tone="danger" icon="shield">Giữ bí mật danh tính</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="4" :height="52" />
      <div v-else-if="detail">
        <!-- Thao tác xử lý -->
        <div v-if="actions.length || canAssign || canFollowup" class="act-box">
          <div class="sec-kicker">Xử lý đơn</div>
          <div class="act-row">
            <BaseButton v-for="a in actions" :key="a" :variant="defs[a].variant" size="sm" :disabled="acting" @click="runAction(a)">
              {{ defs[a].label }}
            </BaseButton>
            <BaseButton v-if="canAssign" variant="secondary" size="sm" :disabled="acting" @click="openAssign">
              <AppIcon name="userCheck" :size="14" />
              <span>Giao xử lý</span>
            </BaseButton>
            <BaseButton v-if="canFollowup" variant="secondary" size="sm" :disabled="acting" @click="openFollowup">
              <AppIcon name="flag" :size="14" />
              <span>Khiếu nại tiếp, khởi kiện</span>
            </BaseButton>
          </div>
        </div>

        <div class="sec-kicker">Tiến độ, thời hạn</div>
        <div class="kv-list">
          <div v-if="detail.due" class="kv">
            <span class="kv-k">{{ detail.status === 'new' ? 'Hạn xử lý ban đầu' : 'Hạn giải quyết' }}</span>
            <span class="kv-v tabular"><strong>{{ fmtDate(detail.due) }}</strong></span>
          </div>
          <div class="kv"><span class="kv-k">Ngày nhận đơn</span><span class="kv-v tabular">{{ fmtDate(detail.received_date) }}{{ Number(detail.times_sent) > 1 ? ` · gửi lần thứ ${detail.times_sent}` : '' }}</span></div>
          <div v-if="detail.accepted_date" class="kv">
            <span class="kv-k">Ngày thụ lý</span>
            <span class="kv-v tabular">{{ fmtDate(detail.accepted_date) }}<template v-if="detail.accept_doc_no"> · thông báo {{ detail.accept_doc_no }}{{ detail.accept_doc_date ? `, ${fmtDate(detail.accept_doc_date)}` : '' }}</template></span>
          </div>
          <div v-if="detail.status === 'suspended'" class="kv"><span class="kv-k">Tạm đình chỉ từ</span><span class="kv-v tabular">{{ fmtDate(detail.suspended_at) }}</span></div>
          <div v-if="detail.is_complex || Number(detail.ext_count) || Number(detail.suspended_days)" class="kv">
            <span class="kv-k">Điều chỉnh hạn</span>
            <span class="kv-v">{{ [detail.is_complex ? 'Vụ việc phức tạp (đã kéo dài thời hạn)' : '', Number(detail.ext_count) ? `Gia hạn ${detail.ext_count} lần` : '', Number(detail.suspended_days) ? `Tạm đình chỉ ${detail.suspended_days} ngày` : ''].filter(Boolean).join(' · ') }}</span>
          </div>
          <div class="kv">
            <span class="kv-k">Người xử lý</span>
            <span class="kv-v">
              <template v-if="detail.handler_name">{{ detail.handler_name }}<span v-if="detail.handler_dept_name" class="faint"> · {{ detail.handler_dept_name }}</span></template>
              <span v-else class="faint">Chưa giao</span>
              <span v-if="detail.task" class="faint"> · Công việc #{{ detail.task.id }}</span>
              <span v-if="detail.workflow_job" class="faint"> · Phiếu quy trình {{ detail.workflow_job.code }}</span>
            </span>
          </div>
          <div v-if="detail.lookup_code" class="kv">
            <span class="kv-k">Mã tra cứu</span>
            <span class="kv-v"><span class="mono-strong">{{ detail.lookup_code }}</span><span v-if="!meta?.public_lookup" class="faint"> · tra cứu công khai đang tắt</span></span>
          </div>
        </div>
        <p v-if="detail.type_cfg?.basis" class="faint basis">{{ detail.type_cfg.label }}: {{ detail.type_cfg.basis }}</p>

        <div class="sec-kicker">Người đứng đơn</div>
        <div class="kv-list">
          <div class="kv">
            <span class="kv-k">Loại</span>
            <span class="kv-v">{{ L(meta, 'petitioner_kind', detail.petitioner_kind) }}{{ detail.group_size ? `, ${detail.group_size} người` : '' }}{{ detail.anonymous ? ', không rõ họ tên' : '' }}</span>
          </div>
        </div>
        <div v-if="detail.identity_hidden" class="secret-box">
          <AppIcon name="shield" :size="16" />
          <span>{{ detail.petitioner || 'Danh tính được giữ bí mật' }} — bạn không có quyền xem danh tính người đứng đơn.</span>
        </div>
        <div v-else-if="(detail.petitioners || []).length" class="people">
          <div v-for="(x, i) in detail.petitioners" :key="i" class="person">
            <div class="person-name">
              <strong>{{ x.full_name || '—' }}</strong>
              <StatusChip v-if="x.is_representative" tone="accent">Đại diện</StatusChip>
            </div>
            <div class="person-grid">
              <span class="kv-k">CCCD</span><span class="tabular">{{ dash(x.id_number) }}</span>
              <span class="kv-k">Địa chỉ</span><span>{{ dash(x.address) }}</span>
              <span class="kv-k">Điện thoại</span><span class="tabular">{{ dash(x.phone) }}</span>
            </div>
          </div>
        </div>
        <p v-else class="faint">{{ detail.petitioner || 'Không có thông tin người đứng đơn' }}</p>

        <div class="sec-kicker">Thông tin đơn</div>
        <div class="kv-list">
          <div class="kv">
            <span class="kv-k">Nguồn tiếp nhận</span>
            <span class="kv-v">
              {{ L(meta, 'source', detail.source) }}
              <div v-if="detail.source_org" class="faint">{{ detail.source_org }}{{ detail.source_doc_no ? `, văn bản số ${detail.source_doc_no}` : '' }}{{ detail.source_doc_date ? ` ngày ${fmtDate(detail.source_doc_date)}` : '' }}</div>
              <div v-if="detail.reception" class="faint">Từ lượt tiếp {{ detail.reception.code }}</div>
            </span>
          </div>
          <div class="kv">
            <span class="kv-k">Phân loại</span>
            <span class="kv-v">
              {{ catLabel(meta, detail) }}
              <div v-if="detail.is_multi" class="faint">Đơn nhiều nội dung: {{ (detail.categories || []).map((k) => L(meta, 'category', k)).join(', ') || '—' }}</div>
            </span>
          </div>
          <div v-if="detail.field" class="kv"><span class="kv-k">Lĩnh vực</span><span class="kv-v">{{ detail.field }}</span></div>
          <div v-if="detail.project_name" class="kv"><span class="kv-k">Dự án liên quan</span><span class="kv-v">{{ detail.project_name }}</span></div>
          <div class="kv"><span class="kv-k">Tóm tắt nội dung</span><span class="kv-v pre">{{ detail.summary }}</span></div>
          <div v-if="detail.category === 'khieu_nai' && detail.decision_known_date" class="kv">
            <span class="kv-k">Ngày biết quyết định bị khiếu nại</span><span class="kv-v tabular">{{ fmtDate(detail.decision_known_date) }}</span>
          </div>
          <div class="kv">
            <span class="kv-k">Điều kiện xử lý</span>
            <span class="kv-v">
              <StatusChip :tone="detail.eligible ? 'done' : 'danger'">{{ detail.eligible ? 'Đủ điều kiện xử lý' : 'Không đủ điều kiện xử lý' }}</StatusChip>
              <ul class="conds">
                <li v-for="c in condList" :key="c.key" :class="{ no: !detail.conditions?.[c.key] }">
                  <AppIcon :name="detail.conditions?.[c.key] ? 'check' : 'x'" :size="13" />
                  <span>{{ c.label }}</span>
                </li>
              </ul>
            </span>
          </div>
          <div class="kv">
            <span class="kv-k">Thẩm quyền</span>
            <span class="kv-v">{{ detail.authority ? detail.authority_label : 'Chưa xác định' }}<div v-if="detail.authority_org" class="faint">{{ detail.authority_org }}</div></span>
          </div>
          <div v-if="links.length" class="kv">
            <span class="kv-k">Đơn liên quan</span>
            <span class="kv-v">
              <div v-for="(k, i) in links" :key="i" class="link-row">
                <span class="faint">{{ k.label }}</span>
                <button v-if="k.can_view" type="button" class="link-btn mono-strong" @click="openDetail({ id: k.id })">{{ k.code }}</button>
                <span v-else class="mono-strong">{{ k.code }}</span>
                <span v-if="k.status" class="faint">({{ L(meta, 'status', k.status) }})</span>
              </div>
            </span>
          </div>
          <div v-if="detail.note" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v pre">{{ detail.note }}</span></div>
          <div class="kv"><span class="kv-k">Người vào sổ</span><span class="kv-v">{{ dash(detail.created_by_name) }} · <span class="tabular">{{ fmtDateTime(detail.created_at) }}</span></span></div>
        </div>

        <template v-if="detail.closed_at || detail.close_reason || detail.close_to_org || detail.result_kind">
          <div class="sec-kicker">Kết quả xử lý</div>
          <div class="kv-list">
            <div v-if="detail.closed_at" class="kv">
              <span class="kv-k">Kết thúc</span>
              <span class="kv-v">
                {{ L(meta, 'status', detail.status) }} ngày <span class="tabular">{{ fmtDate(detail.closed_at) }}</span>
                <StatusChip v-if="detail.on_time === true" tone="done">Đúng hạn</StatusChip>
                <StatusChip v-else-if="detail.on_time === false" tone="danger">Quá hạn (hạn {{ fmtDate(detail.closed_due) }})</StatusChip>
              </span>
            </div>
            <div v-if="detail.result_kind" class="kv"><span class="kv-k">Kết quả giải quyết</span><span class="kv-v"><strong>{{ L(meta, 'result', detail.result_kind) }}</strong></span></div>
            <div v-if="detail.result_doc_no || detail.close_doc_no" class="kv">
              <span class="kv-k">Quyết định, văn bản</span>
              <span class="kv-v">{{ detail.result_doc_no || detail.close_doc_no }}{{ (detail.result_doc_date || detail.close_doc_date) ? ` ngày ${fmtDate(detail.result_doc_date || detail.close_doc_date)}` : '' }}</span>
            </div>
            <div v-if="detail.close_to_org" class="kv"><span class="kv-k">Cơ quan có thẩm quyền</span><span class="kv-v">{{ detail.close_to_org }}</span></div>
            <div v-if="detail.close_reason" class="kv"><span class="kv-k">Lý do</span><span class="kv-v pre">{{ detail.close_reason }}</span></div>
            <div v-if="detail.result_summary" class="kv"><span class="kv-k">Tóm tắt kết quả</span><span class="kv-v pre">{{ detail.result_summary }}</span></div>
          </div>
        </template>

        <div class="sec-head">
          <div class="sec-kicker">Tống đạt văn bản</div>
          <BaseButton v-if="detail.can?.work" variant="ghost" size="sm" @click="openDelivery(null)">
            <AppIcon name="plus" :size="14" />
            <span>Ghi nhận tống đạt</span>
          </BaseButton>
        </div>
        <div v-if="(detail.deliveries || []).length" class="sub-list">
          <div v-for="d in detail.deliveries" :key="d.id" class="sub-item">
            <div class="sub-main">
              <strong>{{ L(meta, 'doc_kind', d.doc_kind) }}</strong>
              <span v-if="d.doc_no" class="faint"> · số {{ d.doc_no }}{{ d.doc_date ? `, ${fmtDate(d.doc_date)}` : '' }}</span>
              <div class="faint">
                {{ shortLabel(L(meta, 'delivery_method', d.method)) }}{{ d.tracking_no ? ` · mã bưu gửi ${d.tracking_no}` : '' }}{{ d.delivered_date ? ` · ${fmtDate(d.delivered_date)}` : '' }}{{ d.recipient ? ` · người nhận: ${d.recipient}` : '' }}
              </div>
              <div v-if="d.note" class="faint">{{ d.note }}</div>
            </div>
            <StatusChip :tone="d.status === 'done' ? 'done' : d.status === 'returned' ? 'danger' : 'review'">{{ L(meta, 'delivery_status', d.status) }}</StatusChip>
            <div v-if="detail.can?.work" class="sub-act">
              <BaseButton variant="ghost" size="sm" aria-label="Sửa bản ghi tống đạt" @click="openDelivery(d)"><AppIcon name="pen" :size="14" /></BaseButton>
              <BaseButton variant="ghost" size="sm" aria-label="Xóa bản ghi tống đạt" @click="confirmDeleteDelivery(d)"><AppIcon name="x" :size="14" /></BaseButton>
            </div>
          </div>
        </div>
        <p v-else class="faint">Chưa có văn bản được tống đạt.</p>

        <template v-if="(detail.followups || []).length">
          <div class="sec-kicker">Khiếu nại tiếp, tố cáo tiếp, khởi kiện</div>
          <div class="sub-list">
            <div v-for="x in detail.followups" :key="x.id" class="sub-item">
              <div class="sub-main">
                <strong>{{ L(meta, 'followup_kind', x.kind) }}</strong> <span class="faint tabular">· {{ fmtDate(x.date) }}</span>
                <div v-if="x.org || x.note" class="faint">{{ [x.org, x.note].filter(Boolean).join(' · ') }}</div>
              </div>
            </div>
          </div>
        </template>

        <template v-if="(detail.files || []).length || Number(detail.files_hidden) > 0">
          <div class="sec-kicker">Tệp đính kèm</div>
          <div v-if="Number(detail.files_hidden) > 0" class="secret-box" style="margin-top: 0">
            <AppIcon name="shield" :size="16" />
            <span>Có {{ detail.files_hidden }} tệp — chỉ người được xem danh tính mới mở được.</span>
          </div>
          <div v-if="(detail.files || []).length" class="sub-list">
            <div v-for="x in detail.files" :key="x.id" class="sub-item">
              <AppIcon name="file" :size="15" />
              <div class="sub-main">{{ x.original_name }}<span class="faint"> · {{ fmtSize(x.size) }}{{ x.uploaded_by_name ? ` · ${x.uploaded_by_name}` : '' }}</span></div>
            </div>
          </div>
        </template>

        <template v-if="(detail.history || []).length">
          <div class="sec-kicker">Lịch sử xử lý</div>
          <div class="hist-list">
            <div v-for="h in detail.history" :key="h.id" class="hist-row">
              <span class="hist-dot" aria-hidden="true"></span>
              <div class="hist-content">
                <div class="hist-actor">
                  <b>{{ h.user_name || 'Hệ thống' }}</b>
                  <span class="mono">{{ fmtDateTime(h.created_at) }}</span>
                </div>
                <div class="hist-note"><span class="hist-act">{{ actionLabel(h.action) }}</span><template v-if="h.text"> — {{ h.text }}</template></div>
              </div>
            </div>
          </div>
        </template>
      </div>

      <template #footer>
        <template v-if="detail && !detailLoading">
          <BaseButton v-if="detail.can?.documents" variant="secondary" size="sm" :loading="docLoading" @click="openDoc">
            <AppIcon name="file" :size="15" />
            <span>Lập văn bản .docx</span>
          </BaseButton>
          <BaseButton v-if="detail.can?.edit" variant="secondary" size="sm" @click="openEdit">
            <AppIcon name="pen" :size="15" />
            <span>Sửa đơn</span>
          </BaseButton>
          <BaseButton v-if="detail.can?.manage" variant="danger" size="sm" @click="openDelete">
            <AppIcon name="x" :size="15" />
            <span>Xóa khỏi sổ</span>
          </BaseButton>
          <span v-if="!detail.can?.documents && !detail.can?.edit && !detail.can?.manage" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <PetitionForm
      :open="formOpen"
      :meta="meta"
      :petition="formPetition"
      :user-options="userOptions"
      @close="formOpen = false"
      @saved="onSaved"
    />

    <FormDialog
      :open="dlg.open"
      :title="dlg.title"
      :intro="dlg.intro"
      :intro-tone="dlg.introTone"
      :fields="dlg.fields"
      :initial="dlg.initial"
      :submit-text="dlg.submitText"
      :variant="dlg.variant"
      :busy="acting"
      :error="dlg.error"
      form-id="ct-petition-dialog"
      @close="dlg.open = false"
      @submit="submitDialog"
    />
  </div>
</template>

<script setup>
// Sổ đơn thư: danh sách, chi tiết, thao tác xử lý, giao việc, tống đạt, theo dõi, lập văn bản .docx.
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import FormDialog from './FormDialog.vue';
import PetitionForm from './PetitionForm.vue';
import {
  L, OPEN_STATUS, actionDefs, apiDelete, availableActions, catLabel, catTone, closingNote, dash, downloadFile, dueLabel, dueTone,
  fmtDate, fmtDateTime, optsOf, shortLabel, statusTone, todayStr
} from './shared';
import { SAMPLE_USERS, samplePetition, samplePetitions, sampleTemplates } from './sample';

const props = defineProps({
  meta: { type: Object, default: null }
});
const emit = defineEmits(['changed']);

const auth = useAuthStore();
const toast = useToastStore();

const PAGE_SIZE = 500;
const search = ref('');
const viewFilter = ref('all');
const catFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const rows = ref([]);
const total = ref(0);
const canCreate = ref(false);
const seeAll = ref(false);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const docLoading = ref(false);

const formOpen = ref(false);
const formPetition = ref(null);
const userOptions = ref([]);

const dlg = reactive({ open: false, title: '', intro: '', introTone: 'info', fields: [], initial: {}, submitText: 'Lưu', variant: 'accent', error: '', run: null });

const columns = [
  { key: 'code', label: 'Số vào sổ', width: '132px' },
  { key: 'petitioner', label: 'Người đứng đơn / Nội dung' },
  { key: 'category', label: 'Loại đơn', width: '120px' },
  { key: 'status', label: 'Trạng thái', width: '160px' },
  { key: 'due', label: 'Hạn xử lý', width: '130px' },
  { key: 'handler_name', label: 'Người xử lý', width: '150px' }
];

const viewOptions = computed(() => [
  { label: 'Tất cả đơn', value: 'all' },
  { label: 'Đang xử lý (chưa kết thúc)', value: 'open' },
  { label: 'Sắp đến hạn', value: 'soon' },
  { label: 'Quá hạn', value: 'overdue' },
  { label: 'Tôi đang xử lý', value: 'mine' },
  { label: 'Đã kết thúc', value: 'closed' },
  ...optsOf(props.meta?.labels?.status).map((o) => ({ label: `Trạng thái: ${o.label}`, value: `st:${o.value}` }))
]);
const catOptions = computed(() => [{ label: 'Mọi loại đơn', value: 'all' }, ...optsOf(props.meta?.labels?.category)]);

const hasFilter = computed(() => !!search.value.trim() || viewFilter.value !== 'all' || catFilter.value !== 'all');

// Tìm kiếm chạy ở MÁY CHỦ qua POST …/search: từ khóa (họ tên, số CCCD) nằm trong thân yêu cầu chứ không trên URL,
// và tìm được trên toàn sổ (cả họ tên không dấu, số CCCD đủ). Chế độ xem mẫu lọc tại trình duyệt.
const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!auth.previewMode || !q) return rows.value;
  return rows.value.filter((r) => `${r.code || ''} ${r.petitioner || ''} ${r.summary || ''} ${r.handler_name || ''}`.toLowerCase().includes(q));
});

function listParams() {
  const p = { size: String(PAGE_SIZE) };
  const v = viewFilter.value;
  if (v === 'open') p.status = 'open';
  else if (v === 'closed') p.status = 'closed';
  else if (v === 'soon' || v === 'overdue') {
    p.due = v;
    p.sort = 'due';
  } else if (v === 'mine') {
    p.scope = 'mine';
    p.status = 'open';
  } else if (v.startsWith('st:')) p.status = v.slice(3);
  if (catFilter.value !== 'all') p.category = catFilter.value;
  return p;
}

function fetchList() {
  const p = listParams();
  const q = search.value.trim();
  return q ? api.post('/api/citizen/petitions/search', { ...p, q }) : api.get(`/api/citizen/petitions?${new URLSearchParams(p).toString()}`);
}

function sampleFiltered() {
  const res = samplePetitions();
  const v = viewFilter.value;
  res.items = res.items.filter((r) => {
    const open = OPEN_STATUS.includes(r.status);
    if (catFilter.value !== 'all' && r.category !== catFilter.value) return false;
    if (v === 'open') return open;
    if (v === 'closed') return !open;
    if (v === 'soon' || v === 'overdue') return r.due_state === v;
    if (v === 'mine') return open && r.handler_id === 0;
    if (v.startsWith('st:')) return r.status === v.slice(3);
    return true;
  });
  res.total = res.items.length;
  return res;
}

let loadSeq = 0;
let searchTimer = 0;

async function load() {
  const seq = ++loadSeq;
  loadError.value = '';
  forbidden.value = '';
  loading.value = true;
  try {
    const res = auth.previewMode ? sampleFiltered() : await fetchList();
    if (seq !== loadSeq) return;
    rows.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total) || rows.value.length;
    canCreate.value = !!res?.can_create;
    seeAll.value = !!res?.see_all;
  } catch (e) {
    if (seq !== loadSeq) return;
    rows.value = [];
    total.value = 0;
    if (e?.status === 403) forbidden.value = e?.message || 'Tài khoản chưa được cấp quyền phân hệ Tiếp công dân – Đơn thư.';
    else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

function resetFilters() {
  search.value = '';
  viewFilter.value = 'all';
  catFilter.value = 'all';
}

watch([viewFilter, catFilter], load);
watch(search, () => {
  if (auth.previewMode) return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(load, 350);
});

// ───────────────────────────── chi tiết ─────────────────────────────
async function fetchDetail(id) {
  if (auth.previewMode) return samplePetition(id);
  return api.get(`/api/citizen/petitions/${id}`);
}

async function openDetail(row) {
  drawerOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await fetchDetail(row.id);
    if (!detail.value) throw new Error('Không tìm thấy đơn');
  } catch (e) {
    toast.push(e?.status === 403 ? (e?.message || 'Bạn không đủ quyền xem đơn này') : (e?.message || 'Không tải được chi tiết đơn'), 'danger');
    drawerOpen.value = false;
  } finally {
    detailLoading.value = false;
  }
}

async function refreshAfterChange() {
  const id = detail.value?.id;
  await load();
  emit('changed');
  if (id && drawerOpen.value) {
    try {
      detail.value = await fetchDetail(id);
    } catch {
      drawerOpen.value = false;
    }
  }
}

const defs = computed(() => (detail.value ? actionDefs(props.meta, detail.value) : {}));
const actions = computed(() => (detail.value ? availableActions(detail.value).filter((a) => defs.value[a]) : []));
const isOpen = computed(() => OPEN_STATUS.includes(detail.value?.status));
const canAssign = computed(() => !!detail.value?.can?.assign && isOpen.value);
const canFollowup = computed(() => !!detail.value?.can?.work && !!detail.value && !isOpen.value);
const condList = computed(() => (props.meta?.conditions || []).filter((c) => !c.only || c.only === detail.value?.category));
const links = computed(() => {
  const d = detail.value;
  if (!d) return [];
  const out = [];
  if (d.duplicate) out.push({ label: 'Trùng với đơn', ...d.duplicate });
  for (const x of d.duplicated_by || []) out.push({ label: 'Đơn gửi lại', ...x, can_view: true });
  if (d.prev) out.push({ label: 'Đơn trước', ...d.prev });
  if (d.next) out.push({ label: 'Đơn tiếp theo', ...d.next });
  return out;
});

const EXTRA_ACTION = { document: 'lập văn bản', delete: 'xóa khỏi sổ' };
function actionLabel(a) {
  const l = props.meta?.labels?.action?.[a] || EXTRA_ACTION[a] || a || '';
  return l ? l.charAt(0).toUpperCase() + l.slice(1) : '—';
}
function fmtSize(n) {
  const v = Number(n) || 0;
  if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB`;
  if (v >= 1024) return `${Math.round(v / 1024)} KB`;
  return `${v} B`;
}

// ───────────────────────────── người dùng (chọn người xử lý) ─────────────────────────────
async function ensureUsers() {
  if (userOptions.value.length) return;
  try {
    const res = auth.previewMode ? SAMPLE_USERS : await api.get('/api/directory/users');
    const list = Array.isArray(res) ? res : (res?.items || res?.users || []);
    userOptions.value = list
      .filter((u) => !u.status || u.status === 'active')
      .map((u) => ({ value: u.id, label: u.department_name ? `${u.full_name} — ${u.department_name}` : (u.full_name || `#${u.id}`) }));
  } catch {
    toast.push('Không tải được danh bạ người dùng để chọn người xử lý', 'danger');
  }
}

// ───────────────────────────── biểu mẫu tạo / sửa ─────────────────────────────
async function openCreate() {
  formPetition.value = null;
  formOpen.value = true;
  ensureUsers();
}
function openEdit() {
  formPetition.value = detail.value;
  formOpen.value = true;
}
async function onSaved(res) {
  const wasEdit = !!formPetition.value;
  formOpen.value = false;
  if (wasEdit) {
    await refreshAfterChange();
    return;
  }
  await load();
  emit('changed');
  if (res?.id) openDetail({ id: res.id });
}

// ───────────────────────────── hộp thoại thao tác ─────────────────────────────
function openDialog(cfg) {
  Object.assign(dlg, { intro: '', introTone: 'info', fields: [], initial: {}, submitText: 'Lưu', variant: 'accent', error: '', run: null }, cfg, { open: true });
}

async function submitDialog(vals) {
  if (!dlg.run) return;
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: thao tác chỉ mô phỏng, không gửi lên máy chủ.', 'ok');
    dlg.open = false;
    return;
  }
  dlg.error = '';
  acting.value = true;
  try {
    await dlg.run(vals);
    dlg.open = false;
  } catch (e) {
    dlg.error = e?.status === 403 ? (e?.message || 'Bạn không đủ quyền thực hiện thao tác này') : (e?.message || 'Thao tác thất bại');
  } finally {
    acting.value = false;
  }
}

function runAction(act) {
  const p = detail.value;
  const def = defs.value[act];
  if (!p || !def) return;
  const closing = closingNote(def);
  openDialog({
    title: `${def.title}: đơn ${p.code}`,
    intro: [def.intro, closing].filter(Boolean).join(' '),
    introTone: closing ? 'warn' : 'info',
    fields: def.fields,
    submitText: def.label,
    variant: def.variant === 'secondary' ? 'accent' : def.variant,
    run: async (vals) => {
      const res = await api.post(`/api/citizen/petitions/${p.id}/action/${act}`, vals);
      const done = props.meta?.labels?.action?.[act] || def.label.toLowerCase();
      toast.push(`Đã ${done} — đơn ${p.code}${res?.due ? `, hạn ${fmtDate(res.due)}` : ''}`, 'ok');
      await refreshAfterChange();
    }
  });
}

async function openAssign() {
  const p = detail.value;
  if (!p) return;
  await ensureUsers();
  const m = props.meta || {};
  openDialog({
    title: `Giao xử lý đơn ${p.code}`,
    intro: `Người được giao xem được nội dung đơn để xử lý${p.category === 'to_cao' ? ' (danh tính người tố cáo vẫn được giữ bí mật nếu người được giao không có quyền đặc biệt)' : ''}. Công việc tạo ra không chứa thông tin công dân.`,
    fields: [
      { name: 'handler_id', label: 'Người xử lý', type: 'select', options: userOptions.value, required: true },
      { name: 'create_task', label: '', type: 'checkbox', checkLabel: 'Tạo công việc cho người xử lý', show: () => !!m.has_tasks },
      { name: 'due_date', label: 'Hạn công việc', type: 'date', show: (v) => !!m.has_tasks && !!v.create_task },
      { name: 'note', label: 'Ý kiến giao việc', type: 'textarea', rows: 2 }
    ],
    initial: { handler_id: p.handler_id, create_task: !!m.create_task_default && !!m.has_tasks, due_date: p.due || '' },
    submitText: 'Giao xử lý',
    run: async (vals) => {
      await api.post(`/api/citizen/petitions/${p.id}/assign`, { handler_id: vals.handler_id, create_task: !!vals.create_task, due_date: vals.due_date || null, note: vals.note || '' });
      toast.push(`Đã giao xử lý đơn ${p.code}`, 'ok');
      await refreshAfterChange();
    }
  });
}

function openDelivery(d) {
  const p = detail.value;
  if (!p) return;
  const first = (p.petitioners || [])[0];
  const lb = props.meta?.labels || {};
  openDialog({
    title: d ? 'Sửa thông tin tống đạt' : `Tống đạt văn bản: đơn ${p.code}`,
    intro: 'Trình tự tống đạt: trực tiếp (biên bản giao nhận), qua bưu điện (phiếu báo phát), niêm yết (biên bản niêm yết).',
    fields: [
      { name: 'doc_kind', label: 'Văn bản tống đạt', type: 'select', options: optsOf(lb.doc_kind), required: true },
      { name: 'doc_no', label: 'Số văn bản', type: 'text', max: 100 },
      { name: 'doc_date', label: 'Ngày văn bản', type: 'date' },
      { name: 'method', label: 'Hình thức tống đạt', type: 'select', options: optsOf(lb.delivery_method), required: true },
      { name: 'status', label: 'Tình trạng', type: 'select', options: optsOf(lb.delivery_status), required: true },
      { name: 'delivered_date', label: 'Ngày tống đạt', type: 'date', hint: 'Bắt buộc khi tình trạng là "Đã tống đạt".' },
      { name: 'recipient', label: 'Người nhận', type: 'text', max: 300, show: () => !p.identity_hidden },
      { name: 'tracking_no', label: 'Mã bưu gửi', type: 'text', max: 60, show: (v) => v.method === 'post' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }
    ],
    initial: d
      ? { ...d }
      : { doc_kind: p.status === 'resolved' ? 'decision' : 'accept', method: 'direct', status: 'done', delivered_date: todayStr(), recipient: first && !first.hidden ? first.full_name : '' },
    submitText: d ? 'Lưu' : 'Ghi nhận',
    run: async (vals) => {
      if (d) await api.put(`/api/citizen/deliveries/${d.id}`, vals);
      else await api.post(`/api/citizen/petitions/${p.id}/deliveries`, vals);
      toast.push('Đã ghi nhận tống đạt', 'ok');
      await refreshAfterChange();
    }
  });
}

function confirmDeleteDelivery(d) {
  openDialog({
    title: 'Xóa bản ghi tống đạt',
    intro: `Xóa bản ghi tống đạt "${L(props.meta, 'doc_kind', d.doc_kind)}"? Thao tác được ghi vào lịch sử xử lý đơn và không khôi phục được từ giao diện.`,
    introTone: 'warn',
    fields: [],
    submitText: 'Xóa bản ghi',
    variant: 'danger',
    run: async () => {
      await api.del(`/api/citizen/deliveries/${d.id}`);
      toast.push('Đã xóa bản ghi tống đạt', 'ok');
      await refreshAfterChange();
    }
  });
}

function openFollowup() {
  const p = detail.value;
  if (!p) return;
  const canNew = !!props.meta?.perms?.can_receive && !p.next;
  openDialog({
    title: `Theo dõi sau giải quyết: đơn ${p.code}`,
    fields: [
      { name: 'kind', label: 'Loại theo dõi', type: 'select', options: optsOf(props.meta?.labels?.followup_kind), required: true },
      { name: 'date', label: 'Ngày', type: 'date', required: true },
      { name: 'org', label: 'Cơ quan giải quyết tiếp, Tòa án thụ lý', type: 'text', max: 300 },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      {
        name: 'create_new', label: '', type: 'checkbox', checkLabel: 'Vào sổ đơn khiếu nại lần hai / tố cáo tiếp gửi đến Ban (sao chép người đứng đơn)',
        show: (v) => canNew && ['complaint2', 'denounce_again'].includes(v.kind)
      }
    ],
    initial: { kind: p.category === 'to_cao' ? 'denounce_again' : 'complaint2', date: todayStr() },
    submitText: 'Ghi nhận',
    run: async (vals) => {
      const res = await api.post(`/api/citizen/petitions/${p.id}/followups`, { ...vals, create_new: !!vals.create_new });
      toast.push(res?.next?.code ? `Đã ghi nhận và vào sổ đơn ${res.next.code}` : 'Đã ghi nhận theo dõi', 'ok');
      await refreshAfterChange();
    }
  });
}

function openDelete() {
  const p = detail.value;
  if (!p) return;
  openDialog({
    title: `Xóa đơn ${p.code} khỏi sổ`,
    intro: 'Đơn sẽ bị loại khỏi sổ đơn thư và các báo cáo; công việc xử lý liên quan bị hủy. Chỉ dùng khi vào sổ nhầm hoặc trùng bản ghi.',
    introTone: 'warn',
    fields: [{ name: 'reason', label: 'Lý do xóa', type: 'textarea', required: true, placeholder: 'Vào sổ nhầm, trùng bản ghi...' }],
    submitText: 'Xóa đơn',
    variant: 'danger',
    run: async (vals) => {
      await apiDelete(`/api/citizen/petitions/${p.id}`, { reason: vals.reason });
      toast.push(`Đã xóa đơn ${p.code} khỏi sổ`, 'ok');
      drawerOpen.value = false;
      detail.value = null;
      await load();
      emit('changed');
    }
  });
}

// ───────────────────────────── lập văn bản .docx ─────────────────────────────
async function openDoc() {
  const p = detail.value;
  if (!p) return;
  docLoading.value = true;
  let tpl;
  try {
    tpl = auth.previewMode ? sampleTemplates() : await api.get('/api/citizen/templates');
  } catch (e) {
    toast.push(e?.message || 'Không tải được danh sách mẫu văn bản', 'danger');
    docLoading.value = false;
    return;
  }
  docLoading.value = false;
  const kinds = tpl?.kinds || props.meta?.labels?.template_kind || {};
  const has = new Set((tpl?.items || []).map((t) => t.code));
  const options = Object.entries(kinds).map(([value, label]) => ({
    value, label: has.has(value) ? shortLabel(label) : `${shortLabel(label)} — chưa có mẫu .docx`, disabled: !has.has(value)
  }));
  const guess = { new: 'accept', processing: 'accept', guided: 'guide', forwarded: 'forward', not_accepted: 'reject' }[p.status] || 'accept';
  const first = has.has(guess) ? guess : (options.find((o) => !o.disabled)?.value ?? null);
  openDialog({
    title: `Lập văn bản: đơn ${p.code}`,
    intro: has.size
      ? 'Tệp Word được điền sẵn từ mẫu đã tải lên (số CCCD không đưa vào văn bản; danh tính được che theo quyền của bạn). Cơ quan nhận, lý do lấy theo kết quả xử lý đã ghi trên đơn.'
      : 'Chưa có mẫu .docx nào được tải lên. Người quản lý tải mẫu tại mục "Mẫu văn bản" rồi quay lại lập văn bản.',
    introTone: has.size ? 'info' : 'warn',
    fields: [
      { name: 'kind', label: 'Loại văn bản', type: 'select', options, required: true },
      { name: 'doc_no', label: 'Số, ký hiệu văn bản', type: 'text', max: 100, placeholder: 'VD: 15/TB-BQLDA' },
      { name: 'doc_date', label: 'Ngày ban hành', type: 'date', value: todayStr() }
    ],
    initial: { kind: first },
    submitText: 'Tải tệp .docx',
    run: async (vals) => {
      // Query chỉ mang số, ngày văn bản (không có dữ liệu công dân).
      const qs = new URLSearchParams();
      if (vals.doc_no) qs.set('doc_no', vals.doc_no);
      if (vals.doc_date) qs.set('doc_date', vals.doc_date);
      const q = qs.toString();
      const name = await downloadFile(`/api/citizen/petitions/${p.id}/docx/${vals.kind}${q ? `?${q}` : ''}`, `${vals.kind}-${p.code}.docx`);
      toast.push(`Đã tạo văn bản ${name}`, 'ok');
      await refreshAfterChange();
    }
  });
}

onMounted(load);
defineExpose({ openCreate, reload: load });
</script>

<style scoped src="./citizen.css"></style>
