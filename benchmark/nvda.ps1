param(
    [Parameter(Mandatory)]
    [string]$Version,
    [Parameter(Mandatory)]
    [string]$Checksum
)

$ErrorActionPreference = 'Stop'
if (Get-Process -Name nvda -ErrorAction SilentlyContinue) { throw 'Use a desktop session with no NVDA instance running.' }
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("solui-nvda-" + [Guid]::NewGuid().ToString('N'))
$portable = Join-Path $scratch 'portable'
$profile = Join-Path $scratch 'profile'
$installer = Join-Path $scratch 'nvda-setup.exe'
$log = Join-Path $scratch 'speech.log'
New-Item -ItemType Directory -Path $scratch, $profile | Out-Null
if ($env:GITHUB_OUTPUT) {
    "evidence=$scratch" | Add-Content -LiteralPath $env:GITHUB_OUTPUT -Encoding utf8
}
Invoke-WebRequest -Uri "https://download.nvaccess.org/releases/$Version/nvda_$Version.exe" -OutFile $installer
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
    if (-not $ready) { throw 'NVDA did not initialize on the runner desktop.' }
    node benchmark/screen-reader.mjs $scratch
    if ($LASTEXITCODE -ne 0) { throw 'The NVDA speech audit failed.' }
} catch {
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 20 }
    throw
} finally {
    if (-not $reader.HasExited) {
        Start-Process -FilePath $executable -ArgumentList '--quit' -WindowStyle Hidden -Wait
    }
}
