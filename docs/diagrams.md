# Sơ đồ hệ thống – Chủ đề 04

## 1. Sơ đồ kiến trúc triển khai (2 máy: máy thật + máy ảo VMware)

```mermaid
flowchart LR
    subgraph HOST["Máy thật Windows - VMnet1 192.168.174.1"]
        B["Trình duyệt"] -->|"HTTP :3000"| P["Portal Service :3000<br/>Giao diện + Aggregator<br/>(không có CSDL)"]
        PM["Postman / Newman"]
    end
    subgraph VM["Máy ảo Ubuntu - VMware - 192.168.174.128"]
        A["Academic API :3001"] --- DA[("academic.db")]
        F["Finance API :3002"] --- DF[("finance.db")]
    end
    P -->|"REST/JSON GET /api/v1/students/{id}"| A
    P -->|"REST/JSON GET /api/v1/tuitions/{id}"| F
    PM -.-> P
    PM -.-> A
    PM -.-> F
```

## 2. Sơ đồ tuần tự – trường hợp thành công

```mermaid
sequenceDiagram
    autonumber
    actor U as Người dùng
    participant W as Giao diện Portal (trình duyệt)
    participant P as Portal Service
    participant A as Academic API
    participant F as Finance API
    U->>W: Nhập "B21DCCN001", bấm Tra cứu
    W->>W: Kiểm tra định dạng ^B\d{2}DC[A-Z]{2}\d{3}$
    W->>P: GET /api/v1/portal/students/B21DCCN001/overview
    P->>P: Kiểm tra lại định dạng (server-side), sinh X-Request-Id
    par Gọi song song, timeout 3 giây
        P->>A: GET /api/v1/students/B21DCCN001 (X-Request-Id)
        A-->>P: 200 OK {student_id, full_name, class_name...}
    and
        P->>F: GET /api/v1/tuitions/B21DCCN001 (X-Request-Id)
        F-->>P: 200 OK {summary, items[]}
    end
    P->>P: Tổng hợp (aggregate)
    P-->>W: 200 OK {data: {student, tuition}, partial: false, sources}
    W-->>U: Hiển thị hồ sơ + bảng học phí
```

## 3. Sơ đồ tuần tự – Finance API không phản hồi

```mermaid
sequenceDiagram
    autonumber
    participant W as Giao diện Portal
    participant P as Portal Service
    participant A as Academic API
    participant F as Finance API
    W->>P: GET /api/v1/portal/students/B21DCCN001/overview
    par
        P->>A: GET /api/v1/students/B21DCCN001
        A-->>P: 200 OK
    and
        P->>F: GET /api/v1/tuitions/B21DCCN001
        Note over P,F: Không phản hồi / tắt dịch vụ / lỗi 500
        P--xF: Huỷ request sau 3000 ms (AbortController)
    end
    P-->>W: 200 OK {partial: true, data.tuition: null, warnings: [FINANCE_TIMEOUT]}
    W-->>W: Hiện thông tin SV + cảnh báo vàng
```

## 4. Lưu đồ xử lý của Portal (kiểm tra đầu vào + quyết định mã trạng thái)

```mermaid
flowchart TD
    S(["Nhận mã sinh viên"]) --> N["trim + viết hoa"]
    N --> V{"Đúng định dạng ^B\d{2}DC[A-Z]{2}\d{3}$?"}
    V -- Không --> E400["400 INVALID_STUDENT_ID<br/>(không gọi dịch vụ)"]
    V -- Có --> C["Gọi song song Academic & Finance<br/>timeout 3s"]
    C --> A{"Kết quả Academic"}
    A -- "404" --> E404["404 STUDENT_NOT_FOUND"]
    A -- "OK" --> F{"Kết quả Finance"}
    F -- "OK" --> R200["200 đầy đủ"]
    F -- "404" --> R200N["200 + notice 'chưa phát sinh học phí'"]
    F -- "Lỗi / timeout" --> R200P["200 partial=true + warning"]
    A -- "Lỗi / timeout" --> FF{"Finance có lỗi?"}
    FF -- Có --> E503["503 SERVICES_UNAVAILABLE"]
    FF -- Không --> T{"Academic timeout?"}
    T -- Có --> E504["504 ACADEMIC_TIMEOUT"]
    T -- Không --> E502["502 ACADEMIC_SERVICE_UNAVAILABLE"]
```

## 5. Sơ đồ trạng thái Cầu dao ngắt mạch (Circuit Breaker) tại Portal

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> OPEN : Lỗi mạng / 5xx / Timeout liên tiếp >= 3 lần
    CLOSED --> CLOSED : Thành công (2xx/404) -> reset bộ đếm lỗi = 0
    OPEN --> HALF_OPEN : Hết thời gian ngắt mạch 15 giây
    OPEN --> OPEN : Từ chối gọi mạng tức thì (< 5ms) + trả Fallback Cache
    HALF_OPEN --> CLOSED : Request thăm dò thành công
    HALF_OPEN --> OPEN : Request thăm dò vẫn thất bại (ngắt tiếp 15s)
```

## 6. Sơ đồ tuần tự – Đóng học phí 2 chiều qua Portal & Chống trừ đúp (`Idempotency-Key`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Sinh viên
    participant W as Giao diện Portal
    participant P as Portal Service (:3000)
    participant F as Finance API (:3002)
    U->>W: Bấm "Đóng phí" 1.000.000đ
    W->>W: Sinh mã Idempotency-Key duy nhất
    W->>P: POST /api/v1/portal/students/B21DCCN002/payments (Idempotency-Key)
    P->>F: POST /api/v1/tuitions/B21DCCN002/payments (X-Request-Id, Idempotency-Key)
    F->>F: Kiểm tra chưa từng xử lý mã này -> Ghi nhận & giảm nợ
    F-->>P: 201 Created {payment_id, idempotent_replayed: false}
    P->>P: Xoá Fallback Cache cũ của B21DCCN002
    P-->>W: 201 Created
    Note over U,F: Giả sử mạng lag, người dùng bấm gửi lặp lại cùng giao dịch
    W->>P: POST lặp lại cùng Idempotency-Key
    P->>F: POST lặp lại cùng Idempotency-Key
    F->>F: Phát hiện trùng Idempotency-Key -> KHÔNG trừ tiền lần 2
    F-->>P: 200 OK (X-Idempotent-Replayed: true)
    P-->>W: 200 OK (báo giao dịch đã xử lý trước đó)
```

## 7. So sánh 3 phương án tích hợp

```mermaid
flowchart TB
    subgraph X["① Tích hợp qua API (dự án này)"]
        P1["Portal"] -->|REST| A1["Academic API"] --> D1[("DB")]
        P1 -->|REST| F1["Finance API"] --> D2[("DB")]
    end
    subgraph Y["② Truy cập trực tiếp CSDL"]
        P2["Portal"] -->|SQL| D3[("academic.db")]
        P2 -->|SQL| D4[("finance.db")]
    end
    subgraph Z["③ Tích hợp hiển thị tại Portal"]
        P3["Trang Portal"] -->|iframe| U1["Web Đào tạo"]
        P3 -->|iframe| U2["Web Tài chính"]
    end
```
