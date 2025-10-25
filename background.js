/**
 * Job Description Capture Extension - Background Service Worker
 * 
 * Configuration is loaded from config.js (not tracked in git)
 * To set up: Copy config.template.js to config.js and add your credentials
 */

// Import configuration from external file
// This allows us to keep credentials separate from code
importScripts('config.js');

// Verify configuration is loaded
if (typeof SHEET_ID === 'undefined' || SHEET_ID === 'YOUR_GOOGLE_SHEET_ID_HERE') {
  console.error('ERROR: Configuration not found or not set up!');
  console.error('Please copy config.template.js to config.js and add your Google Sheet ID');
}

// ===== Utilities =====
function canonicalizeUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = "";
    const keep = new Set(["jk","gh_jid","jobId","job_id","rid"]);
    [...u.searchParams.keys()].forEach(k => { if (!keep.has(k)) u.searchParams.delete(k); });
    u.hostname = u.hostname.toLowerCase();
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1);
    return u.toString();
  } catch { return raw; }
}

async function sha256Base64Url(s) {
  const enc = new TextEncoder();
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(s));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/,"");
}

function savedDateISO() {
  const d = new Date();
  const year = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric" }).format(d);
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, month: "2-digit" }).format(d);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, day: "2-digit" }).format(d);
  return `${year}-${month}-${day}`;
}



function chunkForCellLimit(str, limit = 50000) {
  const out = [];
  for (let i = 0; i < str.length; i += limit) out.push(str.slice(i, i + limit));
  return out;
}

async function appendRowsWithRetry(sheetId, range, rows) {
  const token = await new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: true }, t => 
      t ? resolve(t) : reject(new Error("No Google auth token"))
    );
  });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW`;

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ values: rows })
  });
  
  if (!resp.ok) throw new Error(await resp.text());
}

async function getBestJDFromAllFrames(tabId) {
  // Inject Readability.js into ALL frames (ignore failures)
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: "MAIN",
      files: ["Readability.js"]
    });
  } catch {}

  // Pass 1: gather JD-like candidates from every frame
  const pass1Array = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    world: "MAIN",
    func: () => {
      // --- page world ---

      // Extract job metadata from meta tags only
      const extractJobMetadata = () => {
        let title = "";
        let company = "";
        
        // Check meta tags
        const metaTags = document.querySelectorAll('meta');
        metaTags.forEach(meta => {
          const property = meta.getAttribute('property') || meta.getAttribute('name') || '';
          const content = meta.getAttribute('content') || '';
          
          // Title from og:title or twitter:title
          if (!title && (property === 'og:title' || property === 'twitter:title')) {
            // Clean up title - remove location and site name suffixes
            title = content.replace(/\s*-\s*[^-]*\d{5}.*$/i, '').trim(); // Remove "- Location, STATE ZIP - Site"
            title = title.replace(/\s*[\|\-–]\s*(Indeed|LinkedIn|Glassdoor).*$/i, '').trim();
          }
          
          // Company from og:description or twitter:description (Indeed uses this)
          if (!company && (property === 'og:description' || property === 'twitter:description')) {
            // Only use if it's short (likely company name, not full description)
            if (content.length < 100) {
              company = content.trim();
            }
          }
          
          // Also try og:site_name as fallback
          if (!company && property === 'og:site_name') {
            company = content;
          }
        });
        
        // Fallback to page title if meta tags don't have it
        if (!title && document.title) {
          title = document.title.replace(/[\|\-–]\s*(Indeed|LinkedIn|Glassdoor|ZipRecruiter).*$/i, '').trim();
        }
        
        return { title, company };
      };

      // Trim everything after common legal/EEO/application sections
      const cutTail = (text) => {
        if (!text) return "";
        const t = text.trim();
        const lower = t.toLowerCase();
        const markers = [
          "voluntary self", "self-identification", "self identification",
          "equal employment", "eeo ", "eeo statement",
          "accommodations", "reasonable accommodation",
          "privacy policy", "do not sell", "gdpr", "ccpa",
          "create a job alert", "apply for this job", "submit application"
        ];
        const idxs = markers
          .map(m => lower.indexOf(m))
          .filter(i => i > 400); // only cut if it appears deep enough to be a tail
        return idxs.length ? t.slice(0, Math.min(...idxs)).trim() : t;
      };

      const stripHTML = (html) => {
        const div = document.createElement("div");
        div.innerHTML = html || "";
        div.querySelectorAll("script,style,noscript").forEach(n => n.remove());
        div.querySelectorAll("li").forEach(li => {
          li.insertAdjacentText("beforebegin", "- " + li.innerText.trim() + "\n");
        });
        return div.innerText.replace(/\u00A0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
      };

      const scoreJD = (text, { aCount = 0 } = {}) => {
        if (!text) return -1;
        const t = text.trim();
        const L = t.length;
        const smallPenalty = L < 300 ? 2 : 0;
        const lower = t.toLowerCase();
        const kws = [
          "responsibilities","requirements","qualifications","experience",
          "what you'll do","what you will do","about the role","about you",
          "skills","benefits","preferred","nice to have","who you are",
          "minimum qualifications","preferred qualifications"
        ];
        const hits = kws.reduce((n,k)=> n + (lower.includes(k) ? 1 : 0), 0);
        const bulletCt = (t.match(/(^|\n)\s*[-•–]\s+/g) || []).length;
        const menuSignals = ["privacy","terms","cookie","subscribe","departments","locations","blog","search","home","contact"];
        const menuHits = menuSignals.reduce((n,k)=> n + (lower.includes(k) ? 1 : 0), 0);
        const lenScore = Math.max(0, Math.min(12, (L - 600) / 1800));
        return hits * 6 + bulletCt * 2 + lenScore - menuHits * 3 - Math.min(8, aCount * 0.5) - smallPenalty;
      };

      // Helper: skip obvious application/form containers
      const isInsideForm = (node) =>
        !!node.closest("#application, .application, form, [role='form'], [data-qa='apply'], [data-apply]");

      const addNodeCandidate = (node, source, arr) => {
        try {
          if (isInsideForm(node)) return;  // <-- NEW: don’t capture application blocks
          const html = node.outerHTML || node.innerHTML || "";
          const aCount = (html.match(/<a\b/gi) || []).length;
          const txt = cutTail(stripHTML(html));           // <-- NEW: cut tail before scoring
          if (txt && txt.length > 200) arr.push({ source, text: txt, aCount });
        } catch {}
      };

      const candidates = [];
      
      // Extract metadata from meta tags
      const metadata = extractJobMetadata();

      // JSON-LD JobPosting (kept; harmless if none present)
      try {
        document.querySelectorAll("script[type='application/ld+json']").forEach(s => {
          try {
            const data = JSON.parse(s.textContent);
            const arr = Array.isArray(data) ? data : [data];
            arr.forEach(obj => {
              const nodes = obj["@graph"] ? obj["@graph"] : [obj];
              nodes.forEach(n => {
                const types = [].concat(n["@type"] || []);
                if (types.includes("JobPosting")) {
                  const txt = cutTail(stripHTML(n.description || ""));
                  if (txt) candidates.push({ source: "jsonld", text: txt, aCount: 0 });
                }
              });
            });
          } catch {}
        });
      } catch {}

      // Generic selectors (unchanged list)
      const sels = [
        "[itemprop='description']",
        "[data-automation-id='jobPostingDescription']",
        "[data-automation-id='richTextArea']",
        ".job-description, .jobDescription, .job__description, .description",
        "article",
        "main"
      ];
      sels.forEach(sel => {
        document.querySelectorAll(sel).forEach(node => addNodeCandidate(node, "selector:"+sel, candidates));
      });

      // Heuristic sweep (unchanged)
      const reHint = /(job|description|jd|posting|position|opportunity|career|responsibilit|qualificat)/i;
      document.querySelectorAll("div,section,article").forEach(node => {
        try {
          if (isInsideForm(node)) return; // <-- NEW: don’t pull heuristic from forms
          const idc = ((node.id || "") + " " + (node.className || "")).toString();
          if (!reHint.test(idc)) return;
          const len = (node.innerText || "").trim().length;
          if (len < 400) return;
          addNodeCandidate(node, "heuristic", candidates);
        } catch {}
      });

      // Readability fallback (unchanged)
      try {
        if (window.Readability) {
          const art = new Readability(document).parse();
          if (art?.content) {
            const txt = cutTail(stripHTML(art.content)); // <-- NEW: cut tail
            candidates.push({ source: "readability", text: txt, aCount: 0 });
          }
        }
      } catch {}

      // Score this frame's candidates
      candidates.forEach(c => c._score = scoreJD(c.text, { aCount: c.aCount }));
      candidates.sort((a,b) => (b._score ?? 0) - (a._score ?? 0));
      let best = candidates[0] || null;

      // Defensive final trim on the chosen candidate
      if (best?.text) {
        best.text = cutTail(best.text);
        
        // Prepend job title and company from meta tags if available
        const header = [];
        if (metadata.title) header.push(`Job Title: ${metadata.title}`);
        if (metadata.company) header.push(`Company: ${metadata.company}`);
        if (header.length > 0) {
          best.text = header.join('\n') + '\n\n' + best.text;
        }
      }

      // Also return body length for hard fallback
      const bodyLen = (document.body?.innerText || "").length;

      return { href: location.href, best, bodyLen };
      // --- page world end ---
    }
  });

  // Normalize: pass1Array is an array of {frameId, result}
  const pass1 = pass1Array.map(r => r.result).filter(Boolean);

  // If any frame had a candidate, return the best overall
  const found = pass1
    .map(x => x.best ? { href: x.href, ...x.best } : null)
    .filter(Boolean);

  if (found.length) {
    found.sort((a,b) => (b._score ?? b.score ?? 0) - (a._score ?? a.score ?? 0));
    const top = found[0];
    return { href: top.href, source: top.source, text: top.text, score: top._score ?? top.score ?? 0 };
  }

  // Hard fallback: choose the frame with largest body text
  const pass2Array = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    world: "MAIN",
    func: () => {
      const text = (document.body?.innerText || "").trim();
      return { href: location.href, text, len: text.length };
    }
  });

  const bodies = pass2Array.map(r => r.result).filter(Boolean)
    .sort((a,b) => (b.len || 0) - (a.len || 0));

  if (bodies.length && bodies[0].len > 0) {
    const top = bodies[0];
    return { href: top.href, source: "body-fallback", text: top.text, score: 0 };
  }

  return null; // truly nothing
}


// ===== Main action =====
chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (!/^https?:/i.test(tab.url || "")) throw new Error("Open an https page.");

    const page = await getBestJDFromAllFrames(tab.id);
    if (!page?.text) throw new Error("Couldn't find a job description (skipped menus).");

    const href = tab.url;
    const canon = canonicalizeUrl(href);
    const fullHash = await sha256Base64Url(canon);
    const uid = fullHash.slice(0, 5); // first 5 chars of hash
    const date_saved = savedDateISO();

    const chunks = chunkForCellLimit(page.text);
    const rows = chunks.map(chunk => [uid, date_saved, href, chunk, false]);

    await appendRowsWithRetry(SHEET_ID, RANGE, rows);

    console.log(`Saved JD via ${page.source} (score ${page.score}) — ${chunks.length} row(s)`);
  } catch (e) {
    console.error("Save failed:", e);
  }
});
