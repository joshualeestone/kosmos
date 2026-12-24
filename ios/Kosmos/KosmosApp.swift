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
    // kosmos#11662: then, only where that check settled, whether this copy came across onto another phone (NewPhone).
    // kosmos#8058: no orb to warm since the dots replaced it.
    init() {
        if FreshInstall.run() {
            Board.resetOldAgentSort(UserDefaults.standard)
            NewPhone.run()   // kosmos#11662: a copy restored onto another phone says why it is signed out
        }
        // kosmos#11095: a first launch deleted the last install's team; the widget redraws now, not at its next read.
        // kosmos-relay#1131: and every launch with no sign-in forgets any team left behind (a sign-out on an earlier build).
        if WidgetSnapshot.forgetsAtLaunch(FreshInstall.outcome, session: SessionKeychain.live.held()) { WidgetSnapshot.forget() }
        BoardClient.teamShown = WidgetSnapshot.publish(agents:waiting:)   // kosmos#11095: the Home Screen widget's team
        #if DEBUG
        // kosmos#9833: KOSMOS_SAMPLE_DIAG_UNSET=1 forgets "Show diagnostic messages", so a check sees a phone that never set it.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DIAG_UNSET"] == "1" { UserDefaults.standard.removeObject(forKey: Board.showDiagnosticsKey) }
        // kosmos#8632: KOSMOS_SAMPLE_FILES_SORT_UNSET=1 forgets both Files orders (an agent's and a project's), so a check
        // that stopped partway leaves no order behind for its retry or the classes after it.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_FILES_SORT_UNSET"] == "1" {
            for owner in [Board.FilesOwner.agent(""), .project("")] { UserDefaults.standard.removeObject(forKey: Board.filesSortKey(owner)) }
        }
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
