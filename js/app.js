const EVENT_TEXT_STORAGE_KEY = 'photobooth-event-text-v1';
const BOOTH_SETTINGS_DATABASE = 'photobooth-settings';
const BOOTH_SETTINGS_STORE = 'settings';
const BOOTH_SETTINGS_KEY = 'current';
const BOOTH_GALLERY_STORE = 'recent-gallery';
const BOOTH_GALLERY_KEY = 'photos';
const COUNTDOWN_TICK_MS = 1200;
const READY_PROMPT_MS = COUNTDOWN_TICK_MS;
const CAPTURED_PHOTO_PREVIEW_MS = 1000;
const PRINT_CONTENT_SCALE = 0.96;
const BORDER_SAFE_CONTENT_SCALE = 0.85;
const STRIP_PHOTO_SAFE_CONTENT_SCALE = 0.65;
const CAPTURE_PREVIEW_ASPECT_RATIOS = {
    single: 1340 / 765,
    grid4: 890 / 555,
    strip2: 450 / 490,
    portrait4: 450 / 490
};

const EVENT_FONT_OPTIONS = [
    { value: 'Alex Brush', label: 'Alex Brush' },
    { value: 'Cinzel', label: 'Cinzel' },
    { value: 'Cooper Black', label: 'Cooper Black' },
    { value: 'Courier New', label: 'Courier New' },
    { value: 'Helvetica', label: 'Helvetica' },
    { value: 'Montserrat', label: 'Montserrat' },
    { value: 'New Century Schoolbook', label: 'New Century Schoolbook' },
    { value: 'Optima', label: 'Optima' },
    { value: 'Playfair Display', label: 'Playfair Display' },
    { value: 'Times New Roman', label: 'Times New Roman' }
];

const GUEST_BORDER_THEMES = [
    { id: 'sage', label: 'Botanical Sage' },
    { id: 'gold', label: 'Elegance Gold' },
    { id: 'minimal', label: 'Minimal Modern' },
    { id: 'rose', label: 'Rose Romance' },
    { id: 'ocean', label: 'Coastal Blue' },
    { id: 'lavender', label: 'Lavender' },
    { id: 'terracotta', label: 'Cinnabar Red' },
    { id: 'midnight', label: 'Midnight' }
];

let boothSettingsDatabasePromise = null;
let boothSettingsSaveTimeout = null;
let galleryWriteQueue = Promise.resolve();
let sendPhotoDialogPausedAutoReset = false;
let sendPhotoRequestInProgress = false;
let smsAdminConfigured = false;
let smsAdminAuthenticated = false;
let smsAdminRequestInProgress = false;
let smsPhoneInput = null;
let printPreviewDialogPausedAutoReset = false;

const state = {

            currentScreen: 'mode',

            selectedTemplate: 'single',

            overlayTheme: 'sage',

            printBackground: 'theme',

            customPrintBackgroundImage: null,

            customPrintBackgroundName: '',

            customThemeColors: {
                background: '#F4F6F4',
                accent: '#82A479',
                text: '#363F3B'
            },

            borderStyle: 'classic',

            guestPrintTheme: null,

            capturedImages: [],

            eventData: {

                title: "MY EVENT",
                date: "2027-01-01",
                subtitle: "Thank you for joining us!",
                fonts: {
                    title: 'Playfair Display',
                    date: 'Cinzel',
                    subtitle: 'Montserrat'
                },

                countdownSeconds: 3,

                resetSeconds: 60

            },

            webcamStream: null,

            cameraStartPromise: null,

            captureInProgress: false,

            captureCancelled: false,

            countdownTimeout: null,

            countdownResolve: null,

            captureDelayTimeout: null,

            captureDelayResolve: null,

            selectedCameraId: '',

            audioContext: null,

            eventLogoDataUrl: '',

            recentGallery: [],

            galleryStorageError: '',

            galleryMutationCount: 0,

            autoResetTimer: null,

            resetCountdownRemaining: 60,

            autoResetPauseReasons: new Set()

        };

        const DOM = {

            main: document.querySelector('main'),

            screens: {

                mode: document.getElementById('screen-mode'),

                capture: document.getElementById('screen-capture'),

                review: document.getElementById('screen-review')

            },

            video: document.getElementById('webcam'),

            cameraSelect: document.getElementById('cfg-camera'),

            cameraStatus: document.getElementById('camera-status'),

            logoInput: document.getElementById('cfg-logo'),

            logoPreview: document.getElementById('logo-preview'),

            logoPreviewContainer: document.getElementById('logo-preview-container'),

            logoStatus: document.getElementById('logo-status'),

            canvas: document.getElementById('output-canvas'),

            capturePreview: document.querySelector('.capture-preview-frame'),

            captureControls: document.querySelector('.capture-controls'),

            capturedPhotoPreview: document.getElementById('captured-photo-preview'),

            printBackgroundImage: document.getElementById('water-lilies-background-image'),

            printBackgroundFileInput: document.getElementById('cfg-print-background-file'),

            countdownOverlay: document.getElementById('countdown-overlay'),

            countdownNumber: document.getElementById('countdown-number'),

            sequenceIndicator: document.getElementById('sequence-indicator'),

            flashOverlay: document.getElementById('flash-overlay'),

            headerTitle: document.getElementById('header-title'),

            headerDate: document.getElementById('header-date'),

            qrModal: document.getElementById('qr-modal'),

            printPreviewOpenButton: document.getElementById('open-print-preview'),

            printPreviewModal: document.getElementById('print-preview-modal'),

            galleryModal: document.getElementById('gallery-modal'),

            adminDrawer: document.getElementById('admin-drawer')

        };

        window.addEventListener('DOMContentLoaded', async () => {

            lucide.createIcons();
            initializeSmsPhoneInput();

            await loadPersistentBoothSettings();
            await loadRecentGallery();
            document.getElementById('cfg-title').value = state.eventData.title;
            syncEventDateInputs();
            document.getElementById('cfg-subtitle').value = state.eventData.subtitle;
            syncEventFontInputs();
            initializePrintBackground();
            applyAppTheme(getOverlayThemeColors());
            PhotoBoothBorders.renderOptions('review-border-options', 'guest');
            PhotoBoothBorders.renderOptions('settings-border-options', 'settings');
            syncBorderStyleOptions();
            updateHeaderDisplay();
            document.getElementById('send-photo-form').addEventListener('submit', handleSendPhotoSubmit);
            initializeSendPhotoSubmitState();
            refreshSmsAdminSession();
            window.addEventListener('resize', updateCapturePreviewSize);
            if (window.visualViewport) {
                window.visualViewport.addEventListener('resize', updateCapturePreviewSize);
            }

        });

        function initializeSmsPhoneInput() {
            const input = document.getElementById('send-photo-phone');
            if (typeof window.intlTelInput !== 'function') {
                document.getElementById('send-photo-phone-help').textContent =
                    'The country selector could not load. Check your connection and refresh the page.';
                console.error('The international phone country selector failed to load.');
                return;
            }

            try {
                smsPhoneInput = window.intlTelInput(input, {
                    initialCountry: 'ca',
                    countryOrder: ['ca', 'us'],
                    countrySearch: true,
                    countrySelectorMode: 'AUTO',
                    separateDialCode: true,
                    classNames: { container: 'w-full' },
                    loadUtils: () => import(
                        'https://cdn.jsdelivr.net/npm/intl-tel-input@29.5.13/dist/js/utils.js'
                    )
                });
            } catch (error) {
                document.getElementById('send-photo-phone-help').textContent =
                    'The country selector could not load. Check your connection and refresh the page.';
                console.error('The international phone country selector could not be initialized.', error);
            }
        }

        function updateSendPhotoSubmitState() {
            const phoneInput = document.getElementById('send-photo-phone');
            const consentInput = document.getElementById('send-photo-consent');
            const submitButton = document.getElementById('send-photo-submit');
            submitButton.disabled = !phoneInput.value.trim() || !consentInput.checked || sendPhotoRequestInProgress;
        }

        function initializeSendPhotoSubmitState() {
            const phoneInput = document.getElementById('send-photo-phone');
            const consentInput = document.getElementById('send-photo-consent');
            phoneInput.addEventListener('input', updateSendPhotoSubmitState);
            phoneInput.addEventListener('change', updateSendPhotoSubmitState);
            consentInput.addEventListener('change', updateSendPhotoSubmitState);
            document.getElementById('send-photo-form').addEventListener('reset', () => {
                queueMicrotask(updateSendPhotoSubmitState);
            });
            updateSendPhotoSubmitState();
        }

        function updateSmsAdminControls(configured, authenticated, message) {
            smsAdminConfigured = configured;
            smsAdminAuthenticated = configured && authenticated;
            document.getElementById('sms-admin-status').textContent = message || (
                !configured
                    ? 'Texting is not configured on this server. Set the booth owner passcode in Cloudflare Worker secrets.'
                    : smsAdminAuthenticated
                        ? 'Texting is unlocked on this booth. The sign-in expires after 12 hours.'
                        : 'Texting is locked. Sign in with the booth owner passcode to enable it.'
            );
            document.getElementById('sms-admin-login-form').classList.toggle(
                'hidden',
                smsAdminAuthenticated
            );
            document.getElementById('sms-admin-logout-button').classList.toggle(
                'hidden',
                !smsAdminAuthenticated
            );

            const sendButton = document.getElementById('send-photo-button');
            sendButton.disabled = !smsAdminAuthenticated;
            sendButton.title = smsAdminAuthenticated
                ? 'Send this photo by text'
                : 'Sign in through Booth Configuration to enable texting';
            const sendButtonReason = document.getElementById('send-photo-disabled-reason');
            sendButtonReason.classList.toggle('hidden', smsAdminAuthenticated);
            sendButtonReason.textContent = smsAdminAuthenticated ? '' : 'This feature is disabled';
        }

        async function refreshSmsAdminSession() {
            try {
                const response = await fetch('/api/admin/session', {
                    method: 'GET',
                    headers: { Accept: 'application/json' },
                    credentials: 'same-origin',
                    cache: 'no-store'
                });
                if (response.status === 404) {
                    updateSmsAdminControls(
                        false,
                        false,
                        'Texting sign-in is available after deploying the Cloudflare Worker.'
                    );
                    return;
                }

                let result;
                try {
                    result = await response.json();
                } catch {
                    throw new Error('The booth sign-in service returned an unexpected response.');
                }
                if (!response.ok) {
                    throw new Error(typeof result.error === 'string'
                        ? result.error
                        : 'Could not check the booth sign-in.');
                }
                if (result.configured !== true) {
                    updateSmsAdminControls(
                        false,
                        false,
                        'Texting is not configured. Add a booth owner passcode in Cloudflare Worker secrets.'
                    );
                    return;
                }

                updateSmsAdminControls(
                    true,
                    result.authenticated === true,
                    result.authenticated === true
                        ? 'Texting is unlocked on this booth. The sign-in expires after 12 hours.'
                        : 'Texting is locked. Sign in with the booth owner passcode to enable it.'
                );
            } catch (error) {
                console.error('Unable to verify the booth texting sign-in.', error);
                updateSmsAdminControls(
                    true,
                    false,
                    error instanceof TypeError
                        ? 'Could not reach the booth sign-in service. Texting remains locked.'
                        : error instanceof Error
                            ? `${error.message} Texting remains locked.`
                            : 'Could not verify the booth sign-in. Texting remains locked.'
                );
            }
        }

        async function loginForSmsSending(event) {
            event.preventDefault();
            if (smsAdminRequestInProgress) return;

            const form = document.getElementById('sms-admin-login-form');
            if (!form.reportValidity()) return;

            const passcodeInput = document.getElementById('sms-admin-passcode');
            const loginButton = document.getElementById('sms-admin-login-button');
            smsAdminRequestInProgress = true;
            loginButton.disabled = true;
            document.getElementById('sms-admin-status').textContent = 'Checking the booth owner passcode…';

            try {
                const response = await fetch('/api/admin/login', {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json'
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({ passcode: passcodeInput.value })
                });
                let result;
                try {
                    result = await response.json();
                } catch {
                    throw new Error(response.status === 404
                        ? 'Texting sign-in is available after deploying the Cloudflare Worker.'
                        : 'The booth sign-in service returned an unexpected response.');
                }
                if (!response.ok) {
                    throw new Error(typeof result.error === 'string'
                        ? result.error
                        : 'The booth could not sign in.');
                }
                if (result.authenticated !== true) {
                    throw new Error('The booth sign-in was not confirmed by the server.');
                }

                form.reset();
                updateSmsAdminControls(
                    true,
                    true,
                    'Texting is unlocked on this booth. The sign-in expires after 12 hours.'
                );
            } catch (error) {
                console.error('Booth owner sign-in failed.', error);
                const message = error instanceof Error
                    ? error.message
                    : 'The booth could not sign in. Try again.';
                document.getElementById('sms-admin-status').textContent = message;
            } finally {
                smsAdminRequestInProgress = false;
                passcodeInput.value = '';
                loginButton.disabled = false;
            }
        }

        async function logoutFromSmsSending() {
            if (smsAdminRequestInProgress) return;

            const logoutButton = document.getElementById('sms-admin-logout-button');
            smsAdminRequestInProgress = true;
            logoutButton.disabled = true;
            document.getElementById('sms-admin-status').textContent = 'Locking photo texting…';

            try {
                const response = await fetch('/api/admin/logout', {
                    method: 'POST',
                    headers: { Accept: 'application/json' },
                    credentials: 'same-origin'
                });
                let result;
                try {
                    result = await response.json();
                } catch {
                    throw new Error('The booth sign-out service returned an unexpected response.');
                }
                if (!response.ok) {
                    throw new Error(typeof result.error === 'string'
                        ? result.error
                        : 'The booth could not confirm sign-out.');
                }

                updateSmsAdminControls(
                    true,
                    false,
                    'Texting is locked. Sign in with the booth owner passcode to enable it again.'
                );
            } catch (error) {
                console.error('Booth owner sign-out failed.', error);
                document.getElementById('sms-admin-status').textContent = error instanceof Error
                    ? `${error.message} The current sign-in remains active.`
                    : 'The booth could not confirm sign-out. The current sign-in remains active.';
            } finally {
                smsAdminRequestInProgress = false;
                logoutButton.disabled = false;
            }
        }

        function openBoothSettingsDatabase() {
            if (boothSettingsDatabasePromise) return boothSettingsDatabasePromise;

            boothSettingsDatabasePromise = new Promise((resolve, reject) => {
                const request = indexedDB.open(BOOTH_SETTINGS_DATABASE, 2);
                request.onupgradeneeded = () => {
                    const database = request.result;
                    if (!database.objectStoreNames.contains(BOOTH_SETTINGS_STORE)) {
                        database.createObjectStore(BOOTH_SETTINGS_STORE);
                    }
                    if (!database.objectStoreNames.contains(BOOTH_GALLERY_STORE)) {
                        database.createObjectStore(BOOTH_GALLERY_STORE);
                    }
                };
                request.onsuccess = () => {
                    const database = request.result;
                    database.onversionchange = () => database.close();
                    resolve(database);
                };
                request.onerror = () => reject(request.error || new Error('Unable to open booth settings storage.'));
                request.onblocked = () => reject(new Error('Booth settings storage is blocked by another open page.'));
            }).catch(error => {
                boothSettingsDatabasePromise = null;
                throw error;
            });

            return boothSettingsDatabasePromise;
        }

        function readBoothSettings(database) {
            return new Promise((resolve, reject) => {
                const transaction = database.transaction(BOOTH_SETTINGS_STORE, 'readonly');
                const request = transaction.objectStore(BOOTH_SETTINGS_STORE).get(BOOTH_SETTINGS_KEY);
                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => reject(request.error || new Error('Unable to read saved booth settings.'));
                transaction.onabort = () => reject(transaction.error || new Error('Reading booth settings was interrupted.'));
            });
        }

        function writeBoothSettings(database, settings) {
            return new Promise((resolve, reject) => {
                const transaction = database.transaction(BOOTH_SETTINGS_STORE, 'readwrite');
                transaction.objectStore(BOOTH_SETTINGS_STORE).put(settings, BOOTH_SETTINGS_KEY);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error || new Error('Unable to save booth settings.'));
                transaction.onabort = () => reject(transaction.error || new Error('Saving booth settings was interrupted.'));
            });
        }

        async function loadPersistentBoothSettings() {
            try {
                const database = await openBoothSettingsDatabase();
                const savedSettings = await readBoothSettings(database);
                if (savedSettings) {
                    await applyPersistentBoothSettings(savedSettings);
                    return;
                }

                const legacyText = localStorage.getItem(EVENT_TEXT_STORAGE_KEY);
                if (!legacyText) return;
                const eventText = JSON.parse(legacyText);
                if (!eventText || typeof eventText !== 'object' ||
                    typeof eventText.title !== 'string' ||
                    typeof eventText.date !== 'string' ||
                    typeof eventText.subtitle !== 'string') {
                    throw new Error('Saved event text has an invalid format.');
                }

                state.eventData.title = /DENNIS.*HONG.*ENGAGEMENT PARTY/i.test(eventText.title)
                    ? "MY EVENT"
                    : eventText.title;
                state.eventData.date = toCalendarDate(eventText.date) || '';
                state.eventData.subtitle = eventText.subtitle;
                if (eventText.fonts && typeof eventText.fonts === 'object') {
                    state.eventData.fonts = {
                        title: getSavedFont(eventText.fonts.title, 'Playfair Display'),
                        date: getSavedFont(eventText.fonts.date, 'Cinzel'),
                        subtitle: getSavedFont(eventText.fonts.subtitle, 'Montserrat')
                    };
                }
                await savePersistentBoothSettings();
            } catch (error) {
                console.error('Unable to load saved booth settings.', error);
                document.getElementById('settings-status').textContent =
                    'Could not load saved booth settings from this device.';
            }
        }

        async function applyPersistentBoothSettings(settings) {
            if (!settings || typeof settings !== 'object') {
                throw new Error('Saved booth settings have an invalid format.');
            }

            if (typeof settings.title === 'string') {
                state.eventData.title = /DENNIS.*HONG.*ENGAGEMENT PARTY/i.test(settings.title)
                    ? "MY EVENT"
                    : settings.title;
            }
            if (typeof settings.date === 'string') state.eventData.date = toCalendarDate(settings.date) || '';
            if (typeof settings.subtitle === 'string') state.eventData.subtitle = settings.subtitle;
            if (settings.fonts && typeof settings.fonts === 'object') {
                state.eventData.fonts = {
                    title: getSavedFont(settings.fonts.title, 'Playfair Display'),
                    date: getSavedFont(settings.fonts.date, 'Cinzel'),
                    subtitle: getSavedFont(settings.fonts.subtitle, 'Montserrat')
                };
            }
            if ([3, 5, 10].includes(Number(settings.countdownSeconds))) {
                state.eventData.countdownSeconds = Number(settings.countdownSeconds);
            }
            if ([30, 60, 90].includes(Number(settings.resetSeconds))) {
                state.eventData.resetSeconds = Number(settings.resetSeconds);
            }
            if (typeof settings.selectedCameraId === 'string') {
                state.selectedCameraId = settings.selectedCameraId;
            }

            const themes = ['sage', 'gold', 'minimal', 'rose', 'ocean', 'lavender', 'terracotta', 'midnight', 'custom'];
            if (themes.includes(settings.overlayTheme)) state.overlayTheme = settings.overlayTheme;
            if (settings.customThemeColors && ['background', 'accent', 'text'].every(color =>
                /^#[0-9a-f]{6}$/i.test(settings.customThemeColors[color])
            )) {
                state.customThemeColors = { ...settings.customThemeColors };
            } else if (state.overlayTheme !== 'custom') {
                state.customThemeColors = { ...getOverlayThemeColors(state.overlayTheme) };
            }
            if (PhotoBoothBorders.hasStyle(settings.borderStyle)) state.borderStyle = settings.borderStyle;
            if (['theme', 'water-lilies', 'custom'].includes(settings.printBackground)) {
                state.printBackground = settings.printBackground;
            }

            state.eventLogoDataUrl = typeof settings.eventLogoDataUrl === 'string' ? settings.eventLogoDataUrl : '';
            if (typeof settings.customPrintBackgroundDataUrl === 'string' && settings.customPrintBackgroundDataUrl) {
                try {
                    state.customPrintBackgroundImage = await loadImage(settings.customPrintBackgroundDataUrl);
                    state.customPrintBackgroundName = typeof settings.customPrintBackgroundName === 'string'
                        ? settings.customPrintBackgroundName
                        : 'Custom background';
                } catch (error) {
                    console.error('Unable to restore the saved print background image.', error);
                    state.customPrintBackgroundImage = null;
                    state.customPrintBackgroundName = '';
                    state.printBackground = 'theme';
                }
            }

            if (state.printBackground === 'custom' && !state.customPrintBackgroundImage) {
                state.printBackground = 'theme';
            }

            if (state.eventLogoDataUrl) {
                try {
                    await loadImage(state.eventLogoDataUrl);
                } catch (error) {
                    console.error('Unable to restore the saved event logo.', error);
                    state.eventLogoDataUrl = '';
                }
            }

            document.getElementById('cfg-title').value = state.eventData.title;
            document.getElementById('cfg-subtitle').value = state.eventData.subtitle;
            document.getElementById('cfg-countdown').value = String(state.eventData.countdownSeconds);
            document.getElementById('cfg-reset').value = String(state.eventData.resetSeconds);
            document.getElementById('cfg-camera').value = state.selectedCameraId;
            document.getElementById('custom-bg-color').value = state.customThemeColors.background;
            document.getElementById('custom-accent-color').value = state.customThemeColors.accent;
            document.getElementById('custom-text-color').value = state.customThemeColors.text;
            syncEventFontInputs();
            syncEventDateInputs();
            updateLogoPreview();
            document.getElementById('custom-print-background-preview').src =
                state.customPrintBackgroundImage ? state.customPrintBackgroundImage.src : '';
            document.getElementById('custom-print-background-preview').classList.toggle('hidden', !state.customPrintBackgroundImage);
            document.getElementById('custom-print-background-placeholder').classList.toggle('hidden', Boolean(state.customPrintBackgroundImage));
            document.getElementById('custom-print-background-name').textContent = state.customPrintBackgroundName;
            document.getElementById('custom-print-background-remove').classList.toggle('hidden', !state.customPrintBackgroundImage);
            syncPrintBackgroundOptions();
            applyAppTheme(getOverlayThemeColors());
            syncBorderStyleOptions();
            updateHeaderDisplay();
        }

        function loadImage(source) {
            return new Promise((resolve, reject) => {
                const image = new Image();
                image.onload = () => resolve(image);
                image.onerror = () => reject(new Error('The saved image could not be loaded.'));
                image.src = source;
            });
        }

        function getPersistentBoothSettings() {
            return {
                title: state.eventData.title,
                date: state.eventData.date,
                subtitle: state.eventData.subtitle,
                fonts: { ...state.eventData.fonts },
                countdownSeconds: state.eventData.countdownSeconds,
                resetSeconds: state.eventData.resetSeconds,
                selectedCameraId: state.selectedCameraId,
                overlayTheme: state.overlayTheme,
                customThemeColors: { ...state.customThemeColors },
                borderStyle: state.borderStyle,
                printBackground: state.printBackground,
                eventLogoDataUrl: state.eventLogoDataUrl,
                customPrintBackgroundDataUrl: state.customPrintBackgroundImage
                    ? state.customPrintBackgroundImage.src
                    : '',
                customPrintBackgroundName: state.customPrintBackgroundName
            };
        }

        async function savePersistentBoothSettings() {
            try {
                const database = await openBoothSettingsDatabase();
                await writeBoothSettings(database, getPersistentBoothSettings());
                localStorage.removeItem(EVENT_TEXT_STORAGE_KEY);
                document.getElementById('settings-status').textContent =
                    'Booth settings saved on this device and will remain after a refresh.';
                return true;
            } catch (error) {
                console.error('Unable to save booth settings on this device.', error);
                document.getElementById('settings-status').textContent =
                    'Settings could not be saved in this browser. Check available device storage.';
                return false;
            }
        }

        function schedulePersistentBoothSettingsSave() {
            clearTimeout(boothSettingsSaveTimeout);
            boothSettingsSaveTimeout = setTimeout(() => {
                savePersistentBoothSettings();
            }, 300);
        }

        function updateHeaderDisplay() {

            DOM.headerTitle.textContent = state.eventData.title;
            DOM.headerTitle.style.fontFamily = `'${state.eventData.fonts.title}', serif`;
            DOM.headerDate.textContent = formatEventDate(state.eventData.date);
            DOM.headerDate.style.fontFamily = `'${state.eventData.fonts.date}', serif`;
            DOM.headerDate.classList.toggle('hidden', !state.eventData.date);

        }

        function showResetBoothConfigurationDialog() {
            const modal = document.getElementById('reset-config-modal');
            modal.classList.remove('hidden');
            modal.querySelector('button').focus();
            document.addEventListener('keydown', handleResetDialogKeydown);
        }

        function closeResetBoothConfigurationDialog() {
            const modal = document.getElementById('reset-config-modal');
            if (modal.classList.contains('hidden')) return;

            modal.classList.add('hidden');
            document.removeEventListener('keydown', handleResetDialogKeydown);
            document.getElementById('reset-config-button').focus();
        }

        function handleResetDialogKeydown(event) {
            if (event.key === 'Escape') {
                closeResetBoothConfigurationDialog();
            }
        }

        function switchScreen(screenName) {

            state.currentScreen = screenName;
            DOM.main.classList.toggle('review-screen-active', screenName === 'review');
            DOM.main.classList.toggle('capture-screen-active', screenName === 'capture');

            Object.keys(DOM.screens).forEach(key => {

                if (key === screenName) {

                    DOM.screens[key].classList.remove('hidden');

                    DOM.screens[key].classList.add('flex');

                } else {

                    DOM.screens[key].classList.add('hidden');

                    DOM.screens[key].classList.remove('flex');

                }

            });

            if (screenName === 'review') {
                syncBorderStyleOptions();
            }

            if (screenName !== 'review') {

                clearInterval(state.autoResetTimer);
                state.autoResetTimer = null;
                state.autoResetPauseReasons.clear();

            }

            if (screenName === 'capture') {
                updateCapturePreviewSize();
            }

        }

        function updateCapturePreviewSize() {
            if (state.currentScreen !== 'capture') return;

            const section = DOM.screens.capture;
            const availableHeight = section.clientHeight -
                DOM.captureControls.offsetHeight -
                (parseFloat(getComputedStyle(section).rowGap) || 0);
            const previewAspectRatio = CAPTURE_PREVIEW_ASPECT_RATIOS[state.selectedTemplate] || 3 / 4;
            const maxPreviewWidth = previewAspectRatio > 1 ? 672 : 504;
            const width = Math.max(
                0,
                Math.min(section.clientWidth, maxPreviewWidth, availableHeight * previewAspectRatio)
            );

            DOM.capturePreview.style.width = `${width}px`;
            DOM.capturePreview.style.height = `${width / previewAspectRatio}px`;
        }

        async function selectTemplate(templateType) {
            state.selectedTemplate = templateType;
            DOM.sequenceIndicator.textContent = `Photo 1 of ${getCapturePhotoCount(templateType)}`;
            const cameraReady = await startWebcam();
            if (!cameraReady) return;
            state.borderStyle = 'classic';
            syncBorderStyleOptions();
            switchScreen('capture');
        }

        function getCapturePhotoCount(templateType) {
            if (templateType === 'single') return 1;
            return 4;
        }

        async function startWebcam() {
            if (state.cameraStartPromise) {
                return state.cameraStartPromise;
            }

            const startPromise = (async () => {
                try {
                    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                        throw new Error("Camera access requires a supported browser and a secure connection (HTTPS or localhost).");
                    }

                    const videoConstraints = {
                        ...(state.selectedCameraId
                            ? { deviceId: { exact: state.selectedCameraId } }
                            : { facingMode: "user" }),
                        width: { ideal: 960 },
                        height: { ideal: 1280 }
                    };
                    const constraints = {
                        video: videoConstraints,
                        audio: false
                    };
                    state.webcamStream = await navigator.mediaDevices.getUserMedia(constraints);
                    DOM.video.muted = true;
                    DOM.video.playsInline = true;
                    DOM.video.srcObject = state.webcamStream;
                    await DOM.video.play();
                    return true;
                } catch (err) {
                    stopWebcam();
                    const errorName = err instanceof DOMException ? err.name : '';
                    const message = errorName === 'AbortError'
                        ? "The browser interrupted camera startup. Close other tabs or apps using the camera, then reload the page and try again."
                        : errorName === 'NotAllowedError' || errorName === 'SecurityError'
                            ? "Allow camera access for this website in iPad Settings, then reload the page."
                            : errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError'
                                ? "No camera was found. Check that a camera is available and try again."
                                : `Please allow camera access and use HTTPS or localhost.\n\n${err.message}`;
                    alert(`Unable to start the camera. ${message}`);
                    console.error("Webcam error:", err);
                    return false;
                }
            })();

            state.cameraStartPromise = startPromise;
            try {
                return await startPromise;
            } finally {
                if (state.cameraStartPromise === startPromise) {
                    state.cameraStartPromise = null;
                }
            }
        }

        async function refreshCameraList() {
            try {
                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    throw new Error("Camera selection requires a supported browser and a secure connection (HTTPS or localhost).");
                }

                DOM.cameraStatus.textContent = "Requesting camera access…";
                const permissionStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
                permissionStream.getTracks().forEach(track => track.stop());

                const devices = await navigator.mediaDevices.enumerateDevices();
                const cameras = devices.filter(device => device.kind === 'videoinput');
                const previousSelection = DOM.cameraSelect.value || state.selectedCameraId;

                DOM.cameraSelect.replaceChildren(new Option("Default camera", ""));

                cameras.forEach((camera, index) => {
                    const label = camera.label || `Camera ${index + 1}`;
                    DOM.cameraSelect.add(new Option(label, camera.deviceId));
                });

                if (cameras.some(camera => camera.deviceId === previousSelection)) {
                    DOM.cameraSelect.value = previousSelection;
                } else {
                    DOM.cameraSelect.value = "";
                    if (previousSelection) {
                        state.selectedCameraId = "";
                    }
                }

                DOM.cameraStatus.textContent = cameras.length
                    ? `${cameras.length} camera${cameras.length === 1 ? '' : 's'} found. Select one and save settings.`
                    : "No cameras found. Connect a camera and search again.";
            } catch (err) {
                DOM.cameraStatus.textContent = `Could not find cameras: ${err.message}`;
                console.error("Camera discovery error:", err);
            }
        }

        function stopWebcam() {

            if (state.webcamStream) {

                state.webcamStream.getTracks().forEach(track => track.stop());

                state.webcamStream = null;

            }

            DOM.video.srcObject = null;

        }

        function playBeepSound(frequency = 800, duration = 0.1) {

            const ctx = state.audioContext;
            if (!ctx || ctx.state !== 'running') return;

            const osc = ctx.createOscillator();

            const gain = ctx.createGain();

            osc.type = 'sine';

            osc.frequency.value = frequency;

            gain.gain.setValueAtTime(0.2, ctx.currentTime);

            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

            osc.connect(gain);

            gain.connect(ctx.destination);

            osc.start();

            osc.stop(ctx.currentTime + duration);

        }

        async function unlockAudio() {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return;

            if (!state.audioContext ||
                state.audioContext.state === 'closed' ||
                state.audioContext.state === 'interrupted') {
                state.audioContext = new AudioContextClass();
            }

            if (state.audioContext.state !== 'running') {
                try {
                    await state.audioContext.resume();
                } catch (error) {
                    const interruptedContext = state.audioContext;
                    state.audioContext = new AudioContextClass();
                    try {
                        await state.audioContext.resume();
                    } catch (retryError) {
                        state.audioContext = interruptedContext;
                        throw retryError;
                    }
                }
            }

            if (state.audioContext.state !== 'running') {
                throw new Error(`Audio context did not start (state: ${state.audioContext.state}).`);
            }

        }

        function playShutterSound() {

            const ctx = state.audioContext;
            if (!ctx || ctx.state !== 'running') return;

            const now = ctx.currentTime;
            const noiseDuration = 0.018;
            const noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * noiseDuration), ctx.sampleRate);
            const noiseData = noiseBuffer.getChannelData(0);
            for (let i = 0; i < noiseData.length; i++) {
                noiseData[i] = Math.random() * 2 - 1;
            }

            const playClick = (time, frequency, peakGain) => {
                const click = ctx.createBufferSource();
                const filter = ctx.createBiquadFilter();
                const clickGain = ctx.createGain();

                click.buffer = noiseBuffer;
                filter.type = 'bandpass';
                filter.frequency.setValueAtTime(frequency, time);
                filter.Q.setValueAtTime(0.9, time);
                clickGain.gain.setValueAtTime(peakGain, time);
                clickGain.gain.exponentialRampToValueAtTime(0.001, time + noiseDuration);
                click.connect(filter);
                filter.connect(clickGain);
                clickGain.connect(ctx.destination);
                click.start(time);
                click.stop(time + noiseDuration);
            };

            playClick(now, 2100, 0.24);
            playClick(now + 0.025, 820, 0.18);
            playClick(now + 0.055, 2600, 0.08);

        }

        async function startCaptureSequence() {

            if (state.captureInProgress) return;

            state.captureInProgress = true;
            state.captureCancelled = false;

            try {
                await unlockAudio();
            } catch (error) {
                console.error('Could not enable capture sounds:', error);
            }

            if (state.captureCancelled) return;

            state.capturedImages = [];

            document.getElementById('shutter-btn').style.display = 'none';

            const photoCount = getCapturePhotoCount(state.selectedTemplate);

            for (let i = 0; i < photoCount; i++) {

                if (state.captureCancelled) return;

                DOM.sequenceIndicator.textContent = `Photo ${i + 1} of ${photoCount}`;

                await runReadyPrompt();

                if (state.captureCancelled) return;

                await runCountdown(state.eventData.countdownSeconds);

                if (state.captureCancelled) return;

                triggerFlash();

                playShutterSound();

                const snapshot = captureWebcamFrame();

                state.capturedImages.push(snapshot);

                if (photoCount > 1) {
                    await showCapturedPhotoPreview(snapshot);
                    if (state.captureCancelled) return;
                }

            }

            state.captureInProgress = false;
            document.getElementById('shutter-btn').style.display = 'flex';

            stopWebcam();

            renderFinalCanvas(true);

            switchScreen('review');

            startAutoResetTimer();

            confetti({

                particleCount: 70,

                spread: 60,

                origin: { y: 0.6 },

                colors: ['#D4AF37', '#E6D7C3', '#82A479']

            });

        }

        function runCountdown(seconds) {

            return new Promise((resolve) => {

                const startTime = performance.now();
                let count = seconds;

                DOM.countdownNumber.classList.remove('animate-ping');
                DOM.countdownNumber.classList.remove('text-6xl');
                DOM.countdownNumber.classList.add('text-9xl');
                DOM.countdownOverlay.classList.remove('hidden');

                DOM.countdownNumber.textContent = count;

                playBeepSound(600, 0.1);

                state.countdownResolve = resolve;
                const tick = () => {
                    const elapsedTicks = Math.floor((performance.now() - startTime) / COUNTDOWN_TICK_MS);
                    const nextCount = seconds - elapsedTicks;

                    if (nextCount <= 0) {
                        state.countdownTimeout = null;
                        state.countdownResolve = null;
                        DOM.countdownOverlay.classList.add('hidden');
                        resolve();
                        return;
                    }

                    if (nextCount < count) {
                        count = nextCount;
                        DOM.countdownNumber.textContent = count;
                        playBeepSound(600, 0.1);
                    }

                    const nextTickAt = startTime + (seconds - count + 1) * COUNTDOWN_TICK_MS;
                    state.countdownTimeout = setTimeout(tick, Math.max(0, nextTickAt - performance.now()));
                };

                const firstTickAt = startTime + COUNTDOWN_TICK_MS;
                state.countdownTimeout = setTimeout(tick, Math.max(0, firstTickAt - performance.now()));

            });

        }

        function runReadyPrompt() {
            return new Promise(resolve => {
                DOM.countdownNumber.classList.remove('animate-ping', 'text-9xl');
                DOM.countdownNumber.classList.add('text-6xl');
                DOM.countdownNumber.textContent = 'Ready?';
                DOM.countdownOverlay.classList.remove('hidden');
                state.captureDelayResolve = resolve;
                state.captureDelayTimeout = setTimeout(() => {
                    state.captureDelayTimeout = null;
                    state.captureDelayResolve = null;
                    DOM.countdownOverlay.classList.add('hidden');
                    DOM.countdownNumber.classList.add('animate-ping');
                    resolve();
                }, READY_PROMPT_MS);
            });
        }

        async function showCapturedPhotoPreview(imageData) {
            DOM.capturedPhotoPreview.src = imageData;
            DOM.video.pause();
            DOM.capturedPhotoPreview.classList.remove('hidden');

            await new Promise(resolve => {
                state.captureDelayResolve = resolve;
                state.captureDelayTimeout = setTimeout(() => {
                    state.captureDelayTimeout = null;
                    state.captureDelayResolve = null;
                    resolve();
                }, CAPTURED_PHOTO_PREVIEW_MS);
            });

            DOM.capturedPhotoPreview.classList.add('hidden');
            DOM.capturedPhotoPreview.removeAttribute('src');
            if (state.captureCancelled || !DOM.video.srcObject) return;

            try {
                await DOM.video.play();
            } catch (error) {
                DOM.cameraStatus.textContent = 'The live camera preview could not resume. Please reload the booth before capturing again.';
                console.error('Unable to resume the live camera preview after showing the captured photo.', error);
            }
        }

        function triggerFlash() {

            DOM.flashOverlay.classList.add('active');

            setTimeout(() => {

                DOM.flashOverlay.classList.remove('active');

            }, 150);

        }

        function captureWebcamFrame() {

            const tempCanvas = document.createElement('canvas');

            tempCanvas.width = DOM.video.videoWidth || 1280;

            tempCanvas.height = DOM.video.videoHeight || 720;

            const ctx = tempCanvas.getContext('2d');

            ctx.translate(tempCanvas.width, 0);

            ctx.scale(-1, 1);

            ctx.drawImage(DOM.video, 0, 0, tempCanvas.width, tempCanvas.height);

            return tempCanvas.toDataURL('image/jpeg', 0.92);

        }

        function cancelCapture() {

            state.captureCancelled = true;
            state.captureInProgress = false;

            if (state.countdownTimeout !== null) {
                clearTimeout(state.countdownTimeout);
                state.countdownTimeout = null;
            }
            if (state.countdownResolve) {
                state.countdownResolve();
                state.countdownResolve = null;
            }
            if (state.captureDelayTimeout !== null) {
                clearTimeout(state.captureDelayTimeout);
                state.captureDelayTimeout = null;
            }
            if (state.captureDelayResolve) {
                state.captureDelayResolve();
                state.captureDelayResolve = null;
            }
            DOM.capturedPhotoPreview.classList.add('hidden');
            DOM.capturedPhotoPreview.removeAttribute('src');
            DOM.countdownOverlay.classList.add('hidden');

            stopWebcam();

            document.getElementById('shutter-btn').style.display = 'flex';

            switchScreen('mode');

        }

        function renderFinalCanvas(addToGallery = false) {

            const canvas = DOM.canvas;

            const ctx = canvas.getContext('2d');

            const isPortraitPrint = state.selectedTemplate === 'strip2' || state.selectedTemplate === 'portrait4';
            const W = isPortraitPrint ? 1200 : 1800;
            const H = isPortraitPrint ? 1800 : 1200;
            const frameVariant = state.selectedTemplate === 'strip2' ? 'strip' : 'standard';
            const borderStyle = PhotoBoothBorders.isImageStyle(state.borderStyle) &&
                !PhotoBoothBorders.isImageStyle(state.borderStyle, frameVariant)
                ? 'classic'
                : state.borderStyle;

            canvas.width = W;

            canvas.height = H;

            const themeColors = state.guestPrintTheme
                ? getOverlayThemeColors(state.guestPrintTheme)
                : getOverlayThemeColors();
            const bgColor = themeColors.background;
            const fontColor = themeColors.text;
            const accentColor = themeColors.accent;

            ctx.fillStyle = bgColor;

            ctx.fillRect(0, 0, W, H);

            if (state.printBackground === 'water-lilies' || state.printBackground === 'custom') {
                ctx.save();
                ctx.globalAlpha = 0.86;
                const backgroundImage = state.printBackground === 'custom'
                    ? state.customPrintBackgroundImage
                    : DOM.printBackgroundImage;
                drawCroppedImage(ctx, backgroundImage, 0, 0, W, H);
                ctx.restore();
            }

            const loadedImages = [];
            let loadedCount = 0;

            const drawCanvasNow = (logoImage = null) => {
                const contentWidth = W * PRINT_CONTENT_SCALE;
                const contentHeight = H * PRINT_CONTENT_SCALE;
                const frameInset = 18;

                const borderStatus = document.getElementById('border-status');
                if (borderStatus) {
                    borderStatus.textContent = '';
                    borderStatus.classList.add('hidden');
                }

                ctx.save();
                ctx.translate((W - contentWidth) / 2, (H - contentHeight) / 2);
                ctx.scale(PRINT_CONTENT_SCALE, PRINT_CONTENT_SCALE);
                const frameX = 30 + frameInset / 2;
                const frameY = frameX;
                const frameWidth = W - 60 - (frameInset * 2);
                const frameHeight = H - 60 - frameInset;
                if (state.selectedTemplate !== 'strip2' && state.printBackground !== 'theme') {
                    const transparencyInset = 84;
                    const transparencyX = frameX + transparencyInset;
                    const transparencyY = frameY + transparencyInset;
                    const transparencyWidth = frameWidth - transparencyInset * 2;
                    const transparencyHeight = frameHeight - transparencyInset * 2;
                    ctx.save();
                    ctx.fillStyle = colorWithAlpha(bgColor, 0.8);
                    ctx.fillRect(transparencyX, transparencyY, transparencyWidth, transparencyHeight);
                    ctx.strokeStyle = accentColor;
                    ctx.lineWidth = 6;
                    ctx.strokeRect(transparencyX, transparencyY, transparencyWidth, transparencyHeight);
                    ctx.restore();
                }
                const layoutScale = state.selectedTemplate === 'strip2' ? 1 : BORDER_SAFE_CONTENT_SCALE;
                ctx.save();
                ctx.translate((W - W * layoutScale) / 2, (H - H * layoutScale) / 2);
                ctx.scale(layoutScale, layoutScale);
                drawPhotosAndOverlay(
                    ctx,
                    W,
                    H,
                    loadedImages,
                    fontColor,
                    accentColor,
                    bgColor,
                    logoImage,
                    borderStyle,
                    frameVariant
                );
                ctx.restore();
                if (state.selectedTemplate !== 'strip2') {
                    PhotoBoothBorders.drawDecorativeFrame(
                        ctx,
                        frameX,
                        frameY,
                        frameWidth,
                        frameHeight,
                        accentColor,
                        borderStyle
                    );
                }
                ctx.restore();
                if (addToGallery) {
                    saveToRecentGallery(canvas.toDataURL('image/jpeg', 0.92));
                }
            };

            const drawCanvas = (logoImage = null) => {
                if (!PhotoBoothBorders.isImageStyle(borderStyle)) {
                    drawCanvasNow(logoImage);
                    return;
                }

                PhotoBoothBorders.loadFrameAsset(borderStyle, frameVariant)
                    .then(() => drawCanvasNow(logoImage))
                    .catch(error => {
                        const borderStatus = document.getElementById('border-status');
                        if (borderStatus) {
                            borderStatus.textContent = 'The selected PNG border could not be loaded. Choose another border and try again.';
                            borderStatus.classList.remove('hidden');
                        }
                        console.error('Unable to load the selected PNG border.', error);
                    });
            };

            state.capturedImages.forEach((src, idx) => {

                const img = new Image();

                img.onload = () => {

                    loadedImages[idx] = img;
                    loadedCount++;
                    if (loadedCount === state.capturedImages.length) {
                        if (!state.eventLogoDataUrl) {
                            drawCanvas();
                            return;
                        }

                        const logoImage = new Image();
                        logoImage.onload = () => drawCanvas(logoImage);
                        logoImage.onerror = () => {
                            DOM.logoStatus.textContent = "The uploaded logo could not be loaded. Try another image.";
                            console.error("Unable to load the uploaded event logo.");
                            drawCanvas();
                        };
                        logoImage.src = state.eventLogoDataUrl;
                    }

                };

                img.src = src;

            });

        }

        function drawPhotosAndOverlay(
            ctx,
            W,
            H,
            images,
            fontColor,
            accentColor,
            bgColor,
            logoImage = null,
            borderStyle = state.borderStyle,
            frameVariant = 'standard'
        ) {
            const template = state.selectedTemplate;
            if (template === 'single') {
                drawPhotoFrame(ctx, images[0], 220, 100, 1340, 765, accentColor, 10);
                drawSingleEventCaption(ctx, fontColor, W);
                return;
            }

            if (template === 'strip2') {

                const stripWidth = 480;
                const stripSideInset = 24;
                const stripPositions = [45 + stripSideInset, 675 - stripSideInset];

                const photoWidth = 450;
                const photoHeight = 490;
                const photoXInset = (stripWidth - photoWidth) / 2;
                const photoGap = 16;
                const photoTop = -180;

                stripPositions.forEach(stripX => {
                    const stripCenterX = stripX + stripWidth / 2;
                    if (state.printBackground !== 'theme') {
                        ctx.save();
                        ctx.fillStyle = colorWithAlpha(bgColor, 0.67);
                        ctx.fillRect(stripX + 24, 85, stripWidth - 48, H - 170);
                        ctx.restore();
                    }

                    ctx.save();
                    ctx.translate(stripCenterX, H / 2 - 55);
                    ctx.scale(STRIP_PHOTO_SAFE_CONTENT_SCALE, STRIP_PHOTO_SAFE_CONTENT_SCALE);
                    ctx.translate(-stripCenterX, -H / 2);

                    images.forEach((img, index) => {

                        const photoY = photoTop + index * (photoHeight + photoGap);

                        drawCroppedImage(ctx, img, stripX + photoXInset, photoY, photoWidth, photoHeight);

                        ctx.strokeStyle = accentColor;

                        ctx.lineWidth = 8;

                        ctx.strokeRect(stripX + photoXInset, photoY, photoWidth, photoHeight);

                    });
                    ctx.restore();

                    ctx.save();
                    ctx.translate(stripCenterX, H / 2);
                    ctx.scale(BORDER_SAFE_CONTENT_SCALE, BORDER_SAFE_CONTENT_SCALE);
                    ctx.translate(-stripCenterX, -H / 2);
                    if (logoImage) {
                        drawLogoImage(ctx, logoImage, stripCenterX, H - 405, 110, 50);
                    }
                    drawStripEventCaption(ctx, stripX, stripWidth, H, fontColor);
                    ctx.restore();

                    PhotoBoothBorders.drawDecorativeFrame(
                        ctx,
                        stripX,
                        55,
                        stripWidth,
                        H - 110,
                        accentColor,
                        borderStyle,
                        frameVariant
                    );

                });

                ctx.save();

                ctx.setLineDash([14, 12]);

                ctx.strokeStyle = accentColor;

                ctx.lineWidth = 6;

                ctx.beginPath();

                ctx.moveTo(W / 2, 45);

                ctx.lineTo(W / 2, H - 45);

                ctx.stroke();

                ctx.restore();

                ctx.fillStyle = accentColor;

                ctx.textAlign = "center";

                ctx.font = "700 16px 'Montserrat', sans-serif";

                ctx.fillText("CUT", W / 2, 10);

                ctx.fillText("CUT", W / 2, H - 10);

                return;
            }

            if (template === 'grid4') {
                const featuredPhotoX = 106;
                const featuredPhotoWidth = 890;
                const detailsWidth = 630;
                const detailsX = (featuredPhotoX + featuredPhotoWidth + W - 30 - detailsWidth) / 2 - 24;
                drawPhotoFrame(ctx, images[0], featuredPhotoX, 105, featuredPhotoWidth, 555, accentColor, 9);
                drawEventDetails(ctx, fontColor, accentColor, detailsX, 145, detailsWidth, 465, 53, logoImage);

                const photoY = 760;
                const photoWidth = 500;
                const photoHeight = 320;
                const rowGap = 32;
                const totalBottomRowWidth = photoWidth * 3 + rowGap * 2;
                const rowStartX = (W - totalBottomRowWidth) / 2 + 8;
                [1, 2, 3].forEach((imageIndex, index) => {
                    const photoX = rowStartX + index * (photoWidth + rowGap);
                    drawPhotoFrame(ctx, images[imageIndex], photoX - 14, photoY, photoWidth, photoHeight, accentColor, 9);
                });
            }

            if (template === 'portrait4') {
                const printInsetPx = 20;
                const photoWidth = 450;
                const photoHeight = 490;
                const photoPositions = [
                    [120, 145],
                    [630, 145],
                    [120, 675 - printInsetPx],
                    [630, 675 - printInsetPx]
                ];

                photoPositions.forEach(([x, y], index) => {
                    drawPhotoFrame(ctx, images[index], x, y, photoWidth, photoHeight, accentColor, 9);
                });

                const captionY = (logoImage ? 1280 : 1225) - 26;
                drawPortraitEventCaption(ctx, W, fontColor, logoImage);
            }
        }

        function drawStripEventCaption(ctx, stripX, stripWidth, canvasHeight, fontColor) {
            const plaqueY = canvasHeight - 240;
            const plaqueHeight = 240;
            const centerX = stripX + stripWidth / 2;
            const textWidth = stripWidth - 112;
            const lines = [];

            ctx.save();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            lines.push({
                text: "CELEBRATING",
                color: fontColor,
                font: "700 22px 'Montserrat', sans-serif",
                height: 30
            });

            ctx.font = `700 32px '${state.eventData.fonts.title}', serif`;
            const titleWords = state.eventData.title.split(/\s+/);
            let titleLine = "";
            titleWords.forEach(word => {
                const candidate = titleLine ? `${titleLine} ${word}` : word;
                if (titleLine && ctx.measureText(candidate).width > textWidth) {
                    lines.push({ text: titleLine, color: fontColor, font: ctx.font, height: 40 });
                    titleLine = word;
                } else {
                    titleLine = candidate;
                }
            });
            if (titleLine) {
                lines.push({ text: titleLine, color: fontColor, font: ctx.font, height: 40 });
            }

            if (state.eventData.date) {
                lines.push({
                    text: formatEventDate(state.eventData.date),
                    color: fontColor,
                    font: `700 22px '${state.eventData.fonts.date}', serif`,
                    height: 30
                });
            }

            if (state.eventData.subtitle) {
                lines.push({
                    text: state.eventData.subtitle,
                    color: fontColor,
                    font: `700 18px '${state.eventData.fonts.subtitle}', sans-serif`,
                    height: 26
                });
            }

            ctx.restore();

            ctx.save();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            const lineGap = 8;
            const contentHeight = lines.reduce((total, line) => total + line.height, 0) + lineGap * Math.max(0, lines.length - 1);
            let lineY = plaqueY + (plaqueHeight - contentHeight) / 2;
            lines.forEach(line => {
                ctx.fillStyle = line.color;
                ctx.font = line.font;
                ctx.fillText(line.text, centerX, lineY + line.height / 2, textWidth);
                lineY += line.height + lineGap;
            });
            ctx.restore();
        }

        function drawPhotoFrame(ctx, image, x, y, width, height, accentColor, lineWidth) {
            drawCroppedImage(ctx, image, x, y, width, height);
            ctx.strokeStyle = accentColor;
            ctx.lineWidth = lineWidth;
            ctx.strokeRect(x, y, width, height);
        }

        function drawLogoImage(ctx, image, centerX, topY, maxWidth, maxHeFframeight) {
            const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
            const width = image.width * scale;
            const height = image.height * scale;
            ctx.drawImage(image, centerX - width / 2, topY + (maxHeight - height) / 2, width, height);
        }

        function drawSingleEventCaption(ctx, fontColor, canvasWidth) {
            const centerX = canvasWidth / 2;
            const textWidth = canvasWidth - 240;
            const plaqueY = 882;
            const plaqueHeight = 250;
            const lines = [{
                text: "CELEBRATING",
                color: fontColor,
                font: "700 24px 'Montserrat', sans-serif",
                height: 32
            }, {
                text: state.eventData.title,
                color: fontColor,
                font: `700 52px '${state.eventData.fonts.title}', serif`,
                height: 62
            }];

            if (state.eventData.date) {
                lines.push({
                    text: formatEventDate(state.eventData.date),
                    color: fontColor,
                    font: `700 30px '${state.eventData.fonts.date}', serif`,
                    height: 39
                });
            }

            if (state.eventData.subtitle) {
                lines.push({
                    text: state.eventData.subtitle,
                    color: fontColor,
                    font: `700 25px '${state.eventData.fonts.subtitle}', sans-serif`,
                    height: 32
                });
            }

            ctx.save();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            const lineGap = 5;
            const contentHeight = lines.reduce((total, line) => total + line.height, 0) + lineGap * (lines.length - 1);
            let lineY = plaqueY + (plaqueHeight - contentHeight) / 2;
            lines.forEach(line => {
                ctx.fillStyle = line.color;
                ctx.font = line.font;
                ctx.fillText(line.text, centerX, lineY + line.height / 2, textWidth);
                lineY += line.height + lineGap;
            });

            ctx.restore();
        }

        function drawPortraitEventCaption(ctx, canvasWidth, fontColor, logoImage) {
            const centerX = canvasWidth / 2;
            const plaqueY = logoImage ? 1280 : 1225;
            const plaqueHeight = 475;
            const maxTextWidth = canvasWidth - 300;
            const lines = [];

            if (logoImage) {
                drawLogoImage(ctx, logoImage, centerX, 1180, 190, 90);
            }

            ctx.save();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";

            lines.push({
                text: "CELEBRATING",
                font: "700 24px 'Montserrat', sans-serif",
                color: fontColor,
                height: 32
            });

            ctx.font = `700 60px '${state.eventData.fonts.title}', serif`;
            wrapCaptionText(ctx, state.eventData.title, maxTextWidth, 2).forEach(text => {
                lines.push({ text, font: ctx.font, color: fontColor, height: 70 });
            });

            if (state.eventData.date) {
                lines.push({
                    text: formatEventDate(state.eventData.date),
                    font: `700 40px '${state.eventData.fonts.date}', serif`,
                    color: fontColor,
                    height: 50
                });
            }

            if (state.eventData.subtitle) {
                ctx.font = `700 34px '${state.eventData.fonts.subtitle}', sans-serif`;
                wrapCaptionText(ctx, state.eventData.subtitle, maxTextWidth, 2).forEach(text => {
                    lines.push({ text, font: ctx.font, color: fontColor, height: 44 });
                });
            }

            const lineGap = 10;
            const contentHeight = lines.reduce((total, line) => total + line.height, 0) +
                lineGap * Math.max(0, lines.length - 1);
            let lineY = plaqueY + (plaqueHeight - contentHeight) / 2;
            lines.forEach(line => {
                ctx.fillStyle = line.color;
                ctx.font = line.font;
                ctx.fillText(line.text, centerX, lineY + line.height / 2, maxTextWidth);
                lineY += line.height + lineGap;
            });
            ctx.restore();
        }

        function wrapCaptionText(ctx, text, maxWidth, maxLines) {
            const words = text.trim().split(/\s+/).filter(Boolean);
            const lines = [];
            let line = "";

            words.forEach(word => {
                const candidate = line ? `${line} ${word}` : word;
                if (line && ctx.measureText(candidate).width > maxWidth) {
                    lines.push(line);
                    line = word;
                } else {
                    line = candidate;
                }
            });
            if (line) lines.push(line);

            if (lines.length > maxLines) {
                lines.length = maxLines;
                let lastLine = lines[maxLines - 1];
                while (lastLine && ctx.measureText(`${lastLine}…`).width > maxWidth) {
                    lastLine = lastLine.slice(0, -1).trimEnd();
                }
                lines[maxLines - 1] = `${lastLine}…`;
            }

            return lines;
        }

        function drawEventDetails(ctx, fontColor, accentColor, x, y, width, height, titleSize, logoImage = null) {
            const centerX = x + width / 2;
            const title = state.eventData.title;
            const maxLineWidth = width - 40;
            const logoHeight = logoImage ? 82 : 0;

            ctx.save();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            if (logoImage) {
                drawLogoImage(ctx, logoImage, centerX, y + 18, 170, 82);
            }
            const lines = [{
                text: "CELEBRATING",
                color: fontColor,
                font: "700 24px 'Montserrat', sans-serif",
                height: 32
            }];

            ctx.font = `700 ${titleSize}px '${state.eventData.fonts.title}', serif`;
            const titleFont = ctx.font;
            const words = title.trim().split(/\s+/).filter(Boolean);
            let line = "";
            for (const word of words) {
                const candidate = line ? `${line} ${word}` : word;
                if (line && ctx.measureText(candidate).width > maxLineWidth) {
                    lines.push({ text: line, color: fontColor, font: titleFont, height: titleSize * 1.12 });
                    line = word;
                } else {
                    line = candidate;
                }
            }
            if (line) lines.push({ text: line, color: fontColor, font: titleFont, height: titleSize * 1.12 });

            if (state.eventData.date) {
                lines.push({
                    text: formatEventDate(state.eventData.date),
                    color: fontColor,
                    font: `700 25px '${state.eventData.fonts.date}', serif`,
                    height: 34
                });
            }
            if (state.eventData.subtitle) {
                lines.push({
                    text: state.eventData.subtitle,
                    color: fontColor,
                    font: `700 20px '${state.eventData.fonts.subtitle}', sans-serif`,
                    height: 28
                });
            }

            const lineGap = 12;
            const contentHeight = lines.reduce((total, item) => total + item.height, 0) +
                lineGap * (lines.length - 1);
            const preferredTop = y + (logoImage ? logoHeight + 30 : 24);
            const centeredTop = y + (height - contentHeight) / 2;
            let lineY = Math.max(preferredTop, centeredTop);
            lines.forEach(item => {
                ctx.fillStyle = item.color;
                ctx.font = item.font;
                ctx.fillText(item.text, centerX, lineY + item.height / 2, maxLineWidth);
                lineY += item.height + lineGap;
            });

            ctx.strokeStyle = accentColor;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(centerX - 75, y + height - 22);
            ctx.lineTo(centerX + 75, y + height - 22);
            ctx.stroke();
            ctx.restore();
        }

        function colorWithAlpha(color, alpha) {
            const match = /^#([0-9a-f]{6})$/i.exec(color);
            if (!match) {
                console.error(`Unsupported theme color for text plaque: ${color}`);
                return `rgba(255, 255, 255, ${alpha})`;
            }

            const value = match[1];
            const red = parseInt(value.slice(0, 2), 16);
            const green = parseInt(value.slice(2, 4), 16);
            const blue = parseInt(value.slice(4, 6), 16);
            return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
        }

        function toCalendarDate(value) {
            if (!value) return '';
            if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                const [year, month, day] = value.split('-').map(Number);
                const date = new Date(year, month - 1, day);
                return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
                    ? value
                    : null;
            }

            const legacyDate = /^([A-Z]+)\s+(\d{1,2}),?\s+(\d{4})$/i.exec(value.trim());
            if (!legacyDate) return null;

            const months = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
            const monthIndex = months.findIndex(month =>
                month === legacyDate[1].toUpperCase() ||
                month.startsWith(legacyDate[1].toUpperCase())
            );
            if (monthIndex < 0) return null;

            const year = Number(legacyDate[3]);
            const day = Number(legacyDate[2]);
            const date = new Date(year, monthIndex, day);
            if (date.getFullYear() !== year || date.getMonth() !== monthIndex || date.getDate() !== day) {
                return null;
            }

            return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }

        function formatEventDate(value) {
            const calendarDate = toCalendarDate(value);
            if (!calendarDate) return value;

            const [year, month, day] = calendarDate.split('-').map(Number);
            return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
        }

        function getSavedFont(value, fallback) {
            return EVENT_FONT_OPTIONS.some(option => option.value === value) ? value : fallback;
        }

        function syncEventFontInputs() {
            document.getElementById('cfg-title-font').value = state.eventData.fonts.title;
            document.getElementById('cfg-date-font').value = state.eventData.fonts.date;
            document.getElementById('cfg-subtitle-font').value = state.eventData.fonts.subtitle;
        }

        function syncEventDateInputs() {
            const calendarDate = toCalendarDate(state.eventData.date) || '';
            document.getElementById('cfg-date-picker').value = calendarDate;
            document.getElementById('cfg-date-display').value = formatEventDate(calendarDate);
        }

        function updateEventDate(value) {
            const calendarDate = toCalendarDate(value);
            if (calendarDate === null) {
                console.error(`Invalid event date selected: ${value}`);
                document.getElementById('settings-status').textContent =
                    'That date is invalid. Please choose a valid date from the calendar.';
                syncEventDateInputs();
                return;
            }

            state.eventData.date = calendarDate;
            syncEventDateInputs();
            updateHeaderDisplay();
            schedulePersistentBoothSettingsSave();
            if (state.currentScreen === 'review') {
                renderFinalCanvas();
            }
        }

        function updateEventFont(field, font) {
            if (!['title', 'date', 'subtitle'].includes(field) ||
                !EVENT_FONT_OPTIONS.some(option => option.value === font)) {
                console.error(`Invalid event font selection: ${field} / ${font}`);
                return;
            }

            state.eventData.fonts[field] = font;
            schedulePersistentBoothSettingsSave();
            if (state.currentScreen === 'review') {
                renderFinalCanvas();
            }
        }

        function drawCroppedImage(ctx, img, x, y, width, height) {

            const aspectTarget = width / height;

            const sourceWidth = img.naturalWidth || img.width;
            const sourceHeight = img.naturalHeight || img.height;
            const aspectImg = sourceWidth / sourceHeight;

            let sx, sy, sWidth, sHeight;

            if (aspectImg > aspectTarget) {

                sHeight = sourceHeight;

                sWidth = sourceHeight * aspectTarget;

                sx = (sourceWidth - sWidth) / 2;

                sy = 0;

            } else {

                sWidth = sourceWidth;

                sHeight = sourceWidth / aspectTarget;

                sx = 0;

                sy = (sourceHeight - sHeight) / 2;

            }

            ctx.drawImage(img, sx, sy, sWidth, sHeight, x, y, width, height);

        }

        function changeOverlayTheme(theme) {
            state.overlayTheme = theme;
            const colors = getOverlayThemeColors(theme);
            state.customThemeColors = { ...colors };
            applyAppTheme(colors);
            document.getElementById('custom-bg-color').value = colors.background;
            document.getElementById('custom-accent-color').value = colors.accent;
            document.getElementById('custom-text-color').value = colors.text;
            const themeNames = {
                gold: 'Elegance Gold',
                sage: 'Botanical Sage',
                minimal: 'Minimal Modern',
                rose: 'Rose Romance',
                ocean: 'Coastal Blue',
                lavender: 'Lavender',
                terracotta: 'Cinnabar Red',
                midnight: 'Midnight'
            };
            document.getElementById('custom-theme-status').textContent = `${themeNames[theme]} selected. Adjust a color to customize it.`;
            document.querySelectorAll('.overlay-theme-option').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.theme === theme));
            });
            syncBorderStyleOptions();
            schedulePersistentBoothSettingsSave();
            renderFinalCanvas();
        }

        function getOverlayThemeColors(theme = state.overlayTheme) {
            const themes = {
                sage: { background: '#F4F6F4', accent: '#82A479', text: '#363F3B' },
                gold: { background: '#FDFBF7', accent: '#D4AF37', text: '#2C2A29' },
                minimal: { background: '#FFFFFF', accent: '#25201D', text: '#25201D' },
                rose: { background: '#FAF5F5', accent: '#D09595', text: '#581825' },
                ocean: { background: '#F3F7F8', accent: '#397C8A', text: '#20333A' },
                lavender: { background: '#F7F4FA', accent: '#8D79A8', text: '#352D40' },
                terracotta: { background: '#FFF7E8', accent: '#A8292F', text: '#4A151B' },
                midnight: { background: '#F1F3F7', accent: '#30435C', text: '#1C293B' }
            };
            return themes[theme] || state.customThemeColors;
        }

        function applyCustomOverlayColors() {
            state.customThemeColors = {
                background: document.getElementById('custom-bg-color').value,
                accent: document.getElementById('custom-accent-color').value,
                text: document.getElementById('custom-text-color').value
            };
            state.overlayTheme = 'custom';
            applyAppTheme(state.customThemeColors);
            document.querySelectorAll('.overlay-theme-option').forEach(button => {
                button.setAttribute('aria-pressed', 'false');
            });
            document.getElementById('custom-theme-status').textContent = 'Custom colors applied.';
            syncBorderStyleOptions();
            schedulePersistentBoothSettingsSave();
            renderFinalCanvas();
        }

        function applyAppTheme(colors) {
            const theme = document.body;
            theme.dataset.appTheme = state.overlayTheme;
            theme.style.setProperty('--app-background', colors.background);
            theme.style.setProperty('--app-surface', mixThemeColors(colors.background, '#FFFFFF', 0.82));
            theme.style.setProperty('--app-soft-surface', mixThemeColors(colors.background, colors.accent, 0.12));
            theme.style.setProperty('--app-border', mixThemeColors(colors.background, colors.accent, 0.36));
            theme.style.setProperty('--app-accent', colors.accent);
            theme.style.setProperty('--app-accent-strong', mixThemeColors(colors.accent, '#000000', 0.2));
            theme.style.setProperty('--app-text', colors.text);
        }

        function mixThemeColors(firstColor, secondColor, secondWeight) {
            const first = firstColor.match(/^#([0-9a-f]{6})$/i);
            const second = secondColor.match(/^#([0-9a-f]{6})$/i);
            if (!first || !second) {
                console.error(`Unable to blend app theme colors: ${firstColor}, ${secondColor}`);
                return firstColor;
            }

            const firstRgb = [0, 2, 4].map(index => parseInt(first[1].slice(index, index + 2), 16));
            const secondRgb = [0, 2, 4].map(index => parseInt(second[1].slice(index, index + 2), 16));
            const blended = firstRgb.map((value, index) =>
                Math.round(value * (1 - secondWeight) + secondRgb[index] * secondWeight)
                    .toString(16)
                    .padStart(2, '0')
            );
            return `#${blended.join('')}`;
        }

        function changeBorderStyle(style) {
            if (!PhotoBoothBorders.hasStyle(style)) {
                console.error(`Unknown photo border style: ${style}`);
                return;
            }
            const frameVariant = state.selectedTemplate === 'strip2' ? 'strip' : 'standard';
            if (PhotoBoothBorders.isImageStyle(style) &&
                !PhotoBoothBorders.isImageStyle(style, frameVariant)) {
                console.error(`PNG border style "${style}" has no ${frameVariant} frame asset.`);
                return;
            }

            state.borderStyle = style;
            syncBorderStyleOptions();
            schedulePersistentBoothSettingsSave();
            renderFinalCanvas();
        }

        function updateGuestPrintTheme(themeId) {
            if (!GUEST_BORDER_THEMES.some(theme => theme.id === themeId)) {
                console.error(`Unknown guest photo theme: ${themeId}`);
                return;
            }

            state.guestPrintTheme = themeId;
            syncBorderStyleOptions();
            if (state.currentScreen === 'review' && state.capturedImages.length > 0) {
                renderFinalCanvas();
            }
        }

        function renderGuestPrintThemeOptions() {
            const container = document.getElementById('guest-print-theme-options');
            if (!container) {
                console.error('Guest print theme options container was not found.');
                return;
            }

            container.replaceChildren();
            GUEST_BORDER_THEMES.forEach(({ id, label }) => {
                const color = getOverlayThemeColors(id).accent;
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'flex min-w-0 flex-col items-center gap-1 rounded-lg border border-champagne p-2 text-center text-[10px] leading-tight text-gray-600 transition hover:border-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';
                button.setAttribute('aria-label', label);
                const selected = state.guestPrintTheme === id ||
                    (state.guestPrintTheme === null && state.overlayTheme === id);
                button.setAttribute('aria-pressed', String(selected));
                if (selected) {
                    button.style.borderColor = color;
                    button.style.borderWidth = '2px';
                }
                button.onclick = () => updateGuestPrintTheme(id);

                const swatch = document.createElement('span');
                swatch.className = 'h-5 w-5 rounded-full border border-black/10';
                swatch.style.backgroundColor = color;
                swatch.setAttribute('aria-hidden', 'true');

                const name = document.createElement('span');
                name.textContent = label;
                button.append(swatch, name);
                container.appendChild(button);
            });
        }

        function syncBorderStyleOptions() {
            const themeAccent = getOverlayThemeColors().accent;
            const frameVariant = state.selectedTemplate === 'strip2' ? 'strip' : 'standard';
            const hiddenStyles = PhotoBoothBorders.getImageStyles()
                .filter(style => !PhotoBoothBorders.isImageStyle(style, frameVariant));
            const selectedStyle = hiddenStyles.includes(state.borderStyle)
                ? 'classic'
                : state.borderStyle;
            document.querySelectorAll('.border-style-options').forEach(container => {
                container.classList.toggle('border-style-options--strip', frameVariant === 'strip');
            });
            PhotoBoothBorders.syncOptions(selectedStyle, themeAccent, null, hiddenStyles);
            if (state.guestPrintTheme) {
                PhotoBoothBorders.syncOptions(
                    selectedStyle,
                    getOverlayThemeColors(state.guestPrintTheme).accent,
                    'review-border-options',
                    hiddenStyles
                );
            }
            renderGuestPrintThemeOptions();
        }

        function handleLogoUpload(event) {
            const file = event.target.files && event.target.files[0];
            if (!file) return;

            if (!file.type.startsWith('image/')) {
                DOM.logoStatus.textContent = "Choose a supported image file.";
                DOM.logoInput.value = "";
                return;
            }

            if (file.size > 5 * 1024 * 1024) {
                DOM.logoStatus.textContent = "That image is larger than 5 MB. Choose a smaller logo file.";
                DOM.logoInput.value = "";
                return;
            }

            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result !== 'string') {
                    DOM.logoStatus.textContent = "The logo file could not be read. Try another image.";
                    return;
                }
                state.eventLogoDataUrl = reader.result;
                updateLogoPreview();
                DOM.logoStatus.textContent = `${file.name} added. It will appear on the photo design.`;
                schedulePersistentBoothSettingsSave();
                if (state.currentScreen === 'review') {
                    renderFinalCanvas();
                }
            };
            reader.onerror = () => {
                DOM.logoStatus.textContent = "The logo file could not be read. Try another image.";
                console.error("Unable to read the uploaded event logo.");
            };
            reader.readAsDataURL(file);
        }

        function removeEventLogo() {
            state.eventLogoDataUrl = '';
            DOM.logoInput.value = '';
            DOM.logoStatus.textContent = "Logo removed.";
            updateLogoPreview();
            schedulePersistentBoothSettingsSave();
            if (state.currentScreen === 'review') {
                renderFinalCanvas();
            }
        }

        function updateLogoPreview() {
            DOM.logoPreviewContainer.classList.toggle('hidden', !state.eventLogoDataUrl);
            DOM.logoPreviewContainer.classList.toggle('flex', Boolean(state.eventLogoDataUrl));
            DOM.logoPreview.src = state.eventLogoDataUrl || '';
        }


        function openBrowserPrintDialog(dataUrl) {
            return new Promise((resolve, reject) => {
                const printArea = document.getElementById('print-area');
                let pageStyle = document.getElementById('print-page-style');
                if (!pageStyle) {
                    pageStyle = document.createElement('style');
                    pageStyle.id = 'print-page-style';
                    document.head.appendChild(pageStyle);
                }

                const image = new Image();
                image.alt = 'Photo Booth Print';
                image.onload = () => {
                    const isLandscape = image.naturalWidth > image.naturalHeight;

                    pageStyle.textContent = '@page { size: 4in 6in; margin: 0; }';
                    printArea.style.width = '4in';
                    printArea.style.height = '6in';
                    image.classList.toggle('print-landscape', isLandscape);
                    printArea.replaceChildren(image);

                    try {
                        window.print();
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                };
                image.onerror = () => {
                    reject(new Error('Unable to load the photo for printing.'));
                };
                image.src = dataUrl;
            });
        }

        function photoDataUrlToFile(dataUrl) {
            const match = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(dataUrl);
            if (!match) {
                throw new Error('The photo data is not a supported PNG or JPEG image.');
            }

            const binary = atob(match[2]);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
            }

            const extension = match[1] === 'image/png' ? 'png' : 'jpg';
            return new File([bytes], `photo-booth.${extension}`, { type: match[1] });
        }

        async function printPhoto(dataUrl) {
            const shouldPauseTimer = pauseAutoReset('print-share');
            try {
                if (typeof File !== 'undefined' && navigator.share && navigator.canShare) {
                    try {
                        const file = photoDataUrlToFile(dataUrl);
                        if (navigator.canShare({ files: [file] })) {
                            await navigator.share({
                                files: [file],
                                title: 'Photo Booth'
                            });
                            return;
                        }
                    } catch (error) {
                        if (error instanceof DOMException && error.name === 'AbortError') {
                            return;
                        }
                        console.error('Could not share the photo:', error);
                        alert('Could not open the iPad share sheet. Opening the browser print dialog instead.');
                    }
                }

                try {
                    await openBrowserPrintDialog(dataUrl);
                } catch (error) {
                    console.error('Could not open the browser print dialog:', error);
                    alert('Could not open the browser print dialog.');
                }
            } finally {
                if (shouldPauseTimer) {
                    resumeAutoReset('print-share');
                }
            }
        }

        function triggerPrint() {
            printPhoto(DOM.canvas.toDataURL('image/png'));
        }

        function openSendPhotoDialog() {
            if (state.currentScreen !== 'review' || !smsAdminAuthenticated) return;

            const modal = document.getElementById('send-photo-modal');
            const form = document.getElementById('send-photo-form');
            form.reset();
            updateSendPhotoSubmitState();
            document.getElementById('send-photo-status').textContent = '';
            modal.classList.remove('hidden');
            sendPhotoDialogPausedAutoReset = pauseAutoReset('send-photo');
            document.getElementById('send-photo-phone').focus();
            document.addEventListener('keydown', handleSendPhotoDialogKeydown);
        }

        function closeSendPhotoDialog() {
            const modal = document.getElementById('send-photo-modal');
            if (modal.classList.contains('hidden') || sendPhotoRequestInProgress) return;

            modal.classList.add('hidden');
            document.removeEventListener('keydown', handleSendPhotoDialogKeydown);
            if (sendPhotoDialogPausedAutoReset) {
                sendPhotoDialogPausedAutoReset = false;
                resumeAutoReset('send-photo');
            }
            document.getElementById('send-photo-button').focus();
        }

        function handleSendPhotoDialogKeydown(event) {
            if (event.key === 'Escape') closeSendPhotoDialog();
        }

        function openPrintPreviewDialog() {
            if (state.currentScreen !== 'review') return;

            const previewImage = document.getElementById('enlarged-print-preview-image');
            previewImage.src = DOM.canvas.toDataURL('image/png');
            printPreviewDialogPausedAutoReset = pauseAutoReset('print-preview');
            DOM.printPreviewModal.classList.remove('hidden');
            document.addEventListener('keydown', handlePrintPreviewDialogKeydown);
            document.getElementById('close-print-preview').focus();
        }

        function closePrintPreviewDialog() {
            if (DOM.printPreviewModal.classList.contains('hidden')) return;

            DOM.printPreviewModal.classList.add('hidden');
            document.removeEventListener('keydown', handlePrintPreviewDialogKeydown);
            if (printPreviewDialogPausedAutoReset) {
                printPreviewDialogPausedAutoReset = false;
                resumeAutoReset('print-preview');
            }
            DOM.printPreviewOpenButton.focus();
        }

        function handlePrintPreviewDialogKeydown(event) {
            if (event.key === 'Escape') {
                closePrintPreviewDialog();
                return;
            }

            if (event.key === 'Tab') {
                event.preventDefault();
                document.getElementById('close-print-preview').focus();
            }
        }

        async function handleSendPhotoSubmit(event) {
            event.preventDefault();
            if (sendPhotoRequestInProgress) return;

            const form = document.getElementById('send-photo-form');
            if (!form.reportValidity()) return;

            const status = document.getElementById('send-photo-status');
            const submitButton = document.getElementById('send-photo-submit');
            const cancelButton = document.getElementById('send-photo-cancel');
            const phoneInput = document.getElementById('send-photo-phone');
            let closeDialogAfterSend = false;
            if (!smsPhoneInput) {
                status.className = 'min-h-5 text-sm text-red-700';
                status.textContent = 'The country selector could not load. Check your connection and refresh the page.';
                return;
            }

            sendPhotoRequestInProgress = true;
            submitButton.disabled = true;
            cancelButton.disabled = true;
            submitButton.textContent = 'Checking…';
            status.className = 'min-h-5 text-sm text-gray-600';
            status.textContent = 'Checking the phone number…';

            try {
                try {
                    await smsPhoneInput.promise;
                } catch (error) {
                    console.error('Phone number validation could not load.', error);
                    throw new Error('Phone number validation could not load. Check your connection and try again.');
                }

                if (!smsPhoneInput.isValidNumber()) {
                    phoneInput.setCustomValidity('Enter a valid phone number for the selected country.');
                    phoneInput.reportValidity();
                    phoneInput.setCustomValidity('');
                    status.className = 'min-h-5 text-sm text-red-700';
                    status.textContent = 'Enter a valid phone number for the selected country.';
                    return;
                }

                const phone = smsPhoneInput.getNumber();
                if (!/^\+[1-9]\d{1,14}$/.test(phone)) {
                    throw new Error('The selected country did not produce a valid international phone number.');
                }

                submitButton.textContent = 'Sending…';
                status.className = 'min-h-5 text-sm text-gray-600';
                status.textContent = 'Sending your photo link…';

                const photo = await new Promise((resolve, reject) => {
                    DOM.canvas.toBlob(blob => {
                        if (blob) resolve(blob);
                        else reject(new Error('The photo could not be prepared for sending.'));
                    }, 'image/jpeg', 0.88);
                });

                if (photo.size > 5 * 1024 * 1024) {
                    throw new Error('This photo is too large to text. Try downloading it instead.');
                }

                const formData = new FormData();
                formData.set('phone', phone);
                formData.set('consent', document.getElementById('send-photo-consent').checked ? 'yes' : '');
                formData.set('photo', photo, 'photo-booth.jpg');

                const response = await fetch('/api/send-photo', {
                    method: 'POST',
                    headers: { Accept: 'application/json' },
                    body: formData
                });
                const responseText = await response.text();
                let result;
                try {
                    result = JSON.parse(responseText);
                } catch {
                    if (response.status === 404) {
                        throw new Error('Text sending is not configured on this server yet. Deploy the Cloudflare Worker to enable it.');
                    }
                    throw new Error('The text-message service returned an unexpected response.');
                }

                if (!response.ok) {
                    if (response.status === 401) {
                        updateSmsAdminControls(
                            true,
                            false,
                            'Your booth sign-in expired. Sign in again through Booth Configuration to enable texting.'
                        );
                    }
                    throw new Error(typeof result.error === 'string' ? result.error : 'The photo could not be sent.');
                }

                status.className = 'min-h-5 text-sm font-medium text-green-700';
                status.textContent = result.message || 'The photo link was sent.';
                form.reset();
                closeDialogAfterSend = true;
            } catch (error) {
                console.error('Photo text delivery failed.', error);
                status.className = 'min-h-5 text-sm text-red-700';
                status.textContent = error instanceof TypeError
                    ? 'Could not reach the text-message service. Check the connection and try again.'
                    : error instanceof Error
                        ? error.message
                        : 'The photo could not be sent. Please try again.';
            } finally {
                sendPhotoRequestInProgress = false;
                submitButton.disabled = false;
                cancelButton.disabled = false;
                submitButton.textContent = 'Text photo';
                updateSendPhotoSubmitState();
                if (closeDialogAfterSend) closeSendPhotoDialog();
            }
        }

        function downloadPhoto() {
            const link = document.createElement('a');
            link.download = 'photo-booth.jpg';
            link.href = DOM.canvas.toDataURL('image/jpeg', 0.92);
            link.click();
        }

        async function loadRecentGallery() {
            try {
                const database = await openBoothSettingsDatabase();
                const photos = await new Promise((resolve, reject) => {
                    const transaction = database.transaction(BOOTH_GALLERY_STORE, 'readonly');
                    const request = transaction.objectStore(BOOTH_GALLERY_STORE).get(BOOTH_GALLERY_KEY);
                    request.onsuccess = () => resolve(request.result || []);
                    request.onerror = () => reject(request.error || new Error('Unable to read recent photos.'));
                    transaction.onabort = () => reject(transaction.error || new Error('Reading recent photos was interrupted.'));
                });

                if (!Array.isArray(photos) || photos.some(photo => typeof photo !== 'string')) {
                    throw new Error('Saved recent photos have an invalid format.');
                }

                state.recentGallery = photos.slice(0, 12);
                state.galleryStorageError = '';
                renderGalleryGrid();
            } catch (error) {
                state.galleryStorageError = 'Recent photos could not be loaded from this device.';
                console.error('Unable to load recent photos.', error);
                renderGalleryGrid();
            }
        }

        async function writeRecentGallery(photos) {
            const database = await openBoothSettingsDatabase();
            await new Promise((resolve, reject) => {
                const transaction = database.transaction(BOOTH_GALLERY_STORE, 'readwrite');
                transaction.objectStore(BOOTH_GALLERY_STORE).put(photos, BOOTH_GALLERY_KEY);
                transaction.oncomplete = resolve;
                transaction.onerror = () => reject(transaction.error || new Error('Unable to save recent photos.'));
                transaction.onabort = () => reject(transaction.error || new Error('Saving recent photos was interrupted.'));
            });
        }

        async function updateRecentGallery(updatePhotos, failureMessage) {
            state.galleryMutationCount++;
            renderGalleryGrid();
            const update = galleryWriteQueue.then(async () => {
                const photos = updatePhotos(state.recentGallery);
                await writeRecentGallery(photos);
                state.recentGallery = photos;
                state.galleryStorageError = '';
            });
            galleryWriteQueue = update.catch(() => {});
            try {
                await update;
            } catch (error) {
                state.galleryStorageError = failureMessage;
                console.error(failureMessage, error);
            } finally {
                state.galleryMutationCount--;
                renderGalleryGrid();
            }
        }

        async function saveToRecentGallery(dataUrl) {
            await updateRecentGallery(
                photos => [dataUrl, ...photos].slice(0, 12),
                'Recent photos could not be saved on this device.'
            );
        }

        async function deleteGalleryImage(index) {
            if (state.galleryMutationCount > 0) return;
            await updateRecentGallery(
                photos => photos.filter((photo, photoIndex) => photoIndex !== index),
                'The photo could not be deleted from this device.'
            );
        }

        async function deleteAllGalleryImages() {
            if (state.galleryMutationCount > 0 || state.recentGallery.length === 0) return;
            if (!window.confirm('Delete all recent photos from this device? This cannot be undone.')) return;
            await updateRecentGallery(
                () => [],
                'Recent photos could not be deleted from this device.'
            );
        }

        function toggleGalleryModal() {

            const modal = DOM.galleryModal;

            if (modal.classList.contains('hidden')) {

                modal.classList.remove('hidden');

                renderGalleryGrid();

            } else {

                modal.classList.add('hidden');

            }

        }

        function renderGalleryGrid() {

            const grid = document.getElementById('gallery-grid');
            document.getElementById('gallery-status').textContent = state.galleryStorageError;
            const deleteAllButton = document.getElementById('gallery-delete-all');
            deleteAllButton.disabled = state.recentGallery.length === 0 || state.galleryMutationCount > 0;

            grid.innerHTML = "";

            if (state.recentGallery.length === 0) {
                grid.innerHTML = `<div class="col-span-full text-center py-12 text-gray-400 text-sm">${state.galleryStorageError || 'No recent photos saved on this device.'}</div>`;
                return;

            }

            state.recentGallery.forEach((imgData, idx) => {

                const item = document.createElement('div');

                item.className = "relative group rounded-xl overflow-hidden border border-champagne shadow-sm bg-warmSand";

                const image = document.createElement('img');
                image.src = imgData;
                image.alt = `Saved event photo ${idx + 1}`;
                image.className = 'w-full h-auto object-cover';

                const actions = document.createElement('div');
                actions.className = 'flex items-center justify-between gap-2 p-2';

                const printButton = document.createElement('button');
                printButton.type = 'button';
                printButton.disabled = state.galleryMutationCount > 0;
                printButton.className = 'inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-medium text-charcoal shadow-sm transition hover:bg-gold hover:text-white disabled:cursor-not-allowed disabled:opacity-50';
                printButton.title = 'Print photo';
                printButton.setAttribute('aria-label', `Print saved event photo ${idx + 1}`);
                printButton.innerHTML = '<i data-lucide="printer" class="h-4 w-4"></i><span>Print</span>';
                printButton.onclick = () => reprintGalleryImage(imgData);

                const deleteButton = document.createElement('button');
                deleteButton.type = 'button';
                deleteButton.disabled = state.galleryMutationCount > 0;
                deleteButton.className = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50';
                deleteButton.title = 'Delete photo';
                deleteButton.setAttribute('aria-label', `Delete saved event photo ${idx + 1}`);
                deleteButton.innerHTML = '<i data-lucide="trash-2" class="h-4 w-4"></i><span>Delete</span>';
                deleteButton.onclick = () => deleteGalleryImage(idx);

                actions.append(printButton, deleteButton);
                item.append(image, actions);

                grid.appendChild(item);

            });

            lucide.createIcons();

        }

        function reprintGalleryImage(imgData) {

            printPhoto(imgData);

        }

        function startAutoResetTimer() {

            clearInterval(state.autoResetTimer);

            state.resetCountdownRemaining = parseInt(state.eventData.resetSeconds);
            state.autoResetPauseReasons.clear();

            const timerDisplay = document.getElementById('auto-reset-timer');

            if (timerDisplay) timerDisplay.textContent = state.resetCountdownRemaining;

            resumeAutoResetTimer();

        }

        function resumeAutoResetTimer() {
            if (state.currentScreen !== 'review' || state.autoResetTimer !== null || state.autoResetPauseReasons.size > 0) return;

            const timerDisplay = document.getElementById('auto-reset-timer');
            state.autoResetTimer = setInterval(() => {

                state.resetCountdownRemaining--;

                if (timerDisplay) timerDisplay.textContent = state.resetCountdownRemaining;

                if (state.resetCountdownRemaining <= 0) {

                    clearInterval(state.autoResetTimer);
                    state.autoResetTimer = null;
                    state.autoResetPauseReasons.clear();

                    resetToHome();

                }

            }, 1000);

        }

        function resetToHome() {

            clearInterval(state.autoResetTimer);
            state.autoResetTimer = null;
            state.autoResetPauseReasons.clear();

            state.capturedImages = [];
            state.guestPrintTheme = null;
            syncBorderStyleOptions();

            switchScreen('mode');

        }

        function pauseAutoReset(reason) {
            if (state.currentScreen !== 'review') return false;

            state.autoResetPauseReasons.add(reason);
            clearInterval(state.autoResetTimer);
            state.autoResetTimer = null;
            return true;
        }

        function resumeAutoReset(reason) {
            state.autoResetPauseReasons.delete(reason);
            resumeAutoResetTimer();
        }

        function openAdminPanel() {
            pauseAutoReset('admin');
            DOM.adminDrawer.classList.remove('translate-x-full');
            refreshSmsAdminSession();
            if (state.selectedCameraId &&
                !Array.from(DOM.cameraSelect.options).some(option => option.value === state.selectedCameraId)) {
                const savedCameraOption = new Option('Saved camera', state.selectedCameraId);
                savedCameraOption.dataset.savedCamera = 'true';
                DOM.cameraSelect.add(savedCameraOption);
            }
            DOM.cameraSelect.value = state.selectedCameraId;
            syncEventFontInputs();
            syncEventDateInputs();
            syncPrintBackgroundOptions();
            document.getElementById('custom-bg-color').value = state.customThemeColors.background;
            document.getElementById('custom-accent-color').value = state.customThemeColors.accent;
            document.getElementById('custom-text-color').value = state.customThemeColors.text;
            document.querySelectorAll('.overlay-theme-option').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.theme === state.overlayTheme));
            });
            syncBorderStyleOptions();
            document.getElementById('custom-theme-status').textContent = state.overlayTheme === 'custom'
                ? 'Custom colors applied.'
                : 'Choose a palette or customize its colors.';
        }

        function closeAdminPanel() {

            DOM.adminDrawer.classList.add('translate-x-full');
            resumeAutoReset('admin');

        }

        function initializePrintBackground() {
            const image = DOM.printBackgroundImage;
            const button = document.querySelector('[data-print-background="water-lilies"]');
            const status = document.getElementById('print-background-status');

            const handleImageLoad = () => {
                button.disabled = false;
                status.textContent = 'Water Lilies is ready. It appears around photos and in layout gaps.';
            };

            const handleImageError = () => {
                button.disabled = true;
                status.textContent = 'The Water Lilies background could not be loaded.';
                console.error('Unable to load the Water Lilies print background.');
            };

            if (image.complete) {
                if (image.naturalWidth > 0) {
                    handleImageLoad();
                } else {
                    handleImageError();
                }
                return;
            }

            image.addEventListener('load', handleImageLoad, { once: true });
            image.addEventListener('error', handleImageError, { once: true });
        }

        function setPrintBackground(background) {
            if (!['theme', 'water-lilies', 'custom'].includes(background)) {
                console.error(`Unknown print background: ${background}`);
                return;
            }

            if (background === 'water-lilies' && DOM.printBackgroundImage.naturalWidth === 0) {
                document.getElementById('print-background-status').textContent =
                    'The Water Lilies background is not available. Try reloading the app.';
                return;
            }

            if (background === 'custom' && !state.customPrintBackgroundImage) {
                DOM.printBackgroundFileInput.click();
                return;
            }

            state.printBackground = background;
            syncPrintBackgroundOptions();
            schedulePersistentBoothSettingsSave();
            document.getElementById('print-background-status').textContent =
                background === 'theme'
                    ? 'Using the background color from the selected frame theme.'
                    : background === 'water-lilies'
                        ? 'Water Lilies appears around photos and in layout gaps.'
                        : `${state.customPrintBackgroundName} appears around photos and in layout gaps.`;

            if (state.currentScreen === 'review') {
                renderFinalCanvas();
            }
        }

        function handlePrintBackgroundUpload(event) {
            const file = event.target.files && event.target.files[0];
            if (!file) return;

            const status = document.getElementById('print-background-status');
            if (!file.type.startsWith('image/')) {
                status.textContent = 'Choose a supported image file.';
                DOM.printBackgroundFileInput.value = '';
                return;
            }

            if (file.size > 10 * 1024 * 1024) {
                status.textContent = 'That image is larger than 10 MB. Choose a smaller background image.';
                DOM.printBackgroundFileInput.value = '';
                return;
            }

            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result !== 'string') {
                    status.textContent = 'The background image could not be read. Try another file.';
                    DOM.printBackgroundFileInput.value = '';
                    return;
                }

                const image = new Image();
                image.onload = () => {
                    state.customPrintBackgroundImage = image;
                    state.customPrintBackgroundName = file.name;
                    document.getElementById('custom-print-background-preview').src = reader.result;
                    document.getElementById('custom-print-background-preview').classList.remove('hidden');
                    document.getElementById('custom-print-background-placeholder').classList.add('hidden');
                    document.getElementById('custom-print-background-name').textContent = file.name;
                    document.getElementById('custom-print-background-remove').classList.remove('hidden');
                    state.printBackground = 'custom';
                    syncPrintBackgroundOptions();
                    schedulePersistentBoothSettingsSave();
                    status.textContent = `${file.name} selected. It appears around photos and in layout gaps.`;
                    DOM.printBackgroundFileInput.value = '';

                    if (state.currentScreen === 'review') {
                        renderFinalCanvas();
                    }
                };
                image.onerror = () => {
                    status.textContent = 'The selected file is not a supported image. Choose another file.';
                    console.error('Unable to load the uploaded print background image.');
                    DOM.printBackgroundFileInput.value = '';
                };
                image.src = reader.result;
            };
            reader.onerror = () => {
                status.textContent = 'The background image could not be read. Try another file.';
                console.error('Unable to read the uploaded print background image.');
                DOM.printBackgroundFileInput.value = '';
            };
            reader.readAsDataURL(file);
        }

        function removeCustomPrintBackground() {
            state.customPrintBackgroundImage = null;
            state.customPrintBackgroundName = '';
            DOM.printBackgroundFileInput.value = '';
            document.getElementById('custom-print-background-preview').src = '';
            document.getElementById('custom-print-background-preview').classList.add('hidden');
            document.getElementById('custom-print-background-placeholder').classList.remove('hidden');
            document.getElementById('custom-print-background-name').textContent = '';
            document.getElementById('custom-print-background-remove').classList.add('hidden');

            if (state.printBackground === 'custom') {
                setPrintBackground('theme');
            }
            schedulePersistentBoothSettingsSave();
            document.getElementById('print-background-status').textContent = 'Custom background removed.';
        }

        function syncPrintBackgroundOptions() {
            document.querySelectorAll('.print-background-option').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.printBackground === state.printBackground));
            });

            const backgroundImage = state.printBackground === 'custom'
                ? state.customPrintBackgroundImage
                : state.printBackground === 'water-lilies'
                    ? DOM.printBackgroundImage
                    : null;
            DOM.main.classList.toggle('print-background-active', Boolean(backgroundImage));
            DOM.main.style.backgroundImage = backgroundImage ? `url("${backgroundImage.src}")` : '';
        }

        async function saveAdminSettings() {
            state.selectedCameraId = DOM.cameraSelect.value;
            state.eventData.title = document.getElementById('cfg-title').value.trim().toUpperCase() || "MY EVENT";

            state.eventData.date = document.getElementById('cfg-date-picker').value;
            state.eventData.subtitle = document.getElementById('cfg-subtitle').value.trim();
            state.eventData.fonts = {
                title: getSavedFont(document.getElementById('cfg-title-font').value, 'Playfair Display'),
                date: getSavedFont(document.getElementById('cfg-date-font').value, 'Cinzel'),
                subtitle: getSavedFont(document.getElementById('cfg-subtitle-font').value, 'Montserrat')
            };

            state.eventData.countdownSeconds = parseInt(document.getElementById('cfg-countdown').value);

            state.eventData.resetSeconds = parseInt(document.getElementById('cfg-reset').value);

            const settingsSaved = await savePersistentBoothSettings();

            updateHeaderDisplay();
            syncEventDateInputs();

            if (settingsSaved) closeAdminPanel();

            if (state.currentScreen === 'review') {

                renderFinalCanvas();

            }

        }

        async function applyBoothConfigurationReset() {
            closeResetBoothConfigurationDialog();
            clearTimeout(boothSettingsSaveTimeout);
            state.selectedTemplate = 'single';
            state.selectedCameraId = '';
            state.overlayTheme = 'sage';
            state.printBackground = 'theme';
            state.customPrintBackgroundImage = null;
            state.customPrintBackgroundName = '';
            state.customThemeColors = {
                background: '#F4F6F4',
                accent: '#82A479',
                text: '#363F3B'
            };
            state.borderStyle = 'classic';
            state.guestPrintTheme = null;
            state.eventLogoDataUrl = '';
            state.eventData = {
                title: "MY EVENT",
                date: '2027-01-01',
                subtitle: 'Thank you for joining us!',
                fonts: {
                    title: 'Playfair Display',
                    date: 'Cinzel',
                    subtitle: 'Montserrat'
                },
                countdownSeconds: 3,
                resetSeconds: 60
            };

            document.getElementById('cfg-title').value = state.eventData.title;
            document.getElementById('cfg-subtitle').value = state.eventData.subtitle;
            document.getElementById('cfg-countdown').value = String(state.eventData.countdownSeconds);
            document.getElementById('cfg-reset').value = String(state.eventData.resetSeconds);
            document.getElementById('cfg-camera').value = '';
            DOM.cameraSelect.querySelectorAll('option[data-saved-camera]').forEach(option => option.remove());
            DOM.logoInput.value = '';
            DOM.logoStatus.textContent = 'PNG, JPG, SVG, or another browser-supported image. Maximum 5 MB.';
            updateLogoPreview();
            DOM.printBackgroundFileInput.value = '';
            document.getElementById('custom-print-background-preview').src = '';
            document.getElementById('custom-print-background-preview').classList.add('hidden');
            document.getElementById('custom-print-background-placeholder').classList.remove('hidden');
            document.getElementById('custom-print-background-name').textContent = '';
            document.getElementById('custom-print-background-remove').classList.add('hidden');
            document.getElementById('custom-bg-color').value = state.customThemeColors.background;
            document.getElementById('custom-accent-color').value = state.customThemeColors.accent;
            document.getElementById('custom-text-color').value = state.customThemeColors.text;
            document.getElementById('custom-theme-status').textContent = 'Choose a palette or customize its colors.';
            document.getElementById('print-background-status').textContent =
                'Using the background color from the selected frame theme.';
            syncEventFontInputs();
            syncEventDateInputs();
            syncPrintBackgroundOptions();
            applyAppTheme(getOverlayThemeColors());
            syncBorderStyleOptions();
            updateHeaderDisplay();

            const settingsSaved = await savePersistentBoothSettings();
            if (settingsSaved) {
                localStorage.removeItem(EVENT_TEXT_STORAGE_KEY);
                document.getElementById('settings-status').textContent =
                    'Booth settings were reset to their defaults on this device.';
            }

            if (state.currentScreen === 'review') {
                renderFinalCanvas();
            }
        }
