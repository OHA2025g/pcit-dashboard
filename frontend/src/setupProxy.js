const { createProxyMiddleware } = require("http-proxy-middleware");

/** Dev-only: same-origin `/api` → Docker/nginx on :8200 (avoids CORS on CRA ports). */
module.exports = function setupProxy(app) {
  const target = process.env.REACT_APP_API_PROXY || "http://localhost:8200";
  app.use(
    "/api",
    createProxyMiddleware({
      target,
      changeOrigin: true,
    }),
  );
};
