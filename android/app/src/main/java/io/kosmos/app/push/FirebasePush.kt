package io.kosmos.app.push

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import io.kosmos.app.BuildConfig
import io.kosmos.app.R
import io.kosmos.app.signin.KeystoreSessionStore
import java.util.concurrent.Executors

/**
 * kosmos#8046 native push: starts FCM only when the build carries a Firebase app's settings. They come from
 * google-services.json at build time (app/build.gradle reads KOSMOS_FIREBASE_CONFIG), not from the google-services
 * Gradle plugin, so a build without the file still builds and simply has no push. Auto-init is off in the manifest;
 * [start] turns it on and [stop] turns it off again.
 */
object FirebasePush {
    private const val TAG = "KosmosPush"
    private val io = Executors.newSingleThreadExecutor()
    /** How long the one push thread waits on Play services for a token or a delete, so a stall (offline, Play services
     *  slow) never holds a sign-out or the next sign-in behind it for good (iteration 4 review). A timeout fails as any
     *  error does: a start tries again at the next launch. */
    private const val WAIT_SECS = 30L

    /** The settings, or null when any is missing: a partial set would register tokens nobody can send to. */
    fun options(
        appId: String = BuildConfig.FIREBASE_APP_ID,
        apiKey: String = BuildConfig.FIREBASE_API_KEY,
        projectId: String = BuildConfig.FIREBASE_PROJECT_ID,
        senderId: String = BuildConfig.FIREBASE_SENDER_ID,
    ): FirebaseOptions? {
        if (listOf(appId, apiKey, projectId, senderId).any { it.isBlank() }) return null
        return FirebaseOptions.Builder()
            .setApplicationId(appId)
            .setApiKey(apiKey)
            .setProjectId(projectId)
            .setGcmSenderId(senderId)
            .build()
    }

    fun configured(): Boolean = options() != null

    /** The FirebaseApp, made from the build's settings if none exists yet; null in a build without them. */
    fun ensureApp(context: Context): FirebaseApp? = app(context)

    private fun app(context: Context): FirebaseApp? {
        val opts = options() ?: return null
        return FirebaseApp.getApps(context).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME } ?: FirebaseApp.initializeApp(context.applicationContext, opts)
    }

    fun registrar(context: Context): PushRegistrar =
        PushRegistrar("https://" + context.getString(R.string.hostName), context.packageName)

    /** The session this process already registered for, so a rotation (which runs start again) sends nothing. */
    private val startedFor = java.util.concurrent.atomic.AtomicReference<String?>(null)

    /**
     * After sign-in, and at each launch with a session: get the token and register it with [session]. A registration
     * that got no answer or a retry clears [startedFor], so the next start in the same process tries again.
     */
    fun start(context: Context, session: String) {
        if (startedFor.get() == session) return
        if (app(context) == null) {
            Log.i(TAG, "push is off in this build (no Firebase settings)")
            return
        }
        val ctx = context.applicationContext
        startedFor.set(session)
        // On the one push thread, behind any stop still running (signout-8046, iteration 3 review): a sign-in right after
        // a sign-out asks for the token only once the old one is unregistered and deleted, so it never registers the
        // token just deleted.
        io.execute {
            try {
                FirebaseMessaging.getInstance().isAutoInitEnabled = true
                val token = com.google.android.gms.tasks.Tasks.await(FirebaseMessaging.getInstance().token, WAIT_SECS, java.util.concurrent.TimeUnit.SECONDS)
                val outcome = registrar(ctx).register(session, token)
                Log.i(TAG, "token registration: ${outcome ?: "not sent"}")
                if (PushLogic.sendAgainThisProcess(outcome)) startedFor.compareAndSet(session, null)
            } catch (e: Exception) {
                startedFor.compareAndSet(session, null)
                Log.w(TAG, "could not start FCM: ${e.javaClass.simpleName}")
            }
        }
    }

    /** Register [token], off the main thread, with [session] or else the saved one (a token refresh has only that). */
    fun registerAsync(context: Context, token: String, session: String? = null, done: (Boolean) -> Unit = {}) {
        val ctx = context.applicationContext
        io.execute {
            val use = session ?: runCatching { KeystoreSessionStore(ctx).load() }.getOrNull()
            val outcome = registrar(ctx).register(use, token)
            Log.i(TAG, "token registration: ${outcome ?: "not sent"}")
            done(outcome == PushLogic.Outcome.OK)
        }
    }

    /** A new token from FCM: register it with the saved session. If that does not succeed, the next [start] in this
     *  process sends again rather than returning early on a session it already started for. */
    fun tokenChanged(context: Context, token: String) {
        registerAsync(context, token) { ok -> if (!ok) startedFor.set(null) }
    }

    /** At sign-out, before the session is forgotten: unregister, then delete the token so it is never reused. */
    fun stop(context: Context, session: String?) {
        app(context) ?: return
        val ctx = context.applicationContext
        startedFor.set(null)
        // Queued on the push thread at once, so a start that follows waits for it (see [start]).
        io.execute {
            try {
                FirebaseMessaging.getInstance().isAutoInitEnabled = false
                val token = runCatching { com.google.android.gms.tasks.Tasks.await(FirebaseMessaging.getInstance().token, WAIT_SECS, java.util.concurrent.TimeUnit.SECONDS) }.getOrNull()
                // With no token there is nothing to name to the coordinator; deleting still stops this phone hearing.
                if (token != null) registrar(ctx).unregister(session, token)
                com.google.android.gms.tasks.Tasks.await(FirebaseMessaging.getInstance().deleteToken(), WAIT_SECS, java.util.concurrent.TimeUnit.SECONDS)
            } catch (e: Exception) {
                Log.w(TAG, "could not stop FCM: ${e.javaClass.simpleName}")
            }
        }
    }
}
