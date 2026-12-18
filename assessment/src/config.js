// ---------------------------------------------------------------------------
// Configuration. These are the only values you should need to change.
// No API keys belong here: Zapier holds every Brevo / Airtable credential.
// ---------------------------------------------------------------------------

export const CONFIG = {
  // Zapier "Catch Hook" URL (Webhooks by Zapier → Catch Hook → copy the URL).
  // While it starts with "TODO", nothing is sent and a console warning is logged.
  WEBHOOK_URL: 'TODO: https://hooks.zapier.com/hooks/catch/XXXXXX/XXXXXX/',

  // "Book a call" link, used on the results screen and in the PDF.
  BOOKING_URL: 'TODO: https://resinnovation.org/book-a-call',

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
};

/** True when a configured URL is real (not blank, not a TODO placeholder). */
export const isLiveUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());

/** Displayable booking URL (shows the placeholder while it is still TODO). */
export const bookingUrl = () => CONFIG.BOOKING_URL.replace(/^TODO:\s*/, '');
