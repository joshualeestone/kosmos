import SwiftUI
import ImageIO
import UIKit

// kosmos#11478: the preview `/giphy <words>` opens above a composer, as on the computer (kosmos#10648). Nothing leaves
// the phone until Send: the search and the picture come from the board, and Send has the board copy the GIF into the
// conversation's files, then the message goes as any message with a file does. Shuffle asks for the next result for the
// same words; Cancel throws the preview away. One per composer: each /giphy is a new preview (the composer gives it its own identity), so a second one
// replaces the first, even for the same words.
struct GiphyPreview: View {
    let words: String
    let scope: Giphy.Scope
    // True while the bottom of the screen is taken: the box has focus (its keyboard), or the photo tray or the emoji panel is
    // open in the keyboard's place. The composer's own state, set whichever list a conversation draws and before any message
    // arrives (round 11: the lists' keyboard watchers are not); a preview opened with the keyboard already up never hears it.
    var keyboardUp = false
    let owner: String
    let client: BoardClient   // asked, never watched: the preview draws none of its state
    /// Starts the copied GIF on its way as a message, as the computer does: the preview closes at once and the conversation
    /// shows what becomes of it. nil when it went; otherwise the line saying why not.
    let send: (Giphy.Copied) -> String?
    /// Closes the preview; true when its GIF was sent, false for a Cancel.
    let close: (_ sent: Bool) -> Void

    @State private var offset = 0
    @State private var gif: Giphy.Gif?
    @State private var picture: UIImage?
    @State private var line: String?
    @State private var busy = false
    @State private var sending = false
    @State private var empty = false        // nothing at all for these words: Shuffle would ask the same empty question
    @State private var copied: Giphy.Copied?   // the board's copy of the GIF shown, kept so a retried Send never copies twice
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var typeSize   // kosmos#11505: the accessibility sizes draw less
    @State private var started = false
    @State private var asking = 0           // which look is current: an older one's answer is dropped

    var body: some View {
        // kosmos#11505 (Mona Lisa, 12-18): at the largest text sizes on a small phone with the keyboard up the whole card is
        // taller than the room above the box. The first layout that fits is used: the usual one; else the same with the heading
        // capped (12-19: the one line that can give way, so the GIF, the credit and GIPHY's mark show together); else that made
        // compact (Mona Lisa 12-19, for an SE at the largest size): GIPHY's mark beside the GIF instead of on its own line, the GIF
        // a little smaller (72 pt or more for any GIF up to 2.5:1; a wider one is held in width so the mark fits), and 6 pt
        // between stacked buttons; else the buttons stay whole at the bottom and
        // the compact top (the status line too) scrolls above them, a small gap clear of Send. The buttons and the credit are
        // never capped, and the buttons are never the part that goes.
        ViewThatFits(in: .vertical) {
            VStack(alignment: .leading, spacing: 8) {
                top(capped: false)
                buttonRow(gap: 8)
                status
            }
            VStack(alignment: .leading, spacing: 8) {
                top(capped: true)
                buttonRow(gap: 8)
                status
            }
            VStack(alignment: .leading, spacing: 8) {
                top(capped: true, compactPicture: Giphy.compactPictureHeight)
                buttonRow(gap: 6)
                status
            }
            VStack(alignment: .leading, spacing: 12) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 8) {
                        top(capped: true, compactPicture: Giphy.scrollingPictureHeight)
                        status
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .accessibilityIdentifier("giphy-scroll")
                buttonRow(gap: 6)
            }
        }
        .padding(12)
        .overlay(alignment: .bottomLeading) {
            if let line, lineRepeatsButtons { Color.clear.frame(width: 1, height: 1).accessibilityElement().accessibilityLabel(line) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card)
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Palette.separator, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(.horizontal, 16).padding(.top, 6)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("GIF preview for \(words), only you can see this")
        // Each new line is announced once, here rather than on the drawn line, which may not be drawn or may be drawn in any of the layouts.
        .onChange(of: line) { now in if let now { UIAccessibility.post(notification: .announcement, argument: now) } }
        // Once per preview: coming back to the screen keeps the GIF shown, its place in the results and its copy.
        .task { guard !started else { return }; started = true; await look(0) }
    }

    /// The heading, the GIF, the creator's credit and GIPHY's mark. `compactPicture`, when given, is the GIF's largest height and
    /// puts the mark beside the GIF, at its bottom right (Mona Lisa, 12-19). There the GIF may be as wide as
    /// `Giphy.compactPictureWidth`, so a wide one (16:9 is common) still keeps its height, and only a very wide one is held to
    /// that width, which leaves the mark its room. The credit always has its own line, at full size.
    @ViewBuilder private func top(capped: Bool, compactPicture: Double? = nil) -> some View {
        Text(Giphy.onlyYou).font(.footnote).foregroundColor(Palette.secondary)
            .dynamicTypeSize(...(capped ? DynamicTypeSize.accessibility1 : DynamicTypeSize.accessibility5))
        if let compactPicture {
            HStack(alignment: .bottom, spacing: 8) {
                gifView(maxHeight: compactPicture, maxWidth: Giphy.compactPictureWidth)
                mark
            }
            credit
        } else {
            gifView(maxHeight: nil, maxWidth: nil)
            credit
            mark
        }
    }

    @ViewBuilder private func gifView(maxHeight: Double?, maxWidth: Double?) -> some View {
        if let picture {
            let usual = Giphy.pictureHeight(keyboardUp: keyboardUp, screenHeight: Double(UIScreen.main.bounds.height))
            let capped = maxHeight.map { min(usual, $0) } ?? usual
            // Beside the mark the frame is the picture's own shape (round 11): a frame wider than the picture would draw it centred,
            // apart from the mark. A very wide GIF is held to maxWidth and is as tall as that leaves it.
            let ratio = Double(max(gif?.width ?? 4, 1)) / Double(max(gif?.height ?? 3, 1))
            let wide = maxWidth.map { min($0, capped * ratio) } ?? capped * 4 / 3
            let tall = maxWidth == nil ? capped : min(capped, wide / ratio)
            AnimatedGif(image: picture, still: reduceMotion)
                .frame(maxWidth: CGFloat(wide), maxHeight: CGFloat(tall), alignment: .leading)
                .aspectRatio(CGFloat(gif?.width ?? 4) / CGFloat(gif?.height ?? 3), contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                .accessibilityLabel(gif?.title.isEmpty == false ? "GIF: " + gif!.title : "GIF for \(words)")
        }
    }

    // kosmos#11505, as the computer's (#10798): GIPHY's terms ask for its logo and, where GIPHY names one, the creator.
    // The two marks are GIPHY's approved files, one for a light ground and one for a dark; the words stay for VoiceOver.
    @ViewBuilder private var credit: some View {
        if let by = gif.flatMap({ Giphy.creatorLine($0.user) }) {
            Text(by).font(.footnote).foregroundColor(Palette.secondary).fixedSize(horizontal: false, vertical: true)   // the whole credit, wrapped
                .accessibilityIdentifier("giphy-creator")
        }
    }

    private var mark: some View {
        Image(colorScheme == .dark ? "GiphyMarkDark" : "GiphyMarkLight")
            .resizable().scaledToFit()
            .frame(width: 120, height: colorScheme == .dark ? 16 : 25)
            .padding(.leading, colorScheme == .dark ? -5 : 0)   // its file has a transparent margin (the computer's -5 px)
            .accessibilityLabel(Giphy.attribution)
            .accessibilityIdentifier("giphy-attribution")
    }

    private func buttonRow(gap: CGFloat) -> some View {
        // Mona's review (12-18): the buttons side by side when their words fit, else one under another, so no label is cut
        // at the largest text sizes.
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { buttons }
            VStack(alignment: .leading, spacing: gap) { buttons }
        }
    }

    // kosmos#11505 (Mona Lisa, 12-18): at the accessibility sizes "Showing a GIF for ..." only repeats the buttons, so it is not
    // drawn there. VoiceOver keeps it: it is announced from the card, and read from a one-point element over the card, which
    // takes no room in it. Every other line is drawn.
    private var lineRepeatsButtons: Bool { typeSize.isAccessibilitySize && line == Giphy.showing(words) }

    @ViewBuilder private var status: some View {
        if let line, !lineRepeatsButtons {
            Text(line).font(.footnote).foregroundColor(Palette.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    // At least 44 pt tall, as the computer's on a phone (#10648): Shuffle and Cancel sit side by side, so a missed tap does the
    // wrong thing. The bordered styles add 7 pt above and below their label; the label's own 4 pt keeps large text off the
    // pill's edge (Mona Lisa, 12-18), and at the ordinary sizes the 30 pt minimum is what sets the height.
    @ViewBuilder private var buttons: some View {
        // Palette.card, as every prominent button here: the default white is unreadable on the dark mode's light fill.
        Button { Task { await sendIt() } } label: { Text("Send").foregroundColor(Palette.card).padding(.vertical, 4).frame(minHeight: 30) }
            .accessibilityIdentifier("giphy-send")
            .buttonStyle(.borderedProminent)
            .disabled(picture == nil || busy || sending)
        Button { Task { await look(gif == nil ? max(offset, 0) : Giphy.next(after: offset)) } } label: { Text("Shuffle").padding(.vertical, 4).frame(minHeight: 30) }
            .buttonStyle(.bordered)
            .disabled(busy || sending || empty)
            .accessibilityIdentifier("giphy-shuffle")
        // Not while a Send is on its way: the copy would still post after the preview had gone.
        Button { if sending { line = Giphy.stillSending } else { close(false) } } label: { Text("Cancel").padding(.vertical, 4).frame(minHeight: 30) }
            .buttonStyle(.bordered)
            .accessibilityIdentifier("giphy-cancel")
    }

    private func look(_ at: Int) async {
        asking += 1
        let mine = asking, asked = words
        // After each wait: still the newest look (a Shuffle since has replaced it).
        func current() -> Bool { mine == asking }
        // The first look runs in the view's task, which ends when the view leaves the screen: that is no answer, and the
        // look runs again when it comes back. (A Shuffle's look is its own task and is never cut off this way.)
        func cutOff() -> Bool {
            guard Task.isCancelled, mine == asking else { return false }
            busy = false; started = false; gif = nil; picture = nil
            return true
        }
        busy = true
        line = Giphy.looking()
        #if DEBUG
        // KOSMOS_SAMPLE_GIPHY=1 (a Debug build only): a made-up GIF, drawn here, so a design shot needs no Mac and no GIPHY.
        if Self.sample {
            busy = false
            gif = Giphy.Gif(id: "sample\(at)", title: "High five", preview: Giphy.imagePrefix + "sample", width: 240, height: 180, sendURL: "https://media.giphy.com/sample.gif", user: "sample-creator")
            offset = at; picture = Self.sampleImage(at); line = Giphy.showing(words)
            return
        }
        #endif
        let got = await client.throughMac { Giphy.searchRequest(mac: $0, words: asked, offset: at) }
        if cutOff() { return }
        guard current() else { return }
        switch Giphy.found(status: got?.1.statusCode, data: got?.0) {
        case .unanswered: line = Giphy.couldNotSearch(nil)
        case .refused(let why): line = Giphy.couldNotSearch(why)
        case .none:
            if at == 0 && gif == nil { empty = true; line = Giphy.nothing(asked) }
            else { line = Giphy.noMore(asked, holding: picture != nil); offset = -1 }
        case .gif(let g):
            gif = g; offset = at; picture = nil; copied = nil
            let pic = await client.throughMac { Giphy.imageRequest(mac: $0, gif: g) }
            if cutOff() { return }
            guard current() else { return }
            if let data = pic?.0, pic?.1.statusCode == 200, Giphy.isGif(data), let image = AnimatedGif.image(from: data) {
                picture = image
                line = Giphy.showing(asked)
            } else {
                line = Giphy.didNotLoad
            }
        }
        busy = false   // only once the picture has settled, so a Shuffle never races the one still loading
    }

    private func sendIt() async {
        guard let gif, picture != nil, !sending, !busy else { return }
        sending = true
        line = "Sending…"
        #if DEBUG
        if Self.sample {
            let copied = Giphy.Copied(id: "00000000000000000000000d", name: "giphy-high-five.gif", text: "GIF: \(words) (\(Giphy.creatorLine(gif.user).map { $0 + ", " } ?? "")\(Giphy.attribution))")   // the board's words
            if let why = send(copied) { sending = false; line = why; return }
            close(true); return
        }
        #endif
        if let copied {   // copied already by a Send that did not go: sent again, not copied again
            if let why = send(copied) { sending = false; line = why; return }
            close(true); return
        }
        let got = await client.throughMac { Giphy.attachRequest(mac: $0, scope: scope, owner: owner, gif: gif, words: words) }
        switch Giphy.attached(status: got?.1.statusCode, data: got?.0) {
        case .copied(let made):
            copied = made
            if let why = send(made) { sending = false; line = why; return }
            close(true); return
        case .refused(let why): line = Giphy.couldNotSend(why)
        case .unanswered: line = Giphy.couldNotSend(nil)
        }
        sending = false
    }
}

#if DEBUG
extension GiphyPreview {
    static let sample = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_GIPHY"] == "1"
    /// Two frames of a waving hand on a warm ground; Shuffle (a later place in the results) turns the ground cool.
    static func sampleImage(_ at: Int) -> UIImage? {
        let size = CGSize(width: 240, height: 180)
        let grounds: [UIColor] = at == 0 ? [.systemOrange, .systemPink] : [.systemTeal, .systemIndigo]
        let frames = (0..<2).map { i in
            UIGraphicsImageRenderer(size: size).image { ctx in
                grounds[i].setFill(); ctx.fill(CGRect(origin: .zero, size: size))
                let config = UIImage.SymbolConfiguration(pointSize: 72, weight: .bold)
                let hand = UIImage(systemName: i == 0 ? "hand.raised.fill" : "hand.wave.fill", withConfiguration: config)?.withTintColor(.white, renderingMode: .alwaysOriginal)
                hand?.draw(at: CGPoint(x: (size.width - (hand?.size.width ?? 0)) / 2, y: (size.height - (hand?.size.height ?? 0)) / 2))
            }
        }
        return UIImage.animatedImage(with: frames, duration: 0.8)
    }
}
#endif

/// A GIF that moves: SwiftUI's Image shows only the first frame.
struct AnimatedGif: UIViewRepresentable {
    let image: UIImage
    var still = false   // Reduce Motion: the first frame

    static func image(from data: Data) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let count = CGImageSourceGetCount(source)
        guard count > 0 else { return nil }
        var frames: [UIImage] = []
        var total = 0.0
        for i in 0..<min(count, 100) {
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
        let shown = still ? (image.images?.first ?? image) : image
        if v.image !== shown { v.image = shown }
    }
}
