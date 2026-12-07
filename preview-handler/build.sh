#!/bin/sh
# 미리 보기 처리기 DLL 빌드 (리눅스: dotnet SDK의 Roslyn + Mono의 .NET 4.8 참조 어셈블리)
# Windows에서는 Visual Studio 개발자 명령 프롬프트에서:
#   csc -target:library -platform:anycpu -optimize+ -r:System.Drawing.dll -r:System.Windows.Forms.dll -out:bin\DabomPreview.dll PreviewHandler.cs AssemblyInfo.cs
set -e
cd "$(dirname "$0")"
CSC=$(find /usr/lib/dotnet/sdk /usr/share/dotnet/sdk -path "*Roslyn/bincore/csc.dll" 2>/dev/null | head -1)
API=$(ls -d /usr/lib/mono/4.8-api 2>/dev/null || ls -d /usr/lib/mono/4.*-api | sort -V | tail -1)
mkdir -p bin
dotnet "$CSC" -nologo -target:library -platform:anycpu -optimize+ -deterministic -nostdlib -noconfig -langversion:latest \
  -r:$API/mscorlib.dll -r:$API/System.dll -r:$API/System.Core.dll -r:$API/System.Drawing.dll -r:$API/System.Windows.Forms.dll \
  -out:bin/DabomPreview.dll PreviewHandler.cs AssemblyInfo.cs
echo "built bin/DabomPreview.dll"
