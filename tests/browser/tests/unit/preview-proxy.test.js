// @vitest-environment node
import { EventEmitter } from 'node:events';
import { createServer, request } from 'node:http';
import { beforeEach, expect, it, vi } from 'vitest';
import { previewProxy } from '../../../e2e/helpers/preview-proxy.js';

vi.mock('node:http', () => ({ createServer: vi.fn(), request: vi.fn() }));

const preview = 'http://localhost:4300';

beforeEach(() => {
    request.mockReset().mockImplementation(() => new EventEmitter());
    createServer.mockReset().mockImplementation(() => {
        const server = Object.assign(new EventEmitter(), {
            listen: vi.fn((port, host, ready) => { server.listening = true; ready(); }),
            address: () => ({ port: 49321 }),
            closeAllConnections: vi.fn(),
            close: vi.fn(done => { server.listening = false; done(); }),
        });
        return server;
    });
});

it('drops connections for the offline hole and restarts on the same browser origin', async () => {
    const proxy = await previewProxy(preview);
    expect(proxy.url).toBe('http://127.0.0.1:49321');
    const first = createServer.mock.results[0].value;
    expect(first.listen).toHaveBeenCalledWith(0, '127.0.0.1', expect.any(Function));
    await proxy.stop();
    await proxy.stop();
    expect(first.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(first.close).toHaveBeenCalledTimes(1);
    await proxy.start();
    const second = createServer.mock.results[1].value;
    expect(second.listen).toHaveBeenCalledWith(49321, '127.0.0.1', expect.any(Function));
    await proxy.stop();
    expect(second.close).toHaveBeenCalledTimes(1);
});

it('forwards the cache query and validator and relays the preview response', async () => {
    await previewProxy(preview);
    const [handle] = createServer.mock.calls[0];
    const incoming = {
        method: 'GET', url: '/course.json?v=2', pipe: vi.fn(),
        headers: { host: '127.0.0.1:49321', 'if-none-match': '"v1"' },
    };
    const response = { writeHead: vi.fn() };
    handle(incoming, response);
    const [url, options, receive] = request.mock.calls[0];
    expect(url.href).toBe(preview + incoming.url);
    expect(options).toMatchObject({ method: 'GET', headers: { host: 'localhost:4300', 'if-none-match': '"v1"' } });
    expect(incoming.pipe).toHaveBeenCalledWith(request.mock.results[0].value);
    const received = { statusCode: 200, headers: { etag: '"v2"' }, pipe: vi.fn() };
    receive(received);
    expect(response.writeHead).toHaveBeenCalledWith(200, received.headers);
    expect(received.pipe).toHaveBeenCalledWith(response);
});

it('ends the browser response when the preview connection fails', async () => {
    await previewProxy(preview);
    const [handle] = createServer.mock.calls[0];
    const response = { destroy: vi.fn() };
    handle({ method: 'GET', url: '/', pipe: vi.fn() }, response);
    request.mock.results[0].value.emit('error', new Error('offline'));
    expect(response.destroy).toHaveBeenCalledTimes(1);
});
