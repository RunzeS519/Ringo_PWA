param([switch]$Offline, [switch]$Diagnostic, [string]$EspHost = '172.20.10.2', [string]$Bind)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ringoHardware = Split-Path -Parent $PSScriptRoot
$ringoRepository = Split-Path -Parent (Split-Path -Parent $ringoHardware)
$ringoWorkspace = Split-Path -Parent $ringoRepository
$ringoPython = Join-Path $ringoWorkspace '.tmp\ringo-hardware-venv\Scripts\python.exe'
if ($env:RINGO_PYTHON) { $ringoPython = $env:RINGO_PYTHON }
if (-not $Offline) { $ringoOldKey = $env:RINGO_API_KEY }
try {
    if (-not (Test-Path -LiteralPath $ringoPython)) { throw 'Python environment missing. Set RINGO_PYTHON or install dependencies.' }
    $ringoIP = $Bind
    if (-not $ringoIP) {
        $ringoConfigPath = Join-Path $ringoHardware 'include\wifi_secrets.h'
        if (Test-Path -LiteralPath $ringoConfigPath) {
            $ringoConfig = Get-Content -LiteralPath $ringoConfigPath -Raw
            $ringoIP = [regex]::Match($ringoConfig, '#define\s+RINGO_AUDIO_SERVER\s+"([0-9.]+)"').Groups[1].Value
        }
        if (-not $ringoIP) { throw 'Supply -Bind with the computer IP configured in the ESP32 firmware.' }
    }
    $ringoLocalIPs = @([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | ForEach-Object { $_.GetIPProperties().UnicastAddresses | ForEach-Object { $_.Address.ToString() } })
    if ($ringoIP -notin $ringoLocalIPs) { throw "Connect to the phone hotspot. Firmware expects computer IP $ringoIP." }
    $env:PYTHONUTF8='1'
    $env:PYTHONUNBUFFERED='1'
    $env:PATH=(Join-Path $ringoWorkspace '.tmp\ringo-tools')+';'+$env:PATH
    $env:YOLO_CONFIG_DIR=Join-Path $ringoWorkspace '.tmp\ultralytics'
    $env:YOLO_AUTOINSTALL='false'
    $env:MPLCONFIGDIR=Join-Path $ringoWorkspace '.tmp\matplotlib'
    Set-Location -LiteralPath $ringoHardware
    $ringoArgs = @('tools\recognition_test.py','--host',$EspHost,'--bind',$ringoIP)
    $ringoCheck = @('tools\recognition_test.py','--check-intents')
    if ($Diagnostic) { $ringoArgs += @('--diagnostic-frame',(Join-Path $ringoWorkspace '.tmp\recognition-last-frame.jpg')) }
    if ($Offline) {
        $ringoArgs += '--offline'
        $ringoCheck += '--offline'
        Write-Host 'Local intent rules selected; school language model is OFF.'
    } else {
        Write-Host 'School LLM + local vision. Keep the phone hotspot connected; start without VPN.'
        Write-Host 'Enter the SCHOOL API KEY below. It will not be displayed or saved.'
        if ([string]::IsNullOrWhiteSpace($env:RINGO_API_KEY)) {
            $ringoSecure = Read-Host 'School API key' -AsSecureString
            $ringoPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ringoSecure)
            try { $env:RINGO_API_KEY=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ringoPointer) }
            finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ringoPointer); $ringoSecure.Dispose() }
        }
        if ([string]::IsNullOrWhiteSpace($env:RINGO_API_KEY)) { throw 'Empty API key.' }
    }
    $ringoLog = Join-Path $ringoWorkspace '.tmp\recognition-test.log'
    & $ringoPython @ringoCheck --log-file $ringoLog
    if ($LASTEXITCODE -ne 0) { throw 'Intent backend check failed. See the messages above.' }
    Write-Host 'Intent checks passed. Starting camera + microphone + speaker.'
    & $ringoPython @ringoArgs --log-file $ringoLog
    if ($LASTEXITCODE -ne 0) { throw 'Recognition service exited with an error.' }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
} finally {
    if (-not $Offline) { $env:RINGO_API_KEY=$ringoOldKey }
}
Read-Host 'Press Enter to close'
