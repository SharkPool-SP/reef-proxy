/* Module Imports */
const zlib = require("zlib");

/* Setup */
const blockedUrls = require("./blocklist.json");
const { getTargetUrl } = require("./proxy-utils.js");
const { MAX_CONTENT_LENGTH, HEAD_CHECK_TIMEOUT } = require("./constants.js");

/**
 * Responds to the client that the requested resource exceeds the limit.
 *
 * @param {Response} res Express response object
 */
const sendResExceedsLimit = function (res) {
  if (res.headersSent) return;

  res.status(413).json({
    error: `Target resource exceeds ${MAX_CONTENT_LENGTH / (1024 * 1024)}MB limit. Try using our 'Transformation' API (refer to docs).`,
  });
};

/**
 * Fetches the content length of a target resource using a HEAD request.
 *
 * @param {URL} targetUrl
 * @returns Content length of the target resource, or null if it cannot be determined
 */
const getContentLength = async function (targetUrl) {
  try {
    const headRes = await fetch(targetUrl.href, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(HEAD_CHECK_TIMEOUT),
    });

    const length = headRes.headers.get("content-length");
    const parsed = length ? Number(length) : NaN;
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    // HEAD is unsupported/blocked/timed out... just let it request
    return null;
  }
};

/**
 * HEAD-check target to reject oversized responses before proxying.
 *
 * @param {URL} targetUrl
 * @param {Response} res Express response object
 * @returns {Promise<boolean>} whether the request may proceed
 */
const validateContentLength = async function (targetUrl, res) {
  const length = await getContentLength(targetUrl);
  if (length !== null && length > MAX_CONTENT_LENGTH) {
    sendResExceedsLimit(res);
    return false;
  }

  return true;
};

/**
 * Monitors a proxied response stream and terminates it if it exceeds the maximum allowed size.
 *
 * The callback runs exactly once: when the stream ends, or when it is aborted
 * for exceeding the limit (with the size read so far, which is > MAX_CONTENT_LENGTH).
 *
 * @param {IncomingMessage} proxyRes Response stream received
 * @param {Response} res Express response object
 * @param {Function} resultSizeCallback Callback that runs when the response size is known
 */
const watchResponseSize = function (proxyRes, res, resultSizeCallback) {
  let size = 0;
  let done = false;

  const finish = () => {
    if (done) return;
    done = true;
    resultSizeCallback(size);
  };

  proxyRes.on("data", (chunk) => {
    if (done) return;
    size += chunk.length;

    if (size > MAX_CONTENT_LENGTH) {
      proxyRes.destroy();

      if (res.headersSent) {
        // Body already started streaming, so a 413 can't be sent. Kill the
        // connection or the client hangs on a response that never ends.
        res.destroy();
      } else {
        sendResExceedsLimit(res);
      }

      finish();
    }
  });

  proxyRes.on("end", finish);
};

/**
 * Decompresses a response body for cache.
 *
 * @param {String} encoding Encoding used on content
 * @param {*} body Content to decompress
 * @returns Decompressed body
 */
const decompressBody = (encoding, body) => {
  switch (encoding) {
    case "gzip":
    case "x-gzip":
      return zlib.gunzipSync(body);
    case "br":
      return zlib.brotliDecompressSync(body);
    case "deflate":
      return zlib.inflateSync(body);
    default:
      return body;
  }
};

/**
 * Rewrites a request path to match the target URL.
 *
 * @param {Request} req Express request object
 * @returns {String} The rewritten path
 */
const pathRewriter = (_, req) => {
  const url = getTargetUrl(req);
  return url.pathname + url.search;
};

/**
 * Checks if a URL is blocked.
 *
 * @param {string} href The URL to check
 * @returns {boolean} True if the URL is blocked, false otherwise
 */
const isBlockedUrl = (href) => {
  return blockedUrls.find((url) => {
    if (url.charAt(0) === "$") {
      const properUrl = url.substring(1);
      return (
        href.startsWith("https://" + properUrl) ||
        href.startsWith("http://" + properUrl)
      );
    } else {
      return href.includes(url);
    }
  });
};

module.exports = {
  sendResExceedsLimit,
  getContentLength,
  validateContentLength,
  watchResponseSize,
  decompressBody,
  pathRewriter,
  isBlockedUrl,
};
