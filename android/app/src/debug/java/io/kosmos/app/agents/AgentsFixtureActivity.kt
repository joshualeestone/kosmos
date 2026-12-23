package io.kosmos.app.agents

import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import io.kosmos.app.board.Agents
import io.kosmos.app.push.PushLogic
import io.kosmos.app.push.PushNotices

/**
 * Debug builds only (kosmos#10105): the Agents list over fixed rows, with the real notification ask
 * ([rememberNotifyAsk], the code AgentsHost uses), so the ask and Android's permission box (or, below API 33, the
 * app's notification settings) can be checked on an emulator with no Mac and no sign-in. With `--ez notice true` it
 * also posts one test notice through PushNotices, the path a real push takes, and logs whether Android took it:
 *
 *     adb shell am start -n io.kosmos.app/io.kosmos.app.agents.AgentsFixtureActivity [--ez notice true]
 *
 * It answers the ask in the app's own NotifyAskStore, so on a debug install it also hides the real Agents tab's ask;
 * check from a fresh install. Below API 33 the card shows only once the app's notifications are switched off in
 * Android's settings (they are on from install), and stays until they are switched on or the person says Not now:
 * there is no box below 33, so nothing marks it asked. It draws edge to edge with no top inset, unlike the real host's
 * tabs.
 */
class AgentsFixtureActivity : ComponentActivity() {
    // As MainActivity (kosmos#11678): a light/dark switch is handled in place, so the bars are set again here.
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        io.kosmos.app.NightBars.follow(this, newConfig)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null && intent.getBooleanExtra("notice", false)) {
            val shown = PushNotices.show(this, PushLogic.Notice("Dana needs you", "on Newsletter", null, null, "fixture-1"))
            Log.i("KosmosFixture", "test notice shown=$shown")
        }
        val feed = Agents.Feed(agents = SAMPLE, fresh = true, listedThisRun = true, updatedAt = System.currentTimeMillis())
        setContent {
            io.kosmos.app.shell.KosmosTheme {
                AgentsScreen(
                    feed = feed,
                    images = emptyMap(),
                    onOpen = {},
                    onRetry = {},
                    // kosmos#11787: true on purpose, so the ask can be checked in a debug build made without push.
                    notifyAsk = rememberNotifyAsk(agentsCurrent = Agents.agentsCurrent(feed), pushConfigured = true),
                )
            }
        }
    }

    private companion object {
        val SAMPLE = listOf(
            Agents.Agent(session = "dana", name = "Dana", role = "Newsletter", state = "working"),
            Agents.Agent(session = "milo", name = "Milo", role = "Research", state = "idle"),
        )
    }
}
