import { Camoufox } from 'camoufox-js';

// Receive profile data from parent process
process.on('message', async (message) => {
    if (message.type === 'LAUNCH') {
        const { profile } = message;
        await launchCamoufox(profile);
    }
});

async function launchCamoufox(profile) {

    try {
        // Prepare options
        const launchOptions = {
            headless: false,
            geo: profile.fingerprint?.geolocation?.enabled ? {
                latitude: profile.fingerprint.geolocation.latitude,
                longitude: profile.fingerprint.geolocation.longitude,
                accuracy: profile.fingerprint.geolocation.accuracy
            } : undefined,
            locale: (profile.fingerprint?.locale || 'en-US').replace('_', '-'),
            timezone: profile.fingerprint?.timezone,
        };

        if (profile.proxy && profile.proxy.enabled) {
            const protocol = profile.proxy.type || 'http';
            const proxyUrl = `${protocol}://${profile.proxy.host}:${profile.proxy.port}`;

            launchOptions.proxy = {
                server: proxyUrl,
                username: profile.proxy.username,
                password: profile.proxy.password
            };
        }

        // Camoufox function launches the browser immediately
        const browser = await Camoufox(launchOptions);

        const context = await browser.newContext();
        const page = await context.newPage();

        await page.goto('https://iphey.com');

        // Notify parent that launch was successful
        if (process.send) process.send({ type: 'LAUNCHED' });

        // Keep process alive
        browser.on('disconnected', () => {
            process.exit(0);
        });

    } catch (error) {
        console.error('[CamoufoxWorker] Error:', error);
        if (process.send) process.send({ type: 'ERROR', error: error.message });
        process.exit(1);
    }
}
