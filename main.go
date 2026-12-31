package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"os"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"golang.org/x/sys/windows/registry"

	"github.com/sa-yuki/nikke-hosts-studio/internal/desktop"
	"github.com/sa-yuki/nikke-hosts-studio/internal/engine"
)

//go:embed all:frontend/dist-desktop
var assets embed.FS

// windowBackground 按系统浅色 / 深色偏好设置 WebView 初始背景色，
// 避免启动瞬间闪出与主题相反的底色。界面加载后会按用户选择接管主题。
func windowBackground() *options.RGBA {
	light := true
	if k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`, registry.QUERY_VALUE); err == nil {
		if v, _, verr := k.GetIntegerValue("AppsUseLightTheme"); verr == nil {
			light = v != 0
		}
		_ = k.Close()
	}
	if light {
		return &options.RGBA{R: 250, G: 250, B: 250, A: 1}
	}
	return &options.RGBA{R: 15, G: 15, B: 18, A: 1}
}

func main() {
	if desktop.RunHelper(os.Args) {
		return
	}
	paths := engine.DefaultPaths()
	app := &App{}
	app.desktop = desktop.New(paths.Hosts, paths.Recommended)
	app.engine = engine.New(paths, func(event string, data any) {
		if app.ctx != nil {
			runtime.EventsEmit(app.ctx, event, data)
		}
	})

	// 提权子进程模式：只执行 hosts 写入 / 恢复，不启动界面。
	if app.engine.RunChildMode(os.Args[1:]) {
		return
	}

	frontend, err := fs.Sub(assets, "frontend/dist-desktop")
	if err != nil {
		log.Fatal(err)
	}
	if err := wails.Run(&options.App{
		Title:            "NIKKE Hosts Studio",
		Width:            1280,
		Height:           840,
		MinWidth:         1060,
		MinHeight:        760,
		Frameless:        true, // 使用前端自绘的 Win11 风格标题栏；保留 DWM 圆角与投影
		BackgroundColour: windowBackground(),
		Windows: &windows.Options{
			Theme: windows.SystemDefault,
		},
		AssetServer: &assetserver.Options{Assets: frontend},
		OnStartup:   app.startup,
		OnBeforeClose: func(ctx context.Context) bool {
			if !app.allowQuit.Load() && app.desktop.IsSharingRunning() {
				runtime.EventsEmit(ctx, "desktop:confirm-close", nil)
				return true
			}
			app.engine.Cancel()
			app.desktop.Close()
			return false
		},
		Bind: []interface{}{app},
	}); err != nil {
		app.desktop.Close()
		log.Fatal(err)
	}
	app.desktop.Close()
}
