# Hướng dẫn triển khai 2 máy với VMware

Mô hình: **Máy thật (Windows)** chạy **Portal + Postman**; **Máy ảo Ubuntu (VMware)** chạy **Academic API + Finance API**.

```
Máy thật Windows (VMnet1: 192.168.174.1)            Máy ảo Ubuntu (VMnet1: 192.168.174.128)
┌─────────────────────────────┐   REST/JSON      ┌──────────────────────────────┐
│ Trình duyệt → Portal :3000  │ ───────────────▶ │ Academic API :3001 (SQLite)  │
│ Postman / Newman            │ ───────────────▶ │ Finance API  :3002 (SQLite)  │
└─────────────────────────────┘                  └──────────────────────────────┘
```

> Trên máy của bạn, card **VMnet1 (Host-only)** đang có IP `192.168.174.1` → máy ảo sẽ nhận IP dạng `192.168.174.x`.
> Dùng Host-only vì **IP ổn định và không phụ thuộc Wi-Fi phòng thi**.

---

## Bước 1 – Tạo máy ảo
1. VMware Workstation → **Create a New Virtual Machine** → chọn file ISO **Ubuntu Server 24.04 LTS** (hoặc Desktop).
2. Cấu hình gợi ý: 2 CPU, 2 GB RAM, 20 GB ổ cứng. Khi cài, tích chọn **Install OpenSSH server**.

## Bước 2 – Cấu hình 2 card mạng
VM → **Settings** → **Network Adapter**:
| Card | Chế độ | Mục đích |
|---|---|---|
| Network Adapter 1 | **NAT** | Máy ảo có Internet để cài Node.js, npm |
| Network Adapter 2 (bấm **Add…**) | **Host-only (VMnet1)** | Mạng demo giữa máy thật ↔ máy ảo |

Khởi động máy ảo, xem IP:
```bash
ip -4 addr        # tìm card có IP 192.168.174.x (thường là ens37), ví dụ 192.168.174.128
```

### (Khuyến nghị) Đặt IP tĩnh cho card Host-only
```bash
sudo nano /etc/netplan/60-hostonly.yaml
```
```yaml
network:
  version: 2
  ethernets:
    ens37:                      # tên card Host-only của bạn
      dhcp4: false
      addresses: [192.168.174.128/24]
```
```bash
sudo chmod 600 /etc/netplan/60-hostonly.yaml && sudo netplan apply
```

## Bước 3 – Cài Node.js trên máy ảo (yêu cầu ≥ 22.13)
```bash
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

## Bước 4 – Chép mã nguồn sang máy ảo
Trên **máy thật** (PowerShell), tại thư mục chứa dự án:
```powershell
# Không chép node_modules
tar --exclude=node_modules --exclude=*.db -czf project.tgz integration-rest-portal
scp project.tgz <user>@192.168.174.128:~
```
Trên **máy ảo**:
```bash
tar -xzf project.tgz && cd integration-rest-portal
cp .env.example .env
npm install --omit=dev
npm run seed
```

## Bước 5 – Mở tường lửa và chạy 2 dịch vụ
```bash
sudo ufw allow 3001/tcp
sudo ufw allow 3002/tcp
npm run start:backend
```
Kiểm tra từ **máy thật**: mở trình duyệt `http://192.168.174.128:3001/docs` và `http://192.168.174.128:3002/docs`.

> Muốn dịch vụ tự chạy nền: `sudo npm i -g pm2 && pm2 start academic-service/src/server.js finance-service/src/server.js --node-args="--disable-warning=ExperimentalWarning"`.

## Bước 6 – Cấu hình Portal trên máy thật
Sửa file `.env` (máy thật):
```ini
ACADEMIC_URL=http://192.168.174.128:3001
FINANCE_URL=http://192.168.174.128:3002
```
```powershell
npm run start:portal
```
Mở `http://localhost:3000` → thanh trạng thái góc phải phải hiện **Academic ● / Finance ●** màu xanh.

## Bước 7 – Chạy kiểm thử tự động cho mô hình 2 máy
- Mở `postman/vm.postman_environment.json`, sửa IP nếu khác `192.168.174.128`.
- `npm run test:vm` (hoặc chọn environment **VMware (2 máy)** trong Postman).

---

## Các thao tác "ăn điểm" khi demo
| Thao tác | Kết quả mong đợi trên Portal |
|---|---|
| Trên máy ảo: `Ctrl+C` dừng dịch vụ (hoặc chỉ dừng Finance) | Finance → `UNREACHABLE`, vẫn hiện thông tin SV + cảnh báo vàng |
| VMware → VM → Settings → Network Adapter 2 → bỏ tích **Connected** | Cả 2 dịch vụ → `TIMEOUT` sau 3 giây → **503**, giao diện không treo |
| Postman: `POST /admin/chaos {"mode":"delay","ms":5000}` vào Finance | `FINANCE_TIMEOUT`, thời gian phản hồi ≈ 3 giây |
| Mở log 2 máy cạnh nhau | Cùng một `X-Request-Id` xuất hiện ở Portal và cả 2 API |

## Sự cố thường gặp
| Hiện tượng | Cách xử lý |
|---|---|
| Máy thật không ping được máy ảo | Kiểm tra card 2 là Host-only VMnet1; `Edit → Virtual Network Editor` xem dải IP của VMnet1 |
| Ping được nhưng không mở được `:3001` | `sudo ufw status`, mở cổng; đảm bảo `.env` có `HOST=0.0.0.0` |
| `node:sqlite` không tồn tại | Node < 22.13 → cài lại bằng NodeSource `setup_lts.x` |
| Phòng thi lỗi máy ảo | Phương án dự phòng: sửa `.env` về `localhost` và chạy `npm start` trên 1 máy |
