//go:build !windows

package engine

// 非 Windows 平台没有 PC 版游戏日志 / 安装目录（Android 上游戏数据在沙盒内不可读），
// 这里返回空实现，让检测引擎自动走云端清单与 StaticData 备用样本的回退链。

// niikeLogDir 非 Windows 平台无本地游戏日志目录。
func niikeLogDir() string { return "" }

// collectLogFiles 非 Windows 平台不扫描 PC 游戏日志。
func collectLogFiles(extraDirs []string) []string { return nil }

// gameInstallDir 非 Windows 平台无 PC 游戏安装目录。
func gameInstallDir() string { return "" }

// findAssetURL 非 Windows 平台没有 Player.log 可读。
func findAssetURL() (int64, string, string, bool) { return 0, "", "", false }

// localChunkHashes 非 Windows 平台读不到 PC 补包临时文件。
func localChunkHashes() ([]string, bool) { return nil, false }
