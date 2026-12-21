(() => {
    const canvas = document.getElementById("centipede-canvas");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        canvas.style.display = "none";
        return;
    }

    // --- Easy Tweaks ---
    const CONFIG = {
        minViewportWidth: 0,    // completely paused & hidden on mobile
        segmentCount: 26,         // same long body length
        scaleFactor: 0.84,        // slightly smaller overall (tweak 0.7 - 1.0)
        baseSegmentSpacing: 28,   // spacing before scaleFactor
        baseTurnRadius: 152,      // wide, uncluttered U-turns
        maxJointBend: 0.22,       // max bend (rad) between adjacent plates
        patrolSpeed: 1.45,
        headerSafeZone: 105,
        fontFamily: '"Courier New", Consolas, "Lucida Console", monospace',

        // Dark grey chitin + subtle white highlights + dark blood red
        whiteGlint: "#d4d4d4",
        whiteSubtle: "#a8a8a8",
        greyHighlight: "#696969",
        greyMain: "#525252",
        greyMid: "#3e3e3e",
        greyShadow: "#2b2b2b",

        bloodBright: "#a31220",
        bloodMain: "#7a0c17",
        bloodDark: "#4f070f"
    };

    const GLYPH_HEAVY = "@#MWB8%&$HKX";
    const GLYPH_MID = "XHKNAZRE0SVO+=*YUTGPQDFx";
    const GLYPH_LIGHT = "xvcrsz+-~:;il/|\\<>{}[]()^";
    const GLYPH_SHADOW = ".,:-_'`~;=";
    const GLYPH_SPINE = "|IX!:+*^V";
    const GLYPH_ANTENNA = "~-=+*:.,'v";

    // Pre-bake one tiny radial blood-red glow sprite (replaces slow shadowBlur)
    const glowSprite = (() => {
        const c = document.createElement("canvas");
        const size = 64;
        c.width = size;
        c.height = size;
        const gctx = c.getContext("2d");
        const half = size * 0.5;
        const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0, "rgba(163, 18, 32, 0.7)");
        grad.addColorStop(0.38, "rgba(122, 12, 23, 0.32)");
        grad.addColorStop(1, "rgba(79, 7, 15, 0)");
        gctx.fillStyle = grad;
        gctx.fillRect(0, 0, size, size);
        return c;
    })();

    // Pre-compute antenna fade colors once (zero string allocations per frame)
    const ANT_COUNT = 15;
    const antColors = new Array(ANT_COUNT);
    for (let k = 0; k < ANT_COUNT; k++) {
        const u = k / (ANT_COUNT - 1);
        if (k < 3) {
            antColors[k] = k === 0 ? CONFIG.whiteSubtle : CONFIG.greyHighlight;
        } else if (k < 8) {
            antColors[k] = CONFIG.greyMain;
        } else if (k === ANT_COUNT - 1) {
            antColors[k] = CONFIG.bloodMain;
        } else {
            antColors[k] = `rgba(92,92,92,${(0.92 - u * 0.34).toFixed(2)})`;
        }
    }

    const EYE_OFFSETS = [
        { x: 13, y: 15, ch: "o" },
        { x: 18, y: 13.5, ch: "@" },
        { x: 16.5, y: 19.5, ch: "o" },
        { x: 10.5, y: 18.5, ch: "*" }
    ];

    let width = 0;
    let height = 0;
    let dpr = 1;
    let sizeScale = 1;
    let segSpacing = CONFIG.baseSegmentSpacing;
    let minTurnRadius = CONFIG.baseTurnRadius;
    let FONT = {};

    let segments = [];
    const glowQueue = [];
    let glowCount = 0;

    let time = 0;
    let walkPhase = 0;
    let tickFast = 0;
    let tickSlow = 0;
    let lastFont = "";
    let lastColor = "";

    let patrolState = "leftUp";
    let passesLeft = 1;
    let waypoint = { x: 100, y: 300 };
    let committedTurnDir = 0;

    let rafId = null;
    let lastFrame = performance.now();

    function rebuildFonts(scale) {
        const px = (base, min = 7) => Math.max(min, Math.round(base * scale));
        FONT = {
            plateBold: `bold ${px(13, 8)}px ${CONFIG.fontFamily}`,
            plate: `${px(12, 8)}px ${CONFIG.fontFamily}`,
            plateSmall: `${px(10, 7)}px ${CONFIG.fontFamily}`,
            rim: `bold ${px(12, 8)}px ${CONFIG.fontFamily}`,
            spine: `bold ${px(14, 9)}px ${CONFIG.fontFamily}`,
            spineNode: `bold ${px(12, 8)}px ${CONFIG.fontFamily}`,
            head: `bold ${px(14, 9)}px ${CONFIG.fontFamily}`,
            eye: `bold ${px(12, 8)}px ${CONFIG.fontFamily}`,
            fangHeavy: `bold ${px(14, 9)}px ${CONFIG.fontFamily}`,
            fangTip: `bold ${px(13, 8)}px ${CONFIG.fontFamily}`,
            legHeavy: `bold ${px(12, 8)}px ${CONFIG.fontFamily}`,
            legMid: `${px(11, 7)}px ${CONFIG.fontFamily}`,
            legThin: `${px(10, 7)}px ${CONFIG.fontFamily}`,
            claw: `bold ${px(11, 7)}px ${CONFIG.fontFamily}`,
            antenna: `${px(11, 7)}px ${CONFIG.fontFamily}`,
            spiracle: `bold ${px(10, 7)}px ${CONFIG.fontFamily}`
        };
    }

    // Fast 32-bit integer hash (no Math.sin calls)
    function hashInt(n) {
        let h = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
        h = h ^ (h >>> 16);
        return (h >>> 0) / 4294967296;
    }

    function pickGlyph(pool, seed, tick) {
        const localTick = tick + (seed & 7);
        const idxSeed = hashInt(seed + localTick * 31) > 0.72 ? seed + localTick * 19 : seed;
        return pool[(hashInt(idxSeed) * pool.length) | 0];
    }

    function normalizeAngle(a) {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    function setLocalTransform(x, y, angle) {
        const c = Math.cos(angle) * dpr;
        const s = Math.sin(angle) * dpr;
        ctx.setTransform(c, s, -s, c, x * dpr, y * dpr);
    }

    function resetTransform() {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawPlain(char, x, y, color, font) {
        if (font !== lastFont) {
            ctx.font = font;
            lastFont = font;
        }
        if (color !== lastColor) {
            ctx.fillStyle = color;
            lastColor = color;
        }
        ctx.fillText(char, x, y);
    }

    function queueGlow(segX, segY, segAngle, lx, ly, char, font, color, radius) {
        const c = Math.cos(segAngle);
        const s = Math.sin(segAngle);
        let item = glowQueue[glowCount];
        if (!item) {
            item = { x: 0, y: 0, angle: 0, char: "", font: "", color: "", radius: 0 };
            glowQueue[glowCount] = item;
        }
        item.x = segX + lx * c - ly * s;
        item.y = segY + lx * s + ly * c;
        item.angle = segAngle;
        item.char = char;
        item.font = font;
        item.color = color;
        item.radius = radius;
        glowCount++;
    }

    function drawSegmentLine(x1, y1, x2, y2, steps, pool, seedBase, color, font, skipFirst = false) {
        const start = skipFirst ? 1 : 0;
        for (let k = start; k <= steps; k++) {
            const t = steps === 0 ? 0 : k / steps;
            drawPlain(
                pickGlyph(pool, seedBase + k * 13, tickSlow),
                x1 + (x2 - x1) * t,
                y1 + (y2 - y1) * t,
                color,
                font
            );
        }
    }

    function getSafeFrame() {
        const padX = Math.round(90 * sizeScale);
        const topY = Math.round(CONFIG.headerSafeZone + 42 * sizeScale);
        const botY = Math.round(height - 78 * sizeScale);
        return {
            left: padX,
            right: Math.max(padX + minTurnRadius * 2, width - padX),
            top: topY,
            bottom: Math.max(topY + minTurnRadius * 2.1, botY)
        };
    }

    function updateWaypoint() {
        const f = getSafeFrame();
        switch (patrolState) {
            case "leftUp":       waypoint = { x: f.left, y: f.top + minTurnRadius }; break;
            case "leftDown":     waypoint = { x: f.left, y: f.bottom - minTurnRadius }; break;
            case "crossToRight": waypoint = { x: f.right - minTurnRadius, y: f.bottom }; break;
            case "rightUp":      waypoint = { x: f.right, y: f.top + minTurnRadius }; break;
            case "rightDown":    waypoint = { x: f.right, y: f.bottom - minTurnRadius }; break;
            case "crossToLeft":  waypoint = { x: f.left + minTurnRadius, y: f.bottom }; break;
        }
    }

    function chooseTurnDirection(x, y, angle) {
        const r = minTurnRadius;
        const cwX = x - Math.sin(angle) * r;
        const cwY = y + Math.cos(angle) * r;
        const ccwX = x + Math.sin(angle) * r;
        const ccwY = y - Math.cos(angle) * r;

        const clearance = (cx, cy) => Math.min(cx, width - cx, cy - CONFIG.headerSafeZone, height - cy);
        return clearance(cwX, cwY) >= clearance(ccwX, ccwY) ? 1 : -1;
    }

    function advancePatrolState() {
        switch (patrolState) {
            case "leftUp":
                patrolState = "leftDown";
                break;
            case "leftDown":
                if (passesLeft > 0) {
                    passesLeft--;
                    patrolState = "leftUp";
                } else {
                    patrolState = "crossToRight";
                }
                break;
            case "crossToRight":
                passesLeft = 1 + Math.floor(Math.random() * 2);
                patrolState = "rightUp";
                break;
            case "rightUp":
                patrolState = "rightDown";
                break;
            case "rightDown":
                if (passesLeft > 0) {
                    passesLeft--;
                    patrolState = "rightUp";
                } else {
                    patrolState = "crossToLeft";
                }
                break;
            case "crossToLeft":
                passesLeft = 1 + Math.floor(Math.random() * 2);
                patrolState = "leftUp";
                break;
        }
        committedTurnDir = 0;
        updateWaypoint();
    }

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        width = window.innerWidth;
        height = window.innerHeight;
        sizeScale = Math.max(0.64, Math.min(0.98, (width / 1440) * CONFIG.scaleFactor));
        segSpacing = CONFIG.baseSegmentSpacing * sizeScale;

        const usableH = Math.max(180, height - CONFIG.headerSafeZone - 80 * sizeScale);
        const usableW = Math.max(240, width - 180 * sizeScale);
        minTurnRadius = Math.min(CONFIG.baseTurnRadius * sizeScale, usableH * 0.36, usableW * 0.25);

        rebuildFonts(sizeScale);

        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;

        resetTransform();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        lastFont = "";
        lastColor = "";

        if (segments.length > 0) {
            const head = segments[0];
            head.x = Math.min(Math.max(head.x, 42 * sizeScale), Math.max(42 * sizeScale, width - 42 * sizeScale));
            head.y = Math.min(
                Math.max(head.y, CONFIG.headerSafeZone + 24 * sizeScale),
                Math.max(CONFIG.headerSafeZone + 24 * sizeScale, height - 42 * sizeScale)
            );
            updateWaypoint();
        }

        syncLoop();
    }

    function initCentipede() {
        segments = [];
        const f = getSafeFrame();
        const startX = f.left;
        const startY = Math.max(f.top + minTurnRadius + 24, f.bottom - minTurnRadius - 18);
        const startAngle = -Math.PI / 2;

        for (let i = 0; i < CONFIG.segmentCount; i++) {
            segments.push({
                x: startX,
                y: startY + i * segSpacing,
                angle: startAngle
            });
        }

        patrolState = "leftUp";
        passesLeft = 1;
        committedTurnDir = 0;
        updateWaypoint();
    }

    function update(dt) {
        if (segments.length === 0) return;

        const step = Math.min(dt * 60, 3);
        const head = segments[0];
        const f = getSafeFrame();
        const triggerDist = Math.max(44, 52 * sizeScale);

        const wpDist = Math.hypot(waypoint.x - head.x, waypoint.y - head.y);
        const reached =
            wpDist < triggerDist ||
            ((patrolState === "leftUp" || patrolState === "rightUp") && head.y <= f.top + minTurnRadius) ||
            ((patrolState === "leftDown" || patrolState === "rightDown") && head.y >= f.bottom - minTurnRadius) ||
            (patrolState === "crossToRight" && head.x >= f.right - minTurnRadius) ||
            (patrolState === "crossToLeft" && head.x <= f.left + minTurnRadius);

        if (reached) advancePatrolState();

        const targetAngle = Math.atan2(waypoint.y - head.y, waypoint.x - head.x);
        let diff = normalizeAngle(targetAngle - head.angle);

        if (committedTurnDir === 0 && Math.abs(diff) > 1.85) {
            committedTurnDir = chooseTurnDirection(head.x, head.y, head.angle);
        } else if (committedTurnDir !== 0 && Math.abs(diff) < 0.45) {
            committedTurnDir = 0;
        }

        time += dt;
        tickFast = (time * 1.65) | 0;
        tickSlow = (time * 1.15) | 0;

        if (committedTurnDir === 0 && Math.abs(diff) < 0.35) {
            diff = normalizeAngle(diff + Math.sin(time * 2.2) * 0.14);
        }

        const maxTurnRate = (CONFIG.patrolSpeed / minTurnRadius) * step;
        if (committedTurnDir !== 0) {
            head.angle = normalizeAngle(head.angle + committedTurnDir * maxTurnRate);
        } else {
            head.angle = normalizeAngle(head.angle + Math.max(-maxTurnRate, Math.min(maxTurnRate, diff)));
        }

        head.x += Math.cos(head.angle) * CONFIG.patrolSpeed * step;
        head.y += Math.sin(head.angle) * CONFIG.patrolSpeed * step;

        const hardPad = 34 * sizeScale;
        head.x = Math.min(Math.max(head.x, hardPad), width - hardPad);
        head.y = Math.min(Math.max(head.y, CONFIG.headerSafeZone + 20), height - hardPad);

        walkPhase += (0.075 + CONFIG.patrolSpeed * 0.1) * step;

        for (let i = 1; i < segments.length; i++) {
            const prev = segments[i - 1];
            const curr = segments[i];
            let angle = Math.atan2(prev.y - curr.y, prev.x - curr.x);
            const bend = normalizeAngle(angle - prev.angle);
            if (Math.abs(bend) > CONFIG.maxJointBend) {
                angle = prev.angle + Math.sign(bend) * CONFIG.maxJointBend;
            }
            curr.angle = angle;
            curr.x = prev.x - Math.cos(angle) * segSpacing;
            curr.y = prev.y - Math.sin(angle) * segSpacing;
        }
    }

    function drawLegsForSegment(seg, i, lastIndex, halfW) {
        const s = sizeScale;
        const t = i / lastIndex;
        const lenFactor = 0.8 + 0.25 * Math.sin(t * Math.PI);
        const sweepBack = t * 18 * s;

        setLocalTransform(seg.x, seg.y, seg.angle);

        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
            const sideSign = sideIdx === 0 ? -1 : 1;
            const legPhase = walkPhase - i * 0.58 + (sideSign === 1 ? Math.PI * 0.65 : 0);
            const stride = Math.sin(legPhase);
            const reach = lenFactor * (1 + Math.max(0, Math.cos(legPhase)) * 0.05);

            // Shorter, tighter 3-segment legs
            const p0x = -1 * s;
            const p0y = sideSign * (halfW - 5 * s);
            const p1x = (stride * 6 + 4) * s - sweepBack * 0.25;
            const p1y = sideSign * (halfW + 18 * s * reach);
            const p2x = (stride * 12 - 9) * s - sweepBack * 0.65;
            const p2y = sideSign * (halfW + 38 * s * reach);
            const p3x = (stride * 17 - 22) * s - sweepBack * 1.1;
            const p3y = sideSign * (halfW + 56 * s * reach);

            const seed = i * 97 + (sideSign > 0 ? 41 : 0);

            // Femur, tibia, and midpoint tarsus (non-overlapping draws)
            drawSegmentLine(p0x, p0y, p1x, p1y, 1, GLYPH_HEAVY, seed, CONFIG.greyHighlight, FONT.legHeavy);
            drawSegmentLine(p1x, p1y, p2x, p2y, 2, GLYPH_MID, seed + 29, CONFIG.greyMain, FONT.legMid, true);
            drawPlain(
                pickGlyph(GLYPH_LIGHT, seed + 61, tickSlow),
                (p2x + p3x) * 0.5,
                (p2y + p3y) * 0.5,
                CONFIG.greyMid,
                FONT.legThin
            );

            // Alternating white sheen & dark blood-red knee accents (since i is even)
            if (i % 4 === 2) {
                drawPlain("+", p1x, p1y, CONFIG.whiteSubtle, FONT.legThin);
            } else if (i % 6 === 0) {
                drawPlain(pickGlyph("*:+x", seed + 77, tickFast), p1x, p1y, CONFIG.bloodMain, FONT.claw);
            }
            if (i % 4 === 0) {
                drawPlain(pickGlyph(":+xo", seed + 88, tickFast), p2x, p2y, CONFIG.bloodMain, FONT.legMid);
            }

            const clawChar = sideSign === -1
                ? (stride >= 0 ? "/" : "^")
                : (stride >= 0 ? "\\" : "v");
            drawPlain(clawChar, p3x, p3y, i % 4 === 0 ? CONFIG.bloodBright : CONFIG.bloodDark, FONT.claw);
        }
    }

    function drawTail(tail) {
        const s = sizeScale;
        setLocalTransform(tail.x, tail.y, tail.angle);

        // Barbed rear terminal pincer legs
        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
            const sideSign = sideIdx === 0 ? -1 : 1;
            const sway = Math.sin(time * 2.4 + sideSign * 0.9) * 7 * s;
            const steps = 10;

            for (let k = 0; k <= steps; k++) {
                const u = k / steps;
                const tx = -(6 + u * 96) * s;
                const ty = sideSign * (10 + Math.sin(u * Math.PI * 0.72) * 40 + u * 8) * s + sway * u * u;
                const seed = 700 + k * 19 + sideSign * 13;

                let pool = GLYPH_HEAVY;
                let font = FONT.legHeavy;
                let color = CONFIG.greyHighlight;

                if (u > 0.7) {
                    pool = GLYPH_LIGHT;
                    font = FONT.legThin;
                    color = CONFIG.greyMid;
                } else if (u > 0.35) {
                    pool = GLYPH_MID;
                    font = FONT.legMid;
                    color = CONFIG.greyMain;
                }

                if (k === 2 || k === 5) color = CONFIG.whiteSubtle;

                if (k >= 3 && k <= 8 && k % 2 === 1) {
                    drawPlain(
                        sideSign === -1 ? "v" : "^",
                        tx + 2 * s,
                        ty - sideSign * 7 * s,
                        k === 5 ? CONFIG.bloodMain : CONFIG.greyShadow,
                        FONT.claw
                    );
                }

                if (k === steps) {
                    queueGlow(
                        tail.x,
                        tail.y,
                        tail.angle,
                        tx,
                        ty,
                        sideSign === -1 ? "<" : ">",
                        FONT.fangTip,
                        CONFIG.bloodBright,
                        16 * s
                    );
                } else {
                    const segCol = (k === 4 || k === 7) ? CONFIG.bloodMain : color;
                    drawPlain(pickGlyph(pool, seed, tickSlow), tx, ty, segCol, font);
                }
            }
        }

        // Tail telson shield
        const halfL = 12 * s;
        const halfW = 16 * s;
        for (let rx = -1; rx <= 1; rx++) {
            for (let ry = -1; ry <= 1; ry++) {
                drawPlain(
                    pickGlyph(ry === 0 ? GLYPH_SPINE : GLYPH_MID, 900 + rx * 11 + ry * 7, tickSlow),
                    rx * halfL * 0.7,
                    ry * halfW * 0.65,
                    ry === 0 ? CONFIG.bloodMain : CONFIG.greyMain,
                    ry === 0 ? FONT.spine : FONT.plateSmall
                );
            }
        }

        queueGlow(tail.x, tail.y, tail.angle, -4 * s, 0, "*", FONT.spineNode, CONFIG.bloodMain, 12 * s);
    }

    function drawTergite(seg, i, lastIndex) {
        const s = sizeScale;
        const isLong = (i & 1) === 0;
        const t = i / lastIndex;
        const taper = 0.76 + 0.24 * Math.sin(t * Math.PI);

        const halfW = (isLong ? 27 : 23.5) * taper * s;
        const halfL = (isLong ? 15.5 : 10.5) * s;
        const rows = isLong ? 3 : 2;
        const cols = 5;

        setLocalTransform(seg.x, seg.y, seg.angle);

        // Cleaner, sparser 3x5 / 2x5 chitin grid (better ASCII readability & faster)
        for (let r = 0; r < rows; r++) {
            const nx = rows === 1 ? 0 : ((r / (rows - 1)) * 2 - 1) * (isLong ? 0.88 : 0.65);
            const lx = nx * halfL;

            for (let c = 0; c < cols; c++) {
                if (c === 2) continue; // center groove reserved for red spine
                const ny = (c / (cols - 1)) * 2 - 1;
                if (nx * nx * 0.55 + ny * ny > 1.15) continue;

                const ly = ny * halfW;
                const absY = Math.abs(ny);
                const seed = i * 211 + r * 37 + c * 17;

                let pool = GLYPH_MID;
                let color = CONFIG.greyMain;
                let font = FONT.plate;

                if (r === 0 && isLong) {
                    pool = GLYPH_SHADOW;
                    color = CONFIG.greyShadow;
                    font = FONT.plateSmall;
                } else if (absY >= 0.85) {
                    pool = GLYPH_LIGHT;
                    color = isLong && r === 1 ? CONFIG.whiteSubtle : CONFIG.greyHighlight;
                    font = FONT.rim;
                } else {
                    pool = GLYPH_HEAVY;
                    color = isLong && r === 1 && absY < 0.6 ? CONFIG.whiteSubtle : CONFIG.greyHighlight;
                    font = FONT.plateBold;
                }

                drawPlain(pickGlyph(pool, seed, tickSlow), lx, ly, color, font);
            }
        }

        // Sharp subtle-white lateral keel spikes
        const spikeX = -halfL * 0.28;
        drawPlain("[", spikeX, -(halfW + 3.5 * s), CONFIG.whiteGlint, FONT.rim);
        drawPlain("]", spikeX, halfW + 3.5 * s, CONFIG.whiteGlint, FONT.rim);

        if (isLong) {
            drawPlain(":", 1 * s, -(halfW + 1.5 * s), CONFIG.bloodDark, FONT.spiracle);
            drawPlain(":", 1 * s, halfW + 1.5 * s, CONFIG.bloodDark, FONT.spiracle);
        }

        // Pulsing dark blood-red spine
        const pulse = Math.sin(time * 3.4 - i * 0.45);
        const midCh = pickGlyph(GLYPH_SPINE, i * 83 + 23, tickFast);
        if (isLong || pulse > 0.65) {
            queueGlow(seg.x, seg.y, seg.angle, 0, 0, midCh, FONT.spineNode, CONFIG.bloodMain, 14 * s);
        } else {
            drawPlain(midCh, 0, 0, CONFIG.bloodMain, FONT.spine);
        }
        if (isLong) {
            drawPlain(pickGlyph(GLYPH_SPINE, i * 83, tickFast), -halfL * 0.68, 0, CONFIG.bloodMain, FONT.spine);
            drawPlain(pickGlyph(GLYPH_SPINE, i * 83 + 46, tickFast), halfL * 0.68, 0, CONFIG.bloodMain, FONT.spine);
        }
    }

    function drawHead(head) {
        const s = sizeScale;
        setLocalTransform(head.x, head.y, head.angle);

        // 1. Sweeping dark-grey antennae with cached fade colors
        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
            const sideSign = sideIdx === 0 ? -1 : 1;
            for (let k = 0; k < ANT_COUNT; k++) {
                const u = k / (ANT_COUNT - 1);
                const wave = Math.sin(time * 2.5 - k * 0.46 + sideSign * 0.9) * (3 + u * 24) * s;
                const ax = (24 + k * 8.6) * s;
                const ay = sideSign * (13 + u * 44) * s + wave;

                const pool = k < 3 ? GLYPH_HEAVY : (k < 8 ? GLYPH_MID : GLYPH_ANTENNA);
                const font = k < 3 ? FONT.legHeavy : (k < 8 ? FONT.legMid : FONT.antenna);
                drawPlain(pickGlyph(pool, 1200 + k * 19 + sideSign * 7, tickFast), ax, ay, antColors[k], font);
            }
        }

        // 2. Curved venomous forcipules (dark grey jaws, white rim, blood-red tips)
        const bite = Math.sin(time * 2.8);
        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
            const sideSign = sideIdx === 0 ? -1 : 1;
            const pts = [
                { x: 16 * s, y: sideSign * 17 * s },
                { x: 31 * s, y: sideSign * 26 * s },
                { x: 47 * s, y: sideSign * (22 - bite * 2.1) * s },
                { x: 59 * s, y: sideSign * (10.5 - bite * 3.8) * s },
                { x: 63 * s, y: sideSign * (2.6 - bite * 4.8) * s }
            ];

            for (let j = 0; j < pts.length - 1; j++) {
                const a = pts[j];
                const b = pts[j + 1];
                const color = j === 1 ? CONFIG.whiteSubtle : (j === 0 ? CONFIG.greyHighlight : CONFIG.greyMain);
                drawSegmentLine(a.x, a.y, b.x, b.y, 2, j < 2 ? GLYPH_HEAVY : GLYPH_MID, 1500 + j * 31 + sideSign * 11, color, FONT.fangHeavy, j > 0);
                if (j === 1 || j === 2) {
                    drawPlain(
                        sideSign === -1 ? "v" : "^",
                        (a.x + b.x) * 0.5,
                        (a.y + b.y) * 0.5 - sideSign * 5.2 * s,
                        CONFIG.bloodMain,
                        FONT.claw
                    );
                }
            }

            const tip = pts[pts.length - 1];
            queueGlow(
                head.x,
                head.y,
                head.angle,
                tip.x,
                tip.y,
                sideSign === -1 ? "V" : "^",
                FONT.fangTip,
                CONFIG.bloodBright,
                19 * s
            );
        }

        // 3. Dark grey armored cephalic shield with faint white brow ridge
        const headL = 28 * s;
        const headW = 23 * s;
        for (let r = -2; r <= 2; r++) {
            const nx = r * 0.5;
            const lx = nx * headL * 0.72 + 4 * s;
            for (let c = -2; c <= 2; c++) {
                const ny = c * 0.5;
                if (nx * nx * 0.6 + ny * ny > 1.08) continue;

                const seed = 2000 + r * 43 + c * 19;
                let pool = GLYPH_HEAVY;
                let col = CONFIG.greyHighlight;
                let font = FONT.head;

                if (c === 0) {
                    pool = GLYPH_SPINE;
                    col = r < 0 ? CONFIG.bloodMain : CONFIG.greyShadow;
                } else if (r === 2 && Math.abs(c) === 1) {
                    col = CONFIG.whiteGlint;
                } else if (Math.abs(ny) >= 0.9) {
                    pool = GLYPH_MID;
                    col = CONFIG.greyMain;
                    font = FONT.rim;
                } else if (nx < -0.5) {
                    col = CONFIG.greyMid;
                }

                drawPlain(pickGlyph(pool, seed, tickSlow), lx, ny * headW * 0.88, col, font);
            }
        }

        // 4. Multi-ocelli blood-red eye clusters (4 per side)
        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
            const sideSign = sideIdx === 0 ? -1 : 1;
            for (let e = 0; e < EYE_OFFSETS.length; e++) {
                const eo = EYE_OFFSETS[e];
                queueGlow(
                    head.x,
                    head.y,
                    head.angle,
                    eo.x * s,
                    sideSign * eo.y * s,
                    eo.ch,
                    FONT.eye,
                    CONFIG.bloodBright,
                    18 * s
                );
            }
        }
    }

    function render() {
        resetTransform();
        ctx.clearRect(0, 0, width, height);
        if (segments.length === 0) return;

        glowCount = 0;
        const lastIndex = segments.length - 1;

        // Pass 1: HALF the legs (alternating even long plates = 12 pairs / 24 legs)
        for (let i = lastIndex - 1; i >= 2; i -= 2) {
            const taper = 0.76 + 0.24 * Math.sin((i / lastIndex) * Math.PI);
            drawLegsForSegment(segments[i], i, lastIndex, 27 * taper * sizeScale);
        }

        // Pass 2: Barbed terminal pincer legs & tail shield
        drawTail(segments[lastIndex]);

        // Pass 3: Overlapping dark grey chitin armor plates & blood-red spine
        for (let i = lastIndex - 1; i >= 1; i--) {
            drawTergite(segments[i], i, lastIndex);
        }

        // Pass 4: Skull, snapping forcipules, sweeping antennae
        drawHead(segments[0]);

        // Pass 5a: Fast pre-rendered radial glow sprites (zero shadowBlur cost)
        resetTransform();
        for (let i = 0; i < glowCount; i++) {
            const g = glowQueue[i];
            const r = g.radius;
            ctx.drawImage(glowSprite, g.x - r, g.y - r, r * 2, r * 2);
        }

        // Pass 5b: Crisp foreground glowing glyphs
        for (let i = 0; i < glowCount; i++) {
            const g = glowQueue[i];
            setLocalTransform(g.x, g.y, g.angle);
            drawPlain(g.char, 0, 0, g.color, g.font);
        }
    }

    function loop(now) {
        const dt = Math.min((now - lastFrame) / 1000, 0.05);
        lastFrame = now;
        update(dt);
        render();
        rafId = requestAnimationFrame(loop);
    }

    function syncLoop() {
        const shouldRun = width >= CONFIG.minViewportWidth && !document.hidden;
        if (shouldRun && rafId === null) {
            lastFrame = performance.now();
            rafId = requestAnimationFrame(loop);
        } else if (!shouldRun && rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
            if (width < CONFIG.minViewportWidth) {
                resetTransform();
                ctx.clearRect(0, 0, width, height);
            }
        }
    }

    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", syncLoop);

    resize();
    initCentipede();
    syncLoop();
})();