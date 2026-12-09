
(function () {

    "use strict";

    const script = document.currentScript;

    if (!script) return;

    const websiteId = script.getAttribute(
        "data-website-id"
    );

    const verificationToken = script.getAttribute(
        "data-verification-token"
    );

    if (!websiteId || !verificationToken) {
        console.error("IntelliWeb: Missing credentials");
        return;
    }

    const API_URL =
        new URL(script.src).origin + "/api/track";

    // Prevent duplicate initialization
    window.__intelliweb = window.__intelliweb || {};

    if (window.__intelliweb[websiteId]) return;

    window.__intelliweb[websiteId] = true;

    // Generate unique ID
    function generateId() {

        if (typeof crypto.randomUUID === "function") {
            return crypto.randomUUID();
        }

        return Date.now().toString(36) +
            Math.random().toString(36).slice(2);
    }

    // Get or create an ID
    function getId(storageType, key) {

        try {

            const storage = window[storageType];

            let id = storage.getItem(key);

            if (!id) {
                id = generateId();
                storage.setItem(key, id);
            }

            return id;

        } catch (error) {

            return generateId();
        }
    }

    // Visitor identification
    const visitorId = getId(
        "localStorage",
        "intelliweb_visitor_" + websiteId
    );

    // Session identification
    const sessionId = getId(
        "sessionStorage",
        "intelliweb_session_" + websiteId
    );

    // Browser detection
    function getBrowser() {

        const ua = navigator.userAgent;

        if (/Edg|EdgiOS|EdgA/i.test(ua))
            return "Edge";

        if (/OPR|Opera/i.test(ua))
            return "Opera";

        if (/Firefox|FxiOS/i.test(ua))
            return "Firefox";

        if (/Chrome|CriOS/i.test(ua))
            return "Chrome";

        if (/Safari/i.test(ua))
            return "Safari";

        return "Other";
    }

    // Device detection
    function getDevice() {

        const ua = navigator.userAgent;

        if (/iPad|Tablet/i.test(ua) ||
            (/Android/i.test(ua) &&
             !/Mobile/i.test(ua))) {

            return "Tablet";
        }

        if (/Mobile|Android|iPhone/i.test(ua)) {
            return "Mobile";
        }

        return "Desktop";
    }

    // Traffic source
    function getReferrer() {

        try {

            return document.referrer
                ? new URL(document.referrer).origin
                : "Direct";

        } catch (error) {

            return "Direct";
        }
    }

    // Send page view to backend
    async function trackPageView() {

        const data = {

            websiteId: websiteId,

            verificationToken: verificationToken,

            visitorId: visitorId,

            sessionId: sessionId,

            page: window.location.pathname,

            referrer: getReferrer(),

            browser: getBrowser(),

            device: getDevice(),

            screenWidth: window.screen.width,

            screenHeight: window.screen.height,

            eventType: "pageview"
        };

        try {

            const response = await fetch(API_URL, {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify(data),

                keepalive: true
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.message);
            }

            console.log(
                "IntelliWeb: Page view recorded"
            );

        } catch (error) {

            console.error(
                "IntelliWeb tracking error:",
                error.message
            );
        }
    }

    // Track initial page load
    trackPageView();

    // Track navigation in React websites
    let previousPage = window.location.pathname;

    function checkPageChange() {

        const currentPage = window.location.pathname;

        if (currentPage !== previousPage) {

            previousPage = currentPage;

            trackPageView();
        }
    }

    // Detect pushState and replaceState
    ["pushState", "replaceState"].forEach(function (method) {

        const original = history[method];

        history[method] = function (...args) {

            const result = original.apply(this, args);

            checkPageChange();

            return result;
        };
    });

    // Detect back and forward navigation
    window.addEventListener(
        "popstate",
        checkPageChange
    );

})();
