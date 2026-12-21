(() => {
    const canvas = document.getElementById("centipede-canvas");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");

    // Respect OS reduced-motion preferences
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        canvas.style.display = "none";
        return;
    }

    // --- Easy Tweaks ---
    const CONFIG = {
        minViewportWidth: 769,    // hide on narrow phones
        segmentCount: 26,         // body plates (tail is last index)
        baseSegmentSpacing: 28,   // px between plates at 1440px screen width
        baseTurnRadius: 158,      // wider = larger, cleaner U-turns (never folds back)
        maxJointBend: 0.22,       // max angle (radians) between adjacent plates
        patrolSpeed: 1.45,        // calm, steady crawling speed
        headerSafeZone: 105,      // stays below sticky header
        fontFamily: '"Courier New", Consolas, "Lucida Console", monospace',

        // Dark grey chitin + subtle white highlights + dark blood red
        whiteGlint: "#d4d4d4",    // sparse sharp accents (spikes, brow, fang rim)
        whiteSubtle: "#a8a8a8",   // soft glossy ridge sheen
        greyHighlight: "#696969", // raised carapace plates & upper legs
        greyMain: "#525252",      // core body armor
        greyMid: "#3e3e3e",       // mid-shell fill & outer legs
        greyShadow: "#2b2b2b",    // overlap creases & leg tips

        bloodBright: "#a31220",   // eyes, fang tips, terminal pincers
        bloodMain: "#7a0c17",     // dorsal spine, knee accents, claws
        bloodDark: "#4f070f",     // subtle breathing pores & dim claws
        bloodGlow: "#8f0d1b"      // deep blood-red glow tint
    };

    // Rich ASCII character pools (letters, digits, signs, structural marks)
    const GLYPH_HEAVY = "@#MWB8%&$HKX";
    const GLYPH_MID = "XHKNAZRE0SVO+=*YUTGPQDFx";
    const GLYPH_LIGHT = "xvcrsz+-~:;il/|\\<>{}[]()^";
    const GLYPH_SHADOW = ".,:-_'`~;=";
    const GLYPH_SPINE = "|IX!:+*^V";
    const GLYPH_ANTENNA = "~-=+*:.,'v";

    let width = 0;
    let height = 0;
    let sizeScale = 1;
    let segSpacing = CONFIG.baseSegmentSpacing;
    let minTurnRadius = CONFIG.baseTurnRadius;
    let FONT = {};

    let segments = [];
    const glowQueue = [];
    let time = 0;
    let walkPhase = 0;

    // Clean perimeter-based route: vertical sweeps on sides, crosses along bottom
    let patrolState = "leftUp"; // "leftUp" | "leftDown" | "crossToRight" | "rightUp" | "rightDown" | "crossToLeft"
    let passesLeft = 1;
    let waypoint = { x: 102, y: 310 };
    let committedTurnDir = 0;   // -1 (CCW) or +1 (CW), prevents ±180° flip-flopping

    let lastFrame = performance.now();

    function rebuildFonts(scale) {
        const px = (base, min = 7) => Math.max(min, Math.round(base * scale));
        FONT = {
            plateBold: `bold ${px(13, 9)}px ${CONFIG.fontFamily}`,
            plate: `${px(12, 8)}px ${CONFIG.fontFamily}`,
            plateSmall: `${px(10, 7)}px ${CONFIG.fontFamily}`,
            rim: `bold ${px(12, 8)}px ${CONFIG.fontFamily}`,
            spine: `bold ${px(14, 9)}px ${CONFIG.fontFamily}`,
            spineNode: `bold ${px(12, 8)}px ${CONFIG.fontFamily}`,
            head: `bold ${px(14, 9)}px ${CONFIG.fontFamily}`,
            eye: `bold ${px(12, 9)}px ${CONFIG.fontFamily}`,
            fangHeavy: `bold ${px(14, 9)}px ${CONFIG.fontFamily}`,
            fangTip: `bold ${px(13, 9)}px ${CONFIG.fontFamily}`,
            legHeavy: `bold ${px(12, 8)}px ${CONFIG.fontFamily}`,
            legMid: `${px(11, 8)}px ${CONFIG.fontFamily}`,
            legThin: `${px(10, 7)}px ${CONFIG.fontFamily}`,
            claw: `bold ${px(11, 8)}px ${CONFIG.fontFamily}`,
            antenna: `${px(11, 8)}px ${CONFIG.fontFamily}`,
            spiracle: `bold ${px(10, 7)}px ${CONFIG.fontFamily}`
        };
    }

    function hash(n) {
        const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
        return x - Math.floor(x);
    }

    function pickGlyph(pool, seed, shimmerRate = 1.3) {
        const tick = Math.floor(time * shimmerRate + hash(seed) * 18);
        const morph = hash(seed * 3.17 + tick * 7.31) > 0.72 ? tick * 1.9 : 0;
        const idx = Math.floor(hash(seed + morph) * pool.length);
        return pool[idx];
    }

    function normalizeAngle(a) {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    function getSafeFrame() {
        const padX = Math.round(102 * sizeScale);
        const topY = Math.round(CONFIG.headerSafeZone + 48 * sizeScale);
        const botY = Math.round(height - 92 * sizeScale);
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
            case "leftUp":
                waypoint = { x: f.left, y: f.top + minTurnRadius };
                break;
            case "leftDown":
                waypoint = { x: f.left, y: f.bottom - minTurnRadius };
                break;
            case "crossToRight":
                waypoint = { x: f.right - minTurnRadius, y: f.bottom };
                break;
            case "rightUp":
                waypoint = { x: f.right, y: f.top + minTurnRadius };
                break;
            case "rightDown":
                waypoint = { x: f.right, y: f.bottom - minTurnRadius };
                break;
            case "crossToLeft":
                waypoint = { x: f.left + minTurnRadius, y: f.bottom };
                break;
        }
    }

    // Picks whichever turning circle (+1 CW or -1 CCW) has the most open room inside the screen
    function chooseTurnDirection(x, y, angle) {
        const r = minTurnRadius;
        const cwX = x - Math.sin(angle) * r;
        const cwY = y + Math.cos(angle) * r;
        const ccwX = x + Math.sin(angle) * r;
        const ccwY = y - Math.cos(angle) * r;

        const clearance = (cx, cy) => Math.min(
            cx,
            width - cx,
            cy - CONFIG.headerSafeZone,
            height - cy
        );

        return clearance(cwX, cwY) >= clearance(ccwX, ccwY) ? 1 : -1;
    }

    function advancePatrolState() {
        switch (patrolState) {
            case "leftUp":
                patrolState = "leftDown";
                break;
            case "leftDown":
                if (passesLeft > 0) {
                    passesLeft -= 1;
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
                    passesLeft -= 1;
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
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        sizeScale = Math.max(0.75, Math.min(1.18, width / 1440));
        segSpacing = CONFIG.baseSegmentSpacing * sizeScale;

        const usableH = Math.max(180, height - CONFIG.headerSafeZone - 90 * sizeScale);
        const usableW = Math.max(260, width - 196 * sizeScale);
        minTurnRadius = Math.min(CONFIG.baseTurnRadius * sizeScale, usableH * 0.36, usableW * 0.25);

        rebuildFonts(sizeScale);

        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // Only clamp the head on resize so trailing segments never pile onto one spot
        if (segments.length > 0) {
            const head = segments[0];
            head.x = Math.min(Math.max(head.x, 45 * sizeScale), Math.max(45 * sizeScale, width - 45 * sizeScale));
            head.y = Math.min(
                Math.max(head.y, CONFIG.headerSafeZone + 28 * sizeScale),
                Math.max(CONFIG.headerSafeZone + 28 * sizeScale, height - 45 * sizeScale)
            );
            updateWaypoint();
        }
    }

    function initCentipede() {
        segments = [];
        const f = getSafeFrame();
        const startX = f.left;
        const startY = Math.max(f.top + minTurnRadius + 30, f.bottom - minTurnRadius - 20);
        const startAngle = -Math.PI / 2;

        // Body trails cleanly straight behind head (glides smoothly up from lower-left edge)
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

    function drawPlain(char, x, y, color, font) {
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.fillText(char, x, y);
    }

    function queueGlow(segX, segY, segAngle, lx, ly, char, font, color, blur) {
        const c = Math.cos(segAngle);
        const s = Math.sin(segAngle);
        glowQueue.push({
            x: segX + lx * c - ly * s,
            y: segY + lx * s + ly * c,
            angle: segAngle,
            char,
            font,
            color,
            blur
        });
    }

    function drawSegmentLine(x1, y1, x2, y2, steps, pool, seedBase, color, font) {
        for (let k = 0; k <= steps; k++) {
            const t = steps === 0 ? 0 : k / steps;
            const lx = x1 + (x2 - x1) * t;
            const ly = y1 + (y2 - y1) * t;
            const ch = pickGlyph(pool, seedBase + k * 13.7, 1.4);
            drawPlain(ch, lx, ly, color, font);
        }
    }

    function update(dt) {
        if (width < CONFIG.minViewportWidth || segments.length === 0) return;

        const step = Math.min(dt * 60, 3);
        const head = segments[0];
        const f = getSafeFrame();
        const triggerDist = Math.max(48, 56 * sizeScale);

        const wpDx = waypoint.x - head.x;
        const wpDy = waypoint.y - head.y;
        const wpDist = Math.hypot(wpDx, wpDy);

        const reached =
            wpDist < triggerDist ||
            ((patrolState === "leftUp" || patrolState === "rightUp") && head.y <= f.top + minTurnRadius) ||
            ((patrolState === "leftDown" || patrolState === "rightDown") && head.y >= f.bottom - minTurnRadius) ||
            (patrolState === "crossToRight" && head.x >= f.right - minTurnRadius) ||
            (patrolState === "crossToLeft" && head.x <= f.left + minTurnRadius);

        if (reached) {
            advancePatrolState();
        }

        const targetDx = waypoint.x - head.x;
        const targetDy = waypoint.y - head.y;
        const targetAngle = Math.atan2(targetDy, targetDx);
        let diff = normalizeAngle(targetAngle - head.angle);

        // Lock turn direction on large rotations so it sweeps cleanly instead of flipping back and forth
        if (committedTurnDir === 0 && Math.abs(diff) > 1.85) {
            committedTurnDir = chooseTurnDirection(head.x, head.y, head.angle);
        } else if (committedTurnDir !== 0 && Math.abs(diff) < 0.45) {
            committedTurnDir = 0;
        }

        time += dt;

        // Subtle serpentine sway strictly on straight stretches so corners stay wide and crisp
        if (committedTurnDir === 0 && Math.abs(diff) < 0.35) {
            diff = normalizeAngle(diff + Math.sin(time * 2.2) * 0.14);
        }

        // Fixed max angular velocity guarantees wide turning arcs (never folds back on itself)
        const maxTurnRate = (CONFIG.patrolSpeed / minTurnRadius) * step;
        if (committedTurnDir !== 0) {
            head.angle = normalizeAngle(head.angle + committedTurnDir * maxTurnRate);
        } else {
            head.angle = normalizeAngle(head.angle + Math.max(-maxTurnRate, Math.min(maxTurnRate, diff)));
        }

        head.x += Math.cos(head.angle) * CONFIG.patrolSpeed * step;
        head.y += Math.sin(head.angle) * CONFIG.patrolSpeed * step;

        // Last-resort viewport safety clamp
        const hardPad = 38 * sizeScale;
        head.x = Math.min(Math.max(head.x, hardPad), width - hardPad);
        head.y = Math.min(Math.max(head.y, CONFIG.headerSafeZone + 22), height - hardPad);

        walkPhase += (0.075 + CONFIG.patrolSpeed * 0.1) * step;

        // Follow-the-leader chain with a strict max bend angle per joint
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
        const lenFactorBase = 0.8 + 0.28 * Math.sin(t * Math.PI);
        const sweepBack = t * 28 * s;

        ctx.save();
        ctx.translate(seg.x, seg.y);
        ctx.rotate(seg.angle);

        for (const sideSign of [-1, 1]) {
            const legPhase = walkPhase - i * 0.58 + (sideSign === 1 ? Math.PI * 0.65 : 0);
            const stride = Math.sin(legPhase);
            const lift = Math.max(0, Math.cos(legPhase));
            const reach = lenFactorBase * (1 + lift * 0.06);

            const p0x = -1 * s;
            const p0y = sideSign * (halfW - 6 * s);

            const p1x = (stride * 9 + 6) * s - sweepBack * 0.25;
            const p1y = sideSign * (halfW + 28 * s * reach);

            const p2x = (stride * 18 - 14) * s - sweepBack * 0.65;
            const p2y = sideSign * (halfW + 64 * s * reach);

            const p3x = (stride * 26 - 35) * s - sweepBack * 1.15;
            const p3y = sideSign * (halfW + 94 * s * reach);

            const seed = i * 97.3 + (sideSign > 0 ? 41 : 0);

            // Articulated dark grey limb segments
            drawSegmentLine(p0x, p0y, p1x, p1y, 2, GLYPH_HEAVY, seed, CONFIG.greyHighlight, FONT.legHeavy);
            drawSegmentLine(p1x, p1y, p2x, p2y, 3, GLYPH_MID, seed + 29, CONFIG.greyMain, FONT.legMid);
            drawSegmentLine(p2x, p2y, p3x, p3y, 2, GLYPH_LIGHT, seed + 61, CONFIG.greyMid, FONT.legThin);

            // Subtle white sheen dot on select femur joints
            if (i % 4 === 1) {
                drawPlain("+", p1x, p1y, CONFIG.whiteSubtle, FONT.legThin);
            }

            // Dark blood-red accents on knees
            if (i % 3 === 0) {
                drawPlain(pickGlyph("*:+x", seed + 77, 1.8), p1x, p1y, CONFIG.bloodMain, FONT.claw);
            }
            if (i % 2 === 0) {
                drawPlain(pickGlyph(":+xo", seed + 88, 1.8), p2x, p2y, CONFIG.bloodMain, FONT.legMid);
            }

            // Blood-red claw tips
            const clawChar = sideSign === -1
                ? (stride >= 0 ? "/" : "^")
                : (stride >= 0 ? "\\" : "v");
            const clawColor = i % 2 === 0 ? CONFIG.bloodBright : CONFIG.bloodDark;
            drawPlain(clawChar, p3x, p3y, clawColor, FONT.claw);
        }

        ctx.restore();
    }

    function drawTail(tail) {
        const s = sizeScale;
        ctx.save();
        ctx.translate(tail.x, tail.y);
        ctx.rotate(tail.angle);

        // Barbed terminal pincer legs
        for (const sideSign of [-1, 1]) {
            const sway = Math.sin(time * 2.4 + sideSign * 0.9) * 8 * s;
            const steps = 13;

            for (let k = 0; k <= steps; k++) {
                const u = k / steps;
                const tx = -(6 + u * 126) * s;
                const ty = sideSign * (11 + Math.sin(u * Math.PI * 0.72) * 52 + u * 10) * s + sway * u * u;
                const seed = 700 + k * 19 + sideSign * 13;

                let pool = GLYPH_HEAVY;
                let font = FONT.legHeavy;
                let color = CONFIG.greyHighlight;

                if (u > 0.72) {
                    pool = GLYPH_LIGHT;
                    font = FONT.legThin;
                    color = CONFIG.greyMid;
                } else if (u > 0.35) {
                    pool = GLYPH_MID;
                    font = FONT.legMid;
                    color = CONFIG.greyMain;
                }

                if (k === 2 || k === 6) {
                    color = CONFIG.whiteSubtle;
                }

                if (k >= 3 && k <= 10 && k % 2 === 1) {
                    const barbColor = k % 4 === 1 ? CONFIG.bloodMain : CONFIG.greyShadow;
                    drawPlain(sideSign === -1 ? "v" : "^", tx + 2 * s, ty - sideSign * 8 * s, barbColor, FONT.claw);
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
                        8 * s
                    );
                } else {
                    const ch = pickGlyph(pool, seed, 1.5);
                    const segCol = (k === 4 || k === 8) ? CONFIG.bloodMain : color;
                    drawPlain(ch, tx, ty, segCol, font);
                }
            }
        }

        // Tail telson shield
        const halfL = 13 * s;
        const halfW = 18 * s;
        for (let rx = -1; rx <= 1; rx++) {
            for (let ry = -2; ry <= 2; ry++) {
                const lx = rx * halfL * 0.65;
                const ly = ry * halfW * 0.45;
                if (Math.abs(ry) === 2 && rx === -1) continue;
                const ch = pickGlyph(ry === 0 ? GLYPH_SPINE : GLYPH_MID, 900 + rx * 11 + ry * 7, 1.2);
                const col = ry === 0 ? CONFIG.bloodMain : CONFIG.greyMain;
                drawPlain(ch, lx, ly, col, ry === 0 ? FONT.spine : FONT.plateSmall);
            }
        }

        queueGlow(tail.x, tail.y, tail.angle, -4 * s, 0, "*", FONT.spineNode, CONFIG.bloodMain, 5 * s);
        ctx.restore();
    }

    function drawTergite(seg, i, lastIndex) {
        const s = sizeScale;
        const isLong = i % 2 === 0;
        const t = i / lastIndex;
        const taper = 0.76 + 0.24 * Math.sin(t * Math.PI);

        const halfW = (isLong ? 27 : 23.5) * taper * s;
        const halfL = (isLong ? 16 : 11.5) * s;
        const rows = isLong ? 4 : 3;
        const cols = isLong ? 7 : 6;

        ctx.save();
        ctx.translate(seg.x, seg.y);
        ctx.rotate(seg.angle);

        for (let r = 0; r < rows; r++) {
            const nx = rows === 1 ? 0 : (r / (rows - 1)) * 2 - 1;
            const lx = nx * halfL;

            for (let c = 0; c < cols; c++) {
                const ny = (c / (cols - 1)) * 2 - 1;
                const ly = ny * halfW;
                const absY = Math.abs(ny);

                if (nx * nx * 0.55 + ny * ny > 1.08) continue;
                if (absY < 0.22) continue;

                const seed = i * 211 + r * 37 + c * 17;
                let pool = GLYPH_MID;
                let color = CONFIG.greyMain;
                let font = FONT.plate;

                if (nx < -0.68) {
                    pool = GLYPH_SHADOW;
                    color = CONFIG.greyShadow;
                    font = FONT.plateSmall;
                } else if (absY >= 0.86) {
                    pool = GLYPH_LIGHT;
                    color = isLong && r === 1 ? CONFIG.whiteSubtle : CONFIG.greyHighlight;
                    font = FONT.rim;
                } else if (absY >= 0.3 && absY <= 0.65) {
                    pool = GLYPH_HEAVY;
                    const isGlint = isLong && r === Math.floor(rows / 2) && absY < 0.5;
                    color = isGlint ? CONFIG.whiteSubtle : CONFIG.greyHighlight;
                    font = FONT.plateBold;
                } else {
                    pool = GLYPH_MID;
                    color = CONFIG.greyMid;
                    font = FONT.plate;
                }

                drawPlain(pickGlyph(pool, seed, 1.2), lx, ly, color, font);
            }
        }

        // Sharp subtle-white lateral keel spikes flanking the dark armor
        const spikeX = -halfL * 0.28;
        drawPlain("[", spikeX, -(halfW + 3.5 * s), CONFIG.whiteGlint, FONT.rim);
        drawPlain("]", spikeX, halfW + 3.5 * s, CONFIG.whiteGlint, FONT.rim);

        // Dark blood-red breathing pores (spiracles)
        if (isLong) {
            drawPlain(":", 1 * s, -(halfW + 1.5 * s), CONFIG.bloodDark, FONT.spiracle);
            drawPlain(":", 1 * s, halfW + 1.5 * s, CONFIG.bloodDark, FONT.spiracle);
        }

        // Slow blood-red pulse flowing down the dorsal spine
        const pulse = Math.sin(time * 3.4 - i * 0.45);
        const spinePositions = [-halfL * 0.68, 0, halfL * 0.68];
        for (let p = 0; p < spinePositions.length; p++) {
            const sx = spinePositions[p];
            const sch = pickGlyph(GLYPH_SPINE, i * 83 + p * 23, 1.7);
            if (p === 1 && (i % 2 === 0 || pulse > 0.65)) {
                queueGlow(seg.x, seg.y, seg.angle, sx, 0, sch, FONT.spineNode, CONFIG.bloodMain, 6.5 * s);
            } else {
                drawPlain(sch, sx, 0, CONFIG.bloodMain, FONT.spine);
            }
        }

        ctx.restore();
    }

    function drawHead(head) {
        const s = sizeScale;
        ctx.save();
        ctx.translate(head.x, head.y);
        ctx.rotate(head.angle);

        // 1. Long sweeping dark-grey antennae with subtle silver base & blood-red tip
        const antCount = 17;
        for (const sideSign of [-1, 1]) {
            for (let k = 0; k < antCount; k++) {
                const u = k / (antCount - 1);
                const wave = Math.sin(time * 2.5 - k * 0.42 + sideSign * 0.9) * (3 + u * 26) * s;
                const ax = (24 + k * 8.6) * s;
                const ay = sideSign * (13 + u * 48) * s + wave;

                let pool = GLYPH_ANTENNA;
                let font = FONT.antenna;
                let col = `rgba(92, 92, 92, ${(0.95 - u * 0.35).toFixed(2)})`;

                if (k < 3) {
                    pool = GLYPH_HEAVY;
                    font = FONT.legHeavy;
                    col = k === 0 ? CONFIG.whiteSubtle : CONFIG.greyHighlight;
                } else if (k < 9) {
                    pool = GLYPH_MID;
                    font = FONT.legMid;
                    col = CONFIG.greyMain;
                } else if (k === antCount - 1) {
                    col = CONFIG.bloodMain;
                }

                drawPlain(pickGlyph(pool, 1200 + k * 19 + sideSign * 7, 1.6), ax, ay, col, font);
            }
        }

        // 2. Curved venomous forcipules (dark grey jaws, subtle white rim, blood-red venom tips)
        const bite = Math.sin(time * 2.8);
        for (const sideSign of [-1, 1]) {
            const pts = [
                { x: 16 * s, y: sideSign * 17 * s },
                { x: 31 * s, y: sideSign * 27 * s },
                { x: 47 * s, y: sideSign * (23 - bite * 2.2) * s },
                { x: 59 * s, y: sideSign * (11 - bite * 4.1) * s },
                { x: 63 * s, y: sideSign * (2.6 - bite * 5.2) * s }
            ];

            for (let j = 0; j < pts.length - 1; j++) {
                const a = pts[j];
                const b = pts[j + 1];
                const steps = j === pts.length - 2 ? 2 : 3;
                const pool = j < 2 ? GLYPH_HEAVY : GLYPH_MID;
                const color = j === 1 ? CONFIG.whiteSubtle : (j === 0 ? CONFIG.greyHighlight : CONFIG.greyMain);
                drawSegmentLine(a.x, a.y, b.x, b.y, steps, pool, 1500 + j * 31 + sideSign * 11, color, FONT.fangHeavy);

                if (j === 1 || j === 2) {
                    drawPlain(
                        sideSign === -1 ? "v" : "^",
                        (a.x + b.x) * 0.5,
                        (a.y + b.y) * 0.5 - sideSign * 5.5 * s,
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
                9.5 * s
            );
        }

        // 3. Dark grey armored cephalic shield with faint white brow ridge
        const headL = 29 * s;
        const headW = 24 * s;
        for (let r = -2; r <= 2; r++) {
            const nx = r / 2;
            const lx = nx * headL * 0.72 + 4 * s;
            for (let c = -3; c <= 3; c++) {
                const ny = c / 3;
                const ly = ny * headW * 0.88;
                if (nx * nx * 0.6 + ny * ny > 1.05) continue;

                const seed = 2000 + r * 43 + c * 19;
                let pool = GLYPH_HEAVY;
                let col = CONFIG.greyHighlight;
                let font = FONT.head;

                if (c === 0) {
                    pool = GLYPH_SPINE;
                    col = r < 0 ? CONFIG.bloodMain : CONFIG.greyShadow;
                } else if (r === 2 && Math.abs(c) === 1) {
                    col = CONFIG.whiteGlint;
                } else if (Math.abs(ny) > 0.8) {
                    pool = GLYPH_MID;
                    col = CONFIG.greyMain;
                    font = FONT.rim;
                } else if (nx < -0.5) {
                    col = CONFIG.greyMid;
                }

                drawPlain(pickGlyph(pool, seed, 1.1), lx, ly, col, font);
            }
        }

        // 4. Four glowing dark blood-red eyes per side
        const eyeOffsets = [
            { x: 13, y: 15 },
            { x: 18, y: 13.5 },
            { x: 16.5, y: 19.5 },
            { x: 10.5, y: 18.5 }
        ];
        for (const sideSign of [-1, 1]) {
            for (let e = 0; e < eyeOffsets.length; e++) {
                const eo = eyeOffsets[e];
                const eyeCh = e === 1 ? "@" : (e % 2 === 0 ? "o" : "*");
                queueGlow(
                    head.x,
                    head.y,
                    head.angle,
                    eo.x * s,
                    sideSign * eo.y * s,
                    eyeCh,
                    FONT.eye,
                    CONFIG.bloodBright,
                    11 * s
                );
            }
        }

        ctx.restore();
    }

    function render() {
        ctx.clearRect(0, 0, width, height);
        if (width < CONFIG.minViewportWidth || segments.length === 0) return;

        glowQueue.length = 0;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowBlur = 0;

        const lastIndex = segments.length - 1;

        // Pass 1: Articulated dark grey legs underneath plates
        for (let i = lastIndex - 1; i >= 1; i--) {
            const taper = 0.76 + 0.24 * Math.sin((i / lastIndex) * Math.PI);
            const halfW = (i % 2 === 0 ? 27 : 23.5) * taper * sizeScale;
            drawLegsForSegment(segments[i], i, lastIndex, halfW);
        }

        // Pass 2: Barbed rear pincer legs & tail shield
        drawTail(segments[lastIndex]);

        // Pass 3: Overlapping dark grey armor plates & blood-red spine
        for (let i = lastIndex - 1; i >= 1; i--) {
            drawTergite(segments[i], i, lastIndex);
        }

        // Pass 4: Armored skull, snapping forcipules, sweeping antennae
        drawHead(segments[0]);

        // Pass 5: Dedicated deep blood-red glow pass (eyes, fang tips, spine nodes, pincers)
        ctx.save();
        for (let i = 0; i < glowQueue.length; i++) {
            const g = glowQueue[i];
            ctx.save();
            ctx.translate(g.x, g.y);
            ctx.rotate(g.angle);
            ctx.font = g.font;
            ctx.fillStyle = g.color;
            ctx.shadowColor = CONFIG.bloodGlow;
            ctx.shadowBlur = g.blur;
            ctx.fillText(g.char, 0, 0);
            ctx.restore();
        }
        ctx.restore();
    }

    function loop(now) {
        const dt = Math.min((now - lastFrame) / 1000, 0.05);
        lastFrame = now;
        update(dt);
        render();
        requestAnimationFrame(loop);
    }

    window.addEventListener("resize", resize);

    resize();
    initCentipede();
    requestAnimationFrame(loop);
})();