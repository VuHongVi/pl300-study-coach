// Public settings. Container and API URLs are not secrets; API keys never go in this file.
window.APP_CONFIG = {
  appVersion: "0.1.0",
  // Google Tag Manager container ID, e.g. "GTM-ABC1234". Empty = analytics off (events still logged in the console).
  gtmId: "",
  // Cloudflare Worker URL for the AI coach (week 2). Empty = the coach answers with a stub.
  coachApiUrl: "",
  // Log every dataLayer push to the browser console (useful with GTM Preview / GA4 DebugView).
  debug: true,
};
