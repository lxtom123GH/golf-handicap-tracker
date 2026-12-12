// The local card is still one synchronous snapshot. Track a revision per
// player, hole and field so a stale tab can distinguish an edit from a copy.
// Concurrent writes can both read the same base. In a tie the value actually
// in storage wins. A newer independent edit missing from disk needs repair.
export function reconcileScores(base, current, disk, uid, changingHole) {
    const revisions = { ...disk.scoreRevisions };
    const notices = [];
    let repair = false;

    // A deleted field can be absent from both copies. Its revision must
    // survive the next unrelated edit or an older snapshot can bring it back.
    for (const [key, revision] of Object.entries(base.scoreRevisions || {})) {
        if (revision > (revisions[key] || 0)) {
            revisions[key] = revision;
            repair = true;
        }
    }

    function choose(key, before, local, remote) {
        const latest = revisions[key] || 0;
        if (before !== local && JSON.stringify(before) !== JSON.stringify(local)) {
            revisions[key] = latest + 1;
            repair = true;
            return local;
        }
        return latest > (disk.scoreRevisions?.[key] || 0) ? local : remote;
    }

    const pars = [...current.currentCoursePars];
    const remotePars = disk.currentCoursePars ?? base.currentCoursePars ?? [];
    for (let i = 0; i < Math.max(pars.length, remotePars.length); i++) {
        const par = choose(`par/${i + 1}`, base.currentCoursePars?.[i], pars[i], remotePars[i]);
        if (par !== pars[i]) {
            pars[i] = par;
            notices.push(`Hole ${i + 1} par changed to ${par}`);
        }
    }

    const merged = current.liveRoundGroups.map((player, i) => {
        const before = base.liveRoundGroups[i];
        const other = disk.liveRoundGroups[i];
        const result = { ...player };
        for (const field of ['scores', 'simpleStats', 'compStats']) {
            const holes = Object.keys({ ...before[field], ...player[field], ...other[field] });
            for (const h of holes) {
                const key = `${i}/${field}/${h}`;
                const prior = before[field]?.[h];
                const local = player[field]?.[h];
                const remote = other[field]?.[h];
                let value;
                if (field === 'scores') {
                    value = choose(key, prior, local, remote);
                } else {
                    // Each stat (including false, zero and a removed auto flag)
                    // or competition rule changes independently on the same hole.
                    const names = Object.keys({ ...prior, ...local, ...remote });
                    const entries = names.map(name => [name,
                        choose(`${key}/${name}`, prior?.[name], local?.[name], remote?.[name])]);
                    value = Object.fromEntries(entries.filter(([, v]) => v !== undefined));
                    if (!Object.keys(value).length && !local) value = undefined;
                }
                if (JSON.stringify(local) === JSON.stringify(value)) continue;
                const values = { ...result[field] };
                if (value === undefined) delete values[h];
                else values[h] = value;
                result[field] = values;
                const change = field === 'scores'
                    ? `now ${value || 0}, previously ${local || 0}` : 'stats updated';
                notices.push(`${player.name} · Hole ${h} ${change}`);
            }
        }
        return result;
    });
    const shots = reconcileShots(base, current, disk, uid, changingHole, choose);
    return { merged, pars, shots, revisions, repair, notices };
}

// The wizard sees only its current hole. Retain other holes in the snapshot
// so moving a cursor never looks like Undo. A logged shot or plan is one
// document, identified by its Firestore ID, including when it is deleted.
function reconcileShots(base, current, disk, uid, changingHole, choose) {
    function index(card) {
        const records = (card.currentHoleShots || []).filter(s => s?.hole === card.currentHole);
        const others = (card.otherHoleShots || []).filter(s => s?.hole !== card.currentHole);
        return new Map([...records, ...others]
            .filter(s => s?.id && (!s.uid || s.uid === uid) && (!s.roundId || s.roundId === current.activeRoundId))
            .map(s => [s.id, s]));
    }
    const prior = index(base);
    const remote = index(disk);
    const local = new Map(prior);
    if (!changingHole) {
        for (const [id, shot] of local) if (shot.hole === current.currentHole) local.delete(id);
        for (const [id, shot] of index(current)) local.set(id, shot);
    }
    const shots = [];
    for (const id of new Set([...prior.keys(), ...local.keys(), ...remote.keys()])) {
        const value = choose(`shot/${id}`, prior.get(id), local.get(id), remote.get(id));
        if (value) shots.push(value);
    }
    return shots.sort((a, b) => a.hole - b.hole || a.shotNumber - b.shotNumber || a.id.localeCompare(b.id));
}

export function shotFields(shots, hole) {
    const others = shots.filter(s => s.hole !== hole);
    return {
        currentHoleShots: shots.filter(s => s.hole === hole),
        otherHoleShots: others.length ? others : undefined,
    };
}
