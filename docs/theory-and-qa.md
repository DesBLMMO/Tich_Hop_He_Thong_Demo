# Lý thuyết, Kịch bản Demo & Bộ câu hỏi Vấn đáp – Chủ đề 04

Tài liệu này dùng trực tiếp để viết **Báo cáo Word**, làm **Slide thuyết trình** và ôn tập **Vấn đáp** cho nhóm 3 thành viên.

---

## Phần 1. Kiến thức Lý thuyết Cốt lõi (20% điểm)

### 1.1. Application Interface Integration (Tích hợp qua giao diện ứng dụng)
Trong 4 phong cách tích hợp hệ thống kinh điển (File Transfer, Shared Database, Remote Procedure Invocation / API, Messaging), **Application Interface Integration** là phương thức các ứng dụng độc lập giao tiếp với nhau thông qua các **hợp đồng giao diện (API Contract)** được định nghĩa rõ ràng, thay vì chia sẻ cơ sở dữ liệu nội bộ.
- Mỗi ứng dụng đóng gói (encapsulate) dữ liệu và logic nghiệp vụ riêng (**Database per Service**).
- Ứng dụng gọi (Consumer) chỉ biết **Endpoint, Input, Output**, không cần biết bên trong viết bằng ngôn ngữ gì hay lưu bảng CSDL tên là gì.

### 1.2. REST API & 6 ràng buộc kiến trúc
REST (Representational State Transfer) là phong cách kiến trúc cho hệ thống phân tán trên nền HTTP:
1. **Client – Server**: Tách biệt giao diện/nơi gọi (Portal) và nơi lưu trữ/xử lý nghiệp vụ (Academic, Finance).
2. **Stateless (Phi trạng thái)**: Mỗi HTTP Request phải chứa đầy đủ thông tin cần thiết (URL, Header, Body); server không lưu session của client giữa các lần gọi.
3. **Cacheable**: Phản hồi có thể đánh dấu cho phép lưu đệm để tăng tốc.
4. **Uniform Interface (Giao diện thống nhất)**: Tài nguyên định danh bằng URI (`/api/v1/students/B21DCCN001`), thao tác qua biểu diễn (JSON), thông điệp tự mô tả (HTTP Method + Status Code + `Content-Type`).
5. **Layered System (Hệ thống phân lớp)**: Client không biết mình đang gọi thẳng server gốc hay đi qua API Gateway / Load Balancer / Portal Aggregator.
6. **Code-on-Demand (tuỳ chọn)**: Server có thể trả mã thực thi (như JS cho trình duyệt).

### 1.3. JSON, Endpoint, Request/Response, HTTP Methods & Mã trạng thái
- **JSON (JavaScript Object Notation)**: Định dạng trao đổi dữ liệu dạng văn bản nhẹ (`key: value`), dễ đọc với người và parse cực nhanh trên mọi ngôn ngữ; gọn hơn nhiều so với XML/SOAP.
- **Endpoint**: Địa chỉ cụ thể của một tài nguyên kết hợp với phương thức HTTP, ví dụ `GET http://192.168.174.128:3001/api/v1/students/B21DCCN001`.
- **HTTP Methods & Tính chất**:

| Method | Ý nghĩa | Safe (Không đổi dữ liệu) | Idempotent (Gọi N lần như 1 lần) | Ví dụ trong dự án |
|---|---|:---:|:---:|---|
| `GET` | Đọc tài nguyên | Có | Có | Lấy thông tin SV, lấy học phí |
| `POST` | Tạo mới / thực thi nghiệp vụ | Không | **Không** | Ghi nhận 1 lần đóng học phí (`201 Created`) |
| `PUT` | Thay thế toàn bộ tài nguyên | Không | Có | Cập nhật toàn bộ hồ sơ SV |
| `PATCH` | Cập nhật một phần tài nguyên | Không | Tuỳ cách cài | Sửa riêng số điện thoại |
| `DELETE` | Xoá tài nguyên | Không | Có | Huỷ bản ghi |

- **Ví dụ HTTP Request / Response nguyên bản**:

```http
GET /api/v1/students/B21DCCN001 HTTP/1.1
Host: 192.168.174.128:3001
Accept: application/json
X-Request-Id: tc36-demo
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
X-Request-Id: tc36-demo
Cache-Control: no-store

{
  "success": true,
  "data": {
    "student_id": "B21DCCN001",
    "full_name": "Nguyễn Văn An",
    "date_of_birth": "2003-03-15",
    "gender": "Nam",
    "email": "annv.21cn001@demo.ptit.local",
    "class_name": "D21CQCN01-B",
    "major_code": "CN",
    "major_name": "Công nghệ thông tin",
    "enrollment_year": 2021,
    "gpa": 3.45,
    "status": "STUDYING"
  },
  "meta": {
    "request_id": "tc36-demo",
    "timestamp": "2026-12-04T02:00:00.000Z"
  }
}
```

- **Mã trạng thái HTTP dùng thực tế trong dự án**:
  - `200 OK`: Tra cứu thành công (hoặc Portal trả dữ liệu từng phần kèm `partial: true`).
  - `201 Created`: Tạo giao dịch thanh toán thành công (kèm header `Location`).
  - `400 Bad Request`: Mã SV sai định dạng (`ABC123`), JSON lỗi cú pháp, số tiền âm.
  - `401 Unauthorized`: Gọi `/admin/*` thiếu hoặc sai `X-Admin-Key`.
  - `404 Not Found`: Không tồn tại sinh viên (`B21DCCN999`) hoặc chưa có học phí (`B25DCCN014`).
  - `405 Method Not Allowed`: Gọi sai phương thức HTTP (ví dụ gửi `POST` lên endpoint chỉ hỗ trợ `GET`, kèm header `Allow: GET`).
  - `409 Conflict`: Đóng tiền vào khoản phí đã `PAID` (xung đột trạng thái).
  - `422 Unprocessable Entity`: Đúng cú pháp nhưng vi phạm quy tắc nghiệp vụ (đóng vượt số tiền còn nợ).
  - `500 Internal Server Error`: Lỗi nội bộ tại một dịch vụ.
  - `502 Bad Gateway`: Portal nhận phản hồi lỗi / không kết nối được tới dịch vụ bắt buộc (Academic API).
  - `503 Service Unavailable`: Cả hai dịch vụ phía sau đều ngừng hoạt động.
  - `504 Gateway Timeout`: Dịch vụ bắt buộc (Academic API) không phản hồi sau 3000 ms.

---

### 1.4. Phân biệt 3 phương thức tích hợp (Câu hỏi trọng tâm của đề)

| Tiêu chí | 1. Tích hợp qua API (Application Interface) | 2. Truy cập trực tiếp CSDL (Shared Database) | 3. Tích hợp hiển thị tại Portal (UI / Presentation Integration) |
|---|---|---|---|
| **Cơ chế** | Ứng dụng gọi nhau qua REST API (HTTP/JSON). Portal đóng vai trò **API Aggregator** gộp dữ liệu rồi mới render. | Ứng dụng mở kết nối SQL đọc/ghi thẳng vào bảng CSDL của ứng dụng khác (xem file mẫu `docs/anti-pattern/portal-direct-db.js`). | Trang Portal chỉ ghép giao diện từ nhiều hệ thống con (ví dụ nhúng `<iframe>`, Portlet, Micro-frontend) mà không trộn dữ liệu ở tầng dưới. |
| **Mức độ phụ thuộc (Coupling)** | **Lỏng (Loose coupling)** – chỉ phụ thuộc hợp đồng JSON. | **Rất chặt (Tight coupling)** – đổi tên cột/bảng là làm sập ứng dụng khác. | **Rất lỏng về code**, nhưng phụ thuộc giao diện từng web con. |
| **Đóng gói nghiệp vụ** | **Tốt** – quy tắc tính nợ, `OVERDUE`, validate đều nằm một chỗ duy nhất ở Finance API. | **Kém** – Portal phải tự viết lại câu SQL tính tổng nợ → trùng lặp logic, dễ lệch số liệu. | Mỗi khung tự hiển thị phần riêng, **rất khó tổng hợp chéo** dữ liệu từ 2 nguồn vào cùng 1 phép tính/báo cáo. |
| **Bảo mật & Phân quyền** | Kiểm soát chặt tại tầng API (Token/Key, Rate limit, chỉ lộ đúng trường cần thiết). | Rủi ro cao: lộ thông tin kết nối DB, khó giới hạn quyền tới từng dòng/nghiệp vụ. | Phải giải quyết Single Sign-On (SSO) giữa các trang nhúng, dễ vướng CORS/X-Frame-Options. |
| **Khả năng phân tán (2 máy/Cloud)** | Rất dễ – giao tiếp chuẩn HTTP qua mạng (như mô hình Host ↔ VMware của nhóm). | Khó & nguy hiểm khi mở cổng DB qua mạng rộng, nghẽn cổ chai tại 1 DB. | Tải nhiều trang con cùng lúc trên trình duyệt người dùng. |
| **Xử lý khi 1 bên lỗi** | Chủ động đặt Timeout, Circuit Breaker, trả **Partial Response** mượt mà. | Câu lệnh JOIN liên DB hoặc kết nối treo kéo sập toàn bộ truy vấn. | Một khung `iframe` hiện trang lỗi trắng/xấu, khó kiểm soát đồng nhất. |

> **Kết luận trong dự án của nhóm**: Nhóm kết hợp **Tích hợp qua REST API ở tầng dịch vụ** (giữa Portal Backend ↔ Academic API & Finance API) và **Hiển thị hợp nhất tại Portal** cho người dùng cuối – vừa giữ tính độc lập của từng phòng ban (Đào tạo, Tài chính), vừa cho trải nghiệm tra cứu một cửa duy nhất.

---

## Phần 2. Phân công Nhóm 3 Thành viên & Kịch bản Demo 7 Phút

### 2.1. Phân công rõ ràng (ai làm phần nào bảo vệ phần đó)
| Thành viên | Phần phụ trách kỹ thuật | Phần trình bày khi bảo vệ |
|---|---|---|
| **Thành viên 1** | Lý thuyết REST/HTTP, bảng so sánh 3 cách tích hợp + file `anti-pattern`, **Academic API** (`academic-service`) | Mở đầu, Lý thuyết & So sánh giải pháp, thiết kế Academic API |
| **Thành viên 2** | Dựng máy ảo **VMware Ubuntu**, mạng Host-only + tường lửa, **Finance API** (`finance-service`: GET học phí & POST thanh toán) | Kiến trúc 2 máy Host–VM, thiết kế Finance API, demo POST thanh toán & tắt dịch vụ trên VM |
| **Thành viên 3** | **Portal Service** (`serviceClient` timeout, `aggregator` gọi song song, giao diện Web), bộ kiểm thử **Postman + Newman** | Luồng tích hợp song song, xử lý lỗi/timeout, chạy demo Portal + Postman/Newman |

### 2.2. Kịch bản Demo trực tiếp (7 phút – ăn trọn 35% + 15%)
1. **Phút 1 – Chứng minh kiến trúc phân tán 2 máy**:
   - Cho xem IP máy ảo Ubuntu (`ip -4 addr`: `192.168.174.128`) đang chạy Academic (`:3001`) và Finance (`:3002`).
   - Cho xem máy thật Windows đang chạy Portal (`:3000`) với `.env` trỏ sang IP máy ảo + thanh trạng thái góc phải hiện 2 chấm xanh.
   - Mở nhanh 3 trang `/docs` (Swagger UI).
2. **Phút 2 – Luồng thành công & các trường hợp dữ liệu trên Portal**:
   - Bấm chip `B21DCCN002` → hiện đầy đủ thông tin SV + bảng học phí còn nợ/quá hạn + khung **Luồng tích hợp** hiển thị rõ 2 URL gọi sang máy ảo và thời gian phản hồi (ms).
   - Bấm `B25DCCN014` → có SV (`GPA = null`) nhưng chưa phát sinh học phí (`notice` màu xanh).
   - Bấm `B21DCCN999` → HTTP `404` không tìm thấy SV.
3. **Phút 3 – Kiểm tra đầu vào 2 lớp (Client & Server)**:
   - Bấm `ABC123` → trình duyệt chặn ngay tại ô nhập (tiết kiệm băng thông).
   - Tích *"Bỏ qua kiểm tra phía trình duyệt"* rồi bấm lại `ABC123` → Portal Server trả `400 INVALID_STUDENT_ID` và khung Luồng tích hợp ghi rõ **không gọi dịch vụ phía sau**.
4. **Phút 4–5 – Điểm ăn tiền nhất: Xử lý lỗi khi một API không phản hồi**:
   - **Cách 1 (trực quan trên VM)**: Trên máy ảo tắt Finance API (hoặc dùng Postman bật `E1 - Finance trả lỗi 500` / `E3 - Finance chậm 5 giây`).
   - Tra cứu lại `B21DCCN002` trên Portal → sau tối đa **3 giây** (không chờ hết 5s!), Portal vẫn hiển thị đầy đủ hồ sơ sinh viên, kèm hộp cảnh báo vàng *"Dịch vụ Học phí tạm thời không khả dụng (FINANCE_TIMEOUT)"* (`partial: true`).
   - Mở 2 cửa sổ terminal (Windows & Ubuntu) cạnh nhau chỉ vào cùng một mã `X-Request-Id` trên log.
5. **Phút 6 – Minh diễn Postman (GET/POST & mã lỗi)**:
   - Mở Postman chạy `F5 - POST thanh toán 1.000.000đ` (`201 Created`) → quay lại Portal tra cứu `B21DCCN002` thấy **Còn nợ giảm ngay 1.000.000đ** (chứng minh dữ liệu thật đi qua API).
   - Chạy thử `F7` (`422` đóng quá số nợ) và `F8` (`409` khoản đã đóng đủ).
6. **Phút 7 – Khả năng chạy lại tự động (Newman)**:
   - Gõ `npm run test:vm` (hoặc `npm.cmd test`) → toàn bộ 83 requests / 248 assertions xanh 100%, mở file `reports/newman-report.html` cho giảng viên xem báo cáo kiểm thử trực quan.

---

