
## gpmb
- `web/src/router/index.js`: thêm tuyến `/gpmb/cases/:id` → `GpmbView` (thông báo "được giao phụ trách hồ sơ" của backend trỏ tới đường này; GpmbView đã đọc `route.params.id`).

## citizen
- `web/src/router/index.js`: thêm tuyến `/citizen/petitions/:id` và `/citizen/schedule` (thông báo của backend trỏ tới các đường này; hiện chỉ có `/citizen`).

## ipm (lane FE2)
- `web/src/router/index.js`: thông báo của backend trỏ `/ipm/projects/{id}` (kèm `?tab=progress`) và `/ipm/contracts/{id}` nhưng router chỉ có `/ipm` → rơi về `/home`. Cần thêm redirect sang `/ipm?project={id}` và `/ipm?contract={id}` (IpmView đã đọc hai tham số này).

## tables (lane FE2)
- `web/src/router/index.js`: thông báo/tự động hóa của backend trỏ `/tables/{id}?record={rid}` nhưng router chỉ có `/tables` → cần redirect `/tables/:id` sang `/tables?table={id}&record={rid}` (TablesView đã đọc hai tham số này).

## assets (lane FE2)

- `router/index.js`: đổi `path: '/assets'` thành `'/assets/:pathMatch(.*)*'` để liên kết thông báo `/assets/{id}`, `/assets/moves/{id}`, `/assets/audits/{id}`, `/assets/reports?...` mở đúng (AssetsView đã xử lý sẵn).
- Mã QR trỏ `/#/assets/code/<mã>` (kiểu hash của giao diện cũ), router `/ui` (history) chưa nhận; cần chuyển hướng sang `/ui/assets` và tra mã qua `GET /api/assets/lookup`.
