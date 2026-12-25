# Installs the Voice Assistant for this Windows user, or updates it. In PowerShell:
#
#   irm https://raw.githubusercontent.com/aasimsyed-ai/meeting-bot/claude/practical-wozniak-epjmbn/windows/get-voice-assistant.ps1 | iex
#
# It copies the scripts from this repository's windows/voice-assistant folder and runs their
# setup. No administrator rights, and no Windows security setting is changed.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $ref = if ($env:VOICE_ASSISTANT_REF) { $env:VOICE_ASSISTANT_REF } else { 'refs/heads/claude/practical-wozniak-epjmbn' }
  $temp = Join-Path $env:TEMP ('voice-assistant-' + [Guid]::NewGuid().ToString('N'))
  [void](New-Item -ItemType Directory $temp)
  try {
    Write-Host 'Getting the Voice Assistant (about 3 MB)...'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest "https://codeload.github.com/aasimsyed-ai/meeting-bot/zip/$ref" -OutFile "$temp\all.zip" -UseBasicParsing
    Expand-Archive "$temp\all.zip" "$temp\all"
    $setup = (Get-ChildItem "$temp\all\*\windows\voice-assistant\app\setup.ps1").FullName
    $options = @('-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $setup, '-Action', 'Install')
    if ($env:CI) { $options += '-Quiet' }
    & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" $options
    if ($LASTEXITCODE -ne 0) { throw 'The setup did not finish. The reason is above.' }
  }
  finally { Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue }
}
