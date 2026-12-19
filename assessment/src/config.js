// ---------------------------------------------------------------------------
// Configuration. These are the only values you should need to change.
// No API keys belong here: Zapier holds every Brevo / Airtable credential.
// ---------------------------------------------------------------------------

export const CONFIG = {
  // Zapier "Catch Hook" URL (Webhooks by Zapier → Catch Hook → copy the URL).
  // While it starts with "TODO", nothing is sent and a console warning is logged.
  WEBHOOK_URL: 'TODO: https://hooks.zapier.com/hooks/catch/XXXXXX/XXXXXX/',

  // "Book a call" link, used on the results screen and in the PDF.
  BOOKING_URL: 'https://calendar.app.google/D7xo3R4H2ydD5M9z5',

  // Page that personal results links (?ria=…) point to. Leave '' to use the page
  // the assessment is running on (right for the pasted snippet). Set it when the
  // app runs in an iframe, to the WordPress page that holds the iframe.
  RESULTS_PAGE_URL: '',

  // Case study / resource links for the "Suggested next step" lines.
  // An empty string or a value starting with "TODO" renders as plain text, unlinked.
  CASE_STUDY_URLS: {
    beforeYouSpendOnAds: 'TODO',      // "Before You Spend on Ads"
    revenueEngine: 'TODO',            // "Revenue engine"
    beforeYouMigrateYourCrm: 'TODO',  // "Before You Migrate Your CRM"
    systemsImplementation: 'TODO',    // "Systems implementation"
    whenYourCalendarIsFull: 'TODO',   // "When Your Calendar Is Full"
    foundationBuild: 'TODO',          // "Foundation build"
  },

  // Logo, relative to index.html. Circular mark on a white background.
  LOGO_URL: 'assets/ri-logo.png',

  // Wait before the single webhook retry, in milliseconds.
  WEBHOOK_RETRY_DELAY_MS: 2000,

  // Space to leave above the assessment when it scrolls into view on each step
  // (room for a sticky site header), in pixels.
  SCROLL_OFFSET: 100,

  // Files the PDF needs, loaded only when someone downloads. Relative paths are
  // resolved against the page; the paste-in snippet points these at public CDNs.
  PDF_ASSETS: {
    jspdf: 'vendor/jspdf.umd.min.js',
    svg2pdf: 'vendor/svg2pdf.umd.min.js',
    fonts: {
      'Inter-Regular.ttf': 'assets/fonts/Inter-Regular.ttf',
      'Inter-SemiBold.ttf': 'assets/fonts/Inter-SemiBold.ttf',
      'SpaceGrotesk-Medium.ttf': 'assets/fonts/SpaceGrotesk-Medium.ttf',
      'SpaceGrotesk-Bold.ttf': 'assets/fonts/SpaceGrotesk-Bold.ttf',
    },
  },
};

// Page-level overrides: the paste-in snippet sets window.RI_ASSESSMENT_CONFIG
// so settings can be edited without touching this file.
const overrides = (typeof window !== 'undefined' && window.RI_ASSESSMENT_CONFIG) || {};
for (const [key, value] of Object.entries(overrides)) {
  if (value && typeof value === 'object' && !Array.isArray(value) && CONFIG[key] && typeof CONFIG[key] === 'object') {
    CONFIG[key] = { ...CONFIG[key], ...value };
  } else if (key in CONFIG) {
    CONFIG[key] = value;
  }
}

/** Absolute URL for a configured asset path. */
export const resolveUrl = (u) => new URL(u, document.baseURI).href;

/** True when a configured URL is real (not blank, not a TODO placeholder). */
export const isLiveUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());

/** Displayable booking URL (shows the placeholder while it is still TODO). */
export const bookingUrl = () => CONFIG.BOOKING_URL.replace(/^TODO:\s*/, '');
