$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$publicDir = Join-Path $root 'public'
$dataDir = Join-Path $root 'data'
$stateFile = Join-Path $dataDir 'store-state.json'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$port = 8080
$url = "http://localhost:$port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)

try {
  $listener.Start()
} catch {
  $port = 8081
  $url = "http://localhost:$port/"
  $listener = New-Object System.Net.HttpListener
  $listener.Prefixes.Add($url)
  $listener.Start()
}

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  SuperMart Operations Manager Console is RUNNING!" -ForegroundColor Green
Write-Host "  Localhost URL: $url" -ForegroundColor Yellow
Write-Host "  (Keep this window open while using the app. Ctrl+C to stop)" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Green
Write-Host ""

Start-Process $url

function Send-Json($res, $statusCode, $jsonText) {
  $bytes = $utf8NoBom.GetBytes($jsonText)
  $res.StatusCode = $statusCode
  $res.ContentType = 'application/json; charset=utf-8'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.OutputStream.Close()
}

while ($listener.IsListening) {
  try {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    $res.Headers.Add('Cache-Control', 'no-store')
    $reqPath = $req.Url.AbsolutePath

    if ($reqPath -eq '/api/health') {
      Send-Json $res 200 '{"ok":true}'
      continue
    }

    if ($reqPath -eq '/api/state' -and $req.HttpMethod -eq 'GET') {
      if (Test-Path $stateFile -PathType Leaf) {
        $saved = [System.IO.File]::ReadAllText($stateFile, $utf8NoBom)
        Send-Json $res 200 ("{`"state`":" + $saved + "}")
      } else {
        Send-Json $res 200 '{"state":null}'
      }
      continue
    }

    if ($reqPath -eq '/api/state' -and $req.HttpMethod -eq 'POST') {
      $reader = New-Object System.IO.StreamReader($req.InputStream, $utf8NoBom)
      $body = $reader.ReadToEnd()
      $reader.Close()
      $parsed = $body | ConvertFrom-Json
      if ($null -ne $parsed -and $null -ne $parsed.state) {
        if (!(Test-Path $dataDir)) {
          New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
        }
        $stateJson = $parsed.state | ConvertTo-Json -Depth 12
        [System.IO.File]::WriteAllText($stateFile, $stateJson, $utf8NoBom)
      }
      Send-Json $res 200 '{"ok":true}'
      continue
    }

    if ($reqPath -eq '/api/state/reset' -and $req.HttpMethod -eq 'POST') {
      if (Test-Path $stateFile) {
        Remove-Item $stateFile -Force
      }
      Send-Json $res 200 '{"ok":true}'
      continue
    }

    $relPath = if ($reqPath -eq '/' -or [string]::IsNullOrWhiteSpace($reqPath)) { 'index.html' } else { $reqPath.TrimStart('/') }
    $candidate = Join-Path $publicDir ($relPath -replace '/', '\')
    if (!(Test-Path $candidate -PathType Leaf)) {
      $candidate = Join-Path $publicDir 'index.html'
    }

    $ext = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
    $mime = switch ($ext) {
      '.html' { 'text/html; charset=utf-8' }
      '.css'  { 'text/css; charset=utf-8' }
      '.js'   { 'application/javascript; charset=utf-8' }
      '.json' { 'application/json; charset=utf-8' }
      '.svg'  { 'image/svg+xml' }
      default { 'application/octet-stream' }
    }

    $fileBytes = [System.IO.File]::ReadAllBytes($candidate)
    $res.StatusCode = 200
    $res.ContentType = $mime
    $res.ContentLength64 = $fileBytes.Length
    $res.OutputStream.Write($fileBytes, 0, $fileBytes.Length)
    $res.OutputStream.Close()
  } catch {
    # Ignore transient browser disconnect
  }
}
