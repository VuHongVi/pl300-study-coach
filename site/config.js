// Public settings. Container and API URLs are not secrets; secret keys never go in this file.
window.APP_CONFIG = {
  appVersion: "0.5.0",
  // Google Tag Manager container ID, e.g. "GTM-ABC1234". Empty = analytics off (events still logged in the console).
  gtmId: "GTM-M9F4VMMJ",
  // Supabase Edge Function URL for the AI coach (week 2). Empty = the coach answers with a stub.
  coachApiUrl: "",
  // Supabase: the publishable key is public by design; Row Level Security protects each user's rows.
  supabaseUrl: "https://nnhuwrbuuboejwchbgjo.supabase.co",
  supabaseKey: "sb_publishable_LPZoX51PciGh_MnTYdGs3A_36z0YRGq",
  // Log every dataLayer push to the browser console (useful with GTM Preview / GA4 DebugView).
  debug: true,
};
