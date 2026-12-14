/**
 * Heat Map tracks requests and prevents users from repeatedly sending too
 * many requests to a heavy resource.
 *
 * Essentially, if a user requests a resource that is bigger than a certain
 * threshold, they can only re-request it a certain number of times before
 * they are temporarily blocked for any future access to the resource.
 *
 * This also applies to all users globally, but the threshold is higher.
 */
class HeatMap {
  static get MIN_HEAT_MB() {
    return 1 * 1024 * 1024; // 1 MB
  }

  /** Max simultaneous in-flight requests per IP per resource. */
  static get MAX_CONCURRENT() {
    return 5;
  }

  static maxContentLength = 0;
  static _debug = false;
  static _heaterInit = false;

  static init(MAX_CONTENT_LENGTH, DEBUG_MODE = false) {
    HeatMap.maxContentLength = Number(MAX_CONTENT_LENGTH);
    HeatMap._debug = DEBUG_MODE;

    /** @typedef {String} IP */
    /** @typedef {String} URL_String */

    /**
     * Tracks IP addresses and their flagged resources.
     * @type {Map<IP, Map<URL_String, Number> >}
     */
    HeatMap._heatedIPs = new Map();
    /**
     * Tracks global flagged resources and their remaining requests.
     * @type {Map<URL_String, Number>}
     */
    HeatMap._globalHeat = new Map();

    /**
     * Requests that passed handleRequest but have not finished yet.
     * @type {Map<IP, Map<URL_String, Number> >}
     */
    HeatMap._inflight = new Map();

    HeatMap._heaterInit = true;
  }

  static scheduledCleanup() {
    if (!HeatMap._heaterInit) return;

    HeatMap._heatedIPs.clear();
    HeatMap._globalHeat.clear();
    HeatMap._inflight.clear();
  }

  static getIpKeyFromRequest(req) {
    return req.ip || "unknown";
  }

  static getCleanUrl(url) {
    const urlObj = new URL(url);
    const maxPaths = 3; // Only use 'maxPaths' url paths

    const segments = urlObj.pathname.split("/").filter(Boolean);
    const trimmedPath = segments.length ? "/" + segments.slice(0, maxPaths).join("/") : "";

    return urlObj.host + trimmedPath;
  }

  static calculateHeatLimit(contentLength) {
    switch (true) {
      case contentLength > HeatMap.maxContentLength / 2:
        return 0;
      case contentLength > HeatMap.maxContentLength / 4:
        return 2;
      case contentLength > HeatMap.maxContentLength / 5:
        return 3;
      default:
        return 5;
    }
  }

  static getInflight(key, cleanUrl) {
    return HeatMap._inflight.get(key)?.get(cleanUrl) ?? 0;
  }

  static addInflight(key, cleanUrl) {
    let resources = HeatMap._inflight.get(key);
    if (!resources) {
      resources = new Map();
      HeatMap._inflight.set(key, resources);
    }

    resources.set(cleanUrl, (resources.get(cleanUrl) ?? 0) + 1);
  }

  static releaseInflight(key, cleanUrl) {
    const resources = HeatMap._inflight.get(key);
    if (!resources) return;

    const next = (resources.get(cleanUrl) ?? 0) - 1;
    if (next > 0) {
      resources.set(cleanUrl, next);
    } else {
      resources.delete(cleanUrl);
      if (resources.size === 0) HeatMap._inflight.delete(key);
    }
  }

  static handleRequest(req, res, targetUrl) {
    if (!HeatMap._heaterInit) {
      res.status(500).send("Server Error: Heat mapper has not initialized!");
      return false;
    }

    const key = HeatMap.getIpKeyFromRequest(req);
    const cleanUrl = HeatMap.getCleanUrl(targetUrl);
    const inflight = HeatMap.getInflight(key, cleanUrl);

    // Cap parallel requests so a burst can't all pass before any is counted.
    if (inflight >= HeatMap.MAX_CONCURRENT) {
      if (HeatMap._debug) console.log(`HEAT BLOCK: ${targetUrl}`);
      return false;
    }

    // User heat budget, tracked by IP.
    const flaggedResources = HeatMap._heatedIPs.get(key);
    if (flaggedResources && flaggedResources.has(cleanUrl)) {
      const requestsLeft = flaggedResources.get(cleanUrl);

      if (requestsLeft <= 0 || inflight >= requestsLeft) {
        if (HeatMap._debug) console.log(`HEAT BLOCK: ${targetUrl}`);
        return false;
      }
    }

    // Global heat budget, shared across all users.
    if (HeatMap._globalHeat.has(cleanUrl)) {
      const requestsLeft = HeatMap._globalHeat.get(cleanUrl);

      if (requestsLeft <= 0) {
        if (HeatMap._debug) console.log(`HEAT BLOCK: ${targetUrl}`);
        return false;
      }
    }

    HeatMap.addInflight(key, cleanUrl);
    res.once("close", () => HeatMap.releaseInflight(key, cleanUrl));

    return true;
  }

  static handleResponse(req, targetUrl, contentLength) {
    if (!HeatMap._heaterInit) {
      console.warn("HeatMap.handleResponse called before init()");
      return;
    }

    if (!(contentLength > HeatMap.MIN_HEAT_MB)) return;

    const requestsLeft = HeatMap.calculateHeatLimit(contentLength);
    const key = HeatMap.getIpKeyFromRequest(req);
    const cleanUrl = HeatMap.getCleanUrl(targetUrl);

    if (HeatMap._debug) {
      const size = Number(contentLength) / 1024 ** 2;
      console.log(
        `FLAG HEAT: ${key} URL: ${targetUrl} - SIZE: ${size.toFixed(2)}`,
      );
    }

    let flaggedResources = HeatMap._heatedIPs.get(key);
    if (!flaggedResources) {
      flaggedResources = new Map();
      HeatMap._heatedIPs.set(key, flaggedResources);
    }

    // Update user heat.
    if (flaggedResources.has(cleanUrl)) {
      flaggedResources.set(cleanUrl, flaggedResources.get(cleanUrl) - 1);
    } else {
      flaggedResources.set(cleanUrl, requestsLeft);
    }

    // Update global heat.
    if (HeatMap._globalHeat.has(cleanUrl)) {
      HeatMap._globalHeat.set(cleanUrl, HeatMap._globalHeat.get(cleanUrl) - 1);
    } else {
      HeatMap._globalHeat.set(cleanUrl, (requestsLeft + 1) * 2);
    }
  }
}

module.exports = HeatMap;
