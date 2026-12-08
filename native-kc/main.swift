// kosmos-kc (kosmos#10228 slice 2): is a keychain file locked? Asked without ever showing a dialog.
//
// A listed Antigravity agent runs with a home of its own whose Library/Keychains/login.keychain-db is the only
// keychain it can use (engine/keychainwall.js ownHomeFor). A locked keychain does not refuse a write: macOS asks a
// person in a dialog instead (seen on the fleet Mac, 12-08 08:21). So before every start the supervisor asks this
// helper, and does not start the agent unless the answer is `unlocked`.
//
// Interaction is switched off before anything is opened, and SecKeychainGetStatus only reads the state: neither
// can raise a dialog. Measured 12-08 with a control: a keychain locked with `security lock-keychain` reads
// `locked`, the same keychain unlocked with its password reads `unlocked`.
//
// Usage:  kosmos-kc status <keychain file>
// Prints one word, `unlocked` or `locked`, and exits 0; anything else (no such file, an error) exits 1 with the
// reason on stderr. It never reads, writes or lists an item.
//
// The SecKeychain calls are deprecated (macOS 10.10) with no replacement for a keychain FILE; the compiler warns,
// and that is expected.
//
// Build: swiftc -O native-kc/main.swift -o bin/kosmos-kc  (engine/keychainwall.js looks for it in the app's bin/; slice 2c builds and signs it there)

import Foundation
import Security

func fail(_ why: String) -> Never {
    FileHandle.standardError.write((why + "\n").data(using: .utf8)!)
    exit(1)
}

let args = Array(CommandLine.arguments.dropFirst())
guard args.count == 2, args[0] == "status" else { fail("usage: kosmos-kc status <keychain file>") }
let file = args[1]
// SecKeychainOpen succeeds for a path that does not exist (it opens lazily), so the file is checked here first.
guard FileManager.default.fileExists(atPath: file) else { fail("no keychain at \(file)") }

// Per process, measured 12-08 (review 12): after another process turned it off, a second process still reads it on.
// So this never turns off keychain prompts for the person's session.
SecKeychainSetUserInteractionAllowed(false)
var keychain: SecKeychain?
let opened = SecKeychainOpen(file, &keychain)
guard opened == errSecSuccess, let kc = keychain else { fail("could not open \(file) (status \(opened))") }
var state: SecKeychainStatus = 0
let read = SecKeychainGetStatus(kc, &state)
guard read == errSecSuccess else { fail("could not read the state of \(file) (status \(read))") }
print((state & UInt32(kSecUnlockStateStatus)) != 0 ? "unlocked" : "locked")
