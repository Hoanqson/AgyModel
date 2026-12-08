<div align="center">

<img src="gateway/plugin/assets/logo.svg" alt="AgyModel logo" width="84" />

# AgyModel

**Local AI Gateway, Sidecar Studio & IDE Extension cho Google Antigravity**

[![Version](https://img.shields.io/badge/version-v1.3.0-FF6B4A?style=flat-square&labelColor=141519)](gateway/CHANGELOG.md)
[![Go >= 1.26](https://img.shields.io/badge/Go-%3E%3D1.26-00ADD8?style=flat-square&logo=go&logoColor=white&labelColor=141519)](#yêu-cầu-hệ-thống)
[![Platforms](https://img.shields.io/badge/platform-Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=141519)](#cài-đặt-nhanh)
[![MIT License](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=141519)](LICENSE)

[Demo](#demo-giao-diện-mô-hình) · [Cài đặt nhanh](#cài-đặt-nhanh) · [Hướng dẫn sử dụng](#hướng-dẫn-sử-dụng) · [Lệnh CLI](#các-lệnh-cli-thường-dùng) · [Gỡ cài đặt](#gỡ-cài-đặt) · [Kiến trúc](gateway/docs/ARCHITECTURE.md) · [Changelog](gateway/CHANGELOG.md)

</div>

<br />

**`AgyModel`** là giải pháp trọn gói gồm **Gateway cục bộ (Go)**, **plugin sidecar AgyModel Studio** và **Antigravity IDE Extension** giúp bạn đưa các mô hình AI tuỳ chỉnh (**API Keys** OpenRouter / OpenAI / Anthropic / DeepSeek / Qwen / nhà cung cấp tuỳ chỉnh, **ChatGPT Subscription OAuth** và **Local LLM** như Ollama / LM Studio / vLLM / llama.cpp) vào chạy trực tiếp bên trong **Google Antigravity** (Desktop App 2.0, IDE và CLI) mà không cần patch file gốc của ứng dụng.

| Nguồn mô hình hỗ trợ | Giao diện điều khiển | Proxy & Đa tài khoản | An toàn cục bộ |
| :---: | :---: | :---: | :---: |
| **API · OAuth · Local**<br><sub>Anthropic · OpenAI · Responses · Tuỳ chỉnh</sub> | **AgyModel Studio**<br><sub>6 tab tiếng Việt · đồng bộ theme gốc</sub> | **Proxy + Pool ChatGPT**<br><sub>Xoay vòng tự động · tự tắt proxy chết</sub> | **`127.0.0.1:24180`**<br><sub>Không patch binary · không log prompt</sub> |

---

## Demo giao diện mô hình

Các mô hình tuỳ chỉnh (`claude-sonnet-4-6`, `qwen3.8-flash`, `deepseek-v4.1-flash`, ...) xuất hiện trực tiếp trong bộ chọn mô hình của Antigravity ngay cạnh các mô hình gốc:

<p align="center">
  <img src="docs/images/agymodel-model-picker.png" alt="Bộ chọn mô hình Antigravity hiển thị các mô hình tuỳ chỉnh từ AgyModel" width="380" />
</p>

---

## Yêu cầu hệ thống

- **Hệ điều hành**: **Linux** (amd64 / arm64) hoặc **Windows 10 / 11** (64-bit)
- **Go 1.26+** (để biên dịch binary `agymodel`)
- **Node.js** (cho sidecar **AgyModel Studio** và kiểm tra cú pháp extension)
- **Google Antigravity** (Desktop App 2.0, IDE hoặc CLI)

---

## Cài đặt nhanh

### Linux

```bash
git clone https://github.com/Hoanqson/AgyModel.git
cd AgyModel/gateway
./install.sh
```

Script sẽ tự động:
1. Đồng bộ plugin nhúng, biên dịch `agymodel` vào `~/.local/bin/agymodel`.
2. Cài dịch vụ chạy nền `systemd --user` (`agymodel.service`) tại `127.0.0.1:24180`.
3. Cài plugin **AgyModel Studio** vào `~/.gemini/config/plugins/agymodel` và đồng bộ cấu hình tích hợp cho Antigravity.

<details>
<summary>Cài đặt thủ công trên Linux (từng bước)</summary>

```bash
git clone https://github.com/Hoanqson/AgyModel.git
cd AgyModel/gateway
cp -r plugin/. internal/plugin/dist/
go build -trimpath -ldflags="-s -w" -o ~/.local/bin/agymodel ./cmd/agymodel
agymodel install
agymodel install-plugin
agymodel sync-antigravity
```

Kiểm tra dịch vụ đang chạy:

```bash
systemctl --user status agymodel.service
agymodel doctor --json
```

</details>

### Windows (PowerShell)

**Cách 1 — Cài trọn gói Gateway + Antigravity IDE Extension (khuyến nghị):**

```powershell
git clone https://github.com/Hoanqson/AgyModel.git
cd AgyModel
powershell -ExecutionPolicy Bypass -File .\scripts\build-and-install.ps1
```

Script sẽ tự động:
1. Biên dịch `agymodel.exe` vào `%LOCALAPPDATA%\agymodel\bin\agymodel.exe` và thêm vào User `PATH`.
2. Tạo tác vụ tự chạy khi khởi động Windows (`Startup\agymodel.vbs`) và shortcut Start Menu.
3. Đồng bộ tích hợp Antigravity (`agymodel sync-antigravity`).
4. Đóng gói và cài đặt `ide-extension\agymodel-1.0.0.vsix` vào Antigravity IDE.

**Cách 2 — Chỉ cài Gateway + Plugin AgyModel Studio:**

```powershell
git clone https://github.com/Hoanqson/AgyModel.git
cd AgyModel\gateway
.\install.ps1
```

> [!TIP]
> Sau khi cài xong, khởi động lại **Antigravity** (hoặc nhấn `Ctrl+Shift+P` → `Developer: Reload Window` trong IDE) để nạp plugin **AgyModel Studio** và danh sách mô hình mới.

---

## Hướng dẫn sử dụng

### 1. Mở AgyModel Studio trong Antigravity
Mở bảng điều khiển **AgyModel Studio** ở khung phụ bên phải Antigravity (hoặc mở trang **Customizations → Installed** và bật plugin **AgyModel**). Nếu Gateway chưa chạy, bấm ngay nút **Khởi động gateway** trên giao diện.

### 2. Kết nối nhà cung cấp (Tab `Kết nối`)
- **Nhà cung cấp API (có sẵn & Tuỳ chỉnh)**:
  - Chọn preset có sẵn (`OpenAI`, `OpenAI Responses`, `Anthropic`, `OpenRouter`, `DeepSeek`, `Groq`, `Qwen`, `Z.ai/GLM`, `Kimi`, `Ollama`, `LM Studio`...) **hoặc chọn `Tuỳ chỉnh (Customize)`** để tự điền toàn bộ **Tên hiển thị**, **Base URL**, **API key**, **Chuẩn API** và **Kiểu header xác thực**.
  - Bấm **Lấy danh sách** để tự quét mô hình từ nhà cung cấp, hoặc nhập thẳng `Model ID` rồi bấm **+ Thêm**.
  - Bấm **Kiểm tra** / **Thử tool** để xác minh kết nối và khả năng gọi công cụ.
- **Local LLM (Ollama / LM Studio / vLLM / llama.cpp)**:
  - Chạy sẵn server cục bộ rồi bấm **Quét cục bộ**.
- **ChatGPT Subscription (Free / Plus / Pro)**:
  - Bấm **+ Thêm tài khoản** (hoặc **Nhập `~/.codex`**) rồi bấm **Lấy & thêm mô hình**. Hỗ trợ xoay vòng nhiều tài khoản theo chiến lược `Fill-First` hoặc `Round-Robin`.

### 3. Quản lý mô hình & đổi tên hiển thị (Tab `Mô hình` & `Kết nối`)
- Gạt công tắc trong tab **Mô hình** để bật/tắt nhanh và tự động đồng bộ vào Antigravity.
- Muốn rút gọn tên hiển thị trong bộ chọn (ví dụ đổi `vendor/claude-sonnet-4-6` thành `claude-sonnet-4-6`): vào tab **Kết nối** → mở **Tham số mô hình** → sửa ô **Tên hiển thị** (giữ nguyên **Model ID nguồn**) → bấm **Lưu & Áp dụng**.

### 4. Cấu hình Proxy, Định tuyến & Giám sát
- **Tab `Proxy`**: thêm danh sách proxy `HTTP(S)` / `SOCKS5`, kiểm tra live/die, tự động xoay vòng và tự tắt proxy chết.
- **Tab `Sử dụng`**: xem số yêu cầu, tỉ lệ trúng cache, độ trễ/TTFT, token theo từng nhà cung cấp và quota trực tiếp từng tài khoản ChatGPT.
- **Tab `Thêm` (`Hoạt động` · `Định tuyến` · `Tích hợp`)**: lọc lịch sử yêu cầu, cấu hình định tuyến thông minh / dự phòng 429–5xx, giới hạn an toàn và đồng bộ `settings.json`.
- **Tab `Nâng cao`**: bật tuỳ chọn **Mở khoá chế độ Orchestrator (gói miễn phí)** nếu cần dùng mô hình AgyModel cho cả Orchestrator và Executor.

---

## Các lệnh CLI thường dùng

| Lệnh | Công dụng |
|---|---|
| `agymodel serve` | Chạy Gateway cục bộ tại `127.0.0.1:24180` |
| `agymodel doctor --json` | Kiểm tra cấu hình, trạng thái đồng bộ và thăm dò các mô hình |
| `agymodel add-provider --preset <tên> --api-key-env <ENV> --model <id> --sync` | Thêm nhà cung cấp qua CLI mà không lưu API key vào lịch sử shell |
| `agymodel detect-local --add --sync` | Quét Ollama / LM Studio / vLLM / llama.cpp trên localhost |
| `agymodel chatgpt login` | Đăng nhập tài khoản ChatGPT OAuth qua CLI |
| `agymodel chatgpt models --add --sync` | Kéo toàn bộ mô hình ChatGPT vào cấu hình và đồng bộ |
| `agymodel test-tools --provider <id> --model <id> --json` | Kiểm tra khả năng gọi tool chuẩn Antigravity |
| `agymodel sync-antigravity` | Đồng bộ danh sách mô hình sang Antigravity (App 2.0 / IDE / CLI) |
| `agymodel install-plugin` | Cài hoặc cập nhật plugin AgyModel Studio |

---

## Gỡ cài đặt

**Linux:**
```bash
# Gỡ dịch vụ nền, desktop hook và các mục AgyModel trong settings.json:
agymodel uninstall

# Xoá sạch cả kho cấu hình, số liệu telemetry và plugin đã cài:
agymodel uninstall --purge
```

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1
```

---

## Cấu trúc thư mục

- `gateway/` — Mã nguồn Go của Gateway cục bộ (`./cmd/agymodel`) và plugin **AgyModel Studio** (`gateway/plugin/`).
- `ide-extension/` — Mã nguồn và gói `.vsix` của extension **AgyModel** cho Antigravity IDE.
- `docs/images/` — Ảnh chụp màn hình demo giao diện.
- `scripts/` — Script cài đặt & gỡ cài đặt cho Windows (`build-and-install.ps1`, `uninstall.ps1`).

---

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE).
