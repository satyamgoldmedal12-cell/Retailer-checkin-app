/**
 * Tiny zero-dependency local dev server for Retailer Check-In / Check-Out Tracker.
 * Serves the static website at http://localhost:8080 (required for GPS geolocation).
 *
 * Run with:
 *   npm start
 *   or: node server.js
 *   or: Press F5 in VS Code
 */

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 8080;
const ROOT = path.resolve(__dirname);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const BLOCKED_FILES = new Set(["server.js", "package.json", "code.gs", ".gitignore"]);

const server = http.createServer((req, res) => {
  const reqPath = (req.url || "/").split("?")[0];
  let safePath = reqPath === "/" ? "/index.html" : reqPath;

  try {
    safePath = decodeURIComponent(safePath);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }

  const normalized = path.normalize(safePath).replace(/^(\.\.(\/|\\|$))+/, "");
  const fullPath = path.resolve(ROOT, "." + path.sep + normalized);

  // Prevent directory traversal outside project folder
  if (!fullPath.startsWith(ROOT + path.sep) && fullPath !== ROOT) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  const relParts = path.relative(ROOT, fullPath).split(path.sep);
  const baseName = path.basename(fullPath).toLowerCase();
  if (relParts.some((p) => p.startsWith(".")) || BLOCKED_FILES.has(baseName)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  fs.stat(fullPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.log(`Server running at http://localhost:${PORT} (already running)`);
    process.exit(0);
  }
  console.error("Failed to start server:", err.message);
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
