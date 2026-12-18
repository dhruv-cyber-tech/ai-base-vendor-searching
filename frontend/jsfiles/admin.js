(() => {
    "use strict";

    const CSRF_COOKIE_NAME = "occasia_csrf_token";
    const DEFAULT_PAGE_LIMIT = 15;
    const DEFAULT_ENQUIRY_LIMIT = 25;
    const ENQUIRY_POLL_INTERVAL_MS = 30000;
    const VALID_FILTER_STATUSES = new Set(["pending", "approved", "rejected", "all"]);
    const VALID_ENQUIRY_STATUSES = ["new", "read", "replied", "archived"];
    const VALID_ENQUIRY_FILTERS = new Set(["all", ...VALID_ENQUIRY_STATUSES]);
    const ENQUIRY_STATUS_LABELS = {
        new: "New",
        read: "Read",
        replied: "Replied",
        archived: "Archived",
    };
    const APPROVAL_LABELS = {
        pending: "Pending Approval",
        approved: "Approved",
        rejected: "Rejected",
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

    function buildAdminRequestInit({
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

    function safeHttpUrl(rawUrl) {
        const value = String(rawUrl || "").trim();
        if (/^https?:\/\//i.test(value)) {
            return value;
        }
        return "";
    }

    function formatDisplayDate(rawDate) {
        if (!rawDate) return "Not recorded";
        const parsed = new Date(rawDate);
        if (Number.isNaN(parsed.getTime())) {
            return String(rawDate);
        }
        try {
            return parsed.toLocaleDateString("en-IN", {
                year: "numeric",
                month: "short",
                day: "numeric",
            });
        } catch {
            return parsed.toISOString().slice(0, 10);
        }
    }

    function isSafeContactEmail(email) {
        const text = String(email || "").trim();
        if (!text || text.length > 254 || /\s/.test(text)) return false;
        const parts = text.split("@");
        return (
            parts.length === 2 &&
            Boolean(parts[0]) &&
            parts[1].includes(".") &&
            !parts[1].startsWith(".") &&
            !parts[1].endsWith(".")
        );
    }

    function isSafePhoneValue(phone) {
        const text = String(phone || "").trim();
        if (!text || text.length > 40 || !/^[0-9+\-().\s]{5,40}$/.test(text)) return false;
        return (text.match(/\d/g) || []).length >= 5;
    }

    function formatEnquiryDate(rawValue, { dateOnly = false } = {}) {
        const text = String(rawValue || "").trim();
        if (!text) return "";
        if (dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(text)) {
            const parts = text.split("-").map((n) => Number(n));
            const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
            if (!Number.isNaN(dt.getTime())) {
                try {
                    return dt.toLocaleDateString("en-IN", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                        timeZone: "UTC",
                    });
                } catch {
                    return text;
                }
            }
        }
        const parsed = new Date(text);
        if (Number.isNaN(parsed.getTime())) {
            return text;
        }
        try {
            if (dateOnly) {
                return parsed.toLocaleDateString("en-IN", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                });
            }
            return parsed.toLocaleString("en-IN", {
                year: "numeric",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
            });
        } catch {
            return parsed.toISOString();
        }
    }

    function validateAdminLoginValues(values) {
        const email = String((values && values.email) || "").trim().toLowerCase();
        const password = typeof (values && values.password) === "string" ? values.password : "";

        if (!email || !email.includes("@") || !email.split("@").pop().includes(".")) {
            return { error: "Please enter a valid administrator email address." };
        }
        if (!password) {
            return { error: "Please enter your administrator password." };
        }
        return {
            payload: { email, password },
        };
    }

    async function requestAdminJson(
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
            buildAdminRequestInit({ ...options, cookieSource: effectiveCookies })
        );
        let payload = null;
        try {
            payload = await response.json();
        } catch {
            payload = null;
        }
        return { response, payload };
    }

    function createAdminController(deps = {}) {
        const doc = deps.document || (typeof document !== "undefined" ? document : null);
        const fetchFn =
            deps.fetch ||
            (typeof fetch === "function"
                ? typeof window !== "undefined"
                    ? fetch.bind(window)
                    : fetch
                : null);
        const globalObj = deps.window || (typeof window !== "undefined" ? window : {});
        const setIntervalFn = deps.setInterval || setInterval;
        const clearIntervalFn = deps.clearInterval || clearInterval;
        const pollIntervalMs =
            Number(deps.enquiryPollIntervalMs) > 0
                ? Number(deps.enquiryPollIntervalMs)
                : ENQUIRY_POLL_INTERVAL_MS;

        const state = {
            admin: null,
            vendors: [],
            filterStatus: "pending",
            limit: Number(deps.limit) || DEFAULT_PAGE_LIMIT,
            offset: 0,
            hasMore: false,
            isLoggingIn: false,
            isLoggingOut: false,
            isLoadingVendors: false,
            confirming: null, // { vendorId, targetStatus }
            moderatingVendorId: null,
            enquiries: [],
            enquiryFilterStatus: "all",
            enquiryLimit: Number(deps.enquiryLimit) || DEFAULT_ENQUIRY_LIMIT,
            enquiryOffset: 0,
            enquiryHasMore: false,
            enquiryNewCount: 0,
            isLoadingEnquiries: false,
            updatingEnquiryId: null,
            pendingEnquiryTargetStatus: null,
            enquiryPollTimerId: null,
        };

        function getEl(id) {
            return doc ? doc.getElementById(id) : null;
        }

        function setVisible(id, visible) {
            const el = getEl(id);
            if (!el) return;
            el.hidden = !visible;
            if (el.classList && typeof el.classList.toggle === "function") {
                el.classList.toggle("hidden", !visible);
            }
        }

        function showBanner(id, message, tone = "info") {
            const el = getEl(id);
            if (!el) return;
            el.textContent = message;
            if (typeof el.setAttribute === "function") {
                el.setAttribute("data-tone", tone);
            }
            setVisible(id, true);
        }

        function clearBanner(id) {
            const el = getEl(id);
            if (!el) return;
            el.textContent = "";
            if (typeof el.setAttribute === "function") {
                el.setAttribute("data-tone", "info");
            }
            setVisible(id, false);
        }

        function getCallContext() {
            return {
                fetchFn,
                globalObj,
                cookieSource: doc ? doc.cookie : "",
            };
        }

        function showLoginView(message = "", tone = "error") {
            stopEnquiryPolling();
            state.admin = null;
            state.vendors = [];
            state.confirming = null;
            state.moderatingVendorId = null;
            state.enquiries = [];
            state.enquiryNewCount = 0;
            state.enquiryOffset = 0;
            state.enquiryHasMore = false;
            state.isLoadingEnquiries = false;
            state.updatingEnquiryId = null;
            state.pendingEnquiryTargetStatus = null;
            closePreviewModal();

            const badge = getEl("admin-email-badge");
            if (badge) badge.textContent = "—";
            setVisible("admin-email-badge", false);
            setVisible("admin-header-new-enquiries-badge", false);
            setVisible("admin-logout-btn", false);
            setVisible("admin-loading", false);
            setVisible("admin-workspace", false);
            setVisible("admin-login-section", true);
            updateNewEnquiryBadges();

            if (message) {
                showBanner("admin-login-feedback", message, tone);
            } else {
                clearBanner("admin-login-feedback");
            }
        }

        function showWorkspaceView(adminUser) {
            state.admin = adminUser || null;
            const badge = getEl("admin-email-badge");
            if (badge) {
                badge.textContent = (adminUser && adminUser.email) || "Administrator";
            }
            setVisible("admin-email-badge", true);
            setVisible("admin-header-new-enquiries-badge", true);
            setVisible("admin-logout-btn", true);
            setVisible("admin-loading", false);
            setVisible("admin-login-section", false);
            setVisible("admin-workspace", true);
            clearBanner("admin-login-feedback");
            updateNewEnquiryBadges();
            startEnquiryPolling();
        }

        function updateFilterTabsUi() {
            for (const status of VALID_FILTER_STATUSES) {
                const tab = getEl(`filter-tab-${status}`);
                if (!tab) continue;
                const active = state.filterStatus === status;
                if (tab.classList && typeof tab.classList.toggle === "function") {
                    tab.classList.toggle("is-active", active);
                }
                if (typeof tab.setAttribute === "function") {
                    tab.setAttribute("aria-selected", active ? "true" : "false");
                }
            }
        }

        function updatePaginationUi() {
            const summaryEl = getEl("admin-results-summary");
            const count = state.vendors.length;
            if (summaryEl) {
                if (count === 0) {
                    summaryEl.textContent = "0 vendors";
                } else {
                    const startNum = state.offset + 1;
                    const endNum = state.offset + count;
                    summaryEl.textContent = `Showing ${startNum}–${endNum}`;
                }
            }

            const hasPagination = state.offset > 0 || state.hasMore;
            setVisible("admin-pagination", count > 0 && hasPagination);

            const prevBtn = getEl("admin-prev-btn");
            const nextBtn = getEl("admin-next-btn");
            const pageEl = getEl("admin-page-indicator");
            const currentPage = Math.floor(state.offset / state.limit) + 1;

            if (pageEl) {
                pageEl.textContent = `Page ${currentPage}`;
            }
            if (prevBtn) {
                prevBtn.disabled = state.isLoadingVendors || state.offset <= 0;
            }
            if (nextBtn) {
                nextBtn.disabled = state.isLoadingVendors || !state.hasMore;
            }
        }

        function openPreviewModal(photo, vendor) {
            const modal = getEl("admin-preview-modal");
            const imgEl = getEl("admin-preview-image");
            const titleEl = getEl("admin-preview-title");
            const catEl = getEl("admin-preview-category");
            const vendorEl = getEl("admin-preview-vendor");
            const summaryEl = getEl("admin-preview-summary");

            const safeUrl = safeHttpUrl(photo && photo.image_url);
            if (imgEl) {
                imgEl.src = safeUrl;
                imgEl.alt = (photo && photo.portfolio_title) || "Portfolio photograph preview";
            }
            if (titleEl) titleEl.textContent = (photo && photo.portfolio_title) || "Portfolio Photograph";
            if (catEl) catEl.textContent = (photo && (photo.category_name || photo.category_slug)) || "Portfolio";
            if (vendorEl) {
                const vName = (vendor && vendor.business_name) || "";
                const vCity = (vendor && vendor.city) || "";
                vendorEl.textContent = [vName, vCity].filter(Boolean).join(" · ");
            }
            if (summaryEl) {
                const summary = String((photo && photo.style_summary) || "").trim();
                summaryEl.textContent = summary || "No style description provided.";
            }
            if (modal) setVisible("admin-preview-modal", true);
        }

        function closePreviewModal() {
            const imgEl = getEl("admin-preview-image");
            if (imgEl) imgEl.src = "";
            setVisible("admin-preview-modal", false);
        }

        function createDetailField(labelText, rawValue, emptyText, wide = false) {
            const wrap = doc.createElement("div");
            if (wide) wrap.className = "detail-item-wide";

            const label = doc.createElement("span");
            label.className = "overview-label";
            label.textContent = labelText;

            const valueEl = doc.createElement("p");
            const clean = String(rawValue || "").trim();
            if (clean) {
                valueEl.className = "overview-value";
                valueEl.textContent = clean;
            } else {
                valueEl.className = "overview-value is-empty";
                valueEl.textContent = emptyText;
            }

            wrap.appendChild(label);
            wrap.appendChild(valueEl);
            return wrap;
        }

        function createWebsiteDetailField(rawSite) {
            const wrap = doc.createElement("div");
            const label = doc.createElement("span");
            label.className = "overview-label";
            label.textContent = "Website / Instagram";

            const val = String(rawSite || "").trim();
            if (!val) {
                const p = doc.createElement("p");
                p.className = "overview-value is-empty";
                p.textContent = "Not provided.";
                wrap.appendChild(label);
                wrap.appendChild(p);
                return wrap;
            }

            const safeUrl = safeHttpUrl(val);
            if (safeUrl) {
                const link = doc.createElement("a");
                link.className = "overview-link";
                link.href = safeUrl;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.textContent = safeUrl;
                wrap.appendChild(label);
                wrap.appendChild(link);
            } else {
                const p = doc.createElement("p");
                p.className = "overview-value";
                p.textContent = val;
                wrap.appendChild(label);
                wrap.appendChild(p);
            }
            return wrap;
        }

        function renderVendorList() {
            updateFilterTabsUi();
            updatePaginationUi();

            const hasVendors = state.vendors.length > 0;
            setVisible("admin-list-loading", false);
            setVisible("admin-empty-state", !hasVendors);
            setVisible("admin-vendor-list", hasVendors);

            if (!hasVendors) {
                const emptyTitle = getEl("admin-empty-title");
                const emptyDesc = getEl("admin-empty-desc");
                const copyMap = {
                    pending: ["No Pending Vendors", "All pending vendor applications have been reviewed."],
                    approved: ["No Approved Vendors", "No vendors currently have approved status."],
                    rejected: ["No Rejected Vendors", "No rejected vendor applications were found."],
                    all: ["No Vendors Registered", "No vendor records exist yet."],
                };
                const [titleText, descText] = copyMap[state.filterStatus] || copyMap.pending;
                if (emptyTitle) emptyTitle.textContent = titleText;
                if (emptyDesc) emptyDesc.textContent = descText;
                return;
            }

            const listEl = getEl("admin-vendor-list");
            if (!listEl || !doc || typeof doc.createElement !== "function") return;
            listEl.innerHTML = "";

            for (const vendor of state.vendors) {
                const card = doc.createElement("article");
                card.className = "vendor-review-card";
                if (typeof card.setAttribute === "function") {
                    card.setAttribute("data-vendor-id", vendor.id || "");
                }

                const header = doc.createElement("div");
                header.className = "vendor-review-header";

                const titleBlock = doc.createElement("div");
                const titleEl = doc.createElement("h2");
                titleEl.className = "vendor-review-title";
                titleEl.textContent = vendor.business_name || "Unnamed Studio";

                const subEl = doc.createElement("p");
                subEl.className = "vendor-review-sub";
                subEl.textContent = `${vendor.category_name || vendor.category_slug || "Uncategorized"} · ${vendor.city || "City unset"}`;
                titleBlock.appendChild(titleEl);
                titleBlock.appendChild(subEl);

                const badgesRow = doc.createElement("div");
                badgesRow.className = "vendor-badges-row";
                const rawStatus = String(vendor.approval_status || "pending").toLowerCase();
                const safeStatus = APPROVAL_LABELS[rawStatus] ? rawStatus : "pending";

                const statusBadge = doc.createElement("span");
                statusBadge.className = `approval-badge status-${safeStatus}`;
                statusBadge.textContent = APPROVAL_LABELS[safeStatus];
                badgesRow.appendChild(statusBadge);

                if (vendor.is_active === false) {
                    const inactivePill = doc.createElement("span");
                    inactivePill.className = "inactive-pill";
                    inactivePill.textContent = "Inactive";
                    badgesRow.appendChild(inactivePill);
                }

                header.appendChild(titleBlock);
                header.appendChild(badgesRow);
                card.appendChild(header);

                const detailsGrid = doc.createElement("div");
                detailsGrid.className = "vendor-details-grid";
                detailsGrid.appendChild(createDetailField("Owner Name", vendor.owner_name, "Not provided."));
                detailsGrid.appendChild(createDetailField("Registered", formatDisplayDate(vendor.created_at), "Unknown"));
                detailsGrid.appendChild(createDetailField("Approved On", vendor.approved_at ? formatDisplayDate(vendor.approved_at) : "", "Not approved"));
                detailsGrid.appendChild(createDetailField("Contact Email", vendor.contact_email, "Not provided."));
                detailsGrid.appendChild(createDetailField("Contact Phone", vendor.contact_phone, "Not provided."));
                detailsGrid.appendChild(createWebsiteDetailField(vendor.website_or_instagram));
                detailsGrid.appendChild(createDetailField("Office Address", vendor.office_address, "Not provided.", true));
                detailsGrid.appendChild(createDetailField("Business Bio", vendor.bio, "No studio description provided.", true));
                card.appendChild(detailsGrid);

                const portfolioBlock = doc.createElement("div");
                portfolioBlock.className = "vendor-portfolio-block";
                const photos = Array.isArray(vendor.portfolio_images) ? vendor.portfolio_images : [];
                const photoCount = typeof vendor.portfolio_count === "number" ? vendor.portfolio_count : photos.length;

                const portfolioHeading = doc.createElement("h3");
                portfolioHeading.className = "vendor-portfolio-heading";
                portfolioHeading.textContent = `Portfolio Photographs (${photoCount})`;
                portfolioBlock.appendChild(portfolioHeading);

                if (photos.length === 0) {
                    const emptyPhotos = doc.createElement("p");
                    emptyPhotos.className = "vendor-portfolio-empty";
                    emptyPhotos.textContent = "This vendor has not uploaded any portfolio photographs yet.";
                    portfolioBlock.appendChild(emptyPhotos);
                } else {
                    const grid = doc.createElement("div");
                    grid.className = "vendor-portfolio-grid";
                    for (const photo of photos) {
                        const photoCard = doc.createElement("div");
                        photoCard.className = "admin-photo-card";

                        const thumbBtn = doc.createElement("button");
                        thumbBtn.type = "button";
                        thumbBtn.className = "admin-photo-thumb-btn";
                        thumbBtn.setAttribute("aria-label", `Preview ${photo.portfolio_title || "photograph"}`);
                        thumbBtn.addEventListener("click", () => openPreviewModal(photo, vendor));

                        const imgEl = doc.createElement("img");
                        imgEl.className = "admin-photo-thumb";
                        imgEl.src = safeHttpUrl(photo.image_url);
                        imgEl.alt = photo.portfolio_title || "Vendor portfolio photograph";
                        imgEl.loading = "lazy";
                        thumbBtn.appendChild(imgEl);

                        const bodyEl = doc.createElement("div");
                        bodyEl.className = "admin-photo-body";
                        const pTitle = doc.createElement("h4");
                        pTitle.className = "admin-photo-title";
                        pTitle.textContent = photo.portfolio_title || "Untitled Photograph";
                        const pSummary = doc.createElement("p");
                        pSummary.className = "admin-photo-summary";
                        pSummary.textContent = String(photo.style_summary || "").trim() || "No style description.";
                        bodyEl.appendChild(pTitle);
                        bodyEl.appendChild(pSummary);

                        photoCard.appendChild(thumbBtn);
                        photoCard.appendChild(bodyEl);
                        grid.appendChild(photoCard);
                    }
                    portfolioBlock.appendChild(grid);
                }
                card.appendChild(portfolioBlock);

                const modBar = doc.createElement("div");
                modBar.className = "vendor-moderation-bar";
                const actionRow = doc.createElement("div");
                actionRow.className = "moderation-actions-row";

                const isBusy = Boolean(state.moderatingVendorId);
                const canApprove = (safeStatus === "pending" || safeStatus === "rejected") && vendor.is_active !== false;
                const canReject = safeStatus === "pending" || safeStatus === "approved";

                if (safeStatus !== "approved") {
                    const approveBtn = doc.createElement("button");
                    approveBtn.type = "button";
                    approveBtn.className = "btn btn-approve";
                    approveBtn.textContent = "Approve Vendor";
                    approveBtn.disabled = isBusy || !canApprove;
                    approveBtn.addEventListener("click", () => {
                        requestModerationConfirmation(vendor.id, "approved");
                    });
                    actionRow.appendChild(approveBtn);
                }

                if (canReject) {
                    const rejectBtn = doc.createElement("button");
                    rejectBtn.type = "button";
                    rejectBtn.className = "btn btn-reject";
                    rejectBtn.textContent = "Reject Vendor";
                    rejectBtn.disabled = isBusy;
                    rejectBtn.addEventListener("click", () => {
                        requestModerationConfirmation(vendor.id, "rejected");
                    });
                    actionRow.appendChild(rejectBtn);
                }

                if (vendor.is_active === false && safeStatus !== "approved") {
                    const note = doc.createElement("p");
                    note.className = "moderation-inactive-note";
                    note.textContent = "Inactive vendors cannot be approved.";
                    actionRow.appendChild(note);
                }

                modBar.appendChild(actionRow);

                if (state.confirming && state.confirming.vendorId === vendor.id) {
                    const target = state.confirming.targetStatus;
                    const confirmBox = doc.createElement("div");
                    confirmBox.className = `moderation-confirm-box${target === "rejected" ? " is-reject" : ""}`;
                    confirmBox.setAttribute("role", "alertdialog");

                    const confirmMsg = doc.createElement("p");
                    confirmMsg.className = "moderation-confirm-text";
                    confirmMsg.textContent =
                        target === "approved"
                            ? `Approve "${vendor.business_name}" and publish their active portfolio to public Occasia discovery?`
                            : `Reject "${vendor.business_name}" and immediately remove them from public Occasia discovery?`;

                    const confirmBtns = doc.createElement("div");
                    confirmBtns.className = "moderation-confirm-btns";

                    const isThisBusy = state.moderatingVendorId === vendor.id;
                    const confirmActionBtn = doc.createElement("button");
                    confirmActionBtn.type = "button";
                    confirmActionBtn.className = target === "approved" ? "btn btn-approve" : "btn btn-reject";
                    confirmActionBtn.textContent = isThisBusy
                        ? "Updating..."
                        : target === "approved"
                        ? "Confirm Approve"
                        : "Confirm Reject";
                    confirmActionBtn.disabled = isBusy;
                    confirmActionBtn.addEventListener("click", () => {
                        submitModeration(vendor.id, target);
                    });

                    const cancelBtn = doc.createElement("button");
                    cancelBtn.type = "button";
                    cancelBtn.className = "btn btn-ghost";
                    cancelBtn.textContent = "Cancel";
                    cancelBtn.disabled = isBusy;
                    cancelBtn.addEventListener("click", () => {
                        cancelModerationConfirmation();
                    });

                    confirmBtns.appendChild(confirmActionBtn);
                    confirmBtns.appendChild(cancelBtn);
                    confirmBox.appendChild(confirmMsg);
                    confirmBox.appendChild(confirmBtns);
                    modBar.appendChild(confirmBox);
                }

                card.appendChild(modBar);
                listEl.appendChild(card);
            }
        }

        function requestModerationConfirmation(vendorId, targetStatus) {
            if (state.moderatingVendorId) return;
            state.confirming = { vendorId, targetStatus };
            renderVendorList();
        }

        function cancelModerationConfirmation() {
            if (state.moderatingVendorId) return;
            state.confirming = null;
            renderVendorList();
        }

        async function attemptAdminRefresh() {
            if (!getCookieValue(CSRF_COOKIE_NAME, doc ? doc.cookie : "")) {
                return { ok: false, payload: null };
            }
            const { response, payload } = await requestAdminJson(
                "/api/admin/refresh",
                { method: "POST", includeCsrf: true },
                getCallContext()
            );
            return {
                ok: Boolean(response.ok && payload && payload.admin && payload.admin.role === "admin"),
                payload,
            };
        }

        async function checkAdminSession() {
            setVisible("admin-loading", true);
            setVisible("admin-login-section", false);
            setVisible("admin-workspace", false);
            try {
                const { response, payload } = await requestAdminJson(
                    "/api/admin/me",
                    { method: "GET" },
                    getCallContext()
                );
                if (response.ok && payload && payload.admin && payload.admin.role === "admin") {
                    showWorkspaceView(payload.admin);
                    return { authenticated: true, admin: payload.admin };
                }
                if (response.status === 401) {
                    const refreshed = await attemptAdminRefresh();
                    if (refreshed.ok) {
                        showWorkspaceView(refreshed.payload.admin);
                        return { authenticated: true, admin: refreshed.payload.admin, refreshed: true };
                    }
                    showLoginView();
                    return { authenticated: false, admin: null };
                }
                if (response.status === 403) {
                    showLoginView(
                        (payload && payload.message) || "Administrator access is required for this portal.",
                        "error"
                    );
                    return { authenticated: false, admin: null };
                }
                showLoginView();
            } catch {
                showLoginView(
                    "Unable to reach the Occasia server right now. Please try again in a moment.",
                    "error"
                );
            }
            return { authenticated: false, admin: null };
        }

        async function loadVendors() {
            if (state.isLoadingVendors) return { ok: false };
            state.isLoadingVendors = true;
            const refreshBtn = getEl("admin-refresh-btn");
            if (refreshBtn) {
                refreshBtn.disabled = true;
                refreshBtn.textContent = "Refreshing...";
            }
            setVisible("admin-list-loading", true);
            setVisible("admin-empty-state", false);
            setVisible("admin-vendor-list", false);

            const params = new URLSearchParams({
                approval_status: state.filterStatus,
                limit: String(state.limit),
                offset: String(state.offset),
            });

            try {
                let { response, payload } = await requestAdminJson(
                    `/api/admin/vendors?${params.toString()}`,
                    { method: "GET" },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptAdminRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestAdminJson(
                            `/api/admin/vendors?${params.toString()}`,
                            { method: "GET" },
                            getCallContext()
                        ));
                    } else {
                        showLoginView("Your administrator session expired. Please sign in again.", "error");
                        return { ok: false };
                    }
                }
                if (response.status === 403) {
                    showLoginView(
                        (payload && payload.message) || "Administrator permissions are required.",
                        "error"
                    );
                    return { ok: false };
                }
                if (!response.ok || !payload) {
                    setVisible("admin-list-loading", false);
                    showBanner(
                        "admin-feedback",
                        (payload && payload.message) || "Unable to load vendor moderation queue.",
                        "error"
                    );
                    renderVendorList();
                    return { ok: false };
                }

                state.vendors = Array.isArray(payload.vendors) ? payload.vendors : [];
                state.hasMore = Boolean(payload.has_more);
                state.confirming = null;
                renderVendorList();
                return { ok: true, vendors: state.vendors, has_more: state.hasMore };
            } catch {
                setVisible("admin-list-loading", false);
                showBanner(
                    "admin-feedback",
                    "Unable to reach the server to fetch vendor applications.",
                    "error"
                );
                renderVendorList();
                return { ok: false };
            } finally {
                state.isLoadingVendors = false;
                if (refreshBtn) {
                    refreshBtn.disabled = false;
                    refreshBtn.textContent = "Refresh Queue";
                }
                updatePaginationUi();
            }
        }

        async function handleAdminLogin(event) {
            if (event && typeof event.preventDefault === "function") {
                event.preventDefault();
            }
            if (state.isLoggingIn) return { ok: false };
            clearBanner("admin-login-feedback");

            const emailVal = getEl("admin-login-email")?.value;
            const passwordVal = getEl("admin-login-password")?.value;
            const validation = validateAdminLoginValues({ email: emailVal, password: passwordVal });
            if (validation.error) {
                showBanner("admin-login-feedback", validation.error, "error");
                return { ok: false, error: validation.error };
            }

            state.isLoggingIn = true;
            const btn = getEl("admin-login-btn");
            if (btn) {
                btn.disabled = true;
                btn.textContent = "Signing In...";
            }

            try {
                const { response, payload } = await requestAdminJson(
                    "/api/admin/login",
                    { method: "POST", body: validation.payload },
                    getCallContext()
                );
                if (!response.ok || !payload || !payload.admin || payload.admin.role !== "admin") {
                    const errMsg =
                        (payload && payload.message) ||
                        "Administrator sign-in failed. Please verify your credentials.";
                    showBanner("admin-login-feedback", errMsg, "error");
                    return { ok: false, error: errMsg };
                }

                const pwInput = getEl("admin-login-password");
                if (pwInput) pwInput.value = "";

                state.filterStatus = "pending";
                state.offset = 0;
                state.enquiryFilterStatus = "all";
                state.enquiryOffset = 0;
                showWorkspaceView(payload.admin);
                await Promise.all([loadVendors(), loadAdminEnquiries()]);
                return { ok: true, admin: payload.admin };
            } catch {
                const errMsg = "Unable to reach the Occasia server right now. Please try again.";
                showBanner("admin-login-feedback", errMsg, "error");
                return { ok: false, error: errMsg };
            } finally {
                state.isLoggingIn = false;
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = "Sign In to Moderation Portal";
                }
            }
        }

        async function submitModeration(vendorId, targetStatus) {
            if (!vendorId || state.moderatingVendorId) return { ok: false };
            if (targetStatus !== "approved" && targetStatus !== "rejected") return { ok: false };
            clearBanner("admin-feedback");

            state.moderatingVendorId = vendorId;
            renderVendorList();

            try {
                let { response, payload } = await requestAdminJson(
                    `/api/admin/vendors/${encodeURIComponent(vendorId)}/approval`,
                    {
                        method: "PATCH",
                        body: { approval_status: targetStatus },
                        includeCsrf: true,
                    },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptAdminRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestAdminJson(
                            `/api/admin/vendors/${encodeURIComponent(vendorId)}/approval`,
                            {
                                method: "PATCH",
                                body: { approval_status: targetStatus },
                                includeCsrf: true,
                            },
                            getCallContext()
                        ));
                    } else {
                        showLoginView("Your administrator session expired. Please sign in again.", "error");
                        return { ok: false };
                    }
                }
                if (response.status === 403 && payload && payload.code === "forbidden") {
                    showLoginView(payload.message || "Administrator permissions required.", "error");
                    return { ok: false };
                }
                if (!response.ok || !payload || !payload.vendor) {
                    const errMsg =
                        (payload && payload.message) ||
                        "Unable to update vendor approval status right now.";
                    showBanner("admin-feedback", errMsg, "error");
                    return { ok: false, error: errMsg };
                }

                state.confirming = null;
                state.moderatingVendorId = null;
                if (state.vendors.length === 1 && state.offset > 0 && state.filterStatus !== "all") {
                    state.offset = Math.max(0, state.offset - state.limit);
                }
                await loadVendors();

                const indexNote = payload.index_refreshed
                    ? " Public AI discovery index updated immediately."
                    : "";
                showBanner(
                    "admin-feedback",
                    `${payload.vendor.business_name} marked as ${payload.vendor.approval_status}.${indexNote}`,
                    "success"
                );
                return { ok: true, vendor: payload.vendor };
            } catch {
                showBanner(
                    "admin-feedback",
                    "Network error while saving moderation decision.",
                    "error"
                );
                return { ok: false };
            } finally {
                state.moderatingVendorId = null;
                renderVendorList();
            }
        }

        async function handleAdminLogout() {
            if (state.isLoggingOut) return { ok: false };
            state.isLoggingOut = true;
            const btn = getEl("admin-logout-btn");
            if (btn) {
                btn.disabled = true;
                btn.textContent = "Signing Out...";
            }
            try {
                const { response, payload } = await requestAdminJson(
                    "/api/admin/logout",
                    { method: "POST", includeCsrf: true },
                    getCallContext()
                );
                if (!response.ok) {
                    showBanner(
                        "admin-feedback",
                        (payload && payload.message) || "Unable to sign out right now.",
                        "error"
                    );
                    return { ok: false };
                }
                showLoginView("Signed out of the administrator portal.", "info");
                return { ok: true };
            } catch {
                showBanner("admin-feedback", "Unable to reach the server to sign out.", "error");
                return { ok: false };
            } finally {
                state.isLoggingOut = false;
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = "Sign Out";
                }
            }
        }

        async function setFilterStatus(status) {
            const clean = String(status || "").trim().toLowerCase();
            if (!VALID_FILTER_STATUSES.has(clean)) return { ok: false };
            state.filterStatus = clean;
            state.offset = 0;
            state.confirming = null;
            clearBanner("admin-feedback");
            return loadVendors();
        }

        async function goToPreviousPage() {
            if (state.offset <= 0 || state.isLoadingVendors) return { ok: false };
            state.offset = Math.max(0, state.offset - state.limit);
            return loadVendors();
        }

        async function goToNextPage() {
            if (!state.hasMore || state.isLoadingVendors) return { ok: false };
            state.offset += state.limit;
            return loadVendors();
        }

        function updateNewEnquiryBadges() {
            const safeCount = Math.max(0, Number(state.enquiryNewCount) || 0);
            const hasNew = safeCount > 0;
            const headerBadge = getEl("admin-header-new-enquiries-badge");
            if (headerBadge) {
                headerBadge.textContent = `${safeCount} New ${safeCount === 1 ? "Enquiry" : "Enquiries"}`;
                if (headerBadge.classList && typeof headerBadge.classList.toggle === "function") {
                    headerBadge.classList.toggle("has-new", hasNew);
                }
            }
            const sectionBadge = getEl("admin-enquiries-new-badge");
            if (sectionBadge) {
                sectionBadge.textContent = `${safeCount} New`;
                if (sectionBadge.classList && typeof sectionBadge.classList.toggle === "function") {
                    sectionBadge.classList.toggle("has-new", hasNew);
                }
            }
        }

        function updateEnquiryFilterTabsUi() {
            for (const filterKey of VALID_ENQUIRY_FILTERS) {
                const tab = getEl(`enquiry-filter-tab-${filterKey}`);
                if (!tab) continue;
                const active = state.enquiryFilterStatus === filterKey;
                if (tab.classList && typeof tab.classList.toggle === "function") {
                    tab.classList.toggle("is-active", active);
                }
                if (typeof tab.setAttribute === "function") {
                    tab.setAttribute("aria-selected", active ? "true" : "false");
                }
            }
        }

        function updateEnquiryPaginationUi() {
            const summaryEl = getEl("admin-enquiries-summary");
            const count = state.enquiries.length;
            if (summaryEl) {
                if (count === 0) {
                    summaryEl.textContent = "0 enquiries";
                } else {
                    const startNum = state.enquiryOffset + 1;
                    const endNum = state.enquiryOffset + count;
                    summaryEl.textContent = `Showing ${startNum}–${endNum}`;
                }
            }

            const hasPagination = state.enquiryOffset > 0 || state.enquiryHasMore;
            setVisible("admin-enquiries-pagination", count > 0 && hasPagination);

            const prevBtn = getEl("admin-enquiries-prev-btn");
            const nextBtn = getEl("admin-enquiries-next-btn");
            const pageEl = getEl("admin-enquiries-page-indicator");
            const currentPage = Math.floor(state.enquiryOffset / state.enquiryLimit) + 1;

            if (pageEl) pageEl.textContent = `Page ${currentPage}`;
            if (prevBtn) prevBtn.disabled = state.isLoadingEnquiries || state.enquiryOffset <= 0;
            if (nextBtn) nextBtn.disabled = state.isLoadingEnquiries || !state.enquiryHasMore;
        }

        function createEnquiryContactElement(rawEmail) {
            const cleanEmail = String(rawEmail || "").trim();
            if (!cleanEmail) return null;
            if (isSafeContactEmail(cleanEmail)) {
                const link = doc.createElement("a");
                link.className = "overview-link";
                link.href = `mailto:${cleanEmail}`;
                link.textContent = cleanEmail;
                return link;
            }
            const span = doc.createElement("span");
            span.textContent = cleanEmail;
            return span;
        }

        function createEnquiryPhoneField(rawPhone) {
            const wrap = doc.createElement("div");
            const label = doc.createElement("span");
            label.className = "overview-label";
            label.textContent = "Customer Phone";
            wrap.appendChild(label);

            const cleanPhone = String(rawPhone || "").trim();
            if (!cleanPhone) {
                const emptyP = doc.createElement("p");
                emptyP.className = "overview-value is-empty";
                emptyP.textContent = "Not provided.";
                wrap.appendChild(emptyP);
                return wrap;
            }
            if (isSafePhoneValue(cleanPhone)) {
                const link = doc.createElement("a");
                link.className = "overview-link";
                link.href = `tel:${cleanPhone.replace(/\s+/g, "")}`;
                link.textContent = cleanPhone;
                wrap.appendChild(link);
            } else {
                const p = doc.createElement("p");
                p.className = "overview-value";
                p.textContent = cleanPhone;
                wrap.appendChild(p);
            }
            return wrap;
        }

        function renderEnquiriesList() {
            updateNewEnquiryBadges();
            updateEnquiryFilterTabsUi();
            updateEnquiryPaginationUi();
            setVisible("admin-enquiries-loading", false);

            const hasEnquiries = state.enquiries.length > 0;
            setVisible("admin-enquiries-empty", !hasEnquiries);
            setVisible("admin-enquiries-list", hasEnquiries);

            if (!hasEnquiries) {
                const emptyTitle = getEl("admin-enquiries-empty-title");
                const emptyDesc = getEl("admin-enquiries-empty-desc");
                const copyMap = {
                    all: [
                        "No Customer Enquiries Yet",
                        "Customer enquiries submitted on Occasia will appear here for monitoring.",
                    ],
                    new: [
                        "No New Enquiries",
                        "All incoming customer enquiries have been reviewed.",
                    ],
                    read: [
                        "No Read Enquiries",
                        "No enquiries are currently marked as read.",
                    ],
                    replied: [
                        "No Replied Enquiries",
                        "No enquiries are currently marked as replied.",
                    ],
                    archived: [
                        "No Archived Enquiries",
                        "No enquiries have been archived yet.",
                    ],
                };
                const [titleText, descText] = copyMap[state.enquiryFilterStatus] || copyMap.all;
                if (emptyTitle) emptyTitle.textContent = titleText;
                if (emptyDesc) emptyDesc.textContent = descText;
                const listEl = getEl("admin-enquiries-list");
                if (listEl) listEl.innerHTML = "";
                return;
            }

            const listEl = getEl("admin-enquiries-list");
            if (!listEl || !doc || typeof doc.createElement !== "function") return;
            listEl.innerHTML = "";

            for (const enquiry of state.enquiries) {
                const rawStatus = String(enquiry.status || "new").trim().toLowerCase();
                const safeStatus = ENQUIRY_STATUS_LABELS[rawStatus] ? rawStatus : "new";

                const card = doc.createElement("article");
                card.className = safeStatus === "new" ? "admin-enquiry-card is-new" : "admin-enquiry-card";
                if (typeof card.setAttribute === "function" && enquiry.id) {
                    card.setAttribute("data-enquiry-id", String(enquiry.id));
                }

                // Header row
                const topRow = doc.createElement("div");
                topRow.className = "admin-enquiry-top";

                const customerBlock = doc.createElement("div");
                const nameEl = doc.createElement("h3");
                nameEl.className = "admin-enquiry-customer-name";
                nameEl.textContent = enquiry.customer_name || "Customer Enquiry";
                customerBlock.appendChild(nameEl);

                const contactRow = doc.createElement("div");
                contactRow.className = "admin-enquiry-contact-row";
                const emailNode = createEnquiryContactElement(enquiry.customer_email);
                if (emailNode) {
                    contactRow.appendChild(emailNode);
                }
                if (contactRow.children.length > 0) {
                    customerBlock.appendChild(contactRow);
                }

                const topMeta = doc.createElement("div");
                topMeta.className = "admin-enquiry-top-meta";

                const statusPill = doc.createElement("span");
                statusPill.className = `admin-enquiry-status-pill status-${safeStatus}`;
                statusPill.textContent = ENQUIRY_STATUS_LABELS[safeStatus];
                topMeta.appendChild(statusPill);

                const submittedText = formatEnquiryDate(enquiry.created_at);
                if (submittedText) {
                    const dateEl = doc.createElement("span");
                    dateEl.className = "admin-enquiry-date";
                    dateEl.textContent = `Submitted ${submittedText}`;
                    topMeta.appendChild(dateEl);
                }

                topRow.appendChild(customerBlock);
                topRow.appendChild(topMeta);
                card.appendChild(topRow);

                // Context grid: vendor details, phone, event date, optional portfolio title
                const contextGrid = doc.createElement("div");
                contextGrid.className = "admin-enquiry-context-grid";

                const vendorDisplay = [
                    enquiry.vendor_name || "Unknown Vendor",
                    enquiry.vendor_category || "",
                    enquiry.vendor_city || "",
                ]
                    .filter(Boolean)
                    .join(" · ");
                contextGrid.appendChild(createDetailField("Vendor", vendorDisplay, "Unknown Vendor"));
                contextGrid.appendChild(createEnquiryPhoneField(enquiry.customer_phone));
                contextGrid.appendChild(
                    createDetailField(
                        "Event Date",
                        enquiry.event_date ? formatEnquiryDate(enquiry.event_date, { dateOnly: true }) : "",
                        "Not specified."
                    )
                );
                if (enquiry.portfolio_title || enquiry.portfolio_image_id) {
                    contextGrid.appendChild(
                        createDetailField(
                            "Portfolio Photo",
                            enquiry.portfolio_title || "Referenced portfolio photograph",
                            "General enquiry.",
                            true
                        )
                    );
                }
                card.appendChild(contextGrid);

                // Customer message
                const msgBox = doc.createElement("div");
                msgBox.className = "admin-enquiry-message-box";
                const msgText = doc.createElement("p");
                msgText.className = "admin-enquiry-message-text";
                msgText.textContent = enquiry.message || "";
                msgBox.appendChild(msgText);
                card.appendChild(msgBox);

                // Status actions
                const actionsRow = doc.createElement("div");
                actionsRow.className = "admin-enquiry-actions-row";

                const actionLabel = doc.createElement("span");
                actionLabel.className = "overview-label";
                actionLabel.textContent = "Enquiry Status";
                actionsRow.appendChild(actionLabel);

                const btnGroup = doc.createElement("div");
                btnGroup.className = "admin-enquiry-status-buttons";
                const isUpdatingCard = state.updatingEnquiryId === enquiry.id;

                for (const targetStatus of VALID_ENQUIRY_STATUSES) {
                    const isCurrent = safeStatus === targetStatus;
                    const btn = doc.createElement("button");
                    btn.type = "button";
                    btn.className = isCurrent
                        ? "admin-enquiry-status-btn is-current"
                        : "admin-enquiry-status-btn";
                    if (typeof btn.setAttribute === "function") {
                        btn.setAttribute("data-enquiry-status-btn", targetStatus);
                        btn.setAttribute("aria-pressed", isCurrent ? "true" : "false");
                    }
                    const isTargetPending =
                        isUpdatingCard && state.pendingEnquiryTargetStatus === targetStatus;
                    btn.textContent = isTargetPending
                        ? "Updating..."
                        : ENQUIRY_STATUS_LABELS[targetStatus];
                    btn.disabled = isCurrent || isUpdatingCard;
                    btn.addEventListener("click", () => {
                        updateAdminEnquiryStatus(enquiry.id, targetStatus);
                    });
                    btnGroup.appendChild(btn);
                }

                actionsRow.appendChild(btnGroup);
                card.appendChild(actionsRow);
                listEl.appendChild(card);
            }
        }

        async function loadAdminEnquiries({ silent = false } = {}) {
            if (state.isLoadingEnquiries) {
                return { ok: false, skipped: true };
            }
            state.isLoadingEnquiries = true;

            const refreshBtn = getEl("admin-enquiries-refresh-btn");
            if (refreshBtn && !silent) {
                refreshBtn.disabled = true;
                refreshBtn.textContent = "Refreshing...";
            }
            if (!silent && !state.enquiries.length) {
                setVisible("admin-enquiries-loading", true);
                setVisible("admin-enquiries-empty", false);
                setVisible("admin-enquiries-list", false);
            }

            const params = new URLSearchParams({
                status: state.enquiryFilterStatus,
                limit: String(state.enquiryLimit),
                offset: String(state.enquiryOffset),
            });

            try {
                let { response, payload } = await requestAdminJson(
                    `/api/admin/enquiries?${params.toString()}`,
                    { method: "GET" },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptAdminRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestAdminJson(
                            `/api/admin/enquiries?${params.toString()}`,
                            { method: "GET" },
                            getCallContext()
                        ));
                    } else {
                        showLoginView("Your administrator session expired. Please sign in again.", "error");
                        return { ok: false };
                    }
                }
                if (response.status === 403) {
                    showLoginView(
                        (payload && payload.message) || "Administrator permissions are required.",
                        "error"
                    );
                    return { ok: false };
                }
                if (!response.ok || !payload || !Array.isArray(payload.enquiries)) {
                    setVisible("admin-enquiries-loading", false);
                    if (!silent) {
                        showBanner(
                            "admin-enquiries-feedback",
                            (payload && payload.message) || "Unable to load customer enquiries right now.",
                            "error"
                        );
                    }
                    renderEnquiriesList();
                    return { ok: false };
                }

                state.enquiries = payload.enquiries;
                state.enquiryHasMore = Boolean(payload.has_more);
                if (typeof payload.new_count === "number") {
                    state.enquiryNewCount = Math.max(0, payload.new_count);
                }
                if (!silent) {
                    clearBanner("admin-enquiries-feedback");
                }
                renderEnquiriesList();
                return {
                    ok: true,
                    enquiries: state.enquiries,
                    new_count: state.enquiryNewCount,
                    has_more: state.enquiryHasMore,
                };
            } catch {
                setVisible("admin-enquiries-loading", false);
                if (!silent) {
                    showBanner(
                        "admin-enquiries-feedback",
                        "Unable to reach the server to fetch customer enquiries.",
                        "error"
                    );
                }
                renderEnquiriesList();
                return { ok: false };
            } finally {
                state.isLoadingEnquiries = false;
                if (refreshBtn && !silent) {
                    refreshBtn.disabled = false;
                    refreshBtn.textContent = "Refresh Enquiries";
                }
                updateEnquiryPaginationUi();
            }
        }

        async function updateAdminEnquiryStatus(enquiryId, targetStatus) {
            const cleanStatus = String(targetStatus || "").trim().toLowerCase();
            if (!enquiryId || !ENQUIRY_STATUS_LABELS[cleanStatus] || state.updatingEnquiryId) {
                return { ok: false };
            }

            const existing = state.enquiries.find((e) => e && e.id === enquiryId);
            if (existing && String(existing.status || "").trim().toLowerCase() === cleanStatus) {
                return { ok: true, unchanged: true, enquiry: existing };
            }

            clearBanner("admin-enquiries-feedback");
            state.updatingEnquiryId = enquiryId;
            state.pendingEnquiryTargetStatus = cleanStatus;
            renderEnquiriesList();

            try {
                let { response, payload } = await requestAdminJson(
                    `/api/admin/enquiries/${encodeURIComponent(enquiryId)}`,
                    {
                        method: "PATCH",
                        body: { status: cleanStatus },
                        includeCsrf: true,
                    },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptAdminRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestAdminJson(
                            `/api/admin/enquiries/${encodeURIComponent(enquiryId)}`,
                            {
                                method: "PATCH",
                                body: { status: cleanStatus },
                                includeCsrf: true,
                            },
                            getCallContext()
                        ));
                    } else {
                        showLoginView("Your administrator session expired. Please sign in again.", "error");
                        return { ok: false };
                    }
                }
                if (response.status === 403 && payload && payload.code === "forbidden") {
                    showLoginView(payload.message || "Administrator permissions are required.", "error");
                    return { ok: false };
                }
                if (!response.ok || !payload || !payload.enquiry) {
                    const errMsg =
                        (payload && payload.message) ||
                        "Unable to update enquiry status right now.";
                    showBanner("admin-enquiries-feedback", errMsg, "error");
                    return { ok: false, error: errMsg };
                }

                const updated = payload.enquiry;
                if (typeof payload.new_count === "number") {
                    state.enquiryNewCount = Math.max(0, payload.new_count);
                }

                if (
                    state.enquiryFilterStatus !== "all" &&
                    String(updated.status || "").trim().toLowerCase() !== state.enquiryFilterStatus
                ) {
                    state.enquiries = state.enquiries.filter((e) => e && e.id !== enquiryId);
                } else {
                    state.enquiries = state.enquiries.map((e) =>
                        e && e.id === enquiryId ? updated : e
                    );
                }

                showBanner(
                    "admin-enquiries-feedback",
                    `Enquiry for ${updated.customer_name || "customer"} marked as ${ENQUIRY_STATUS_LABELS[cleanStatus]}.`,
                    "success"
                );
                return { ok: true, enquiry: updated, new_count: state.enquiryNewCount };
            } catch {
                showBanner(
                    "admin-enquiries-feedback",
                    "Network error while updating enquiry status.",
                    "error"
                );
                return { ok: false };
            } finally {
                state.updatingEnquiryId = null;
                state.pendingEnquiryTargetStatus = null;
                renderEnquiriesList();
            }
        }

        async function setEnquiryFilterStatus(filterStatus) {
            const clean = String(filterStatus || "").trim().toLowerCase();
            if (!VALID_ENQUIRY_FILTERS.has(clean)) return { ok: false };
            state.enquiryFilterStatus = clean;
            state.enquiryOffset = 0;
            clearBanner("admin-enquiries-feedback");
            return loadAdminEnquiries();
        }

        async function goToPreviousEnquiryPage() {
            if (state.enquiryOffset <= 0 || state.isLoadingEnquiries) return { ok: false };
            state.enquiryOffset = Math.max(0, state.enquiryOffset - state.enquiryLimit);
            return loadAdminEnquiries();
        }

        async function goToNextEnquiryPage() {
            if (!state.enquiryHasMore || state.isLoadingEnquiries) return { ok: false };
            state.enquiryOffset += state.enquiryLimit;
            return loadAdminEnquiries();
        }

        function pollEnquiriesTick() {
            if (!state.admin || state.isLoadingEnquiries || state.updatingEnquiryId) {
                return false;
            }
            if (doc && doc.visibilityState === "hidden") {
                return false;
            }
            return loadAdminEnquiries({ silent: true });
        }

        function startEnquiryPolling() {
            if (!state.admin || deps.disablePolling) return false;
            stopEnquiryPolling();
            if (typeof setIntervalFn !== "function") return false;
            const timerId = setIntervalFn(() => pollEnquiriesTick(), pollIntervalMs);
            if (timerId && typeof timerId.unref === "function") {
                timerId.unref();
            }
            state.enquiryPollTimerId = timerId;
            return true;
        }

        function stopEnquiryPolling() {
            if (state.enquiryPollTimerId !== null && typeof clearIntervalFn === "function") {
                clearIntervalFn(state.enquiryPollTimerId);
            }
            state.enquiryPollTimerId = null;
        }

        function bindEvents() {
            if (!doc) return;
            const loginForm = getEl("admin-login-form");
            if (loginForm) loginForm.addEventListener("submit", handleAdminLogin);

            const logoutBtn = getEl("admin-logout-btn");
            if (logoutBtn) logoutBtn.addEventListener("click", handleAdminLogout);

            const refreshBtn = getEl("admin-refresh-btn");
            if (refreshBtn) refreshBtn.addEventListener("click", () => loadVendors());

            for (const status of VALID_FILTER_STATUSES) {
                const tab = getEl(`filter-tab-${status}`);
                if (tab) {
                    tab.addEventListener("click", () => setFilterStatus(status));
                }
            }

            const prevBtn = getEl("admin-prev-btn");
            if (prevBtn) prevBtn.addEventListener("click", goToPreviousPage);

            const nextBtn = getEl("admin-next-btn");
            if (nextBtn) nextBtn.addEventListener("click", goToNextPage);

            const headerNewEnqBadge = getEl("admin-header-new-enquiries-badge");
            if (headerNewEnqBadge) {
                headerNewEnqBadge.addEventListener("click", () => {
                    setEnquiryFilterStatus("new");
                });
            }

            const refreshEnquiriesBtn = getEl("admin-enquiries-refresh-btn");
            if (refreshEnquiriesBtn) {
                refreshEnquiriesBtn.addEventListener("click", () => loadAdminEnquiries());
            }

            for (const filterKey of VALID_ENQUIRY_FILTERS) {
                const tab = getEl(`enquiry-filter-tab-${filterKey}`);
                if (tab) {
                    tab.addEventListener("click", () => setEnquiryFilterStatus(filterKey));
                }
            }

            const enqPrevBtn = getEl("admin-enquiries-prev-btn");
            if (enqPrevBtn) enqPrevBtn.addEventListener("click", goToPreviousEnquiryPage);

            const enqNextBtn = getEl("admin-enquiries-next-btn");
            if (enqNextBtn) enqNextBtn.addEventListener("click", goToNextEnquiryPage);

            if (globalObj && typeof globalObj.addEventListener === "function") {
                globalObj.addEventListener("beforeunload", stopEnquiryPolling);
                globalObj.addEventListener("pagehide", stopEnquiryPolling);
            }

            const previewClose = getEl("admin-preview-close");
            const previewBackdrop = getEl("admin-preview-backdrop");
            if (previewClose) previewClose.addEventListener("click", closePreviewModal);
            if (previewBackdrop) previewBackdrop.addEventListener("click", closePreviewModal);

            if (typeof doc.addEventListener === "function") {
                doc.addEventListener("keydown", (e) => {
                    const modal = getEl("admin-preview-modal");
                    if (e.key === "Escape" && modal && !modal.hidden) {
                        closePreviewModal();
                    }
                });
            }
        }

        return {
            state,
            showLoginView,
            showWorkspaceView,
            checkAdminSession,
            loadVendors,
            handleAdminLogin,
            handleAdminLogout,
            setFilterStatus,
            goToPreviousPage,
            goToNextPage,
            requestModerationConfirmation,
            cancelModerationConfirmation,
            submitModeration,
            loadAdminEnquiries,
            updateAdminEnquiryStatus,
            setEnquiryFilterStatus,
            goToPreviousEnquiryPage,
            goToNextEnquiryPage,
            pollEnquiriesTick,
            startEnquiryPolling,
            stopEnquiryPolling,
            openPreviewModal,
            closePreviewModal,
            bindEvents,
        };
    }

    if (typeof document !== "undefined") {
        document.addEventListener("DOMContentLoaded", async () => {
            const controller = createAdminController();
            controller.bindEvents();
            const session = await controller.checkAdminSession();
            if (session && session.authenticated) {
                await Promise.all([
                    controller.loadVendors(),
                    controller.loadAdminEnquiries(),
                ]);
            }
        });
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            CSRF_COOKIE_NAME,
            DEFAULT_PAGE_LIMIT,
            DEFAULT_ENQUIRY_LIMIT,
            ENQUIRY_POLL_INTERVAL_MS,
            VALID_FILTER_STATUSES,
            VALID_ENQUIRY_STATUSES,
            VALID_ENQUIRY_FILTERS,
            getApiBaseUrl,
            buildBackendUrl,
            getCookieValue,
            buildAdminRequestInit,
            safeHttpUrl,
            isSafeContactEmail,
            isSafePhoneValue,
            formatEnquiryDate,
            validateAdminLoginValues,
            createAdminController,
        };
    }
})();
