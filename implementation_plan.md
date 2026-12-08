# Kế hoạch triển khai: Chỉ định nhóm lớp riêng cho từng môn học (Per-Course Class Group Restriction)

## Bối cảnh & Mục tiêu

Tại trường ĐH Bách Khoa (HCMUT), sinh viên thường có nhu cầu:
- Một số môn học bắt buộc phải đăng ký ở nhóm lớp đặc thù (ví dụ môn Thí nghiệm Vật lý / Thực tập chỉ mở hoặc chỉ được học ở nhóm `TN`, một số môn CLC yêu cầu học nhóm `CC`, hoặc sinh viên chỉ muốn học nhóm `A`).
- Hiện tại, hệ thống chỉ có bộ lọc nhóm lớp dùng chung (Global Filter: A, CC, L, TN). Nếu người dùng tắt `TN` để lọc các môn đại cương thì môn Thí nghiệm cũng bị lọc mất (0 nhóm hợp lệ), dẫn tới thuật toán không tìm được lịch.
- **Mục tiêu**: Cho phép người dùng **chỉ định riêng các nhóm lớp (ví dụ TN, A, CC, L) cho từng môn học cụ thể**. Môn nào có chỉ định riêng sẽ ghi đè bộ lọc chung; các môn còn lại vẫn dùng bộ lọc mặc định.

---

## Đề xuất giải pháp kỹ thuật

### 1. Mô hình dữ liệu (Data Model)
Trên mỗi đối tượng môn học `course` trong `allCourses`:
- `course.selectedGroupTypes`: `string[] | null`
  - `null` (hoặc rỗng): Mặc định — môn này kế thừa bộ lọc chung toàn cục.
  - `['TN']`: Chỉ định riêng — chỉ dùng các nhóm lớp có tiền tố `TN` (ví dụ `TN01_TN01`, `TN02_TN02`).
  - `['A', 'CC']`: Chỉ định riêng — chỉ dùng các nhóm lớp có tiền tố `A` hoặc `CC`.
- `course.disabledGroupCodes`: `string[]` (tuỳ chọn): Danh sách mã nhóm lớp cụ thể mà người dùng muốn loại trừ thủ công (nếu muốn bỏ qua 1 lớp giờ xấu/giảng viên không hợp).

### 2. Giao diện người dùng (Clean / Minimalism UI)

#### A. Tại danh sách môn học đã thêm (`#coursesSection`):
Trên mỗi thẻ môn học (`.course-chip`), bổ sung hàng nút pill lọc nhanh nhóm lớp có trong môn đó:
- Tự động nhận diện các nhóm lớp thực tế của môn (ví dụ: `A (2)`, `CC (4)`, `TN (3)`).
- Hiển thị các pill:
  - `[Tất cả]`: Trạng thái mặc định (dùng bộ lọc chung hoặc toàn bộ nhóm).
  - `[TN (3)]`: Nhấp vào để **chỉ định nhanh môn này chỉ học nhóm TN** (1-click action).
  - `[A (2)]`, `[CC (4)]`: Có thể chọn 1 hoặc nhiều nhóm lớp mong muốn.
- Cảnh báo trực quan nếu vô tình lọc hết nhóm: hiển thị nhãn `⚠️ 0 nhóm khả dụng`.
- Các nút pill có `event.stopPropagation()` để không gây xung đột với thao tác nhấp vào xem chi tiết môn.

#### B. Tại chi tiết môn học (`#resultSection`):
- Chuyển thanh `#resultFilters` thành bộ lọc nhóm dành riêng cho môn đang được chọn:
  - Hiển thị rõ: *Chỉ định nhóm lớp xếp lịch cho môn: [Mã MH]*
  - Các nút chọn nhóm lớp linh hoạt cho môn hiện tại.
  - Trong từng thẻ nhóm lớp (`.group-card`): Thêm nút toggle nhỏ `[✓ Xếp lịch]` / `[✕ Bỏ qua]` để người dùng có thể loại trừ từng nhóm lớp đơn lẻ nếu muốn.

#### C. Tại bước Tối ưu lịch học (`#optimizeSection`):
- Giữ lại bộ lọc chung toàn cục (`#filterA`, `#filterCC`, `#filterL`, `#filterTN`) nhưng đặt tại Step 3 với ghi chú rõ ràng:
  *"Bộ lọc nhóm lớp mặc định (áp dụng cho các môn không có chỉ định riêng; các môn đã chỉ định riêng ở bước 2 sẽ tự động ghi đè)."*

### 3. Tích hợp thuật toán tối ưu (`handleOptimize`)
Khi chuẩn bị danh sách nhóm lớp cho solver:
- Nếu môn có `course.selectedGroupTypes` (đã chỉ định riêng): chỉ lấy các nhóm thuộc các loại nhóm này (bỏ qua bộ lọc chung).
- Nếu môn không có chỉ định riêng: áp dụng bộ lọc chung (`filterA`, `filterCC`, `filterL`, `filterTN`).
- Loại trừ các nhóm nằm trong `course.disabledGroupCodes`.
- Nếu có môn bị 0 nhóm, thông báo rõ môn đó để người dùng điều chỉnh.

### 4. Lưu trạng thái (State Persistence)
- `StateManager` tự động lưu `allCourses` (đã chứa `selectedGroupTypes` và `disabledGroupCodes`) vào `localStorage` kèm TTL 24h.
- Khi người dùng quay lại hoặc F5, các chỉ định nhóm riêng cho từng môn được tự động khôi phục nguyên vẹn.

---

## User Review Required

> [!NOTE]
> Mặc định ban đầu khi thêm môn: Môn sẽ ở trạng thái `Tất cả` (kế thừa bộ lọc chung). Người dùng có thể nhấp vào pill `TN` (hoặc loại nhóm tương ứng) trên thẻ môn học để kích hoạt chỉ định riêng chỉ với 1 cú nhấp chuột.

---

## Proposed Changes

### Logic & Giao diện

#### [MODIFY] [src/app.js](file:///c:/Users/hdanh/agy-projects/project1/src/app.js)
- Thêm hàm trích xuất loại nhóm lớp: `getGroupType(groupCode)` và `getCourseGroupTypes(course)`.
- Cập nhật `renderCoursesList()`: hiển thị các pill chọn nhóm lớp trực tiếp trên từng chip môn học.
- Cập nhật `renderCourseDetail()`: đồng bộ bộ lọc nhóm lớp cho môn đang xem, bổ sung toggle từng nhóm cụ thể.
- Thêm các hàm xử lý sự kiện: `toggleCourseGroupType(courseIdx, type)` và `toggleSpecificGroup(courseIdx, groupCode)`.
- Cập nhật `handleOptimize()`: áp dụng logic ghi đè (ưu tiên per-course override, sau đó mới đến global filter).
- Cập nhật `StateManager`: lưu trữ và khôi phục cấu hình nhóm lớp từng môn.

#### [MODIFY] [index.html](file:///c:/Users/hdanh/agy-projects/project1/index.html)
- Bố trí lại vị trí bộ lọc chung trong `#optimizeSection` để mạch giao diện tự nhiên và trực quan.
- Tăng version script lên `v=13` để tránh cache trình duyệt.

#### [MODIFY] [style.css](file:///c:/Users/hdanh/agy-projects/project1/style.css)
- Thêm style cho `.course-chip__groups-filter`, `.groups-filter__pills`, `.filter-pill` (hỗ trợ cả Light mode & Dark mode tối giản).
- Thêm style cho nút toggle nhóm lớp trong `.group-card`.
- Tăng version CSS lên `v=13`.

---

## Verification Plan

### Automated Tests
- Chạy kiểm thử tự động với tập dữ liệu chứa nhiều nhóm lớp (`node test_optimizer_model.js`).
- Viết kịch bản test kiểm tra logic lọc theo môn:
  - Môn 1 chỉ định `TN`: chỉ lấy các nhóm `TN`.
  - Môn 2 dùng bộ lọc chung `A`: chỉ lấy các nhóm `A`.
  - Kiểm tra solver tìm ra thời khóa biểu hợp lệ kết hợp cả 2 môn.

### Manual Verification
1. Mở trang web với theme Sáng và Tối.
2. Thêm dữ liệu mẫu có cả nhóm A và CC, thêm dữ liệu môn có nhóm TN.
3. Nhấp pill `TN` trên môn thí nghiệm -> xác nhận chỉ nhóm TN được dùng.
4. Chạy tối ưu lịch học và kiểm tra kết quả hiển thị đúng các nhóm đã chỉ định.
5. F5 lại trang để xác nhận trạng thái lưu trữ của từng môn trong `localStorage`.
