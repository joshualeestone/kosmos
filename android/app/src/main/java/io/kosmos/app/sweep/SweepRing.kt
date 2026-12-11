package io.kosmos.app.sweep

import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp

/**
 * kosmos#8046 slice D: the same dots as [SweepDots] (SweepLogic.shown), drawn in Compose for a place that floats over
 * a list: a Canvas takes no touches, so a drag that starts on the dots still reaches the list under them (an interop
 * view is hit-tested and keeps it), as the iPhone's WorkingStrip does with allowsHitTesting(false). Its [side] is the
 * caller's, so it follows the app's own text size. Hidden from TalkBack (a Canvas has no semantics); at most
 * [framesPerSecond] frames a second; with Reduce Motion (animator duration scale 0) one still frame.
 */
@Composable
fun SweepRing(side: Dp, color: Color, modifier: Modifier = Modifier, framesPerSecond: Double = 15.0) {
    val context = LocalContext.current
    val still = remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    var elapsed by remember { mutableDoubleStateOf(0.0) }
    if (!still) LaunchedEffect(Unit) {
        val start = androidx.compose.runtime.withFrameMillis { it }
        val stepMs = (1000.0 / framesPerSecond).toLong().coerceAtLeast(1L)
        while (true) {
            kotlinx.coroutines.delay(stepMs)
            androidx.compose.runtime.withFrameMillis { now -> elapsed = (now - start) / 1000.0 }
        }
    }
    Canvas(modifier.size(side)) {
        for (d in SweepLogic.shown(elapsed, size.minDimension.toDouble(), false)) {
            drawCircle(color.copy(alpha = color.alpha * d.opacity.toFloat().coerceIn(0f, 1f)), (d.diameter / 2).toFloat(),
                Offset(d.x.toFloat(), d.y.toFloat()))
        }
    }
}
