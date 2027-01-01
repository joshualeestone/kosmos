package io.kosmos.app.rooms

import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.RoomsPoller
import io.kosmos.app.shell.AppTextSize
import kotlinx.coroutines.delay
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import io.kosmos.app.shell.KosmosTheme
import java.util.TimeZone

/**
 * Debug builds only: the real RoomsHost and RoomsPoller over a fake Mac held in this process, so a room post and its
 * settle run on a device with no account and no computer (kosmos#8046 roomsfixture, Liu Kang m9444). The fake Mac
 * answers the five routes the Projects tab uses: the project list, the room's newest page, a post (answered placed,
 * after `--el delay` ms, 800 by default), seen, and api/status (an empty agent list). A post is added to the room as
 * the person's own row (operator: true) with the words as sent, so the room's next read shows it and the poller settles
 * the faded bubble by its words (Rooms.flat, the function the Android regex BLOCKER was in).
 * `adb shell am start -n io.kosmos.app/.rooms.RoomsFixtureActivity`, then open "Fixture room".
 * `--ez tall true` ends the room on a post taller than the screen (kosmos#12087).
 * The fake Mac and the poller are kept for the process (held by RoomsPollers), as the app keeps its poller, so a
 * recreation mid-run (a text-size change) keeps the room, its posts and a post on its way; a rotation or a light/dark
 * switch is handled in place and keeps the activity itself.
 * Logs under the tag KosmosRoomsFixture: posts received and each change in the number of posts still settling, counts
 * only, never words.
 */
class RoomsFixtureActivity : ComponentActivity() {
    // As MainActivity (kosmos#11678): a light/dark switch is handled in place, so the bars are set again here.
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        io.kosmos.app.NightBars.follow(this, newConfig)
    }

    private class FakeMac(private val delayMs: Long, private val corrects: Boolean = false, private val tall: Boolean = false) {
        private val rows = mutableListOf<Map<String, Any?>>()
        private var ids = 0
        private val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT).apply { timeZone = TimeZone.getTimeZone("UTC") }

        init { synchronized(rows) {
            val start = System.currentTimeMillis() - 30 * 60_000L
            listOf("Morning. The draft is in Files.", "Thanks, reading it now.", "Two notes on page three.")
                .forEachIndexed { i, text ->
                    rows.add(mapOf("kind" to "post", "id" to "f${++ids}", "from" to if (i == 1) "dana" else "eli",
                        "text" to text, "at" to iso.format(Date(start + i * 60_000L))))
                }
            // kosmos#11180, `--ez corrects true`: the board's message ids (m + digits, which the marks need), Eli's third
            // post replaced by a later one (both loaded, so both marks jump), and Dana's correcting a post not loaded.
            if (corrects) {
                rows.clear()
                fun post(id: String, from: String, text: String, min: Int, extra: Map<String, Any?> = emptyMap()) =
                    rows.add(mapOf("kind" to "post", "id" to id, "from" to from, "text" to text, "at" to iso.format(Date(start + min * 60_000L))) + extra)
                post("m1", "eli", "Morning. The draft is in Files.", 0)
                post("m2", "dana", "Thanks, reading it now. Page two is the one with the table.", 1, mapOf("corrects" to "m90"))
                post("m3", "eli", "Two notes on page three.", 2, mapOf("replacedBy" to "m4"))
                post("m4", "eli", "Three notes on page three, not two. The third is about the dates.", 3, mapOf("corrects" to "m3"))
                ids = 4
            }
            // kosmos#12087, `--ez tall true`: the newest post taller than the screen.
            if (tall) rows.add(mapOf("kind" to "post", "id" to "f${++ids}", "from" to "eli",
                "text" to (1..60).joinToString("\n") { "Line $it of the long post." }, "at" to iso.format(Date(start + 10 * 60_000L))))
        } }

        private fun json(body: Map<String, Any?>?, status: Int = 200) = BoardReply(status, body, contentType = "application/json")

        suspend fun answer(r: BoardRequest): BoardReply {
            val path = r.url.substringAfter("://").substringAfter('/').substringBefore('?')
            return when {
                r.method == "GET" && path == "api/projects" ->
                    json(mapOf("projects" to listOf(mapOf("id" to "fixture", "name" to "Fixture room"))))
                r.method == "GET" && path == "api/status" -> json(mapOf("agents" to emptyList<Any>()))
                r.method == "GET" && path == "api/project/fixture/room" ->
                    synchronized(rows) { json(mapOf("rows" to rows.toList(), "olderCount" to 0, "olderCursor" to null)) }
                r.method == "POST" && path == "api/project/fixture/room" -> {
                    delay(delayMs)
                    val text = r.body?.get("text") as? String ?: return json(mapOf("error" to "no text"), 400)
                    val n = synchronized(rows) {
                        rows.add(mapOf("kind" to "post", "id" to "f${++ids}", "from" to "you", "operator" to true,
                            "text" to text, "at" to iso.format(Date())))
                        rows.count { it["operator"] == true }
                    }
                    Log.i(TAG, "post received (posts by the person in the room: $n)")
                    json(mapOf("delivery" to mapOf("state" to "placed")))
                }
                r.method == "POST" && path == "api/project/fixture/seen" -> json(emptyMap())
                else -> json(mapOf("error" to "not in the fixture"), 404)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Held by RoomsPollers, as the app's poller is: RoomsHost sends posts in that holder's scope, and a poller it does
        // not hold posts nothing.
        val poller = RoomsPollers.get(SESSION) {
            val mac = FakeMac(intent.getLongExtra("delay", 800L), intent.getBooleanExtra("corrects", false),
                intent.getBooleanExtra("tall", false))
            RoomsPoller(send = { mac.answer(it) }, cookie = { "fixture" })
        }
        setContent {
            AppTextSize {
                KosmosTheme {
                    Surface(Modifier.fillMaxSize()) {
                        val settling = remember { intArrayOf(-1) }
                        LaunchedEffect(poller) {
                            poller.pending.collect { all ->
                                val n = all["fixture"].orEmpty().size
                                if (n != settling[0]) { settling[0] = n; Log.i(TAG, "posts still settling: $n") }
                            }
                        }
                        RoomsHost(poller = poller, projectsTab = true, mac = MAC, coordinatorHost = "login.kosmosplus.invalid",
                            onLoadBoard = { false })
                    }
                }
            }
        }
    }

    private companion object {
        /** The fixture's session name in RoomsPollers: its poller (and through it its fake Mac) is kept for the process. */
        const val SESSION = "fixture"
        const val TAG = "KosmosRoomsFixture"
        const val MAC = "https://fixture.kosmosplus.invalid/"
    }
}
