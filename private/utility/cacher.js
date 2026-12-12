const crypto = require("crypto");

/**
 * TargetCache temporarily caches responses to save bandwidth.
 */
class TargetCache {
  static get CACHEABLES() {
    return [
      "text/html",
      "application/json",
      "text/plain",
      "text/css",
      "text/javascript",
      "application/javascript",
      "application/ecmascript",
      "application/ld+json",
      "image/svg+xml",
      "text/markdown",
      "text/csv",
      "text/xml",
      "application/xml",
    ];
  }

  static get MAX_CACHE_MB() {
    return 2 * 1024 * 1024; // 2 MB
  }

  static initialized = false;
  static maxCacheSize = 0;
  static timeout = 0;

  /** @type {Map<String, { exp: Number, status: Number, contentType: String, data: any }>} */
  static _cache = new Map();

  static _genCacheID(req, targetUrl) {
    const key = JSON.stringify({
      path: req.path,
      url: targetUrl.href,
      body: req.body ?? null,
      transform: req.headers["x-transform"] ?? null,
    });

    return crypto.createHash("sha256").update(key, "utf8").digest("hex");
  }

  static _capCacheQueue() {
    // If the cache size exceeds the limit, remove the oldest entry.
    if (this._cache.size > this.maxCacheSize) {
      const firstKey = this._cache.keys().next().value;
      if (firstKey) {
        this._cache.delete(firstKey);
      }
    }
  }

  static isCacheable(contentType) {
    const mimeType = contentType.split(";")[0];
    return TargetCache.CACHEABLES.indexOf(mimeType) > -1;
  }

  static init(maxCacheSize, timeout) {
    TargetCache.maxCacheSize = Number(maxCacheSize);
    TargetCache.timeout = Number(timeout);
    TargetCache.initialized = true;
  }

  static scheduledCleanup() {
    if (!TargetCache.initialized) return;

    const now = Date.now();
    for (const [key, record] of this._cache.entries()) {
      if (now > record.exp) this._cache.delete(key);
    }
  }

  static handleRequest(req, res, targetUrl) {
    if (!TargetCache.initialized) {
      res.status(500).send("Server Error: Target Cache has not initialized!");
      return false;
    }

    const cacheID = TargetCache._genCacheID(req, targetUrl);
    if (TargetCache._cache.has(cacheID)) {
      const cached = TargetCache._cache.get(cacheID);

      if (Date.now() > cached.exp) {
        TargetCache._cache.delete(cacheID);
      } else {
        if (cached.contentType) {
          res.setHeader("Content-Type", cached.contentType);
        }

        res.status(cached.status).send(cached.data);
        return false;
      }
    }

    return true;
  }

  static handleResponse(req, targetUrl, status, contentType, data) {
    if (status < 200 || status >= 300) return;
    if (data.length > TargetCache.MAX_CACHE_MB) return;

    const cacheID = TargetCache._genCacheID(req, targetUrl);
    TargetCache._cache.set(cacheID, {
      exp: Date.now() + TargetCache.timeout,
      status,
      contentType,
      data,
    });

    this._capCacheQueue();
  }
}

module.exports = TargetCache;
