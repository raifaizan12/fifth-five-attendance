# Run with Windows PowerShell under your own Windows account.
param([switch]$Setup)
$ErrorActionPreference = 'Stop'
$Folder = Join-Path $env:LOCALAPPDATA 'BSIT5M-Private'
New-Item -ItemType Directory -Path $Folder -Force | Out-Null
$Config = Join-Path $Folder 'connection.xml'
if ($Setup) {
    $Bin = (Get-Command pg_dump.exe -ErrorAction Stop).Source
    $Url = Read-Host 'Neon direct (non-pooled) PostgreSQL URL' -AsSecureString
    [pscustomobject]@{Url=$Url;Bin=$Bin} | Export-Clixml -LiteralPath $Config
}
$Settings = Import-Clixml -LiteralPath $Config
$Connection = [uri]([System.Net.NetworkCredential]::new('', $Settings.Url).Password)
if ($Connection.Scheme -notin 'postgres','postgresql' -or !$Connection.Host) { throw 'Invalid connection URL' }
$Parts = $Connection.UserInfo.Split(':',2)
$Base = Join-Path $Folder (Get-Date -Format 'yyyyMMdd-HHmmss')
$Old = $env:PGPASSWORD
$SSL = $env:PGSSLMODE
try {
    $env:PGPASSWORD = [uri]::UnescapeDataString($Parts[1])
    $env:PGSSLMODE = 'require'
    $PortNumber = if ($Connection.Port -gt 0) {$Connection.Port} else {5432}
    & $Settings.Bin -h $Connection.Host -p $PortNumber -U ([uri]::UnescapeDataString($Parts[0])) -w -Fc -f "$Base.partial" -d ([uri]::UnescapeDataString($Connection.AbsolutePath.TrimStart('/')))
    if ($LASTEXITCODE -ne 0) {throw 'Backup failed'}
    & (Join-Path (Split-Path $Settings.Bin) 'pg_restore.exe') -l "$Base.partial" | Out-Null
    if ($LASTEXITCODE -ne 0) {throw 'Invalid archive'}
    Move-Item -LiteralPath "$Base.partial" -Destination "$Base.dump"
    Write-Host "Backup saved to $Base.dump"
} finally {
    $env:PGPASSWORD = $Old
    $env:PGSSLMODE = $SSL
}
if ($Setup) {
    $Copy = Join-Path $Folder 'Run.ps1'
    Copy-Item -LiteralPath $PSCommandPath -Destination $Copy -Force
    $Action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + $Copy + '"')
    $Trigger = New-ScheduledTaskTrigger -Daily -At '8:00PM'
    $Options = New-ScheduledTaskSettingsSet -StartWhenAvailable
    Register-ScheduledTask -TaskName 'BSIT5M-LocalBackup' -Action $Action -Trigger $Trigger -Settings $Options
}
