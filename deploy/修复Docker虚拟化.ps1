#Requires -RunAsAdministrator

$ErrorActionPreference = 'Stop'

Write-Host '启用 Docker Desktop 所需的 Windows 虚拟化组件...' -ForegroundColor Cyan
Enable-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform -All -NoRestart | Out-Host

Write-Host '设置 Windows 启动时加载 Hyper-V hypervisor...' -ForegroundColor Cyan
& bcdedit.exe /set hypervisorlaunchtype auto
if ($LASTEXITCODE -ne 0) {
    throw "bcdedit 设置失败，退出码: $LASTEXITCODE"
}

Write-Host '关闭残留 WSL 实例...' -ForegroundColor Cyan
& wsl.exe --shutdown

Write-Host ''
Write-Host '修复已写入系统配置。请重启 Windows，然后启动 Docker Desktop。' -ForegroundColor Green
Write-Host '重启后可用以下命令确认：wsl -l -v；docker desktop status；docker info'
