$ErrorActionPreference = 'Stop'
$agentVersion = '__AGENT_VERSION__'
$agentPort = __AGENT_PORT__
$allowedOrigins = @('__AGENT_ORIGINS__'.Split(',') | Where-Object { $_ -ne '' })
$prefix = "http://127.0.0.1:$agentPort/"
$labelWidthMm = 90.0
$labelHeightMm = 29.0
$doneKeepMinutes = 10

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Printing

try {
  $quit = [System.Net.WebRequest]::Create($prefix + 'quit')
  $quit.Method = 'POST'
  $quit.ContentLength = 0
  $quit.Timeout = 1500
  $quit.GetResponse().Close()
  Start-Sleep -Milliseconds 700
} catch {
}

$listener = $null
for ($attempt = 0; $attempt -lt 10; $attempt++) {
  try {
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add($prefix)
    $listener.Start()
    break
  } catch {
    $listener = $null
    Start-Sleep -Milliseconds 500
  }
}
if ($null -eq $listener) { exit 1 }

try {
  $startServer = New-Object System.Printing.LocalPrintServer
  foreach ($queue in $startServer.GetPrintQueues()) {
    if ($queue.Name -notmatch 'Brother|QL-') { continue }
    foreach ($job in @($queue.GetPrintJobInfoCollection())) {
      if ($job.Name -like 'HorsePass*') { $job.Cancel() }
    }
    try {
      $warm = New-Object System.Drawing.Printing.PrinterSettings
      $warm.PrinterName = $queue.Name
      $null = $warm.PaperSizes.Count
    } catch {
    }
  }
  $startServer.Dispose()
} catch {
}

$tracked = @{}
$script:labelImage = $null

function Get-Snapshot {
  $server = New-Object System.Printing.LocalPrintServer
  $printers = @()
  $spool = @()
  try {
    foreach ($queue in $server.GetPrintQueues()) {
      $driver = [string]$queue.QueueDriver.Name
      if (($queue.Name -notmatch 'Brother|QL-') -and ($driver -notmatch 'Brother|QL-')) { continue }
      $queue.Refresh()
      $jobs = @($queue.GetPrintJobInfoCollection())
      foreach ($job in $jobs) {
        $spool += @{ printer = [string]$queue.Name; document = [string]$job.Name; status = [int]$job.JobStatus }
      }
      $online = (-not $queue.IsOffline) -and (-not $queue.IsNotAvailable) -and ((([int]$queue.QueueAttributes) -band 0x400) -eq 0)
      $printers += [ordered]@{
        name      = [string]$queue.Name
        driver    = $driver
        port      = [string]$queue.QueuePort.Name
        online    = [bool]$online
        supported = [bool]($driver -notmatch 'IPP Class')
        queued    = [int]$jobs.Count
      }
    }
  } finally {
    $server.Dispose()
  }
  return @{ printers = $printers; spool = $spool }
}

function Get-JobStates($snapshot) {
  $now = Get-Date
  $offline = @{}
  foreach ($printer in $snapshot.printers) { if (-not $printer.online) { $offline[$printer.name] = $true } }
  $states = @()
  foreach ($id in @($tracked.Keys)) {
    $entry = $tracked[$id]
    if ($entry.state -eq 'printing') {
      $found = $snapshot.spool | Where-Object { $_.document -eq "HorsePass-$id" } | Select-Object -First 1
      if ($null -eq $found) {
        $entry.state = 'done'
        $entry.finishedAt = $now
        $entry.problem = $false
      } else {
        $entry.problem = ((($found.status) -band 0x663) -ne 0) -or $offline.ContainsKey($entry.printer)
      }
    } elseif (($now - $entry.finishedAt).TotalMinutes -gt $doneKeepMinutes) {
      $tracked.Remove($id)
      continue
    }
    $states += [ordered]@{ id = $id; printer = $entry.printer; state = $entry.state; problem = [bool]$entry.problem }
  }
  return $states
}

function Select-LabelPaper($settings, $media) {
  $wanted = 271
  if ($media -eq 'continuous') { $wanted = 259 }
  foreach ($size in $settings.PaperSizes) {
    if ($size.RawKind -ne $wanted) { continue }
    if ($wanted -eq 271) { return $size }
    $paper = New-Object System.Drawing.Printing.PaperSize($size.PaperName, $size.Width, [int][Math]::Round($labelWidthMm / 0.254))
    $paper.RawKind = $wanted
    return $paper
  }
  return $null
}

function Send-Label($printerName, $id, $bytes, $media) {
  $stream = New-Object System.IO.MemoryStream(, $bytes)
  $script:labelImage = [System.Drawing.Image]::FromStream($stream)
  $document = New-Object System.Drawing.Printing.PrintDocument
  try {
    $document.PrinterSettings.PrinterName = $printerName
    if (-not $document.PrinterSettings.IsValid) { throw 'PRINTER_NOT_FOUND' }
    $document.DocumentName = "HorsePass-$id"
    $document.PrintController = New-Object System.Drawing.Printing.StandardPrintController
    $paper = Select-LabelPaper $document.PrinterSettings $media
    if ($null -eq $paper) { throw 'PAPER_NOT_FOUND' }
    $document.DefaultPageSettings.PaperSize = $paper
    $document.DefaultPageSettings.Landscape = $false
    $document.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
    $document.OriginAtMargins = $false
    $document.add_PrintPage({
      param($sender, $e)
      $g = $e.Graphics
      $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
      $pageWidth = $e.PageBounds.Width * 0.254
      $pageHeight = $e.PageBounds.Height * 0.254
      $g.TranslateTransform(-($e.PageSettings.HardMarginX * 0.254), -($e.PageSettings.HardMarginY * 0.254))
      if ($pageWidth + 1 -lt $pageHeight) {
        $g.TranslateTransform([single](($pageWidth + $labelHeightMm) / 2), [single](($pageHeight - $labelWidthMm) / 2))
        $g.RotateTransform(90)
      }
      $g.DrawImage($script:labelImage, 0.0, 0.0, [single]$labelWidthMm, [single]$labelHeightMm)
      $e.HasMorePages = $false
    })
    $document.Print()
  } finally {
    $document.Dispose()
    $script:labelImage.Dispose()
    $script:labelImage = $null
    $stream.Dispose()
  }
}

function Remove-SpoolJob($id) {
  $server = New-Object System.Printing.LocalPrintServer
  try {
    foreach ($queue in $server.GetPrintQueues()) {
      if (($queue.Name -notmatch 'Brother|QL-') -and ([string]$queue.QueueDriver.Name -notmatch 'Brother|QL-')) { continue }
      try {
        $queue.Refresh()
        foreach ($job in @($queue.GetPrintJobInfoCollection())) {
          if ($job.Name -eq "HorsePass-$id") { $job.Cancel() }
        }
      } catch {
      }
    }
  } finally {
    $server.Dispose()
  }
}

function Write-Json($context, $status, $body) {
  $json = $body | ConvertTo-Json -Depth 6 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $context.Response.StatusCode = $status
  $context.Response.ContentType = 'application/json; charset=utf-8'
  $context.Response.ContentLength64 = $bytes.Length
  $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $context.Response.Close()
}

function Read-Body($context) {
  $reader = New-Object System.IO.StreamReader($context.Request.InputStream, [System.Text.Encoding]::UTF8)
  $text = $reader.ReadToEnd()
  $reader.Close()
  if ($text -eq '') { return $null }
  return $text | ConvertFrom-Json
}

$running = $true
while ($running) {
  $context = $listener.GetContext()
  try {
    $request = $context.Request
    $origin = $request.Headers['Origin']
    if ($origin) {
      if ($allowedOrigins -notcontains $origin) {
        Write-Json $context 403 @{ ok = $false; error = 'ORIGIN_NOT_ALLOWED' }
        continue
      }
      $context.Response.Headers.Add('Access-Control-Allow-Origin', $origin)
      $context.Response.Headers.Add('Vary', 'Origin')
      $context.Response.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      $context.Response.Headers.Add('Access-Control-Allow-Headers', 'content-type')
      $context.Response.Headers.Add('Access-Control-Allow-Private-Network', 'true')
      $context.Response.Headers.Add('Access-Control-Max-Age', '600')
    }
    $route = $request.HttpMethod + ' ' + $request.Url.AbsolutePath
    if ($request.HttpMethod -eq 'OPTIONS') {
      $context.Response.StatusCode = 204
      $context.Response.Close()
    } elseif ($route -eq 'GET /status') {
      $snapshot = Get-Snapshot
      Write-Json $context 200 ([ordered]@{
        ok       = $true
        version  = $agentVersion
        printers = @($snapshot.printers)
        jobs     = @(Get-JobStates $snapshot)
      })
    } elseif ($route -eq 'POST /print') {
      $body = Read-Body $context
      $id = [string]$body.id
      $printerName = [string]$body.printer
      if ($id -notmatch '^[0-9a-fA-F-]{8,40}$' -or $printerName -eq '' -or -not $body.png) {
        Write-Json $context 400 @{ ok = $false; error = 'BAD_REQUEST' }
      } elseif ($tracked.ContainsKey($id)) {
        Write-Json $context 200 @{ ok = $true; replayed = $true }
      } else {
        try {
          Send-Label $printerName $id ([System.Convert]::FromBase64String([string]$body.png)) ([string]$body.media)
          $tracked[$id] = @{ printer = $printerName; state = 'printing'; problem = $false; finishedAt = $null }
          Write-Json $context 200 @{ ok = $true; replayed = $false }
        } catch {
          $code = 'PRINT_FAILED'
          if ($_.Exception.Message -match 'PRINTER_NOT_FOUND') { $code = 'PRINTER_NOT_FOUND' }
          if ($_.Exception.Message -match 'PAPER_NOT_FOUND') { $code = 'PAPER_NOT_FOUND' }
          Write-Json $context 200 @{ ok = $false; error = $code }
        }
      }
    } elseif ($route -eq 'POST /cancel') {
      $body = Read-Body $context
      $id = [string]$body.id
      if ($id -match '^[0-9a-fA-F-]{8,40}$') {
        try { Remove-SpoolJob $id } catch { }
        if ($tracked.ContainsKey($id)) { $tracked.Remove($id) }
      }
      Write-Json $context 200 @{ ok = $true }
    } elseif ($route -eq 'POST /quit') {
      $running = $false
      Write-Json $context 200 @{ ok = $true }
    } else {
      Write-Json $context 404 @{ ok = $false; error = 'NOT_FOUND' }
    }
  } catch {
    try { Write-Json $context 500 @{ ok = $false; error = 'AGENT_ERROR' } } catch { }
  }
}
$listener.Stop()
