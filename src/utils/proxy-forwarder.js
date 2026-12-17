const net = require('net');
const { SocksClient } = require('socks');

/**
 * Local Proxy Forwarder
 * Creates a local HTTP CONNECT proxy that forwards connections through an authenticated SOCKS5 proxy
 * This allows Chromium to use SOCKS5 proxies with authentication
 */
class ProxyForwarder {
    constructor() {
        this.servers = new Map(); // profileId -> { server, port }
        this.basePort = 10800; // Starting port for local proxies
        this.lastErrorLogAt = new Map();
    }

    /**
     * Start a local proxy forwarder for a profile
     * Returns the local port to use
     */
    async startForwarder(profileId, proxyConfig) {
        // If already running for this profile, stop it first
        if (this.servers.has(profileId)) {
            await this.stopForwarder(profileId);
        }

        const port = await this.findAvailablePort();
        const { server, sockets } = await this.createLocalProxy(proxyConfig, port);

        this.servers.set(profileId, { server, port, sockets });

        return port;
    }

    /**
     * Stop a profile's proxy forwarder
     */
    async stopForwarder(profileId) {
        const entry = this.servers.get(profileId);
        if (entry) {
            return new Promise((resolve) => {
                let settled = false;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    this.servers.delete(profileId);
                    resolve();
                };

                for (const socket of entry.sockets) {
                    socket.destroy();
                }

                entry.server.close(finish);
                const timeout = setTimeout(finish, 1000);
                timeout.unref?.();
            });
        }
    }

    /**
     * Stop all forwarders
     */
    async stopAll() {
        const promises = [];
        for (const profileId of this.servers.keys()) {
            promises.push(this.stopForwarder(profileId));
        }
        await Promise.all(promises);
    }

    /**
     * Avoid flooding logs when one bad proxy causes many connection attempts.
     */
    logLimitedError(key, ...args) {
        const now = Date.now();
        const last = this.lastErrorLogAt.get(key) || 0;
        if (now - last < 30000) return;
        this.lastErrorLogAt.set(key, now);
        console.error(...args);
    }

    /**
     * Find an available port
     */
    findAvailablePort() {
        return new Promise((resolve, reject) => {
            const port = this.basePort + this.servers.size;
            const testServer = net.createServer();

            testServer.once('error', (err) => {
                // Port in use, try next
                this.basePort++;
                resolve(this.findAvailablePort());
            });

            testServer.once('listening', () => {
                testServer.close(() => resolve(port));
            });

            testServer.listen(port, '127.0.0.1');
        });
    }

    /**
     * Create a local HTTP CONNECT proxy that forwards through SOCKS5
     */
    createLocalProxy(proxyConfig, localPort) {
        return new Promise((resolve, reject) => {
            const sockets = new Set();
            const server = net.createServer((clientSocket) => {
                sockets.add(clientSocket);
                clientSocket.on('close', () => sockets.delete(clientSocket));
                this.handleConnection(clientSocket, proxyConfig);
            });

            server.on('error', (err) => {
                console.error('[ProxyForwarder] Server error:', err);
                reject(err);
            });

            server.listen(localPort, '127.0.0.1', () => {
                resolve({ server, sockets });
            });
        });
    }

    /**
     * Handle incoming connection and forward through SOCKS5
     */
    handleConnection(clientSocket, proxyConfig) {
        let dataBuffer = Buffer.alloc(0);

        clientSocket.once('data', (data) => {
            dataBuffer = Buffer.concat([dataBuffer, data]);

            // Parse HTTP CONNECT request
            const request = dataBuffer.toString();
            const connectMatch = request.match(/^CONNECT ([^:]+):(\d+) HTTP/i);

            if (connectMatch) {
                const targetHost = connectMatch[1];
                const targetPort = parseInt(connectMatch[2], 10);

                this.connectThroughSocks(clientSocket, proxyConfig, targetHost, targetPort);
            } else {
                // Non-CONNECT request - forward directly through SOCKS
                const hostMatch = request.match(/Host: ([^\r\n:]+)(?::(\d+))?/i);
                if (hostMatch) {
                    const targetHost = hostMatch[1];
                    const targetPort = parseInt(hostMatch[2] || '80', 10);

                    this.forwardHttpThroughSocks(clientSocket, proxyConfig, targetHost, targetPort, dataBuffer);
                } else {
                    clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
                }
            }
        });

        clientSocket.on('error', (err) => {
            // Client disconnected
        });
    }

    /**
     * Handle CONNECT request - establish tunnel through SOCKS
     */
    async connectThroughSocks(clientSocket, proxyConfig, targetHost, targetPort) {
        try {
            // Ensure port is a number
            const proxyPort = parseInt(proxyConfig.port, 10);

            const socksOptions = {
                proxy: {
                    host: proxyConfig.host,
                    port: proxyPort,
                    type: proxyConfig.type === 'socks4' ? 4 : 5
                },
                command: 'connect',
                destination: {
                    host: targetHost,
                    port: targetPort
                },
                timeout: 30000
            };

            // Add authentication if provided
            if (proxyConfig.username && proxyConfig.password) {
                socksOptions.proxy.userId = proxyConfig.username;
                socksOptions.proxy.password = proxyConfig.password;
            }

            const info = await SocksClient.createConnection(socksOptions);
            const socksSocket = info.socket;

            // Send success response to client
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');

            // Pipe data between client and SOCKS connection
            clientSocket.pipe(socksSocket);
            socksSocket.pipe(clientSocket);

            clientSocket.on('error', () => socksSocket.destroy());
            socksSocket.on('error', () => clientSocket.destroy());
            clientSocket.on('close', () => socksSocket.destroy());
            socksSocket.on('close', () => clientSocket.destroy());

        } catch (err) {
            this.logLimitedError('socks-connect', '[ProxyForwarder] SOCKS connection failed:', err.message);
            clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        }
    }

    /**
     * Forward HTTP request through SOCKS (non-CONNECT)
     */
    async forwardHttpThroughSocks(clientSocket, proxyConfig, targetHost, targetPort, initialData) {
        try {
            // Ensure port is a number
            const proxyPort = parseInt(proxyConfig.port, 10);

            const socksOptions = {
                proxy: {
                    host: proxyConfig.host,
                    port: proxyPort,
                    type: proxyConfig.type === 'socks4' ? 4 : 5
                },
                command: 'connect',
                destination: {
                    host: targetHost,
                    port: targetPort
                },
                timeout: 30000
            };

            if (proxyConfig.username && proxyConfig.password) {
                socksOptions.proxy.userId = proxyConfig.username;
                socksOptions.proxy.password = proxyConfig.password;
            }

            const info = await SocksClient.createConnection(socksOptions);
            const socksSocket = info.socket;

            // Send initial data
            socksSocket.write(initialData);

            // Pipe data
            clientSocket.pipe(socksSocket);
            socksSocket.pipe(clientSocket);

            clientSocket.on('error', () => socksSocket.destroy());
            socksSocket.on('error', () => clientSocket.destroy());
            clientSocket.on('close', () => socksSocket.destroy());
            socksSocket.on('close', () => clientSocket.destroy());

        } catch (err) {
            this.logLimitedError('http-forward', '[ProxyForwarder] HTTP forward failed:', err.message);
            clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        }
    }
}

module.exports = ProxyForwarder;
