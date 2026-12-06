namespace AppDock.SDK;

public interface IAppDockExtension
{
    Task ActivateAsync(IExtensionContext context, CancellationToken cancellationToken);
    Task DeactivateAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
public interface IExtensionContext
{
    ILocalizationService Localization => throw new NotSupportedException("Applet localization requires AppDock 0.159.0 or later.");
    string ExtensionId { get; }
    IAppDockService AppDock => throw new NotSupportedException("AppDock operations require AppDock 0.26.36 or later.");
    ICommandService Commands { get; }
    ICustomCommandService CustomCommands => throw new NotSupportedException("Custom commands require AppDock 0.60.0 or later.");
    ITrayService Tray { get; }
    IRibbonService Ribbon => throw new NotSupportedException("Ribbon badges require AppDock 0.51.0 or later.");
    ISettingsService Settings { get; }
    IRegisteredImageService RegisteredImages => throw new NotSupportedException("Registered images require AppDock 0.69.0 or later.");
    INotificationService Notifications { get; }
    IUiService Ui { get; }
    IPageService Pages => throw new NotSupportedException("Applet pages require AppDock 0.18.0 or later.");
    IBrowserService Browser { get; }
    ILogService Log { get; }
    IStorageService Storage { get; }
    ICacheService Cache => throw new NotSupportedException("Applet cache requires AppDock 0.342.0 or later.");
    IUiStateService UiState => throw new NotSupportedException("Applet UI state requires AppDock 0.248.0 or later.");
    ISecretService Secrets { get; }
    ISchedulerService Scheduler { get; }
}
public interface ICommandService
{
    void Register(string id, string title, Func<CancellationToken, Task> handler);
    void Register(CommandRegistration command)
        => throw new NotSupportedException("Command metadata requires AppDock 0.210.0 or later.");
    Task ReplaceAsync(IReadOnlyList<CommandRegistration> commands, CancellationToken cancellationToken = default);
}
public sealed record CommandRegistration(string Id, string Title, Func<CancellationToken, Task> Handler)
{
    public string? Description { get; init; }
    public string? Category { get; init; }
    public CommandDefaults? Defaults { get; init; }
}
public sealed record CommandDefaults(CommandWhen When);
public sealed record CommandWhen(string Scope)
{
    public IReadOnlyList<string> AppletIds { get; init; } = [];
    public IReadOnlyList<string>? Processes { get; init; }
    public bool? ExcludeDesktop { get; init; }
    public bool? ExcludeTaskbar { get; init; }
    public IReadOnlyList<string>? ExcludedProcesses { get; init; }
}
public interface ICustomCommandService
{
    Task RegisterAsync(string typeId, Func<System.Text.Json.JsonElement, CancellationToken, Task<System.Text.Json.JsonElement?>> handler, CancellationToken cancellationToken = default);
}
public interface ITrayService { void Add(string title, string command); }
public interface ISettingsService
{
    T Get<T>(string key, T fallback);
    Task SetAsync<T>(string key, T value, CancellationToken cancellationToken = default);
    IDisposable OnChanged(Func<CancellationToken, Task> handler);
    Task SetOptionsAsync(string key, IReadOnlyList<SettingOption> options, CancellationToken cancellationToken = default);
}
public interface INotificationService {
    Task<NotificationPublishResult> PublishAsync(NotificationRequest request, CancellationToken cancellationToken = default)
        => throw new NotSupportedException("Typed notifications require AppDock 0.30.0 or later.");
    Task<NotificationPolicy> GetPolicyAsync(string typeId, CancellationToken cancellationToken = default)
        => throw new NotSupportedException("Typed notifications require AppDock 0.30.0 or later.");
    Task EndAsync(string notificationId, string status = "resolved", CancellationToken cancellationToken = default)
        => throw new NotSupportedException("Typed notifications require AppDock 0.30.0 or later.");
    IDisposable OnPolicyChanged(Func<CancellationToken, Task> handler)
        => throw new NotSupportedException("Typed notifications require AppDock 0.30.0 or later.");
}
public sealed record NotificationHistoryText(string Title, string Body);
public sealed record NotificationAction(string Key, string Label,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    string? Command = null, bool Primary = false, bool Disabled = false)
{
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? BrowserUrl { get; init; }
}
public sealed record NotificationRequest(string TypeId, string Title, string Body, string? Level = null, string? DedupeKey = null,
    NotificationHistoryText? HistoryText = null, IReadOnlyList<NotificationAction>? Actions = null, bool RestartTimer = false)
{
    public bool Silent { get; init; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? BodyAction { get; init; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingDefault)]
    public bool AcknowledgeOnBodyAction { get; init; }
}
public sealed record NotificationPublishResult(string Status, string? NotificationId, string? Reason);
public sealed record NotificationLifetime(string Type, int? Milliseconds);
public sealed record NotificationPolicy(bool Enabled, IReadOnlyList<string> SelectedTargets, IReadOnlyList<string> Targets,
    NotificationLifetime Lifetime, bool Dismissible, int? DurationSeconds, string? Reason);
public interface IUiService {
    Task<string> GetImageDirectoryAsync(CancellationToken cancellationToken = default);
    Task OpenDetailsAsync(CancellationToken cancellationToken = default)
        => throw new NotSupportedException("Opening Applet details requires AppDock 0.66.1 or later.");
    Task OpenSettingsAsync(CancellationToken cancellationToken = default)
        => throw new NotSupportedException("Opening Applet settings requires AppDock 0.114.0 or later.");
}
public interface IBrowserService { Task OpenAsync(string url, CancellationToken cancellationToken = default); }
public interface ILogService
{
    Task DebugAsync(string message, CancellationToken cancellationToken = default)
        => throw new NotSupportedException("Debug logging requires AppDock 0.109.2 or later.");
    Task InfoAsync(string message, CancellationToken cancellationToken = default);
    Task ErrorAsync(string message, CancellationToken cancellationToken = default);
}
public enum StorageScope { Device, Shared, Memory }
public interface IStorageService
{
    IStorageFileService Files => throw new NotSupportedException("File Storage requires AppDock 0.249.0 or later.");
    Task<T?> GetAsync<T>(string key, CancellationToken cancellationToken = default);
    Task SetAsync<T>(string key, T value, CancellationToken cancellationToken = default);
    Task<T?> GetAsync<T>(string key, StorageScope scope, CancellationToken cancellationToken)
        => scope == StorageScope.Device ? GetAsync<T>(key, cancellationToken) : throw new NotSupportedException("Shared Storage is not supported.");
    Task SetAsync<T>(string key, T value, StorageScope scope, CancellationToken cancellationToken)
        => scope == StorageScope.Device ? SetAsync(key, value, cancellationToken) : throw new NotSupportedException("Shared Storage is not supported.");
}
public enum StorageFileScope { Device, Shared, Configuration }
public sealed record StorageTextSnapshot(string? Text, string Revision, string Scope);
public sealed record StorageFileWriteResult(string Revision, string Scope);
public interface IStorageFileService
{
    Task<StorageTextSnapshot> ReadTextAsync(string name, StorageFileScope scope, CancellationToken cancellationToken);
    Task<StorageFileWriteResult> WriteTextAsync(string name, string text, string expectedRevision, StorageFileScope scope, CancellationToken cancellationToken);
    Task<StorageFileWriteResult> DeleteAsync(string name, string expectedRevision, StorageFileScope scope, CancellationToken cancellationToken);
    event Action<string>? ScopeChanged;
}
public sealed record UiStateSnapshot<T>(T? Value, string Revision);
public sealed record UiStateWriteResult(string Revision);
public interface IUiStateService
{
    Task<UiStateSnapshot<T>> GetAsync<T>(string key, CancellationToken cancellationToken = default);
    Task<UiStateWriteResult> SetAsync<T>(string key, T value, string expectedRevision, CancellationToken cancellationToken = default);
}
public interface ISecretService
{
    Task<string?> GetAsync(string key, CancellationToken cancellationToken = default);
    Task SetAsync(string key, string value, CancellationToken cancellationToken = default);
    Task DeleteAsync(string key, CancellationToken cancellationToken = default);
}
public interface ISchedulerService
{
    // The next tick is skipped until the previous callback completes.
    IDisposable Every(TimeSpan interval, Func<CancellationToken, Task> callback);
}
public sealed record SettingOption(string Label, string Value);

