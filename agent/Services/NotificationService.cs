using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace Agent.Services;

/// <summary>
/// Cửa sổ thông báo / xác nhận trên máy agent.
/// Thread-safe — có thể gọi từ bất kỳ thread nào.
/// Dùng Win32 để ép cửa sổ lên foreground (TopMost alone không đủ với console app).
/// </summary>
public static class NotificationService
{
    // ── Win32: ép cửa sổ lên trên cùng ────────────────────────────────────────

    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_SHOWWINDOW = 0x0040;
    private const int SW_RESTORE = 9;

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr processId);

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(
        IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

    /// <summary>
    /// Ép form lên foreground — vượt qua foreground-lock của Windows.
    /// </summary>
    private static void ForceToFront(Form form)
    {
        if (form.IsDisposed || !form.IsHandleCreated) return;

        var handle = form.Handle;

        form.WindowState = FormWindowState.Normal;
        form.Visible = true;
        form.TopMost = true;

        ShowWindow(handle, SW_RESTORE);
        SetWindowPos(handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
        BringWindowToTop(handle);

        var foreground = GetForegroundWindow();
        if (foreground != IntPtr.Zero && foreground != handle)
        {
            uint foreThread = GetWindowThreadProcessId(foreground, IntPtr.Zero);
            uint thisThread = GetCurrentThreadId();
            if (foreThread != thisThread)
            {
                AttachThreadInput(thisThread, foreThread, true);
                SetForegroundWindow(handle);
                AttachThreadInput(thisThread, foreThread, false);
            }
            else
            {
                SetForegroundWindow(handle);
            }
        }
        else
        {
            SetForegroundWindow(handle);
        }

        form.Activate();
        form.BringToFront();
        form.Focus();
    }

    private static void WireForceToFront(Form form)
    {
        form.Load += (_, _) => ForceToFront(form);
        form.Shown += (_, _) =>
        {
            ForceToFront(form);
            // Retry ngắn — một số máy chặn focus ngay lúc Shown
            var retry = new System.Windows.Forms.Timer { Interval = 80 };
            retry.Tick += (_, _) =>
            {
                retry.Stop();
                retry.Dispose();
                if (!form.IsDisposed) ForceToFront(form);
            };
            retry.Start();
        };
        form.Activated += (_, _) =>
        {
            if (!form.TopMost) form.TopMost = true;
        };
    }

    // ── Info window (thay toast) ──────────────────────────────────────────────

    /// <summary>
    /// Hiển thị cửa sổ thông báo giữa màn hình, tự đóng sau <paramref name="durationMs"/>.
    /// </summary>
    public static void ShowToast(string title, string message, int durationMs = 5000)
        => ShowInfoWindow(title, message, durationMs);

    public static void ShowInfoWindow(string title, string message, int durationMs = 5000)
    {
        var t = new Thread(() =>
        {
            Application.EnableVisualStyles();
            using var form = BuildInfoForm(title, message, durationMs);
            Application.Run(form);
        });
        t.SetApartmentState(ApartmentState.STA);
        t.IsBackground = true;
        t.Start();
    }

    private static Form BuildInfoForm(string title, string message, int durationMs)
    {
        var form = new Form
        {
            Text            = title,
            Width           = 420,
            Height          = 200,
            StartPosition   = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox     = false,
            MinimizeBox     = false,
            ShowInTaskbar   = true,
            TopMost         = true,
            BackColor       = Color.FromArgb(20, 23, 32),
            ForeColor       = Color.White,
        };

        var accent = new Panel
        {
            Dock      = DockStyle.Top,
            Height    = 4,
            BackColor = Color.FromArgb(37, 99, 235),
        };

        var lblTitle = new Label
        {
            Text      = title,
            Font      = new Font("Segoe UI", 11f, FontStyle.Bold),
            ForeColor = Color.White,
            Left = 16, Top = 20, Width = 370, Height = 28,
            TextAlign = ContentAlignment.MiddleLeft,
        };

        var lblMsg = new Label
        {
            Text      = message,
            Font      = new Font("Segoe UI", 9.5f),
            ForeColor = Color.FromArgb(180, 190, 205),
            Left = 16, Top = 54, Width = 370, Height = 52,
            TextAlign = ContentAlignment.TopLeft,
        };

        var btnOk = new Button
        {
            Text      = "OK",
            Left      = 150, Top = 118, Width = 100, Height = 32,
            BackColor = Color.FromArgb(37, 99, 235),
            ForeColor = Color.White,
            FlatStyle = FlatStyle.Flat,
            Font      = new Font("Segoe UI", 9.5f),
            DialogResult = DialogResult.OK,
        };
        btnOk.FlatAppearance.BorderSize = 0;
        btnOk.Click += (_, _) => form.Close();

        form.Controls.AddRange(new Control[] { accent, lblTitle, lblMsg, btnOk });
        form.AcceptButton = btnOk;

        var timer = new System.Windows.Forms.Timer { Interval = durationMs };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            timer.Dispose();
            if (!form.IsDisposed) form.Close();
        };
        form.Shown += (_, _) => timer.Start();
        form.FormClosed += (_, _) =>
        {
            timer.Stop();
            timer.Dispose();
        };

        WireForceToFront(form);
        return form;
    }

    // ── Power action dialog (shutdown / restart) ──────────────────────────────

    /// <summary>
    /// Dialog xác nhận shutdown/restart với đếm ngược.
    /// Trả về <c>true</c> nếu nhấn "Đồng ý"; <c>false</c> nếu Hủy hoặc hết giờ.
    /// </summary>
    public static bool ShowPowerActionDialog(string actionLabel, int timeoutSeconds = 30)
    {
        bool proceed = false;
        var done = new ManualResetEventSlim(false);

        var t = new Thread(() =>
        {
            Application.EnableVisualStyles();
            proceed = RunPowerDialog(actionLabel, timeoutSeconds);
            done.Set();
        });
        t.SetApartmentState(ApartmentState.STA);
        t.IsBackground = true;
        t.Start();

        done.Wait(TimeSpan.FromSeconds(timeoutSeconds + 5));
        return proceed;
    }

    private static bool RunPowerDialog(string actionLabel, int timeoutSeconds)
    {
        bool cancelled = true;
        int remaining = timeoutSeconds;

        using var form = new Form
        {
            Text            = $"Yêu cầu {actionLabel}",
            Width           = 480,
            Height          = 260,
            StartPosition   = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox     = false,
            MinimizeBox     = false,
            ShowInTaskbar   = true,
            TopMost         = true,
            BackColor       = Color.FromArgb(20, 23, 32),
            ForeColor       = Color.White,
        };

        var lblIcon = new Label
        {
            Text      = "⚠",
            Font      = new Font("Segoe UI", 24f),
            ForeColor = Color.FromArgb(239, 68, 68),
            Left = 0, Top = 16, Width = 450, Height = 44,
            TextAlign = ContentAlignment.MiddleCenter,
        };

        var lblTitle = new Label
        {
            Text      = $"Yêu cầu {actionLabel} từ client",
            Font      = new Font("Segoe UI", 11f, FontStyle.Bold),
            ForeColor = Color.White,
            Left = 10, Top = 66, Width = 430, Height = 28,
            TextAlign = ContentAlignment.MiddleCenter,
        };

        var lblSub = new Label
        {
            Text      = "Nhấn \"Đồng ý\" để cho phép, \"Hủy\" hoặc chờ hết giờ để từ chối.",
            Font      = new Font("Segoe UI", 8.5f),
            ForeColor = Color.FromArgb(139, 149, 168),
            Left = 10, Top = 94, Width = 430, Height = 22,
            TextAlign = ContentAlignment.MiddleCenter,
        };

        var lblCountdown = new Label
        {
            Text      = CountdownText(remaining),
            Font      = new Font("Segoe UI", 10f),
            ForeColor = Color.FromArgb(200, 200, 200),
            Left = 10, Top = 120, Width = 430, Height = 26,
            TextAlign = ContentAlignment.MiddleCenter,
        };

        var btnCancel = new Button
        {
            Text      = "Hủy",
            Left      = 108, Top = 162, Width = 108, Height = 30,
            BackColor = Color.FromArgb(239, 68, 68),
            ForeColor = Color.White,
            FlatStyle = FlatStyle.Flat,
            Font      = new Font("Segoe UI", 10f),
        };
        btnCancel.FlatAppearance.BorderSize = 0;

        var btnConfirm = new Button
        {
            Text      = "Đồng ý",
            Left      = 232, Top = 162, Width = 120, Height = 30,
            BackColor = Color.FromArgb(37, 99, 235),
            ForeColor = Color.White,
            FlatStyle = FlatStyle.Flat,
            Font      = new Font("Segoe UI", 10f),
        };
        btnConfirm.FlatAppearance.BorderSize = 0;

        form.Controls.AddRange(new Control[] { lblIcon, lblTitle, lblSub, lblCountdown, btnCancel, btnConfirm });

        var timer = new System.Windows.Forms.Timer { Interval = 1000 };
        timer.Tick += (_, _) =>
        {
            remaining--;
            lblCountdown.Text = CountdownText(remaining);
            if (remaining <= 0) { cancelled = true; timer.Stop(); form.Close(); }
        };

        btnCancel.Click += (_, _) => { cancelled = true; timer.Stop(); form.Close(); };
        btnConfirm.Click += (_, _) => { cancelled = false; timer.Stop(); form.Close(); };

        WireForceToFront(form);
        form.Shown += (_, _) => timer.Start();
        form.ShowDialog();
        timer.Dispose();

        return !cancelled;
    }

    private static string CountdownText(int secs) =>
        $"Tự động TỪ CHỐI sau {secs} giây nếu không có xác nhận...";

    // ── Connect approval dialog ───────────────────────────────────────────────

    /// <summary>
    /// Dialog xin phép kết nối với countdown.
    /// Trả về <c>true</c> nếu Cho phép; <c>false</c> nếu Từ chối hoặc hết giờ.
    /// </summary>
    public static bool ShowConnectApprovalDialog(string machineDisplayName, int timeoutSeconds = 15)
    {
        bool approved = false;
        var done = new ManualResetEventSlim(false);

        var t = new Thread(() =>
        {
            Application.EnableVisualStyles();
            approved = RunConnectDialog(machineDisplayName, timeoutSeconds);
            done.Set();
        });
        t.SetApartmentState(ApartmentState.STA);
        t.IsBackground = true;
        t.Start();

        done.Wait(TimeSpan.FromSeconds(timeoutSeconds + 5));
        return approved;
    }

    private static bool RunConnectDialog(string machineDisplayName, int timeoutSeconds)
    {
        bool approved = false;
        int remaining = timeoutSeconds;

        using var form = new Form
        {
            Text            = "Yêu cầu kết nối từ xa",
            Width           = 460,
            Height          = 220,
            StartPosition   = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox     = false,
            MinimizeBox     = false,
            ShowInTaskbar   = true,
            TopMost         = true,
            BackColor       = Color.FromArgb(20, 23, 32),
            ForeColor       = Color.White,
        };

        var lblTitle = new Label
        {
            Text      = "Yêu cầu kết nối từ xa",
            Font      = new Font("Segoe UI", 11f, FontStyle.Bold),
            ForeColor = Color.White,
            Left = 10, Top = 18, Width = 420, Height = 28,
            TextAlign = ContentAlignment.MiddleCenter,
        };

        var label = new Label
        {
            Text      = $"Client muốn kết nối vào máy [{machineDisplayName}].\nTự động từ chối sau {remaining} giây...",
            Font      = new Font("Segoe UI", 9.5f),
            ForeColor = Color.FromArgb(180, 190, 205),
            Left = 10, Top = 52, Width = 420, Height = 52,
            TextAlign = ContentAlignment.MiddleCenter,
        };

        var btnAllow = new Button
        {
            Text      = "Cho phép",
            Left      = 85, Top = 120, Width = 120, Height = 36,
            BackColor = Color.FromArgb(37, 99, 235),
            ForeColor = Color.White,
            FlatStyle = FlatStyle.Flat,
            Font      = new Font("Segoe UI", 10f),
        };
        btnAllow.FlatAppearance.BorderSize = 0;

        var btnDeny = new Button
        {
            Text      = "Từ chối",
            Left      = 235, Top = 120, Width = 120, Height = 36,
            BackColor = Color.FromArgb(239, 68, 68),
            ForeColor = Color.White,
            FlatStyle = FlatStyle.Flat,
            Font      = new Font("Segoe UI", 10f),
        };
        btnDeny.FlatAppearance.BorderSize = 0;

        form.Controls.AddRange(new Control[] { lblTitle, label, btnAllow, btnDeny });

        var timer = new System.Windows.Forms.Timer { Interval = 1000 };
        timer.Tick += (_, _) =>
        {
            remaining--;
            label.Text = $"Client muốn kết nối vào máy [{machineDisplayName}].\nTự động từ chối sau {remaining} giây...";
            if (remaining <= 0)
            {
                timer.Stop();
                form.Close();
            }
        };

        btnAllow.Click += (_, _) =>
        {
            timer.Stop();
            approved = true;
            form.Close();
        };

        btnDeny.Click += (_, _) =>
        {
            timer.Stop();
            form.Close();
        };

        WireForceToFront(form);
        form.Shown += (_, _) => timer.Start();
        form.ShowDialog();
        timer.Dispose();

        return approved;
    }
}
