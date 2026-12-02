/**
 * Heat Map tracks requests and prevents users from repeatedly sending too
 * many requests to a heavy resource from their IP address.
 *
 * Essentially, if a user requests a resource that is bigger than a certain
 * size, they can only re-request it a certain number of times before they
 * are temporarily blocked for any future access to the resource.
 */
const { DEBUG_MODE, MAX_CONTENT_LENGTH } = require("./constants.js");

class HeatMap {
  static get MIN_HEAT_MB() {
    return 1 * 1024 * 1024; // 1 MB
  }

  /** Max simultaneous in-flight requests per IP per resource. */
  static get MAX_CONCURRENT() {
    return 5;
  }

  static init() {
    /** @typedef {String} IP */
    /** @typedef {String} URL_String */
    /** @type {Map<IP, Map<URL_String, Number> >} */
    HeatMap._heatedIPs = new Map();

    /**
     * Requests that passed handleRequest but have not finished yet.
     * @type {Map<IP, Map<URL_String, Number> >}
     */
    HeatMap._inflight = new Map();

    HeatMap._heaterInit = true;
  }

  static scheduledCleanup() {
    if (HeatMap._heaterInit) {
      HeatMap._heatedIPs.clear();
    }
  }

  static getIpKeyFromRequest(req) {
    return req.ip || "unknown";
  }

  static getCleanUrl(url) {
    // Remove any url data that can allow block bypassing (http vs https, query params, etc.).
    // This will not error since for method to be called, the url must first be validated.
    const urlObj = new URL(url);
    return urlObj.host + urlObj.pathname;
  }

  static _getInflight(key, cleanUrl) {
    return HeatMap._inflight.get(key)?.get(cleanUrl) ?? 0;
  }

  static _addInflight(key, cleanUrl) {
    let resources = HeatMap._inflight.get(key);
    if (!resources) {
      resources = new Map();
      HeatMap._inflight.set(key, resources);
    }

    resources.set(cleanUrl, (resources.get(cleanUrl) ?? 0) + 1);
  }

  static _releaseInflight(key, cleanUrl) {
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
    const inflight = HeatMap._getInflight(key, cleanUrl);

    // Cap parallel requests so a burst can't all pass before any is counted.
    if (inflight >= HeatMap.MAX_CONCURRENT) {
      if (DEBUG_MODE) console.log(`HEAT BLOCK: ${targetUrl}`);
      return false;
    }

    const flaggedResources = HeatMap._heatedIPs.get(key);
    if (flaggedResources && flaggedResources.has(cleanUrl)) {
      const requestsLeft = flaggedResources.get(cleanUrl);

      // Requests already in flight will each consume one of the remaining
      // slots when they finish, so count them against the budget now.
      if (requestsLeft <= 0 || inflight >= requestsLeft) {
        if (DEBUG_MODE) console.log(`HEAT BLOCK: ${targetUrl}`);
        return false;
      }
    }

    // Reserve a slot, released when the response closes for any reason
    // (finished, aborted, errored, cache hit, etc.). handleResponse runs
    // before "close", so the final count is recorded before release.
    HeatMap._addInflight(key, cleanUrl);
    res.once("close", () => HeatMap._releaseInflight(key, cleanUrl));

    return true;
  }

  static handleResponse(req, targetUrl, contentLength) {
    if (!HeatMap._heaterInit) {
      console.warn("HeatMap.handleResponse called before init()");
      return;
    }

    // As of right now, we only flag requests larger than MIN_HEAT_MB
    if (!(contentLength > HeatMap.MIN_HEAT_MB)) return;

    // 0-indexed. The request _after_ is blocked.
    let requestsLeft;
    switch (true) {
      case contentLength > MAX_CONTENT_LENGTH / 2:
        requestsLeft = 0;
        break;
      case contentLength > MAX_CONTENT_LENGTH / 4:
        requestsLeft = 2;
        break;
      case contentLength > MAX_CONTENT_LENGTH / 5:
        requestsLeft = 3;
        break;
      default:
        requestsLeft = 5;
    }

    const key = HeatMap.getIpKeyFromRequest(req);
    const cleanUrl = HeatMap.getCleanUrl(targetUrl);

    if (DEBUG_MODE) {
      const size = Number(contentLength) / (1024 ** 2);
      console.log(`FLAG HEAT: ${key} URL: ${targetUrl} - SIZE: ${size.toFixed(2)}`);
    }

    let flaggedResources = HeatMap._heatedIPs.get(key);
    if (!flaggedResources) {
      flaggedResources = new Map();
      HeatMap._heatedIPs.set(key, flaggedResources);
    }

    if (flaggedResources.has(cleanUrl)) {
      flaggedResources.set(cleanUrl, flaggedResources.get(cleanUrl) - 1);
    } else {
      flaggedResources.set(cleanUrl, requestsLeft);
    }
  }
}

module.exports = HeatMap;
