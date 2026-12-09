# Chủ đề 04 – Tích hợp ứng dụng thông qua REST API và cổng thông tin Portal

Hệ thống gồm **3 dịch vụ độc lập**:

| Dịch vụ | Cổng | Vai trò | CSDL |
|---|---|---|---|
| **Academic API** | 3001 | Cung cấp thông tin sinh viên | `academic.db` (riêng) |
| **Finance API** | 3002 | Cung cấp khoản học phí, ghi nhận thanh toán | `finance.db` (riêng) |
| **Portal** | 3000 | Giao diện tra cứu + tổng hợp dữ liệu từ 2 API | *không có* |

Portal **chỉ** lấy và ghi dữ liệu qua REST API (JSON), gọi **song song** 2 dịch vụ với **timeout 3 giây**, đồng thời trang bị 3 cơ chế nâng cao:
- **Circuit Breaker (Cầu dao ngắt mạch)**: Sau 3 lần lỗi liên tiếp, tự ngắt mạch 15 giây để trả phản hồi tức thì (`< 5ms`) thay vì bắt người dùng chờ hết 3 giây timeout.
- **Fallback Cache (Bộ nhớ đệm dự phòng)**: Khi Finance API gặp sự cố, Portal tự động hiển thị bản chụp học phí gần nhất kèm nhãn cảnh báo.
- **Tích hợp 2 chiều (`GET` + `POST`) & `Idempotency-Key`**: Đóng học phí trực tiếp trên Portal, chống trừ tiền đúp khi mạng lag hoặc người dùng bấm đúp.

---

## 1. Chạy nhanh trên 1 máy

Yêu cầu: **Node.js ≥ 22.13** (dùng module `node:sqlite` có sẵn, không cần cài CSDL).

```bash
cp .env.example .env        # Windows: copy .env.example .env
npm install
npm start                   # chạy cả 3 dịch vụ
```

> Trên Windows PowerShell nếu gặp lỗi *"running scripts is disabled"*, dùng `npm.cmd` thay cho `npm`
> (ví dụ `npm.cmd start`) hoặc chạy trong **Command Prompt**.

| Địa chỉ | Nội dung |
|---|---|
| http://localhost:3000 | **Giao diện Portal** |
| http://localhost:3001/docs | Swagger – Academic API |
| http://localhost:3002/docs | Swagger – Finance API |
| http://localhost:3000/docs | Swagger – Portal API |

Tạo lại dữ liệu mẫu: `npm run seed` (hoặc gọi `POST /admin/reset`).
Kiểm chứng toàn bộ CSDL & ràng buộc `CHECK`: `npm run verify:db`.

## 2. Chạy trên 2 máy (máy thật + máy ảo VMware)
Xem hướng dẫn chi tiết: [docs/vmware-setup.md](docs/vmware-setup.md). Trên máy ảo Ubuntu có thể dùng `./run-linux.sh` để chạy nền 2 API và `./run-linux.sh stop` để dừng.

## 3. Danh sách endpoint

### Academic API (`:3001`)
| Method | Endpoint | Mô tả | Mã trạng thái |
|---|---|---|---|
| GET | `/api/v1/students/{student_id}` | Thông tin 1 sinh viên (`^B\d{2}DC[A-Z]{2}\d{3}$`) | 200 · 400 · 404 · 405 · 500 |
| GET | `/api/v1/students?class_name=&major=&status=&page=&limit=` | Danh sách, lọc, phân trang (kèm `count`) | 200 · 400 · 405 · 500 |
| GET | `/health` | Trạng thái dịch vụ & CSDL (`SELECT 1`) | 200 · 503 |

### Finance API (`:3002`)
| Method | Endpoint | Mô tả | Mã trạng thái |
|---|---|---|---|
| GET | `/api/v1/tuitions/{student_id}?semester=` | Khoản học phí + tổng hợp (lọc theo `YYYY-YYYY_HKn`) | 200 · 400 · 404 · 405 · 500 |
| POST | `/api/v1/tuitions/{student_id}/payments` | Ghi nhận thanh toán (trigger DB chống đóng quá nợ) | 201 · 400 · 404 · 405 · 409 · 422 · 500 |
| GET | `/health` | Trạng thái dịch vụ & CSDL (`SELECT 1`) | 200 · 503 |

### Portal (`:3000`)
| Method | Endpoint | Mô tả | Mã trạng thái |
|---|---|---|---|
| GET | `/api/v1/portal/students/{student_id}/overview?semester=&bypass_cache=` | **Tổng hợp** SV + học phí (có Circuit Breaker & Fallback Cache) | 200 · 400 · 404 · 405 · 502 · 503 · 504 |
| POST | `/api/v1/portal/lookup` (alias `/lookup`) | **Tra cứu tổng hợp** qua JSON body (`{"student_id":"B21DCCN001"}`) | 200 · 400 · 404 · 405 · 502 · 503 · 504 |
| POST | `/api/v1/portal/students/{student_id}/payments` | **Đóng học phí qua Portal** (có `Idempotency-Key` chống trừ đúp) | 200 · 201 · 400 · 404 · 405 · 409 · 422 · 502 · 503 · 504 |
| GET | `/api/v1/portal/health` | Trạng thái Portal + 2 API + DB + Cầu dao + Cache | 200 |
| POST | `/api/v1/portal/demo/chaos` | Điều khiển giả lập sự cố ngay trên giao diện Demo Lab | 200 · 400 · 502 |
| POST | `/api/v1/portal/demo/reset` | Đóng lại cầu dao, xoá Cache & khôi phục dữ liệu mẫu | 200 |

### Endpoint quản trị (chỉ phục vụ demo, cần header `X-Admin-Key: demo-admin-key`)
| Method | Endpoint | Mô tả |
|---|---|---|
| GET/POST | `/admin/chaos` | Giả lập sự cố: `{"mode":"normal"}` · `{"mode":"error"}` · `{"mode":"delay","ms":5000}` · `{"mode":"db_error"}` |
| POST | `/admin/reset` | Khôi phục dữ liệu mẫu |

### Định dạng response thống nhất (`snake_case`)
```json
{ "success": true,  "data": { ... }, "meta": { "request_id": "…", "timestamp": "…" } }
{ "success": false, "error": { "code": "STUDENT_NOT_FOUND", "message": "…", "details": [] }, "meta": { … } }
```

## 4. Dữ liệu mẫu để demo (chuẩn PTIT)
| Mã SV | Tình huống |
|---|---|
| `B21DCCN001` | Đủ dữ liệu 2 học kỳ, đã đóng đủ học phí |
| `B21DCCN002` | Nhiều học kỳ, HK2 còn nợ 5.200.000đ + quá hạn |
| `B21DCCN003` … `B23DCVT013` | Các tình huống đa dạng (bảo lưu, tốt nghiệp, GPA biên `4.00` và `0.00`) |
| `B25DCCN014`, `B25DCAT015` | Sinh viên mới (`GPA = null`), có ở Academic nhưng **chưa có học phí** ở Finance |
| `B21DCCN999` | Đúng định dạng nhưng không tồn tại → `404 STUDENT_NOT_FOUND` |
| `ABC123` | Sai định dạng → `400 INVALID_STUDENT_ID` |

## 5. Xử lý lỗi tại Portal
| Academic | Finance | Portal trả về |
|---|---|---|
| OK | OK | **200** đầy đủ |
| OK | 404 | **200** + notice "chưa phát sinh học phí" |
| OK | lỗi / timeout / tắt | **200** `partial: true` + `warnings` |
| 404 | bất kỳ | **404** `STUDENT_NOT_FOUND` |
| lỗi | lỗi | **503** `SERVICES_UNAVAILABLE` |
| timeout | OK | **504** `ACADEMIC_TIMEOUT` |
| lỗi / tắt | OK | **502** `ACADEMIC_SERVICE_UNAVAILABLE` |
| (mã sai định dạng) | – | **400** – không gọi dịch vụ phía sau |

## 6. Kiểm thử
- Import vào Postman: `postman/Chu-de-04.postman_collection.json` + environment `local` hoặc `vm`.
- Kiểm chứng CSDL & ràng buộc `CHECK` / `FOREIGN KEY` / trigger: `npm run verify:db` (29/29 mục kiểm tra).
- Chạy tự động (cần 3 dịch vụ đang chạy): `npm test` → báo cáo HTML tại `reports/newman-report.html`.
- Bộ test gồm **85 request, 254 assertion**: thành công, chuẩn hoá mã có khoảng trắng/chữ thường, lọc theo ngành (`count = 7` / rỗng `200 count = 0`), sinh viên biên `GPA = null`, không tìm thấy, đầu vào không hợp lệ (kể cả tham số mảng `?status=A&status=B` và học kỳ lệch năm `2025-2023_HK1`), SQL injection, chuỗi quá dài, `405 Method Not Allowed`, `400 INVALID_SEMESTER`, `POST /lookup` (`INVALID_REQUEST_BODY`), lọc `X-Request-Id`, `Cache-Control: no-store`, `Idempotency-Key` chống trừ đúp, thanh toán 2 chiều qua Portal, dịch vụ lỗi 500, lỗi CSDL (`503 /health` + `500 DB_ERROR`), timeout, `Circuit Breaker` và `Fallback Cache`.

## 7. Cấu trúc thư mục
```
├─ academic-service/   src/{app,db,seed,server}.js · openapi.yaml · data/academic.db
├─ finance-service/    src/{app,db,seed,server}.js · openapi.yaml · data/finance.db
├─ portal-service/     src/{app,aggregator,serviceClient,resilience,server}.js · public/ (giao diện)
├─ shared/             http.js (response, validate, 405, X-Request-Id, Cache-Control) · chaos.js · docs.js
├─ scripts/            verify-db.js (kiểm chứng CSDL, ràng buộc CHECK & dữ liệu biên)
├─ postman/            collection (85 requests) + 2 environment
├─ docs/               diagrams.md · vmware-setup.md · theory-and-qa.md · anti-pattern/portal-direct-db.js
├─ reports/            báo cáo Newman HTML
└─ run-linux.sh        script chạy/dừng nền trên máy ảo Ubuntu
```

## 8. Tài liệu phục vụ báo cáo, thuyết trình & vấn đáp
- **Lý thuyết, kịch bản demo 7 phút, phân công 3 người & 25 câu hỏi vấn đáp**: [docs/theory-and-qa.md](docs/theory-and-qa.md)
- **Sơ đồ kiến trúc, Sequence Diagram & Flowchart**: [docs/diagrams.md](docs/diagrams.md)
- **Hướng dẫn dựng 2 máy Host + VMware Ubuntu từng bước**: [docs/vmware-setup.md](docs/vmware-setup.md)
- **Ví dụ phản mẫu (đọc thẳng CSDL)**: [docs/anti-pattern/portal-direct-db.js](docs/anti-pattern/portal-direct-db.js)

