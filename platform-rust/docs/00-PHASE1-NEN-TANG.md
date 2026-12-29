# Phase 1 — Nền tảng viết lại bằng Rust (bql-platform)

> **ĐỌC KÈM (29/12/2026):** tệp này nói về **nền kỹ thuật** của việc viết lại bằng Rust — vẫn đúng nguyên.
> Nhưng **thứ tự ưu tiên của cả dự án** nay theo
> [`giao-dien/BANG-DOI-CHIEU-CUOI.md`](giao-dien/BANG-DOI-CHIEU-CUOI.md): **Phase A chân bàn (nền đa cơ quan,
> cách C) → Phase B nhân khuôn → Phase C bù độ sâu tính năng**. Hàng việc: [`song-song/HANG-DOI.md`](song-song/HANG-DOI.md).

> Bản thiết kế nền tảng cho việc viết lại hệ thống **qtdh-bqlda-binhquoi** (CloneBase,
> bản dựng lại 29 module của Base.vn trên Node/Express + SQLite) sang nền tảng **Rust**
> theo chiến lược **strangler-fig** (bóp nghẹt dần). Quyết định hướng: HCTH đã chốt **viết
> lại toàn bộ bằng Rust** (2026-12-08).
>
> Tài liệu này là HỢP ĐỒNG THIẾT KẾ — duyệt xong mới dựng code. Nguồn hiện trạng: audit
> CloneBase (xem `../../CloneBase/docs/` 01–08) và bộ nhớ `banqlda-clonebase-platform`.

## 1. Mục tiêu & nguyên tắc bất biến

1. **Bảo mật là số 1.** Mọi thứ hệ thống Node hiện tại đã làm đúng phải được **giữ hoặc làm
   chặt hơn**, không được thụt lùi:
   - Phân quyền **ở backend**, kiểm **per-request** VÀ **per-object** — không bao giờ chỉ ẩn nút frontend.
   - Không rò dữ liệu chéo qua thao tác ID; PII người dân (CCCD/điện thoại/địa chỉ) cô lập.
   - SQL tham số hóa 100%; chống path-traversal; upload kiểm magic-byte.
   - Secret không nằm trong mã nguồn.
2. **Nâng cấp bắt buộc so với bản Node:**
   - Băm mật khẩu **Argon2id** (thay scrypt) — có đường tương thích để migrate.
   - **TOTP secret mã hóa khi lưu** (bản Node để plaintext).
   - **Bỏ PII/định danh nhân sự thật khỏi mã nguồn** (seed hiện commit username + thông tin tổ chức).
   - Per-object authz thành **tầng chặn cứng (query-scoping)**, không dựa quy ước từng handler.
3. **Test-first.** Không port module nào khi chưa có test đối chiếu hành vi (xem §7).
4. **Strangler-fig, không big-bang.** Node vẫn chạy thật trong suốt quá trình; Rust nuốt dần từng module.
5. **Ranh giới AI phụ:** Antigravity/Gemini **không bao giờ** chạm PII/secret hay code auth (xem §9).

## 2. Chiến lược chuyển đổi (strangler-fig)

```
                 ┌─────────────────────────────┐
  Client (SPA) → │   Gateway Rust (Axum)       │
                 │   - session/auth dùng chung │
                 │   - route /api/<mod> ───────┼──► Rust module  (đã port)
                 │                             │
                 │                   fallback ─┼──► Node app cũ  (chưa port)
                 └─────────────────────────────┘
```

- Gateway Rust đứng trước, **xác thực tập trung** (đọc cookie `qtdh_sid` / Bearer), rồi:
  module đã port → xử lý trong Rust; chưa port → **proxy ngược sang app Node** đang chạy.
- **Giai đoạn chuyển tiếp dùng chung một DB.** Thực tế: Node đang dùng SQLite. Ta không ép
  Node đổi sang PG ngay. Hai lựa chọn (quyết ở §10):
  - **(a)** Rust đọc/ghi thẳng file SQLite chung với Node trong giai đoạn đầu (SQLx hỗ trợ
    SQLite) → chuyển sang PG khi đã port đủ; hoặc
  - **(b)** Dựng PG ngay, đồng bộ 2 chiều tạm cho các bảng dùng chung (phức tạp hơn).
  → Khuyến nghị **(a)**: SQLx-SQLite trước, cắt sang PG ở mốc "đủ module trong Rust".
- Session tương thích: Rust đọc được session do Node tạo (cùng bảng `sessions`, cùng cách
  băm SHA-256 token) → người dùng không phải đăng nhập lại khi một module được chuyển.

## 3. Tech stack & crate chính

| Thành phần | Chọn |
|---|---|
| Async runtime | **tokio** |
| HTTP framework | **axum** + **tower**/`tower-http` (middleware, CSP, rate-limit) |
| DB | **sqlx** (SQLite giai đoạn đầu → **PostgreSQL**), `sqlx migrate` |
| Cache/queue/pubsub | **redis** (SSE pub/sub, hàng đợi email/webhook, rate-limit) — khi cắt sang PG |
| Mật khẩu | **argon2** (Argon2id) |
| TOTP/crypto | **totp-rs** hoặc tự theo RFC6238; **aes-gcm**/`chacha20poly1305` mã hóa TOTP secret; **rand** |
| Serialize | **serde**/`serde_json` |
| Log/trace | **tracing** + `tracing-subscriber` |
| Lỗi | **thiserror** (lib) + **anyhow** (bin) |
| Validate | **validator** hoặc helper riêng theo `validate()` của Node |
| PDF/QR | đánh giá sau (printpdf/`lopdf`; `qrcode`) — module esign/assets port muộn |

## 4. Bố cục cargo workspace

```
bql-platform/
├─ Cargo.toml                 # [workspace]
├─ crates/
│  ├─ platform-core/          # KHÔNG phụ thuộc web: config, db, rbac, auth,
│  │                          #   entity-registry, audit, notify, files, mail,
│  │                          #   scheduler, webhooks, api-tokens, events
│  ├─ platform-web/           # Axum app: middleware, gateway, wiring ctx
│  ├─ platform-migrate/       # công cụ migrate dữ liệu SQLite(Node) → PG
│  └─ modules/
│     ├─ mod-assets/          # mỗi module 1 crate, implement trait Module
│     ├─ mod-kpi/
│     └─ …                    # thêm dần theo lộ trình §8
├─ tests/                     # contract/golden test đối chiếu app Node (§7)
├─ migrations/                # sqlx migrations (schema PG)
└─ docs/                      # tài liệu (file này)
```

- **`ctx` (DI container của Node) → một struct `AppCtx`** giữ các service (Arc<...>), truyền
  vào mọi module — ánh xạ 1-1 với `server/index.js:97`.
- **Hợp đồng module** (ánh xạ từ `server/core/modules.js:4`) thành một **trait Rust**:
  ```rust
  trait Module {
      fn id(&self) -> &str;
      fn permissions(&self) -> &[Perm];
      fn migrations(&self) -> &[Migration];
      async fn seed(&self, ctx: &AppCtx) -> Result<()>;
      fn routes(&self) -> Router<AppCtx>;            // /api/<id>
      fn public_routes(&self) -> Option<Router<AppCtx>>;
      async fn summary(&self, ctx:&AppCtx, u:&User) -> Value;   // Home dashboard
      async fn search(&self, ctx:&AppCtx, u:&User, q:&str) -> Vec<Hit>;
      // handover(), …
  }
  ```
  Khác Node ở chỗ: **đăng ký module compile-time** (không auto-require động) — an toàn hơn.

## 5. Core Platform — thứ tự dựng (bắt buộc làm TRƯỚC module)

Theo đúng các service đã tách sạch trong `server/core/`:
1. **config** (env + file, secret qua env) · **db** (SQLx pool, tx/SAVEPOINT) · **tracing**.
2. **auth**: Argon2id verify/hash + **tương thích đọc hash scrypt cũ** (rehash khi đăng nhập
   thành công); session cookie `qtdh_sid` httpOnly/SameSite=Lax, lưu SHA-256; API token Bearer;
   khóa/đếm đăng nhập sai.
3. **rbac**: perm string + `*`; user groups; guest/token module-scope; **data-scope**
   `managedDeptIds`; hàm `can()`; **tầng query-scoping per-object** (điểm khác biệt cốt lõi §1.2).
4. **entity-registry**: trait `canView/canEdit/canComment/canAttach(user,id)` cho file/comment —
   admin **không** bypass (giữ đúng `files.js:77`).
5. **audit**, **notify (SSE /api/events)**, **files** (disk, blocklist, magic-byte, path-guard),
   **mail** (hàng đợi + backoff), **scheduler**, **webhooks** (HMAC), **events** (bus).
6. **2FA**: TOTP RFC6238 + backup codes (Argon2), **secret mã hóa at-rest**, luồng challenge.

## 6. Dữ liệu & migrate (SQLite→PostgreSQL)

Rủi ro lớn nhất — các "SQLite-ism" phải xử lý:
- `INSERT … ON CONFLICT` → PG hỗ trợ, nhưng **partial unique index** (`WHERE deleted_at IS NULL`)
  phải viết lại đúng cú pháp PG.
- `datetime('now','localtime')` → PG `now()` + timezone rõ ràng (chuẩn hóa **UTC lưu, đổi giờ VN khi hiển thị**).
- **JSON-as-TEXT** (Node tự `JSON.stringify`) → **`jsonb`** + `sqlx` typed.
- Soft-delete `deleted_at` giữ nguyên quy ước.
- `platform-migrate`: đọc `data/app.db`, bơm sang PG, **giữ nguyên định dạng** token/hash để
  không phải reset mật khẩu người dùng (scrypt rehash dần sang Argon2id khi đăng nhập).

## 7. Test-first (điều kiện tiên quyết của mỗi lần port)

- Dựng **bộ test hợp đồng (contract/golden)** chạy đối chiếu **API app Node đang chạy**: với
  cùng input, response Rust phải khớp Node (status, shape, quyền bị chặn đúng chỗ).
- Ưu tiên phủ **các kiểm quyền** (per-object, data-scope, guest/token scope) — vì đó là nơi dễ
  sai nhất và nguy hiểm nhất.
- Bản Node gần như **không có test** → đây là lưới an toàn ta tự dựng. Làm trước khi port
  module tương ứng, không ngoại lệ.

## 8. Lộ trình port module

1. **Core Platform** (§5) + Gateway + proxy fallback sang Node.
2. **Nhóm tự chứa, ít phụ thuộc** (chứng minh pattern): `assets`, `booking`, `goals`, `tables`,
   và **lõi chấm điểm `kpi`** (`kpi/scoring.js` thuần, dễ port verbatim).
3. **`tasks` + event bus** (là hub: docs/citizen/gpmb/meetings/requests đều bám vào) — port sớm.
4. **Cụm nhân sự**: `hrm`/`payroll`/`attendance`/`timeoff`/`onboarding` (chung users/phòng/lịch).
5. **`docs`** (lớn nhất: đánh số giao dịch, mật, gửi ngoài, .docx/Excel).
6. **PII cao — `citizen`, `gpmb`**: thiết kế mã hóa at-rest + field-level access; **làm kỹ, không giao AI phụ**.
7. **`automation`/`webhooks`/`portal`** (phụ thuộc gần như mọi event) — sau cùng.
→ Mốc "cắt SQLite→PostgreSQL" đặt sau bước 2–3 khi đã đủ bảng nằm trong Rust.

## 9. Giao việc cho Antigravity (ranh giới cứng)

- **Được giao** (lệnh lặp/cơ học, sau khi pattern đã chốt): sinh boilerplate CRUD theo khuôn,
  khung migration, khung test theo mẫu, chuyển cơ học file frontend-per-module.
- **TUYỆT ĐỐI KHÔNG giao:** module `citizen`, `gpmb`; mọi code `auth`/`rbac`/entity-registry;
  mọi quyết định kiến trúc; bất cứ gì chứa PII người dân, token, secret.
- Lý do: Antigravity chạy Gemini → dữ liệu ra Google. Mọi output của nó **tôi review** trước khi nhận.

## 10. Việc cần HCTH quyết (trước khi dựng khung)

> **Đã chốt (2026-12-08):** repo đặt **trong CloneBase** tại `CloneBase/platform-rust`;
> dùng **PostgreSQL ngay từ đầu**; toolchain do Claude cài (Rust + Docker Desktop).
> *Ràng buộc môi trường phát sinh:* phiên không có quyền admin và **chưa có WSL2** →
> Docker Desktop cần admin+reboot (chờ HCTH); Rust cài được ngay bằng **GNU toolchain**
> (user-scope). PostgreSQL có thể dựng **bản portable (không cần admin)** nếu không muốn reboot cho Docker.
>
> **ĐỔI (2026-12-09, HCTH chốt):** giai đoạn chuyển tiếp **Rust dùng chung SQLite với Node**
> (phương án (a) ở §2); chỉ cắt sang PostgreSQL khi đủ 29 phân hệ trong Rust. Lý do và hệ quả:
> `01-BAN-GIAO-TU-NODE-DOT3.md` §3.2–3.3.

1. **Tên/vị trí repo**: đề xuất `D:\code banqlda\bql-platform` (có thể đổi). Có tạo Git repo riêng không?
2. **Cài toolchain**: cần **Rust (rustup/cargo)** ngay; **PostgreSQL + Redis** để sau (giai đoạn đầu
   dùng SQLite chung với Node). Có cài **Docker Desktop** để chạy PG/Redis, hay cài PG/Redis trực tiếp?
3. **DB giai đoạn chuyển tiếp**: chốt phương án (a) SQLx-SQLite trước rồi cắt PG (khuyến nghị) hay (b) PG ngay.
