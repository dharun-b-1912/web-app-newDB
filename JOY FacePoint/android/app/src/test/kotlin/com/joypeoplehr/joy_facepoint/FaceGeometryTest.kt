package com.joypeoplehr.joy_facepoint

import org.junit.Assert.assertEquals
import org.junit.Test

class FaceGeometryTest {
    @Test
    fun letterboxMapsBack() {
        val l = FaceGeometry.letterbox(480, 720)
        val p = l.toSource(Point(l.padX + 240 * l.scale, l.padY + 360 * l.scale))
        assertEquals(240f, p.x, 0.5f)
        assertEquals(360f, p.y, 0.5f)
    }

    @Test
    fun transformRecoversRotationScaleShift() {
        val t = FaceGeometry.SFACE_TEMPLATE
        val src = t.map { Point(-2f * it.y + 300f, 2f * it.x + 40f) } // 90 deg, x2, shifted
        val m = FaceGeometry.similarityTransform(src, t)
        src.zip(t).forEach { (s, d) ->
            assertEquals(d.x, m[0] * s.x + m[1] * s.y + m[2], 0.01f)
            assertEquals(d.y, m[3] * s.x + m[4] * s.y + m[5], 0.01f)
        }
    }

    @Test
    fun nmsKeepsTwoSeparateFacesAndDropsOverlaps() {
        val boxes = listOf(
            Box(0f, 0f, 100f, 100f, 0.9f),
            Box(5f, 5f, 105f, 105f, 0.8f),
            Box(300f, 0f, 400f, 100f, 0.7f),
        )
        assertEquals(listOf(0.9f, 0.7f), FaceGeometry.nms(boxes, 0.3f).map { it.score })
    }

    @Test
    fun livenessCropIsScaledAroundTheFace() {
        val c = FaceGeometry.livenessCrop(Box(450f, 450f, 550f, 550f, 1f), 1000, 1000)
        assertEquals(Box(365f, 365f, 635f, 635f, 1f), c)
    }

    @Test
    fun livenessCropShrinksAndShiftsInsideTheImage() {
        // 2.7 x 200 = 540 > 300 wide: scale drops to fit, then the box is pushed back inside.
        val c = FaceGeometry.livenessCrop(Box(0f, 0f, 200f, 200f, 1f), 300, 600)
        assertEquals(0f, c.left, 0.5f)
        assertEquals(0f, c.top, 0.5f)
        assertEquals(300f, c.right, 1.5f)
        assertEquals(300f, c.bottom, 1.5f)
    }
}
