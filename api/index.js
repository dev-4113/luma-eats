const { createServer } = require("../recipe-site/server");

if (!process.env.DATABASE_URL) {
    module.exports = (_request, response) => {
        response.writeHead(503, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
        });
        response.end(JSON.stringify({
            error: "Set DATABASE_URL to a Neon Postgres connection string before enabling the account API."
        }));
    };
} else {
    const server = createServer();

    module.exports = (request, response) => {
        const requestUrl = new URL(request.url, "http://localhost");
        const route = requestUrl.searchParams.get("__route");
        if (route) {
            requestUrl.searchParams.delete("__route");
            const query = requestUrl.searchParams.toString();
            request.url = `${route}${query ? `?${query}` : ""}`;
        }
        server.emit("request", request, response);
    };
}
