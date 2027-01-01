Unicode true
Name "Pantheon Preview 3"
OutFile "${OUTPUT}"
InstallDir "D:\Software\CourseworkAgent"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "0.1.0.3"
VIAddVersionKey "ProductName" "Pantheon"
VIAddVersionKey "FileDescription" "Pantheon Windows x64 preview installer"
VIAddVersionKey "FileVersion" "0.1.0-preview.3"
VIAddVersionKey "LegalCopyright" "Copyright 2026 Rishidevrath Shetty"
Page directory
Page instfiles

; Use one file list for installation and removal. User-created projects and exports are outside this list.
!macro OwnedFile Folder Name Source
  !ifdef REMOVING
    Delete "$INSTDIR\${Folder}\${Name}"
  !else
    SetOutPath "$INSTDIR\${Folder}"
    File "/oname=${Name}" "${Source}"
  !endif
!macroend

!macro Payload
  !insertmacro OwnedFile "." "CourseworkAgent.exe" "${APP}"
  !insertmacro OwnedFile "." "LICENSE.txt" "..\LICENSE"
  !insertmacro OwnedFile "Examples" "Start here.txt" "studio-demo.txt"
  !insertmacro OwnedFile "Examples\Community art studio" "Studio brief.html" "..\examples\studio-floor-plan\Studio brief.html"
  !insertmacro OwnedFile "Examples\Community art studio" "Room schedule.csv" "..\examples\studio-floor-plan\Room schedule.csv"
  !insertmacro OwnedFile "Examples\Community art studio" "Assessment rubric.txt" "..\examples\studio-review\complete\Assessment rubric.txt"
  !insertmacro OwnedFile "Examples\Community art studio" "Dimensioned floor plan.svg" "..\examples\studio-review\complete\Dimensioned floor plan.svg"
  !insertmacro OwnedFile "Examples\Community art studio" "Design rationale.txt" "..\examples\studio-review\complete\Design rationale.txt"
  !insertmacro OwnedFile "Examples\Community art studio" "Studio slides.pptx" "..\examples\studio-review\Studio slides.pptx"
  !insertmacro OwnedFile "Examples\Community art studio" "Studio design briefing.pptx" "..\examples\studio-handover\reviewed\Studio design briefing.pptx"
  !insertmacro OwnedFile "tunnel-tools" "node.exe" "${NODEDIR}\node.exe"
  !insertmacro OwnedFile "tunnel-tools" "NODE-LICENSE.txt" "${NODEDIR}\LICENSE"
!macroend

!macro TunnelFile Name
  !insertmacro OwnedFile "tunnel-tools" "${Name}" "${TUNNELDIR}\${Name}"
!macroend
!macro Tunnel
  !insertmacro TunnelFile "tunnel-client.exe"
  !insertmacro TunnelFile "tunnel-client-runtime-cloudflared.exe"
  !insertmacro TunnelFile "cloudflared.exe"
  !insertmacro TunnelFile "cloudflared-manifest.json"
  !insertmacro TunnelFile "LICENSE"
  !insertmacro TunnelFile "NOTICE"
  !insertmacro TunnelFile "tunnel-client-v0.0.23-windows-amd64-licenses.txt"
  !insertmacro TunnelFile "tunnel-client-v0.0.23-windows-amd64.spdx.json"
  !insertmacro TunnelFile "tunnel-client-runtime-cloudflared-v0.0.23-windows-amd64-licenses.txt"
  !insertmacro TunnelFile "tunnel-client-runtime-cloudflared-v0.0.23-windows-amd64.spdx.json"
!macroend

Section
  StrCpy $0 $INSTDIR 3
  StrCmp $0 "D:\" 0 invalid
  StrCmp $INSTDIR "D:\" invalid valid
  invalid:
    SetErrorLevel 2
    MessageBox MB_OK "Choose a folder on drive D." /SD IDOK
    Abort
  valid:
  !insertmacro Payload
  !insertmacro Tunnel
  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  !define REMOVING
  !insertmacro Payload
  !insertmacro Tunnel
  !undef REMOVING
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR\Examples\Community art studio"
  RMDir "$INSTDIR\Examples"
  RMDir "$INSTDIR\tunnel-tools"
  RMDir "$INSTDIR"
SectionEnd
