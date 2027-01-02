// Render the shared SVG at each native size for iconutil.
import AppKit

let output = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
let source = try String(contentsOfFile: "assets/icon.svg", encoding: .utf8)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let svg = source.replacingOccurrences(of: "width=\"256\" height=\"256\"",
            with: "width=\"\(pixels)\" height=\"\(pixels)\"")
        guard let image = NSImage(data: Data(svg.utf8)), let data = image.tiffRepresentation,
              let bitmap = NSBitmapImageRep(data: data), bitmap.pixelsWide == pixels,
              let png = bitmap.representation(using: .png, properties: [:])
        else { fatalError("Cannot render AppDock icon at \(pixels) px") }
        let suffix = scale == 1 ? "" : "@2x"
        try png.write(to: output.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}
