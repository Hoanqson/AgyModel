$ErrorActionPreference = "SilentlyContinue"

$BinDir = Join-Path $env:LOCALAPPDATA "agymodel\bin"
$BinPath = Join-Path $BinDir "agymodel.exe"
$StartupVbs = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\agymodel.vbs"
$StartMenuLnk = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\AgyModel Gateway.lnk"
$IdeCli = Join-Path $env:LOCALAPPDATA "Programs\Antigravity IDE\bin\antigravity-ide.cmd"

Write-Host "==> Stopping agymodel.exe..."
Stop-Process -Name agymodel -Force

if (Test-Path $BinPath) {
    & $BinPath uninstall --purge
}

if (Test-Path $IdeCli) {
    & $IdeCli --uninstall-extension agymodel.agymodel-ide
}

Remove-Item -Force $StartupVbs, $StartMenuLnk
Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA "agymodel")
Remove-Item -Recurse -Force (Join-Path $env:APPDATA "agymodel")

foreach ($k in @("CLOUD_CODE_URL", "GOOGLE_GEMINI_BASE_URL", "AICODE_ENDPOINT_URL")) {
    [Environment]::SetEnvironmentVariable($k, $null, "User")
}
if ([Environment]::GetEnvironmentVariable("GEMINI_API_KEY", "User") -eq "agymodel-local") {
    [Environment]::SetEnvironmentVariable("GEMINI_API_KEY", $null, "User")
}

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
$Cleaned = (($UserPath -split ";") | Where-Object { $_ -and ($_ -ne $BinDir) }) -join ";"
[Environment]::SetEnvironmentVariable("Path", $Cleaned, "User")

Write-Host "Uninstalled AgyModel completely."
