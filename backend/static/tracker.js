
(function () {

    "use strict";

    const script = document.currentScript;

    if (!script) {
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

    // Automatically identify backend URL
    const backendUrl = new URL(script.src).origin;

    const TRACKING_URL = backendUrl + "/api/track";

    const SESSION_TIMEOUT = 30 * 60 * 1000;

    // Generate unique ID
    function generateId() {

        if (
            window.crypto &&
            typeof crypto.randomUUID === "function"
        ) {
            return crypto.randomUUID();
        }

        return Date.now().toString(36) +
            Math.random().toString(36).substring(2);
    }

    // Visitor identification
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

            return generateId();
        }
    }

    // Session identification
    function getSessionId() {

        const key = "intelliweb_session_" + websiteId;

        try {

            const now = Date.now();

            let session = JSON.parse(
                sessionStorage.getItem(key) || "null"
            );

            if (
                !session ||
                now - session.lastActivity > SESSION_TIMEOUT
            ) {

                session = {
                    id: generateId(),
                    lastActivity: now
                };

            } else {

                session.lastActivity = now;
            }

            sessionStorage.setItem(
                key,
                JSON.stringify(session)
            );

            return session.id;

        } catch (error) {

            return generateId();
        }
    }

    const visitorId = getVisitorId();

    // Remove query parameters and fragments
    function cleanUrl(value) {

        try {

            const url = new URL(value);

            return url.origin + url.pathname;

        } catch (error) {

            return "";
        }
    }

    // Send tracking data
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

        try {

            const response = await fetch(
                TRACKING_URL,
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(trafficData),

                    credentials: "omit",

                    keepalive: true
                }
            );

            if (response.ok) {

                console.log(
                    "IntelliWeb: Page view recorded"
                );

            } else {

                const result = await response.json();

                console.error(
                    "IntelliWeb:",
                    result.message
                );
            }

        } catch (error) {

            console.error(
                "IntelliWeb tracking failed:",
                error
            );
        }
    }

    // Track initial page load
    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            trackPageView,
            { once: true }
        );

    } else {

        trackPageView();
    }

    // Track React and other SPA navigation
    let previousUrl = window.location.href;

    function handleNavigation() {

        if (window.location.href !== previousUrl) {

            previousUrl = window.location.href;

            setTimeout(trackPageView, 0);
        }
    }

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

    window.addEventListener(
        "popstate",
        handleNavigation
    );

})();
