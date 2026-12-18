// Analytics hook. Events: assessment_start, step_complete, assessment_submit, pdf_download.
//
// Wiring to GA4 later:
// - Same page (snippet embed): if gtag() or a GTM dataLayer exists it is used.
// - Iframe embed: the event is also posted to the parent page as
//   { type: 'ri-assessment:event', event, params }; the listener in the README
//   forwards it to gtag on the WordPress page.

export function track(event, params = {}) {
  try {
    if (typeof window.gtag === 'function') window.gtag('event', event, params);
    else if (Array.isArray(window.dataLayer)) window.dataLayer.push({ event, ...params });
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'ri-assessment:event', event, params }, '*');
    }
  } catch (err) {
    console.warn('[track] failed', err);
  }
  if (window.RI_DEBUG) console.debug('[track]', event, params);
}
