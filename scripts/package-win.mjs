// Windows 설치 파일 만들기
//  1) electron-builder로 win-unpacked 폴더 생성 (Wine 없이 가능)
//  2) resedit으로 exe 아이콘·버전 정보 교체
//  3) NSIS(makensis)로 설치 프로그램 생성
// 리눅스: sudo apt install nsis   /  윈도우: choco install nsis (또는 nsis.sourceforge.io)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const unpacked = join(root, 'dist', 'win-unpacked');
const exePath = join(unpacked, `${pkg.build.productName}.exe`);
const isWin = process.platform === 'win32';

console.log('▶ electron-builder (win dir)');
execFileSync(isWin ? 'npx.cmd' : 'npx', ['electron-builder', '--win', 'dir', '--x64', '--publish', 'never'], { cwd: root, stdio: 'inherit', shell: isWin });

console.log('▶ exe 아이콘 / 버전 정보');
const exe = ResEdit.NtExecutable.from(readFileSync(exePath), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(readFileSync(join(root, 'build', 'icon.ico')));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1;
const glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, ico.icons.map((i) => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
const [a, b, c] = version.split('.').map(Number);
vi.setFileVersion(a, b, c, 0, 1033);
vi.setProductVersion(a, b, c, 0, 1033);
const langs = vi.getAllLanguagesForStringValues();
for (const lang of langs.length ? langs : [{ lang: 1033, codepage: 1200 }]) {
  vi.setStringValues(lang, {
    ProductName: '다봄 뷰어', FileDescription: '다봄 뷰어', CompanyName: '다봄 뷰어',
    LegalCopyright: 'MIT License', OriginalFilename: `${pkg.build.productName}.exe`, InternalName: pkg.build.productName,
    FileVersion: version, ProductVersion: version,
  });
}
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
writeFileSync(exePath, Buffer.from(exe.generate()));

console.log('▶ 탐색기 미리 보기 처리기 (DabomPreview.dll)');
const dll = join(root, 'preview-handler', 'bin', 'DabomPreview.dll');
if (!isWin) {
  try { execFileSync('sh', [join(root, 'preview-handler', 'build.sh')], { stdio: 'inherit' }); }
  catch { console.warn('  DLL을 새로 빌드하지 못해 저장소에 있는 DLL을 씁니다 (dotnet SDK + mono-devel 필요)'); }
}
if (!existsSync(dll)) throw new Error('preview-handler/bin/DabomPreview.dll이 없습니다');
mkdirSync(join(unpacked, 'preview'), { recursive: true });
copyFileSync(dll, join(unpacked, 'preview', 'DabomPreview.dll'));

console.log('▶ NSIS 설치 파일');
const out = join(root, 'dist', `DabomViewer-Setup-${version}.exe`);
const makensis = isWin && !existsSync('makensis') ? 'makensis.exe' : 'makensis';
execFileSync(makensis, [
  '-V2', '-INPUTCHARSET', 'UTF8',
  `-DVERSION=${version}`, `-DSRC_DIR=${unpacked}`, `-DOUT_FILE=${out}`,
  join(root, 'build', 'installer.nsi'),
], { cwd: join(root, 'build'), stdio: 'inherit' });
console.log('✔ 완료:', out);
