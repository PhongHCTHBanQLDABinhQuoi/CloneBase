# QUY ƯỚC PHÁT TRIỂN MODULE

> **Từ 09/12/2026 bản Node chỉ bảo trì.** HCTH đã chốt dồn sức viết lại sang Rust
> (`platform-rust/`). Không thêm chức năng mới vào `server/` và `public/`; chỉ sửa lỗi để bản
> đang dùng chạy ổn đến khi Rust thay thế. Xem `platform-rust/docs/01-BAN-GIAO-TU-NODE-DOT3.md`.

Tài liệu dành cho người lập trình bổ sung hoặc sửa module. **Module mẫu chuẩn**: `server/modules/tasks/index.js` + `public/js/modules/tasks.js` — khi phân vân, làm theo cách module này đã làm.

## 1. Công nghệ

| Thành phần | Lựa chọn | Ghi chú |
|---|---|---|
| Máy chủ | Node.js ≥ 22.13 (đang dùng 24), Express 5 | CommonJS (`require`) |
| CSDL | SQLite tích hợp sẵn (`node:sqlite`), chế độ WAL | Không cần cài thêm; API đồng bộ |
| Tệp | Multer, lưu `data/uploads/YYYY/MM/` | Siêu dữ liệu ở bảng `files` |
| Giao diện | HTML + JavaScript ES Modules, không cần build | `public/js/...` |
| Thời gian thực | Server-Sent Events `/api/events` | Thông báo tức thời |

**Express 5**: KHÔNG dùng regex trong đường dẫn (`/:id(\\d+)` sẽ lỗi). Dùng `r.param('id', ...)` như module tasks, và khai báo route tĩnh (`/report`, `/types`…) TRƯỚC route `/:id`.

## 2. Cấu trúc một module

```
server/modules/<id>/index.js     ← bắt buộc (có thể tách thêm tệp trong cùng thư mục)
public/js/modules/<id>.js        ← giao diện (nạp động theo mục điều hướng)
```
Bộ nạp tự phát hiện module — **không sửa tệp lõi** để đăng ký.

### 2.1. Khai báo phía máy chủ
```js
module.exports = {
  id: 'requests', name: 'Đề xuất – Phê duyệt', icon: 'send', order: 20,
  nav: [{ path: '/requests', label: 'Đề xuất', icon: 'send', order: 20, perm: null /* hoặc mã quyền */ }],
  permissions: [{ code: 'requests.view_all', name: 'Xem toàn bộ đề xuất' }],
  roleDefaults: { director: ['requests.view_all'], manager: [], hr: [], clerk: [], staff: [] },
  migrations: [{ id: '001_init', sql: `CREATE TABLE IF NOT EXISTS ...` }],  // thêm migration mới ở CUỐI, không sửa cái đã chạy
  seed(ctx) { /* dữ liệu mẫu, chạy 1 lần duy nhất */ },
  init(ctx) { /* đăng ký entities, tác vụ định kỳ, gắn service vào ctx */ },
  routes(r, ctx) { /* r là express.Router đã gắn requireAuth, mount tại /api/<id> */ },
  summary(ctx, user) { return { cards: [...], lists: [...] }; },   // trang Tổng quan
  search(ctx, user, q) { return [{ type, title, subtitle, link }]; }, // tìm kiếm toàn cục
};
```
- `summary.cards`: `{ label, value, link, tone: 'blue'|'red'|'green'|'orange'|'violet'|'cyan', icon, kind? }` — `kind: 'info'` cho số liệu tham khảo (hiện dưới lời chào), mặc định là việc cần xử lý (vào sổ "Cần bạn xử lý", `tone: 'red'` xếp đầu)
- `summary.lists`: `{ title, link, icon, emptyText, items: [{ title, subtitle, link, badge, badgeColor }] }`
- `link` là đường dẫn giao diện KHÔNG có dấu `#`, ví dụ `/tasks/12`.
- `portal(ctx, user)` (tùy chọn, được phép async) — khối hiển thị trên **Cổng nhân viên** (`/me`), chỉ trả dữ liệu của chính `user`:
  ```js
  portal(ctx, user) → Block | Block[] | null
  Block = { title, icon?, link?, order? /* mặc định 100 */, key?,
            items: [{ label, value, link?, tone?: 'red'|'orange'|'green'|'blue' }],
            list?: [{ title, subtitle?, link?, badge?, badgeColor? }] /* tối đa 8 dòng */, note?, empty? }
  ```
  Lỗi được bắt theo từng khối (khối lỗi hiện "Không tải được"). Module đã khai báo `portal` thì cổng không đọc dữ liệu dự phòng của module đó. Module dữ liệu nhạy cảm (lương) chỉ trả liên kết, không trả số liệu.

### 2.2. Đối tượng `ctx` (dịch vụ lõi)
| Thuộc tính | Công dụng |
|---|---|
| `ctx.db` | `get(sql,...p)`, `all`, `run` → `{id, changes}`, `value`, `insert(table,obj)` → id, `update(table,id,obj)`, `tx(fn)`, `exec` |
| `ctx.http` | `ah` (bọc async), `validate(body, schema, {partial})`, `badRequest/forbidden/notFound/conflict`, `toInt`, `paging`, `now()`, `today()`, `sendCsv(res, ten, cols, rows)`, `unaccent` |
| `ctx.rbac` | `can(user, perm)`, `isAdmin(user)`, `manages(user, otherId)`, `deptHeadOf(uid)` (bỏ qua chính người đó, đi ngược lên phòng cha; không có → `null`), `deptLeaderOf(uid)` (lãnh đạo Ban phụ trách; không có → Giám đốc — **kể cả khi uid chính là Giám đốc**, module phải tự xử lý), `directorId()`, `usersWithRole(code)`, `usersWithPerm(perm, {exact})` (`exact: true` bỏ qua tài khoản quản trị có `*` — dùng khi gửi thông báo nghiệp vụ) |
| `ctx.auth.requirePerm(...perms)` | middleware kiểm tra quyền |
| `ctx.audit.log(req, action, entity, entityId, summary, data)` | nhật ký hoạt động — **bắt buộc** cho mọi thao tác thay đổi dữ liệu |
| `ctx.notify.send(userIds, {type, title, body, link, entity, entityId, actorId})` | thông báo (tự bỏ qua người thực hiện = actorId) |
| `ctx.notify.emit(userIds, module, type, data)` | đẩy sự kiện thời gian thực (không lưu) → trình duyệt nhận `window` event `qtdh:<module>` với `detail = {module, type, data}`; `ctx.notify.isOnline(uid)` |
| `ctx.entities.register(type, {canView, canComment?, canAttach?, title, link, watchers})` | để dùng bình luận & tệp đính kèm chung |
| `ctx.comments` | `add(req, type, id, body, fileIds)`, `list(user, type, id)` |
| `ctx.files` | `attach(user, fileIds, entity, entityId)`, `listFor(entity, id)` |
| `ctx.calendar` | `isWorkingDay(d, hs?)`, `holidaySet()` (truyền `hs` khi lặp nhiều ngày), `workingDaysBetween(from,to)`, `addWorkingDays(from,n)` |
| `ctx.settings` | `get(key, def)`, `set(key, val, userId)` |
| `ctx.scheduler` | `every(name, ms, fn)`, `daily(name, 'HH:MM', fn)` |
| `ctx.tasksService` | `create(user, data, {fileIds, checklist})` → id công việc (dùng khi module khác giao việc; đặt `source_type`, `source_id` để có liên kết ngược), `cancel(user, id, reason)` (hủy việc do module mình tạo — người gọi tự kiểm quyền), `canView(user, task)` |
| `ctx.events` | kênh sự kiện liên module: `ctx.events.on('task.status', ({ task, from, to, user }) => …)` — phát khi công việc đổi trạng thái (bắt đầu, trình duyệt, hoàn thành, trả lại, hủy, mở lại) |
| `ctx.mail` | `isConfigured()`, `enqueue({to, userId, subject, text, html, kind, priority})` (gửi nền, không chặn yêu cầu), `layout({title, lines, button:{label,url}, footer})` → `{text, html}`, `linkFor('/duong-dan')`, `categoryOf(type)`. `ctx.notify.send` tự gửi email cho người đã bật nhóm thông báo tương ứng (nhóm = phần đầu của `type` trước dấu chấm, khớp id module; `comment` là nhóm bình luận) — module không phải gọi thêm gì |
| `ctx.files.imageUpload(maxBytes, nhãn)`, `ctx.files.storeImage(file, thuMuc, tienTo)` | nhận ảnh có kiểm tra loại tệp thật (jpg/png/webp) |
| `ctx.auth.limiter.hit(key, soLan, ms)` | giới hạn tần suất (VD chống dò mật khẩu, mã) |
| `ctx.delegation` | ủy quyền khi vắng (module delegation): `activeFor(userId, scope, at?)` → người đang được `userId` ủy quyền; `principalsOf(delegateId, scope, at?)` → người đang ủy quyền cho `delegateId`; `canActFor(actorId, principalId, scope, at?)`. `scope`: `requests` \| `timeoff` \| `workflow`; không chuyển tiếp. Module mới có bước duyệt nên tính đến ủy quyền khi kiểm quyền, liệt kê "chờ tôi duyệt" và gửi thông báo |
| `ctx.bookingService`, `ctx.esignService`, `ctx.attendanceService` | dịch vụ do module nghiệp vụ gắn vào ctx — luôn kiểm tra tồn tại trước khi dùng |
| `ctx.modules` | danh sách module đã nạp (dùng `ctx.modules.find(m => m.id === 'x')` để gọi hàm liên module, luôn kiểm tra tồn tại) |

### 2.4. Thư viện dùng chung và hợp đồng liên module (từ đợt 3)
| Mục | Cách dùng |
|---|---|
| `server/lib/xlsx.js` | `buildXlsx([{ name, columns:[{label, key \| value(row), type?:'text'\|'number'\|'date', width?}], rows }])` → Buffer .xlsx; `readXlsx(buf)` → `[{ name, rows }]`; `excelSerialToYmd(n)` |
| Xuất Excel | mọi route dùng `sendCsv` tự trả tệp .xlsx thật khi địa chỉ có `?format=xlsx` |
| `server/lib/docx-template.js` | `renderDocx(mauDocx, data)` → .docx; `listPlaceholders(buf)`; `docxText(buf)`. Trong mẫu Word: `{{bien}}`, `{{a.b}}`, lặp dòng bảng `{{#ds}}…{{/ds}}` đặt trong một dòng bảng (có sẵn `{{stt}}`) |
| `server/lib/zip.js` | `createZip([{name, data}])`, `readZip(buf)` → `Map` |
| Route công khai | module xuất `publicRoutes(router, ctx)` → gắn tại `/api/public/<id>`, không cần đăng nhập; bắt buộc tự giới hạn tần suất (`ctx.auth.limiter`) và chỉ trả dữ liệu được phép công khai |
| Sự kiện | `ctx.events.emit(ten, { id, type, title?, actor_id, … })` sau khi ghi CSDL; không kèm dữ liệu nhạy cảm. Tên chuẩn: `task.created`, `task.status`, `task.done`, `request.created/approved/rejected/returned`, `workflow.created/stage/done/failed`, `docs.incoming.created`, `docs.outgoing.issued`, `esign.completed`, `timeoff.approved`, `meeting.created`, `citizen.petition.created`, `gpmb.case.updated`, `tables.record.created` |
| Bàn giao | module xuất `handover: async (ctx, { from, to, dryRun, actor }) => ({ label, count })` để chuyển các mục đang mở của người nghỉ việc/điều chuyển (trang Quản trị gọi tất cả) |
| Bảng dữ liệu | `ctx.tablesService.options(tableId, q, user)` → `[{ id, label }]` cho trường "Từ bảng dữ liệu"; HTTP `GET /api/tables/:id/options?q=` |
| Lõi đợt 3 | `ctx.events.onAny(fn(ten, payload))` (trả hàm hủy), `ctx.events.STANDARD`; `ctx.groups.memberIds(id)`, `groupsOf(uid)`, `list(user)`; `notify.send(..., { action: true })` đánh dấu "Cần xử lý"; `ctx.calendar.workingFraction/dayInfo/isMakeupDay`, `workingDaysBetween(a, b, {fractional:true})` (ngày lễ nửa ngày, ngày làm bù); `userPicker` có "Chọn theo nhóm"; `download(url)` tự cho chọn Excel/CSV; `req.user.is_guest`, `allowedModules`; tài khoản khách bị chặn ở lõi theo `rbac.GUEST_BLOCKED_MODULES` |
| Dịch vụ module đợt 3 | `ctx.workflowService.get/create/advance/fail/rollback`; `ctx.requestsService.linksForTarget/addLink`; `ctx.esignService.createFromFile/getStatus/listBySource/cancel/registerProvider`; `ctx.docsService.reserveNumber/getReservation/markReservationUsed`; `ctx.hrmService.positions/upsertProfile/bankAccounts/taxDependentsAt/createChangeRequest`; `ctx.onboardingService.start`; `ctx.attendanceService.monthSummary(ym)`; `ctx.timeoffService.upsertCompGrant/revokeCompGrant`; `ctx.tablesService.list/options/getRecord/createRecord`; `ctx.ipmService`, `ctx.gpmbService` (thống kê, không dữ liệu người dân) |
| Tệp nhạy cảm | thực thể khai báo `isFileLocked(f)` để chặn xóa tệp (kể cả quản trị); module có dữ liệu cá nhân (GPMB, Tiếp công dân) dùng API tệp riêng để tên tệp không vào nhật ký lõi |
| Biến môi trường | `STRICT_MODULES=1` dừng khởi động khi một module lỗi (mặc định: bỏ qua module lỗi, các module khác vẫn chạy); `DISABLE_JOBS=true` hoặc `1` |

`req.user`: `{ id, username, full_name, department_id, department_name, position_name, title, is_manager, job_group, roles[], perms(Set), managedDeptIds[], totp_enabled, twofa_required, must_setup_2fa, avatar_url }` (khóa TOTP không bao giờ nằm trong `req.user`).

**Dữ liệu nhạy cảm** (lương, chữ ký, tin nhắn riêng): kiểm tra quyền bằng `user.perms.has('xxx')` trực tiếp — tài khoản quản trị (quyền `*`) không tự động đọc được; không chép nội dung vào thông báo, nhật ký, kết quả tìm kiếm.

### 2.3. Quy tắc dữ liệu
- Thời gian lưu dạng chuỗi địa phương `YYYY-MM-DD HH:MM:SS` (dùng `ctx.now()`), ngày `YYYY-MM-DD`.
- Mọi bảng nghiệp vụ có `created_by, created_at, updated_at, deleted_at` (xóa mềm).
- Tên bảng có tiền tố module (`req_...`, `wf_...`, `doc_...`).
- Luôn dùng tham số `?` — KHÔNG ghép chuỗi giá trị người dùng vào SQL.
- Kiểm tra quyền ở máy chủ cho từng thao tác (giao diện chỉ ẩn/hiện nút).

## 3. Giao diện

Module giao diện xuất mặc định:
```js
export default { routes: [ { path: '/requests', render: async (el, ctx) => {...} }, { path: '/requests/:id', render } ] };
```
`ctx`: `{ params, query, path, navigate(path), setQuery(patch, {replace}), setTitle(t), me, store }`.

Module giao diện có thể xuất thêm `onShell({ navigate, store, app })` — chạy một lần sau khi dựng khung (VD: gắn nút nổi, huy hiệu). Nghe sự kiện thời gian thực: `window.addEventListener('qtdh:<module>', (e) => e.detail)`.

Thư viện có sẵn: `pdf-lib` + `@pdf-lib/fontkit` (tạo/đóng dấu PDF; phông tiếng Việt lấy từ `C:\Windows\Fonts\times.ttf` hoặc cấu hình), `qrcode` (tạo mã QR, phía máy chủ), `pdfjs-dist` (hiển thị PDF trên trình duyệt: `import('/vendor/pdfjs/pdf.min.mjs')`, worker `/vendor/pdfjs/pdf.worker.min.mjs`).

Thư viện dùng chung (`public/js/core/ui.js`, `components.js`, `api.js`, `store.js`):
- `html\`...\`` tự thoát dữ liệu (chống XSS). Chỉ dùng `raw()` cho chuỗi tin cậy (không phải dữ liệu người dùng).
- `api.get/post/put/del(path, data)`, `api.upload(files, {entity, entity_id})`.
- `formModal({title, fields, values, onSubmit, onChange(values, form)})` — `form` có `getValues()`, `setValue(name, v)`, `show(name, visible)`; trường: `text|textarea|number|date|datetime|time|select|checkbox|checks|radio|user|users|department|files|section|html`.
- `modal`, `confirmDialog`, `promptDialog`, `toast`, `toastError`, `dropdownMenu`, `pageHead`, `tabs`, `badge`, `statusBadge(map, value)`, `userCell`, `avatar`, `avatars`, `progressBar`, `empty`, `pager`, `download(url)`, `qs(obj)`.
- `mountComments(el, {entity, entityId})`, `mountAttachments(el, {entity, entityId, canUpload})`, `historyTimeline(items)`, `simpleTable`.
- `store.can(perm)`, `store.user(id)`, `store.users`, `store.depts`, `store.hasModule(id)`.
- Sự kiện: `on(el, 'click', '[data-act=save]', handler)`. **Không dùng `onclick="..."`** (CSP chặn script nội tuyến).
- CSS: ưu tiên lớp có sẵn trong `public/css/app.css` (card, table, badge, kanban, week-grid, event, steps, detail-grid, timeline…). Kiểu riêng của module đặt trong `public/css/m-<module>.css` và nạp bằng `loadCss('/css/m-<module>.css')` (từ `ui.js`) khi trang module hiển thị; không sửa `app.css` từ module.
- Hệ thiết kế (theo skill ui-ux-pro-max, hồ sơ Government/Public Service: Accessible & Ethical + Swiss; kiểm tra "mùi AI" theo skill hallmark):
  - Phông tự lưu trữ trong `public/fonts` (SIL OFL): **Lexend** cho tiêu đề và con số (`var(--font-head)`), **Source Sans 3** cho nội dung (`var(--font)`, cỡ 15px). Không nạp phông từ Internet.
  - Màu chủ đạo xanh dương – trắng, chỉ dùng biến ở `:root`: `--ink` (chữ), `--brand`, `--brand-700`, `--brand-400`, `--brand-50`, `--brand-100` (nhận diện, nút chính, liên kết), các dải chuyển màu `--grad-brand`, `--grad-btn`, `--grad-nav`, `--grad-soft`; `--success/--warning/--danger`. Đỏ – vàng chỉ còn trong logo Ban (`--logo-red`, `--gold`). Không viết mã màu trực tiếp trong module.
  - Chữ: viết hoa đầu câu, không dùng nhãn IN HOA giãn chữ; không nối thông tin bằng dấu chấm giữa "A · B" (dùng dấu phẩy); không gắn mũi tên "→" vào nút/liên kết; không đổ bóng thẻ; không dùng biểu tượng cảm xúc thay icon.
  - Logo Ban: `public/img/logo-ban-80.webp` (thanh trên), `logo-ban-320.webp` (đăng nhập), `logo-ban-160.png`, `favicon.ico`; bản gốc `logo-ban-goc.webp`.

Liên kết chéo giữa module (đường dẫn chuẩn): `/me` (Cổng nhân viên), `/dashboard`, `/goals/:id`, `/tasks?view=gantt|calendar`, `/chat/:id`, `/esign/:id`, `/attendance`, `/assets/:id`, `/payroll`, `/booking/:id`, `/onboarding/:id`, `/tasks/:id`, `/requests/:id`, `/workflow/jobs/:id`, `/timeoff/:id`, `/docs/incoming/:id`, `/docs/outgoing/:id`, `/meetings/:id`, `/news/:id`, `/drive?folder=:id`, `/kpi/...`, `/hrm/:userId`.

## 4. Kiểm thử
- Chạy thử với dữ liệu riêng: `set DATA_DIR=...` `set PORT=...` `set ADMIN_PASSWORD=...` rồi `node server/index.js`.
- Tài khoản mẫu: mật khẩu lấy từ `DEFAULT_PASSWORD` (đặt khi chạy thử; không đặt thì tài khoản chỉ có liên kết đặt mật khẩu; bắt đổi ở lần đăng nhập đầu; gọi `POST /api/auth/change-password` để đổi khi kiểm thử API).
- Gọi API cần header `X-Requested-With: qtdh` cho POST/PUT/DELETE và cookie `qtdh_sid` lấy từ `POST /api/auth/login`.
- Kiểm tra cú pháp giao diện: sao chép tệp sang `.mjs` rồi `node --check`.
