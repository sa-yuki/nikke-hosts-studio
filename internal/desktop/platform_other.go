//go:build !windows

package desktop

import "errors"

type Controller struct{}

func New(string, string) *Controller { return &Controller{} }
func (*Controller) State() State {
	return State{
		Monitor:     MonitorState{Status: "unavailable", Message: "实时监测仅支持 Windows"},
		Sharing:     SharingState{Status: "unavailable", Message: "局域网共享仅支持 Windows"},
		ModuleShare: ModuleShareState{Status: "unavailable", Message: "局域网模块分发仅支持 Windows"},
	}
}
func (*Controller) StartMonitor(MonitorRequest) error {
	return errors.New("实时监测仅支持 Windows")
}
func (*Controller) StopMonitor() error { return nil }
func (*Controller) IsSharingRunning() bool { return false }
func (*Controller) PreviewSharing(ShareOptions) (Preview, error) {
	return Preview{}, errors.New("局域网共享仅支持 Windows")
}
func (*Controller) StartSharing(ShareRequest) error {
	return errors.New("局域网共享仅支持 Windows")
}
func (*Controller) UpdateSharing(ShareRequest) error { return errors.New("局域网共享仅支持 Windows") }
func (*Controller) TestSharing() (SharingTestResult, error) {
	return SharingTestResult{}, errors.New("局域网共享仅支持 Windows")
}
func (*Controller) StopSharing() error { return nil }
func (*Controller) PreviewModuleShare(ModuleShareOptions) (ModuleSharePreview, error) {
	return ModuleSharePreview{}, errors.New("局域网模块分发仅支持 Windows")
}
func (*Controller) StartModuleShare(ModuleShareRequest) error {
	return errors.New("局域网模块分发仅支持 Windows")
}
func (*Controller) UpdateModuleShare(ModuleShareRequest) error {
	return errors.New("局域网模块分发仅支持 Windows")
}
func (*Controller) StopModuleShare() error { return nil }
func (*Controller) Close()                 {}
func ListProcesses() ([]Process, error)    { return nil, errors.New("实时监测仅支持 Windows") }
func RunHelper([]string) bool              { return false }
