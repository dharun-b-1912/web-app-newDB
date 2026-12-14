package com.joypeoplehr.joy_facepoint

/** Camera frames arrive as YUV 4:2:0 planes in sensor orientation. */
object FrameConverter {
    /** ARGB pixels turned [rotation] degrees clockwise; width and height swap at 90 and 270. */
    fun toArgb(
        y: ByteArray, yRow: Int,
        u: ByteArray, v: ByteArray, uvRow: Int, uvPixel: Int,
        width: Int, height: Int, rotation: Int
    ): IntArray {
        val out = IntArray(width * height)
        for (row in 0 until height) {
            for (col in 0 until width) {
                val luma = y[row * yRow + col].toInt() and 0xFF
                val chroma = (row / 2) * uvRow + (col / 2) * uvPixel
                val cb = (u[chroma].toInt() and 0xFF) - 128
                val cr = (v[chroma].toInt() and 0xFF) - 128
                val r = (luma + 1.402f * cr).toInt().coerceIn(0, 255)
                val g = (luma - 0.344f * cb - 0.714f * cr).toInt().coerceIn(0, 255)
                val b = (luma + 1.772f * cb).toInt().coerceIn(0, 255)
                val at = when (rotation) {
                    90 -> col * height + (height - 1 - row)
                    180 -> (height - 1 - row) * width + (width - 1 - col)
                    270 -> (width - 1 - col) * height + row
                    else -> row * width + col
                }
                out[at] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
            }
        }
        return out
    }
}
