const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { afterEach, beforeEach, test } = require("node:test");
const { createServer } = require("./server");
const { createPasswordResetEmailSender, createWelcomeEmailSender } = require("./welcome-email");

let directory;
let dataFile;
let server;
let baseUrl;
let welcomeEmailStatus;
let welcomeEmailRecipients;
let googleIdentity;
let passwordResetCode;
let passwordResetRecipients;

beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "gathered-table-"));
    dataFile = path.join(directory, "accounts.json");
    welcomeEmailStatus = "sent";
    welcomeEmailRecipients = [];
    passwordResetCode = null;
    passwordResetRecipients = [];
    googleIdentity = {
        sub: "google-account-1",
        email: "google@example.com",
        email_verified: true,
        name: "Google Account"
    };
    server = createServer({
        dataFile,
        googleClientId: "test-google-client-id",
        googleIdTokenVerifier: async (credential, audience) => {
            assert.equal(audience, "test-google-client-id");
            if (credential !== "signed-google-credential") {
                throw new Error("Invalid Google credential.");
            }
            return googleIdentity;
        },
        welcomeEmailSender: async (user) => {
            welcomeEmailRecipients.push(user.email);
            return { status: welcomeEmailStatus };
        },
        passwordResetEmailSender: async (user, code) => {
            passwordResetRecipients.push(user.email);
            passwordResetCode = code;
            return { status: "sent" };
        }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
    if (server) {
        server.closeAllConnections();
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    fs.rmSync(directory, { recursive: true, force: true });
});

async function postJson(route, body, cookie) {
    const headers = { "Content-Type": "application/json" };
    if (cookie) {
        headers.Cookie = cookie;
    }
    return fetch(`${baseUrl}${route}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body)
    });
}

function sessionFrom(response) {
    return response.headers.get("set-cookie").split(";")[0];
}

test("signup signs in, stores only a password hash, and protects recipe and favorite APIs", async () => {
    const signup = await postJson("/api/signup", {
        name: "Asha Rao",
        email: "ASHA@example.com",
        password: "my-secure-pass"
    });
    assert.equal(signup.status, 201);
    const { user, welcomeEmail } = await signup.json();
    assert.deepEqual(welcomeEmail, { status: "sent" });
    assert.deepEqual(welcomeEmailRecipients, ["asha@example.com"]);
    assert.equal(user.email, "asha@example.com");
    assert.equal(user.name, "Asha Rao");
    assert.equal(user.address, "Banjara Hills, Hyderabad, Telangana");
    assert.equal(user.avatarDataUrl, null);

    const cookie = sessionFrom(signup);
    assert.match(signup.headers.get("set-cookie"), /HttpOnly/);
    const recipesResponse = await fetch(`${baseUrl}/api/recipes`, { headers: { Cookie: cookie } });
    const catalogue = await recipesResponse.json();
    assert.equal(recipesResponse.status, 200);
    assert.ok(catalogue.recipes.length > 0);
    assert.deepEqual(catalogue.favorites, []);

    const favoriteResponse = await fetch(`${baseUrl}/api/favorites/masala-dosa`, {
        method: "PUT",
        headers: { Cookie: cookie }
    });
    assert.deepEqual(await favoriteResponse.json(), { favorites: ["masala-dosa"] });

    const stored = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    assert.equal(stored.users[0].password, undefined);
    assert.notEqual(stored.users[0].passwordHash, "my-secure-pass");
    assert.deepEqual(stored.users[0].favorites, ["masala-dosa"]);
});

test("signup remains successful when welcome email delivery fails", async () => {
    welcomeEmailStatus = "failed";
    const response = await postJson("/api/signup", {
        name: "Asha Rao",
        email: "mail-failure@example.com",
        password: "my-secure-pass"
    });
    const payload = await response.json();

    assert.equal(response.status, 201);
    assert.deepEqual(payload.welcomeEmail, { status: "failed" });
    assert.equal(payload.user.email, "mail-failure@example.com");
});

test("welcome email sender handles missing SMTP settings and sends an inline logo", async () => {
    const missingConfigurationSender = createWelcomeEmailSender({
        env: {},
        createTransport() {
            throw new Error("Transport must not be created without configuration.");
        },
        logger: { error() {} }
    });

    assert.deepEqual(await missingConfigurationSender({
        name: "Asha Rao",
        email: "asha@example.com"
    }), { status: "not-configured" });

    let message;
    const sender = createWelcomeEmailSender({
        env: {
            SMTP_HOST: "smtp.example.com",
            SMTP_PORT: "465",
            SMTP_USER: "sender",
            SMTP_PASSWORD: "password",
            EMAIL_FROM: "Luma Eats <hello@example.com>",
            PUBLIC_SITE_URL: "https://luma.example/"
        },
        createTransport(options) {
            assert.equal(options.secure, true);
            return {
                async sendMail(mail) {
                    message = mail;
                }
            };
        },
        logger: { error() {} }
    });
    assert.deepEqual(await sender({
        name: "<Asha&Chef>",
        email: "asha@example.com"
    }), { status: "sent" });
    assert.equal(message.to, "asha@example.com");
    assert.equal(message.attachments[0].cid, "luma-eats-logo");
    assert.equal(message.attachments[0].filename, "luma-eats-logo.png");
    assert.match(message.html, /&lt;Asha&amp;Chef&gt;/);
    assert.match(message.html, /href="https:\/\/luma\.example\/"/);
});

test("password reset email sender delivers a verification code and reports missing SMTP configuration", async () => {
    const unconfiguredSender = createPasswordResetEmailSender({
        env: {},
        createTransport() {
            throw new Error("Transport must not be created without configuration.");
        },
        logger: { error() {} }
    });
    assert.equal(unconfiguredSender.isConfigured(), false);
    assert.deepEqual(await unconfiguredSender({ email: "asha@example.com" }, "123456"), {
        status: "not-configured"
    });

    let message;
    const sender = createPasswordResetEmailSender({
        env: {
            SMTP_HOST: "smtp.example.com",
            SMTP_PORT: "465",
            SMTP_USER: "sender",
            SMTP_PASSWORD: "password",
            EMAIL_FROM: "Luma Eats <hello@example.com>"
        },
        createTransport(options) {
            assert.equal(options.secure, true);
            return {
                async sendMail(mail) {
                    message = mail;
                }
            };
        },
        logger: { error() {} }
    });
    assert.equal(sender.isConfigured(), true);
    assert.deepEqual(await sender({ email: "asha@example.com" }, "123456"), { status: "sent" });
    assert.equal(message.to, "asha@example.com");
    assert.match(message.subject, /password reset code/i);
    assert.match(message.text, /123456/);
    assert.match(message.html, /123456/);
});

test("login rejects incorrect passwords and successful login restores the saved account", async () => {
    await postJson("/api/signup", {
        name: "Sam",
        email: "sam@example.com",
        password: "correct-horse"
    });

    const failed = await postJson("/api/login", {
        email: "sam@example.com",
        password: "wrong-password"
    });
    assert.equal(failed.status, 401);
    assert.equal((await failed.json()).error, "Email or password is incorrect.");

    const login = await postJson("/api/login", {
        email: "SAM@example.com",
        password: "correct-horse"
    });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).user.email, "sam@example.com");
    const session = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: sessionFrom(login) } });
    assert.equal((await session.json()).user.name, "Sam");
});

test("email verification resets a password and revokes existing sessions", async () => {
    const signup = await postJson("/api/signup", {
        name: "Asha Rao",
        email: "reset@example.com",
        password: "original-password"
    });
    const existingCookie = sessionFrom(signup);

    const request = await postJson("/api/password-reset/request", { email: "RESET@example.com" });
    assert.equal(request.status, 200);
    assert.deepEqual(await request.json(), {
        message: "If an account exists for that email, a reset code will be sent. Check your inbox and spam folder; if it does not arrive, wait a minute before trying again."
    });
    assert.match(passwordResetCode, /^\d{6}$/);
    assert.deepEqual(passwordResetRecipients, ["reset@example.com"]);
    const storedReset = JSON.parse(fs.readFileSync(dataFile, "utf8")).passwordResets[0];
    assert.equal(storedReset.code, undefined);
    assert.equal(storedReset.codeHash.length, 64);

    const reset = await postJson("/api/password-reset/confirm", {
        email: "reset@example.com",
        code: passwordResetCode,
        password: "new-password-123"
    });
    assert.equal(reset.status, 200);
    assert.match((await reset.json()).message, /Please sign in/);
    const revokedSession = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: existingCookie } });
    assert.equal((await revokedSession.json()).user, null);

    const oldLogin = await postJson("/api/login", {
        email: "reset@example.com",
        password: "original-password"
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await postJson("/api/login", {
        email: "reset@example.com",
        password: "new-password-123"
    });
    assert.equal(newLogin.status, 200);
});

test("password reset does not reveal unknown email addresses and expires codes after repeated failures", async () => {
    await postJson("/api/signup", {
        name: "Sam",
        email: "reset-attempts@example.com",
        password: "original-password"
    });
    const knownEmailResponse = await postJson("/api/password-reset/request", {
        email: "reset-attempts@example.com"
    });
    const unknownEmailResponse = await postJson("/api/password-reset/request", {
        email: "nobody@example.com"
    });
    assert.deepEqual(await unknownEmailResponse.json(), await knownEmailResponse.clone().json());
    assert.deepEqual(passwordResetRecipients, ["reset-attempts@example.com"]);

    for (let attempt = 0; attempt < 5; attempt += 1) {
        const invalid = await postJson("/api/password-reset/confirm", {
            email: "reset-attempts@example.com",
            code: passwordResetCode === "000000" ? "000001" : "000000",
            password: "new-password-123"
        });
        assert.equal(invalid.status, 400);
        assert.equal((await invalid.json()).error, "The verification code is invalid or expired.");
    }

    const locked = await postJson("/api/password-reset/confirm", {
        email: "reset-attempts@example.com",
        code: passwordResetCode,
        password: "new-password-123"
    });
    assert.equal(locked.status, 400);
});

test("Google sign-in creates a verified account and starts a shared session", async () => {
    const config = await fetch(`${baseUrl}/api/auth/google/config`);
    assert.deepEqual(await config.json(), { clientId: "test-google-client-id" });

    const response = await postJson("/api/auth/google", { credential: "signed-google-credential" });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(payload.welcomeEmail, { status: "sent" });
    assert.deepEqual(welcomeEmailRecipients, ["google@example.com"]);
    assert.equal(payload.user.name, "Google Account");
    assert.equal(payload.user.email, "google@example.com");

    const currentUser = await fetch(`${baseUrl}/api/me`, {
        headers: { Cookie: sessionFrom(response) }
    });
    assert.equal((await currentUser.json()).user.id, payload.user.id);

    const stored = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    assert.equal(stored.users.length, 1);
    assert.ok(stored.users[0].passwordHash);
});

test("Google sign-in reuses matching accounts and rejects invalid identities", async () => {
    const signup = await postJson("/api/signup", {
        name: "Existing Account",
        email: "google@example.com",
        password: "valid-password-1"
    });
    const existingUser = (await signup.json()).user;
    googleIdentity.email = "GOOGLE@example.com";
    googleIdentity.name = "Different Google Name";

    const googleLogin = await postJson("/api/auth/google", { credential: "signed-google-credential" });
    const loginPayload = await googleLogin.json();
    assert.equal(googleLogin.status, 200);
    assert.equal(loginPayload.user.id, existingUser.id);
    assert.equal(loginPayload.user.name, "Existing Account");
    assert.equal(loginPayload.welcomeEmail, undefined);
    assert.equal(JSON.parse(fs.readFileSync(dataFile, "utf8")).users.length, 1);

    const invalidCredential = await postJson("/api/auth/google", { credential: "invalid-token" });
    assert.equal(invalidCredential.status, 401);

    googleIdentity.email_verified = false;
    const unverifiedEmail = await postJson("/api/auth/google", { credential: "signed-google-credential" });
    assert.equal(unverifiedEmail.status, 401);
});

test("Google sign-in reports when Google OAuth is not configured", async () => {
    const unconfiguredServer = createServer({
        dataFile: path.join(directory, "unconfigured-accounts.json"),
        googleClientId: ""
    });
    await new Promise((resolve) => unconfiguredServer.listen(0, "127.0.0.1", resolve));
    const unconfiguredUrl = `http://127.0.0.1:${unconfiguredServer.address().port}`;
    try {
        const config = await fetch(`${unconfiguredUrl}/api/auth/google/config`);
        assert.deepEqual(await config.json(), { clientId: null });
        const response = await fetch(`${unconfiguredUrl}/api/auth/google`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ credential: "signed-google-credential" })
        });
        assert.equal(response.status, 503);
    } finally {
        unconfiguredServer.closeAllConnections();
        await new Promise((resolve, reject) => unconfiguredServer.close((error) => error ? reject(error) : resolve()));
    }
});

test("authenticated sessions survive a server restart and logout revokes them", async () => {
    const signup = await postJson("/api/signup", {
        name: "Reena",
        email: "reena@example.com",
        password: "correct-horse"
    });
    const cookie = sessionFrom(signup);

    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    server = createServer({ dataFile });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const restoredSession = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookie } });
    assert.equal((await restoredSession.json()).user.name, "Reena");

    const logout = await fetch(`${baseUrl}/api/logout`, {
        method: "POST",
        headers: { Cookie: cookie }
    });
    assert.equal(logout.status, 200);
    const endedSession = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookie } });
    assert.equal((await endedSession.json()).user, null);
});

test("duplicate signup and unauthenticated recipe requests are rejected", async () => {
    const account = { name: "Lee", email: "lee@example.com", password: "valid-pass-1" };
    assert.equal((await postJson("/api/signup", account)).status, 201);
    assert.equal((await postJson("/api/signup", account)).status, 409);
    assert.equal((await fetch(`${baseUrl}/api/recipes`)).status, 401);
    assert.equal((await postJson("/api/signup", null)).status, 400);
});

test("profile updates persist and are shared through the account API", async () => {
    const signup = await postJson("/api/signup", {
        name: "Asha Rao",
        email: "profile@example.com",
        password: "valid-pass-1"
    });
    const cookie = sessionFrom(signup);
    const signupUser = (await signup.json()).user;
    const avatarDataUrl = "data:image/png;base64,aGVsbG8=";

    const updated = await fetch(`${baseUrl}/api/profile`, {
        method: "PATCH",
        headers: {
            Cookie: cookie,
            Origin: "http://localhost:8081",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: "Asha Chef",
            address: "Banjara Hills, Hyderabad",
            avatarDataUrl
        })
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.headers.get("access-control-allow-origin"), "http://localhost:8081");
    const updatedUser = (await updated.json()).user;
    assert.deepEqual(updatedUser, {
        id: signupUser.id,
        name: "Asha Chef",
        email: "profile@example.com",
        address: "Banjara Hills, Hyderabad",
        avatarDataUrl
    });

    const currentUser = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookie } });
    assert.deepEqual((await currentUser.json()).user, updatedUser);

    const clearedPhoto = await fetch(`${baseUrl}/api/profile`, {
        method: "PATCH",
        headers: {
            Cookie: cookie,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ avatarDataUrl: null })
    });
    assert.equal((await clearedPhoto.json()).user.avatarDataUrl, null);

    const stored = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    assert.equal(stored.users[0].name, "Asha Chef");
    assert.equal(stored.users[0].address, "Banjara Hills, Hyderabad");
    assert.equal(stored.users[0].avatarDataUrl, null);
});

test("profile updates require sign-in and reject invalid fields without partial writes", async () => {
    const unauthorized = await fetch(`${baseUrl}/api/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Asha" })
    });
    assert.equal(unauthorized.status, 401);

    const signup = await postJson("/api/signup", {
        name: "Asha Rao",
        email: "invalid-profile@example.com",
        password: "valid-pass-1"
    });
    const cookie = sessionFrom(signup);
    const invalidUpdate = await fetch(`${baseUrl}/api/profile`, {
        method: "PATCH",
        headers: {
            Cookie: cookie,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: "Changed name",
            avatarDataUrl: "data:image/svg+xml;base64,PHN2Zz4="
        })
    });
    assert.equal(invalidUpdate.status, 400);
    assert.equal((await invalidUpdate.json()).error, "Choose a JPEG, PNG, or WebP profile photo under 500 KB.");

    const oversizedPhoto = await fetch(`${baseUrl}/api/profile`, {
        method: "PATCH",
        headers: {
            Cookie: cookie,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            avatarDataUrl: `data:image/jpeg;base64,${"A".repeat(682700)}`
        })
    });
    assert.equal(oversizedPhoto.status, 400);

    const currentUser = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookie } });
    const unchangedUser = (await currentUser.json()).user;
    assert.equal(unchangedUser.name, "Asha Rao");
    assert.equal(unchangedUser.address, "Banjara Hills, Hyderabad, Telangana");

    const emptyAddress = await fetch(`${baseUrl}/api/profile`, {
        method: "PATCH",
        headers: {
            Cookie: cookie,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ address: " " })
    });
    assert.equal(emptyAddress.status, 400);
    const afterEmptyAddress = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookie } });
    assert.equal((await afterEmptyAddress.json()).user.address, "Banjara Hills, Hyderabad, Telangana");
});

test("the recipe API returns the complete photo-attributed catalog", async () => {
    const signup = await postJson("/api/signup", {
        name: "Recipe fan",
        email: "recipes@example.com",
        password: "valid-pass-1"
    });
    const response = await fetch(`${baseUrl}/api/recipes`, {
        headers: { Cookie: sessionFrom(signup) }
    });
    const catalogue = await response.json();

    assert.equal(response.status, 200);
    assert.equal(catalogue.recipes.length, 200);
    assert.equal(new Set(catalogue.recipes.map((recipe) => recipe.id)).size, 200);
    for (const recipe of catalogue.recipes) {
        assert.ok(recipe.title && recipe.region && recipe.state);
        assert.ok(recipe.image && recipe.imageSource && recipe.imageLicense);
        assert.ok(recipe.imageFile);
        if (recipe.imageMatch === "dish") {
            assert.match(recipe.imageFile, /\.(?:jpe?g|png|webp)$/i);
        }
        assert.ok(recipe.ingredients.length > 0 && recipe.steps.length > 0);
    }
});

test("serves the Luma web export and recipe site on separate paths", async () => {
    const webRoot = path.join(directory, "dist");
    fs.mkdirSync(path.join(webRoot, "assets"), { recursive: true });
    fs.writeFileSync(path.join(webRoot, "index.html"), "<!doctype html><title>Luma Eats</title>");
    fs.writeFileSync(path.join(webRoot, "assets", "app.js"), "console.log('luma');");
    const webServer = createServer({ dataFile, serveExpoWeb: true, webRoot });
    await new Promise((resolve) => webServer.listen(0, "127.0.0.1", resolve));
    const webBaseUrl = `http://127.0.0.1:${webServer.address().port}`;
    try {
        const home = await fetch(webBaseUrl);
        assert.match(await home.text(), /Luma Eats/);

        const asset = await fetch(`${webBaseUrl}/assets/app.js`);
        assert.equal(asset.headers.get("content-type"), "text/javascript; charset=utf-8");
        assert.match(await asset.text(), /console\.log/);

        const recipeSite = await fetch(`${webBaseUrl}/recipes`);
        const recipeHtml = await recipeSite.text();
        assert.match(recipeHtml, /The Gathered Table/);
        assert.match(recipeHtml, /data-delivery-link/);
        assert.match(recipeHtml, /Order with Luma Eats/);
        assert.match(recipeHtml, /\.user-avatar\s*\{[^}]*background-position:\s*center;[^}]*background-size:\s*cover;/);

        const health = await fetch(`${webBaseUrl}/api/health`);
        assert.deepEqual(await health.json(), { ok: true });
    } finally {
        webServer.closeAllConnections();
        await new Promise((resolve, reject) => webServer.close((error) => error ? reject(error) : resolve()));
    }
});

test("app CORS allows configured development origins and rejects unknown origins", async () => {
    const expoPortSignup = await fetch(`${baseUrl}/api/signup`, {
        method: "POST",
        headers: {
            Origin: "http://localhost:8083",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: "Expo port user",
            email: "expo-port@example.com",
            password: "valid-pass-1"
        })
    });
    assert.equal(expoPortSignup.status, 201);
    assert.equal(expoPortSignup.headers.get("access-control-allow-origin"), "http://localhost:8083");

    const allowedSignup = await fetch(`${baseUrl}/api/signup`, {
        method: "POST",
        headers: {
            Origin: "http://localhost:8082",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: "Mobile user",
            email: "mobile@example.com",
            password: "valid-pass-1"
        })
    });
    assert.equal(allowedSignup.status, 201);
    assert.equal(allowedSignup.headers.get("access-control-allow-origin"), "http://localhost:8082");

    const preflight = await fetch(`${baseUrl}/api/login`, {
        method: "OPTIONS",
        headers: {
            Origin: "http://localhost:8082",
            "Access-Control-Request-Method": "PATCH",
            "Access-Control-Request-Headers": "content-type"
        }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "http://localhost:8082");
    assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
    assert.match(preflight.headers.get("access-control-allow-methods"), /PATCH/);

    const rejected = await fetch(`${baseUrl}/api/login`, {
        method: "OPTIONS",
        headers: { Origin: "https://untrusted.example" }
    });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get("access-control-allow-origin"), null);

    const blockedSignup = await fetch(`${baseUrl}/api/signup`, {
        method: "POST",
        headers: {
            Origin: "https://untrusted.example",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: "Blocked user",
            email: "blocked@example.com",
            password: "valid-pass-1"
        })
    });
    assert.equal(blockedSignup.status, 403);
});
