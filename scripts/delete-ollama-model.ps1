# Interactive Ollama model deletion
#
# Lists installed models, lets you pick one (or several), confirms, and runs
# `ollama rm` to delete them from both Ollama's registry and from disk.
#
# Also detects models that were imported with hardlink mode (blobs linked to
# LM Studio source GGUFs) and offers to delete the original LM Studio files
# as well - otherwise `ollama rm` alone won't actually free disk space on
# hardlinked models.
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

# Paths for blob/manifest inspection
$OllamaRoot = Join-Path $env:USERPROFILE ".ollama\models"
$OllamaBlobsDir = Join-Path $OllamaRoot "blobs"
$OllamaManifestDir = Join-Path $OllamaRoot "manifests"
$LmStudioRoot = Join-Path $env:USERPROFILE ".lmstudio\models"

# --- Hardlink detection helpers ---

# Resolve the manifest path for a given "name:tag" model name.
# Ollama stores manifests under .ollama/models/manifests/<registry>/<namespace>/<name>/<tag>
# For library models: registry.ollama.ai/library/<name>/<tag>
# For HF models: hf.co/<user>/<repo>/<tag>
function Get-ManifestPath {
    param([string]$ModelName)

    $parts = $ModelName -split ':', 2
    $baseName = $parts[0]
    $tag = if ($parts.Count -ge 2) { $parts[1] } else { 'latest' }

    # Most common path: library/<name>
    $libraryPath = Join-Path $OllamaManifestDir "registry.ollama.ai\library\$baseName\$tag"
    if (Test-Path $libraryPath) { return $libraryPath }

    # HuggingFace pulls: hf.co/<user>/<repo>/<tag>
    if ($baseName -like 'hf.co/*') {
        $hfPath = Join-Path $OllamaManifestDir ($baseName -replace '/', '\') | Join-Path -ChildPath $tag
        if (Test-Path $hfPath) { return $hfPath }
    }

    # Fallback: search for a manifest whose relative path ends with "$baseName\$tag"
    if (Test-Path $OllamaManifestDir) {
        $all = Get-ChildItem $OllamaManifestDir -Recurse -File -ErrorAction SilentlyContinue
        foreach ($f in $all) {
            if ($f.Name -eq $tag) {
                $parentName = Split-Path $f.DirectoryName -Leaf
                if ($parentName -eq $baseName -or $f.FullName -like "*$baseName\$tag") {
                    return $f.FullName
                }
            }
        }
    }
    return $null
}

# Return the list of blob file paths referenced by a model's manifest.
function Get-ModelBlobs {
    param([string]$ModelName)

    $manifestPath = Get-ManifestPath $ModelName
    if (-not $manifestPath) { return @() }

    try {
        $manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json -ErrorAction Stop
    } catch {
        return @()
    }

    $blobs = [System.Collections.ArrayList]::new()
    if ($manifest.config -and $manifest.config.digest) {
        $digest = $manifest.config.digest -replace ':', '-'
        $null = $blobs.Add((Join-Path $OllamaBlobsDir $digest))
    }
    if ($manifest.layers) {
        foreach ($layer in $manifest.layers) {
            $digest = $layer.digest -replace ':', '-'
            $null = $blobs.Add((Join-Path $OllamaBlobsDir $digest))
        }
    }
    return ($blobs | Where-Object { Test-Path $_ })
}

# If the given blob is hardlinked to a file under LM Studio's models folder,
# return that LM Studio path. Otherwise return $null.
function Get-HardlinkedLmStudioSource {
    param([string]$BlobPath)

    if (-not (Test-Path $BlobPath)) { return $null }

    $lines = & fsutil hardlink list $BlobPath 2>$null
    if ($LASTEXITCODE -ne 0) { return $null }

    # fsutil prints paths without the drive letter, e.g. "\Users\Paul\.ollama\..."
    # We need to prepend the drive of the blob file to match.
    $drive = Split-Path -Qualifier $BlobPath
    foreach ($line in $lines) {
        $p = $line.Trim()
        if (-not $p) { continue }
        if ($p.StartsWith('\')) { $p = "$drive$p" }
        if ($p -like "$LmStudioRoot*") { return $p }
    }
    return $null
}

# Summarize all hardlink sources found for the selected models.
# Returns a hashtable: modelName -> array of LM Studio source paths
function Get-HardlinkSources {
    param([array]$SelectedModels)

    $result = @{}
    foreach ($m in $SelectedModels) {
        $sources = [System.Collections.ArrayList]::new()
        $blobs = Get-ModelBlobs $m.Name
        foreach ($blob in $blobs) {
            $lmsPath = Get-HardlinkedLmStudioSource $blob
            if ($lmsPath -and -not $sources.Contains($lmsPath)) {
                $null = $sources.Add($lmsPath)
            }
        }
        if ($sources.Count -gt 0) {
            $result[$m.Name] = $sources
        }
    }
    return $result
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

# --- Detect hardlinks to LM Studio ---

Write-Host "Checking for hardlinked LM Studio sources..." -ForegroundColor Gray

$selectedModels = @()
foreach ($idx in $selectedIndices) { $selectedModels += $models[$idx] }
$hardlinkSources = Get-HardlinkSources $selectedModels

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

    if ($hardlinkSources.ContainsKey($m.Name)) {
        foreach ($src in $hardlinkSources[$m.Name]) {
            Write-Host "      hardlinked to: $src" -ForegroundColor DarkCyan
        }
    }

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

# If any selected model has a hardlinked source, prompt about the LM Studio files.
$deleteLmsSources = $false
if ($hardlinkSources.Count -gt 0) {
    Write-Host "Some models are hardlinked to LM Studio source GGUFs." -ForegroundColor Cyan
    Write-Host "Running 'ollama rm' alone will NOT free disk space for these." -ForegroundColor DarkYellow
    Write-Host ""
    Write-Host "  [y] Delete from Ollama AND delete the LM Studio source file(s)" -ForegroundColor White
    Write-Host "      (frees disk space; removes from LM Studio too)" -ForegroundColor DarkGray
    Write-Host "  [n] Delete from Ollama only (leaves LM Studio files intact)" -ForegroundColor White
    Write-Host "      (no disk reclaim for hardlinked models)" -ForegroundColor DarkGray
    Write-Host ""
    $lmsChoice = Read-Host "Delete LM Studio source files too? (y/n)"
    $deleteLmsSources = ($lmsChoice.Trim().ToLower() -eq 'y')
    Write-Host ""
}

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
$lmsDeletedCount = 0
$lmsFailedCount = 0

foreach ($idx in $selectedIndices) {
    $m = $models[$idx]
    Write-Host "  Deleting: $($m.Name)" -NoNewline -ForegroundColor White

    $output = & ollama rm $m.Name 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "   OK" -ForegroundColor Green
        $successCount++

        # If user opted in, delete the hardlinked LM Studio source file(s) too.
        if ($deleteLmsSources -and $hardlinkSources.ContainsKey($m.Name)) {
            foreach ($lmsPath in $hardlinkSources[$m.Name]) {
                Write-Host "    LMS source: $lmsPath" -NoNewline -ForegroundColor DarkCyan
                try {
                    Remove-Item $lmsPath -Force -ErrorAction Stop
                    Write-Host "   DELETED" -ForegroundColor Green
                    $lmsDeletedCount++
                } catch {
                    Write-Host "   FAILED ($_)" -ForegroundColor Red
                    $lmsFailedCount++
                }
            }
        }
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
Write-Host "$successCount Ollama entries deleted" -NoNewline -ForegroundColor White
if ($failedCount -gt 0) {
    Write-Host ", $failedCount failed" -ForegroundColor Red
} else {
    Write-Host ""
}
if ($lmsDeletedCount -gt 0 -or $lmsFailedCount -gt 0) {
    Write-Host "LM Studio source files: " -NoNewline -ForegroundColor White
    Write-Host "$lmsDeletedCount deleted" -NoNewline -ForegroundColor Green
    if ($lmsFailedCount -gt 0) {
        Write-Host ", $lmsFailedCount failed" -ForegroundColor Red
    } else {
        Write-Host ""
    }
}
Write-Host ""
Write-Host "Run 'ollama list' to verify." -ForegroundColor Gray

Pause-AndExit 0
