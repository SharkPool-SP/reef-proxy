const { closeBrowser } = require("./utility/scrape-helper.js");
const RateLimiter = require("./utility/rate-limiter.js");
const TargetCache = require("./utility/cacher.js");
const HeatMap = require("./utility/heat-map.js");

const {
  MAX_REQUESTS,
  MAX_SCRAPES,
  MAX_CONTENT_LENGTH,
  MAX_CACHE_SIZE,
  CLEANUP_CYCLE,
  MEMORY_CLEANUP_CYCLE,
  MEMORY_THRESHOLD,
  CACHE_TIMEOUT,
  REQUEST_TIMEOUT,
  DEBUG_MODE,
} = require("./constants.js");

/**
 * LifecycleManager manages memory and other resources of the application.
 */
class LifecycleManager {
  static lastCleanupCycle = 0;
  static lastMemoryCycle = 0;
  static lastHeatClear = 0;

  static init() {
    this.proxyLimiter = new RateLimiter(MAX_REQUESTS, REQUEST_TIMEOUT);
    this.scrapeLimiter = new RateLimiter(MAX_SCRAPES, REQUEST_TIMEOUT);

    HeatMap.init(MAX_CONTENT_LENGTH, DEBUG_MODE);
    TargetCache.init(MAX_CACHE_SIZE, CACHE_TIMEOUT);
  }

  static getRequestHelpers() {
    return {
      proxyLimiter: this.proxyLimiter,
      scrapeLimiter: this.scrapeLimiter,
    };
  }

  static handleRequest() {
    const now = Date.now();

    /* Clean up caches & limiters */
    if (now > this.lastCleanupCycle) {
      this.lastCleanupCycle = now + CLEANUP_CYCLE;
      this._scheduledCleanup();
    }

    /* Forcfully clear heat map every CACHE_TIMEOUT since we dont store expiration times */
    if (now > this.lastHeatClear) {
      this.lastHeatClear = now + CACHE_TIMEOUT;
      HeatMap.scheduledCleanup();
    }

    /* Clean up memory if we reach a high memory usage threshold */
    if (now > this.lastMemoryCycle) {
      this.lastMemoryCycle = now + MEMORY_CLEANUP_CYCLE;
      this._scheduledMemoryCleanup();
    }
  }

  static _scheduledCleanup() {
    closeBrowser();
    this.proxyLimiter.scheduledCleanup();
    this.scrapeLimiter.scheduledCleanup();
    TargetCache.scheduledCleanup();
  }

  static _scheduledMemoryCleanup() {
    const memoryMetrics = process.memoryUsage();

    if (memoryMetrics.heapUsed > MEMORY_THRESHOLD) {
      // Dont clear heat map/limiters. These are important for preventing abuse. Just clear the browser and cache.
      closeBrowser();
      TargetCache._cache.clear();
      if (DEBUG_MODE) console.log("[!] Memory Cap Reached");
    }
  }
}

module.exports = LifecycleManager;
