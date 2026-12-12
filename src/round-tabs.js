// The local card is still one synchronous snapshot. Track a revision per
// player, hole and field so a stale tab can distinguish an edit from a copy.
// Concurrent writes can both read the same base. In a tie the value actually
// in storage wins. A newer independent edit missing from disk needs repair.
export function reconcileScores(base, current, disk) {
    const revisions = { ...base.scoreRevisions };
    const notices = [];
    let repair = false;

    function choose(key, before, local, remote) {
        const ours = revisions[key] || 0;
        const theirs = disk.scoreRevisions?.[key] || 0;
        if (before !== local) {
            revisions[key] = Math.max(ours, theirs) + 1;
            repair = true;
            return local;
        }
        if (ours > theirs) {
            repair = true;
            return local;
        }
        if (theirs) revisions[key] = theirs;
        return remote;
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
    return { merged, pars, revisions, repair, notices };
}
