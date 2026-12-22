# Run from the extracted v13.1 project folder. Requires Git, Node.js 22 and npm.
$ErrorActionPreference = 'Stop'
$Repository = 'https://github.com/raifaizan12/fifth-five-attendance.git'
$Destination = Join-Path $env:TEMP ("BSIT13-" + [guid]::NewGuid())
foreach ($Name in 'git','node','npm.cmd') { Get-Command $Name -ErrorAction Stop | Out-Null }
git clone $Repository $Destination
if ($LASTEXITCODE -ne 0) { throw 'Clone failed.' }
Push-Location $Destination
try {
    $Branch = git branch --show-current
    if ($LASTEXITCODE -ne 0 -or !$Branch) { throw 'Default branch not found.' }
    foreach ($Path in (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'release-files.txt'))) {
        if ($Path -notmatch '^[a-zA-Z0-9_./-]+$' -or $Path.Contains('..') -or $Path.StartsWith('/') -or $Path -match '(^|/)\.git(/|$)' -or ($Path -match '(^|/)\.env' -and $Path -ne '.env.example')) { throw 'Invalid release file.' }
        $Target = Join-Path $Destination $Path
        New-Item -ItemType Directory -Path (Split-Path -Parent $Target) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $Path) -Destination $Target -Force
        git add -- $Path
        if ($LASTEXITCODE -ne 0) { throw "Cannot stage $Path" }
    }
    if (Test-Path -LiteralPath 'geofence.js') {
        git rm --ignore-unmatch -- geofence.js
        if ($LASTEXITCODE -ne 0) { throw 'Could not remove legacy geofence module.' }
    }
    git rm --ignore-unmatch -- classroom.js public/classroom.js room.js public/room.js public/room.css campus.js public/campus.css public/campus.js public/practice-worker.js public/vendor/pdf.min.mjs public/vendor/pdf.worker.min.mjs public/vendor/js-interpreter.min.js public/vendor/js-interpreter.min.js.LICENSE.txt public/vendor/LICENSE-interpreter public/vendor/LICENSE-pdfjs
    if ($LASTEXITCODE -ne 0) { throw "Legacy file cleanup failed." }
    git diff --cached --quiet
    if ($LASTEXITCODE -eq 0) { Write-Host 'No changes to push.'; return }
    if ($LASTEXITCODE -ne 1) { throw 'Diff failed.' }
    npm.cmd ci --include=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw 'Tests failed. Nothing pushed.' }
    git diff --cached --stat
    if ((Read-Host "Type PUSH to update $Repository on branch $Branch") -cne 'PUSH') { Write-Host "Stopped before commit. Review $Destination"; return }
    git commit -m "Portal v13.1: photo adjustments and class memories"
    if ($LASTEXITCODE -ne 0) { throw 'Commit failed.' }
    $UseCli = $false
    if (Get-Command gh.exe -ErrorAction SilentlyContinue) {
        $Account = gh.exe api user --jq ".login"
        $UseCli = ($LASTEXITCODE -eq 0 -and $Account -eq "raifaizan12")
    }
    if ($UseCli) {
        git -c "credential.helper=" -c "credential.helper=!gh auth git-credential" push origin $Branch
    } else {
        git push origin $Branch
    }
    if ($LASTEXITCODE -ne 0) { throw "Push failed. Check the clone at $Destination" }
    Write-Host "Updated $Branch successfully." -ForegroundColor Green
} finally { Pop-Location }

