# Private console access (v0.7.37, CEO 4 Dec: use the console from the iPhone without remoting in).
# "tailscale serve" (NOT funnel) on port 8443: reachable only from devices in the CEO's tailnet.
# Only the console paths are served: /monitor and /summary. The Node-RED editor and PocketBase stay off.
# The public Funnel (port 443) keeps serving only /alerts for the email buttons.
$ErrorActionPreference = 'Stop'
function Say($text, $color = 'White') { Write-Host $text -ForegroundColor $color }

$exe = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $exe -and (Test-Path 'C:\Program Files\Tailscale\tailscale.exe')) { $exe = 'C:\Program Files\Tailscale\tailscale.exe' }
if (-not $exe) { Say "Tailscale is not installed. Run public-links.cmd first." Red; exit 1 }

$status = & $exe status --json | ConvertFrom-Json
if ($status.BackendState -ne 'Running') { Say "Tailscale is not signed in. Open Tailscale and sign in, then run this again." Red; exit 1 }
$name = ($status.Self.DNSName).TrimEnd('.')

Say "Opening the console to your own devices only (port 8443)..." Cyan
& $exe serve --bg --https=8443 --set-path=/monitor http://127.0.0.1:1880/monitor
if ($LASTEXITCODE -ne 0) { Say "Could not start. Send Claude a photo of this window." Red; exit 1 }
& $exe serve --bg --https=8443 --set-path=/summary http://127.0.0.1:1880/summary
if ($LASTEXITCODE -ne 0) { Say "Could not start the summary part. Send Claude a photo of this window." Red; exit 1 }

# Safety check: port 8443 must not be public.
$funnel = (& $exe funnel status 2>$null) -join "`n"
if ($funnel -match ':8443' -and $funnel -match 'Funnel on') {
  Say "WARNING: port 8443 is public. Turning that off now." Yellow
  & $exe funnel --https=8443 off
}

$url = "https://${name}:8443/monitor"
Say ""
Say "Done. Your console, on your own devices only:" Green
Say "   $url" Green
Say ""
Say "On the iPhone:"
Say "  1. Install the Tailscale app from the App Store and sign in with the same Google account."
Say "  2. Turn Tailscale on in the app."
Say "  3. Open the address above in Safari or Chrome. Tip: Share -> Add to Home Screen."
Say ""
Say "To switch it off:  tailscale serve --https=8443 off"
Set-Clipboard -Value $url
Say "(The address is copied.)" DarkGray
