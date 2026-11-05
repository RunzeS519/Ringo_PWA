param(
    [ValidateRange(1024, 65535)]
    [int]$Port = 5181,
    [switch]$Lan
)

$ErrorActionPreference = 'Stop'
$projectDirectory = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$previewUrl = "http://127.0.0.1:$Port/"
$bindAddress = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
function Show-PhoneAddress {
    if (-not $Lan) { return }
    Get-NetIPConfiguration | Where-Object { $_.NetAdapter.Status -eq 'Up' -and $_.IPv4DefaultGateway } | ForEach-Object {
        foreach ($address in $_.IPv4Address.IPAddress) { Write-Output "Phone preview (same Wi-Fi): http://${address}:$Port/" }
    }
}
$vitePath = Join-Path $projectDirectory 'node_modules/vite/bin/vite.js'
if (-not (Test-Path -LiteralPath $vitePath)) {
    throw 'Dependencies are missing. Run npm ci in the project directory first.'
}

$existingResponse = $null
try { $existingResponse = Invoke-WebRequest -Uri $previewUrl -UseBasicParsing -TimeoutSec 2 } catch {}
if ($null -ne $existingResponse) {
    if ($existingResponse.Content -match '<title>Ringo</title>') {
        Write-Output "Ringo preview is already running: $previewUrl"
        Show-PhoneAddress
        return
    }
    throw "Another service is using port $Port. Choose a different -Port."
}

$nodeExecutable = (Get-Command node.exe -ErrorAction Stop).Source
$logDirectory = Join-Path $projectDirectory 'artifacts/dev-server'
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$logName = "preview-$(Get-Date -Format 'yyyyMMdd-HHmmss')-$PID"
$stdoutPath = Join-Path $logDirectory "$logName.stdout.log"
$stderrPath = Join-Path $logDirectory "$logName.stderr.log"

# Start an independent local process instead of tying Vite to a temporary command session.
$previewProcess = Start-Process -FilePath $nodeExecutable -ArgumentList @(
    'node_modules/vite/bin/vite.js', '--host', $bindAddress, '--port', "$Port", '--strictPort'
) -WorkingDirectory $projectDirectory -WindowStyle Hidden -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath -PassThru

for ($attempt = 0; $attempt -lt 12; $attempt++) {
    if ($previewProcess.HasExited) {
        $failureDetails = Get-Content -LiteralPath $stderrPath -Raw -ErrorAction SilentlyContinue
        throw "Ringo preview exited before startup. $failureDetails"
    }
    try {
        $response = Invoke-WebRequest -Uri $previewUrl -UseBasicParsing -TimeoutSec 1
        if ($response.StatusCode -eq 200 -and $response.Content -match '<title>Ringo</title>') {
            $metadataName = if ($Lan) { 'lan-preview.json' } else { 'current-preview.json' }
            $metadataPath = Join-Path $logDirectory $metadataName
            @{ pid = $previewProcess.Id; url = $previewUrl; bindAddress = $bindAddress; stdout = $stdoutPath; stderr = $stderrPath } |
                ConvertTo-Json | Set-Content -LiteralPath $metadataPath -Encoding utf8
            Write-Output "Ringo preview started: $previewUrl"
            Write-Output "Process ID: $($previewProcess.Id)"
            Write-Output "Logs: $logDirectory"
            Show-PhoneAddress
            return
        }
    } catch {}
    Start-Sleep -Milliseconds 250
}
throw "Preview did not become ready in time. Check $stdoutPath and $stderrPath."
