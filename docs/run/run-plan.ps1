# Runs the rest of docs/plan.md unattended, one fresh Claude Code session per step, and checks each step itself.
# From the repo folder:  powershell -ExecutionPolicy Bypass -File docs\run\run-plan.ps1
# Stop with Ctrl+C. Run it again to carry on: finished steps are remembered in .run\done.txt.
# Only some steps:       ... run-plan.ps1 -Only 9.2,9.3      Try it without Claude:  ... run-plan.ps1 -DryRun
param([string]$Only = '', [string]$Model = 'claude-opus-5-6', [string]$Effort = 'high', [switch]$DryRun)

# Each branch starts from the one before it, so open and merge the pull requests in this order.
$Steps = @(
  @('9.2', 'feat/answer-quality'), @('9.3', 'feat/answer-quality'), @('9.4', 'feat/answer-quality'),
  @('9.5', 'feat/answer-quality'), @('9.6', 'feat/answer-quality'),
  @('10.2', 'feat/show-it'), @('10.3', 'feat/show-it'), @('10.4', 'feat/show-it'),
  @('11.1', 'feat/language-gaps'), @('11.2', 'feat/more-routes'), @('11.3', 'feat/mcp-server'),
  @('11.4', 'feat/explain-pr'), @('11.5', 'feat/compare-versions'),
  @('12.1', 'feat/design-touches'), @('12.2', 'feat/design-touches'), @('12.3', 'feat/design-touches'), @('12.4', 'feat/design-touches')
)
$Allowed = 'Bash(uv run python -m scripts.eval:*)', 'Bash(npx vitest run:*)'  # on top of .claude/settings.json
$Tries = 2

$Root = (git rev-parse --show-toplevel)
if (-not $Root) { Write-Host 'Run this from the ariadne folder.'; exit 1 }
Set-Location $Root
New-Item -ItemType Directory -Force .run | Out-Null
$DoneFile = '.run/done.txt'
if (-not (Test-Path $DoneFile)) { New-Item -ItemType File $DoneFile | Out-Null }

function Say($text) {
  $line = "$(Get-Date -Format 'MM-dd HH:mm')  $text"
  Write-Host $line
  Add-Content .run/run.txt $line
}
function Stop-Run($text) {
  Say "STOPPED: $text"
  [console]::beep(400, 900)
  exit 1
}
function Test-Clean { -not (git status --porcelain --untracked-files=no) }

# The same checks as /check. Returns the name of the first one that fails, or nothing.
function Find-Failure($step) {
  $checks = @(
    @('backend', 'uv', @('run', 'pytest', '-q')), @('backend', 'uv', @('run', 'ruff', 'check')),
    @('frontend', 'npm', @('run', 'lint')), @('frontend', 'npx', @('vitest', 'run', '--maxWorkers=3')), @('frontend', 'npm', @('run', 'build'))
  )
  foreach ($c in $checks) {
    Push-Location $c[0]
    $exe = $c[1]; $rest = $c[2]
    & $exe @rest | Out-File "$Root/.run/$step-checks.txt" -Append -Encoding utf8
    $code = $LASTEXITCODE
    Pop-Location
    if ($code -ne 0) { return "$exe $($rest -join ' ')" }
  }
}

if (-not (Test-Path docs/run/step.md)) { Stop-Run 'docs/run/step.md is missing: switch to the branch docs/plan-phases-9-12 first.' }
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { Stop-Run 'Claude Code (claude) is not installed or not on PATH.' }
$Template = Get-Content docs/run/step.md -Raw
$want = @($Only -split '[,\s]+' | Where-Object { $_ })

if ($env:OS -eq 'Windows_NT') {  # keep the PC awake while this runs; the screen may still turn off
  Add-Type -Namespace Ariadne -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
  [Ariadne.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null
}

if (-not $DryRun -and (Test-Clean)) {  # else a broken setup here would look like Claude's mistake
  Say 'Checking that everything passes before the first step'
  if ($failed = Find-Failure 'before') { Stop-Run "this fails before any step ran: $failed (output in .run/before-checks.txt). Try 'uv sync' in backend and 'npm install' in frontend." }
}

foreach ($s in $Steps) {
  $step = $s[0]; $branch = $s[1]
  if ($want.Count -and $want -notcontains $step) { continue }
  if (@(Get-Content $DoneFile) -contains $step) { continue }

  $current = git branch --show-current
  if ($current -ne $branch) {
    if ($DryRun) { Say "would run $step on $branch"; continue }
    if (-not (Test-Clean)) { Stop-Run "there are uncommitted changes on $current. Commit or undo them, then run this again." }
    git rev-parse --verify --quiet "refs/heads/$branch" | Out-Null
    if ($LASTEXITCODE -eq 0) { git switch $branch } else { git switch -c $branch }
    if ($LASTEXITCODE -ne 0) { Stop-Run "couldn't switch to $branch." }
  }
  if ($DryRun) { Say "would run $step on $branch"; continue }

  # Where the step began, kept across restarts, so a step cut off after its commits still counts them.
  $startFile = ".run/$step-start.txt"
  if (-not (Test-Path $startFile)) { git rev-parse HEAD | Set-Content $startFile }
  $start = (Get-Content $startFile -Raw).Trim()

  $note = ''
  $ok = $false
  for ($try = 1; $try -le $Tries -and -not $ok; $try++) {
    Say "$step on $branch, try $try"
    $prompt = $Template.Replace('{{STEP}}', $step).Replace('{{BRANCH}}', $branch) + $note
    $prompt | claude -p --model $Model --effort $Effort --permission-mode acceptEdits --allowedTools $Allowed --output-format json |
      Out-File ".run/$step-try$try.json" -Encoding utf8
    if ($LASTEXITCODE -ne 0) { Stop-Run "Claude Code ended with an error at $step (a usage limit, perhaps: see .run/$step-try$try.json). Run this again later to carry on." }

    if ((git branch --show-current) -ne $branch) { Stop-Run "$step left the branch $branch." }
    if (-not (Test-Clean)) { $problem = 'it left uncommitted changes' }
    elseif ((git rev-parse HEAD) -eq $start) { $problem = 'it made no commits' }
    elseif ($failed = Find-Failure $step) { $problem = "this check fails: $failed (output in .run/$step-checks.txt)" }
    else { $ok = $true; break }
    Say "$step isn't finished: $problem"
    $note = "`n`nA first try at this step ended, but $problem. Finish it."
  }
  if (-not $ok) { Stop-Run "$step still isn't right after $Tries tries: $problem" }
  Add-Content $DoneFile $step
  Say "$step done, $(git rev-list --count "$start..HEAD") commits"
}
if ($DryRun) { exit 0 }
Say 'All steps done. Read docs/run/log.md, then push the branches in order.'
1..3 | ForEach-Object { [console]::beep(900, 250) }
exit 0
