const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
    CSRF_COOKIE_NAME,
    MAX_PORTFOLIO_FILE_BYTES,
    DEFAULT_MAX_PORTFOLIO_IMAGES,
    CANONICAL_CATEGORY_SLUGS,
    buildRequestInit,
    validateProfileUpdateValues,
    validatePortfolioFile,
    validatePortfolioQueueEntry,
    validatePortfolioEditValues,
    derivePortfolioTitle,
    computeEnquiryStatusCounts,
    filterEnquiriesByStatus,
    createDashboardController,
} = require("../frontend/jsfiles/vendor-dashboard.js");

function makeElement(id, initial = {}) {
    const classes = new Set(initial.classes || []);
    const attrs = {};
    const children = [];
    return {
        id,
        value: initial.value ?? "",
        textContent: "",
        innerHTML: "",
        hidden: Boolean(initial.hidden),
        disabled: false,
        className: initial.className || "",
        classList: {
            add: (...names) => names.forEach((n) => classes.add(n)),
            remove: (...names) => names.forEach((n) => classes.delete(n)),
            toggle: (name, force) => {
                if (force === undefined) {
                    if (classes.has(name)) classes.delete(name);
                    else classes.add(name);
                } else if (force) classes.add(name);
                else classes.delete(name);
            },
            contains: (name) => classes.has(name),
        },
        setAttribute: (k, v) => {
            attrs[k] = String(v);
        },
        getAttribute: (k) => attrs[k],
        appendChild: (node) => children.push(node),
        children,
        addEventListener: () => {},
    };
}

function makeFakeDashboardDom() {
    const ids = [
        "dashboard-loading",
        "dashboard-unauthenticated",
        "unauth-message",
        "dashboard-content",
        "dashboard-logout-btn",
        "view-business-name",
        "view-category-city",
        "view-approval-badge",
        "view-approval-note",
        "view-incomplete-banner",
        "view-detail-business-name",
        "view-detail-owner-name",
        "view-detail-category",
        "view-detail-city",
        "view-detail-email",
        "view-detail-phone",
        "view-detail-website",
        "view-detail-approval",
        "view-detail-bio",
        "profile-edit-form",
        "edit-business-name",
        "edit-owner-name",
        "edit-category-slug",
        "edit-city",
        "edit-contact-email",
        "edit-contact-phone",
        "edit-website",
        "edit-bio",
        "profile-feedback",
        "save-profile-btn",
        "reset-profile-btn",
    ];
    const map = {};
    for (const id of ids) {
        map[id] = makeElement(id, {
            hidden: id !== "dashboard-loading",
            classes: id !== "dashboard-loading" ? ["hidden"] : [],
        });
    }
    return {
        cookie: "",
        elements: map,
        getElementById: (id) => map[id] || null,
        createElement: (tag) => ({ tagName: tag.toUpperCase() }),
    };
}

function jsonResponse(status, data) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => data,
    };
}

test("dashboard HTML loads config.js first, matches canonical slugs, and has no storage tokens", () => {
    const html = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "vendor-dashboard.html"),
        "utf8"
    );
    const js = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "jsfiles", "vendor-dashboard.js"),
        "utf8"
    );
    assert.equal(html.includes("localStorage"), false);
    assert.equal(html.includes("sessionStorage"), false);
    assert.equal(js.includes("localStorage"), false);
    assert.equal(js.includes("sessionStorage"), false);

    const cfgIdx = html.indexOf("/jsfiles/config.js");
    const jsIdx = html.indexOf("/jsfiles/vendor-dashboard.js");
    assert.ok(cfgIdx > 0 && jsIdx > cfgIdx);

    const slugs = [...html.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(slugs, [
        "wedding-decoration",
        "photography",
        "bridal-makeup",
        "venues-estates",
        "catering",
        "live-entertainment",
        "event-decor",
    ]);
    for (const s of slugs) {
        assert.ok(CANONICAL_CATEGORY_SLUGS.has(s));
    }
});

test("dashboard profile loader handles unauthenticated access and optional empty states", async () => {
    const dom = makeFakeDashboardDom();
    const unauthController = createDashboardController({
        document: dom,
        fetch: async () => jsonResponse(401, { status: "error", code: "unauthorized" }),
        window: { OCCASIA_CONFIG: { API_BASE_URL: "" } },
    });
    const unauthRes = await unauthController.loadVendorProfile();
    assert.equal(unauthRes.authenticated, false);
    assert.equal(dom.elements["dashboard-unauthenticated"].hidden, false);
    assert.equal(dom.elements["dashboard-content"].hidden, true);

    const pendingVendor = {
        business_name: "Marigold Events",
        owner_name: null,
        category_slug: "wedding-decoration",
        category_name: "Wedding Decoration",
        city: "Jaipur",
        contact_email: "hello@marigold.example",
        contact_phone: null,
        website_or_instagram: null,
        bio: null,
        approval_status: "pending",
    };
    const authController = createDashboardController({
        document: dom,
        fetch: async () => jsonResponse(200, { status: "success", vendor: pendingVendor }),
        window: { OCCASIA_CONFIG: { API_BASE_URL: "" } },
    });
    const authRes = await authController.loadVendorProfile();
    assert.equal(authRes.authenticated, true);
    assert.equal(dom.elements["dashboard-content"].hidden, false);
    assert.equal(dom.elements["view-approval-badge"].textContent, "Pending Approval");
    assert.equal(dom.elements["view-incomplete-banner"].hidden, false);
    assert.equal(dom.elements["view-detail-owner-name"].classList.contains("is-empty"), true);
    assert.equal(dom.elements["view-detail-bio"].classList.contains("is-empty"), true);
});

test("dashboard edits validate inputs, send PATCH with CSRF header, and preserve approval status", async () => {
    const dom = makeFakeDashboardDom();
    dom.cookie = `${CSRF_COOKIE_NAME}=csrf-dash-999`;
    const calls = [];
    let assignedUrl = null;

    const initialVendor = {
        business_name: "Marigold Events",
        owner_name: "",
        category_slug: "wedding-decoration",
        category_name: "Wedding Decoration",
        city: "Jaipur",
        contact_email: "hello@marigold.example",
        contact_phone: "",
        website_or_instagram: "",
        bio: "",
        approval_status: "pending",
    };

    const controller = createDashboardController({
        document: dom,
        fetch: async (url, init) => {
            calls.push({ url, init });
            if (url === "/api/vendor/me") {
                return jsonResponse(200, { status: "success", vendor: initialVendor });
            }
            if (url === "/api/vendor/profile") {
                const body = JSON.parse(init.body);
                return jsonResponse(200, {
                    status: "success",
                    vendor: {
                        ...initialVendor,
                        ...body,
                        category_name: "Photography",
                        approval_status: "pending",
                    },
                });
            }
            if (url === "/api/vendor/logout") {
                return jsonResponse(200, { status: "success" });
            }
            throw new Error(`Unexpected call: ${url}`);
        },
        window: {
            OCCASIA_CONFIG: { API_BASE_URL: "" },
            location: {
                assign: (u) => {
                    assignedUrl = u;
                },
            },
        },
    });

    await controller.loadVendorProfile();

    // Invalid input client validation must stop before fetch
    dom.elements["edit-contact-email"].value = "not-an-email";
    await controller.handleProfileSubmit();
    assert.equal(calls.length, 1);
    assert.equal(dom.elements["profile-feedback"].getAttribute("data-tone"), "error");

    // Valid update sends PATCH with CSRF and updates DOM
    dom.elements["edit-business-name"].value = "Marigold Fine Art";
    dom.elements["edit-owner-name"].value = "Meera Kapoor";
    dom.elements["edit-category-slug"].value = "photography";
    dom.elements["edit-city"].value = "Udaipur";
    dom.elements["edit-contact-email"].value = "studio@marigold.example";
    dom.elements["edit-contact-phone"].value = "+91 98765 43210";
    dom.elements["edit-website"].value = "https://instagram.com/marigold";
    dom.elements["edit-bio"].value = "Editorial destination wedding photography.";

    await controller.handleProfileSubmit();
    const patchCall = calls.find((c) => c.url === "/api/vendor/profile");
    assert.ok(patchCall);
    assert.equal(patchCall.init.method, "PATCH");
    assert.equal(patchCall.init.credentials, "include");
    assert.equal(patchCall.init.headers["X-CSRF-Token"], "csrf-dash-999");
    assert.equal(patchCall.init.headers["ngrok-skip-browser-warning"], "true");

    const sentPayload = JSON.parse(patchCall.init.body);
    assert.deepEqual(Object.keys(sentPayload).sort(), [
        "bio",
        "business_name",
        "category_slug",
        "city",
        "contact_email",
        "contact_phone",
        "owner_name",
        "website_or_instagram",
    ]);
    assert.equal(dom.elements["view-business-name"].textContent, "Marigold Fine Art");
    assert.equal(dom.elements["view-approval-badge"].textContent, "Pending Approval");
    assert.equal(dom.elements["view-incomplete-banner"].hidden, true);
    assert.equal(dom.elements["profile-feedback"].getAttribute("data-tone"), "success");

    // Logout triggers CSRF-protected POST and redirects to /registration
    await controller.handleLogout();
    const logoutCall = calls.find((c) => c.url === "/api/vendor/logout");
    assert.equal(logoutCall.init.headers["X-CSRF-Token"], "csrf-dash-999");
    assert.equal(assignedUrl, "/registration");
});

test("validateProfileUpdateValues rejects javascript URLs and invalid phones", () => {
    const badUrl = validateProfileUpdateValues({
        business_name: "Test Studio",
        category_slug: "catering",
        city: "Delhi",
        contact_email: "test@example.com",
        website_or_instagram: "javascript:alert(1)",
    });
    assert.ok(badUrl.error);

    const badPhone = validateProfileUpdateValues({
        business_name: "Test Studio",
        category_slug: "catering",
        city: "Delhi",
        contact_email: "test@example.com",
        contact_phone: "12",
    });
    assert.ok(badPhone.error);
});

function makeRichElement(tag = "DIV") {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    const el = {
        tagName: tag.toUpperCase(),
        id: "",
        name: "",
        type: "",
        value: "",
        checked: false,
        disabled: false,
        hidden: false,
        textContent: "",
        src: "",
        alt: "",
        href: "",
        files: [],
        dataset: {},
        style: {},
        children: [],
        parentNode: null,
        listeners,
        className: "",
        _innerHTML: "",
        get innerHTML() {
            return this._innerHTML;
        },
        set innerHTML(val) {
            this._innerHTML = String(val);
            if (val === "") {
                this.children = [];
            }
        },
        classList: {
            add: (...names) => names.forEach((n) => classes.add(n)),
            remove: (...names) => names.forEach((n) => classes.delete(n)),
            toggle: (n, force) => {
                if (force === undefined) {
                    if (classes.has(n)) classes.delete(n);
                    else classes.add(n);
                } else if (force) {
                    classes.add(n);
                } else {
                    classes.delete(n);
                }
            },
            contains: (n) => classes.has(n),
        },
        setAttribute: (k, v) => {
            attrs[k] = String(v);
        },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        addEventListener: (event, handler) => {
            if (!listeners[event]) listeners[event] = [];
            listeners[event].push(handler);
        },
        appendChild: (child) => {
            child.parentNode = el;
            el.children.push(child);
            return child;
        },
        remove: () => {
            if (el.parentNode && Array.isArray(el.parentNode.children)) {
                el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
            }
        },
        focus: () => {},
        click: () => {
            for (const fn of listeners.click || []) {
                fn({ preventDefault: () => {}, target: el, currentTarget: el });
            }
        },
        querySelector: () => null,
        querySelectorAll: () => [],
        closest: () => null,
    };
    return el;
}

function collectByPredicate(root, predicate, out = []) {
    if (!root) return out;
    if (predicate(root)) out.push(root);
    for (const child of root.children || []) {
        collectByPredicate(child, predicate, out);
    }
    return out;
}

function makePortfolioDashboardDom() {
    const base = makeFakeDashboardDom();
    const portfolioIds = [
        "portfolio-count-badge",
        "refresh-portfolio-btn",
        "portfolio-visibility-notice",
        "portfolio-feedback",
        "portfolio-upload-form",
        "portfolio-file-input",
        "portfolio-browse-btn",
        "portfolio-queue-list",
        "portfolio-upload-actions",
        "upload-portfolio-btn",
        "clear-queue-btn",
        "portfolio-loading",
        "portfolio-empty-state",
        "portfolio-grid",
        "portfolio-preview-modal",
        "preview-modal-title",
        "preview-modal-category",
        "preview-modal-image",
        "preview-modal-summary",
        "preview-modal-close",
        "preview-modal-backdrop",
        "enquiries-total-badge",
        "refresh-enquiries-btn",
        "enquiries-filter-bar",
        "enquiry-filter-all",
        "enquiry-filter-new",
        "enquiry-filter-read",
        "enquiry-filter-replied",
        "enquiry-filter-archived",
        "enquiry-count-all",
        "enquiry-count-new",
        "enquiry-count-read",
        "enquiry-count-replied",
        "enquiry-count-archived",
        "enquiries-feedback",
        "enquiries-loading",
        "enquiries-empty-state",
        "enquiries-empty-title",
        "enquiries-empty-desc",
        "enquiries-list",
        "enquiries-pagination",
        "enquiries-load-more-btn",
    ];
    for (const key of Object.keys(base.elements)) {
        const rich = makeRichElement(base.elements[key].tagName || "DIV");
        rich.id = key;
        rich.hidden = Boolean(base.elements[key].hidden);
        base.elements[key] = rich;
    }
    for (const id of portfolioIds) {
        const rich = makeRichElement(id.includes("btn") ? "BUTTON" : "DIV");
        rich.id = id;
        base.elements[id] = rich;
    }
    base.createElement = (tag) => makeRichElement(tag);
    base.body = makeRichElement("BODY");
    return base;
}

function makeFakeImageFile(name = "stage-decor.jpg", type = "image/jpeg", sizeBytes = 1024) {
    const bytes = new Uint8Array(sizeBytes);
    const blob = new Blob([bytes], { type });
    blob.name = name;
    return blob;
}

test("loadVendorPortfolio renders items, quota badge, and pending notice", async () => {
    const doc = makePortfolioDashboardDom();
    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" }, confirm: () => true },
        fetch: async (url) => {
            if (url === "/api/vendor/portfolio") {
                return jsonResponse(200, {
                    status: "ok",
                    count: 2,
                    max_images: 15,
                    approval_status: "pending",
                    items: [
                        {
                            id: "p1",
                            portfolio_title: "Royal Mandap",
                            category_slug: "wedding-decoration",
                            category_name: "Wedding Decoration",
                            style_summary: "Marigold and velvet drape.",
                            image_url: "https://example.supabase.co/storage/v1/object/sign/1.jpg",
                        },
                        {
                            id: "p2",
                            portfolio_title: "Sangeet Stage",
                            category_slug: "wedding-decoration",
                            category_name: "Wedding Decoration",
                            style_summary: "",
                            image_url: "https://example.supabase.co/storage/v1/object/sign/2.jpg",
                        },
                    ],
                });
            }
            throw new Error(`Unexpected URL: ${url}`);
        },
    });
    controller.state.vendor = {
        id: "v1",
        business_name: "Marigold Studio",
        category_slug: "wedding-decoration",
        approval_status: "pending",
    };

    const result = await controller.loadVendorPortfolio();
    assert.equal(result.ok, true);
    assert.equal(result.count, 2);
    assert.equal(doc.elements["portfolio-count-badge"].textContent, "2 / 15 Images");
    assert.equal(doc.elements["portfolio-empty-state"].hidden, true);
    assert.equal(doc.elements["portfolio-grid"].hidden, false);
    assert.equal(doc.elements["portfolio-grid"].children.length, 2);
    assert.match(doc.elements["portfolio-visibility-notice"].textContent, /pending admin approval/i);
});

test("loadVendorPortfolio shows empty state when vendor has zero images", async () => {
    const doc = makePortfolioDashboardDom();
    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetch: async () =>
            jsonResponse(200, {
                status: "ok",
                count: 0,
                max_images: 15,
                approval_status: "approved",
                items: [],
            }),
    });
    controller.state.vendor = { id: "v1", approval_status: "approved" };

    const result = await controller.loadVendorPortfolio();
    assert.equal(result.ok, true);
    assert.equal(result.count, 0);
    assert.equal(doc.elements["portfolio-count-badge"].textContent, "0 / 15 Images");
    assert.equal(doc.elements["portfolio-empty-state"].hidden, false);
    assert.equal(doc.elements["portfolio-grid"].hidden, true);
    assert.equal(doc.elements["portfolio-visibility-notice"].classList.contains("is-approved"), true);
});

test("validatePortfolioFile and validatePortfolioQueueEntry enforce format, 4MB limit, and title", () => {
    assert.equal(MAX_PORTFOLIO_FILE_BYTES, 4 * 1024 * 1024);
    assert.equal(DEFAULT_MAX_PORTFOLIO_IMAGES, 15);
    assert.equal(derivePortfolioTitle("royal_mandap-setup.webp"), "royal mandap setup");

    const badType = validatePortfolioFile({ name: "doc.pdf", type: "application/pdf", size: 500 });
    assert.ok(badType.error);

    const tooLarge = validatePortfolioFile({
        name: "huge.jpg",
        type: "image/jpeg",
        size: MAX_PORTFOLIO_FILE_BYTES + 1,
    });
    assert.ok(tooLarge.error);

    const validFile = validatePortfolioFile({ name: "ok.png", type: "image/png", size: 2048 });
    assert.equal(validFile.valid, true);
    assert.equal(validFile.error, undefined);

    const badEntry = validatePortfolioQueueEntry({
        file: { name: "ok.png", type: "image/png", size: 2048 },
        portfolio_title: "   ",
        category_slug: "photography",
        style_summary: "",
    });
    assert.ok(badEntry.error);
});

test("sequential multi-image upload sends FormData with CSRF header and no manual Content-Type", async () => {
    const doc = makePortfolioDashboardDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-upload-xyz`;
    const calls = [];
    let currentItems = [];

    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetch: async (url, init) => {
            calls.push({ url, init });
            if (url === "/api/vendor/portfolio" && init.method === "POST") {
                const idx = calls.filter((c) => c.init.method === "POST").length;
                const item = {
                    id: `new-${idx}`,
                    portfolio_title: init.body.get("portfolio_title"),
                    category_slug: init.body.get("category_slug"),
                    category_name: "Photography",
                    style_summary: init.body.get("style_summary"),
                    image_url: `https://example.supabase.co/signed/${idx}.jpg`,
                };
                currentItems = [item, ...currentItems];
                return jsonResponse(201, { status: "ok", message: "Uploaded.", item });
            }
            if (url === "/api/vendor/portfolio" && (!init.method || init.method === "GET")) {
                return jsonResponse(200, {
                    status: "ok",
                    count: currentItems.length,
                    max_images: 15,
                    approval_status: "pending",
                    items: currentItems,
                });
            }
            throw new Error(`Unexpected call: ${init.method} ${url}`);
        },
    });
    controller.state.vendor = {
        id: "v1",
        category_slug: "photography",
        approval_status: "pending",
    };

    controller.enqueuePortfolioFiles([
        makeFakeImageFile("candid-shot.jpg", "image/jpeg", 1024),
        makeFakeImageFile("bridal-portrait.png", "image/png", 2048),
    ]);
    assert.equal(controller.state.uploadQueue.length, 2);

    await controller.handlePortfolioUploadSubmit();

    const posts = calls.filter((c) => c.url === "/api/vendor/portfolio" && c.init.method === "POST");
    assert.equal(posts.length, 2);
    for (const post of posts) {
        assert.equal(post.init.credentials, "include");
        assert.equal(post.init.headers["X-CSRF-Token"], "csrf-upload-xyz");
        assert.equal(post.init.headers["ngrok-skip-browser-warning"], "true");
        assert.equal("Content-Type" in post.init.headers, false);
        assert.ok(post.init.body instanceof FormData);
    }
    assert.equal(controller.state.uploadQueue.length, 0);
    assert.equal(controller.state.portfolioItems.length, 2);
});

test("buildRequestInit omits Content-Type for FormData bodies", () => {
    const fd = new FormData();
    const init = buildRequestInit({
        method: "POST",
        body: fd,
        includeCsrf: true,
        cookieSource: `${CSRF_COOKIE_NAME}=token-123`,
    });
    assert.equal(init.credentials, "include");
    assert.equal(init.headers["X-CSRF-Token"], "token-123");
    assert.equal("Content-Type" in init.headers, false);
});

test("partial upload failure preserves failed queue items and reports failure cleanly", async () => {
    const doc = makePortfolioDashboardDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-partial`;
    let postCount = 0;

    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetch: async (url, init) => {
            if (url === "/api/vendor/portfolio" && init.method === "POST") {
                postCount += 1;
                if (postCount === 1) {
                    return jsonResponse(201, {
                        status: "ok",
                        message: "Uploaded.",
                        item: { id: "ok-1", portfolio_title: "First", image_url: "https://x/1.jpg" },
                    });
                }
                return jsonResponse(400, { status: "error", message: "Unsupported image dimensions." });
            }
            if (url === "/api/vendor/portfolio") {
                return jsonResponse(200, {
                    status: "ok",
                    count: 1,
                    max_images: 15,
                    approval_status: "pending",
                    items: [{ id: "ok-1", portfolio_title: "First", image_url: "https://x/1.jpg" }],
                });
            }
            throw new Error(`Unexpected: ${url}`);
        },
    });
    controller.state.vendor = { id: "v1", category_slug: "catering", approval_status: "pending" };

    controller.enqueuePortfolioFiles([
        makeFakeImageFile("first.jpg", "image/jpeg", 1024),
        makeFakeImageFile("second.jpg", "image/jpeg", 1024),
    ]);

    await controller.handlePortfolioUploadSubmit();

    assert.equal(controller.state.uploadQueue.length, 1);
    assert.equal(controller.state.uploadQueue[0].status, "error");
    assert.match(doc.elements["portfolio-feedback"].textContent, /1 photograph\(s\), while 1 failed/i);
});

test("inline delete confirmation requires explicit confirm before calling DELETE", async () => {
    const doc = makePortfolioDashboardDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-del-99`;
    const deletes = [];
    let items = [
        {
            id: "item-123",
            portfolio_title: "Stage Setup",
            category_slug: "wedding-decoration",
            category_name: "Wedding Decoration",
            style_summary: "Floral canopy",
            image_url: "https://example.supabase.co/signed/123.jpg",
        },
    ];

    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetch: async (url, init) => {
            if (url === "/api/vendor/portfolio" && (!init.method || init.method === "GET")) {
                return jsonResponse(200, {
                    status: "ok",
                    count: items.length,
                    max_images: 15,
                    approval_status: "approved",
                    items,
                });
            }
            if (url === "/api/vendor/portfolio/item-123" && init.method === "DELETE") {
                deletes.push(init);
                items = [];
                return jsonResponse(200, {
                    status: "ok",
                    message: "Portfolio image deleted.",
                    deleted_id: "item-123",
                    storage_cleaned: true,
                });
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
        },
    });
    controller.state.vendor = { id: "v1", approval_status: "approved" };

    await controller.loadVendorPortfolio();
    const buttonsBefore = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON");
    const deleteBtn = buttonsBefore.find((b) => b.textContent === "Delete");
    assert.ok(deleteBtn);

    deleteBtn.click();
    assert.equal(deletes.length, 0);

    const buttonsConfirm = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON");
    const cancelBtn = buttonsConfirm.find((b) => b.textContent === "Cancel");
    assert.ok(cancelBtn);
    cancelBtn.click();
    assert.equal(deletes.length, 0);

    const buttonsAfterCancel = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON");
    buttonsAfterCancel.find((b) => b.textContent === "Delete").click();

    const buttonsConfirmAgain = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON");
    const confirmDeleteBtn = buttonsConfirmAgain.find((b) => b.textContent === "Confirm Delete");
    assert.ok(confirmDeleteBtn);
    confirmDeleteBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.equal(deletes.length, 1);
    assert.equal(deletes[0].credentials, "include");
    assert.equal(deletes[0].headers["X-CSRF-Token"], "csrf-del-99");
    assert.equal(controller.state.portfolioItems.length, 0);
});

test("maximum 15-image quota enforces limit when uploading and queueing at capacity", async () => {
    const doc = makePortfolioDashboardDom();
    let fetchCalled = false;
    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetch: async () => {
            fetchCalled = true;
            return jsonResponse(200, {});
        },
    });
    controller.state.vendor = { id: "v1", category_slug: "catering", approval_status: "approved" };
    controller.state.maxImages = 15;
    controller.state.portfolioItems = Array.from({ length: 14 }, (_, idx) => ({
        id: `id-${idx}`,
        portfolio_title: `Item ${idx}`,
        image_url: `https://x/${idx}.jpg`,
    }));

    controller.enqueuePortfolioFiles([
        makeFakeImageFile("allowed.jpg", "image/jpeg", 1024),
        makeFakeImageFile("over-limit.jpg", "image/jpeg", 1024),
    ]);
    assert.match(doc.elements["portfolio-feedback"].textContent, /1 remaining portfolio slot/i);

    await controller.handlePortfolioUploadSubmit();
    assert.equal(fetchCalled, false);
    assert.match(doc.elements["portfolio-feedback"].textContent, /1 remaining portfolio slot/i);

    controller.clearUploadQueue();
    controller.state.portfolioItems.push({
        id: "id-14",
        portfolio_title: "Item 14",
        image_url: "https://x/14.jpg",
    });
    controller.enqueuePortfolioFiles([makeFakeImageFile("blocked.jpg", "image/jpeg", 1024)]);
    assert.equal(controller.state.uploadQueue.length, 0);
    assert.match(doc.elements["portfolio-feedback"].textContent, /Maximum portfolio limit of 15/i);
});

test("preview modal opens and closes cleanly", () => {
    const doc = makePortfolioDashboardDom();
    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetchImpl: async () => jsonResponse(200, {}),
    });

    controller.openPreviewModal({
        id: "img-1",
        portfolio_title: "Evening Stage",
        category_name: "Wedding Decoration",
        style_summary: "Warm fairy lights",
        image_url: "https://example.supabase.co/signed/evening.jpg",
    });

    assert.equal(doc.elements["portfolio-preview-modal"].hidden, false);
    assert.equal(doc.elements["preview-modal-title"].textContent, "Evening Stage");
    assert.equal(doc.elements["preview-modal-image"].src, "https://example.supabase.co/signed/evening.jpg");

    controller.closePreviewModal();
    assert.equal(doc.elements["portfolio-preview-modal"].hidden, true);
});

test("vendor dashboard HTML and JS include portfolio controls without browser token storage", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const html = fs.readFileSync(path.join(__dirname, "../frontend/vendor-dashboard.html"), "utf8");
    const js = fs.readFileSync(path.join(__dirname, "../frontend/jsfiles/vendor-dashboard.js"), "utf8");

    assert.match(html, /id="portfolio-section"/);
    assert.match(html, /id="portfolio-count-badge"/);
    assert.match(html, /id="portfolio-upload-form"/);
    assert.match(html, /id="portfolio-grid"/);
    assert.match(html, /id="portfolio-preview-modal"/);
    assert.equal(/localStorage|sessionStorage/.test(js), false);
});

test("validatePortfolioEditValues validates title and summary lengths", () => {
    const badTitle = validatePortfolioEditValues({ portfolio_title: " ", style_summary: "Ok" });
    assert.ok(badTitle.error);

    const longTitle = validatePortfolioEditValues({
        portfolio_title: "A".repeat(121),
        style_summary: "",
    });
    assert.ok(longTitle.error);

    const longSummary = validatePortfolioEditValues({
        portfolio_title: "Valid Stage",
        style_summary: "S".repeat(501),
    });
    assert.ok(longSummary.error);

    const valid = validatePortfolioEditValues({
        portfolio_title: "  Marigold Mandap  ",
        style_summary: "  Warm brass lanterns  ",
    });
    assert.equal(valid.error, undefined);
    assert.deepEqual(valid.payload, {
        portfolio_title: "Marigold Mandap",
        style_summary: "Warm brass lanterns",
    });
});

test("portfolio card edit opens inline form, cancels cleanly, and saves PATCH with CSRF", async () => {
    const doc = makePortfolioDashboardDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-edit-77`;
    const patches = [];
    let items = [
        {
            id: "item-edit-1",
            portfolio_title: "Original Stage",
            category_slug: "wedding-decoration",
            category_name: "Wedding Decoration",
            style_summary: "Warm drapes",
            image_url: "https://example.supabase.co/signed/edit-1.jpg",
        },
    ];

    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetch: async (url, init) => {
            if (url === "/api/vendor/portfolio" && (!init.method || init.method === "GET")) {
                return jsonResponse(200, {
                    status: "ok",
                    count: items.length,
                    max_images: 15,
                    approval_status: "approved",
                    items,
                });
            }
            if (url === "/api/vendor/portfolio/item-edit-1" && init.method === "PATCH") {
                const body = JSON.parse(init.body);
                patches.push({ init, body });
                items = [
                    {
                        ...items[0],
                        portfolio_title: body.portfolio_title,
                        style_summary: body.style_summary,
                    },
                ];
                return jsonResponse(200, {
                    status: "success",
                    message: "Portfolio photograph details updated.",
                    item: items[0],
                });
            }
            throw new Error(`Unexpected call: ${init.method} ${url}`);
        },
    });
    controller.state.vendor = { id: "v1", approval_status: "approved" };

    await controller.loadVendorPortfolio();
    const initialButtons = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON");
    const editBtn = initialButtons.find((b) => b.textContent === "Edit");
    assert.ok(editBtn);

    // Clicking Edit opens inline form and Cancel aborts without PATCH
    editBtn.click();
    assert.equal(controller.state.editingId, "item-edit-1");
    const buttonsDuringEdit = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON");
    const cancelBtn = buttonsDuringEdit.find((b) => b.textContent === "Cancel");
    assert.ok(cancelBtn);
    cancelBtn.click();
    assert.equal(controller.state.editingId, null);
    assert.equal(patches.length, 0);

    // Re-open Edit, modify fields via DOM inputs, validate invalid length then save valid edit
    const buttonsAgain = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON");
    buttonsAgain.find((b) => b.textContent === "Edit").click();

    const titleInput = collectByPredicate(
        doc.elements["portfolio-grid"],
        (el) => el.id === "edit-portfolio-title-item-edit-1"
    )[0];
    const summaryInput = collectByPredicate(
        doc.elements["portfolio-grid"],
        (el) => el.id === "edit-portfolio-summary-item-edit-1"
    )[0];
    assert.ok(titleInput);
    assert.ok(summaryInput);
    assert.equal(titleInput.value, "Original Stage");
    assert.equal(summaryInput.value, "Warm drapes");

    // Client validation rejects invalid short title without PATCH
    titleInput.value = "X";
    for (const fn of titleInput.listeners.input || []) fn();
    const saveBtnBad = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON").find(
        (b) => b.textContent === "Save Changes"
    );
    saveBtnBad.click();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(patches.length, 0);
    assert.match(controller.state.editError, /between 2 and 120/i);

    // Valid edit sends PATCH with CSRF header, refreshes list, and preserves category & image URL
    const titleInputValid = collectByPredicate(
        doc.elements["portfolio-grid"],
        (el) => el.id === "edit-portfolio-title-item-edit-1"
    )[0];
    const summaryInputValid = collectByPredicate(
        doc.elements["portfolio-grid"],
        (el) => el.id === "edit-portfolio-summary-item-edit-1"
    )[0];
    titleInputValid.value = "Updated Royal Stage";
    for (const fn of titleInputValid.listeners.input || []) fn();
    summaryInputValid.value = "Lotus garlands and warm uplighting";
    for (const fn of summaryInputValid.listeners.input || []) fn();

    const saveBtnValid = collectByPredicate(doc.elements["portfolio-grid"], (el) => el.tagName === "BUTTON").find(
        (b) => b.textContent === "Save Changes"
    );
    saveBtnValid.click();
    await new Promise((resolve) => setTimeout(resolve, 15));

    assert.equal(patches.length, 1);
    assert.equal(patches[0].init.credentials, "include");
    assert.equal(patches[0].init.headers["X-CSRF-Token"], "csrf-edit-77");
    assert.equal(patches[0].init.headers["ngrok-skip-browser-warning"], "true");
    assert.deepEqual(patches[0].body, {
        portfolio_title: "Updated Royal Stage",
        style_summary: "Lotus garlands and warm uplighting",
    });
    assert.equal(controller.state.editingId, null);
    assert.equal(controller.state.portfolioItems[0].portfolio_title, "Updated Royal Stage");
    assert.equal(controller.state.portfolioItems[0].category_slug, "wedding-decoration");
    assert.equal(
        controller.state.portfolioItems[0].image_url,
        "https://example.supabase.co/signed/edit-1.jpg"
    );
    assert.match(doc.elements["portfolio-feedback"].textContent, /details updated/i);
});

test("portfolio card edit preserves inputs and surfaces error when PATCH fails", async () => {
    const doc = makePortfolioDashboardDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-edit-err`;
    const controller = createDashboardController({
        document: doc,
        window: { location: { href: "" } },
        fetch: async (url, init) => {
            if (url === "/api/vendor/portfolio/item-err" && init.method === "PATCH") {
                return jsonResponse(400, {
                    status: "error",
                    message: "Portfolio title failed server validation.",
                });
            }
            throw new Error(`Unexpected call: ${url}`);
        },
    });
    controller.state.vendor = { id: "v1", approval_status: "pending" };
    controller.state.portfolioItems = [
        {
            id: "item-err",
            portfolio_title: "Old Title",
            category_slug: "catering",
            category_name: "Catering",
            style_summary: "",
            image_url: "https://example.supabase.co/signed/err.jpg",
        },
    ];

    controller.startEditPortfolioItem(controller.state.portfolioItems[0]);
    controller.state.editTitle = "New Candidate Title";
    const result = await controller.savePortfolioItemEdit("item-err");

    assert.equal(result.ok, false);
    assert.equal(controller.state.editingId, "item-err");
    assert.equal(controller.state.editTitle, "New Candidate Title");
    assert.match(controller.state.editError, /server validation/i);
    assert.match(doc.elements["portfolio-feedback"].textContent, /server validation/i);
});

test("vendor dashboard HTML and CSS include responsive Enquiries Inbox section without touching category options", () => {
    const html = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "vendor-dashboard.html"),
        "utf8"
    );
    const css = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "css", "vendor-dashboard.css"),
        "utf8"
    );
    assert.match(html, /id="enquiries-section"/);
    assert.match(html, /id="enquiry-filter-all"/);
    assert.match(html, /id="enquiry-filter-new"/);
    assert.match(html, /id="enquiry-filter-read"/);
    assert.match(html, /id="enquiry-filter-replied"/);
    assert.match(html, /id="enquiry-filter-archived"/);
    assert.match(html, /id="enquiries-list"/);
    assert.match(css, /\.enquiry-filter-bar/);
    assert.match(css, /\.enquiry-card\.is-new/);
    assert.match(css, /@media\s*\(max-width:\s*720px\)[\s\S]*\.enquiry-card-actions/);
});

test("computeEnquiryStatusCounts and filterEnquiriesByStatus categorize enquiries cleanly", () => {
    const sample = [
        { id: "e1", status: "new" },
        { id: "e2", status: "NEW" },
        { id: "e3", status: "read" },
        { id: "e4", status: "replied" },
        { id: "e5", status: "archived" },
    ];
    assert.deepEqual(computeEnquiryStatusCounts(sample), {
        all: 5,
        new: 2,
        read: 1,
        replied: 1,
        archived: 1,
    });
    assert.equal(filterEnquiriesByStatus(sample, "all").length, 5);
    assert.deepEqual(
        filterEnquiriesByStatus(sample, "new").map((e) => e.id),
        ["e1", "e2"]
    );
    assert.deepEqual(
        filterEnquiriesByStatus(sample, "replied").map((e) => e.id),
        ["e4"]
    );
});

test("vendor enquiries inbox loads authenticated enquiries, filters by status, links portfolio previews, and updates status with CSRF", async () => {
    const doc = makePortfolioDashboardDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-enq-101`;
    const calls = [];
    const portfolioImgId = "11111111-1111-4111-8111-111111111111";

    let serverEnquiries = [
        {
            id: "enq-1",
            vendor_id: "v-auth-1",
            portfolio_image_id: portfolioImgId,
            customer_name: "Ananya Kapoor",
            customer_email: "ananya@example.com",
            customer_phone: "+91 98765 43210",
            event_date: "2027-02-14",
            message: "We love this floral courtyard mandap for our February celebration.",
            status: "new",
            created_at: "2026-12-18T10:00:00Z",
            updated_at: "2026-12-18T10:00:00Z",
        },
        {
            id: "enq-2",
            vendor_id: "v-auth-1",
            portfolio_image_id: "missing-img-uuid",
            customer_name: "Rohan Verma",
            customer_email: "rohan@example.com",
            customer_phone: null,
            event_date: null,
            message: "Checking availability for December 2027.",
            status: "read",
            created_at: "2026-12-17T09:30:00Z",
            updated_at: "2026-12-17T11:00:00Z",
        },
    ];

    const controller = createDashboardController({
        document: doc,
        window: { OCCASIA_CONFIG: { API_BASE_URL: "" } },
        fetch: async (url, init = {}) => {
            calls.push({ url, method: init.method || "GET", init });
            if (url === "/api/vendor/portfolio") {
                return jsonResponse(200, {
                    status: "success",
                    count: 1,
                    max_images: 15,
                    approval_status: "approved",
                    items: [
                        {
                            id: portfolioImgId,
                            portfolio_title: "Royal Marigold Mandap",
                            category_slug: "wedding-decoration",
                            category_name: "Wedding Decoration",
                            style_summary: "Marigold & brass pillars",
                            image_url: "https://signed.example/mandap-1.jpg",
                        },
                    ],
                });
            }
            if (url.startsWith("/api/vendor/enquiries?") && (init.method || "GET") === "GET") {
                return jsonResponse(200, {
                    status: "success",
                    enquiries: serverEnquiries,
                    count: serverEnquiries.length,
                    limit: 100,
                    offset: 0,
                    has_more: false,
                    active_status: "all",
                });
            }
            if (url === "/api/vendor/enquiries/enq-1" && init.method === "PATCH") {
                const body = JSON.parse(init.body);
                serverEnquiries = serverEnquiries.map((row) =>
                    row.id === "enq-1" ? { ...row, status: body.status } : row
                );
                return jsonResponse(200, {
                    status: "success",
                    message: "Enquiry status updated.",
                    enquiry: serverEnquiries[0],
                });
            }
            throw new Error(`Unexpected request: ${init.method || "GET"} ${url}`);
        },
    });
    controller.bindEvents();
    controller.state.vendor = { id: "v-auth-1", approval_status: "approved" };

    await Promise.all([controller.loadVendorPortfolio(), controller.loadVendorEnquiries()]);

    // Verify GET never sends browser vendor_id parameter and sends credentials
    const getEnqCall = calls.find((c) => c.url.startsWith("/api/vendor/enquiries?"));
    assert.ok(getEnqCall);
    assert.equal(getEnqCall.url.includes("vendor_id"), false);
    assert.equal(getEnqCall.init.credentials, "include");
    assert.equal(getEnqCall.init.headers["ngrok-skip-browser-warning"], "true");

    // Counts and cards rendered accurately
    assert.equal(doc.elements["enquiry-count-all"].textContent, "2");
    assert.equal(doc.elements["enquiry-count-new"].textContent, "1");
    assert.equal(doc.elements["enquiry-count-read"].textContent, "1");
    assert.equal(doc.elements["enquiry-count-replied"].textContent, "0");
    assert.equal(doc.elements["enquiry-count-archived"].textContent, "0");
    assert.equal(doc.elements["enquiries-total-badge"].textContent, "2 Enquiries · 1 New");
    assert.equal(doc.elements["enquiries-list"].children.length, 2);

    const firstCard = doc.elements["enquiries-list"].children[0];
    const allTexts = collectByPredicate(firstCard, (el) => Boolean(el.textContent)).map(
        (el) => el.textContent
    );
    assert.ok(allTexts.includes("Ananya Kapoor"));
    assert.ok(allTexts.includes("ananya@example.com"));
    assert.ok(allTexts.includes("+91 98765 43210"));
    assert.ok(allTexts.includes("Royal Marigold Mandap"));
    assert.ok(allTexts.some((t) => t.includes("February celebration")));
    assert.ok(allTexts.some((t) => t.startsWith("Submitted ")));

    // Preview button inside linked portfolio reference opens preview modal
    const previewBtn = collectByPredicate(
        firstCard,
        (el) => el.tagName === "BUTTON" && el.textContent === "Preview"
    )[0];
    assert.ok(previewBtn);
    previewBtn.click();
    assert.equal(doc.elements["portfolio-preview-modal"].hidden, false);
    assert.equal(doc.elements["preview-modal-title"].textContent, "Royal Marigold Mandap");

    // Filter tabs switch cleanly including contextual empty state
    doc.elements["enquiry-filter-replied"].click();
    assert.equal(doc.elements["enquiries-list"].hidden, true);
    assert.equal(doc.elements["enquiries-empty-state"].hidden, false);
    assert.equal(doc.elements["enquiries-empty-title"].textContent, "No Replied Enquiries");

    doc.elements["enquiry-filter-all"].click();
    assert.equal(doc.elements["enquiries-list"].children.length, 2);

    // Update status from New -> Replied via card button
    const repliedActionBtn = collectByPredicate(
        doc.elements["enquiries-list"].children[0],
        (el) => el.tagName === "BUTTON" && el.textContent === "Replied"
    )[0];
    assert.ok(repliedActionBtn);
    repliedActionBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 15));

    const patchCall = calls.find(
        (c) => c.url === "/api/vendor/enquiries/enq-1" && c.method === "PATCH"
    );
    assert.ok(patchCall);
    assert.equal(patchCall.init.credentials, "include");
    assert.equal(patchCall.init.headers["X-CSRF-Token"], "csrf-enq-101");
    assert.deepEqual(JSON.parse(patchCall.init.body), { status: "replied" });
    assert.equal(doc.elements["enquiry-count-new"].textContent, "0");
    assert.equal(doc.elements["enquiry-count-replied"].textContent, "1");
    assert.equal(doc.elements["enquiries-feedback"].getAttribute("data-tone"), "success");
    assert.match(doc.elements["enquiries-feedback"].textContent, /Replied/);
});

test("vendor enquiries inbox handles 401 refresh retry, error feedback, empty state, and Load More pagination", async () => {
    const doc = makePortfolioDashboardDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-enq-202`;
    let patchAttempts = 0;

    const controller = createDashboardController({
        document: doc,
        window: { OCCASIA_CONFIG: { API_BASE_URL: "" } },
        fetch: async (url, init = {}) => {
            if (url === "/api/vendor/enquiries?status=all&limit=100&offset=0") {
                return jsonResponse(200, {
                    status: "success",
                    enquiries: [
                        {
                            id: "enq-page-1",
                            customer_name: "Priya Nair",
                            customer_email: "priya@example.com",
                            message: "Page 1 enquiry.",
                            status: "new",
                            created_at: "2026-12-18T08:00:00Z",
                        },
                    ],
                    count: 1,
                    limit: 100,
                    offset: 0,
                    has_more: true,
                    active_status: "all",
                });
            }
            if (url === "/api/vendor/enquiries?status=all&limit=100&offset=1") {
                return jsonResponse(200, {
                    status: "success",
                    enquiries: [
                        {
                            id: "enq-page-2",
                            customer_name: "Dev Mehta",
                            customer_email: "dev@example.com",
                            message: "Page 2 enquiry.",
                            status: "archived",
                            created_at: "2026-12-16T08:00:00Z",
                        },
                    ],
                    count: 1,
                    limit: 100,
                    offset: 1,
                    has_more: false,
                    active_status: "all",
                });
            }
            if (url === "/api/vendor/refresh" && init.method === "POST") {
                return jsonResponse(200, { status: "success", vendor: { id: "v2" } });
            }
            if (url === "/api/vendor/enquiries/enq-page-1" && init.method === "PATCH") {
                patchAttempts += 1;
                if (patchAttempts === 1) {
                    return jsonResponse(401, { status: "error", code: "unauthorized" });
                }
                return jsonResponse(500, {
                    status: "error",
                    message: "Temporary error updating enquiry status.",
                });
            }
            throw new Error(`Unexpected request: ${init.method || "GET"} ${url}`);
        },
    });
    controller.bindEvents();
    controller.state.vendor = { id: "v2", approval_status: "approved" };

    // Load page 1 -> shows Load More button
    await controller.loadVendorEnquiries();
    assert.equal(doc.elements["enquiries-pagination"].hidden, false);

    // Load More appends page 2 and hides pagination when has_more becomes false
    await controller.loadVendorEnquiries({ append: true });
    assert.equal(controller.state.enquiries.length, 2);
    assert.equal(doc.elements["enquiries-pagination"].hidden, true);
    assert.equal(doc.elements["enquiry-count-all"].textContent, "2");
    assert.equal(doc.elements["enquiry-count-archived"].textContent, "1");

    // PATCH retries after 401 refresh, then surfaces 500 error cleanly without mutating status
    const patchRes = await controller.updateEnquiryStatus("enq-page-1", "read");
    assert.equal(patchRes.ok, false);
    assert.equal(patchAttempts, 2);
    assert.equal(controller.state.enquiries[0].status, "new");
    assert.equal(doc.elements["enquiries-feedback"].getAttribute("data-tone"), "error");
    assert.match(doc.elements["enquiries-feedback"].textContent, /Temporary error/);
});
