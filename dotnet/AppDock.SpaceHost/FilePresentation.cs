using System.Runtime.InteropServices;

namespace AppDock.SpaceHost;

internal static class FilePresentation
{
    // Use the OS comparison, including its punctuation and numeric rules.
    private static int CompareNames(string left, string right)
    {
        var result = StrCmpLogicalW(left, right);
        return result != 0 ? result : StringComparer.Ordinal.Compare(left, right);
    }

    internal static string[] SortNames(string[] names, string[] previous)
    {
        if (names.Length == 0) return previous;
        Array.Sort(names, CompareNames);
        if (previous.Length == 0) return names;
        var merged = new string[previous.Length + names.Length];
        // Everything before the first new name can be copied without comparing it again.
        var start = Array.BinarySearch(previous, names[0], Comparer<string>.Create(CompareNames));
        int i = start < 0 ? ~start : start, j = 0;
        Array.Copy(previous, merged, i);
        while (i < previous.Length && j < names.Length)
        {
            var index = i + j;
            merged[index] = CompareNames(previous[i], names[j]) <= 0 ? previous[i++] : names[j++];
        }
        if (i < previous.Length) Array.Copy(previous, i, merged, i + j, previous.Length - i);
        else Array.Copy(names, j, merged, i + j, names.Length - j);
        return merged;
    }

    internal static int[] Attributes(string folder, string[] names) => names.Select(name =>
    {
        if (string.IsNullOrEmpty(name) || name is "." or ".." || Path.GetFileName(name) != name)
            throw new ArgumentException("INVALID_PATH");
        try { return (int)File.GetAttributes(Path.Combine(folder, name)); }
        // One inaccessible child must not discard the readable children in this batch.
        catch (UnauthorizedAccessException) { return -2; }
        catch (FileNotFoundException) { return -1; }
        catch (DirectoryNotFoundException) { return -1; }
    }).ToArray();

    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)]
    private static extern int StrCmpLogicalW(string left, string right);
}
