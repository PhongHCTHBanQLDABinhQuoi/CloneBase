<template>
  <div>
    <DetailDrawer :open="open" :title="detail?.code || 'Chi tiết hồ sơ'" :width="700" @close="$emit('close')">
      <template #header>
        <div>
          <h3 class="dr-title"><span class="mono">{{ detail?.code || 'Chi tiết hồ sơ' }}</span></h3>
          <div v-if="detail" class="dr-sub">
            <StatusChip :tone="statusTone(detail.status)">{{ detail.status_name || detail.status }}</StatusChip>
            <StatusChip v-if="detail.overdue_payment" tone="danger" icon="clock">Quá hạn chi trả</StatusChip>
            <span class="faint">{{ detail.kind_name }}</span>
          </div>
          <div v-if="detail" class="dr-meta">
            <span class="faint">{{ detail.team_name || 'Chưa phân Tổ' }} · {{ detail.officer_name ? `phụ trách: ${detail.officer_name}` : 'chưa phân công cán bộ' }}</span>
            <RouterLink :to="{ path: '/gpmb', query: { project_id: String(detail.project_id) } }">
              Hồ sơ của dự án {{ (detail.project && detail.project.code) || `#${detail.project_id}` }}
            </RouterLink>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="loading && !detail" :count="4" :height="52" />

      <div v-else-if="loadError" class="error-banner" role="alert">
        <span><strong>{{ loadForbidden ? 'Không đủ quyền xem hồ sơ này:' : 'Không tải được hồ sơ:' }}</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
      </div>

      <div v-else-if="detail">
        <SubNav v-model="subTab" :tabs="subTabs" aria-label="Phân mục hồ sơ" />

        <!-- THÔNG TIN HỒ SƠ -->
        <template v-if="subTab === 'info'">
          <div v-if="detail.status === 'blocked' || detail.issue_note" class="dr-warn" role="note">
            <AppIcon name="alert" :size="16" />
            <div>
              <strong>{{ detail.issue_type_name || 'Vướng mắc' }}</strong>
              <div v-if="detail.issue_note" class="pre">{{ detail.issue_note }}</div>
            </div>
          </div>

          <div v-for="al in detail.deadlines || []" :key="al.kind" :class="al.level === 'info' ? 'dr-guard' : 'dr-warn'" role="note">
            <AppIcon name="clock" :size="16" />
            <div><strong>{{ LEVEL_LABEL[al.level] || 'Lưu ý' }}:</strong> {{ al.text }}</div>
          </div>

          <div class="sec-kicker">Chủ sử dụng đất ({{ (detail.owners || []).length }})</div>
          <div v-if="detail.owners_pii_hidden" class="dr-guard" role="note">
            <AppIcon name="shield" :size="15" />
            <span>Họ tên, số giấy tờ, điện thoại, địa chỉ của chủ sử dụng và các ô ghi chú của hồ sơ chỉ hiển thị với cán bộ bồi thường phụ trách hồ sơ (trong phạm vi Tổ).</span>
          </div>
          <div v-if="(detail.owners || []).length" class="own-list">
            <div v-for="o in detail.owners" :key="o.id" class="own-item">
              <div class="own-top">
                <strong>{{ o.full_name || '—' }}</strong>
                <StatusChip tone="accent">{{ o.role_name || o.role || 'Chủ sử dụng' }}</StatusChip>
              </div>
              <div v-if="detail.owners_pii_hidden" class="own-meta faint">
                <span>{{ o.has_id_number ? 'Đã có số giấy tờ' : 'Chưa có số giấy tờ' }}</span>
                <span>{{ o.has_phone ? 'Đã có số điện thoại' : 'Chưa có số điện thoại' }}</span>
              </div>
              <div v-else-if="o.id_number || o.phone || o.address" class="own-meta">
                <span v-if="o.id_number"><span class="faint">CCCD, giấy tờ:</span> <span class="mono">{{ o.id_number }}</span></span>
                <span v-if="o.phone"><span class="faint">Điện thoại:</span> <span class="mono">{{ o.phone }}</span></span>
                <span v-if="o.address"><span class="faint">Địa chỉ liên hệ:</span> {{ o.address }}</span>
              </div>
            </div>
          </div>
          <p v-else class="faint">Chưa có chủ sử dụng.</p>

          <div class="sec-kicker sec-gap">Địa chỉ giải tỏa, thửa đất</div>
          <div class="kv-list">
            <div class="kv"><span class="kv-k">Dự án</span><span class="kv-v">{{ (detail.project && detail.project.label) || `Dự án #${detail.project_id}` }}</span></div>
            <div class="kv">
              <span class="kv-k">Địa chỉ giải tỏa</span>
              <span class="kv-v">
                <template v-if="detail.address">{{ detail.address }}</template>
                <template v-else-if="detail.owners_pii_hidden">
                  <span class="faint">Số nhà, tên đường ẩn theo quyền</span>
                  <span v-if="areaText"> · {{ areaText }}</span>
                </template>
                <template v-else>—</template>
              </span>
            </div>
            <div class="kv"><span class="kv-k">Số tờ, số thửa</span><span class="kv-v tabular">{{ sheetText || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Loại đất</span><span class="kv-v">{{ detail.land_type_name || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Tình trạng pháp lý</span><span class="kv-v">{{ detail.legal_status_name || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Diện tích thửa</span><span class="kv-v tabular">{{ fmtArea(detail.parcel_area) || '—' }}</span></div>
            <div class="kv">
              <span class="kv-k">Diện tích thu hồi</span>
              <span class="kv-v tabular">{{ fmtArea(detail.recover_area) || '—' }}<span v-if="recoverKindName" class="faint"> ({{ recoverKindName }})</span></span>
            </div>
            <div class="kv"><span class="kv-k">Tài sản trên đất</span><span class="kv-v">{{ assetsText || '—' }}</span></div>
            <div v-if="detail.assets_note" class="kv"><span class="kv-k">Mô tả tài sản</span><span class="kv-v pre">{{ detail.assets_note }}</span></div>
          </div>

          <div class="sec-kicker sec-gap">Phân công, theo dõi</div>
          <div class="kv-list">
            <div class="kv"><span class="kv-k">Tổ phụ trách</span><span class="kv-v">{{ detail.team_name || 'Chưa phân Tổ' }}</span></div>
            <div class="kv"><span class="kv-k">Cán bộ phụ trách</span><span class="kv-v">{{ detail.officer_name || 'Chưa phân công' }}</span></div>
            <div v-if="detail.note" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v pre">{{ detail.note }}</span></div>
            <div class="kv">
              <span class="kv-k">Phiếu quy trình</span>
              <span class="kv-v">
                <BaseButton v-if="perms.edit && meta && meta.has_workflow" class="wf-btn" variant="secondary" size="sm" @click="wfOpen = true">
                  {{ detail.workflow ? 'Đổi, bỏ liên kết' : 'Liên kết phiếu' }}
                </BaseButton>
                <template v-if="!detail.workflow">Chưa liên kết phiếu quy trình</template>
                <template v-else-if="detail.workflow.missing">Phiếu đã liên kết không còn tồn tại</template>
                <template v-else>
                  <span class="mono">{{ detail.workflow.code || `Phiếu #${detail.workflow.id}` }}</span>
                  <span v-if="detail.workflow.counter_no" class="faint"> ({{ detail.workflow.counter_no }})</span>
                  <div v-if="detail.workflow.title">{{ detail.workflow.title }}</div>
                  <div class="faint">Bước hiện tại: {{ detail.workflow.step_name || (detail.workflow.status === 'done' ? 'Đã hoàn thành' : detail.workflow.status) || '—' }}</div>
                  <RouterLink v-if="detail.workflow.can_view" :to="`/workflow/jobs/${detail.workflow.id}`">Mở phiếu</RouterLink>
                  <div v-else class="faint">Bạn không có quyền xem phiếu này.</div>
                </template>
              </span>
            </div>
            <div class="kv"><span class="kv-k">Tệp hồ sơ</span><span class="kv-v tabular">{{ detail.file_count || 0 }} tệp</span></div>
            <div class="kv">
              <span class="kv-k">Người lập hồ sơ</span>
              <span class="kv-v">{{ detail.created_by_name || '—' }}<span v-if="detail.created_at" class="faint"> · {{ fmtDateTime(detail.created_at) }}</span></span>
            </div>
            <div v-if="detail.updated_at" class="kv"><span class="kv-k">Cập nhật gần nhất</span><span class="kv-v tabular">{{ fmtDateTime(detail.updated_at) }}</span></div>
          </div>
        </template>

        <!-- TIẾN TRÌNH -->
        <template v-else-if="subTab === 'steps'">
          <div class="prog-box">
            <div class="prog-head">
              <strong class="tabular">{{ progress.done_count || 0 }}/{{ progress.step_count || 0 }} bước</strong>
              <span class="faint tabular">{{ progress.pct || 0 }}%</span>
            </div>
            <div class="bar-track" role="progressbar" :aria-valuenow="progress.pct || 0" aria-valuemin="0" aria-valuemax="100" aria-label="Tiến độ hồ sơ">
              <div :class="['bar-fill', { full: (progress.pct || 0) >= 100 }]" :style="{ width: `${Math.min(100, progress.pct || 0)}%` }"></div>
            </div>
            <div class="prog-lines">
              <div><span class="faint">Hoàn thành gần nhất:</span> {{ progress.last_step ? `${stepLabel(progress.last_step)} (${fmtDate(progress.last_step.date)})` : 'chưa có' }}</div>
              <div><span class="faint">Bước tiếp theo:</span> {{ progress.next_step ? stepLabel(progress.next_step) : 'đã qua các bước' }}</div>
            </div>
            <div class="ms-row">
              <StatusChip v-for="m in milestoneList" :key="m.key" :tone="m.done ? 'done' : 'todo'" :icon="m.done ? 'check' : 'clock'">{{ m.label }}</StatusChip>
            </div>
          </div>

          <div v-if="notesHidden" class="dr-guard" role="note">
            <AppIcon name="shield" :size="15" />
            <span>Ghi chú của từng bước ẩn theo quyền; ngày hoàn thành vẫn hiển thị.</span>
          </div>
          <ol class="step-list">
            <li v-for="s in detail.steps || []" :key="s.code" :class="['step-row', { done: !!s.done_date }]">
              <span class="step-dot" aria-hidden="true"><AppIcon v-if="s.done_date" name="check" :size="12" /></span>
              <div class="step-main">
                <div class="step-name">
                  <span v-if="s.no" class="step-no tabular">{{ s.no }}.</span>
                  <span>{{ s.name }}</span>
                  <StatusChip v-if="s.milestone" tone="accent">Mốc báo cáo</StatusChip>
                </div>
                <div class="step-meta">
                  <span v-if="s.done_date" class="tabular">Hoàn thành {{ fmtDate(s.done_date) }}</span>
                  <span v-else class="faint">Chưa hoàn thành</span>
                </div>
                <div v-if="s.note" class="step-note pre">{{ s.note }}</div>
              </div>
              <div v-if="perms.edit" class="step-act">
                <BaseButton v-if="!s.done_date" variant="secondary" size="sm" @click="openStep(s)">Ghi nhận</BaseButton>
                <template v-else>
                  <BaseButton variant="ghost" size="sm" @click="openStep(s)">Sửa</BaseButton>
                  <BaseButton variant="ghost" size="sm" @click="askUnmarkStep(s)">Bỏ hoàn thành</BaseButton>
                </template>
              </div>
            </li>
          </ol>
        </template>

        <!-- PHƯƠNG ÁN, CHI TRẢ -->
        <template v-else-if="subTab === 'plan'">
          <div class="kv-list">
            <div class="kv">
              <span class="kv-k">Quyết định phê duyệt</span>
              <span class="kv-v">
                <template v-if="detail.plan_decision_no || detail.plan_decision_date">
                  {{ detail.plan_decision_no || '(chưa ghi số)' }}<span v-if="detail.plan_decision_date" class="tabular">, ngày {{ fmtDate(detail.plan_decision_date) }}</span>
                </template>
                <span v-else class="faint">Chưa phê duyệt</span>
              </span>
            </div>
          </div>

          <div v-if="detail.money_hidden" class="dr-guard" role="note" style="margin-top: 14px">
            <AppIcon name="shield" :size="15" />
            <span>Giá trị phương án và các lần chi trả chỉ hiển thị với cán bộ phụ trách hồ sơ hoặc người có quyền tài chính bồi thường.</span>
          </div>

          <template v-else>
            <div class="sec-head">
              <div class="sec-kicker">Phương án bồi thường, hỗ trợ</div>
              <BaseButton v-if="perms.edit" variant="secondary" size="sm" @click="openPlan">
                <AppIcon name="pen" :size="14" />
                <span>Cập nhật phương án</span>
              </BaseButton>
            </div>
            <div class="fig-grid">
              <div class="fig"><span class="fig-k">Bồi thường về đất</span><span class="fig-v tabular">{{ fmtMoney(detail.comp_land) }}</span></div>
              <div class="fig"><span class="fig-k">Bồi thường tài sản</span><span class="fig-v tabular">{{ fmtMoney(detail.comp_assets) }}</span></div>
              <div class="fig"><span class="fig-k">Hỗ trợ</span><span class="fig-v tabular">{{ fmtMoney(detail.comp_support) }}</span></div>
              <div class="fig"><span class="fig-k">Thưởng tiến độ</span><span class="fig-v tabular">{{ fmtMoney(detail.comp_bonus) }}</span></div>
              <div class="fig strong"><span class="fig-k">Tổng giá trị phương án</span><span class="fig-v tabular">{{ fmtMoney(detail.plan_total) }}</span></div>
              <div class="fig"><span class="fig-k">Đã chi trả</span><span class="fig-v tabular">{{ fmtMoney(detail.paid_total) }}</span></div>
              <div class="fig"><span class="fig-k">Còn lại</span><span class="fig-v tabular">{{ fmtMoney(detail.remaining) }}</span></div>
            </div>
            <div v-if="Number(detail.plan_total) > 0" class="bar-track" role="progressbar" :aria-valuenow="paidPct" aria-valuemin="0" aria-valuemax="100" aria-label="Tỷ lệ đã chi trả" style="margin-top: 12px">
              <div :class="['bar-fill', { full: paidPct >= 100 }]" :style="{ width: `${paidPct}%` }"></div>
            </div>
            <div v-if="detail.plan_note" class="kv-list" style="margin-top: 8px">
              <div class="kv"><span class="kv-k">Ghi chú phương án</span><span class="kv-v pre">{{ detail.plan_note }}</span></div>
            </div>
            <div v-if="detail.overdue_payment" class="dr-warn" role="note" style="margin-top: 14px">
              <AppIcon name="clock" :size="16" />
              <div>Đã quá {{ paymentDays }} ngày kể từ ngày phê duyệt phương án mà chưa chi trả lần nào.</div>
            </div>

            <div class="sec-head sec-gap">
              <div class="sec-kicker">Chi trả từng lần ({{ (detail.payments || []).length }})</div>
              <BaseButton v-if="perms.pay" size="sm" @click="openPayment">
                <AppIcon name="plus" :size="14" />
                <span>Ghi nhận chi trả</span>
              </BaseButton>
            </div>
            <DataTable v-if="(detail.payments || []).length" :columns="paymentColumns" :rows="detail.payments" :clickable="false">
              <template #cell-pay_date="{ value }"><span class="tabular">{{ fmtDate(value) }}</span></template>
              <template #cell-amount="{ value }"><strong class="tabular">{{ fmtMoney(value) }}</strong></template>
              <template #cell-voucher_no="{ row }">
                <div>{{ row.voucher_no || '—' }}</div>
                <div v-if="row.content" class="faint cell-sub">{{ row.content }}</div>
              </template>
              <template #cell-created_by_name="{ value }">{{ value || '—' }}</template>
              <template #cell-act="{ row }">
                <BaseButton variant="ghost" size="sm" @click="askDeletePayment(row)">
                  <AppIcon name="x" :size="14" />
                  <span>Xóa</span>
                </BaseButton>
              </template>
            </DataTable>
            <p v-else class="faint">Chưa chi trả lần nào.</p>
          </template>
        </template>

        <!-- TỆP HỒ SƠ -->
        <GpmbFilesPanel
          v-else-if="subTab === 'files'"
          :key="detail.id"
          :case-id="detail.id"
          :can-view="canViewFiles"
          :can-edit="!!perms.edit"
          :count="detail.file_count || 0"
          @changed="load"
        />

        <!-- LỊCH SỬ -->
        <template v-else-if="subTab === 'history'">
          <SkeletonBlock v-if="history === null && !historyError" :count="4" :height="40" />
          <div v-else-if="historyError" class="error-banner" role="alert">
            <span>{{ historyError }}</span>
            <BaseButton variant="secondary" size="sm" @click="loadHistory">Thử lại</BaseButton>
          </div>
          <p v-else-if="!history.length" class="faint">Chưa có thao tác nào được ghi.</p>
          <ol v-else class="step-list">
            <li v-for="h in history" :key="h.id" class="step-row">
              <div class="step-main">
                <div class="step-name">{{ h.summary }}</div>
                <div class="step-meta tabular">{{ fmtDateTime(h.created_at) }} · {{ h.user_name || 'Hệ thống' }}</div>
              </div>
            </li>
          </ol>
        </template>

        <!-- TÁI ĐỊNH CƯ, BÀN GIAO, CƯỠNG CHẾ -->
        <template v-else>
          <div v-if="notesHidden" class="dr-guard" role="note">
            <AppIcon name="shield" :size="15" />
            <span>Nguyện vọng tái định cư và các ô ghi chú (tái định cư, bàn giao, cưỡng chế) ẩn theo quyền.</span>
          </div>
          <div class="sec-head">
            <div class="sec-kicker">Tái định cư</div>
            <BaseButton v-if="perms.edit" variant="secondary" size="sm" @click="openTdc"><AppIcon name="pen" :size="14" /><span>Cập nhật</span></BaseButton>
          </div>
          <div class="kv-list">
            <div class="kv"><span class="kv-k">Hình thức</span><span class="kv-v">{{ detail.tdc_form_name || '—' }}</span></div>
            <div class="kv">
              <span class="kv-k">Nguyện vọng</span>
              <span class="kv-v"><span v-if="notesHidden" class="faint">Ẩn theo quyền</span><template v-else>{{ wishesText || '—' }}</template></span>
            </div>
            <div class="kv"><span class="kv-k">Trạng thái</span><span class="kv-v">{{ detail.tdc_status_name || '—' }}</span></div>
            <div class="kv"><span class="kv-k">QĐ bố trí</span><span class="kv-v">{{ decisionText(detail.tdc_decision_no, detail.tdc_decision_date) || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Ngày bàn giao tái định cư</span><span class="kv-v tabular">{{ fmtDate(detail.tdc_handover_date) || '—' }}</span></div>
            <div v-if="detail.tdc_note" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v pre">{{ detail.tdc_note }}</span></div>
          </div>

          <div class="sec-head sec-gap">
            <div class="sec-kicker">Bàn giao mặt bằng</div>
            <BaseButton v-if="perms.edit" variant="secondary" size="sm" @click="openHandover"><AppIcon name="pen" :size="14" /><span>Cập nhật</span></BaseButton>
          </div>
          <div class="kv-list">
            <div class="kv"><span class="kv-k">Trạng thái</span><span class="kv-v">{{ detail.handover_status_name || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Ngày bàn giao</span><span class="kv-v tabular">{{ fmtDate(detail.handover_date) || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Biên bản số</span><span class="kv-v">{{ detail.handover_record_no || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Diện tích đã bàn giao</span><span class="kv-v tabular">{{ fmtArea(detail.handover_area) || '—' }}</span></div>
            <div v-if="detail.handover_note" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v pre">{{ detail.handover_note }}</span></div>
          </div>

          <div class="sec-head sec-gap">
            <div class="sec-kicker">Cưỡng chế thu hồi đất</div>
            <BaseButton v-if="perms.edit" variant="secondary" size="sm" @click="openEnforce"><AppIcon name="pen" :size="14" /><span>Cập nhật</span></BaseButton>
          </div>
          <div class="kv-list">
            <div class="kv"><span class="kv-k">Có cưỡng chế</span><span class="kv-v">{{ detail.enforce ? 'Có' : 'Không' }}</span></div>
            <template v-if="detail.enforce">
              <div class="kv"><span class="kv-k">QĐ cưỡng chế</span><span class="kv-v">{{ decisionText(detail.enforce_decision_no, detail.enforce_decision_date) || '—' }}</span></div>
              <div class="kv"><span class="kv-k">Ngày thực hiện</span><span class="kv-v tabular">{{ fmtDate(detail.enforce_date) || '—' }}</span></div>
              <div v-if="detail.enforce_note" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v pre">{{ detail.enforce_note }}</span></div>
            </template>
          </div>
        </template>
      </div>

      <template #footer>
        <template v-if="detail && !loading && !loadError">
          <template v-if="perms.pii">
            <BaseButton variant="secondary" size="sm" :loading="filling" title="Chọn mẫu Word (.docx) có ô {{ma_ho_so}}, {{chu_su_dung}}, {{dien_tich_thu_hoi}}…" @click="templateInput.click()">
              <AppIcon name="printer" :size="14" />
              <span>Soạn từ mẫu Word</span>
            </BaseButton>
            <input ref="templateInput" type="file" accept=".docx" hidden aria-label="Chọn mẫu văn bản .docx" @change="fillTemplate" />
          </template>
          <template v-if="perms.edit">
            <BaseButton size="sm" @click="$emit('edit', detail)">
              <AppIcon name="pen" :size="14" />
              <span>Sửa hồ sơ</span>
            </BaseButton>
            <BaseButton variant="secondary" size="sm" @click="openStatus">
              <AppIcon name="flag" :size="14" />
              <span>Trạng thái, vướng mắc</span>
            </BaseButton>
            <BaseButton variant="danger" size="sm" @click="askDeleteCase">
              <AppIcon name="x" :size="14" />
              <span>Xóa hồ sơ</span>
            </BaseButton>
          </template>
          <span v-else class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <GpmbWorkflowModal
      :open="wfOpen"
      :current-id="(detail && detail.workflow_job_id) || null"
      :saving="wfSaving"
      @close="wfOpen = false"
      @pick="linkWorkflow"
    />

    <GpmbFieldForm
      :open="ff.open"
      :title="ff.title"
      :fields="ff.fields"
      :initial="ff.initial"
      :intro="ff.intro"
      :submit-label="ff.submitLabel"
      :submit="ff.submit"
      :summary="ff.summary"
      @close="ff.open = false"
      @done="onFormDone"
    />

    <BaseModal :open="confirm.open" :title="confirm.title" width="460px" @close="confirm.open = false">
      <p class="confirm-msg">{{ confirm.message }}</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirm.open = false">Đóng</BaseButton>
        <BaseButton :variant="confirm.danger ? 'danger' : 'accent'" :loading="confirm.busy" @click="runConfirm">{{ confirm.okText }}</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
// Ngăn chi tiết hồ sơ bồi thường: thông tin + chủ sử dụng, tiến trình theo bước, phương án và chi trả, tái định cư,
// bàn giao mặt bằng, cưỡng chế. Chỉ hiển thị đúng những gì máy chủ trả (đã lược theo quyền); nút thao tác theo `perms`.
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { gpmbApi } from '@/api/gpmb';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import GpmbFieldForm from './GpmbFieldForm.vue';
import GpmbFilesPanel from './GpmbFilesPanel.vue';
import GpmbWorkflowModal from './GpmbWorkflowModal.vue';
import { STATUS_TONE, codeOptions, errText, fmtArea, fmtDate, fmtDateTime, fmtMoney, mapOptions, stepLabel, todayLocal } from './gpmbShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  caseId: { type: Number, default: null },
  meta: { type: Object, default: null }
});
const emit = defineEmits(['close', 'changed', 'edit', 'deleted']);

const toast = useToastStore();

const detail = ref(null);
const loading = ref(false);
const loadError = ref('');
const loadForbidden = ref(false);
const subTab = ref('info');
let loadSeq = 0;

const perms = computed(() => (detail.value && detail.value.perms) || {});
const progress = computed(() => (detail.value && detail.value.progress) || {});
const today = computed(() => (props.meta && props.meta.today) || todayLocal());
const paymentDays = computed(() => (props.meta && props.meta.options && props.meta.options.payment_days) || 30);

const subTabs = computed(() => [
  { key: 'info', label: 'Thông tin hồ sơ' },
  { key: 'steps', label: `Tiến trình (${progress.value.done_count || 0}/${progress.value.step_count || 0})` },
  { key: 'plan', label: 'Phương án, chi trả' },
  { key: 'handover', label: 'Tái định cư, bàn giao' },
  { key: 'files', label: 'Tệp hồ sơ', count: (detail.value && detail.value.file_count) || 0 },
  ...(canViewFiles.value ? [{ key: 'history', label: 'Lịch sử' }] : [])
]);

// Máy chủ cho xem tệp hồ sơ: cán bộ được xem thông tin người dân của hồ sơ HOẶC người có quyền tài chính.
const canViewFiles = computed(() => !!(perms.value.pii || (props.meta && props.meta.perms && props.meta.perms.finance)));

const LEVEL_LABEL = { violation: 'Trái thời hạn', overdue: 'Quá hạn', soon: 'Sắp đến hạn' };

const history = ref(null);
const historyError = ref('');
async function loadHistory() {
  const id = props.caseId;
  history.value = null;
  historyError.value = '';
  try {
    const res = await gpmbApi.history(id);
    if (id === props.caseId) history.value = res.items || [];
  } catch (e) {
    if (id === props.caseId) historyError.value = errText(e, 'Không tải được lịch sử');
  }
}
watch(subTab, (t) => {
  if (t === 'history') loadHistory();
});

const templateInput = ref(null);
const filling = ref(false);
function fillTemplate(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) {
    toast.push('Tệp mẫu tối đa 3 MB', 'danger', 4000);
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    filling.value = true;
    try {
      await gpmbApi.fillDocument(detail.value.id, String(reader.result), `${detail.value.code}.docx`);
      toast.push('Đã soạn văn bản', 'ok');
    } catch (err) {
      toast.push(errText(err, 'Không soạn được văn bản'), 'danger', 4500);
    } finally {
      filling.value = false;
    }
  };
  reader.readAsDataURL(file);
}

const wfOpen = ref(false);
const wfSaving = ref(false);
async function linkWorkflow(jobId) {
  wfSaving.value = true;
  try {
    await gpmbApi.linkWorkflow(detail.value.id, jobId);
    wfOpen.value = false;
    toast.push(jobId ? 'Đã liên kết phiếu quy trình' : 'Đã bỏ liên kết phiếu', 'ok');
    await load();
    emit('changed');
  } catch (e) {
    toast.push(errText(e), 'danger', 4500);
  } finally {
    wfSaving.value = false;
  }
}

const sheetText = computed(() => {
  const d = detail.value || {};
  return [d.map_sheet && `Tờ ${d.map_sheet}`, d.parcel_no && `thửa ${d.parcel_no}`].filter(Boolean).join(', ');
});
const areaText = computed(() => {
  const d = detail.value || {};
  return [d.quarter_name, d.ward_name && `phường ${d.ward_name}`].filter(Boolean).join(', ');
});
const recoverKindName = computed(() => {
  const d = detail.value || {};
  const name = d.recover_kind && props.meta && props.meta.recover_kinds && props.meta.recover_kinds[d.recover_kind];
  return name ? String(name).toLowerCase() : '';
});
const assetsText = computed(() => {
  const d = detail.value || {};
  const cat = (props.meta && props.meta.catalogs && props.meta.catalogs.asset_types) || [];
  return (d.assets || []).map((a) => (cat.find((x) => x.code === a) || {}).name || a).join(', ');
});
// Máy chủ trả `null` cho mọi ô ghi chú tự do (ghi chú hồ sơ, mô tả tài sản, nội dung vướng mắc, ghi chú từng bước,
// nguyện vọng + ghi chú tái định cư, ghi chú bàn giao, cưỡng chế) khi người xem không được xem thông tin người dân
// của hồ sơ — cùng điều kiện với `owners_pii_hidden`. Các dòng đó tự ẩn (v-if); ở đây chỉ để báo "ẩn theo quyền".
const notesHidden = computed(() => !!(detail.value && detail.value.owners_pii_hidden));
const wishesText = computed(() => {
  const d = detail.value || {};
  return [d.tdc_wish1, d.tdc_wish2, d.tdc_wish3].filter(Boolean).map((w, i) => `${i + 1}) ${w}`).join('; ');
});
const milestoneList = computed(() => {
  const ms = progress.value.milestones || {};
  return Object.entries((props.meta && props.meta.milestones) || {}).map(([key, label]) => ({ key, label, done: !!ms[key] }));
});
const paidPct = computed(() => {
  const d = detail.value || {};
  const plan = Number(d.plan_total) || 0;
  return plan > 0 ? Math.max(0, Math.min(100, Math.round(((Number(d.paid_total) || 0) / plan) * 100))) : 0;
});
const paymentColumns = computed(() => {
  const cols = [
    { key: 'pay_date', label: 'Ngày chi trả', width: '120px' },
    { key: 'amount', label: 'Số tiền', align: 'right', width: '150px' },
    { key: 'voucher_no', label: 'Chứng từ, nội dung' },
    { key: 'created_by_name', label: 'Người ghi nhận', width: '140px' }
  ];
  if (perms.value.pay) cols.push({ key: 'act', label: 'Thao tác', width: '90px', sortable: false });
  return cols;
});

function statusTone(s) {
  return STATUS_TONE[s] || 'todo';
}
function decisionText(no, date) {
  if (!no && !date) return '';
  return `${no || '(chưa ghi số)'}${date ? `, ngày ${fmtDate(date)}` : ''}`;
}

async function load() {
  if (!props.caseId) return;
  const seq = ++loadSeq;
  loadError.value = '';
  loadForbidden.value = false;
  loading.value = true;
  try {
    const res = await gpmbApi.detail(props.caseId);
    if (seq !== loadSeq) return;
    detail.value = res;
  } catch (e) {
    if (seq !== loadSeq) return;
    detail.value = null;
    loadForbidden.value = e?.status === 403;
    loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

defineExpose({ reload: load });

// ── Biểu mẫu thao tác (dựng theo cấu hình trường) ─────────────────────────────────────────────
const ff = reactive({ open: false, title: '', fields: [], initial: {}, intro: '', submitLabel: 'Lưu', submit: async () => null, summary: null, okMsg: '' });

function openForm(cfg) {
  Object.assign(ff, { intro: '', submitLabel: 'Lưu', summary: null, okMsg: 'Đã lưu', ...cfg, open: true });
}

async function onFormDone() {
  ff.open = false;
  toast.push(ff.okMsg || 'Đã lưu', 'ok');
  await load();
  emit('changed');
}

function openStep(s) {
  openForm({
    title: `Bước ${stepLabel(s)}`,
    okMsg: 'Đã cập nhật bước',
    submitLabel: s.done_date ? 'Lưu' : 'Ghi nhận hoàn thành',
    fields: [
      { name: 'done_date', label: 'Ngày hoàn thành', type: 'date', required: true, max: today.value, full: true },
      { name: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000 }
    ],
    initial: { done_date: s.done_date || today.value, note: s.note },
    submit: (v) => gpmbApi.saveStep(detail.value.id, s.code, { done_date: v.done_date, note: v.note || '' })
  });
}

function openPlan() {
  const d = detail.value;
  const sum = (v) => ['comp_land', 'comp_assets', 'comp_support', 'comp_bonus'].reduce((t, k) => t + (Number(v[k]) || 0), 0);
  openForm({
    title: 'Phương án bồi thường, hỗ trợ',
    okMsg: 'Đã lưu phương án',
    fields: [
      { name: 'comp_land', label: 'Bồi thường về đất', type: 'money' },
      { name: 'comp_assets', label: 'Bồi thường tài sản', type: 'money' },
      { name: 'comp_support', label: 'Hỗ trợ', type: 'money' },
      { name: 'comp_bonus', label: 'Thưởng tiến độ', type: 'money' },
      { name: 'plan_decision_no', label: 'Số quyết định phê duyệt phương án', maxlength: 100 },
      { name: 'plan_decision_date', label: 'Ngày quyết định', type: 'date', max: today.value },
      { name: 'plan_note', label: 'Ghi chú', type: 'textarea', maxlength: 2000 }
    ],
    initial: d,
    summary: (v) => `Tổng giá trị phương án: ${fmtMoney(sum(v))}`,
    submit: (v) => gpmbApi.savePlan(detail.value.id, v)
  });
}

function openPayment() {
  const d = detail.value;
  const hasPlan = Number(d.plan_total) > 0;
  openForm({
    title: 'Ghi nhận chi trả',
    okMsg: 'Đã ghi nhận chi trả',
    submitLabel: 'Ghi nhận chi trả',
    intro: hasPlan ? `Còn lại theo phương án: ${fmtMoney(d.remaining)}. Tổng chi trả không được vượt giá trị phương án được duyệt.` : 'Hồ sơ chưa nhập giá trị phương án.',
    fields: [
      { name: 'pay_date', label: 'Ngày chi trả', type: 'date', required: true, max: today.value },
      { name: 'amount', label: 'Số tiền', type: 'money', required: true, min: 1 },
      { name: 'voucher_no', label: 'Số chứng từ chi trả', maxlength: 100, full: true },
      { name: 'content', label: 'Nội dung', type: 'textarea', maxlength: 1000 }
    ],
    initial: { pay_date: today.value, amount: hasPlan && Number(d.remaining) > 0 ? d.remaining : null },
    submit: (v) => gpmbApi.addPayment(detail.value.id, { pay_date: v.pay_date, amount: v.amount, voucher_no: v.voucher_no, content: v.content })
  });
}

function openStatus() {
  const d = detail.value;
  openForm({
    title: 'Trạng thái hồ sơ, vướng mắc',
    okMsg: 'Đã cập nhật trạng thái',
    fields: [
      { name: 'status', label: 'Trạng thái', type: 'select', required: true, full: true, options: mapOptions(props.meta && props.meta.statuses) },
      { name: 'issue_type', label: 'Loại vướng mắc', type: 'select', full: true, options: catOptions('issue_types'), showIf: (v) => v.status === 'blocked' },
      { name: 'issue_note', label: 'Nội dung vướng mắc, hướng xử lý', type: 'textarea', maxlength: 3000, showIf: (v) => v.status === 'blocked' || v.status === 'stopped' }
    ],
    initial: d,
    submit: (v) => gpmbApi.update(detail.value.id, { status: v.status, issue_type: v.status === 'blocked' ? v.issue_type : null, issue_note: v.issue_note || '' })
  });
}

function openTdc() {
  openForm({
    title: 'Tái định cư',
    fields: [
      { name: 'tdc_form', label: 'Hình thức tái định cư', type: 'select', options: catOptions('tdc_forms') },
      { name: 'tdc_status', label: 'Trạng thái', type: 'select', options: catOptions('tdc_statuses') },
      { name: 'tdc_wish1', label: 'Nguyện vọng 1', maxlength: 300, full: true },
      { name: 'tdc_wish2', label: 'Nguyện vọng 2', maxlength: 300, full: true },
      { name: 'tdc_wish3', label: 'Nguyện vọng 3', maxlength: 300, full: true },
      { name: 'tdc_decision_no', label: 'Số QĐ bố trí tái định cư', maxlength: 100 },
      { name: 'tdc_decision_date', label: 'Ngày quyết định', type: 'date' },
      { name: 'tdc_handover_date', label: 'Ngày bàn giao tái định cư', type: 'date' },
      { name: 'tdc_note', label: 'Ghi chú', type: 'textarea', maxlength: 2000 }
    ],
    initial: detail.value,
    submit: (v) => gpmbApi.update(detail.value.id, v)
  });
}

function openHandover() {
  const d = detail.value;
  openForm({
    title: 'Bàn giao mặt bằng',
    fields: [
      { name: 'handover_status', label: 'Trạng thái bàn giao', type: 'select', options: catOptions('handover_statuses') },
      { name: 'handover_date', label: 'Ngày bàn giao', type: 'date', max: today.value },
      { name: 'handover_record_no', label: 'Số biên bản bàn giao', maxlength: 100 },
      { name: 'handover_area', label: 'Diện tích đã bàn giao (m²)', type: 'number', hint: d.recover_area ? `Diện tích thu hồi: ${fmtArea(d.recover_area)}` : '' },
      { name: 'handover_note', label: 'Ghi chú (hiện trạng, đất dôi dư…)', type: 'textarea', maxlength: 2000 }
    ],
    initial: d,
    submit: (v) => {
      const body = { ...v };
      // Có ngày bàn giao mà chưa chọn trạng thái: để máy chủ tự đặt "Đã bàn giao toàn bộ" (không gửi trạng thái rỗng).
      if (body.handover_date && !body.handover_status) delete body.handover_status;
      return gpmbApi.update(detail.value.id, body);
    }
  });
}

function openEnforce() {
  const on = (v) => !!v.enforce;
  openForm({
    title: 'Cưỡng chế thu hồi đất',
    fields: [
      { name: 'enforce', label: 'Hồ sơ phải cưỡng chế thu hồi đất', type: 'checkbox' },
      { name: 'enforce_decision_no', label: 'Số QĐ cưỡng chế', maxlength: 100, showIf: on },
      { name: 'enforce_decision_date', label: 'Ngày quyết định', type: 'date', showIf: on },
      { name: 'enforce_date', label: 'Ngày thực hiện cưỡng chế', type: 'date', showIf: on },
      { name: 'enforce_note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, showIf: on }
    ],
    initial: detail.value,
    submit: (v) => gpmbApi.update(detail.value.id, v)
  });
}

function catOptions(key) {
  return codeOptions(props.meta && props.meta.catalogs && props.meta.catalogs[key]);
}

// ── Xác nhận trước thao tác khó hoàn tác ──────────────────────────────────────────────────────
const confirm = reactive({ open: false, title: '', message: '', okText: 'Xác nhận', danger: false, busy: false, run: null, okMsg: '', after: null });

function ask(cfg) {
  Object.assign(confirm, { okText: 'Xác nhận', danger: false, busy: false, okMsg: 'Đã thực hiện', after: null, ...cfg, open: true });
}

async function runConfirm() {
  if (confirm.busy || !confirm.run) return;
  confirm.busy = true;
  try {
    await confirm.run();
    confirm.open = false;
    toast.push(confirm.okMsg, 'ok');
    if (confirm.after) confirm.after();
    else {
      await load();
      emit('changed');
    }
  } catch (e) {
    toast.push(errText(e), 'danger', 4500);
  } finally {
    confirm.busy = false;
  }
}

function askUnmarkStep(s) {
  const id = detail.value.id;
  ask({
    title: 'Bỏ hoàn thành bước',
    message: `Bỏ ghi nhận hoàn thành bước “${stepLabel(s)}” (ngày ${fmtDate(s.done_date)})? Tiến độ và các mốc báo cáo của hồ sơ sẽ được tính lại.`,
    okText: 'Bỏ hoàn thành',
    danger: true,
    okMsg: 'Đã bỏ hoàn thành bước',
    run: () => gpmbApi.saveStep(id, s.code, { done_date: null, note: s.note || '' })
  });
}

function askDeletePayment(p) {
  ask({
    title: 'Xóa lần chi trả',
    message: `Xóa lần chi trả ngày ${fmtDate(p.pay_date)}, số tiền ${fmtMoney(p.amount)}${p.voucher_no ? ` (chứng từ ${p.voucher_no})` : ''}? Thao tác được ghi vào nhật ký và không hoàn tác được trên giao diện.`,
    okText: 'Xóa lần chi trả',
    danger: true,
    okMsg: 'Đã xóa lần chi trả',
    run: () => gpmbApi.deletePayment(p.id)
  });
}

function askDeleteCase() {
  const d = detail.value;
  ask({
    title: 'Xóa hồ sơ',
    message: `Xóa hồ sơ ${d.code}? Hồ sơ sẽ không còn trong danh sách và báo cáo. Hồ sơ đã có chi trả thì không xóa được — hãy chuyển trạng thái sang “Dừng, bảo lưu”.`,
    okText: 'Xóa hồ sơ',
    danger: true,
    okMsg: `Đã xóa hồ sơ ${d.code}`,
    run: () => gpmbApi.remove(d.id),
    after: () => emit('deleted', d.id)
  });
}
watch(
  () => [props.open, props.caseId],
  ([o, id], old) => {
    if (!o || !id) {
      // Đóng ngăn: bỏ dữ liệu người dân khỏi bộ nhớ, đóng mọi hộp thoại con.
      loadSeq += 1;
      loading.value = false;
      detail.value = null;
      ff.open = false;
      ff.initial = {};
      confirm.open = false;
      wfOpen.value = false;
      return;
    }
    if (!old || old[1] !== id || !old[0]) {
      subTab.value = 'info';
      detail.value = null;
    }
    load();
  },
  { immediate: true }
);
</script>

<style scoped>
.dr-title {
  font-size: 16.5px;
  font-weight: 700;
  margin: 0;
}
.dr-sub {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  flex-wrap: wrap;
}
.dr-meta {
  display: flex;
  gap: 4px 12px;
  flex-wrap: wrap;
  margin-top: 6px;
  font-size: 12.5px;
  font-weight: 400;
}
.pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.wf-btn {
  float: right;
  margin-left: 8px;
}
.sec-kicker {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
  margin-bottom: 10px;
}
.sec-gap {
  margin-top: 22px;
}
.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.sec-head .sec-kicker {
  margin-bottom: 0;
}
.kv-list {
  display: flex;
  flex-direction: column;
}
.kv {
  display: flex;
  gap: 14px;
  padding: 9px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.kv-k {
  width: 150px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  min-width: 0;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.dr-warn,
.dr-guard {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  font-size: 13px;
  margin-bottom: 16px;
}
.dr-warn {
  border: 1px solid var(--warn-border);
  border-left: 4px solid var(--warn);
  background: var(--warn-soft);
  color: var(--ink);
}
.dr-warn :deep(svg) {
  color: var(--warn);
  flex-shrink: 0;
  margin-top: 2px;
}
.dr-guard {
  border: 1px solid var(--info-border);
  background: var(--info-soft);
  color: var(--info);
}
.dr-guard :deep(svg) {
  flex-shrink: 0;
  margin-top: 2px;
}
.own-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.own-item {
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.own-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 13.5px;
}
.own-meta {
  display: flex;
  gap: 4px 16px;
  flex-wrap: wrap;
  margin-top: 6px;
  font-size: 12.5px;
  color: var(--ink-soft);
}
.prog-box {
  padding: 12px 14px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  margin-bottom: 16px;
}
.prog-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
  font-size: 15px;
}
.bar-track {
  height: 6px;
  border-radius: var(--r-pill);
  background: var(--border);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--accent);
  transition: width var(--t-base);
}
.bar-fill.full {
  background: var(--ok);
}
.prog-lines {
  margin-top: 10px;
  font-size: 13px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ms-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 10px;
}
.step-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.step-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}
.step-dot {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1.5px solid var(--border-strong);
  background: var(--surface);
  color: var(--surface);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-top: 1px;
}
.step-row.done .step-dot {
  background: var(--ok);
  border-color: var(--ok);
}
.step-main {
  flex: 1;
  min-width: 0;
}
.step-name {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
}
.step-no {
  color: var(--ink-soft);
}
.step-meta {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ink-soft);
}
.step-note {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--ink-soft);
}
.step-act {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 0;
}
.fig-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.fig {
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.fig.strong {
  grid-column: 1 / -1;
  background: var(--accent-soft);
}
.fig-k {
  font-size: 12px;
  color: var(--ink-soft);
}
.fig-v {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}
.cell-sub {
  margin-top: 2px;
}
.confirm-msg {
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--ink);
}
@media (max-width: 560px) {
  .kv {
    flex-direction: column;
    gap: 2px;
  }
  .kv-k {
    width: auto;
  }
  .step-row {
    flex-wrap: wrap;
  }
  .step-act {
    width: 100%;
    justify-content: flex-start;
    padding-left: 30px;
  }
  .fig-grid {
    grid-template-columns: 1fr;
  }
}
</style>
