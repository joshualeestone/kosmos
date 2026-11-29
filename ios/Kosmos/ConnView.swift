import SwiftUI

// kosmos#8959 slice D2b1: the computer's Connections, native and read only (the board's Settings > Connections): one
// row per service in the board's order, its name and what is SAVED on the computer, and one footer saying connecting,
// checking and removing are on the computer. It reads GET /api/connections/held (the disk only), never the live sweep,
// which bills the person's search quota: on open and on a pull only. The logic is ConnLogic.swift; the UI test drives
// only the sample build's path.
struct ConnView: View {
    let mac: Settings.Mac?
    var sample = false
    var finding = false
    var signedOut = false

    private enum Load: Equatable { case reading, got([Conn.Service]), failed(String) }

    @State private var load: Load = .reading
    // Bumped by every read, so an older answer never paints over a newer one; and the computer the list came from,
    // so another computer starts the screen over.
    @State private var generation = 0
    @State private var shownURL: URL?
    // D2b2: the key being typed for one service (one at a time), the save in flight, and what the last save said. The
    // key lives only in this field: never shown, never kept, cleared after every save.
    @State private var keyFor: String?
    @State private var key = ""
    @State private var saving: String?
    // Review 2: which save is in flight, so a late answer from an earlier one (another computer) can never end it.
    @State private var saveToken = UUID()
    @State private var said: (name: String, text: String, ok: Bool)?

    var body: some View {
        List {
            if mac == nil && !sample {
                Section {
                    if finding {
                        HStack(spacing: 10) {
                            SweepDots(scales: false)
                            Text("Reaching your computer…").font(.footnote).foregroundColor(Palette.secondary)
                        }
                    } else {
                        Text(signedOut ? "Sign in to Kosmos+ first, then your computer's settings show here."
                             : "Open the Agents tab to connect to your computer, then its settings show here.")
                            .font(.subheadline).foregroundColor(Palette.secondary)
                    }
                }
            } else if sample || shownURL == mac?.url {
                accountSections
            } else {
                // Review 2: for the frame between a computer switch and .task starting over, never the old computer's rows.
                Section { Text(Conn.Words.reading).font(.subheadline).foregroundColor(Palette.secondary) }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Palette.ground.ignoresSafeArea())
        .navigationTitle(Conn.Words.title)
        .navigationBarTitleDisplayMode(.inline)
        .dotsRefresh { await read() }
        .task(id: mac?.url) {
            if shownURL != mac?.url {
                shownURL = mac?.url
                load = .reading
                keyFor = nil; key = ""; said = nil; saving = nil; saveToken = UUID()   // review 1 and 2: a save to the old computer holds nothing here
                generation += 1
            }
            await read()
        }
    }

    @ViewBuilder private var accountSections: some View {
        switch load {
        case .reading:
            Section {
                Text(Conn.Words.reading).font(.subheadline).foregroundColor(Palette.secondary)
            }
        case .failed(let why):
            Section {
                Text(why).font(.subheadline).foregroundColor(Palette.secondary)
            } footer: { footer }
        case .got(let rows) where rows.isEmpty:
            Section {
                Text(Conn.Words.empty).font(.subheadline).foregroundColor(Palette.secondary)
            } footer: { footer }
        case .got(let rows):
            Section {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, s in serviceRow(s) }
            } footer: { footer }
        }
    }

    private var footer: some View {
        Text(Conn.Words.footer).font(.footnote).foregroundColor(Palette.secondary)
    }

    private func serviceRow(_ s: Conn.Service) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 4) {
                Text(s.name).foregroundColor(Palette.primary)
                Text(s.line).font(.footnote).foregroundColor(Palette.secondary)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(s.name + ", " + s.line)
            .accessibilityIdentifier("conn-service")
            if s.takesKey { keyArea(s) }
        }
        .padding(.vertical, 2)
    }

    // D2b2: a token service's key, pasted natively. The server checks it once with the service, then saves it.
    @ViewBuilder private func keyArea(_ s: Conn.Service) -> some View {
        if keyFor == s.name {
            SecureField(Conn.SaveWords.field, text: $key)
                /* Review 1 and 3: never a saved password. With no content type iOS still offers the app's own Kosmos+
                   passwords (its webcredentials domain), so the field says what it is: a one-time code, which iOS does
                   not fill from the Passwords store. Weakest premise: only a real phone shows what iOS offers; the
                   TestFlight check on the card looks at this too. */
                .textContentType(.oneTimeCode)
                .accessibilityLabel("The key for " + s.name)
                .autocorrectionDisabled(true)
                .textInputAutocapitalization(.never)
                .disabled(saving != nil)
                .accessibilityIdentifier("conn-key-field")
            HStack(spacing: 16) {
                Button(saving == s.name ? Conn.SaveWords.saving : "Save") { Task { await save(s) } }
                    .disabled(saving != nil || key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .accessibilityLabel(saving == s.name ? Conn.SaveWords.saving : "Save the key for " + s.name)
                    .accessibilityIdentifier("conn-key-save")
                Button("Cancel") { keyFor = nil; key = "" }
                    .disabled(saving != nil)
                    .accessibilityLabel("Cancel the key for " + s.name)
            }
            .buttonStyle(.borderless)
            .font(.subheadline)
        } else {
            Button(s.state == .saved ? "Replace the key" : "Add a key") { keyFor = s.name; key = ""; said = nil }
                .buttonStyle(.borderless)
                .font(.subheadline)
                .disabled(saving != nil)
                // Review 2: each row's button says which service it is for, so VoiceOver's list of them is not a column of twins.
                .accessibilityLabel((s.state == .saved ? "Replace the key for " : "Add a key for ") + s.name)
                .accessibilityIdentifier("conn-key-open")
        }
        if let said, said.name == s.name {
            Text(said.text).font(.footnote).foregroundColor(said.ok ? Palette.secondary : Palette.dangerWord)
                .accessibilityIdentifier("conn-key-said")
        }
    }

    @MainActor private func save(_ s: Conn.Service) async {
        guard saving == nil, let slug = s.slug else { return }
        // Review 3: a save outlives the screen (going back and coming in again must not send a second key while the
        // first is still being checked), so the in-flight saves are kept outside the view, per computer and service.
        let flight = (mac?.url.absoluteString ?? "") + " " + slug
        if Conn.inFlight.contains(flight) {
            said = (s.name, Conn.SaveWords.stillChecking, false)
            return
        }
        if sample {
            key = ""; said = (s.name, Conn.SaveWords.saved, true); keyFor = nil
            return
        }
        guard let mac, mac.url == shownURL, let request = Conn.saveRequest(mac, slug: slug, token: key) else {
            said = (s.name, Conn.SaveWords.failed, false)   // review 1: never a silent press
            return
        }
        key = ""   // the key leaves the field as it is sent (review 1: only once it really is)
        saving = s.name
        Conn.inFlight.insert(flight)
        defer { Conn.inFlight.remove(flight) }   // every exit, a cancelled or thrown request included
        let token = UUID()
        saveToken = token
        let sentTo = mac.url
        let answer = try? await Self.http.data(for: request)
        // Review 4: the server has answered, so the key is no longer "being checked", even while the list re-reads.
        Conn.inFlight.remove(flight)
        // Review 2: only this save may end itself. A computer switch has already reset the screen, and a newer save on
        // the new computer must keep its own "saving". Review 4: back on the same computer, the list still shows the receipt.
        guard saveToken == token, self.mac?.url == sentTo else {
            if self.mac?.url == sentTo { await read() }
            return
        }
        saving = nil
        let status = (answer?.1 as? HTTPURLResponse)?.statusCode ?? 0
        switch Conn.saved(status: status, data: answer?.0 ?? Data()) {
        case .saved(let text): said = (s.name, text, true); keyFor = nil
        case .refused(let text): said = (s.name, text, false)
        }
        // Review 2: the field may have gone and focus with it, so the result is said aloud too.
        if let said { UIAccessibility.post(notification: .announcement, argument: said.text) }
        await read()   // the list is the receipt: it says what is saved now
    }

    // MARK: Reading

    private static let http = URLSession(configuration: .ephemeral, delegate: ConnRefuseRedirects(), delegateQueue: nil)

    @MainActor private func read() async {
        await Task.yield()
        if sample {
            if case .got = load {} else if case .got(let s) = Conn.read(status: 200, data: Data(Conn.sampleList.utf8)) { load = .got(s) }
            return
        }
        guard let mac, mac.url == shownURL else { return }
        generation += 1
        let started = generation
        if case .got = load {} else { load = .reading }
        let answer = try? await Self.http.data(for: Conn.request(mac))
        guard started == generation else { return }
        if Task.isCancelled {
            if case .reading = load { load = .failed(Conn.Words.failed) }
            return
        }
        let status = (answer?.1 as? HTTPURLResponse)?.statusCode ?? 0
        switch Conn.read(status: status, data: answer?.0 ?? Data()) {
        case .got(let rows): load = .got(rows)
        case .failed(let why): load = .failed(why)
        }
    }
}

private final class ConnRefuseRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
