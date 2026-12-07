---
name: agymodel
description: Cấu hình, giám sát và chẩn đoán gateway cục bộ agymodel cho các mô hình tuỳ chỉnh/BYOK, Local LLM và gói ChatGPT trong Google Antigravity.
---

# Cẩm nang Agent cho agymodel

Sử dụng skill này khi người dùng muốn cấu hình mô hình bên thứ ba hoặc mô hình cục bộ trong Antigravity, kiểm tra tình trạng gateway, xem tỉ lệ trúng cache / độ trễ / định tuyến hoặc xử lý sự cố với `agymodel`.

## 1. Giám sát chỉ đọc (Ưu tiên MCP)
Khi MCP server `agymodel-telemetry` đang bật, hãy ưu tiên gọi các công cụ chỉ đọc trước:
- `agymodel_status` — thời gian chạy của gateway, endpoint, trạng thái nhà cung cấp & circuit breaker, trạng thái đồng bộ Antigravity
- `agymodel_stats` — tổng số yêu cầu, tỉ lệ trúng cache, TTFT/độ trễ, thống kê theo từng mô hình, metadata yêu cầu gần đây
- `agymodel_routes` — ánh xạ phân tầng đang hoạt động (`flash`, `flash_lite`, `pro`), lọc tác vụ nền, tự động định tuyến đa phương thức, thứ tự dự phòng

## 2. CLI không tương tác cho Agent (`--json`)
Khi có quyền chạy lệnh shell, mọi tác vụ thiết lập và chẩn đoán phổ biến đều chạy gọn trong một lệnh:
- **Chẩn đoán đầy đủ**: `agymodel doctor --json`
- **Tự quét & thêm runtime cục bộ** (Ollama, LM Studio, vLLM, llama.cpp): `agymodel detect-local --add --sync --json`
- **Thêm nhà cung cấp cloud** (dùng biến môi trường để bảo vệ secret):
  `agymodel add-provider --preset openrouter --api-key-env OPENROUTER_API_KEY --model anthropic/claude-sonnet-4.5 --sync --json`
  Các preset hỗ trợ sẵn: `anthropic`, `openai`, `openai-responses`, `openrouter`, `deepseek`, `groq`, `together`, `fireworks`, `gemini`, `qwen`, `zai`, `kimi`, `ollama`, `lmstudio`, `chatgpt`
- **Kiểm tra khả năng gọi tool**: `agymodel test-tools --provider <id> --model <modelId> --json`
- **ChatGPT Subscription OAuth**: `agymodel chatgpt status --json` / `agymodel chatgpt models --add --sync --json`
- **Đồng bộ Antigravity (App 2.0 / IDE / CLI)**: `agymodel sync-antigravity`

## 3. Giao diện điều khiển
- **AgyModel Studio Sidecar** tích hợp trong Antigravity (App 2.0 / IDE, khung bên phải) — giao diện điều khiển tập trung duy nhất
