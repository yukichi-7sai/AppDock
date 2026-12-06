using System.Collections.Concurrent;
using System.Text.Json;

namespace AppDock.Runtime;

internal sealed class JsonRpcConnection(TextReader input, TextWriter output, Func<Exception, object>? describeError = null, CancellationToken cancellationToken = default) : IAsyncDisposable
{
    internal const int MaxJsonDepth = 512;
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { MaxDepth = MaxJsonDepth };
    private readonly SemaphoreSlim writeLock = new(1, 1);
    private readonly ConcurrentDictionary<string, TaskCompletionSource<JsonElement>> pending = new();
    private readonly ConcurrentDictionary<long, Task> handlers = new();
    private long sequence;
    private long handlerSequence;
    private int disposed;
    private readonly CancellationTokenSource lifetime = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    public CancellationToken Lifetime => lifetime.Token;
    internal Task NotifyAsync(string method, object parameters) =>
        SendAsync(new { jsonrpc = "2.0", method, @params = parameters }, lifetime.Token);

    public async Task<JsonElement> RequestAsync(string method, object? parameters, CancellationToken token)
    {
        if (method.StartsWith("host.", StringComparison.Ordinal) && ExtensionContext.ExecutionId.Value is string executionId) {
            var values = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(JsonSerializer.Serialize(parameters ?? new { }, Json), Json)!;
            values["$executionId"] = JsonSerializer.SerializeToElement(executionId);
            parameters = values;
        }
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token, lifetime.Token);
        // File Storage and the common AppDock service have no fixed operation deadline.
        if (method is not ("host.appdock.call" or "host.storage.files.readText" or
            "host.storage.files.writeText" or "host.storage.files.delete"))
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
        var id = $"extension-{Interlocked.Increment(ref sequence)}";
        var completion = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
        pending[id] = completion;
        try
        {
            await SendAsync(new { jsonrpc = "2.0", id, method, @params = parameters }, timeout.Token);
            return await completion.Task.WaitAsync(timeout.Token);
        }
        finally { pending.TryRemove(id, out _); }
    }

    public async Task ReadAsync(Func<string, JsonElement, Task<object?>> handler)
    {
        try
        {
            while (!lifetime.IsCancellationRequested)
            {
                string? line;
                try { line = await input.ReadLineAsync(lifetime.Token); }
                catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { break; }
                if (line is null || lifetime.IsCancellationRequested) break;
                if (string.IsNullOrWhiteSpace(line)) continue;
                using var document = JsonDocument.Parse(line, new JsonDocumentOptions { MaxDepth = MaxJsonDepth });
                var message = document.RootElement;
                if (message.ValueKind != JsonValueKind.Object ||
                    !message.TryGetProperty("jsonrpc", out var version) ||
                    version.ValueKind != JsonValueKind.String ||
                    version.GetString() != "2.0")
                    throw new InvalidDataException("JSON-RPC 2.0 required.");
                if (message.TryGetProperty("method", out var method))
                {
                    if (method.ValueKind != JsonValueKind.String || method.GetString() is not string methodName)
                        throw new InvalidDataException("JSON-RPC method must be a string.");
                    var copy = message.Clone();
                    var handlerId = Interlocked.Increment(ref handlerSequence);
                    var task = Task.Run(() => DispatchAsync(copy, methodName, handler));
                    handlers[handlerId] = task;
                    _ = task.ContinueWith(completed => { handlers.TryRemove(handlerId, out _); }, TaskScheduler.Default);
                }
                else if (message.TryGetProperty("id", out var idElement) &&
                    idElement.ValueKind == JsonValueKind.String &&
                    idElement.GetString() is string responseId &&
                    pending.TryGetValue(responseId, out var completion))
                {
                    if (message.TryGetProperty("error", out var error))
                    {
                        var errorMessage = error.ValueKind == JsonValueKind.Object &&
                            error.TryGetProperty("message", out var msg) &&
                            msg.ValueKind == JsonValueKind.String
                            ? msg.GetString() : "JSON-RPC error.";
                        completion.TrySetException(new InvalidOperationException(errorMessage));
                    }
                    else if (message.TryGetProperty("result", out var resultElement))
                        completion.TrySetResult(resultElement.Clone());
                    else
                        completion.TrySetResult(JsonSerializer.SerializeToElement<object?>(null));
                }
            }
        }
        finally
        {
            await lifetime.CancelAsync();
            foreach (var item in pending.Values) item.TrySetCanceled();
            var active = handlers.Values.ToArray();
            if (active.Length > 0)
            {
                try { await Task.WhenAll(active); }
                catch { }
            }
        }
    }
    private async Task DispatchAsync(JsonElement message, string method, Func<string, JsonElement, Task<object?>> handler)
    {
        var hasId = message.TryGetProperty("id", out var id);
        try
        {
            var parameters = message.TryGetProperty("params", out var p) ? p : JsonSerializer.SerializeToElement(new { });
            var result = await handler(method, parameters);
            if (hasId) await SendAsync(new { jsonrpc = "2.0", id, result }, lifetime.Token);
        }
        catch (Exception e)
        {
            if (hasId && !lifetime.IsCancellationRequested)
                try {
                    object error = describeError is null ? new { code = -32000, message = e.Message }
                        : new { code = -32000, message = e.Message, data = describeError(e) };
                    await SendAsync(new { jsonrpc = "2.0", id, error }, lifetime.Token);
                }
                catch (Exception) when (lifetime.IsCancellationRequested) { }
        }
    }
    private async Task SendAsync(object value, CancellationToken token)
    {
        if (Volatile.Read(ref disposed) != 0 || lifetime.IsCancellationRequested)
            throw new OperationCanceledException(lifetime.Token);
        var text = JsonSerializer.Serialize(value, Json);
        await writeLock.WaitAsync(token);
        try {
            token.ThrowIfCancellationRequested();
            // Once writing begins, do not abort mid-frame on a per-request token or the wire stream will split.
            for (var offset = 0; offset < text.Length;) {
                var length = Math.Min(32 * 1024, text.Length - offset);
                if (offset + length < text.Length && char.IsHighSurrogate(text[offset + length - 1])) length--;
                await output.WriteAsync(text.AsMemory(offset, length), lifetime.Token);
                offset += length;
            }
            await output.WriteLineAsync();
            await output.FlushAsync(lifetime.Token);
        }
        finally
        {
            try { writeLock.Release(); }
            catch (ObjectDisposedException) { }
        }
    }
    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        await lifetime.CancelAsync();
        foreach (var item in pending.Values) item.TrySetCanceled();
        var active = handlers.Values.ToArray();
        if (active.Length > 0)
        {
            try { await Task.WhenAll(active); }
            catch { }
        }
        if (await writeLock.WaitAsync(TimeSpan.FromSeconds(2)))
            writeLock.Dispose();
        lifetime.Dispose();
    }
}
