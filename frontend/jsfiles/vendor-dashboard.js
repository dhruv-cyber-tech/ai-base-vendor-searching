(() => {
    "use strict";

    const CSRF_COOKIE_NAME = "occasia_csrf_token";
    const MAX_PORTFOLIO_FILE_BYTES = 4 * 1024 * 1024; // 4 MB limit
    const DEFAULT_MAX_PORTFOLIO_IMAGES = 15;
    const DEFAULT_ENQUIRY_FETCH_LIMIT = 100;
    const ENQUIRY_STATUSES = ["new", "read", "replied", "archived"];
    const ENQUIRY_STATUS_LABELS = {
        new: "New",
        read: "Read",
        replied: "Replied",
        archived: "Archived",
    };
    const ENQUIRY_FILTER_OPTIONS = ["all", ...ENQUIRY_STATUSES];
    const ALLOWED_IMAGE_MIME_TYPES = new Set([
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
    ]);
    const ALLOWED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];
    const CANONICAL_CATEGORY_OPTIONS = [
        { slug: "wedding-decoration", name: "Wedding Decoration" },
        { slug: "photography", name: "Photography" },
        { slug: "bridal-makeup", name: "Bridal Makeup" },
        { slug: "venues-estates", name: "Venues & Estates" },
        { slug: "catering", name: "Catering" },
        { slug: "live-entertainment", name: "Live Entertainment" },
        { slug: "event-decor", name: "Event & Party Decor" },
    ];
    const CANONICAL_CATEGORY_SLUGS = new Set(
        CANONICAL_CATEGORY_OPTIONS.map((c) => c.slug)
    );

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

    function isFormDataBody(body) {
        if (!body || typeof body !== "object") return false;
        if (typeof FormData !== "undefined" && body instanceof FormData) return true;
        return typeof body.append === "function" && body.constructor && body.constructor.name === "FormData";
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
            if (isFormDataBody(body)) {
                init.body = body;
            } else {
                headers["Content-Type"] = "application/json";
                init.body = JSON.stringify(body);
            }
        }
        return init;
    }

    function derivePortfolioTitle(filename) {
        const stem = String(filename || "")
            .replace(/\.[^/.]+$/, "")
            .replace(/[_-]+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
        if (stem.length >= 2) {
            return stem.slice(0, 120);
        }
        return "Portfolio Photograph";
    }

    function formatFileSize(bytes) {
        const num = Number(bytes) || 0;
        if (num >= 1024 * 1024) {
            return `${(num / (1024 * 1024)).toFixed(2)} MB`;
        }
        return `${Math.max(1, Math.round(num / 1024))} KB`;
    }

    function validatePortfolioFile(file) {
        if (!file) {
            return { error: "Please choose an image file to upload." };
        }
        const name = String(file.name || "");
        const dotIdx = name.lastIndexOf(".");
        const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : "";
        const mime = String(file.type || "").toLowerCase();

        if (mime && !ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
            return { error: "Unsupported format. Please select a JPEG, PNG, or WebP photograph." };
        }
        if (!mime && !ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
            return { error: "Unsupported file extension. Allowed formats: JPEG, PNG, and WebP." };
        }
        if (ext && !ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
            return { error: "Unsupported file extension. Allowed formats: JPEG, PNG, and WebP." };
        }
        if (typeof file.size !== "number" || file.size <= 0) {
            return { error: "Selected image file is empty." };
        }
        if (file.size > MAX_PORTFOLIO_FILE_BYTES) {
            return { error: "File exceeds the 4 MB maximum size limit per image." };
        }
        return { valid: true };
    }

    function validatePortfolioQueueEntry(entry) {
        const fileCheck = validatePortfolioFile(entry && entry.file);
        if (fileCheck.error) return fileCheck;

        const cleanTitle = String((entry && entry.portfolio_title) || "").trim();
        if (cleanTitle.length < 2 || cleanTitle.length > 120) {
            return { error: "Portfolio title must be between 2 and 120 characters." };
        }

        const cleanSlug = String((entry && entry.category_slug) || "").trim().toLowerCase();
        if (!CANONICAL_CATEGORY_SLUGS.has(cleanSlug)) {
            return { error: "Please choose a supported Occasia service category." };
        }

        const cleanSummary = String((entry && entry.style_summary) || "").trim();
        if (cleanSummary.length > 500) {
            return { error: "Style description must be 500 characters or fewer." };
        }

        return {
            valid: true,
            cleanTitle,
            cleanSlug,
            cleanSummary,
        };
    }

    function validatePortfolioEditValues(values) {
        const cleanTitle = String((values && values.portfolio_title) || "").trim();
        if (cleanTitle.length < 2 || cleanTitle.length > 120) {
            return { error: "Portfolio title must be between 2 and 120 characters." };
        }

        const cleanSummary = String((values && values.style_summary) || "").trim();
        if (cleanSummary.length > 500) {
            return { error: "Style description must be 500 characters or fewer." };
        }

        return {
            payload: {
                portfolio_title: cleanTitle,
                style_summary: cleanSummary,
            },
        };
    }

    function normalizeEnquiryStatus(status) {
        const clean = String(status || "").trim().toLowerCase();
        return ENQUIRY_STATUSES.includes(clean) ? clean : null;
    }

    function computeEnquiryStatusCounts(enquiries) {
        const counts = {
            all: 0,
            new: 0,
            read: 0,
            replied: 0,
            archived: 0,
        };
        if (!Array.isArray(enquiries)) return counts;
        for (const item of enquiries) {
            if (!item || typeof item !== "object") continue;
            counts.all += 1;
            const normalized = normalizeEnquiryStatus(item.status) || "new";
            counts[normalized] += 1;
        }
        return counts;
    }

    function filterEnquiriesByStatus(enquiries, statusFilter = "all") {
        if (!Array.isArray(enquiries)) return [];
        const cleanFilter = String(statusFilter || "all").trim().toLowerCase();
        if (cleanFilter === "all" || !ENQUIRY_STATUSES.includes(cleanFilter)) {
            return enquiries.slice();
        }
        return enquiries.filter(
            (item) => item && (normalizeEnquiryStatus(item.status) || "new") === cleanFilter
        );
    }

    function formatEnquiryDate(rawValue, { dateOnly = false } = {}) {
        const text = String(rawValue || "").trim();
        if (!text) return "";
        if (dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(text)) {
            const parts = text.split("-").map((n) => Number(n));
            const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
            if (!Number.isNaN(dt.getTime())) {
                return dt.toLocaleDateString("en-IN", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    timeZone: "UTC",
                });
            }
        }
        const parsed = new Date(text);
        if (Number.isNaN(parsed.getTime())) {
            return text;
        }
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
    }

    function isSafeEmailAddress(email) {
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
        return Boolean(text && /^[0-9+\-().\s]{5,40}$/.test(text));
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
            portfolioItems: [],
            maxImages: DEFAULT_MAX_PORTFOLIO_IMAGES,
            uploadQueue: [],
            isLoadingPortfolio: false,
            isUploadingPortfolio: false,
            deletingId: null,
            pendingDeleteId: null,
            editingId: null,
            editTitle: "",
            editSummary: "",
            editError: "",
            updatingId: null,
            nextQueueSeq: 1,
            enquiries: [],
            enquiryStatusFilter: "all",
            enquiriesHasMore: false,
            isLoadingEnquiries: false,
            updatingEnquiryId: null,
            pendingEnquiryTargetStatus: null,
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
            updatePortfolioVisibilityNotice(vendor.approval_status);
            updatePortfolioQuotaBadge();

            setVisible("dashboard-loading", false);
            setVisible("dashboard-unauthenticated", false);
            setVisible("dashboard-content", true);
            setVisible("dashboard-logout-btn", true);
        }

        function revokeObjectUrl(url) {
            if (
                url &&
                globalObj &&
                globalObj.URL &&
                typeof globalObj.URL.revokeObjectURL === "function"
            ) {
                try {
                    globalObj.URL.revokeObjectURL(url);
                } catch {
                    // Ignore revoke errors
                }
            }
        }

        function showPortfolioFeedback(message, tone = "info") {
            const banner = getEl("portfolio-feedback");
            if (!banner) return;
            banner.textContent = message;
            banner.setAttribute("data-tone", tone);
            setVisible("portfolio-feedback", true);
        }

        function clearPortfolioFeedback() {
            const banner = getEl("portfolio-feedback");
            if (!banner) return;
            banner.textContent = "";
            banner.setAttribute("data-tone", "info");
            setVisible("portfolio-feedback", false);
        }

        function updatePortfolioVisibilityNotice(approvalStatus) {
            const notice = getEl("portfolio-visibility-notice");
            if (!notice) return;
            const status = String(
                approvalStatus || (state.vendor && state.vendor.approval_status) || "pending"
            ).toLowerCase();
            notice.className = "portfolio-visibility-notice";
            if (status === "approved") {
                notice.classList.add("is-approved");
                notice.textContent =
                    "Your vendor profile is approved. Active portfolio photographs below are eligible for public Occasia discovery and AI search.";
            } else if (status === "rejected") {
                notice.classList.add("is-rejected");
                notice.textContent =
                    "Your vendor profile is currently rejected and hidden from public Occasia discovery. You can still manage your private portfolio photographs here.";
            } else {
                notice.textContent =
                    "Your vendor profile is pending admin approval. You can upload, preview, and manage your portfolio photographs now, but they will not appear in public search until your profile is approved. Uploading images does not automatically approve your profile.";
            }
        }

        function updatePortfolioQuotaBadge() {
            const badge = getEl("portfolio-count-badge");
            const count = state.portfolioItems.length;
            const max = state.maxImages || DEFAULT_MAX_PORTFOLIO_IMAGES;
            if (badge) {
                badge.textContent = `${count} / ${max} Images`;
                badge.classList.toggle("is-full", count >= max);
            }
            const uploadBtn = getEl("upload-portfolio-btn");
            if (uploadBtn) {
                const hasUploadable = state.uploadQueue.some((e) => e.status !== "success");
                uploadBtn.disabled = state.isUploadingPortfolio || !hasUploadable || count >= max;
                uploadBtn.textContent = state.isUploadingPortfolio
                    ? "Uploading Photographs..."
                    : "Upload Selected Images";
            }
        }

        function safeImageUrl(rawUrl, allowBlob = false) {
            const val = String(rawUrl || "").trim();
            if (!val) return "";
            if (/^https?:\/\//i.test(val)) return val;
            if (allowBlob && /^blob:/i.test(val)) return val;
            return "";
        }

        function renderUploadQueue() {
            const listEl = getEl("portfolio-queue-list");
            const actionsEl = getEl("portfolio-upload-actions");
            const hasItems = state.uploadQueue.length > 0;
            setVisible("portfolio-queue-list", hasItems);
            setVisible("portfolio-upload-actions", hasItems);
            updatePortfolioQuotaBadge();

            if (!listEl || !doc || typeof doc.createElement !== "function") return;
            listEl.innerHTML = "";

            for (const entry of state.uploadQueue) {
                const card = doc.createElement("div");
                card.className = "queue-item-card";
                card.setAttribute("data-queue-id", entry.localId);

                const thumbWrap = doc.createElement("div");
                thumbWrap.className = "queue-thumb-wrap";
                const previewSrc = safeImageUrl(entry.previewUrl, true);
                if (previewSrc) {
                    const img = doc.createElement("img");
                    img.className = "queue-thumb-img";
                    img.src = previewSrc;
                    img.alt = entry.file ? entry.file.name : "Queued upload preview";
                    thumbWrap.appendChild(img);
                }

                const body = doc.createElement("div");
                body.className = "queue-item-body";

                const header = doc.createElement("div");
                header.className = "queue-item-header";
                const nameSpan = doc.createElement("span");
                nameSpan.className = "queue-filename";
                nameSpan.textContent = entry.file
                    ? `${entry.file.name} (${formatFileSize(entry.file.size)})`
                    : "Selected image";

                const metaWrap = doc.createElement("div");
                metaWrap.className = "queue-item-meta";
                const statusPill = doc.createElement("span");
                statusPill.className = `queue-status-pill status-${entry.status}`;
                const statusLabels = {
                    ready: "Ready",
                    uploading: "Uploading...",
                    success: "Uploaded",
                    error: "Failed",
                };
                statusPill.textContent = statusLabels[entry.status] || "Ready";

                const removeBtn = doc.createElement("button");
                removeBtn.type = "button";
                removeBtn.className = "btn btn-ghost queue-remove-btn";
                removeBtn.textContent = "Remove";
                removeBtn.disabled = state.isUploadingPortfolio || entry.status === "uploading";
                removeBtn.addEventListener("click", () => {
                    removeQueueItem(entry.localId);
                });

                metaWrap.appendChild(statusPill);
                metaWrap.appendChild(removeBtn);
                header.appendChild(nameSpan);
                header.appendChild(metaWrap);

                const fieldsGrid = doc.createElement("div");
                fieldsGrid.className = "queue-fields-grid";

                const titleField = doc.createElement("div");
                titleField.className = "form-field";
                const titleLabel = doc.createElement("label");
                const titleId = `queue-title-${entry.localId}`;
                titleLabel.setAttribute("for", titleId);
                titleLabel.textContent = "Portfolio Title";
                const titleInput = doc.createElement("input");
                titleInput.id = titleId;
                titleInput.type = "text";
                titleInput.className = "dashboard-input";
                titleInput.maxLength = 120;
                titleInput.required = true;
                titleInput.value = entry.portfolio_title;
                titleInput.disabled = state.isUploadingPortfolio || entry.status === "success";
                titleInput.addEventListener("input", () => {
                    entry.portfolio_title = titleInput.value;
                });
                titleField.appendChild(titleLabel);
                titleField.appendChild(titleInput);

                const catField = doc.createElement("div");
                catField.className = "form-field";
                const catLabel = doc.createElement("label");
                const catId = `queue-category-${entry.localId}`;
                catLabel.setAttribute("for", catId);
                catLabel.textContent = "Category";
                const catSelect = doc.createElement("select");
                catSelect.id = catId;
                catSelect.className = "dashboard-input";
                catSelect.disabled = state.isUploadingPortfolio || entry.status === "success";
                for (const optDef of CANONICAL_CATEGORY_OPTIONS) {
                    const opt = doc.createElement("option");
                    opt.value = optDef.slug;
                    opt.textContent = optDef.name;
                    if (optDef.slug === entry.category_slug) {
                        opt.selected = true;
                    }
                    catSelect.appendChild(opt);
                }
                catSelect.value = entry.category_slug;
                catSelect.addEventListener("change", () => {
                    entry.category_slug = catSelect.value;
                });
                catField.appendChild(catLabel);
                catField.appendChild(catSelect);

                fieldsGrid.appendChild(titleField);
                fieldsGrid.appendChild(catField);

                const descField = doc.createElement("div");
                descField.className = "form-field";
                const descLabel = doc.createElement("label");
                const descId = `queue-summary-${entry.localId}`;
                descLabel.setAttribute("for", descId);
                descLabel.textContent = "Style Description (Optional)";
                const descInput = doc.createElement("input");
                descInput.id = descId;
                descInput.type = "text";
                descInput.className = "dashboard-input";
                descInput.maxLength = 500;
                descInput.placeholder = "Describe palette, lighting, floral style, or theme";
                descInput.value = entry.style_summary;
                descInput.disabled = state.isUploadingPortfolio || entry.status === "success";
                descInput.addEventListener("input", () => {
                    entry.style_summary = descInput.value;
                });
                descField.appendChild(descLabel);
                descField.appendChild(descInput);

                body.appendChild(header);
                body.appendChild(fieldsGrid);
                body.appendChild(descField);

                if (entry.statusMessage) {
                    const msgEl = doc.createElement("p");
                    msgEl.className = `queue-item-message${
                        entry.status === "error"
                            ? " is-error"
                            : entry.status === "success"
                            ? " is-success"
                            : ""
                    }`;
                    msgEl.textContent = entry.statusMessage;
                    body.appendChild(msgEl);
                }

                card.appendChild(thumbWrap);
                card.appendChild(body);
                listEl.appendChild(card);
            }

            if (actionsEl) {
                actionsEl.hidden = !hasItems;
            }
        }

        function openPreviewModal(item) {
            const modal = getEl("portfolio-preview-modal");
            const img = getEl("preview-modal-image");
            const title = getEl("preview-modal-title");
            const cat = getEl("preview-modal-category");
            const summary = getEl("preview-modal-summary");

            const url = safeImageUrl(item && item.image_url, false);
            if (img) {
                img.src = url;
                img.alt = (item && item.portfolio_title) || "Portfolio photograph preview";
            }
            if (title) title.textContent = (item && item.portfolio_title) || "Portfolio Photograph";
            if (cat) cat.textContent = (item && (item.category_name || item.category_slug)) || "Category";
            if (summary) {
                const text = String((item && item.style_summary) || "").trim();
                summary.textContent = text || "No style description added for this photograph.";
            }
            if (modal) setVisible("portfolio-preview-modal", true);
        }

        function closePreviewModal() {
            const img = getEl("preview-modal-image");
            if (img) img.src = "";
            setVisible("portfolio-preview-modal", false);
        }

        function renderPortfolioGallery() {
            updatePortfolioQuotaBadge();
            const hasItems = state.portfolioItems.length > 0;
            setVisible("portfolio-loading", false);
            setVisible("portfolio-empty-state", !hasItems);
            setVisible("portfolio-grid", hasItems);

            const gridEl = getEl("portfolio-grid");
            if (!gridEl || !doc || typeof doc.createElement !== "function") return;
            gridEl.innerHTML = "";

            for (const item of state.portfolioItems) {
                const card = doc.createElement("article");
                card.className = "portfolio-card";
                card.setAttribute("data-portfolio-id", item.id || "");

                const media = doc.createElement("div");
                media.className = "portfolio-card-media";
                const safeUrl = safeImageUrl(item.image_url, false);
                const img = doc.createElement("img");
                img.className = "portfolio-card-img";
                img.src = safeUrl;
                img.alt = item.portfolio_title || "Vendor portfolio photograph";
                img.loading = "lazy";
                img.addEventListener("click", () => openPreviewModal(item));
                media.appendChild(img);

                const body = doc.createElement("div");
                body.className = "portfolio-card-body";

                const catBadge = doc.createElement("span");
                catBadge.className = "portfolio-category-tag";
                catBadge.textContent = item.category_name || item.category_slug || "Portfolio";

                const titleEl = doc.createElement("h3");
                titleEl.className = "portfolio-card-title";
                titleEl.textContent = item.portfolio_title || "Untitled Photograph";

                const summaryEl = doc.createElement("p");
                summaryEl.className = "portfolio-card-summary";
                const summaryText = String(item.style_summary || "").trim();
                if (summaryText) {
                    summaryEl.textContent = summaryText;
                } else {
                    summaryEl.classList.add("is-empty");
                    summaryEl.textContent = "No style description added.";
                }

                const actions = doc.createElement("div");
                actions.className = "portfolio-card-actions";

                const previewBtn = doc.createElement("button");
                previewBtn.type = "button";
                previewBtn.className = "btn btn-secondary portfolio-card-btn";
                previewBtn.textContent = "Preview";
                previewBtn.addEventListener("click", () => openPreviewModal(item));

                const editBtn = doc.createElement("button");
                editBtn.type = "button";
                editBtn.className = "btn btn-secondary portfolio-card-btn";
                editBtn.textContent = "Edit";
                editBtn.disabled = state.updatingId === item.id || state.deletingId === item.id;
                editBtn.addEventListener("click", () => {
                    startEditPortfolioItem(item);
                });

                const deleteBtn = doc.createElement("button");
                deleteBtn.type = "button";
                deleteBtn.className = "btn btn-ghost portfolio-card-btn";
                deleteBtn.textContent = "Delete";
                deleteBtn.disabled = state.deletingId === item.id || state.updatingId === item.id;
                deleteBtn.addEventListener("click", () => {
                    state.editingId = null;
                    state.editError = "";
                    state.pendingDeleteId = item.id;
                    renderPortfolioGallery();
                });

                actions.appendChild(previewBtn);
                actions.appendChild(editBtn);
                actions.appendChild(deleteBtn);

                body.appendChild(catBadge);
                body.appendChild(titleEl);
                body.appendChild(summaryEl);
                body.appendChild(actions);

                if (state.editingId === item.id) {
                    const editForm = doc.createElement("form");
                    editForm.className = "portfolio-edit-box";
                    editForm.setAttribute("novalidate", "true");
                    editForm.addEventListener("submit", (e) => {
                        if (e && typeof e.preventDefault === "function") e.preventDefault();
                        savePortfolioItemEdit(item.id);
                    });

                    const editNote = doc.createElement("p");
                    editNote.className = "portfolio-edit-note";
                    editNote.textContent = `Editing details · Category preserved (${item.category_name || item.category_slug || "Portfolio"})`;

                    const titleGroup = doc.createElement("div");
                    titleGroup.className = "form-field";
                    const titleLabel = doc.createElement("label");
                    const titleInputId = `edit-portfolio-title-${item.id}`;
                    titleLabel.setAttribute("for", titleInputId);
                    titleLabel.textContent = "Portfolio Title";
                    const titleInput = doc.createElement("input");
                    titleInput.id = titleInputId;
                    titleInput.type = "text";
                    titleInput.className = "dashboard-input";
                    titleInput.required = true;
                    titleInput.minLength = 2;
                    titleInput.maxLength = 120;
                    titleInput.value = state.editTitle;
                    titleInput.disabled = state.updatingId === item.id;
                    titleInput.addEventListener("input", () => {
                        state.editTitle = titleInput.value;
                    });
                    titleGroup.appendChild(titleLabel);
                    titleGroup.appendChild(titleInput);

                    const summaryGroup = doc.createElement("div");
                    summaryGroup.className = "form-field";
                    const summaryLabel = doc.createElement("label");
                    const summaryInputId = `edit-portfolio-summary-${item.id}`;
                    summaryLabel.setAttribute("for", summaryInputId);
                    summaryLabel.textContent = "Style Description (Optional)";
                    const summaryInput = doc.createElement("textarea");
                    summaryInput.id = summaryInputId;
                    summaryInput.className = "dashboard-textarea portfolio-edit-textarea";
                    summaryInput.rows = 3;
                    summaryInput.maxLength = 500;
                    summaryInput.placeholder = "Describe palette, lighting, floral style, or decor theme";
                    summaryInput.value = state.editSummary;
                    summaryInput.disabled = state.updatingId === item.id;
                    summaryInput.addEventListener("input", () => {
                        state.editSummary = summaryInput.value;
                    });
                    summaryGroup.appendChild(summaryLabel);
                    summaryGroup.appendChild(summaryInput);

                    editForm.appendChild(editNote);
                    editForm.appendChild(titleGroup);
                    editForm.appendChild(summaryGroup);

                    if (state.editError) {
                        const errEl = doc.createElement("p");
                        errEl.className = "portfolio-edit-error";
                        errEl.setAttribute("role", "alert");
                        errEl.textContent = state.editError;
                        editForm.appendChild(errEl);
                    }

                    const editRow = doc.createElement("div");
                    editRow.className = "portfolio-confirm-row";

                    const saveBtn = doc.createElement("button");
                    saveBtn.type = "button";
                    saveBtn.className = "btn btn-primary portfolio-card-btn";
                    saveBtn.textContent =
                        state.updatingId === item.id ? "Saving..." : "Save Changes";
                    saveBtn.disabled = state.updatingId === item.id;
                    saveBtn.addEventListener("click", () => {
                        savePortfolioItemEdit(item.id);
                    });

                    const cancelEditBtn = doc.createElement("button");
                    cancelEditBtn.type = "button";
                    cancelEditBtn.className = "btn btn-ghost portfolio-card-btn";
                    cancelEditBtn.textContent = "Cancel";
                    cancelEditBtn.disabled = state.updatingId === item.id;
                    cancelEditBtn.addEventListener("click", () => {
                        cancelEditPortfolioItem();
                    });

                    editRow.appendChild(saveBtn);
                    editRow.appendChild(cancelEditBtn);
                    editForm.appendChild(editRow);
                    body.appendChild(editForm);
                }

                if (state.pendingDeleteId === item.id) {
                    const confirmBox = doc.createElement("div");
                    confirmBox.className = "portfolio-delete-confirm";
                    confirmBox.setAttribute("role", "alertdialog");
                    const promptP = doc.createElement("p");
                    promptP.textContent = "Permanently remove this photograph from your portfolio?";

                    const confirmRow = doc.createElement("div");
                    confirmRow.className = "portfolio-confirm-row";

                    const confirmBtn = doc.createElement("button");
                    confirmBtn.type = "button";
                    confirmBtn.className = "btn btn-danger portfolio-card-btn";
                    confirmBtn.textContent =
                        state.deletingId === item.id ? "Deleting..." : "Confirm Delete";
                    confirmBtn.disabled = state.deletingId === item.id;
                    confirmBtn.addEventListener("click", () => {
                        confirmDeletePortfolioItem(item.id);
                    });

                    const cancelBtn = doc.createElement("button");
                    cancelBtn.type = "button";
                    cancelBtn.className = "btn btn-ghost portfolio-card-btn";
                    cancelBtn.textContent = "Cancel";
                    cancelBtn.disabled = state.deletingId === item.id;
                    cancelBtn.addEventListener("click", () => {
                        state.pendingDeleteId = null;
                        renderPortfolioGallery();
                    });

                    confirmRow.appendChild(confirmBtn);
                    confirmRow.appendChild(cancelBtn);
                    confirmBox.appendChild(promptP);
                    confirmBox.appendChild(confirmRow);
                    body.appendChild(confirmBox);
                }

                card.appendChild(media);
                card.appendChild(body);
                gridEl.appendChild(card);
            }
        }

        function enqueuePortfolioFiles(fileList) {
            clearPortfolioFeedback();
            const files = Array.from(fileList || []);
            if (!files.length) return;

            const remainingSlots = Math.max(
                0,
                (state.maxImages || DEFAULT_MAX_PORTFOLIO_IMAGES) - state.portfolioItems.length
            );
            if (remainingSlots <= 0) {
                showPortfolioFeedback(
                    `Maximum portfolio limit of ${state.maxImages} active images reached. Delete an existing photograph before uploading more.`,
                    "error"
                );
                return;
            }

            const defaultCat =
                state.vendor && CANONICAL_CATEGORY_SLUGS.has(state.vendor.category_slug)
                    ? state.vendor.category_slug
                    : "wedding-decoration";
            const rejectedNames = [];

            for (const file of files) {
                const check = validatePortfolioFile(file);
                if (check.error) {
                    rejectedNames.push(`${file.name || "file"}: ${check.error}`);
                    continue;
                }
                let previewUrl = "";
                if (
                    globalObj &&
                    globalObj.URL &&
                    typeof globalObj.URL.createObjectURL === "function"
                ) {
                    try {
                        previewUrl = globalObj.URL.createObjectURL(file);
                    } catch {
                        previewUrl = "";
                    }
                }
                state.uploadQueue.push({
                    localId: `q-${state.nextQueueSeq++}`,
                    file,
                    previewUrl,
                    portfolio_title: derivePortfolioTitle(file.name),
                    category_slug: defaultCat,
                    style_summary: "",
                    status: "ready",
                    statusMessage: "",
                });
            }

            const pendingAfter = state.uploadQueue.filter((e) => e.status !== "success").length;
            if (rejectedNames.length) {
                showPortfolioFeedback(rejectedNames.join(" "), "error");
            } else if (pendingAfter > remainingSlots) {
                showPortfolioFeedback(
                    `You currently have ${remainingSlots} remaining portfolio slot${
                        remainingSlots === 1 ? "" : "s"
                    } (15 max). Remove extra queued files before uploading.`,
                    "info"
                );
            }

            renderUploadQueue();
        }

        function removeQueueItem(localId) {
            const target = state.uploadQueue.find((e) => e.localId === localId);
            if (target) {
                revokeObjectUrl(target.previewUrl);
            }
            state.uploadQueue = state.uploadQueue.filter((e) => e.localId !== localId);
            renderUploadQueue();
        }

        function clearUploadQueue() {
            for (const entry of state.uploadQueue) {
                revokeObjectUrl(entry.previewUrl);
            }
            state.uploadQueue = [];
            renderUploadQueue();
        }

        async function loadVendorPortfolio() {
            if (state.isLoadingPortfolio) return { ok: false, items: state.portfolioItems };
            state.isLoadingPortfolio = true;
            const refreshBtn = getEl("refresh-portfolio-btn");
            if (refreshBtn) {
                refreshBtn.disabled = true;
                refreshBtn.textContent = "Refreshing...";
            }
            if (!state.portfolioItems.length) {
                setVisible("portfolio-loading", true);
                setVisible("portfolio-empty-state", false);
                setVisible("portfolio-grid", false);
            }

            try {
                let { response, payload } = await requestApiJson(
                    "/api/vendor/portfolio",
                    { method: "GET" },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptSessionRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestApiJson(
                            "/api/vendor/portfolio",
                            { method: "GET" },
                            getCallContext()
                        ));
                    } else {
                        showUnauthenticated("Your session expired. Please sign in again to manage your portfolio.");
                        return { ok: false, items: [] };
                    }
                }
                if (!response.ok || !payload) {
                    setVisible("portfolio-loading", false);
                    showPortfolioFeedback(
                        (payload && payload.message) || "Unable to load portfolio photographs right now.",
                        "error"
                    );
                    renderPortfolioGallery();
                    return { ok: false, items: state.portfolioItems };
                }

                state.portfolioItems = Array.isArray(payload.items) ? payload.items : [];
                state.maxImages = Number(payload.max_images) || DEFAULT_MAX_PORTFOLIO_IMAGES;
                state.pendingDeleteId = null;
                state.editingId = null;
                state.editError = "";
                updatePortfolioVisibilityNotice(
                    payload.approval_status || (state.vendor && state.vendor.approval_status)
                );
                renderPortfolioGallery();
                renderEnquiriesList();
                return { ok: true, items: state.portfolioItems, count: state.portfolioItems.length };
            } catch {
                setVisible("portfolio-loading", false);
                showPortfolioFeedback(
                    "Unable to reach the server to load your portfolio photographs.",
                    "error"
                );
                renderPortfolioGallery();
                return { ok: false, items: state.portfolioItems };
            } finally {
                state.isLoadingPortfolio = false;
                if (refreshBtn) {
                    refreshBtn.disabled = false;
                    refreshBtn.textContent = "Refresh List";
                }
            }
        }

        async function handlePortfolioUploadSubmit(event) {
            if (event && typeof event.preventDefault === "function") {
                event.preventDefault();
            }
            if (state.isUploadingPortfolio) return;
            clearPortfolioFeedback();

            const pendingEntries = state.uploadQueue.filter((e) => e.status !== "success");
            if (!pendingEntries.length) {
                showPortfolioFeedback("Please choose at least one photograph to upload.", "error");
                return;
            }

            const maxAllowed = state.maxImages || DEFAULT_MAX_PORTFOLIO_IMAGES;
            const remainingSlots = Math.max(0, maxAllowed - state.portfolioItems.length);
            if (remainingSlots <= 0) {
                showPortfolioFeedback(
                    `Portfolio limit reached (${maxAllowed} images max). Delete an existing photograph first.`,
                    "error"
                );
                return;
            }
            if (pendingEntries.length > remainingSlots) {
                showPortfolioFeedback(
                    `You only have ${remainingSlots} remaining portfolio slot${
                        remainingSlots === 1 ? "" : "s"
                    } (${maxAllowed} max). Remove ${pendingEntries.length - remainingSlots} queued image(s) before uploading.`,
                    "error"
                );
                return;
            }

            const validatedJobs = [];
            for (const entry of pendingEntries) {
                const check = validatePortfolioQueueEntry(entry);
                if (check.error) {
                    entry.status = "error";
                    entry.statusMessage = check.error;
                    renderUploadQueue();
                    showPortfolioFeedback(
                        `Please fix the error on "${(entry.file && entry.file.name) || "queued image"}": ${check.error}`,
                        "error"
                    );
                    return;
                }
                validatedJobs.push({ entry, ...check });
            }

            state.isUploadingPortfolio = true;
            renderUploadQueue();

            let succeededCount = 0;
            let failedCount = 0;
            let sessionLost = false;

            try {
                for (const job of validatedJobs) {
                    const { entry, cleanTitle, cleanSlug, cleanSummary } = job;
                    entry.status = "uploading";
                    entry.statusMessage = "Uploading photograph...";
                    renderUploadQueue();

                    const formData = new FormData();
                    formData.append("portfolio_title", cleanTitle);
                    formData.append("category_slug", cleanSlug);
                    if (cleanSummary) {
                        formData.append("style_summary", cleanSummary);
                    }
                    formData.append("image", entry.file);

                    try {
                        let { response, payload } = await requestApiJson(
                            "/api/vendor/portfolio",
                            { method: "POST", body: formData, includeCsrf: true },
                            getCallContext()
                        );
                        if (response.status === 401) {
                            const refreshed = await attemptSessionRefresh();
                            if (refreshed.ok) {
                                ({ response, payload } = await requestApiJson(
                                    "/api/vendor/portfolio",
                                    { method: "POST", body: formData, includeCsrf: true },
                                    getCallContext()
                                ));
                            } else {
                                sessionLost = true;
                                entry.status = "error";
                                entry.statusMessage = "Session expired. Please sign in again.";
                                failedCount += 1;
                                break;
                            }
                        }

                        if (!response.ok || !payload || !payload.item) {
                            entry.status = "error";
                            entry.statusMessage =
                                (payload && payload.message) || "Upload failed. Please try again.";
                            failedCount += 1;
                        } else {
                            entry.status = "success";
                            entry.statusMessage = payload.message || "Uploaded";
                            revokeObjectUrl(entry.previewUrl);
                            entry.previewUrl = "";
                            succeededCount += 1;
                        }
                    } catch {
                        entry.status = "error";
                        entry.statusMessage = "Network error while uploading photograph.";
                        failedCount += 1;
                    }
                    renderUploadQueue();
                }
            } finally {
                state.isUploadingPortfolio = false;
            }

            if (sessionLost) {
                showUnauthenticated("Your session expired during upload. Please sign in again.");
                return;
            }

            if (succeededCount > 0) {
                state.uploadQueue = state.uploadQueue.filter((e) => e.status !== "success");
                await loadVendorPortfolio();
            }
            renderUploadQueue();

            if (succeededCount > 0 && failedCount === 0) {
                const pendingNotice =
                    state.vendor && state.vendor.approval_status !== "approved"
                        ? " Pending vendor uploads remain private until admin approval."
                        : "";
                showPortfolioFeedback(
                    `Uploaded ${succeededCount} portfolio photograph${
                        succeededCount === 1 ? "" : "s"
                    }.${pendingNotice}`,
                    "success"
                );
            } else if (succeededCount > 0 && failedCount > 0) {
                showPortfolioFeedback(
                    `Uploaded ${succeededCount} photograph(s), while ${failedCount} failed. Review the error messages below.`,
                    "error"
                );
            } else if (failedCount > 0) {
                showPortfolioFeedback(
                    "Could not upload the selected photograph(s). Review the item error(s) below.",
                    "error"
                );
            }
        }

        async function confirmDeletePortfolioItem(portfolioId) {
            if (!portfolioId || state.deletingId) return;
            clearPortfolioFeedback();
            state.deletingId = portfolioId;
            renderPortfolioGallery();

            try {
                let { response, payload } = await requestApiJson(
                    `/api/vendor/portfolio/${encodeURIComponent(portfolioId)}`,
                    { method: "DELETE", includeCsrf: true },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptSessionRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestApiJson(
                            `/api/vendor/portfolio/${encodeURIComponent(portfolioId)}`,
                            { method: "DELETE", includeCsrf: true },
                            getCallContext()
                        ));
                    } else {
                        showUnauthenticated("Your session expired. Please sign in again to delete images.");
                        return;
                    }
                }
                if (!response.ok) {
                    showPortfolioFeedback(
                        (payload && payload.message) || "Unable to delete portfolio photograph.",
                        "error"
                    );
                    return;
                }

                state.pendingDeleteId = null;
                state.deletingId = null;
                await loadVendorPortfolio();
                showPortfolioFeedback("Portfolio photograph deleted.", "success");
            } catch {
                showPortfolioFeedback(
                    "Unable to reach the server to delete this photograph.",
                    "error"
                );
            } finally {
                state.deletingId = null;
                renderPortfolioGallery();
            }
        }

        function startEditPortfolioItem(item) {
            if (!item || !item.id || state.updatingId) return;
            clearPortfolioFeedback();
            state.pendingDeleteId = null;
            state.editingId = item.id;
            state.editTitle = item.portfolio_title || "";
            state.editSummary = item.style_summary || "";
            state.editError = "";
            renderPortfolioGallery();
        }

        function cancelEditPortfolioItem() {
            if (state.updatingId) return;
            state.editingId = null;
            state.editTitle = "";
            state.editSummary = "";
            state.editError = "";
            renderPortfolioGallery();
        }

        async function savePortfolioItemEdit(portfolioId) {
            if (!portfolioId || state.updatingId) return { ok: false };
            clearPortfolioFeedback();

            const titleInput = getEl(`edit-portfolio-title-${portfolioId}`);
            const summaryInput = getEl(`edit-portfolio-summary-${portfolioId}`);
            const rawTitle = titleInput ? titleInput.value : state.editTitle;
            const rawSummary = summaryInput ? summaryInput.value : state.editSummary;
            state.editTitle = rawTitle;
            state.editSummary = rawSummary;

            const validation = validatePortfolioEditValues({
                portfolio_title: rawTitle,
                style_summary: rawSummary,
            });
            if (validation.error) {
                state.editError = validation.error;
                renderPortfolioGallery();
                return { ok: false, error: validation.error };
            }

            state.updatingId = portfolioId;
            state.editError = "";
            renderPortfolioGallery();

            try {
                let { response, payload } = await requestApiJson(
                    `/api/vendor/portfolio/${encodeURIComponent(portfolioId)}`,
                    { method: "PATCH", body: validation.payload, includeCsrf: true },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptSessionRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestApiJson(
                            `/api/vendor/portfolio/${encodeURIComponent(portfolioId)}`,
                            { method: "PATCH", body: validation.payload, includeCsrf: true },
                            getCallContext()
                        ));
                    } else {
                        showUnauthenticated("Your session expired. Please sign in again to save portfolio edits.");
                        return { ok: false };
                    }
                }
                if (!response.ok || !payload || !payload.item) {
                    const errMsg =
                        (payload && payload.message) ||
                        "Unable to update portfolio photograph details. Please check your entries.";
                    state.editError = errMsg;
                    showPortfolioFeedback(errMsg, "error");
                    return { ok: false, error: errMsg };
                }

                state.editingId = null;
                state.editTitle = "";
                state.editSummary = "";
                state.editError = "";
                state.updatingId = null;
                await loadVendorPortfolio();
                showPortfolioFeedback("Portfolio photograph details updated.", "success");
                return { ok: true, item: payload.item };
            } catch {
                const errMsg = "Unable to reach the server to save portfolio updates.";
                state.editError = errMsg;
                showPortfolioFeedback(errMsg, "error");
                return { ok: false, error: errMsg };
            } finally {
                state.updatingId = null;
                renderPortfolioGallery();
            }
        }

        function showUnauthenticated(message) {
            state.vendor = null;
            state.portfolioItems = [];
            state.pendingDeleteId = null;
            state.editingId = null;
            state.editTitle = "";
            state.editSummary = "";
            state.editError = "";
            state.updatingId = null;
            state.enquiries = [];
            state.enquiryStatusFilter = "all";
            state.enquiriesHasMore = false;
            state.isLoadingEnquiries = false;
            state.updatingEnquiryId = null;
            state.pendingEnquiryTargetStatus = null;
            clearUploadQueue();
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

        function showEnquiriesFeedback(message, tone = "info") {
            const banner = getEl("enquiries-feedback");
            if (!banner) return;
            banner.textContent = message;
            banner.setAttribute("data-tone", tone);
            setVisible("enquiries-feedback", true);
        }

        function clearEnquiriesFeedback() {
            const banner = getEl("enquiries-feedback");
            if (!banner) return;
            banner.textContent = "";
            banner.setAttribute("data-tone", "info");
            setVisible("enquiries-feedback", false);
        }

        function updateEnquiryCountsUi() {
            const counts = computeEnquiryStatusCounts(state.enquiries);
            const totalBadge = getEl("enquiries-total-badge");
            if (totalBadge) {
                const plusSuffix = state.enquiriesHasMore ? "+" : "";
                const baseLabel = `${counts.all}${plusSuffix} ${
                    counts.all === 1 ? "Enquiry" : "Enquiries"
                }`;
                totalBadge.textContent =
                    counts.new > 0 ? `${baseLabel} · ${counts.new} New` : baseLabel;
            }

            for (const key of ENQUIRY_FILTER_OPTIONS) {
                const countEl = getEl(`enquiry-count-${key}`);
                if (countEl) {
                    countEl.textContent = String(counts[key] || 0);
                }
                const tabBtn = getEl(`enquiry-filter-${key}`);
                if (tabBtn) {
                    const isActive = state.enquiryStatusFilter === key;
                    tabBtn.classList.toggle("is-active", isActive);
                    tabBtn.setAttribute("aria-selected", isActive ? "true" : "false");
                }
            }
        }

        function buildPortfolioLookupById() {
            const lookup = new Map();
            for (const item of state.portfolioItems) {
                if (item && item.id) {
                    lookup.set(String(item.id), item);
                }
            }
            return lookup;
        }

        function renderEnquiriesList() {
            setVisible("enquiries-loading", false);
            updateEnquiryCountsUi();

            const listEl = getEl("enquiries-list");
            const emptyTitleEl = getEl("enquiries-empty-title");
            const emptyDescEl = getEl("enquiries-empty-desc");
            const filtered = filterEnquiriesByStatus(
                state.enquiries,
                state.enquiryStatusFilter
            );

            setVisible("enquiries-pagination", Boolean(state.enquiriesHasMore));

            if (!filtered.length) {
                setVisible("enquiries-list", false);
                setVisible("enquiries-empty-state", true);
                if (emptyTitleEl && emptyDescEl) {
                    if (!state.enquiries.length) {
                        emptyTitleEl.textContent = "No Customer Enquiries Yet";
                        emptyDescEl.textContent =
                            "When customers send enquiries from your Occasia showcase, their contact information and event requirements will appear here.";
                    } else {
                        const activeLabel =
                            ENQUIRY_STATUS_LABELS[state.enquiryStatusFilter] ||
                            "Matching";
                        emptyTitleEl.textContent = `No ${activeLabel} Enquiries`;
                        emptyDescEl.textContent = `You do not currently have any enquiries marked "${activeLabel}". Switch filter tabs above to review other enquiries.`;
                    }
                }
                if (listEl) listEl.innerHTML = "";
                return;
            }

            setVisible("enquiries-empty-state", false);
            setVisible("enquiries-list", true);
            if (!listEl || !doc || typeof doc.createElement !== "function") return;
            listEl.innerHTML = "";

            const portfolioById = buildPortfolioLookupById();

            for (const enquiry of filtered) {
                const status = normalizeEnquiryStatus(enquiry.status) || "new";
                const card = doc.createElement("article");
                card.className = status === "new" ? "enquiry-card is-new" : "enquiry-card";
                if (enquiry.id) {
                    card.setAttribute("data-enquiry-id", String(enquiry.id));
                }

                // Header: Customer name + email + status pill + submitted timestamp
                const topRow = doc.createElement("div");
                topRow.className = "enquiry-card-top";

                const customerBlock = doc.createElement("div");
                customerBlock.className = "enquiry-customer-block";

                const nameEl = doc.createElement("h3");
                nameEl.className = "enquiry-customer-name";
                nameEl.textContent = enquiry.customer_name || "Customer Enquiry";
                customerBlock.appendChild(nameEl);

                const contactLine = doc.createElement("div");
                contactLine.className = "enquiry-contact-line";
                const cleanEmail = String(enquiry.customer_email || "").trim();
                if (cleanEmail) {
                    if (isSafeEmailAddress(cleanEmail)) {
                        const emailLink = doc.createElement("a");
                        emailLink.className = "enquiry-contact-link";
                        emailLink.href = `mailto:${cleanEmail}`;
                        emailLink.textContent = cleanEmail;
                        contactLine.appendChild(emailLink);
                    } else {
                        const emailSpan = doc.createElement("span");
                        emailSpan.textContent = cleanEmail;
                        contactLine.appendChild(emailSpan);
                    }
                }
                if (contactLine.children.length > 0) {
                    customerBlock.appendChild(contactLine);
                }

                const topMeta = doc.createElement("div");
                topMeta.className = "enquiry-top-meta";

                const statusPill = doc.createElement("span");
                statusPill.className = `enquiry-status-pill status-${status}`;
                statusPill.textContent = ENQUIRY_STATUS_LABELS[status] || "New";
                topMeta.appendChild(statusPill);

                const submittedText = formatEnquiryDate(enquiry.created_at);
                if (submittedText) {
                    const submittedEl = doc.createElement("span");
                    submittedEl.className = "enquiry-submitted-date";
                    submittedEl.textContent = `Submitted ${submittedText}`;
                    topMeta.appendChild(submittedEl);
                }

                topRow.appendChild(customerBlock);
                topRow.appendChild(topMeta);
                card.appendChild(topRow);

                // Optional metadata chips: phone & event date
                const cleanPhone = String(enquiry.customer_phone || "").trim();
                const cleanEventDate = String(enquiry.event_date || "").trim();
                if (cleanPhone || cleanEventDate) {
                    const chipsRow = doc.createElement("div");
                    chipsRow.className = "enquiry-meta-chips";

                    if (cleanPhone) {
                        const phoneChip = doc.createElement("div");
                        phoneChip.className = "enquiry-meta-chip";
                        const phoneLabel = doc.createElement("span");
                        phoneLabel.className = "enquiry-meta-label";
                        phoneLabel.textContent = "Phone:";
                        phoneChip.appendChild(phoneLabel);

                        if (isSafePhoneValue(cleanPhone)) {
                            const phoneLink = doc.createElement("a");
                            phoneLink.className = "enquiry-contact-link";
                            phoneLink.href = `tel:${cleanPhone.replace(/\s+/g, "")}`;
                            phoneLink.textContent = cleanPhone;
                            phoneChip.appendChild(phoneLink);
                        } else {
                            const phoneText = doc.createElement("span");
                            phoneText.textContent = cleanPhone;
                            phoneChip.appendChild(phoneText);
                        }
                        chipsRow.appendChild(phoneChip);
                    }

                    if (cleanEventDate) {
                        const dateChip = doc.createElement("div");
                        dateChip.className = "enquiry-meta-chip";
                        const dateLabel = doc.createElement("span");
                        dateLabel.className = "enquiry-meta-label";
                        dateLabel.textContent = "Event Date:";
                        const dateVal = doc.createElement("span");
                        dateVal.textContent = formatEnquiryDate(cleanEventDate, {
                            dateOnly: true,
                        });
                        dateChip.appendChild(dateLabel);
                        dateChip.appendChild(dateVal);
                        chipsRow.appendChild(dateChip);
                    }

                    card.appendChild(chipsRow);
                }

                // Customer message
                const msgBox = doc.createElement("div");
                msgBox.className = "enquiry-message-box";
                const msgText = doc.createElement("p");
                msgText.className = "enquiry-message-text";
                msgText.textContent = enquiry.message || "";
                msgBox.appendChild(msgText);
                card.appendChild(msgBox);

                // Referenced portfolio item (if provided)
                const refId = String(enquiry.portfolio_image_id || "").trim();
                if (refId) {
                    const matchedPortfolio = portfolioById.get(refId) || null;
                    if (matchedPortfolio) {
                        const refBox = doc.createElement("div");
                        refBox.className = "enquiry-portfolio-ref";

                        const thumbSrc = safeImageUrl(matchedPortfolio.image_url, false);
                        if (thumbSrc) {
                            const thumb = doc.createElement("img");
                            thumb.className = "enquiry-portfolio-thumb";
                            thumb.src = thumbSrc;
                            thumb.alt =
                                matchedPortfolio.portfolio_title || "Referenced portfolio photo";
                            thumb.loading = "lazy";
                            refBox.appendChild(thumb);
                        }

                        const refText = doc.createElement("div");
                        refText.className = "enquiry-portfolio-ref-text";
                        const refLabel = doc.createElement("span");
                        refLabel.className = "enquiry-portfolio-ref-label";
                        refLabel.textContent = "Referenced Portfolio Photograph";
                        const refTitle = doc.createElement("span");
                        refTitle.className = "enquiry-portfolio-ref-title";
                        refTitle.textContent =
                            matchedPortfolio.portfolio_title || "Portfolio Photograph";
                        refText.appendChild(refLabel);
                        refText.appendChild(refTitle);
                        refBox.appendChild(refText);

                        const previewBtn = doc.createElement("button");
                        previewBtn.type = "button";
                        previewBtn.className = "btn btn-ghost enquiry-portfolio-preview-btn";
                        previewBtn.textContent = "Preview";
                        previewBtn.addEventListener("click", () => {
                            openPreviewModal(matchedPortfolio);
                        });
                        refBox.appendChild(previewBtn);

                        card.appendChild(refBox);
                    } else {
                        const unavailBox = doc.createElement("div");
                        unavailBox.className = "enquiry-portfolio-ref is-unavailable";
                        unavailBox.textContent =
                            "Referenced portfolio photograph is no longer in your active gallery.";
                        card.appendChild(unavailBox);
                    }
                }

                // Status actions
                const actionsRow = doc.createElement("div");
                actionsRow.className = "enquiry-card-actions";

                const actionLabel = doc.createElement("span");
                actionLabel.className = "enquiry-status-controls-label";
                actionLabel.textContent = "Mark Status:";
                actionsRow.appendChild(actionLabel);

                const btnGroup = doc.createElement("div");
                btnGroup.className = "enquiry-status-buttons";
                const isUpdatingThisCard = state.updatingEnquiryId === enquiry.id;

                for (const targetStatus of ENQUIRY_STATUSES) {
                    const isCurrent = status === targetStatus;
                    const statusBtn = doc.createElement("button");
                    statusBtn.type = "button";
                    statusBtn.className = isCurrent
                        ? "enquiry-status-action-btn is-current"
                        : "enquiry-status-action-btn";
                    statusBtn.setAttribute("data-enquiry-status-btn", targetStatus);
                    statusBtn.setAttribute("aria-pressed", isCurrent ? "true" : "false");
                    const isTargetPending =
                        isUpdatingThisCard && state.pendingEnquiryTargetStatus === targetStatus;
                    statusBtn.textContent = isTargetPending
                        ? "Updating..."
                        : ENQUIRY_STATUS_LABELS[targetStatus];
                    statusBtn.disabled = isCurrent || isUpdatingThisCard;
                    statusBtn.addEventListener("click", () => {
                        updateEnquiryStatus(enquiry.id, targetStatus);
                    });
                    btnGroup.appendChild(statusBtn);
                }

                actionsRow.appendChild(btnGroup);
                card.appendChild(actionsRow);
                listEl.appendChild(card);
            }
        }

        function setEnquiryFilter(filterStatus) {
            const clean = String(filterStatus || "all").trim().toLowerCase();
            if (!ENQUIRY_FILTER_OPTIONS.includes(clean)) return;
            state.enquiryStatusFilter = clean;
            renderEnquiriesList();
        }

        async function loadVendorEnquiries({ append = false } = {}) {
            if (state.isLoadingEnquiries) {
                return { ok: false, enquiries: state.enquiries };
            }
            state.isLoadingEnquiries = true;
            if (!append) {
                clearEnquiriesFeedback();
            }

            const refreshBtn = getEl("refresh-enquiries-btn");
            if (refreshBtn) {
                refreshBtn.disabled = true;
                refreshBtn.textContent = "Refreshing...";
            }
            const loadMoreBtn = getEl("enquiries-load-more-btn");
            if (loadMoreBtn) {
                loadMoreBtn.disabled = true;
                loadMoreBtn.textContent = append ? "Loading..." : "Load More Enquiries";
            }

            if (!append && !state.enquiries.length) {
                setVisible("enquiries-loading", true);
                setVisible("enquiries-empty-state", false);
                setVisible("enquiries-list", false);
                setVisible("enquiries-pagination", false);
            }

            const nextOffset = append ? state.enquiries.length : 0;
            const requestPath = `/api/vendor/enquiries?status=all&limit=${DEFAULT_ENQUIRY_FETCH_LIMIT}&offset=${nextOffset}`;

            try {
                let { response, payload } = await requestApiJson(
                    requestPath,
                    { method: "GET" },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptSessionRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestApiJson(
                            requestPath,
                            { method: "GET" },
                            getCallContext()
                        ));
                    } else {
                        showUnauthenticated(
                            "Your session expired. Please sign in again to view your customer enquiries."
                        );
                        return { ok: false, enquiries: [] };
                    }
                }
                if (!response.ok || !payload || !Array.isArray(payload.enquiries)) {
                    setVisible("enquiries-loading", false);
                    showEnquiriesFeedback(
                        (payload && payload.message) ||
                            "Unable to load customer enquiries right now.",
                        "error"
                    );
                    renderEnquiriesList();
                    return { ok: false, enquiries: state.enquiries };
                }

                if (append) {
                    const seenIds = new Set(
                        state.enquiries.map((e) => (e && e.id ? String(e.id) : ""))
                    );
                    const merged = state.enquiries.slice();
                    for (const row of payload.enquiries) {
                        const rowId = row && row.id ? String(row.id) : "";
                        if (!rowId || !seenIds.has(rowId)) {
                            if (rowId) seenIds.add(rowId);
                            merged.push(row);
                        }
                    }
                    state.enquiries = merged;
                } else {
                    state.enquiries = payload.enquiries;
                }

                state.enquiriesHasMore = Boolean(payload.has_more);
                renderEnquiriesList();
                return {
                    ok: true,
                    enquiries: state.enquiries,
                    count: state.enquiries.length,
                    hasMore: state.enquiriesHasMore,
                };
            } catch {
                setVisible("enquiries-loading", false);
                showEnquiriesFeedback(
                    "Unable to reach the server to load your customer enquiries.",
                    "error"
                );
                renderEnquiriesList();
                return { ok: false, enquiries: state.enquiries };
            } finally {
                state.isLoadingEnquiries = false;
                if (refreshBtn) {
                    refreshBtn.disabled = false;
                    refreshBtn.textContent = "Refresh Inbox";
                }
                if (loadMoreBtn) {
                    loadMoreBtn.disabled = false;
                    loadMoreBtn.textContent = "Load More Enquiries";
                }
            }
        }

        async function updateEnquiryStatus(enquiryId, nextStatus) {
            const cleanStatus = normalizeEnquiryStatus(nextStatus);
            if (!enquiryId || !cleanStatus || state.updatingEnquiryId) {
                return { ok: false };
            }

            const existing = state.enquiries.find((e) => e && e.id === enquiryId);
            if (existing && normalizeEnquiryStatus(existing.status) === cleanStatus) {
                return { ok: true, unchanged: true, enquiry: existing };
            }

            clearEnquiriesFeedback();
            state.updatingEnquiryId = enquiryId;
            state.pendingEnquiryTargetStatus = cleanStatus;
            renderEnquiriesList();

            try {
                let { response, payload } = await requestApiJson(
                    `/api/vendor/enquiries/${encodeURIComponent(enquiryId)}`,
                    { method: "PATCH", body: { status: cleanStatus }, includeCsrf: true },
                    getCallContext()
                );
                if (response.status === 401) {
                    const refreshed = await attemptSessionRefresh();
                    if (refreshed.ok) {
                        ({ response, payload } = await requestApiJson(
                            `/api/vendor/enquiries/${encodeURIComponent(enquiryId)}`,
                            { method: "PATCH", body: { status: cleanStatus }, includeCsrf: true },
                            getCallContext()
                        ));
                    } else {
                        showUnauthenticated(
                            "Your session expired. Please sign in again to update enquiry status."
                        );
                        return { ok: false };
                    }
                }
                if (!response.ok || !payload || !payload.enquiry) {
                    const errMsg =
                        (payload && payload.message) ||
                        "Unable to update enquiry status right now.";
                    showEnquiriesFeedback(errMsg, "error");
                    return { ok: false, error: errMsg };
                }

                const updated = payload.enquiry;
                state.enquiries = state.enquiries.map((item) =>
                    item && item.id === enquiryId ? updated : item
                );
                showEnquiriesFeedback(
                    `Enquiry status updated to ${
                        ENQUIRY_STATUS_LABELS[normalizeEnquiryStatus(updated.status) || cleanStatus]
                    }.`,
                    "success"
                );
                return { ok: true, enquiry: updated };
            } catch {
                const errMsg = "Unable to reach the server to update enquiry status.";
                showEnquiriesFeedback(errMsg, "error");
                return { ok: false, error: errMsg };
            } finally {
                state.updatingEnquiryId = null;
                state.pendingEnquiryTargetStatus = null;
                renderEnquiriesList();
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

            const fileInput = getEl("portfolio-file-input");
            const browseBtn = getEl("portfolio-browse-btn");
            if (browseBtn && fileInput) {
                browseBtn.addEventListener("click", () => fileInput.click());
            }
            if (fileInput) {
                fileInput.addEventListener("change", () => {
                    if (fileInput.files && fileInput.files.length > 0) {
                        enqueuePortfolioFiles(fileInput.files);
                        fileInput.value = "";
                    }
                });
            }

            const uploadForm = getEl("portfolio-upload-form");
            if (uploadForm) {
                uploadForm.addEventListener("dragover", (e) => {
                    e.preventDefault();
                    uploadForm.classList.add("is-dragover");
                });
                uploadForm.addEventListener("dragleave", () => {
                    uploadForm.classList.remove("is-dragover");
                });
                uploadForm.addEventListener("drop", (e) => {
                    e.preventDefault();
                    uploadForm.classList.remove("is-dragover");
                    const dropped = e.dataTransfer ? e.dataTransfer.files : null;
                    if (dropped && dropped.length > 0) {
                        enqueuePortfolioFiles(dropped);
                    }
                });
                uploadForm.addEventListener("submit", handlePortfolioUploadSubmit);
            }

            const clearQueueBtn = getEl("clear-queue-btn");
            if (clearQueueBtn) clearQueueBtn.addEventListener("click", clearUploadQueue);

            const refreshPortfolioBtn = getEl("refresh-portfolio-btn");
            if (refreshPortfolioBtn) refreshPortfolioBtn.addEventListener("click", loadVendorPortfolio);

            const refreshEnquiriesBtn = getEl("refresh-enquiries-btn");
            if (refreshEnquiriesBtn) {
                refreshEnquiriesBtn.addEventListener("click", () => {
                    loadVendorEnquiries({ append: false });
                });
            }

            const loadMoreEnquiriesBtn = getEl("enquiries-load-more-btn");
            if (loadMoreEnquiriesBtn) {
                loadMoreEnquiriesBtn.addEventListener("click", () => {
                    loadVendorEnquiries({ append: true });
                });
            }

            for (const filterKey of ENQUIRY_FILTER_OPTIONS) {
                const tabBtn = getEl(`enquiry-filter-${filterKey}`);
                if (tabBtn) {
                    tabBtn.addEventListener("click", () => {
                        setEnquiryFilter(filterKey);
                    });
                }
            }

            const modalCloseBtn = getEl("preview-modal-close");
            const modalBackdrop = getEl("preview-modal-backdrop");
            if (modalCloseBtn) modalCloseBtn.addEventListener("click", closePreviewModal);
            if (modalBackdrop) modalBackdrop.addEventListener("click", closePreviewModal);
            if (doc && typeof doc.addEventListener === "function") {
                doc.addEventListener("keydown", (e) => {
                    const modal = getEl("portfolio-preview-modal");
                    if (e.key === "Escape" && modal && !modal.hidden) {
                        closePreviewModal();
                    }
                });
            }
        }

        return {
            state,
            renderVendor,
            showUnauthenticated,
            loadVendorProfile,
            handleProfileSubmit,
            handleLogout,
            loadVendorPortfolio,
            enqueuePortfolioFiles,
            removeQueueItem,
            clearUploadQueue,
            handlePortfolioUploadSubmit,
            confirmDeletePortfolioItem,
            startEditPortfolioItem,
            cancelEditPortfolioItem,
            savePortfolioItemEdit,
            loadVendorEnquiries,
            setEnquiryFilter,
            updateEnquiryStatus,
            renderEnquiriesList,
            openPreviewModal,
            closePreviewModal,
            bindEvents,
        };
    }

    if (typeof document !== "undefined") {
        document.addEventListener("DOMContentLoaded", async () => {
            const controller = createDashboardController();
            controller.bindEvents();
            const session = await controller.loadVendorProfile();
            if (session && session.authenticated) {
                await Promise.all([
                    controller.loadVendorPortfolio(),
                    controller.loadVendorEnquiries(),
                ]);
            }
        });
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            CSRF_COOKIE_NAME,
            MAX_PORTFOLIO_FILE_BYTES,
            DEFAULT_MAX_PORTFOLIO_IMAGES,
            DEFAULT_ENQUIRY_FETCH_LIMIT,
            ENQUIRY_STATUSES,
            ENQUIRY_STATUS_LABELS,
            CANONICAL_CATEGORY_SLUGS,
            getApiBaseUrl,
            buildBackendUrl,
            getCookieValue,
            buildRequestInit,
            validateProfileUpdateValues,
            validatePortfolioFile,
            validatePortfolioQueueEntry,
            validatePortfolioEditValues,
            derivePortfolioTitle,
            normalizeEnquiryStatus,
            computeEnquiryStatusCounts,
            filterEnquiriesByStatus,
            formatEnquiryDate,
            isSafeEmailAddress,
            isSafePhoneValue,
            createDashboardController,
        };
    }
})();
