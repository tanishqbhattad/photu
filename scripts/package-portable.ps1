$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$outRoot = Join-Path $root "dist"
$package = Join-Path $outRoot "Photu-Portable"
$resolvedOutRoot = [System.IO.Path]::GetFullPath($outRoot)
$resolvedPackage = [System.IO.Path]::GetFullPath($package)

if (-not $resolvedPackage.StartsWith($resolvedOutRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Refusing to package outside dist: $resolvedPackage"
}

New-Item -ItemType Directory -Path $package -Force | Out-Null

$items = @(
  "assets",
  "lib",
  "app.js",
  "desktop-server.mjs",
  "electron-main.cjs",
  "index.html",
  "package.json",
  "README-DESKTOP.md",
  "scripts/package-portable.ps1",
  "share.css",
  "share.html",
  "share.js",
  "start-photu-desktop.cmd",
  "styles.css"
)

New-Item -ItemType Directory -Path (Join-Path $package "scripts") -Force | Out-Null
foreach ($item in $items) {
  $source = Join-Path $root $item
  $destination = Join-Path $package $item
  if (Test-Path -LiteralPath $source -PathType Container) {
    Copy-Item -LiteralPath $source -Destination $package -Recurse -Force
  } else {
    Copy-Item -LiteralPath $source -Destination $destination -Force
  }
}

New-Item -ItemType Directory -Path (Join-Path $package "data") -Force | Out-Null

$launcher = @"
@echo off
setlocal
cd /d "%~dp0"
echo Starting Photu Portable...
echo.
echo Open http://127.0.0.1:4173 after the server starts.
echo Keep this window open while using Photu.
echo.
node desktop-server.mjs
"@

Set-Content -LiteralPath (Join-Path $package "Photu-Portable.cmd") -Value $launcher -Encoding ASCII

Write-Host "Created $package"
