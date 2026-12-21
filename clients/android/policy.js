const ORIGIN = "https://kan-sme.vercel.app";
const START = ORIGIN + "/pos";

// Restrict top-level navigation, including redirects. No intent, file or custom schemes.
function isKanUrl(url) {
  return typeof url === "string" && url.startsWith(ORIGIN + "/") && !/[\\\x00-\x20]/.test(url);
}

module.exports = { ORIGIN, START, isKanUrl };
