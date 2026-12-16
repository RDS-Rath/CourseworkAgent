Unicode true
Name "CourseworkAgent"
OutFile "${OUTPUT}"
InstallDir "D:\Software\CourseworkAgent"
RequestExecutionLevel user
Page directory
Page instfiles
Section
  StrCpy $0 $INSTDIR 3
  StrCmp $0 "D:\" +3
  MessageBox MB_OK "Choose a folder on drive D."
  Abort
  StrCmp $INSTDIR "D:\" 0 +2
  Abort
  SetOutPath "$INSTDIR"
  File "/oname=CourseworkAgent.exe" "${APP}"
  SetOutPath "$INSTDIR\Examples\Community art studio"
  File "..\examples\studio-floor-plan\Studio brief.html"
  File "..\examples\studio-floor-plan\Room schedule.csv"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd
Section "Uninstall"
  Delete "$INSTDIR\CourseworkAgent.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
