import SwiftUI
import ImageIO
import UIKit

// kosmos#11478: the preview `/giphy <words>` opens above a composer, as on the computer (kosmos#10648). Nothing leaves
// the phone until Send: the search and the picture come from the board, and Send has the board copy the GIF into the
// conversation's files, then the message goes as any message with a file does. Shuffle asks for the next result for the
// same words; Cancel throws the preview away. One per composer: a second /giphy replaces the first.
struct GiphyPreview: View {
    let words: String
    let scope: Giphy.Scope
    let owner: String
    @ObservedObject var client: BoardClient
    /// Sends the copied GIF as a message; true when it went.
    let send: (Giphy.Copied) async -> Bool
    let close: () -> Void

    @State private var offset = 0
    @State private var gif: Giphy.Gif?
    @State private var picture: UIImage?
    @State private var line: String?
    @State private var busy = false
    @State private var sending = false
    @State private var empty = false        // nothing at all for these words: Shuffle would ask the same empty question

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(Giphy.onlyYou).font(.footnote).foregroundColor(Palette.secondary)
            if let picture {
                AnimatedGif(image: picture)
                    .frame(maxWidth: 240, maxHeight: 180, alignment: .leading)
                    .aspectRatio(CGFloat(gif?.width ?? 4) / CGFloat(gif?.height ?? 3), contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .accessibilityLabel(gif?.title.isEmpty == false ? gif!.title : "GIF for \(words)")
            }
            Text(Giphy.attribution).font(.caption2).foregroundColor(Palette.secondary)
            HStack(spacing: 8) {
                Button("Send") { Task { await sendIt() } }
                    .buttonStyle(.borderedProminent)
                    .disabled(picture == nil || busy || sending)
                Button("Shuffle") { Task { await look(gif == nil ? max(offset, 0) : Giphy.next(after: offset)) } }
                    .buttonStyle(.bordered)
                    .disabled(busy || sending || empty)
                Button("Cancel") { close() }
                    .buttonStyle(.bordered)
            }
            if let line {
                Text(line).font(.footnote).foregroundColor(Palette.secondary)
                    .onAppear { UIAccessibility.post(notification: .announcement, argument: line) }
                    .onChange(of: line) { now in UIAccessibility.post(notification: .announcement, argument: now) }
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card)
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Palette.separator, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(.horizontal, 16).padding(.top, 6)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("GIF preview for \(words), only you can see this")
        .task(id: words) { offset = 0; gif = nil; picture = nil; empty = false; await look(0) }
    }

    private func look(_ at: Int) async {
        busy = true
        line = Giphy.looking()
        let got = await client.throughMac { Giphy.searchRequest(mac: $0, words: words, offset: at) }
        let found = Giphy.found(status: got?.1.statusCode, data: got?.0)
        busy = false
        switch found {
        case .unanswered: line = Giphy.couldNotSearch(nil)
        case .refused(let why): line = Giphy.couldNotSearch(why)
        case .none:
            if at == 0 && gif == nil { empty = true; line = Giphy.nothing(words) }
            else { line = Giphy.noMore(words, holding: picture != nil); offset = -1 }
        case .gif(let g):
            gif = g; offset = at; picture = nil
            let pic = await client.throughMac { Giphy.imageRequest(mac: $0, gif: g) }
            guard gif == g else { return }   // a later Shuffle has replaced it
            if let data = pic?.0, pic?.1.statusCode == 200, Giphy.isGif(data), let image = AnimatedGif.image(from: data) {
                picture = image
                line = Giphy.showing(words)
            } else {
                line = Giphy.didNotLoad
            }
        }
    }

    private func sendIt() async {
        guard let gif, picture != nil, !sending else { return }
        sending = true
        line = "Sending…"
        let got = await client.throughMac { Giphy.attachRequest(mac: $0, scope: scope, owner: owner, gif: gif, words: words) }
        switch Giphy.attached(status: got?.1.statusCode, data: got?.0) {
        case .copied(let copied):
            if await send(copied) { close(); return }
            line = Giphy.couldNotSend(nil)
        case .refused(let why): line = Giphy.couldNotSend(why)
        case .unanswered: line = Giphy.couldNotSend(nil)
        }
        sending = false
    }
}

/// A GIF that moves: SwiftUI's Image shows only the first frame.
struct AnimatedGif: UIViewRepresentable {
    let image: UIImage

    static func image(from data: Data) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let count = CGImageSourceGetCount(source)
        guard count > 0 else { return nil }
        var frames: [UIImage] = []
        var total = 0.0
        for i in 0..<min(count, 300) {
            guard let cg = CGImageSourceCreateImageAtIndex(source, i, nil) else { continue }
            frames.append(UIImage(cgImage: cg))
            let props = CGImageSourceCopyPropertiesAtIndex(source, i, nil) as? [CFString: Any]
            let g = props?[kCGImagePropertyGIFDictionary] as? [CFString: Any]
            let d = (g?[kCGImagePropertyGIFUnclampedDelayTime] as? Double) ?? (g?[kCGImagePropertyGIFDelayTime] as? Double) ?? 0.1
            total += d < 0.02 ? 0.1 : d
        }
        if frames.count == 1 { return frames[0] }
        return frames.isEmpty ? nil : UIImage.animatedImage(with: frames, duration: total)
    }

    func makeUIView(context: Context) -> UIImageView {
        let v = UIImageView()
        v.contentMode = .scaleAspectFit
        v.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        v.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        return v
    }
    func updateUIView(_ v: UIImageView, context: Context) {
        // Reduce Motion: the first frame, still.
        let shown = UIAccessibility.isReduceMotionEnabled ? (image.images?.first ?? image) : image
        if v.image !== shown { v.image = shown }
    }
}
