; 다봄 뷰어 설치 스크립트 (NSIS 3, 사용자 단위 설치 - 관리자 권한 불필요)
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"
!include "LogicLib.nsh"

!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!ifndef SRC_DIR
  !define SRC_DIR "../dist/win-unpacked"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "../dist/DabomViewer-Setup.exe"
!endif

!define APPNAME "다봄 뷰어"
!define APPID "DabomViewer"
!define EXE "DabomViewer.exe"
!define PUBLISHER "다봄 뷰어"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPID}"
!define CAPS_KEY "Software\${APPID}\Capabilities"
!define PH_CLSID "{6F0C3E1B-7D2A-4C55-9A8E-3B1D5C7E9A21}"
!define PH_IID "{8895b1c6-b41f-4c1c-a562-0d564250836f}"
!define PREVHOST_APPID "{6d2b5079-2f0b-48dd-ab7f-97cec514d30b}"

Name "${APPNAME}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\${APPID}"
InstallDirRegKey HKCU "Software\${APPID}" "InstallDir"
RequestExecutionLevel user
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1042 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1042 "FileDescription" "${APPNAME} 설치 프로그램"
VIAddVersionKey /LANG=1042 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1042 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1042 "CompanyName" "${PUBLISHER}"
VIAddVersionKey /LANG=1042 "LegalCopyright" "MIT License"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "installer-side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "installer-side.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "installer-header.bmp"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_SMALLDESC

!define MUI_WELCOMEPAGE_TITLE "${APPNAME} 설치"
!define MUI_WELCOMEPAGE_TEXT "PDF, 한글(HWP·HWPX), Word, Excel, PowerPoint, 이미지, 텍스트 문서를 한 프로그램에서 여는 뷰어입니다.$\r$\n$\r$\n관리자 권한 없이 현재 사용자 계정에만 설치됩니다.$\r$\n$\r$\n계속하려면 [다음]을 누르세요."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "${APPNAME} 실행"
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Windows 기본 앱 설정 열기 (PDF를 다봄 뷰어로 열도록 지정)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION OpenDefaultApps
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Korean"

; ------------------------------------------------------------ 파일 연결
!macro Assoc EXT DESC
  WriteRegStr HKCU "Software\Classes\${APPID}.${EXT}" "" "${DESC}"
  WriteRegStr HKCU "Software\Classes\${APPID}.${EXT}\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\${APPID}.${EXT}\shell\open" "FriendlyAppName" "${APPNAME}"
  WriteRegStr HKCU "Software\Classes\${APPID}.${EXT}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "${APPID}.${EXT}" ""
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\SupportedTypes" ".${EXT}" ""
  WriteRegStr HKCU "${CAPS_KEY}\FileAssociations" ".${EXT}" "${APPID}.${EXT}"
!macroend

!macro UnAssoc EXT
  DeleteRegKey HKCU "Software\Classes\${APPID}.${EXT}"
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "${APPID}.${EXT}"
  ReadRegStr $0 HKCU "Software\Classes\.${EXT}" ""
  StrCmp $0 "${APPID}.${EXT}" 0 +2
    DeleteRegValue HKCU "Software\Classes\.${EXT}" ""
!macroend

; 다른 프로그램이 이미 기본으로 잡혀 있지 않은 경우에만 기본 프로그램으로 지정
!macro SetDefaultIfFree EXT
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.${EXT}\UserChoice" "ProgId"
  StrCmp $0 "" 0 +2
    WriteRegStr HKCU "Software\Classes\.${EXT}" "" "${APPID}.${EXT}"
!macroend

!macro AllTypes MACRO
  !insertmacro ${MACRO} pdf "PDF 문서"
  !insertmacro ${MACRO} hwp "한글 문서"
  !insertmacro ${MACRO} hwpx "한글 문서 (HWPX)"
  !insertmacro ${MACRO} docx "Word 문서"
  !insertmacro ${MACRO} doc "Word 97-2003 문서"
  !insertmacro ${MACRO} rtf "서식 있는 텍스트"
  !insertmacro ${MACRO} odt "OpenDocument 텍스트"
  !insertmacro ${MACRO} xlsx "Excel 통합 문서"
  !insertmacro ${MACRO} xls "Excel 97-2003 통합 문서"
  !insertmacro ${MACRO} csv "CSV 파일"
  !insertmacro ${MACRO} ods "OpenDocument 스프레드시트"
  !insertmacro ${MACRO} pptx "PowerPoint 프레젠테이션"
  !insertmacro ${MACRO} ppt "PowerPoint 97-2003 프레젠테이션"
  !insertmacro ${MACRO} odp "OpenDocument 프레젠테이션"
  !insertmacro ${MACRO} md "Markdown 문서"
  !insertmacro ${MACRO} txt "텍스트 문서"
!macroend

!macro UnAll
  !insertmacro UnAssoc pdf
  !insertmacro UnAssoc hwp
  !insertmacro UnAssoc hwpx
  !insertmacro UnAssoc docx
  !insertmacro UnAssoc doc
  !insertmacro UnAssoc rtf
  !insertmacro UnAssoc odt
  !insertmacro UnAssoc xlsx
  !insertmacro UnAssoc xls
  !insertmacro UnAssoc csv
  !insertmacro UnAssoc ods
  !insertmacro UnAssoc pptx
  !insertmacro UnAssoc ppt
  !insertmacro UnAssoc odp
  !insertmacro UnAssoc md
  !insertmacro UnAssoc txt
!macroend

; ------------------------------------------------------------ 탐색기 미리 보기 창
; 다른 프로그램(한컴오피스, MS Office 등)이 이미 미리 보기를 맡고 있는 형식은 건드리지 않는다
!macro PreviewFor EXT
  ReadRegStr $0 HKCR ".${EXT}\shellex\${PH_IID}" ""
  ReadRegStr $2 HKCR ".${EXT}" ""
  StrCpy $3 ""
  ${If} $2 != ""
    ReadRegStr $3 HKCR "$2\shellex\${PH_IID}" ""
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "${PH_CLSID}"
    ${If} $3 == ""
    ${OrIf} $3 == "${PH_CLSID}"
      WriteRegStr HKCU "Software\Classes\.${EXT}\shellex\${PH_IID}" "" "${PH_CLSID}"
    ${EndIf}
  ${EndIf}
!macroend

!macro UnPreviewFor EXT
  ReadRegStr $0 HKCU "Software\Classes\.${EXT}\shellex\${PH_IID}" ""
  ${If} $0 == "${PH_CLSID}"
    DeleteRegKey HKCU "Software\Classes\.${EXT}\shellex\${PH_IID}"
  ${EndIf}
!macroend

!macro ComKeys KEY
  WriteRegStr HKCU "${KEY}" "" "mscoree.dll"
  WriteRegStr HKCU "${KEY}" "ThreadingModel" "Apartment"
  WriteRegStr HKCU "${KEY}" "Class" "Dabom.Preview.PreviewHandler"
  WriteRegStr HKCU "${KEY}" "Assembly" "DabomPreview, Version=1.0.0.0, Culture=neutral, PublicKeyToken=null"
  WriteRegStr HKCU "${KEY}" "RuntimeVersion" "v4.0.30319"
  WriteRegStr HKCU "${KEY}" "CodeBase" "$R9"
!macroend

; ------------------------------------------------------------ 오른쪽 클릭 'PDF로 변환'
!macro ToPdfVerb EXT
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\DabomToPdf" "" "PDF로 변환 (다봄 뷰어)"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\DabomToPdf" "Icon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\DabomToPdf\command" "" '"$INSTDIR\${EXE}" --to-pdf "%1"'
!macroend
!macro UnToPdfVerb EXT
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\DabomToPdf"
!macroend
!macro VerbTypes MACRO
  !insertmacro ${MACRO} hwp
  !insertmacro ${MACRO} hwpx
  !insertmacro ${MACRO} docx
  !insertmacro ${MACRO} doc
  !insertmacro ${MACRO} rtf
  !insertmacro ${MACRO} odt
  !insertmacro ${MACRO} xlsx
  !insertmacro ${MACRO} xls
  !insertmacro ${MACRO} pptx
  !insertmacro ${MACRO} ppt
  !insertmacro ${MACRO} md
!macroend
!macro PreviewTypes MACRO
  !insertmacro ${MACRO} hwp
  !insertmacro ${MACRO} hwpx
  !insertmacro ${MACRO} docx
  !insertmacro ${MACRO} xlsx
  !insertmacro ${MACRO} pptx
  !insertmacro ${MACRO} md
  !insertmacro ${MACRO} csv
!macroend

Function OpenDefaultApps
  ExecShell "open" "ms-settings:defaultapps?registeredAppUser=${APPID}"
FunctionEnd

Function .onInit
  ; 실행 중이면 닫는다 (업데이트 설치 대비)
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Pop $0
  ; 미리 보기 창 호스트가 이전 DLL을 잡고 있으면 교체가 안 되므로 내린다 (탐색기가 필요할 때 다시 띄움)
  nsExec::Exec 'taskkill /im prevhost.exe /f'
  Pop $0
FunctionEnd

; ------------------------------------------------------------ 설치 항목
Section "${APPNAME} (필수)" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  SetOverwrite try
  File /r "${SRC_DIR}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  WriteRegStr HKCU "Software\${APPID}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"

  ; 실행 파일 등록 (실행 창에서 'DabomViewer' 입력, '연결 프로그램' 목록 등)
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" "" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}" "FriendlyAppName" "${APPNAME}"
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "${CAPS_KEY}" "ApplicationName" "${APPNAME}"
  WriteRegStr HKCU "${CAPS_KEY}" "ApplicationDescription" "PDF·한글·오피스 문서 뷰어"
  WriteRegStr HKCU "${CAPS_KEY}" "ApplicationIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\RegisteredApplications" "${APPID}" "${CAPS_KEY}"

  ; '연결 프로그램' 목록에 표시
  !insertmacro AllTypes Assoc
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "바탕 화면 바로 가기" SecDesktop
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
SectionEnd

Section "탐색기 미리 보기 창에서 내용 보기 (HWP·HWPX·DOCX·XLSX·PPTX·MD)" SecPreview
  ${WordReplace} "$INSTDIR\preview\DabomPreview.dll" "\" "/" "+" $R9
  StrCpy $R9 "file:///$R9"
  WriteRegStr HKCU "Software\Classes\CLSID\${PH_CLSID}" "" "다봄 뷰어 미리 보기"
  WriteRegStr HKCU "Software\Classes\CLSID\${PH_CLSID}" "DisplayName" "다봄 뷰어 미리 보기"
  WriteRegStr HKCU "Software\Classes\CLSID\${PH_CLSID}" "AppID" "${PREVHOST_APPID}"
  WriteRegDWORD HKCU "Software\Classes\CLSID\${PH_CLSID}" "DisableLowILProcessIsolation" 1
  WriteRegStr HKCU "Software\Classes\CLSID\${PH_CLSID}\ProgId" "" "DabomViewer.PreviewHandler"
  WriteRegStr HKCU "Software\Classes\CLSID\${PH_CLSID}\Implemented Categories\{62C8FE65-4EBB-45e7-B440-6E39B2CDBF29}" "" ""
  !insertmacro ComKeys "Software\Classes\CLSID\${PH_CLSID}\InprocServer32"
  !insertmacro ComKeys "Software\Classes\CLSID\${PH_CLSID}\InprocServer32\1.0.0.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${PH_CLSID}" "다봄 뷰어 미리 보기"
  !insertmacro PreviewTypes PreviewFor
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "오른쪽 클릭 메뉴에 'PDF로 변환' 추가" SecToPdf
  !insertmacro VerbTypes ToPdfVerb
SectionEnd

Section "한글(HWP·HWPX)·PDF 파일을 두 번 클릭하면 다봄 뷰어로 열기" SecDefault
  !insertmacro SetDefaultIfFree hwp
  !insertmacro SetDefaultIfFree hwpx
  !insertmacro SetDefaultIfFree pdf
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "프로그램 파일, 시작 메뉴 바로 가기, '연결 프로그램' 등록"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "바탕 화면에 바로 가기를 만듭니다."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecPreview} "탐색기에서 파일을 클릭하면 오른쪽 미리 보기 창(Alt+P)에 내용이 보입니다. 한컴오피스·MS Office 등이 이미 미리 보기를 맡은 형식은 그대로 둡니다. 처음 볼 때 2~4초 걸리고, 그다음부터는 바로 뜹니다."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecToPdf} "한글·워드·엑셀·파워포인트 파일을 오른쪽 클릭해서 같은 폴더에 PDF로 바로 만듭니다. (Windows 11은 '추가 옵션 표시' 안에 있습니다)"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDefault} "아직 다른 프로그램이 기본으로 지정되지 않은 형식만 다봄 뷰어로 엽니다. 이미 Edge·한컴오피스 등이 지정되어 있으면 Windows 정책상 '설정 > 기본 앱'에서 직접 바꿔야 합니다."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ------------------------------------------------------------ 제거
Section "Uninstall"
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Pop $0
  nsExec::Exec 'taskkill /im prevhost.exe /f'
  Pop $0
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$DESKTOP\${APPNAME}.lnk"
  !insertmacro UnAll
  !insertmacro PreviewTypes UnPreviewFor
  !insertmacro VerbTypes UnToPdfVerb
  DeleteRegKey HKCU "Software\Classes\CLSID\${PH_CLSID}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${PH_CLSID}"
  RMDir /r "$LOCALAPPDATA\DabomViewer\PreviewCache"
  DeleteRegKey HKCU "Software\Classes\Applications\${EXE}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}"
  DeleteRegValue HKCU "Software\RegisteredApplications" "${APPID}"
  DeleteRegKey HKCU "Software\${APPID}"
  DeleteRegKey HKCU "${UNINST_KEY}"
  RMDir /r "$INSTDIR"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
