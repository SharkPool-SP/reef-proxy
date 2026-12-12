module.exports = {
  PORT: process.env.PORT || 3030,
  MAX_REQUESTS: process.env.MAX_REQUESTS || 50, // MAX_REQUESTS per REQUEST_TIMEOUT
  MAX_SCRAPES: process.env.MAX_SCRAPES || 10, // MAX_SCRAPES per REQUEST_TIMEOUT
  MAX_CONTENT_LENGTH: process.env.MAX_CONTENT_LENGTH || 25 * 1024 * 1024, // We wont accept resources above MAX_CONTENT_LENGTH (25MB)
  MAX_CACHE_SIZE: process.env.MAX_CACHE_SIZE || 100, // MAX_CACHE_SIZE cached resources max. If exceeded, the cache will be iteratively cleared
  DEBUG_MODE: process.env.DEBUG === "true" || process.env.DEBUG === "1",

  CACHE_EXPIRES_SECS: 60 * 60, // expires after 1 hour
  HEAD_CHECK_TIMEOUT: 5000, // 5 seconds max to fetch a resource's HEAD

  /* Resource Management */
  MEMORY_THRESHOLD: process.env.MEMORY_THRESHOLD || 490 * 1024 * 1024, // Force clean up resources when memory usage exceeds this threshold (490MB)

  CLEANUP_CYCLE: 15 * 60 * 1000, // 15 minutes
  MEMORY_CLEANUP_CYCLE: 1 * 60 * 1000, // 1 minute
  REQUEST_TIMEOUT: 60 * 60 * 1000, // expires after 1 hour
  CACHE_TIMEOUT: 60 * 60 * 1000, // expires after 1 hour
};
