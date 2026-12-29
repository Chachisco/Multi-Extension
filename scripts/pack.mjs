import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Whitelist explícita: apenas o necessário para a extensão correr (+ README com atalhos)
const INCLUDE_ITEMS = [
    'manifest.json',
    'background.js',
    'README.md',
    '_locales',
    'pdf',
    'search'
];

const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
const version = manifest.version || '0.0.0';
const distDir = path.join(rootDir, 'dist');
const outFile = path.join(distDir, `Multi_extension-v${version}.zip`);

// Valida que todos os itens da whitelist existem
for (const item of INCLUDE_ITEMS) {
    const fullPath = path.join(rootDir, item);
    if (!fs.existsSync(fullPath)) {
        console.error(`Erro: item obrigatório em falta: ${item}`);
        process.exit(1);
    }
}

fs.mkdirSync(distDir, { recursive: true });
if (fs.existsSync(outFile)) {
    fs.unlinkSync(outFile);
}

if (process.platform === 'win32') {
    // Usa .NET ZipFile diretamente com separadores '/' (evita bugs de Write-Progress e '\' do Compress-Archive)
    const psItems = INCLUDE_ITEMS.map((p) => `'${p.replace(/'/g, "''")}'`).join(', ');
    const psOut = outFile.replace(/'/g, "''");
    const psRoot = rootDir.replace(/'/g, "''");
    const psScript = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = '${psRoot}'
$zip = [System.IO.Compression.ZipFile]::Open('${psOut}', [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($item in @(${psItems})) {
        $full = Join-Path $root $item
        if (Test-Path $full -PathType Leaf) {
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $full, ($item -replace '\\\\', '/'), [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
        } else {
            Get-ChildItem -Path $full -Recurse -File | ForEach-Object {
                $rel = $_.FullName.Substring($root.Length + 1) -replace '\\\\', '/'
                [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
            }
        }
    }
} finally {
    $zip.Dispose()
}
`;
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], {
        cwd: rootDir,
        stdio: 'inherit'
    });
} else {
    execFileSync('zip', ['-r', outFile, ...INCLUDE_ITEMS], {
        cwd: rootDir,
        stdio: 'inherit'
    });
}

const sizeKb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`Release criada: ${path.relative(rootDir, outFile)} (${sizeKb} KB)`);
console.log(`Incluído: ${INCLUDE_ITEMS.join(', ')}`);
