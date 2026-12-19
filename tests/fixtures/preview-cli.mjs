import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { existsSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';

child.execFileSync = (_, args) => {
    if (args.includes('hosting:channel:list')) {
        if (process.env.INCOMPLETE) return '{}';
        const channels = readdirSync('channels').map(name => ({ name }));
        if (process.env.PAUSE && !existsSync('ready')) {
            writeFileSync('ready', '');
            const deadline = Date.now() + 8000;
            while (!existsSync('resume') && Date.now() < deadline) {
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
            }
        }
        return JSON.stringify({ result: { channels } });
    }
    if (!args.includes('hosting:channel:delete')) throw Error('unexpected command');
    if (process.env.FAIL) throw Error('delete unavailable');
    unlinkSync('channels/' + args[args.indexOf('hosting:channel:delete') + 1]);
    if (process.env.INTERRUPT) process.exit(71);
    return '';
};
syncBuiltinESMExports();
