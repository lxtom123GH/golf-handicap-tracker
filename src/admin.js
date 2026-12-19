// ==========================================
// admin.js
// Admin Dashboard & User Management Logic
// ==========================================

import { db } from './firebase-config.js';
import { collection, getDocs, doc, setDoc, updateDoc, deleteDoc, addDoc, serverTimestamp } from "firebase/firestore";
import { csvRows, buildCsvRound } from './csv-rows.js';
import { parseLocalDate } from './dates.js';
import { escapeHtml } from './escape.js';

window.refreshAdminDashboard = async () => {
    if (!window.currentUserIsAdmin) return;

    const usersList = document.getElementById('admin-users-list');
    if (usersList) usersList.innerHTML = '<tr><td colspan="6">Loading accounts… Please wait.</td></tr>';

    try {
        const snap = await getDocs(collection(db, "users"));
        if (usersList) usersList.innerHTML = '';
        snap.forEach(d => {
            const data = d.data();
            const tr = document.createElement('tr');
            const userLabel = escapeHtml(`${data.displayName || 'User'} (${data.email || d.id})`);
            tr.innerHTML = `
                <td class="admin-user-name">${escapeHtml(data.displayName || 'N/A')}</td>
                <td class="admin-user-email">${escapeHtml(data.email)}</td>
                <td>${data.isAdmin ? 'Admin' : (data.isCoach ? 'Coach' : 'Player')}</td>
                <td>
                    <label class="toggle-switch admin-user-toggle">
                        <span class="admin-user-field">Approved</span>
                        <input type="checkbox" aria-label="Approved ${userLabel}" ${data.isApproved ? 'checked' : ''} data-action="toggleUserApproval">
                        <span class="toggle-slider"></span>
                    </label>
                </td>
                <td>
                    <label class="toggle-switch admin-user-toggle">
                        <span class="admin-user-field">Coach</span>
                        <input type="checkbox" aria-label="Coach ${userLabel}" ${data.isCoach ? 'checked' : ''} data-action="toggleCoachRole">
                        <span class="toggle-slider"></span>
                    </label>
                </td>
                <td>
                    <label class="admin-user-quota"><span class="admin-user-field">Video quota (MB)</span>
                    <input type="number" min="0" step="100" aria-label="Video quota (MB) for ${userLabel}"
                        value="${Number(data.videoQuotaBytes) > 0 ? Math.round(data.videoQuotaBytes / (1024 * 1024)) : 500}"
                        style="width:80px;"
                        data-action="setVideoQuota"></label>
                    <div style="font-size:0.7rem; color:var(--text-muted);">${Math.round((Number(data.videoBytesUsed) || 0) / (1024 * 1024))} MB used</div>
                </td>
            `;
            tr.querySelector('[data-action="toggleUserApproval"]').addEventListener('change',
                e => window.toggleUserApproval(d.id, e.target.checked));
            tr.querySelector('[data-action="toggleCoachRole"]').addEventListener('change',
                e => window.toggleCoachRole(d.id, e.target.checked));
            tr.querySelector('[data-action="setVideoQuota"]').addEventListener('change',
                e => window.setVideoQuota(d.id, e.target.value));
            if (usersList) usersList.appendChild(tr);
        });
    } catch (e) {
        console.error("Admin dashboard fetch error:", e);
        if (usersList) usersList.innerHTML = '<tr><td colspan="6" style="color:var(--danger);">Could not load accounts. Check your connection, then reopen Admin.</td></tr>';
    }

    loadPreapprovedEmails();
};

export function bindAdminTools() {
    // Admin markup is static in index.html. Keep this binder focused on the
    // handlers so a stale template cannot overwrite the maintained DOM.
    const tabBtnAdmin = document.getElementById('tab-btn-admin');
    if (tabBtnAdmin) {
        tabBtnAdmin.addEventListener('click', window.refreshAdminDashboard);
    }

    const preapproveForm = document.getElementById('admin-preapprove-form');
    if (preapproveForm) {
        preapproveForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!window.currentUserIsAdmin) return;
            const emInput = document.getElementById('admin-new-email');
            const em = emInput ? emInput.value.toLowerCase().trim() : '';
            if (!em) return;
            await setDoc(doc(db, "preapproved_emails", em), { addedAt: new Date().toISOString() });
            if (emInput) emInput.value = '';
            loadPreapprovedEmails();
        });
    }
}

async function loadPreapprovedEmails() {
    const emailsList = document.getElementById('admin-emails-list');
    if (!emailsList) return;
    emailsList.innerHTML = '<tr><td>Loading approved email addresses… Please wait.</td></tr>';
    try {
        const snap = await getDocs(collection(db, "preapproved_emails"));
        if (emailsList) emailsList.innerHTML = '';
        snap.forEach(d => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td style="padding: 10px;">${escapeHtml(d.id)}</td>
                <td style="padding: 10px; text-align: right;">
                    <button class="btn btn-danger btn-sm">Remove</button>
                </td>
            `;
            tr.querySelector('button').addEventListener('click', () => window.removePreapprovedEmail(d.id));
            emailsList.appendChild(tr);
        });
    } catch (e) {
        emailsList.innerHTML = '<tr><td>Could not load approved email addresses. Check your connection, then reopen Admin.</td></tr>';
    }
}

window.toggleUserApproval = async function (uid, isApproved) {
    if (!window.currentUserIsAdmin) return;
    try {
        await updateDoc(doc(db, "users", uid), { isApproved, approvalRevoked: !isApproved });
    } catch (e) {
        alert("Could not update account approval. Reopen Admin to check its current status before trying again.");
        console.error(e);
    }
};

window.toggleCoachRole = async function (uid, isCoach) {
    if (!window.currentUserIsAdmin) return;
    try {
        await updateDoc(doc(db, "users", uid), { isCoach });
    } catch (e) {
        alert("Could not update the coach role. Reopen Admin to check its current status before trying again.");
        console.error(e);
    }
};

window.setVideoQuota = async function (uid, mb) {
    if (!window.currentUserIsAdmin) return;
    const bytes = Math.max(0, Math.round(parseFloat(mb) || 0)) * 1024 * 1024;
    try {
        await updateDoc(doc(db, "users", uid), { videoQuotaBytes: bytes });
    } catch (e) {
        alert("Could not update the video allowance. Reopen Admin to check its current value before trying again.");
        console.error(e);
    }
};

window.removePreapprovedEmail = async function (email) {
    if (!window.currentUserIsAdmin) return;
    try {
        await deleteDoc(doc(db, "preapproved_emails", email));
        loadPreapprovedEmails();
    } catch (e) { }
};

export function bindAdminInvite() {
    if (!window.currentUserIsAdmin) return;

    const btnTemplate = document.getElementById('btn-download-csv-template');
    if (btnTemplate) {
        const csvContent = 'date,course,holes,adjustedGross,courseRating,slopeRating,isCounting\n2024-01-15,Royal Melbourne,18,82,72.3,135,true\n2024-01-22,Kingston Heath,18,79,73.1,138,true';
        const blob = new Blob([csvContent], { type: 'text/csv' });
        btnTemplate.href = URL.createObjectURL(blob);
    }

    const importSelect = document.getElementById('import-player-select');
    if (importSelect) {
        getDocs(collection(db, 'users')).then(snap => {
            importSelect.innerHTML = '';
            snap.forEach(d => {
                const data = d.data();
                if (data.isApproved) {
                    const opt = document.createElement('option');
                    opt.value = d.id;
                    opt.textContent = data.displayName || data.email;
                    importSelect.appendChild(opt);
                }
            });
        }).catch(e => console.error("Error populating import select:", e));
    }

    const btnImport = document.getElementById('btn-import-csv');
    const importMsgEl = document.getElementById('import-msg');
    if (btnImport) {
        function importError(message) {
            importMsgEl.textContent = message;
            importMsgEl.style.color = 'var(--danger)';
        }

        async function importFile(file, targetUid) {
            // File.text() and the CSV parser both materialise the full input.
            if (file.size > 5 * 1024 * 1024) return importError('Split the CSV into files of 5 MiB or less, each with a header.');
            let text;
            try {
                text = await file.text();
            } catch {
                return importError('Could not read the CSV file. Choose the file again and retry.');
            }
            if (!text.trim()) return importError('The CSV is empty. Choose a file with round data.');
            const rows = csvRows(text);
            const headers = rows.next().value;
            const columns = new Set(headers);
            const hasScore = columns.has('adjustedGross') || (columns.has('stablefordPoints') && columns.has('dailyHandicap'));
            if (!headers || columns.size !== headers.length || !hasScore ||
                !['date', 'course', 'courseRating', 'slopeRating'].every(key => columns.has(key))) {
                return importError('Invalid CSV header. Check the column names against the template.');
            }
            let imported = 0, errors = 0;
            const summary = () => `${imported} rounds added${errors ? `, ${errors} rows skipped (invalid data)` : ''}`;

            for (const values of rows) {
                if (!values || values.length !== headers.length) {
                    errors++;
                    continue;
                }
                const row = Object.fromEntries(headers.map((header, i) => [header, values[i]]));
                const cr = Number(row.courseRating);
                const sr = Number(row.slopeRating);
                const holes = Number(row.holes || 18);
                let gross = Number(row.adjustedGross);
                if (!row.adjustedGross && row.stablefordPoints && row.dailyHandicap) {
                    const points = Number(row.stablefordPoints);
                    const handicap = Number(row.dailyHandicap);
                    const par = Number(row.par || 72);
                    if ([points, handicap, par].every(Number.isInteger)) gross = par + handicap + 36 - points;
                }
                if (!parseLocalDate(row.date) || !row.course.trim() || ![9, 18].includes(holes) ||
                    ![gross, cr, sr].every(n => Number.isFinite(n) && n > 0)) {
                    errors++;
                    continue;
                }

                try {
                    await addDoc(collection(db, 'whs_rounds'), buildCsvRound(
                        targetUid, row, { rating: cr, slope: sr, adjustedGross: gross, holes }, serverTimestamp()
                    ));
                    imported++;
                } catch {
                    return importError(`Import stopped at data record ${imported + errors + 1}. ${summary()}. ` +
                        'The save could not be confirmed. Check the golfer’s rounds before retrying to avoid duplicates.');
                }
            }

            if (!imported && !errors) return importError('The CSV has no data rows. Add rounds below the header.');
            importMsgEl.textContent = `Import complete: ${summary()}.`;
            importMsgEl.style.color = errors > 0 ? '#92400e' : 'var(--success-readable)';
        }

        btnImport.addEventListener('click', async () => {
            if (btnImport.disabled) return;
            const fileInput = document.getElementById('csv-file-input');
            const targetUid = importSelect ? importSelect.value : null;
            if (!fileInput.files.length || !targetUid) {
                importMsgEl.textContent = '❌ Please select a user and a CSV file.';
                importMsgEl.style.color = 'var(--danger)';
                return;
            }

            const file = fileInput.files[0];
            btnImport.disabled = true;
            importMsgEl.textContent = 'Importing...';
            importMsgEl.style.color = '#64748b';
            try {
                await importFile(file, targetUid);
            } finally {
                btnImport.disabled = false;
            }
        });
    }
}
