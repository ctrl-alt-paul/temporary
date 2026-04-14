# Interactive Ollama model deletion
#
# Lists installed models, lets you pick one (or several), confirms, and runs
# `ollama rm` to delete them from both Ollama's registry and from disk.
#
# Designed to work when right-clicked in File Explorer > Run with PowerShell.

# --- Setup: make sure console stays open when launched via right-click ---

$ErrorActionPreference = 'Continue'

function Pause-AndExit {
    param([int]$Code = 0)
    Write-Host ""
    Write-Host "Press any key to close..." -ForegroundColor DarkGray
    try {
        $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
    } catch {
        Read-Host "Press Enter to close"
    }
    exit $Code
}

# --- Banner ---

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Ollama Model Deletion Tool" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# --- Check ollama is installed ---

try {
    $null = & ollama --version 2>&1
    if ($LASTEXITCODE -ne 0) { throw "ollama not responding" }
} catch {
    Write-Host "Ollama not found. Make sure it is installed and in your PATH." -ForegroundColor Red
    Pause-AndExit 1
}

# --- Get installed models ---

Write-Host "Fetching installed models..." -ForegroundColor Gray
Write-Host ""

$listOutput = & ollama list 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed to run 'ollama list'." -ForegroundColor Red
    foreach ($line in $listOutput) { Write-Host "  $line" -ForegroundColor DarkRed }
    Pause-AndExit 1
}

# Parse output. Expected header: NAME    ID    SIZE    MODIFIED
# Skip header, keep data rows.
$models = [System.Collections.ArrayList]::new()
$seenHeader = $false
foreach ($line in $listOutput) {
    $text = "$line".TrimEnd()
    if ([string]::IsNullOrWhiteSpace($text)) { continue }
    if (-not $seenHeader) {
        if ($text -match '^NAME\s+ID\s+SIZE') {
            $seenHeader = $true
        }
        continue
    }
    # Split on 2+ spaces since columns are space-padded
    $parts = [regex]::Split($text, '\s{2,}')
    if ($parts.Count -ge 3) {
        $null = $models.Add([PSCustomObject]@{
            Name     = $parts[0].Trim()
            Id       = $parts[1].Trim()
            Size     = $parts[2].Trim()
            Modified = if ($parts.Count -ge 4) { $parts[3].Trim() } else { "" }
        })
    }
}

if ($models.Count -eq 0) {
    Write-Host "No models installed." -ForegroundColor Yellow
    Pause-AndExit 0
}

# --- Check running models so we can warn about them ---

$runningNames = @()
try {
    $psOutput = & ollama ps 2>&1
    $seenPsHeader = $false
    foreach ($line in $psOutput) {
        $text = "$line".TrimEnd()
        if ([string]::IsNullOrWhiteSpace($text)) { continue }
        if (-not $seenPsHeader) {
            if ($text -match '^NAME\s+ID') { $seenPsHeader = $true }
            continue
        }
        $parts = [regex]::Split($text, '\s{2,}')
        if ($parts.Count -ge 1) { $runningNames += $parts[0].Trim() }
    }
} catch { }

# --- Display model list ---

Write-Host "Installed models:" -ForegroundColor Green
Write-Host ""
Write-Host ("  {0,3}  {1,-40} {2,-10} {3}" -f "#", "NAME", "SIZE", "MODIFIED") -ForegroundColor DarkGray
Write-Host ("  {0}" -f ("-" * 72)) -ForegroundColor DarkGray

for ($i = 0; $i -lt $models.Count; $i++) {
    $m = $models[$i]
    $num = $i + 1
    $isRunning = $runningNames -contains $m.Name
    $runningTag = if ($isRunning) { " [RUNNING]" } else { "" }
    $color = if ($isRunning) { "Yellow" } else { "White" }

    Write-Host ("  [{0,2}] {1,-40} {2,-10} {3}{4}" -f $num, $m.Name, $m.Size, $m.Modified, $runningTag) -ForegroundColor $color
}

Write-Host ""
Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""

# --- Prompt for selection ---

Write-Host "Options:" -ForegroundColor White
Write-Host "  - Enter model numbers separated by commas: 1,3,5"
Write-Host "  - Enter 'all' to delete every model (careful)"
Write-Host "  - Enter 'q' to quit"
Write-Host ""

$selection = Read-Host "Select model to delete"
$selTrimmed = $selection.Trim().ToLower()

if ([string]::IsNullOrWhiteSpace($selTrimmed) -or $selTrimmed -eq 'q') {
    Write-Host "Cancelled." -ForegroundColor Yellow
    Pause-AndExit 0
}

$selectedIndices = [System.Collections.ArrayList]::new()

if ($selTrimmed -eq 'all') {
    for ($j = 0; $j -lt $models.Count; $j++) {
        $null = $selectedIndices.Add($j)
    }
} else {
    foreach ($part in ($selection -split ',')) {
        $trimmed = $part.Trim()
        if ($trimmed -match '^\d+$') {
            $idx = [int]$trimmed - 1
            if ($idx -ge 0 -and $idx -lt $models.Count) {
                $null = $selectedIndices.Add($idx)
            } else {
                Write-Host "Skipping invalid number: $trimmed" -ForegroundColor Yellow
            }
        }
    }
}

if ($selectedIndices.Count -eq 0) {
    Write-Host "No valid models selected." -ForegroundColor Yellow
    Pause-AndExit 0
}

# --- Confirm ---

Write-Host ""
Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""
Write-Host "You are about to delete the following:" -ForegroundColor Yellow
Write-Host ""

$totalBytes = 0
foreach ($idx in $selectedIndices) {
    $m = $models[$idx]
    $isRunning = $runningNames -contains $m.Name
    $tag = if ($isRunning) { " [RUNNING - may fail]" } else { "" }
    Write-Host "  - $($m.Name) ($($m.Size))$tag" -ForegroundColor Yellow

    # Rough byte estimate for total
    $sizeMatch = [regex]::Match($m.Size, '([\d.]+)\s*([GM]B)')
    if ($sizeMatch.Success) {
        $n = [double]$sizeMatch.Groups[1].Value
        if ($sizeMatch.Groups[2].Value -eq 'GB') { $totalBytes += $n * 1GB }
        elseif ($sizeMatch.Groups[2].Value -eq 'MB') { $totalBytes += $n * 1MB }
    }
}

$totalGB = "{0:N2}" -f ($totalBytes / 1GB)
Write-Host ""
Write-Host ("Total disk space to reclaim: ~{0} GB" -f $totalGB) -ForegroundColor Gray
Write-Host ""
Write-Host "This will permanently delete the models from disk on this PC." -ForegroundColor Red
Write-Host "Ollama cloud models only have their registry entry removed (no local storage)." -ForegroundColor DarkGray
Write-Host ""

$confirm = Read-Host "Type 'yes' to proceed, anything else to cancel"
if ($confirm.Trim().ToLower() -ne 'yes') {
    Write-Host "Cancelled." -ForegroundColor Yellow
    Pause-AndExit 0
}

# --- Delete ---

Write-Host ""
Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""
Write-Host "Deleting $($selectedIndices.Count) models..." -ForegroundColor Green
Write-Host ""

$successCount = 0
$failedCount = 0

foreach ($idx in $selectedIndices) {
    $m = $models[$idx]
    Write-Host "  Deleting: $($m.Name)" -NoNewline -ForegroundColor White

    $output = & ollama rm $m.Name 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "   OK" -ForegroundColor Green
        $successCount++
    } else {
        Write-Host "   FAILED" -ForegroundColor Red
        foreach ($line in $output) {
            Write-Host "    $line" -ForegroundColor DarkRed
        }
        $failedCount++
    }
}

# --- Summary ---

Write-Host ""
Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""
Write-Host "Done! " -NoNewline -ForegroundColor Green
Write-Host "$successCount deleted" -NoNewline -ForegroundColor White
if ($failedCount -gt 0) {
    Write-Host ", $failedCount failed" -ForegroundColor Red
} else {
    Write-Host ""
}
Write-Host ""
Write-Host "Run 'ollama list' to verify." -ForegroundColor Gray

Pause-AndExit 0
