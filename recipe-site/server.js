const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { promisify } = require("node:util");
const { OAuth2Client } = require("google-auth-library");
const { createPasswordResetEmailSender, createWelcomeEmailSender } = require("./welcome-email");

const scrypt = promisify(crypto.scrypt);
const SESSION_COOKIE = "recipe_session";
const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024;
const MAX_PROFILE_BODY_BYTES = 800 * 1024;
const MAX_AVATAR_DATA_URL_LENGTH = 700 * 1024;
const MAX_AVATAR_BYTES = 500 * 1024;
const PASSWORD_HASH_BYTES = 64;
const PASSWORD_RESET_CODE_BYTES = 32;
const PASSWORD_RESET_CODE_LIFETIME_MS = 10 * 60 * 1000;
const PASSWORD_RESET_RESEND_DELAY_MS = 60 * 1000;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const DEFAULT_DELIVERY_ADDRESS = "Banjara Hills, Hyderabad, Telangana";
const googleOAuthClient = new OAuth2Client();

const recipes = [
    {
        id: "masala-dosa",
        title: "Masala Dosa",
        region: "South Indian",
        state: "Karnataka",
        description: "Crisp rice crepes wrapped around warmly spiced potatoes, served with coconut chutney.",
        time: "45 min",
        difficulty: "Medium",
        image: "https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=1200&q=85",
        ingredients: ["4 dosa batter portions", "3 potatoes, boiled", "1 onion, sliced", "1/2 tsp turmeric", "1 tsp mustard seeds", "Curry leaves and oil"],
        steps: ["Roughly mash the boiled potatoes.", "Temper mustard seeds and curry leaves in oil. Add onion and turmeric; cook until soft.", "Stir in the potatoes and a splash of water, then season to taste.", "Spread batter thinly on a hot pan and cook until crisp. Add potato masala, fold, and serve."]
    },
    {
        id: "palak-paneer",
        title: "Palak Paneer",
        region: "North Indian",
        state: "Punjab",
        description: "Soft paneer in a gently spiced spinach sauce finished with a little cream.",
        time: "40 min",
        difficulty: "Easy",
        image: "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=1200&q=85",
        ingredients: ["400 g spinach", "200 g paneer, cubed", "1 onion, chopped", "2 tomatoes, chopped", "1 tsp ginger-garlic paste", "1/2 tsp cumin", "2 tbsp cream"],
        steps: ["Blanch spinach briefly, cool, and blend into a smooth puree.", "Toast cumin in a little oil, then cook onion until golden.", "Add ginger-garlic paste and tomatoes; cook until soft. Stir in the spinach and simmer for 8 minutes.", "Add paneer and cream, warm through, and season to taste."]
    },
    {
        id: "lemon-rice",
        title: "Lemon Rice",
        region: "South Indian",
        state: "Tamil Nadu",
        description: "Bright, tangy rice with peanuts, curry leaves, and a gentle kick of chilli.",
        time: "25 min",
        difficulty: "Easy",
        image: "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=1200&q=85",
        ingredients: ["3 cups cooked rice", "2 tbsp lemon juice", "2 tbsp peanuts", "1 tsp mustard seeds", "1/2 tsp turmeric", "1 dried red chilli", "Curry leaves and oil"],
        steps: ["Let the cooked rice cool so the grains stay separate.", "Heat oil and toast the peanuts until golden; set aside.", "Temper mustard seeds, chilli, and curry leaves. Stir in turmeric.", "Fold in the rice, peanuts, and lemon juice. Season and serve warm."]
    },
    {
        id: "chana-masala",
        title: "Chana Masala",
        region: "North Indian",
        state: "Punjab",
        description: "Chickpeas simmered in a tangy tomato gravy with toasted spices.",
        time: "35 min",
        difficulty: "Easy",
        image: "https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=1200&q=85",
        ingredients: ["2 cans chickpeas, drained", "1 onion, finely chopped", "2 tomatoes, chopped", "1 tsp ginger, grated", "1 tsp cumin", "1 tsp garam masala", "1 tbsp oil"],
        steps: ["Warm the oil and toast cumin until fragrant.", "Add onion and cook until soft, then stir in ginger and tomatoes.", "Add garam masala and chickpeas with 1 cup water.", "Simmer for 20 minutes, lightly mash a few chickpeas to thicken, and season."]
    }
];

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function readStore(dataFile) {
    try {
        const store = JSON.parse(fs.readFileSync(dataFile, "utf8"));
        if (!store || !Array.isArray(store.users)) {
            throw new Error("The account data file has an invalid format.");
        }
        if (store.sessions !== undefined && !Array.isArray(store.sessions)) {
            throw new Error("The account session data has an invalid format.");
        }
        if (store.passwordResets !== undefined && !Array.isArray(store.passwordResets)) {
            throw new Error("The password reset data has an invalid format.");
        }
        store.sessions = store.sessions || [];
        store.passwordResets = store.passwordResets || [];
        return store;
    } catch (error) {
        if (error.code === "ENOENT") {
            return { users: [], sessions: [], passwordResets: [] };
        }
        throw error;
    }
}

function writeStore(dataFile, store) {
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    const temporaryFile = `${dataFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(temporaryFile, dataFile);
}

class FileAccountStore {
    constructor(dataFile) {
        this.dataFile = dataFile;
        this.store = readStore(dataFile);
    }

    async initialize() {}

    async findUserByEmail(email) {
        return this.store.users.find((user) => user.email === email) || null;
    }

    async findAuthenticatedUser(tokenHash) {
        const sessionIndex = this.store.sessions.findIndex((entry) => entry.tokenHash === tokenHash);
        const session = sessionIndex >= 0 ? this.store.sessions[sessionIndex] : null;
        if (!session) {
            return null;
        }
        if (session.expiresAt <= Date.now()) {
            this.store.sessions.splice(sessionIndex, 1);
            writeStore(this.dataFile, this.store);
            return null;
        }
        return this.store.users.find((user) => user.id === session.userId) || null;
    }

    async createUser(user) {
        if (this.store.users.some((candidate) => candidate.email === user.email)) {
            const error = new Error("An account with that email already exists.");
            error.code = "EMAIL_EXISTS";
            throw error;
        }
        this.store.users.push(user);
        writeStore(this.dataFile, this.store);
    }

    async saveSession(session) {
        const now = Date.now();
        this.store.sessions = this.store.sessions.filter((entry) => entry.expiresAt > now);
        this.store.sessions.push(session);
        writeStore(this.dataFile, this.store);
    }

    async deleteSession(tokenHash) {
        const sessionCount = this.store.sessions.length;
        this.store.sessions = this.store.sessions.filter((entry) => entry.tokenHash !== tokenHash);
        if (this.store.sessions.length !== sessionCount) {
            writeStore(this.dataFile, this.store);
        }
    }

    async updateUser(userId, updates) {
        const user = this.store.users.find((candidate) => candidate.id === userId);
        if (!user) {
            return null;
        }
        Object.assign(user, updates);
        writeStore(this.dataFile, this.store);
        return user;
    }

    async updateFavorites(userId, favorites) {
        const user = this.store.users.find((candidate) => candidate.id === userId);
        if (!user) {
            return null;
        }
        user.favorites = favorites;
        writeStore(this.dataFile, this.store);
        return user;
    }

    async findPasswordReset(userId) {
        return this.store.passwordResets.find((entry) => entry.userId === userId) || null;
    }

    async savePasswordReset(reset) {
        this.store.passwordResets = this.store.passwordResets.filter((entry) => entry.userId !== reset.userId);
        this.store.passwordResets.push(reset);
        writeStore(this.dataFile, this.store);
    }

    async incrementPasswordResetAttempts(userId) {
        const reset = await this.findPasswordReset(userId);
        if (!reset) {
            return null;
        }
        reset.attempts += 1;
        writeStore(this.dataFile, this.store);
        return reset.attempts;
    }

    async deletePasswordReset(userId) {
        const resetCount = this.store.passwordResets.length;
        this.store.passwordResets = this.store.passwordResets.filter((entry) => entry.userId !== userId);
        if (this.store.passwordResets.length !== resetCount) {
            writeStore(this.dataFile, this.store);
        }
    }

    async replacePassword(userId, passwordSalt, passwordHash) {
        const user = this.store.users.find((candidate) => candidate.id === userId);
        if (!user) {
            return false;
        }
        user.passwordSalt = passwordSalt;
        user.passwordHash = passwordHash;
        this.store.sessions = this.store.sessions.filter((entry) => entry.userId !== userId);
        this.store.passwordResets = this.store.passwordResets.filter((entry) => entry.userId !== userId);
        writeStore(this.dataFile, this.store);
        return true;
    }
}

class NeonAccountStore {
    constructor(sql) {
        this.sql = sql;
        this.initialization = null;
    }

    async initialize() {
        if (!this.initialization) {
            this.initialization = (async () => {
                await this.sql`
                    CREATE TABLE IF NOT EXISTS luma_users (
                        id text PRIMARY KEY,
                        name text NOT NULL,
                        email text NOT NULL UNIQUE,
                        password_salt text NOT NULL,
                        password_hash text NOT NULL,
                        favorites jsonb NOT NULL DEFAULT '[]'::jsonb,
                        address text NOT NULL,
                        avatar_data_url text
                    )
                `;
                await this.sql`
                    CREATE TABLE IF NOT EXISTS luma_sessions (
                        token_hash text PRIMARY KEY,
                        user_id text NOT NULL REFERENCES luma_users(id) ON DELETE CASCADE,
                        expires_at timestamptz NOT NULL
                    )
                `;
                await this.sql`
                    CREATE TABLE IF NOT EXISTS luma_password_resets (
                        user_id text PRIMARY KEY REFERENCES luma_users(id) ON DELETE CASCADE,
                        code_salt text NOT NULL,
                        code_hash text NOT NULL,
                        expires_at timestamptz NOT NULL,
                        created_at timestamptz NOT NULL,
                        attempts integer NOT NULL DEFAULT 0
                    )
                `;
            })().catch((error) => {
                this.initialization = null;
                throw error;
            });
        }
        await this.initialization;
    }

    userFromRow(row) {
        if (!row) {
            return null;
        }
        return {
            id: row.id,
            name: row.name,
            email: row.email,
            passwordSalt: row.password_salt,
            passwordHash: row.password_hash,
            favorites: Array.isArray(row.favorites) ? row.favorites : [],
            address: row.address,
            avatarDataUrl: row.avatar_data_url
        };
    }

    async findUserByEmail(email) {
        await this.initialize();
        const rows = await this.sql`
            SELECT id, name, email, password_salt, password_hash, favorites, address, avatar_data_url
            FROM luma_users WHERE email = ${email} LIMIT 1
        `;
        return this.userFromRow(rows[0]);
    }

    async findAuthenticatedUser(tokenHash) {
        await this.initialize();
        const rows = await this.sql`
            SELECT u.id, u.name, u.email, u.password_salt, u.password_hash,
                   u.favorites, u.address, u.avatar_data_url
            FROM luma_sessions s
            JOIN luma_users u ON u.id = s.user_id
            WHERE s.token_hash = ${tokenHash} AND s.expires_at > NOW()
            LIMIT 1
        `;
        if (rows.length === 0) {
            await this.sql`DELETE FROM luma_sessions WHERE token_hash = ${tokenHash} AND expires_at <= NOW()`;
            return null;
        }
        return this.userFromRow(rows[0]);
    }

    async createUser(user) {
        await this.initialize();
        await this.sql`
            INSERT INTO luma_users
                (id, name, email, password_salt, password_hash, favorites, address, avatar_data_url)
            VALUES
                (${user.id}, ${user.name}, ${user.email}, ${user.passwordSalt}, ${user.passwordHash},
                 ${JSON.stringify(user.favorites)}::jsonb, ${user.address}, ${user.avatarDataUrl})
        `;
    }

    async saveSession(session) {
        await this.initialize();
        await this.sql`DELETE FROM luma_sessions WHERE expires_at <= NOW()`;
        await this.sql`
            INSERT INTO luma_sessions (token_hash, user_id, expires_at)
            VALUES (${session.tokenHash}, ${session.userId}, ${new Date(session.expiresAt)})
        `;
    }

    async deleteSession(tokenHash) {
        await this.initialize();
        await this.sql`DELETE FROM luma_sessions WHERE token_hash = ${tokenHash}`;
    }

    async updateUser(userId, updates) {
        await this.initialize();
        const hasName = Object.prototype.hasOwnProperty.call(updates, "name");
        const hasAddress = Object.prototype.hasOwnProperty.call(updates, "address");
        const hasAvatar = Object.prototype.hasOwnProperty.call(updates, "avatarDataUrl");
        const rows = await this.sql`
            UPDATE luma_users SET
                name = CASE WHEN ${hasName} THEN ${updates.name || null} ELSE name END,
                address = CASE WHEN ${hasAddress} THEN ${updates.address || null} ELSE address END,
                avatar_data_url = CASE WHEN ${hasAvatar} THEN ${updates.avatarDataUrl || null} ELSE avatar_data_url END
            WHERE id = ${userId}
            RETURNING id, name, email, password_salt, password_hash, favorites, address, avatar_data_url
        `;
        return this.userFromRow(rows[0]);
    }

    async updateFavorites(userId, favorites) {
        await this.initialize();
        const rows = await this.sql`
            UPDATE luma_users SET favorites = ${JSON.stringify(favorites)}::jsonb
            WHERE id = ${userId}
            RETURNING id, name, email, password_salt, password_hash, favorites, address, avatar_data_url
        `;
        return this.userFromRow(rows[0]);
    }

    async findPasswordReset(userId) {
        await this.initialize();
        const rows = await this.sql`
            SELECT user_id, code_salt, code_hash, expires_at, created_at, attempts
            FROM luma_password_resets WHERE user_id = ${userId} LIMIT 1
        `;
        const row = rows[0];
        return row ? {
            userId: row.user_id,
            codeSalt: row.code_salt,
            codeHash: row.code_hash,
            expiresAt: new Date(row.expires_at).getTime(),
            createdAt: new Date(row.created_at).getTime(),
            attempts: row.attempts
        } : null;
    }

    async savePasswordReset(reset) {
        await this.initialize();
        await this.sql`
            INSERT INTO luma_password_resets (user_id, code_salt, code_hash, expires_at, created_at, attempts)
            VALUES (
                ${reset.userId}, ${reset.codeSalt}, ${reset.codeHash},
                ${new Date(reset.expiresAt)}, ${new Date(reset.createdAt)}, ${reset.attempts}
            )
            ON CONFLICT (user_id) DO UPDATE SET
                code_salt = EXCLUDED.code_salt,
                code_hash = EXCLUDED.code_hash,
                expires_at = EXCLUDED.expires_at,
                created_at = EXCLUDED.created_at,
                attempts = EXCLUDED.attempts
        `;
    }

    async incrementPasswordResetAttempts(userId) {
        await this.initialize();
        const rows = await this.sql`
            UPDATE luma_password_resets SET attempts = attempts + 1
            WHERE user_id = ${userId}
            RETURNING attempts
        `;
        return rows[0]?.attempts ?? null;
    }

    async deletePasswordReset(userId) {
        await this.initialize();
        await this.sql`DELETE FROM luma_password_resets WHERE user_id = ${userId}`;
    }

    async replacePassword(userId, passwordSalt, passwordHash) {
        await this.initialize();
        const rows = await this.sql`
            WITH updated_user AS (
                UPDATE luma_users SET password_salt = ${passwordSalt}, password_hash = ${passwordHash}
                WHERE id = ${userId}
                RETURNING id
            ),
            revoked_sessions AS (
                DELETE FROM luma_sessions USING updated_user
                WHERE luma_sessions.user_id = updated_user.id
                RETURNING luma_sessions.token_hash
            ),
            removed_reset AS (
                DELETE FROM luma_password_resets USING updated_user
                WHERE luma_password_resets.user_id = updated_user.id
                RETURNING luma_password_resets.user_id
            )
            SELECT id FROM updated_user
        `;
        return rows.length > 0;
    }
}

function createAccountStore(dataFile) {
    if (process.env.DATABASE_URL) {
        const { neon } = require("@neondatabase/serverless");
        return new NeonAccountStore(neon(process.env.DATABASE_URL));
    }
    return new FileAccountStore(dataFile);
}

function sendJson(response, status, payload, headers = {}) {
    response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...headers
    });
    response.end(JSON.stringify(payload));
}

async function readJson(request, maxBytes = MAX_BODY_BYTES) {
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
        length += chunk.length;
        if (length > maxBytes) {
            throw new HttpError(413, "Request body is too large.");
        }
        chunks.push(chunk);
    }
    if (!length) {
        return {};
    }
    let body;
    try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
        throw new HttpError(400, "Please send a valid JSON object.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new HttpError(400, "Please send a JSON object.");
    }
    return body;
}

function safeUser(user) {
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        address: user.address || DEFAULT_DELIVERY_ADDRESS,
        avatarDataUrl: user.avatarDataUrl || null
    };
}

function sessionCookie(token, maxAge) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function requireSameOrigin(request, allowedOrigins) {
    const origin = request.headers.origin;
    if (!origin) {
        return;
    }
    let originHost;
    try {
        originHost = new URL(origin).host;
    } catch {
        throw new HttpError(403, "This request is not allowed.");
    }
    if (originHost !== request.headers.host && !allowedOrigins.has(new URL(origin).origin)) {
        throw new HttpError(403, "This request is not allowed.");
    }
}

function getAllowedAppOrigins() {
    const configured = process.env.APP_ALLOWED_ORIGINS;
    const origins = configured
        ? configured.split(",").map((origin) => origin.trim()).filter(Boolean)
        : [
            "http://localhost:8081",
            "http://localhost:8082",
            "http://localhost:8083",
            "http://localhost:19006",
            "http://127.0.0.1:8081",
            "http://127.0.0.1:8082",
            "http://127.0.0.1:8083",
            "http://127.0.0.1:19006"
        ];
    return new Set(origins.map((origin) => new URL(origin).origin));
}

function applyCors(request, response, allowedOrigins) {
    const origin = request.headers.origin;
    if (!origin) {
        return;
    }
    let parsedOrigin;
    try {
        parsedOrigin = new URL(origin).origin;
    } catch {
        throw new HttpError(403, "This request is not allowed.");
    }
    const sameOrigin = new URL(origin).host === request.headers.host;
    if (!sameOrigin && !allowedOrigins.has(parsedOrigin)) {
        throw new HttpError(403, "This request is not allowed.");
    }
    response.setHeader("Access-Control-Allow-Origin", parsedOrigin);
    response.setHeader("Access-Control-Allow-Credentials", "true");
    response.setHeader("Vary", "Origin");
    if (request.method === "OPTIONS") {
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }
}

function getSessionToken(request) {
    const cookieHeader = request.headers.cookie || "";
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([A-Za-z0-9_-]+)`));
    return match ? match[1] : null;
}

function hashSessionToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

async function verifyGoogleIdToken(credential, audience) {
    const ticket = await googleOAuthClient.verifyIdToken({ idToken: credential, audience });
    return ticket.getPayload();
}

function sendFile(response, filePath, contentType) {
    response.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff"
    });
    fs.createReadStream(filePath).pipe(response);
}

function readRecipes(recipesFile) {
    try {
        const catalogue = JSON.parse(fs.readFileSync(recipesFile, "utf8"));
        if (!Array.isArray(catalogue) || catalogue.length === 0 || catalogue.some((recipe) =>
            !recipe || typeof recipe.id !== "string" || typeof recipe.title !== "string" ||
            typeof recipe.image !== "string" || !Array.isArray(recipe.ingredients) || !Array.isArray(recipe.steps)
        )) {
            throw new Error("The recipe catalogue has an invalid format.");
        }
        return catalogue;
    } catch (error) {
        if (error.code === "ENOENT") {
            return recipes;
        }
        throw error;
    }
}

function createServer({
    dataFile = process.env.ACCOUNT_DATA_FILE || path.join(__dirname, "data", "accounts.json"),
    recipesFile = path.join(__dirname, "recipes.json"),
    serveExpoWeb = process.env.SERVE_EXPO_WEB === "true",
    webRoot = path.resolve(__dirname, "..", "dist"),
    welcomeEmailSender = createWelcomeEmailSender(),
    passwordResetEmailSender = createPasswordResetEmailSender(),
    googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || "",
    googleIdTokenVerifier = verifyGoogleIdToken
} = {}) {
    const accountStore = createAccountStore(dataFile);
    const recipeCatalog = readRecipes(recipesFile);
    const allowedOrigins = getAllowedAppOrigins();
    const authAttempts = new Map();
    const dummySalt = Buffer.alloc(16);
    const dummyHash = Buffer.alloc(PASSWORD_HASH_BYTES);

    async function getAuthenticatedUser(request) {
        const token = getSessionToken(request);
        const tokenHash = token && hashSessionToken(token);
        return tokenHash ? accountStore.findAuthenticatedUser(tokenHash) : null;
    }

    async function setSession(user, response) {
        const token = crypto.randomBytes(32).toString("base64url");
        const now = Date.now();
        await accountStore.saveSession({
            tokenHash: hashSessionToken(token),
            userId: user.id,
            expiresAt: now + SESSION_LIFETIME_MS
        });
        response.setHeader("Set-Cookie", sessionCookie(token, SESSION_LIFETIME_MS / 1000));
    }

    function checkAuthRateLimit(request) {
        const key = request.socket.remoteAddress || "unknown";
        const now = Date.now();
        const recent = (authAttempts.get(key) || []).filter((time) => now - time < 15 * 60 * 1000);
        if (recent.length >= 20) {
            throw new HttpError(429, "Too many attempts. Please try again later.");
        }
        recent.push(now);
        authAttempts.set(key, recent);
    }

    const server = http.createServer(async (request, response) => {
        try {
            applyCors(request, response, allowedOrigins);
            if (request.method === "OPTIONS") {
                response.writeHead(204);
                response.end();
                return;
            }
            await accountStore.initialize();
            const url = new URL(request.url, "http://localhost");
            const method = request.method;

            if (url.pathname === "/api/health" && method === "GET") {
                sendJson(response, 200, { ok: true });
                return;
            }

            if (method === "GET" && (
                url.pathname === "/recipes" ||
                url.pathname === "/recipes/" ||
                url.pathname === "/recipes/index.html" ||
                url.pathname === "/quize%20page.html" ||
                (!serveExpoWeb && (url.pathname === "/" || url.pathname === "/index.html"))
            )) {
                const html = fs.readFileSync(path.join(__dirname, "quize page.html"));
                response.writeHead(200, {
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "no-cache",
                    "X-Content-Type-Options": "nosniff"
                });
                response.end(html);
                return;
            }

            if (serveExpoWeb && method === "GET" && url.pathname === "/index.html") {
                sendFile(response, path.join(webRoot, "index.html"), "text/html; charset=utf-8");
                return;
            }

            if (serveExpoWeb && method === "GET" && !url.pathname.startsWith("/api/")) {
                let requestedPath;
                try {
                    requestedPath = decodeURIComponent(url.pathname);
                } catch {
                    throw new HttpError(400, "That page could not be found.");
                }
                const resolvedRoot = path.resolve(webRoot);
                const requestedFile = path.resolve(resolvedRoot, `.${requestedPath}`);
                if (
                    requestedFile.startsWith(`${resolvedRoot}${path.sep}`) &&
                    fs.existsSync(requestedFile) &&
                    fs.statSync(requestedFile).isFile()
                ) {
                    const contentTypes = {
                        ".css": "text/css; charset=utf-8",
                        ".html": "text/html; charset=utf-8",
                        ".ico": "image/x-icon",
                        ".js": "text/javascript; charset=utf-8",
                        ".json": "application/json; charset=utf-8",
                        ".png": "image/png",
                        ".svg": "image/svg+xml",
                        ".ttf": "font/ttf",
                        ".webp": "image/webp",
                        ".woff": "font/woff",
                        ".woff2": "font/woff2"
                    };
                    const contentType = contentTypes[path.extname(requestedFile)] || "application/octet-stream";
                    sendFile(response, requestedFile, contentType);
                    return;
                }
                if (!path.extname(requestedFile)) {
                    sendFile(response, path.join(resolvedRoot, "index.html"), "text/html; charset=utf-8");
                    return;
                }
                throw new HttpError(404, "That page could not be found.");
            }

            if (serveExpoWeb && method === "GET" && url.pathname === "/") {
                sendFile(response, path.join(webRoot, "index.html"), "text/html; charset=utf-8");
                return;
            }

            if (url.pathname === "/api/me" && method === "GET") {
                const user = await getAuthenticatedUser(request);
                sendJson(response, 200, { user: user ? safeUser(user) : null });
                return;
            }

            if (url.pathname === "/api/auth/google/config" && method === "GET") {
                sendJson(response, 200, { clientId: googleClientId || null });
                return;
            }

            if (url.pathname === "/api/auth/google" && method === "POST") {
                requireSameOrigin(request, allowedOrigins);
                checkAuthRateLimit(request);
                if (!googleClientId) {
                    throw new HttpError(503, "Google sign-in is not configured on this website.");
                }
                const body = await readJson(request);
                const credential = typeof body.credential === "string" ? body.credential.trim() : "";
                if (!credential || credential.length > 10_000) {
                    throw new HttpError(400, "Google sign-in did not provide a valid credential.");
                }

                let identity;
                try {
                    identity = await googleIdTokenVerifier(credential, googleClientId);
                } catch (error) {
                    console.warn("Google ID token verification failed:", error.message);
                    throw new HttpError(401, "Google sign-in could not be verified. Please try again.");
                }
                const email = typeof identity?.email === "string" ? identity.email.trim().toLowerCase() : "";
                const name = typeof identity?.name === "string" ? identity.name.trim() : "";
                if (
                    typeof identity?.sub !== "string" ||
                    !identity.sub ||
                    identity.email_verified !== true ||
                    email.length > 254 ||
                    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
                ) {
                    throw new HttpError(401, "Use a Google account with a verified email address.");
                }

                let user = await accountStore.findUserByEmail(email);
                let welcomeEmail;
                let createdUser = false;
                if (!user) {
                    const salt = crypto.randomBytes(16);
                    const randomPassword = crypto.randomBytes(32);
                    const hash = await scrypt(randomPassword, salt, PASSWORD_HASH_BYTES);
                    user = {
                        id: crypto.randomUUID(),
                        name: name.slice(0, 80) || email.split("@")[0].slice(0, 80),
                        email,
                        passwordSalt: salt.toString("hex"),
                        passwordHash: hash.toString("hex"),
                        favorites: [],
                        address: DEFAULT_DELIVERY_ADDRESS,
                        avatarDataUrl: null
                    };
                    try {
                        await accountStore.createUser(user);
                        createdUser = true;
                    } catch (error) {
                        if (error.code !== "EMAIL_EXISTS" && error.code !== "23505") {
                            throw error;
                        }
                        user = await accountStore.findUserByEmail(email);
                        if (!user) {
                            throw error;
                        }
                    }
                }

                await setSession(user, response);
                if (createdUser) {
                    welcomeEmail = await welcomeEmailSender(user);
                }
                sendJson(response, 200, {
                    user: safeUser(user),
                    ...(welcomeEmail ? { welcomeEmail } : {})
                });
                return;
            }

            if (url.pathname === "/api/signup" && method === "POST") {
                requireSameOrigin(request, allowedOrigins);
                checkAuthRateLimit(request);
                const body = await readJson(request);
                const name = typeof body.name === "string" ? body.name.trim() : "";
                const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
                const password = typeof body.password === "string" ? body.password : "";
                if (!name || name.length > 80) {
                    throw new HttpError(400, "Please enter a name of 1 to 80 characters.");
                }
                if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    throw new HttpError(400, "Please enter a valid email address.");
                }
                if (password.length < 8 || password.length > 128) {
                    throw new HttpError(400, "Your password must be between 8 and 128 characters.");
                }
                if (await accountStore.findUserByEmail(email)) {
                    throw new HttpError(409, "An account with that email already exists. Please sign in instead.");
                }

                const salt = crypto.randomBytes(16);
                const hash = await scrypt(password, salt, PASSWORD_HASH_BYTES);
                const user = {
                    id: crypto.randomUUID(),
                    name,
                    email,
                    passwordSalt: salt.toString("hex"),
                    passwordHash: hash.toString("hex"),
                    favorites: [],
                    address: DEFAULT_DELIVERY_ADDRESS,
                    avatarDataUrl: null
                };
                try {
                    await accountStore.createUser(user);
                } catch (error) {
                    if (error.code === "EMAIL_EXISTS" || error.code === "23505") {
                        throw new HttpError(409, "An account with that email already exists. Please sign in instead.");
                    }
                    throw error;
                }
                await setSession(user, response);
                const welcomeEmail = await welcomeEmailSender(user);
                sendJson(response, 201, { user: safeUser(user), welcomeEmail });
                return;
            }

            if (url.pathname === "/api/login" && method === "POST") {
                requireSameOrigin(request, allowedOrigins);
                checkAuthRateLimit(request);
                const body = await readJson(request);
                const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
                const password = typeof body.password === "string" ? body.password : "";
                const user = await accountStore.findUserByEmail(email);
                const salt = user ? Buffer.from(user.passwordSalt, "hex") : dummySalt;
                const expectedHash = user ? Buffer.from(user.passwordHash, "hex") : dummyHash;
                const actualHash = await scrypt(password, salt, PASSWORD_HASH_BYTES);
                const valid = crypto.timingSafeEqual(actualHash, expectedHash);
                if (!user || !valid) {
                    throw new HttpError(401, "Email or password is incorrect.");
                }
                await setSession(user, response);
                sendJson(response, 200, { user: safeUser(user) });
                return;
            }

            if (url.pathname === "/api/password-reset/request" && method === "POST") {
                requireSameOrigin(request, allowedOrigins);
                checkAuthRateLimit(request);
                if (
                    typeof passwordResetEmailSender.isConfigured === "function" &&
                    !passwordResetEmailSender.isConfigured()
                ) {
                    throw new HttpError(503, "Password reset email is not configured. Please contact support.");
                }
                const body = await readJson(request);
                const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
                if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    throw new HttpError(400, "Please enter a valid email address.");
                }

                const genericMessage = "If an account exists for that email, a reset code will be sent. Check your inbox and spam folder; if it does not arrive, wait a minute before trying again.";
                const user = await accountStore.findUserByEmail(email);
                if (user) {
                    const existingReset = await accountStore.findPasswordReset(user.id);
                    const now = Date.now();
                    if (!existingReset || now - existingReset.createdAt >= PASSWORD_RESET_RESEND_DELAY_MS) {
                        const code = String(crypto.randomInt(100000, 1000000));
                        const codeSalt = crypto.randomBytes(16);
                        const codeHash = await scrypt(code, codeSalt, PASSWORD_RESET_CODE_BYTES);
                        await accountStore.savePasswordReset({
                            userId: user.id,
                            codeSalt: codeSalt.toString("hex"),
                            codeHash: codeHash.toString("hex"),
                            expiresAt: now + PASSWORD_RESET_CODE_LIFETIME_MS,
                            createdAt: now,
                            attempts: 0
                        });
                        const emailResult = await passwordResetEmailSender(user, code);
                        if (emailResult.status !== "sent") {
                            await accountStore.deletePasswordReset(user.id);
                            console.error("Password reset email was not delivered:", emailResult.status);
                        }
                    }
                }
                sendJson(response, 200, { message: genericMessage });
                return;
            }

            if (url.pathname === "/api/password-reset/confirm" && method === "POST") {
                requireSameOrigin(request, allowedOrigins);
                checkAuthRateLimit(request);
                const body = await readJson(request);
                const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
                const code = typeof body.code === "string" ? body.code.trim() : "";
                const password = typeof body.password === "string" ? body.password : "";
                if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    throw new HttpError(400, "Please enter a valid email address.");
                }
                if (password.length < 8 || password.length > 128) {
                    throw new HttpError(400, "Your password must be between 8 and 128 characters.");
                }

                const user = await accountStore.findUserByEmail(email);
                const reset = user && await accountStore.findPasswordReset(user.id);
                const invalidCodeError = () => new HttpError(400, "The verification code is invalid or expired.");
                if (!reset || !/^\d{6}$/.test(code) || reset.expiresAt <= Date.now()) {
                    if (reset && reset.expiresAt <= Date.now()) {
                        await accountStore.deletePasswordReset(user.id);
                    }
                    throw invalidCodeError();
                }

                const attempts = await accountStore.incrementPasswordResetAttempts(user.id);
                if (attempts === null || attempts > PASSWORD_RESET_MAX_ATTEMPTS) {
                    await accountStore.deletePasswordReset(user.id);
                    throw invalidCodeError();
                }
                const codeHash = await scrypt(code, Buffer.from(reset.codeSalt, "hex"), PASSWORD_RESET_CODE_BYTES);
                const expectedHash = Buffer.from(reset.codeHash, "hex");
                if (!crypto.timingSafeEqual(codeHash, expectedHash)) {
                    if (attempts >= PASSWORD_RESET_MAX_ATTEMPTS) {
                        await accountStore.deletePasswordReset(user.id);
                    }
                    throw invalidCodeError();
                }

                const passwordSalt = crypto.randomBytes(16);
                const passwordHash = await scrypt(password, passwordSalt, PASSWORD_HASH_BYTES);
                const updated = await accountStore.replacePassword(
                    user.id,
                    passwordSalt.toString("hex"),
                    passwordHash.toString("hex")
                );
                if (!updated) {
                    throw invalidCodeError();
                }
                sendJson(response, 200, { message: "Your password has been reset. Please sign in with your new password." });
                return;
            }

            if (url.pathname === "/api/logout" && method === "POST") {
                requireSameOrigin(request, allowedOrigins);
                const token = getSessionToken(request);
                if (token) {
                    await accountStore.deleteSession(hashSessionToken(token));
                }
                sendJson(response, 200, { ok: true }, {
                    "Set-Cookie": sessionCookie("", 0)
                });
                return;
            }

            if (url.pathname === "/api/profile" && method === "PATCH") {
                requireSameOrigin(request, allowedOrigins);
                const user = await getAuthenticatedUser(request);
                if (!user) {
                    throw new HttpError(401, "Please sign in to update your profile.");
                }
                const body = await readJson(request, MAX_PROFILE_BODY_BYTES);
                const updates = {};
                if (Object.prototype.hasOwnProperty.call(body, "name")) {
                    const name = typeof body.name === "string" ? body.name.trim() : "";
                    if (!name || name.length > 80) {
                        throw new HttpError(400, "Please enter a name of 1 to 80 characters.");
                    }
                    updates.name = name;
                }
                if (Object.prototype.hasOwnProperty.call(body, "address")) {
                    if (typeof body.address !== "string" || !body.address.trim() || body.address.trim().length > 200) {
                        throw new HttpError(400, "Please enter a delivery address of 1 to 200 characters.");
                    }
                    updates.address = body.address.trim();
                }
                if (Object.prototype.hasOwnProperty.call(body, "avatarDataUrl")) {
                    const avatarDataUrl = body.avatarDataUrl;
                    if (avatarDataUrl === null || avatarDataUrl === "") {
                        updates.avatarDataUrl = null;
                    } else if (
                        typeof avatarDataUrl !== "string" ||
                        avatarDataUrl.length > MAX_AVATAR_DATA_URL_LENGTH ||
                        !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatarDataUrl) ||
                        Buffer.byteLength(avatarDataUrl.slice(avatarDataUrl.indexOf(",") + 1), "base64") > MAX_AVATAR_BYTES
                    ) {
                        throw new HttpError(400, "Choose a JPEG, PNG, or WebP profile photo under 500 KB.");
                    } else {
                        updates.avatarDataUrl = avatarDataUrl;
                    }
                }
                if (Object.keys(updates).length === 0) {
                    throw new HttpError(400, "Add at least one profile detail to update.");
                }
                const updatedUser = await accountStore.updateUser(user.id, updates);
                sendJson(response, 200, { user: safeUser(updatedUser) });
                return;
            }

            if (url.pathname === "/api/recipes" && method === "GET") {
                const user = await getAuthenticatedUser(request);
                if (!user) {
                    throw new HttpError(401, "Please sign in to open your recipe book.");
                }
                sendJson(response, 200, { recipes: recipeCatalog, favorites: user.favorites });
                return;
            }

            const favoriteMatch = url.pathname.match(/^\/api\/favorites\/([a-z0-9-]+)$/);
            if (favoriteMatch && (method === "PUT" || method === "DELETE")) {
                requireSameOrigin(request, allowedOrigins);
                const user = await getAuthenticatedUser(request);
                if (!user) {
                    throw new HttpError(401, "Please sign in to save recipes.");
                }
                const recipeId = favoriteMatch[1];
                if (!recipeCatalog.some((recipe) => recipe.id === recipeId)) {
                    throw new HttpError(404, "That recipe could not be found.");
                }
                const favorites = new Set(user.favorites);
                if (method === "PUT") {
                    favorites.add(recipeId);
                } else {
                    favorites.delete(recipeId);
                }
                const updatedUser = await accountStore.updateFavorites(user.id, [...favorites]);
                sendJson(response, 200, { favorites: updatedUser.favorites });
                return;
            }

            if (url.pathname.startsWith("/api/")) {
                throw new HttpError(404, "That API route could not be found.");
            }
            throw new HttpError(404, "That page could not be found.");
        } catch (error) {
            if (error instanceof HttpError) {
                sendJson(response, error.status, { error: error.message });
                return;
            }
            console.error("Recipe server request failed:", error);
            sendJson(response, 500, { error: "The server could not complete that request." });
        }
    });
    return server;
}

if (require.main === module) {
    const port = Number(process.env.PORT) || 3001;
    const server = createServer();
    server.listen(port, () => {
        console.log(`The Gathered Table is ready at http://localhost:${port}`);
    });
}

module.exports = { createServer };
