
## gpmb
- `web/src/router/index.js`: thêm tuyến `/gpmb/cases/:id` → `GpmbView` (thông báo "được giao phụ trách hồ sơ" của backend trỏ tới đường này; GpmbView đã đọc `route.params.id`).

## citizen
- `web/src/router/index.js`: thêm tuyến `/citizen/petitions/:id` và `/citizen/schedule` (thông báo của backend trỏ tới các đường này; hiện chỉ có `/citizen`).

## ipm (lane FE2)
- `web/src/router/index.js`: thông báo của backend trỏ `/ipm/projects/{id}` (kèm `?tab=progress`) và `/ipm/contracts/{id}` nhưng router chỉ có `/ipm` → rơi về `/home`. Cần thêm redirect sang `/ipm?project={id}` và `/ipm?contract={id}` (IpmView đã đọc hai tham số này).
