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

    /** The one lane for start and stop (PushLifecycle), made on first use with the app's context. */
    @Volatile private var lane: PushLifecycle? = null

    private fun lane(context: Context): PushLifecycle = lane ?: synchronized(this) {
        lane ?: PushLifecycle(io, RealFcm(context.applicationContext)).also { lane = it }
    }

    private class RealFcm(private val ctx: Context) : PushLifecycle.Fcm {
        private fun <T> wait(task: com.google.android.gms.tasks.Task<T>): T =
            com.google.android.gms.tasks.Tasks.await(task, WAIT_SECS, java.util.concurrent.TimeUnit.SECONDS)
        override fun setAutoInit(on: Boolean) { FirebaseMessaging.getInstance().isAutoInitEnabled = on }
        override fun token(): String = wait(FirebaseMessaging.getInstance().token)
        override fun deleteToken() { wait(FirebaseMessaging.getInstance().deleteToken()) }
        override fun register(session: String, token: String) = registrar(ctx).register(session, token)
        override fun unregister(session: String?, token: String) { registrar(ctx).unregister(session, token) }
    }

    /** After sign-in, and at each launch with a session: register this phone's token with [session] (PushLifecycle). */
    fun start(context: Context, session: String) {
        if (app(context) == null) {
            Log.i(TAG, "push is off in this build (no Firebase settings)")
            return
        }
        lane(context).start(session)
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
        lane(context).refreshed(token)
        registerAsync(context, token) { ok -> if (!ok) lane(context).retryNext() }
    }

    /** At sign-out, before the session is forgotten: unregister, then delete the token so it is never reused. */
    fun stop(context: Context, session: String?) {
        app(context) ?: return
        lane(context).stop(session)
    }
}
