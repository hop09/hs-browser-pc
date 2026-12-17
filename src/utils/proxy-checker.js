const https = require('https');
const net = require('net');
const { SocksClient } = require('socks');

/**
 * Proxy Checker Service
 * Check proxy liveness, detect IP through proxy, parse proxy lists
 */
class ProxyChecker {
    constructor() {
        this.timeout = 10000; // 10 seconds timeout
    }

    normalizeProxy(proxy) {
        if (!proxy || typeof proxy !== 'object') return null;

        const host = String(proxy.host || '').trim();
        const port = Number.parseInt(proxy.port, 10);
        let type = String(proxy.type || 'http').trim().toLowerCase();
        if (type === 'socks') type = 'socks5';

        if (!['http', 'https', 'socks4', 'socks5'].includes(type)) type = 'http';
        if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;

        return {
            ...proxy,
            type,
            host,
            port,
            username: String(proxy.username || '').trim(),
            password: String(proxy.password || '')
        };
    }

    cleanString(value, maxLength = 120) {
        const text = String(value || '').trim();
        return text ? text.slice(0, maxLength) : null;
    }

    normalizeTimezone(timezone) {
        const value = String(timezone || '').trim();
        if (!value) return null;
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
            return value;
        } catch (e) {
            return null;
        }
    }

    normalizeGeoResult(json, expectedIP = null) {
        if (!json || typeof json !== 'object') {
            throw new Error('Geolocation lookup failed');
        }

        let raw;
        if (json.success !== undefined || json.connection) {
            if (json.success === false) {
                throw new Error(json.message || 'Geolocation lookup failed');
            }
            raw = {
                ip: json.ip,
                country: json.country_code,
                countryName: json.country,
                region: json.region,
                city: json.city,
                lat: json.latitude,
                lng: json.longitude,
                timezone: json.timezone?.id,
                isp: json.connection?.isp,
                org: json.connection?.org
            };
        } else {
            if (json.error) {
                throw new Error(json.reason || 'Geolocation lookup failed');
            }
            raw = {
                ip: json.ip,
                country: json.country_code,
                countryName: json.country_name,
                region: json.region,
                city: json.city,
                lat: json.latitude,
                lng: json.longitude,
                timezone: json.timezone,
                isp: json.org,
                org: json.org
            };
        }

        const ip = String(raw.ip || '').trim();
        if (!net.isIP(ip)) {
            throw new Error('Geolocation lookup returned invalid IP');
        }
        if (expectedIP && ip !== expectedIP) {
            throw new Error('Geolocation lookup returned mismatched IP');
        }

        const country = String(raw.country || '').trim().toUpperCase();
        if (!/^[A-Z]{2}$/.test(country)) {
            throw new Error('Geolocation lookup returned invalid country code');
        }

        const lat = raw.lat == null ? null : Number(raw.lat);
        const lng = raw.lng == null ? null : Number(raw.lng);
        if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
            (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))) {
            throw new Error('Geolocation lookup returned invalid coordinates');
        }

        const timezone = this.normalizeTimezone(raw.timezone);
        const countryName = this.cleanString(raw.countryName);
        const region = this.cleanString(raw.region);
        const city = this.cleanString(raw.city);
        const locationDisplay = [city, region, countryName].filter(Boolean).join(', ');

        return {
            ip,
            country,
            countryName,
            region,
            city,
            lat,
            lng,
            timezone,
            timezoneSource: timezone ? 'ip' : null,
            isp: this.cleanString(raw.isp),
            org: this.cleanString(raw.org),
            locationDisplay: locationDisplay || null
        };
    }

    normalizeOriginIP(value) {
        const ip = String(value || '')
            .split(',')
            .map(part => part.trim())
            .find(part => net.isIP(part));
        return ip || null;
    }

    buildProxyAgent(proxy) {
        proxy = this.normalizeProxy(proxy);
        if (!proxy) throw new Error('Invalid proxy host or port');

        const credentials = proxy.username
            ? `${encodeURIComponent(proxy.username)}${proxy.password ? `:${encodeURIComponent(proxy.password)}` : ''}@`
            : '';
        const proxyUrl = `${proxy.type}://${credentials}${proxy.host}:${proxy.port}`;

        if (proxy.type === 'socks5' || proxy.type === 'socks4') {
            const { SocksProxyAgent } = require('socks-proxy-agent');
            return new SocksProxyAgent(proxyUrl);
        }

        const { HttpsProxyAgent } = require('https-proxy-agent');
        return new HttpsProxyAgent(proxyUrl);
    }

    requestJson(url, agent = null) {
        return new Promise((resolve, reject) => {
            const parsedUrl = new URL(url);
            if (parsedUrl.protocol !== 'https:') {
                reject(new Error('Refusing non-HTTPS lookup URL'));
                return;
            }

            const options = {
                hostname: parsedUrl.hostname,
                port: parsedUrl.port || 443,
                path: parsedUrl.pathname + parsedUrl.search,
                method: 'GET',
                timeout: this.timeout,
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            };
            if (agent) options.agent = agent;

            const req = https.request(options, (res) => {
                const statusCode = res.statusCode || 0;
                if (statusCode < 200 || statusCode >= 300) {
                    res.resume();
                    reject(new Error(`HTTP ${statusCode}`));
                    return;
                }

                let data = '';
                res.on('data', chunk => {
                    data += chunk;
                    if (data.length > 131072) {
                        req.destroy(new Error('Lookup response too large'));
                    }
                });
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(data));
                    } catch (e) {
                        reject(new Error('Failed to parse lookup response'));
                    }
                });
            });

            req.on('timeout', () => {
                req.destroy();
                reject(new Error('Request timeout'));
            });
            req.on('error', reject);
            req.end();
        });
    }

    async fetchGeoJson(agent = null, ip = null) {
        const cleanIP = ip ? this.normalizeOriginIP(ip) : null;
        if (ip && !cleanIP) throw new Error('Invalid IP for geolocation lookup');

        const urls = cleanIP
            ? [`https://ipapi.co/${encodeURIComponent(cleanIP)}/json/`, `https://ipwho.is/${encodeURIComponent(cleanIP)}`]
            : ['https://ipapi.co/json/', 'https://ipwho.is/'];

        let lastError = null;
        for (const url of urls) {
            try {
                const json = await this.requestJson(url, agent);
                return this.normalizeGeoResult(json, cleanIP);
            } catch (e) {
                lastError = e;
            }
        }
        throw lastError || new Error('Geolocation lookup failed');
    }

    /**
     * Parse a list of proxies from text
     * Supports formats:
     * - host:port
     * - host:port:user:pass
     * - type://host:port
     * - type://user:pass@host:port
     */
    parseProxyList(text) {
        const lines = text.split(/[\r\n]+/).filter(line => line.trim());
        const proxies = [];

        for (const line of lines) {
            const proxy = this.parseProxyString(line.trim());
            if (proxy) {
                proxies.push(proxy);
            }
        }

        return proxies;
    }

    /**
     * Parse a single proxy string
     */
    parseProxyString(str) {
        if (!str) return null;

        try {
            const original = str.trim();
            str = original;

            let type = 'http';
            let typeExplicit = false; // Track if type was explicitly set via URL prefix
            let host = '';
            let port = '';
            let username = '';
            let password = '';

            // Check for URL format: type://...
            const urlMatch = str.match(/^(https?|socks[45]?):\/\/(.+)$/i);
            if (urlMatch) {
                type = urlMatch[1].toLowerCase();
                if (type === 'socks') type = 'socks5';
                typeExplicit = true;
                const parsedUrl = new URL(`${type}://${urlMatch[2]}`);
                host = parsedUrl.hostname;
                port = parsedUrl.port;
                username = decodeURIComponent(parsedUrl.username || '');
                password = decodeURIComponent(parsedUrl.password || '');
            } else {
                // Check for host:port:user:pass format
                const parts = str.split(':');
                if (parts.length >= 2) {
                    host = parts[0];
                    port = parts[1];
                    if (parts.length >= 4) {
                        username = parts[2];
                        password = parts.slice(3).join(':');
                    }
                }
            }

            const parsedPort = Number.parseInt(port, 10);
            if (host && Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
                return {
                    type,
                    typeExplicit,
                    host,
                    port: parsedPort,
                    username,
                    password,
                    original,
                    status: 'unchecked' // unchecked, checking, live, dead
                };
            }
        } catch (e) {}

        return null;
    }

    /**
     * Check if a proxy is alive
     */
    async checkProxy(proxy) {
        proxy = this.normalizeProxy(proxy);
        if (!proxy) {
            return { alive: false, error: 'Invalid proxy host or port', responseTime: 0 };
        }

        const startTime = Date.now();

        try {
            const result = proxy.type === 'socks5' || proxy.type === 'socks4'
                ? await this.checkSocksProxy(proxy)
                : await this.checkHttpProxy(proxy);

            const responseTime = Date.now() - startTime;
            if (result?.alive !== true) {
                return { ...result, responseTime };
            }

            try {
                const geo = await this.getIPThroughProxy(proxy);
                return {
                    ...result,
                    ...geo,
                    alive: true,
                    responseTime
                };
            } catch (geoError) {
                try {
                    const detectedIP = this.normalizeOriginIP(result?.ip) || await this.getOriginThroughProxy(proxy);
                    const geo = await this.getGeoForIPDirect(detectedIP);
                    return {
                        ...result,
                        ...geo,
                        alive: true,
                        responseTime
                    };
                } catch (fallbackError) {
                    const errors = [geoError?.message, fallbackError?.message].filter(Boolean).join('; ');
                    return {
                        ...result,
                        alive: true,
                        responseTime,
                        geoError: errors || 'Geolocation lookup failed'
                    };
                }
            }
        } catch (error) {
            return {
                alive: false,
                error: error.message || 'Connection failed',
                responseTime: Date.now() - startTime
            };
        }
    }

    /**
     * Detect the visible exit IP through a proxy without requiring geo metadata.
     */
    async getOriginThroughProxy(proxy) {
        proxy = this.normalizeProxy(proxy);
        if (!proxy) throw new Error('Invalid proxy host or port');

        if (proxy.type === 'socks5' || proxy.type === 'socks4') {
            return this.getOriginThroughSocksProxy(proxy);
        }
        return this.getOriginThroughHttpProxy(proxy);
    }

    async getOriginThroughHttpProxy(proxy) {
        const result = await this.checkHttpProxy(proxy);
        const ip = this.normalizeOriginIP(result?.ip);
        if (result?.alive === true && ip) return ip;
        throw new Error(result?.error || 'Unable to detect proxy IP');
    }

    async getOriginThroughSocksProxy(proxy) {
        const agent = this.buildProxyAgent(proxy);
        const json = await this.requestJson('https://httpbin.org/ip', agent);
        const ip = this.normalizeOriginIP(json.origin);
        if (!ip) throw new Error('No proxy IP in response');
        return ip;
    }

    async getGeoForIPDirect(ip) {
        const cleanIP = this.normalizeOriginIP(ip);
        if (!cleanIP) throw new Error('Unable to detect proxy IP');
        return this.fetchGeoJson(null, cleanIP);
    }

    /**
     * Check SOCKS proxy by attempting a connection
     */
    async checkSocksProxy(proxy) {
        const socksOptions = {
            proxy: {
                host: proxy.host,
                port: proxy.port,
                type: proxy.type === 'socks4' ? 4 : 5
            },
            command: 'connect',
            destination: {
                host: 'ipapi.co',
                port: 443
            },
            timeout: this.timeout
        };

        if (proxy.username) {
            socksOptions.proxy.userId = proxy.username;
        }
        if (proxy.password) {
            socksOptions.proxy.password = proxy.password;
        }

        const { socket } = await SocksClient.createConnection(socksOptions);
        socket.destroy();
        return { alive: true };
    }

    /**
     * Check HTTP proxy by making a request
     */
    async checkHttpProxy(proxy) {
        try {
            const agent = this.buildProxyAgent(proxy);
            const json = await this.requestJson('https://httpbin.org/ip', agent);
            const ip = this.normalizeOriginIP(json.origin);
            if (!ip) {
                return { alive: false, error: 'Proxy IP response was invalid' };
            }
            return { alive: true, ip };
        } catch (err) {
            return { alive: false, error: err.message || 'Connection failed' };
        }
    }

    /**
     * Get IP through a proxy using IP detection API
     */
    async getIPThroughProxy(proxy) {
        return new Promise((resolve, reject) => {
            proxy = this.normalizeProxy(proxy);
            if (!proxy) {
                reject(new Error('Invalid proxy host or port'));
                return;
            }

            if (proxy.type === 'socks5' || proxy.type === 'socks4') {
                this.getIPThroughSocksProxy(proxy)
                    .then(resolve)
                    .catch(reject);
            } else {
                this.getIPThroughHttpProxy(proxy)
                    .then(resolve)
                    .catch(reject);
            }
        });
    }

    /**
     * Get IP through HTTP proxy
     */
    async getIPThroughHttpProxy(proxy) {
        return this.fetchGeoJson(this.buildProxyAgent(proxy));
    }

    /**
     * Get IP through SOCKS proxy using socks-proxy-agent
     */
    async getIPThroughSocksProxy(proxy) {
        return this.fetchGeoJson(this.buildProxyAgent(proxy));
    }

    /**
     * Check multiple proxies in parallel
     */
    async checkProxies(proxies, onProgress) {
        const results = [];
        const total = proxies.length;
        let completed = 0;
        let liveCount = 0;

        // Process in batches of 10 to avoid overwhelming network
        const batchSize = 10;
        for (let i = 0; i < proxies.length; i += batchSize) {
            const batch = proxies.slice(i, i + batchSize);
            const batchPromises = batch.map(async (proxy) => {
                const result = await this.checkProxy(proxy);
                completed++;
                if (result.alive) liveCount++;

                // Flatten the result - merge proxy fields with result fields
                const flatResult = {
                    ...proxy,  // Include original proxy fields (type, host, port, username, password)
                    ...result  // Include check result fields (alive, responseTime, ip, error)
                };

                if (onProgress) {
                    onProgress({
                        checked: completed,
                        total,
                        live: liveCount,
                        result: flatResult
                    });
                }
                return flatResult;
            });

            const batchResults = await Promise.all(batchPromises);
            results.push(...batchResults);
        }

        return results;
    }
}

module.exports = ProxyChecker;
