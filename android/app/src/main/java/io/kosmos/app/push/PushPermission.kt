package io.kosmos.app.push

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat

/**
 * kosmos#8046 native push: on Android 13 and later, ask once for the notification permission, after sign-in (a
 * person who has not signed in has nothing to be told). Only in a build with push; Android itself stops asking after
 * the person refuses twice, so this never nags.
 */
@Composable
fun PushPermission(enabled: Boolean) {
    if (!enabled || Build.VERSION.SDK_INT < 33 || !FirebasePush.configured()) return
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(Unit) {
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        if (!granted) launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
}
