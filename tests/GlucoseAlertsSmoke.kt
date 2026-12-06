package ru.diabetdiary

// Standalone JVM smoke test, deliberately uses only invented CGM data.
fun main() {
    val now = 1_800_000_000_000L
    fun checkTriggered(vararg samples: SensorSample, low: Double? = null, high: Double? = null,
                       rapid: Boolean = true, expected: Set<GlucoseKind>, fallEvaluated: Boolean = true) {
        val result = checkNotNull(assessGlucose(samples.toList(), now, low, high, rapid))
        check(result.triggered == expected) { "Expected $expected, got $result" }
        check(result.fallEvaluated == fallEvaluated) { "Unexpected trend availability: $result" }
    }
    fun row(minutes: Int, mg: Double?) = SensorSample(now + minutes * 60_000L, mg)

    checkTriggered(row(-5, 120.0), row(0, 114.0), expected = setOf(GlucoseKind.FALL))
    checkTriggered(row(-5, 119.0), row(-1, 120.0), row(0, 114.0), expected = emptySet())
    checkTriggered(row(-5, 120.0), row(0, 114.0), low = 7.0,
        expected = setOf(GlucoseKind.LOW, GlucoseKind.FALL))
    checkTriggered(row(-5, 120.0), row(0, 114.0), high = 6.0,
        expected = setOf(GlucoseKind.HIGH, GlucoseKind.FALL))
    checkTriggered(row(-5, 120.0), row(0, 114.0), rapid = false, expected = emptySet())
    checkTriggered(row(0, 80.0), high = 20.0, expected = emptySet(), fallEvaluated = false)
    checkTriggered(row(-1, 200.0), row(0, 114.0), expected = emptySet(), fallEvaluated = false)
    checkTriggered(row(-12, 180.0), row(0, 25.0), expected = emptySet(), fallEvaluated = false)
    checkTriggered(row(-5, null), row(0, 110.0), expected = emptySet(), fallEvaluated = false)
    checkTriggered(SensorSample(now - 313_000L, 121.0), row(0, 114.0),
        expected = setOf(GlucoseKind.FALL))
    checkTriggered(SensorSample(now - 340_000L, 170.0), row(0, 114.0),
        expected = emptySet(), fallEvaluated = false)
    check(assessGlucose(listOf(row(-11, 120.0)), now, 7.0, 10.0, true) == null)
    check(assessGlucose(listOf(row(1, 120.0)), now, 7.0, 10.0, true) == null)
    check(assessGlucose(listOf(row(-5, 120.0), row(0, null)), now, 7.0, 10.0, true) == null)
    check(assessGlucose(emptyList(), now, 7.0, 10.0, true) == null)
    println("Glucose alert smoke tests passed")
}
