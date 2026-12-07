# Public links for the email buttons (v0.7.35, CEO 3 Dec 00:58: buttons don't work from the iPhone).
# Tailscale Funnel gives this PC one HTTPS address. Only the /alerts pages (the signed email buttons)
# are put on it, and (v0.7.48) /ext, the extension's door (sign-in and own items only),
# and (v0.7.51) /home, each person's Home page (signed link from the digest email).
# The console, PocketBase and the Node-RED editor stay private on this PC.
# -NoPrompt (v0.7.48): run by the update task for a remote "put /ext online" request; no clipboard.
param([switch]$NoPrompt)
$ErrorActionPreference = 'Stop'

function Say($text, $color = 'White') { Write-Host $text -ForegroundColor $color }

$ts = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $ts) {
  $guess = 'C:\Program Files\Tailscale\tailscale.exe'
  if (Test-Path $guess) { $ts = Get-Item $guess }
}
if (-not $ts) {
  Say "Tailscale is not installed yet." Yellow
  Say "1. Download it from https://tailscale.com/download/windows and install it."
  Say "2. Sign in with your Google account when it asks."
  Say "3. Run public-links.cmd again."
  if (-not $NoPrompt) { Start-Process 'https://tailscale.com/download/windows' }
  exit 1
}
$exe = $ts.Source; if (-not $exe) { $exe = $ts.FullName }

$status = & $exe status --json 2>$null | ConvertFrom-Json
if (-not $status -or -not $status.Self -or $status.BackendState -ne 'Running') {
  Say "Tailscale is installed but not signed in. Opening the sign-in..." Yellow
  if ($NoPrompt) { exit 1 }
  & $exe up
  $status = & $exe status --json | ConvertFrom-Json
}
$name = ($status.Self.DNSName).TrimEnd('.')
if (-not $name) { Say "Could not read this PC's Tailscale name." Red; exit 1 }

Say "Putting only the email-button pages online..." Cyan
& $exe funnel --bg --https=443 --set-path=/alerts http://127.0.0.1:1880/alerts
if ($LASTEXITCODE -eq 0) {
  # v0.7.48: the extension's door, so friends can use the extension from their own PC.
  Say "Putting the extension's door online (/ext)..." Cyan
  & $exe funnel --bg --https=443 --set-path=/ext http://127.0.0.1:1880/ext
}
if ($LASTEXITCODE -eq 0) {
  # v0.7.51: each person's Home page, opened from the signed link in their digest email.
  Say "Putting the Home pages online (/home)..." Cyan
  & $exe funnel --bg --https=443 --set-path=/home http://127.0.0.1:1880/home
}
if ($LASTEXITCODE -ne 0) {
  Say "Funnel did not start. Tailscale may ask you to allow Funnel for this PC in its admin page (a link is shown above). Allow it, then run this again." Yellow
  exit 1
}

$url = "https://$name"
Say ""
Say "Done. Public address for the email buttons:" Green
Say "   $url/alerts" Green
Say ""
Say "Last step (yours, because it is the .env file):" White
Say "  1. Open D:\buyee-watch\.env in Notepad."
Say "  2. Add this line (or change it if PUBLIC_URL is already there):"
Say "        PUBLIC_URL=$url" Cyan
Say "  3. Save, then run restart-server.cmd."
Say ""
Say "New emails will then have buttons that work on any phone. Emails already sent keep the old links."
Say "To switch it off later:  tailscale funnel --https=443 --set-path=/alerts off"
if (-not $NoPrompt) {
  Set-Clipboard -Value "PUBLIC_URL=$url"
  Say "(The PUBLIC_URL line is already copied: just paste it into .env.)" DarkGray
}
