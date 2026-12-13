$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$models = @('Brother QL-800', 'Brother QL-810W', 'Brother QL-820NWB')
$driverUrl = '__DRIVER_URL__'
$work = Join-Path $env:TEMP 'HorsePassDriver'
$problems = 0

function Test-Model($model) {
  return $null -ne (Get-PrinterDriver -Name $model -ErrorAction SilentlyContinue)
}

function Add-Models {
  foreach ($model in $models) {
    if (-not (Test-Model $model)) {
      try { Add-PrinterDriver -Name $model -ErrorAction Stop } catch { }
    }
  }
}

function Get-MissingModels {
  return @($models | Where-Object { -not (Test-Model $_) })
}

Write-Host ''
Write-Host 'HorsePass: preparando as impressoras de etiqueta deste computador.'
Write-Host 'Nao feche esta janela. Ela fecha sozinha no fim.'
Write-Host ''

Add-Models
if ((Get-MissingModels).Count -gt 0) {
  try {
    Write-Host 'Baixando o driver oficial da Brother (36 MB). Ao continuar, vale o contrato de licenca da Brother.'
    if (Test-Path $work) { Remove-Item $work -Recurse -Force }
    New-Item -ItemType Directory -Force $work | Out-Null
    $package = Join-Path $work 'brother-driver.exe'
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
    (New-Object System.Net.WebClient).DownloadFile($driverUrl, $package)
    $signature = Get-AuthenticodeSignature $package
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Brother Industries') {
      throw 'Assinatura do driver invalida.'
    }
    Write-Host 'Instalando o driver...'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $unzipped = Join-Path $work 'zip'
    [System.IO.Compression.ZipFile]::ExtractToDirectory($package, $unzipped)
    $index = 0
    foreach ($msi in @(Get-ChildItem $unzipped -Recurse -Filter '*.msi' | Where-Object { $_.Name -match '^(bsq16a|briuq16a)\.msi$' })) {
      $index += 1
      $target = Join-Path $work "msi$index"
      Start-Process msiexec -ArgumentList "/a `"$($msi.FullName)`" /qn TARGETDIR=`"$target`"" -Wait
      foreach ($inf in @(Get-ChildItem $target -Recurse -Filter '*.inf')) {
        & pnputil.exe /add-driver $inf.FullName /install | Out-Null
      }
    }
    Add-Models
  } catch {
    Write-Host "Nao foi possivel instalar o driver: $($_.Exception.Message)"
  }
}

$missing = Get-MissingModels
if ($missing.Count -gt 0) {
  $problems += 1
  Write-Host "Driver ausente para: $($missing -join ', '). Instale o driver da Brother em support.brother.com."
} else {
  Write-Host 'Driver da Brother instalado (QL-800, QL-810W e QL-820NWB).'
}

$found = 0
foreach ($printer in @(Get-Printer)) {
  if ($printer.Name -notmatch 'QL-(800|810W|820NWB)') { continue }
  $found += 1
  $model = "Brother QL-$($Matches[1])"
  if ($printer.DriverName -eq $model) {
    Write-Host "OK: $($printer.Name)"
    continue
  }
  if (-not (Test-Model $model)) { continue }
  try {
    Set-Printer -Name $printer.Name -DriverName $model -ErrorAction Stop
    Write-Host "Corrigida: $($printer.Name) agora usa o driver $model"
  } catch {
    $problems += 1
    Write-Host "Nao foi possivel corrigir $($printer.Name): $($_.Exception.Message)"
  }
}
if ($found -eq 0) {
  Write-Host 'Nenhuma impressora QL encontrada. Ligue as impressoras pelo USB e abra o atalho do HorsePass de novo.'
}

if (Test-Path $work) { Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue }
Write-Host ''
if ($problems -gt 0) {
  Write-Host 'Terminou com avisos. Leia as mensagens acima.'
  cmd /c pause
} else {
  Write-Host 'Pronto.'
  Start-Sleep -Seconds 3
}
