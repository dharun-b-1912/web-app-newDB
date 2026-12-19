package com.joypeoplehr.joy_facepoint

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class FrameConverterTest {
    // A 4x2 grey frame whose brightness is its position, with padded rows.
    private val y = byteArrayOf(10, 20, 30, 40, 0, 50, 60, 70, 80, 0)
    private val grey = byteArrayOf(-128, -128, -128, -128)

    private fun lumas(rotation: Int) =
        FrameConverter.toArgb(y, 5, grey, grey, 2, 1, 4, 2, rotation).map { it and 0xFF }.toIntArray()

    @Test
    fun keepsPixelsAndSkipsRowPadding() =
        assertArrayEquals(intArrayOf(10, 20, 30, 40, 50, 60, 70, 80), lumas(0))

    @Test
    fun turnsClockwise() {
        assertArrayEquals(intArrayOf(50, 10, 60, 20, 70, 30, 80, 40), lumas(90))
        assertArrayEquals(intArrayOf(80, 70, 60, 50, 40, 30, 20, 10), lumas(180))
        assertArrayEquals(intArrayOf(40, 80, 30, 70, 20, 60, 10, 50), lumas(270))
    }

    @Test
    fun readsColourFromInterleavedPlanes() {
        // One 2x2 block, chroma pixel stride 2: V high means red.
        val pixel = FrameConverter.toArgb(
            byteArrayOf(100, 100, 100, 100), 2,
            byteArrayOf(-128, 0), byteArrayOf(-56, 0), 2, 2, 2, 2, 0
        )[0]
        val r = (pixel shr 16) and 0xFF
        val b = pixel and 0xFF
        assertEquals(true, r > 180 && b in 90..110)
    }
}
