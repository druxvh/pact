// Turns a folder of numbered pictures into an MP4 with macOS's own encoder (nothing to install).
//   swiftc -O encode.swift -o encode && ./encode <frames dir> <out.mp4> <fps> <megabits per second> [width]
import AVFoundation
import CoreGraphics
import Foundation
import ImageIO

let a = CommandLine.arguments
guard a.count >= 5, let fps = Int32(a[3]), let mbps = Double(a[4]) else { fatalError("encode <dir> <out> <fps> <mbps> [width]") }
let dir = URL(fileURLWithPath: a[1]), out = URL(fileURLWithPath: a[2])
let frames = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
  .filter { ["png", "jpg", "jpeg"].contains($0.pathExtension) }
  .sorted { $0.lastPathComponent < $1.lastPathComponent }
func load(_ u: URL) -> CGImage {
  let s = CGImageSourceCreateWithURL(u as CFURL, nil)!
  return CGImageSourceCreateImageAtIndex(s, 0, nil)!
}
let first = load(frames[0])
let w = (a.count > 5 ? Int(a[5])! : first.width) & ~1
let h = Int((Double(first.height) * Double(w) / Double(first.width)).rounded()) & ~1

try? FileManager.default.removeItem(at: out)
let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let compression: [String: Any] = [
  AVVideoAverageBitRateKey: Int(mbps * 1_000_000),
  AVVideoMaxKeyFrameIntervalKey: Int(fps) * 4,
  AVVideoExpectedSourceFrameRateKey: Int(fps),
  AVVideoAllowFrameReorderingKey: true,
  AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
]
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264,
  AVVideoWidthKey: w, AVVideoHeightKey: h,
  AVVideoColorPropertiesKey: [
    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
  ],
  AVVideoCompressionPropertiesKey: compression,
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
  kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
])
writer.add(input)
guard writer.startWriting() else { fatalError("\(writer.error!)") }
writer.startSession(atSourceTime: .zero)
let space = CGColorSpace(name: CGColorSpace.sRGB)!
for (i, u) in frames.enumerated() {
  autoreleasepool {
    while !input.isReadyForMoreMediaData { usleep(2000) }
    var pb: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
    CVPixelBufferLockBaseAddress(pb!, [])
    let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb!), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(pb!), space: space,
      bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    ctx.interpolationQuality = .high
    ctx.draw(load(u), in: CGRect(x: 0, y: 0, width: w, height: h))
    CVPixelBufferUnlockBaseAddress(pb!, [])
    adaptor.append(pb!, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: fps))
  }
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
if writer.status != .completed { fatalError("\(writer.error!)") }
let size = (try? FileManager.default.attributesOfItem(atPath: out.path)[.size] as? Int) ?? 0
print("\(out.lastPathComponent): \(frames.count) frames, \(w)x\(h), \(size / 1024) KB")
