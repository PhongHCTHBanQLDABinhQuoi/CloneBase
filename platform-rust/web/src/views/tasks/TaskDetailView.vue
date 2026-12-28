<template>
  
    <div class="td-crumb">
      <RouterLink to="/tasks" class="td-a"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></RouterLink>
      <template v-if="task?.project_id">
        <span class="faint">/</span>
        <RouterLink :to="`/tasks/projects/${task.project_id}`" class="td-a">{{ task.project_name }}</RouterLink>
      </template>
      <template v-if="task?.parent">
        <span class="faint">/</span>
        <RouterLink :to="`/tasks/${task.parent.id}`" class="td-a">{{ task.parent.title }}</RouterLink>
      </template>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="task" class="td-page">
        <header class="td-head">
          <div>
            <div class="td-badges">
              <span v-if="task.code" class="mono">{{ task.code }}</span>
              <StatusChip :tone="statusMeta(TASK_STATUS, task.status).tone">{{ statusMeta(TASK_STATUS, task.status).label }}</StatusChip>
              <StatusChip :tone="statusMeta(TASK_PRIORITY, task.priority).tone">{{ statusMeta(TASK_PRIORITY, task.priority).label }}</StatusChip>
              <StatusChip v-if="task.is_urgent" tone="danger">Khẩn cấp</StatusChip>
              <StatusChip v-if="task.is_important" tone="review">Quan trọng</StatusChip>
              <StatusChip v-if="task.overdue" tone="danger">Quá hạn</StatusChip>
              <StatusChip v-if="task.quality" :tone="task.quality === 'dat' ? 'done' : 'danger'">
                {{ task.quality === 'dat' ? 'Đạt' : 'Không đạt' }}
              </StatusChip>
              <StatusChip v-if="task.on_time === 1 || task.on_time === true" tone="done">Đúng hạn</StatusChip>
              <StatusChip v-else-if="task.on_time === 0 || task.on_time === false" tone="danger">Trễ hạn</StatusChip>
              <span v-for="lb in taskLabels" :key="lb.id" class="td-lbl" :style="labelColorStyle(lb.tone)">{{ lb.name }}</span>
            </div>
            <h1>{{ task.title }}</h1>
            <div class="faint">Giao bởi {{ task.assigner_name || dir.userName(task.assigner_id) }} · {{ fmtDateTime(task.created_at) }}</div>
          </div>

          <div class="td-actions">
            <BaseButton v-if="task.status === 'todo' && task.perm?.collaborate" variant="primary" @click="doStart">Bắt đầu</BaseButton>
            <BaseButton v-if="isOpen && task.perm?.collaborate" variant="secondary" @click="progressModal = true">Cập nhật %</BaseButton>
            <BaseButton v-if="isOpen && canSubmit" variant="primary" @click="submitModal = true">Báo cáo kết quả</BaseButton>
            <BaseButton v-if="task.status === 'review' && task.perm?.approve" variant="primary" @click="approveModal = true">Duyệt hoàn thành</BaseButton>
            <BaseButton v-if="task.status === 'review' && task.perm?.approve" variant="secondary" @click="returnModal = true">Trả lại</BaseButton>
            <NDropdown v-if="moreOpts.length" :options="moreOpts" trigger="click" @select="onMore">
              <BaseButton variant="secondary" aria-label="Thao tác khác"><AppIcon name="more" :size="16" /></BaseButton>
            </NDropdown>
          </div>
        </header>

        <!-- Banners -->
        <div v-if="pendingExt" class="td-banner warn">
          <div>
            <b>Đề nghị gia hạn đang chờ:</b>
            Hạn mới đề xuất <b>{{ fmtDateTime(pendingExt.new_due) }}</b>. Lý do: {{ pendingExt.reason || '—' }}
          </div>
          <div v-if="task.perm?.manage" style="display: flex; gap: 6px">
            <BaseButton variant="primary" size="sm" @click="openDecideExt(pendingExt, true)">Đồng ý</BaseButton>
            <BaseButton variant="danger" size="sm" @click="openDecideExt(pendingExt, false)">Từ chối</BaseButton>
          </div>
        </div>
        <div v-if="task.locked" class="td-banner warn">Công việc đã khóa kết quả.</div>
        <div v-if="task.date_warnings?.length" class="td-banner warn">{{ task.date_warnings.join(' · ') }}</div>

        <div class="td-grid">
          <div class="td-main">
            <!-- Progress + description -->
            <section class="td-card">
              <div class="td-prog-row">
                <span class="bold">Tiến độ: {{ task.progress || 0 }}%</span>
                <div class="td-prog-bar"><div class="td-prog-fill" :style="{ width: `${Math.min(100, Number(task.progress) || 0)}%` }" /></div>
              </div>
              <div v-if="task.expected_output" class="td-sec">
                <div class="td-k">Sản phẩm đầu ra</div>
                <div>{{ task.expected_output }}</div>
              </div>
              <div v-if="task.description" class="td-sec">
                <div class="td-k">Mô tả</div>
                <div class="td-pre">{{ task.description }}</div>
              </div>
              <div v-if="task.result" class="td-sec td-result">
                <div class="td-k">Báo cáo kết quả ({{ fmtDateTime(task.submitted_at) }})</div>
                <div class="td-pre">{{ task.result }}</div>
                <div v-if="task.quality_note" class="faint" style="margin-top: 6px">Nhận xét người duyệt: {{ task.quality_note }}</div>
              </div>
            </section>

            <!-- Custom fields (Thông tin bổ sung) -->
            <section v-if="(task.fields || []).length" class="td-card">
              <div class="td-card-head">
                <h3>Thông tin bổ sung</h3>
                <BaseButton v-if="task.perm?.fields" variant="secondary" size="sm" @click="openCfModal">Cập nhật</BaseButton>
              </div>
              <dl class="td-kv td-cf-kv">
                <template v-for="f in task.fields" :key="f.id">
                  <dt v-if="f.type === 'heading'" class="td-cf-head">{{ f.name }}</dt>
                  <template v-else>
                    <dt>{{ f.name }}</dt>
                    <dd v-if="f.type === 'file' && cfFiles(f).length">
                      <a v-for="x in cfFiles(f)" :key="x.id" :href="`/api/files/${x.id}`" class="td-a td-cf-file">{{ x.name }}</a>
                    </dd>
                    <dd v-else>{{ formatCfValue(f) }}</dd>
                  </template>
                </template>
              </dl>
            </section>

            <!-- Checklist -->
            <section class="td-card">
              <h3>Các bước thực hiện ({{ doneCheckCount }}/{{ (task.checklist || []).length }})</h3>
              <ul class="td-chk-list">
                <li v-for="c in task.checklist || []" :key="c.id" class="td-chk-item">
                  <NCheckbox :checked="Boolean(c.done)" :disabled="!task.perm?.collaborate" @update:checked="(v) => toggleCheck(c, v)">
                    <span :class="{ 'td-done': c.done }">{{ c.content }}</span>
                  </NCheckbox>
                  <button v-if="task.perm?.work" type="button" class="td-x" @click="delCheck(c.id)"><AppIcon name="trash" :size="13" /></button>
                </li>
              </ul>
              <div v-if="isOpen && task.perm?.collaborate" class="td-add-row">
                <NInput v-model:value="newStep" size="small" placeholder="Thêm bước mới rồi nhấn Enter..." @keydown.enter.prevent="addCheck" />
                <BaseButton variant="secondary" size="sm" @click="addCheck">Thêm</BaseButton>
              </div>
            </section>

            <!-- Subtasks -->
            <section class="td-card">
              <div class="td-card-head">
                <h3>Việc con ({{ (task.subtasks || []).length }})</h3>
                <BaseButton v-if="isOpen && task.perm?.work" variant="secondary" size="sm" @click="subFormOpen = true">+ Việc con</BaseButton>
              </div>
              <div v-if="!(task.subtasks || []).length" class="faint">Chưa có việc con.</div>
              <ul v-else class="td-list">
                <li v-for="st in task.subtasks" :key="st.id" class="td-list-item">
                  <RouterLink :to="`/tasks/${st.id}`" class="td-a" style="flex: 1">{{ st.title }}</RouterLink>
                  <span class="faint">{{ st.assignee_name || '' }}</span>
                  <span class="faint tabular">{{ fmtDate(st.due_date, '') }}</span>
                  <StatusChip :tone="statusMeta(TASK_STATUS, st.status).tone">{{ statusMeta(TASK_STATUS, st.status).label }}</StatusChip>
                </li>
              </ul>
            </section>

            <!-- Dependencies -->
            <section v-if="task.project_id" class="td-card">
              <div class="td-card-head">
                <h3>Phụ thuộc</h3>
                <BaseButton v-if="task.perm?.deps" variant="secondary" size="sm" @click="openDepModal">+ Thêm việc trước</BaseButton>
              </div>
              <div v-if="!(task.predecessors || []).length && !(task.successors || []).length" class="faint">Chưa có phụ thuộc nào.</div>
              <div v-if="(task.predecessors || []).length" class="td-dep-grp">
                <div class="td-k">Việc trước</div>
                <div v-for="d in task.predecessors" :key="d.id" class="td-list-item">
                  <span class="mono">{{ d.type }}<template v-if="d.lag_days"> {{ d.lag_days > 0 ? '+' : '' }}{{ d.lag_days }}d</template></span>
                  <RouterLink :to="`/tasks/${d.predecessor_id}`" class="td-a" style="flex: 1">{{ d.predecessor_code }} · {{ d.predecessor_title }}</RouterLink>
                  <button v-if="task.perm?.deps" type="button" class="td-x" aria-label="Sửa phụ thuộc" @click="openEditDep(d)"><AppIcon name="edit" :size="13" /></button>
                  <button v-if="task.perm?.deps" type="button" class="td-x" aria-label="Xóa phụ thuộc" @click="delDep(d.id)"><AppIcon name="x" :size="13" /></button>
                </div>
              </div>
              <div v-if="(task.successors || []).length" class="td-dep-grp">
                <div class="td-k">Việc sau</div>
                <div v-for="d in task.successors" :key="d.id" class="td-list-item">
                  <span class="mono">{{ d.type }}</span>
                  <RouterLink :to="`/tasks/${d.successor_id}`" class="td-a" style="flex: 1">{{ d.successor_code }} · {{ d.successor_title }}</RouterLink>
                </div>
              </div>
            </section>

            <CommentsPanel entity="task" :entity-id="task.id" />
          </div>

          <aside class="td-side">
            <TaskScoreCard :task-id="task.id" :status="task.status" />
            <section class="td-card">
              <h4>Thông tin</h4>
              <dl class="td-kv">
                <dt>Chủ trì</dt><dd>{{ task.assignee_name || dir.userName(task.assignee_id) }}</dd>
                <dt>Người giao</dt><dd>{{ task.assigner_name || dir.userName(task.assigner_id) }}</dd>
                <template v-if="collabNames"><dt>Phối hợp</dt><dd>{{ collabNames }}</dd></template>
                <template v-if="followerNames"><dt>Theo dõi</dt><dd>{{ followerNames }}</dd></template>
                <dt>Phòng chủ trì</dt><dd>{{ task.department_name || '—' }}</dd>
                <dt>Bắt đầu</dt><dd>{{ fmtDate(task.start_date) }}</dd>
                <dt>Hạn hoàn thành</dt><dd :class="{ 'td-late': task.overdue }">{{ fmtDateTime(task.due_date) }}</dd>
                <template v-if="task.original_due_date"><dt>Hạn ban đầu</dt><dd>{{ fmtDateTime(task.original_due_date) }}</dd></template>
                <dt>Định mức</dt><dd>{{ task.estimated_hours ? `${task.estimated_hours} giờ` : '—' }}</dd>
                <template v-if="task.approved_at"><dt>Duyệt xong</dt><dd>{{ fmtDateTime(task.approved_at) }}</dd></template>
                <template v-else-if="task.completed_at"><dt>Hoàn thành lúc</dt><dd>{{ fmtDateTime(task.completed_at) }}</dd></template>
                <template v-if="sourceInfo">
                  <dt>Nguồn tạo</dt>
                  <dd>
                    <RouterLink v-if="sourceInfo.link" :to="sourceInfo.link" class="td-a">{{ sourceInfo.label }}</RouterLink>
                    <span v-else>{{ sourceInfo.label }}</span>
                  </dd>
                </template>
                <template v-if="task.project_id && (task.sections || []).length">
                  <dt>Nhóm việc</dt>
                  <dd>
                    <NSelect
                      v-if="task.perm?.work"
                      :value="task.section_id || null"
                      :options="(task.sections || []).map((s) => ({ value: s.id, label: s.name }))"
                      clearable
                      size="small"
                      placeholder="Chưa phân nhóm"
                      @update:value="changeSection"
                    />
                    <span v-else>{{ task.section_name || 'Chưa phân nhóm' }}</span>
                  </dd>
                </template>
                <template v-if="task.actual_done_at">
                  <dt>Xong thực tế</dt>
                  <dd>
                    {{ fmtDateTime(task.actual_done_at) }}
                    <BaseButton v-if="task.perm?.edit_done_at" variant="ghost" size="sm" style="margin-left: 4px" @click="openDoneAt">Điều chỉnh</BaseButton>
                  </dd>
                </template>
                <template v-else-if="task.perm?.edit_done_at">
                  <dt>Xong thực tế</dt>
                  <dd><BaseButton variant="ghost" size="sm" @click="openDoneAt">Đặt ngày hoàn thành</BaseButton></dd>
                </template>
              </dl>
              <div v-if="(task.completion_edits || []).length" class="td-edits">
                <div class="td-k">Nhật ký điều chỉnh ngày hoàn thành</div>
                <div v-for="(c, i) in task.completion_edits" :key="i" class="faint">
                  {{ fmtDateTime(c.created_at) }}, <b>{{ c.user_name }}</b>:
                  {{ c.old_value ? fmtDateTime(c.old_value) : 'trống' }} → {{ fmtDateTime(c.new_value) }}.
                  Lý do: {{ c.reason }}
                </div>
              </div>
            </section>

            <AttachmentsPanel entity="task" :entity-id="task.id" :can-upload="Boolean(task.perm?.collaborate || task.perm?.manage)" />

            <section v-if="(task.extensions || []).length" class="td-card">
              <h4>Lịch sử gia hạn</h4>
              <div v-for="e in task.extensions" :key="e.id" class="td-ext-row">
                <div>
                  <b>{{ e.old_due ? `${fmtDateTime(e.old_due)} → ` : '' }}{{ fmtDateTime(e.new_due) }}</b>
                  · <StatusChip :tone="extStatusMeta(e.status).tone">{{ extStatusMeta(e.status).label }}</StatusChip>
                </div>
                <div v-if="e.requested_by_name" class="faint">Đề nghị: {{ e.requested_by_name }}</div>
                <div class="faint">{{ e.reason }}</div>
                <div v-if="e.note" class="faint">Ý kiến{{ e.decided_by_name ? ` của ${e.decided_by_name}` : '' }}: {{ e.note }}</div>
              </div>
            </section>

            <section class="td-card">
              <h4>Lịch sử thay đổi</h4>
              <ApprovalTimeline :items="task.history || []" />
            </section>
          </aside>
        </div>
      </div>
    </StateView>

    <!-- Modals -->
    <BaseModal :open="progressModal" title="Cập nhật tiến độ" width="420px" @close="progressModal = false">
      <div class="field-group"><label>Phần trăm hoàn thành (%)</label><NInputNumber v-model:value="progForm.progress" :min="0" :max="100" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Nội dung đã làm</label><NInput v-model:value="progForm.note" type="textarea" :rows="3" /></div>
      <template #footer><BaseButton variant="ghost" @click="progressModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="saveProgress">Cập nhật</BaseButton></template>
    </BaseModal>

    <BaseModal :open="submitModal" title="Báo cáo kết quả công việc" width="480px" @close="submitModal = false">
      <div class="field-group"><label>Kết quả thực hiện *</label><NInput v-model:value="subForm.result" type="textarea" :rows="4" placeholder="Mô tả kết quả đạt được..." /></div>
      <label class="td-up-btn"><AppIcon name="upload" :size="14" /><span>Đính kèm tệp sản phẩm</span><input type="file" multiple hidden @change="uploadResultFiles" /></label>
      <div v-if="subForm.files.length" class="faint" style="margin-top: 6px">{{ subForm.files.map((f) => f.original_name).join(', ') }}</div>
      <template #footer><BaseButton variant="ghost" @click="submitModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!subForm.result.trim()" @click="doSubmit(false)">Nộp kết quả</BaseButton></template>
    </BaseModal>

    <BaseModal :open="approveModal" title="Duyệt hoàn thành" width="440px" @close="approveModal = false">
      <div class="field-group"><label>Đánh giá chất lượng</label><NSelect v-model:value="appForm.quality" :options="[{ value: 'dat', label: 'Đạt' }, { value: 'khong_dat', label: 'Không đạt' }]" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Nhận xét</label><NInput v-model:value="appForm.note" type="textarea" :rows="3" /></div>
      <template #footer><BaseButton variant="ghost" @click="approveModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="doApprove">Xác nhận duyệt</BaseButton></template>
    </BaseModal>

    <ConfirmModal :open="returnModal" title="Trả lại công việc" reason-mode="required" reason-label="Lý do trả lại" ok-text="Trả lại" @close="returnModal = false" @confirm="doReturn" />
    <ConfirmModal :open="cancelModal" title="Hủy công việc" reason-mode="required" reason-label="Lý do hủy" ok-text="Hủy công việc" danger @close="cancelModal = false" @confirm="doCancel" />
    <ConfirmModal :open="delModal" title="Xóa công việc" message="Xóa công việc này cùng toàn bộ việc con?" ok-text="Xóa" danger @close="delModal = false" @confirm="doDelete" />

    <BaseModal :open="extModal" title="Đề nghị gia hạn" width="440px" @close="extModal = false">
      <div class="field-group"><label>Hạn mới đề xuất *</label><NDatePicker v-model:formatted-value="extForm.new_due" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Lý do *</label><NInput v-model:value="extForm.reason" type="textarea" :rows="3" /></div>
      <template #footer><BaseButton variant="ghost" @click="extModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!extForm.new_due || !extForm.reason.trim()" @click="submitExt">Gửi đề nghị</BaseButton></template>
    </BaseModal>

    <BaseModal :open="depModal" :title="editingDep ? 'Sửa phụ thuộc' : 'Thêm việc phụ thuộc (việc trước)'" width="440px" @close="depModal = false">
      <div v-if="!editingDep" class="field-group"><label>Việc trước *</label><NSelect v-model:value="depForm.predecessor_id" :options="projectTasks.filter((x) => x.id !== task?.id).map((x) => ({ value: x.id, label: `${x.code} · ${x.title}` }))" filterable /></div>
      <div class="field-row">
        <div class="field-group"><label>Kiểu phụ thuộc</label><NSelect v-model:value="depForm.type" :options="DEP_TYPE_OPTIONS" /></div>
        <div class="field-group"><label>Số ngày trễ (lag)</label><NInputNumber v-model:value="depForm.lag_days" :min="-365" :max="365" style="width: 100%" /></div>
      </div>
      <template #footer><BaseButton variant="ghost" @click="depModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!editingDep && !depForm.predecessor_id" @click="submitDep">{{ editingDep ? 'Lưu' : 'Thêm' }}</BaseButton></template>
    </BaseModal>

    <ConfirmModal
      :open="!!decideExtTarget"
      :title="decideExtApprove ? 'Đồng ý gia hạn' : 'Từ chối gia hạn'"
      :ok-text="decideExtApprove ? 'Đồng ý' : 'Từ chối'"
      :danger="!decideExtApprove"
      :reason-mode="decideExtApprove ? 'optional' : 'required'"
      reason-label="Ý kiến"
      @close="decideExtTarget = null"
      @confirm="confirmDecideExt"
    />

    <ConfirmModal
      :open="forceSubmitOpen"
      title="Vẫn còn việc con chưa hoàn thành"
      message="Vẫn còn việc con chưa xong. Bạn có chắc chắn muốn nộp báo cáo kết quả cho công việc cha?"
      ok-text="Vẫn nộp kết quả"
      @close="forceSubmitOpen = false"
      @confirm="() => { forceSubmitOpen = false; doSubmit(true); }"
    />

    <BaseModal :open="cloneModal" title="Nhân bản công việc" width="480px" @close="cloneModal = false">
      <div class="field-group"><label>Tên công việc mới *</label><NInput v-model:value="cloneForm.title" /></div>
      <div class="field-row">
        <div class="field-group"><label>Người chủ trì</label><UserSelect v-model="cloneForm.assignee_id" /></div>
        <div class="field-group"><label>Ngày bắt đầu mới</label><NDatePicker v-model:formatted-value="cloneForm.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div style="display: flex; flex-direction: column; gap: 8px">
        <NCheckbox v-model:checked="cloneForm.copy_checklist">Sao chép các bước thực hiện</NCheckbox>
        <NCheckbox v-model:checked="cloneForm.copy_people">Sao chép người phối hợp &amp; theo dõi</NCheckbox>
        <NCheckbox v-model:checked="cloneForm.copy_subtasks">Sao chép việc con</NCheckbox>
      </div>
      <template #footer><BaseButton variant="ghost" @click="cloneModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!cloneForm.title.trim()" @click="submitClone">Nhân bản</BaseButton></template>
    </BaseModal>

    <BaseModal :open="labelFlagModal" title="Nhãn &amp; cờ công việc" width="440px" @close="labelFlagModal = false">
      <div class="field-group"><label>Nhãn</label><NSelect v-model:value="lfForm.labels" multiple :options="labels.map((l) => ({ value: l.id, label: l.name }))" clearable /></div>
      <div style="display: flex; gap: 16px">
        <NCheckbox v-model:checked="lfForm.is_urgent">Khẩn cấp</NCheckbox>
        <NCheckbox v-model:checked="lfForm.is_important">Quan trọng</NCheckbox>
      </div>
      <template #footer><BaseButton variant="ghost" @click="labelFlagModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="saveLabelFlags">Lưu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="cfModal" title="Cập nhật thông tin bổ sung" width="540px" @close="cfModal = false">
      <div class="td-cf-grid">
        <template v-for="f in (task?.fields || [])" :key="f.id">
          <div v-if="f.type === 'heading'" class="td-cf-head">{{ f.name }}</div>
          <div v-else class="field-group" style="margin-bottom: 0">
            <label>{{ f.name }}</label>
            <NInput v-if="f.type === 'text' || f.type === 'textarea'" v-model:value="cfEditVals[f.id]" :type="f.type === 'textarea' ? 'textarea' : 'text'" />
            <NInputNumber v-else-if="f.type === 'int' || f.type === 'decimal' || f.type === 'money'" v-model:value="cfEditVals[f.id]" style="width: 100%" />
            <NDatePicker v-else-if="f.type === 'date'" v-model:formatted-value="cfEditVals[f.id]" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" />
            <NDatePicker v-else-if="f.type === 'datetime'" v-model:formatted-value="cfEditVals[f.id]" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" />
            <NSelect v-else-if="f.type === 'select' || f.type === 'multiselect'" v-model:value="cfEditVals[f.id]" :multiple="f.type === 'multiselect'" :options="(f.options || []).map((o) => ({ value: o, label: o }))" clearable />
            <NCheckbox v-else-if="f.type === 'checkbox'" v-model:checked="cfEditVals[f.id]">Có</NCheckbox>
            <UserSelect v-else-if="f.type === 'user'" v-model="cfEditVals[f.id]" />
            <div v-else-if="f.type === 'file'">
              <div v-for="fid in cfEditVals[f.id] || []" :key="fid" class="td-cf-pick">
                <span>{{ cfUploadNames[fid] || cfFileName(fid) }}</span>
                <BaseButton variant="ghost" size="sm" :aria-label="`Bỏ tệp ${cfUploadNames[fid] || cfFileName(fid)}`" @click="cfEditVals[f.id] = cfEditVals[f.id].filter((x) => x !== fid)">Bỏ</BaseButton>
              </div>
              <input type="file" multiple :aria-label="f.name" @change="(ev) => pickCfFiles(f.id, ev)" />
            </div>
            <NInput v-else v-model:value="cfEditVals[f.id]" />
          </div>
        </template>
      </div>
      <template #footer><BaseButton variant="ghost" @click="cfModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="saveCfValues">Lưu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="doneAtModal" title="Điều chỉnh ngày hoàn thành thực tế" width="440px" @close="doneAtModal = false">
      <div class="field-group"><label for="da-val">Ngày hoàn thành thực tế *</label><NDatePicker id="da-val" v-model:formatted-value="doneAtForm.completed_at" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label for="da-reason">Lý do điều chỉnh *</label><NInput id="da-reason" v-model:value="doneAtForm.reason" type="textarea" :rows="3" placeholder="Nêu rõ căn cứ điều chỉnh..." /></div>
      <template #footer><BaseButton variant="ghost" @click="doneAtModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!doneAtForm.completed_at || !doneAtForm.reason.trim()" @click="saveDoneAt">Lưu điều chỉnh</BaseButton></template>
    </BaseModal>

    <TaskFormModal :open="editOpen" :edit-task="task" :projects="projects" :labels="labels" @close="editOpen = false" @saved="() => { editOpen = false; load(); }" />
    <TaskFormModal :open="subFormOpen" :parent-id="task?.id" :default-project-id="task?.project_id" :projects="projects" :labels="labels" @close="subFormOpen = false" @saved="() => { subFormOpen = false; load(); }" />
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NDropdown, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { tasksApi } from '@/api/tasks';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDate, fmtDateTime } from '@/utils/format';
import { labelColorStyle, statusMeta } from '@/utils/status';
import { DEP_TYPE_OPTIONS, showWarnings, TASK_PRIORITY, TASK_STATUS } from './tasksShared';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import TaskFormModal from './TaskFormModal.vue';
import TaskScoreCard from './TaskScoreCard.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();

const task = ref(null);
const projects = ref([]);
const labels = ref([]);
const projectTasks = ref([]);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');

const newStep = ref('');
const progressModal = ref(false);
const progForm = reactive({ progress: 0, note: '' });
const submitModal = ref(false);
const subForm = reactive({ result: '', files: [] });
const approveModal = ref(false);
const appForm = reactive({ quality: 'dat', note: '' });
const returnModal = ref(false);
const cancelModal = ref(false);
const delModal = ref(false);
const extModal = ref(false);
const extForm = reactive({ new_due: null, reason: '' });
const depModal = ref(false);
const editingDep = ref(null);
const depForm = reactive({ predecessor_id: null, type: 'FS', lag_days: 0 });
const decideExtTarget = ref(null);
const decideExtApprove = ref(true);
const forceSubmitOpen = ref(false);
const cloneModal = ref(false);
const cloneForm = reactive({ title: '', assignee_id: null, start_date: null, copy_checklist: true, copy_people: true, copy_subtasks: false });
const labelFlagModal = ref(false);
const lfForm = reactive({ labels: [], is_urgent: false, is_important: false });
const cfModal = ref(false);
const cfEditVals = reactive({});
const doneAtModal = ref(false);
const doneAtForm = reactive({ completed_at: null, reason: '' });
const editOpen = ref(false);
const subFormOpen = ref(false);

const taskLabels = computed(() => {
  const ids = task.value?.label_ids || [];
  return ids.map((id) => labels.value.find((l) => Number(l.id) === Number(id))).filter(Boolean);
});
const collabNames = computed(() => (task.value?.collaborators || []).map((u) => (typeof u === 'object' ? u.full_name || dir.userName(u.id) : dir.userName(u))).filter(Boolean).join(', '));
const followerNames = computed(() => (task.value?.followers || []).map((u) => (typeof u === 'object' ? u.full_name || dir.userName(u.id) : dir.userName(u))).filter(Boolean).join(', '));
const sourceInfo = computed(() => {
  const t = task.value?.source_type;
  const id = task.value?.source_id;
  if (!t || !id) return null;
  const map = {
    meeting: ['Cuộc họp', `/meetings/${id}`],
    request: ['Đề xuất', `/requests/${id}`],
    workflow: ['Quy trình', `/workflow/jobs/${id}`],
    workflow_job: ['Quy trình', `/workflow/jobs/${id}`],
    doc_incoming: ['Văn bản đến', `/docs/incoming/${id}`],
    doc_outgoing: ['Văn bản đi', `/docs/outgoing/${id}`],
    esign_doc: ['Hồ sơ ký số', `/esign/${id}`],
    goal: ['Mục tiêu', `/goals/${id}`],
    onboarding: ['Hội nhập', `/onboarding/${id}`],
    chat_message: ['Tin nhắn', `/chat/msg/${id}`],
    recurring: ['Việc lặp lại', '/tasks/recurring'],
    citizen_petition: ['Đơn thư', `/citizen/petitions/${id}`],
    asset_move: ['Điều chuyển tài sản', ''],
    automation: ['Luật tự động hóa', '']
  };
  if (t === 'manual') return null;
  const [name, link] = map[t] || ['Nguồn khác', ''];
  return { label: `${name} #${id}`, link };
});
function extStatusMeta(st) {
  if (st === 'approved') return { label: 'Đã duyệt', tone: 'done' };
  if (st === 'rejected') return { label: 'Từ chối', tone: 'danger' };
  return { label: 'Chờ duyệt', tone: 'review' };
}
function cfFiles(f) {
  const v = task.value?.field_values?.[f.id];
  const known = task.value?.field_files || [];
  return (Array.isArray(v) ? v : []).map((id) => ({ id, name: known.find((x) => x.id === id)?.original_name || `Tệp #${id}` }));
}
function formatCfValue(f) {
  const v = task.value?.field_values?.[f.id];
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '—';
  if (f.type === 'checkbox') return v ? 'Có' : 'Không';
  if (f.type === 'user') return dir.userName(Number(v)) || `#${v}`;
  if (f.type === 'date') return fmtDate(v);
  if (f.type === 'datetime') return fmtDateTime(v);
  return Array.isArray(v) ? v.join(', ') : String(v);
}

const isOpen = computed(() => ['todo', 'doing', 'review'].includes(task.value?.status));
const canSubmit = computed(() => Number(task.value?.assignee_id) === Number(auth.user?.id) || task.value?.perm?.manage);
const pendingExt = computed(() => (task.value?.extensions || []).find((e) => e.status === 'pending') || null);
const doneCheckCount = computed(() => (task.value?.checklist || []).filter((c) => c.done).length);

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errStatus.value === 403) return 'forbidden';
  if (errStatus.value === 404) return 'not-found';
  if (errorMsg.value) return 'error';
  return 'ready';
});

const moreOpts = computed(() => {
  const p = task.value?.perm || {};
  const opts = [];
  if (p.manage) opts.push({ label: 'Sửa công việc', key: 'edit' });
  if (p.work) opts.push({ label: 'Nhãn & cờ', key: 'labels' });
  if (isOpen.value && Number(task.value?.assignee_id) === Number(auth.user?.id) && !pendingExt.value) {
    opts.push({ label: 'Đề nghị gia hạn', key: 'ext' });
  }
  if (task.value?.status === 'done' && p.manage) opts.push({ label: 'Trả lại làm lại', key: 'return' });
  if (['done', 'cancelled'].includes(task.value?.status) && p.manage) opts.push({ label: 'Mở lại việc', key: 'reopen' });
  if (auth.hasPerm('tasks.create') || auth.user?.is_admin) opts.push({ label: 'Nhân bản việc', key: 'clone' });
  opts.push({ label: 'Sao chép liên kết', key: 'copy' });
  if (isOpen.value && p.manage) opts.push({ label: 'Hủy công việc', key: 'cancel' });
  if (p.manage) opts.push({ label: 'Xóa công việc', key: 'delete' });
  return opts;
});

async function load() {
  if (!route.params.id) return;
  loading.value = true;
  errStatus.value = 0;
  errorMsg.value = '';
  try {
    dir.load();
    const [t, p, l] = await Promise.all([
      tasksApi.detail(route.params.id),
      tasksApi.projects({ status: 'active' }).catch(() => []),
      tasksApi.labels().catch(() => [])
    ]);
    task.value = t;
    progForm.progress = Number(t.progress) || 0;
    projects.value = Array.isArray(p) ? p : [];
    labels.value = Array.isArray(l) ? l : [];
  } catch (e) {
    errStatus.value = e.status || 0;
    errorMsg.value = e.message || 'Không tải được công việc.';
  } finally {
    loading.value = false;
  }
}

async function doStart() {
  try { const r = await tasksApi.start(task.value.id); showWarnings(toast, r); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function saveProgress() {
  try { await tasksApi.progress(task.value.id, { ...progForm }); progressModal.value = false; toast.push('Đã cập nhật tiến độ.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function uploadResultFiles(e) {
  if (!e.target.files?.length) return;
  try { const r = await api.upload(e.target.files); subForm.files = subForm.files.concat(r || []); } catch (err) { toast.push(err.message, 'error'); }
  e.target.value = '';
}
async function doSubmit(force) {
  const openSubs = (task.value?.subtasks || []).filter((st) => ['todo', 'doing', 'review'].includes(st.status));
  if (!force && openSubs.length) {
    forceSubmitOpen.value = true;
    return;
  }
  try {
    await tasksApi.submit(task.value.id, { result: subForm.result.trim(), file_ids: subForm.files.map((f) => f.id), force });
    submitModal.value = false; subForm.result = ''; subForm.files = [];
    toast.push('Đã nộp báo cáo kết quả.', 'success'); load();
  } catch (e) { toast.push(e.message || 'Không nộp được kết quả.', 'error'); }
}
async function doApprove() {
  try { await tasksApi.approve(task.value.id, { ...appForm }); approveModal.value = false; toast.push('Đã duyệt hoàn thành.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doReturn(reason) {
  try { await tasksApi.returnTask(task.value.id, { note: reason }); returnModal.value = false; toast.push('Đã trả lại công việc.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doCancel(reason) {
  try { await tasksApi.cancel(task.value.id, { reason }); cancelModal.value = false; toast.push('Đã hủy công việc.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doDelete() {
  try { await tasksApi.remove(task.value.id); toast.push('Đã xóa công việc.', 'success'); router.replace('/tasks'); } catch (e) { toast.push(e.message, 'error'); }
}
function openDecideExt(ext, approve) {
  decideExtTarget.value = ext;
  decideExtApprove.value = approve;
}
async function confirmDecideExt(note) {
  if (!decideExtTarget.value) return;
  const ext = decideExtTarget.value;
  const approve = decideExtApprove.value;
  decideExtTarget.value = null;
  try { await tasksApi.decideExtension(ext.id, { approve, note: note || '' }); toast.push(approve ? 'Đã duyệt gia hạn.' : 'Đã từ chối gia hạn.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function submitExt() {
  try { await tasksApi.requestExtension(task.value.id, { ...extForm }); extModal.value = false; toast.push('Đã gửi đề nghị gia hạn.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function toggleCheck(c, done) {
  try { await tasksApi.updateChecklist(c.id, { done }); c.done = done; } catch (e) { toast.push(e.message, 'error'); }
}
async function addCheck() {
  if (!newStep.value.trim()) return;
  try { await tasksApi.addChecklist(task.value.id, newStep.value.trim()); newStep.value = ''; load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function delCheck(cid) {
  try { await tasksApi.deleteChecklist(cid); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function openDepModal() {
  editingDep.value = null;
  depForm.predecessor_id = null;
  depForm.type = 'FS';
  depForm.lag_days = 0;
  depModal.value = true;
  try {
    const r = await tasksApi.list({ project_id: task.value.project_id, status: '', limit: 2000 });
    projectTasks.value = Array.isArray(r) ? r : (r?.items || []);
  } catch { projectTasks.value = []; }
}
function openEditDep(d) {
  editingDep.value = d;
  depForm.predecessor_id = d.predecessor_id;
  depForm.type = d.type || 'FS';
  depForm.lag_days = Number(d.lag_days) || 0;
  depModal.value = true;
}
async function submitDep() {
  try {
    if (editingDep.value) {
      await tasksApi.updateDep(editingDep.value.id, { type: depForm.type, lag_days: Number(depForm.lag_days) || 0 });
    } else {
      await tasksApi.addDep(task.value.id, { ...depForm, lag_days: Number(depForm.lag_days) || 0 });
    }
    depModal.value = false; load();
  } catch (e) { toast.push(e.message, 'error'); }
}
function openCfModal() {
  for (const k of Object.keys(cfEditVals)) delete cfEditVals[k];
  Object.assign(cfEditVals, task.value?.field_values || {});
  cfModal.value = true;
}
const cfUploadNames = reactive({});
function cfFileName(id) {
  return (task.value?.field_files || []).find((x) => x.id === id)?.original_name || `Tệp #${id}`;
}
async function pickCfFiles(fieldId, e) {
  const list = Array.from(e.target.files || []);
  if (!list.length) return;
  try {
    const res = await api.upload(list);
    for (const x of res || []) cfUploadNames[x.id] = x.original_name;
    cfEditVals[fieldId] = [...(cfEditVals[fieldId] || []), ...(res || []).map((x) => x.id)];
  } catch (err) { toast.push(err.message || 'Lỗi tải tệp.', 'error'); }
  finally { e.target.value = ''; }
}
async function saveCfValues() {
  try {
    await tasksApi.setFields(task.value.id, { ...cfEditVals });
    cfModal.value = false;
    toast.push('Đã cập nhật thông tin bổ sung.', 'success');
    load();
  } catch (e) { toast.push(e.message || 'Không lưu được thông tin bổ sung.', 'error'); }
}
async function saveLabelFlags() {
  try {
    await Promise.all([
      tasksApi.setLabels(task.value.id, lfForm.labels),
      tasksApi.setFlags(task.value.id, { is_urgent: lfForm.is_urgent ? 1 : 0, is_important: lfForm.is_important ? 1 : 0 })
    ]);
    labelFlagModal.value = false;
    toast.push('Đã cập nhật nhãn & cờ.', 'success');
    load();
  } catch (e) { toast.push(e.message || 'Không cập nhật được.', 'error'); }
}
async function submitClone() {
  try {
    const r = await tasksApi.clone(task.value.id, {
      title: cloneForm.title.trim(),
      assignee_id: cloneForm.assignee_id || undefined,
      start_date: cloneForm.start_date || undefined,
      include_checklist: cloneForm.copy_checklist,
      include_participants: cloneForm.copy_people,
      include_subtasks: cloneForm.copy_subtasks
    });
    cloneModal.value = false;
    toast.push(`Đã nhân bản công việc${r?.subtasks ? ` (${r.subtasks} việc con)` : ''}.`, 'success');
    if (r?.id) router.push(`/tasks/${r.id}`);
  } catch (e) { toast.push(e.message || 'Không nhân bản được.', 'error'); }
}
async function delDep(did) {
  try { await tasksApi.deleteDep(did); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function changeSection(sectionId) {
  try {
    const r = await tasksApi.move(task.value.id, { section_id: sectionId || null });
    showWarnings(toast, r);
    toast.push('Đã chuyển nhóm việc.', 'success');
    load();
  } catch (e) { toast.push(e.message || 'Không đổi được nhóm việc.', 'error'); }
}
function openDoneAt() {
  doneAtForm.completed_at = task.value?.actual_done_at ? String(task.value.actual_done_at).replace('T', ' ').slice(0, 16) : null;
  doneAtForm.reason = '';
  doneAtModal.value = true;
}
async function saveDoneAt() {
  try {
    await tasksApi.setCompletedAt(task.value.id, { completed_at: doneAtForm.completed_at, reason: doneAtForm.reason.trim() });
    doneAtModal.value = false;
    toast.push('Đã điều chỉnh ngày hoàn thành.', 'success');
    load();
  } catch (e) { toast.push(e.message || 'Không điều chỉnh được ngày hoàn thành.', 'error'); }
}

async function onMore(key) {
  if (key === 'edit') editOpen.value = true;
  else if (key === 'labels') {
    lfForm.labels = [...(task.value?.label_ids || [])].map(Number);
    lfForm.is_urgent = Boolean(task.value?.is_urgent);
    lfForm.is_important = Boolean(task.value?.is_important);
    labelFlagModal.value = true;
  } else if (key === 'ext') extModal.value = true;
  else if (key === 'return') returnModal.value = true;
  else if (key === 'cancel') cancelModal.value = true;
  else if (key === 'delete') delModal.value = true;
  else if (key === 'copy') {
    const ok = await copyToClipboard(window.location.href);
    toast.push(ok ? 'Đã sao chép liên kết.' : 'Lỗi sao chép.', ok ? 'success' : 'error');
  } else if (key === 'reopen') {
    try { await tasksApi.reopen(task.value.id); load(); } catch (e) { toast.push(e.message, 'error'); }
  } else if (key === 'clone') {
    cloneForm.title = `${task.value?.title || ''} (bản sao)`;
    cloneForm.assignee_id = task.value?.assignee_id ? Number(task.value.assignee_id) : null;
    cloneForm.start_date = null;
    cloneForm.copy_checklist = true;
    cloneForm.copy_people = true;
    cloneForm.copy_subtasks = false;
    cloneModal.value = true;
  }
}

watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.td-crumb { display: flex; align-items: center; gap: 6px; margin-bottom: 12px; font-size: 13px; }
.td-a { display: inline-flex; align-items: center; gap: 5px; color: var(--accent-strong); font-weight: 600; }
.td-page { display: flex; flex-direction: column; gap: 14px; }
.td-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.td-head h1 { font-size: 21px; margin: 6px 0 3px; }
.td-badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.td-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.td-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 14px; border-radius: var(--r-sm); font-size: 13px; border: 1px solid; }
.td-banner.warn { background: var(--warn-soft); border-color: var(--warn-border); color: var(--warn); }
.td-grid { display: grid; grid-template-columns: minmax(0, 1fr) 310px; gap: 16px; align-items: start; }
.td-main, .td-side { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.td-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.td-card h3 { margin: 0 0 10px; font-size: 14.5px; }
.td-card h4 { margin: 0 0 10px; font-size: 13.5px; }
.td-card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.td-card-head h3 { margin: 0; }
.td-prog-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.td-prog-bar { flex: 1; height: 8px; border-radius: 8px; background: var(--surface-3); overflow: hidden; }
.td-prog-fill { height: 100%; background: var(--accent); }
.td-sec { margin-top: 10px; }
.td-k { font-size: 12px; font-weight: 700; color: var(--ink-faint); margin-bottom: 3px; }
.td-pre { white-space: pre-wrap; font-size: 13.5px; }
.td-result { padding: 10px 12px; border-radius: var(--r-sm); background: var(--ok-soft); border: 1px solid var(--ok-border); }
.td-chk-list, .td-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
.td-chk-item, .td-list-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: var(--r-sm); background: var(--surface-2); font-size: 13px; }
.td-done { text-decoration: line-through; opacity: 0.65; }
.td-add-row { display: flex; gap: 8px; margin-top: 10px; }
.td-dep-grp { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
.td-kv { display: grid; grid-template-columns: 105px 1fr; gap: 6px 10px; font-size: 12.5px; margin: 0; }
.td-kv dt { color: var(--ink-faint); }
.td-kv dd { margin: 0; }
.td-late { color: var(--danger); font-weight: 600; }
.td-x { border: none; background: transparent; color: var(--ink-faint); padding: 2px; }
.td-x:hover { color: var(--danger); }
.td-ext-row { padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 12.5px; }
.td-lbl { padding: 2px 8px; border-radius: var(--r-pill); border: 1px solid; font-size: 12px; font-weight: 600; }
.td-cf-kv { grid-template-columns: minmax(90px, 160px) 1fr; font-size: 13px; }
.td-cf-file { display: block; }
.td-cf-pick { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; }
.td-cf-head { grid-column: 1 / -1; font-weight: 700; color: var(--ink-soft); padding-top: 6px; border-bottom: 1px solid var(--border); }
.td-cf-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.td-edits { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 4px; }
.td-up-btn { display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px; border: 1px dashed var(--border-strong); border-radius: var(--r-sm); font-size: 12.5px; cursor: pointer; }
@media (max-width: 920px) { .td-grid { grid-template-columns: 1fr; } }
</style>
