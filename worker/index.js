const PHOTO_PREFIX = 'photos/';
const PHOTO_LINK_TTL_MS = 30 * 60 * 1000;
const PHOTO_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHONE_NUMBER_PATTERN = /^\+[1-9]\d{1,14}$/;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_PER_IP = 60;
const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_RATE_LIMIT_PER_IP = 5;
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const ADMIN_SESSION_COOKIE = '__Host-booth-admin';

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/api/admin/session') {
            return handleAdminSessionStatus(request, env);
        }

        if (url.pathname === '/api/admin/login') {
            return handleAdminLogin(request, env);
        }

        if (url.pathname === '/api/admin/logout') {
            return handleAdminLogout(request, env);
        }

        if (url.pathname === '/api/send-photo') {
            return handleSendPhoto(request, env);
        }

        if (url.pathname.startsWith('/p/')) {
            return handlePhotoLink(request, env, url.pathname);
        }

        return env.ASSETS.fetch(request);
    },

    scheduled(_controller, env, ctx) {
        ctx.waitUntil(cleanupExpiredPhotos(env.PHOTOS).catch(error => {
            console.error('Temporary photo cleanup failed.', error);
        }));
    }
};

export class SmsRateLimiter {
    constructor(ctx) {
        this.ctx = ctx;
    }

    async fetch(request) {
        if (request.method !== 'POST') {
            return new Response(null, { status: 405, headers: { Allow: 'POST' } });
        }

        const path = new URL(request.url).pathname;
        if (path === '/rate-limit/send') {
            return this.consumeRateLimit('send', RATE_WINDOW_MS, RATE_LIMIT_PER_IP);
        }
        if (path === '/rate-limit/login') {
            return this.consumeRateLimit('login', LOGIN_RATE_WINDOW_MS, LOGIN_RATE_LIMIT_PER_IP);
        }

        if (path.startsWith('/admin-session/')) {
            return this.handleAdminSessionRequest(path, request);
        }

        return new Response(null, { status: 404 });
    }

    async consumeRateLimit(name, windowMs, limit) {
        const window = Math.floor(Date.now() / windowMs);
        const allowed = await this.ctx.storage.transaction(async transaction => {
            const key = `rate-limit:${name}`;
            const previous = await transaction.get(key);
            const count = previous && previous.window === window ? previous.count : 0;
            if (count >= limit) return false;

            await transaction.put(key, { window, count: count + 1 });
            return true;
        });

        return new Response(null, { status: allowed ? 204 : 429 });
    }

    async handleAdminSessionRequest(path, request) {
        let body;
        try {
            body = await request.json();
        } catch {
            return new Response(null, { status: 400 });
        }

        if (!body || typeof body.tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.tokenHash)) {
            return new Response(null, { status: 400 });
        }

        if (path === '/admin-session/create') {
            if (!Number.isSafeInteger(body.expiresAt) || body.expiresAt <= Date.now()) {
                return new Response(null, { status: 400 });
            }
            await this.ctx.storage.put('admin-session', {
                tokenHash: body.tokenHash,
                expiresAt: body.expiresAt
            });
            return new Response(null, { status: 204 });
        }

        if (path === '/admin-session/validate') {
            const session = await this.ctx.storage.get('admin-session');
            if (!session || session.expiresAt <= Date.now()) {
                if (session) await this.ctx.storage.delete('admin-session');
                return new Response(null, { status: 401 });
            }
            return new Response(null, {
                status: session.tokenHash === body.tokenHash ? 204 : 401
            });
        }

        if (path === '/admin-session/delete') {
            const session = await this.ctx.storage.get('admin-session');
            if (session && session.tokenHash === body.tokenHash) {
                await this.ctx.storage.delete('admin-session');
            }
            return new Response(null, { status: 204 });
        }

        return new Response(null, { status: 404 });
    }
}

async function handleAdminSessionStatus(request, env) {
    if (request.method !== 'GET') {
        return jsonResponse({ error: 'Use GET to check the booth sign-in.' }, 405, { Allow: 'GET' });
    }

    if (!isAdminPasscodeConfigured(env)) {
        return jsonResponse({ configured: false, authenticated: false });
    }

    try {
        const authenticated = await isAdminSessionValid(request, env);
        return jsonResponse({ configured: true, authenticated });
    } catch (error) {
        console.error('Unable to check the booth sign-in.', error);
        return jsonResponse({ error: 'The booth sign-in service is unavailable. Try again later.' }, 503);
    }
}

async function handleAdminLogin(request, env) {
    if (request.method !== 'POST') {
        return jsonResponse({ error: 'Use POST to sign in to the booth.' }, 405, { Allow: 'POST' });
    }
    if (!isSameOriginRequest(request)) {
        return jsonResponse({ error: 'This request did not come from the photo booth.' }, 403);
    }
    if (!isAdminPasscodeConfigured(env)) {
        return jsonResponse({ error: 'Set a booth owner passcode of at least 16 characters in Cloudflare Worker secrets.' }, 503);
    }
    if (!env.SMS_RATE_LIMITER) {
        return jsonResponse({ error: 'The booth sign-in service is unavailable. Try again later.' }, 503);
    }
    const declaredLength = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(declaredLength) && declaredLength > 1024) {
        return jsonResponse({ error: 'The passcode request is too large.' }, 413);
    }

    const clientIp = request.headers.get('CF-Connecting-IP');
    if (!clientIp) {
        return jsonResponse({ error: 'The booth sign-in service is unavailable. Try again later.' }, 503);
    }

    let rateLimitResponse;
    try {
        const limiterId = env.SMS_RATE_LIMITER.idFromName(`login:${clientIp}`);
        const limiter = env.SMS_RATE_LIMITER.get(limiterId);
        rateLimitResponse = await limiter.fetch('https://rate-limiter/rate-limit/login', { method: 'POST' });
    } catch (error) {
        console.error('Booth sign-in rate limiting is unavailable.', error);
        return jsonResponse({ error: 'The booth sign-in service is unavailable. Try again later.' }, 503);
    }

    if (rateLimitResponse.status === 429) {
        return jsonResponse({ error: 'Too many sign-in attempts. Wait 15 minutes, then try again.' }, 429);
    }
    if (!rateLimitResponse.ok) {
        return jsonResponse({ error: 'The booth sign-in service is unavailable. Try again later.' }, 503);
    }

    let body;
    try {
        body = await request.json();
    } catch {
        return jsonResponse({ error: 'Enter the booth owner passcode.' }, 400);
    }
    if (!body || typeof body.passcode !== 'string' || body.passcode.length > 256) {
        return jsonResponse({ error: 'Enter the booth owner passcode.' }, 400);
    }
    if (!timingSafeStringEqual(body.passcode, env.BOOTH_ADMIN_PASSCODE)) {
        return jsonResponse({ error: 'That booth owner passcode is not correct.' }, 401);
    }

    const token = createAdminSessionToken();
    const expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
    try {
        const sessionResponse = await requestAdminSessionStore(env, 'create', token, expiresAt);
        if (!sessionResponse.ok) {
            throw new Error(`Session store returned HTTP ${sessionResponse.status}.`);
        }
    } catch (error) {
        console.error('Unable to create a booth sign-in session.', error);
        return jsonResponse({ error: 'The booth could not sign in. Try again later.' }, 503);
    }

    return jsonResponse(
        { authenticated: true },
        200,
        { 'Set-Cookie': createAdminSessionCookie(token) }
    );
}

async function handleAdminLogout(request, env) {
    if (request.method !== 'POST') {
        return jsonResponse({ error: 'Use POST to lock texting.' }, 405, { Allow: 'POST' });
    }
    if (!isSameOriginRequest(request)) {
        return jsonResponse({ error: 'This request did not come from the photo booth.' }, 403);
    }

    const token = getAdminSessionToken(request);
    if (token) {
        try {
            const sessionResponse = await requestAdminSessionStore(env, 'delete', token);
            if (!sessionResponse.ok) {
                throw new Error(`Session store returned HTTP ${sessionResponse.status}.`);
            }
        } catch (error) {
            console.error('Unable to revoke a booth sign-in session.', error);
            return jsonResponse(
                { error: 'The booth could not confirm sign-out. Try again.' },
                503,
                { 'Set-Cookie': clearAdminSessionCookie() }
            );
        }
    }

    return jsonResponse(
        { authenticated: false },
        200,
        { 'Set-Cookie': clearAdminSessionCookie() }
    );
}

async function handleSendPhoto(request, env) {
    if (request.method !== 'POST') {
        return jsonResponse({ error: 'Use POST to send a photo.' }, 405, { Allow: 'POST' });
    }

    const requestUrl = new URL(request.url);
    if (!isSameOriginRequest(request)) {
        return jsonResponse({ error: 'This request did not come from the photo booth.' }, 403);
    }
    if (!isAdminPasscodeConfigured(env)) {
        return jsonResponse({ error: 'Texting is locked until a booth owner passcode is configured.' }, 503);
    }
    try {
        if (!await isAdminSessionValid(request, env)) {
            return jsonResponse({ error: 'Sign in through Booth Configuration to enable texting.' }, 401);
        }
    } catch (error) {
        console.error('Unable to verify the booth sign-in.', error);
        return jsonResponse({ error: 'The booth sign-in service is unavailable. Try again later.' }, 503);
    }

    const declaredLength = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PHOTO_BYTES + 65536) {
        return jsonResponse({ error: 'The photo must be smaller than 5 MB.' }, 413);
    }

    const publicBaseUrl = getPublicBaseUrl(env, requestUrl);
    if (!publicBaseUrl) {
        return jsonResponse({ error: 'SMS delivery is not configured for this deployment yet.' }, 503);
    }

    if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_MESSAGING_SERVICE_SID) {
        return jsonResponse({ error: 'SMS delivery is not configured on this server yet.' }, 503);
    }

    let form;
    try {
        form = await request.formData();
    } catch {
        return jsonResponse({ error: 'The photo request could not be read.' }, 400);
    }

    const phone = form.get('phone');
    const consent = form.get('consent');
    const photo = form.get('photo');

    if (typeof phone !== 'string' || !PHONE_NUMBER_PATTERN.test(phone.trim())) {
        return jsonResponse({ error: 'Enter a valid phone number in international format, including + and the country code.' }, 400);
    }
    if (consent !== 'yes') {
        return jsonResponse({ error: 'Confirm that you agree to receive the photo link by text.' }, 400);
    }
    if (!photo || typeof photo === 'string' || typeof photo.size !== 'number') {
        return jsonResponse({ error: 'The photo file is missing.' }, 400);
    }
    if (photo.type !== 'image/jpeg') {
        return jsonResponse({ error: 'The photo must be a JPEG image.' }, 415);
    }
    if (photo.size === 0 || photo.size > MAX_PHOTO_BYTES) {
        return jsonResponse({ error: 'The photo must be smaller than 5 MB.' }, 413);
    }

    const clientIp = request.headers.get('CF-Connecting-IP');
    if (!clientIp || !env.SMS_RATE_LIMITER || !env.PHOTOS) {
        return jsonResponse({ error: 'The photo delivery service is unavailable. Try again later.' }, 503);
    }

    let rateLimitResponse;
    try {
        const limiterId = env.SMS_RATE_LIMITER.idFromName(`send:${clientIp}`);
        const limiter = env.SMS_RATE_LIMITER.get(limiterId);
        rateLimitResponse = await limiter.fetch('https://rate-limiter/rate-limit/send', { method: 'POST' });
    } catch (error) {
        console.error('SMS rate limiting is unavailable.', error);
        return jsonResponse({ error: 'The photo delivery service is unavailable. Try again later.' }, 503);
    }

    if (rateLimitResponse.status === 429) {
        return jsonResponse({ error: 'This booth has reached its hourly texting limit. Please try again later.' }, 429);
    }
    if (!rateLimitResponse.ok) {
        return jsonResponse({ error: 'The photo delivery service is unavailable. Try again later.' }, 503);
    }

    const token = createPhotoToken();
    const objectKey = `${PHOTO_PREFIX}${token}.jpg`;
    const expiresAt = Date.now() + PHOTO_LINK_TTL_MS;

    try {
        await env.PHOTOS.put(objectKey, photo, {
            httpMetadata: {
                contentType: 'image/jpeg',
                cacheControl: 'private, no-store'
            },
            customMetadata: {
                expiresAt: String(expiresAt)
            }
        });
    } catch (error) {
        console.error('Unable to store a photo for delivery.', error);
        return jsonResponse({ error: 'The photo could not be stored for delivery. Try again.' }, 503);
    }

    const photoUrl = new URL(`/p/${token}`, publicBaseUrl).toString();
    const message = `Your photo is ready: ${photoUrl} Link expires in 30 minutes. Reply STOP to opt out. Msg & data rates may apply.`;
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`;

    let twilioResponse;
    try {
        twilioResponse = await fetch(twilioUrl, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: new URLSearchParams({
                To: phone.trim(),
                MessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID,
                Body: message
            })
        });
    } catch (error) {
        await deleteUnsentPhoto(env.PHOTOS, objectKey);
        console.error('Could not reach the SMS provider.', error);
        return jsonResponse({ error: 'The text could not be sent. Check the connection and try again.' }, 502);
    }

    if (!twilioResponse.ok) {
        await deleteUnsentPhoto(env.PHOTOS, objectKey);
        console.error('The SMS provider rejected a photo-link request.', { status: twilioResponse.status });
        return jsonResponse({ error: 'The text could not be sent. Check the Twilio sender setup and phone number.' }, 502);
    }

    return jsonResponse({ message: 'Text sent. Your private photo link expires in 30 minutes.' });
}

function isAdminPasscodeConfigured(env) {
    return typeof env.BOOTH_ADMIN_PASSCODE === 'string' && env.BOOTH_ADMIN_PASSCODE.length >= 16;
}

function isSameOriginRequest(request) {
    return request.headers.get('Origin') === new URL(request.url).origin;
}

function timingSafeStringEqual(left, right) {
    const encoder = new TextEncoder();
    const leftBytes = encoder.encode(left);
    const rightBytes = encoder.encode(right);
    let difference = leftBytes.length ^ rightBytes.length;
    const length = Math.max(leftBytes.length, rightBytes.length);
    for (let index = 0; index < length; index += 1) {
        difference |= (leftBytes[index] || 0) ^ (rightBytes[index] || 0);
    }
    return difference === 0;
}

function createAdminSessionToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function getAdminSessionToken(request) {
    const cookieHeader = request.headers.get('Cookie') || '';
    const cookie = cookieHeader.split(';').map(value => value.trim())
        .find(value => value.startsWith(`${ADMIN_SESSION_COOKIE}=`));
    const token = cookie ? cookie.slice(ADMIN_SESSION_COOKIE.length + 1) : '';
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function createAdminSessionCookie(token) {
    const maxAge = Math.floor(ADMIN_SESSION_TTL_MS / 1000);
    return `${ADMIN_SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

function clearAdminSessionCookie() {
    return `${ADMIN_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

async function requestAdminSessionStore(env, operation, token, expiresAt) {
    if (!env.SMS_RATE_LIMITER) {
        throw new Error('The booth sign-in storage binding is missing.');
    }

    const tokenHash = await hashAdminSessionToken(token);
    const passcodeVersion = await hashAdminSessionToken(env.BOOTH_ADMIN_PASSCODE);
    const id = env.SMS_RATE_LIMITER.idFromName(`booth-admin-sessions:${passcodeVersion}`);
    const store = env.SMS_RATE_LIMITER.get(id);
    return store.fetch(`https://booth-session/admin-session/${operation}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenHash, expiresAt })
    });
}

async function isAdminSessionValid(request, env) {
    const token = getAdminSessionToken(request);
    if (!token) return false;

    const sessionResponse = await requestAdminSessionStore(env, 'validate', token);
    if (sessionResponse.status === 401) return false;
    if (!sessionResponse.ok) {
        throw new Error(`Session store returned HTTP ${sessionResponse.status}.`);
    }
    return true;
}

async function hashAdminSessionToken(token) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function handlePhotoLink(request, env, pathname) {
    if (request.method !== 'GET') {
        return jsonResponse({ error: 'Use GET to download a photo.' }, 405, { Allow: 'GET' });
    }

    const match = /^\/p\/([a-f0-9]{64})$/.exec(pathname);
    if (!match) return new Response('Photo link not found.', { status: 404 });

    const objectKey = `${PHOTO_PREFIX}${match[1]}.jpg`;
    const photo = await env.PHOTOS.get(objectKey);
    if (!photo) return new Response('Photo link not found.', { status: 404 });

    const expiresAt = Number(photo.customMetadata?.expiresAt);
    if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
        await env.PHOTOS.delete(objectKey);
        return new Response('This photo link has expired.', { status: 410 });
    }

    return new Response(photo.body, {
        headers: {
            'Content-Type': 'image/jpeg',
            'Content-Disposition': 'attachment; filename="photo-booth.jpg"',
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

async function cleanupExpiredPhotos(bucket) {
    const cutoff = Date.now() - PHOTO_RETENTION_MS;
    let cursor;

    do {
        const page = await bucket.list({ prefix: PHOTO_PREFIX, cursor, limit: 1000 });
        const expiredKeys = page.objects
            .filter(object => object.uploaded.getTime() < cutoff)
            .map(object => object.key);
        if (expiredKeys.length) await bucket.delete(expiredKeys);
        cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
}

async function deleteUnsentPhoto(bucket, objectKey) {
    try {
        await bucket.delete(objectKey);
    } catch (error) {
        console.error('Unable to remove a photo after a failed text send.', error);
    }
}

function getPublicBaseUrl(env, requestUrl) {
    if (!env.PUBLIC_BASE_URL || env.PUBLIC_BASE_URL.includes('replace-with-your-worker')) return null;

    try {
        const configuredUrl = new URL(env.PUBLIC_BASE_URL);
        if (configuredUrl.protocol !== 'https:' || configuredUrl.origin !== requestUrl.origin) return null;
        return configuredUrl.origin;
    } catch {
        return null;
    }
}

function createPhotoToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function jsonResponse(payload, status = 200, additionalHeaders = {}) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...additionalHeaders
        }
    });
}
