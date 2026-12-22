import Foundation
import Vision

// Fail if a launch only shows the splash, recovery screen or an HTTP error.
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["en-US"]
let image = URL(fileURLWithPath: CommandLine.arguments[1])
try VNImageRequestHandler(url: image, options: [:]).perform([request])
let labels = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
guard labels.joined(separator: " ").localizedCaseInsensitiveContains("Join existing shop") else {
    exit(1)
}
print("Kan setup visible")
