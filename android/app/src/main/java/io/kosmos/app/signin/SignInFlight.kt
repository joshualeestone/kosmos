package io.kosmos.app.signin

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * kosmos#8046 (shell-to-main review, iteration 2): the native sign-in's requests to Kosmos+, run in a scope that outlives
 * the screen. A rotation while one is out used to cancel the screen's scope and drop the answer, after the server had
 * already spent the code or issued a session. Now the answer is kept until a screen takes it, once.
 *
 * Main thread only ([app] runs on Dispatchers.Main.immediate). One request at a time, as the screen's busy flag already
 * keeps it.
 */
class SignInFlight(
    private val scope: CoroutineScope,
    /** A monotonic clock in milliseconds (not the wall clock, which the person can change). */
    private val now: () -> Long = { System.nanoTime() / 1_000_000 },
) {

    /** An answer waiting for a screen to take it. [seq] tells two equal outcomes apart; [at] is when it landed. */
    data class Landed(val seq: Long, val outcome: NativeSignIn.Outcome, val at: Long = 0)

    private val _landed = MutableStateFlow<Landed?>(null)
    val landed: StateFlow<Landed?> = _landed
    private var seq = 0L

    /** Whether a request is out now (a screen made after a recreation shows itself busy until it lands). */
    var pending = false
        private set

    fun run(work: suspend () -> NativeSignIn.Outcome) {
        pending = true
        scope.launch {
            // A throw from the work (a bug: the HTTP layer turns its own failures into a status) lands as "could not
            // reach Kosmos+" on the email step rather than ending the app mid sign-in (iteration 6 review).
            val outcome = try { work() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                runCatching { android.util.Log.w("KosmosSignIn", "a sign-in request failed: ${e.javaClass.simpleName}") }
                NativeSignIn.Outcome(NativeSignIn.Screen.Email, NativeSignIn.unreachable)
            } finally { pending = false }
            _landed.value = Landed(++seq, outcome, now())
        }
    }

    /** The outcome of [l] if it is still the one waiting, and then no longer waiting: each answer is applied once. An
     *  answer older than [MAX_AGE_MS] is dropped: it was for a screen the person left (Back on the email step finishes
     *  the activity), and a later sign-in screen must not jump to its step or sign in from it (round 9 review). */
    fun take(l: Landed?): NativeSignIn.Outcome? {
        if (l == null || _landed.value != l) return null
        _landed.value = null
        if (now() - l.at > MAX_AGE_MS) return null
        return l.outcome
    }

    companion object {
        /** Long enough for any rotation or recreation to take its answer; far shorter than a person coming back. */
        const val MAX_AGE_MS = 60_000L
        val app: SignInFlight by lazy { SignInFlight(CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)) }
    }
}
