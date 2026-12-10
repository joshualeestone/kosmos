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
     * that does not succeed clears [startedFor], so the next start in the same process tries again.
     */
    fun start(context: Context, session: String) {
        if (startedFor.get() == session) return
        if (app(context) == null) {
            Log.i(TAG, "push is off in this build (no Firebase settings)")
            return
        }
        val ctx = context.applicationContext
        runCatching {
            FirebaseMessaging.getInstance().isAutoInitEnabled = true
            startedFor.set(session)
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    registerAsync(ctx, token, session) { ok -> if (!ok) startedFor.compareAndSet(session, null) }
                }
                .addOnFailureListener { startedFor.compareAndSet(session, null); Log.w(TAG, "no FCM token", it) }
        }.onFailure { startedFor.compareAndSet(session, null); Log.w(TAG, "could not start FCM", it) }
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
        runCatching {
            startedFor.set(null)
            FirebaseMessaging.getInstance().isAutoInitEnabled = false
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    io.execute {
                        registrar(ctx).unregister(session, token)
                        runCatching { FirebaseMessaging.getInstance().deleteToken() }
                    }
                }
                .addOnFailureListener {
                    // No token to name to the coordinator; deleting it here still stops this phone hearing anything.
                    Log.w(TAG, "no FCM token to unregister", it)
                    runCatching { FirebaseMessaging.getInstance().deleteToken() }
                }
        }.onFailure { Log.w(TAG, "could not stop FCM", it) }
    }
}
