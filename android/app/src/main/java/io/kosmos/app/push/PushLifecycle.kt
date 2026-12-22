package io.kosmos.app.push

import android.util.Log
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicReference

/**
 * kosmos#8046 native push: the order of a sign-out's stop and a sign-in's start, and the once-per-session mark, with
 * Firebase and the coordinator behind [Fcm] so PushLifecycleTest drives them (iteration 7 review). Both run on [run],
 * one thread in the app, so a start queued after a stop asks for a token only once the old one is unregistered and
 * deleted, and never registers the token just deleted.
 */
class PushLifecycle(private val run: Executor, private val fcm: Fcm) {
    /** What start and stop need from Firebase and the coordinator. Blocking; called only on [run]. */
    interface Fcm {
        fun setAutoInit(on: Boolean)
        fun token(): String
        fun deleteToken()
        fun register(session: String, token: String): PushLogic.Outcome?
        fun unregister(session: String?, token: String)
    }

    /** The session this process already registered for, so a recreation (a light/dark switch, which starts again)
     * sends nothing. */
    private val startedFor = AtomicReference<String?>(null)
    /** The token this process last offered the coordinator (at a start, or a refresh), whether or not the coordinator
     *  answered; touched only on [run]. A stop names it, and asks Firebase for none: getToken() makes a token when there
     *  is none (round 9 review). Naming one the coordinator never took is harmless. A token only an earlier process sent
     *  (this process's start could not get one) is not named: the delete below still ends it on the phone, and the
     *  coordinator's record of it is left to expire as a dead token. */
    private var sentToken: String? = null

    /** Get the token and register it with [session]; a retry, no answer or an error clears the mark for the next start. */
    fun start(session: String) {
        if (startedFor.get() == session) return
        startedFor.set(session)
        run.execute {
            try {
                fcm.setAutoInit(true)
                val token = fcm.token()
                sentToken = token
                val outcome = fcm.register(session, token)
                Log.i(TAG, "token registration: ${outcome ?: "not sent"}")
                if (PushLogic.sendAgainThisProcess(outcome)) startedFor.compareAndSet(session, null)
            } catch (e: Exception) {
                startedFor.compareAndSet(session, null)
                Log.w(TAG, "could not start FCM: ${e.javaClass.simpleName}")
            }
        }
    }

    /** A refreshed token is being sent (FirebasePush.tokenChanged): a later stop names it. Queued on [run], ahead of the
     *  registration that follows it there. */
    fun refreshed(token: String) { run.execute { sentToken = token } }

    /** A refreshed token's registration did not succeed: the next [start] in this process sends again. */
    fun retryNext() { startedFor.set(null) }

    /** Unregister, then delete the token so it is never reused. Queued at once, so a start that follows waits for it. */
    fun stop(session: String?) {
        startedFor.set(null)
        run.execute {
            try {
                fcm.setAutoInit(false)
                // Only a token this process sent is named to the coordinator, once; deleting still stops this phone
                // hearing, even when the coordinator could not be told.
                val sent = sentToken
                sentToken = null
                if (sent != null) {
                    try { fcm.unregister(session, sent) } catch (e: Exception) { Log.w(TAG, "could not unregister: ${e.javaClass.simpleName}") }
                }
                fcm.deleteToken()
            } catch (e: Exception) {
                Log.w(TAG, "could not stop FCM: ${e.javaClass.simpleName}")
            }
        }
    }

    private companion object { const val TAG = "KosmosPush" }
}
