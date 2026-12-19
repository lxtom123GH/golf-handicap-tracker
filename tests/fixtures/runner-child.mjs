// Exercise the CLI wrappers without starting a browser or emulator.
import child from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter } from 'node:events';

net.createServer = () => ({
    once() {}, listen(_, ready) { ready(); }, close(done) { done(); },
    address: () => ({ port: 31234 }),
});
const write = fs.writeFileSync;
fs.writeFileSync = (file, data, options) => {
    if (process.env.CRASH && String(file).endsWith('.json')) {
        write(file, data.slice(0, 5));
        process.exit(71);
    }
    write(file, data, options);
};
function check(config) {
    const expected = fs.readFileSync(config, 'utf8');
    JSON.parse(expected);
    if (!process.env.PAUSE) return;
    write('ready', '');
    const deadline = Date.now() + 8000;
    while (!fs.existsSync('resume') && Date.now() < deadline) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
    if (fs.readFileSync(config, 'utf8') !== expected) throw Error('config changed');
}
child.spawnSync = (_, args, { env }) => {
    check(env.EMU_CONFIG);
    return { status: 0 };
};
child.spawn = (_, args) => {
    check(args[args.indexOf('--config') + 1]);
    const result = new EventEmitter();
    queueMicrotask(() => result.emit('exit', 0));
    return result;
};
syncBuiltinESMExports();
