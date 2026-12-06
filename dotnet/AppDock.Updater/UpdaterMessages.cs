using System.Text.Json;

// The updated helper can also receive a job from the previously installed host.
// Its new actions retain base-language labels when that job lacks the new keys.
internal static class UpdaterMessages
{
    private static readonly JsonElement Defaults = ReadDefaults();
    private static JsonElement ReadDefaults()
    {
        using var stream = typeof(UpdaterMessages).Assembly.GetManifestResourceStream("AppDock.Updater.Messages.json")!;
        using var document = JsonDocument.Parse(stream);
        return document.RootElement.Clone();
    }
    internal static string WindowText(string key) =>
        Defaults.TryGetProperty("services.updaterWindow." + key, out var value) ? value.GetString()! : key;
    internal static void Configure(JsonElement job)
    {
        var messages = Defaults.EnumerateObject().Where(property => property.Name.StartsWith("native.", StringComparison.Ordinal))
            .ToDictionary(property => property.Name, property => property.Value.GetString()!);
        if (job.TryGetProperty("nativeMessages", out var overrides) && overrides.ValueKind == JsonValueKind.Object)
            foreach (var property in overrides.EnumerateObject())
                if (property.Name.StartsWith("native.", StringComparison.Ordinal) && property.Value.ValueKind == JsonValueKind.String &&
                    !string.IsNullOrWhiteSpace(property.Value.GetString())) messages[property.Name] = property.Value.GetString()!;
        NativeMessages.Set(JsonSerializer.SerializeToElement(messages));
    }
}
