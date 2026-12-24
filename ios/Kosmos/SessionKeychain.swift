import Foundation
import Security

// The coordinator session, kept in the Keychain so the app can register or
// unregister its APNs token on a later launch before the sign-in page has loaded
// and posted it again (#718). ThisDeviceOnly: it never migrates to
// another device through a backup, and it is readable after the first unlock so a
// launch in the background can still use it.
//
// Five items: `live` is the signed-in session, `pendingUnregister` a signed-out one
// that still owes the coordinator an unregister (see PushRegistrar), `macSession`
// the Mac's session cookie for the native Agents tab (kosmos#6838, BoardClient),
// `widgetTeam` the Home Screen widget's team (kosmos#11095, WidgetSnapshot), and
// `phoneMark` this phone's mark (NewPhone, kosmos#11662).
struct SessionKeychain: SessionStore {
    static let live = SessionKeychain(account: "session")
    static let pendingUnregister = SessionKeychain(account: "pending-unregister")
    // kosmos#6838: the Mac's session for the native Agents tab (Board.SavedMacSession, as JSON). kosmos#6487: kept in
    // the keychain group the app shares with its Notification Service Extension (KosmosNotice), which uses it to ask
    // that Mac for a notification's words.
    static let macSession = SessionKeychain(account: "mac-session", shared: true)
    // kosmos#11095: the Home Screen widget's team (WidgetSnapshot), which the widget extension (KosmosWidget) reads. Never
    // a session; forgotten at a sign-out and on a fresh install, like `live` and `macSession`. kosmos-relay#1131: kept in
    // a group only the app and the widget hold (Info.plist KosmosWidgetKeychainGroup), the widget's only group.
    static let widgetTeam = SessionKeychain(account: "widget-team", place: .widget)
    /// kosmos#11662: this phone's mark (NewPhone). ThisDeviceOnly like the others, so it never comes across in a backup.
    static let phoneMark = SessionKeychain(account: "phone-mark")

    // kosmos#11095: static so the widget's reader (KosmosWidget/TeamWidgetLogic.swift, a copy) is checked against it.
    static let service = "io.kosmos.app.coordinator-session"
    private var service: String { Self.service }
    let account: String
    // Where the item is kept (groups(_:shared:widget:)): the app's own group, the shared one (kosmos#6487, Info.plist
    // KosmosSharedKeychainGroup) or the widget's (kosmos-relay#1131, KosmosWidgetKeychainGroup), from the entitlements'
    // keychain-access-groups. Nil in a build with no signing team, where the group has no team prefix, and for the
    // widget's team in a build whose Info.plist names no widget group.
    private let group: String?
    // kosmos#6487: the app's own group, "<team>.<bundle id>", where every item was kept before the shared group existed.
    // An item added with no group would now land in the shared group (the first in keychain-access-groups), so the
    // stores that are not shared name this one, and the extension never sees the Kosmos+ sign-in.
    private let ownGroup: String?

    // kosmos-relay#1131: where a store kept its item in an earlier build, if somewhere else: the widget's team, in the
    // shared group, and only when the widget's own group is usable. load() and save() delete the item there.
    private let formerGroup: String?
    private let place: Place

    enum Place { case own, shared, widget }
    // The widget reads the same key (TeamWidget.widgetGroupKey).
    static let widgetGroupKey = "KosmosWidgetKeychainGroup"

    init(account: String, shared: Bool = false) { self.init(account: account, place: shared ? .shared : .own) }

    init(account: String, place: Place) {
        self.account = account
        self.place = place
        let named = { (key: String) in Bundle.main.object(forInfoDictionaryKey: key) as? String }
        let g = Self.groups(place, shared: named("KosmosSharedKeychainGroup"), widget: named(Self.widgetGroupKey))
        group = g.group; ownGroup = g.own; formerGroup = g.former
    }

    // The groups a store uses, from what the Info.plist names (ios/LogicTests checks it): where its item is kept, the
    // app's own group, and where an earlier build kept it.
    static func groups(_ place: Place, shared named: String?, widget wnamed: String?)
        -> (group: String?, own: String?, former: String?) {
        let sharedGroup = usableGroup(named)
        let own = sharedGroup.flatMap { $0.hasSuffix(".shared") ? String($0.dropLast(".shared".count)) : nil }
        switch place {
        case .own: return (own, own, nil)
        case .shared: return (sharedGroup, own, nil)
        case .widget:
            let widget = usableGroup(wnamed)
            return (widget, own, widget == nil ? nil : sharedGroup)
        }
    }

    private var isShared: Bool { group != nil && group != ownGroup }

    // A keychain group this build can hold: "<10-character team id>.<rest>". An unsigned build expands
    // $(AppIdentifierPrefix) to nothing, so its group reads "io.kosmos.app.shared" and is not one. The extension makes
    // the same check (KosmosNotice/NoticeLogic.swift hasTeamPrefix); ios/LogicTests runs both on the same cases.
    static func usableGroup(_ named: String?) -> String? {
        guard let named else { return nil }
        let parts = named.split(separator: ".", maxSplits: 1)
        guard parts.count == 2, parts[0].count == 10, !parts[1].isEmpty,
              parts[0].unicodeScalars.allSatisfy({ ("A"..."Z").contains($0) || ("0"..."9").contains($0) })
        else { return nil }
        return named
    }

    // Without a group: matches the item in whichever group holds it (the app's own, before kosmos#6487, the shared one, or
    // the widget's, kosmos-relay#1131). held() and delete() rely on that, so a sign-out clears every copy.
    private var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    private func read(_ query: [String: Any]) -> String? { readStatus(query).text }

    private func readStatus(_ query: [String: Any]) -> (status: OSStatus, text: String?) {
        var query = query
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        guard status == errSecSuccess, let data = out as? Data else { return (status, nil) }
        return (status, String(data: data, encoding: .utf8))
    }

    // kosmos-relay#1131: whether a read of the widget's group lets the copy in the shared group go: the team was there,
    // or the group answered "not found". A locked phone, a missing entitlement or any other answer deletes nothing.
    static func dropsFormer(afterReading status: OSStatus) -> Bool {
        status == errSecSuccess || status == errSecItemNotFound
    }

    private func query(group: String?) -> [String: Any] {
        var q = baseQuery
        if let group { q[kSecAttrAccessGroup as String] = group }
        return q
    }

    func load() -> String? {
        // A store that is not shared reads its item wherever it is, as before.
        guard let group, isShared else { return read(baseQuery) }
        // kosmos-relay#1131: the widget's team is read from its own group only. A copy an earlier build kept in the shared
        // group is deleted, not moved: with nothing kept, the first read of the board writes the team where the widget
        // reads it and reloads the widget. Deleted only once the widget's group has answered (dropsFormer).
        if place == .widget {
            let (status, kept) = readStatus(query(group: group))
            if let formerGroup, Self.dropsFormer(afterReading: status),
               SecItemDelete(query(group: formerGroup) as CFDictionary) == errSecSuccess {
                NSLog("[Keychain] %@: deleted the copy an earlier build kept in the shared group", account)
            }
            return kept
        }
        // kosmos#6487: kept before the shared group existed. Moved there once, so the extension can read it: added to
        // the shared group FIRST (a different group is a different item, so it cannot collide), and only then is the
        // old one deleted, by its own group. A move that fails leaves the old item where it was, still read here.
        if let ownGroup, let older = read(query(group: ownGroup)) {
            if add(older, group: group) { SecItemDelete(query(group: ownGroup) as CFDictionary) }
            return older
        }
        return read(baseQuery)
    }

    private func add(_ session: String, group: String?) -> Bool {
        var add = baseQuery
        if let group { add[kSecAttrAccessGroup as String] = group }
        add[kSecValueData as String] = Data(session.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    // Updates the item in `group` (nil: wherever it is), or adds it there.
    private func write(_ session: String, group: String?) -> Bool {
        let update: [String: Any] = [
            kSecValueData as String: Data(session.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let status = SecItemUpdate(query(group: group) as CFDictionary, update as CFDictionary)
        if status == errSecSuccess { return true }
        guard status == errSecItemNotFound else { return false }
        return add(session, group: group)
    }

    @discardableResult
    func save(_ session: String) -> Bool {
        if write(session, group: group) {
            // kosmos-relay#1131: a copy an earlier build kept elsewhere goes too, even when this group already held one.
            if let formerGroup { SecItemDelete(query(group: formerGroup) as CFDictionary) }
            return true
        }
        // A shared group this build cannot write (its signature lacks the group: errSecMissingEntitlement, not "not
        // found") still keeps the session, where the app kept it before kosmos#6487.
        // Not the widget's team: with no group it would land in the shared group (the first listed), which the widget
        // does not hold.
        return group != nil && place != .widget && write(session, group: nil)
    }

    func delete() {
        _ = remove()
    }

    /// delete(), saying whether the item is gone afterwards: deleted, or not there to delete (kosmos#11785). A phone not
    /// unlocked since it started, or any other failure, is false.
    func remove() -> Bool {
        let status = SecItemDelete(baseQuery as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }

    /// Whether the item is there (kosmos#9471). Only the keychain's own "not found" is `absent`: a locked phone, or any other
    /// answer, is `unknown`.
    func held() -> FreshInstall.Held {
        var q = baseQuery
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        return FreshInstall.held(status: SecItemCopyMatching(q as CFDictionary, &out))
    }
}

/// kosmos#9471 (Josh 2026-11-30): iOS keeps an app's keychain items after the app is deleted, so a reinstalled app opened
/// already signed in. On the first launch after an install, the items a Sign out forgets are deleted
/// (PushNotificationManager.take). Not deleted: a signed-out session that still owes an unregister, and the sign-in device
/// key, as for a Sign out.
///
/// iOS deletes the app's preferences with the app, so a fresh install is ALL of: no flag of ours, no mark that every build
/// since 2026-10-31 leaves at each launch (Board.resetOldAgentSort), and no preferences file at all. Anything unclear reads
/// as installed before, so nobody is signed out by an update: at worst a reinstall opens signed in once more.
enum FreshInstall {
    static let key = "kosmos.installed9471"
    enum Outcome: Equatable { case existing, cleared, locked, stillThere }
    enum Held: Equatable { case present, absent, unknown }

    static func held(status: OSStatus) -> Held {
        switch status {
        case errSecSuccess: return .present
        case errSecItemNotFound: return .absent
        default: return .unknown
        }
    }

    /// `held` and `delete` act on one kept item each. Before the first unlock the keychain cannot answer and UserDefaults
    /// reads as empty: nothing is changed (`locked`). A delete that did not take (`stillThere`) sets no flag.
    static func check(_ d: UserDefaults, preferencesFile: Bool, items: [(held: () -> Held, delete: () -> Void)]) -> Outcome {
        if d.bool(forKey: key) { return .existing }
        if items.contains(where: { $0.held() == .unknown }) { return .locked }
        if preferencesFile || d.bool(forKey: Board.agentSortResetKey) { d.set(true, forKey: key); return .existing }
        items.forEach { $0.delete() }
        guard items.allSatisfy({ $0.held() == .absent }) else { return .stillThere }
        d.set(true, forKey: key)
        return .cleared
    }

    /// What this launch's run() found (kosmos#11095: the widget is told when it was .cleared). Nil before run().
    private(set) static var outcome: Outcome?

    /// The app's own check, run before anything reads the session or writes a preference. Says whether the once-a-launch
    /// marks may be written: not while locked or still there, where a mark would make the next launch read as installed.
    static func run() -> Bool {
        let got = check(.standard, preferencesFile: preferencesFileExists(),
                        items: [SessionKeychain.live, SessionKeychain.macSession, SessionKeychain.widgetTeam].map { s in (held: { s.held() }, delete: { s.delete() }) })
        NSLog("[Install] %@", String(describing: got))   // kosmos#9471: says on a device which arm ran
        outcome = got
        return got == .existing || got == .cleared
    }

    /// A sign-in on this install: whatever the first launch could not settle, this session is never taken for a leftover.
    static func signedIn(_ d: UserDefaults = .standard) {
        d.set(true, forKey: key)
        d.removeObject(forKey: NewPhone.noteKey)   // kosmos#11662: the note is answered by a sign-in
    }

    /// The app's preferences file, whose existence can be read even while its contents cannot.
    private static func preferencesFileExists() -> Bool {
        guard let id = Bundle.main.bundleIdentifier,
              let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first else { return true }
        return FileManager.default.fileExists(atPath: library.appendingPathComponent("Preferences/\(id).plist").path)
    }
}

/// kosmos#11662: a copy restored onto another phone (or an erased one) opens signed out, because every sign-in is kept
/// ThisDeviceOnly; the sign-in screen then says why. One random mark is kept twice: in the keychain (ThisDeviceOnly, so it
/// stays behind) and in UserDefaults (which a restore brings across). A mark in UserDefaults with none, or another, in
/// the keychain is a moved copy.
enum NewPhone {
    static let markKey = "kosmos.phoneMark11662"
    static let noteKey = "kosmos.newPhoneNote11662"
    static let words = "Kosmos came across from a backup, but sign-ins stay on the phone they were made on. Sign in again here, then connect to your computer again."
    enum Outcome: Equatable { case marked, same, moved, locked, unreadable, unsaved }

    /// `held` and `load` read the keychain's mark, `save` writes it.
    /// `session`: whether a sign-in is held at launch. Present: no note is set, and an old one is cleared. Unknown: nothing
    /// is decided, so the next launch decides again.
    static func check(_ d: UserDefaults, held: () -> FreshInstall.Held, load: () -> String?, save: (String) -> Bool,
                      session: FreshInstall.Held, newMark: () -> String = { UUID().uuidString }) -> Outcome {
        let h = held()
        if h == .unknown || session == .unknown { return .locked }
        if session == .present { d.removeObject(forKey: noteKey) }
        let current = h == .present ? load() : nil
        if h == .present, current == nil { return .unreadable }   // held but unreadable: left alone (plan, Known limits)
        let saved = d.string(forKey: markKey)
        if let saved, current == saved { return .same }
        // No mark in UserDefaults but one in the keychain (a reinstall, or settings that read empty): keep the keychain's.
        let mark = (saved == nil ? current : nil) ?? newMark()
        if mark != current { guard save(mark) else { return .unsaved } }
        if saved != nil, session != .present { d.set(true, forKey: noteKey) }   // before the mark, so a stop between keeps it
        d.set(mark, forKey: markKey)
        return saved == nil ? .marked : .moved
    }

    /// The app's own check, after FreshInstall.run.
    static func run() {
        let k = SessionKeychain.phoneMark
        let got = check(.standard, held: { k.held() }, load: { k.load() }, save: { k.save($0) },
                        session: SessionKeychain.live.held())
        NSLog("[NewPhone] %@", String(describing: got))
    }

    /// Whether the sign-in screen says why this phone is signed out.
    static func noteDue(_ d: UserDefaults = .standard) -> Bool { d.bool(forKey: noteKey) }

    /// A session issued on the sign-in screen answers the note at once.
    static func sessionIssued(_ d: UserDefaults = .standard) { d.removeObject(forKey: noteKey) }

    /// Whether the sign-in screen shows the note.
    static func shows(issued: String?, _ d: UserDefaults = .standard) -> Bool { issued == nil && noteDue(d) }
}
