// Best run record in localStorage['opg.best'] = { time, kills, wins }.
const KEY = 'opg.best';

export function loadBest() {
    try {
        const raw = localStorage.getItem(KEY);
        if (raw) {
            const b = JSON.parse(raw);
            return { time: Number(b.time) || 0, kills: Number(b.kills) || 0, wins: Number(b.wins) || 0 };
        }
    } catch (e) { /* ignore */ }
    return null;
}

/** Merge a finished run into the record. Returns { best, newTime, newKills }. */
export function recordRun({ victory, time, kills }) {
    const prev = loadBest() || { time: 0, kills: 0, wins: 0 };
    const best = {
        time: Math.max(prev.time, time || 0),
        kills: Math.max(prev.kills, kills || 0),
        wins: prev.wins + (victory ? 1 : 0)
    };
    // Debug/cheat runs (?god, ?start, ?fast, ?give, ?scene=GameOver previews) never touch the saved record.
    const q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
    const debugRun = ['god', 'start', 'fast', 'give', 'scene'].some((k) => q.has(k));
    if (!debugRun) { try { localStorage.setItem(KEY, JSON.stringify(best)); } catch (e) { /* ignore */ } }
    return { best, prev, newTime: (time || 0) > prev.time, newKills: (kills || 0) > prev.kills };
}
