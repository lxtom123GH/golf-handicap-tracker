// Independent scripts, in playing order. Each row is one hole, each column
// one golfer. Each token is a separately interruptible input on that card.
export const course = 'Keperra – West Course (9 holes)';
export const tee = 'Blue (Men)';
const pars = [4, 4, 4, 4, 5, 4, 3, 4, 3];

export const rounds = [
    {
        name: 'pair', guests: ['Sam'], start: 1, mode: 'detailed',
        holes: [
            ['shot par + putt putt', 'par'],
            ['par', 'par +'],
            ['par -', 'par'],
            ['par +', 'par +'],
            ['par + -', 'par'],
            ['par', 'par +'],
            ['par', 'par -'],
            ['par +', 'par'],
            ['par +', 'par + -'],
        ],
    },
    {
        name: 'four', guests: ['Sam', 'Jo', 'Lee'], start: 8, mode: 'simple',
        holes: [
            ['par', 'par +', 'par', 'par -'],
            ['par +', 'par', 'par +', 'par'],
            ['par', 'par', 'par', 'par +'],
            ['par -', 'par +', 'par', 'par'],
            ['par', 'par', 'par +', 'par'],
            ['par +', 'par', 'par', 'par +'],
            ['par', 'par', 'par +', 'par'],
            ['par', 'par +', 'par', 'par'],
            ['par', 'par', 'par', 'par + -'],
        ],
    },
];

// Expand to a JSON log with the entire expected card after every action.
// Never read scores, hole order or pars from the app under test.
export function events(round) {
    const players = [null, ...round.guests].map(() => ({ scores: {}, putts: {} }));
    const log = [];
    const shots = [];
    let hole = round.start;
    function record(action, player) {
        log.push({
            step: log.length + 1, action, player, hole,
            expected: structuredClone({ players, shots }),
        });
    }
    for (const [i, row] of round.holes.entries()) {
        hole = (round.start - 1 + i) % 9 + 1;
        record(i ? 'next' : 'start');
        for (const [player, tokens] of row.entries()) {
            const { scores, putts } = players[player];
            for (const action of tokens.split(' ')) {
                const gross = scores[hole] || 0;
                switch (action) {
                    case 'shot':
                        shots.push({ hole, shotNumber: gross + 1, physicalHole: hole + 18 });
                        scores[hole] = gross + 1;
                        break;
                    case 'par': scores[hole] = pars[hole - 1]; break;
                    case '+': scores[hole] = gross + 1; break;
                    case '-': scores[hole] = gross - 1; break;
                    case 'putt': putts[hole] = (putts[hole] || 0) + 1; break;
                    default: throw new Error(`Unknown input ${action}`);
                }
                record(action, player);
            }
        }
    }
    record('finish');
    record('save');
    return log;
}

export function savedCard({ scores, putts }) {
    const sum = values => Object.values(values).reduce((n, v) => n + v, 0);
    return {
        courseName: course, holesPlayed: 9, totalGross: sum(scores), totalPutts: sum(putts),
        holeScores: Object.entries(scores).map(([n, gross]) => ({
            h: Number(n), par: pars[n - 1], gross, putts: putts[n] || 0,
        })),
    };
}

// A failed assertion (including its diff) stops this replay, not other runs.
export async function replay(log, runEvent) {
    for (const event of log) {
        const { expected, ...input } = event;
        try {
            await runEvent(input, expected);
        } catch (error) {
            throw new Error(`First divergence at ${JSON.stringify(input)}\n${error.message}`, { cause: error });
        }
    }
}
