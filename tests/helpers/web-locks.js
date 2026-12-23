// jsdom has no Web Locks, and the app refuses to open a scorecard without
// them. Exclusive locks only, which is all the round editor asks for.
export function createWebLocks() {
    const held = new Map(); // name -> settles when that lock is released
    return {
        async request(name, options, callback) {
            await null; // browsers never grant synchronously
            while (held.has(name)) {
                if (options.ifAvailable) return callback(null);
                await held.get(name);
            }
            let release;
            held.set(name, new Promise(resolve => { release = resolve; }));
            try {
                return await callback({ name, mode: 'exclusive' });
            } finally {
                held.delete(name);
                release();
            }
        },
    };
}
