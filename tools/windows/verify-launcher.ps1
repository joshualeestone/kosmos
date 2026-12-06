# Prove the committed Kosmos.exe came from the committed KosmosLauncher.cs (and, with
# -Cli, that tools/windows/cli/kosmos.exe came from cli/KosmosCli.cs, #8770; every
# note below about Kosmos.exe holds for it too).
#
# 🛑 WHY A SCRIPT AND NOT A CHECKSUM IN A README. Baron's condition for allowing a
# binary into the tree (#2086) is that a reviewer can REGENERATE it, not that they
# can be told a hash. A hash in prose proves only that the file has not changed
# since somebody wrote the hash down; it says nothing about whether the source
# beside it is the source it came from.
#
# 🛑 THIS EXE IS NOT BYTE-REPRODUCIBLE, MEASURED, AND THAT IS NOT A DEFECT.
# The only C# compiler on a stock Windows box is the pre-Roslyn one shipped with
# .NET Framework, which has no deterministic switch. Two builds of identical
# source, seconds apart, differ -- measured, 21 bytes of 6656: the PE header's
# TimeDateStamp, the 16-byte MVID (a fresh GUID per compile), and four further
# bytes. Same size, same code.
# ⇒ So the check is a MASKED compare: build twice, let the two builds tell us
# which bytes are build metadata, then compare the committed binary against a
# fresh one everywhere else.
#
# ⭐ THE MASK IS DERIVED, NEVER HARDCODED, and that is the whole reason this is
# trustworthy. A hardcoded offset list would be a second copy of a fact about a
# compiler we do not control: a compiler update that moved or widened those
# fields would leave the list silently masking the wrong bytes -- which is a
# check that hides exactly the difference it exists to find. Deriving the mask
# from two fresh builds on the spot means the masked set is always precisely
# "what this compiler varies between runs", and every byte outside it is
# compared. If a compiler ever varied a byte of real CODE between runs, that byte
# would land in the mask and this check would weaken silently -- so the run also
# reports the mask, and a mask that is not ~21 bytes in two small runs deserves
# a look rather than a shrug.
#
# ⚠️ WINDOWS-ONLY, BY NATURE. Reproducing a Windows PE needs the Windows
# compiler. A reviewer on a Mac cannot run this, which is exactly why the binary
# is committed rather than built during the release: see the note in
# tools/build-kosmos-windows.sh.
#
#   powershell -File tools/windows/verify-launcher.ps1
#
# Exit 0 = the committed exe reproduces from the committed source.
#
# 🔏 THE COMMITTED EXE IS AUTHENTICODE-SIGNED, AND THE SIGNATURE IS NOT PART OF
# WHAT IS PROVEN HERE. Signing (Azure Artifact Signing, Kosmos Agent Manager,
# Inc.) happens AFTER the compile and changes exactly three things, all defined
# by the PE/COFF spec rather than by this compiler: it appends a certificate
# table at the end of the file (after up to 7 bytes of zero padding to an 8-byte
# boundary), it fills in the optional header's Security data directory entry
# (index 4: the file offset and size of that table), and it recomputes the
# CheckSum. So a signed exe is compared as the UNSIGNED image it was made from:
# the bytes before the padding, with the 8-byte Security entry masked (CheckSum
# already is). Every other byte is still compared, and the padding must be
# zeros, so nothing can hide in the gap. What the signature itself says -- who
# signed it and whether Windows accepts it -- is reported and must be Valid;
# that is Windows' check to make, not a byte compare's.
#
# ⚠️ A SOURCE CHANGE MEANS A RE-SIGN. Rebuilding Kosmos.exe drops the signature,
# and the signing tool lives only on the Windows box. See tools/windows/README.md.
#
#   powershell -File tools/windows/verify-launcher.ps1 -Exe <copy.exe>
#
# checks another file against the source instead of the committed one: the way
# to prove this check still catches a flipped byte in a signed binary.

# #8770: -Cli checks bin\kosmos.exe instead (tools/windows/cli/kosmos.exe, built from
# tools/windows/cli/KosmosCli.cs): the same masked compare and signature check, with
# its own source, output name and flags (a console exe, no icon).
#
#   powershell -File tools/windows/verify-launcher.ps1 -Cli
#
# #1765 item 1: -Owner checks bin\kosmos-pipe-owner.exe (tools/windows/owner/kosmos-pipe-owner.exe, built
# from tools/windows/owner/KosmosPipeOwner.cs), the native owner check: a console exe, no icon, like -Cli.
#
#   powershell -File tools/windows/verify-launcher.ps1 -Owner
param([string]$Exe, [switch]$Cli, [switch]$Owner)

$ErrorActionPreference = 'Stop'
if ($Cli -and $Owner) { Write-Error 'choose one: -Cli or -Owner'; exit 2 }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $here 'KosmosLauncher.cs'
# The output NAME is part of the artifact (it becomes the module name, see the two
# rebuilds below), so each target is rebuilt under its own committed name.
$outName = 'Kosmos.exe'
$srcRel = 'tools\windows\KosmosLauncher.cs'
$exeRel = 'tools\windows\Kosmos.exe'
if ($Cli) {
  $src = Join-Path $here 'cli\KosmosCli.cs'
  $outName = 'kosmos.exe'
  $srcRel = 'tools\windows\cli\KosmosCli.cs'
  $exeRel = 'tools\windows\cli\kosmos.exe'
}
if ($Owner) {
  $src = Join-Path $here 'owner\KosmosPipeOwner.cs'
  $outName = 'kosmos-pipe-owner.exe'
  $srcRel = 'tools\windows\owner\KosmosPipeOwner.cs'
  $exeRel = 'tools\windows\owner\kosmos-pipe-owner.exe'
}
$committed = if ($Exe) { [System.IO.Path]::GetFullPath($Exe) } elseif ($Cli) { Join-Path $here 'cli\kosmos.exe' } elseif ($Owner) { Join-Path $here 'owner\kosmos-pipe-owner.exe' } else { Join-Path $here 'Kosmos.exe' }

# The pinned compiler. Framework64 v4.0.30319 is present on every Windows 10/11
# machine; naming the path rather than searching keeps two runs comparable.
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

# 🔑 ONE definition of the build, shared with tools/build-kosmos-windows.sh's
# comment and with the README. If this list changes, the committed binary must
# be rebuilt in the same commit.
$FLAGS = @('/nologo', '/target:winexe', '/optimize+', '/platform:anycpu')
# The icon, as the README writes it (relative to the repo root), and as this
# script passes it (resolved from its own location, so it runs from anywhere).
$ICON_FLAG_FROM_REPO_ROOT = '/win32icon:assets\kosmos.ico'
$icon = [System.IO.Path]::GetFullPath((Join-Path $here '..\..\assets\kosmos.ico'))
$buildFlags = $FLAGS + @("/win32icon:$icon")
# #8770: the kosmos command is a CONSOLE program (its output is the command's output)
# and carries no icon. Shared with tools/windows/README.md, like $FLAGS.
$CLI_FLAGS = @('/nologo', '/target:exe', '/optimize+', '/platform:anycpu')
if ($Cli -or $Owner) {
  $FLAGS = $CLI_FLAGS
  $ICON_FLAG_FROM_REPO_ROOT = ''
  $buildFlags = $CLI_FLAGS
  $icon = $src   # nothing extra to require below
}

foreach ($p in @($csc, $src, $committed, $icon)) {
  if (-not (Test-Path -LiteralPath $p)) { Write-Error "missing: $p"; exit 2 }
}

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('kosmos-launcher-verify-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

try {
  # 🛑 BOTH REBUILDS MUST BE NAMED Kosmos.exe, IN SEPARATE FOLDERS. The output
  # FILE NAME becomes the assembly's module name and is written into the
  # metadata, so building to `one.exe` shifts every heap offset after it and the
  # compare came back with ~2300 bytes differing on a binary that was in fact
  # correct. A verifier whose own scaffolding changes the artifact would have
  # sent the next person hunting a defect in the launcher.
  $dirOne = Join-Path $tmp 'one'; New-Item -ItemType Directory -Force -Path $dirOne | Out-Null
  $dirTwo = Join-Path $tmp 'two'; New-Item -ItemType Directory -Force -Path $dirTwo | Out-Null
  $one = Join-Path $dirOne $outName
  $two = Join-Path $dirTwo $outName

  & $csc @buildFlags "/out:$one" $src | Out-Null
  if ($LASTEXITCODE -ne 0) { Write-Error 'the first rebuild failed'; exit 2 }
  # A second apart, so a per-run timestamp actually differs between the two and
  # lands in the mask. Without this the mask can come back empty on a fast box
  # and the compare silently becomes a plain byte-compare that always fails.
  Start-Sleep -Seconds 2
  & $csc @buildFlags "/out:$two" $src | Out-Null
  if ($LASTEXITCODE -ne 0) { Write-Error 'the second rebuild failed'; exit 2 }

  $a = [System.IO.File]::ReadAllBytes($one)
  $b = [System.IO.File]::ReadAllBytes($two)
  $k = [System.IO.File]::ReadAllBytes($committed)

  if ($a.Length -ne $b.Length) { Write-Error "two rebuilds differ in SIZE ($($a.Length) vs $($b.Length)); this compiler is not usable for a masked compare"; exit 1 }

  # 🔏 FIND THE SIGNATURE STRUCTURALLY, from the committed file's own headers:
  # e_lfanew -> PE signature -> optional header, whose Magic says PE32 (0x10B,
  # data directories at +96) or PE32+ (0x20B, at +112). The Security entry is
  # directory 4, 8 bytes: a FILE offset (not an RVA) and a size. Zero/zero means
  # unsigned, and the compare below is exactly what it always was.
  $kPe = [BitConverter]::ToInt32($k, 0x3C)
  $kOpt = $kPe + 24
  $kMagic = [BitConverter]::ToUInt16($k, $kOpt)
  if ($kMagic -eq 0x10B) { $dirsAt = $kOpt + 96; $countAt = $kOpt + 92 }
  elseif ($kMagic -eq 0x20B) { $dirsAt = $kOpt + 112; $countAt = $kOpt + 108 }
  else { Write-Host ('MISMATCH: the committed ' + $outName + (' has an unknown optional-header magic 0x{0:X}.' -f $kMagic)); exit 1 }
  $secEntry = $null
  $signed = $false
  if ([BitConverter]::ToUInt32($k, $countAt) -gt 4) {
    $secEntry = $dirsAt + 4 * 8
    $secOff = [BitConverter]::ToUInt32($k, $secEntry)
    $secSize = [BitConverter]::ToUInt32($k, $secEntry + 4)
    $signed = ($secOff -ne 0 -or $secSize -ne 0)
  }
  if ($signed) {
    # 🛑 THE CERTIFICATE TABLE MUST BE THE TAIL OF THE FILE, AND ALL OF IT.
    # Anything after the table, or a table that starts somewhere other than the
    # 8-byte-aligned end of the image, is bytes this check would otherwise skip
    # -- refused rather than stripped.
    if (([int64]$secOff + [int64]$secSize) -ne $k.Length) {
      Write-Host "MISMATCH: the certificate table ($secOff + $secSize bytes) is not the end of the file ($($k.Length) bytes)."
      exit 1
    }
    $pad = [int64]$secOff - $a.Length
    if ($pad -lt 0 -or $pad -gt 7 -or ($secOff % 8) -ne 0) {
      Write-Host "MISMATCH: the certificate table starts at $secOff, but a fresh build is $($a.Length) bytes (only up to 7 bytes of 8-byte alignment padding may sit between them)."
      Write-Host 'The committed binary did not come from the committed source (or from these flags).'
      exit 1
    }
    for ($i = $a.Length; $i -lt $secOff; $i++) {
      if ($k[$i] -ne 0) { Write-Host ('MISMATCH: alignment padding byte at 0x{0:X4} is not zero.' -f $i); exit 1 }
    }
    # The unsigned image: everything before the padding and the table.
    $unsigned = New-Object byte[] $a.Length
    [Array]::Copy($k, $unsigned, $a.Length)
    $k = $unsigned
  }

  if ($k.Length -ne $a.Length) {
    Write-Host "MISMATCH: committed $outName is $($k.Length) bytes, a fresh build is $($a.Length)."
    Write-Host 'The committed binary did not come from the committed source (or from these flags).'
    exit 1
  }

  # The mask: every byte this compiler varies between two runs of one source.
  $observed = New-Object System.Collections.Generic.List[int]
  for ($i = 0; $i -lt $a.Length; $i++) { if ($a[$i] -ne $b[$i]) { $observed.Add($i) } }

  # 🛑 WIDENED TO WHOLE 32-BIT FIELDS, and this is a correctness fix rather than
  # caution. The varying fields here are 32-bit timestamps, and two builds two
  # seconds apart usually differ in only the LOW byte of each -- so the observed
  # set covers one byte of a four-byte field. The committed binary was built at
  # an arbitrary earlier time, so ITS copy of that field can differ in bytes the
  # two reference builds agreed on, and the compare would report a mismatch on a
  # binary that is in fact correct. If any byte of a 32-bit field varies, the
  # field varies: round each run down to a 4-byte boundary and up to a whole
  # number of words.
  $set = New-Object System.Collections.Generic.HashSet[int]
  foreach ($i in $observed) {
    $start = $i - ($i % 4)
    for ($j = $start; $j -lt $start + 4 -and $j -lt $a.Length; $j++) { [void]$set.Add($j) }
  }
  # And the two PE fields that are variable BY DEFINITION, whether or not these
  # particular two builds happened to disagree on them: the COFF TimeDateStamp
  # and the optional header's CheckSum. Located structurally, so no offset here
  # is a guess about this compiler's layout.
  $peAt = [BitConverter]::ToInt32($a, 0x3C)
  foreach ($off in @(($peAt + 8), ($peAt + 24 + 64))) {
    for ($j = $off; $j -lt $off + 4 -and $j -lt $a.Length; $j++) { [void]$set.Add($j) }
  }
  # 🔏 And, only when the committed exe is signed, the 8-byte Security entry
  # itself: the one header field signing writes besides CheckSum. Same offset in
  # the fresh build (same compiler, same layout -- and if it were not, the
  # compare would say so).
  if ($signed) {
    for ($j = $secEntry; $j -lt $secEntry + 8; $j++) { [void]$set.Add($j) }
  }
  $mask = @($set) | Sort-Object

  Write-Host ("compiler      : " + (Get-Item $csc).VersionInfo.FileVersion)
  Write-Host ("flags         : " + ($FLAGS -join ' ') + ' ' + $ICON_FLAG_FROM_REPO_ROOT)
  Write-Host ("size          : " + $a.Length + " bytes")
  Write-Host ("build metadata: " + $mask.Count + " byte(s) vary between two runs" + $(if ($signed) { ", incl. the 8-byte Security entry at 0x{0:X4}" -f $secEntry } else { '' }))
  if ($mask.Count -gt 0) {
    $shown = ($mask | ForEach-Object { '0x{0:X4}' -f $_ }) -join ' '
    Write-Host ("              : " + $shown)
  }
  if ($mask.Count -gt 64) {
    Write-Host ''
    Write-Host "REFUSED: $($mask.Count) bytes vary between two builds of one source."
    Write-Host 'That is far more than build metadata, so masking them would hide real differences.'
    exit 1
  }

  foreach ($i in $mask) { $a[$i] = 0; $k[$i] = 0 }
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $ha = [BitConverter]::ToString($sha.ComputeHash($a)).Replace('-', '')
  $hk = [BitConverter]::ToString($sha.ComputeHash($k)).Replace('-', '')

  Write-Host ("masked rebuild : " + $ha)
  Write-Host ("masked committed: " + $hk)

  # 🔏 What Windows makes of the signature, shown so a reviewer sees WHO signed
  # it, not just that some bytes were stripped. Checked after the compare, so a
  # tampered binary is reported as the byte mismatch it is.
  if ($signed) {
    $sig = Get-AuthenticodeSignature -LiteralPath $committed
    Write-Host ("signature      : " + $sig.Status + " (" + $sig.StatusMessage + ")")
    Write-Host ("signer         : " + $(if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { '(none)' }))
    Write-Host ("timestamped by : " + $(if ($sig.TimeStamperCertificate) { $sig.TimeStamperCertificate.Subject } else { '(none)' }))
  } else {
    Write-Host 'signature      : none (unsigned)'
  }
  Write-Host ''
  if ($ha -eq $hk) {
    if ($signed -and $sig.Status -ne 'Valid') {
      Write-Host "SIGNATURE NOT VALID: the image matches its source, but Windows reports the signature as $($sig.Status)."
      Write-Host ('Re-sign ' + $exeRel + ' on the Windows box (see tools/windows/README.md).')
      exit 1
    }
    if ($signed) {
      Write-Host ('OK: the committed ' + $outName + ', less its Authenticode signature, reproduces from the committed ' + $srcRel + '.')
    } else {
      Write-Host ('OK: the committed ' + $outName + ' reproduces from the committed ' + $srcRel + '.')
    }
    exit 0
  }

  $n = 0
  for ($i = 0; $i -lt $a.Length; $i++) { if ($a[$i] -ne $k[$i]) { $n++ } }
  Write-Host "MISMATCH: $n byte(s) differ outside the build metadata."
  Write-Host 'The committed binary did not come from the committed source (or from these flags).'
  Write-Host 'Rebuild it in the same commit as the source change:'
  Write-Host ("  " + $csc + ' ' + ($FLAGS -join ' ') + ' ' + $ICON_FLAG_FROM_REPO_ROOT + ' /out:' + $exeRel + ' ' + $srcRel)
  Write-Host 'then re-sign it on the Windows box (see tools/windows/README.md).'
  exit 1
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
