package ru.diabetdiary

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/** User-authored reminders only. Never infers insulin or marks it administered. */
internal object TailReminders {
    const val CHANNEL = "tail_reminders"
    const val FIRE = "ru.diabetdiary.TAIL_DUE"
    private const val GRACE = 10 * 60_000L
    private val key = Regex("^[a-zA-Z0-9_-]{1,100}$")
    private fun prefs(c: Context) = c.getSharedPreferences("tail_reminders", Context.MODE_PRIVATE)
    private fun armed(c: Context) = JSONArray(prefs(c).getString("armed", "[]"))
    private fun alarm(c: Context) = c.getSystemService(AlarmManager::class.java)
    private fun notifications(c: Context) = c.getSystemService(NotificationManager::class.java)
    private fun exact(c: Context): Boolean = Build.VERSION.SDK_INT < 31 || alarm(c).canScheduleExactAlarms()

    fun channel(c: Context) {
        notifications(c).createNotificationChannel(NotificationChannel(
            CHANNEL, "Напоминания о хвосте", NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Напоминания по времени, заданному в дневнике"
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        })
    }

    fun status(c: Context): String {
        channel(c)
        val n = notifications(c)
        return JSONObject().put("notificationsAllowed", n.areNotificationsEnabled() &&
                n.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE)
            .put("exactAllowed", exact(c))
            .put("dndAllowed", n.getNotificationChannel(CHANNEL)?.canBypassDnd() == true)
            .toString()
    }

    @Synchronized
    fun reconcile(c: Context, diary: String) {
        val now = System.currentTimeMillis()
        val previous = armed(c)
        val previousTimes = (0 until previous.length()).mapNotNull { previous.optJSONObject(it) }
            .associate { it.getString("id") to it.getLong("at") }
        val meals = JSONObject(diary).optJSONArray("meals") ?: JSONArray()
        val next = JSONArray()
        val currentTimes = HashMap<String, Long>()
        val fired = prefs(c).getString("fired", "{}")?.let(::JSONObject) ?: JSONObject()
        fun addItems(items: JSONArray?) {
            if (items == null) return
            for (i in 0 until items.length()) {
                val item = items.optJSONObject(i) ?: continue
                val p = item.optJSONObject("tailReminder") ?: continue
                val id = p.optString("id")
                val ts = p.optLong("at")
                val units = p.optDouble("units")
                if (!key.matches(id) || !units.isFinite() || units <= 0 ||
                    units % 0.5 != 0.0 || ts <= 0 || ts > now + 366L * 24 * 60 * 60_000 ||
                    currentTimes.putIfAbsent(id, ts) != null) continue
                if ((ts <= now && (previousTimes[id] != ts || now - ts > GRACE)) ||
                    fired.optLong(id) == ts) continue
                next.put(JSONObject().put("id", id).put("at", ts).put("units", units)
                    .put("name", item.optString("name").take(100)))
            }
        }
        for (i in 0 until meals.length()) {
            val m = meals.optJSONObject(i) ?: continue
            addItems(m.optJSONArray("items"))
            val extras = m.optJSONArray("extras") ?: continue
            for (j in 0 until extras.length()) {
                val e = extras.optJSONObject(j) ?: continue
                if (e.optString("kind") == "food") addItems(e.optJSONArray("items"))
            }
        }
        // A fired plan is never silently rearmed, and deleting it clears its notification.
        fired.keys().asSequence().filter { currentTimes[it] != fired.optLong(it) || fired.optLong(it) < now - GRACE }
            .toList().forEach { id ->
                notifications(c).cancel(id, 1)
                fired.remove(id)
            }
        val state = prefs(c)
        val newArmed = next.toString()
        val newFired = fired.toString()
        if (state.getString("armed", "[]") == newArmed && state.getString("fired", "{}") == newFired) return
        if (state.edit().putString("armed", newArmed).putString("fired", newFired).commit()) schedule(c, next)
    }

    private fun schedule(c: Context, active: JSONArray) {
        val pi = PendingIntent.getBroadcast(c, 4101, Intent(c, TailReminderReceiver::class.java).setAction(FIRE),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val a = alarm(c)
        a.cancel(pi)
        val target = (0 until active.length()).minOfOrNull { active.getJSONObject(it).getLong("at") } ?: return
        val at = target.coerceAtLeast(System.currentTimeMillis() + 100)
        if (exact(c)) {
            try {
                a.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                return
            } catch (_: SecurityException) { /* optional permission may have been revoked */ }
        }
        a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }

    @Synchronized
    fun receive(c: Context, action: String?) {
        val active = armed(c)
        val now = System.currentTimeMillis()
        val next = JSONArray()
        val show = mutableListOf<JSONObject>()
        val fired = prefs(c).getString("fired", "{}")?.let(::JSONObject) ?: JSONObject()
        for (i in 0 until active.length()) {
            val p = active.getJSONObject(i)
            val at = p.getLong("at")
            val id = p.getString("id")
            if (at > now) next.put(p)
            else if (action == FIRE && now - at <= GRACE && fired.optLong(id) != at) {
                fired.put(id, at)
                show.add(p)
            }
        }
        if (!prefs(c).edit().putString("armed", next.toString()).putString("fired", fired.toString()).commit()) return
        schedule(c, next)
        if (show.isEmpty()) return
        channel(c)
        val manager = notifications(c)
        if (!manager.areNotificationsEnabled()) return
        val open = PendingIntent.getActivity(c, 4102, Intent(c, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        show.forEach { p ->
            val units = p.getDouble("units").toString().removeSuffix(".0").replace('.', ',')
            val name = p.optString("name")
            val message = if (name.isBlank()) "Запланировано в дневнике: $units ед." else "$name · в дневнике запланировано $units ед."
            val public = Notification.Builder(c, CHANNEL).setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("Напоминание из дневника").build()
            val n = Notification.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("Напоминание о хвосте")
                .setContentText(message)
                .setStyle(Notification.BigTextStyle().bigText("$message Открой дневник, чтобы сверить запись."))
                .setPublicVersion(public).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setTimeoutAfter(GRACE).setCategory(Notification.CATEGORY_REMINDER).setContentIntent(open).setAutoCancel(true)
                .build()
            manager.notify(p.getString("id"), 1, n)
        }
    }
}

class TailReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action in setOf(TailReminders.FIRE, Intent.ACTION_BOOT_COMPLETED,
                Intent.ACTION_MY_PACKAGE_REPLACED, AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED)) {
            TailReminders.receive(context, intent.action)
        }
    }
}
