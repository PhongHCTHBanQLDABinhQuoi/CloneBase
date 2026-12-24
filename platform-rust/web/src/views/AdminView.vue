<template>
  <div>
    <PageHeader
      title="Quản trị hệ thống &amp; Nền tảng"
      subtitle="Tài khoản, cơ cấu tổ chức, phân quyền RBAC, API token, webhook, cấu hình SMTP, sao lưu, báo cáo sử dụng và nhật ký"
      badge="admin"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="activeTab === 'users' && canUsersManage" @click="openUserCreate">
          <AppIcon name="plus" :size="16" />
          <span>Tạo tài khoản</span>
        </BaseButton>
        <BaseButton v-else-if="activeTab === 'roles' && canRolesManage" @click="openRoleCreate">
          <AppIcon name="plus" :size="16" />
          <span>Thêm vai trò</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tài khoản" :value="users.length" icon="users" tone="accent" :hint="`Hoạt động: ${activeUserCount}`" />
      <StatTile label="API Token" :value="tokens.length" icon="key" tone="info" hint="Đang hoạt động" />
      <StatTile label="Bản sao lưu" :value="backups.length" icon="folder" tone="ok" hint="CSDL &amp; tệp" />
      <StatTile label="Cổng Rust Axum" :value="healthOk ? 'Trực tuyến' : 'Kiểm tra'" icon="shield" :tone="healthOk ? 'ok' : 'warn'" hint="/health" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục quản trị nền tảng" />

    <!-- TAB: USERS -->
    <template v-if="activeTab === 'users'">
      <FilterBar v-model="search" placeholder="Tìm tài khoản, họ tên, mã nhân viên...">
        <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
      </FilterBar>
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách tài khoản:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="4" :height="58" />
      <EmptyState v-else-if="!filteredUsers.length" icon="users" title="Không có tài khoản hiển thị" description="Danh sách chỉ hiển thị khi có quyền admin.users.view." />
      <DataTable v-else :columns="userCols" :rows="filteredUsers" :selected-key="detail?.id ?? null" @row-click="openUserDetail">
        <template #cell-full_name="{ row }">
          <div class="cell-primary">{{ row.full_name || row.username }}</div>
          <div class="faint cell-sub mono">@{{ row.username }}{{ row.department_name ? ` · ${row.department_name}` : '' }}</div>
        </template>
        <template #cell-status="{ row }">
          <StatusChip :tone="isUserActive(row) ? 'done' : 'cancelled'">{{ isUserActive(row) ? 'Hoạt động' : 'Tạm khóa' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- TAB: ORG (DEPARTMENTS & POSITIONS) -->
    <template v-else-if="activeTab === 'org'">
      <div class="split-grid">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Phòng ban / Đơn vị ({{ departments.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Cơ cấu tổ chức nền tảng</p>
            </div>
            <BaseButton v-if="canDeptsManage" size="sm" @click="openDeptCreate">Thêm phòng ban</BaseButton>
          </div>
          <SkeletonBlock v-if="loading" :count="3" :height="48" />
          <EmptyState v-else-if="!departments.length" icon="building" title="Chưa có dữ liệu phòng ban" description="Thêm phòng ban hoặc kiểm tra dịch vụ đồng bộ danh mục." />
          <DataTable v-else :columns="deptCols" :rows="departments" :clickable="canDeptsManage" @row-click="openDeptEdit" />
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Chức danh ({{ positions.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Danh mục chức vụ &amp; cấp bậc</p>
            </div>
            <BaseButton v-if="canDeptsManage" size="sm" @click="openPosCreate">Thêm chức danh</BaseButton>
          </div>
          <SkeletonBlock v-if="loading" :count="3" :height="48" />
          <EmptyState v-else-if="!positions.length" icon="briefcase" title="Chưa có dữ liệu chức danh" description="Thêm chức danh mới cho đơn vị." />
          <DataTable v-else :columns="posCols" :rows="positions" :clickable="canDeptsManage" @row-click="openPosEdit" />
        </BaseCard>
      </div>
    </template>

    <!-- TAB: ROLES & PERMISSIONS -->
    <template v-else-if="activeTab === 'roles'">
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được phân quyền:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>
      <div class="split-grid">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Vai trò hệ thống ({{ roles.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Nhấp vai trò để xem hoặc sửa tập quyền (trừ vai trò admin)</p>
            </div>
          </div>
          <SkeletonBlock v-if="loading" :count="3" :height="52" />
          <DataTable v-else :columns="roleCols" :rows="roles" :selected-key="selectedRole?.id ?? null" @row-click="selectRole">
            <template #cell-is_system="{ value }">
              <StatusChip :tone="value ? 'info' : 'done'">{{ value ? 'Mặc định' : 'Tùy chỉnh' }}</StatusChip>
            </template>
          </DataTable>
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">{{ selectedRole ? `Quyền của vai trò: ${selectedRole.name}` : 'Danh mục quyền hạn (RBAC)' }}</h3>
              <p class="faint" style="margin: 2px 0 0">{{ selectedRole ? `Mã: ${selectedRole.code}` : `Tổng cộng ${permissions.length} quyền được đăng ký` }}</p>
            </div>
            <div v-if="selectedRole && canRolesManage" style="display: flex; gap: 8px">
              <BaseButton v-if="selectedRole.code !== 'admin'" size="sm" variant="secondary" @click="openRoleEdit(selectedRole)">Sửa tên / quyền</BaseButton>
              <BaseButton v-if="!selectedRole.is_system" size="sm" variant="danger" :loading="acting" @click="deleteRole(selectedRole)">Xóa</BaseButton>
            </div>
          </div>
          <div class="perm-list">
            <div v-for="pm in permissions" :key="pm.code" class="perm-item">
              <div style="display: flex; justify-content: space-between; gap: 8px">
                <strong class="mono" style="font-size: 12.5px">{{ pm.code }}</strong>
                <span class="faint">{{ pm.module_name || pm.module }}</span>
              </div>
              <div class="faint">{{ pm.description || pm.name }}</div>
            </div>
          </div>
        </BaseCard>
      </div>
    </template>

    <!-- TAB: API TOKENS, SERVICE ACCOUNTS, WEBHOOKS -->
    <template v-else-if="activeTab === 'api'">
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được cấu hình API:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>
      <div v-else class="stack-col">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Mã truy cập API ({{ tokens.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Giới hạn tốc độ: {{ apiRateLimit }} req/phút · Chỉ cấp cho Service Account</p>
            </div>
            <BaseButton v-if="canApiManage" size="sm" @click="openTokenCreate">Tạo API Token</BaseButton>
          </div>
          <EmptyState v-if="!tokens.length" icon="key" title="Chưa có API Token" description="Tạo tài khoản dịch vụ và cấp mã truy cập cho tích hợp ngoài." />
          <DataTable v-else :columns="tokenCols" :rows="tokens" @row-click="openTokenLogs">
            <template #cell-state="{ value }">
              <StatusChip :tone="value === 'active' ? 'done' : value === 'revoked' ? 'cancelled' : 'warn'">{{ value }}</StatusChip>
            </template>
          </DataTable>
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Tài khoản dịch vụ ({{ serviceAccounts.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Tài khoản phi tương tác gắn kèm API Token</p>
            </div>
            <BaseButton v-if="canApiManage && canUsersManage" size="sm" @click="svcModalOpen = true">Thêm Service Account</BaseButton>
          </div>
          <EmptyState v-if="!serviceAccounts.length" icon="shield" title="Chưa có tài khoản dịch vụ" description="Tạo Service Account riêng thay cho tài khoản nhân sự." />
          <DataTable v-else :columns="svcCols" :rows="serviceAccounts" :clickable="false" />
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Webhook sự kiện ({{ webhooks.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Đẩy sự kiện thời gian thực tới hệ thống ngoài</p>
            </div>
            <BaseButton v-if="canApiManage" size="sm" @click="openHookCreate">Thêm Webhook</BaseButton>
          </div>
          <EmptyState v-if="!webhooks.length" icon="zap" title="Chưa có Webhook nào" description="Đăng ký URL nhận sự kiện hệ thống." />
          <DataTable v-else :columns="hookCols" :rows="webhooks" @row-click="openHookDetail">
            <template #cell-enabled="{ value }">
              <StatusChip :tone="value ? 'done' : 'cancelled'">{{ value ? 'Đang bật' : 'Tạm tắt' }}</StatusChip>
            </template>
          </DataTable>
        </BaseCard>
      </div>
    </template>

    <!-- TAB: MAIL SMTP & SETTINGS -->
    <template v-else-if="activeTab === 'mail'">
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được cấu hình hệ thống:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>
      <div v-else class="split-grid">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Máy chủ Email (SMTP)</h3>
              <p class="faint" style="margin: 2px 0 0">Chế độ: {{ mailInfo.transport || 'smtp' }} · {{ mailInfo.configured ? 'Đã cấu hình' : 'Chưa đủ cấu hình' }}</p>
            </div>
            <div style="display: flex; gap: 8px">
              <BaseButton v-if="canSettingsManage" size="sm" variant="secondary" :loading="acting" @click="retryFailedMail">Thử gửi lại thư lỗi</BaseButton>
            </div>
          </div>
          <div class="kv-list">
            <div class="kv"><span class="kv-k">SMTP Host</span><span class="kv-v mono">{{ mailInfo.host || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Cổng / Bảo mật</span><span class="kv-v mono">{{ mailInfo.port || 587 }} · {{ mailInfo.secure || 'starttls' }}</span></div>
            <div class="kv"><span class="kv-k">Người gửi</span><span class="kv-v">{{ mailInfo.from_addr || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Mật khẩu SMTP</span><span class="kv-v">{{ mailInfo.pass_set ? 'Đã thiết lập (ẩn)' : 'Chưa thiết lập' }}</span></div>
            <div v-if="mailInfo.stats" class="kv"><span class="kv-k">Hàng đợi 24h</span><span class="kv-v">Đã gửi: {{ mailInfo.stats.sent24h ?? 0 }} · Chờ: {{ mailInfo.stats.pending ?? 0 }} · Lỗi: {{ mailInfo.stats.failed ?? 0 }}</span></div>
          </div>
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Tham số hệ thống chung</h3>
              <p class="faint" style="margin: 2px 0 0">Tên đơn vị, logo và chính sách bảo mật (settings)</p>
            </div>
          </div>
          <div class="kv-list">
            <div v-for="(val, key) in sysSettings" :key="key" class="kv">
              <span class="kv-k mono">{{ key }}</span>
              <span class="kv-v">{{ val == null || val === '' ? '—' : String(val) }}</span>
            </div>
            <div v-if="!Object.keys(sysSettings).length" class="faint">Không có tham số hiển thị.</div>
          </div>
        </BaseCard>
      </div>
    </template>

    <!-- TAB: BACKUPS & HOLIDAYS -->
    <template v-else-if="activeTab === 'backups'">
      <div class="split-grid">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Sao lưu CSDL &amp; Tệp ({{ backups.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Snapshot SQLite nóng (`VACUUM INTO`) và uploads</p>
            </div>
            <BaseButton v-if="canBackupManage" size="sm" :loading="acting" @click="createBackup">Tạo bản sao lưu</BaseButton>
          </div>
          <EmptyState v-if="!backups.length" icon="folder" title="Chưa có bản sao lưu nào" description="Tạo bản sao lưu thủ công trước các đợt nâng cấp." />
          <div v-else class="stack-col" style="gap: 8px">
            <div v-for="bk in backups" :key="bk.name" class="bk-card">
              <div>
                <div class="cell-primary mono">{{ bk.name }}</div>
                <div class="faint">{{ formatBytes(bk.size) }} · {{ bk.kind }} · {{ formatDate(bk.created_at) }}</div>
              </div>
              <div style="display: flex; gap: 8px; align-items: center">
                <a v-if="!auth.previewMode && canBackupManage" :href="`/api/admin/backups/${bk.name}/download`" target="_blank" rel="noopener" class="dl-link">Tải về</a>
                <BaseButton v-if="canBackupManage" size="sm" variant="danger" :loading="acting" @click="deleteBackup(bk.name)">Xóa</BaseButton>
              </div>
            </div>
          </div>
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Lịch nghỉ lễ / Ngày nghỉ ({{ holidays.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Dùng chung cho Chấm công, Nghỉ phép &amp; Quy trình</p>
            </div>
            <BaseButton v-if="canHolidaysManage" size="sm" @click="openHolidayCreate">Thêm ngày lễ</BaseButton>
          </div>
          <EmptyState v-if="!holidays.length" icon="calendar" title="Chưa có lịch nghỉ lễ" description="Khai báo các ngày nghỉ lễ trong năm." />
          <DataTable v-else :columns="holidayCols" :rows="holidays" :clickable="canHolidaysManage" @row-click="deleteHolidayPrompt" />
        </BaseCard>
      </div>
    </template>

    <!-- TAB: USAGE & HANDOVER -->
    <template v-else-if="activeTab === 'usage'">
      <div class="split-grid">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Mức độ sử dụng hệ thống</h3>
              <p class="faint" style="margin: 2px 0 0">Đăng nhập, dung lượng CSDL và phân hệ hoạt động</p>
            </div>
          </div>
          <div v-if="usageReport.totals" class="kv-list">
            <div class="kv"><span class="kv-k">Lượt đăng nhập</span><span class="kv-v tabular">{{ usageReport.totals.logins ?? 0 }} (thất bại: {{ usageReport.totals.failed ?? 0 }})</span></div>
            <div class="kv"><span class="kv-k">Người dùng tích cực</span><span class="kv-v tabular">{{ usageReport.totals.active_users ?? 0 }} / {{ usageReport.totals.total_users ?? 0 }}</span></div>
            <div v-if="usageReport.storage" class="kv"><span class="kv-k">Dung lượng CSDL</span><span class="kv-v mono">{{ formatBytes(usageReport.storage.db_size) }}</span></div>
            <div v-if="usageReport.storage" class="kv"><span class="kv-k">Tệp đính kèm</span><span class="kv-v">{{ usageReport.storage.files ?? 0 }} tệp ({{ formatBytes(usageReport.storage.size) }})</span></div>
          </div>
          <EmptyState v-else icon="chart" title="Không tải được báo cáo sử dụng" description="Cần quyền admin.usage.view để xem thống kê." />
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Nhật ký bàn giao công việc ({{ handoverLogs.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Lịch sử chuyển giao quyền xử lý khi điều chuyển nhân sự</p>
            </div>
          </div>
          <EmptyState v-if="!handoverLogs.length" icon="send" title="Chưa có lịch sử bàn giao" description="Nhật ký bàn giao giữa các tài khoản sẽ ghi nhận tại đây." />
          <DataTable v-else :columns="handoverCols" :rows="handoverLogs" :clickable="false" />
        </BaseCard>
      </div>
    </template>

    <!-- TAB: AUDIT, LOGIN HISTORY, SESSIONS & HEALTH -->
    <template v-else>
      <div class="split-grid">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Nhật ký hoạt động gần đây</h3>
              <p class="faint" style="margin: 2px 0 0">Truy vết thao tác quản trị &amp; nghiệp vụ</p>
            </div>
            <StatusChip :tone="healthOk ? 'done' : 'warn'">Axum /health: {{ healthOk ? 'OK' : 'Kiểm tra' }}</StatusChip>
          </div>
          <EmptyState v-if="!auditLogs.length" icon="list" title="Chưa có nhật ký hoạt động" description="Cần quyền admin.audit.view để xem." />
          <DataTable v-else :columns="auditCols" :rows="auditLogs" :clickable="false" />
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Phiên đăng nhập đang mở ({{ sessions.length }})</h3>
              <p class="faint" style="margin: 2px 0 0">Giám sát phiên trực tuyến &amp; lịch sử đăng nhập</p>
            </div>
          </div>
          <EmptyState v-if="!sessions.length" icon="shield" title="Không có danh sách phiên" description="Phiên hoạt động của người dùng." />
          <DataTable v-else :columns="sessionCols" :rows="sessions" :clickable="canUsersManage" @row-click="revokeSessionPrompt" />
        </BaseCard>
      </div>
    </template>

    <!-- DRAWER: USER DETAIL -->
    <DetailDrawer :open="drawerOpen" :title="detail?.full_name || 'Chi tiết tài khoản'" @close="drawerOpen = false">
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Tên hiển thị</span><span class="kv-v">{{ detail.full_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Tên đăng nhập</span><span class="kv-v mono">@{{ detail.username }}</span></div>
        <div v-if="detail.department_name" class="kv"><span class="kv-k">Phòng ban</span><span class="kv-v">{{ detail.department_name }}</span></div>
        <div v-if="detail.position_name" class="kv"><span class="kv-k">Chức danh</span><span class="kv-v">{{ detail.position_name }}</span></div>
        <div class="kv"><span class="kv-k">Vai trò</span><span class="kv-v">{{ Array.isArray(detail.roles) ? detail.roles.join(', ') : '—' }}</span></div>
        <div class="kv"><span class="kv-k">Trạng thái</span><span class="kv-v">{{ isUserActive(detail) ? 'Đang hoạt động' : 'Đã khóa' }}</span></div>
      </div>
      <template #footer>
        <template v-if="detail && canUsersManage">
          <BaseButton size="sm" variant="secondary" :loading="acting" @click="toggleUserStatus(detail)">
            {{ isUserActive(detail) ? 'Tạm khóa tài khoản' : 'Mở khóa tài khoản' }}
          </BaseButton>
        </template>
        <span v-else class="faint">Quyền thao tác kiểm soát bởi admin.users.manage</span>
      </template>
    </DetailDrawer>

    <!-- DRAWER: TOKEN LOGS / HOOK DELIVERIES -->
    <DetailDrawer :open="apiDrawerOpen" :title="apiDrawerTitle" @close="apiDrawerOpen = false">
      <div v-if="selectedHook" style="margin-bottom: 14px">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">URL nhận</span><span class="kv-v mono">{{ selectedHook.url }}</span></div>
          <div class="kv"><span class="kv-k">Gợi ý khóa</span><span class="kv-v mono">{{ selectedHook.secret_hint }}</span></div>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px">
          <BaseButton size="sm" variant="secondary" :loading="acting" @click="rotateHookSecret(selectedHook.id)">Đổi khóa bí mật</BaseButton>
          <BaseButton size="sm" variant="danger" :loading="acting" @click="deleteHook(selectedHook.id)">Xóa Webhook</BaseButton>
        </div>
      </div>
      <div v-if="selectedToken" style="margin-bottom: 14px">
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <BaseButton v-if="selectedToken.state === 'active'" size="sm" variant="danger" :loading="acting" @click="revokeToken(selectedToken.id)">Thu hồi API Token</BaseButton>
        </div>
      </div>
      <div class="sec-kicker">Nhật ký chi tiết ({{ apiLogs.length }})</div>
      <EmptyState v-if="!apiLogs.length" icon="list" title="Chưa có nhật ký gọi" description="Lịch sử gọi API hoặc đẩy webhook sẽ hiện tại đây." />
      <div v-else class="sub-box">
        <div v-for="lg in apiLogs" :key="lg.id" class="sub-row">
          <span class="mono" style="font-size: 12px">{{ lg.method || lg.event }} {{ lg.path || '' }}</span>
          <StatusChip :tone="(lg.status >= 200 && lg.status < 400) || lg.status === 'success' ? 'done' : 'warn'">{{ lg.http_status || lg.status }}</StatusChip>
        </div>
      </div>
    </DetailDrawer>

    <!-- MODAL: USER CREATE -->
    <BaseModal :open="userModalOpen" title="Tạo tài khoản mới" width="480px" @close="userModalOpen = false">
      <form id="adm-user-form" @submit.prevent="submitUserCreate">
        <div class="field-row">
          <div class="field-group">
            <label for="au-user">Tên đăng nhập *</label>
            <NInput v-model:value="userForm.username" :input-props="{ id: 'au-user', required: true }" />
          </div>
          <div class="field-group">
            <label for="au-name">Họ và tên *</label>
            <NInput v-model:value="userForm.full_name" :input-props="{ id: 'au-name', required: true }" />
          </div>
        </div>
        <div class="field-group">
          <label for="au-pw">Mật khẩu khởi tạo *</label>
          <NInput v-model:value="userForm.password" type="password" show-password-on="click" :input-props="{ id: 'au-pw', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="au-dept">Phòng ban</label>
          <NSelect v-model:value="userForm.department_id" clearable :options="departments" label-field="name" value-field="id" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="userModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="adm-user-form" :loading="acting">Tạo tài khoản</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: DEPT / POS / ROLE / TOKEN / SVC / HOOK / HOLIDAY -->
    <BaseModal :open="orgModalOpen" :title="orgModalTitle" width="420px" @close="orgModalOpen = false">
      <form id="adm-org-form" @submit.prevent="submitOrg">
        <div class="field-group">
          <label for="org-name">Tên gọi *</label>
          <NInput v-model:value="orgForm.name" :input-props="{ id: 'org-name', required: true }" />
        </div>
        <div v-if="orgModalKind === 'dept'" class="field-group" style="margin-bottom: 0">
          <label for="org-code">Mã đơn vị</label>
          <NInput v-model:value="orgForm.code" :input-props="{ id: 'org-code' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton v-if="orgEditingId" variant="danger" :loading="acting" @click="deleteOrg">Xóa</BaseButton>
        <BaseButton variant="ghost" @click="orgModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="adm-org-form" :loading="acting">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="roleModalOpen" :title="roleEditingId ? 'Sửa vai trò' : 'Thêm vai trò mới'" width="460px" @close="roleModalOpen = false">
      <form id="adm-role-form" @submit.prevent="submitRole">
        <div v-if="!roleEditingId" class="field-group">
          <label for="rl-code">Mã vai trò (chữ thường, số, _) *</label>
          <NInput v-model:value="roleForm.code" :input-props="{ id: 'rl-code', required: true }" />
        </div>
        <div class="field-group">
          <label for="rl-name">Tên vai trò *</label>
          <NInput v-model:value="roleForm.name" :input-props="{ id: 'rl-name', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="rl-desc">Mô tả</label>
          <NInput v-model:value="roleForm.description" :input-props="{ id: 'rl-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="roleModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="adm-role-form" :loading="acting">Lưu vai trò</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="tokenModalOpen" title="Tạo API Token mới" width="480px" @close="tokenModalOpen = false">
      <form id="adm-tok-form" @submit.prevent="submitTokenCreate">
        <div class="field-group">
          <label for="tk-name">Tên mã *</label>
          <NInput v-model:value="tokenForm.name" :input-props="{ id: 'tk-name', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="tk-svc">Service Account *</label>
            <NSelect v-model:value="tokenForm.user_id" :options="serviceAccounts" label-field="username" value-field="id" />
          </div>
          <div class="field-group">
            <label for="tk-scope">Phạm vi</label>
            <NSelect v-model:value="tokenForm.scope" :options="[{ label: 'Chỉ đọc (read)', value: 'read' }, { label: 'Đọc-Ghi (write)', value: 'write' }]" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="tk-mods">Phân hệ được phép *</label>
            <NSelect v-model:value="tokenForm.modules" multiple :options="apiModules" label-field="name" value-field="id" />
          </div>
          <div class="field-group">
            <label for="tk-exp">Ngày hết hạn *</label>
            <NInput v-model:value="tokenForm.expires_at" :input-props="{ id: 'tk-exp', type: 'date', required: true }" />
          </div>
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="tokenModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="adm-tok-form" :loading="acting">Cấp mã truy cập</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="svcModalOpen" title="Thêm tài khoản dịch vụ (Service Account)" width="440px" @close="svcModalOpen = false">
      <form id="adm-svc-form" @submit.prevent="submitSvcCreate">
        <div class="field-group">
          <label for="sv-user">Tên định danh *</label>
          <NInput v-model:value="svcForm.username" :input-props="{ id: 'sv-user', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="sv-name">Tên hiển thị *</label>
          <NInput v-model:value="svcForm.full_name" :input-props="{ id: 'sv-name', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="svcModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="adm-svc-form" :loading="acting">Tạo tài khoản</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="hookModalOpen" title="Đăng ký Webhook mới" width="480px" @close="hookModalOpen = false">
      <form id="adm-hook-form" @submit.prevent="submitHookCreate">
        <div class="field-group">
          <label for="hk-name">Tên Webhook *</label>
          <NInput v-model:value="hookForm.name" :input-props="{ id: 'hk-name', required: true }" />
        </div>
        <div class="field-group">
          <label for="hk-url">URL nhận sự kiện *</label>
          <NInput v-model:value="hookForm.url" placeholder="https://..." :input-props="{ id: 'hk-url', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="hk-ev">Sự kiện đăng ký *</label>
          <NSelect v-model:value="hookForm.events" multiple :options="hookEvents" label-field="label" value-field="name" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="hookModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="adm-hook-form" :loading="acting">Tạo Webhook</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="holidayModalOpen" title="Thêm ngày nghỉ lễ" width="420px" @close="holidayModalOpen = false">
      <form id="adm-hol-form" @submit.prevent="submitHolidayCreate">
        <div class="field-group">
          <label for="hl-date">Ngày nghỉ *</label>
          <NInput v-model:value="holidayForm.date" :input-props="{ id: 'hl-date', type: 'date', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="hl-name">Tên kỳ nghỉ *</label>
          <NInput v-model:value="holidayForm.name" :input-props="{ id: 'hl-name', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="holidayModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="adm-hol-form" :loading="acting">Lưu ngày lễ</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="!!revealedSecret" title="Giá trị bảo mật vừa tạo (chỉ hiển thị 1 lần)" width="460px" @close="revealedSecret = ''">
      <p class="faint" style="margin-top: 0">Hãy sao chép và lưu giữ an toàn ngay bây giờ. Hệ thống không hiển thị lại chuỗi gốc sau khi đóng.</p>
      <NInput :value="revealedSecret" readonly />
      <template #footer>
        <BaseButton @click="revealedSecret = ''">Đã lưu lại</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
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

const activeTab = ref('users');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const acting = ref(false);

const users = ref([]);
const departments = ref([]);
const positions = ref([]);
const roles = ref([]);
const permissions = ref([]);
const selectedRole = ref(null);
const tokens = ref([]);
const apiModules = ref([]);
const apiRateLimit = ref(120);
const serviceAccounts = ref([]);
const webhooks = ref([]);
const hookEvents = ref([]);
const mailInfo = ref({});
const sysSettings = ref({});
const backups = ref([]);
const holidays = ref([]);
const usageReport = ref({});
const handoverLogs = ref([]);
const auditLogs = ref([]);
const sessions = ref([]);
const healthOk = ref(false);

const drawerOpen = ref(false);
const detail = ref(null);
const apiDrawerOpen = ref(false);
const apiDrawerTitle = ref('');
const selectedToken = ref(null);
const selectedHook = ref(null);
const apiLogs = ref([]);
const revealedSecret = ref('');

const userModalOpen = ref(false);
const userForm = reactive({ username: '', full_name: '', password: '', department_id: null });
const orgModalOpen = ref(false);
const orgModalKind = ref('dept');
const orgEditingId = ref(null);
const orgForm = reactive({ name: '', code: '' });
const roleModalOpen = ref(false);
const roleEditingId = ref(null);
const roleForm = reactive({ code: '', name: '', description: '' });
const tokenModalOpen = ref(false);
const tokenForm = reactive({ name: '', user_id: null, scope: 'read', modules: [], expires_at: '' });
const svcModalOpen = ref(false);
const svcForm = reactive({ username: '', full_name: '' });
const hookModalOpen = ref(false);
const hookForm = reactive({ name: '', url: '', events: [] });
const holidayModalOpen = ref(false);
const holidayForm = reactive({ date: '', name: '' });

const canUsersManage = computed(() => auth.hasPerm('admin.users.manage'));
const canDeptsManage = computed(() => auth.hasPerm('admin.departments.manage'));
const canRolesManage = computed(() => auth.hasPerm('admin.roles.manage'));
const canApiManage = computed(() => auth.hasPerm('admin.api.manage'));
const canSettingsManage = computed(() => auth.hasPerm('admin.settings.manage'));
const canBackupManage = computed(() => auth.hasPerm('admin.backup.manage'));
const canHolidaysManage = computed(() => auth.hasPerm('admin.holidays.manage'));

const navTabs = [
  { key: 'users', label: 'Tài khoản' },
  { key: 'org', label: 'Phòng ban & Chức danh' },
  { key: 'roles', label: 'Vai trò & Quyền' },
  { key: 'api', label: 'API & Webhook' },
  { key: 'mail', label: 'Email & Cấu hình' },
  { key: 'backups', label: 'Sao lưu & Ngày lễ' },
  { key: 'usage', label: 'Sử dụng & Bàn giao' },
  { key: 'audit', label: 'Nhật ký & Phiên' }
];

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang hoạt động', value: 'active' },
  { label: 'Tạm khóa', value: 'locked' }
];
const userCols = [{ key: 'full_name', label: 'Tên hiển thị / Tài khoản' }, { key: 'status', label: 'Trạng thái' }];
const deptCols = [{ key: 'name', label: 'Tên phòng ban' }, { key: 'code', label: 'Mã' }];
const posCols = [{ key: 'name', label: 'Chức danh' }, { key: 'level', label: 'Cấp', align: 'right', width: '70px' }];
const roleCols = [{ key: 'name', label: 'Vai trò' }, { key: 'code', label: 'Mã' }, { key: 'is_system', label: 'Loại' }];
const tokenCols = [{ key: 'name', label: 'Tên mã' }, { key: 'prefix', label: 'Tiền tố' }, { key: 'expires_at', label: 'Hết hạn' }, { key: 'state', label: 'Trạng thái' }];
const svcCols = [{ key: 'username', label: 'Tài khoản' }, { key: 'full_name', label: 'Tên hiển thị' }, { key: 'tokens', label: 'Số token', align: 'right', width: '90px' }];
const hookCols = [{ key: 'name', label: 'Tên Webhook' }, { key: 'url', label: 'URL' }, { key: 'enabled', label: 'Trạng thái' }];
const holidayCols = [{ key: 'date', label: 'Ngày' }, { key: 'name', label: 'Tên kỳ nghỉ' }];
const handoverCols = [{ key: 'from_name', label: 'Người giao' }, { key: 'to_name', label: 'Người nhận' }, { key: 'created_at', label: 'Thời điểm' }];
const auditCols = [{ key: 'user_name', label: 'Người thực hiện' }, { key: 'summary', label: 'Nội dung' }, { key: 'created_at', label: 'Thời điểm' }];
const sessionCols = [{ key: 'username', label: 'Tài khoản' }, { key: 'ip', label: 'IP' }, { key: 'last_seen', label: 'Hoạt động cuối' }];

const orgModalTitle = computed(() => `${orgEditingId.value ? 'Sửa' : 'Thêm'} ${orgModalKind.value === 'dept' ? 'phòng ban' : 'chức danh'}`);

function isUserActive(u) { return u.status === 'active' || u.is_active === 1 || u.is_active === true; }
const activeUserCount = computed(() => users.value.filter(isUserActive).length);
const filteredUsers = computed(() => {
  const q = search.value.trim().toLowerCase();
  return users.value.filter((u) => {
    if (statusFilter.value === 'active' && !isUserActive(u)) return false;
    if (statusFilter.value === 'locked' && isUserActive(u)) return false;
    return !q || `${u.full_name || ''} ${u.username || ''}`.toLowerCase().includes(q);
  });
});

function formatDate(s) { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; }
function formatBytes(n) { const v = Number(n || 0); if (v < 1024) return `${v} B`; if (v < 1048576) return `${(v / 1024).toFixed(1)} KB`; return `${(v / 1048576).toFixed(2)} MB`; }

function loadSample() {
  users.value = [
    { id: 1, username: 'admin_sample', full_name: 'Tài khoản mẫu quản trị (phi-PII)', status: 'active', department_name: 'Ban Giám đốc', roles: ['admin'] },
    { id: 2, username: 'staff_sample', full_name: 'Cán bộ mẫu phòng HC-TH (phi-PII)', status: 'active', department_name: 'Phòng HC-TH', roles: ['staff'] }
  ];
  departments.value = [{ id: 1, name: 'Phòng HC-TH (mẫu)', code: 'HCTH' }];
  positions.value = [{ id: 1, name: 'Chuyên viên', level: 3 }];
  roles.value = [{ id: 1, code: 'admin', name: 'Quản trị hệ thống', is_system: 1 }, { id: 2, code: 'staff', name: 'Nhân sự', is_system: 1 }];
  tokens.value = [{ id: 1, name: 'Tích hợp nội bộ (mẫu)', prefix: 'qtdh_sample', expires_at: '2027-12-31', state: 'active' }];
  backups.value = [{ name: 'backup-sample-manual', kind: 'manual', size: 1048576, created_at: '2026-12-15' }];
  holidays.value = [{ id: 1, date: '2026-09-02', name: 'Quốc khánh (mẫu)' }];
  healthOk.value = true;
}

async function loadTab() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    if (activeTab.value === 'users') {
      const r = await api.get('/api/admin/users').catch(() => api.get('/api/_platform/users'));
      users.value = Array.isArray(r) ? r : (r?.users || r?.items || []);
    } else if (activeTab.value === 'org') {
      const [d, p] = await Promise.allSettled([api.get('/api/admin/departments'), api.get('/api/admin/positions')]);
      if (d.status === 'fulfilled') departments.value = Array.isArray(d.value) ? d.value : (d.value?.items || []);
      if (p.status === 'fulfilled') positions.value = Array.isArray(p.value) ? p.value : (p.value?.items || []);
    } else if (activeTab.value === 'roles') {
      const [r, p] = await Promise.all([api.get('/api/admin/roles'), api.get('/api/admin/permissions')]);
      roles.value = Array.isArray(r) ? r : (r?.items || []);
      permissions.value = Array.isArray(p) ? p : (p?.items || []);
    } else if (activeTab.value === 'api') {
      const [tk, sv, hk] = await Promise.all([api.get('/api/admin/api-tokens'), api.get('/api/admin/service-accounts'), api.get('/api/admin/webhooks')]);
      tokens.value = tk?.items || [];
      apiModules.value = tk?.modules || [];
      apiRateLimit.value = tk?.rate_per_minute ?? 120;
      serviceAccounts.value = Array.isArray(sv) ? sv : (sv?.items || []);
      webhooks.value = hk?.items || [];
      hookEvents.value = hk?.events || [];
    } else if (activeTab.value === 'mail') {
      const [m, s] = await Promise.allSettled([api.get('/api/admin/mail'), api.get('/api/admin/settings')]);
      if (m.status === 'fulfilled' && m.value) mailInfo.value = m.value;
      if (s.status === 'fulfilled' && s.value) sysSettings.value = s.value;
      if (m.status === 'rejected' && s.status === 'rejected') throw m.reason;
    } else if (activeTab.value === 'backups') {
      const [b, h] = await Promise.allSettled([api.get('/api/admin/backups'), api.get('/api/admin/holidays')]);
      if (b.status === 'fulfilled') backups.value = b.value?.items || [];
      if (h.status === 'fulfilled') holidays.value = Array.isArray(h.value) ? h.value : (h.value?.items || []);
    } else if (activeTab.value === 'usage') {
      const [u, hd] = await Promise.allSettled([api.get('/api/admin/usage'), api.get('/api/admin/handover/logs')]);
      if (u.status === 'fulfilled' && u.value) usageReport.value = u.value;
      if (hd.status === 'fulfilled') handoverLogs.value = hd.value?.items || [];
    } else {
      const [au, ss] = await Promise.allSettled([api.get('/api/admin/audit'), api.get('/api/admin/sessions')]);
      if (au.status === 'fulfilled') auditLogs.value = au.value?.items || (Array.isArray(au.value) ? au.value : []);
      if (ss.status === 'fulfilled') sessions.value = Array.isArray(ss.value) ? ss.value : (ss.value?.items || []);
    }
  } catch (e) {
    loadError.value = e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không tải được dữ liệu quản trị (kiểm tra quyền hạn)');
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  api.get('/health').then(() => { healthOk.value = true; }).catch(() => { healthOk.value = false; });
  await loadTab();
}

function openUserDetail(row) { detail.value = row; drawerOpen.value = true; }
function openUserCreate() { userForm.username = ''; userForm.full_name = ''; userForm.password = ''; userForm.department_id = null; userModalOpen.value = true; }
async function submitUserCreate() {
  acting.value = true;
  try {
    await api.post('/api/admin/users', userForm);
    toast.push('Đã tạo tài khoản', 'ok');
    userModalOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không tạo được tài khoản', 'danger'); } finally { acting.value = false; }
}
async function toggleUserStatus(u) {
  acting.value = true;
  try {
    await api.post(`/api/admin/users/${u.id}/status`, { status: isUserActive(u) ? 'disabled' : 'active' });
    toast.push('Đã cập nhật trạng thái tài khoản', 'ok');
    drawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

function openDeptCreate() { orgModalKind.value = 'dept'; orgEditingId.value = null; orgForm.name = ''; orgForm.code = ''; orgModalOpen.value = true; }
function openDeptEdit(r) { if (!canDeptsManage.value) return; orgModalKind.value = 'dept'; orgEditingId.value = r.id; orgForm.name = r.name || ''; orgForm.code = r.code || ''; orgModalOpen.value = true; }
function openPosCreate() { orgModalKind.value = 'pos'; orgEditingId.value = null; orgForm.name = ''; orgForm.code = ''; orgModalOpen.value = true; }
function openPosEdit(r) { if (!canDeptsManage.value) return; orgModalKind.value = 'pos'; orgEditingId.value = r.id; orgForm.name = r.name || ''; orgModalOpen.value = true; }
async function submitOrg() {
  const base = orgModalKind.value === 'dept' ? '/api/admin/departments' : '/api/admin/positions';
  acting.value = true;
  try {
    const body = orgModalKind.value === 'dept' ? { name: orgForm.name.trim(), code: orgForm.code || undefined } : { name: orgForm.name.trim() };
    if (orgEditingId.value) await api.put(`${base}/${orgEditingId.value}`, body);
    else await api.post(base, body);
    orgModalOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}
async function deleteOrg() {
  if (!orgEditingId.value) return;
  const base = orgModalKind.value === 'dept' ? '/api/admin/departments' : '/api/admin/positions';
  acting.value = true;
  try {
    await api.del(`${base}/${orgEditingId.value}`);
    orgModalOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không xóa được', 'danger'); } finally { acting.value = false; }
}

function selectRole(r) { selectedRole.value = r; }
function openRoleCreate() { roleEditingId.value = null; roleForm.code = ''; roleForm.name = ''; roleForm.description = ''; roleModalOpen.value = true; }
function openRoleEdit(r) { roleEditingId.value = r.id; roleForm.code = r.code; roleForm.name = r.name || ''; roleForm.description = r.description || ''; roleModalOpen.value = true; }
async function submitRole() {
  acting.value = true;
  try {
    if (roleEditingId.value) await api.put(`/api/admin/roles/${roleEditingId.value}`, { name: roleForm.name.trim(), description: roleForm.description });
    else await api.post('/api/admin/roles', { code: roleForm.code.trim(), name: roleForm.name.trim(), description: roleForm.description });
    roleModalOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không lưu được vai trò', 'danger'); } finally { acting.value = false; }
}
async function deleteRole(r) {
  acting.value = true;
  try { await api.del(`/api/admin/roles/${r.id}`); selectedRole.value = null; await loadTab(); } catch (e) { toast.push(e?.message || 'Không xóa được vai trò', 'danger'); } finally { acting.value = false; }
}

function openTokenCreate() { tokenForm.name = ''; tokenForm.user_id = serviceAccounts.value[0]?.id || null; tokenForm.scope = 'read'; tokenForm.modules = []; tokenForm.expires_at = ''; tokenModalOpen.value = true; }
async function submitTokenCreate() {
  acting.value = true;
  try {
    const res = await api.post('/api/admin/api-tokens', tokenForm);
    tokenModalOpen.value = false;
    if (res?.token) revealedSecret.value = res.token;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không tạo được API Token', 'danger'); } finally { acting.value = false; }
}
async function openTokenLogs(tok) {
  selectedHook.value = null;
  selectedToken.value = tok;
  apiDrawerTitle.value = `API Token: ${tok.name}`;
  apiDrawerOpen.value = true;
  if (auth.previewMode) { apiLogs.value = []; return; }
  try { const r = await api.get(`/api/admin/api-tokens/${tok.id}/logs`); apiLogs.value = r?.items || []; } catch { apiLogs.value = []; }
}
async function revokeToken(id) {
  acting.value = true;
  try { await api.del(`/api/admin/api-tokens/${id}`); apiDrawerOpen.value = false; await loadTab(); } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}
async function submitSvcCreate() {
  acting.value = true;
  try { await api.post('/api/admin/service-accounts', svcForm); svcModalOpen.value = false; await loadTab(); } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}
function openHookCreate() { hookForm.name = ''; hookForm.url = ''; hookForm.events = []; hookModalOpen.value = true; }
async function submitHookCreate() {
  acting.value = true;
  try {
    const res = await api.post('/api/admin/webhooks', { ...hookForm, enabled: true });
    hookModalOpen.value = false;
    if (res?.secret) revealedSecret.value = res.secret;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không tạo được Webhook', 'danger'); } finally { acting.value = false; }
}
async function openHookDetail(hk) {
  selectedToken.value = null;
  selectedHook.value = hk;
  apiDrawerTitle.value = `Webhook: ${hk.name}`;
  apiDrawerOpen.value = true;
  if (auth.previewMode) { apiLogs.value = []; return; }
  try { const r = await api.get(`/api/admin/webhooks/${hk.id}/deliveries`); apiLogs.value = r?.items || []; } catch { apiLogs.value = []; }
}
async function rotateHookSecret(id) {
  acting.value = true;
  try { const r = await api.post(`/api/admin/webhooks/${id}/secret`, {}); if (r?.secret) revealedSecret.value = r.secret; await loadTab(); } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}
async function deleteHook(id) {
  acting.value = true;
  try { await api.del(`/api/admin/webhooks/${id}`); apiDrawerOpen.value = false; await loadTab(); } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function retryFailedMail() {
  acting.value = true;
  try { const r = await api.post('/api/admin/mail/retry', {}); toast.push(`Đã xếp lại ${r?.retried ?? 0} thư lỗi`, 'ok'); await loadTab(); } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function createBackup() {
  acting.value = true;
  try { await api.post('/api/admin/backups', {}); toast.push('Đã tạo bản sao lưu mới', 'ok'); await loadTab(); } catch (e) { toast.push(e?.message || 'Không sao lưu được', 'danger'); } finally { acting.value = false; }
}
async function deleteBackup(name) {
  acting.value = true;
  try { await api.del(`/api/admin/backups/${name}`); toast.push('Đã xóa bản sao lưu', 'ok'); await loadTab(); } catch (e) { toast.push(e?.message || 'Không xóa được', 'danger'); } finally { acting.value = false; }
}

function openHolidayCreate() { holidayForm.date = ''; holidayForm.name = ''; holidayModalOpen.value = true; }
async function submitHolidayCreate() {
  acting.value = true;
  try { await api.post('/api/admin/holidays', holidayForm); holidayModalOpen.value = false; await loadTab(); } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}
async function deleteHolidayPrompt(h) {
  if (!canHolidaysManage.value || auth.previewMode) return;
  acting.value = true;
  try { await api.del(`/api/admin/holidays/${h.id}`); await loadTab(); } catch (e) { toast.push(e?.message || 'Không xóa được ngày lễ', 'danger'); } finally { acting.value = false; }
}
async function revokeSessionPrompt(s) {
  if (!canUsersManage.value || auth.previewMode || !s.prefix) return;
  acting.value = true;
  try { await api.del(`/api/admin/sessions/${s.prefix}`); toast.push('Đã thu hồi phiên', 'ok'); await loadTab(); } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

watch(activeTab, loadTab);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.split-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.stack-col { display: flex; flex-direction: column; gap: 16px; }
.card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.sec-h { font-size: 15.5px; font-weight: 700; margin: 0; }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 8px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 140px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); word-break: break-word; }
.perm-list, .sub-box { display: flex; flex-direction: column; gap: 6px; max-height: 420px; overflow-y: auto; }
.perm-item, .sub-row, .bk-card { padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); font-size: 13px; }
.sub-row, .bk-card { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.dl-link { display: inline-flex; align-items: center; padding: 5px 10px; border-radius: var(--r-sm); background: var(--accent); color: #fff; text-decoration: none; font-size: 12.5px; font-weight: 600; }
@media (max-width: 1023px) { .stat-grid, .split-grid { grid-template-columns: 1fr; } }
@media (max-width: 560px) { .filter-sel { width: 100%; } }
</style>
