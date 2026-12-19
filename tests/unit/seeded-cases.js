import { inspect } from 'node:util';

// Each property has its own repeatable stream, independent of test order.
export function checkCases(seed, generate, check) {
    let state = seed;
    function int(limit) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor(state / 2 ** 32 * limit);
    }

    for (let i = 0; i < 1200; i++) {
        const input = generate(int, i);
        try {
            check(input);
        } catch (error) {
            throw new Error(`seed ${seed}, case ${i}, input ${inspect(input)}`, { cause: error });
        }
    }
}
