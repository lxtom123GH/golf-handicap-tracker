// The local card is still one synchronous snapshot. Track a revision per
// player, hole and field so a stale tab can distinguish an edit from a copy.
// Concurrent writes can both read the same base. In a tie the value actually
// in storage wins. A newer independent edit missing from disk needs repair.
export function reconcileScores(base, players, disk) {
    const revisions = { ...base.scoreRevisions };
    const notices = [];
    let repair = false;
    const merged = players.map((player, i) => {
        const before = base.liveRoundGroups[i];
        const other = disk.liveRoundGroups[i];
        const result = { ...player };
        for (const field of ['scores', 'simpleStats', 'compStats']) {
            const holes = Object.keys({ ...before[field], ...player[field], ...other[field] });
            for (const h of holes) {
                const key = `${i}/${field}/${h}`;
                const ours = revisions[key] || 0;
                const theirs = disk.scoreRevisions?.[key] || 0;
                const local = player[field]?.[h];
                const remote = other[field]?.[h];
                if (JSON.stringify(before[field]?.[h]) !== JSON.stringify(local)) {
                    revisions[key] = Math.max(ours, theirs) + 1;
                    repair = true;
                } else if (ours > theirs) {
                    repair = true;
                } else {
                    if (theirs) revisions[key] = theirs;
                    if (JSON.stringify(local) === JSON.stringify(remote)) continue;
                    const values = { ...result[field] };
                    if (remote === undefined) delete values[h];
                    else values[h] = remote;
                    result[field] = values;
                    const change = field === 'scores'
                        ? `now ${remote || 0}, previously ${local || 0}` : 'stats updated';
                    notices.push(`${player.name} · Hole ${h} ${change}`);
                }
            }
        }
        return result;
    });
    return { merged, revisions, repair, notices };
}
