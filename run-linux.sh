#!/usr/bin/env bash
# Chạy các service nền trên Ubuntu (VMware), log ghi vào logs/.
#   ./run-linux.sh         -> chạy Academic (:3001) + Finance (:3002) cho mô hình 2 máy
#   ./run-linux.sh all     -> chạy cả 3 service (Academic + Finance + Portal)
#   ./run-linux.sh stop    -> dừng các service đang chạy
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p logs

if [ "${1:-}" = "stop" ]; then
  pkill -f "academic-service/src/server.js" || true
  pkill -f "finance-service/src/server.js" || true
  pkill -f "portal-service/src/server.js" || true
  echo "Đã dừng các service."
  exit 0
fi

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
fi

SERVICES=("academic-service" "finance-service")
if [ "${1:-}" = "all" ]; then
  SERVICES+=("portal-service")
fi

for svc in "${SERVICES[@]}"; do
  nohup node --disable-warning=ExperimentalWarning "$svc/src/server.js" > "logs/$svc.log" 2>&1 &
  sleep 1
done

echo "Đã khởi chạy: ${SERVICES[*]}"
echo "Xem log: tail -f logs/*.log | Dừng: ./run-linux.sh stop"
