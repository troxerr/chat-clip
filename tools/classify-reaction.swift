import Foundation
import SoundAnalysis
import CoreMedia

final class Observer: NSObject, SNResultsObserving {
    var results = [[String: Double]]()
    var failed = false
    func request(_ request: SNRequest, didFailWithError error: Error) { failed = true }
    func request(_ request: SNRequest, didProduce result: SNResult) {
        guard let r = result as? SNClassificationResult else { return }
        var row = ["time": r.timeRange.start.seconds + r.timeRange.duration.seconds * 0.5]
        for c in r.classifications where c.identifier.contains("laugh") || c.identifier.contains("cheer") || c.identifier.contains("giggl") {
            row[c.identifier] = c.confidence
        }
        results.append(row)
    }
}

let req = try SNClassifySoundRequest(classifierIdentifier: .version1)
if CommandLine.arguments.count == 1 {
    print(req.knownClassifications.filter { $0.contains("laugh") || $0.contains("cheer") || $0.contains("giggl") })
} else {
    let analyzer = try SNAudioFileAnalyzer(url: URL(fileURLWithPath: CommandLine.arguments[1]))
    let observer = Observer()
    try analyzer.add(req, withObserver: observer)
    analyzer.analyze()
    guard !observer.failed && !observer.results.isEmpty else { exit(1) }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: observer.results))
}
