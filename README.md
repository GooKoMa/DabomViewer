# 다봄 뷰어 (DabomViewer)

**설치 파일: [DabomViewer-Setup.exe](https://github.com/GooKoMa/DabomViewer/releases/latest/download/DabomViewer-Setup.exe)** · [모든 버전](https://github.com/GooKoMa/DabomViewer/releases)

PDF · 한글(HWP/HWPX) · Word · Excel · PowerPoint · 이미지 · 텍스트를 한 창에서 탭으로 여는 Windows 문서 뷰어.
Electron 기반이고, 관리자 권한 없이 사용자 계정에 설치된다.

## 지원 형식과 품질

| 형식 | 엔진 | 품질 |
|---|---|---|
| PDF | pdf.js (Mozilla) | 원본과 동일. 텍스트 선택·검색·목차·링크·암호 PDF |
| HWP (5.x) | hwp.js | 일반 문서는 쓸 만함. 복잡한 개체·글상자 위치는 어긋날 수 있음. 배포용/암호 문서는 내장 미리보기(첫 쪽 이미지+앞부분 텍스트)만 |
| HWPX | 자체 파서 (OWPML XML → HTML) | 글자 모양·문단 정렬·표(병합·테두리·배경)·그림. 쪽 나눔은 근사치 |
| DOCX | docx-preview | 대부분 양호. 번호 매기기·도형 일부 차이 |
| XLSX/XLS/XLSB/ODS/CSV | SheetJS | 값·병합 셀·여러 시트. 셀 서식 색상은 표시 안 함. 5000행×200열까지 |
| PPTX | pptx-preview | 간이 렌더링 |
| DOC/PPT/RTF/ODT/ODP | 설치된 LibreOffice로 PDF 변환 | LibreOffice가 있으면 정확함 |
| 이미지 | Chromium | PNG JPG GIF WEBP BMP SVG ICO AVIF |
| 텍스트/코드/Markdown | highlight.js, marked | UTF-8/EUC-KR 자동 판별, 줄 번호, ROS launch/urdf/xacro 포함 |

DOCX·PPTX·XLSX도 LibreOffice가 있으면 상단 알림의 **정확하게 보기**로 PDF 변환 렌더링으로 바꿀 수 있다.

## 기능

- 탭, 드래그 앤 드롭, 최근 문서(작업 표시줄 점프 목록 포함), 이미 열린 파일은 그 탭으로 이동
- 이미 실행 중일 때 파일을 더블클릭하면 새 창이 아니라 기존 창의 새 탭으로 열림
- **쪽 썸네일 패널**(PDF·HWP·DOCX·PPTX, Ctrl+B) — 클릭해서 이동, 현재 쪽 강조, PDF는 목차 탭
- 찾기(Ctrl+F, 모든 형식 공통, PDF는 전체 쪽 대상), 확대/축소(Ctrl+휠), 폭 맞춤, 쪽 이동(Ctrl+G), PDF 목차
- 인쇄(Ctrl+P), **어떤 형식이든 PDF로 내보내기**(Ctrl+Shift+S)
- 다크 모드, 문서 색 반전(야간 읽기), 전체 화면
- **파일 변경 자동 새로고침**: 다른 프로그램이 저장하면 배율·스크롤을 유지한 채 다시 그림 (폴더 단위 감시라 '지우고 새로 쓰는' 저장 방식도 잡힘)
- **PDF 일괄 변환** (Ctrl+Shift+P, 탐색기 오른쪽 클릭 "PDF로 변환"): 숨은 창에서 문서를 그린 뒤 Chromium printToPDF로 저장. DOC·PPT·RTF·ODT는 LibreOffice로 변환
- **탐색기 미리 보기 창** (아래 참고)
- 문서 정보(쪽 수, 작성자, 인코딩 등), 폴더에서 보기, 다른 프로그램으로 열기

## 설치 파일이 하는 일

`DabomViewer-Setup-x.y.z.exe` (NSIS, 사용자 단위 설치 → `%LOCALAPPDATA%\Programs\DabomViewer`)

- 시작 메뉴 바로 가기, (선택) 바탕 화면 바로 가기
- 16개 확장자를 '연결 프로그램' 목록에 등록하고, Windows **기본 앱** 설정에 '다봄 뷰어'로 나타나게 함
- (선택) HWP·HWPX·PDF 중 **아직 다른 기본 프로그램이 없는 형식**만 기본으로 지정.
  Windows 10/11은 다른 프로그램이 정한 기본값을 설치 프로그램이 바꾸지 못하게 막아 두었기 때문에, 그 경우에는 마지막 화면의 "기본 앱 설정 열기"에서 직접 고르면 된다.
- (선택) 탐색기 미리 보기 창 처리기 등록 — 이미 다른 프로그램이 미리 보기를 맡은 형식은 건드리지 않음
- (선택) 오른쪽 클릭 메뉴 "PDF로 변환 (다봄 뷰어)"
- 제어판 '프로그램 제거'에 등록, 제거 시 레지스트리 정리

## 탐색기 미리 보기 창의 구조

`preview-handler/PreviewHandler.cs` — .NET Framework 4.8 COM 개체(IPreviewHandler). 관리자 권한 없이 HKCU에 등록되고 prevhost.exe 안에서 돈다.
미리 보기 요청이 오면 `DabomViewer.exe --render-preview <파일> <캐시폴더>`를 숨겨서 실행하고, 앱이 화면 밖(offscreen) 창에서 문서 앞부분을 그려 PNG 몇 장을 남기면 그걸 이어 붙여 보여 준다.
캐시는 `%LOCALAPPDATA%\DabomViewer\PreviewCache`(경로·수정 시각·크기 기준, 300개까지).
DLL은 `preview-handler/build.sh`로 빌드한다 (리눅스: dotnet SDK + mono-devel). 빌드 도구가 없으면 저장소에 들어 있는 DLL을 쓴다.

## 개발

```bash
npm install
npm start               # 렌더러 번들 후 Electron 실행
```

## Windows 설치 파일 빌드

```bash
# 리눅스(WSL 포함) 또는 Windows. NSIS가 필요하다.
sudo apt install nsis   # Windows: choco install nsis
npm install
npm run dist:win        # → dist/DabomViewer-Setup-1.0.0.exe
```

electron-builder 내장 NSIS 대상은 리눅스에서 Wine이 필요해서 쓰지 않는다.
대신 `win-unpacked` 폴더만 electron-builder로 만들고, exe 아이콘·버전 정보는 `resedit`(순수 JS)으로 넣고, 설치 프로그램은 `build/installer.nsi`를 `makensis`로 직접 만든다.
`main`에 푸시하면 `.github/workflows/build-windows.yml`이 설치 파일을 빌드해 package.json 버전으로 Releases에 올린다 (고정 주소 `releases/latest/download/DabomViewer-Setup.exe`).

코드 서명이 없어서 처음 실행할 때 SmartScreen 경고("Windows의 PC 보호")가 뜬다. [추가 정보] → [실행]으로 넘어가면 된다.

## 구조

```
src/main.js            메인 프로세스: 창, 단일 인스턴스, 파일 읽기·감시, 최근 문서, 인쇄/PDF, 일괄 변환, 미리 보기 PNG, LibreOffice 변환
src/preload.js         렌더러에 노출하는 최소 API (contextIsolation + sandbox)
renderer/app.js        탭, 툴바, 단축키, 확대/축소, 시작 화면, 메뉴
renderer/search.js     공통 찾기 (<mark> 강조)
renderer/viewers/*.js  형식별 뷰어 (pdf, hwp, hwpx, docx, sheet, pptx, image, text, office)
scripts/               렌더러 번들(esbuild), 아이콘 생성, Windows 패키징
build/installer.nsi    설치 프로그램 스크립트
preview-handler/       탐색기 미리 보기 처리기 (C#)
```
