# Agent - Remote Support

Chương trình chạy trên **máy đích (Windows)**, kết nối về backend và thực thi các lệnh điều khiển từ xa.

---

## Yêu cầu

- **Hệ điều hành:** Windows (bắt buộc — do dùng low-level keyboard hook và webcam qua WinForms/OpenCV)
- **Chạy từ source:** .NET SDK 10
- **Chạy từ file .exe:** Không cần cài thêm gì (bản self-contained)

---

## Cấu hình trước khi chạy

Mở file `Program.cs`, tìm dòng kết nối của Agent `var connection = new HubConnectionBuilder()` và đổi URL thành địa chỉ IP thật của máy đang chạy backend:

```csharp
// agent/Program.cs, dòng ~136
.WithUrl("http://Onlycol:5000/remotehub")
```

Ví dụ nếu backend chạy tại IP `192.168.1.100`:

```csharp
.WithUrl("http://192.168.1.100:5000/remotehub")
```

---

## Chạy từ source code

```bash
cd agent
dotnet restore
dotnet run
```

---

## Build file .exe tự chứa (self-contained)

```bash
cd agent
dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true
```

File `.exe` xuất ra tại:
```
agent/bin/Release/net10.0-windows/win-x64/publish/
```

Sao chép file `.exe` sang máy đích và chạy trực tiếp — **không cần cài .NET**.

---

## Hoạt động của agent

- Khi khởi động, agent tự tạo một `machine-id` duy nhất và lưu tại:
  ```
  %LOCALAPPDATA%\RemoteSupportAgent\machine-id.txt
  ```
- Agent kết nối SignalR tới backend, đăng ký máy và gửi heartbeat mỗi **5 giây**.
- Nếu mất kết nối, agent tự động reconnect và đăng ký lại.
- Trạng thái online/offline của máy sẽ hiển thị realtime trên Dashboard của frontend.

---

## Các chức năng agent hỗ trợ

| Chức năng | Mô tả |
|---|---|
| Live screen | Gửi liên tục khung hình màn hình JPEG về backend |
| HD screenshot | Chụp ảnh PNG full-res theo yêu cầu |
| Webcam stream | Gửi liên tục khung hình từ webcam |
| HD webcam snapshot | Chụp ảnh webcam JPEG chất lượng cao |
| Process/App manager | Liệt kê, start, stop process và ứng dụng |
| Keylogger | Theo dõi phím bấm theo active window |
| File download | Đọc và gửi file theo chunk 512 KB |
| System info | Trả về thông tin CPU, RAM, OS... |
| Restart / Shutdown | Thực thi lệnh khởi động lại hoặc tắt máy |

---

## Lưu ý

- Firewall trên máy backend cần mở **cổng 5000 (TCP)** để agent kết nối được.
- Nếu cài agent trên nhiều máy, mỗi máy sẽ có machine-id riêng biệt và tất cả hiển thị trên cùng Dashboard.
