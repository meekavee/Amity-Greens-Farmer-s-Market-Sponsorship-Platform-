param(
  [Parameter(Mandatory = $true)]
  [string]$JMeterPath,
  [ValidateRange(1, 65535)]
  [int]$Port = 3000,
  [ValidateRange(1, 200000)]
  [int]$RecordCount = 50000
)

$ErrorActionPreference = "Stop"
$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
$testPlan = Join-Path $repositoryRoot "testing\jmeter\test-plans\Amity Greens load test.jmx"
$resultsDirectory = Join-Path $repositoryRoot "testing\jmeter\test-results"
$reportsDirectory = Join-Path $repositoryRoot "testing\jmeter\reports"

if (-not (Test-Path -LiteralPath $JMeterPath -PathType Leaf)) {
  throw "JMeter was not found at: $JMeterPath"
}
if (-not $env:LOAD_TEST_PASSWORD) {
  throw "Set LOAD_TEST_PASSWORD to the password printed by the load-test seed script."
}

$loadTestEmail = if ($env:LOAD_TEST_EMAIL) { $env:LOAD_TEST_EMAIL } else { "loadtest-organizer@example.invalid" }
if ($loadTestEmail -match "[`r`n=]" -or $env:LOAD_TEST_PASSWORD -match "[`r`n]") {
  throw "Load-test credentials contain unsupported line breaks or property delimiters."
}

$health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 5
if ($health.status -ne "ok" -or $health.database -ne "connected") {
  throw "The local API or database is unhealthy; refusing to run the load profiles."
}

New-Item -ItemType Directory -Force -Path $resultsDirectory, $reportsDirectory | Out-Null

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$propertiesFile = Join-Path $env:TEMP "amity-load-test-$timestamp.properties"
[System.IO.File]::WriteAllText(
  $propertiesFile,
  "LOAD_TEST_EMAIL=$loadTestEmail`r`nLOAD_TEST_PASSWORD=$env:LOAD_TEST_PASSWORD",
  [System.Text.Encoding]::ASCII
)

try {
  foreach ($users in @(3, 15, 25, 50, 100)) {
    $resultsFile = Join-Path $resultsDirectory "load-results-$RecordCount-rows-$users-users-$timestamp.jtl"
    $reportDirectory = Join-Path $reportsDirectory "load-report-$RecordCount-rows-$users-users-$timestamp"

    Write-Host "Running $RecordCount application records with $users virtual users..."
    & $JMeterPath `
      -q $propertiesFile `
      -n `
      -t $testPlan `
      "-JTHREADS=$users" `
      "-JPORT=$Port" `
      "-JRAMP_UP=10" `
      "-JDURATION=30" `
      "-JDATASET_ROWS=$RecordCount" `
      -l $resultsFile `
      -e `
      -o $reportDirectory

    if ($LASTEXITCODE -ne 0) {
      throw "JMeter failed at the $users-user stage with exit code $LASTEXITCODE."
    }
    $failedSamples = Import-Csv -LiteralPath $resultsFile | Where-Object { $_.success -ne "true" }
    if ($failedSamples.Count -gt 0) {
      throw "The $users-user stage recorded $($failedSamples.Count) failed samples; stopping before increasing load."
    }

    Write-Host "Report: $reportDirectory\index.html"
  }
} finally {
  Remove-Item -LiteralPath $propertiesFile -Force -ErrorAction SilentlyContinue
}
