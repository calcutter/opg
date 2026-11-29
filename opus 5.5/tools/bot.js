// Simple kiting bot for automated difficulty testing. Inject via tools/shot.mjs --eval "$(cat tools/bot.js)"
(() => {
    const g = window.__opgGame; if (!g) return 'no game';
    const c = g.controls, orig = c.update.bind(c);
    let wander = 0;
    c.update = (time, delta) => {
        const s = orig(time, delta);
        const p = g.player.sprite; let fx = 0, fy = 0, best = null, bd = 1e9;
        for (const e of g.enemies.active) {
            if (!e.active || e.st === undefined) continue;
            const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
            if (d < bd) { bd = d; best = e; }
            if (d < 320) { const w = (320 - d) / 320; fx += dx / d * w * w * 3; fy += dy / d * w * w * 3; }
        }
        // attraction to nearest crate/pickup when no immediate threat
        let tgt = null, td = 1e9;
        for (const k of [...g.crates.pickups, ...g.crates.crates]) { if (!k.active) continue; const d = Math.hypot(k.x - p.x, k.y - p.y); if (d < td) { td = d; tgt = k; } }
        if (tgt && td < 900) { fx += (tgt.x - p.x) / td * 0.8; fy += (tgt.y - p.y) / td * 0.8; }
        wander += delta * 0.0004; fx += Math.cos(wander) * 0.3; fy += Math.sin(wander * 1.3) * 0.3;
        // stay off the map edge
        fx += (g.world.bounds.w / 2 - p.x) / 4000; fy += (g.world.bounds.h / 2 - p.y) / 4000;
        const m = Math.hypot(fx, fy) || 1;
        s.moveX = fx / m; s.moveY = fy / m;
        if (best) s.aimAngle = Math.atan2(best.y - p.y, best.x - p.x);
        s.firing = !!best && (bd < 600 || (tgt && td < 80)); s.mode = 'touch';
        if (tgt && td < 90 && bd > 200) { s.aimAngle = Math.atan2(tgt.y - p.y, tgt.x - p.x); s.firing = true; }
        return s;
    };
    setInterval(() => console.log('[bot]', JSON.stringify({ t: Math.round(g.elapsed), hp: Math.round(g.player.hp), kills: g.enemies.kills, n: g.enemies.active.length, w: g.weapons.current, fps: Math.round(window.__opg.loop.actualFps), ended: g.ended })), 15000);
    return 'bot on';
})()
