import AVFoundation
import Foundation

/// Keeps the iOS process alive in the background while a Minecraft server is running
/// by playing a zero-amplitude PCM buffer through `AVAudioSession` (`.playback` + `.mixWithOthers`).
final class BackgroundKeepAlive: ObservableObject {
    @Published private(set) var isEnabled: Bool = false

    private var engine: AVAudioEngine?
    private var sourceNode: AVAudioSourceNode?

    func setEnabled(_ enabled: Bool) {
        if enabled {
            start()
        } else {
            stop()
        }
    }

    private func start() {
        guard !isEnabled else { return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)

            let engine = AVAudioEngine()
            let format = AVAudioFormat(standardFormatWithSampleRate: 8000, channels: 1)!
            let silentNode = AVAudioSourceNode(format: format) { _, _, frameCount, audioBufferList -> OSStatus in
                let abl = UnsafeMutableAudioBufferListPointer(audioBufferList)
                for buf in abl {
                    if let data = buf.mData {
                        memset(data, 0, Int(buf.mDataByteSize))
                    }
                }
                return noErr
            }

            engine.attach(silentNode)
            engine.connect(silentNode, to: engine.mainMixerNode, format: format)
            engine.mainMixerNode.outputVolume = 0.0
            try engine.start()

            self.engine = engine
            self.sourceNode = silentNode
            DispatchQueue.main.async {
                self.isEnabled = true
            }
        } catch {
            stop()
        }
    }

    private func stop() {
        engine?.stop()
        engine = nil
        sourceNode = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        DispatchQueue.main.async {
            self.isEnabled = false
        }
    }
}
