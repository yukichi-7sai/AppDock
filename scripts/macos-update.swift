// The helper stays mapped while the host exits. Both bundles are on the same volume.
import Foundation
import Darwin

let files = FileManager.default
let args = CommandLine.arguments
// Applets have stopped. Exchange the two complete folders without an interval
// in which discovery could see a missing or partially copied Applet.
if args.count == 4 && args[1] == "--exchange-applet" {
    let staged = URL(fileURLWithPath: args[2]).standardizedFileURL
    let installed = URL(fileURLWithPath: args[3]).standardizedFileURL
    let transactions = staged.deletingLastPathComponent().deletingLastPathComponent()
    guard transactions.lastPathComponent == ".transactions",
          transactions.deletingLastPathComponent().lastPathComponent == "extensions",
          installed.deletingLastPathComponent().path == transactions.deletingLastPathComponent().path,
          staged.lastPathComponent.hasPrefix("payload-"),
          staged.deletingLastPathComponent().lastPathComponent.hasPrefix("mac-"),
          installed.lastPathComponent != ".transactions" else { exit(1) }
    for folder in [staged, installed] {
        guard (try? files.attributesOfItem(atPath: folder.path)[.type] as? FileAttributeType) == .typeDirectory,
              files.fileExists(atPath: folder.appendingPathComponent("extension.json").path) else { exit(1) }
    }
    exit(renamex_np(staged.path, installed.path, UInt32(RENAME_SWAP)) == 0 ? 0 : 1)
}
let helper = URL(fileURLWithPath: args[0])
let app = helper.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
let parent = app.deletingLastPathComponent()
guard args.count >= 3, let pid = Int32(args[1]), pid > 1,
      args[2].range(of: #"^\.appdock-update-[A-Za-z0-9]{6}$"#, options: .regularExpression) != nil,
      app.lastPathComponent == "AppDock.at365.app" else { exit(1) }
let work = parent.appendingPathComponent(args[2])
let staged = work.appendingPathComponent(app.lastPathComponent)
let ready = work.appendingPathComponent("ready")
func swap() -> Bool {
    renamex_np(app.path, staged.path, UInt32(RENAME_SWAP)) == 0
}
func launch(_ result: String) throws -> Process {
    let child = Process()
    child.executableURL = app.appendingPathComponent("Contents/MacOS/AppDock.at365")
    child.arguments = Array(args.dropFirst(3)) + ["--restore-view"]
    var environment = ProcessInfo.processInfo.environment
    environment["APPDOCK_MAC_UPDATE"] = result
    child.environment = environment
    child.currentDirectoryURL = parent
    try child.run()
    return child
}
for _ in 0..<600 {
    if kill(pid, 0) != 0 && errno == ESRCH { break }
    usleep(100_000)
}
guard kill(pid, 0) != 0 && errno == ESRCH else { exit(2) }
guard swap() else {
    _ = try launch("failed")
    exit(3)
}
if let child = try? launch(args[2]) {
    for _ in 0..<1200 {
        if (try? String(contentsOf: ready, encoding: .utf8)) == String(child.processIdentifier) {
            try? files.removeItem(at: work)
            exit(0)
        }
        if !child.isRunning { break }
        usleep(100_000)
    }
    // Never replace a running app (e.g. a slow Keychain prompt). Keep its backup.
    if child.isRunning { exit(4) }
}
guard swap() else { exit(5) }
_ = try launch("failed")
try? files.removeItem(at: work)
