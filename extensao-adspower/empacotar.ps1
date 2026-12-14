# Gera extensao-adspower.zip (na pasta acima) com manifest.json e background.js na raiz do zip.
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
$zip = Join-Path (Split-Path -Parent $aqui) 'extensao-adspower.zip'
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$z = [IO.Compression.ZipFile]::Open($zip, 'Create')
foreach ($f in 'manifest.json', 'background.js') { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, (Join-Path $aqui $f), $f, 'Optimal') }
$z.Dispose()
Write-Host "Pronto: $zip"
