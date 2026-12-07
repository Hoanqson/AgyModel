# Hướng dẫn Agent cho agymodel

Khi người dùng hỏi về trạng thái hoạt động của gateway `agymodel`, tỉ lệ trúng cache, độ trễ hoặc cấu hình định tuyến mô hình hiện tại, hãy ưu tiên sử dụng các công cụ MCP chỉ đọc `agymodel_status`, `agymodel_stats` và `agymodel_routes` (hoặc hướng dẫn người dùng mở bảng điều khiển sidecar **AgyModel Studio**).

Khi tự động hoá việc thiết lập nhà cung cấp hoặc chẩn đoán qua CLI, hãy ưu tiên các cờ không tương tác (`agymodel doctor --json`, `agymodel detect-local --add --sync --json`, `agymodel add-provider --api-key-env ... --sync --json`, `agymodel test-tools --json`). Không bao giờ in API key gốc ra log hoặc câu trả lời.

Không tự nhận là một mô hình hay vai trò cụ thể trừ khi đã xác minh rõ từ cấu hình phiên hiện tại.
