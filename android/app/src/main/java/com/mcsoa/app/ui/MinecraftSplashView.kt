package com.mcsoa.app.ui

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.Typeface
import android.os.SystemClock
import android.util.AttributeSet
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin

/**
 * Minecraft-styled launch & loading splash animation ("Block Drop & XP Burst").
 * Loops smoothly until finishAndDismiss() is called. If loading takes longer than 5 seconds,
 * smoothly reveals a status line underneath showing what MCSOA is currently doing.
 */
class MinecraftSplashView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private val cycleDurationMs = 1250f
    private val minShowMs = 850L
    private val statusRevealDelayMs = 5000L
    private val fadeOutDurationMs = 240L

    private var startedAtMs = 0L
    private var cycleElapsedMs = 0f
    private var totalElapsedMs = 0L
    private var statusMessage: String = "Starting MCSOA..."
    private var dismissRequested = false
    private var fadeOutStartedAtMs = 0L

    private var animator: ValueAnimator? = null

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    private val subtitlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#9BA1A6")
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
    }
    private val statusPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#4ADE80")
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    private val path = Path()

    private data class BurstParticle(
        val angle: Float,
        val distDp: Float,
        val sizeDp: Float,
        val color: Int
    )

    private val burstParticles = listOf(
        BurstParticle(-2.6f, 72f, 7f, Color.parseColor("#4ADE80")),
        BurstParticle(-2.0f, 60f, 6f, Color.parseColor("#A3E635")),
        BurstParticle(-1.1f, 68f, 5.5f, Color.parseColor("#86EFAC")),
        BurstParticle(-0.5f, 76f, 7f, Color.parseColor("#22C55E")),
        BurstParticle(0.3f, 64f, 6f, Color.parseColor("#BEF264")),
        BurstParticle(1.0f, 56f, 5.5f, Color.parseColor("#4ADE80")),
        BurstParticle(2.2f, 62f, 6f, Color.parseColor("#34D399")),
        BurstParticle(2.8f, 70f, 5.5f, Color.parseColor("#A3E635"))
    )

    fun startLoadingLoop(initialStatus: String = "Starting MCSOA...") {
        statusMessage = initialStatus
        dismissRequested = false
        fadeOutStartedAtMs = 0L
        if (visibility == VISIBLE && animator?.isRunning == true) {
            return
        }
        startedAtMs = SystemClock.uptimeMillis()
        totalElapsedMs = 0L
        cycleElapsedMs = 0f
        alpha = 1f
        visibility = VISIBLE

        animator?.cancel()
        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1000L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                val now = SystemClock.uptimeMillis()
                totalElapsedMs = now - startedAtMs
                cycleElapsedMs = (totalElapsedMs % cycleDurationMs.toLong()).toFloat()

                if (dismissRequested && fadeOutStartedAtMs == 0L && totalElapsedMs >= minShowMs) {
                    fadeOutStartedAtMs = now
                }
                if (fadeOutStartedAtMs > 0L) {
                    val fadeT = ((now - fadeOutStartedAtMs).toFloat() / fadeOutDurationMs).coerceIn(0f, 1f)
                    alpha = 1f - fadeT
                    if (fadeT >= 1f) {
                        stopImmediately()
                        return@addUpdateListener
                    }
                }
                invalidate()
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationCancel(animation: Animator) {
                    // handled by stopImmediately
                }
            })
            start()
        }
    }

    fun updateStatus(message: String) {
        if (message.isNotBlank()) {
            statusMessage = message
        }
    }

    fun finishAndDismiss() {
        if (visibility != VISIBLE) return
        dismissRequested = true
        if (animator?.isRunning != true) {
            stopImmediately()
        }
    }

    fun hideImmediately() {
        stopImmediately()
    }

    private fun stopImmediately() {
        animator?.cancel()
        animator = null
        dismissRequested = false
        fadeOutStartedAtMs = 0L
        visibility = GONE
        alpha = 1f
    }

    override fun onDetachedFromWindow() {
        animator?.cancel()
        animator = null
        super.onDetachedFromWindow()
    }

    private fun easeOutBack(t: Float): Float {
        val c1 = 1.70158f
        val c3 = c1 + 1f
        return 1f + c3 * (t - 1f).pow(3) + c1 * (t - 1f).pow(2)
    }

    private fun easeOutCubic(t: Float): Float = 1f - (1f - t).pow(3)

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val density = resources.displayMetrics.density

        // Radial dark background
        bgPaint.shader = RadialGradient(
            w * 0.5f,
            h * 0.44f,
            maxOf(w, h) * 0.65f,
            Color.parseColor("#192228"),
            Color.parseColor("#101318"),
            Shader.TileMode.CLAMP
        )
        canvas.drawRect(0f, 0f, w, h, bgPaint)

        val cx = w * 0.5f
        val cy = h * 0.43f
        val baseSize = minOf(w, h) * 0.14f

        val isFirstCycle = totalElapsedMs < cycleDurationMs.toLong()
        val blockY: Float
        val scale: Float
        val shadowAlpha: Int

        if (isFirstCycle) {
            // First cycle: energetic drop-in with spring bounce
            val dropT = (cycleElapsedMs / 380f).coerceIn(0f, 1f)
            val easedDrop = easeOutBack(dropT)
            blockY = cy - (1f - easedDrop) * (105f * density)
            scale = 0.55f + 0.45f * easedDrop.coerceAtMost(1f)
            shadowAlpha = (95f * dropT).toInt().coerceIn(0, 100)
        } else {
            // Subsequent loop cycles: smooth hop + bounce + XP burst each cycle
            val hopT = (cycleElapsedMs / cycleDurationMs).coerceIn(0f, 1f)
            val hop = if (hopT < 0.35f) {
                val u = hopT / 0.35f
                sin(u * PI).toFloat() * (22f * density)
            } else {
                0f
            }
            blockY = cy - hop
            scale = 1f - (hop / (180f * density))
            shadowAlpha = (95f - hop * 1.4f).toInt().coerceIn(45, 100)
        }

        val s = baseSize * scale

        // Ground shadow
        paint.color = Color.BLACK
        paint.alpha = shadowAlpha
        val shRx = s * 1.05f
        val shRy = s * 0.30f
        val shY = cy + baseSize * 1.38f
        canvas.drawOval(cx - shRx, shY - shRy, cx + shRx, shY + shRy, paint)
        paint.alpha = 255

        // XP Burst particles on every cycle (starts at 260ms of each cycle)
        if (cycleElapsedMs > 260f && cycleElapsedMs < 820f) {
            val pT = ((cycleElapsedMs - 260f) / 560f).coerceIn(0f, 1f)
            val pE = easeOutCubic(pT)
            val pAlpha = ((1f - pT) * 255f).toInt().coerceIn(0, 255)
            for (p in burstParticles) {
                val dist = p.distDp * density * pE
                val px = cx + cos(p.angle) * dist
                val py = cy + sin(p.angle) * dist - pT * (16f * density)
                val half = p.sizeDp * density * 0.5f
                paint.color = p.color
                paint.alpha = pAlpha
                canvas.drawRect(px - half, py - half, px + half, py + half, paint)
            }
            paint.alpha = 255
        }

        drawGrassBlock(canvas, cx, blockY, s)

        // Title & subtitle reveal once on the first cycle and stay solid during loops
        val textT = ((totalElapsedMs - 260f) / 300f).coerceIn(0f, 1f)
        val textE = easeOutCubic(textT)
        val textAlpha = (textE * 255f).toInt().coerceIn(0, 255)

        val titleY = cy + baseSize * 2.35f - (1f - textE) * (12f * density)
        titlePaint.textSize = 30f * density
        titlePaint.alpha = textAlpha
        canvas.drawText("MCSOA", cx, titleY, titlePaint)

        subtitlePaint.textSize = 13.5f * density
        subtitlePaint.alpha = textAlpha
        canvas.drawText(
            "Minecraft Server On Anything",
            cx,
            titleY + 22f * density,
            subtitlePaint
        )

        // After 5 seconds of loading, smoothly fade in live status text underneath
        if (totalElapsedMs >= statusRevealDelayMs) {
            val stT = ((totalElapsedMs - statusRevealDelayMs).toFloat() / 350f).coerceIn(0f, 1f)
            statusPaint.textSize = 13f * density
            statusPaint.alpha = (stT * 235f).toInt().coerceIn(0, 235)
            canvas.drawText(statusMessage, cx, titleY + 54f * density, statusPaint)
        }
    }

    private fun drawGrassBlock(canvas: Canvas, cx: Float, cy: Float, s: Float) {
        val dx = s * cos(PI / 6.0).toFloat()
        val dy = s * 0.5f

        val topX = cx
        val topY = cy - s
        val leftX = cx - dx
        val leftY = cy - dy
        val rightX = cx + dx
        val rightY = cy - dy
        val midX = cx
        val midY = cy
        val botLeftX = cx - dx
        val botLeftY = cy + dy
        val botRightX = cx + dx
        val botRightY = cy + dy
        val botX = cx
        val botY = cy + s

        drawQuad(canvas, topX, topY, rightX, rightY, midX, midY, leftX, leftY, Color.parseColor("#4ADE80"))
        drawTopPixel(canvas, topX, topY, rightX, rightY, leftX, leftY, 0.22f, 0.28f, 0.22f, Color.parseColor("#22C55E"))
        drawTopPixel(canvas, topX, topY, rightX, rightY, leftX, leftY, 0.55f, 0.18f, 0.20f, Color.parseColor("#86EFAC"))
        drawTopPixel(canvas, topX, topY, rightX, rightY, leftX, leftY, 0.45f, 0.58f, 0.22f, Color.parseColor("#16A34A"))

        drawQuad(canvas, leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, Color.parseColor("#8B5A2B"))
        drawSidePixel(canvas, leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.18f, 0.48f, 0.24f, 0.20f, Color.parseColor("#6E441F"))
        drawSidePixel(canvas, leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.58f, 0.62f, 0.22f, 0.20f, Color.parseColor("#A46D3B"))
        drawSidePixel(canvas, leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.00f, 0.00f, 1.00f, 0.24f, Color.parseColor("#22C55E"))
        drawSidePixel(canvas, leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.25f, 0.24f, 0.25f, 0.12f, Color.parseColor("#22C55E"))

        drawQuad(canvas, midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, Color.parseColor("#6B421E"))
        drawSidePixel(canvas, midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.22f, 0.52f, 0.22f, 0.18f, Color.parseColor("#543316"))
        drawSidePixel(canvas, midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.00f, 0.00f, 1.00f, 0.24f, Color.parseColor("#16A34A"))
        drawSidePixel(canvas, midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.55f, 0.24f, 0.24f, 0.10f, Color.parseColor("#16A34A"))
    }

    private fun drawQuad(
        canvas: Canvas,
        x1: Float, y1: Float,
        x2: Float, y2: Float,
        x3: Float, y3: Float,
        x4: Float, y4: Float,
        color: Int
    ) {
        path.reset()
        path.moveTo(x1, y1)
        path.lineTo(x2, y2)
        path.lineTo(x3, y3)
        path.lineTo(x4, y4)
        path.close()
        paint.color = color
        canvas.drawPath(path, paint)
    }

    private fun drawTopPixel(
        canvas: Canvas,
        topX: Float, topY: Float,
        rightX: Float, rightY: Float,
        leftX: Float, leftY: Float,
        u: Float, v: Float, size: Float,
        color: Int
    ) {
        val ux = rightX - topX
        val uy = rightY - topY
        val vx = leftX - topX
        val vy = leftY - topY
        val x1 = topX + ux * u + vx * v
        val y1 = topY + uy * u + vy * v
        drawQuad(
            canvas,
            x1, y1,
            x1 + ux * size, y1 + uy * size,
            x1 + ux * size + vx * size, y1 + uy * size + vy * size,
            x1 + vx * size, y1 + vy * size,
            color
        )
    }

    private fun drawSidePixel(
        canvas: Canvas,
        tlX: Float, tlY: Float,
        trX: Float, trY: Float,
        brX: Float, brY: Float,
        blX: Float, blY: Float,
        u: Float, v: Float,
        du: Float, dv: Float,
        color: Int
    ) {
        val ux = trX - tlX
        val uy = trY - tlY
        val vx = blX - tlX
        val vy = blY - tlY
        val x1 = tlX + ux * u + vx * v
        val y1 = tlY + uy * u + vy * v
        drawQuad(
            canvas,
            x1, y1,
            x1 + ux * du, y1 + uy * du,
            x1 + ux * du + vx * dv, y1 + uy * du + vy * dv,
            x1 + vx * dv, y1 + vy * dv,
            color
        )
    }
}
