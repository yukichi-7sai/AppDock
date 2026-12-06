param(
    [Parameter(Mandatory = $true)][string]$Project,
    [Parameter(Mandatory = $true)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
# Keep every referenced project's bin and obj separate from earlier developer builds.
$taskTempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$taskArtifacts = Join-Path $taskTempRoot ('appdock-dotnet-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $taskArtifacts | Out-Null
try {
    & dotnet publish $Project -c Release -r win-x64 --self-contained false --artifacts-path $taskArtifacts -p:DebugType=None -p:DebugSymbols=false -o $OutputDirectory
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed ($LASTEXITCODE): $Project" }
} finally {
    $taskActual = Get-Item -LiteralPath $taskArtifacts
    if ($taskActual.Parent.FullName -ne $taskTempRoot.TrimEnd('\', '/') -or
        $taskActual.Name -notmatch '^appdock-dotnet-[0-9a-f]{32}$' -or
        ($taskActual.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Unexpected intermediate directory: $taskArtifacts" }
    Remove-Item -LiteralPath $taskActual.FullName -Recurse -Force
}
