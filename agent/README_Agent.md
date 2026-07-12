# Agent - Remote Support

Chương trình chạy trên **Windows**, kết nối tới backend và thực thi các
lệnh điều khiển từ xa.

## Yêu cầu

-   Windows
-   .NET SDK 10 (chạy từ source)
-   Bản `.exe` self-contained không cần cài .NET

## Cấu hình

Sửa URL backend trong `agent/Program.cs`:

``` csharp
.WithUrl("http://<BACKEND_IP>:5000/remotehub")
```

Ví dụ:

``` csharp
.WithUrl("http://192.168.1.100:5000/remotehub")
```

## Chạy từ source

``` bash
cd agent
dotnet restore
dotnet run
```

## Build `.exe`

``` bash
cd agent
dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true
```

File xuất tại:

``` text
agent/bin/Release/net10.0-windows/win-x64/publish/
```

## Hoạt động

-   Tạo `machine-id` tại:
    `%LOCALAPPDATA%\RemoteSupportAgent\machine-id.txt`
-   Kết nối SignalR, gửi heartbeat mỗi **5 giây**.
-   Tự động reconnect và cập nhật trạng thái online/offline trên
    Dashboard.

## Chức năng

-   Live screen
-   HD screenshot
-   Webcam stream
-   HD webcam snapshot
-   Process/App manager
-   Keylogger (sandbox: chỉ bắt phím trên editor/Office whitelist)
-   File browse/download trong thư mục **SharedFiles** (read-only)
-   System info
-   Restart / Shutdown

## SharedFiles

Thư mục chia sẻ cố định cạnh `agent.exe` (khi chạy source: `bin/.../SharedFiles`).
Client chỉ được xem và tải file trong thư mục này — không upload/sửa/xóa từ xa.
Đặt file cần chia sẻ vào đây trước khi giảng viên tải.

## Lưu ý

-   Mở **TCP 5000** trên máy backend.
-   Mỗi máy có `machine-id` riêng và hiển thị trên cùng Dashboard.
