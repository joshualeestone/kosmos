import SwiftUI
import PencilKit   // kosmos#10471: the Mark sheet

// kosmos#7016 (slice 3b, part 2): a file an agent sent, as a card inside its bubble that opens in Quick Look, built to
// Mona Lisa's slice 3b spec, section 3, and the board's pjAttachmentCard. What a row's files are and how they are named
// is decided in BoardLogic.swift (tested); fetching is BoardClient.fetchFile.

// Where one card is: ready to open, fetching, or the last fetch failed (the tap tries again).
enum FileCardState: Equatable { case ready, loading, failed }

// The agent's words (when there are any beyond the file names) and one card per file, in one agent bubble; or the
// person's own, in theirs on the right (kosmos#7071).
struct FilesBubble: View {
    let text: String
    let files: [Board.Attachment]
    let thumbnails: [String: Data]
    let states: [String: FileCardState]
    let widthShare: CGFloat
    let open: (Board.Attachment) -> Void
    var mine = false
    // kosmos#7071: drawn faded when the caller asks; and what VoiceOver says for the bubble
    // (who and when) before its cards.
    var faded = false
    var spoken: String? = nil
    // kosmos#7083: Reply and the reactions, as VoiceOver actions on each file card (the container itself cannot be
    // focused, so actions on it are never offered).
    var actions: [(name: String, run: () -> Void)] = []
    // kosmos#7419 review 4: the long-press sheet for this message, offered on each card too (the container's own action
    // would never be), through the chat's one sheet.
    var sheet: MessageActionTarget? = nil
    @Environment(\.openMessageActions) private var openSheet

    // One file at a time: while one is on its way, the others are drawn off.
    private var busy: Bool { states.values.contains(.loading) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !text.isEmpty {
                MessageBody(text: text, tableShare: Double(max(widthShare, CGFloat(Board.cardShare)))).font(.body).foregroundColor(Palette.primary).tint(Palette.link)   // kosmos#9619, #9696: the bubble's own width
                    .padding(.bottom, 4)
                    // The bubble's own label already says the words (kosmos#7071), so they are not heard twice.
                    .accessibilityHidden(spoken != nil)
            }
            // By position as well as id: a row that names one file twice still draws two cards.
            ForEach(Array(files.enumerated()), id: \.offset) { _, f in
                FileCard(file: f, thumbnail: thumbnails[f.id], state: states[f.id] ?? .ready,
                         waiting: busy && states[f.id] != .loading, open: { open(f) })
                    .accessibilityActions {
                        ForEach(Array(actions.enumerated()), id: \.offset) { _, a in Button(a.name, action: a.run) }
                        if let sheet, let openSheet { Button("Message actions") { openSheet(sheet) } }
                    }
            }
        }
        .modifier(FilesBubbleBackground(widthShare: widthShare, mine: mine))
        .opacity(faded ? 0.6 : 1)
        // A container, so each card stays its own button, named by who sent them.
        .accessibilityElement(children: .contain)
        .accessibilityLabel(spoken ?? "")
    }
}

// The agent's bubble look (AgentBubbleBackground), or the person's: their colour, on the right (kosmos#7071).
struct FilesBubbleBackground: ViewModifier {
    @Environment(\.paneWidth) var paneWidth   // kosmos#9002
    let widthShare: CGFloat
    let mine: Bool
    @ViewBuilder func body(content: Content) -> some View {
        if mine {
            content
                .padding(.vertical, 10).padding(.horizontal, CGFloat(Board.bubbleInset))   // kosmos#7347
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Palette.personBubble))
                .overlay(PressedBubbleMark())   // kosmos#7419 build 11: the bubble itself, before its width frame
                .frame(maxWidth: paneWidth * max(widthShare, CGFloat(Board.cardShare)), alignment: .trailing)
                .fixedSize(horizontal: false, vertical: true)
        } else {
            content.modifier(AgentBubbleBackground(widthShare: widthShare))
        }
    }
}

// kosmos#7071: a file waiting on the composer, with its x, or carried by a message still on its way (no x).
// kosmos#7944: a picture waiting on the composer shows a small copy of itself, and a tap opens it (AttachedPreview).
struct FileChip: View {
    let name: String
    // kosmos#9016: the Mac found it cut short; the chip says so under the name (never on a picture's square, which a
    // cut-short zip-based file never has).
    var incomplete = false
    var faded = false
    var preview: Data? = nil
    var open: (() -> Void)? = nil
    var remove: (() -> Void)? = nil

    // Decoded once and kept (review 2: the row redraws on every keystroke and upload count); the first draw decodes
    // it directly so the square shows at once rather than a frame of the plain chip.
    @State private var decoded: UIImage?
    private var thumbnail: UIImage? { decoded ?? preview.flatMap { UIImage(data: $0) } }

    var body: some View {
        if let open, let thumbnail {
            tile(thumbnail, open: open)
                .task(id: preview?.count) {   // the byte count, not the bytes, compared on each draw (review 3)
                    decoded = preview.flatMap { UIImage(data: $0)?.preparingForDisplay() } }
        } else {
            chip
        }
    }

    // kosmos#7944 (Josh 11-04 08:35, his reference): a picture shows as a small square of itself, no name, its x on the
    // top corner. The square opens it (AttachedPreview); VoiceOver hears the file's name on both.
    private func tile(_ thumbnail: UIImage, open: @escaping () -> Void) -> some View {
        Button {
            // kosmos#7530: the keyboard goes first, or the sheet opens behind it.
            UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
            open()
        } label: {
            Image(uiImage: thumbnail).resizable().scaledToFill()
                .frame(width: Self.tileSide, height: Self.tileSide)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Palette.separator, lineWidth: 0.5))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityHint("Shows the picture")
        .accessibilityIdentifier("attached-preview-open")
        .overlay(alignment: .topTrailing) {
            if let remove {
                Button(action: remove) {
                    // The ink's colour with the ground's x and a ring of the ground, so it shows on a light or dark
                    // ground and on any picture (a dark disc alone vanished on the dark theme's black).
                    Image(systemName: "xmark.circle.fill").font(.system(size: 20))
                        .symbolRenderingMode(.palette).foregroundStyle(Palette.chatGround, Palette.primary)
                        .background(Circle().fill(Palette.chatGround).padding(-2))
                        // A 44 pt place to tap, centred on the corner.
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                // Centred ON the corner (review 1: set in by 8 pt, its 44 pt place covered a third of the picture, and a
                // tap meant to open it removed it). A quarter of that place is over the picture, as in Josh's reference.
                .offset(x: 22, y: -22)
                .accessibilityLabel("Remove \(name)")
            }
        }
        // The whole 44 pt place inside the row: a scroll view takes no taps outside itself.
        .padding(.top, 22).padding(.trailing, 22)
    }

    /// The picture's square in the composer, in points (Josh's reference: about a seventh of the screen's width).
    static let tileSide: CGFloat = 56

    private var chip: some View {
        HStack(spacing: 6) {
            Image(systemName: "doc").font(.system(size: 13)).foregroundColor(Palette.secondary)
                .accessibilityHidden(true)
            label
            if let remove {
                Button(action: remove) {
                    Image(systemName: "xmark.circle.fill").font(.system(size: 15)).foregroundColor(Palette.secondary)
                        // A 44 pt place to tap around the glyph.
                        .frame(width: 44, height: 44).contentShape(Rectangle()).padding(-12)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Remove \(name)")
                .accessibilityHint(incomplete ? Board.incompleteWords : "")   // the reason to take it off, at the button
            }
        }
        .padding(.vertical, 6).padding(.horizontal, 10)
        .background(RoundedRectangle(cornerRadius: 12).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.separator, lineWidth: 0.5))
        // As wide as its name (up to the cap), wherever it sits: a bubble's row offers the whole width.
        .fixedSize(horizontal: true, vertical: false)
    }

    private var label: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).font(.footnote).foregroundColor(Palette.primary.opacity(faded ? 0.6 : 1))
                .lineLimit(1).truncationMode(.middle)
                // Cut in the middle, so a long name keeps its end and the next file shows beside it.
                .frame(maxWidth: 180, alignment: .leading)
            if incomplete {
                // kosmos#9016: the board's words, in its warning colour, wrapped at a set width (the chip is sized to
                // its content, so an unset width would draw them on one long line).
                Text(Board.incompleteWords).font(.caption).foregroundColor(Palette.dangerWord)
                    .fixedSize(horizontal: false, vertical: true).frame(width: 150, alignment: .leading)
            }
        }
        .accessibilityElement(children: .combine)   // one item: the name, then the warning (review 1)
    }
}

// kosmos#7944: a waiting picture as its sheet opened it, kept with the sheet (the composer may drop it first).
struct OpenPicture: Identifiable {
    let id: String
    let name: String
    let picture: Board.AttachedPicture
    /// kosmos#10470: the caption it had when the sheet opened; the sheet's field starts from it.
    let caption: String
    /// Nil when the file has no picture yet, so a tap opens nothing (the square is not drawn without one anyway).
    init?(_ file: Board.Attached, _ picture: Board.AttachedPicture?) {
        guard let picture else { return nil }
        id = file.id; name = file.name; self.picture = picture; caption = file.caption
    }
}

// kosmos#7944 (Josh 11-04 08:28: "I think we would only need the remove feature from a button perspective and skip
// caption or edit etc"): a picture waiting on the composer, as large as the screen allows, its name above it and one
// action under it. Swipe down or Remove closes it. Nothing has been sent, so Remove only takes it off the composer.
// kosmos#10470 (a feedback report: a photo arrived with a one-line question and the agent had to guess which photo it
// meant): a caption field between the picture and Remove. What is typed is kept on the waiting file as it is typed
// (`caption`), so closing the sheet loses nothing; it is sent with the message and told to the agent with this file.
// kosmos#10471 (#10452 slice 3): Mark, above Remove, draws on the photo; Done adds the marked copy beside it.
struct AttachedPreview: View {
    let name: String
    let preview: Data
    var caption: String = ""
    var setCaption: (String) -> Void = { _ in }
    let remove: () -> Void
    var mark: ((Data) -> Void)? = nil
    var offerMark = true   // Board.offersMark: false at the file limit and on a copy already marked
    @Environment(\.dismiss) private var dismiss
    @State private var decoded: UIImage?
    @State private var words = ""
    @State private var wordsRead = false
    @State private var marking = false
    @State private var markedOne = false   // review 1: the preview closes after the Mark sheet has, not with it
    // The danger red of the light theme in both: white on it is about 6.6:1, where the dark theme's lighter red
    // (dangerWord, made for words on a dark ground) would put white under 3:1.
    static let removeFill = Color(red: 0xb3 / 255, green: 0x26 / 255, blue: 0x1e / 255)

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(name).font(.headline).foregroundColor(Palette.primary)
                .lineLimit(2).truncationMode(.middle)
                .accessibilityAddTraits(.isHeader)
            if let image = decoded ?? UIImage(data: preview) {
                Image(uiImage: image).resizable().scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityLabel("Picture")   // the name is the heading just above (review 2)
            }
            VStack(alignment: .leading, spacing: 6) {
                TextField("", text: $words, prompt: Text("Add a caption").foregroundColor(Palette.secondary))
                    .font(.body).foregroundColor(Palette.primary)
                    .submitLabel(.done)
                    .padding(.horizontal, 12).frame(minHeight: 44)
                    .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Palette.card))
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(Palette.separator, lineWidth: 1))
                    .onChange(of: words) { now in
                        let kept = Board.captionCut(now)
                        if kept != now { words = kept; return }   // the cut value comes round again and is kept then
                        if wordsRead { setCaption(kept) }
                    }
                    .accessibilityLabel("Caption for \(name)")
                    .accessibilityIdentifier("attached-preview-caption")
                Text("Sent with this picture, so the agent knows which one you mean.")
                    .font(.footnote).foregroundColor(Palette.secondary)
            }
            // Offered only where it can work (Board.offersMark), but kept while a marking is open and after Done: the
            // marked copy can itself fill the last place, and removing the button would take its sheet, and the
            // onDismiss that closes this preview, with it. After Cancel nothing waits on the dismissal.
            if mark != nil, offerMark || marking || markedOne, let image = decoded ?? UIImage(data: preview) {
                Button { marking = true } label: {
                    Label("Mark", systemImage: "pencil.tip.crop.circle")
                        .font(.body.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .foregroundColor(Palette.primary)
                        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Palette.secondary, lineWidth: 1))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Mark \(name)")
                .accessibilityHint("Draw on the photo to show which part you mean")
                .accessibilityIdentifier("attached-preview-mark")
                .fullScreenCover(isPresented: $marking, onDismiss: { if markedOne { dismiss() } }) {
                    MarkSheet(name: name, photo: image) { data in
                        markedOne = true
                        mark?(data)
                    }.appTextSize()
                }
            }
            Button {
                remove()
                dismiss()
            } label: {
                Label("Remove", systemImage: "trash")
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .foregroundColor(.white)
                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Self.removeFill))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Remove \(name)")
            .accessibilityIdentifier("attached-preview-remove")
        }
        .padding(.horizontal, 20).padding(.top, 24).padding(.bottom, 12)
        // Decoded once, off the draw (review 4), as the composer's square is.
        .task { decoded = UIImage(data: preview)?.preparingForDisplay() }
        // The field starts from the caption the file already has; only what is typed after that is kept.
        .onAppear { if !wordsRead { words = caption; wordsRead = true } }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .background(Palette.ground.ignoresSafeArea())
    }
}

// kosmos#10471: the photo, as large as the screen allows, with a red pen over it. Cancel leaves everything as it was;
// Done hands back the photo with the marks drawn on it (Board.markedJPEG), and is off until something is drawn.
struct MarkSheet: View {
    let name: String
    let photo: UIImage
    let done: (Data) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var canvas = MarkCanvasView()
    @State private var hasMarks = false
    @State private var failed = false
    @State private var sent = false   // review 2: Done once, however fast it is tapped twice
    @State private var canUndo = false   // review 5: from the canvas's own history (Board.MarkHistory)
    // A fixed red, the same in both themes (PencilKit would otherwise lighten a mark drawn in the dark theme).
    static let ink = UIColor(red: 0.92, green: 0.1, blue: 0.1, alpha: 1)

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                GeometryReader { geo in
                    let fit = Board.markFit(photo.size, in: geo.size)
                    ZStack {
                        Image(uiImage: photo).resizable().frame(width: fit.width, height: fit.height)
                            .accessibilityLabel("Picture")
                        MarkCanvas(canvas: canvas) { refresh() }
                            .frame(width: fit.width, height: fit.height)
                            .accessibilityLabel("Drawing area over the picture")
                            .accessibilityAddTraits(.allowsDirectInteraction)   // review 1: VoiceOver can draw too
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                // Review 3: always laid out (shown by opacity), so its appearing never resizes the canvas.
                // Review 5: a hidden copy keeps its room at any text size, so the canvas never resizes when it shows.
                ZStack {
                    Text(Self.failedLine).hidden()
                    if failed { Text(Self.failedLine) }
                }
                .font(.footnote).foregroundColor(Palette.secondary).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 24) {
                    Button { canvas.undoStep(); refresh() } label: { Label("Undo", systemImage: "arrow.uturn.backward") }
                        .disabled(!canUndo).accessibilityIdentifier("mark-undo")
                    Button { canvas.clearMarks(); refresh() } label: { Label("Clear", systemImage: "xmark.circle") }
                        .disabled(!hasMarks).accessibilityIdentifier("mark-clear")
                }
                .padding(.bottom, 8)
            }
            .padding(.horizontal, 12)
            .background(Palette.ground.ignoresSafeArea())
            .navigationTitle("Mark the photo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.accessibilityIdentifier("mark-cancel") }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { finish() }.disabled(!hasMarks || sent).accessibilityIdentifier("mark-done")
                }
            }
        }
    }

    static let failedLine = "We could not make the marked copy. Try again."
    // Review 6: said every time it fails (Try again included), not only the first: VoiceOver is told here, at the failure.
    private func fail() {
        failed = true
        // Review 7: on the next turn, so the button's own speech does not cut it off.
        DispatchQueue.main.async { UIAccessibility.post(notification: .announcement, argument: Self.failedLine) }
    }
    private func refresh() {
        hasMarks = !canvas.drawing.strokes.isEmpty
        canUndo = canvas.history.canUndo
    }

    private func finish() {
        guard !sent else { return }
        failed = false
        // Review 2: from the canvas's own origin, not its bounds' (a scroll view's bounds start at its scroll offset).
        let bounds = CGRect(origin: .zero, size: canvas.bounds.size)
        guard bounds.width > 0, let upright = Self.upright(photo) else { fail(); return }
        var marks: CGImage?
        UITraitCollection(userInterfaceStyle: .light).performAsCurrent {
            marks = canvas.drawing.image(from: bounds, scale: CGFloat(upright.width) / bounds.width).cgImage
        }
        guard let data = Board.markedJPEG(photo: upright, marks: marks) else { fail(); return }
        sent = true
        done(data)
        dismiss()
    }

    /// The photo's pixels the right way up (the composer's copy already is; a turned one is redrawn).
    static func upright(_ image: UIImage) -> CGImage? {
        if image.imageOrientation == .up, let cg = image.cgImage { return cg }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: image.size)) }.cgImage
    }
}

// Review 1: the canvas is resized when the phone turns (or the line under it appears). Its marks are scaled with it, so
// they stay on the part of the photo they were drawn on (the photo keeps its shape, so one scale fits both sides).
// Review 3: never the window's undo manager, which also holds the composer's typing. Review 5: Undo and Clear use the
// canvas's own history (Board.MarkHistory), right whichever manager PencilKit records strokes in; PencilKit's own steps
// go to a private manager nothing reads, so a shake cannot reach the draft or put a stale drawing back.
final class MarkCanvasView: PKCanvasView {
    private let ignoredUndos: UndoManager = {   // review 7: PencilKit's own steps are never kept at all
        let u = UndoManager()
        u.disableUndoRegistration()
        return u
    }()
    override var undoManager: UndoManager? { ignoredUndos }
    private(set) var history = Board.MarkHistory(PKDrawing())
    private var applying = false
    private var drawnAt: CGSize = .zero
    override func layoutSubviews() {
        super.layoutSubviews()
        let now = bounds.size
        guard now.width > 0, now != drawnAt else { return }
        let was = drawnAt
        drawnAt = now   // review 2: before the drawing is set, so a layout that setting starts does not scale it twice
        guard was.width > 0 else { return }
        reconcile()   // review 6: a stroke not yet reported is counted before the drawing is replaced
        // Review 5: every kept drawing is rescaled, an empty one after Clear included, so Undo after a turn is in place.
        let scale = CGAffineTransform(scaleX: now.width / was.width, y: now.width / was.width)
        history.rescale { $0.transformed(using: scale) }
        apply(history.now)
        ignoredUndos.removeAllActions()
    }
    /// The delegate said the drawing changed. Only a stroke the person added is a step (the pen adds strokes; nothing
    /// here erases), so a change this class made itself, told late or not at all, is never counted.
    func drawingChanged() {
        guard !applying else { return }
        // Review 7: strokes taken away by anything but this sheet (a system undo the canvas still answered) become the
        // current drawing, so the history never holds a stroke the person no longer sees.
        if drawing.strokes.count < history.now.strokes.count { history.replace(with: drawing); return }
        reconcile()
    }
    /// Review 6: counts every stroke on the canvas the history does not hold yet, one step each, whenever it is told
    /// (late, coalesced, or not at all before a resize, a Clear or an Undo).
    private func reconcile() {
        let strokes = drawing.strokes
        history.catchUp(strokes: strokes.count, count: { $0.strokes.count }, prefix: { PKDrawing(strokes: Array(strokes.prefix($0))) })
    }
    /// Clear, as one step Undo can take back.
    func clearMarks() {
        reconcile()
        guard !drawing.strokes.isEmpty else { return }
        history.replace(with: PKDrawing())
        apply(history.now)
    }
    /// One step back: the last stroke, or a Clear.
    func undoStep() {
        reconcile()
        guard let back = history.undo() else { return }
        apply(back)
    }
    private func apply(_ next: PKDrawing) {
        applying = true
        drawing = next
        applying = false
        ignoredUndos.removeAllActions()
    }
}

struct MarkCanvas: UIViewRepresentable {
    let canvas: MarkCanvasView
    let changed: () -> Void
    final class Coordinator: NSObject, PKCanvasViewDelegate {
        let changed: () -> Void
        init(_ changed: @escaping () -> Void) { self.changed = changed }
        func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
            (canvasView as? MarkCanvasView)?.drawingChanged()
            changed()
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(changed) }
    func makeUIView(context: Context) -> MarkCanvasView {
        canvas.backgroundColor = .clear
        canvas.isOpaque = false
        canvas.overrideUserInterfaceStyle = .light   // the ink stays the red chosen, in either theme
        canvas.drawingPolicy = .anyInput             // a finger draws, not only a Pencil
        canvas.isScrollEnabled = false               // review 2: the marks never move off the photo under them
        canvas.bounces = false
        canvas.contentOffset = .zero
        canvas.tool = PKInkingTool(.pen, color: MarkSheet.ink, width: 8)
        canvas.delegate = context.coordinator
        return canvas
    }
    func updateUIView(_ uiView: MarkCanvasView, context: Context) {}
}

struct FileCard: View {
    let file: Board.Attachment
    let thumbnail: Data?
    let state: FileCardState
    // Another card's file is on its way.
    let waiting: Bool
    let open: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize
    // One line at the default sizes (the spec); two from xLarge up, so "Try again" is never cut off; three at the
    // accessibility sizes.
    private var lines: Int { typeSize.isAccessibilitySize ? 3 : typeSize >= .xLarge ? 2 : 1 }

    var body: some View {
        Button(action: open) {
            HStack(spacing: 12) {
                picture
                VStack(alignment: .leading, spacing: 2) {
                    Text(file.name).font(.subheadline.weight(.semibold)).foregroundColor(Palette.primary)
                        .lineLimit(lines).truncationMode(.middle)
                    meta
                }
                Spacer(minLength: 0)
            }
            .padding(.trailing, 12)
            // 64 pt at the default text size; taller when the text is, so nothing is cut off.
            .frame(minHeight: 64)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 12).fill(Palette.card))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .contentShape(RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .disabled(state == .loading || waiting)
        .opacity(waiting ? 0.5 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(file.name + ", " + Board.attachmentMeta(file))
        .accessibilityValue(state == .loading ? "Opening" : state == .failed ? "Could not open it" : "")
        .accessibilityHint(state == .failed ? "Tries again." : "Opens the file.")
        .onChange(of: state) { now in
            if now == .failed { UIAccessibility.post(notification: .announcement, argument: "Could not open " + file.name + ".") }
        }
    }

    // A 64 pt picture for an image or a PDF with a preview; otherwise a symbol in a 40 pt rounded square.
    @ViewBuilder private var picture: some View {
        if let thumbnail, let image = UIImage(data: thumbnail) {
            Image(uiImage: image).resizable().aspectRatio(contentMode: .fill)
                .frame(width: 64, height: 64).clipped()
        } else {
            Image(systemName: Board.fileSymbol(file)).font(.system(size: 18)).foregroundColor(Palette.avatarLetter)
                .frame(width: 40, height: 40)
                .background(RoundedRectangle(cornerRadius: 9).fill(Palette.avatarFill))
                // Centred in the thumbnail's 64 pt slot, so every card's name starts at the same place (Mona Lisa).
                .frame(width: 64, height: 64)
        }
    }

    @ViewBuilder private var meta: some View {
        switch state {
        case .loading:
            SweepDots(size: 16, scales: false, framesPerSecond: 15, stillWhenReduced: true)   // kosmos#8058 (Josh 11-05): the simple dots, at the orb's size, rate and stillness; VoiceOver hears the card's "Opening"
        case .failed:
            Text("Could not open it. Try again.").font(.caption).foregroundColor(Palette.dangerWord).lineLimit(lines)
        case .ready:
            // kosmos#9016: a file the Mac found cut short says so in the warning colour, as the board's att-bad does
            Text(Board.attachmentMeta(file)).font(.caption).foregroundColor(file.incomplete ? Palette.dangerWord : Palette.secondary).lineLimit(file.incomplete ? nil : lines)   // the warning is never cut off
        }
    }
}
