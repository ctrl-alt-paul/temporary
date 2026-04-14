# Import LM Studio models into Ollama - interactive
#
# Scans the LM Studio models folder for GGUF files, groups them by directory,
# identifies main model vs projector (mmproj) files, and lets you choose which
# to import.
#
# Note: Ollama's current GGUF loader does not support vision projector files
# (PROJECTOR / multi-FROM syntax was removed). This script only imports the
# main GGUF - vision capability stays in LM Studio for multimodal models.
#
# Designed to work when right-clicked in File Explorer > Run with PowerShell.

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

# Trap unhandled errors so the user sees them before the window closes
trap {
    Write-Host ""
    Write-Host "SCRIPT ERROR:" -ForegroundColor Red
    Write-Host $_ -ForegroundColor Red
    Write-Host $_.ScriptStackTrace -ForegroundColor DarkRed
    Pause-AndExit 1
}

$LMStudioPath = "C:\Users\Paul\.lmstudio\models"
$TempModelfile = [System.IO.Path]::Combine($env:TEMP, "Modelfile")

# --- Helpers ---

function Format-FileSize {
    param([long]$bytes)
    if ($bytes -ge 1GB) { return "{0:N1} GB" -f ($bytes / 1GB) }
    if ($bytes -ge 1MB) { return "{0:N0} MB" -f ($bytes / 1MB) }
    return "{0:N0} KB" -f ($bytes / 1KB)
}

function Get-SuggestedName {
    param([string]$fileName)
    $n = [System.IO.Path]::GetFileNameWithoutExtension($fileName)
    $n = $n -replace '(?i)-Q\d.*$', ''
    $n = $n -replace '(?i)\.Q\d.*$', ''
    $n = $n -replace '(?i)-GGUF$', ''
    $n = $n -replace '(?i)\.gguf$', ''
    $n = $n.ToLower() -replace '[^a-z0-9\-\.]', '-'
    $n = $n -replace '-+', '-'
    $n = $n.Trim('-')
    return $n
}

function Test-ProjectorFile {
    param([string]$fileName)
    $low = $fileName.ToLower()
    return ($low -match 'mmproj' -or $low -match 'projector' -or $low -match 'clip-vit')
}

# --- Scan ---

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  LM Studio -> Ollama Model Importer" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $LMStudioPath)) {
    Write-Host "LM Studio models folder not found: $LMStudioPath" -ForegroundColor Red
    Pause-AndExit 1
}

try {
    $null = & ollama --version 2>&1
} catch {
    Write-Host "Ollama not found. Make sure it is installed and in your PATH." -ForegroundColor Red
    Pause-AndExit 1
}

Write-Host "Scanning: $LMStudioPath" -ForegroundColor Gray
Write-Host ""

$allGgufs = Get-ChildItem -Path $LMStudioPath -Recurse -Filter "*.gguf" -File

if ($allGgufs.Count -eq 0) {
    Write-Host "No GGUF files found." -ForegroundColor Yellow
    Pause-AndExit 0
}

$groups = $allGgufs | Group-Object { $_.DirectoryName }

$modelList = [System.Collections.ArrayList]::new()

foreach ($group in $groups) {
    $dir = $group.Name
    $files = $group.Group

    $mainFiles = @($files | Where-Object { -not (Test-ProjectorFile $_.Name) })
    $projFiles = @($files | Where-Object { Test-ProjectorFile $_.Name })

    foreach ($mainFile in $mainFiles) {
        $projPath = $null
        $projName = $null
        if ($projFiles.Count -gt 0) {
            $projPath = $projFiles[0].FullName
            $projName = $projFiles[0].Name
        }

        $entry = [PSCustomObject]@{
            MainFile      = $mainFile.FullName
            MainFileName  = $mainFile.Name
            MainSize      = $mainFile.Length
            Projector     = $projPath
            ProjectorName = $projName
            Directory     = $dir
            SuggestedName = Get-SuggestedName $mainFile.Name
        }
        $null = $modelList.Add($entry)
    }
}

if ($modelList.Count -eq 0) {
    Write-Host "No importable GGUF models found." -ForegroundColor Yellow
    Pause-AndExit 0
}

# --- Check existing Ollama models ---

Write-Host "Checking existing Ollama models..." -ForegroundColor Gray
$existingModels = [System.Collections.ArrayList]::new()
try {
    $ollamaList = & ollama list 2>&1
    foreach ($line in $ollamaList) {
        if ($line -match '^(\S+)\s') {
            $null = $existingModels.Add($Matches[1].ToLower())
        }
    }
} catch {}

# --- Display ---

Write-Host "Found $($modelList.Count) models:" -ForegroundColor Green
Write-Host ""

for ($i = 0; $i -lt $modelList.Count; $i++) {
    $m = $modelList[$i]
    $num = $i + 1
    $sizeStr = Format-FileSize $m.MainSize

    $existsCheck = "$($m.SuggestedName):latest"
    $alreadyExists = $existingModels -contains $existsCheck

    $existsTag = ""
    if ($alreadyExists) { $existsTag = " [ALREADY IN OLLAMA]" }

    $projTag = ""
    if ($m.Projector) { $projTag = " + vision projector" }

    $color = "White"
    if ($alreadyExists) { $color = "DarkGray" }

    Write-Host "  [$num] " -NoNewline -ForegroundColor Yellow
    Write-Host $m.MainFileName -NoNewline -ForegroundColor $color
    Write-Host " - $sizeStr$projTag$existsTag" -ForegroundColor Gray
    Write-Host "       Suggested name: " -NoNewline -ForegroundColor DarkGray
    Write-Host $m.SuggestedName -ForegroundColor Cyan
    Write-Host "       Path: $($m.Directory)" -ForegroundColor DarkGray
    Write-Host ""
}

# --- Selection ---

Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""
Write-Host "Options:" -ForegroundColor White
Write-Host "  - Enter model numbers separated by commas: 1,3,5"
Write-Host "  - Enter 'all' to import everything"
Write-Host "  - Enter 'q' to quit"
Write-Host ""

$selection = Read-Host "Select models to import"

$selTrimmed = $selection.Trim().ToLower()
if ($selTrimmed -eq 'q') {
    Write-Host "Cancelled." -ForegroundColor Yellow
    Pause-AndExit 0
}

$selectedIndices = [System.Collections.ArrayList]::new()

if ($selTrimmed -eq 'all') {
    for ($j = 0; $j -lt $modelList.Count; $j++) {
        $null = $selectedIndices.Add($j)
    }
} else {
    foreach ($part in ($selection -split ',')) {
        $trimmed = $part.Trim()
        if ($trimmed -match '^\d+$') {
            $idx = [int]$trimmed - 1
            if ($idx -ge 0 -and $idx -lt $modelList.Count) {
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

# --- Confirm names ---

Write-Host ""
Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""
Write-Host "Review Ollama names - press Enter to accept, or type a new name:" -ForegroundColor White
Write-Host ""

$importPlan = [System.Collections.ArrayList]::new()

foreach ($idx in $selectedIndices) {
    $m = $modelList[$idx]
    $promptStr = "  $($m.MainFileName) -> [$($m.SuggestedName)]"
    $custom = Read-Host $promptStr

    $finalName = $m.SuggestedName
    $customTrimmed = $custom.Trim()
    if ($customTrimmed.Length -gt 0) {
        $finalName = $customTrimmed.ToLower() -replace '[^a-z0-9\-\.]', '-'
    }

    $planEntry = [PSCustomObject]@{
        MainFile  = $m.MainFile
        Projector = $m.Projector
        Name      = $finalName
    }
    $null = $importPlan.Add($planEntry)
}

# --- Import ---

Write-Host ""
Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""
Write-Host "Importing $($importPlan.Count) models..." -ForegroundColor Green
Write-Host ""

$successCount = 0
$failedCount = 0

foreach ($plan in $importPlan) {
    Write-Host "  Importing: " -NoNewline -ForegroundColor White
    Write-Host $plan.Name -ForegroundColor Cyan

    # Build Modelfile content.
    # Note: we intentionally DO NOT include the vision projector (mmproj) file.
    # Current Ollama removed support for PROJECTOR / multi-FROM syntax, so the
    # only path that works is importing the main GGUF alone. Vision will not
    # function through Ollama; use LM Studio for multimodal use of these models.
    $mfContent = "FROM $($plan.MainFile)"
    if ($plan.Projector -ne $null -and $plan.Projector.Length -gt 0) {
        $projLeaf = Split-Path -Leaf $plan.Projector
        Write-Host "    (Skipping vision projector: $projLeaf - unsupported by current Ollama)" -ForegroundColor DarkYellow
    }

    $mfContent | Set-Content -Path $TempModelfile -Encoding UTF8

    try {
        $createName = $plan.Name
        $output = & ollama create $createName -f $TempModelfile 2>&1
        $exitCode = $LASTEXITCODE

        if ($exitCode -eq 0) {
            Write-Host "    OK" -ForegroundColor Green
            $successCount++
        } else {
            Write-Host "    FAILED - exit code $exitCode" -ForegroundColor Red
            foreach ($outLine in $output) {
                Write-Host "    $outLine" -ForegroundColor DarkRed
            }
            $failedCount++
        }
    } catch {
        Write-Host "    ERROR: $_" -ForegroundColor Red
        $failedCount++
    }

    Write-Host ""
}

# --- Cleanup ---

if (Test-Path $TempModelfile) {
    Remove-Item $TempModelfile -Force
}

# --- Summary ---

Write-Host "----------------------------------------" -ForegroundColor Gray
Write-Host ""
Write-Host "Done! " -NoNewline -ForegroundColor Green
Write-Host "$successCount imported" -NoNewline -ForegroundColor White
if ($failedCount -gt 0) {
    Write-Host ", $failedCount failed" -ForegroundColor Red
} else {
    Write-Host ""
}
Write-Host ""
Write-Host "Run 'ollama list' to see your models." -ForegroundColor Gray

Pause-AndExit 0
