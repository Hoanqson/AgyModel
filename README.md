# AgyModel

Giải pháp trọn gói (Gateway cục bộ + Antigravity IDE Extension) do **AgyModel** phát triển và tuỳ biến, giúp bạn chạy các mô hình AI riêng (**ChatGPT Subscription**, **API Keys** như OpenRouter / OpenAI / Anthropic / DeepSeek / Qwen..., và **Local LLM** như Ollama / LM Studio) trực tiếp ngay bên trong **Antigravity IDE** trên Windows.

---

## Demo giao diện

| Bảng điều khiển AgyModel trong Antigravity IDE | Danh sách mô hình hiển thị trong bộ chọn |
| :---: | :---: |
| ![Bảng điều khiển AgyModel](./docs/images/agymodel-panel.png) | ![Bộ chọn mô hình với các mô hình từ AgyModel](./docs/images/agymodel-model-picker.png) |

---

## Tính năng nổi bật

- **Tích hợp trực tiếp vào Antigravity IDE**: Có icon **AgyModel** ngay trên thanh sidebar bên trái (Activity Bar) và nút trạng thái `AgyModel: BẬT/TẮT` ở góc dưới bên phải.
- **Điều khiển Gateway gọn nhẹ**: Bật/tắt tự động và **Khởi động lại Gateway** ngay trong panel.
- **Tự động nhận mô hình trên Windows**: Gán 3 biến môi trường User (`CLOUD_CODE_URL`, `GOOGLE_GEMINI_BASE_URL`, `AICODE_ENDPOINT_URL`) trỏ về `http://127.0.0.1:24180`, giúp mở Antigravity bình thường là nhận mô hình ngay.
- **Tự động đồng bộ & làm mới**: Panel tự cập nhật trạng thái mỗi 5 giây khi đang mở; tự động lấy và đồng bộ mô hình ngay sau khi đăng nhập ChatGPT OAuth xong.
- **An toàn cục bộ**: Mọi lưu lượng đi qua `127.0.0.1:24180`; thông tin tài khoản và API key lưu cục bộ trong `%APPDATA%\agymodel\config.json`, không can thiệp tệp gốc của Antigravity.

---

## Yêu cầu hệ thống

- **Windows 10 / 11** (64-bit)
- **Go 1.26+** (để biên dịch `agymodel.exe`)
- **Node.js** (để kiểm tra cú pháp extension khi đóng gói)
- **Antigravity IDE**

---

## Cài đặt nhanh (1 lệnh)

Mở PowerShell và chạy:

```powershell
cd <thư_mục_agymodel>
powershell -ExecutionPolicy Bypass -File .\scripts\build-and-install.ps1
```

Script sẽ tự động:
1. Biên dịch `agymodel.exe` từ `gateway/` vào `%LOCALAPPDATA%\agymodel\bin\agymodel.exe` và thêm vào User `PATH`.
2. Tạo file tự chạy khi khởi động Windows (`Startup\agymodel.vbs`) và shortcut Start Menu (`AgyModel Gateway`).
3. Đồng bộ cấu hình tích hợp Antigravity (`agymodel sync-antigravity`).
4. Đóng gói `ide-extension\agymodel-1.0.0.vsix` và cài extension `agymodel.agymodel-ide` vào Antigravity IDE.

Sau khi cài xong, vào Antigravity IDE nhấn **`Ctrl+Shift+P`** → **`Developer: Reload Window`** → **Enter** để hiện icon **AgyModel** ở sidebar bên trái.

---

## Hướng dẫn sử dụng

### 1. Tab `Tổng quan`
- Bật công tắc ở góc trên bên phải để tự động khởi chạy Gateway cục bộ (`127.0.0.1:24180`) và thiết lập 3 biến môi trường User trên Windows.
- Lần đầu bật biến môi trường Windows, hãy đóng hẳn Antigravity rồi mở lại một lần để áp dụng.
- Mỗi khi cần nạp lại danh sách mô hình vào RAM, bấm **Khởi động lại Gateway**.

### 2. Tab `Mô hình`
- Hiển thị toàn bộ nhà cung cấp và danh sách mô hình đang chạy.
- Gạt công tắc cạnh từng mô hình để bật/tắt nhanh và tự động đồng bộ lại với Antigravity, hoặc bấm biểu tượng thùng rác để xoá mô hình.

### Kết nối trong tab `Tổng quan`
- **ChatGPT Subscription (Free / Plus / Pro)**:
  1. Bấm nút **+** ở mục *ChatGPT Subscription* để đăng nhập trên trình duyệt vừa mở.
  2. AgyModel tự theo dõi đăng nhập; khi hoàn tất sẽ tự kéo danh sách mô hình (`gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, ...) và khởi động lại Gateway.
- **Local LLM (Ollama / LM Studio / vLLM / llama.cpp)**:
  - Bật sẵn server cục bộ rồi bấm **Quét Local LLM**.
- **Nhà cung cấp API (OpenRouter, OpenAI, Anthropic, DeepSeek, Gemini, Qwen, ...)**:
  - Chọn **Preset**, nhập **Model ID** và **API Key**, rồi bấm **Thêm & Đồng bộ**.

---

## Các lệnh CLI thường dùng

| Lệnh | Công dụng |
|---|---|
| `agymodel serve` | Chạy Gateway cục bộ tại `127.0.0.1:24180` |
| `agymodel doctor --json` | Kiểm tra cấu hình, trạng thái đồng bộ và thăm dò các mô hình |
| `agymodel chatgpt login` | Đăng nhập tài khoản ChatGPT OAuth qua CLI |
| `agymodel chatgpt models --add --sync` | Kéo toàn bộ mô hình ChatGPT vào cấu hình và đồng bộ |
| `agymodel detect-local --add --sync` | Quét Ollama / LM Studio / vLLM trên localhost |
| `agymodel sync-antigravity` | Đồng bộ danh sách mô hình sang Antigravity |

---

## Gỡ cài đặt hoàn toàn

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1
```

Lệnh này sẽ dừng `agymodel.exe`, xoá cấu hình trong `%APPDATA%\agymodel`, gỡ extension `agymodel.agymodel-ide`, xoá Startup/Start Menu shortcut, dọn `PATH` và xoá 3 biến môi trường Windows.

---

## Cấu trúc thư mục

- `gateway/` — Mã nguồn Go của Gateway cục bộ (`./cmd/agymodel`).
- `ide-extension/` — Mã nguồn extension **AgyModel** (`agymodel.agymodel-ide`) cho Antigravity IDE.
- `docs/images/` — Ảnh chụp màn hình demo giao diện.
- `scripts/build-and-install.ps1` — Script build & cài đặt trọn gói.
- `scripts/uninstall.ps1` — Script gỡ cài đặt sạch sẽ.

---

## Tác giả & Bản quyền

- **Phát triển & tuỳ biến AgyModel**: [AgyModel](https://github.com/agymodel/agymodel)
- **Giấy phép**: [MIT](LICENSE)
