param(
  [string]$BaseUrl = "http://127.0.0.1:18092",
  [string]$Username = "ops",
  [string]$Password = "123456"
)

$ErrorActionPreference = "Stop"
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession

Write-Host "Logging into $BaseUrl as $Username ..."
$loginBody = @{ username = $Username; password = $Password } | ConvertTo-Json
$null = Invoke-RestMethod -Uri "$BaseUrl/v2/api/auth/login" -Method Post -ContentType "application/json" -Body $loginBody -WebSession $session

Write-Host "Running CareNexus Golden Eval suite..."
$resp = Invoke-RestMethod -Uri "$BaseUrl/v2/api/ops/eval/run" -Method Post -WebSession $session
$data = $resp.data

Write-Host ""
Write-Host ("Total: {0} | Passed: {1} | Overall: {2}% | RedFlag Recall: {3}% | Negation Safety: {4}% | Routing: {5}% | Avg: {6}ms | P95: {7}ms" -f `
  $data.totalCases, $data.passedCases, $data.overallPassRate, $data.redFlagRecall, $data.negationSafetyRate, $data.routingAccuracy, $data.avgLatencyMs, $data.p95LatencyMs)

$data.cases | Select-Object id, category, passed, actualRedFlag, actualDepartmentName, latencyMs, failureReason | Format-Table -AutoSize

if ([double]$data.redFlagRecall -lt 100.0 -or [double]$data.overallPassRate -lt 80.0) {
  Write-Error "Golden Eval quality gate FAILED!"
  exit 1
}
Write-Host "Golden Eval quality gate PASSED."
