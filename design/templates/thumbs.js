/* Skeleton thumbnails for the start-screen mockups. Pure decoration. */
const THUMBS = {
  blank: `
    <rect x="1" y="1" width="94" height="62" rx="7" fill="none" stroke="currentColor" stroke-opacity="0.14" stroke-dasharray="4 4"/>
    <path d="M48 24v16M40 32h16" stroke="currentColor" stroke-opacity="0.28" stroke-width="2" stroke-linecap="round"/>`,
  site: `
    <rect x="7" y="7" width="82" height="5" rx="2.5" class="f3"/>
    <rect x="7" y="19" width="38" height="6" rx="3" class="f1"/>
    <rect x="7" y="30" width="30" height="4" rx="2" class="f2"/>
    <rect x="7" y="38" width="24" height="4" rx="2" class="f3"/>
    <rect x="7" y="47" width="22" height="9" rx="3" class="f1"/>
    <rect x="52" y="19" width="37" height="37" rx="4" class="f3"/>
    <rect x="7" y="60" width="82" height="1" rx="0.5" class="f3"/>`,
  shop: `
    <rect x="7" y="7" width="82" height="5" rx="2.5" class="f3"/>
    <rect x="7" y="19" width="38" height="17" rx="3" class="f2"/>
    <rect x="51" y="19" width="38" height="17" rx="3" class="f2"/>
    <rect x="7" y="40" width="38" height="17" rx="3" class="f3"/>
    <rect x="51" y="40" width="38" height="17" rx="3" class="f3"/>`,
  bot: `
    <rect x="7" y="14" width="46" height="13" rx="6.5" class="f2"/>
    <rect x="40" y="33" width="49" height="13" rx="6.5" class="f1"/>
    <rect x="7" y="52" width="34" height="10" rx="5" class="f3"/>`,
  game: `
    <rect x="16" y="20" width="9" height="9" rx="2" class="f1"/>
    <rect x="25" y="20" width="9" height="9" rx="2" class="f1"/>
    <rect x="34" y="20" width="9" height="9" rx="2" class="f1"/>
    <rect x="43" y="20" width="9" height="9" rx="2" class="f1"/>
    <rect x="43" y="29" width="9" height="9" rx="2" class="f1"/>
    <rect x="52" y="29" width="9" height="9" rx="2" class="f2"/>
    <circle cx="71" cy="33.5" r="3.5" class="f1"/>
    <rect x="16" y="50" width="64" height="3" rx="1.5" class="f3"/>`,
  board: `
    <rect x="7" y="7" width="82" height="5" rx="2.5" class="f3"/>
    <rect x="7" y="19" width="24" height="36" rx="3" class="f3"/>
    <rect x="35" y="19" width="24" height="36" rx="3" class="f2"/>
    <rect x="63" y="19" width="24" height="36" rx="3" class="f3"/>
    <rect x="11" y="42" width="16" height="9" rx="2" class="f2"/>
    <rect x="39" y="30" width="16" height="21" rx="2" class="f1"/>
    <rect x="67" y="48" width="16" height="3" rx="1.5" class="f3"/>`,
};

function paint() {
  for (const node of document.querySelectorAll(".thumb[data-kind]")) {
    const body = THUMBS[node.dataset.kind] || THUMBS.blank;
    node.innerHTML = `<svg viewBox="0 0 96 64" aria-hidden="true">${body}</svg>`;
  }
}

window.paintThumbs = paint;

/* Hide the variant label when the page is embedded in the gallery. */
if (window.self !== window.top) {
  const hide = () => document.querySelectorAll(".badge").forEach((n) => (n.style.display = "none"));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hide);
  else hide();
}

const theme = new URLSearchParams(location.search).get("theme");
if (theme === "dark") document.documentElement.dataset.theme = "dark";

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint);
else paint();
