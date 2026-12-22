package io.kosmos.app.agents

import android.os.Bundle
import android.util.Log
import android.webkit.CookieManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import io.kosmos.app.board.AgentsPoller
import io.kosmos.app.board.Board
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.shell.KosmosTheme
import io.kosmos.app.board.BoardReply

/**
 * Debug builds only (kosmos#8046, the open chat kept across a recreation): the real AgentsHost over an AgentsPoller
 * whose list read answers one fixed agent, so the chat can be opened from its row and the activity made again with a
 * text-size change (a rotation and a light/dark switch are handled in place, kosmos#11678), without a sign-in. `am start -n
 * io.kosmos.app/.agents.AgentsHostFixtureActivity`. The poller is made in a plain remember, as
 * MainActivity's BoardHost makes it, so a recreation starts a new one. The Mac is under `.invalid`, which never
 * resolves: the chat's own reads (real ChatPoller, real network) fail at the name lookup and go to "not answering", so
 * no HTTP request goes out (the lookup itself may). A cookie is set for it so those reads are not taken as an ended
 * session; it stays in the debug app's cookie jar, for that `.invalid` name only. A board page is drawn as text.
 */
class AgentsHostFixtureActivity : ComponentActivity() {
    // As MainActivity (kosmos#11678): a light/dark switch is handled in place, so the bars are set again here.
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        io.kosmos.app.NightBars.follow(this, newConfig)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Log.i(TAG, "created, restored=${savedInstanceState != null}")
        CookieManager.getInstance().setCookie(MAC, "${Board.macCookieName}=fixture; Secure; Path=/")
        setContent {
            KosmosTheme {
                val poller = remember {
                    AgentsPoller(
                        coordinatorHost = HOST,
                        status = { BoardReply(200, mapOf("agents" to listOf(mapOf(
                            "sessionName" to "dana", "state" to "idle", "hasAvatar" to false, "avatarVer" to "1",
                        ))), contentType = "application/json") },
                        picture = { BoardBytes(404, null, null) },
                        cookie = { "fixture" },
                    )
                }
                val state by poller.state.collectAsState()
                // The board's first page settling on the Mac, as the WebView reports it in the app.
                LaunchedEffect(poller) { poller.pageSettled(MAC, failed = false) }
                if (state.listMac == null || state.boardOver) Text("Board page (fixture)")
                AgentsHost(poller = poller, state = state, agentsTab = true,
                    onEffect = { Log.i(TAG, "effect $it") }, modifier = Modifier.fillMaxSize(), restoreChat = true)
            }
        }
    }

    private companion object {
        const val TAG = "AgentsHostFixture"
        const val HOST = "login.fixture.invalid"
        const val MAC = "https://studio.fixture.invalid/"
    }
}
