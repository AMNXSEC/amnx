# One-command publish: pull latest -> rebuild data -> commit -> push to GitHub Pages.
# Usage:
#   .\publish.ps1                     (prompts for a message, Enter = auto message)
#   .\publish.ps1 "blog: new post"
#   .\publish.ps1 -SkipBuild "message"
# Or double-click publish.bat in Explorer.
param(
  [string]$Message = "",
  [switch]$SkipBuild
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Fail($msg) { Write-Host "`nERROR: $msg" -ForegroundColor Red; exit 1 }

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail "git not found. Install Git for Windows: https://git-scm.com/download/win" }
if (-not $SkipBuild -and -not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "node not found (needed for scripts/build-data.mjs). Install Node.js LTS: https://nodejs.org" }
if (-not (git rev-parse --is-inside-work-tree 2>$null)) { Fail "not a git repository: $PSScriptRoot" }

$branch = git branch --show-current
if ($branch -ne "main") {
  Write-Host "Switching to main (was on '$branch')..."
  git checkout main
  if ($LASTEXITCODE -ne 0) { Fail "could not switch to main - resolve any conflicts first, then re-run." }
}

# 1. Pull first (posts published from the browser commit straight to GitHub,
#    so local must catch up before pushing or the push would be rejected).
$stashed = $false
if (git status --porcelain) {
  Write-Host "Stashing local changes so we can pull the latest from GitHub..."
  git stash push -m "publish-auto" --include-untracked | Out-Host
  $stashed = $true
}
Write-Host "Pulling latest from GitHub (origin/main)..."
git pull --rebase origin main
if ($LASTEXITCODE -ne 0) { Fail "git pull failed. Fix the conflict, then re-run publish.ps1 (your work is safe in git stash if stashed: git stash list)." }
if ($stashed) {
  git stash pop | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail "stash pop conflict after pull. Resolve the conflicted files, then 'git add -A; git commit; git push origin main' manually." }
}

# 2. Rebuild baked data (site/content.json, themes, wall) from portfolio.config.json + blog/posts.json
if (-not $SkipBuild) {
  Write-Host "Rebuilding site data (node scripts/build-data.mjs)..."
  node scripts/build-data.mjs
  if ($LASTEXITCODE -ne 0) { Fail "build-data.mjs failed - fix the error above, nothing was committed." }
}

# 3. Stage + commit
git add -A
git diff --cached --quiet
if ($LASTEXITCODE -eq 0) { Write-Host "`nNothing to publish - working tree already matches GitHub." -ForegroundColor Green; exit 0 }

if (-not $Message) {
  $default = "update: " + (Get-Date -Format "yyyy-MM-dd HH:mm")
  $typed = Read-Host "Commit message [$default]"
  $Message = if ($typed) { $typed } else { $default }
}
git commit -m $Message
if ($LASTEXITCODE -ne 0) { Fail "git commit failed." }

# 4. Push -> GitHub Actions deploys Pages
Write-Host "Pushing to GitHub (origin/main)..."
git push origin main
if ($LASTEXITCODE -ne 0) { Fail "git push failed (network or auth?). Your commit is saved locally - just re-run publish.ps1 once fixed." }

Write-Host "`nPublished. Live in ~30-60s at: https://amnxsec.github.io/amnx/" -ForegroundColor Green
