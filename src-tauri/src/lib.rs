mod store;
mod read;
mod tray;
mod window;
mod migrations;
mod startup;
mod shared;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 必须第一个注册，在数据库和托盘初始化之前排除重复实例。
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Err(error) = window::show_workspace(app) {
                eprintln!("唤回现有窗口失败：{error}");
            }
        }))
        // 恢复上次的正常窗口尺寸和最大化状态，启动位置交由系统决定。
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // 由首次显示入口显式恢复一次，插件继续跟踪尺寸并在退出时保存。
                .with_state_flags(window::STATE_FLAGS)
                .skip_initial_state("main")
                .build(),
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        // SQL 插件只预加载原连接池，历史迁移兼容检查在应用初始化时统一执行。
        .plugin(tauri_plugin_sql::Builder::new().build())
        .manage(tray::TrayState::default())
        .setup(|app| {
            tauri::async_runtime::block_on(migrations::initialize(app.handle()))
                .map_err(std::io::Error::other)?;
            tray::setup(app.handle())?;
            window::show_initial(app)
        })
        .invoke_handler(tauri::generate_handler![read::get_library, store::mutate_library, tray::update_tray_menu, tray::copy_prompt])
        .build(tauri::generate_context!())
        .unwrap_or_else(|error| startup::fail(error))
        .run(|app, event| {
            if let tauri::RunEvent::WindowEvent {
                label, event: tauri::WindowEvent::CloseRequested { .. }, ..
            } = event {
                if label == "main" {
                    // 主窗口关闭即退出整个应用，不再隐藏窗口并驻留托盘。
                    app.exit(0);
                }
            }
        });
}
