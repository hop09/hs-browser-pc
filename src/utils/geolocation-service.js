const https = require('https');
const net = require('net');
const { URL } = require('url');
const path = require('path');
const fs = require('fs');

function getBundledDataFile(filename) {
    const candidates = [];

    if (process.resourcesPath) {
        candidates.push(path.join(process.resourcesPath, 'data', filename));
    }

    candidates.push(path.join(__dirname, '..', '..', 'data', filename));

    return candidates.find((candidate) => fs.existsSync(candidate));
}

/**
 * IP Geolocation Service
 * Fetches location, timezone, and language data based on IP address
 */
class GeoLocationService {
    constructor() {
        // Load countries from locale-data.json
        this.countries = [];
        this.localeData = null;
        try {
            const localeDataPath = getBundledDataFile('locale-data.json');
            if (localeDataPath) {
                const data = JSON.parse(fs.readFileSync(localeDataPath, 'utf8'));
                this.localeData = data;
                this.countries = data.countries || [];
            }
        } catch (e) {
            console.warn('[Geolocation] Failed to load locale-data.json:', e.message || e);
        }

        // Free HTTPS IP geolocation APIs (no key required)
        this.apis = [
            {
                name: 'ipapi.co',
                url: 'https://ipapi.co/json/',
                parse: (data) => {
                    if (data.error || !data.ip) {
                        throw new Error(data.reason || 'IP API returned no IP');
                    }
                    return {
                        ip: data.ip,
                        country: data.country_code,
                        countryName: data.country_name,
                        region: data.region,
                        city: data.city,
                        lat: data.latitude,
                        lng: data.longitude,
                        timezone: data.timezone,
                        isp: data.org,
                        org: data.org
                    };
                }
            },
            {
                name: 'ipwho.is',
                url: 'https://ipwho.is/',
                parse: (data) => {
                    if (data.success === false || !data.ip) {
                        throw new Error(data.message || 'IP API returned no IP');
                    }
                    return {
                        ip: data.ip,
                        country: data.country_code,
                        countryName: data.country,
                        region: data.region,
                        city: data.city,
                        lat: data.latitude,
                        lng: data.longitude,
                        timezone: data.timezone?.id,
                        isp: data.connection?.isp,
                        org: data.connection?.org
                    };
                }
            }
        ];

        // Country to language mapping
        this.countryLanguages = {
            'US': 'en-US', 'GB': 'en-GB', 'CA': 'en-CA', 'AU': 'en-AU',
            'ES': 'es-ES', 'MX': 'es-MX', 'AR': 'es-ES',
            'BR': 'pt-BR', 'PT': 'pt-PT',
            'FR': 'fr-FR', 'BE': 'fr-FR',
            'DE': 'de-DE', 'AT': 'de-AT', 'CH': 'de-DE',
            'IT': 'it-IT',
            'NL': 'nl-NL',
            'RU': 'ru-RU', 'UA': 'uk-UA',
            'PL': 'pl-PL',
            'TR': 'tr-TR',
            'SA': 'ar-SA', 'EG': 'ar-EG', 'AE': 'ar-SA',
            'IL': 'he-IL',
            'IR': 'fa-IR',
            'IN': 'hi-IN',
            'BD': 'bn-BD',
            'TH': 'th-TH',
            'VN': 'vi-VN',
            'ID': 'id-ID',
            'MY': 'ms-MY',
            'CN': 'zh-CN', 'TW': 'zh-TW', 'HK': 'zh-TW',
            'JP': 'ja-JP',
            'KR': 'ko-KR',
            'SG': 'en-US',
            'PK': 'ur-PK'
        };
    }

    /**
     * Get country data by country code
     */
    getCountryData(countryCode) {
        const normalized = this.normalizeCountryCode(countryCode);
        return this.countries.find(c => this.normalizeCountryCode(c.code) === normalized);
    }

    /**
     * Get all countries
     */
    getAllCountries() {
        return this.countries;
    }

    /**
     * Detect location from current IP (no proxy)
     */
    async detectCurrentIP() {
        return await this.detectIP(null);
    }

    /**
     * Detect location from a specific IP or through a proxy
     */
    async detectIP(proxyConfig = null) {
        const proxy = this.normalizeProxyConfig(proxyConfig);
        if (proxyConfig && proxyConfig.enabled !== false && !proxy) {
            throw new Error('Invalid proxy configuration for IP detection');
        }
        let lastError = null;
        for (const api of this.apis) {
            try {
                const data = await this.fetchFromAPI(api, proxy);
                if (data && data.ip) {
                    return this.enrichData(data);
                }
            } catch (e) {
                lastError = e;
                console.warn(`[Geolocation] ${api.name} failed:`, e.message || e);
            }
        }
        throw new Error(lastError ? `All geolocation APIs failed: ${lastError.message || lastError}` : 'All geolocation APIs failed');
    }

    /**
     * Fetch data from an API, optionally through a proxy
     */
    fetchFromAPI(api, proxyConfig) {
        return new Promise(async (resolve, reject) => {
            const parsedUrl = new URL(api.url);
            if (parsedUrl.protocol !== 'https:') {
                reject(new Error(`${api.name} must use HTTPS`));
                return;
            }

            const options = {
                hostname: parsedUrl.hostname,
                port: parsedUrl.port || 443,
                path: parsedUrl.pathname + parsedUrl.search,
                method: 'GET',
                timeout: 15000,
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            };

            if (proxyConfig) {
                try {
                    const agent = await this.createProxyAgent(proxyConfig);
                    if (!agent) throw new Error(`Unsupported proxy type: ${proxyConfig.type || 'unknown'}`);
                    options.agent = agent;
                } catch (e) {
                    reject(e);
                    return;
                }
            }

            const req = https.request(options, (res) => {
                const statusCode = res.statusCode || 0;
                if (statusCode < 200 || statusCode >= 300) {
                    res.resume();
                    reject(new Error(`${api.name} returned HTTP ${statusCode}`));
                    return;
                }

                let data = '';
                res.on('data', chunk => {
                    data += chunk;
                    if (data.length > 131072) {
                        req.destroy(new Error(`${api.name} response too large`));
                    }
                });
                res.on('end', () => {
                    try {
                        const json = JSON.parse(data);
                        const parsed = api.parse(json);
                        resolve(this.validateGeoData(parsed, api.name));
                    } catch (e) {
                        reject(new Error(`Failed to parse response: ${e.message}`));
                    }
                });
            });

            req.on('error', (e) => reject(new Error(`Request failed: ${e.message}`)));
            req.on('timeout', () => {
                req.destroy();
                reject(new Error('Request timeout'));
            });
            req.end();
        });
    }

    /**
     * Create a proxy agent for HTTP/HTTPS/SOCKS proxies
     */
    async createProxyAgent(proxyConfig) {
        const { type, host, port, username, password } = this.normalizeProxyConfig(proxyConfig) || {};
        if (!type || !host || !port) return null;

        let proxyUrl;
        if (username && password) {
            proxyUrl = `${type}://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}:${port}`;
        } else {
            proxyUrl = `${type}://${host}:${port}`;
        }

        if (type === 'socks5' || type === 'socks4') {
            try {
                const { SocksProxyAgent } = require('socks-proxy-agent');
                return new SocksProxyAgent(proxyUrl);
            } catch (e) {
                return null;
            }
        }

        if (type === 'http' || type === 'https') {
            try {
                const { HttpsProxyAgent } = require('https-proxy-agent');
                return new HttpsProxyAgent(proxyUrl);
            } catch (e) {
                return null;
            }
        }

        return null;
    }

    normalizeProxyConfig(proxyConfig) {
        if (!proxyConfig || typeof proxyConfig !== 'object') return null;
        if (proxyConfig.enabled === false) return null;
        const host = String(proxyConfig.host || '').trim();
        const port = Number.parseInt(proxyConfig.port, 10);
        if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;

        let type = String(proxyConfig.type || 'http').trim().toLowerCase();
        if (type === 'socks') type = 'socks5';
        if (!['http', 'https', 'socks4', 'socks5'].includes(type)) return null;

        return {
            ...proxyConfig,
            type,
            host,
            port,
            username: proxyConfig.username || '',
            password: proxyConfig.password || ''
        };
    }

    normalizeCountryCode(countryCode) {
        return String(countryCode || '').trim().toUpperCase();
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

    getLocaleLanguages() {
        return Array.isArray(this.localeData?.languages) ? this.localeData.languages : [];
    }

    getLanguageEntry(code) {
        const normalized = String(code || '').trim().toLowerCase();
        return this.getLocaleLanguages().find(lang => String(lang.code || '').toLowerCase() === normalized);
    }

    getLanguageCodesForCountry(countryCode) {
        const country = this.normalizeCountryCode(countryCode);
        const configured = this.countryLanguages[country];
        const configuredBase = configured ? configured.split('-')[0].toLowerCase() : null;
        const countryMatches = this.getLocaleLanguages().filter(lang =>
            String(lang.code || '').toUpperCase().endsWith(`-${country}`)
        );

        let primary = null;
        if (configured) {
            const configuredUsesCountry = configured.toUpperCase().endsWith(`-${country}`);
            if (configuredUsesCountry && this.getLanguageEntry(configured)) {
                primary = configured;
            } else if (configuredBase) {
                const countrySpecific = countryMatches.find(lang =>
                    String(lang.code || '').split('-')[0].toLowerCase() === configuredBase
                );
                primary = countrySpecific?.code || null;
            }
        }

        primary = primary || countryMatches[0]?.code || configured || 'en-US';
        const base = primary.split('-')[0];
        return [...new Set(base && base !== primary ? [primary, base] : [primary])];
    }

    cleanString(value, maxLength = 120) {
        const text = String(value || '').trim();
        return text ? text.slice(0, maxLength) : null;
    }

    validateGeoData(data, apiName) {
        if (!data || typeof data !== 'object') {
            throw new Error(`${apiName} returned invalid geolocation data`);
        }

        const ip = String(data.ip || '').trim();
        if (!net.isIP(ip)) {
            throw new Error(`${apiName} returned invalid IP`);
        }

        const country = this.normalizeCountryCode(data.country);
        if (!/^[A-Z]{2}$/.test(country)) {
            throw new Error(`${apiName} returned invalid country code`);
        }

        const lat = data.lat == null ? null : Number(data.lat);
        const lng = data.lng == null ? null : Number(data.lng);
        if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
            (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))) {
            throw new Error(`${apiName} returned invalid coordinates`);
        }

        return {
            ip,
            country,
            countryName: this.cleanString(data.countryName),
            region: this.cleanString(data.region),
            city: this.cleanString(data.city),
            lat,
            lng,
            timezone: this.normalizeTimezone(data.timezone),
            isp: this.cleanString(data.isp),
            org: this.cleanString(data.org)
        };
    }

    /**
     * Enrich the data with language and other derived fields
     */
    enrichData(data) {
        data.country = this.normalizeCountryCode(data.country);
        const apiTimezone = this.normalizeTimezone(data.timezone);
        // Try to get full country data from countries list
        const countryData = this.getCountryData(data.country);

        if (countryData) {
            // Use data from countries list
            data.language = countryData.locale;
            data.languages = countryData.languages;
            data.countryFlag = countryData.flag;
            data.currency = countryData.currency;
        } else {
            data.languages = this.getLanguageCodesForCountry(data.country);
            data.language = data.languages[0];
        }

        const fallbackTimezone = this.normalizeTimezone(countryData?.timezone);
        data.timezone = apiTimezone || fallbackTimezone || null;
        data.timezoneSource = apiTimezone ? 'ip' : (fallbackTimezone ? 'country' : null);
        data.locale = String(data.language || 'en-US').replace('-', '_');

        // Calculate timezone offset
        if (data.timezone) {
            try {
                const formatter = new Intl.DateTimeFormat('en-US', {
                    timeZone: data.timezone,
                    timeZoneName: 'shortOffset'
                });
                const parts = formatter.formatToParts(new Date());
                const offsetPart = parts.find(p => p.type === 'timeZoneName');
                data.timezoneOffset = offsetPart ? offsetPart.value : '';
                data.timezoneDisplay = `${data.timezoneOffset} ${data.timezone}`;
            } catch (e) {
                data.timezoneOffset = '';
                data.timezoneDisplay = data.timezone;
            }
        }

        // Calculate accuracy (estimate based on city-level detection)
        data.accuracy = Math.floor(Math.random() * 50) + 1000; // City-level accuracy

        // Format location display
        if (data.city && data.countryName) {
            data.locationDisplay = `${data.city}, ${data.countryName}`;
        } else if (data.countryName) {
            data.locationDisplay = data.countryName;
        } else {
            data.locationDisplay = 'Unknown';
        }

        return data;
    }

    /**
     * Get language for a country
     */
    getLanguageForCountry(countryCode) {
        return this.getLanguageCodesForCountry(countryCode)[0];
    }
}

module.exports = GeoLocationService;
