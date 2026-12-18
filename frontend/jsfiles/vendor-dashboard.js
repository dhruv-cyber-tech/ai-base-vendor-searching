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

    const APPROVAL_LABELS = {
        pending: "Pending Approval",
        approved: "Approved",
        rejected: "Rejected",
    };

    const APPROVAL_NOTES = {
        pending:
            "Your business profile is pending admin review. You can edit your profile anytime while awaiting approval; public search listing begins once an admin approves your studio.",
        approved:
            "Your studio profile is approved. Editing your profile details preserves your approved status without interruption.",
        rejected:
            "Your vendor application was rejected and is not listed publicly. Updating your profile details does not automatically change your approval status.",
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
        for (const rawPart of String(cookieSource).split(";")) {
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

    function buildRequestInit({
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

    function validateProfileUpdateValues(values) {
        const businessName = (values.business_name || "").trim();
        const ownerName = (values.owner_name || "").trim();
        const categorySlug = (values.category_slug || "").trim().toLowerCase();
        const city = (values.city || "").trim();
        const bio = (values.bio || "").trim();
        const contactEmail = (values.contact_email || "").trim().toLowerCase();
        const contactPhone = (values.contact_phone || "").trim();
        const websiteOrInstagram = (values.website_or_instagram || "").trim();

        if (businessName.length < 2 || businessName.length > 150) {
            return { error: "Business name must be between 2 and 150 characters." };
        }
        if (ownerName.length > 120) {
            return { error: "Owner name must be 120 characters or fewer." };
        }
        if (!CANONICAL_CATEGORY_SLUGS.has(categorySlug)) {
            return { error: "Please choose a supported Occasia service category." };
        }
        if (!city || city.length > 100) {
            return { error: "Service city must be between 1 and 100 characters." };
        }
        if (bio.length > 1500) {
            return { error: "Bio must be 1500 characters or fewer." };
        }

        const emailParts = contactEmail.split("@");
        if (
            !contactEmail ||
            contactEmail.length > 254 ||
            /\s/.test(contactEmail) ||
            emailParts.length !== 2 ||
            !emailParts[0] ||
            !emailParts[1].includes(".") ||
            emailParts[1].startsWith(".") ||
            emailParts[1].endsWith(".")
        ) {
            return { error: "Please enter a valid contact email address." };
        }

        if (contactPhone) {
            const digits = (contactPhone.match(/\d/g) || []).length;
            if (contactPhone.length > 40 || !/^[0-9+\-().\s]{5,40}$/.test(contactPhone) || digits < 5) {
                return { error: "Please enter a valid contact phone number." };
            }
        }

        if (websiteOrInstagram) {
            const lowerSite = websiteOrInstagram.toLowerCase();
            if (websiteOrInstagram.length > 255 || /\s/.test(websiteOrInstagram)) {
                return { error: "Website or Instagram handle must be 255 characters or fewer with no spaces." };
            }
            if (
                lowerSite.startsWith("javascript:") ||
                lowerSite.startsWith("data:") ||
                lowerSite.startsWith("vbscript:")
            ) {
                return { error: "Please enter a valid website URL or Instagram handle." };
            }
            if (websiteOrInstagram.includes("://") && !/^https?:\/\//i.test(websiteOrInstagram)) {
                return { error: "Website URL must start with http:// or https://." };
            }
        }

        return {
            payload: {
                business_name: businessName,
                owner_name: ownerName || null,
                category_slug: categorySlug,
                city,
                bio: bio || null,
                contact_email: contactEmail,
                contact_phone: contactPhone || null,
                website_or_instagram: websiteOrInstagram || null,
            },
        };
    }

    async function requestApiJson(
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
        const response = await fetchFn(
            buildBackendUrl(path, globalObj),
            buildRequestInit({ ...options, cookieSource: effectiveCookies })
        );
        let payload = null;
        try {
            payload = await response.json();
        } catch {
            payload = null;
        }
        return { response, payload };
    }

    function createDashboardController(deps = {}) {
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
            vendor: null,
            isSaving: false,
            isLoggingOut: false,
        };

        function getEl(id) {
            return doc ? doc.getElementById(id) : null;
        }

        function setVisible(id, visible) {
            const el = getEl(id);
            if (!el) return;
            if (visible) {
                el.classList.remove("hidden");
                el.hidden = false;
            } else {
                el.classList.add("hidden");
                el.hidden = true;
            }
        }

        function showFeedback(message, tone = "info") {
            const banner = getEl("profile-feedback");
            if (!banner) return;
            banner.textContent = message;
            banner.setAttribute("data-tone", tone);
            setVisible("profile-feedback", true);
        }

        function clearFeedback() {
            const banner = getEl("profile-feedback");
            if (!banner) return;
            banner.textContent = "";
            banner.setAttribute("data-tone", "info");
            setVisible("profile-feedback", false);
        }

        function setOverviewValue(id, value, emptyFallback) {
            const el = getEl(id);
            if (!el) return;
            const text = (value || "").trim();
            if (!text) {
                el.textContent = emptyFallback;
                el.classList.add("is-empty");
            } else {
                el.textContent = text;
                el.classList.remove("is-empty");
            }
        }

        function renderWebsiteValue(value) {
            const el = getEl("view-detail-website");
            if (!el) return;
            const text = (value || "").trim();
            el.innerHTML = "";
            if (!text) {
                el.textContent = "No website or Instagram link added yet.";
                el.classList.add("is-empty");
                return;
            }
            el.classList.remove("is-empty");
            if (/^https?:\/\//i.test(text) && doc && typeof doc.createElement === "function") {
                const link = doc.createElement("a");
                link.href = text;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.className = "overview-link";
                link.textContent = text;
                el.appendChild(link);
            } else {
                el.textContent = text;
            }
        }

        function populateEditForm(vendor) {
            const map = {
                "edit-business-name": vendor.business_name || "",
                "edit-owner-name": vendor.owner_name || "",
                "edit-category-slug": vendor.category_slug || "wedding-decoration",
                "edit-city": vendor.city || "",
                "edit-contact-email": vendor.contact_email || "",
                "edit-contact-phone": vendor.contact_phone || "",
                "edit-website": vendor.website_or_instagram || "",
                "edit-bio": vendor.bio || "",
            };
            for (const [id, val] of Object.entries(map)) {
                const input = getEl(id);
                if (input) input.value = val;
            }
        }

        function renderVendor(vendor) {
            state.vendor = vendor;
            const rawStatus = String(vendor.approval_status || "pending").toLowerCase();
            const safeStatus = APPROVAL_LABELS[rawStatus] ? rawStatus : "pending";
            const statusLabel = APPROVAL_LABELS[safeStatus];

            const titleEl = getEl("view-business-name");
            const subEl = getEl("view-category-city");
            const badgeEl = getEl("view-approval-badge");
            const noteEl = getEl("view-approval-note");

            if (titleEl) titleEl.textContent = vendor.business_name || "Vendor Studio";
            if (subEl) {
                const cat = vendor.category_name || vendor.category_slug || "Category unset";
                const city = vendor.city || "City unset";
                subEl.textContent = `${cat} · ${city}`;
            }
            if (badgeEl) {
                badgeEl.textContent = statusLabel;
                badgeEl.className = `approval-badge status-${safeStatus}`;
            }
            if (noteEl) {
                noteEl.textContent = APPROVAL_NOTES[safeStatus];
            }

            setOverviewValue("view-detail-business-name", vendor.business_name, "Business name not set.");
            setOverviewValue(
                "view-detail-owner-name",
                vendor.owner_name,
                "No owner name added yet — add your founder or primary contact name below."
            );
            setOverviewValue(
                "view-detail-category",
                vendor.category_name || vendor.category_slug,
                "Category not set."
            );
            setOverviewValue("view-detail-city", vendor.city, "City not set.");
            setOverviewValue("view-detail-email", vendor.contact_email, "No contact email added yet.");
            setOverviewValue(
                "view-detail-phone",
                vendor.contact_phone,
                "No contact phone added yet — add an enquiry phone number below."
            );
            renderWebsiteValue(vendor.website_or_instagram);
            setOverviewValue("view-detail-approval", statusLabel, "Pending Approval");
            setOverviewValue(
                "view-detail-bio",
                vendor.bio,
                "No business bio added yet — share your signature event style and specialties below."
            );

            const hasMissingOptional =
                !(vendor.owner_name || "").trim() ||
                !(vendor.bio || "").trim() ||
                !(vendor.contact_phone || "").trim() ||
                !(vendor.website_or_instagram || "").trim();
            setVisible("view-incomplete-banner", hasMissingOptional);

            populateEditForm(vendor);

            setVisible("dashboard-loading", false);
            setVisible("dashboard-unauthenticated", false);
            setVisible("dashboard-content", true);
            setVisible("dashboard-logout-btn", true);
        }

        function showUnauthenticated(message) {
            state.vendor = null;
            const msgEl = getEl("unauth-message");
            if (msgEl && message) msgEl.textContent = message;
            setVisible("dashboard-loading", false);
            setVisible("dashboard-content", false);
            setVisible("dashboard-logout-btn", false);
            setVisible("dashboard-unauthenticated", true);
        }

        function getCallContext() {
            return {
                fetchFn,
                globalObj,
                cookieSource: doc ? doc.cookie : "",
            };
        }

        async function attemptSessionRefresh() {
            if (!getCookieValue(CSRF_COOKIE_NAME, doc ? doc.cookie : "")) {
                return { ok: false, payload: null };
            }
            const { response, payload } = await requestApiJson(
                "/api/vendor/refresh",
                { method: "POST", includeCsrf: true },
                getCallContext()
            );
            return { ok: Boolean(response.ok && payload && payload.vendor), payload };
        }

        async function loadVendorProfile() {
            setVisible("dashboard-loading", true);
            setVisible("dashboard-unauthenticated", false);
            setVisible("dashboard-content", false);
            try {
                const { response, payload } = await requestApiJson(
                    "/api/vendor/me",
                    { method: "GET" },
                    getCallContext()
                );
                if (response.ok && payload && payload.vendor) {
                    renderVendor(payload.vendor);
                    return { authenticated: true, vendor: payload.vendor };
                }
                if (response.status === 401) {
                    const refreshed = await attemptSessionRefresh();
                    if (refreshed.ok) {
                        renderVendor(refreshed.payload.vendor);
                        return { authenticated: true, vendor: refreshed.payload.vendor, refreshed: true };
                    }
                    showUnauthenticated();
                    return { authenticated: false, vendor: null };
                }
                showUnauthenticated(
                    (payload && payload.message) ||
                        "Could not load your vendor profile right now. Please try signing in again."
                );
            } catch {
                showUnauthenticated(
                    "Unable to reach the Occasia server right now. Please check your connection and try again."
                );
            }
            return { authenticated: false, vendor: null };
        }

        function setSaveButtonState(saving) {
            const btn = getEl("save-profile-btn");
            if (!btn) return;
            btn.disabled = saving;
            btn.textContent = saving ? "Saving Changes..." : "Save Profile Changes";
        }

        async function handleProfileSubmit(event) {
            if (event && typeof event.preventDefault === "function") {
                event.preventDefault();
            }
            if (state.isSaving) return;
            clearFeedback();

            const rawValues = {
                business_name: getEl("edit-business-name")?.value,
                owner_name: getEl("edit-owner-name")?.value,
                category_slug: getEl("edit-category-slug")?.value,
                city: getEl("edit-city")?.value,
                contact_email: getEl("edit-contact-email")?.value,
                contact_phone: getEl("edit-contact-phone")?.value,
                website_or_instagram: getEl("edit-website")?.value,
                bio: getEl("edit-bio")?.value,
            };

            const validation = validateProfileUpdateValues(rawValues);
            if (validation.error) {
                showFeedback(validation.error, "error");
                return;
            }

            state.isSaving = true;
            setSaveButtonState(true);
            try {
                let { response, payload } = await requestApiJson(
                    "/api/vendor/profile",
                    { method: "PATCH", body: validation.payload, includeCsrf: true },
                    getCallContext()
                );

                if (response.status === 401) {
                    const refreshed = await attemptSessionRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestApiJson(
                            "/api/vendor/profile",
                            { method: "PATCH", body: validation.payload, includeCsrf: true },
                            getCallContext()
                        ));
                    } else {
                        showUnauthenticated("Your session expired. Please sign in again to save profile edits.");
                        return;
                    }
                }

                if (!response.ok || !payload || !payload.vendor) {
                    showFeedback(
                        (payload && payload.message) ||
                            "Unable to save your profile changes. Please verify your inputs and try again.",
                        "error"
                    );
                    return;
                }

                renderVendor(payload.vendor);
                showFeedback("Profile changes saved successfully.", "success");
            } catch {
                showFeedback(
                    "Unable to reach the Occasia server right now. Please try again in a moment.",
                    "error"
                );
            } finally {
                state.isSaving = false;
                setSaveButtonState(false);
            }
        }

        async function handleLogout() {
            if (state.isLoggingOut) return;
            state.isLoggingOut = true;
            const btn = getEl("dashboard-logout-btn");
            if (btn) {
                btn.disabled = true;
                btn.textContent = "Signing Out...";
            }
            try {
                const { response, payload } = await requestApiJson(
                    "/api/vendor/logout",
                    { method: "POST", includeCsrf: true },
                    getCallContext()
                );
                if (!response.ok) {
                    showFeedback(
                        (payload && payload.message) || "Could not sign out right now. Please try again.",
                        "error"
                    );
                    return;
                }
                if (globalObj && globalObj.location && typeof globalObj.location.assign === "function") {
                    globalObj.location.assign("/registration");
                    return;
                }
                showUnauthenticated("You have been signed out.");
            } catch {
                showFeedback("Unable to reach the server to sign out right now.", "error");
            } finally {
                state.isLoggingOut = false;
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = "Sign Out";
                }
            }
        }

        function bindEvents() {
            if (!doc) return;
            const form = getEl("profile-edit-form");
            if (form) form.addEventListener("submit", handleProfileSubmit);

            const resetBtn = getEl("reset-profile-btn");
            if (resetBtn) {
                resetBtn.addEventListener("click", () => {
                    clearFeedback();
                    if (state.vendor) {
                        populateEditForm(state.vendor);
                        showFeedback("Unsaved edits were reset to your saved profile.", "info");
                    }
                });
            }

            const toggleEditBtn = getEl("toggle-edit-btn");
            if (toggleEditBtn) {
                toggleEditBtn.addEventListener("click", () => {
                    const editInput = getEl("edit-business-name");
                    const editSection = getEl("profile-edit-section");
                    if (editSection && typeof editSection.scrollIntoView === "function") {
                        editSection.scrollIntoView({ behavior: "smooth", block: "start" });
                    }
                    if (editInput && typeof editInput.focus === "function") {
                        editInput.focus();
                    }
                });
            }

            const logoutBtn = getEl("dashboard-logout-btn");
            if (logoutBtn) logoutBtn.addEventListener("click", handleLogout);
        }

        return {
            state,
            renderVendor,
            showUnauthenticated,
            loadVendorProfile,
            handleProfileSubmit,
            handleLogout,
            bindEvents,
        };
    }

    if (typeof document !== "undefined") {
        document.addEventListener("DOMContentLoaded", () => {
            const controller = createDashboardController();
            controller.bindEvents();
            controller.loadVendorProfile();
        });
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            CSRF_COOKIE_NAME,
            CANONICAL_CATEGORY_SLUGS,
            getApiBaseUrl,
            buildBackendUrl,
            getCookieValue,
            buildRequestInit,
            validateProfileUpdateValues,
            createDashboardController,
        };
    }
})();
