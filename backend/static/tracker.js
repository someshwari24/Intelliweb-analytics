(function () {

    "use strict";

    const script = document.currentScript;

    if (!script) {
        console.error("IntelliWeb: Script not found");
        return;
    }

    const websiteId = script.getAttribute(
        "data-website-id"
    );

    const verificationToken = script.getAttribute(
        "data-verification-token"
    );

    if (!websiteId || !verificationToken) {

        console.error(
            "IntelliWeb: Missing tracking configuration"
        );

        return;
    }

    // Prevent duplicate tracker initialization
    const trackerKey = "__intelliweb_" + websiteId;

    if (window[trackerKey]) {
        return;
    }

    window[trackerKey] = true;

    // Identify backend URL
    const backendUrl = new URL(
        script.src,
        window.location.href
    ).origin;

    const TRACKING_URL = backendUrl + "/api/track";

    const SESSION_TIMEOUT = 30 * 60 * 1000;

    console.log("IntelliWeb: Tracker initialized");
    console.log("IntelliWeb: Website ID:", websiteId);
    console.log("IntelliWeb: Tracking URL:", TRACKING_URL);

    // ==========================================
    // 1. GENERATE UNIQUE ID
    // ==========================================

    function generateId() {

        if (
            window.crypto &&
            typeof window.crypto.randomUUID === "function"
        ) {
            return window.crypto.randomUUID();
        }

        return Date.now().toString(36) +
            Math.random().toString(36).substring(2);
    }

    // ==========================================
    // 2. VISITOR IDENTIFICATION
    // ==========================================

    function getVisitorId() {

        const key = "intelliweb_visitor_" + websiteId;

        try {

            let visitorId = localStorage.getItem(key);

            if (!visitorId) {

                visitorId = generateId();

                localStorage.setItem(
                    key,
                    visitorId
                );
            }

            return visitorId;

        } catch (error) {

            console.warn(
                "IntelliWeb: Local storage unavailable"
            );

            return generateId();
        }
    }

    const visitorId = getVisitorId();

    // ==========================================
    // 3. SESSION IDENTIFICATION
    // ==========================================

    let memorySession = null;

    function getSessionId() {

        const key = "intelliweb_session_" + websiteId;

        const now = Date.now();

        let session = memorySession;

        try {

            const storedSession =
                sessionStorage.getItem(key);

            if (storedSession) {
                session = JSON.parse(storedSession);
            }

        } catch (error) {

            console.warn(
                "IntelliWeb: Session storage unavailable"
            );
        }

        if (
            !session ||
            typeof session.id !== "string" ||
            !Number.isFinite(session.lastActivity) ||
            now - session.lastActivity > SESSION_TIMEOUT
        ) {

            session = {

                id: generateId(),

                lastActivity: now

            };

        } else {

            session.lastActivity = now;
        }

        memorySession = session;

        try {

            sessionStorage.setItem(
                key,
                JSON.stringify(session)
            );

        } catch (error) {

            console.warn(
                "IntelliWeb: Using temporary session"
            );
        }

        return session.id;
    }

    // ==========================================
    // 4. CLEAN WEBSITE URL
    // ==========================================

    function cleanUrl(value) {

        if (!value) {
            return "";
        }

        try {

            const url = new URL(value);

            return url.origin + url.pathname;

        } catch (error) {

            return "";
        }
    }

    // ==========================================
    // 5. SEND TRAFFIC TO BACKEND
    // ==========================================

    async function trackPageView() {

        const trafficData = {

            websiteId: websiteId,

            verificationToken: verificationToken,

            visitorId: visitorId,

            sessionId: getSessionId(),

            pageUrl: cleanUrl(window.location.href),

            pageTitle: document.title,

            referrer: cleanUrl(document.referrer),

            eventType: "pageview"
        };

        console.log(
            "IntelliWeb: Sending page view:",
            trafficData.pageUrl
        );

        try {

            const response = await fetch(

                TRACKING_URL,

                {

                    method: "POST",

                    mode: "cors",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(trafficData),

                    credentials: "omit",

                    keepalive: true

                }

            );

            let result = {};

            try {

                result = await response.json();

            } catch (error) {

                console.warn(
                    "IntelliWeb: Non-JSON server response"
                );
            }

            console.log(
                "IntelliWeb: Response status:",
                response.status
            );

            if (response.ok) {

                console.log(
                    "IntelliWeb: Page view recorded successfully"
                );

                console.log(
                    "IntelliWeb: Traffic ID:",
                    result.trafficId
                );

            } else {

                console.error(

                    "IntelliWeb: Tracking rejected:",

                    response.status,

                    result.message || response.statusText

                );
            }

        } catch (error) {

            console.error(

                "IntelliWeb: Tracking request failed",

                error.message

            );

            console.error(

                "IntelliWeb: Check backend availability, " +
                "CORS and browser security restrictions."

            );
        }
    }

    // ==========================================
    // 6. TRACK INITIAL PAGE LOAD
    // ==========================================

    let previousUrl = window.location.href;

    let initialTracked = false;

    function trackInitialPage() {

        if (initialTracked) {
            return;
        }

        initialTracked = true;

        previousUrl = window.location.href;

        trackPageView();
    }

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            trackInitialPage,

            { once: true }

        );

    } else {

        trackInitialPage();
    }

    // ==========================================
    // 7. TRACK PAGE NAVIGATION
    // ==========================================

    let navigationTimer = null;

    function handleNavigation() {

        if (!initialTracked) {
            return;
        }

        if (window.location.href !== previousUrl) {

            previousUrl = window.location.href;

            clearTimeout(navigationTimer);

            navigationTimer = setTimeout(function () {

                trackPageView();

            }, 100);
        }
    }

    // ==========================================
    // 8. TRACK REACT ROUTER NAVIGATION
    // ==========================================

    const originalPushState = history.pushState;

    history.pushState = function () {

        const result = originalPushState.apply(

            this,

            arguments

        );

        handleNavigation();

        return result;
    };

    const originalReplaceState = history.replaceState;

    history.replaceState = function () {

        const result = originalReplaceState.apply(

            this,

            arguments

        );

        handleNavigation();

        return result;
    };

    // Browser back and forward buttons
    window.addEventListener(

        "popstate",

        handleNavigation

    );

    // Hash-based routing
    window.addEventListener(

        "hashchange",

        handleNavigation

    );

    // Track pages restored from browser cache
    window.addEventListener(

        "pageshow",

        function (event) {

            if (event.persisted) {

                previousUrl = window.location.href;

                trackPageView();
            }
        }

    );

})();