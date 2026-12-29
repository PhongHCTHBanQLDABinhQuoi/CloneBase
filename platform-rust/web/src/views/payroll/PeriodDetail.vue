<template>
  <div>
    <div class="pd-back">
      <BaseButton variant="ghost" size="sm" @click="$emit('back')">
        <AppIcon name="chevronRight" :size="15" class="flip" />
        <span>Danh sách kỳ lương</span>
      </BaseButton>
    </div>

    <StateBlock :loading="loading && !d" :error="error" label="Không tải được kỳ lương" @retry="load">
      <template v-if="d">
        <!-- Thông tin kỳ + thao tác luồng -->
        <BaseCard>
          <div class="pd-head">
            <div class="pd-title">
              <h2>{{ p.name }}</h2>
              <div class="chip-row">
                <StatusChip :tone="statusTone(PERIOD_STATUS, p.status)">{{ statusLabel(PERIOD_STATUS, p.status) }}</StatusChip>
                <StatusChip v-if="p.kind === 'summary'" tone="accent">Kỳ tổng hợp</StatusChip>
                <span class="faint">Tháng {{ monthLabel(p) }} · {{ p.template_name || 'Mẫu đã bị xóa' }}</span>
              </div>
              <p v-if="p.note" class="pd-note">{{ p.note }}</p>
            </div>
            <div class="pd-actions">
              <BaseButton v-if="can.submit" :loading="acting" @click="askFlow('submit')">
                <AppIcon name="send" :size="15" />
                <span>Trình duyệt</span>
              </BaseButton>
              <BaseButton v-if="can.withdraw" variant="secondary" :loading="acting" @click="askFlow('withdraw')">Rút lại</BaseButton>
              <BaseButton v-if="can.approve" variant="ok" :loading="acting" @click="askFlow('approve')">
                <AppIcon name="check" :size="15" />
                <span>Duyệt</span>
              </BaseButton>
              <BaseButton v-if="can.return" variant="secondary" :loading="acting" @click="askFlow('return')">Trả lại</BaseButton>
              <BaseButton v-if="can.send" :loading="acting" @click="askFlow('send')">
                <AppIcon name="send" :size="15" />
                <span>Gửi phiếu lương</span>
              </BaseButton>
              <BaseButton v-if="can.acks" variant="secondary" @click="openAcks">
                <AppIcon name="userCheck" :size="15" />
                <span>Theo dõi xác nhận</span>
              </BaseButton>
              <BaseButton v-if="can.reopen" variant="secondary" :loading="acting" @click="askFlow('reopen')">Mở lại</BaseButton>
              <BaseButton v-if="can.remove" variant="danger" :loading="acting" @click="askFlow('remove')">Xóa kỳ</BaseButton>
            </div>
          </div>

          <ol class="pd-steps" aria-label="Tiến trình kỳ lương">
            <li v-for="(st, i) in STEPS" :key="st" :class="{ done: i < stepIndex, current: i === stepIndex }" :aria-current="i === stepIndex ? 'step' : undefined">
              <span class="st-n tabular">{{ i + 1 }}</span><span>{{ PERIOD_STATUS[st][0] }}</span>
            </li>
          </ol>
          <p v-if="p.status !== 'draft'" class="pd-lock" role="status">
            <AppIcon name="lock" :size="14" />
            <span>Bảng lương đang khóa sửa số liệu. Muốn sửa phải {{ p.status === 'pending' ? 'rút lại hoặc trả lại' : 'mở lại' }} kỳ lương.</span>
          </p>

          <div class="pd-meta">
            <div class="meta-item">
              <span class="meta-k">Số người</span>
              <span class="meta-v tabular">{{ d.totals?.all?.count ?? d.rows.length }}</span>
            </div>
            <div class="meta-item">
              <span class="meta-k">Người lập</span>
              <span class="meta-v">{{ p.created_by_name || '—' }}</span>
              <span class="faint tabular">{{ fmtDateTime(p.created_at) }}</span>
            </div>
            <div v-if="p.submitted_at" class="meta-item">
              <span class="meta-k">Trình duyệt</span>
              <span class="meta-v">{{ p.submitted_by_name || '—' }}</span>
              <span class="faint tabular">{{ fmtDateTime(p.submitted_at) }}</span>
            </div>
            <div v-if="p.due_at" class="meta-item">
              <span class="meta-k">Hạn duyệt</span>
              <span class="meta-v tabular">{{ fmtDateTime(p.due_at) }}</span>
              <StatusChip v-if="treHan" tone="review">{{ p.approved_at ? 'Duyệt trễ hạn' : 'Quá hạn duyệt' }}</StatusChip>
            </div>
            <div v-if="p.approved_at" class="meta-item">
              <span class="meta-k">Duyệt</span>
              <span class="meta-v">{{ p.approved_by_name || '—' }}</span>
              <span class="faint tabular">{{ fmtDateTime(p.approved_at) }}</span>
              <span v-if="p.approve_note" class="faint">Ý kiến: {{ p.approve_note }}</span>
            </div>
            <div v-if="p.sent_at" class="meta-item">
              <span class="meta-k">Gửi phiếu</span>
              <span class="meta-v">{{ p.sent_by_name || '—' }}</span>
              <span class="faint tabular">{{ fmtDateTime(p.sent_at) }}</span>
            </div>
            <div v-if="d.acks" class="meta-item">
              <span class="meta-k">Xác nhận phiếu</span>
              <span class="meta-v tabular">{{ d.acks.confirmed ?? '—' }} / {{ d.rows.length }} người</span>
              <span class="faint tabular">Đã xem: {{ d.acks.viewed ?? '—' }}</span>
            </div>
          </div>
        </BaseCard>

        <!-- Cảnh báo -->
        <div v-if="errorRowCount" class="error-banner pd-banner" role="alert">
          <span><strong>{{ errorRowCount }} dòng có ô tính lỗi.</strong> Mở dòng tô đỏ để xem lỗi và sửa trước khi trình duyệt.</span>
        </div>
        <p v-if="!syncWarnings.length && !missingRowCount && d.sync && d.sync.at" class="faint">Dữ liệu nguồn đủ. Lấy lần cuối: {{ fmtDateTime(d.sync.at) }}<template v-if="d.sync.by_name"> · {{ d.sync.by_name }}</template></p>
        <div v-if="syncWarnings.length || missingRowCount" class="warn-banner pd-banner" role="status">
          <AppIcon name="alert" :size="16" />
          <div>
            <div v-if="missingRowCount"><strong>{{ missingRowCount }} dòng thiếu dữ liệu nguồn</strong> — ô thiếu hiển thị "—", cần nhập tay hoặc bổ sung nguồn rồi lấy lại dữ liệu.</div>
            <div v-for="(w, i) in syncWarnings" :key="i">{{ w }}</div>
            <div v-if="d.sync && d.sync.at" class="faint">Lấy dữ liệu nguồn lần cuối: {{ fmtDateTime(d.sync.at) }}<template v-if="d.sync.by_name"> · {{ d.sync.by_name }}</template></div>
          </div>
        </div>
        <!-- Dữ liệu đã đủ: vẫn phải cho biết lần lấy nguồn gần nhất, nếu không người dùng không
             phân biệt được "nguồn sạch" với "chưa bao giờ lấy nguồn". -->
        <p v-else-if="d.sync && d.sync.at" class="faint pd-synced">
          Dữ liệu nguồn đã đủ. Lấy lần cuối: {{ fmtDateTime(d.sync.at) }}<template v-if="d.sync.by_name"> · {{ d.sync.by_name }}</template>
        </p>
        <p v-else-if="can.sync && d.has_sources" class="faint pd-synced">
          Chưa lấy dữ liệu nguồn lần nào cho kỳ này.
        </p>

        <!-- Kỳ nguồn của kỳ tổng hợp -->
        <BaseCard v-if="p.kind === 'summary'" class="pd-sources">
          <div class="card-head">
            <h3 class="sec-h">Kỳ nguồn</h3>
            <BaseButton v-if="can.edit" variant="secondary" size="sm" @click="extraMode = 'sources'">Sửa kỳ nguồn</BaseButton>
          </div>
          <div v-if="d.sources && d.sources.length" class="src-list">
            <button v-for="s in d.sources" :key="s.id" type="button" class="src-item" @click="$emit('open', s.id)">
              <span class="src-name">{{ s.name }}</span>
              <span class="faint tabular">{{ monthLabel(s) }}</span>
              <StatusChip :tone="statusTone(PERIOD_STATUS, s.status)">{{ statusLabel(PERIOD_STATUS, s.status) }}</StatusChip>
            </button>
          </div>
          <p v-else class="faint">Chưa chọn kỳ nguồn (hoặc kỳ nguồn đã bị xóa).</p>
        </BaseCard>

        <!-- Công cụ bảng -->
        <div class="pd-tools">
        <FilterBar v-model="rowSearch" placeholder="Tìm người, phòng trong bảng lương...">
          <NSelect v-model:value="deptFilter" :options="deptOptions" aria-label="Lọc theo phòng" class="filter-sel" />
          <NSelect v-model:value="groupFilter" :options="groupOptions" aria-label="Lọc nhóm cột" class="filter-sel" />
          <NCheckbox v-model:checked="onlyErrors">Chỉ dòng có lỗi</NCheckbox>
          <NCheckbox v-if="d.has_sources" v-model:checked="onlyMissing">Chỉ dòng thiếu dữ liệu</NCheckbox>
          <NDropdown v-if="toolOptions.length" trigger="click" :options="toolOptions" @select="onTool">
            <BaseButton variant="secondary">
              <AppIcon name="sliders" :size="15" />
              <span>Công cụ</span>
            </BaseButton>
          </NDropdown>
          <NDropdown trigger="click" :options="exportOptions" @select="onExport">
            <BaseButton variant="secondary">
              <AppIcon name="file" :size="15" />
              <span>Xuất tệp</span>
            </BaseButton>
          </NDropdown>
        </FilterBar>
        </div>

        <!-- Bảng lương: cột do mẫu định nghĩa, cuộn ngang trong khung -->
        <EmptyState
          v-if="!d.rows.length"
          icon="users"
          title="Bảng lương chưa có người nào"
          :description="can.edit ? 'Thêm nhân sự vào bảng lương để bắt đầu nhập số liệu.' : 'Kỳ lương này chưa có dòng số liệu.'"
        >
          <template v-if="can.edit" #action>
            <div class="chip-row">
              <BaseButton size="sm" :loading="acting" @click="runFlow('addAll')">
                <AppIcon name="plus" :size="15" />
                <span>Thêm toàn bộ nhân sự</span>
              </BaseButton>
              <BaseButton size="sm" variant="secondary" @click="openAddPeople">Thêm từng người</BaseButton>
            </div>
          </template>
        </EmptyState>

        <template v-else>
          <div v-if="gridErrors.length" class="error-banner pd-banner" role="alert">
            <div>
              <div v-for="(m, i) in gridErrors" :key="i">{{ m }}</div>
              <BaseButton variant="ghost" size="sm" @click="gridErrors = []">Đóng thông báo</BaseButton>
            </div>
          </div>
          <div ref="gridRef" class="pr-wrap" tabindex="0" role="region" aria-label="Bảng lương theo người">
            <table class="pr-table">
              <thead>
                <tr class="pr-h1">
                  <th class="pr-stt" scope="col" rowspan="2">STT</th>
                  <th class="pr-name" scope="col" rowspan="2">Họ và tên</th>
                  <th v-for="(g, i) in groupSpans" :key="`${g.grp}-${i}`" class="pr-grp" scope="colgroup" :colspan="g.n">{{ g.label }}</th>
                </tr>
                <tr class="pr-h2">
                  <th
                    v-for="c in visibleCols"
                    :key="c.code"
                    scope="col"
                    :class="{ 'is-text': c.kind === 'text', 'is-calc': !!c.formula, 'is-sys': !!c.source }"
                    :title="colTitle(c)"
                  >
                    {{ c.name }}
                    <span v-if="c.source" class="col-tag">hệ thống</span>
                    <span v-else-if="c.formula" class="col-tag">tự tính</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <template v-for="sec in sections" :key="sec.key">
                  <tr v-if="sec.name" class="pr-dept">
                    <th class="pr-stt"></th>
                    <th class="pr-name" scope="rowgroup">{{ sec.name }}</th>
                    <td :colspan="visibleCols.length"></td>
                  </tr>
                  <tr
                    v-for="r in sec.rows"
                    :key="r.id"
                    class="pr-row"
                    :class="{ 'has-error': hasKeys(r.errors), selected: rowId === r.id }"
                    tabindex="0"
                    @click="openRow(r)"
                    @keydown.enter.prevent="openRow(r)"
                  >
                    <td class="pr-stt">{{ stt[r.id] }}</td>
                    <th class="pr-name" scope="row">
                      <div class="cell-primary">{{ r.full_name || '—' }}</div>
                      <div class="faint">{{ r.title || r.username || '' }}</div>
                    </th>
                    <td
                      v-for="c in visibleCols"
                      :key="c.code"
                      :class="{ 'is-text': c.kind === 'text', 'is-sys': !!c.source, 'is-calc': !!c.formula, 'is-edit': canType(c), 'cell-err': r.errors && r.errors[c.code], 'cell-warn': r.warnings && r.warnings[c.code] }"
                      :title="cellTitle(r, c)"
                      :tabindex="canType(c) ? 0 : undefined"
                      :data-cell="`${r.id}:${c.code}`"
                      @click="onCellClick($event, r, c)"
                      @keydown="onCellKey($event, r, c)"
                    >
                      <input
                        v-if="isEditing(r, c)"
                        v-model="editValue"
                        class="pr-input"
                        :class="{ 'is-text': c.kind === 'text' }"
                        :maxlength="c.kind === 'text' ? 500 : 40"
                        :inputmode="c.kind === 'text' ? 'text' : 'decimal'"
                        :aria-label="`${c.name} — ${r.full_name}`"
                        @click.stop
                        @keydown="onInputKey($event, r, c)"
                        @blur="commit(r, c)"
                      />
                      <span v-else-if="pendingKey(r, c) in pending" class="faint" title="Đang lưu">{{ pending[pendingKey(r, c)] || '—' }} …</span>
                      <template v-else-if="r.errors && r.errors[c.code]">Lỗi</template>
                      <template v-else>{{ fmtVal(cellValue(r, c), c.kind) }}</template>
                    </td>
                  </tr>
                  <tr v-if="sec.subtotal" class="pr-sub">
                    <th class="pr-stt"></th>
                    <th class="pr-name" scope="row">Cộng {{ sec.subtotal.department_name }} ({{ sec.subtotal.count }} người)</th>
                    <td v-for="c in visibleCols" :key="c.code">{{ sumText(sec.subtotal.sums, c) }}</td>
                  </tr>
                </template>
                <tr v-if="!rowsFiltered.length">
                  <td class="pr-none" :colspan="visibleCols.length + 2">Không có người nào khớp điều kiện lọc.</td>
                </tr>
              </tbody>
              <tfoot v-if="d.totals && d.totals.all">
                <tr class="pr-total">
                  <th class="pr-stt"></th>
                  <th class="pr-name" scope="row">Tổng cộng ({{ d.totals.all.count }} người)</th>
                  <td v-for="c in visibleCols" :key="c.code">{{ sumText(d.totals.all.sums, c) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </template>
        <p v-if="d.rows.length" class="faint pd-hint">
          <template v-if="can.edit">Bấm vào ô nhập tay để sửa (Enter: lưu và xuống dòng, Tab: sang ô bên, Esc: hủy). Bấm vào tên để mở phiếu lương.</template>
          <template v-else>Bấm vào một dòng để xem chi tiết phiếu lương.</template>
          <template v-if="savingCount"> Đang lưu {{ savingCount }} ô…</template>
          <template v-if="filtering || deptFilter !== 'all'"> Dòng tổng cộng tính trên toàn bộ bảng, không theo điều kiện đang lọc.</template>
        </p>

        <!-- Hằng số + nhật ký -->
        <div class="pd-grid">
          <BaseCard>
            <div class="card-head">
              <h3 class="sec-h">Hằng số của kỳ</h3>
              <BaseButton v-if="can.edit && d.def.constants.length" variant="secondary" size="sm" @click="openConstants">Sửa hằng số</BaseButton>
            </div>
            <div v-if="d.def.constants.length" class="kv-list">
              <div v-for="c in d.def.constants" :key="c.code" class="kv">
                <span class="kv-k">
                  {{ c.name }}
                  <span class="mono">{{ c.code }}</span>
                  <span v-if="c.source" class="faint">Liên kết cấu hình tham số</span>
                  <span v-if="c.note" class="faint">{{ c.note }}</span>
                </span>
                <span class="kv-v tabular">{{ fmtVal(c.value, 'coef') }}</span>
              </div>
            </div>
            <p v-else class="faint">Mẫu bảng lương này không dùng hằng số.</p>
            <p v-if="d.def.tax" class="faint pd-taxline">Biểu thuế TNCN của kỳ: áp dụng từ {{ fmtDate(d.def.tax.from) }}<template v-if="d.def.tax.basis">, {{ d.def.tax.basis }}</template></p>
          </BaseCard>

          <BaseCard>
            <div class="card-head">
              <h3 class="sec-h">Nhật ký kỳ lương</h3>
              <span class="faint">Không ghi số tiền</span>
            </div>
            <div v-if="d.logs && d.logs.length" class="hist-list">
              <div v-for="l in shownLogs" :key="l.id" class="hist-row">
                <span class="hist-dot" aria-hidden="true"></span>
                <div class="hist-content">
                  <div class="hist-actor">
                    <b>{{ l.user_name || 'Hệ thống' }}</b>
                    <span class="mono">{{ fmtDateTime(l.created_at) }}</span>
                  </div>
                  <div class="hist-note">{{ l.text }}</div>
                </div>
              </div>
              <BaseButton v-if="d.logs.length > LOG_PAGE" variant="ghost" size="sm" @click="logsAll = !logsAll">
                {{ logsAll ? 'Thu gọn' : `Xem tất cả ${d.logs.length} dòng` }}
              </BaseButton>
            </div>
            <p v-else class="faint">Chưa có nhật ký.</p>
          </BaseCard>
        </div>
      </template>
    </StateBlock>

    <!-- Ngăn chi tiết phiếu lương của một người -->
    <DetailDrawer :open="!!curRow" :width="560" @close="closeRow">
      <template #header>
        <div v-if="curRow">
          <h3 class="drawer-h">{{ curRow.full_name || 'Phiếu lương' }}</h3>
          <div class="chip-row" style="margin-top: 6px">
            <span class="faint">{{ [curRow.title, curRow.department_name].filter(Boolean).join(' · ') || 'Chưa xếp phòng' }}</span>
            <StatusChip v-if="hasKeys(curRow.errors)" tone="danger">Có ô tính lỗi</StatusChip>
            <StatusChip v-if="hasKeys(curRow.warnings)" tone="review">Thiếu dữ liệu nguồn</StatusChip>
          </div>
        </div>
      </template>

      <div v-if="curRow && d">
        <div v-if="saveError" class="error-banner" role="alert" style="margin-bottom: 14px">
          <span>{{ saveError }}</span>
        </div>
        <div v-if="netCol" class="net-box">
          <span>{{ netCol.name }}</span>
          <strong class="tabular">{{ fmtVal(cellValue(curRow, netCol), netCol.kind) }}</strong>
        </div>
        <div v-for="g in rowGroups" :key="g.grp" class="slip-group">
          <div class="sec-kicker">{{ g.label }}</div>
          <div v-for="c in g.cols" :key="c.code" class="slip-line">
            <div class="slip-name">
              <label :for="`pr-cell-${c.code}`">{{ c.name }}</label>
              <div v-if="!c.show_on_slip" class="faint">Không hiện trên phiếu gửi người lao động</div>
              <div v-if="c.source" class="faint">Nguồn: {{ (d.source_labels && d.source_labels[c.code]) || 'Dữ liệu hệ thống' }}</div>
              <div v-else-if="c.formula" class="faint">Tính theo công thức</div>
              <div v-if="curRow.errors && curRow.errors[c.code]" class="line-err">{{ curRow.errors[c.code] }}</div>
              <div v-if="curRow.warnings && curRow.warnings[c.code]" class="line-warn">{{ curRow.warnings[c.code] }}</div>
            </div>
            <div class="slip-val">
              <NInput
                v-if="editing && !c.formula"
                v-model:value="draft[c.code]"
                size="small"
                :placeholder="c.kind === 'text' ? 'Để trống' : '—'"
                :maxlength="c.kind === 'text' ? 500 : 40"
                :input-props="{ id: `pr-cell-${c.code}`, inputmode: c.kind === 'text' ? 'text' : 'decimal', style: c.kind === 'text' ? '' : 'text-align: right' }"
              />
              <span v-else :id="`pr-cell-${c.code}`" class="tabular" :class="{ 'val-text': c.kind === 'text' }">{{ fmtVal(cellValue(curRow, c), c.kind) }}</span>
            </div>
          </div>
        </div>
        <p v-if="editing" class="faint" style="margin-top: 12px">
          Số thập phân dùng dấu phẩy (ví dụ 2,67). Để trống một ô để xóa giá trị. Các cột công thức tự tính lại sau khi lưu.
        </p>
      </div>

      <template #footer>
        <BaseButton v-if="curRow && !editing" variant="secondary" size="sm" @click="printOne">In phiếu</BaseButton>
        <template v-if="curRow && can.edit">
          <template v-if="editing">
            <BaseButton size="sm" :loading="saving" @click="saveRow">
              <AppIcon name="check" :size="15" />
              <span>Lưu thay đổi</span>
            </BaseButton>
            <BaseButton variant="ghost" size="sm" :disabled="saving" @click="cancelEdit">Hủy</BaseButton>
          </template>
          <template v-else>
            <BaseButton size="sm" @click="startEdit">
              <AppIcon name="pen" :size="15" />
              <span>Sửa số liệu</span>
            </BaseButton>
            <BaseButton variant="danger" size="sm" :loading="acting" @click="askFlow('removeRow')">Bỏ khỏi bảng lương</BaseButton>
          </template>
        </template>
        <span v-else class="faint">Chỉ xem — số liệu chỉ sửa được khi kỳ lương ở trạng thái nháp và bạn có quyền lập bảng lương.</span>
      </template>
    </DetailDrawer>

    <AddPeopleModal v-if="addOpen && d" :period-id="periodId" :existing="d.rows.map((r) => r.user_id)" @close="addOpen = false" @done="afterExtra" />
    <ImportModal v-if="importOpen" :period-id="periodId" @close="importOpen = false" @done="afterExtra" />
    <PeriodModals v-if="extraMode && d" :mode="extraMode" :detail="d" :periods="store.periods || []" @close="extraMode = ''" @saved="afterExtra" />
    <PrintOverlay v-if="printTable || printSlips.length" :table="printTable" :slips="printSlips" @close="closePrint" />

    <!-- Xác nhận thao tác luồng -->
    <BaseModal :open="!!flow" :title="flow ? flow.title : ''" width="480px" @close="flowKind = ''">
      <template v-if="flow">
        <p class="flow-msg">{{ flow.msg }}</p>
        <div v-if="flow.field" class="field-group" style="margin: 14px 0 0">
          <label for="pr-flow-text">{{ flow.field.label }}</label>
          <NInput
            v-model:value="flowText"
            type="textarea"
            maxlength="2000"
            :autosize="{ minRows: 3, maxRows: 6 }"
            :input-props="{ id: 'pr-flow-text', required: !!flow.field.required }"
          />
        </div>
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="flowKind = ''">Đóng</BaseButton>
        <BaseButton :variant="flow ? flow.variant || 'accent' : 'accent'" :loading="acting" @click="confirmFlow">{{ flow ? flow.ok : 'Xác nhận' }}</BaseButton>
      </template>
    </BaseModal>

    <!-- Sửa hằng số của kỳ -->
    <BaseModal :open="constOpen" title="Sửa hằng số của kỳ lương" @close="constOpen = false">
      <form id="pr-const-form" @submit.prevent="saveConstants">
        <p class="faint" style="margin: 0 0 12px">Chỉ áp dụng cho kỳ lương này; toàn bộ bảng lương sẽ được tính lại. Tỷ lệ nhập dạng thập phân (8% nhập 0,08).</p>
        <div v-if="constError" class="error-banner" role="alert" style="margin-bottom: 12px"><span>{{ constError }}</span></div>
        <div v-for="c in d ? d.def.constants : []" :key="c.code" class="field-group">
          <label :for="`pr-const-${c.code}`">{{ c.name }} ({{ c.code }})</label>
          <NInput v-model:value="constDraft[c.code]" :input-props="{ id: `pr-const-${c.code}`, inputmode: 'decimal', required: true }" />
          <span v-if="c.note" class="faint">{{ c.note }}</span>
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="constOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="pr-const-form" :loading="constSaving">Lưu và tính lại</BaseButton>
      </template>
    </BaseModal>

    <!-- Theo dõi xác nhận phiếu lương -->
    <BaseModal :open="acksOpen" title="Theo dõi xác nhận phiếu lương" width="720px" @close="acksOpen = false">
      <StateBlock :loading="acksLoading" :error="acksError" label="Không tải được tình hình xác nhận" :skeleton-count="3" @retry="openAcks">
        <template v-if="acks">
          <div class="chip-row" style="margin-bottom: 12px">
            <StatusChip tone="done">Đã xác nhận {{ acks.confirmed }} / {{ acks.total }}</StatusChip>
            <StatusChip tone="info">Đã xem {{ acks.viewed }}</StatusChip>
            <StatusChip tone="accent">Tỷ lệ xác nhận {{ fmtVal(acks.rate, 'number') }}%</StatusChip>
            <span v-if="acks.last_remind_at" class="faint">Nhắc gần nhất: {{ fmtDateTime(acks.last_remind_at) }}</span>
          </div>
          <NSelect v-model:value="ackFilter" :options="ACK_FILTERS" aria-label="Lọc theo tình trạng xác nhận" class="filter-sel" style="margin-bottom: 10px" />
          <div class="table-wrap">
            <table class="mini-table">
              <thead>
                <tr><th>Họ và tên</th><th>Phòng</th><th>Đã xem</th><th>Đã xác nhận</th><th>Thắc mắc</th></tr>
              </thead>
              <tbody>
                <tr v-for="a in ackRows" :key="a.user_id">
                  <td><strong>{{ a.full_name }}</strong><div v-if="a.confirm_note" class="faint">{{ a.confirm_note }}</div></td>
                  <td>{{ a.department_name || '—' }}</td>
                  <td class="tabular">{{ fmtDateTime(a.viewed_at) }}</td>
                  <td class="tabular">{{ fmtDateTime(a.confirmed_at) }}</td>
                  <td>
                    <StatusChip v-if="a.inquiry_status" :tone="statusTone(INQUIRY_STATUS, a.inquiry_status)">{{ INQUIRY_SHORT[a.inquiry_status] || a.inquiry_status }}</StatusChip>
                    <template v-else>—</template>
                  </td>
                </tr>
                <tr v-if="!ackRows.length"><td colspan="5" class="faint">Không có người nào trong nhóm này.</td></tr>
              </tbody>
            </table>
          </div>
        </template>
      </StateBlock>
      <template #footer>
        <BaseButton variant="ghost" @click="acksOpen = false">Đóng</BaseButton>
        <BaseButton v-if="can.remind" :loading="acting" @click="askFlow('remind')">
          <AppIcon name="bell" :size="15" />
          <span>Nhắc người chưa xác nhận</span>
        </BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, inject, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NDropdown, NInput, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateBlock from './StateBlock.vue';
import AddPeopleModal from './AddPeopleModal.vue';
import ImportModal from './ImportModal.vue';
import PeriodModals from './PeriodModals.vue';
import PrintOverlay from './PrintOverlay.vue';
import { PAYROLL_STORE, usePayroll } from './payrollApi';
import {
  GROUPS, INQUIRY_STATUS, KIND_LABEL, PERIOD_STATUS, ROLE_LABEL,
  cellValue, editText, errInfo, fmtDate, fmtDateTime, fmtVal, groupLabel, isBlank, monthLabel, openDownload, statusLabel, statusTone
} from './payrollUtil';

const props = defineProps({
  periodId: { type: Number, required: true }
});
const emit = defineEmits(['back', 'changed', 'removed', 'open']);

const pr = usePayroll();
const store = inject(PAYROLL_STORE);

const INQUIRY_SHORT = { open: 'Chờ trả lời', answered: 'Đã trả lời', closed: 'Đã đóng' };
const NO_CAN = {};

const d = ref(null);
const loading = ref(false);
const error = ref(null);
const acting = ref(false);

const p = computed(() => d.value?.period || {});
const can = computed(() => d.value?.can || NO_CAN);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    d.value = await pr.get(`/periods/${props.periodId}`);
  } catch (e) {
    error.value = errInfo(e);
    d.value = null;
  } finally {
    loading.value = false;
  }
}

// ── Bảng ────────────────────────────────────────────────────────────────────
const rowSearch = ref('');
const groupFilter = ref('all');
const hasKeys = (o) => !!o && Object.keys(o).length > 0;

const groupOptions = computed(() => {
  const present = new Set((d.value?.def?.columns || []).map((c) => c.grp));
  return [{ label: 'Mọi nhóm cột', value: 'all' }, ...GROUPS.filter(([g]) => present.has(g)).map(([value, label]) => ({ label, value }))];
});
const visibleCols = computed(() => (d.value?.def?.columns || []).filter((c) => groupFilter.value === 'all' || c.grp === groupFilter.value));
const deptFilter = ref('all');
const onlyErrors = ref(false);
const onlyMissing = ref(false);
const deptKey = (id) => id ?? 'none';
const deptOptions = computed(() => [
  { label: 'Mọi phòng', value: 'all' },
  ...(d.value?.totals?.departments || []).map((x) => ({ label: x.department_name || 'Chưa xếp phòng', value: deptKey(x.department_id) }))
]);
const filtering = computed(() => !!rowSearch.value.trim() || onlyErrors.value || onlyMissing.value);
const rowsFiltered = computed(() => {
  const q = rowSearch.value.trim().toLowerCase();
  return (d.value?.rows || []).filter((r) => {
    if (deptFilter.value !== 'all' && deptKey(r.department_id) !== deptFilter.value) return false;
    if (onlyErrors.value && !hasKeys(r.errors)) return false;
    if (onlyMissing.value && !hasKeys(r.warnings)) return false;
    return !q || `${r.full_name || ''} ${r.username || ''} ${r.title || ''} ${r.department_name || ''}`.toLowerCase().includes(q);
  });
});
const sections = computed(() => {
  const depts = d.value?.totals?.departments || [];
  if (filtering.value || depts.length <= 1) return [{ key: 'all', name: '', rows: rowsFiltered.value, subtotal: null }];
  return depts
    .filter((dep) => deptFilter.value === 'all' || deptKey(dep.department_id) === deptFilter.value)
    .map((dep, i) => ({
      key: `d${dep.department_id ?? 'none'}-${i}`,
      name: dep.department_name,
      rows: rowsFiltered.value.filter((r) => (r.department_id ?? null) === (dep.department_id ?? null)),
      subtotal: dep
    }));
});
const flatRows = computed(() => sections.value.flatMap((x) => x.rows));
const stt = computed(() => Object.fromEntries(flatRows.value.map((r, i) => [r.id, i + 1])));
const groupSpans = computed(() => {
  const out = [];
  for (const c of visibleCols.value) {
    const last = out[out.length - 1];
    if (last && last.grp === c.grp) last.n += 1;
    else out.push({ grp: c.grp, n: 1, label: groupLabel(c.grp) });
  }
  return out;
});
const STEPS = ['draft', 'pending', 'approved', 'sent'];
// Trễ hạn: đã duyệt nhưng duyệt sau hạn, hoặc còn chờ duyệt mà đã qua hạn.
// So sánh chuỗi khi đã có mốc duyệt — cùng dạng "YYYY-MM-DD HH:MM:SS" nên so chuỗi là đúng
// thứ tự, và KHÔNG đổi múi giờ (giống `isLate` bên phân hệ Đề xuất).
const treHan = computed(() => {
  const h = p.value.due_at;
  if (!h) return false;
  if (p.value.approved_at) return p.value.approved_at > h;
  return new Date(h.replace(' ', 'T')).getTime() < Date.now();
});
const stepIndex = computed(() => STEPS.indexOf(p.value.status));
const errorRowCount = computed(() => (d.value?.rows || []).filter((r) => hasKeys(r.errors)).length);
const missingRowCount = computed(() => (d.value?.rows || []).filter((r) => hasKeys(r.warnings)).length);
const syncWarnings = computed(() => (Array.isArray(d.value?.sync?.warnings) ? d.value.sync.warnings : []));

function sumText(sums, c) {
  // Backend chỉ cộng cột tiền và cột số; cột không có tổng → để trống, tổng vắng mặt → "—".
  if (c.kind !== 'money' && c.kind !== 'number') return '';
  return fmtVal(sums ? sums[c.code] : null, c.kind);
}
function colTitle(c) {
  const parts = [`${c.code} · ${KIND_LABEL[c.kind] || c.kind} · ${groupLabel(c.grp)}`];
  if (c.role) parts.push(`Vai trò: ${ROLE_LABEL[c.role] || c.role}`);
  parts.push(c.source ? 'Lấy từ dữ liệu hệ thống' : c.formula ? `Công thức: ${c.formula}` : 'Nhập tay');
  return parts.join('\n');
}
function cellTitle(r, c) {
  return (r.errors && r.errors[c.code]) || (r.warnings && r.warnings[c.code]) || undefined;
}

// ── Ngăn chi tiết một dòng ─────────────────────────────────────────────────
const rowId = ref(null);
const editing = ref(false);
const saving = ref(false);
const saveError = ref('');
const draft = reactive({});
let baseline = {};

const curRow = computed(() => (rowId.value === null ? null : (d.value?.rows || []).find((r) => r.id === rowId.value) || null));
const netCol = computed(() => {
  const code = d.value?.roles?.net;
  return code ? (d.value?.def?.columns || []).find((c) => c.code === code) || null : null;
});
const rowGroups = computed(() => {
  const cols = d.value?.def?.columns || [];
  const known = GROUPS.map(([grp, label]) => ({ grp, label, cols: cols.filter((c) => c.grp === grp) }));
  const other = cols.filter((c) => !GROUPS.some(([g]) => g === c.grp));
  if (other.length) known.push({ grp: 'other', label: 'Khác', cols: other });
  return known.filter((g) => g.cols.length);
});

function openRow(r) {
  rowId.value = r.id;
  editing.value = false;
  saveError.value = '';
}
function closeRow() {
  if (saving.value) return;
  rowId.value = null;
  editing.value = false;
  saveError.value = '';
}
function resetDraft() {
  Object.keys(draft).forEach((k) => delete draft[k]);
  baseline = {};
  for (const c of d.value?.def?.columns || []) {
    if (c.formula) continue;
    const t = editText(cellValue(curRow.value, c));
    draft[c.code] = t;
    baseline[c.code] = t;
  }
}
function startEdit() {
  if (pr.blockedInPreview()) return;
  resetDraft();
  saveError.value = '';
  editing.value = true;
}
function cancelEdit() {
  editing.value = false;
  saveError.value = '';
}
async function saveRow() {
  const row = curRow.value;
  if (!row) return;
  const changed = Object.keys(draft).filter((code) => (draft[code] ?? '').trim() !== (baseline[code] ?? '').trim());
  if (!changed.length) {
    editing.value = false;
    return;
  }
  saving.value = true;
  saveError.value = '';
  let saved = 0;
  try {
    for (const code of changed) {
      const text = (draft[code] ?? '').trim();
      const res = await pr.put(`/periods/${props.periodId}/rows/${row.id}`, { code, value: text === '' ? null : text });
      saved += 1;
      baseline[code] = text;
      if (res?.row) {
        const i = d.value.rows.findIndex((x) => x.id === row.id);
        if (i >= 0) d.value.rows[i] = res.row;
      }
      if (res?.totals) d.value.totals = res.totals;
    }
    editing.value = false;
    pr.toast.push(`Đã lưu ${saved} ô và tính lại bảng lương`, 'ok');
  } catch (e) {
    // Lỗi có thể nhắc lại nội dung vừa nhập → hiển thị trong ngăn, không đưa vào toast.
    saveError.value = e?.message || 'Không lưu được số liệu';
    pr.toast.push(saved ? `Đã lưu ${saved} ô, một ô chưa lưu được — xem lỗi trong ngăn chi tiết` : 'Chưa lưu được — xem lỗi trong ngăn chi tiết', 'danger');
  } finally {
    saving.value = false;
    if (saved) emit('changed');
  }
}

// ── Sửa trực tiếp trên lưới (mỗi lần chỉ gửi đúng một ô { code, value }) ──
const gridRef = ref(null);
const editCell = ref(null);
const editValue = ref('');
const pending = reactive({});
const savingCount = ref(0);
const gridErrors = ref([]);
let saveChain = Promise.resolve();

const canType = (c) => !!can.value.edit && !c.formula;
const pendingKey = (r, c) => `${r.id}:${c.code}`;
const isEditing = (r, c) => editCell.value === pendingKey(r, c);
const currentText = (r, c) => {
  const k = pendingKey(r, c);
  return k in pending ? pending[k] : editText(cellValue(r, c));
};

function startCell(r, c, initial) {
  if (!canType(c) || pr.blockedInPreview()) return;
  editValue.value = initial ?? currentText(r, c);
  editCell.value = pendingKey(r, c);
  nextTick(() => {
    const el = gridRef.value?.querySelector('input.pr-input');
    el?.focus();
    if (initial === undefined) el?.select();
  });
}
function focusCell(r, c) {
  nextTick(() => gridRef.value?.querySelector(`td[data-cell="${pendingKey(r, c)}"]`)?.focus());
}
function commit(r, c) {
  if (!isEditing(r, c)) return;
  const text = String(editValue.value ?? '').trim();
  editCell.value = null;
  if (text !== currentText(r, c).trim()) queueSave(r, c, text);
}
function queueSave(r, c, text) {
  const k = pendingKey(r, c);
  const periodId = props.periodId;
  pending[k] = text;
  savingCount.value += 1;
  // Nối tiếp: máy chủ đọc-tính-ghi cả dòng nên không gửi hai ô cùng lúc.
  saveChain = saveChain.then(async () => {
    try {
      const res = await pr.put(`/periods/${periodId}/rows/${r.id}`, { code: c.code, value: text === '' ? null : text });
      if (res?.row && d.value) {
        const i = d.value.rows.findIndex((x) => x.id === r.id);
        if (i >= 0) d.value.rows[i] = res.row;
      }
      if (res?.totals && d.value) d.value.totals = res.totals;
    } catch (e) {
      // Lỗi có thể nhắc lại nội dung vừa nhập → hiện tại chỗ, không đưa vào toast.
      gridErrors.value = [...gridErrors.value, `Chưa lưu được ô "${c.name}" của ${r.full_name}: ${e?.message || 'lỗi kết nối'}`];
    } finally {
      if (pending[k] === text) delete pending[k];
      savingCount.value -= 1;
      if (!savingCount.value) emit('changed');
    }
  });
}
function onCellClick(e, r, c) {
  if (!canType(c)) return;
  e.stopPropagation();
  if (!isEditing(r, c)) startCell(r, c);
}
function onCellKey(e, r, c) {
  if (!canType(c) || isEditing(r, c)) return;
  if (e.key === 'Enter' || e.key === 'F2') {
    e.preventDefault();
    e.stopPropagation();
    startCell(r, c);
  } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    startCell(r, c, e.key);
  }
}
function onInputKey(e, r, c) {
  e.stopPropagation();
  if (e.key === 'Escape') {
    e.preventDefault();
    editCell.value = null;
    focusCell(r, c);
    return;
  }
  if (e.key !== 'Enter' && e.key !== 'Tab') return;
  if (e.isComposing) return;
  e.preventDefault();
  const rows = flatRows.value;
  const ri = rows.findIndex((x) => x.id === r.id);
  let target = null;
  if (e.key === 'Enter') {
    if (rows[ri + 1]) target = [rows[ri + 1], c];
  } else {
    const cols = visibleCols.value.filter((x) => !x.formula);
    let ci = cols.findIndex((x) => x.code === c.code) + (e.shiftKey ? -1 : 1);
    let row = ri;
    if (ci >= cols.length) { ci = 0; row += 1; }
    if (ci < 0) { ci = cols.length - 1; row -= 1; }
    if (rows[row]) target = [rows[row], cols[ci]];
  }
  commit(r, c);
  if (target) startCell(target[0], target[1]);
  else focusCell(r, c);
}

// ── Thao tác luồng (có xác nhận) ───────────────────────────────────────────
const flowKind = ref('');
const flowText = ref('');

const FLOWS = computed(() => {
  const n = d.value?.rows?.length ?? 0;
  const id = props.periodId;
  const row = curRow.value;
  return {
    submit: {
      title: 'Trình duyệt bảng lương', ok: 'Trình duyệt', call: () => pr.post(`/periods/${id}/submit`),
      msg: 'Bảng lương sẽ chuyển sang chờ duyệt và khóa sửa số liệu cho đến khi được rút lại hoặc trả lại. Người có quyền duyệt sẽ nhận thông báo.',
      done: () => 'Đã trình duyệt bảng lương'
    },
    withdraw: {
      title: 'Rút lại bảng lương', ok: 'Rút lại', call: () => pr.post(`/periods/${id}/withdraw`),
      msg: 'Bảng lương trở về trạng thái nháp để chỉnh sửa, sau đó cần trình duyệt lại.',
      done: () => 'Đã rút lại bảng lương'
    },
    approve: {
      title: 'Duyệt bảng lương', ok: 'Duyệt bảng lương', variant: 'ok', field: { key: 'note', label: 'Ý kiến (không bắt buộc)' },
      call: (text) => pr.post(`/periods/${id}/approve`, text ? { note: text } : {}),
      msg: `Duyệt bảng lương của ${n} người. Sau khi duyệt, số liệu bị khóa; muốn sửa phải mở lại kỳ lương (có ghi nhật ký và thông báo).`,
      done: () => 'Đã duyệt bảng lương'
    },
    return: {
      title: 'Trả lại bảng lương', ok: 'Trả lại', variant: 'warn', field: { key: 'reason', label: 'Lý do, nội dung cần chỉnh sửa *', required: true },
      call: (text) => pr.post(`/periods/${id}/return`, { reason: text }),
      msg: 'Bảng lương trở về trạng thái nháp và người lập sẽ nhận thông báo kèm lý do.',
      done: () => 'Đã trả lại bảng lương'
    },
    send: {
      title: 'Gửi phiếu lương', ok: 'Gửi phiếu lương', call: () => pr.post(`/periods/${id}/send`),
      msg: `Gửi phiếu lương cho ${n} người trong bảng. Mỗi người nhận thông báo và chỉ xem được phiếu của chính mình. Thông báo đã gửi không thu hồi được.`,
      done: (res) => (isBlank(res?.recipients) ? 'Đã gửi phiếu lương' : `Đã gửi phiếu lương cho ${res.recipients} người`)
    },
    reopen: {
      title: 'Mở lại bảng lương', ok: 'Mở lại', variant: 'warn', field: { key: 'reason', label: 'Lý do mở lại *', required: true },
      call: (text) => pr.post(`/periods/${id}/reopen`, { reason: text }),
      msg: p.value.status === 'sent'
        ? 'Bảng lương trở về nháp. Người lao động tạm thời không xem được phiếu cho đến khi gửi lại, và phải xác nhận lại sau khi gửi lại.'
        : 'Bảng lương trở về nháp; cần trình và duyệt lại trước khi gửi phiếu.',
      done: () => 'Đã mở lại bảng lương'
    },
    remove: {
      title: 'Xóa kỳ lương', ok: 'Xóa kỳ lương', variant: 'danger', call: () => pr.del(`/periods/${id}`),
      msg: `Xóa kỳ lương nháp "${p.value.name || ''}" cùng toàn bộ dòng số liệu của ${n} người. Thao tác không hoàn tác được.`,
      done: () => 'Đã xóa kỳ lương', after: 'removed'
    },
    refresh: {
      title: 'Cập nhật theo mẫu', ok: 'Cập nhật và tính lại', call: () => pr.post(`/periods/${id}/refresh`),
      msg: 'Lấy lại cột và hằng số từ mẫu bảng lương gốc rồi tính lại toàn bộ. Hằng số đã sửa riêng cho kỳ này sẽ bị thay bằng giá trị của mẫu.',
      done: () => 'Đã cập nhật kỳ lương theo mẫu'
    },
    remind: {
      title: 'Nhắc xác nhận phiếu lương', ok: 'Gửi nhắc', call: () => pr.post(`/periods/${id}/remind`),
      msg: 'Gửi thông báo nhắc đến những người chưa xác nhận đã nhận phiếu lương (tối đa một lần mỗi 30 phút).',
      done: (res) => (isBlank(res?.recipients) ? 'Đã gửi nhắc xác nhận' : `Đã nhắc ${res.recipients} người`)
    },
    removeRow: {
      title: 'Bỏ khỏi bảng lương', ok: 'Bỏ khỏi bảng', variant: 'danger', call: () => pr.del(`/periods/${id}/rows/${row?.id}`),
      msg: `Bỏ ${row?.full_name || 'người này'} khỏi bảng lương kỳ này. Số liệu đã nhập của dòng sẽ mất.`,
      done: () => 'Đã bỏ một người khỏi bảng lương', after: 'closeRow'
    },
    // Không cần xác nhận (dễ hoàn tác / không gửi thông báo)
    addAll: {
      call: () => pr.post(`/periods/${id}/rows`, { all: true }),
      done: (res) => (Number(res?.added) > 0 ? `Đã thêm ${res.added} người vào bảng lương` : 'Không có nhân sự mới để thêm')
    },
    sync: {
      call: () => pr.post(`/periods/${id}/sync`),
      done: (res) => (Number(res?.missing_rows) > 0 ? `Đã lấy dữ liệu nguồn — còn ${res.missing_rows} dòng thiếu dữ liệu` : 'Đã lấy dữ liệu nguồn và tính lại')
    }
  };
});
const flow = computed(() => (flowKind.value ? FLOWS.value[flowKind.value] : null));

function askFlow(kind) {
  if (pr.blockedInPreview()) return;
  flowText.value = '';
  flowKind.value = kind;
}
async function confirmFlow() {
  const f = flow.value;
  if (!f) return;
  const text = (flowText.value || '').trim();
  if (f.field?.required && !text) {
    pr.toast.push('Vui lòng nhập lý do.', 'danger');
    return;
  }
  const kind = flowKind.value;
  const ok = await runFlow(kind, text);
  if (ok) flowKind.value = '';
}
async function runFlow(kind, text = '') {
  if (pr.blockedInPreview()) return false;
  const f = FLOWS.value[kind];
  if (!f || acting.value) return false;
  acting.value = true;
  try {
    await saveChain; // đợi các ô đang lưu xong rồi mới trình / duyệt / tải lại
    const res = await f.call(text);
    pr.toast.push(f.done(res), 'ok');
    if (f.after === 'removed') {
      emit('removed');
      return true;
    }
    if (f.after === 'closeRow') rowId.value = null;
    emit('changed');
    await load();
    if (kind === 'remind' && acksOpen.value) openAcks();
    return true;
  } catch (e) {
    pr.toast.push(e?.message || 'Thao tác không thành công', 'danger');
    return false;
  } finally {
    acting.value = false;
  }
}

// ── Công cụ + xuất tệp ─────────────────────────────────────────────────────
const toolOptions = computed(() => {
  const o = [];
  if (can.value.edit) o.push({ label: 'Thêm từng người', key: 'addPeople' });
  if (can.value.edit) o.push({ label: 'Thêm toàn bộ nhân sự đang làm việc', key: 'addAll' });
  if (can.value.edit && d.value?.def?.constants?.length) o.push({ label: 'Sửa hằng số của kỳ', key: 'constants' });
  if (can.value.sync && d.value?.has_sources) o.push({ label: 'Lấy dữ liệu nguồn (nhân sự, chấm công, ứng lương)', key: 'sync' });
  if (can.value.edit) o.push({ label: 'Cập nhật cột và hằng số theo mẫu', key: 'refresh' });
  if (can.value.edit) o.push({ label: 'Nhập số liệu từ Excel / CSV', key: 'import' });
  if (can.value.edit) o.push({ label: 'Sửa tên, ghi chú kỳ lương', key: 'meta' });
  if (can.value.edit && p.value.kind === 'summary') o.push({ label: 'Chọn kỳ nguồn', key: 'sources' });
  return o;
});
function onTool(key) {
  if (key === 'addPeople') openAddPeople();
  else if (key === 'import') importOpen.value = true;
  else if (key === 'meta' || key === 'sources') extraMode.value = key;
  else if (key === 'constants') openConstants();
  else if (key === 'refresh') askFlow('refresh');
  else runFlow(key);
}

const exportOptions = computed(() => {
  const o = [
    { label: 'Bảng lương (Excel .xlsx)', key: 'xlsx' },
    { label: 'Bảng lương (CSV)', key: 'csv' },
    { label: 'In bảng lương', key: 'print' },
    { label: 'In phiếu lương hàng loạt', key: 'slips' }
  ];
  if (can.value.edit) o.push({ label: 'Tệp mẫu nhập số liệu (CSV)', key: 'input' });
  if (can.value.bank) o.push({ label: 'Tệp chuyển khoản ngân hàng (.xlsx)', key: 'bank' });
  return o;
});
async function onExport(key) {
  if (pr.blockedInPreview()) return;
  const id = props.periodId;
  if (key === 'xlsx') openDownload(`/periods/${id}/export?format=xlsx`);
  else if (key === 'csv') openDownload(`/periods/${id}/export`);
  else if (key === 'input') openDownload(`/periods/${id}/export?kind=input`);
  else if (key === 'bank') extraMode.value = 'bank';
  else if (key === 'print' || key === 'slips') await openPrint(key);
}

const addOpen = ref(false);
function openAddPeople() {
  if (pr.blockedInPreview()) return;
  addOpen.value = true;
}

// ── Nhập, sửa thông tin, in ────────────────────────────────────────────────
const importOpen = ref(false);
const extraMode = ref('');
const printTable = ref(null);
const printSlips = ref([]);
function closePrint() {
  printTable.value = null;
  printSlips.value = [];
}
async function loadPrint(fn) {
  try {
    await fn();
  } catch (e) {
    pr.toast.push(e?.message || 'Không lập được bản in', 'danger');
  }
}
const openPrint = (key) => loadPrint(async () => {
  if (key === 'print') printTable.value = await pr.get(`/periods/${props.periodId}/print`);
  else printSlips.value = (await pr.get(`/periods/${props.periodId}/slips-all`))?.slips || [];
});
const printOne = () => loadPrint(async () => {
  const userId = curRow.value.user_id;
  const slip = await pr.get(`/periods/${props.periodId}/slips/${userId}`);
  rowId.value = null;
  printSlips.value = [slip];
});
async function afterExtra() {
  importOpen.value = false;
  addOpen.value = false;
  extraMode.value = '';
  emit('changed');
  await load();
}
// ── Hằng số của kỳ ─────────────────────────────────────────────────────────
const constOpen = ref(false);
const constSaving = ref(false);
const constError = ref('');
const constDraft = reactive({});
let constBase = {};

function openConstants() {
  if (pr.blockedInPreview()) return;
  Object.keys(constDraft).forEach((k) => delete constDraft[k]);
  constBase = {};
  for (const c of d.value?.def?.constants || []) {
    constDraft[c.code] = editText(c.value);
    constBase[c.code] = constDraft[c.code];
  }
  constError.value = '';
  constOpen.value = true;
}
async function saveConstants() {
  const values = {};
  for (const code of Object.keys(constDraft)) {
    const t = (constDraft[code] ?? '').trim();
    if (t !== constBase[code]) values[code] = t;
  }
  if (!Object.keys(values).length) {
    constOpen.value = false;
    return;
  }
  constSaving.value = true;
  constError.value = '';
  try {
    const res = await pr.put(`/periods/${props.periodId}/constants`, { values });
    pr.toast.push(`Đã sửa ${res?.changed ?? Object.keys(values).length} hằng số và tính lại bảng lương`, 'ok');
    constOpen.value = false;
    emit('changed');
    await load();
  } catch (e) {
    constError.value = e?.message || 'Không lưu được hằng số';
  } finally {
    constSaving.value = false;
  }
}

// ── Theo dõi xác nhận ──────────────────────────────────────────────────────
const acksOpen = ref(false);
const acksLoading = ref(false);
const acksError = ref(null);
const acks = ref(null);
const ackFilter = ref('all');
const ACK_FILTERS = [
  { label: 'Tất cả', value: 'all' },
  { label: 'Chưa xem', value: 'unseen' },
  { label: 'Đã xem, chưa xác nhận', value: 'seen' },
  { label: 'Đã xác nhận', value: 'confirmed' }
];
const ackRows = computed(() => (acks.value?.rows || []).filter((a) => {
  if (ackFilter.value === 'unseen') return !a.viewed_at && !a.confirmed_at;
  if (ackFilter.value === 'seen') return !!a.viewed_at && !a.confirmed_at;
  if (ackFilter.value === 'confirmed') return !!a.confirmed_at;
  return true;
}));

async function openAcks() {
  acksOpen.value = true;
  acksLoading.value = true;
  acksError.value = null;
  try {
    acks.value = await pr.get(`/periods/${props.periodId}/acks`);
  } catch (e) {
    acksError.value = errInfo(e);
    acks.value = null;
  } finally {
    acksLoading.value = false;
  }
}

// ── Nhật ký ─────────────────────────────────────────────────────────────────
const LOG_PAGE = 8;
const logsAll = ref(false);
const shownLogs = computed(() => (logsAll.value ? d.value.logs : d.value.logs.slice(0, LOG_PAGE)));

watch(() => store.tick, load);
onMounted(load);
</script>

<style scoped>
.pd-back { margin-bottom: 10px; }
.flip { transform: rotate(180deg); }
.pd-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.pd-title { min-width: 0; flex: 1 1 320px; }
.pd-title h2 { font-size: 18px; font-weight: 700; letter-spacing: -0.01em; color: var(--ink); margin: 0 0 8px; }
.pd-note { margin: 8px 0 0; font-size: 13.5px; color: var(--ink-soft); }
.pd-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.chip-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pd-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px 18px;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}
.meta-item { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.meta-k { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); }
.meta-v { font-size: 13.5px; font-weight: 600; color: var(--ink); }
.pd-synced {
  margin: 0 0 12px;
  font-size: 12.5px;
}
.pd-banner { margin-top: 14px; font-size: 13.5px; }
.warn-banner {
  padding: 13px 16px;
  border-radius: var(--r);
  border: 1px solid var(--warn-border);
  border-left: 4px solid var(--warn);
  background: var(--warn-soft);
  color: var(--warn);
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.warn-banner .faint { color: inherit; opacity: 0.85; }
.pd-tools { margin-top: 16px; }
.filter-sel { width: 180px; }

/* Bảng lương rộng: cuộn ngang/dọc TRONG khung, cột tên và dòng tiêu đề/tổng cộng bám dính */
.pr-wrap {
  overflow: auto;
  max-height: min(68vh, 760px);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  box-shadow: var(--sh-1);
}
.pr-wrap:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pr-table { border-collapse: separate; border-spacing: 0; min-width: 100%; width: max-content; font-size: 13px; }
.pr-table th, .pr-table td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--border);
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  color: var(--ink);
  background: var(--surface);
}
.pr-table thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--surface-2);
  font-size: 11.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ink-soft);
  white-space: normal;
  min-width: 104px;
  max-width: 168px;
  vertical-align: bottom;
  border-bottom: 1px solid var(--border-strong);
}
.pr-table thead .pr-h1 > .pr-grp { height: 32px; padding-top: 0; padding-bottom: 0; vertical-align: middle; text-align: center; white-space: nowrap; border-left: 1px solid var(--border); }
.pr-table thead .pr-h2 > th { top: 32px; }
.col-tag { display: block; font-size: 10.5px; font-weight: 500; text-transform: none; color: var(--ink-faint); }
.pr-table .pr-stt { position: sticky; left: 0; z-index: 1; width: 46px; min-width: 46px; max-width: 46px; text-align: center; padding-left: 4px; padding-right: 4px; }
.pr-table thead .pr-stt { z-index: 3; }
.pr-table tbody td.is-sys { background: var(--accent-soft); }
.pr-table tbody td.is-calc:not(.is-sys) { background: var(--surface-2); }
.pr-table td.is-edit { cursor: text; }
.pr-table td.is-edit:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.pr-input { width: 110px; font: inherit; text-align: right; padding: 3px 6px; border: 1px solid var(--accent); border-radius: var(--r-xs); background: var(--surface); color: var(--ink); }
.pr-input.is-text { width: 100%; min-width: 150px; text-align: left; }
.pd-steps { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 14px 0 0; padding: 0; }
.pd-steps li { display: flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; border: 1px solid var(--border); font-size: 12.5px; color: var(--ink-faint); }
.pd-steps li.done { color: var(--ink); background: var(--surface-2); }
.pd-steps li.current { color: var(--accent-strong); background: var(--accent-soft); border-color: var(--accent); font-weight: 700; }
.pd-lock { display: flex; align-items: center; gap: 6px; margin: 8px 0 0; font-size: 13px; color: var(--ink-soft); }
.pd-sources { margin-top: 14px; }
.src-list { display: flex; flex-direction: column; }
.src-item { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 8px 4px; border: 0; border-bottom: 1px solid var(--border); background: none; text-align: left; cursor: pointer; font: inherit; color: var(--ink); }
.src-item:hover { background: var(--row-hover); }
.src-name { flex: 1; min-width: 160px; font-weight: 600; color: var(--accent-strong); }
.pd-taxline { margin: 10px 0 0; }
.pr-table thead th.is-calc { color: var(--accent-strong); }
.pr-table .is-text { text-align: left; white-space: normal; min-width: 160px; max-width: 260px; }
.pr-table .pr-name {
  position: sticky;
  left: 46px;
  z-index: 1;
  text-align: left;
  font-weight: 400;
  min-width: 200px;
  max-width: 260px;
  white-space: normal;
  border-right: 1px solid var(--border);
}
.pr-table thead .pr-name { z-index: 3; }
.cell-primary { font-weight: 600; color: var(--ink); }
.pr-row { cursor: pointer; }
.pr-row:hover > *, .pr-row:focus-visible > * { background: var(--row-hover); }
.pr-row:focus-visible { outline: none; }
.pr-row:focus-visible > .pr-name { box-shadow: inset 3px 0 0 var(--accent); }
.pr-row.selected > * { background: var(--row-selected); }
.pr-row.has-error > .pr-name { box-shadow: inset 3px 0 0 var(--danger); }
.cell-err { color: var(--danger) !important; font-weight: 600; }
.cell-warn { background: var(--warn-soft) !important; color: var(--warn) !important; }
.pr-dept > * { background: var(--surface-2); font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-soft); padding-top: 7px; padding-bottom: 7px; }
.pr-dept > .pr-name { font-weight: 700; }
.pr-sub > * { background: var(--surface-2); font-weight: 600; }
.pr-sub > .pr-name { font-weight: 600; }
.pr-total > * {
  position: sticky;
  bottom: 0;
  z-index: 2;
  background: var(--surface-3);
  font-weight: 700;
  border-top: 1px solid var(--border-strong);
  border-bottom: 0;
}
.pr-total > .pr-name { z-index: 3; font-weight: 700; }
.pr-none { text-align: center !important; color: var(--ink-faint) !important; padding: 22px 12px !important; }
.pd-hint { margin: 8px 2px 0; }

.pd-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 18px; }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.sec-h { font-size: 15.5px; font-weight: 700; margin: 0; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; align-items: baseline; }
.kv:last-child { border-bottom: 0; }
.kv-k { flex: 1; min-width: 0; color: var(--ink); display: flex; flex-direction: column; gap: 2px; }
.kv-v { flex-shrink: 0; font-weight: 600; color: var(--ink); }

.hist-list { display: flex; flex-direction: column; gap: 14px; position: relative; padding-left: 16px; }
.hist-list::before { content: ''; position: absolute; left: 5px; top: 6px; bottom: 6px; width: 1.5px; background: var(--border-strong); }
.hist-row { position: relative; display: flex; align-items: flex-start; gap: 10px; }
.hist-dot { position: absolute; left: -15px; top: 5px; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); border: 2px solid var(--surface); box-shadow: 0 0 0 1px var(--accent); }
.hist-content { flex: 1; min-width: 0; }
.hist-actor { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; color: var(--ink); flex-wrap: wrap; }
.hist-note { margin-top: 2px; font-size: 12.5px; color: var(--ink-soft); overflow-wrap: anywhere; }

/* Ngăn chi tiết phiếu lương */
.drawer-h { font-size: 17px; font-weight: 700; margin: 0; }
.net-box {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--r-sm);
  background: var(--accent-soft);
  color: var(--accent-strong);
  margin-bottom: 16px;
  font-size: 13.5px;
  font-weight: 600;
}
.net-box strong { font-size: 20px; letter-spacing: -0.02em; }
.slip-group { margin-bottom: 18px; }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 4px; }
.slip-line { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.slip-name { flex: 1; min-width: 0; color: var(--ink); }
.slip-name label { font-weight: 500; }
.slip-val { flex: 0 0 auto; max-width: 55%; text-align: right; font-weight: 600; color: var(--ink); }
.slip-val :deep(.n-input) { width: 168px; max-width: 100%; }
.val-text { font-weight: 400; white-space: pre-wrap; overflow-wrap: anywhere; }
.line-err { font-size: 12.5px; color: var(--danger); margin-top: 2px; }
.line-warn { font-size: 12.5px; color: var(--warn); margin-top: 2px; }

.flow-msg { margin: 0; color: var(--ink-soft); font-size: 13.5px; line-height: 1.55; }
.mini-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.mini-table th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-soft); padding: 8px 10px; border-bottom: 1px solid var(--border-strong); white-space: nowrap; }
.mini-table td { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; color: var(--ink); }

@media (max-width: 1023px) {
  .pd-grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .filter-sel { width: 100%; }
  .pr-table .pr-name { min-width: 148px; max-width: 170px; }
  .pd-actions { justify-content: flex-start; }
}
</style>
