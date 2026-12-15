$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
try {
    Add-Type -AssemblyName System.Speech
    $recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() |
        Where-Object { $_.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
    if (-not $recognizer) { throw 'No zh-CN speech recognizer installed' }
    $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($recognizer)
    $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    $engine.SetInputToDefaultAudioDevice()
    [Console]::Out.WriteLine('READY')
    while ($true) {
        $result = $engine.Recognize([TimeSpan]::FromSeconds(1))
        if ($result -and $result.Confidence -ge 0.45) {
            [Console]::Out.WriteLine('HEARD:' + $result.Text)
        }
    }
} catch {
    [Console]::Out.WriteLine('ERROR: ' + $_.Exception.Message)
} finally {
    if ($engine) { $engine.Dispose() }
}
