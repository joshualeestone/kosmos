import SwiftUI

// The iOS native shell for Kosmos. Like the macOS app (native-app/main.swift)
// and the Android TWA, this is "a window pointed at the board": a genuine native
// app that renders the board web content full-screen. The native surface offered
// for App Store Review 4.2 - APNs registration, notification handling, and
// biometric unlock - is wired via the AppDelegate (installed below) plus
// PushNotificationManager and BiometricAuth; the parts needing external unblocks
// (the APNs auth key on the coordinator, provisioning) are tracked on #718.
@main
struct KosmosApp: App {
    // Bridges to UIKit so APNs registration callbacks (delivered to
    // UIApplicationDelegate, not SwiftUI) reach the app.
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    // kosmos#9471: first, before anything reads the session: a first launch after an install signs out (FreshInstall).
    // kosmos#7684: once, before any view reads it, a sort saved before this build is forgotten (Board.resetOldAgentSort).
    // kosmos#9697: at a launch that could read storage (not before the first unlock), whether the New chat list switch came
    // through an update, for the board (Board.listSwitchLaunch). Not read, nothing is noted or sent that run.
    // kosmos#9698: then the New chat list, once (Board.newListOnce); after the capture, so the report says what
    // came through the update, and the note moves to the value set, so the next build does not read it as a gained on.
    // kosmos#8058: no orb to warm since the dots replaced it.
    init() {
        if FreshInstall.run() {
            Board.resetOldAgentSort(UserDefaults.standard)
            let app = Board.appVersion(Bundle.main.infoDictionary)
            ChatView.listSwitchReport = Board.listSwitchLaunch(UserDefaults.standard, key: ChatView.uikitListKey, app: app)
            if Board.newListOnce(UserDefaults.standard, key: ChatView.uikitListKey) {
                Board.listSwitchChanged(UserDefaults.standard, on: true, app: app)
            }
        }
        #if DEBUG
        // kosmos#7420 (build 79): KOSMOS_SAMPLE_UIKITLIST_UNSET=1 forgets the New chat list switch, so a check sees a phone that never
        // touched it (NewChatListSwitchUITests' default arm).
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_UIKITLIST_UNSET"] == "1" { UserDefaults.standard.removeObject(forKey: ChatView.uikitListKey) }
        // kosmos#9833: KOSMOS_SAMPLE_DIAG_UNSET=1 forgets "Show diagnostic messages", so a check sees a phone that never set it.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DIAG_UNSET"] == "1" { UserDefaults.standard.removeObject(forKey: Board.showDiagnosticsKey) }
        #endif
    }

    var body: some Scene {
        WindowGroup {
            ContentView(pushManager: appDelegate.pushManager)
                .modifier(AppTextSize())   // kosmos#9832: the app's own text size, on top of the phone's
                #if DEBUG
                .onAppear { DuoSample.apply() }   // kosmos#9002
                .overlay(alignment: .top) { DuoSampleFoldControl() }
                #endif
        }
    }
}
