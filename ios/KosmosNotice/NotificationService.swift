import Foundation
import Intents
import Security
import UserNotifications

// kosmos#6487: shows a phone notification as a message from the agent, with its picture and what it actually said,
// the way a chat app does. The words and the picture come from the person's own computer (NoticeLogic.swift), never
// from the push. Anything that does not work out in time leaves the notice exactly as it came.
final class NotificationService: UNNotificationServiceExtension {
    private let lock = NSLock()
    private var handler: ((UNNotificationContent) -> Void)?
    private var original: UNNotificationContent?
    // The words, as soon as they are in: what the time limit shows if the picture is still on its way.
    private var wordsOnly: UNNotificationContent?
    private var work: Task<Void, Never>?
    // kosmos#9745: the icon's number, once the computer has said it (only a notice with words to ask for asks, so a
    // "has work ready" notice leaves the icon as it is): whichever notice is finally shown carries it.
    private var badge: Int?
    // kosmos#11088: the push being asked about (its id and its computer), so iOS's time limit can be recorded as why it
    // showed plain.
    private var asking: (id: String, address: String)?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        // kosmos#7017 review 4: whatever Allow and Deny a push arrived with is cleared first, on every path this extension
        // takes (the time limit's and a failed fetch's too). iOS runs it only for a push marked mutable-content, so this
        // is defence in depth: what protects a press is the app's live check of `asked` and the fingerprint.
        let arrived = Self.withoutPermission(request.content)
        lock.lock()
        handler = contentHandler
        original = arrived
        lock.unlock()
        let info = arrived.userInfo
        let stored = Self.keptMacSession()
        // kosmos#11088: a push the phone cannot ask about is kept on the phone with why, for the next ask to carry.
        if let why = PhoneNotice.whyNoRequest(userInfo: info, stored: stored) { Self.keepMissed(info: info, why: why) }
        guard PhoneNotice.wordsRequest(userInfo: info, stored: stored) != nil,
              let id = info["id"] as? String, let address = info["address"] as? String else {
            // kosmos#7345: no words to ask for (a "ready"): the notice as it came, with its agent's picture when the push
            // names one.
            guard let picture = PhoneNotice.pictureOnlyRequest(userInfo: info, stored: stored) else { finish(arrived); return }
            let task = Task { [weak self] in
                let shown = await Self.pictureOnlyContent(original: arrived, picture: picture, info: info)
                self?.finish(shown ?? arrived)
            }
            lock.lock()
            work = task
            lock.unlock()
            return
        }
        lock.lock()
        asking = (id, address)
        lock.unlock()
        let task = Task { [weak self] in
            let shown = await Self.messageContent(original: arrived, info: info, stored: stored, badgeSaid: { n in
                guard let self else { return }
                self.lock.lock()
                self.badge = n
                self.lock.unlock()
            }) { words in
                guard let self else { return }
                self.lock.lock()
                self.wordsOnly = words
                self.lock.unlock()
            }
            // Asked and settled: from here the time limit has nothing to keep.
            self?.settled()
            self?.finish(shown ?? arrived)
        }
        lock.lock()
        work = task
        lock.unlock()
    }

    // The notice without any Allow and Deny it arrived with: the permission category and the press data removed.
    static func withoutPermission(_ content: UNNotificationContent) -> UNNotificationContent {
        guard PhoneNotice.carriesPermission(category: content.categoryIdentifier, userInfo: content.userInfo),
              let copy = content.mutableCopy() as? UNMutableNotificationContent else { return content }
        copy.categoryIdentifier = PhoneNotice.cleanedCategory(content.categoryIdentifier)
        copy.userInfo = PhoneNotice.cleanedInfo(content.userInfo)
        return copy
    }

    // iOS is about to give up on this extension: show the words if they are in, else the notice as it came.
    override func serviceExtensionTimeWillExpire() {
        lock.lock()
        let kept = wordsOnly ?? original
        let task = work
        let missed = wordsOnly == nil && handler != nil ? asking : nil
        lock.unlock()
        task?.cancel()
        if let kept { finish(kept) }
        // kosmos#11088: the words never came in time: kept, so the next ask says so. After the notice is handed over,
        // so a slow keychain cannot cost the notice itself.
        if let missed { Self.keepMissed(id: missed.id, address: missed.address, why: .outOfTime, replacing: false) }
    }

    private func settled() {
        lock.lock()
        asking = nil
        lock.unlock()
    }

    // Hands iOS one content, once: whichever of the answer and the time limit comes first. kosmos#7345: with the Mac's
    // bubble pop in place of the sound it came with (a silent notice stays silent).
    private func finish(_ content: UNNotificationContent) {
        lock.lock()
        let h = handler
        handler = nil
        let n = badge
        lock.unlock()
        h?(Self.withBadge(Self.withPop(content), n))
    }

    // kosmos#9745: the notice with the app icon's number the computer gave (iOS shows it only when the person allows
    // badges for Kosmos). nil leaves the icon as it is.
    static func withBadge(_ content: UNNotificationContent, _ n: Int?) -> UNNotificationContent {
        guard let n, let copy = content.mutableCopy() as? UNMutableNotificationContent else { return content }
        copy.badge = NSNumber(value: n)
        return copy
    }

    static func withPop(_ content: UNNotificationContent) -> UNNotificationContent {
        guard content.sound != nil, let copy = content.mutableCopy() as? UNMutableNotificationContent else { return content }
        copy.sound = UNNotificationSound(named: UNNotificationSoundName(PhoneNotice.soundName))
        return copy
    }

    // kosmos#7345: a notice with no words to ask for, shown as it came, with its agent's picture attached.
    static func pictureOnlyContent(original: UNNotificationContent, picture: URLRequest, info: [AnyHashable: Any]) async -> UNNotificationContent? {
        guard let session = info["session"] as? String,
              case let .answer(pd, ph) = await fetch(picture, within: 20, maxBytes: PhoneNotice.maxPictureBytes),
              let data = PhoneNotice.pictureData(status: ph.statusCode, contentType: ph.value(forHTTPHeaderField: "Content-Type"), data: pd),
              let shown = PhoneNotice.attachable(data, contentType: ph.value(forHTTPHeaderField: "Content-Type")),
              !Task.isCancelled,
              let content = original.mutableCopy() as? UNMutableNotificationContent
        else { return nil }
        // Review 1: the push names the session but not the agent's shown name (kosmos-relay apns.rs sends kind, id, address and
        // session), and message style would title the notice with the session. So the picture rides as an attachment and
        // the notice keeps its own words, which already name the agent ("Irma has work ready for you").
        return await decorated(content, picture: shown, agent: session, session: session, conversation: session, messageStyle: false)
    }

    // The app's kept session for its computer (SessionKeychain.macSession), from the keychain group the two share.
    static func keptMacSession() -> String? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: PhoneNotice.sharedGroupKey) as? String,
              PhoneNotice.hasTeamPrefix(group) else { return nil }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: PhoneNotice.keychainService,
            kSecAttrAccount as String: PhoneNotice.keychainAccount,
            kSecAttrAccessGroup as String: group,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    // kosmos#11088: the kept list of pushes the phone could not ask about (PhoneNotice.Missed), in the shared keychain
    // group under its own account. One read-change-write at a time in this process.
    private static let missedLock = NSLock()

    private static func missedItem() -> [String: Any]? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: PhoneNotice.sharedGroupKey) as? String,
              PhoneNotice.hasTeamPrefix(group) else { return nil }
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: PhoneNotice.keychainService,
            kSecAttrAccount as String: PhoneNotice.missedAccount,
            kSecAttrAccessGroup as String: group,
        ]
    }

    // The kept record, `read: false` when the keychain could not be read (then nothing is written over it).
    static func keptMissed() -> (read: Bool, value: String?) {
        guard var query = missedItem() else { return (false, nil) }
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        if status == errSecItemNotFound { return (true, nil) }
        guard status == errSecSuccess, let data = out as? Data, let text = String(data: data, encoding: .utf8) else { return (false, nil) }
        return (true, text)
    }

    // Best effort: a keychain that cannot be written loses the record, never the notice.
    private static func writeMissed(_ value: String?) {
        guard let item = missedItem() else { return }
        guard let value else { SecItemDelete(item as CFDictionary); return }
        let update: [String: Any] = [
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let status = SecItemUpdate(item as CFDictionary, update as CFDictionary)
        guard status == errSecItemNotFound else { return }
        var add = item
        add.merge(update) { _, new in new }
        SecItemAdd(add as CFDictionary, nil)
    }

    // In this process only: two extension processes writing at once can lose one entry, which costs a log line.
    static func keepMissed(id: String, address: String, why: PhoneNotice.MissedWhy, code: Int? = nil, replacing: Bool = true) {
        missedLock.lock()
        defer { missedLock.unlock() }
        let kept = keptMissed()
        guard kept.read else { return }
        writeMissed(PhoneNotice.missedAdding(PhoneNotice.Missed(id: id, why: why.rawValue, code: code, address: address), to: kept.value,
                                             replacing: replacing))
    }

    static func keepMissed(info: [AnyHashable: Any], why: PhoneNotice.MissedWhy) {
        guard let id = info["id"] as? String, let address = info["address"] as? String else { return }
        keepMissed(id: id, address: address, why: why)
    }

    static func forgetMissed(ids: [String]) {
        missedLock.lock()
        defer { missedLock.unlock() }
        let kept = keptMissed()
        guard kept.read else { return }
        writeMissed(PhoneNotice.missedRemoving(ids: ids, from: kept.value))
    }

    // What one fetch came back with. kosmos#11088: no answer at all (with the URL error's code) is told apart from an
    // answer, since only no answer is worth another try.
    enum Fetched {
        case answer(Data, HTTPURLResponse)
        case noAnswer(Int?)
        case tooBig
    }

    // `within`: the whole fetch's limit in seconds (a request's own timeout restarts on every piece that arrives).
    // `maxBytes`: an answer longer than this is dropped as it streams, never held whole (the extension's memory is small).
    private static func fetch(_ r: URLRequest, within: TimeInterval, maxBytes: Int) async -> Fetched {
        // No redirect is followed, as in the app (BoardClient+App.swift NoRedirects): the request carries the computer's
        // session cookie, which must never go to another host. A redirect is then a 3xx, and the notice shows as it came.
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForResource = within
        let session = URLSession(configuration: config, delegate: NoticeNoRedirects(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        let bytes: URLSession.AsyncBytes
        let response: URLResponse
        do { (bytes, response) = try await session.bytes(for: r) } catch { return .noAnswer((error as? URLError)?.code.rawValue) }
        guard let http = response as? HTTPURLResponse else { return .noAnswer(nil) }
        guard http.expectedContentLength <= Int64(maxBytes) else { return .tooBig }
        var data = Data()
        do {
            for try await byte in bytes {
                data.append(byte)
                if data.count > maxBytes { return .tooBig }
            }
        } catch { return .noAnswer((error as? URLError)?.code.rawValue) }
        return .answer(data, http)
    }

    // The notice as a message from the agent, or nil to show it as it came.
    static func messageContent(original: UNNotificationContent, info: [AnyHashable: Any], stored: String?,
                               badgeSaid: (Int) -> Void = { _ in },
                               wordsReady: (UNNotificationContent) -> Void) async -> UNNotificationContent? {
        guard let id = info["id"] as? String, let address = info["address"] as? String else { return nil }
        // kosmos#11088: what this phone could not ask this computer about before, carried on every try of this ask.
        let carried = PhoneNotice.missedQuery(keptMissed().value, forAddress: address)
        // iOS gives the extension about 30 seconds: the words get most of it (PhoneNotice.wordsBudget, over at most three
        // tries when a try gets no answer at all), the picture what is left after them.
        let started = Date()
        var attempt = 1
        var within = PhoneNotice.firstTry
        var answered: (Data, HTTPURLResponse)?
        while answered == nil {
            guard let ask = PhoneNotice.wordsRequest(userInfo: info, stored: stored, attempt: attempt, missed: carried?.value) else { return nil }
            let got = await fetch(ask, within: within, maxBytes: PhoneNotice.maxAnswerBytes)
            // Cancelled: iOS's time limit, which records it as out-of-time itself.
            if Task.isCancelled { return nil }
            switch got {
            case .answer(let data, let http):
                // A gateway error on the way (the tunnel reconnecting) is tried again like no answer; the board's own
                // answers never are.
                guard PhoneNotice.worthRetrying(status: http.statusCode, contentType: http.value(forHTTPHeaderField: "Content-Type")),
                      let next = PhoneNotice.nextTry(after: attempt, elapsed: Date().timeIntervalSince(started)) else {
                    answered = (data, http)
                    break
                }
                try? await Task.sleep(nanoseconds: UInt64(next.wait * 1_000_000_000))
                if Task.isCancelled { return nil }
                attempt += 1
                within = next.within
            case .tooBig:
                keepMissed(id: id, address: address, why: .tooBig)
                return nil
            case .noAnswer(let code):
                guard let next = PhoneNotice.nextTry(after: attempt, elapsed: Date().timeIntervalSince(started)) else {
                    keepMissed(id: id, address: address, why: .noAnswer, code: code)
                    return nil
                }
                try? await Task.sleep(nanoseconds: UInt64(next.wait * 1_000_000_000))
                if Task.isCancelled { return nil }
                attempt += 1
                within = next.within
            }
        }
        guard let (data, http) = answered else { return nil }
        let type = http.value(forHTTPHeaderField: "Content-Type")
        // The board logged this ask and what it carried, so those entries can go; an answer from anything else is kept.
        if PhoneNotice.boardAnswered(status: http.statusCode, contentType: type) {
            if let carried, PhoneNotice.boardReadMissed(data, count: carried.ids.count) { forgetMissed(ids: carried.ids) }
        } else {
            keepMissed(id: id, address: address, why: .status, code: http.statusCode)
        }
        // kosmos#9745: the icon's number, from any answer that says one, before the words are checked.
        if let n = PhoneNotice.badge(status: http.statusCode, contentType: type, data: data) { badgeSaid(n) }
        guard let words = PhoneNotice.words(status: http.statusCode, contentType: type, data: data, userInfo: info) else {
            // The board answered with words, and they could not be used (another agent than the push named, or unreadable).
            if http.statusCode == 200 && PhoneNotice.boardAnswered(status: 200, contentType: type) { keepMissed(id: id, address: address, why: .unreadable) }
            return nil
        }
        guard !Task.isCancelled, let content = original.mutableCopy() as? UNMutableNotificationContent else { return nil }
        // What the notice already said stays above the words: "Irma needs you" and, when it named one, "in Spring catalogue".
        content.subtitle = original.body.isEmpty ? original.title : "\(original.title), \(original.body)"
        content.title = words.agent
        content.body = words.text
        // kosmos#7017: Reply, only on an agent's own reply to the person, whose words came from the computer (so Reply
        // can reach it). Never on a needs-you: a question's or a permission prompt's answer belongs in the chat (or, for
        // a permission, its own Allow and Deny), and typed words there could answer a menu the person cannot see.
        if PhoneNotice.offersReply(words) { content.categoryIdentifier = PhoneNotice.replyCategory }
        // kosmos#7032: a room post names its room, so a tap opens that room in the app's Projects tab.
        content.userInfo = PhoneNotice.withRoom(words, userInfo: content.userInfo)
        // kosmos#7017 part 2: Allow and Deny, only when the computer sent them for a permission prompt still up. The
        // app presses with what rides here, after checking the request is still the one on screen.
        if let permission = PhoneNotice.offeredPermission(words) {
            content.categoryIdentifier = PhoneNotice.permissionCategory
            // The request itself, not the hook's "needs your permission to use Bash": what Allow would allow.
            content.body = permission.shown
            var info = content.userInfo
            info[PhoneNotice.permissionInfoKey] = PhoneNotice.permissionInfo(permission)
            content.userInfo = info
        }
        // The words are in: from here the time limit shows them, however long the picture takes.
        if let ready = content.copy() as? UNNotificationContent { wordsReady(ready) }

        // The picture, as a small PNG or JPEG iOS can show (never a full decode of a huge one: the extension's memory is small).
        var shown: (Data, String)?
        if let r = PhoneNotice.pictureRequest(words, userInfo: info, stored: stored), case let .answer(pd, ph) = await fetch(r, within: 8, maxBytes: PhoneNotice.maxPictureBytes),
           let picture = PhoneNotice.pictureData(status: ph.statusCode, contentType: ph.value(forHTTPHeaderField: "Content-Type"), data: pd) {
            shown = PhoneNotice.attachable(picture, contentType: ph.value(forHTTPHeaderField: "Content-Type"))
        }
        return await decorated(content, picture: shown, agent: words.agent, session: words.session, conversation: PhoneNotice.conversation(words))
    }

    // The agent's picture on a notice: as an attachment, or (message style) as a message from the agent, the way a chat
    // app's notices look. Shared by a notice with words and one without (kosmos#7345).
    static func decorated(_ content: UNMutableNotificationContent, picture shown: (Data, String)?, agent: String, session: String,
                          conversation: String, messageStyle: Bool = true) async -> UNNotificationContent {
        guard messageStyle, Bundle.main.object(forInfoDictionaryKey: PhoneNotice.messageStyleKey) as? Bool == true else {
            // Message style off: the picture rides as the notice's attachment.
            if let (bytes, ext) = shown {
                let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "." + ext)
                if (try? bytes.write(to: file)) != nil,
                   let attachment = try? UNNotificationAttachment(identifier: "agent", url: file, options: nil) {
                    content.attachments = [attachment]
                }
            }
            return content
        }

        // A message from a person: iOS then shows the agent's picture and name the way a chat app's notices look.
        let image = shown.map { INImage(imageData: $0.0) }
        let sender = INPerson(personHandle: INPersonHandle(value: session, type: .unknown), nameComponents: nil,
                              displayName: agent, image: image, contactIdentifier: nil, customIdentifier: session)
        // The body as set above (a permission's request, or the words): message style must never show other words.
        let intent = INSendMessageIntent(recipients: nil, outgoingMessageType: .outgoingMessageText, content: content.body,
                                         speakableGroupName: nil, conversationIdentifier: conversation, serviceName: nil,
                                         sender: sender, attachments: nil)
        if let image { intent.setImage(image, forParameterNamed: \.sender) }
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        try? await interaction.donate()
        // Should the capability be missing after all, this throws; the words still show, without the picture.
        return (try? content.updating(from: intent)) ?? content
    }
}

private final class NoticeNoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
