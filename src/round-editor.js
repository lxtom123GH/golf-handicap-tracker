// All rounds share one localStorage slot. Holding one origin-wide Web Lock
// covers score changes, automatic saves and the decision to replace that slot.
// The browser releases it if the tab closes or crashes.
let releaseEditor;

export function releaseRoundEditor() {
    releaseEditor?.();
    releaseEditor = undefined;
}

// Holding the lock does not clear the notice: Start Round may still be
// cancelled, and the notice is the way back to the saved round.
export function hideRoundNotice() {
    document.getElementById('oc-round-in-use')?.classList.add('hidden');
}

function showRoundNotice(message, canResume) {
    const notice = document.getElementById('oc-round-in-use');
    if (!notice) return;
    notice.classList.remove('hidden');
    notice.querySelector('[role="status"]').textContent = message;
    const button = notice.querySelector('button');
    button.classList.toggle('hidden', !canResume);
    button.onclick = () => window.location.reload();
    notice.scrollIntoView?.({ block: 'nearest' });
}

export async function claimRoundEditor() {
    if (releaseEditor) return true;
    // Without Web Locks nothing stops a second tab overwriting strokes.
    if (!navigator.locks) {
        showRoundNotice("This browser can't safely open the scorecard. Update your browser, then open the app again. Any saved round on this phone has not been changed.", false);
        return false;
    }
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
    if (!acquired) showRoundNotice(message, true);
    return acquired;
}
