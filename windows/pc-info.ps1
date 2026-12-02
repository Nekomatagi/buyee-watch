# Writes a short hardware and power summary to logs\pc-info.txt. No passwords or keys.
# Run: double-click pc-info.cmd
$ErrorActionPreference = "SilentlyContinue"
$out = Join-Path (Split-Path -Parent $PSScriptRoot) "logs\pc-info.txt"
New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$bb = Get-CimInstance Win32_BaseBoard
$bios = Get-CimInstance Win32_BIOS
$L = @()
$L += "PC: $($cs.Manufacturer) $($cs.Model)"
$L += "Windows: $($os.Caption) $($os.Version) build $($os.BuildNumber)"
$L += "CPU: $($cpu.Name) | cores $($cpu.NumberOfCores), threads $($cpu.NumberOfLogicalProcessors)"
$L += "Virtualization turned on in BIOS: $($cpu.VirtualizationFirmwareEnabled)"
$L += "Motherboard: $($bb.Manufacturer) $($bb.Product) $($bb.Version)"
$L += "BIOS: $($bios.Manufacturer) $($bios.SMBIOSBIOSVersion) $($bios.ReleaseDate)"
$L += "RAM total: " + [math]::Round($cs.TotalPhysicalMemory / 1GB, 1) + " GB"
foreach ($m in Get-CimInstance Win32_PhysicalMemory) { $L += "  stick: $([math]::Round($m.Capacity / 1GB)) GB, $($m.Speed) MHz, $($m.Manufacturer) $("$($m.PartNumber)".Trim())" }
foreach ($g in Get-CimInstance Win32_VideoController) { $L += "GPU: $($g.Name)" }
$L += "Disks:"
foreach ($d in Get-PhysicalDisk) { $L += "  $($d.FriendlyName) | $($d.MediaType) | $($d.BusType) | $([math]::Round($d.Size / 1GB)) GB" }
$L += "Drives:"
foreach ($v in Get-Volume | Where-Object DriveLetter) { $L += "  $($v.DriveLetter): $($v.FileSystemLabel) | $([math]::Round($v.Size / 1GB)) GB, free $([math]::Round($v.SizeRemaining / 1GB)) GB" }
$L += "Network (connected):"
foreach ($n in Get-NetAdapter | Where-Object Status -eq 'Up') { $L += "  $($n.Name) | $($n.InterfaceDescription) | $($n.LinkSpeed)" }
$L += "Power plan: " + (powercfg /getactivescheme)
$L += "Sleep after (plugged in): " + ((powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE | Select-String 'Current AC Power Setting Index') -replace '.*: ', '') + " (seconds, hex; 0x00000000 = never)"
$L += "Hibernate after (plugged in): " + ((powercfg /query SCHEME_CURRENT SUB_SLEEP HIBERNATEIDLE | Select-String 'Current AC Power Setting Index') -replace '.*: ', '')
$L += "Last start of Windows: $($os.LastBootUpTime)"
$L += "Recent sleep, restart and power events:"
foreach ($e in Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = @(41, 42, 107, 1074, 6006, 6008) } -MaxEvents 20) {
  $L += "  $($e.TimeCreated)  id $($e.Id)  $((($e.Message -split "`n")[0]).Trim())"
}
$L | Out-File -FilePath $out -Encoding utf8
Write-Host "Saved: $out" -ForegroundColor Green
