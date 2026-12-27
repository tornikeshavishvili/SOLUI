param(
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version = '2026.3.3',
    [ValidatePattern('^[a-fA-F0-9]{64}$')]
    [string]$Checksum = '30825468ff67afa161c7be0ba28560faa5a93a16a99f7e374a0f966612aeeb8e'
)

$ErrorActionPreference = 'Stop'
if (Get-Process -Name nvda -ErrorAction SilentlyContinue) { throw 'Use a desktop session with no NVDA instance running.' }
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("solui-nvda-" + [Guid]::NewGuid().ToString('N'))
$portable = Join-Path $scratch 'portable'
$profile = Join-Path $scratch 'profile'
$installer = $env:SOLUI_NVDA_INSTALLER
$evidence = Join-Path (Get-Location) (Join-Path '.solui' (Split-Path $scratch -Leaf))
$log = Join-Path $evidence 'speech.log'
New-Item -ItemType Directory -Path $scratch, $profile, $evidence | Out-Null
Write-Host "Screen-reader evidence: $evidence"
if ($env:GITHUB_OUTPUT) {
    "evidence=$evidence" | Add-Content -LiteralPath $env:GITHUB_OUTPUT -Encoding utf8
}
if (-not $installer) {
    $installer = Join-Path $scratch 'nvda-setup.exe'
    Invoke-WebRequest -UseBasicParsing -Uri "https://download.nvaccess.org/releases/$Version/nvda_$Version.exe" -OutFile $installer
}
if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ine $Checksum) { throw 'NVDA download checksum mismatch.' }
$setup = Start-Process -FilePath $installer -ArgumentList '--create-portable-silent', "--portable-path=""$portable""", '--minimal' -WindowStyle Hidden -PassThru -Wait
$executable = Join-Path $portable 'nvda.exe'
if ($setup.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $executable)) { throw 'NVDA portable creation failed.' }
@'
[general]
showWelcomeDialogAtStartup = False
[speech]
synth = espeak
[virtualBuffers]
autoSayAllOnPageLoad = False
'@ | Set-Content -LiteralPath (Join-Path $profile 'nvda.ini') -Encoding ascii
$env:SOLUI_NVDA_VERSION = $Version
$reader = Start-Process -FilePath $executable -ArgumentList '--minimal', '--disable-addons', '--lang=en', '--log-level=12', "--config-path=""$profile""", "--log-file=""$log""" -WindowStyle Hidden -PassThru
try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 60 -and -not $ready; $attempt++) {
        if ($reader.HasExited) { break }
        if (Test-Path -LiteralPath $log) {
            $ready = [bool](Select-String -LiteralPath $log -Pattern 'NVDA initialized' -SimpleMatch -Quiet)
        }
        if (-not $ready) { Start-Sleep -Milliseconds 250 }
    }
    if (-not $ready) { throw 'NVDA did not initialize on the Windows desktop.' }
    node benchmark/screen-reader.mjs $evidence
    if ($LASTEXITCODE -ne 0) { throw 'The NVDA speech audit failed.' }
} finally {
    if (-not $reader.HasExited) {
        Start-Process -FilePath $executable -ArgumentList '--quit' -WindowStyle Hidden -Wait
    }
}
