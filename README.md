# BK Schedule Optimizer (HCMUT)

> Công cụ hỗ trợ sinh viên Trường Đại học Bách Khoa - ĐHQG-HCM (HCMUT) phân tích, lọc và tối ưu hóa thời khóa biểu đăng ký môn học.

---

## 🚀 Tính Năng Nổi Bật

1. **Parser dữ liệu đăng ký môn học**:
   - Sao chép và dán trực tiếp dữ liệu từ trang `mybk.hcmut.edu.vn`.
   - Hỗ trợ chuẩn hóa Unicode (NFC/NFD), xử lý cả bảng phân tách bằng Tab hoặc khoảng trắng liên tiếp.
   - Bóc tách đầy đủ cấu trúc: Môn học $\to$ Nhóm lớp (LT & BT/TN) $\to$ Buổi học (Thứ, Tiết, Phòng, Cơ sở, Tuần học).

2. **Lọc nhóm lớp theo nhu cầu**:
   - Lọc nhanh các tiền tố nhóm lớp: Nhóm A (chính quy), Nhóm CC (chất lượng cao), Nhóm L (chương trình liên kết / Dĩ An), Nhóm TN (thí nghiệm).

3. **Mô hình hóa dữ liệu & Tối ưu hóa**:
   - Sử dụng **Bitmasking 12-bit cho Tiết học** và **32-bit cho Tuần học** giúp kiểm tra xung đột thời gian với độ phức tạp $O(1)$.
   - **Ràng buộc cứng (Hard Constraints)**:
     - Không trùng lịch học (cùng Thứ, Tiết, Tuần).
     - Ràng buộc di chuyển 2 cơ sở: Nếu 2 ca học liên tiếp trong cùng ngày diễn ra ở 2 cơ sở khác nhau (CS1 - Q.10 và CS2 - Dĩ An) thì khoảng cách tối thiểu phải từ 2 tiết trở lên (~2 giờ).
   - **Tiêu chí tối ưu mềm (Soft Constraints)**:
     - Số ngày học trong tuần ít nhất (gom ngày).
     - Số ngày học trong tuần nhiều nhất (dàn đều).
     - Ưu tiên các ngày đầu tuần / cuối tuần.
     - Ưu tiên học ca sáng (tiết 1-6) / ca chiều (tiết 7-12).
     - Gom các môn chuyên ngành hoặc đại cương gần nhau trong cùng 1 ngày để giảm tiết trống.

---

## 📁 Cấu Trúc Dự Án

```
bk-schedule-optimizer/
├── index.html               # Giao diện web chính
├── style.css                # CSS thiết kế giao diện
├── install.html             # Trang cài nút "Lấy lịch MyBK" (tạo bởi bridge/build.py)
├── bookmarklet.txt          # Chuỗi javascript:... của nút (tạo bởi bridge/build.py)
├── src/
│   ├── parser.js            # Module bóc tách dữ liệu mybk (dán thủ công)
│   ├── optimizer_model.js   # Mô hình hóa toán học, ràng buộc & chấm điểm
│   ├── app.js               # Logic điều khiển UI và luồng xử lý
│   ├── mybk-client.js       # Nhận dữ liệu từ nút bookmarklet, làm sạch dữ liệu
│   └── mybk-import.js       # Đổi dữ liệu MyBK sang mô hình của parser + panel kết nối
├── bridge/
│   ├── mybk-bridge.src.js   # Mã nguồn nút bookmarklet (chạy trên trang MyBK)
│   └── build.py             # Thu gọn mã, tạo install.html và bookmarklet.txt
├── test_parser.js           # Unit test parser
├── test_parser_full.js      # Unit test bóc tách dữ liệu
├── test_parser_spaces.js    # Unit test xử lý dữ liệu khoảng trắng
├── test_optimizer_model.js  # Unit test mô hình tối ưu
├── test_mybk_import.js      # Unit test bộ chuyển đổi dữ liệu MyBK
└── README.md
```

---


## 🛠️ Hướng Dẫn Sử Dụng

Trang đang chạy tại: https://bk-schedule-optimizer-rho.vercel.app/

### Cách 1: Lấy lịch tự động từ MyBK (khuyên dùng)

1. Mở [install.html](https://bk-schedule-optimizer-rho.vercel.app/install.html), kéo nút **"Lấy lịch MyBK"** lên thanh dấu trang (làm một lần).
2. Vào MyBK, đăng nhập, mở **Đăng ký môn học → Hiệu chỉnh môn học**, rồi bấm nút vừa cài.
3. Tool tự mở và kết nối. Bấm **"Lấy các môn đã đăng ký"** hoặc nhập thêm mã môn để lấy mọi nhóm lớp.

Nút chỉ **đọc** lịch học bằng phiên đăng nhập sẵn có của bạn; không đăng ký, không huỷ, không gửi dữ liệu đi đâu ngoài tool này.
Hãy giữ tab MyBK mở trong lúc dùng tool. Nếu trình duyệt chặn liên lạc giữa 2 tab, bấm **"Tải file JSON"** trong hộp xanh trên MyBK rồi nạp file đó vào tool.

### Cách 2: Dán thủ công

Sao chép bảng lịch của từng môn từ MyBK, dán vào ô nhập liệu và nhấn **"Thêm môn"**.

### Chạy cục bộ

- **Có máy chủ cục bộ (đầy đủ tính năng):** `python -m http.server 3000` (hoặc `npx http-server -p 3000`) trong thư mục dự án,
  build nút với `python bridge/build.py --tool-url http://localhost:3000/index.html --out .`, rồi mở `http://localhost:3000`.
- **Nhấn đúp `index.html` (`file://`):** chỉ dùng được cách dán thủ công, hoặc build `python bridge/build.py --no-tool --out .`
  và nạp file JSON (chỉ lấy được các môn đã đăng ký).

### Triển khai / đổi địa chỉ

Nút bookmarklet gắn cứng địa chỉ tool. Khi đổi địa chỉ (đổi tên repo, tên miền...) phải build lại và người dùng phải cài lại nút:

```bash
python bridge/build.py --tool-url https://bk-schedule-optimizer-rho.vercel.app/ --out .
```

### Hộp thư góp ý

Góp ý được lưu thành các tệp JSON trong Vercel Blob **Private**, theo thư mục `feedback/YYYY-MM-DD/`. Không có API công khai để đọc danh sách góp ý; chủ dự án xem nội dung trong Vercel Dashboard → project → **Storage** → Blob.

Để bật lưu trữ cho một project Vercel mới, tạo một Blob store với quyền **Private** trong tab **Storage** và kết nối store với project ở môi trường Production. Vercel sẽ cấp thông tin xác thực cho API `/api/feedback`.

### Kiểm thử

```bash
node test_parser.js && node test_parser_full.js && node test_parser_spaces.js
node test_optimizer_model.js && node test_mybk_import.js
```
