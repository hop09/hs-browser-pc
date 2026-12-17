const fs = require('fs');
const path = require('path');
const { app } = require('electron');

class FileLogger {
    constructor() {
        this.logDir = path.join(app.getPath('userData'), 'logs');
        this.logFile = path.join(this.logDir, 'debug.log');
        this.levels = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40 };
        const configuredLevel = (process.env.HBROWSER_LOG_LEVEL || 'WARN').toUpperCase();
        this.minLevel = this.levels[configuredLevel] || this.levels.WARN;

        // Ensure log directory exists
        if (!fs.existsSync(this.logDir)) {
            fs.mkdirSync(this.logDir, { recursive: true });
        }
    }

    log(level, message, data = null) {
        if ((this.levels[level] || this.levels.INFO) < this.minLevel) return;

        const timestamp = new Date().toISOString();
        let logEntry = `[${timestamp}] [${level}] ${message}`;

        if (data) {
            if (data instanceof Error) {
                logEntry += `\nStack: ${data.stack}`;
            } else {
                try {
                    logEntry += `\nData: ${JSON.stringify(data, null, 2)}`;
                } catch (e) {
                    logEntry += `\nData: [Circular/Unserializable]`;
                }
            }
        }

        logEntry += '\n' + '-'.repeat(80) + '\n';

        try {
            fs.appendFileSync(this.logFile, logEntry);
            if (level === 'ERROR') {
                console.error(`[${level}] ${message}`, data || '');
            } else if (level === 'WARN') {
                console.warn(`[${level}] ${message}`, data || '');
            }
        } catch (e) {
            console.error('Failed to write to log file:', e);
        }
    }

    info(message, data) { this.log('INFO', message, data); }
    warn(message, data) { this.log('WARN', message, data); }
    error(message, error) { this.log('ERROR', message, error); }

    getPath() { return this.logFile; }
}

module.exports = new FileLogger();
