using System.Globalization;
using System.Text.Json;

internal static partial class Program
{
    // A completed transaction may contain <index>/previous/<directories>.
    // Collect the whole tree before removing even one directory.
    private static bool CollectEmptyBackupDirectories(string directory, int depth, int? swapCount, List<string> directories)
    {
        var attributes = File.GetAttributes(directory);
        if ((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != FileAttributes.Directory)
            return false;
        foreach (var entry in Directory.EnumerateFileSystemEntries(directory))
        {
            var name = Path.GetFileName(entry);
            if (depth == 0 && (!int.TryParse(name, NumberStyles.None, CultureInfo.InvariantCulture, out var index) ||
                name != index.ToString(CultureInfo.InvariantCulture) || index >= swapCount)) return false;
            if (depth == 1 && name != "previous") return false;
            if (!CollectEmptyBackupDirectories(entry, depth + 1, swapCount, directories)) return false;
        }
        directories.Add(directory);
        return true;
    }

    private static bool CleanEmptyTransaction(string root, int? swapCount = null)
    {
        NoLinks(root);
        if (!BackupPathExists(root)) return true;
        var directories = new List<string>();
        if (!CollectEmptyBackupDirectories(root, 0, swapCount, directories)) return false;
        foreach (var directory in directories)
        {
            NoLinks(directory, root);
            try { Directory.Delete(directory, recursive: false); }
            catch (DirectoryNotFoundException) { }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
        }
        if (BackupPathExists(root))
        {
            // If a file has appeared, keep the original recovery outcome. A locked
            // but readable tree of directories can be retried after the journal closes.
            directories.Clear();
            if (!CollectEmptyBackupDirectories(root, 0, swapCount, directories)) return false;
            var marker = root + ".cleanup";
            NoLinks(marker);
            Directory.CreateDirectory(marker);
            if (Directory.EnumerateFileSystemEntries(marker).Any())
                throw NativeMessages.Error("native.package.recoveryRequired", text => new IOException(text));
        }
        return true;
    }

    private static bool BackupPathExists(string path)
    {
        try { _ = File.GetAttributes(path); return true; }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException) { return false; }
    }

    // Only retry completed operation IDs. Another PC may be using the same install
    // with its own journal. A previous-version success receipt can identify its backup too.
    private static void RetryEmptyPackageBackups(string baseDirectory, string result)
    {
        var transactions = Path.Combine(baseDirectory, "extensions", ".transactions");
        NoLinks(transactions);
        if (!Directory.Exists(transactions)) return;
        var ids = new HashSet<Guid>();
        foreach (var marker in Directory.EnumerateDirectories(transactions, "*.cleanup"))
        {
            if (!Guid.TryParseExact(Path.GetFileNameWithoutExtension(marker), "N", out var id)) continue;
            try
            {
                NoLinks(marker, transactions);
                if (!Directory.EnumerateFileSystemEntries(marker).Any()) ids.Add(id);
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
        }
        if (File.Exists(result))
        {
            try
            {
                using var receipt = JsonDocument.Parse(File.ReadAllText(result));
                var value = receipt.RootElement;
                if (value.ValueKind == JsonValueKind.Object && value.TryGetProperty("ok", out var ok) &&
                    ok.ValueKind == JsonValueKind.True && value.TryGetProperty("operationId", out var operation) &&
                    operation.ValueKind == JsonValueKind.String && Guid.TryParse(operation.GetString(), out var id))
                    ids.Add(id);
            }
            catch (Exception error) when (error is JsonException or IOException or UnauthorizedAccessException) { }
        }
        foreach (var id in ids)
        {
            var name = id.ToString("N");
            var root = TransactionRoot(baseDirectory, name);
            var marker = root + ".cleanup";
            try
            {
                NoLinks(marker);
                CleanEmptyTransaction(root);
                if (!BackupPathExists(root) && Directory.Exists(marker)) Directory.Delete(marker, recursive: false);
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
        }
    }
}
