package ru.diabetdiary

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.Future
import javax.net.ssl.HttpsURLConnection
import kotlin.math.abs

private const val FIVE_MINUTES = 300_000L
private const val MAX_AGE = 600_000L
private const val CLOCK_SKEW = 30_000L
private const val POLL_INTERVAL = 60_000L
private const val MAX_BODY = 128 * 1024
private const val MG_PER_MMOL = 18.018
private const val MONITOR_ID = 4010
private const val MONITOR_CHANNEL = "glucose_monitor"
private const val ALERT_CHANNEL = "glucose_alerts"
private const val SNOOZE = "ru.diabetdiary.GLUC_SNOOZE"

internal data class SensorSample(val at: Long, val mgDl: Double?)
internal enum class GlucoseKind(val id: Int, val label: String) {
    LOW(4011, "Ниже твоего порога"),
    HIGH(4012, "Выше твоего порога"),
    FALL(4013, "Снижение на 0,3 ммоль/л или больше за 5 минут")
}
internal data class GlucoseAssessment(val at: Long, val triggered: Set<GlucoseKind>, val fallEvaluated: Boolean)

// Use unrounded Nightscout mg/dL for comparison. Missing data is unknown, not a safe result.
internal fun assessGlucose(
    samples: List<SensorSample>, now: Long, low: Double?, high: Double?, rapid: Boolean
): GlucoseAssessment? {
    val latest = samples.maxByOrNull { it.at } ?: return null
    if (latest.at !in (now - MAX_AGE)..(now + CLOCK_SKEW)) return null
    val current = latest.mgDl ?: return null
    val triggered = mutableSetOf<GlucoseKind>()
    if (low != null && current / MG_PER_MMOL < low) triggered += GlucoseKind.LOW
    if (high != null && current / MG_PER_MMOL > high) triggered += GlucoseKind.HIGH
    // Allow ordinary timestamp jitter without comparing readings from a long gap.
    val previous = if (rapid) samples
        .filter { it.mgDl != null && abs((latest.at - it.at) - FIVE_MINUTES) <= CLOCK_SKEW }
        .minByOrNull { abs((latest.at - it.at) - FIVE_MINUTES) } else null
    if (previous != null) {
        val normalizedDrop = ((previous.mgDl!! - current) / MG_PER_MMOL) *
            FIVE_MINUTES / (latest.at - previous.at)
        if (normalizedDrop >= 0.3) triggered += GlucoseKind.FALL
    }
    return GlucoseAssessment(latest.at, triggered, !rapid || previous != null)
}

class GlucoseAlerts : Service() {
    private data class Config(
        val endpoint: URI, val token: String, val secret: String,
        val low: Double?, val high: Double?, val rapid: Boolean
    )
    private data class Snapshot(
        val state: String, val readingAt: Long, val heartbeat: Long, val fallEvaluated: Boolean = false
    )
    private data class Fetch(val state: String, val samples: List<SensorSample> = emptyList())

    private val handler = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private var request: Future<*>? = null
    private var generation = 0
    private var foregroundState: String? = null
    private val nm by lazy { getSystemService(NotificationManager::class.java) }
    private val poll = Runnable { poll() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        createChannels(nm)
        if (foregroundState == null) {
            startForeground(MONITOR_ID, monitorNotification("starting"))
            foregroundState = "starting"
        }
        val config = loadConfig(this)
        if (config == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        cancelPoll()
        setState("starting", 0)
        handler.post(poll)
        return START_STICKY
    }

    override fun onDestroy() {
        cancelPoll()
        worker.shutdownNow()
        if (loadConfig(this) != null) snapshot = Snapshot("stopped", 0, 0)
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun cancelPoll() {
        generation += 1
        handler.removeCallbacks(poll)
        request?.cancel(true)
        request = null
    }

    private fun poll() {
        val config = loadConfig(this)
        if (config == null) {
            stopSelf()
            return
        }
        val version = generation
        request = worker.submit {
            val result = fetch(config)
            handler.post {
                if (version != generation || config != loadConfig(this)) return@post
                handleFetch(config, result)
                handler.postDelayed(poll, POLL_INTERVAL)
            }
        }
    }

    private fun handleFetch(config: Config, result: Fetch) {
        val now = System.currentTimeMillis()
        if (result.state != "ok") {
            setState(result.state)
            cancelAlerts(nm)
            return
        }
        val evaluation = assessGlucose(result.samples, now, config.low, config.high, config.rapid)
        if (evaluation == null) {
            setState("stale", result.samples.filter { it.mgDl != null && it.at <= now + CLOCK_SKEW }
                .maxOfOrNull { it.at } ?: 0L)
            cancelAlerts(nm)
            return
        }
        val prefs = preferences(this)
        // Do not let a server retry or clock correction rearm alarms with older data.
        val acceptedAt = prefs.getLong("acceptedAt", 0)
        if (evaluation.at < acceptedAt && acceptedAt <= now + CLOCK_SKEW) {
            setState("stale", acceptedAt)
            cancelAlerts(nm)
            return
        }
        setState("ok", evaluation.at, config.rapid && evaluation.fallEvaluated)
        if (evaluation.at != acceptedAt) prefs.edit().putLong("acceptedAt", evaluation.at).apply()
        for (kind in GlucoseKind.values()) {
            if (kind == GlucoseKind.FALL && !evaluation.fallEvaluated) {
                nm.cancel(kind.id)
                continue
            }
            if (kind !in evaluation.triggered) {
                prefs.edit().remove("episode:" + kind.name).apply()
                nm.cancel(kind.id)
                continue
            }
            if (!notificationsAllowed(nm) || now < prefs.getLong("snooze:" + kind.name, 0L)) continue
            if (prefs.getBoolean("episode:" + kind.name, false)) continue
            showAlert(kind)
            prefs.edit().putBoolean("episode:" + kind.name, true).apply()
        }
    }

    private fun setState(value: String, readingAt: Long = snapshot.readingAt, fallEvaluated: Boolean = false) {
        snapshot = Snapshot(value, readingAt, SystemClock.elapsedRealtime(), fallEvaluated)
        if (foregroundState != value) {
            foregroundState = value
            nm.notify(MONITOR_ID, monitorNotification(value))
        }
    }

    private fun openApp(): PendingIntent = PendingIntent.getActivity(
        this, MONITOR_ID,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    private fun monitorNotification(state: String): Notification {
        val text = when (state) {
            "ok" -> "Свежие данные Nightscout"
            "stale" -> "Нет свежего замера: предупреждения недоступны"
            "auth" -> "Проверь доступ к Nightscout"
            "network" -> "Нет связи с Nightscout"
            "invalid" -> "Данные Nightscout недоступны"
            else -> "Ожидаю данные Nightscout"
        }
        return Notification.Builder(this, MONITOR_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentTitle("Проверка Nightscout")
            .setContentText(text)
            .setContentIntent(openApp())
            .setVisibility(Notification.VISIBILITY_SECRET)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .apply { if (Build.VERSION.SDK_INT >= 31) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE) }
            .build()
    }

    private fun showAlert(kind: GlucoseKind) {
        val notification = Notification.Builder(this, ALERT_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle("Предупреждение о глюкозе")
            .setContentText(kind.label)
            .setContentIntent(openApp())
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setCategory(Notification.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setTimeoutAfter(MAX_AGE)
        for (hours in 1..3) {
            val action = Intent(this, GlucoseSnoozeReceiver::class.java).setAction(SNOOZE)
                .putExtra("kind", kind.name).putExtra("hours", hours)
            val pend = PendingIntent.getBroadcast(
                this, kind.id * 10 + hours, action,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            notification.addAction(Notification.Action.Builder(null, "Пауза ${hours} ч", pend).build())
        }
        nm.notify(kind.id, notification.build())
    }

    private fun fetch(config: Config): Fetch {
        var conn: HttpsURLConnection? = null
        return try {
            val token = if (config.token.isEmpty()) "" else "&token=" + URLEncoder.encode(config.token, "UTF-8")
            conn = URI(config.endpoint.toASCIIString().trimEnd('/') + "/api/v1/entries/sgv.json?count=12" + token)
                .toURL().openConnection() as HttpsURLConnection
            conn.connectTimeout = 8_000
            conn.readTimeout = 8_000
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.setRequestProperty("Accept", "application/json")
            if (config.secret.isNotEmpty()) {
                val digest = MessageDigest.getInstance("SHA-1").digest(config.secret.toByteArray(Charsets.UTF_8))
                conn.setRequestProperty("api-secret", digest.joinToString("") { "%02x".format(it.toInt() and 0xff) })
            }
            when (conn.responseCode) {
                401, 403 -> Fetch("auth")
                200 -> {
                    val bytes = conn.inputStream.use { input ->
                        val output = java.io.ByteArrayOutputStream()
                        val buffer = ByteArray(4096)
                        // Limit a malformed/slow payload by size and total time.
                        val started = SystemClock.elapsedRealtime()
                        while (true) {
                            if (Thread.currentThread().isInterrupted ||
                                SystemClock.elapsedRealtime() - started > 12_000) return Fetch("network")
                            val n = input.read(buffer)
                            if (n < 0) break
                            if (output.size() + n > MAX_BODY) return Fetch("invalid")
                            output.write(buffer, 0, n)
                        }
                        output.toByteArray()
                    }
                    val entries = JSONArray(String(bytes, Charsets.UTF_8))
                    val byTime = mutableMapOf<Long, SensorSample>()
                    for (i in 0 until entries.length()) {
                        val row = entries.optJSONObject(i) ?: continue
                        if (row.optString("type", "sgv") != "sgv") continue
                        val at = row.optLong("date")
                        if (at <= 0L) continue
                        // Legacy Nightscout SGV error/status codes occupy the range below 20 mg/dL.
                        val mg = row.optDouble("sgv").takeIf { it.isFinite() && it >= 20.0 }
                        val candidate = SensorSample(at, mg)
                        val existing = byTime[at]
                        byTime[at] = if (existing != null && existing != candidate) SensorSample(at, null) else candidate
                    }
                    Fetch("ok", byTime.values.toList())
                }
                else -> Fetch("network")
            }
        } catch (_: org.json.JSONException) {
            Fetch("invalid")
        } catch (_: Exception) {
            Fetch("network")
        } finally {
            conn?.disconnect()
        }
    }

    companion object {
        @Volatile private var snapshot = Snapshot("off", 0, 0)

        private fun preferences(c: Context): SharedPreferences =
            c.getSharedPreferences("glucose_monitor_v1", Context.MODE_PRIVATE)

        private fun parse(json: JSONObject): Config {
            fun number(k: String) = if (json.isNull(k)) null else json.getDouble(k).also {
                require(it > 0 && it.isFinite())
            }
            val url = URI(json.getString("url").trim())
            require(url.scheme == "https" && !url.host.isNullOrBlank() && url.rawUserInfo == null &&
                url.rawQuery == null && url.rawFragment == null && (url.port == -1 || url.port in 1..65535))
            val low = number("low")
            val high = number("high")
            val rapid = json.optBoolean("rapid")
            require((low != null || high != null || rapid) && (low == null || high == null || low < high))
            val token = json.optString("token", "").also { require(it.length <= 2048) }
            val secret = json.optString("secret", "").also { require(it.length <= 2048) }
            return Config(url, token, secret, low, high, rapid)
        }

        private fun loadConfig(context: Context): Config? = try {
            preferences(context).getString("config", null)?.let { parse(JSONObject(it)) }
        } catch (_: Exception) { null }

        private fun notificationsAllowed(nm: NotificationManager): Boolean =
            nm.areNotificationsEnabled() && nm.getNotificationChannel(ALERT_CHANNEL)?.importance !=
                NotificationManager.IMPORTANCE_NONE

        private fun createChannels(nm: NotificationManager) {
            val monitor = NotificationChannel(MONITOR_CHANNEL, "Работа проверки Nightscout", NotificationManager.IMPORTANCE_LOW)
            monitor.setShowBadge(false)
            nm.createNotificationChannel(monitor)
            val alerts = NotificationChannel(ALERT_CHANNEL, "Предупреждения о глюкозе", NotificationManager.IMPORTANCE_HIGH)
            alerts.setShowBadge(false)
            alerts.enableVibration(true)
            alerts.setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build()
            )
            nm.createNotificationChannel(alerts)
        }

        private fun cancelAlerts(nm: NotificationManager) = GlucoseKind.values().forEach { nm.cancel(it.id) }

        private fun stop(context: Context, state: String): String {
            preferences(context).edit().clear().apply()
            context.stopService(Intent(context, GlucoseAlerts::class.java))
            cancelAlerts(context.getSystemService(NotificationManager::class.java))
            snapshot = Snapshot(state, 0, 0)
            return status(context)
        }

        // Call from a visible Activity after explicit activation. Returns sanitized status, never credentials.
        fun configure(context: Context, payloadJson: String): String {
            val json = try { JSONObject(payloadJson) } catch (_: Exception) { return stop(context, "invalid") }
            if (!json.optBoolean("enabled")) return stop(context, "off")
            val config = try { parse(json) } catch (_: Exception) { return stop(context, "invalid") }
            val nm = context.getSystemService(NotificationManager::class.java)
            createChannels(nm)
            if (!notificationsAllowed(nm)) return stop(context, "paused")
            val prefs = preferences(context)
            val same = config == loadConfig(context)
            val state = snapshot
            if (same && state.heartbeat > 0L && SystemClock.elapsedRealtime() - state.heartbeat < 3 * POLL_INTERVAL) {
                return status(context)
            }
            if (!same) {
                val saved = JSONObject().put("url", config.endpoint.toString())
                    .put("token", config.token).put("secret", config.secret)
                    .put("low", config.low ?: JSONObject.NULL).put("high", config.high ?: JSONObject.NULL)
                    .put("rapid", config.rapid)
                prefs.edit().clear().putString("config", saved.toString()).apply()
                cancelAlerts(nm)
            }
            snapshot = Snapshot("starting", 0, SystemClock.elapsedRealtime())
            try {
                context.startForegroundService(Intent(context, GlucoseAlerts::class.java))
            } catch (_: RuntimeException) {
                return stop(context, "stopped")
            }
            return status(context)
        }

        fun status(context: Context): String {
            val enabled = loadConfig(context) != null
            val nm = context.getSystemService(NotificationManager::class.java)
            val canNotify = notificationsAllowed(nm)
            val last = snapshot
            val state = when {
                !enabled && last.state !in setOf("invalid", "paused", "stopped") -> "off"
                !enabled -> last.state
                !canNotify -> "paused"
                last.heartbeat == 0L -> "stopped"
                SystemClock.elapsedRealtime() - last.heartbeat > 3 * POLL_INTERVAL -> "stale"
                else -> last.state
            }
            val snoozes = JSONObject()
            if (enabled) {
                val prefs = preferences(context)
                for (kind in GlucoseKind.values()) snoozes.put(kind.name.lowercase(), prefs.getLong("snooze:" + kind.name, 0))
            }
            return JSONObject().put("state", state).put("enabled", enabled)
                .put("lastReadingAt", last.readingAt).put("notificationsAllowed", canNotify)
                .put("fallEvaluated", state == "ok" && last.fallEvaluated)
                .put("snoozes", snoozes).toString()
        }

        internal fun snooze(context: Context, kind: GlucoseKind, hours: Int) {
            if (hours !in 1..3 || loadConfig(context) == null) return
            preferences(context).edit()
                .putLong("snooze:" + kind.name, System.currentTimeMillis() + hours * 3_600_000L)
                .remove("episode:" + kind.name)
                .apply()
            context.getSystemService(NotificationManager::class.java).cancel(kind.id)
        }
    }
}

class GlucoseSnoozeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != SNOOZE) return
        val kind = GlucoseKind.values().firstOrNull { it.name == intent.getStringExtra("kind") } ?: return
        GlucoseAlerts.snooze(context, kind, intent.getIntExtra("hours", 0))
    }
}
