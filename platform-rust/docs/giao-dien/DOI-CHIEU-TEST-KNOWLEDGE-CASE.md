# Đối chiếu Thi · Tri thức · Vi phạm (Base Test · Knowledge · Case) ↔ CloneBase

> **Nguồn Base:** 9 bài Base Test + 7 bài Base Knowledge + 6 bài Base Case (skill `base-assistant`).
> **Nguồn CloneBase:** migration `tr_*`, `news_kb_*`, `news_library`, `ast_audit*`, `hrm_violation*`,
> `kpi_violations`, `rc_*`.
>
> Ba phân hệ nhóm A **nhỏ** theo
> [KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md](KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md).
> Đo chung vì cả ba **cho cùng một kết luận**, và kết luận đó là điều đáng giá nhất ở đây.

---

## 0. Kết luận chung đặt trước

Khảo sát xếp cả ba vào *"ta không có đối ứng"*. **Đọc mã thì cả ba đều SAI ở cùng một chỗ:**
năng lực **đã có sẵn trong kho**, chỉ nằm **dưới tên phân hệ khác** và **gắn vào cha khác**.

| Base | Ta tưởng không có | Thực tế nằm ở |
|---|---|---|
| **Test** (ngân hàng câu hỏi, bài thi, phiên thi) | `recruit` không có bài thi | **`tr_quizzes` + `tr_questions` + `tr_attempts`** trong **đào tạo** |
| **Knowledge** (kho tri thức có duyệt) | không có bảng `knowledge` | **`news_kb_*` (5 bảng) + `news_library`** trong **tin nội bộ** |
| **Case** (loại vi phạm, cuộc kiểm tra) | không có bảng `case` | **`hrm_violation_rules` + `hrm_violations` + `kpi_violations` + `ast_audits`** |

Đây là **lần thứ ba trong ngày** cùng một lỗi suýt mắc, và lần này tôi tìm trước khi viết. Quy tắc 3
nói *"đọc khai báo trước khi viết bất kỳ câu nào"*; hệ quả của nó — *"năng lực lõi khoá theo entity
nằm ở tầng lõi, không ở tên phân hệ"* — phải mở rộng thêm một bậc: **năng lực cũng có thể nằm ở một
phân hệ khác hẳn tên.**

---

## 1. Base Test (9 bài) ↔ `tr_quizzes`

### 1.1 Base có ba tầng tách rời

1. **Ngân hàng câu hỏi** (bài 8) + nhập hàng loạt từ Excel (bài 7)
2. **Ngân hàng đề** (bài 5) + **nhóm ngân hàng đề** (bài 9)
3. **Bài test** (bài 4) → **phiên thi** (bài 2)

Cộng: mẫu email (bài 1) và **liên kết bài Test với Hiring** (bài 6).

### 1.2 Ta có một động cơ thi THẬT, nhưng gắn vào khoá học

[`tr_quizzes`](../../crates/platform-core/migrations/) có đủ thứ một kỳ thi cần:

```
time_limit_min      thời gian làm bài
max_attempts        số lần được làm
pass_percent        ngưỡng đạt (mặc định 70)
shuffle_questions   trộn câu hỏi
shuffle_options     trộn đáp án
draw_count          RÚT NGẪU NHIÊN N CÂU   ← chính là "ngân hàng đề"
show_answers        có hiện đáp án sau khi nộp không
```

`tr_questions`: `type` = `single | multi | truefalse | short`, cộng `options`, `correct`, `points`,
`explanation`, `answer_hint`. Và `tr_attempts` ghi từng lượt làm bài.

**Nghĩa là ta đã có: trộn đề, rút đề ngẫu nhiên, giới hạn thời gian, giới hạn số lần, ngưỡng đạt,
bốn kiểu câu hỏi, điểm từng câu, giải thích đáp án.** Base Test 9 bài không có gì vượt khỏi đây.

### 1.3 Khác biệt thật — là chuyện CHA, không phải chuyện động cơ

| # | Khác biệt | Chi tiết |
|---|---|---|
| 1 | **Câu hỏi thuộc về MỘT bài thi** | `tr_questions.quiz_id REFERENCES tr_quizzes(id)` — không có ngân hàng dùng chung. Base tách ngân hàng câu hỏi khỏi bài test để **dùng lại** |
| 2 | **Bài thi thuộc về MỘT khoá học** | `tr_quizzes.course_id REFERENCES tr_courses(id)` — không thi được ngoài khoá học |
| 3 | **Không nối sang tuyển dụng** | `rc_rounds`, `rc_round_results`, `rc_schedules` có vòng thi và lịch thi, nhưng **không tham chiếu `tr_quizzes`**. Đúng bài 6 của Base |
| 4 | Nhập câu hỏi từ Excel | Base có (bài 7); ta chưa — `assets_xlsx.rs` có sẵn hạ tầng |
| 5 | Nhóm ngân hàng đề | Base có (bài 9); ta không |

> **Việc thật ở đây là ĐỔI CHA, không phải dựng động cơ thi.** Với thi tuyển công chức thì `recruit`
> đã có hội đồng, phiếu điểm, ba kiểu chấm, điểm ưu tiên, xử lý `tie` — còn `training` đã có động cơ
> thi. Hai nửa nằm hai nơi và không biết nhau.

---

## 2. Base Knowledge (7 bài) ↔ `news_kb_*`

### 2.1 Ta có 5 bảng + một thư viện tài liệu

`news_kb_categories` · `news_kb_tree` · `news_kb_articles` · `news_kb_versions` · **`news_kb_acks`**

`news_kb_articles`: `category_id`, `title`, `body`, **`body_text`** (bản phẳng để tìm), `tags`,
`version`, `status`, `published_at`, `author_id`, `view_count`.
`news_kb_versions`: lưu từng phiên bản kèm `note`.
**`news_kb_acks`: xác nhận đã đọc** — Base Knowledge 7 bài **không nhắc**.

Và `news_library` — thư viện tài liệu riêng: `doc_type`, `format`, `file_id`, `cover_file_id`,
`issued_date`, **`content_text` + `indexed_at`** (đánh chỉ mục toàn văn), `download_count`.

### 2.2 Khác biệt thật

| # | Khác biệt | Chi tiết |
|---|---|---|
| 1 | **Luồng DUYỆT tài liệu** | Base có hẳn bài *"Cách duyệt tài liệu trong kho tri thức"*. Ta có cột `status` nhưng **mặc định `'published'`** — **không có cổng duyệt**. Đây là khác biệt thật, không phải hiểu nhầm |
| 2 | Ứng dụng điện thoại | Base có bài riêng; ngoài phạm vi đo |
| — | Thư mục phân cấp | **Ta CÓ** (`news_kb_tree`) |
| — | Phiên bản | **Ta CÓ** (`news_kb_versions`), Base 7 bài không nhắc |
| — | Xác nhận đã đọc | **Ta CÓ** (`news_kb_acks`), Base không nhắc |

**Chỉ một mục thiếu thật: cổng duyệt.** Và vì `req_types` đã có `steps` + `req_approvers`
(xem [DOI-CHIEU-EXPENSE.md](DOI-CHIEU-EXPENSE.md) mục 2.3), đây **cũng là việc nối**.

---

## 3. Base Case (6 bài) ↔ `hrm_violation*` · `kpi_violations` · `ast_audits`

### 3.1 Base có gì

Thêm **loại vi phạm** · **trường tùy chỉnh trong loại vi phạm** · **báo cáo một vi phạm** ·
**tạo cuộc kiểm tra LẶP LẠI**.

### 3.2 Ta có gì — ba mảnh, ba nơi

| Mảnh | Nơi | Nội dung |
|---|---|---|
| Luật vi phạm | `hrm_violation_rules` | danh mục hành vi |
| Vi phạm nhân sự | `hrm_violations` | ghi nhận |
| Vi phạm tính điểm | `kpi_violations` | trừ điểm đánh giá, có trần tháng |
| **Cuộc kiểm tra** | **`ast_audits`** | `code`, `name`, `audit_date`, **phạm vi** (`scope_dept_ids`, `scope_category_ids`, `scope_location_ids`, `scope_kind`), `leader_id`, `status`, `conclusion`, `closed_by/at`, cộng `ast_audit_members` và `ast_audit_items` |

`ast_audits` là **một cuộc kiểm kê thật**: có mã, có trưởng đoàn, có **thành viên đoàn**, có phạm vi
theo phòng / nhóm tài sản / địa điểm, có kết luận và người đóng.

### 3.3 Khác biệt thật

| # | Khác biệt | Chi tiết |
|---|---|---|
| 1 | **Cuộc kiểm tra LẶP LẠI** | `ast_audits` **không có trường chu kỳ** — mỗi cuộc là một bản ghi rời. Base có (bài *"Tạo cuộc kiểm tra lặp lại"*). Thiếu thật |
| 2 | **Kiểm tra ngoài tài sản** | `ast_audits` buộc vào tài sản (phạm vi là nhóm tài sản / địa điểm). Base Case kiểm tra **bất kỳ đối tượng nào** |
| 3 | **Trường tùy chỉnh cho loại vi phạm** | `hrm_violation_rules` là danh mục cố định |
| — | Đoàn kiểm tra có thành viên | **Ta CÓ** (`ast_audit_members`) |
| — | Kết luận cuộc kiểm tra | **Ta CÓ** (`ast_audits.conclusion`) |

---

## 4. Việc tiếp (ghi nhận, chưa làm — đều chạm `migrate.rs`)

Cả bốn việc dưới đây đều là **đổi cha hoặc nối**, không phải dựng mới:

- [ ] **Tách ngân hàng câu hỏi khỏi bài thi, tách bài thi khỏi khoá học** — để `recruit` dùng được
      động cơ thi của `training`. Là khâu giữa đang hổng của thi tuyển công chức.
- [ ] **Cổng duyệt cho `news_kb_articles`** — dùng `req_types.steps` + `req_approvers` đã có.
- [ ] **Chu kỳ lặp cho `ast_audits`** — một nhóm cột.
- [ ] Nhập Excel cho ngân hàng câu hỏi — `assets_xlsx.rs` có sẵn.

---

## 5. Điều đáng giá nhất

Khảo sát hôm nay nói *"19 phân hệ ta không có đối ứng"*. Đo sâu bốn phân hệ đầu tiên
(**Expense**, rồi **Test · Knowledge · Case**) thì **cả bốn đều hoá ra có sẵn phần lõi**, nằm dưới
tên khác:

- Chi phí → bộ máy duyệt ở `req_*`
- Thi → động cơ thi ở `tr_*`
- Tri thức → `news_kb_*` + `news_library`
- Vi phạm/kiểm tra → `hrm_violation*` + `ast_audits`

> **Con số "338 bài còn lại" nói quá lên rất nhiều về khối lượng thật.** Phần lớn việc là **nối và
> đổi cha**, không phải dựng phân hệ. Điều này chỉ thấy được khi mở mã ra đọc — và nó củng cố kết
> luận của khảo sát: **thứ chặn thật không nằm trong 338 bài đó, mà ở chỗ nền (chưa có khái niệm
> đơn vị, và quy chế `kpi` nằm trong `include_str!`).**
