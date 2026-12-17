const { spawn } = require('child_process');
const path = require('path');

class CamoufoxLauncher {
    constructor() {
        this.processes = new Map();
    }

    async launch(profile) {

        return new Promise((resolve, reject) => {
            // Use .mjs extension for ESM support
            const workerScript = path.join(__dirname, 'worker_camoufox.mjs');

            // Use 'node' from system path (v20+), NOT process.execPath (Electron v18)
            // We assume 'node' is in PATH and is the version we checked (v22)
            const child = spawn('node', [workerScript], {
                stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
                env: { ...process.env, FORCE_COLOR: '1' }
            });

            child.on('message', (msg) => {
                if (msg.type === 'LAUNCHED') {
                    this.processes.set(profile.id, child);
                    resolve({
                        close: async () => {
                            child.kill();
                            this.processes.delete(profile.id);
                        }
                    });
                } else if (msg.type === 'ERROR') {
                    console.error('[CamoufoxLauncher] Worker reported error:', msg.error);
                    reject(new Error(msg.error));
                }
            });

            child.on('error', (err) => {
                const msg = `Failed to spawn node process: ${err.message}. Ensure Node.js v20+ is installed and in PATH.`;
                console.error('[CamoufoxLauncher]', msg);
                reject(new Error(msg));
            });

            child.on('exit', (code) => {
                if (code !== 0 && !this.processes.has(profile.id)) {
                    const msg = `Worker exited prematurely with code ${code}`;
                    console.error('[CamoufoxLauncher]', msg);
                    reject(new Error(msg));
                }
                this.processes.delete(profile.id);
            });

            // Send configuration to worker
            child.send({ type: 'LAUNCH', profile });
        });
    }
}

module.exports = CamoufoxLauncher;
