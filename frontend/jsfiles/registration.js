(() => {
    "use strict";

    const CSRF_COOKIE_NAME = "occasia_csrf_token";
    const CANONICAL_CATEGORY_SLUGS = new Set([
        "wedding-decoration",
        "photography",
        "bridal-makeup",
        "venues-estates",
        "catering",
        "live-entertainment",
        "event-decor",
    ]);

    const APPROVAL_NOTES = {
        pending:
            "Your vendor profile is pending review. Public listing in Occasia search requires admin approval.",
        approved:
            "Your vendor profile is approved and eligible for public listing in Occasia search.",
        rejected:
            "Your vendor application was not approved for public listing and is not shown in Occasia search.",
    };

    const APPROVAL_LABELS = {
        pending: "Pending Approval",
        approved: "Approved",
        rejected: "Not Approved",
    };

    function getApiBaseUrl(globalObj = typeof window !== "undefined" ? window : {}) {
        const raw =
            (globalObj && globalObj.OCCASIA_CONFIG && globalObj.OCCASIA_CONFIG.API_BASE_URL) ||
            "";
        return String(raw).trim().replace(/\/+$/, "");
    }

    function buildBackendUrl(path, globalObj = typeof window !== "undefined" ? window : {}) {
        if (!path) return "";
        if (/^https?:\/\//i.test(path)) return path;
        const normalized = path.startsWith("/") ? path : `/${path}`;
        return `${getApiBaseUrl(globalObj)}${normalized}`;
    }

    function getCookieValue(name, cookieSource = typeof document !== "undefined" ? document.cookie : "") {
        if (!cookieSource) return "";
        const prefix = `${name}=`;
        const parts = String(cookieSource).split(";");
        for (const rawPart of parts) {
            const part = rawPart.trim();
            if (part.startsWith(prefix)) {
                const rawVal = part.slice(prefix.length);
                try {
                    return decodeURIComponent(rawVal);
                } catch {
                    return rawVal;
                }
            }
        }
        return "";
    }

    function buildVendorRequestInit({
        method = "GET",
        body = null,
        includeCsrf = false,
        cookieSource = typeof document !== "undefined" ? document.cookie : "",
    } = {}) {
        const headers = {
            "ngrok-skip-browser-warning": "true",
        };
        if (includeCsrf) {
            const csrfToken = getCookieValue(CSRF_COOKIE_NAME, cookieSource);
            if (csrfToken) {
                headers["X-CSRF-Token"] = csrfToken;
            }
        }
        const init = {
            method,
            credentials: "include",
            headers,
        };
        if (body !== null && body !== undefined) {
            headers["Content-Type"] = "application/json";
            init.body = JSON.stringify(body);
        }
        return init;
    }

    function validateRegisterFormValues(values) {
        const businessName = (values.business_name || "").trim();
        const ownerName = (values.owner_name || "").trim();
        const categorySlug = (values.category_slug || "").trim().toLowerCase();
        const city = (values.city || "").trim();
        const email = (values.email || "").trim().toLowerCase();
        const contactPhone = (values.contact_phone || "").trim();
        const officeAddress = (values.office_address || "").trim();
        const websiteOrInstagram = (values.website_or_instagram || "").trim();
        const bio = (values.bio || "").trim();
        const password = typeof values.password === "string" ? values.password : "";
        const confirmPassword =
            typeof values.confirm_password === "string" ? values.confirm_password : "";

        if (businessName.length < 2) {
            return { error: "Please enter a business name of at least 2 characters.", field: "business_name" };
        }
        if (!CANONICAL_CATEGORY_SLUGS.has(categorySlug)) {
            return { error: "Please choose a valid service category.", field: "category_slug" };
        }
        if (!city) {
            return { error: "Please enter your service city.", field: "city" };
        }
        if (!email || !email.includes("@") || !email.split("@").pop().includes(".")) {
            return { error: "Please enter a valid business email address.", field: "email" };
        }
        if (password.length < 8) {
            return { error: "Password must be at least 8 characters long.", field: "password" };
        }
        if (password !== confirmPassword) {
            return { error: "Passwords do not match. Please re-enter them.", field: "confirm_password" };
        }

        return {
            payload: {
                business_name: businessName,
                category_slug: categorySlug,
                city,
                email,
                password,
                owner_name: ownerName || null,
                office_address: officeAddress || null,
                contact_phone: contactPhone || null,
                website_or_instagram: websiteOrInstagram || null,
                bio: bio || null,
            },
        };
    }

    async function requestVendorJson(
        path,
        options = {},
        {
            fetchFn = typeof fetch === "function" ? fetch : null,
            globalObj = typeof window !== "undefined" ? window : {},
            cookieSource,
        } = {}
    ) {
        if (typeof fetchFn !== "function") {
            throw new Error("Fetch API is unavailable.");
        }
        const effectiveCookies =
            cookieSource !== undefined
                ? cookieSource
                : typeof document !== "undefined"
                ? document.cookie
                : "";
        const url = buildBackendUrl(path, globalObj);
        const init = buildVendorRequestInit({
            ...options,
            cookieSource: effectiveCookies,
        });
        const response = await fetchFn(url, init);
        let payload = null;
        try {
            payload = await response.json();
        } catch {
            payload = null;
        }
        return { response, payload };
    }

    function createPortalController(deps = {}) {
        const doc = deps.document || (typeof document !== "undefined" ? document : null);
        const fetchFn =
            deps.fetch ||
            (typeof fetch === "function"
                ? typeof window !== "undefined"
                    ? fetch.bind(window)
                    : fetch
                : null);
        const globalObj = deps.window || (typeof window !== "undefined" ? window : {});

        const state = {
            currentUserType: "vendor",
            currentAuthMode: "register",
            vendor: null,
            isBusy: false,
        };

        function getEl(id) {
            return doc ? doc.getElementById(id) : null;
        }

        function setNotice(message, tone = "info") {
            const notice = getEl("portal-notice");
            if (!notice) return;
            notice.textContent = message;
            notice.setAttribute("data-tone", tone);
            notice.hidden = false;
        }

        function clearNotice() {
            const notice = getEl("portal-notice");
            if (!notice) return;
            notice.hidden = true;
            notice.textContent = "";
            notice.setAttribute("data-tone", "info");
        }

        function setButtonBusy(buttonId, busy, busyLabel, idleLabel) {
            const btn = getEl(buttonId);
            if (!btn) return;
            btn.disabled = busy;
            btn.textContent = busy ? busyLabel : idleLabel;
        }

        function clearSensitiveInputs() {
            const ids = ["reg-password", "reg-confirm-password", "login-password"];
            for (const id of ids) {
                const input = getEl(id);
                if (input) input.value = "";
            }
        }

        function switchUserType(type) {
            state.currentUserType = type === "customer" ? "customer" : "vendor";
            const tabVendor = getEl("tab-vendor");
            const tabCustomer = getEl("tab-customer");
            const vendorPanel = getEl("vendor-auth-panel");
            const customerPanel = getEl("customer-coming-soon");
            const title = getEl("main-title");

            if (tabVendor && tabCustomer) {
                const isVendor = state.currentUserType === "vendor";
                tabVendor.classList.toggle("active", isVendor);
                tabVendor.setAttribute("aria-selected", String(isVendor));
                tabCustomer.classList.toggle("active", !isVendor);
                tabCustomer.setAttribute("aria-selected", String(!isVendor));
            }
            if (vendorPanel) {
                vendorPanel.classList.toggle("active", state.currentUserType === "vendor");
            }
            if (customerPanel) {
                customerPanel.classList.toggle("active", state.currentUserType === "customer");
            }
            if (title && !state.vendor) {
                title.textContent =
                    state.currentUserType === "customer"
                        ? "Customer Discovery"
                        : state.currentAuthMode === "register"
                        ? "Create a Vendor Account"
                        : "Vendor Sign In";
            }
            clearNotice();
        }

        function toggleAuthMode(mode) {
            state.currentAuthMode = mode === "login" ? "login" : "register";
            const registerForms = getEl("register-forms");
            const loginForms = getEl("login-forms");
            const modeRegBtn = getEl("mode-btn-register");
            const modeLoginBtn = getEl("mode-btn-login");
            const title = getEl("main-title");

            const isRegister = state.currentAuthMode === "register";
            if (registerForms) registerForms.classList.toggle("active", isRegister);
            if (loginForms) loginForms.classList.toggle("active", !isRegister);
            if (modeRegBtn) modeRegBtn.classList.toggle("active", isRegister);
            if (modeLoginBtn) modeLoginBtn.classList.toggle("active", !isRegister);
            if (title && !state.vendor && state.currentUserType === "vendor") {
                title.textContent = isRegister ? "Create a Vendor Account" : "Vendor Sign In";
            }
        }

        function renderVendorDashboard(vendor) {
            state.vendor = vendor;
            const authShell = getEl("auth-shell");
            const dashboard = getEl("vendor-dashboard");
            const title = getEl("main-title");

            if (authShell) authShell.hidden = true;
            if (dashboard) {
                dashboard.hidden = false;
                dashboard.classList.add("active");
            }
            if (title) title.textContent = "Vendor Account";

            const status = String(vendor.approval_status || "pending").toLowerCase();
            const safeStatus = APPROVAL_LABELS[status] ? status : "pending";

            const businessEl = getEl("dash-business-name");
            const categoryEl = getEl("dash-category");
            const cityEl = getEl("dash-city");
            const badgeEl = getEl("dash-approval-status");
            const noteEl = getEl("dash-approval-note");

            if (businessEl) businessEl.textContent = vendor.business_name || "Vendor Studio";
            if (categoryEl) {
                categoryEl.textContent = vendor.category_name || vendor.category_slug || "—";
            }
            if (cityEl) cityEl.textContent = vendor.city || "—";
            if (badgeEl) {
                badgeEl.textContent = APPROVAL_LABELS[safeStatus];
                badgeEl.className = `status-badge status-${safeStatus}`;
            }
            if (noteEl) {
                noteEl.textContent = APPROVAL_NOTES[safeStatus];
            }
        }

        function navigateToDashboard() {
            if (globalObj && globalObj.location && typeof globalObj.location.assign === "function") {
                globalObj.location.assign("/vendor-dashboard");
                return true;
            }
            return false;
        }

        function renderAuthView({ mode = "login" } = {}) {
            state.vendor = null;
            const authShell = getEl("auth-shell");
            const dashboard = getEl("vendor-dashboard");

            if (dashboard) {
                dashboard.hidden = true;
                dashboard.classList.remove("active");
            }
            if (authShell) authShell.hidden = false;
            switchUserType("vendor");
            toggleAuthMode(mode);
        }

        function getCallContext() {
            return {
                fetchFn,
                globalObj,
                cookieSource: doc ? doc.cookie : "",
            };
        }

        async function fetchVendorMe() {
            const { response, payload } = await requestVendorJson(
                "/api/vendor/me",
                { method: "GET" },
                getCallContext()
            );
            return { response, payload };
        }

        async function refreshVendorSession() {
            if (!getCookieValue(CSRF_COOKIE_NAME, doc ? doc.cookie : "")) {
                return { ok: false, payload: null };
            }
            const { response, payload } = await requestVendorJson(
                "/api/vendor/refresh",
                { method: "POST", includeCsrf: true },
                getCallContext()
            );
            return {
                ok: Boolean(response.ok && payload && payload.vendor),
                response,
                payload,
            };
        }

        async function checkVendorSession() {
            try {
                const { response, payload } = await fetchVendorMe();
                if (response.ok && payload && payload.vendor) {
                    renderVendorDashboard(payload.vendor);
                    navigateToDashboard();
                    return { authenticated: true, vendor: payload.vendor };
                }
                if (response.status === 401 && getCookieValue(CSRF_COOKIE_NAME, doc ? doc.cookie : "")) {
                    const refreshed = await refreshVendorSession();
                    if (refreshed.ok) {
                        renderVendorDashboard(refreshed.payload.vendor);
                        navigateToDashboard();
                        return { authenticated: true, vendor: refreshed.payload.vendor, refreshed: true };
                    }
                }
            } catch {
                // Keep auth view usable if backend is temporarily unreachable on initial check.
            }
            return { authenticated: false, vendor: null };
        }

        async function handleRegisterSubmit(event) {
            if (event && typeof event.preventDefault === "function") {
                event.preventDefault();
            }
            if (state.isBusy) return;
            clearNotice();

            const values = {
                business_name: getEl("reg-business-name")?.value,
                owner_name: getEl("reg-owner-name")?.value,
                category_slug: getEl("reg-category-slug")?.value,
                city: getEl("reg-city")?.value,
                email: getEl("reg-email")?.value,
                contact_phone: getEl("reg-contact-phone")?.value,
                office_address: getEl("reg-office-address")?.value,
                website_or_instagram: getEl("reg-website")?.value,
                bio: getEl("reg-bio")?.value,
                password: getEl("reg-password")?.value,
                confirm_password: getEl("reg-confirm-password")?.value,
            };

            const validation = validateRegisterFormValues(values);
            if (validation.error) {
                setNotice(validation.error, "error");
                return;
            }

            state.isBusy = true;
            setButtonBusy("btn-vendor-register", true, "Creating Account...", "Register as Vendor");
            try {
                const { response, payload } = await requestVendorJson(
                    "/api/vendor/register",
                    { method: "POST", body: validation.payload },
                    getCallContext()
                );

                if (!response.ok) {
                    setNotice(
                        (payload && payload.message) ||
                            "Registration could not be completed. Please review your details.",
                        "error"
                    );
                    return;
                }

                clearSensitiveInputs();

                if (payload && payload.requires_email_confirmation) {
                    toggleAuthMode("login");
                    const loginEmail = getEl("login-email");
                    if (loginEmail) loginEmail.value = validation.payload.email;
                    setNotice(
                        (payload && payload.message) ||
                            "Check your email to confirm your account before signing in. Public listing requires admin approval.",
                        "success"
                    );
                    return;
                }

                const meCheck = await fetchVendorMe();
                if (meCheck.response.ok && meCheck.payload && meCheck.payload.vendor) {
                    renderVendorDashboard(meCheck.payload.vendor);
                    if (!navigateToDashboard()) {
                        setNotice(
                            (payload && payload.message) ||
                                "Registration successful. Your vendor profile is pending admin approval.",
                            "success"
                        );
                    }
                } else {
                    setNotice(
                        "Account created, but your browser did not retain the session cookie. Please allow cookies and sign in.",
                        "error"
                    );
                    toggleAuthMode("login");
                }
            } catch {
                setNotice(
                    "Unable to reach the Occasia server right now. Please try again in a moment.",
                    "error"
                );
            } finally {
                state.isBusy = false;
                setButtonBusy("btn-vendor-register", false, "Creating Account...", "Register as Vendor");
            }
        }

        async function handleLoginSubmit(event) {
            if (event && typeof event.preventDefault === "function") {
                event.preventDefault();
            }
            if (state.isBusy) return;
            clearNotice();

            const email = (getEl("login-email")?.value || "").trim().toLowerCase();
            const password = getEl("login-password")?.value || "";
            if (!email || !password) {
                setNotice("Please enter your business email and password.", "error");
                return;
            }

            state.isBusy = true;
            setButtonBusy("btn-vendor-login", true, "Signing In...", "Sign In as Vendor");
            try {
                const { response, payload } = await requestVendorJson(
                    "/api/vendor/login",
                    { method: "POST", body: { email, password } },
                    getCallContext()
                );

                if (!response.ok) {
                    setNotice(
                        (payload && payload.message) || "Invalid email or password.",
                        "error"
                    );
                    return;
                }

                clearSensitiveInputs();
                const meCheck = await fetchVendorMe();
                if (meCheck.response.ok && meCheck.payload && meCheck.payload.vendor) {
                    renderVendorDashboard(meCheck.payload.vendor);
                    if (!navigateToDashboard()) {
                        setNotice("Signed in to your vendor portal.", "success");
                    }
                } else {
                    setNotice(
                        "Sign-in succeeded, but the session cookie could not be verified. Please ensure cookies are enabled for this site.",
                        "error"
                    );
                }
            } catch {
                setNotice(
                    "Unable to reach the Occasia server right now. Please try again in a moment.",
                    "error"
                );
            } finally {
                state.isBusy = false;
                setButtonBusy("btn-vendor-login", false, "Signing In...", "Sign In as Vendor");
            }
        }

        async function handleLogout() {
            if (state.isBusy) return;
            clearNotice();
            state.isBusy = true;
            setButtonBusy("vendor-logout-btn", true, "Signing Out...", "Sign Out");
            try {
                const { response, payload } = await requestVendorJson(
                    "/api/vendor/logout",
                    { method: "POST", includeCsrf: true },
                    getCallContext()
                );
                if (!response.ok) {
                    setNotice(
                        (payload && payload.message) ||
                            "Could not complete sign out cleanly. Refresh the page and try again.",
                        "error"
                    );
                    return;
                }
                clearSensitiveInputs();
                renderAuthView({ mode: "login" });
                setNotice("You have been signed out.", "info");
            } catch {
                setNotice(
                    "Unable to reach the Occasia server to sign out. Please try again.",
                    "error"
                );
            } finally {
                state.isBusy = false;
                setButtonBusy("vendor-logout-btn", false, "Signing Out...", "Sign Out");
            }
        }

        function bindEvents() {
            if (!doc) return;
            doc.querySelectorAll("[data-user-type]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    switchUserType(btn.getAttribute("data-user-type"));
                });
            });
            doc.querySelectorAll("[data-auth-mode]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    toggleAuthMode(btn.getAttribute("data-auth-mode"));
                    clearNotice();
                });
            });
            const regForm = getEl("form-vendor-reg");
            if (regForm) {
                regForm.addEventListener("submit", handleRegisterSubmit);
            }
            const loginForm = getEl("form-vendor-login");
            if (loginForm) {
                loginForm.addEventListener("submit", handleLoginSubmit);
            }
            const logoutBtn = getEl("vendor-logout-btn");
            if (logoutBtn) {
                logoutBtn.addEventListener("click", handleLogout);
            }
        }

        return {
            state,
            switchUserType,
            toggleAuthMode,
            renderVendorDashboard,
            renderAuthView,
            fetchVendorMe,
            refreshVendorSession,
            checkVendorSession,
            handleRegisterSubmit,
            handleLoginSubmit,
            handleLogout,
            bindEvents,
        };
    }

    if (typeof document !== "undefined") {
        document.addEventListener("DOMContentLoaded", () => {
            const controller = createPortalController();
            controller.bindEvents();
            controller.checkVendorSession();
        });
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            CSRF_COOKIE_NAME,
            CANONICAL_CATEGORY_SLUGS,
            getApiBaseUrl,
            buildBackendUrl,
            getCookieValue,
            buildVendorRequestInit,
            validateRegisterFormValues,
            createPortalController,
        };
    }
})();
