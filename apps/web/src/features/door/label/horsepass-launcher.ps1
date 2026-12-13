$mirantePath = $env:MIRANTE_SELF
$mirantePhase = $env:MIRANTE_MODE

if ($mirantePhase -eq 'agent') {
__AGENT_SOURCE__
  exit 0
}

if ($mirantePhase -eq 'setup') {
__SETUP_SOURCE__
  exit 0
}

function Get-PhaseCommand($phase) {
  $quoted = $mirantePath.Replace("'", "''")
  $text = "`$env:MIRANTE_MODE='$phase'; `$env:MIRANTE_SELF='$quoted'; Invoke-Expression ([System.IO.File]::ReadAllText(`$env:MIRANTE_SELF))"
  return [System.Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($text))
}

$needSetup = $false
try {
  $brother = @(Get-PrinterDriver -ErrorAction Stop | Where-Object { $_.Name -match '^Brother QL-(800|810W|820NWB)$' })
  if ($brother.Count -lt 3) { $needSetup = $true }
  foreach ($printer in @(Get-Printer -ErrorAction Stop)) {
    if ($printer.Name -match 'QL-(800|810W|820NWB)' -and $printer.DriverName -ne "Brother QL-$($Matches[1])") { $needSetup = $true }
  }
} catch {
  $needSetup = $true
}

if ($needSetup) {
  Write-Host 'HorsePass: este computador precisa preparar as impressoras. Confirme a janela do Windows que vai abrir.'
  try {
    Start-Process powershell -Verb RunAs -Wait -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', (Get-PhaseCommand 'setup'))
  } catch {
    Write-Host 'A preparacao das impressoras foi cancelada. O HorsePass abre mesmo assim.'
    Start-Sleep -Seconds 3
  }
}

Start-Process powershell -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', (Get-PhaseCommand 'agent'))

$url = '__MIRANTE_URL__'
$profileDir = '__MIRANTE_PROFILE__'
$browsers = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$browser = $browsers | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $browser) {
  Write-Host 'Nao encontrei o Google Chrome nem o Microsoft Edge neste computador. Instale o Google Chrome e tente de novo.'
  cmd /c pause
  exit 1
}
Start-Process $browser -ArgumentList @(
  "--user-data-dir=`"$profileDir`"",
  '--kiosk-printing',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-features=LocalNetworkAccessChecks',
  "--app=`"$url`""
)
exit 0
