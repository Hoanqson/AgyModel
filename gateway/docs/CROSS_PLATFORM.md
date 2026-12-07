# Hướng dẫn đa nền tảng (Linux / macOS / Windows)

## Đường dẫn mặc định theo hệ điều hành

| Thành phần | Linux | macOS | Windows |
|---|---|---|---|
| Kho cấu hình (Config Vault) | `~/.config/agymodel/config.json` | `~/Library/Application Support/agymodel/config.json` | `%AppData%\agymodel\config.json` |
| Kho lưu Telemetry | `~/.config/agymodel/data/metrics.json` | `~/Library/Application Support/agymodel/data/metrics.json` | `%AppData%\agymodel\data\metrics.json` |
| Cài đặt Antigravity CLI | `~/.gemini/antigravity-cli/settings.json` | `~/.gemini/antigravity-cli/settings.json` | `%USERPROFILE%\.gemini\antigravity-cli\settings.json` |
| Plugin Antigravity | `~/.gemini/config/plugins/agymodel` | `~/.gemini/config/plugins/agymodel` | `%USERPROFILE%\.gemini\config\plugins\agymodel` |
| Dịch vụ chạy nền | `~/.config/systemd/user/agymodel.service` | `~/Library/LaunchAgents/io.agy.agymodel.plist` | `%AppData%\Microsoft\Windows\Start Menu\Programs\Startup\agymodel.vbs` |
| Desktop Hook / Trình khởi chạy | `~/.config/agymodel/env.sh` + Shell RC | `~/Library/Application Support/agymodel/env.sh` + Shell RC | `%AppData%\agymodel\launch-antigravity.cmd` |

> Đặt biến môi trường `AGYMODEL_CONFIG_DIR` để ghi đè thư mục cấu hình & telemetry trên mọi hệ điều hành.

---

## Linux

1. **Cài đặt tệp thực thi (binary):**
   ```bash
   make install-local
   ```
   Đảm bảo `~/.local/bin` đã có trong `PATH` của bạn.
2. **Cài dịch vụ nền & plugin:**
   ```bash
   agymodel install
   agymodel install-plugin
   ```
   Sau đó mở **AgyModel Studio** trong Antigravity (hoặc dùng `agymodel add-provider`, `agymodel detect-local`, `agymodel chatgpt login`) để kết nối các mô hình của bạn.
3. **Kiểm tra dịch vụ & log:**
   ```bash
   systemctl --user status agymodel.service
   journalctl --user -u agymodel.service -n 50 --no-pager
   ```

---

## macOS (Apple Silicon & Intel)

1. **Biên dịch & cài đặt binary:**
   ```bash
   go build -trimpath -ldflags="-s -w" -o agymodel ./cmd/agymodel
   mkdir -p ~/.local/bin
   install -m 755 agymodel ~/.local/bin/agymodel
   ```
2. **Cài đặt LaunchAgent & plugin:**
   ```bash
   agymodel install
   agymodel install-plugin
   ```
   - `agymodel install` ghi tệp `~/Library/LaunchAgents/io.agy.agymodel.plist` (đã thoát ký tự XML cho đường dẫn có ký tự đặc biệt) và nạp qua `launchctl bootstrap` (dự phòng bằng `launchctl load`).
   - Log của Gateway được ghi vào `~/Library/Logs/agymodel.log`.
3. **Xử lý Zsh / `$ZDOTDIR`:**
   - `sync-antigravity` tôn trọng `$ZDOTDIR` nếu được thiết lập, sao lưu tệp RC hiện có sang `.agymodel.bak`, ghi nguyên tử mà vẫn giữ nguyên quyền tệp và khôi phục biến `AGYMODEL_ORIG_*` trong các terminal con.

---

## Windows

1. **Chuẩn bị binary:**
   Biên dịch trên Windows (`go build -trimpath -ldflags="-s -w" -o agymodel.exe .\cmd\agymodel`) hoặc đổi tên `dist/agymodel-windows-amd64.exe` thành `agymodel.exe` rồi đặt vào một thư mục nằm trong User `PATH`.
2. **Cài đặt & khởi chạy Gateway chạy nền:**
   ```powershell
   agymodel.exe install
   agymodel.exe install-plugin
   agymodel.exe doctor
   ```
   - Lệnh `install` tạo `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\agymodel.vbs` (chạy ẩn không hiện cửa sổ console) và khởi chạy Gateway ngay lập tức.
3. **Khởi chạy Antigravity Desktop qua Gateway:**
   - `sync-antigravity` tạo tệp `%APPDATA%\agymodel\launch-antigravity.cmd`, tự động kiểm tra các vị trí:
     - `%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe`
     - `%LOCALAPPDATA%\Antigravity\Antigravity.exe`
     - `%ProgramFiles%\Antigravity\Antigravity.exe`
   - Tạo shortcut trỏ tới `launch-antigravity.cmd` để mở Antigravity Desktop định tuyến sẵn qua `http://127.0.0.1:24180` mà không cần thay đổi biến môi trường toàn hệ thống.

---

## Gỡ cài đặt sạch sẽ

```bash
# Gỡ dịch vụ chạy nền, desktop hook và các mục AgyModel trong settings.json:
agymodel uninstall

# Xoá thêm kho cấu hình, số liệu telemetry và plugin đã cài:
agymodel uninstall --purge
```
