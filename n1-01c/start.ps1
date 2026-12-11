# N1-01C: start CVAT + the 3D detector after a reboot or a Docker Desktop restart, and wait until both are ready.
#
#   powershell -ExecutionPolicy Bypass -File n1-01c\start.ps1          # CVAT, nuclio, n101c-centerpoint
#   powershell -ExecutionPolicy Bypass -File n1-01c\start.ps1 -All     # also the other nuclio functions (SAM, YOLO...)
#
# Only "docker start" of the containers that already exist: nothing is created, rebuilt or upgraded (the CVAT
# version and the UI image stay as deployed). Ends with "READY" when http://localhost:8080 answers and the detector
# has loaded its model (warm-up done), so the first Review / Shift+A does not wait for the model.

param(
    [switch]$All,
    [int]$TimeoutSeconds = 300,
    [string]$Url = 'http://localhost:8080'
)

# Continue: docker writes warnings to stderr (Windows PowerShell 5.1 would stop on them); failures are thrown below
$ErrorActionPreference = 'Continue'
$detector = 'nuclio-nuclio-n101c-centerpoint'
$started = Get-Date

function Write-Step($text) { Write-Host ("[{0,5:N0} s] {1}" -f ((Get-Date) - $started).TotalSeconds, $text) }

docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker is not running: start Docker Desktop first, then run this script again.' }

$names = @(docker ps -a --format '{{.Names}}')
# traefik first (CVAT is behind it), then the CVAT services, then nuclio and its functions
$wanted = @('traefik') + ($names | Where-Object { $_ -like 'cvat_*' }) + @('nuclio', 'nuclio-local-storage-reader', $detector)
if ($All) { $wanted += $names | Where-Object { $_ -like 'nuclio-nuclio-*' } }
$wanted = $wanted | Where-Object { $names -contains $_ } | Select-Object -Unique
$missing = @('traefik', 'cvat_server', 'cvat_ui', 'nuclio') | Where-Object { $names -notcontains $_ }
if ($missing) { Write-Warning ("not found (deploy them first, see n1-01c/README.md): " + ($missing -join ', ')) }
# no detector: normal on a machine without an NVIDIA GPU (core mode: Auto click with the geometric estimate)
if ($names -notcontains $detector) {
    Write-Step "no 3D detector deployed: core mode only (Review / Snap need it; normal without an NVIDIA GPU)"
}

$running = @(docker ps --format '{{.Names}}')
$toStart = $wanted | Where-Object { $running -notcontains $_ }
if ($toStart) {
    Write-Step ("starting: " + ($toStart -join ', '))
    docker start @toStart | Out-Null
} else {
    Write-Step 'all containers already running'
}

# CVAT answers through traefik
while ($true) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "$Url/api/server/health/?format=json"
        if ($r.StatusCode -eq 200) { break }
    } catch { }
    if (((Get-Date) - $started).TotalSeconds -gt $TimeoutSeconds) { throw "CVAT did not answer at $Url within $TimeoutSeconds s (docker logs cvat_server)" }
    Start-Sleep -Seconds 2
}
Write-Step "CVAT is up at $Url"

# the workers (import, chunks...) run the tasks: a worker that keeps restarting leaves new tasks at "Queued 0%".
# Seen on Windows: a server image built from a CRLF checkout of backend_entrypoint.d/cvat.conf ("Unexpected component")
Start-Sleep -Seconds 5
$restarting = @(docker ps -a --filter 'name=cvat_worker' --format '{{.Names}} {{.Status}}') | Where-Object { $_ -match 'Restarting|Exited' }
if ($restarting) {
    throw ("CVAT workers are not running (" + (($restarting | ForEach-Object { ($_ -split ' ')[0] }) -join ', ') +
        "): new tasks would stay at Queued 0%. Fix: n1-01c/STUDY.md section E, row 'Queued 0%' (README 2.2 step 0).")
}
Write-Step "CVAT workers running"

# the detector logs "CenterPoint ready" after loading the model and the warm-up run
if ($names -contains $detector) {
    $since = docker inspect $detector --format '{{.State.StartedAt}}'
    while ($true) {
        $log = cmd /c "docker logs --since $since $detector 2>&1" | Select-String -Pattern 'CenterPoint (warm-up in \d+ ms|ready on \S+)'
        if ($log -match 'ready on') { break }
        if (((Get-Date) - $started).TotalSeconds -gt $TimeoutSeconds) { throw "the detector did not get ready within $TimeoutSeconds s (docker logs $detector)" }
        Start-Sleep -Seconds 2
    }
    $warm = ($log | Where-Object { $_ -match 'warm-up' } | Select-Object -Last 1)
    Write-Step ("3D detector ready" + $(if ($warm) { " (" + ($warm.Matches[0].Value -replace 'CenterPoint ', '') + ")" } else { '' }))
}

Write-Step "READY: open $Url"
