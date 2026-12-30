import SwiftUI
import UIKit

// kosmos#11471: the iPhone's marketplace, as PigeonPete's pictures that Josh approved show it (Files, marketplace-11471-iphone):
// New agent opens on Discover with the Teams | Single agents switch under the title. Discover is one scrolling page (the
// layout's shelves, the single agents row second) and then the side's categories as list rows, with the build and import
// rows at the foot. A category is a list; a single agent has its own page with Add this agent. What each opens is the
// app's existing create screens (NewAgentView), so nothing about making an agent changes here.

/// The art the board serves for a team or a single agent (GET /market-art/<key>-<piece>.webp), read once per piece while
/// the sheet is open. A piece the layout does not name is never asked for; one that cannot be read draws the team's look.
@MainActor
final class MarketArtStore: ObservableObject {
    @Published private(set) var images: [String: UIImage] = [:]
    private var asked: Set<String> = []
    #if DEBUG
    var sample: ((String) -> UIImage?)?
    #endif

    func image(_ key: String, _ piece: String) -> UIImage? { images[key + "-" + piece] }

    func load(_ key: String, _ piece: String, layout: Market.Layout, client: BoardClient) {
        let id = key + "-" + piece
        guard !asked.contains(id) else { return }
        asked.insert(id)
        #if DEBUG
        if let sample { if let img = sample(id) { images[id] = img }; return }
        #endif
        Task {
            let got = await client.throughMac { Market.artRequest(mac: $0, key: key, piece: piece, layout: layout) }
            if let got, (200...299).contains(got.1.statusCode), let img = UIImage(data: got.0) { images[id] = img }
        }
    }
}

// Mona Lisa (m17015, m17052): a marketplace screen's title is drawn as the bar's centre item, in the ink of the page's
// own look. The bar can take the other look from what scrolls under it: at the light store's foot, run 50589315182 drew
// Palette.primary's dark half (0xf5f5f4) and run 50555274785 the system's white. So the colour is resolved from the
// page's colorScheme, read outside the toolbar, and handed to the bar as a fixed colour. MarketplaceUITests'
// assertTitleInk is the check on this. navigationTitle is kept for the back button and to name the bar.
private struct MarketBarTitle: ViewModifier {
    let title: String
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        let ink = UIColor(Palette.primary).resolvedColor(with: UITraitCollection(userInterfaceStyle: scheme == .dark ? .dark : .light))
        return content.navigationTitle(title).navigationBarTitleDisplayMode(.inline).toolbar {
            if !title.isEmpty {
                ToolbarItem(placement: .principal) {
                    Text(title).font(.headline).foregroundColor(Color(ink)).lineLimit(1)
                        .accessibilityAddTraits(.isHeader)
                }
            }
        }
    }
}

extension View {
    func marketBarTitle(_ title: String) -> some View { modifier(MarketBarTitle(title: title)) }
}

enum MarketLooks {
    // The desktop's look colours (TEAM_HEADING_TONES on a light page, the --mk-* text colours on a dark one).
    static func colour(_ name: String?) -> Color {
        switch name {
        case "blue": return Palette.pair(0x2c5aa0, 0x8fb3ea)
        case "green": return Palette.pair(0x2f7d5a, 0x79c59d)
        case "orange": return Palette.pair(0xa85600, 0xf0a04b)
        case "purple": return Palette.pair(0x6b4fa0, 0xb9a1e6)
        case "teal": return Palette.pair(0x1f7373, 0x6cc7c7)
        case "red": return Palette.pair(0xb3261e, 0xff8c82)
        case "gold": return Palette.pair(0x876812, 0xe3b341)
        case "pink": return Palette.pair(0xa3376a, 0xf095c0)
        case "indigo": return Palette.pair(0x3b4aa8, 0x9aa6f0)
        default: return Palette.pair(0x4a5563, 0xaab4c0)   // slate, and a colour this app does not know
        }
    }
    // The catalogue's 16 icon names (the desktop's MARKET_ICONS), as SF Symbols; any other name is the plain square.
    static func symbol(_ name: String?) -> String {
        switch name {
        case "megaphone": return "megaphone"
        case "people": return "person.2"
        case "coins": return "cylinder.split.1x2"
        case "compass": return "safari"
        case "gear": return "gearshape"
        case "chip": return "cpu"
        case "house": return "house"
        case "folder": return "folder"
        case "heart": return "heart"
        case "star": return "star"
        case "chart": return "chart.bar"
        case "shield": return "shield"
        case "book": return "book.closed"
        case "calendar": return "calendar"
        case "briefcase": return "briefcase"
        case "pen": return "pencil"
        default: return "square"
        }
    }
}

/// A look's icon: the symbol in its colour on a wash of the same colour.
struct MarketIcon: View {
    let look: Market.Look?
    var size: CGFloat = 32
    var body: some View {
        let tone = MarketLooks.colour(look?.colour)
        RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
            .fill(tone.opacity(0.14))
            .frame(width: size, height: size)
            .overlay(Image(systemName: MarketLooks.symbol(look?.icon)).font(.system(size: size * 0.46, weight: .regular)).foregroundColor(tone))
            .accessibilityHidden(true)
    }
}

/// An item's app icon: its own art where the layout says it has one, else its look.
struct MarketAppIcon: View {
    let item: Market.Item
    let layout: Market.Layout
    @ObservedObject var art: MarketArtStore
    let client: BoardClient
    var size: CGFloat = 64
    var body: some View {
        Group {
            if layout.art[item.key]?.icon == true, let img = art.image(item.key, "icon") {
                Image(uiImage: img).resizable().scaledToFill().frame(width: size, height: size)
                    .clipShape(RoundedRectangle(cornerRadius: size * 0.24, style: .continuous))
            } else {
                MarketIcon(look: item.look, size: size)
            }
        }
        .onAppear { if layout.art[item.key]?.icon == true { art.load(item.key, "icon", layout: layout, client: client) } }
        .accessibilityHidden(true)
    }
}

/// Discover and the side's categories: the marketplace's first screen.
struct MarketHome: View {
    @Binding var side: Market.Side
    let layout: Market.Layout
    let items: [Market.Item]
    let roles: [NewAgent.Role]
    let swarms: Bool
    @ObservedObject var art: MarketArtStore
    let client: BoardClient
    let open: (Market.Item) -> Void          // a team: its create screen; a single agent: its page
    let openCategory: (String) -> Void        // a Category.id
    let build: (NewAgent.Kind) -> Void        // Build my own (single), a team, a swarm
    let importAgent: () -> Void

    // The single agents row on Discover: the catalogue's single agents, then the ready-made roles in category order,
    // twelve at most; See all opens the Single agents side.
    private var singleRow: [Market.Item] {
        let cats = layout.singleCategories
        let roleItems = cats.flatMap { c in roles.filter { r in r.group.map { c.groups.contains($0) } ?? false }.map { Market.roleItem($0, look: c.look) } }
        return Array((items.filter { $0.kind == .single } + roleItems).prefix(12))
    }
    private var rows: [Market.Row] {
        // The Single agents side shows Discover's covers and single agents only, as the pictures do; the team shelves
        // are the Teams side's.
        // singleRow's roles go in too, so the row is kept on a board that lists no single agents of its own.
        let all = Market.discover(layout, items: items, roles: singleRow.filter { $0.kind == .role })
        let shown = side == .teams ? all : all.filter { $0.kind == "heroes" || $0.kind == "modules" }
        return shown.map { r in r.kind == "modules" ? Market.Row(id: r.id, title: r.title, note: r.note, kind: r.kind, items: singleRow) : r }
    }
    private var sections: [Market.Section] {
        side == .teams ? Market.teamSections(layout, items: items) : Market.singleSections(layout, items: items, roles: roles)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Picker(Market.Words.title, selection: $side) {
                    ForEach(Market.Side.allCases) { Text(Market.Words.side($0)).tag($0) }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("market-side")
                ForEach(rows) { row in shelf(row) }
                ForEach(sections) { s in
                    VStack(alignment: .leading, spacing: 8) {
                        header(s.title)
                        listCard(s.categories.map { c in AnyView(categoryRow(c)) })
                    }
                }
                listCard(footRows).padding(.top, 8)
            }
            .padding(16)
        }
        .background(Palette.ground.ignoresSafeArea())
        .kosmosSolidTopBar()   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar (Mona Lisa m16907)
    }

    private var footRows: [AnyView] {
        var out: [AnyView] = []
        if side == .teams {
            out.append(AnyView(footRow(Market.Words.buildTeam, id: "market-build-team") { build(.team) }))
            if swarms { out.append(AnyView(footRow(Market.Words.buildSwarm, id: "market-build-swarm") { build(.swarm) })) }
        } else {
            out.append(AnyView(footRow(Market.Words.buildAgent, id: "market-build-agent") { build(.single) }))
        }
        out.append(AnyView(footRow(Market.Words.importAgent, id: "market-import") { importAgent() }))
        return out
    }

    /// A grouped list's title sits in from the card, as Form's do; a shelf's title lines up with its covers (Mona Lisa).
    private func header(_ t: String, inset: Bool = true) -> some View {
        Text(t.uppercased()).font(.footnote).foregroundColor(Palette.secondary).padding(.leading, inset ? 16 : 0).accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder private func shelf(_ row: Market.Row) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                header(row.title, inset: false)
                Spacer()
                if row.kind == "modules" && side == .teams {
                    Button(Market.Words.seeAll) { side = .single }.font(.footnote).accessibilityIdentifier("market-see-all")
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 14) {
                    ForEach(row.items) { item in
                        Button { open(item) } label: {
                            if row.kind == "modules" { singleTile(item) } else if row.kind == "heroes" { cover(item, width: 320) } else { cover(item, width: 220) }
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("market-item-" + item.key)
                    }
                }
                .padding(.horizontal, 16)
            }
            // The row runs to the screen's edges, so a cut cover reads as more to swipe to (Mona Lisa); the first cover
            // still starts at the page margin.
            .padding(.horizontal, -16)
        }
    }

    private func subline(_ item: Market.Item) -> String {
        if item.kind == .team {
            let word = item.group.map { layout.teamWords[$0] ?? $0 }
            return [word, Market.Words.agents(item.count)].compactMap { $0 }.joined(separator: " · ")
        }
        return MarketHome.categoryName(item, layout) ?? ""
    }
    static func categoryName(_ item: Market.Item, _ layout: Market.Layout) -> String? {
        if item.kind == .single { return layout.singleCategories.first { $0.modules.contains(item.key) }?.name }
        if item.kind == .role { return layout.singleCategories.first { c in item.group.map { c.groups.contains($0) } ?? false }?.name ?? item.group }
        return item.group.map { layout.teamWords[$0] ?? $0 }
    }

    private func cover(_ item: Market.Item, width: CGFloat) -> some View {
        let hasArt = layout.art[item.key] != nil
        let piece = width >= 280 ? "hero" : "tile"
        return VStack(alignment: .leading, spacing: 6) {
            ZStack(alignment: .bottomLeading) {
                RoundedRectangle(cornerRadius: 16, style: .continuous).fill(MarketLooks.colour(item.look?.colour).opacity(0.16))
                if hasArt, let img = art.image(item.key, piece) {
                    if piece == "hero" {
                        Image(uiImage: img).resizable().scaledToFit().frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        Image(uiImage: img).resizable().scaledToFill()
                    }
                } else {
                    MarketIcon(look: item.look, size: 44).padding(14)
                }
            }
            .frame(width: width, height: width * (piece == "hero" ? Market.heroRatio : Market.tileRatio))
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Palette.separator))
            .onAppear { if hasArt { art.load(item.key, piece, layout: layout, client: client) } }
            Text(Market.name(item)).font(.headline).foregroundColor(Palette.primary).lineLimit(1)
            Text(subline(item)).font(.subheadline).foregroundColor(Palette.secondary).lineLimit(1)
        }
        .frame(width: width, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func singleTile(_ item: Market.Item) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            MarketAppIcon(item: item, layout: layout, art: art, client: client, size: 72)
            Text(Market.name(item)).font(.subheadline.weight(.semibold)).foregroundColor(Palette.primary).lineLimit(2)
            Text(subline(item)).font(.footnote).foregroundColor(Palette.secondary).lineLimit(1)
        }
        .frame(width: 96, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func categoryRow(_ c: Market.Category) -> some View {
        Button { openCategory(c.id) } label: {
            HStack(spacing: 14) {
                MarketIcon(look: c.look, size: 30)
                Text(c.name).foregroundColor(Palette.primary)
                Spacer()
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundColor(Palette.tertiary)
            }
            .padding(.vertical, 11).padding(.horizontal, 14)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("market-category-" + c.name)
    }

    private func footRow(_ title: String, id: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).foregroundColor(Palette.built).frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 13).padding(.horizontal, 14).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(id)
    }
}

/// A list of rows in one rounded card, separated by hairlines from the text's edge, as an inset grouped list draws them.
func listCard(_ rows: [AnyView]) -> some View {
    VStack(spacing: 0) {
        ForEach(rows.indices, id: \.self) { i in
            rows[i]
            if i < rows.count - 1 { Rectangle().fill(Palette.separator).frame(height: 0.5).padding(.leading, 14) }
        }
    }
    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Palette.card))
}

/// One category: its agents (or teams) as a list, each with its icon, name and one line.
struct MarketCategoryView: View {
    let category: Market.Category
    let layout: Market.Layout
    @ObservedObject var art: MarketArtStore
    let client: BoardClient
    let open: (Market.Item) -> Void

    var body: some View {
        ScrollView {
            listCard(category.items.map { item in
                AnyView(Button { open(item) } label: {
                    HStack(spacing: 14) {
                        MarketAppIcon(item: item, layout: layout, art: art, client: client, size: 52)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(Market.name(item)).foregroundColor(Palette.primary)
                            if !item.blurb.isEmpty { Text(item.blurb).font(.subheadline).foregroundColor(Palette.secondary) }
                        }
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundColor(Palette.tertiary)
                    }
                    .padding(.vertical, 10).padding(.horizontal, 14).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("market-item-" + item.key))
            })
            .padding(16)
        }
        .background(Palette.ground.ignoresSafeArea())
        .marketBarTitle(category.name)
        .kosmosSolidTopBar()   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar (Mona Lisa m16907)
    }
}

/// One single agent's own page: what it does, its limit, how it starts, and Add this agent.
struct MarketAgentView: View {
    let item: Market.Item
    let start: String?            // how it starts: a role's firstAction, when it has one
    let layout: Market.Layout
    @ObservedObject var art: MarketArtStore
    let client: BoardClient
    let add: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(alignment: .top, spacing: 16) {
                    MarketAppIcon(item: item, layout: layout, art: art, client: client, size: 96)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(Market.name(item)).font(.title2.weight(.bold)).foregroundColor(Palette.primary).accessibilityAddTraits(.isHeader)
                        Text(by).font(.subheadline).foregroundColor(Palette.secondary)
                        if !item.blurb.isEmpty { Text(item.blurb).foregroundColor(Palette.primary) }
                    }
                }
                if item.plus {
                    Text(Market.Words.plus).font(.footnote.weight(.semibold)).foregroundColor(Palette.secondary)
                        .accessibilityIdentifier("market-plus")
                }
                // Mona Lisa (m16854): Add skips the old role screen, so a role's limit is said here, before Add.
                if let caution = item.caution {
                    Text(caution).font(.subheadline).foregroundColor(Palette.askedWord).accessibilityIdentifier("market-caution")
                }
                // Mona Lisa (m16898): the app's own main button, the card colour on ink, as Turn on notifications and
                // Sign in again (16 to 1 in dark; a white label on the light blue was 2.6 to 1, kosmos#11550).
                Button(action: add) {
                    Text(Market.Words.add).font(.headline).foregroundColor(Palette.card).frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).controlSize(.large).tint(Palette.primary)
                .accessibilityIdentifier("market-add")
                if let start, !NewProject.trimmed(start).isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(Market.Words.howItStarts.uppercased()).font(.footnote).foregroundColor(Palette.secondary).padding(.leading, 16)
                        Text(start).foregroundColor(Palette.primary).frame(maxWidth: .infinity, alignment: .leading).padding(16)
                            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Palette.card))
                    }
                }
            }
            .padding(16)
        }
        .background(Palette.ground.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .kosmosSolidTopBar()   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar (Mona Lisa m16907)
    }

    private var by: String {
        // Mona Lisa: not "Single agent" too; the person came from that side, and it wrapped onto a line starting with a dot.
        (["Made by Kosmos"] + [MarketHome.categoryName(item, layout)].compactMap { $0 }).joined(separator: " · ")
    }
}

/// Import existing agent: the agent files the board found on its computer, each with Add to Kosmos. Adding one reads it
/// on the board and opens Set up your agent filled from it; nothing is made until the person presses Create there.
struct MarketImportView: View {
    let client: BoardClient
    let imported: (Market.Imported) -> Bool     // false: this board cannot take an import (no Describe it yourself)
    @State private var scan = Market.Scan()
    @State private var tries = 0                  // Try again, pressed: the one search starts over
    @State private var busy: String?
    @State private var said: [String: String] = [:]

    var body: some View {
        List {
            Section {
                Text(Market.Words.importHint).font(.subheadline).foregroundColor(Palette.secondary)
                    .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 4, trailing: 4))
            }
            Section {
                if let found = scan.found {
                    if found.isEmpty && scan.complete && !scan.bounds.noFolders { Text(Market.Words.importNone).foregroundColor(Palette.secondary) }
                    ForEach(found) { f in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(f.name ?? Market.Words.noName).foregroundColor(Palette.primary)
                                Spacer()
                                Button(Market.Words.addToKosmos) { Task { await add(f) } }
                                    .buttonStyle(.borderless).foregroundColor(Palette.built)
                                    .disabled(busy != nil)
                                    .accessibilityLabel(Market.Words.addToKosmos + ", " + (f.name ?? Market.Words.noName))
                            }
                            if let s = said[f.file] { Text(s).font(.footnote).foregroundColor(Palette.dangerWord) }
                        }
                    }
                    if scan.looking { HStack { Spacer(); SweepDots(label: "Loading", scales: false); Spacer() } }
                    if scan.bounds.more { Text(Market.Words.scanMore).font(.footnote).foregroundColor(Palette.secondary) }
                    if scan.bounds.noFolders {
                        HStack { Text(Market.Words.scanNoFolders).font(.footnote).foregroundColor(Palette.secondary)
                            if scan.failed { Spacer(); Button(Market.Words.tryAgain) { tries += 1 }.buttonStyle(.borderless).fixedSize() } }
                    }
                } else if scan.failed {
                    HStack { Text(Market.Words.scanFailed).foregroundColor(Palette.secondary); Spacer()
                        Button(Market.Words.tryAgain) { tries += 1 }.fixedSize() }
                } else {
                    HStack { Spacer(); SweepDots(label: "Loading", scales: false); Spacer() }
                }
            }
        }
        .marketBarTitle(Market.Words.importTitle)
        .kosmosSolidTopBar()   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar (Mona Lisa m16907)
        // A scan cut short (the screen left while it was still finding files) is asked again on the way back.
        // One search at a time, and it ends with the screen: Try again restarts this task, not a second one beside it.
        .task(id: tries) { if !scan.complete { await look() } }
    }

    #if DEBUG
    /// kosmos#11584 design shots: KOSMOS_SAMPLE_IMPORT=1 answers the scan and the read with one sample file, through
    /// the same parsers, as there is no board on the simulator. Its provider is OpenAI, so a test can see the file's
    /// pick arrive on Set up and leave again when a team is chosen instead.
    static let sampleImport = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_IMPORT"] == "1"
    /// kosmos#11585: KOSMOS_SAMPLE_IMPORT=scanning answers every ask with a scan still running and nothing found, through
    /// the real search and its real waits, so a UI test can see the screen end in a sentence and Try again, not in Loading.
    static let sampleStillScanning = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_IMPORT"] == "scanning"
    static let sampleScanning = #"{"scanning":true,"importable":[]}"#
    static let sampleScan = #"{"ok":true,"importable":[{"file":"/s/agents/ledger-helper.md","name":"Ledger Helper"}]}"#
    static let sampleFile = #"{"ok":true,"name":"Ledger Helper","displayName":"Ledger Helper","provider":"openai","instructions":"You are **Ledger Helper**. You match each payment to its invoice and list what does not match."}"#
    #endif

    private func look() async {
        #if DEBUG
        if Self.sampleImport { _ = scan.take(Data(Self.sampleScan.utf8)); return }
        #endif
        await Market.search(from: scan, ask: {
            #if DEBUG
            if Self.sampleStillScanning { return Data(Self.sampleScanning.utf8) }
            #endif
            guard let got = await client.throughMac({ Market.scanRequest(mac: $0) }), (200...299).contains(got.1.statusCode) else { return nil }
            return got.0
        }, sleep: { try? await Task.sleep(nanoseconds: $0) }, show: { scan = $0 })
    }

    private func add(_ f: Market.Found) async {
        busy = f.file
        defer { busy = nil }
        said[f.file] = nil
        let got: (Data, HTTPURLResponse)?
        #if DEBUG
        if Self.sampleImport {
            got = HTTPURLResponse(url: URL(string: "http://sample")!, statusCode: 200, httpVersion: nil, headerFields: nil)
                .map { (Data(Self.sampleFile.utf8), $0) }
        } else {
            got = await client.throughMac { Market.importFileRequest(mac: $0, file: f.file) }
        }
        #else
        got = await client.throughMac { Market.importFileRequest(mac: $0, file: f.file) }
        #endif
        guard let got, let answer = Market.parseImported(got.0) else { said[f.file] = Market.Words.fileUnread; return }
        switch answer {
        case .success(let a): if !imported(a) { said[f.file] = Market.Words.cannotOpen }
        case .failure(let r): said[f.file] = r.because
        }
    }
}
