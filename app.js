/* Module Imports */
const express = require("express");
const compression = require("compression");
const cors = require("cors");
const { createProxyMiddleware } = require("http-proxy-middleware");

require("dotenv").config();

/* Local Imports */
const LifecycleManager = require("./private/lifecycle-manager.js");
const {
  PROXY_OPTIONS,
  handleScrape,
  requestHandler,
} = require("./private/proxy-pipeline.js");

/* Setup */
const PUBLIC_ROUTE = __dirname + "/public/";
const { PORT } = require("./private/constants.js");

LifecycleManager.init();
const proxyMiddleware = createProxyMiddleware(PROXY_OPTIONS);
const handleRequest = requestHandler.bind(LifecycleManager.getRequestHelpers());

const app = express();
app.set("trust proxy", 3);

/* Route Setup */
app.use("/get", express.json());
app.use("/scrape", express.json());
app.use("/get", express.urlencoded({ extended: false }));
app.use("/scrape", express.urlencoded({ extended: false }));

app.use((req, _res, next) => {
  // Allow req.query to be writable as express ver 5.x disables writing to req.query
  Object.defineProperty(req, "query", {
    ...Object.getOwnPropertyDescriptor(req, "query"),
    value: req.query,
    writable: true,
  });
  next();
});

app.use(
  compression({
    level: 6,
    filter(req, res) {
      const type = res.getHeader("Content-Type");
      if (typeof type === "string") {
        const isCompressible = /text|json|javascript|xml|svg/i.test(type);
        if (isCompressible) return compression.filter(req, res);
      }

      return false;
    },
  }),
);

app.use(
  cors({
    origin: "*",
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "x-target-url",
      "x-wait-seconds",
      "x-transform",
    ],
  }),
);

/* API */
// GET request
app.get("/get", handleRequest, proxyMiddleware);
app.head("/get", handleRequest, proxyMiddleware);

// POST request
app.post("/post", handleRequest, proxyMiddleware);
app.head("/post", handleRequest, proxyMiddleware);

// SCRAPE request
app.get("/scrape", handleRequest, handleScrape);

/* Pages */
const routeDocs = (_, res) => res.sendFile(PUBLIC_ROUTE + "pages/docs.html");
app.get("/", routeDocs);
app.get("/help", routeDocs);
app.get("/logo", (_, res) => res.sendFile(PUBLIC_ROUTE + "pages/logo.svg"));

app.get("/wakeup-service", (_, res) => {
  res.status(200);
  res.send("");
});

app.use((_, res) => {
  res.status(404);
  res.send(
    `Invalid route! Documentation is availiable here: <a href="/help">'/help'</a>`,
  );
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
