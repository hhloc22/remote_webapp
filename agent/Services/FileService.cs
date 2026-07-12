using System;
using System.Threading.Tasks;
using System.Text.Json;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using Microsoft.AspNetCore.SignalR.Client;

namespace Agent.Services;

public class FileService
{
    // ── Chunk size: 512 KB per SignalR message ─────────────────────────────
    private const int ChunkSize = 512 * 1024;

    /// <summary>
    /// Thư mục chia sẻ cố định cạnh agent.exe (hoặc thư mục chạy).
    /// Client chỉ được browse/download trong phạm vi này.
    /// </summary>
    public static string GetSharedRoot()
    {
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "SharedFiles"));
        Directory.CreateDirectory(root);
        return root;
    }

    /// <summary>
    /// Resolve path yêu cầu về đường dẫn tuyệt đối nằm trong SharedFiles.
    /// </summary>
    public static bool TryResolveSharedPath(string? requested, out string fullPath, out string? error)
    {
        var root = GetSharedRoot();
        var rootFull = Path.GetFullPath(root).TrimEnd('\\', '/');
        var rootPrefix = rootFull + Path.DirectorySeparatorChar;

        if (string.IsNullOrWhiteSpace(requested)
            || requested.Trim() is "." or "\\" or "/" or "SharedFiles")
        {
            fullPath = rootFull;
            error = null;
            return true;
        }

        var raw = requested.Trim();
        string candidate;
        try
        {
            if (Path.IsPathRooted(raw))
                candidate = Path.GetFullPath(raw);
            else
                candidate = Path.GetFullPath(Path.Combine(rootFull, raw));
        }
        catch (Exception ex)
        {
            fullPath = rootFull;
            error = $"Invalid path: {ex.Message}";
            return false;
        }

        candidate = candidate.TrimEnd('\\', '/');
        if (!candidate.Equals(rootFull, StringComparison.OrdinalIgnoreCase)
            && !candidate.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
        {
            fullPath = rootFull;
            error = "Access denied: chỉ được truy cập thư mục SharedFiles";
            return false;
        }

        fullPath = candidate;
        error = null;
        return true;
    }

    private static string ToRelativeDisplay(string fullPath, string root)
    {
        var rootFull = Path.GetFullPath(root).TrimEnd('\\', '/');
        var full = Path.GetFullPath(fullPath).TrimEnd('\\', '/');
        if (full.Equals(rootFull, StringComparison.OrdinalIgnoreCase))
            return "SharedFiles";

        var prefix = rootFull + Path.DirectorySeparatorChar;
        if (full.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            return "SharedFiles\\" + full[prefix.Length..];

        return "SharedFiles";
    }

    private static bool ShouldShowDirectory(DirectoryInfo info)
    {
        var attrs = info.Attributes;
        if (attrs.HasFlag(FileAttributes.System) || attrs.HasFlag(FileAttributes.Hidden))
            return false;
        return true;
    }

    // ── Browse directory (chỉ trong SharedFiles) ───────────────────────────
    public Task<object> BrowseDirectoryAsync(string path)
    {
        var root = GetSharedRoot();

        if (!TryResolveSharedPath(path, out var resolved, out var resolveError))
            return Task.FromResult<object>(new
            {
                error = resolveError,
                path = root,
                sharedRoot = root,
                relativePath = "SharedFiles",
                items = Array.Empty<object>(),
            });

        if (!Directory.Exists(resolved))
            return Task.FromResult<object>(new
            {
                error = "Directory not found",
                path = resolved,
                sharedRoot = root,
                relativePath = ToRelativeDisplay(resolved, root),
                items = Array.Empty<object>(),
            });

        var items = new List<object>();

        try
        {
            foreach (var d in Directory.GetDirectories(resolved))
            {
                try
                {
                    var info = new DirectoryInfo(d);
                    if (!ShouldShowDirectory(info))
                        continue;

                    items.Add(new
                    {
                        name = info.Name,
                        fullPath = info.FullName,
                        isDirectory = true,
                        size = (long)0,
                        lastModified = info.LastWriteTimeUtc.ToString("O"),
                        extension = (string?)null,
                    });
                }
                catch { /* skip inaccessible */ }
            }

            foreach (var f in Directory.GetFiles(resolved))
            {
                try
                {
                    var info = new FileInfo(f);
                    items.Add(new
                    {
                        name = info.Name,
                        fullPath = info.FullName,
                        isDirectory = false,
                        size = info.Length,
                        lastModified = info.LastWriteTimeUtc.ToString("O"),
                        extension = info.Extension.ToLowerInvariant(),
                    });
                }
                catch { /* skip inaccessible */ }
            }
        }
        catch (UnauthorizedAccessException)
        {
            return Task.FromResult<object>(new
            {
                error = "Access denied",
                path = resolved,
                sharedRoot = root,
                relativePath = ToRelativeDisplay(resolved, root),
                items = Array.Empty<object>(),
            });
        }
        catch (Exception ex)
        {
            return Task.FromResult<object>(new
            {
                error = ex.Message,
                path = resolved,
                sharedRoot = root,
                relativePath = ToRelativeDisplay(resolved, root),
                items = Array.Empty<object>(),
            });
        }

        return Task.FromResult<object>(new
        {
            path = resolved,
            sharedRoot = root,
            relativePath = ToRelativeDisplay(resolved, root),
            items,
        });
    }

    // ── Chunked streaming download (chỉ file trong SharedFiles) ────────────
    public async Task StreamFileAsync(
        string filePath,
        string machineId,
        string requestId,
        string targetConnId,
        HubConnection connection)
    {
        if (!TryResolveSharedPath(filePath, out var resolved, out var resolveError))
        {
            await connection.InvokeAsync("OnFileChunkError", machineId, requestId, targetConnId,
                resolveError ?? "Access denied");
            return;
        }

        if (!File.Exists(resolved))
        {
            await connection.InvokeAsync("OnFileChunkError", machineId, requestId, targetConnId, "File not found");
            return;
        }

        var fileName = Path.GetFileName(resolved);
        long fileSize;
        try
        {
            fileSize = new FileInfo(resolved).Length;
        }
        catch (UnauthorizedAccessException)
        {
            await connection.InvokeAsync("OnFileChunkError", machineId, requestId, targetConnId, "Access denied");
            return;
        }

        int totalChunks = (int)Math.Ceiling((double)fileSize / ChunkSize);
        if (totalChunks == 0) totalChunks = 1;

        try
        {
            using var fs = new FileStream(resolved, FileMode.Open, FileAccess.Read, FileShare.Read,
                bufferSize: ChunkSize, useAsync: true);

            var buffer = new byte[ChunkSize];
            int chunkIndex = 0;

            while (true)
            {
                int bytesRead = await fs.ReadAsync(buffer.AsMemory(0, ChunkSize));
                if (bytesRead == 0) break;

                var chunk = bytesRead == ChunkSize ? buffer : buffer[..bytesRead];
                var base64 = Convert.ToBase64String(chunk);

                await connection.InvokeAsync("OnFileChunk",
                    machineId, requestId, targetConnId,
                    chunkIndex, totalChunks, base64, fileName, fileSize);

                chunkIndex++;
            }
        }
        catch (UnauthorizedAccessException)
        {
            await connection.InvokeAsync("OnFileChunkError", machineId, requestId, targetConnId, "Access denied");
        }
        catch (Exception ex)
        {
            await connection.InvokeAsync("OnFileChunkError", machineId, requestId, targetConnId, ex.Message);
        }
    }

    // ── Legacy helpers (kept for backward compat) ─────────────────────────
    public Task<object> ListFilesAsync(string payload)
        => BrowseDirectoryAsync(payload);

    public async Task<object> DownloadFileAsync(string payload)
    {
        if (!TryResolveSharedPath(payload, out var resolved, out var error))
            return new { error };

        if (!File.Exists(resolved))
            return new { error = "File not found" };

        var bytes = await File.ReadAllBytesAsync(resolved);
        var base64 = Convert.ToBase64String(bytes);
        return new { fileName = Path.GetFileName(resolved), data = base64 };
    }

    public Task<object> UploadFileAsync(string payload)
        => Task.FromResult<object>(new { error = "Upload is disabled. SharedFiles is read-only for clients." });

    public Task<object> DeleteFileAsync(string payload)
        => Task.FromResult<object>(new { error = "Delete is disabled. SharedFiles is read-only for clients." });
}
