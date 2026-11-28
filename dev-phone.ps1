# Runs the backend and frontend so the iPhone can reach them over Tailscale.
# Usage (from the repo root):  .\dev-phone.ps1
# Then open http://<tailscale-ip>:5500 in Safari on the phone.
#
# Opening an encrypted OneDrive backup (see "Backups" below):
#   .\dev-phone.ps1 -Decrypt <file.mv.db.enc> [-Out <file.mv.db>] [-KeyFile <key file>]

param(
    [string]$Decrypt,
    [string]$Out,
    [string]$KeyFile = (Join-Path $env:LOCALAPPDATA "Tsu2Track\backup-key.txt")
)

$ErrorActionPreference = "Stop"

# ---- Backups ----------------------------------------------------------------
# Before each start the H2 file is copied:
#   backend\fitness-tracker\backups\            plain copies, the newest 10
#   <OneDrive>\Tsu2Track backups\               encrypted copies (.enc), newest 10
#   ...\pre-migration\  (in both places)        one copy from before each new
#                                               migration, never deleted
# The OneDrive copies are encrypted with AES-256 (CBC, plus an HMAC-SHA256 so a
# damaged or altered file is refused), using Windows' own .NET crypto, so
# nothing has to be installed. The key is a random 32-byte value in $KeyFile
# (your local AppData, which OneDrive doesn't sync). Keep a copy of that key in
# your password manager: without it the OneDrive copies can't be opened if
# this PC is lost.

$BackupMagic = [Text.Encoding]::ASCII.GetBytes("T2TBAK1`n")

function Get-BackupKey($keyFile) {
    if (Test-Path $keyFile) {
        $key = [Convert]::FromBase64String((Get-Content $keyFile -Raw).Trim())
        if ($key.Length -ne 32) { throw "The backup key in $keyFile isn't a 32-byte key." }
        return , $key
    }
    $key = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($key)
    New-Item -ItemType Directory -Force (Split-Path $keyFile) | Out-Null
    Set-Content -Path $keyFile -Value ([Convert]::ToBase64String($key)) -Encoding ascii -NoNewline
    Write-Host "Made a new backup key: $keyFile" -ForegroundColor Yellow
    Write-Host "Save the key in your password manager now (it opens the OneDrive backups):" -ForegroundColor Yellow
    Write-Host "  $([Convert]::ToBase64String($key))" -ForegroundColor Yellow
    return , $key
}

# Two separate keys from the one in the file: one encrypts, one signs.
function Get-SubKey([byte[]]$key, [string]$label) {
    $hmac = New-Object Security.Cryptography.HMACSHA256 (, $key)
    try { return , $hmac.ComputeHash([Text.Encoding]::ASCII.GetBytes($label)) } finally { $hmac.Dispose() }
}

function Get-Mac([byte[]]$key, [byte[]]$data, [int]$count) {
    $hmac = New-Object Security.Cryptography.HMACSHA256 (, (Get-SubKey $key "tsu2track-backup-mac"))
    try { return , $hmac.ComputeHash($data, 0, $count) } finally { $hmac.Dispose() }
}

function New-BackupAes([byte[]]$key) {
    $aes = [Security.Cryptography.Aes]::Create()
    $aes.Mode = [Security.Cryptography.CipherMode]::CBC
    $aes.Padding = [Security.Cryptography.PaddingMode]::PKCS7
    $aes.Key = Get-SubKey $key "tsu2track-backup-enc"
    return $aes
}

# File layout: magic (8) | IV (16) | ciphertext | HMAC over all before it (32).
function Protect-BackupFile([string]$source, [string]$dest, [byte[]]$key) {
    $plain = [IO.File]::ReadAllBytes($source)
    $aes = New-BackupAes $key
    try {
        $aes.GenerateIV()
        $enc = $aes.CreateEncryptor()
        $cipher = $enc.TransformFinalBlock($plain, 0, $plain.Length)
        $iv = $aes.IV
    } finally { $aes.Dispose() }
    $ms = New-Object IO.MemoryStream
    $ms.Write($BackupMagic, 0, $BackupMagic.Length)
    $ms.Write($iv, 0, $iv.Length)
    $ms.Write($cipher, 0, $cipher.Length)
    $mac = Get-Mac $key ($ms.GetBuffer()) ([int]$ms.Length)
    $ms.Write($mac, 0, $mac.Length)
    $bytes = $ms.ToArray()

    # Check it opens again before trusting it, then write it under a temporary
    # name and rename, so a half-written file never looks like a backup.
    $sha = [Security.Cryptography.SHA256]::Create()
    $back = Unprotect-BackupBytes $bytes $key
    if ([Convert]::ToBase64String($sha.ComputeHash($back)) -ne [Convert]::ToBase64String($sha.ComputeHash($plain))) {
        throw "The encrypted copy didn't decrypt back to the original."
    }
    $tmp = "$dest.partial"
    [IO.File]::WriteAllBytes($tmp, $bytes)
    Move-Item -Force $tmp $dest
}

# Compares two short byte arrays (the 32-byte MACs) in constant time.
function Test-SameBytes([byte[]]$a, [byte[]]$b) {
    if ($a.Length -ne $b.Length) { return $false }
    $diff = 0
    for ($i = 0; $i -lt $a.Length; $i++) { $diff = $diff -bor ($a[$i] -bxor $b[$i]) }
    return $diff -eq 0
}

function Unprotect-BackupBytes([byte[]]$bytes, [byte[]]$key) {
    $head = $BackupMagic.Length + 16
    if ($bytes.Length -lt $head + 16 + 32) { throw "Not a Tsu2Track backup (too short)." }
    for ($i = 0; $i -lt $BackupMagic.Length; $i++) {
        if ($bytes[$i] -ne $BackupMagic[$i]) { throw "Not a Tsu2Track encrypted backup." }
    }
    $macAt = $bytes.Length - 32
    $expected = Get-Mac $key $bytes $macAt
    $actual = New-Object byte[] 32
    [Array]::Copy($bytes, $macAt, $actual, 0, 32)
    if (-not (Test-SameBytes $expected $actual)) {
        throw "Wrong key, or the file is damaged or was changed."
    }
    $aes = New-BackupAes $key
    try {
        $iv = New-Object byte[] 16
        [Array]::Copy($bytes, $BackupMagic.Length, $iv, 0, 16)
        $aes.IV = $iv
        $dec = $aes.CreateDecryptor()
        return , $dec.TransformFinalBlock($bytes, $head, $macAt - $head)
    } finally { $aes.Dispose() }
}

function Unprotect-BackupFile([string]$source, [string]$dest, [byte[]]$key) {
    if (Test-Path $dest) { throw "$dest already exists; pick another -Out." }
    $plain = Unprotect-BackupBytes ([IO.File]::ReadAllBytes($source)) $key
    [IO.File]::WriteAllBytes($dest, $plain)
}

# The highest V<n>__ migration in the code (common/, h2/ and postgresql/).
function Get-LatestMigration($migrationDirs) {
    $versions = Get-ChildItem $migrationDirs -Filter "V*__*.sql" -ErrorAction SilentlyContinue |
        ForEach-Object { if ($_.Name -match '^V(\d+)__') { [int]$Matches[1] } }
    if (-not $versions) { return 0 }
    return [int]($versions | Measure-Object -Maximum).Maximum
}

# One copy into $dir, encrypted when $key is given. Returns the file written.
function Save-Backup($db, $dir, $name, $key) {
    New-Item -ItemType Directory -Force $dir | Out-Null
    if ($key) {
        $dest = Join-Path $dir "$name.enc"
        Protect-BackupFile $db $dest $key
    } else {
        $dest = Join-Path $dir $name
        Copy-Item $db $dest
    }
    return $dest
}

# Copies the database before the backend starts (and runs any new
# migrations). The backend isn't running yet, so a plain file copy is
# consistent. $oneDriveDir and $keyFile may be $null (no OneDrive).
function Backup-Database($db, $localDir, $oneDriveDir, $keyFile, $migrationDirs, $keep = 10) {
    $stamp = Get-Date -Format "yyyy-MM-dd_HHmmss"

    # A new migration since the last pre-migration copy? Then also keep a
    # copy that rotation never removes (it's the last one the old code read).
    $latest = Get-LatestMigration $migrationDirs
    $marker = Join-Path $localDir "pre-migration\last-migration.txt"
    $seen = 0
    if (Test-Path $marker) { [int]::TryParse((Get-Content $marker -Raw).Trim(), [ref]$seen) | Out-Null }
    $preMigration = $latest -gt $seen

    $targets = @(@{ Dir = $localDir; Key = $null; Pattern = "fitness-before-start-*.mv.db" })
    if ($oneDriveDir) {
        try {
            $targets += @{ Dir = $oneDriveDir; Key = (Get-BackupKey $keyFile); Pattern = "fitness-before-start-*.mv.db.enc" }
        } catch {
            Write-Host "No OneDrive backup (the backup key couldn't be read: $($_.Exception.Message))" -ForegroundColor Yellow
        }
    }

    $localPreMigrationSaved = $false
    foreach ($t in $targets) {
        try {
            Save-Backup $db $t.Dir "fitness-before-start-$stamp.mv.db" $t.Key | Out-Null
            Get-ChildItem $t.Dir -Filter $t.Pattern |
                Where-Object { $_.Name -like $t.Pattern } |
                Sort-Object Name -Descending | Select-Object -Skip $keep | Remove-Item
            $what = if ($t.Key) { "Encrypted backup" } else { "Database backed up" }
            Write-Host "$what to $($t.Dir)" -ForegroundColor Green
            if ($preMigration) {
                $saved = Save-Backup $db (Join-Path $t.Dir "pre-migration") "fitness-before-V$latest-$stamp.mv.db" $t.Key
                Write-Host "New migration V$latest - kept a copy from before it: $saved" -ForegroundColor Green
                if (-not $t.Key) { $localPreMigrationSaved = $true }
            }
            if ($t.Key) {
                # Copies from before encryption was added (M14).
                $plainLeft = @(Get-ChildItem $t.Dir -Recurse -Filter "*.mv.db" | Where-Object { $_.Name -like "*.mv.db" })
                if ($plainLeft.Count -gt 0) {
                    Write-Host "$($plainLeft.Count) unencrypted copies are still in $($t.Dir). Delete them, then empty the OneDrive recycle bin." -ForegroundColor Yellow
                }
            }
        } catch {
            # A failed backup must not stop the app from starting.
            Write-Host "Backup to $($t.Dir) failed: $($_.Exception.Message)" -ForegroundColor Yellow
        }
    }
    if ($localPreMigrationSaved) {
        Set-Content -Path $marker -Value $latest -Encoding ascii -NoNewline
    }
}

if ($Decrypt) {
    # By default the plain copy goes to the local backups folder, never next
    # to the encrypted one (that would put it back in OneDrive).
    if (-not $Out) {
        $name = (Split-Path $Decrypt -Leaf) -replace '\.enc$', ''
        if ($name -notlike "*.mv.db") { $name = "$name.mv.db" }
        $restoreDir = Join-Path $PSScriptRoot "backend\fitness-tracker\backups"
        New-Item -ItemType Directory -Force $restoreDir | Out-Null
        $Out = Join-Path $restoreDir "decrypted-$name"
    }
    if (-not (Test-Path $KeyFile)) { throw "No backup key at $KeyFile. Put the key from your password manager in that file, or pass -KeyFile." }
    Unprotect-BackupFile $Decrypt $Out (Get-BackupKey $KeyFile)
    Write-Host "Decrypted to $Out" -ForegroundColor Green
    Write-Host "To restore: stop the backend, copy it over backend\fitness-tracker\data\fitness.mv.db, start again."
    return
}

# ---- Start ------------------------------------------------------------------

$tailscale = "C:\Program Files\Tailscale\tailscale.exe"
if (-not (Test-Path $tailscale)) { throw "Tailscale is not installed." }
$ip = (& $tailscale ip -4 | Select-Object -First 1).Trim()
if (-not $ip) { throw "Tailscale has no IP - is it logged in and connected?" }

# capacitor://localhost is the origin of the iOS app (mobile/).
$origins = "http://127.0.0.1:5500,http://localhost:5500,http://${ip}:5500,capacitor://localhost"
Write-Host "Phone URL: http://${ip}:5500" -ForegroundColor Green

# Code needed to create an account. Set APP_INVITE_CODE first to use your
# own; otherwise a random one is made once and kept in .dev-invite-code
# (never committed). A real server must set its own.
$codeFile = Join-Path $PSScriptRoot ".dev-invite-code"
if ($env:APP_INVITE_CODE) {
    $inviteCode = $env:APP_INVITE_CODE
} elseif (Test-Path $codeFile) {
    $inviteCode = (Get-Content $codeFile -Raw).Trim()
} else {
    $bytes = New-Object byte[] 18
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $inviteCode = [Convert]::ToBase64String($bytes).Replace('+', '-').Replace('/', '_')
    Set-Content -Path $codeFile -Value $inviteCode -Encoding ascii -NoNewline
}
Write-Host "Invite code: $inviteCode" -ForegroundColor Green

$backendDir = Join-Path $PSScriptRoot "backend\fitness-tracker"

# Restore: stop the backend, copy the chosen file over data\fitness.mv.db
# (decrypt a OneDrive one first with -Decrypt), start again.
$db = Join-Path $backendDir "data\fitness.mv.db"
$backendUp = Get-NetTCPConnection -State Listen -LocalPort 8080 -ErrorAction SilentlyContinue
if ($backendUp) {
    Write-Host "Backend already running on 8080 - skipping the database backup." -ForegroundColor Yellow
} elseif (Test-Path $db) {
    $migrations = Join-Path $backendDir "src\main\resources\db\migration"
    $migrationDirs = @("common", "h2", "postgresql") | ForEach-Object { Join-Path $migrations $_ }
    $oneDrive = (Get-ItemProperty "HKCU:\Software\Microsoft\OneDrive\Accounts\Personal" -ErrorAction SilentlyContinue).UserFolder
    $oneDriveDir = if ($oneDrive) { Join-Path $oneDrive "Tsu2Track backups" } else { $null }
    Backup-Database $db (Join-Path $backendDir "backups") $oneDriveDir $KeyFile $migrationDirs
}

# Backend in its own window so its log stays readable. The settings go in
# as environment variables (the new window inherits them), so the invite
# code isn't on a command line other programs can list.
$env:APP_CORS_ORIGINS = $origins
$env:APP_INVITE_CODE = $inviteCode
Start-Process powershell -WorkingDirectory $backendDir -ArgumentList @(
    "-NoExit", "-Command", ".\mvnw.cmd spring-boot:run"
)

# Frontend on all interfaces (VS Code Live Server only listens on 127.0.0.1).
# npx.cmd, not npx: npm's npx.ps1 shim fails when called from a script.
npx.cmd -y http-server@14.1.1 (Join-Path $PSScriptRoot "frontend") -p 5500 -a 0.0.0.0 -c-1
