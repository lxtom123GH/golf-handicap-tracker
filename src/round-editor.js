// All rounds share one localStorage slot. Holding one origin-wide Web Lock
// covers score changes, automatic saves and the decision to replace that slot.
// The browser releases it if the tab closes or crashes.
let releaseEditor;

export function releaseRoundEditor() {
    releaseEditor?.();
    releaseEditor = undefined;
}

export async function claimRoundEditor() {
    if (releaseEditor || !navigator.locks) return true;
    let message = 'You are scoring in another tab. To continue here, close the scoring tab and resume the saved round.';
    const acquired = await new Promise((resolve, reject) => {
        navigator.locks.request('golf_round_state:editor', { ifAvailable: true }, lock => {
            if (!lock) {
                resolve(false);
                return;
            }
            return new Promise(release => {
                releaseEditor = release;
                resolve(true);
            });
        }).catch(reject);
    }).catch(() => {
        message = 'Your browser could not open the scorecard for editing. Close other scoring tabs and try again.';
        return false;
    });
    const notice = document.getElementById('oc-round-in-use');
    notice?.classList.toggle('hidden', acquired);
    if (!acquired && notice) {
        notice.querySelector('[role="status"]').textContent = message;
        notice.querySelector('button').onclick = () => window.location.reload();
        notice.scrollIntoView?.({ block: 'nearest' });
    }
    return acquired;
}
