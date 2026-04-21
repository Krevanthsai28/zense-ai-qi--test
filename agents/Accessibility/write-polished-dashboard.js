const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'audit-2026-03-31_13-37-45', 'accessibility-dashboard.html');

const PG = [
  { n: "Home", u: "https://loquacious-melba-cd77d6.netlify.app/", i: [
    { d: "Logo link and 7 image-only card links have no accessible name (axe: link-name)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Search text input has no associated label or aria-label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name (icon-only)", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Carousel navigation dot buttons (×2) have no accessible label", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance notice) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" (Money Advice Service) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate inline SVG id attribute: clip0_2167_39036", s: "serious", w: "4.1.1", p: "robust" },
    { d: "No <h1> heading present on page", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present on page", s: "moderate", w: "2.4.1", p: "operable" },
  ]},
  { n: "Property Financing", u: "https://loquacious-melba-cd77d6.netlify.app/property-finance//property-financing", i: [
    { d: "Logo link and image-only links have no accessible name (axe: link-name, 9 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failure on <select id=\"salutation\"> and other form controls (axe: color-contrast, 8 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate inline SVG id: clip0_2167_39036", s: "serious", w: "4.1.1", p: "robust" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Two <h1> headings found on page (duplicate h1)", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "Business Lending", u: "https://loquacious-melba-cd77d6.netlify.app/property-finance//business-lending", i: [
    { d: "Logo link and image-only links have no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failure on <select id=\"salutation\"> (axe: color-contrast, 8 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate inline SVG id: clip0_2167_39036", s: "serious", w: "4.1.1", p: "robust" },
    { d: "Heading jump h2 → h4: \"Combined receivables and business assets\" (accordion, axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Heading jump h2 → h4: \"Interest cost\" (accordion, axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Two <h1> headings found on page", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "Loan Completions – PF", u: "https://loquacious-melba-cd77d6.netlify.app/property-finance//loan-completions-property-finance", i: [
    { d: "Logo link and image-only links have no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failure on form controls (axe: color-contrast, 8 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Data table has no <th> column header cells – deal sheet download table", s: "serious", w: "1.3.1", p: "perceivable" },
    { d: "Duplicate inline SVG id: clip0_2167_39036", s: "serious", w: "4.1.1", p: "robust" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Two <h1> headings found on page", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "News", u: "https://loquacious-melba-cd77d6.netlify.app/about-us//news", i: [
    { d: "Logo link and image-only links have no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failure on form controls (axe: color-contrast, 8 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate inline SVG id: clip0_2167_39036", s: "serious", w: "4.1.1", p: "robust" },
    { d: "Heading jump h2 → h4: \"A relationship bank in the digital age\" (featured news card, axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Heading jump h2 → h4: \"Intermediaries\" (footer section, axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Two <h1> headings found on page", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "Meet Private Banking", u: "https://loquacious-melba-cd77d6.netlify.app/private-banking//meet-the-private-banking-team", i: [
    { d: "Logo link and image-only links have no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failure on form controls (axe: color-contrast, 8 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate inline SVG id: clip0_2167_39036", s: "serious", w: "4.1.1", p: "robust" },
    { d: "Heading jump h1 → h3: employee card names e.g. \"Liam Hutchings\" (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Two <h1> headings found on page", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "Business Current Acct", u: "https://loquacious-melba-cd77d6.netlify.app/business//business-current-account", note: "7 console errors detected", i: [
    { d: "Logo link and image-only links have no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failures on CardSlider h4 and <select id=\"salutation\"> (axe: color-contrast, 11 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "Empty <h2> element present in page body (axe: empty-heading)", s: "minor", w: "2.4.6", p: "operable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate SVG ids: clip0_2167_39036 and clip0_957_31025", s: "serious", w: "4.1.1", p: "robust" },
    { d: "Heading jump h2 → h4: \"Ready to get started?\" (mid-page banner, axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Heading jump h2 → h4: accordion heading \"What's the Cynergy Business Current Account?\" (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Heading jump h2 → h4: \"A team that knows your business\" (card slider, axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Heading jump h2 → h4: \"Apply in minutes\" (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Possible duplicate accordion content renders heading jump twice", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Two <h1> headings found on page", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "CBF Home", u: "https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance", i: [
    { d: "Logo link <a data-name=\"logo\"> has no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Four empty <h4> elements in footer navigation columns (axe: empty-heading)", s: "minor", w: "2.4.6", p: "operable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate SVG ids: mask0_1361_46863, mask1_1361_46863, clip0_1361_46863", s: "serious", w: "4.1.1", p: "robust" },
    { d: "Heading jump h2 → h4: \"Combined receivables and business assets\" (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No <h1> heading present on page", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
  ]},
  { n: "CBF Finance Solutions", u: "https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//finance-solutions", i: [
    { d: "Logo and 7 image-only card links have no accessible name (axe: link-name, 8 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failures on primary <button> elements – highest count (axe: color-contrast, 12 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "13 empty <h4> accordion question headings (axe: empty-heading, 13 nodes)", s: "minor", w: "2.4.6", p: "operable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate SVG ids: mask0_1361_46863, mask1_1361_46863, clip0_1361_46863", s: "serious", w: "4.1.1", p: "robust" },
    { d: "Heading jump h2 → h4 through empty accordion heading elements (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Two <h1> headings found on page", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "CBF Deal Completions", u: "https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completions", i: [
    { d: "Logo and image-only links have no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Color-contrast failures on primary <button> elements (axe: color-contrast, 5 nodes)", s: "serious", w: "1.4.3", p: "perceivable" },
    { d: "Four empty <h4> footer elements (axe: empty-heading, 4 nodes)", s: "minor", w: "2.4.6", p: "operable" },
    { d: "Duplicate <section aria-label=\"Header banner\"> – two landmarks share identical label (axe: landmark-unique)", s: "moderate", w: "1.3.1 / 4.1.2", p: "robust" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate SVG ids: mask0_1361_46863, mask1_1361_46863, clip0_1361_46863", s: "serious", w: "4.1.1", p: "robust" },
    { d: "Heading jump h2 → h4: \"Ready to get started?\" (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Heading jump h2 → h4: \"What's the Cynergy Business Current Account?\" (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "Heading jump h1 → h4: \"A team that knows your business\" (axe: heading-order)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
    { d: "Four <h1> headings found on page – critical structural error", s: "moderate", w: "1.3.1", p: "perceivable" },
  ]},
  { n: "/deal-completion (Broken)", u: "https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completion", note: "⚠ Page route broken – renders Cynergy Bank home shell with no main content", i: [
    { d: "Page route is broken – renders the home shell with no main content (no <main> content populated)", s: "critical", w: "1.3.1", p: "perceivable" },
    { d: "Logo and image-only links have no accessible name (axe: link-name, 2 nodes)", s: "serious", w: "2.4.4 / 4.1.2", p: "operable" },
    { d: "Search text input has no associated label", s: "critical", w: "1.3.1 / 4.1.2", p: "perceivable" },
    { d: "Search close/toggle button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Search menu button has no accessible name", s: "critical", w: "4.1.2", p: "robust" },
    { d: "Link text \"here\" (maintenance) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"here\" (FSCS footer) is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Link text \"click here\" is non-descriptive", s: "serious", w: "2.4.4", p: "operable" },
    { d: "Duplicate inline SVG id: clip0_2167_39036", s: "serious", w: "4.1.1", p: "robust" },
    { d: "No <h1> heading present on page (broken route – shell only)", s: "moderate", w: "1.3.1", p: "perceivable" },
    { d: "No skip navigation link present", s: "moderate", w: "2.4.1", p: "operable" },
  ]},
];

// Compute totals
let totCrit = 0, totSer = 0, totMod = 0, totMin = 0;
let totP = 0, totO = 0, totU = 0, totR = 0;
PG.forEach(pg => {
  pg.i.forEach(i => {
    if (i.s === 'critical') totCrit++;
    else if (i.s === 'serious') totSer++;
    else if (i.s === 'moderate') totMod++;
    else if (i.s === 'minor') totMin++;
    if (i.p === 'perceivable') totP++;
    else if (i.p === 'operable') totO++;
    else if (i.p === 'understandable') totU++;
    else if (i.p === 'robust') totR++;
  });
});
const totAll = totCrit + totSer + totMod + totMin;

const pgDataJSON = JSON.stringify(PG);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Accessibility Audit - Cynergy Bank Staging | 31 March 2026</title>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html{font-size:15px;scroll-behavior:smooth}
body{font-family:'Segoe UI',system-ui,-apple-system,sans-serif;background:#f0f2f5;color:#1a1a2e;line-height:1.6}
:root{
  --crit:#c0392b;--crit-l:#fdecea;
  --ser:#e67e22;--ser-l:#fef3e2;
  --mod:#d4ac0d;--mod-l:#fefbd1;
  --mnr:#27ae60;--mnr-l:#e8f8ee;
  --P:#2980b9;--O:#8e44ad;--U:#16a085;--R:#c0392b;
  --brand:#1a1a2e;--brand2:#16213e;--accent:#0f3460;--hi:#e94560;
  --bdr:#dde2ec;--bg:#ffffff;--muted:#6b7280;
}
.wrap{display:grid;grid-template-columns:256px 1fr;min-height:100vh}
aside{background:var(--brand);color:#e2e8f0;position:sticky;top:0;height:100vh;overflow-y:auto;display:flex;flex-direction:column}
aside::-webkit-scrollbar{width:4px}
aside::-webkit-scrollbar-thumb{background:rgba(255,255,255,.15);border-radius:4px}
.logo{padding:26px 22px 18px;border-bottom:1px solid rgba(255,255,255,.1)}
.logo h1{font-size:.95rem;font-weight:700;color:#fff;line-height:1.3}
.logo .sub{font-size:.68rem;color:rgba(255,255,255,.45);margin-top:3px}
.ns{padding:14px 0 6px}
.nl{font-size:.62rem;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:rgba(255,255,255,.32);padding:0 22px;margin-bottom:5px}
a.nav{display:flex;align-items:center;gap:9px;padding:8px 22px;font-size:.8rem;color:rgba(255,255,255,.68);text-decoration:none;transition:all .15s;cursor:pointer}
a.nav:hover,a.nav.on{background:rgba(255,255,255,.08);color:#fff}
.dot{width:7px;height:7px;border-radius:50%;flex-shrink:0}
main{padding:30px 34px;display:flex;flex-direction:column;gap:26px}
.hdr{background:linear-gradient(135deg,var(--brand2),var(--accent));color:#fff;border-radius:14px;padding:30px 34px;display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px}
.hdr h2{font-size:1.5rem;font-weight:700;margin-bottom:5px}
.hdr .meta{font-size:.8rem;color:rgba(255,255,255,.72);display:flex;flex-direction:column;gap:3px}
.hdr .meta a{color:rgba(255,255,255,.83);word-break:break-all}
.hdr .badges{display:flex;gap:8px;flex-wrap:wrap;align-self:flex-start}
.badge{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.28);color:#fff;border-radius:20px;padding:6px 13px;font-size:.72rem;font-weight:600;white-space:nowrap}
.card{background:var(--bg);border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)}
.ct{font-size:.76rem;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:var(--muted);padding:16px 22px 0}
.cb{padding:14px 22px 22px}
.kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:14px}
.kpi{border-radius:12px;padding:18px 16px;text-align:center;background:var(--bg);box-shadow:0 1px 4px rgba(0,0,0,.06)}
.kpi .v{font-size:2.1rem;font-weight:800;line-height:1;margin-bottom:5px}
.kpi .l{font-size:.68rem;font-weight:600;text-transform:uppercase;letter-spacing:.6px;color:var(--muted)}
.kpi.tot{background:var(--accent);color:#fff}
.kpi.tot .v,.kpi.tot .l{color:#fff}
.kpi.tot .l{color:rgba(255,255,255,.68)}
.kpi.pg .v{color:var(--accent)}
.kpi.cr .v{color:var(--crit)} .kpi.cr{background:var(--crit-l)}
.kpi.se .v{color:var(--ser)}  .kpi.se{background:var(--ser-l)}
.kpi.mo .v{color:var(--mod)}  .kpi.mo{background:var(--mod-l)}
.kpi.mi .v{color:var(--mnr)}  .kpi.mi{background:var(--mnr-l)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.bars{display:flex;flex-direction:column;gap:11px}
.bm{display:flex;justify-content:space-between;margin-bottom:4px}
.bm .n{font-size:.83rem;font-weight:600}
.bm .c{font-size:.8rem;color:var(--muted);font-weight:600}
.bt{height:9px;background:#eef0f5;border-radius:6px;overflow:hidden}
.bf{height:100%;border-radius:6px}
.dw{display:flex;align-items:center;gap:22px}
.dl{display:flex;flex-direction:column;gap:9px}
.dr{display:flex;align-items:center;gap:9px;font-size:.8rem}
.ds{width:11px;height:11px;border-radius:3px;flex-shrink:0}
.dn{flex:1;color:var(--muted)}
.dv{font-weight:700}
.pg4{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.pc{border-radius:10px;padding:16px 14px;border-left:4px solid}
.pl{font-size:.65rem;font-weight:700;text-transform:uppercase;letter-spacing:.8px;margin-bottom:3px}
.pn{font-size:1.9rem;font-weight:800;line-height:1;margin-bottom:3px}
.pd{font-size:.68rem;color:var(--muted)}
.pp{border-left-color:var(--P);background:#eaf4fb} .pp .pl,.pp .pn{color:var(--P)}
.po{border-left-color:var(--O);background:#f5eefb} .po .pl,.po .pn{color:var(--O)}
.pu{border-left-color:var(--U);background:#e8f8f5} .pu .pl,.pu .pn{color:var(--U)}
.pr{border-left-color:var(--R);background:var(--crit-l)} .pr .pl,.pr .pn{color:var(--R)}
.fl{display:flex;flex-direction:column;gap:9px}
.fi{display:flex;align-items:flex-start;gap:12px;padding:12px 14px;background:#f8f9fc;border-radius:8px;border-left:3px solid var(--hi);font-size:.85rem;line-height:1.55}
.fn{background:var(--hi);color:#fff;font-size:.7rem;font-weight:700;border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}
.fi b{color:var(--accent)}
.axe-badge{display:inline-block;background:#1565c0;color:#fff;font-size:.6rem;font-weight:700;padding:1px 5px;border-radius:3px;margin-left:4px;vertical-align:middle;letter-spacing:.3px}
.tabs{display:flex;flex-wrap:wrap;gap:7px;padding:14px 22px;border-bottom:1px solid var(--bdr);background:#fafbfd}
.tb{padding:5px 13px;border-radius:20px;font-size:.76rem;font-weight:600;cursor:pointer;border:1.5px solid var(--bdr);background:var(--bg);color:var(--muted);transition:all .15s;white-space:nowrap}
.tb:hover{border-color:var(--accent);color:var(--accent)}
.tb.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.iw{padding:18px 22px}
.fr{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px;align-items:center}
.fr span{font-size:.76rem;color:var(--muted);margin-right:2px}
.fc{padding:4px 11px;border-radius:20px;font-size:.72rem;font-weight:600;cursor:pointer;border:1.5px solid transparent;transition:all .15s}
.fc.all{background:#eef0f5;color:var(--brand);border-color:#dde2ec}
.fc.all.on{background:var(--brand);color:#fff;border-color:var(--brand)}
.fc.cr{background:var(--crit-l);color:var(--crit);border-color:var(--crit)}
.fc.cr.on{background:var(--crit);color:#fff}
.fc.se{background:var(--ser-l);color:var(--ser);border-color:var(--ser)}
.fc.se.on{background:var(--ser);color:#fff}
.fc.mo{background:var(--mod-l);color:#b7950b;border-color:var(--mod)}
.fc.mo.on{background:var(--mod);color:#fff}
.fc.mi{background:var(--mnr-l);color:var(--mnr);border-color:var(--mnr)}
.fc.mi.on{background:var(--mnr);color:#fff}
.pnote{font-size:.76rem;color:#e67e22;background:#fef3e2;border-radius:6px;padding:6px 12px;margin-bottom:12px;display:none}
.pnote.show{display:block}
table{width:100%;border-collapse:collapse;font-size:.81rem}
table thead tr{background:#f4f5f8}
table th{text-align:left;padding:9px 13px;font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);border-bottom:2px solid var(--bdr)}
table td{padding:10px 13px;border-bottom:1px solid #eef0f5;vertical-align:top;line-height:1.5}
table tr:last-child td{border-bottom:none}
table tr:hover td{background:#fbfcfe}
.sb{display:inline-block;padding:2px 8px;border-radius:20px;font-size:.67rem;font-weight:700;text-transform:uppercase;letter-spacing:.4px;white-space:nowrap}
.sb.critical{background:var(--crit-l);color:var(--crit)}
.sb.serious{background:var(--ser-l);color:var(--ser)}
.sb.moderate{background:var(--mod-l);color:#9a7d0a}
.sb.minor{background:var(--mnr-l);color:var(--mnr)}
.pb{display:inline-block;padding:2px 6px;border-radius:4px;font-size:.66rem;font-weight:700;color:#fff;text-transform:uppercase;letter-spacing:.4px}
.pb.perceivable{background:var(--P)}
.pb.operable{background:var(--O)}
.pb.understandable{background:var(--U)}
.pb.robust{background:var(--R)}
.wc{font-family:'Courier New',monospace;font-size:.76rem;color:var(--accent);font-weight:600}
.ct2 th{background:#f4f5f8}
.pass{color:#27ae60;font-weight:700}
.fail{color:var(--crit);font-weight:700}
.part{color:var(--ser);font-weight:700}
.rg{margin-bottom:22px}
.rg:last-child{margin-bottom:0}
.rg h4{font-size:.8rem;font-weight:700;margin-bottom:11px;display:flex;align-items:center;gap:7px}
.rg h4::before{content:'';display:inline-block;width:9px;height:9px;border-radius:50%;flex-shrink:0}
.rg.imm h4::before{background:var(--crit)}
.rg.hi h4::before{background:var(--ser)}
.rg.med h4::before{background:var(--mod)}
.rg.low h4::before{background:var(--mnr)}
.rl{list-style:none;display:flex;flex-direction:column;gap:7px}
.rl li{display:flex;gap:9px;font-size:.82rem;padding:9px 13px;border-radius:8px;line-height:1.5}
.rg.imm .rl li{background:var(--crit-l)}
.rg.hi  .rl li{background:var(--ser-l)}
.rg.med .rl li{background:var(--mod-l)}
.rg.low .rl li{background:var(--mnr-l)}
.rl li::before{content:attr(data-n);font-weight:700;font-size:.72rem;flex-shrink:0;margin-top:2px}
.rg.imm .rl li::before{color:var(--crit)}
.rg.hi  .rl li::before{color:var(--ser)}
.rg.med .rl li::before{color:#9a7d0a}
.rg.low .rl li::before{color:var(--mnr)}
.foot{background:var(--bg);border-radius:10px;padding:12px 22px;font-size:.72rem;color:var(--muted);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:7px;box-shadow:0 1px 4px rgba(0,0,0,.06)}
code{background:#eef0f5;border-radius:4px;padding:1px 5px;font-size:.82em}
.axe-summary-table td:last-child{font-family:'Courier New',monospace;font-size:.75rem;color:#555}
@media(max-width:900px){.wrap{grid-template-columns:1fr}.kpis{grid-template-columns:repeat(3,1fr)}.two,.pg4{grid-template-columns:1fr}aside{position:relative;height:auto}}
</style>
</head>
<body>
<div class="wrap">
<aside>
  <div class="logo">
    <h1>Accessibility Audit</h1>
    <div class="sub">Cynergy Bank &ndash; Staging &middot; 31 Mar 2026</div>
  </div>
  <nav class="ns">
    <div class="nl">Overview</div>
    <a class="nav on" href="#summary"><span class="dot" style="background:#e94560"></span>Executive Summary</a>
    <a class="nav" href="#pour"><span class="dot" style="background:#8e44ad"></span>POUR Distribution</a>
    <a class="nav" href="#findings"><span class="dot" style="background:#e67e22"></span>Key Findings</a>
    <a class="nav" href="#axe"><span class="dot" style="background:#1565c0"></span>axe-core Results</a>
  </nav>
  <nav class="ns">
    <div class="nl">Pages Audited</div>
    ${PG.map((p, i) => {
      const cr = p.i.filter(x => x.s === 'critical').length;
      const dotColor = cr >= 3 ? '#c0392b' : cr >= 1 ? '#e67e22' : '#27ae60';
      return `<a class="nav" href="#pages" onclick="selectPage(${i})"><span class="dot" style="background:${dotColor}"></span>${p.n.replace(/&/g,'&amp;')}</a>`;
    }).join('\n    ')}
  </nav>
  <nav class="ns">
    <div class="nl">Reports</div>
    <a class="nav" href="#remediation"><span class="dot" style="background:#27ae60"></span>Remediation Plan</a>
    <a class="nav" href="#compliance"><span class="dot" style="background:#2980b9"></span>WCAG Compliance</a>
  </nav>
</aside>
<main>
  <!-- Banner -->
  <div class="hdr">
    <div>
      <h2>Accessibility Audit Report</h2>
      <div class="meta">
        <span>Cynergy Bank &ndash; Staging Environment</span>
        <a href="https://loquacious-melba-cd77d6.netlify.app/" target="_blank">https://loquacious-melba-cd77d6.netlify.app/</a>
        <span>Audit Date: 31 March 2026 &nbsp;&middot;&nbsp; Standard: WCAG 2.1 AA &nbsp;&middot;&nbsp; Auditor: GitHub Copilot</span>
        <span>Methods: DOM Inspection + axe-core 4.11.1 (CSP bypass via Playwright route interception)</span>
      </div>
    </div>
    <div class="badges">
      <span class="badge">WCAG 2.1 Level AA</span>
      <span class="badge" style="background:rgba(21,101,192,.4);border-color:rgba(21,101,192,.6)">axe-core 4.11.1</span>
    </div>
  </div>

  <!-- KPIs -->
  <div id="summary" class="kpis">
    <div class="kpi pg"><div class="v">11</div><div class="l">Pages Scanned</div></div>
    <div class="kpi tot"><div class="v">${totAll}</div><div class="l">Total Issues</div></div>
    <div class="kpi cr"><div class="v">${totCrit}</div><div class="l">Critical</div></div>
    <div class="kpi se"><div class="v">${totSer}</div><div class="l">Serious</div></div>
    <div class="kpi mo"><div class="v">${totMod}</div><div class="l">Moderate</div></div>
    <div class="kpi mi"><div class="v">${totMin}</div><div class="l">Minor</div></div>
  </div>

  <!-- Charts -->
  <div class="two">
    <div class="card">
      <div class="ct">Severity Distribution</div>
      <div class="cb"><div class="bars" id="sev-chart"></div></div>
    </div>
    <div class="card">
      <div class="ct">POUR Principles Breakdown</div>
      <div class="cb">
        <div class="dw">
          <svg id="dsvg" width="128" height="128" viewBox="0 0 128 128"></svg>
          <div class="dl" id="dleg"></div>
        </div>
      </div>
    </div>
  </div>

  <!-- POUR cards -->
  <div id="pour" class="pg4">
    <div class="pc pp"><div class="pl">Perceivable</div><div class="pn">${totP}</div><div class="pd">Alt text, contrast, headings &middot; WCAG 1.x</div></div>
    <div class="pc po"><div class="pl">Operable</div><div class="pn">${totO}</div><div class="pd">Keyboard, links, navigation &middot; WCAG 2.x</div></div>
    <div class="pc pu"><div class="pl">Understandable</div><div class="pn">${totU}</div><div class="pd">Language, labels, predictability &middot; WCAG 3.x</div></div>
    <div class="pc pr"><div class="pl">Robust</div><div class="pn">${totR}</div><div class="pd">Valid ARIA, semantic HTML &middot; WCAG 4.x</div></div>
  </div>

  <!-- Key Findings -->
  <div class="card" id="findings">
    <div class="ct">Top 10 Key Findings</div>
    <div class="cb">
      <div class="fl">
        <div class="fi"><span class="fn">1</span><span><b>Logo and Image-only Links Sitewide Lack Accessible Names</b> <span class="axe-badge">axe-core</span> &ndash; <code>&lt;a data-name="logo"&gt;</code> has no accessible name on all 11 pages, plus 7&ndash;9 image-only card links per page. Affects every screen reader user navigating by links.</span></div>
        <div class="fi"><span class="fn">2</span><span><b>Sitewide Color Contrast Failures on Form Controls and Buttons</b> <span class="axe-badge">axe-core</span> &ndash; <code>&lt;select id="salutation"&gt;</code> and related inputs fail 1.4.3 on 8 of 11 pages (8 nodes each). Primary buttons on Finance Solutions and Deal Completions fail with up to 12 failing nodes.</span></div>
        <div class="fi"><span class="fn">3</span><span><b>Search Input Missing Label on Every Page</b> &ndash; The header search text input has no associated <code>&lt;label&gt;</code> or <code>aria-label</code> on all 11 pages, blocking screen reader users from understanding the control.</span></div>
        <div class="fi"><span class="fn">4</span><span><b>Icon-only Header Buttons Without Accessible Names</b> &ndash; The search close/toggle button and search menu item button have no accessible name on every single page. Combined with the carousel dots on Home, these are the highest-impact blocking issues.</span></div>
        <div class="fi"><span class="fn">5</span><span><b>Empty Heading Elements Across 4 Pages</b> <span class="axe-badge">axe-core</span> &ndash; Finance Solutions has 13 empty <code>&lt;h4&gt;</code> accordion headings; Deal Completions and CBF Home have 4 empty footer <code>&lt;h4&gt;</code> elements; Business Current Account has an empty <code>&lt;h2&gt;</code>. Screen readers announce these as empty navigational landmarks.</span></div>
        <div class="fi"><span class="fn">6</span><span><b>Non-descriptive Link Text Sitewide</b> &ndash; &ldquo;here&rdquo; and &ldquo;click here&rdquo; appear in the notification banner and footer across 9 of 11 pages. These links provide no context when read in isolation by screen reader users listing all links.</span></div>
        <div class="fi"><span class="fn">7</span><span><b>No Skip Navigation Link on Any Page</b> &ndash; None of the 11 pages provide a mechanism to bypass repetitive header navigation blocks. This is a WCAG 2.4.1 (Level A) failure affecting all keyboard and switch-access users.</span></div>
        <div class="fi"><span class="fn">8</span><span><b>Multiple or Missing H1 Headings</b> &ndash; 8 of 11 pages have two or more <code>&lt;h1&gt;</code> elements; 3 pages (Home, CBF Home, broken route) have no <code>&lt;h1&gt;</code> at all. Deal Completions CBF has four <code>&lt;h1&gt;</code> headings on a single page.</span></div>
        <div class="fi"><span class="fn">9</span><span><b>Sitewide Duplicate Inline SVG IDs</b> &ndash; Reused SVG components share <code>id</code> attributes (e.g. <code>clip0_2167_39036</code>) across all pages. Duplicate IDs violate HTML validity and break ARIA referencing.</span></div>
        <div class="fi"><span class="fn">10</span><span><b>Data Table Missing Column Headers</b> &ndash; The deal sheet download table on Loan Completions has no <code>&lt;th&gt;</code> header cells, so screen readers cannot announce row context to users when navigating the table.</span></div>
      </div>
    </div>
  </div>

  <!-- Per-page detail -->
  <div class="card" id="pages">
    <div class="ct">Detailed Findings by Page</div>
    <div class="tabs" id="ptabs"></div>
    <div class="iw">
      <div id="pnote" class="pnote"></div>
      <div class="fr">
        <span>Filter:</span>
        <button class="fc all on" onclick="setF('all',this)">All</button>
        <button class="fc cr" onclick="setF('critical',this)">Critical</button>
        <button class="fc se" onclick="setF('serious',this)">Serious</button>
        <button class="fc mo" onclick="setF('moderate',this)">Moderate</button>
        <button class="fc mi" onclick="setF('minor',this)">Minor</button>
      </div>
      <table aria-label="Accessibility issues">
        <thead><tr>
          <th style="width:52%">Issue</th>
          <th style="width:11%">Severity</th>
          <th style="width:13%">WCAG SC</th>
          <th>POUR</th>
        </tr></thead>
        <tbody id="itb"></tbody>
      </table>
    </div>
  </div>

  <!-- axe-core summary -->
  <div class="card" id="axe">
    <div class="ct">axe-core 4.11.1 — Violations by Rule (All Pages)</div>
    <div class="cb" style="padding:0">
      <table aria-label="axe-core rule violations">
        <thead><tr>
          <th style="width:18%">Rule ID</th>
          <th style="width:11%">Impact</th>
          <th style="width:11%">WCAG SC</th>
          <th style="width:10%">Pages</th>
          <th style="width:10%">Nodes</th>
          <th>Description</th>
        </tr></thead>
        <tbody>
          <tr><td><code>button-name</code></td><td><span class="sb critical">Critical</span></td><td><span class="wc">4.1.2</span></td><td>11 / 11</td><td>11</td><td>Buttons must have discernible text — search menu button on every page</td></tr>
          <tr><td><code>link-name</code></td><td><span class="sb serious">Serious</span></td><td><span class="wc">2.4.4 / 4.1.2</span></td><td>11 / 11</td><td>43</td><td>Links must have discernible text — logo link and image-only card links sitewide</td></tr>
          <tr><td><code>color-contrast</code></td><td><span class="sb serious">Serious</span></td><td><span class="wc">1.4.3</span></td><td>8 / 11</td><td>72</td><td>Elements must have sufficient color contrast — select controls and primary buttons</td></tr>
          <tr><td><code>empty-heading</code></td><td><span class="sb minor">Minor</span></td><td><span class="wc">2.4.6</span></td><td>4 / 11</td><td>22</td><td>Headings should not be empty — accordion h4 elements and footer column h4 elements</td></tr>
          <tr><td><code>heading-order</code></td><td><span class="sb moderate">Moderate</span></td><td><span class="wc">1.3.1</span></td><td>7 / 11</td><td>15</td><td>Heading levels should only increase by one — h2 → h4 jumps in accordion and card components</td></tr>
          <tr><td><code>landmark-unique</code></td><td><span class="sb moderate">Moderate</span></td><td><span class="wc">1.3.1 / 4.1.2</span></td><td>1 / 11</td><td>1</td><td>Landmarks must be unique — &lt;section aria-label="Header banner"&gt; duplicated on Deal Completions CBF</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- Remediation -->
  <div class="card" id="remediation">
    <div class="ct">Remediation Plan</div>
    <div class="cb">
      <div class="rg imm">
        <h4>Immediate &mdash; Fix Before Launch (Critical)</h4>
        <ul class="rl">
          <li data-n="1">Add <code>aria-label="Cynergy Bank home"</code> to all logo links (<code>&lt;a data-name="logo"&gt;</code>) across both brand domains — affects all 11 pages.</li>
          <li data-n="2">Add <code>aria-label="Search"</code> to all header search text inputs — affects all 11 pages.</li>
          <li data-n="3">Add <code>aria-label="Close search"</code> to the search close/toggle button and <code>aria-label="Open search"</code> to the search menu button — affects all 11 pages.</li>
          <li data-n="4">Add <code>aria-label="Go to slide N"</code> to each carousel navigation dot button (Homepage).</li>
          <li data-n="5">Investigate and fix the <code>/cynergy-business-finance//deal-completion</code> route — page renders the home shell with no main content; add a redirect or populate page content.</li>
        </ul>
      </div>
      <div class="rg hi">
        <h4>High Priority &mdash; Fix in Next Sprint (Serious)</h4>
        <ul class="rl">
          <li data-n="1">Fix color-contrast failures on form controls: increase the text and border contrast on <code>&lt;select id="salutation"&gt;</code> and related inputs to meet the 4.5:1 minimum ratio (WCAG 1.4.3).</li>
          <li data-n="2">Fix color-contrast failures on primary <code>&lt;button&gt;</code> elements on Finance Solutions and Deal Completions CBF — ensure button text meets 4.5:1 against the button background.</li>
          <li data-n="3">Add accessible names to all image-only card links: wrap link content in a visually-hidden <code>&lt;span&gt;</code> or add <code>aria-label</code> describing the link destination.</li>
          <li data-n="4">Replace all non-descriptive link text &ldquo;here&rdquo;, &ldquo;click here&rdquo; with descriptive alternatives conveying the link destination — affects 9 of 11 pages.</li>
          <li data-n="5">Fix duplicate inline SVG <code>id</code> attributes — generate unique IDs per SVG render to avoid HTML validity failures.</li>
          <li data-n="6">Add <code>&lt;th scope="col"&gt;</code> column header cells to the Loan Completions deal sheet download table.</li>
        </ul>
      </div>
      <div class="rg med">
        <h4>Medium Priority &mdash; Fix in Upcoming Release</h4>
        <ul class="rl">
          <li data-n="1">Add a &ldquo;Skip to main content&rdquo; link as the first focusable element on all 11 pages: <code>&lt;a href="#main-content" class="skip-link"&gt;Skip to main content&lt;/a&gt;</code>.</li>
          <li data-n="2">Remove or populate empty heading elements: 13 empty <code>&lt;h4&gt;</code> accordion items on Finance Solutions; 4 empty footer <code>&lt;h4&gt;</code> on CBF Home and Deal Completions; empty <code>&lt;h2&gt;</code> on Business Current Account.</li>
          <li data-n="3">Fix heading hierarchy across all affected pages — change accordion and component headings to maintain h1 &rarr; h2 &rarr; h3 sequence; avoid h2 &rarr; h4 or h1 &rarr; h3 jumps.</li>
          <li data-n="4">Ensure each page has exactly one <code>&lt;h1&gt;</code> — 8 pages have duplicates; 3 pages have no <code>&lt;h1&gt;</code> at all. Deal Completions CBF has 4 <code>&lt;h1&gt;</code> elements on one page.</li>
          <li data-n="5">Fix the duplicate <code>aria-label="Header banner"</code> section on Deal Completions CBF — give each <code>&lt;section&gt;</code> landmark a distinct label or merge them.</li>
        </ul>
      </div>
      <div class="rg low">
        <h4>Minor &mdash; Clean Up When Possible</h4>
        <ul class="rl">
          <li data-n="1">Add <code>&lt;h1&gt;</code> to the Cynergy Bank Homepage (currently has no first-level heading; first visible heading is an <code>&lt;h2&gt;</code>).</li>
          <li data-n="2">Add <code>&lt;h1&gt;</code> to the CBF Homepage (no heading at all; screen readers cannot determine page purpose).</li>
          <li data-n="3">Remove the 7 console JavaScript errors on the Business Current Account page — these may affect assistive technology interoperability.</li>
        </ul>
      </div>
    </div>
  </div>

  <!-- WCAG Compliance -->
  <div class="card" id="compliance">
    <div class="ct">WCAG 2.1 AA Compliance Summary</div>
    <div class="cb" style="padding:0">
      <table class="ct2" aria-label="WCAG compliance status">
        <thead><tr>
          <th style="width:13%">Criterion</th>
          <th style="width:34%">Description</th>
          <th style="width:13%">Status</th>
          <th>Notes</th>
        </tr></thead>
        <tbody>
          <tr><td class="wc">1.1.1</td><td>Non-text Content</td><td class="fail">&#10008; Fails</td><td>Logo links and image-only card links lack accessible names on all 11 pages (axe: link-name)</td></tr>
          <tr><td class="wc">1.3.1</td><td>Info and Relationships</td><td class="fail">&#10008; Fails</td><td>Missing h1, duplicate h1, heading jumps (h2&rarr;h4), empty headings, data table no th headers</td></tr>
          <tr><td class="wc">1.4.3</td><td>Contrast (Minimum)</td><td class="fail">&#10008; Fails</td><td>Form controls and primary buttons fail contrast ratio on 8 of 11 pages (axe: color-contrast)</td></tr>
          <tr><td class="wc">2.1.1</td><td>Keyboard Accessible</td><td class="part">&#9888; Partial</td><td>All pages navigable, but icon-only buttons lacking accessible name may be skipped by some ATs</td></tr>
          <tr><td class="wc">2.4.1</td><td>Bypass Blocks</td><td class="fail">&#10008; Fails</td><td>No skip navigation link present on any of the 11 pages</td></tr>
          <tr><td class="wc">2.4.4</td><td>Link Purpose (In Context)</td><td class="fail">&#10008; Fails</td><td>Logo and image links have no accessible name; non-descriptive "here"/"click here" text sitewide</td></tr>
          <tr><td class="wc">2.4.6</td><td>Headings and Labels</td><td class="fail">&#10008; Fails</td><td>Empty h4/h2 heading elements on 4 pages (axe: empty-heading, 22 total nodes)</td></tr>
          <tr><td class="wc">3.1.1</td><td>Language of Page</td><td class="pass">&#10004; Passes</td><td>lang="en" correctly declared on all 11 pages</td></tr>
          <tr><td class="wc">4.1.1</td><td>Parsing (Valid HTML)</td><td class="fail">&#10008; Fails</td><td>Duplicate SVG id attributes sitewide; empty heading elements</td></tr>
          <tr><td class="wc">4.1.2</td><td>Name, Role, Value</td><td class="fail">&#10008; Fails</td><td>Logo link, search input, and icon buttons have no accessible name on every page; duplicate landmark on CBF Deal Completions (axe: landmark-unique)</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="foot">
    <span>Accessibility Audit &middot; Cynergy Bank (Staging) &middot; 31 March 2026</span>
    <span>Standard: WCAG 2.1 Level AA &middot; Methods: DOM Inspection + axe-core 4.11.1 &middot; Auditor: GitHub Copilot</span>
  </div>
</main>
</div>
<script>
const PG=${pgDataJSON};

// Severity bars
const SD=[
  {k:"critical",l:"Critical",n:${totCrit},c:"#c0392b"},
  {k:"serious",l:"Serious",n:${totSer},c:"#e67e22"},
  {k:"moderate",l:"Moderate",n:${totMod},c:"#d4ac0d"},
  {k:"minor",l:"Minor",n:${totMin},c:"#27ae60"}
];
const mx=Math.max(...SD.map(d=>d.n));
document.getElementById("sev-chart").innerHTML=SD.map(d=>\`
<div><div class="bm"><span class="n" style="color:\${d.c}">\${d.l}</span><span class="c">\${d.n} issues</span></div>
<div class="bt"><div class="bf" style="width:\${(d.n/mx*100).toFixed(1)}%;background:\${d.c}"></div></div></div>\`).join("");

// Donut
const PD=[
  {l:"Perceivable",n:${totP},c:"#2980b9"},
  {l:"Operable",n:${totO},c:"#8e44ad"},
  {l:"Understandable",n:${totU},c:"#16a085"},
  {l:"Robust",n:${totR},c:"#c0392b"}
].filter(d=>d.n>0);
const T=PD.reduce((a,d)=>a+d.n,0),CX=64,CY=64,R=46;
let ag=-Math.PI/2,ps=[];
PD.forEach(d=>{
  const a=(d.n/T)*2*Math.PI,x1=CX+R*Math.cos(ag),y1=CY+R*Math.sin(ag);ag+=a;
  const x2=CX+R*Math.cos(ag),y2=CY+R*Math.sin(ag);
  ps.push(\`<path d="M\${CX},\${CY} L\${x1.toFixed(2)},\${y1.toFixed(2)} A\${R},\${R} 0 \${a>Math.PI?1:0},1 \${x2.toFixed(2)},\${y2.toFixed(2)} Z" fill="\${d.c}" opacity=".87"/>\`);
});
ps.push(\`<circle cx="\${CX}" cy="\${CY}" r="28" fill="white"/>\`);
ps.push(\`<text x="\${CX}" y="\${CY-5}" text-anchor="middle" font-size="12" font-weight="800" fill="#1a1a2e">\${T}</text>\`);
ps.push(\`<text x="\${CX}" y="\${CY+8}" text-anchor="middle" font-size="7" fill="#6b7280" font-weight="600">ISSUES</text>\`);
document.getElementById("dsvg").innerHTML=ps.join("");
document.getElementById("dleg").innerHTML=PD.map(d=>\`<div class="dr"><span class="ds" style="background:\${d.c}"></span><span class="dn">\${d.l}</span><span class="dv" style="color:\${d.c}">\${d.n}</span></div>\`).join("");

// Tabs + table
let CP=0,CF="all";
function esc(s){return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}
function buildTabs(){
  document.getElementById("ptabs").innerHTML=PG.map((p,i)=>{
    const cr=p.i.filter(x=>x.s==="critical").length;
    return\`<button class="tb\${i===0?" on":""}" onclick="selectPage(\${i})">\${esc(p.n)}\${cr?\` <span style="background:#c0392b;color:#fff;border-radius:10px;padding:1px 5px;font-size:.62rem">\${cr}</span>\":""}</button>\`;
  }).join("");
}
function selectPage(i){
  CP=i;
  document.querySelectorAll(".tb").forEach((t,j)=>t.classList.toggle("on",j===i));
  const note=document.getElementById("pnote");
  if(PG[i].note){note.textContent=PG[i].note;note.classList.add("show");}else{note.classList.remove("show");}
  render();
}
function setF(f,el){CF=f;document.querySelectorAll(".fc").forEach(c=>c.classList.remove("on"));el.classList.add("on");render();}
function render(){
  const pg=PG[CP];
  const iss=CF==="all"?pg.i:pg.i.filter(x=>x.s===CF);
  const tb=document.getElementById("itb");
  if(!iss.length){tb.innerHTML=\`<tr><td colspan="4" style="text-align:center;padding:28px;color:#6b7280">No issues match this filter for this page.</td></tr>\`;return;}
  const isAxe=d=>d.includes("axe:");
  tb.innerHTML=iss.map(x=>{
    const ax=isAxe(x.d)?\`<span style="background:#1565c0;color:#fff;font-size:.6rem;font-weight:700;padding:1px 5px;border-radius:3px;margin-left:4px;vertical-align:middle">axe</span>\`:"";
    const dClean=esc(x.d).replace(/\\(axe:[^)]+\\)/g,"").trim();
    return\`<tr><td>\${dClean}\${ax}</td><td><span class="sb \${x.s}">\${x.s}</span></td><td><span class="wc">\${x.w}</span></td><td><span class="pb \${x.p}">\${x.p.charAt(0).toUpperCase()}</span> <span style="font-size:.76rem;color:#6b7280">\${x.p.charAt(0).toUpperCase()+x.p.slice(1)}</span></td></tr>\`;
  }).join("");
}
buildTabs();render();

// Highlight active nav on scroll
const sections=["summary","pour","findings","axe","pages","remediation","compliance"];
const navLinks=document.querySelectorAll("a.nav[href^='#']");
window.addEventListener("scroll",()=>{
  let cur="";
  sections.forEach(id=>{const el=document.getElementById(id);if(el&&el.getBoundingClientRect().top<160)cur=id;});
  navLinks.forEach(a=>{a.classList.toggle("on",a.getAttribute("href")==="#"+cur);});
},{passive:true});
</script>
</body>
</html>`;

fs.writeFileSync(OUT, html, 'utf8');
console.log('Written: ' + OUT);
console.log('Total issues: ' + totAll + ' | Crit:' + totCrit + ' Ser:' + totSer + ' Mod:' + totMod + ' Min:' + totMin);
console.log('POUR: P=' + totP + ' O=' + totO + ' U=' + totU + ' R=' + totR);
