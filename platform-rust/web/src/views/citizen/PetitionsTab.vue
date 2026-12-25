<template>
  <div>
    <div class="quick-row" role="group" aria-label="Lọc nhanh">
      <BaseButton v-for="x in QUICK" :key="x.value" :variant="viewFilter === x.value ? 'accent' : 'secondary'" size="sm" :aria-pressed="viewFilter === x.value" @click="viewFilter = x.value">{{ x.label }}</BaseButton>
    </div>
    <FilterBar v-model="search" placeholder="Tìm toàn sổ: số vào sổ, họ tên, số CCCD, nội dung...">
      <NSelect v-model:value="viewFilter" :options="viewOptions" aria-label="Lọc theo tình trạng xử lý" class="filter-sel wide" />
      <NSelect v-model:value="catFilter" :options="catOptions" aria-label="Lọc theo loại đơn" class="filter-sel" />
      <NSelect v-model:value="sourceFilter" :options="sourceOptions" aria-label="Lọc theo nguồn đơn" class="filter-sel" />
      <NSelect v-if="seeAll" v-model:value="handlerFilter" :options="userOptions" clearable filterable placeholder="Mọi người xử lý" aria-label="Lọc theo người xử lý" class="filter-sel" />
      <NInput v-model:value="fromFilter" class="filter-sel" :input-props="{ type: 'date', 'aria-label': 'Nhận đơn từ ngày' }" />
      <NInput v-model:value="toFilter" class="filter-sel" :input-props="{ type: 'date', 'aria-label': 'Nhận đơn đến ngày' }" />
      <NCheckbox v-model:checked="dupFilter">Đơn trùng, gửi nhiều lần</NCheckbox>
      <BaseButton v-if="seeAll" variant="secondary" size="sm" :loading="exporting" title="Xuất theo bộ lọc (không gồm từ khóa tìm kiếm)" @click="exportList">
        <AppIcon name="download" :size="14" />
        <span>Xuất Excel</span>
      </BaseButton>
      <BaseButton variant="secondary" size="sm" :disabled="!rows.length" @click="openLedger">
        <AppIcon name="printer" :size="14" />
        <span>In sổ</span>
      </BaseButton>
    </FilterBar>
    <p v-if="seeAll" class="faint export-note">Xuất Excel theo bộ lọc, không gồm từ khóa tìm kiếm. Tệp xuất ra là tài liệu nội bộ.</p>

    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem sổ đơn thư" :description="forbidden" />
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được sổ đơn thư:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

    <EmptyState
      v-else-if="!rows.length"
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
      <DataTable :columns="columns" :rows="rows" :scroll-x="1180" :selected-key="detail?.id ?? null" @row-click="openDetail">
        <template #cell-code="{ row }">
          <div class="cell-primary mono-strong">{{ row.code }}</div>
          <StatusChip v-if="Number(row.times_sent) > 1" tone="review">Gửi lần {{ row.times_sent }}</StatusChip>
        </template>
        <template #cell-received_date="{ row }">
          <div class="tabular">{{ fmtDate(row.received_date) }}</div>
          <div class="faint cell-sub">{{ shortLabel(L(meta, 'source', row.source)) }}</div>
        </template>
        <template #cell-petitioner="{ row }">
          <div class="cell-primary">{{ row.petitioner || '—' }}</div>
          <div v-if="row.confidential" class="chip-row"><StatusChip tone="danger" icon="shield">Giữ bí mật</StatusChip></div>
        </template>
        <template #cell-category="{ row }">
          <StatusChip :tone="catTone(row.category)">{{ catLabel(meta, row) }}</StatusChip>
          <div v-if="row.is_multi" class="faint cell-sub">Nhiều nội dung</div>
        </template>
        <template #cell-summary="{ row }"><div class="cell-clip">{{ row.summary }}</div></template>
        <template #cell-status="{ row }">
          <StatusChip :tone="statusTone(row.status)">{{ L(meta, 'status', row.status) }}</StatusChip>
          <StatusChip v-if="row.closed_at && row.on_time === false" tone="danger">Quá hạn</StatusChip>
          <div v-if="row.result_kind" class="faint cell-sub">{{ L(meta, 'result', row.result_kind) }}</div>
        </template>
        <template #cell-due="{ row }">
          <template v-if="row.due">
            <div class="tabular">{{ fmtDate(row.due) }}</div>
            <StatusChip v-if="dueLabel(row.due_state)" :tone="dueTone(row.due_state)">{{ dueLabel(row.due_state) }}</StatusChip>
          </template>
          <span v-else-if="row.closed_at" class="faint">Kết thúc {{ fmtDate(row.closed_at) }}</span>
          <span v-else class="faint">—</span>
        </template>
        <template #cell-handler_name="{ row }">
          <span v-if="row.handler_name">{{ row.handler_name }}</span>
          <span v-else class="faint">Chưa giao</span>
        </template>
      </DataTable>
      <div v-if="total > PAGE_SIZE" class="tool-row ct-foot-note">
        <span class="faint">Trang {{ page }}/{{ Math.ceil(total / PAGE_SIZE) }} · {{ total }} đơn</span>
        <BaseButton variant="secondary" size="sm" :disabled="page <= 1" @click="goPage(-1)">Trang trước</BaseButton>
        <BaseButton variant="secondary" size="sm" :disabled="page * PAGE_SIZE >= total" @click="goPage(1)">Trang sau</BaseButton>
      </div>
    </template>

    <!-- Ngăn chi tiết đơn -->
    <DetailDrawer :open="drawerOpen" :width="680" @close="closeDrawer">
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
          <div v-if="detail.confidential && !detail.identity_hidden" class="kv">
            <span class="kv-k">Bảo mật</span>
            <span class="kv-v"><StatusChip tone="danger" icon="shield">Giữ bí mật danh tính người gửi đơn</StatusChip></span>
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

        <FilesBox
          kind="petitions"
          :record-id="detail.id"
          :files="detail.files || []"
          :hidden="detail.files_hidden"
          :can-upload="!!(detail.can?.work || detail.can?.receive)"
          @changed="refreshAfterChange"
        />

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
          <BaseButton v-if="detail.can?.documents" variant="secondary" size="sm" :loading="docLoading" @click="openDoc()">
            <AppIcon name="file" :size="15" />
            <span>Lập văn bản</span>
          </BaseButton>
          <BaseButton v-if="detail.can?.workflow && meta?.has_workflow" variant="secondary" size="sm" @click="openWorkflow">
            <AppIcon name="workflow" :size="15" />
            <span>Tạo phiếu quy trình</span>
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

    <DocPrint :open="!!printVars" :vars="printVars" @close="closeDoc" />
    <PetitionLedger v-if="ledger.open" :open="ledger.open" :meta="meta" :params="ledger.params" :scope="ledger.scope" @close="closeLedger" />

    <PetitionForm
      :open="formOpen"
      :meta="meta"
      :petition="formPetition"
      :user-options="userOptions"
      :dept-options="deptOptions"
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
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { citizenApi } from '@/api/citizen';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DocPrint from './DocPrint.vue';
import FilesBox from './FilesBox.vue';
import FormDialog from './FormDialog.vue';
import PetitionLedger from './PetitionLedger.vue';
import { qv, useCitizenQuery } from './query';
import PetitionForm from './PetitionForm.vue';
import {
  L, OPEN_STATUS, actionDefs, apiDelete, availableActions, catLabel, catTone, closingNote, dash, dueLabel, dueTone,
  fmtDate, fmtDateTime, loadDeptOptions, loadUserOptions, optsOf, shortLabel, statusTone, todayStr
} from './shared';

const props = defineProps({
  meta: { type: Object, default: null }
});
const emit = defineEmits(['changed']);

const toast = useToastStore();

const PAGE_SIZE = 500;
const { route, patch } = useCitizenQuery();
// Bộ lọc ban đầu lấy từ địa chỉ trang (ô thống kê, liên kết cũ, tải lại trang). Từ khóa không bao giờ nằm trên URL.
const q0 = route.query;
function viewFromQuery() {
  if (qv(q0.due) === 'soon' || qv(q0.due) === 'overdue') return qv(q0.due);
  if (qv(q0.scope) === 'mine') return 'mine';
  const st = qv(q0.status);
  if (st === 'open' || st === 'closed') return st;
  return st ? `st:${st}` : 'all';
}
const search = ref('');
const viewFilter = ref(viewFromQuery());
const catFilter = ref(qv(q0.category) || 'all');
const sourceFilter = ref(qv(q0.source) || 'all');
const handlerFilter = ref(Number(qv(q0.handler_id)) || null);
const fromFilter = ref(qv(q0.from));
const toFilter = ref(qv(q0.to));
const dupFilter = ref(qv(q0.dup) === '1');
const page = ref(Number(qv(q0.page)) || 1);
const exporting = ref(false);
const printVars = ref(null);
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

const deptOptions = ref([]);
const ledger = reactive({ open: false, params: {}, scope: '' });
const formOpen = ref(false);
const formPetition = ref(null);
const userOptions = ref([]);

const dlg = reactive({ open: false, title: '', intro: '', introTone: 'info', fields: [], initial: {}, submitText: 'Lưu', variant: 'accent', error: '', run: null });

const columns = [
  { key: 'code', label: 'Số vào sổ', width: '132px' },
  { key: 'received_date', label: 'Ngày nhận', width: '120px' },
  { key: 'petitioner', label: 'Người đứng đơn', width: '170px' },
  { key: 'category', label: 'Phân loại', width: '130px' },
  { key: 'summary', label: 'Tóm tắt nội dung' },
  { key: 'status', label: 'Trạng thái', width: '150px' },
  { key: 'due', label: 'Hạn', width: '120px' },
  { key: 'handler_name', label: 'Người xử lý', width: '130px' }
];
const QUICK = [
  { value: 'open', label: 'Đang xử lý' },
  { value: 'soon', label: 'Sắp đến hạn' },
  { value: 'overdue', label: 'Quá hạn' },
  { value: 'mine', label: 'Tôi xử lý' },
  { value: 'closed', label: 'Đã kết thúc' },
  { value: 'all', label: 'Tất cả' }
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

const sourceOptions = computed(() => [{ label: 'Mọi nguồn đơn', value: 'all' }, ...optsOf(props.meta?.labels?.source, true)]);
const hasFilter = computed(() => !!search.value.trim() || viewFilter.value !== 'all' || Object.keys(listParams()).some((k) => !['size', 'page', 'status', 'due', 'sort', 'scope'].includes(k)));

// Tìm kiếm chạy ở MÁY CHỦ qua POST …/search: từ khóa (họ tên, số CCCD) nằm trong thân yêu cầu chứ không trên URL.
function listParams() {
  const p = { size: String(PAGE_SIZE), page: String(page.value) };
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
  if (sourceFilter.value !== 'all') p.source = sourceFilter.value;
  if (handlerFilter.value) p.handler_id = String(handlerFilter.value);
  if (fromFilter.value) p.from = fromFilter.value;
  if (toFilter.value) p.to = toFilter.value;
  if (dupFilter.value) p.dup = '1';
  return p;
}

function fetchList() {
  const p = listParams();
  const q = search.value.trim();
  return q ? api.post('/api/citizen/petitions/search', { ...p, q }) : api.get(`/api/citizen/petitions?${new URLSearchParams(p).toString()}`);
}

let loadSeq = 0;
let searchTimer = 0;

async function load() {
  const seq = ++loadSeq;
  loadError.value = '';
  forbidden.value = '';
  loading.value = true;
  try {
    const res = await fetchList();
    if (seq !== loadSeq) return;
    rows.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total) || rows.value.length;
    canCreate.value = !!res?.can_create;
    seeAll.value = !!res?.see_all;
    if (seeAll.value) ensureUsers();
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
  sourceFilter.value = 'all';
  handlerFilter.value = null;
  fromFilter.value = '';
  toFilter.value = '';
  dupFilter.value = false;
}

function reloadFirst() {
  page.value = 1;
  load();
}
function goPage(d) {
  page.value += d;
  load();
  syncFilters();
}
function syncFilters() {
  const p = listParams();
  patch({
    status: p.status && p.scope !== 'mine' ? p.status : '', due: p.due || '', scope: p.scope || '', category: p.category || '', source: p.source || '',
    handler_id: p.handler_id || '', from: p.from || '', to: p.to || '', dup: p.dup || '', page: page.value > 1 ? String(page.value) : ''
  });
}
watch([viewFilter, catFilter, sourceFilter, handlerFilter, fromFilter, toFilter, dupFilter], () => {
  reloadFirst();
  syncFilters();
});
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(reloadFirst, 350);
});

async function exportList() {
  exporting.value = true;
  try {
    await citizenApi.exportPetitions(listParams());
  } catch (e) {
    toast.push(e?.message || 'Không xuất được sổ đơn thư', 'danger');
  } finally {
    exporting.value = false;
  }
}

// ───────────────────────────── chi tiết ─────────────────────────────
async function fetchDetail(id) {
  return api.get(`/api/citizen/petitions/${id}`);
}

async function loadDetail(id) {
  drawerOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await fetchDetail(id);
    if (!detail.value) throw new Error('Không tìm thấy đơn');
  } catch (e) {
    toast.push(e?.status === 403 ? (e?.message || 'Bạn không đủ quyền xem đơn này') : (e?.message || 'Không tải được chi tiết đơn'), 'danger');
    closeDrawer();
  } finally {
    detailLoading.value = false;
  }
}
// Đơn đang mở ghi lên địa chỉ (`?tab=petitions&id=…`) để gửi liên kết, tải lại trang không mất.
async function openDetail(row) {
  if (Number(qv(route.query.id)) === row.id) await loadDetail(row.id);
  else patch({ tab: 'petitions', id: String(row.id) });
}
function closeDrawer() {
  drawerOpen.value = false;
  patch({ id: '' });
}

async function refreshAfterChange() {
  const id = detail.value?.id;
  await load();
  emit('changed');
  if (id && drawerOpen.value) {
    try {
      detail.value = await fetchDetail(id);
    } catch {
      closeDrawer();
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
function closeDoc() {
  printVars.value = null;
  if (detail.value) drawerOpen.value = true;
  patch({ doc: '', doc_no: '', doc_date: '' });
}

// ───────────────────────────── in sổ ─────────────────────────────
function openLedger() {
  const { size, page: _page, ...params } = listParams();
  const text = search.value.trim();
  if (text) params.q = text;
  const notes = [];
  if (!seeAll.value) notes.push('Chỉ gồm đơn do người in vào sổ hoặc được giao xử lý');
  const view = viewFilter.value === 'all' ? '' : viewOptions.value.find((o) => o.value === viewFilter.value)?.label;
  const filters = [
    view,
    params.category ? L(props.meta, 'category', params.category) : '',
    params.source ? shortLabel(L(props.meta, 'source', params.source)) : '',
    params.handler_id ? 'theo người xử lý' : '',
    params.dup ? 'đơn trùng, gửi nhiều lần' : '',
    text ? 'theo từ khóa tìm kiếm' : ''
  ].filter(Boolean);
  if (filters.length) notes.push(`Sổ in theo bộ lọc: ${filters.join('; ')}`);
  Object.assign(ledger, { open: true, params, scope: notes.join('. ') });
}
function closeLedger() {
  ledger.open = false;
  patch({ print: '' });
}

async function ensureDepts() {
  if (deptOptions.value.length) return;
  try {
    deptOptions.value = await loadDeptOptions();
  } catch {
    toast.push('Không tải được danh sách phòng ban', 'danger');
  }
}

// ───────────────────────────── người dùng (chọn người xử lý) ─────────────────────────────
async function ensureUsers() {
  if (userOptions.value.length) return;
  try {
    userOptions.value = await loadUserOptions();
  } catch {
    toast.push('Không tải được danh bạ người dùng để chọn người xử lý', 'danger');
  }
}

// ───────────────────────────── biểu mẫu tạo / sửa ─────────────────────────────
async function openCreate() {
  formPetition.value = null;
  formOpen.value = true;
  ensureUsers();
  ensureDepts();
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
  dlg.error = '';
  acting.value = true;
  try {
    const after = await dlg.run(vals);
    dlg.open = false;
    if (typeof after === 'function') after();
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
      // Ra quyết định xong thì hỏi lập văn bản gửi công dân, điền sẵn số, ngày, cơ quan, lý do vừa nhập.
      if (!DOC_AFTER.includes(act) || !detail.value?.can?.documents) return null;
      return () => askDoc(act, vals);
    }
  });
}

const DOC_AFTER = ['accept', 'reject', 'guide', 'forward'];
function askDoc(kind, vals) {
  const label = shortLabel(props.meta?.labels?.template_kind?.[kind] || 'văn bản').toLowerCase();
  openDialog({
    title: 'Lập văn bản ngay?',
    intro: `Lập ${label} cho đơn ${detail.value?.code || ''} ngay? Bấm "Đóng" để làm sau bằng nút "Lập văn bản".`,
    fields: [],
    submitText: 'Lập văn bản',
    run: async () => () => openDoc({ kind, doc_no: vals.doc_no || '', doc_date: vals.doc_date || '', to_org: vals.to_org || '', reason: vals.reason || '' })
  });
}

async function openAssign() {
  const p = detail.value;
  if (!p) return;
  await Promise.all([ensureUsers(), ensureDepts()]);
  const m = props.meta || {};
  openDialog({
    title: `Giao xử lý đơn ${p.code}`,
    intro: `Người được giao xem được nội dung đơn để xử lý${p.category === 'to_cao' ? ' (danh tính người tố cáo vẫn được giữ bí mật nếu người được giao không có quyền đặc biệt)' : ''}. Công việc tạo ra không chứa thông tin công dân.`,
    fields: [
      { name: 'handler_id', label: 'Người xử lý', type: 'select', options: userOptions.value, required: true },
      { name: 'handler_dept_id', label: 'Phòng xử lý', type: 'select', options: deptOptions.value },
      { name: 'create_task', label: '', type: 'checkbox', checkLabel: 'Tạo công việc cho người xử lý', show: () => !!m.has_tasks },
      { name: 'due_date', label: 'Hạn công việc', type: 'date', show: (v) => !!m.has_tasks && !!v.create_task },
      { name: 'note', label: 'Ý kiến giao việc', type: 'textarea', rows: 2 }
    ],
    initial: { handler_id: p.handler_id, handler_dept_id: p.handler_dept_id || null, create_task: !!m.create_task_default && !!m.has_tasks, due_date: p.due || '' },
    submitText: 'Giao xử lý',
    run: async (vals) => {
      await api.post(`/api/citizen/petitions/${p.id}/assign`, { handler_id: vals.handler_id, handler_dept_id: vals.handler_dept_id || null, create_task: !!vals.create_task, due_date: vals.due_date || null, note: vals.note || '' });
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
      closeDrawer();
      detail.value = null;
      await load();
      emit('changed');
    }
  });
}

// ───────────────────────────── lập văn bản (mẫu Word hoặc mẫu in mặc định) ─────────────────────────────
async function openDoc(preset = {}) {
  const p = detail.value;
  if (!p) return;
  docLoading.value = true;
  let tpl;
  try {
    tpl = await api.get('/api/citizen/templates');
  } catch (e) {
    toast.push(e?.message || 'Không tải được danh sách mẫu văn bản', 'danger');
    return;
  } finally {
    docLoading.value = false;
  }
  const kinds = tpl?.kinds || props.meta?.labels?.template_kind || {};
  const has = new Set((tpl?.items || []).map((t) => t.code));
  const guess = { guided: 'guide', forwarded: 'forward', not_accepted: 'reject' }[p.status] || 'accept';
  const toOrg = p.close_to_org || p.authority_org || '';
  const reason = p.close_reason || '';
  openDialog({
    title: `Lập văn bản: đơn ${p.code}`,
    intro: 'Mẫu in mặc định theo thể thức Nghị định 30/2020/NĐ-CP. Loại văn bản đã có mẫu Word thì tải được tệp .docx điền sẵn. Số CCCD không đưa vào văn bản; danh tính được che theo quyền của bạn.',
    fields: [
      { name: 'kind', label: 'Loại văn bản', type: 'select', options: Object.entries(kinds).map(([value, label]) => ({ value, label: shortLabel(label) })), required: true },
      { name: 'doc_no', label: 'Số, ký hiệu văn bản', type: 'text', max: 100, placeholder: 'VD: 15/TB-BQLDA' },
      { name: 'doc_date', label: 'Ngày ban hành', type: 'date', value: todayStr() },
      { name: 'to_org', label: 'Cơ quan có thẩm quyền', type: 'text', max: 300, show: (v) => ['guide', 'forward'].includes(v.kind) },
      { name: 'reason', label: 'Lý do không thụ lý', type: 'textarea', rows: 2, show: (v) => v.kind === 'reject' },
      { name: 'signer_name', label: 'Người ký (để trống: theo cấu hình)', type: 'text', max: 100 },
      { name: 'use_docx', label: 'Định dạng', type: 'checkbox', checkLabel: 'Tải tệp Word (.docx) theo mẫu đã tải lên', show: (v) => has.has(v.kind) }
    ],
    initial: {
      kind: preset.kind || guess, doc_no: preset.doc_no || '', doc_date: preset.doc_date || todayStr(),
      to_org: preset.to_org || toOrg, reason: preset.reason || reason, use_docx: true
    },
    submitText: 'Lập văn bản',
    run: async (vals) => {
      // Chỉ gửi trên URL phần người dùng sửa khác với dữ liệu đơn (máy chủ tự lấy giá trị đã lưu).
      const query = { doc_no: vals.doc_no, doc_date: vals.doc_date, signer_name: vals.signer_name };
      if (vals.to_org && vals.to_org !== toOrg) query.to_org = vals.to_org;
      if (vals.reason && vals.reason !== reason) query.reason = vals.reason;
      if (vals.use_docx && has.has(vals.kind)) {
        const name = await citizenApi.docx(p.id, vals.kind, query, `${vals.kind}-${p.code}.docx`);
        toast.push(`Đã tạo văn bản ${name}`, 'ok');
        await refreshAfterChange();
        return null;
      }
      const res = await citizenApi.docData(p.id, vals.kind, query);
      return () => { drawerOpen.value = false; printVars.value = res?.vars || null; };
    }
  });
}

function openWorkflow() {
  const p = detail.value;
  if (!p) return;
  openDialog({
    title: `Tạo phiếu quy trình: đơn ${p.code}`,
    intro: 'Phiếu quy trình chỉ ghi số vào sổ, ngày nhận, phân loại; không chép họ tên, địa chỉ, nội dung đơn sang phân hệ Quy trình.',
    fields: [{
      name: 'template', label: 'Quy trình', type: 'select', required: true,
      options: [
        { value: '3A', label: '3A. Tiếp nhận, phân loại và giải quyết đơn kiến nghị, phản ánh' },
        { value: '3B', label: '3B. Tiếp nhận, giải quyết và trả lời đơn (có tống đạt)' }
      ]
    }],
    initial: { template: '3B' },
    submitText: 'Tạo phiếu',
    run: async (vals) => {
      const res = await citizenApi.workflow(p.id, vals.template);
      toast.push(`Đã tạo phiếu ${res?.code || ''}`, 'ok');
      await refreshAfterChange();
    }
  });
}

watch(() => [qv(route.query.tab), qv(route.query.id)], async ([tab, v]) => {
  if (tab !== 'petitions') return;
  const id = Number(v) || 0;
  if (!id) drawerOpen.value = false;
  else if (!drawerOpen.value || detail.value?.id !== id) await loadDetail(id);
});

onMounted(async () => {
  const loaded = load();
  if (qv(route.query.print) === '1') {
    await loaded;
    if (!forbidden.value) openLedger();
  }
  const id = Number(qv(route.query.id)) || 0;
  if (!id) return;
  await loadDetail(id);
  // Liên kết cũ tới trang in văn bản của một đơn.
  const kind = qv(route.query.doc);
  if (kind && detail.value?.can?.documents) await openDoc({ kind, doc_no: qv(route.query.doc_no), doc_date: qv(route.query.doc_date) });
});
defineExpose({ openCreate, openDetail, reload: load });
</script>

<style scoped src="./citizen.css"></style>
<style scoped>
.quick-row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
.export-note { margin: -6px 0 10px; font-size: 12px; }
</style>
