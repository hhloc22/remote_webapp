using System;
using System.Threading.Tasks;
using System.Text;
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

    private static string NormalizeBrowsePath(string path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return @"C:\";

        path = path.Trim();

        // Keep drive roots intact: "D:" and "D:\" should stay as "D:\"
        if (path.Length == 2 && char.IsLetter(path[0]) && path[1] == ':')
            return path + "\\";
        if (path.Length == 3 && char.IsLetter(path[0]) && path[1] == ':' && (path[2] == '\\' || path[2] == '/'))
            return path[..2] + "\\";

        // For non-root paths, remove trailing separators for consistency
        return path.TrimEnd('\\', '/');
    }

    private static bool ShouldShowDirectory(DirectoryInfo info)
    {
        var attrs = info.Attributes;
        // Hide OS-managed/system folders that are usually inaccessible for remote browsing.
        if (attrs.HasFlag(FileAttributes.System) || attrs.HasFlag(FileAttributes.Hidden))
            return false;
        return true;
    }

    // ── Browse directory ───────────────────────────────────────────────────
    public Task<object> BrowseDirectoryAsync(string path)
    {
        path = NormalizeBrowsePath(path);

        if (!Directory.Exists(path))
            return Task.FromResult<object>(new { error = "Directory not found", path });

        var items = new List<object>();

        try
        {
            // Directories first
            foreach (var d in Directory.GetDirectories(path))
            {
                try
                {
                    var info = new DirectoryInfo(d);
                    if (!ShouldShowDirectory(info))
                        continue;

                    items.Add(new
                    {
                        name          = info.Name,
                        fullPath      = info.FullName,
                        isDirectory   = true,
                        size          = (long)0,
                        lastModified  = info.LastWriteTimeUtc.ToString("O"),
                        extension     = (string?)null,
                    });
                }
                catch { /* skip inaccessible */ }
            }

            // Files
            foreach (var f in Directory.GetFiles(path))
            {
                try
                {
                    var info = new FileInfo(f);
                    items.Add(new
                    {
                        name          = info.Name,
                        fullPath      = info.FullName,
                        isDirectory   = false,
                        size          = info.Length,
                        lastModified  = info.LastWriteTimeUtc.ToString("O"),
                        extension     = info.Extension.ToLowerInvariant(),
                    });
                }
                catch { /* skip inaccessible */ }
            }
        }
        catch (UnauthorizedAccessException)
        {
            return Task.FromResult<object>(new { error = "Access denied", path });
        }
        catch (Exception ex)
        {
            return Task.FromResult<object>(new { error = ex.Message, path });
        }

        return Task.FromResult<object>(new { path, items });
    }

    // ── Chunked streaming download ─────────────────────────────────────────
    /// <summary>
    /// Reads the file in chunks and sends each chunk via SignalR.
    /// Hub method "OnFileChunk" is invoked on the backend with:
    ///   (machineId, requestId, targetConnId, chunkIndex, totalChunks, base64Data, fileName)
    /// </summary>
    public async Task StreamFileAsync(
        string filePath,
        string machineId,
        string requestId,
        string targetConnId,
        HubConnection connection)
    {
        if (!File.Exists(filePath))
        {
            await connection.InvokeAsync("OnFileChunkError", machineId, requestId, targetConnId, "File not found");
            return;
        }

        var fileName = Path.GetFileName(filePath);
        long fileSize;
        try
        {
            fileSize = new FileInfo(filePath).Length;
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
            using var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read,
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
    {
        var dir = string.IsNullOrWhiteSpace(payload) ? Directory.GetCurrentDirectory() : payload;
        if (!Directory.Exists(dir))
            return Task.FromResult<object>(new { error = "Directory not found" });

        var files = Directory.GetFiles(dir)
            .Select(f => new FileInfo(f))
            .Select(f => new { f.Name, f.Length, f.CreationTime, f.LastWriteTime })
            .ToList();
        return Task.FromResult<object>(files);
    }

    public async Task<object> DownloadFileAsync(string payload)
    {
        if (!File.Exists(payload))
            return new { error = "File not found" };

        var bytes = await File.ReadAllBytesAsync(payload);
        var base64 = Convert.ToBase64String(bytes);
        return new { fileName = Path.GetFileName(payload), data = base64 };
    }

    public async Task<object> UploadFileAsync(string payload)
    {
        try
        {
            var obj = JsonSerializer.Deserialize<UploadFilePayload>(payload);
            if (obj == null) return new { error = "Invalid payload" };
            var bytes = Convert.FromBase64String(obj.Data);
            await File.WriteAllBytesAsync(obj.Path, bytes);
            return new { status = "uploaded", path = obj.Path };
        }
        catch (Exception ex)
        {
            return new { error = ex.Message };
        }
    }

    public Task<object> DeleteFileAsync(string payload)
    {
        try
        {
            if (!File.Exists(payload))
                return Task.FromResult<object>(new { error = "File not found" });
            File.Delete(payload);
            return Task.FromResult<object>(new { status = "deleted", path = payload });
        }
        catch (Exception ex)
        {
            return Task.FromResult<object>(new { error = ex.Message });
        }
    }

    private class UploadFilePayload
    {
        public string Path { get; set; } = "";
        public string Data { get; set; } = "";
    }
}