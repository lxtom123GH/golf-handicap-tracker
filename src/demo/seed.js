/**
 * @file seed.js
 * @description DEMO BUILD ONLY. Invented sample data for the demo golfer.
 * All names are made up and all emails end in @example.invalid. No handicap
 * index is typed in: the app works it out from these rounds with its own code.
 */
export const SEED_VERSION = 1;

const DAY = 86_400_000;
const UID = 'demo-golfer';
const COURSES = [
    { course: 'Keperra - Old (1-18)', rating: 70.5, slope: 124, holes: 18 },
    { course: 'Keperra - North (10-27)', rating: 70.5, slope: 124, holes: 18 }
];

export function buildSeed(now = new Date()) {
    const docs = {};
    docs[`users/${UID}`] = {
        uid: UID, displayName: 'Demo Golfer', email: 'demo.golfer@example.invalid',
        isApproved: true, isAdmin: false, isCoach: false, coaches: [], authProvider: 'demo',
        createdAt: now
    };
    docs[`profiles/${UID}`] = { uid: UID, displayName: 'Demo Golfer', createdAt: now };

    for (let i = 0; i < 20; i++) {
        const c = COURSES[i % COURSES.length];
        const date = new Date(now.getTime() - (118 - i * 6) * DAY);
        docs[`whs_rounds/demo-round-${i + 1}`] = {
            uid: UID, course: c.course, rating: c.rating, slope: c.slope,
            adjustedGross: 84 + ((i * 7) % 11), holesPlayed: c.holes,
            date, createdAt: date, notCounting: false, visibility: 'private'
        };
    }
    for (let i = 0; i < 3; i++) {
        const date = new Date(now.getTime() - (4 + i * 9) * DAY);
        docs[`practice_rounds/demo-practice-${i + 1}`] = {
            uid: UID, date, createdAt: date, notes: 'Demo practice round', visibility: 'private'
        };
    }
    docs['guests/guest_demo_partner'] = {
        name: 'Sam Sample', ownerUid: UID, createdAt: now, handicap: 18
    };
    docs['competitions/demo-comp-1'] = {
        name: 'Demo Club Day', createdBy: UID, createdAt: now, visibility: 'private',
        players: [{ uid: UID, name: 'Demo Golfer' }, { uid: 'guest_demo_partner', name: 'Sam Sample' }]
    };
    return docs;
}
