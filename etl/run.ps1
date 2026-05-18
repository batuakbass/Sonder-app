# ETL runner — web/.env.local'dan env'i otomatik yükler
# Kullanım:
#   cd etl
#   .\run.ps1                          # movielens_to_neighbors.py çalıştırır
#   .\run.ps1 tags                     # movielens_tags_export.py çalıştırır
#   .\run.ps1 neighbors --reset        # neighbors script + ek args
#
# Not: web/.env.local zorunlu (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY içerir)

$ErrorActionPreference = "Stop"

# 1) web/.env.local'dan env yükle
$envFile = Join-Path $PSScriptRoot "..\web\.env.local"
if (-not (Test-Path $envFile)) {
    Write-Error "web/.env.local bulunamadi: $envFile"
    exit 1
}

$envContent = Get-Content $envFile -Raw
if ($envContent -match "NEXT_PUBLIC_SUPABASE_URL\s*=\s*([^\r\n]+)") {
    $env:SUPABASE_URL = $matches[1].Trim('"' + "'")
}
if ($envContent -match "SUPABASE_SERVICE_ROLE_KEY\s*=\s*([^\r\n]+)") {
    $env:SUPABASE_SERVICE_ROLE_KEY = $matches[1].Trim('"' + "'")
}

# 2) Doğrula
if (-not $env:SUPABASE_URL -and $env:NEXT_PUBLIC_SUPABASE_URL) {
    $env:SUPABASE_URL = $env:NEXT_PUBLIC_SUPABASE_URL
}

if (-not $env:SUPABASE_URL -or -not $env:SUPABASE_SERVICE_ROLE_KEY) {
    Write-Error "SUPABASE_URL veya SUPABASE_SERVICE_ROLE_KEY eksik (.env.local kontrol et)"
    exit 1
}

# 3) Python script seç (varsayilan: neighbors)
$target = if ($args.Count -gt 0) { $args[0] } else { "neighbors" }
$extraArgs = if ($args.Count -gt 1) { $args[1..($args.Count - 1)] } else { @() }

$script = switch ($target) {
    "neighbors" { "movielens_to_neighbors.py" }
    "tags"      { "movielens_tags_export.py" }
    default     { $target }  # tam dosya adı verildiyse onu çalıştır
}

# 4) Windows Store Python yolu (msys64 python'una düşmemek için)
$pyExe = "C:\Users\batuh\AppData\Local\Microsoft\WindowsApps\PythonSoftwareFoundation.Python.3.12_qbz5n2kfra8p0\python.exe"
if (-not (Test-Path $pyExe)) {
    $pyExe = "python"  # fallback
}

Write-Host "==> Running: $script $($extraArgs -join ' ')" -ForegroundColor Cyan
Write-Host "==> SUPABASE_URL: $($env:SUPABASE_URL)" -ForegroundColor DarkGray

& $pyExe $script @extraArgs
