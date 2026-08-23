
const STORAGE_KEY = 'playlistFolders';
const HIDDEN_KEY = 'playlistFoldersHidden';

function getText(node) {
  return ((node && node.textContent) || '').trim();
}

function normalizeUrl(url) {
  try {
    return new URL(url, window.location.href).href;
  } catch (e) {
    return url;
  }
}

// URLs captured from the library page look like
//   https://music.youtube.com/library/playlist?list=PLxxx
// but YT Music's router redirects that form to home. The accepted form is
//   https://music.youtube.com/playlist?list=PLxxx
// so strip the `/library/` segment. Used wherever we hand the URL to the
// browser as a real <a href> (which bypasses any SPA interception).
function normalizePlaylistHref(url) {
  if (!url) return url;
  try {
    return url.replace('/library/playlist', '/playlist');
  } catch (e) {
    return url;
  }
}

// Best-effort: shrink known YT Music thumbnail URL patterns to a smaller
// size suited to the 100-200px cells in our folder cards. If the URL
// doesn't match a known pattern, it's returned unchanged. This trades a
// bit of image sharpness for a meaningfully smaller payload, which is
// usually the bigger bottleneck for visible-on-load thumbnails.
//
// Known patterns we rewrite:
//   lh3.googleusercontent.com/...=w226-h226-l90-rj   ->   =w120-h120-c
//   yt3.ggpht.com / i.ytimg.com /.../default.jpg    ->   /sddefault.jpg
function shrinkPlaylistThumbnail(url) {
  if (!url) return url;
  try {
    const u = new URL(url);
    const host = (u.hostname || '').toLowerCase();
    if (host.endsWith('googleusercontent.com')) {
      // Match =wNNN (-hNNN)? followed by any number of -keyNN suffixes,
      // optionally ending in -rj. Replace with =w120-h120-c.
      const re = /=w\d+(?:-h\d+)?(?:-\w+\d+)*(?:-rj)?$/i;
      if (re.test(u.href)) return u.href.replace(re, '=w120-h120-c');
    } else if (host.endsWith('ggpht.com') || host.endsWith('ytimg.com')) {
      // Swap any /default.jpg variant (hq/mq/sd/maxres) or numbered /0-3.jpg
      // for /sddefault.jpg (640x480). Falls through unchanged if no match.
      const re = /\/(?:(?:hq|mq|sd|maxres)?default|[0-3])\.jpg$/i;
      if (re.test(u.href)) return u.href.replace(re, '/sddefault.jpg');
    }
  } catch (e) {
    // ignore — return original URL on any parse error
  }
  return url;
}

// Add <link rel="preconnect"> tags for every distinct image host we know
// about. This warms DNS + TCP + TLS before the actual image fetches
// happen, saving ~100-300ms on the first request to each host. Idempotent
// — duplicate host tags are skipped.
function preconnectToImageHosts() {
  try {
    const hosts = new Set();
    if (imageUrlMap) {
      for (const imgUrl of imageUrlMap.values()) {
        try {
          const u = new URL(imgUrl);
          if (u.host) hosts.add(u.host);
        } catch (e) {}
      }
    }
    for (const host of hosts) {
      if (!host) continue;
      const sel = `link[rel="preconnect"][data-ytm-preconnect][href="//${host}"]`;
      if (document.querySelector(sel)) continue;
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = '//' + host;
      link.crossOrigin = 'anonymous';
      link.setAttribute('data-ytm-preconnect', '1');
      document.head.appendChild(link);
    }
  } catch (e) {
    // ignore
  }
}

function cleanText(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

function isBadPlaylistTitle(t) {
  if (!t) return true;
  const s = cleanText(t);
  if (s.length < 2) return true;
  const bad = [
    /^play all$/i,
    /^shuffle play$/i,
    /^add to queue$/i,
    /^more$/i,
    /^menu$/i,
    /^play$/i,
    /^share$/i
  ];
  return bad.some((re) => re.test(s));
}

function getPlaylistTitleFromAnchor(node) {
  if (!node || !node.getAttribute) return '';

  function getTextFromElement(el) {
    if (!el) return '';
    const titleAttr = el.getAttribute('aria-label') || el.getAttribute('title');
    const titleText = cleanText(titleAttr || '');
    if (titleText && !isBadPlaylistTitle(titleText)) return titleText;
    let text = el.textContent || el.innerText || '';
    if (el.querySelector) {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('.ytm-folder-badge').forEach((badge) => badge.remove());
      text = clone.textContent || clone.innerText || '';
    }
    text = cleanText(text);
    if (text && !isBadPlaylistTitle(text)) return text;
    return '';
  }

  const selectors = ['yt-formatted-string', '.title', '.title-text', '.yt-simple-endpoint', 'span', 'h3', 'h2'];
  const group = node.closest && node.closest('ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer, ytmusic-playlist-shelf-renderer, ytmusic-item-section-renderer, ytmusic-carousel-shelf-renderer, ytmusic-shelf-renderer');
  if (group) {
    for (const sel of selectors) {
      const el = group.querySelector && group.querySelector(sel);
      const text = getTextFromElement(el);
      if (text) return text;
    }
  }

  const directTitle = getTextFromElement(node);
  if (directTitle) return directTitle;

  for (const sel of selectors) {
    const el = node.querySelector && node.querySelector(sel);
    const text = getTextFromElement(el);
    if (text) return text;
  }

  return '';
}

function isHomePage() {
  try {
    const host = (location.hostname || '').toLowerCase();
    if (!host.includes('music.youtube.com')) return false;

    const path = (location.pathname || '').toLowerCase();
    const hash = (location.hash || '').toLowerCase();

    const nonHomeTokens = ['library', 'playlist', 'playlists', 'search', 'watch', 'browse', 'queue', 'album', 'artist'];
    for (const token of nonHomeTokens) {
      if (path.includes(token) || hash.includes(token)) return false;
    }

    if (document.querySelector('ytmusic-home, ytmusic-home-page, ytmusic-browse')) return true;

    return (path === '' || path === '/') && (!hash || hash === '#' || hash === '#/');
  } catch (e) {
    return false;
  }
}

function removePanelAndBadges() {
  const existing = document.getElementById('ytm-playlist-folder-panel');
  if (existing) existing.remove();
  document.querySelectorAll('.ytm-folder-badge').forEach((badge) => badge.remove());
  document.querySelectorAll('.ytm-card-menu').forEach((m) => m.remove());
  document.querySelectorAll('.ytm-more-menu').forEach((m) => m.remove());
  // Close the folder detail overlay if it's open
  closeFolderDetail();
  // Un-hide the native "From your library" shelf so it returns when our panel is gone
  document.querySelectorAll('ytmusic-shelf-renderer.ytm-hidden-shelf').forEach((s) => {
    s.classList.remove('ytm-hidden-shelf');
  });
}

function looksLikePlaylistLink(node) {
  try {
    const hrefRaw = node.getAttribute ? (node.getAttribute('href') || '') : '';
    const dataHrefRaw = node.getAttribute ? (node.getAttribute('data-url') || '') : '';
    const href = (hrefRaw + '').toLowerCase();
    const dataHref = (dataHrefRaw + '').toLowerCase();
    const playlistHref = href.includes('/playlist') || href.includes('list=') || dataHref.includes('/playlist') || dataHref.includes('list=');
    if (!playlistHref) return false;
    return !!node.closest && !!node.closest('ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer, ytmusic-playlist-shelf-renderer, ytmusic-shelf-renderer, ytmusic-item-section-renderer, ytmusic-carousel-shelf-renderer');
  } catch (e) {
    return false;
  }
}

function extractPlaylists() {
  const results = [];
  const seen = new Set();

  function cleanText(s) {
    return (s || '').replace(/\s+/g, ' ').trim();
  }

  function findTitleFromNode(node) {
    try {
      if (!node) return '';

      function isBadLabel(t) {
        if (!t) return true;
        const s = t.trim();
        if (s.length < 2) return true;
        const bad = [
          /^play all$/i,
          /^shuffle play$/i,
          /^add to queue$/i,
          /^more$/i,
          /^menu$/i,
          /^play$/i,
          /^share$/i
        ];
        for (const re of bad) if (re.test(s)) return true;
        return false;
      }

      function getTextFromElement(el) {
        if (!el) return '';
        const attrText = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'));
        if (attrText && !isBadLabel(attrText)) return cleanText(attrText);
        const txt = cleanText(el.textContent || el.innerText || '');
        if (txt && !isBadLabel(txt)) return txt;
        return '';
      }

      const directLabel = getTextFromElement(node);
      if (directLabel) return directLabel;

      const renderer = node.closest && node.closest('ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer, ytmusic-playlist-shelf-renderer, ytmusic-item-section-renderer, ytmusic-carousel-shelf-renderer, ytmusic-shelf-renderer');
      const selectors = [
        'yt-formatted-string.title',
        'yt-formatted-string#title',
        'yt-formatted-string',
        '.title',
        'span.title',
        '.subtitle',
        'h3',
        'h2',
        'span'
      ];

      if (renderer) {
        for (const sel of selectors) {
          const el = renderer.querySelector && renderer.querySelector(sel);
          const title = getTextFromElement(el);
          if (title) return title;
        }
      }

      const parentSelectors = [
        'ytmusic-two-row-item-renderer',
        'ytmusic-responsive-list-item-renderer',
        'ytmusic-playlist-shelf-renderer'
      ];
      for (const sel of parentSelectors) {
        const parent = node.closest && node.closest(sel);
        if (parent) {
          for (const s of selectors) {
            const el = parent.querySelector && parent.querySelector(s);
            const title = getTextFromElement(el);
            if (title) return title;
          }
        }
      }

      if (node.parentElement) {
        for (const sel of selectors) {
          const el = node.parentElement.querySelector && node.parentElement.querySelector(sel);
          const title = getTextFromElement(el);
          if (title) return title;
        }
      }

      const sibling = node.nextElementSibling || node.previousElementSibling;
      const siblingText = getTextFromElement(sibling);
      if (siblingText) return siblingText;

      return '';
    } catch (e) {
      return '';
    }
  }

  const candidates = new Map();
  function isBadLabel(t) {
    if (!t) return true;
    const s = t.trim();
    if (s.length < 2) return true;
    const bad = [
      /^play all$/i,
      /^shuffle play$/i,
      /^add to queue$/i,
      /^more$/i,
      /^menu$/i,
      /^play$/i,
      /^share$/i
    ];
    for (const re of bad) if (re.test(s)) return true;
    return false;
  }

  function titleScore(title) {
    if (!title) return 0;
    let score = cleanText(title).length;
    if (!isBadLabel(title)) score += 100;
    return score;
  }

  // Heuristic: reject data: URIs (YT Music uses a transparent 1px gif as a
  // lazy-load placeholder; we want the real image, not the placeholder).
  function isRealImageUrl(u) {
    if (!u) return false;
    const s = String(u);
    if (!s) return false;
    if (s.startsWith('data:')) return false;
    // YT Music placeholder SVGs (no thumbnail yet) — usually a 1x1
    if (/1x1|spacer|placeholder/i.test(s) && s.length < 200) return false;
    return true;
  }

  // Extract a usable image URL from an <img> element, handling lazy-loading
  // (srcset / data-src / data-thumb / data-thumbnails JSON / --yt-img-src CSS
  // var) and missing src. Skips transparent data: placeholders.
  function pickImgSrc(img) {
    if (!img) return null;
    try {
      if (img.src && isRealImageUrl(img.src)) return img.src;
      if (img.currentSrc && isRealImageUrl(img.currentSrc)) return img.currentSrc;
      const srcset = img.getAttribute && (img.getAttribute('srcset') || img.getAttribute('data-srcset'));
      if (srcset) {
        // Take the highest-resolution entry (last in srcset is usually largest)
        const parts = srcset.split(',').map((p) => p.trim().split(/\s+/)[0]).filter(Boolean);
        for (let i = parts.length - 1; i >= 0; i--) {
          if (isRealImageUrl(parts[i])) return parts[i];
        }
      }
      const dataSrc = img.getAttribute && (img.getAttribute('data-src') || img.getAttribute('data-thumb') || img.getAttribute('data-thumb-url') || img.getAttribute('data-image'));
      if (dataSrc && isRealImageUrl(dataSrc)) return dataSrc;
      // data-thumbnails is sometimes a JSON array of URL strings
      const dataThumbs = img.getAttribute && img.getAttribute('data-thumbnails');
      if (dataThumbs) {
        try {
          const arr = JSON.parse(dataThumbs);
          if (Array.isArray(arr)) {
            for (let i = arr.length - 1; i >= 0; i--) {
              if (isRealImageUrl(arr[i])) return arr[i];
            }
          }
        } catch (e) {}
      }
      // --yt-img-src:url(...) custom-property (YT Music sometimes uses it)
      try {
        const style = img.getAttribute && img.getAttribute('style');
        if (style) {
          const m = style.match(/--yt-img-src\s*:\s*url\((['"]?)([^'")]+)\1\)/);
          if (m && m[2] && isRealImageUrl(m[2])) return m[2];
        }
      } catch (e) {}
    } catch (e) {}
    return null;
  }

  // Recursively walk light DOM + every shadow root under `scope`, looking
  // for an image whose URL resolves. Used as the deepest fallback after
  // strategy-specific lookups fail.
  function findImgRecursive(root) {
    if (!root) return null;
    try {
      // Light-DOM images
      const imgs = root.querySelectorAll && root.querySelectorAll('img');
      if (imgs && imgs.length) {
        for (const img of imgs) {
          const src = pickImgSrc(img);
          if (src) return src;
        }
      }
      // Recurse into every element's shadow root (YT Music uses several
      // nested custom elements; the actual <img> may be 3+ levels deep).
      const all = root.querySelectorAll && root.querySelectorAll('*');
      if (all && all.length) {
        for (const el of all) {
          if (el.shadowRoot) {
            const found = findImgRecursive(el.shadowRoot);
            if (found) return found;
          }
        }
      }
      // CSS background-image on any element with a style attr
      try {
        const styled = root.querySelectorAll && root.querySelectorAll('[style*="background"], ytmusic-thumbnail-renderer, .thumbnail, .image');
        if (styled && styled.length) {
          for (const el of styled) {
            const style = el.getAttribute && el.getAttribute('style');
            if (!style) continue;
            const m = style.match(/url\((['"]?)([^'")]+)\1\)/);
            if (m && m[2] && isRealImageUrl(m[2])) return m[2];
          }
        }
      } catch (e) {}
    } catch (e) {}
    return null;
  }

  // Search a candidate element for an image. Tries targeted lookups first
  // (known thumbnail containers), then falls back to a deep recursive walk
  // through light DOM + every shadow root.
  function findImgInScope(scope) {
    if (!scope) return null;
    try {
      // Targeted: <ytmusic-thumbnail-renderer> / <yt-img-shadow> in light DOM
      const thumbs = scope.querySelectorAll && scope.querySelectorAll('ytmusic-thumbnail-renderer, yt-img-shadow');
      if (thumbs && thumbs.length) {
        for (const t of thumbs) {
          try {
            const inner = t.querySelectorAll && t.querySelectorAll('img');
            if (inner && inner.length) {
              for (const img of inner) {
                const src = pickImgSrc(img);
                if (src) return src;
              }
            }
            if (t.shadowRoot) {
              const found = findImgRecursive(t.shadowRoot);
              if (found) return found;
            }
          } catch (e) {}
        }
      }
      // General recursive search (catches <img> nested deep or behind shadow roots)
      const deep = findImgRecursive(scope);
      if (deep) return deep;
    } catch (e) {}
    return null;
  }

  function findThumbnail(node) {
    try {
      // Strategy 1: img inside the link itself (carousels/grids wrap the
      // thumbnail in <a>)
      const linkImg = findImgInScope(node);
      if (linkImg) return linkImg;

      // Strategy 2: closest row renderer — try each candidate in order from
      // most-specific to most-generic so we don't end up grabbing an image
      // from a sibling row inside a parent shelf.
      const renderers = [
        'ytmusic-two-row-item-renderer',
        'ytmusic-responsive-list-item-renderer',
        'ytmusic-playlist-shelf-renderer',
        'ytmusic-carousel-shelf-renderer',
        'ytmusic-item-section-renderer',
        'ytmusic-shelf-renderer'
      ];
      const orderedScopes = [];
      if (node.closest) {
        for (const sel of renderers) {
          const scope = node.closest(sel);
          if (scope && orderedScopes.indexOf(scope) === -1) orderedScopes.push(scope);
        }
      }
      // Also try the link's parent element as a fallback scope (some list
      // variants don't use any of the custom-element renderers above)
      if (node.parentElement && orderedScopes.indexOf(node.parentElement) === -1) {
        orderedScopes.push(node.parentElement);
      }

      for (const scope of orderedScopes) {
        const found = findImgInScope(scope);
        if (found) return found;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function findTrackCount(node) {
    try {
      const renderer = node.closest && node.closest('ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer, ytmusic-playlist-shelf-renderer, ytmusic-item-section-renderer, ytmusic-carousel-shelf-renderer, ytmusic-shelf-renderer');
      if (!renderer) return null;
      const text = (renderer.textContent || '').replace(/\s+/g, ' ');
      const m = text.match(/(\d[\d,]*)\s*tracks?/i);
      if (m) {
        const n = parseInt(m[1].replace(/,/g, ''), 10);
        if (!isNaN(n) && n >= 0) return n;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  const nodes = Array.from(document.querySelectorAll('a[href], [data-url], [data-playlist-id]'));
  for (const node of nodes) {
    if (!looksLikePlaylistLink(node)) continue;
    const href = node.getAttribute('href') || node.getAttribute('data-url') || '';
    const url = normalizePlaylistHref(normalizeUrl(href || ''));
    if (!url || url.includes('watch')) continue;
    const title = getPlaylistTitleFromAnchor(node) || '';
    if (!title || isBadPlaylistTitle(title)) continue;

    if (!seen.has(url)) {
      seen.add(url);
      results.push({
        id: url,
        title: cleanText(title),
        url,
        thumbnail: findThumbnail(node),
        tracks: findTrackCount(node),
      });
    }
  }

  if (!results.length) {
    const all = Array.from(document.querySelectorAll('*'));
    for (const node of all) {
      try {
        if (looksLikePlaylistLink(node)) {
          const href = node.getAttribute && (node.getAttribute('href') || node.getAttribute('data-url') || '') || '';
          const url = normalizePlaylistHref(normalizeUrl(href || ''));
          if (!url || url.includes('watch') || seen.has(url)) continue;
          const title = getPlaylistTitleFromAnchor(node) || '';
          if (!title || isBadPlaylistTitle(title)) continue;
          seen.add(url);
          results.push({
            id: url,
            title: cleanText(title),
            url,
            thumbnail: findThumbnail(node),
            tracks: findTrackCount(node),
          });
        }
      } catch (e) {
        // ignore
      }
      if (results.length >= 200) break;
    }
  }

  return results.slice(0, 200);
}

function injectStyles() {
  if (document.getElementById('ytm-playlist-folder-styles')) return;

  const style = document.createElement('style');
  style.id = 'ytm-playlist-folder-styles';
  style.textContent = `
    /* === From-your-library style carousel for playlist folders === */
    #ytm-playlist-folder-panel{
      box-sizing:border-box;
      max-width:100%;
      margin:0 0 24px;
      padding:0 32px 0 32px;
      color:#fff;
      font-family:inherit;
      position:relative;
      overflow:hidden;
    }
    #ytm-playlist-folder-panel *,
    #ytm-playlist-folder-panel *::before,
    #ytm-playlist-folder-panel *::after{box-sizing:border-box}

    .ytm-carousel-header{
      display:flex;
      align-items:center;
      gap:12px;
      padding:8px 0 14px;
      width:100%;
      flex-wrap:nowrap;
      min-width:0;
    }
    .ytm-carousel-title{
      font-size:28px;
      font-weight:700;
      color:#fff;
      line-height:1.2;
      margin:0;
      letter-spacing:-0.2px;
      flex:0 1 auto;
      min-width:0;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }
    .ytm-carousel-controls{
      margin-left:auto;
      display:flex;
      align-items:center;
      gap:8px;
      flex:0 0 auto;
    }
    .ytm-more-btn{
      background:transparent;
      border:1px solid rgba(255,255,255,0.5);
      color:#fff;
      padding:7px 16px;
      border-radius:999px;
      font-size:14px;
      font-weight:500;
      cursor:pointer;
      line-height:1;
      transition:background 160ms ease,border-color 160ms ease;
    }
    .ytm-more-btn:hover{background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.8)}
    .ytm-more-btn:focus{outline:none;border-color:#fff}
    .ytm-arrow-btn{
      width:40px;
      height:40px;
      border-radius:50%;
      border:1px solid rgba(255,255,255,0.4);
      background:transparent;
      color:#fff;
      display:inline-flex;
      align-items:center;
      justify-content:center;
      cursor:pointer;
      transition:background 160ms ease,border-color 160ms ease,opacity 160ms ease;
      padding:0;
      flex:0 0 auto;
    }
    .ytm-arrow-btn:hover{background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.8)}
    .ytm-arrow-btn:disabled{opacity:0.35;cursor:default;background:transparent;border-color:rgba(255,255,255,0.2)}
    .ytm-arrow-btn svg{width:18px;height:18px;fill:currentColor;pointer-events:none}

    .ytm-carousel-track{position:relative;overflow:hidden;width:100%;margin-right:-32px}
    .ytm-carousel-row{
      display:flex;
      gap:16px;
      overflow-x:auto;
      scroll-behavior:smooth;
      scrollbar-width:none;
      -ms-overflow-style:none;
      padding:4px 32px 8px 0;
      scroll-snap-type:x proximity;
      width:100%;
    }
    .ytm-carousel-row::-webkit-scrollbar{display:none}

    /* Card */
    .ytm-folder-card{
      flex:0 0 auto;
      width:200px;
      scroll-snap-align:start;
      cursor:pointer;
      display:flex;
      flex-direction:column;
      gap:10px;
      background:transparent;
      border:none;
      padding:0;
      text-align:left;
      color:inherit;
      position:relative;
    }
    .ytm-folder-card:focus{outline:none}
    .ytm-folder-card:hover .ytm-folder-card-title{text-decoration:underline}

    /* Folder icon tile - single rounded square holding the folder SVG */
    .ytm-thumb-grid{
      position:relative;
      width:200px;
      height:200px;
      max-width:200px;
      max-height:200px;
      aspect-ratio:1 / 1;
      border-radius:12px;
      overflow:hidden;
      background:#1a1a1a;
      display:flex !important;
      flex-direction:column;
      align-items:center;
      justify-content:center;
      gap:10px;
      flex-shrink:0;
      cursor:pointer;
    }
    .ytm-thumb-grid .ytm-folder-icon{
      width:96px;
      height:96px;
      color:rgba(255,255,255,0.75);
      display:block;
    }
    .ytm-thumb-grid .ytm-folder-icon-label{
      font-size:13px;
      color:rgba(255,255,255,0.55);
      font-weight:500;
      letter-spacing:0.3px;
    }
    .ytm-thumb-grid:hover .ytm-folder-icon{color:rgba(255,255,255,0.95)}
    .ytm-thumb-grid:hover .ytm-folder-icon-label{color:rgba(255,255,255,0.8)}
    .ytm-thumb-cell{
      width:100% !important;
      height:100% !important;
      min-width:0;
      min-height:0;
      background:#1a1a1a;
      overflow:hidden;
      position:relative;
      margin:0;
    }
    .ytm-thumb-link{
      display:block;
      width:100%;
      height:100%;
      min-width:0;
      min-height:0;
      text-decoration:none;
      color:inherit;
      overflow:hidden;
      position:relative;
    }
    .ytm-thumb-link:hover .ytm-thumb-cell{filter:brightness(1.15)}
    .ytm-thumb-cell img{
      width:100%;
      height:100%;
      object-fit:cover;
      display:block;
    }
    .ytm-thumb-cell.placeholder{
      display:flex;
      align-items:center;
      justify-content:center;
      color:rgba(255,255,255,0.55);
      font-size:24px;
      font-weight:600;
    }

    .ytm-folder-card-title{
      font-size:15px;
      font-weight:600;
      color:#fff;
      line-height:1.3;
      margin:0;
      display:-webkit-box;
      -webkit-line-clamp:2;
      -webkit-box-orient:vertical;
      overflow:hidden;
      text-overflow:ellipsis;
    }
    .ytm-folder-card-sub{
      font-size:13px;
      color:rgba(255,255,255,0.7);
      line-height:1.3;
      margin:0;
      display:-webkit-box;
      -webkit-line-clamp:1;
      -webkit-box-orient:vertical;
      overflow:hidden;
      text-overflow:ellipsis;
    }

    /* Per-card 3-dot menu button (always visible, compact) */
    .ytm-card-menu-btn{
      position:absolute;
      top:6px;
      right:6px;
      width:32px;
      height:32px;
      border-radius:50%;
      background:rgba(0,0,0,0.55);
      border:none;
      color:#fff;
      display:flex;
      align-items:center;
      justify-content:center;
      cursor:pointer;
      opacity:0;
      transition:opacity 160ms ease,background 160ms ease;
      z-index:2;
    }
    .ytm-folder-card:hover .ytm-card-menu-btn,
    .ytm-folder-card:focus-within .ytm-card-menu-btn{opacity:1}
    .ytm-card-menu-btn:hover{background:rgba(0,0,0,0.8)}
    .ytm-card-menu-btn svg{width:18px;height:18px;fill:currentColor;pointer-events:none}

    .ytm-empty-state{padding:18px 4px;color:rgba(255,255,255,0.7);font-size:14px}

    /* === "+ New folder" tile (sits at the end of the carousel) === */
    .ytm-add-folder-card{cursor:pointer}
    .ytm-add-folder-card:hover .ytm-folder-card-title{text-decoration:underline}
    .ytm-add-folder-tile{
      width:200px;
      height:200px;
      max-width:200px;
      max-height:200px;
      aspect-ratio:1 / 1;
      border-radius:12px;
      background:rgba(255,255,255,0.06);
      display:flex;
      align-items:center;
      justify-content:center;
      transition:background 160ms ease;
      flex-shrink:0;
    }
    .ytm-add-folder-card:hover .ytm-add-folder-tile,
    .ytm-add-folder-card:focus-within .ytm-add-folder-tile{background:rgba(255,255,255,0.12)}
    .ytm-add-folder-tile svg{
      width:56px;
      height:56px;
      fill:rgba(255,255,255,0.7);
      pointer-events:none;
    }

    /* === Per-card dropdown menu (Edit / Delete) === */
    .ytm-card-menu{
      position:absolute;
      background:#1f1f1f;
      border:1px solid rgba(255,255,255,0.12);
      border-radius:8px;
      padding:6px;
      min-width:140px;
      box-shadow:0 8px 24px rgba(0,0,0,0.55);
      z-index:10001;
      display:flex;
      flex-direction:column;
      gap:2px;
    }
    .ytm-card-menu button{
      background:transparent;
      border:none;
      color:#fff;
      text-align:left;
      padding:8px 12px;
      border-radius:6px;
      cursor:pointer;
      font-size:14px;
      font-family:inherit;
    }
    .ytm-card-menu button:hover{background:rgba(255,255,255,0.08)}

    /* === More menu (header dropdown) === */
    .ytm-more-menu{
      position:absolute;
      background:#1f1f1f;
      border:1px solid rgba(255,255,255,0.12);
      border-radius:8px;
      padding:6px;
      min-width:180px;
      box-shadow:0 8px 24px rgba(0,0,0,0.55);
      z-index:10001;
      display:flex;
      flex-direction:column;
      gap:2px;
    }
    .ytm-more-menu button{
      background:transparent;
      border:none;
      color:#fff;
      text-align:left;
      padding:8px 12px;
      border-radius:6px;
      cursor:pointer;
      font-size:14px;
      font-family:inherit;
    }
    .ytm-more-menu button:hover{background:rgba(255,255,255,0.08)}

    /* === Folder editor (modal-like) === */
    .ytm-folder-editor{
      position:fixed;
      top:50%;
      left:50%;
      transform:translate(-50%,-50%);
      width:min(560px,94vw);
      max-height:80vh;
      background:#1f1f1f;
      border:1px solid rgba(255,255,255,0.12);
      border-radius:12px;
      padding:0;
      z-index:10002;
      box-shadow:0 16px 40px rgba(0,0,0,0.6);
      display:flex;
      flex-direction:column;
      overflow:hidden;
    }
    .ytm-folder-editor-title{display:none}
    .ytm-editor-header{
      position:relative;
      padding:18px 56px 12px 24px;
      border-bottom:1px solid rgba(255,255,255,0.08);
      flex:0 0 auto;
    }
    .ytm-editor-close{
      position:absolute;
      top:14px;
      right:14px;
      background:transparent;
      border:none;
      color:rgba(255,255,255,0.7);
      cursor:pointer;
      padding:0;
      width:32px;
      height:32px;
      display:flex;
      align-items:center;
      justify-content:center;
      border-radius:50%;
      transition:background-color .15s ease,color .15s ease;
    }
    .ytm-editor-close:hover{background:rgba(255,255,255,0.08);color:#fff}
    .ytm-editor-close svg{display:block}
    .ytm-editor-header input[type="text"]{
      width:100%;
      padding:4px 0;
      border:none;
      outline:none;
      background:transparent;
      color:#fff;
      font-size:22px;
      font-weight:700;
      line-height:1.25;
      box-sizing:border-box;
      font-family:inherit;
    }
    .ytm-editor-header input[type="text"]::placeholder{color:rgba(255,255,255,0.4)}
    .ytm-editor-list{
      overflow-y:auto;
      flex:1 1 auto;
      min-height:0;
      padding:6px 0;
      display:flex;
      flex-direction:column;
    }
    .ytm-editor-list .row{
      display:flex;
      align-items:center;
      gap:14px;
      padding:6px 24px;
      cursor:pointer;
      user-select:none;
      transition:background-color .12s ease;
    }
    .ytm-editor-list .row:hover{background:rgba(255,255,255,0.04)}
    .ytm-editor-list .row.selected{background:rgba(255,255,255,0.10)}
    .ytm-editor-thumb{
      width:64px;
      height:64px;
      border-radius:6px;
      background:rgba(255,255,255,0.06);
      flex:0 0 auto;
      overflow:hidden;
      display:flex;
      align-items:center;
      justify-content:center;
    }
    .ytm-editor-thumb img{width:100%;height:100%;object-fit:cover;display:block}
    .ytm-editor-info{
      flex:1;
      min-width:0;
      display:flex;
      flex-direction:column;
      gap:4px;
    }
    .ytm-editor-row-title{
      color:#fff;
      font-size:15px;
      font-weight:600;
      line-height:1.3;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }
    .ytm-editor-row-tracks{
      color:rgba(255,255,255,0.6);
      font-size:13px;
      line-height:1.3;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }
    .ytm-editor-check{
      width:24px;
      height:24px;
      border-radius:50%;
      background:#3ea6ff;
      display:none;
      align-items:center;
      justify-content:center;
      flex:0 0 auto;
    }
    .ytm-editor-list .row.selected .ytm-editor-check{display:flex}
    .ytm-editor-check svg{width:14px;height:14px;fill:#0f0f0f;display:block}
    .ytm-editor-empty{
      color:rgba(255,255,255,0.6);
      font-size:14px;
      padding:48px 24px;
      text-align:center;
    }
    .ytm-editor-backdrop{position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:10001}
    .ytm-editor-actions{
      display:flex;
      gap:10px;
      justify-content:flex-end;
      padding:14px 24px;
      border-top:1px solid rgba(255,255,255,0.08);
      flex:0 0 auto;
    }
    .ytm-editor-actions button{
      padding:8px 18px;
      border-radius:999px;
      border:none;
      background:transparent;
      color:#fff;
      font-size:14px;
      font-weight:500;
      cursor:pointer;
      font-family:inherit;
    }
    .ytm-editor-actions button.primary{background:#fff;color:#0f0f0f}
    .ytm-editor-actions button:hover{background:rgba(255,255,255,0.1)}
    .ytm-editor-actions button.primary:hover{background:rgba(255,255,255,0.85)}

    /* Hide YT Music's native "From your library" when our panel replaces it */
    ytmusic-shelf-renderer.ytm-hidden-shelf{display:none !important}

    /* === Folder detail page (full-page overlay) === */
    .ytm-folder-detail-backdrop{
      position:fixed;
      inset:0;
      background:#0f0f0f;
      z-index:1000000;
      overflow-y:auto;
      animation:ytm-fade-in 160ms ease;
    }
    @keyframes ytm-fade-in{from{opacity:0}to{opacity:1}}
    .ytm-folder-detail{
      max-width:1400px;
      margin:0 auto;
      padding:24px 32px 80px;
      color:#fff;
      font-family:inherit;
      box-sizing:border-box;
    }
    .ytm-folder-detail-header{
      display:flex;
      align-items:center;
      gap:16px;
      padding:0 0 20px;
      position:sticky;
      top:0;
      background:#0f0f0f;
      z-index:2;
      margin:0 -32px 20px;
      padding:8px 32px 16px;
    }
    .ytm-detail-back-btn{
      background:rgba(255,255,255,0.08);
      border:1px solid rgba(255,255,255,0.12);
      color:#fff;
      width:40px;
      height:40px;
      border-radius:50%;
      display:inline-flex;
      align-items:center;
      justify-content:center;
      cursor:pointer;
      transition:background 160ms ease,border-color 160ms ease;
      flex:0 0 auto;
      padding:0;
    }
    .ytm-detail-back-btn:hover{background:rgba(255,255,255,0.16);border-color:rgba(255,255,255,0.3)}
    .ytm-detail-back-btn svg{width:20px;height:20px;fill:currentColor;pointer-events:none}
    .ytm-folder-detail-title{
      font-size:28px;
      font-weight:700;
      color:#fff;
      line-height:1.2;
      margin:0;
      letter-spacing:-0.2px;
      flex:0 1 auto;
      min-width:0;
      overflow:hidden;
      text-overflow:ellipsis;
      white-space:nowrap;
      cursor:text;
      border-radius:6px;
      padding:2px 8px;
      margin-left:-8px;
      transition:background 120ms ease;
    }
    .ytm-folder-detail-title:hover{background:rgba(255,255,255,0.08)}
    .ytm-folder-detail-title-input{
      font-family:inherit;
      font-size:28px;
      font-weight:700;
      color:#fff;
      line-height:1.2;
      letter-spacing:-0.2px;
      background:rgba(255,255,255,0.08);
      border:1px solid rgba(255,255,255,0.25);
      border-radius:6px;
      padding:2px 8px;
      margin-left:-8px;
      outline:none;
      flex:1 1 auto;
      min-width:0;
      width:auto;
      max-width:100%;
      box-sizing:border-box;
    }
    .ytm-folder-detail-title-input:focus{
      border-color:rgba(255,255,255,0.5);
      background:rgba(255,255,255,0.12);
    }
    .ytm-folder-detail-sub{
      font-size:14px;
      color:rgba(255,255,255,0.7);
      margin:0;
      flex:0 0 auto;
      margin-left:auto;
    }
    .ytm-detail-grid{
      display:grid;
      grid-template-columns:repeat(auto-fill,minmax(180px,1fr));
      gap:20px;
    }
    .ytm-detail-card{
      display:flex;
      flex-direction:column;
      gap:10px;
      background:transparent;
      border:none;
      padding:0;
      cursor:pointer;
      text-align:left;
      color:inherit;
      text-decoration:none;
      border-radius:12px;
      position:relative;
    }
    .ytm-detail-card:hover .ytm-detail-card-title{text-decoration:underline}
    /* Bin/delete button on each detail-card. Matches the 3-dot button's
       translucent-circle look but with a red hover tint to signal the
       destructive action. */
    .ytm-card-delete-btn{
      position:absolute;
      top:6px;
      right:6px;
      width:32px;
      height:32px;
      border-radius:50%;
      background:rgba(0,0,0,0.55);
      border:none;
      color:#fff;
      display:flex;
      align-items:center;
      justify-content:center;
      cursor:pointer;
      opacity:0;
      transition:opacity 160ms ease,background 160ms ease,color 160ms ease;
      z-index:2;
    }
    .ytm-detail-card:hover .ytm-card-delete-btn,
    .ytm-detail-card:focus-within .ytm-card-delete-btn{opacity:1}
    .ytm-card-delete-btn:hover{background:#c4302b;color:#fff}
    .ytm-card-delete-btn svg{width:18px;height:18px;fill:currentColor;pointer-events:none}
    .ytm-detail-card-thumb{
      width:100%;
      aspect-ratio:1 / 1;
      border-radius:12px;
      overflow:hidden;
      background:#1a1a1a;
      display:flex;
      align-items:center;
      justify-content:center;
      position:relative;
    }
    .ytm-detail-card-thumb img{
      width:100%;
      height:100%;
      object-fit:cover;
      display:block;
      opacity:0;
      transition:opacity 200ms ease;
    }
    /* When the image finishes loading, fade it in over the placeholder bg */
    .ytm-detail-card-thumb.ytm-thumb-loaded img{opacity:1}
    /* Subtle shimmer animation on the placeholder background while the
       image is still loading. Gives instant feedback that something is
       happening rather than a flat dark square. */
    .ytm-detail-card-thumb:not(.placeholder):not(.ytm-thumb-loaded){
      background:linear-gradient(90deg,#1a1a1a 0%,#252525 50%,#1a1a1a 100%);
      background-size:200% 100%;
      animation:ytm-shimmer 1.4s ease-in-out infinite;
    }
    @keyframes ytm-shimmer{
      0%{background-position:200% 0}
      100%{background-position:-200% 0}
    }
    .ytm-detail-card-thumb.placeholder{
      color:rgba(255,255,255,0.55);
      font-size:48px;
      font-weight:600;
    }
    .ytm-detail-card:hover .ytm-detail-card-thumb{filter:brightness(1.1)}
    /* Manual sort: cards are draggable; visual feedback during drag */
    .ytm-detail-card{cursor:grab;user-select:none;-webkit-user-drag:element}
    .ytm-detail-card:active{cursor:grabbing}
    .ytm-detail-card.ytm-dragging{opacity:0.4;cursor:grabbing}
    /* Insertion line indicator: a thin vertical bar on the edge where the
       drop will land. ytm-drag-over-left/right decide which side. */
    .ytm-detail-card.ytm-drag-over::before{
      content:"";
      position:absolute;
      top:6px;
      bottom:6px;
      width:4px;
      background:rgba(255,255,255,0.85);
      border-radius:3px;
      pointer-events:none;
      z-index:2;
    }
    .ytm-detail-card.ytm-drag-over-left::before{left:-8px}
    .ytm-detail-card.ytm-drag-over-right::before{right:-8px}
    .ytm-detail-sort-hint{
      font-size:12px;
      color:rgba(255,255,255,0.5);
      margin:0 0 14px;
      padding:0 4px;
    }
    .ytm-detail-card-title{
      font-size:15px;
      font-weight:600;
      color:#fff;
      line-height:1.3;
      margin:0;
      display:-webkit-box;
      -webkit-line-clamp:2;
      -webkit-box-orient:vertical;
      overflow:hidden;
      text-overflow:ellipsis;
    }
    .ytm-detail-empty{
      padding:60px 20px;
      text-align:center;
      color:rgba(255,255,255,0.7);
      font-size:15px;
    }
    @media (max-width:600px){
      .ytm-folder-detail{padding:16px 16px 80px}
      .ytm-folder-detail-header{margin:0 -16px 16px;padding:8px 16px 12px}
      .ytm-folder-detail-title{font-size:22px}
      .ytm-folder-detail-title-input{font-size:22px}
      .ytm-detail-grid{grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:14px}
    }

    /* Hide the persistent player bar ONLY when the ytm-hide-player class is
       on the body. This is set briefly after a refresh to suppress the
       auto-restored now-playing strip, then removed so the player bar can
       appear normally when the user actively plays music. */
    body.ytm-hide-player ytmusic-player-bar,
    body.ytm-hide-player ytmusic-player-page{
      display:none !important;
      visibility:hidden !important;
      height:0 !important;
      min-height:0 !important;
      max-height:0 !important;
      padding:0 !important;
      margin:0 !important;
      border:0 !important;
      overflow:hidden !important;
    }
    body.ytm-hide-player ytmusic-app-layout{padding-bottom:0 !important}
    body.ytm-hide-player ytmusic-app{--ytmusic-player-bar-height:0px !important}

    @media (max-width:600px){
      #ytm-playlist-folder-panel{padding:0 16px}
      .ytm-carousel-title{font-size:20px}
      .ytm-more-btn{padding:6px 12px;font-size:13px}
      .ytm-arrow-btn{width:32px;height:32px}
      .ytm-arrow-btn svg{width:16px;height:16px}
      .ytm-folder-card{width:150px}
      .ytm-thumb-grid{width:150px;height:150px;max-width:150px;max-height:150px}
      .ytm-thumb-grid .ytm-folder-icon{width:72px;height:72px}
      .ytm-thumb-grid .ytm-folder-icon-label{font-size:12px}
      .ytm-add-folder-tile{width:150px;height:150px;max-width:150px;max-height:150px}
      .ytm-add-folder-tile svg{width:44px;height:44px}
      .ytm-carousel-row{padding:4px 16px 8px 0}
    }
    @media (max-width:380px){
      .ytm-carousel-title{font-size:18px}
      .ytm-more-btn{padding:5px 10px;font-size:12px}
      .ytm-folder-card{width:130px}
      .ytm-thumb-grid{width:130px;height:130px;max-width:130px;max-height:130px}
      .ytm-thumb-grid .ytm-folder-icon{width:60px;height:60px}
      .ytm-thumb-grid .ytm-folder-icon-label{font-size:11px}
      .ytm-add-folder-tile{width:130px;height:130px;max-width:130px;max-height:130px}
      .ytm-add-folder-tile svg{width:36px;height:36px}
      .ytm-carousel-controls{gap:6px}
    }
  `;
  document.head.appendChild(style);
}

function ensureShowButton() {
  try {
    if (!isHomePage()) {
      removeShowButton();
      return;
    }

    let btn = document.getElementById('ytm-show-folders-btn');
    const panelExists = !!document.getElementById('ytm-playlist-folder-panel');

    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'ytm-show-folders-btn';
      btn.className = 'ytm-card-action-btn';
      btn.type = 'button';
      btn.style.position = 'fixed';
      btn.style.top = '80px';
      btn.style.right = '12px';
      btn.style.zIndex = '999999';
      btn.style.padding = '8px 14px';
      btn.style.borderRadius = '999px';
      btn.style.background = 'rgba(15,15,15,0.9)';
      btn.style.color = '#fff';
      btn.style.border = '1px solid rgba(255,255,255,0.3)';
      btn.style.boxShadow = '0 6px 18px rgba(0,0,0,0.5)';
      btn.style.cursor = 'pointer';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const panel = document.getElementById('ytm-playlist-folder-panel');
        if (panel) {
          chrome.storage.local.set({ [HIDDEN_KEY]: true }, () => {
            removePanelAndBadges();
            updateShowButtonText(false);
          });
        } else {
          chrome.storage.local.set({ [HIDDEN_KEY]: false }, () => {
            refreshView();
            setTimeout(() => updateShowButtonText(!!document.getElementById('ytm-playlist-folder-panel')), 300);
          });
        }
      });
      document.body.appendChild(btn);
    }

    updateShowButtonText(panelExists);
  } catch (e) {
    // ignore
  }
}

function updateShowButtonText(panelVisible) {
  try {
    const btn = document.getElementById('ytm-show-folders-btn');
    if (!btn) return;
    if (!isHomePage()) {
      removeShowButton();
      return;
    }

    chrome.storage.local.get(HIDDEN_KEY, (res) => {
      const hidden = !!(res && res[HIDDEN_KEY]);
      btn.textContent = hidden ? 'Show folders' : (panelVisible ? 'Hide folders' : 'Show folders');
      btn.style.display = 'inline-flex';
    });
  } catch (e) {
    // ignore
  }
}

function removeShowButton() {
  try {
    const btn = document.getElementById('ytm-show-folders-btn');
    if (btn) btn.remove();
  } catch (e) {
    // ignore
  }
}

function annotatePlaylists(folders) {
  document.querySelectorAll('.ytm-folder-badge').forEach((badge) => badge.remove());
  const folderMap = new Map();
  const addKey = (url, name) => {
    if (!url) return;
    if (!folderMap.has(url)) folderMap.set(url, name);
  };
  for (const folder of folders) {
    for (const playlist of folder.playlists || []) {
      if (!playlist.url) continue;
      addKey(playlist.url, folder.name);
      // Also index under the canonical form so folders saved before the
      // /library/playlist → /playlist normalization still match home-page
      // anchors (which use the canonical form).
      addKey(normalizePlaylistHref(playlist.url), folder.name);
    }
  }

  for (const anchor of document.querySelectorAll('a[href]')) {
    try {
      const href = anchor.getAttribute('href') || '';
      if (!href.includes('/playlist') && !href.includes('list=')) continue;
      const url = normalizeUrl(href);
      const name = folderMap.get(url);
      if (!name) continue;
      if (!anchor.querySelector('.ytm-folder-badge')) {
        const span = document.createElement('span');
        span.className = 'ytm-folder-badge';
        span.textContent = name;
        anchor.appendChild(span);
      }
    } catch (e) {
      // ignore
    }
  }
}

function renderFolderPanel(folders) {
  try {
    console.debug('renderFolderPanel called', { href: location.href, path: location.pathname, hash: location.hash, isHome: isHomePage(), foldersCount: Array.isArray(folders) ? folders.length : 0 });
  } catch (e) {
    // ignore
  }

  if (!isHomePage()) {
    removePanelAndBadges();
    return;
  }

  injectStyles();

  const existing = document.getElementById('ytm-playlist-folder-panel');
  if (existing) existing.remove();

  removePanelAndBadges();

  const pageTitleMap = new Map();
  document.querySelectorAll('a[href*="/playlist"], a[href*="list="]').forEach((node) => {
    try {
      const url = normalizeUrl(node.getAttribute('href') || '');
      const title = getPlaylistTitleFromAnchor(node);
      if (url && title && !isBadPlaylistTitle(title)) {
        const current = pageTitleMap.get(url);
        if (!current || title.length > current.length) {
          pageTitleMap.set(url, title);
        }
      }
    } catch (e) {
      // ignore
    }
  });

  let updatedStorage = false;
  const normalizedFolders = (folders || []).map((folder) => {
    const playlists = (folder.playlists || []).map((pl) => {
      const pageTitle = pageTitleMap.get(pl.url);
      if (pageTitle && pageTitle !== pl.title) {
        updatedStorage = true;
        return { ...pl, title: pageTitle };
      }
      return pl;
    });
    return { ...folder, playlists };
  });

  if (updatedStorage) {
    chrome.storage.local.set({ [STORAGE_KEY]: normalizedFolders });
  }

  const panel = document.createElement('section');
  panel.id = 'ytm-playlist-folder-panel';
  panel.style.position = 'relative';

  // Header row: "From your library" + More + arrows
  const header = document.createElement('div');
  header.className = 'ytm-carousel-header';

  const titleEl = document.createElement('h2');
  titleEl.className = 'ytm-carousel-title';
  titleEl.textContent = 'Folders';
  header.appendChild(titleEl);

  const controls = document.createElement('div');
  controls.className = 'ytm-carousel-controls';

  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'ytm-more-btn';
  moreBtn.textContent = 'More';
  moreBtn.setAttribute('aria-haspopup', 'menu');
  moreBtn.setAttribute('aria-expanded', 'false');
  controls.appendChild(moreBtn);

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'ytm-arrow-btn ytm-prev';
  prevBtn.setAttribute('aria-label', 'Previous');
  prevBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>';
  prevBtn.disabled = true;
  controls.appendChild(prevBtn);

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'ytm-arrow-btn ytm-next';
  nextBtn.setAttribute('aria-label', 'Next');
  nextBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>';
  nextBtn.disabled = true;
  controls.appendChild(nextBtn);

  header.appendChild(controls);
  panel.appendChild(header);

  // Track + scrollable row
  const track = document.createElement('div');
  track.className = 'ytm-carousel-track';
  const row = document.createElement('div');
  row.className = 'ytm-carousel-row';
  track.appendChild(row);
  panel.appendChild(track);

  // Empty state if no folders yet
  if (!normalizedFolders.length) {
    const empty = document.createElement('div');
    empty.className = 'ytm-empty-state';
    empty.textContent = 'No folders yet. Use the More button to create one.';
    panel.appendChild(empty);
  } else {
    // Build the image URL map and warm the browser's image cache before
    // rendering cards so the thumbnails appear as soon as the cards mount,
    // rather than after a noticeable fetch delay.
    buildImageUrlMap();
    preconnectToImageHosts();
    const allPlaylists = normalizedFolders.flatMap((f) => f.playlists || []);
    preloadPlaylistImages(allPlaylists, 1500);

    normalizedFolders.forEach((folder, idx) => {
      row.appendChild(buildFolderCard(folder, idx));
    });
  }

  // Always show the "+ New folder" tile at the end of the carousel as a
  // direct visual cue for creating a folder. It complements the More-menu
  // "Add folder" entry rather than replacing it.
  row.appendChild(buildAddFolderCard());

  // Hide YT Music's native "From your library" shelf (we're replacing it)
  hideNativeFromYourLibrary();

  // Insert the panel as the very first sibling after the mood/tags section.
  // If no tags section is found, fall back to the native "From your library"
  // shelf, then to the top of the main content area.
  const tagsSection = findTagsSection();
  if (tagsSection && tagsSection.parentNode) {
    // Place panel as the immediate next sibling of the tags element,
    // pushing any other content further down.
    const next = tagsSection.nextSibling;
    if (next) {
      tagsSection.parentNode.insertBefore(panel, next);
    } else {
      tagsSection.parentNode.appendChild(panel);
    }
  } else {
    const nativeShelf = findNativeFromYourLibrary();
    if (nativeShelf) {
      nativeShelf.parentNode.insertBefore(panel, nativeShelf);
    } else {
      const target = document.querySelector('ytmusic-section-list-renderer, ytmusic-shelf-renderer, #contents, main');
      if (target && target.parentElement) {
        target.parentElement.insertBefore(panel, target);
      } else {
        document.body.prepend(panel);
      }
    }
  }

  // Wire arrows
  const updateArrows = () => {
    const maxScroll = row.scrollWidth - row.clientWidth;
    prevBtn.disabled = row.scrollLeft <= 1;
    nextBtn.disabled = row.scrollLeft >= maxScroll - 1;
  };
  prevBtn.addEventListener('click', () => {
    row.scrollBy({ left: -row.clientWidth * 0.8, behavior: 'smooth' });
  });
  nextBtn.addEventListener('click', () => {
    row.scrollBy({ left: row.clientWidth * 0.8, behavior: 'smooth' });
  });
  row.addEventListener('scroll', updateArrows, { passive: true });
  // Initial arrow state (after layout)
  requestAnimationFrame(updateArrows);
  window.addEventListener('resize', updateArrows);

  // Wire More menu
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = panel.querySelector('.ytm-more-menu');
    if (open) {
      closeMoreMenu();
      return;
    }
    openMoreMenu(moreBtn);
  });
  document.addEventListener('click', closeMoreMenu, true);
}

function closeMoreMenu() {
  document.querySelectorAll('.ytm-more-menu').forEach((m) => m.remove());
  const moreBtn = document.querySelector('#ytm-playlist-folder-panel .ytm-more-btn');
  if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
}

// Locate YT Music's mood/tags section (Energise, Feel good, Relax, etc.)
// so we can insert our folder panel as the very first element after it.
function findTagsSection() {
  // Prefer the dedicated chip-cloud renderers
  const chipCloud = document.querySelector(
    'ytmusic-chip-cloud-renderer, ytmusic-mood-and-genre-categories-renderer'
  );
  if (chipCloud) {
    // Find the highest ancestor that's still inside the home page's section list.
    // The chip cloud may be wrapped in a shelf, carousel, or directly under the list.
    // We want the OUTERMOST container so the panel sits as a peer of the tags'
    // containing section, not nested inside it.
    let cursor = chipCloud;
    let outer = chipCloud;
    let parent = chipCloud.parentElement;
    while (parent && parent !== document.body) {
      const tag = (parent.tagName || '').toLowerCase();
      // Stop climbing at the section list (its direct children are top-level sections)
      if (tag === 'ytmusic-section-list-renderer' || tag === 'ytmusic-home-page') {
        break;
      }
      outer = parent;
      parent = parent.parentElement;
    }
    return outer;
  }

  // Fallback: scan shelf text for known tag names
  const knownTags = ['energise', 'feel good', 'relax', 'work out', 'party',
                     'commute', 'focus', 'romance', 'sad', 'sleep', 'workout',
                     'work', 'chill', 'mood', 'genre'];
  const shelves = document.querySelectorAll('ytmusic-shelf-renderer, ytmusic-carousel-shelf-renderer');
  for (const shelf of shelves) {
    if (shelf.classList.contains('ytm-hidden-shelf')) continue;
    const text = (shelf.textContent || '').toLowerCase();
    let hits = 0;
    for (const t of knownTags) {
      if (text.includes(t)) hits++;
    }
    if (hits >= 3) return shelf;
  }
  return null;
}

// Locate YT Music's native "From your library" shelf so we can replace it
function findNativeFromYourLibrary() {
  const shelves = document.querySelectorAll('ytmusic-shelf-renderer, ytmusic-carousel-shelf-renderer');
  for (const shelf of shelves) {
    if (shelf.classList.contains('ytm-hidden-shelf')) continue;
    // Check all text inside the shelf header for the title
    const headerCandidates = shelf.querySelectorAll(
      'yt-formatted-string.title, yt-formatted-string#title, h2, .title, #title, .shelf-title, ytmusic-shelf-renderer > div:first-child yt-formatted-string, [class*="title"]'
    );
    for (const node of headerCandidates) {
      const t = (node.textContent || '').trim().toLowerCase();
      if (t === 'from your library') return shelf;
    }
    // Fallback: check all yt-formatted-string elements directly under the shelf's first child
    const firstChild = shelf.firstElementChild;
    if (firstChild) {
      const allText = (firstChild.textContent || '').trim().toLowerCase();
      if (allText.startsWith('from your library')) return shelf;
    }
  }
  return null;
}

// Hide YT Music's native "From your library" shelf
function hideNativeFromYourLibrary() {
  const shelf = findNativeFromYourLibrary();
  if (shelf) shelf.classList.add('ytm-hidden-shelf');
}

// Watch for new shelves appearing and hide "From your library" as soon as it shows up.
// Also re-position our panel if it isn't already the first element after the tags.
function watchNativeShelves() {
  try {
    let scheduled = false;
    const reposition = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const panel = document.getElementById('ytm-playlist-folder-panel');
        if (!panel) return;
        hideNativeFromYourLibrary();
        const tags = findTagsSection();
        if (!tags || !tags.parentNode) return;
        // Only move if the panel isn't already the immediate next sibling of tags
        if (tags.nextSibling !== panel) {
          try {
            const next = tags.nextSibling;
            if (next) {
              tags.parentNode.insertBefore(panel, next);
            } else {
              tags.parentNode.appendChild(panel);
            }
          } catch (e) {
            // ignore
          }
        }
      });
    };
    const observer = new MutationObserver(reposition);
    observer.observe(document.body, { childList: true, subtree: true });
  } catch (e) {
    // ignore
  }
}

function openMoreMenu(anchor) {
  closeMoreMenu();
  anchor.setAttribute('aria-expanded', 'true');

  const menu = document.createElement('div');
  menu.className = 'ytm-more-menu';

  const addItem = document.createElement('button');
  addItem.type = 'button';
  addItem.textContent = 'Add folder';
  addItem.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMoreMenu();
    const panel = document.getElementById('ytm-playlist-folder-panel');
    if (panel) openFolderEditor(panel, -1);
  });
  menu.appendChild(addItem);

  const manageItem = document.createElement('button');
  manageItem.type = 'button';
  manageItem.textContent = 'Edit folders';
  // Edits the first folder for now (most common case) — could become a list later
  manageItem.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMoreMenu();
    const panel = document.getElementById('ytm-playlist-folder-panel');
    if (!panel) return;
    openFolderEditor(panel, 0);
  });
  menu.appendChild(manageItem);

  // Position menu below the More button
  const rect = anchor.getBoundingClientRect();
  menu.style.top = (rect.bottom + window.scrollY + 6) + 'px';
  menu.style.left = (rect.right + window.scrollX - 180) + 'px';
  document.body.appendChild(menu);
}

function buildFolderCard(folder, idx) {
  const card = document.createElement('div');
  card.className = 'ytm-folder-card';
  card.setAttribute('data-index', String(idx));
  card.setAttribute('aria-label', folder.name || 'Folder');

  // Folder icon tile - single rounded square holding a folder SVG. The
  // grid class is kept for layout sizing/responsive rules; the visual is
  // now just an icon, not a 2x2 playlist grid.
  const playlists = folder.playlists || [];
  const grid = document.createElement('div');
  grid.className = 'ytm-thumb-grid';
  grid.setAttribute('role', 'img');
  grid.setAttribute('aria-label', folder.name || 'Folder');
  grid.title = folder.name || '';

  const icon = document.createElement('span');
  icon.className = 'ytm-folder-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>';
  grid.appendChild(icon);

  const label = document.createElement('span');
  label.className = 'ytm-folder-icon-label';
  label.textContent = playlists.length + ' playlist' + (playlists.length === 1 ? '' : 's');
  grid.appendChild(label);

  card.appendChild(grid);

  // 3-dot menu button (top-right corner, visible on hover)
  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'ytm-card-menu-btn';
  menuBtn.setAttribute('aria-label', 'Folder options');
  menuBtn.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openCardMenu(menuBtn, folder, idx);
  });
  card.appendChild(menuBtn);

  // Title
  const title = document.createElement('h3');
  title.className = 'ytm-folder-card-title';
  title.textContent = folder.name || 'Untitled folder';
  card.appendChild(title);

  // Subtitle: "N playlist(s)"
  const sub = document.createElement('p');
  sub.className = 'ytm-folder-card-sub';
  const count = playlists.length;
  sub.textContent = `${count} playlist${count === 1 ? '' : 's'}`;
  card.appendChild(sub);

  // The card itself opens a full-page detail view listing all the folder's
  // playlists. Individual cells still navigate to their own playlist URLs,
  // and the 3-dot menu handles edit/delete. We exclude those targets from
  // the card click so they keep their own behavior.
  card.addEventListener('click', (e) => {
    if (e.target && e.target.closest) {
      if (e.target.closest('.ytm-thumb-link')) return;   // cell link
      if (e.target.closest('.ytm-card-menu-btn')) return; // 3-dot menu
    }
    openFolderDetail(folder, idx);
  });

  return card;
}

// Tile shown at the end of the folder carousel. Clicking it opens the
// folder editor in "new folder" mode, matching the "Add folder" entry in
// the More dropdown. The visual is a dark rounded square with a centered
// "+" icon, sized to match a regular folder card.
function buildAddFolderCard() {
  const card = document.createElement('div');
  card.className = 'ytm-folder-card ytm-add-folder-card';
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', 'Create new folder');

  const tile = document.createElement('div');
  tile.className = 'ytm-add-folder-tile';
  tile.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>';
  card.appendChild(tile);

  const title = document.createElement('h3');
  title.className = 'ytm-folder-card-title';
  title.textContent = 'New folder';
  card.appendChild(title);

  const open = () => {
    const panel = document.getElementById('ytm-playlist-folder-panel');
    if (panel) openFolderEditor(panel, -1);
  };
  card.addEventListener('click', open);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  });

  return card;
}

function openCardMenu(anchor, folder, idx) {
  // Close any existing card menu
  const existing = document.querySelector('.ytm-card-menu');
  if (existing) existing.remove();
  // If the click re-opens the same menu, just close it
  if (anchor.dataset.ytmOpen === '1') {
    anchor.dataset.ytmOpen = '';
    return;
  }
  anchor.dataset.ytmOpen = '1';

  const menu = document.createElement('div');
  menu.className = 'ytm-card-menu';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.textContent = 'Edit folder';
  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.remove();
    anchor.dataset.ytmOpen = '';
    const panel = document.getElementById('ytm-playlist-folder-panel');
    if (panel) openFolderEditor(panel, idx);
  });
  menu.appendChild(editBtn);

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.textContent = 'Delete folder';
  delBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.remove();
    anchor.dataset.ytmOpen = '';
    const ok = window.confirm('Delete folder "' + (folder.name || 'Untitled folder') + '"?');
    if (!ok) return;
    chrome.storage.local.get(STORAGE_KEY, (res) => {
      const list = Array.isArray(res && res[STORAGE_KEY]) ? res[STORAGE_KEY] : [];
      if (idx >= 0 && idx < list.length) {
        list.splice(idx, 1);
        chrome.storage.local.set({ [STORAGE_KEY]: list }, () => refreshView());
      }
    });
  });
  menu.appendChild(delBtn);

  // Position the menu below the 3-dot button
  const rect = anchor.getBoundingClientRect();
  menu.style.top = (rect.bottom + window.scrollY + 4) + 'px';
  menu.style.left = (rect.right + window.scrollX - 140) + 'px';
  document.body.appendChild(menu);

  // Close on outside click
  const onDocClick = (ev) => {
    if (menu.contains(ev.target) || anchor.contains(ev.target)) return;
    menu.remove();
    anchor.dataset.ytmOpen = '';
    document.removeEventListener('click', onDocClick, true);
  };
  setTimeout(() => document.addEventListener('click', onDocClick, true), 0);
}

// Remove a playlist from a folder (one-step delete — confirm, splice,
// persist, update the DOM in place). The user stays inside the folder
// detail page; the deleted card disappears and the counts refresh
// without closing the overlay or flashing the home page.
function deletePlaylistFromFolder(pl, plIdx, folder, folderIdx) {
  if (!folder || !Array.isArray(folder.playlists)) return;
  const title = (pl && pl.title) || 'this playlist';
  const ok = window.confirm('Remove "' + title + '" from this folder?');
  if (!ok) return;

  // Mutate the in-memory folder and persist first; if persistence fails we
  // bail without touching the DOM so the UI doesn't drift from storage.
  folder.playlists.splice(plIdx, 1);
  chrome.storage.local.get(STORAGE_KEY, (res) => {
    try {
      const all = Array.isArray(res && res[STORAGE_KEY]) ? res[STORAGE_KEY] : [];
      if (typeof folderIdx === 'number' && all[folderIdx]) {
        all[folderIdx].playlists = folder.playlists;
      }
      chrome.storage.local.set({ [STORAGE_KEY]: all }, () => {
        // Update DOM in place — stay on the folder detail page.
        try { applyPlaylistRemovalToDetailDOM(pl); } catch (err) {}
        try { applyPlaylistRemovalToHomeCard(folderIdx, folder.playlists.length); } catch (err) {}
      });
    } catch (err) {
      // ignore
    }
  });
}

// Remove the deleted playlist's card from the currently-open folder
// detail grid, update the header count, and show the empty state if the
// folder is now empty.
function applyPlaylistRemovalToDetailDOM(pl) {
  const backdrop = document.querySelector('.ytm-folder-detail-backdrop');
  if (!backdrop) return;
  const grid = backdrop.querySelector('.ytm-detail-grid');
  if (!grid) return;

  // Locate the card whose playlistUrl matches the removed playlist
  const targetUrl = (pl && pl.url) || '';
  let removed = null;
  const cards = grid.querySelectorAll('.ytm-detail-card');
  cards.forEach((c) => {
    if (removed) return;
    if ((c.dataset && c.dataset.playlistUrl) === targetUrl) removed = c;
  });
  if (!removed) return;

  // Fade then remove (transition is a no-op in browsers without CSS
  // transitions, but the element still gets removed immediately).
  try {
    removed.style.transition = 'opacity 140ms ease, transform 140ms ease';
    removed.style.opacity = '0';
    removed.style.transform = 'scale(0.96)';
  } catch (e) {}
  const finalize = () => {
    try { removed.parentNode && removed.parentNode.removeChild(removed); } catch (e) {}

    // Update header count
    try {
      const sub = backdrop.querySelector('.ytm-folder-detail-sub');
      if (sub) {
        const remaining = grid.querySelectorAll('.ytm-detail-card').length;
        sub.textContent = remaining + ' playlist' + (remaining === 1 ? '' : 's');
      }
    } catch (e) {}

    // If the grid is empty now, swap in the existing empty-state block
    const remainingCount = grid.querySelectorAll('.ytm-detail-card').length;
    if (remainingCount === 0) {
      try {
        const page = backdrop.querySelector('.ytm-folder-detail');
        if (page && !page.querySelector('.ytm-detail-empty')) {
          const hint = page.querySelector('.ytm-detail-sort-hint');
          if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
          grid.parentNode && grid.parentNode.removeChild(grid);
          const empty = document.createElement('div');
          empty.className = 'ytm-detail-empty';
          empty.textContent = 'This folder has no playlists yet. Use the 3-dot menu on the folder card to edit it.';
          page.appendChild(empty);
        }
      } catch (e) {}
    }
  };
  // 160ms matches the fade-out; if the browser is throttling transitions
  // (e.g. tab in background) the timeout still fires and we move on.
  setTimeout(finalize, 160);
}

// Sync the home page folder card (count + folder-icon label) without
// re-rendering the whole panel.
function applyPlaylistRemovalToHomeCard(folderIdx, newCount) {
  if (typeof folderIdx !== 'number') return;
  // Subtitle ("N playlist(s)" under the folder name)
  try { updateFolderCardSubtitle(folderIdx, newCount); } catch (e) {}
  // Folder-icon label inside the thumbnail tile ("N playlists")
  try {
    const card = document.querySelector(
      '#ytm-playlist-folder-panel .ytm-folder-card[data-index="' + folderIdx + '"]'
    );
    const label = card && card.querySelector('.ytm-folder-icon-label');
    if (label) label.textContent = newCount + ' playlist' + (newCount === 1 ? '' : 's');
  } catch (e) {}
}

// === Folder detail page (full-page overlay listing all playlists in a folder) ===

function openFolderDetail(folder, idx) {
  // If already open, do nothing
  if (document.querySelector('.ytm-folder-detail-backdrop')) return;

  const playlists = (folder && folder.playlists) || [];

  const backdrop = document.createElement('div');
  backdrop.className = 'ytm-folder-detail-backdrop';

  const page = document.createElement('div');
  page.className = 'ytm-folder-detail';

  // Header: back button, folder name, count
  const header = document.createElement('div');
  header.className = 'ytm-folder-detail-header';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'ytm-detail-back-btn';
  backBtn.setAttribute('aria-label', 'Back');
  backBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>';
  backBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeFolderDetail();
  });
  header.appendChild(backBtn);

  const title = document.createElement('h1');
  title.className = 'ytm-folder-detail-title';
  title.textContent = folder.name || 'Untitled folder';
  title.title = 'Click to rename';
  header.appendChild(title);

  // Click-to-rename: swap h1 for an inline input. Enter or blur commits;
  // Escape cancels. Empty/whitespace name reverts to the previous value
  // (matches the editor modal's validation). Save persists to storage and
  // refreshes the home panel card so the change is visible after the
  // user closes the detail overlay.
  title.addEventListener('click', () => {
    if (header.querySelector('.ytm-folder-detail-title-input')) return;
    const originalName = folder.name || 'Untitled folder';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ytm-folder-detail-title-input';
    input.value = originalName;
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Folder name');
    header.replaceChild(input, title);
    try {
      input.focus();
      input.select();
    } catch (e) {}
    let finished = false;
    const finish = (commit) => {
      if (finished) return;
      finished = true;
      const raw = (input.value || '').trim();
      // Empty name is not allowed — revert to the previous value silently.
      const nextName = (commit && raw) ? raw : originalName;
      if (nextName !== originalName) {
        folder.name = nextName;
        try {
          chrome.storage.local.get(STORAGE_KEY, (res) => {
            try {
              const list = Array.isArray(res && res[STORAGE_KEY]) ? res[STORAGE_KEY] : [];
              if (list[idx]) {
                list[idx].name = nextName;
                chrome.storage.local.set({ [STORAGE_KEY]: list }, () => {
                  try { renderFolderPanel(list); } catch (e) {}
                });
              }
            } catch (e) {}
          });
        } catch (e) {}
      }
      title.textContent = nextName;
      if (input.parentNode === header) header.replaceChild(title, input);
    };
    // Stop key events from reaching the document-level Escape handler so
    // pressing Escape inside the input cancels the edit instead of closing
    // the whole detail overlay.
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    // Blur = commit (matches spreadsheet/rename UX). `finished` guard
    // makes this a no-op when Enter or Escape already finalized.
    input.addEventListener('blur', () => { finish(true); });
  });

  const sub = document.createElement('p');
  sub.className = 'ytm-folder-detail-sub';
  sub.textContent = `${playlists.length} playlist${playlists.length === 1 ? '' : 's'}`;
  header.appendChild(sub);

  page.appendChild(header);

  // Grid of playlist cards
  const grid = document.createElement('div');
  grid.className = 'ytm-detail-grid';

  if (!playlists.length) {
    const empty = document.createElement('div');
    empty.className = 'ytm-detail-empty';
    empty.textContent = 'This folder has no playlists yet. Use the 3-dot menu on the folder card to edit it.';
    page.appendChild(empty);
  } else {
    const hint = document.createElement('p');
    hint.className = 'ytm-detail-sort-hint';
    hint.textContent = 'Drag to reorder · Click to open';
    page.appendChild(hint);

    // Build the playlist URL -> image URL map once so each card's
    // findPlaylistImage() call is an O(1) lookup instead of a full DOM scan.
    // The library page can have hundreds of playlist anchors, so this
    // makes rendering the grid dramatically faster.
    buildImageUrlMap();
    preconnectToImageHosts();

    // Pre-warm the browser's image cache by creating Image objects for
    // every playlist thumbnail before we render the cards. By the time
    // the <img> tags are inserted into the DOM, the images are already
    // in cache so they appear instantly instead of fading in.
    preloadPlaylistImages(playlists);

    // Backfill: for playlists saved before thumbnails were persisted on
    // the playlist object, try to find a thumbnail on the current page
    // and write it back to storage. If found, the in-memory copy is
    // updated so the rendered card uses it on this load.
    try {
      const needBackfill = playlists.some((pl) => pl && pl.url && !pl.thumbnail);
      if (needBackfill) {
        let dirty = false;
        playlists.forEach((pl) => {
          if (!pl || !pl.url || pl.thumbnail) return;
          const found = findPlaylistImage(pl.url);
          if (found) {
            pl.thumbnail = found;
            dirty = true;
          }
        });
        if (dirty) {
          chrome.storage.local.get(STORAGE_KEY, (res3) => {
            try {
              const all = Array.isArray(res3[STORAGE_KEY]) ? res3[STORAGE_KEY] : [];
              if (all[idx]) {
                all[idx].playlists = playlists;
                chrome.storage.local.set({ [STORAGE_KEY]: all });
              }
            } catch (e) {}
          });
        }
      }
    } catch (e) {}

    playlists.forEach((pl, i) => {
      grid.appendChild(buildDetailPlaylistCard(pl, i, folder, idx));
    });
    page.appendChild(grid);
    setupDetailDragAndDrop(grid, folder, idx);
  }

  backdrop.appendChild(page);
  document.body.appendChild(backdrop);

  // Close on backdrop click (but not when clicking inside the page)
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeFolderDetail();
  });

  // Close on Escape
  const onKey = (e) => {
    if (e.key === 'Escape') {
      closeFolderDetail();
    }
  };
  backdrop._ytmKeyHandler = onKey;
  document.addEventListener('keydown', onKey);

  // Lock body scroll while the overlay is open
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  backdrop._ytmPrevOverflow = prevOverflow;
}

function closeFolderDetail() {
  const backdrop = document.querySelector('.ytm-folder-detail-backdrop');
  if (!backdrop) return;
  if (backdrop._ytmKeyHandler) {
    document.removeEventListener('keydown', backdrop._ytmKeyHandler);
  }
  if (backdrop._ytmPrevOverflow !== undefined) {
    document.body.style.overflow = backdrop._ytmPrevOverflow;
  }
  backdrop.remove();
}

function buildDetailPlaylistCard(pl, idx, folder, folderIdx) {
  // Use a <div> instead of <a> to avoid the "draggable <a> suppresses click"
  // quirk that some browsers exhibit. We handle navigation explicitly via
  // a click handler, which gives us full control over what happens.
  const card = document.createElement('div');
  card.className = 'ytm-detail-card';
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', (pl.title ? pl.title + ' — open playlist' : 'Open playlist'));
  card.title = pl.title || '';
  card.dataset.playlistUrl = pl.url || '';

  const thumb = document.createElement('div');
  thumb.className = 'ytm-detail-card-thumb';
  // Prefer the thumbnail persisted on the playlist object (saved by the
  // editor). Fall back to scanning the current DOM via findPlaylistImage
  // for older folders saved before persistence existed.
  const imgUrl = (pl && pl.thumbnail) || findPlaylistImage(pl.url);
  if (imgUrl) {
    const img = document.createElement('img');
    img.src = imgUrl;
    img.alt = pl.title || '';
    img.loading = 'eager';
    img.fetchPriority = 'high';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => {
      thumb.classList.add('ytm-thumb-loaded');
    });
    img.addEventListener('error', () => {
      thumb.classList.add('placeholder');
      thumb.textContent = (pl.title || '?').trim().charAt(0).toUpperCase() || '?';
    });
    thumb.appendChild(img);
  } else {
    thumb.classList.add('placeholder');
    thumb.textContent = (pl.title || '?').trim().charAt(0).toUpperCase() || '?';
  }
  card.appendChild(thumb);

  // Bin/delete button — top-right corner, visible on hover. Clicking it
  // confirms and removes this playlist from the folder in one step
  // (no dropdown menu).
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'ytm-card-delete-btn';
  // The card itself is draggable for manual sort; mark the button
  // non-draggable so a mousedown on the button doesn't initiate a row drag.
  delBtn.draggable = false;
  delBtn.setAttribute('aria-label', 'Remove from folder');
  delBtn.title = 'Remove from folder';
  delBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v1H4v2h16V4h-5V3H9zm-3 5l1 11a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-11H6zm4 2h2v8h-2v-8zm4 0h2v8h-2v-8z" fill="currentColor"/></svg>';
  delBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault && e.preventDefault();
    deletePlaylistFromFolder(pl, idx, folder, folderIdx);
  });
  // Belt-and-suspenders: stop mousedown bubbling so the card-level
  // navigation click handler doesn't fire when the user clicks delete.
  delBtn.addEventListener('mousedown', (e) => { e.stopPropagation(); });
  delBtn.addEventListener('dragstart', (e) => { e.preventDefault && e.preventDefault(); });
  card.appendChild(delBtn);

  const title = document.createElement('h3');
  title.className = 'ytm-detail-card-title';
  title.textContent = pl.title || 'Untitled playlist';
  card.appendChild(title);

  // Make the card draggable for manual sort.
  card.draggable = true;

  // Navigation: click anywhere on the card goes to the playlist.
// We listen on both click and pointerup so the navigation works even
// when the browser's drag-suppresses-click behavior kicks in.
  const navigate = (e) => {
    if (card.classList.contains('ytm-dragging')) return;
    // Don't navigate when the click originated in the 3-dot menu button —
    // the menu has its own delete action.
    if (e.target && e.target.closest && e.target.closest('.ytm-card-menu-btn')) return;
    if (!pl.url) return;
    e.stopPropagation();
    e.preventDefault && e.preventDefault();
    navigateToPlaylist(pl.url);
  };
  card.addEventListener('click', navigate);
  // Also handle Enter/Space for keyboard users
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      navigate(e);
    }
  });

  return card;
}

// Navigate to a playlist URL using the most reliable strategy available.
// We try (in order): clicking the matching anchor on the page so YT Music's
// SPA handles it in-place, then window.location.assign as a full-page
// fallback, then window.location.href as a last resort. This belt-and-
// suspenders approach handles the various ways browsers and YT Music's
// router can misbehave when a card is draggable.
function navigateToPlaylist(playlistUrl) {
  if (!playlistUrl) return;

  // Normalize the URL into a form YouTube Music's router actually accepts.
  // URLs captured from the library page look like
  //   https://music.youtube.com/library/playlist?list=PLxxx
  // but pasting that into the address bar redirects to home. The form YT
  // Music accepts is
  //   https://music.youtube.com/playlist?list=PLxxx
  // so we strip the `/library/` segment before navigating.
  const targetUrl = normalizePlaylistHref(playlistUrl);

  // 1) Try to find a matching anchor on the current page and click it
  try {
    const anchors = document.querySelectorAll('a[href]');
    for (const a of anchors) {
      const h = a.getAttribute('href') || '';
      if (!h) continue;
      if (!(h.includes('/playlist') || h.includes('list='))) continue;
      // Skip the overlay's own links to avoid recursion
      if (a.closest && a.closest('.ytm-folder-detail-backdrop')) continue;
      // Match by normalized URL (against either the raw or normalized form)
      try {
        if (normalizeUrl(h) === playlistUrl) { a.click(); return; }
        if (normalizeUrl(h) === targetUrl) { a.click(); return; }
      } catch (e) {}
      if (h === playlistUrl) { a.click(); return; }
      if (h === targetUrl) { a.click(); return; }
      const listMatch = (h.match(/[?&]list=([^&]+)/) || [])[1];
      const targetList = (playlistUrl.match(/[?&]list=([^&]+)/) || [])[1];
      if (listMatch && targetList && listMatch === targetList) { a.click(); return; }
    }
  } catch (e) {
    // ignore
  }
  // 2) Fallback: full page load with the normalized URL
  try { window.location.assign(targetUrl); return; } catch (e) {}
  // 3) Last resort
  try { window.location.href = targetUrl; } catch (e) {}
}

// Wire up drag-and-drop reordering for the cards in the detail grid.
// On drop, we persist the new order to chrome.storage.local and re-render
// the home page so the 2x2 grid on the folder card reflects the change.
function setupDetailDragAndDrop(grid, folder, folderIdx) {
  let draggedEl = null;

  grid.addEventListener('dragstart', (e) => {
    const card = e.target.closest && e.target.closest('.ytm-detail-card');
    if (!card) return;
    draggedEl = card;
    card.classList.add('ytm-dragging');
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.dataset.playlistUrl || '');
    } catch (err) {
      // ignore
    }
  });

  grid.addEventListener('dragend', () => {
    if (draggedEl) draggedEl.classList.remove('ytm-dragging');
    grid.querySelectorAll('.ytm-drag-over, .ytm-drag-over-left, .ytm-drag-over-right').forEach((el) => {
      el.classList.remove('ytm-drag-over', 'ytm-drag-over-left', 'ytm-drag-over-right');
    });
    draggedEl = null;
  });

  grid.addEventListener('dragover', (e) => {
    if (!draggedEl) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
    // Update line side as the cursor moves between left/right halves of the target
    const card = e.target.closest && e.target.closest('.ytm-detail-card');
    if (!card || card === draggedEl) return;
    const rect = card.getBoundingClientRect();
    const onLeft = e.clientX < (rect.left + rect.width / 2);
    const wantSide = onLeft ? 'ytm-drag-over-left' : 'ytm-drag-over-right';
    const otherSide = onLeft ? 'ytm-drag-over-right' : 'ytm-drag-over-left';
    if (card.classList.contains('ytm-drag-over') && !card.classList.contains(wantSide)) {
      card.classList.remove(otherSide);
      card.classList.add(wantSide);
    } else if (!card.classList.contains('ytm-drag-over')) {
      card.classList.add('ytm-drag-over', wantSide);
    }
  });

  grid.addEventListener('dragenter', (e) => {
    if (!draggedEl) return;
    const card = e.target.closest && e.target.closest('.ytm-detail-card');
    if (!card || card === draggedEl) return;
    grid.querySelectorAll('.ytm-drag-over, .ytm-drag-over-left, .ytm-drag-over-right').forEach((el) => {
      el.classList.remove('ytm-drag-over', 'ytm-drag-over-left', 'ytm-drag-over-right');
    });
    const rect = card.getBoundingClientRect();
    const onLeft = e.clientX < (rect.left + rect.width / 2);
    card.classList.add('ytm-drag-over', onLeft ? 'ytm-drag-over-left' : 'ytm-drag-over-right');
  });

  grid.addEventListener('dragleave', (e) => {
    const card = e.target.closest && e.target.closest('.ytm-detail-card');
    if (card && !card.contains(e.relatedTarget)) {
      card.classList.remove('ytm-drag-over', 'ytm-drag-over-left', 'ytm-drag-over-right');
    }
  });

  grid.addEventListener('drop', (e) => {
    if (!draggedEl) return;
    e.preventDefault();
    const targetCard = e.target.closest && e.target.closest('.ytm-detail-card');
    grid.querySelectorAll('.ytm-drag-over, .ytm-drag-over-left, .ytm-drag-over-right').forEach((el) => {
      el.classList.remove('ytm-drag-over', 'ytm-drag-over-left', 'ytm-drag-over-right');
    });
    if (!targetCard || targetCard === draggedEl) return;

    // Move the dragged element to the target's position in the grid
    const draggedUrl = draggedEl.dataset.playlistUrl;
    const targetUrl = targetCard.dataset.playlistUrl;
    if (!draggedUrl || !targetUrl) return;

    // Decide whether to insert before or after the target based on mouse X.
    // The grid lays out cards in a 2x2 (or wider) arrangement, so use the
    // horizontal position: drop on the left half → insert before, drop on
    // the right half → insert after.
    const rect = targetCard.getBoundingClientRect();
    const insertBefore = e.clientX < (rect.left + rect.width / 2);
    if (insertBefore) {
      grid.insertBefore(draggedEl, targetCard);
    } else {
      grid.insertBefore(draggedEl, targetCard.nextSibling);
    }

    // Compute the new order from the DOM and persist it
    const newOrderUrls = Array.from(grid.querySelectorAll('.ytm-detail-card'))
      .map((el) => el.dataset.playlistUrl)
      .filter(Boolean);
    savePlaylistOrder(folder, folderIdx, newOrderUrls);
  });
}

// Persist a new playlist order to storage. `newOrderUrls` is the list of
// playlist URLs in their new order. We rebuild the folder's playlists array
// in that order and write it back. We do NOT call refreshView() because that
// would tear down the open folder detail overlay. Instead, we update the
// folder card's 2x2 grid in place (if visible on this page) so the user
// sees the change immediately without losing the overlay.
function savePlaylistOrder(folder, folderIdx, newOrderUrls) {
  const idx = (typeof folderIdx === 'number') ? folderIdx : -1;
  if (idx < 0) return;
  // Build a url -> playlist map
  const byUrl = new Map();
  (folder.playlists || []).forEach((pl) => {
    if (pl && pl.url) byUrl.set(pl.url, pl);
  });
  // Rebuild the array in the new order, preserving any extra fields
  const reordered = newOrderUrls
    .map((url) => byUrl.get(url))
    .filter(Boolean);
  // Append any playlists that weren't in the new order list (shouldn't happen,
  // but be safe)
  (folder.playlists || []).forEach((pl) => {
    if (pl && pl.url && !newOrderUrls.includes(pl.url)) {
      reordered.push(pl);
    }
  });

  chrome.storage.local.get(STORAGE_KEY, (res) => {
    const folders = Array.isArray(res && res[STORAGE_KEY]) ? res[STORAGE_KEY] : [];
    if (idx < 0 || idx >= folders.length) return;
    folders[idx] = { ...folders[idx], playlists: reordered };
    chrome.storage.local.set({ [STORAGE_KEY]: folders }, () => {
      // Update the visible folder card's 2x2 grid in place so the user sees
      // the new top-4 immediately, without closing the open overlay.
      try { updateFolderCardGrid(idx, reordered); } catch (e) {}
      // Also update the subtitle count in case the count line is visible
      try { updateFolderCardSubtitle(idx, reordered.length); } catch (e) {}
    });
  });
}

// Update the folder-icon tile on a folder card in place, without
// re-rendering the whole panel (which would close the open detail overlay).
// The icon itself doesn't change with the playlist list — only the small
// "N playlists" label underneath needs refreshing.
function updateFolderCardGrid(folderIdx, playlists) {
  try {
    const card = document.querySelector(
      '#ytm-playlist-folder-panel .ytm-folder-card[data-index="' + folderIdx + '"]'
    );
    if (!card) return;
    const grid = card.querySelector('.ytm-thumb-grid');
    if (!grid) return;

    const label = grid.querySelector('.ytm-folder-icon-label');
    const count = Array.isArray(playlists) ? playlists.length : 0;
    if (label) {
      label.textContent = count + ' playlist' + (count === 1 ? '' : 's');
    }
  } catch (e) {
    // ignore
  }
}

// Update the "N playlist(s)" subtitle on a folder card in place
function updateFolderCardSubtitle(folderIdx, count) {
  try {
    const card = document.querySelector(
      '#ytm-playlist-folder-panel .ytm-folder-card[data-index="' + folderIdx + '"] .ytm-folder-card-sub'
    );
    if (card) card.textContent = count + ' playlist' + (count === 1 ? '' : 's');
  } catch (e) {
    // ignore
  }
}

// Module-level cache mapping playlist URL -> thumbnail image URL.
// Built once per page-load via buildImageUrlMap() and used by
// findPlaylistImage() to avoid a full DOM scan on every call.
// Keyed by the normalized URL so callers can pass either form.
let imageUrlMap = null;
let imageUrlMapScannedAt = 0;

// Scan the page once and build a Map<normalizedUrl, imageUrl> for all
// playlist-like anchors that have a thumbnail. Called before rendering the
// folder detail grid so each card lookup is O(1) instead of scanning the
// whole document.
function buildImageUrlMap() {
  const map = new Map();
  try {
    const anchors = document.querySelectorAll('a[href]');
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const h = a.getAttribute('href') || '';
      if (!h) continue;
      if (!(h.includes('/playlist') || h.includes('list='))) continue;
      // Only consider anchors that look like they have a thumbnail nearby
      const img = a.querySelector('img');
      if (img && img.src) {
        const norm = normalizeUrl(h);
        const shrunk = shrinkPlaylistThumbnail(img.src);
        if (norm) map.set(norm, shrunk);
        // Also key by the raw href (some callers compare raw hrefs)
        map.set(h, shrunk);
        continue;
      }
      // Try background-image on the anchor
      try {
        const bg = window.getComputedStyle(a).backgroundImage;
        const m = /url\(["']?(.*?)['"]?\)/.exec(bg || '');
        if (m && m[1]) {
          const norm = normalizeUrl(h);
          const shrunk = shrinkPlaylistThumbnail(m[1]);
          if (norm) map.set(norm, shrunk);
          map.set(h, shrunk);
          continue;
        }
      } catch (e) {}
      // Walk up to find an image inside the card
      let parent = a;
      for (let j = 0; j < 4 && parent; j++) {
        const inner = parent.querySelector && parent.querySelector('img');
        if (inner && inner.src) {
          const norm = normalizeUrl(h);
          const shrunk = shrinkPlaylistThumbnail(inner.src);
          if (norm) map.set(norm, shrunk);
          map.set(h, shrunk);
          break;
        }
        parent = parent.parentElement;
      }
    }
  } catch (e) {
    // ignore
  }
  imageUrlMap = map;
  imageUrlMapScannedAt = Date.now();
  return map;
}

function findPlaylistImage(playlistUrl) {
  try {
    if (!playlistUrl) return '';
    // URLs captured from the library page look like .../library/playlist?list=...
    // but anchors on the home/library shelves use the canonical .../playlist?list=...
    // form. Try both so folders saved before normalization still find their images.
    const canonical = normalizePlaylistHref(playlistUrl);
    const candidates = (canonical && canonical !== playlistUrl)
      ? [playlistUrl, canonical]
      : [playlistUrl];

    const lookup = () => {
      if (!imageUrlMap) return '';
      for (const c of candidates) {
        if (imageUrlMap.has(c)) return imageUrlMap.get(c) || '';
      }
      return '';
    };

    // Fast path: use the cache if it exists
    const cached = lookup();
    if (cached) return cached;

    // Build the cache on first use (covers cases where the caller didn't
    // pre-build). This is much faster than scanning per-call.
    if (!imageUrlMap) {
      buildImageUrlMap();
      const cached2 = lookup();
      if (cached2) return cached2;
    }
    // Slow path: full scan as a fallback (should rarely be needed)
    const anchors = document.querySelectorAll('a[href]');
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const h = a.getAttribute('href') || '';
      if (!h) continue;
      if (!(h.includes('/playlist') || h.includes('list='))) continue;
      const hrefNorm = normalizeUrl(h);
      const matches = candidates.some(
        (c) => hrefNorm === c || (h.includes('list=') && c.includes('list=') && h === c)
      );
      if (!matches) continue;
      const img = a.querySelector('img');
      if (img && img.src) {
        const shrunk = shrinkPlaylistThumbnail(img.src);
        // Populate the cache for next time
        if (imageUrlMap) {
          if (hrefNorm) imageUrlMap.set(hrefNorm, shrunk);
          imageUrlMap.set(h, shrunk);
        }
        return shrunk;
      }
      const bg = window.getComputedStyle(a).backgroundImage;
      const match = /url\(["']?(.*?)['"]?\)/.exec(bg || '');
      if (match && match[1]) {
        const shrunk = shrinkPlaylistThumbnail(match[1]);
        if (imageUrlMap) {
          if (hrefNorm) imageUrlMap.set(hrefNorm, shrunk);
          imageUrlMap.set(h, shrunk);
        }
        return shrunk;
      }
    }
  } catch (e) {
    // ignore
  }
  return '';
}

// Single sessionStorage key used to hand the editor state from page to page.
// Holds { stage: 'fetch' | 'show', index: number, playlists?: Array<{url,title}> }
//   'fetch' = set on home before navigating to library. The library page's
//             processPendingEditor triggers runEditorFetchAndReturnHome().
//   'show'  = set on library after the fetch completes. The home page's
//             processPendingEditor triggers buildAndShowEditor().
const EDITOR_PENDING_KEY = 'ytm-pending-editor';
// Use the Playlists filter so the library opens with the "Playlists" tab
// already selected — that's the source we want to pick from.
const LIBRARY_URL_FOR_EDITOR = 'https://music.youtube.com/library?filter=playlists';
const HOME_URL = 'https://music.youtube.com/';

function isOnLibraryPageNow() {
  try {
    const path = (location.pathname || '').toLowerCase();
    return location.hostname.includes('music.youtube.com') && path.startsWith('/library');
  } catch (e) {
    return false;
  }
}

function openFolderEditor(panelOrCard, index) {
  // If an editor is already open, close it
  const existing = document.querySelector('.ytm-folder-editor');
  if (existing) {
    closeFolderEditor();
    return;
  }

  // The editor must list the user's playlists, which only live on the
  // library page. Round-trip plan: home → library (fetch playlists) →
  // home (open the editor). The modal itself is only ever rendered on
  // the home page — the library page is just a data-gathering stop.
  if (isOnLibraryPageNow()) {
    // Already on library — do the fetch in place without an extra nav.
    runEditorFetchAndReturnHome(index);
    return;
  }
  try {
    sessionStorage.setItem(EDITOR_PENDING_KEY, JSON.stringify({
      stage: 'fetch',
      index: index,
    }));
  } catch (e) {
    // ignore
  }
  try {
    window.location.href = LIBRARY_URL_FOR_EDITOR;
  } catch (e) {
    // ignore
  }
}

// Library-side helper: activate the Playlists filter, wait for the list to
// render, scroll to load any lazy rows, snapshot the playlist list, then
// hand it back to the home page via sessionStorage and navigate there.
async function runEditorFetchAndReturnHome(index) {
  try {
    ensurePlaylistsFilter();
    await waitForPlaylists(6000);
    // ensureAllPlaylistsLoaded now returns the merged, de-duplicated list
    // with thumbnails captured across scroll passes. Using that avoids
    // a re-extract that would miss rows whose <img> elements were
    // virtualized out of the DOM by scrolling back to the top.
    let playlists = [];
    try { playlists = await ensureAllPlaylistsLoaded(6000) || []; } catch (e) { playlists = []; }
    try {
      sessionStorage.setItem(EDITOR_PENDING_KEY, JSON.stringify({
        stage: 'show',
        index: index,
        playlists: playlists,
      }));
    } catch (e) {
      // ignore
    }
    try { window.location.href = HOME_URL; } catch (e) {
      // ignore
    }
  } catch (e) {
    // Fetch failed — clean up the key and bail to home so the user isn't
    // stuck on the library page.
    try { sessionStorage.removeItem(EDITOR_PENDING_KEY); } catch (e) {}
    try { window.location.href = HOME_URL; } catch (e) {}
  }
}

// Home-side builder: opens the editor modal with the playlist list provided
// by the library-side fetch. The modal lives entirely on the home page now,
// so closing it just removes the DOM — no navigation needed.
function buildAndShowEditor(panelOrCard, index, pagePlaylists) {
  chrome.storage.local.get(STORAGE_KEY, (result) => {
    const folders = Array.isArray(result[STORAGE_KEY]) ? result[STORAGE_KEY] : [];
    const isNewFolder = index < 0;
    const folder = isNewFolder ? { name: '', playlists: [] } : folders[index];
    if (!folder && !isNewFolder) return;

    const existingTitles = new Map((folder.playlists || []).map((fp) => [fp.url, fp.title]));

    // Backdrop
    const backdrop = document.createElement('div');
    backdrop.className = 'ytm-editor-backdrop';

    // Editor
    const editor = document.createElement('div');
    editor.className = 'ytm-folder-editor';

    // Header: close X (top-right) + folder name input styled as a title
    const header = document.createElement('div');
    header.className = 'ytm-editor-header';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ytm-editor-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" fill="currentColor"/></svg>';
    header.appendChild(closeBtn);

    const folderNameInput = document.createElement('input');
    folderNameInput.type = 'text';
    folderNameInput.value = folder.name || '';
    folderNameInput.placeholder = isNewFolder ? 'New folder' : 'Folder name';
    folderNameInput.spellcheck = false;
    header.appendChild(folderNameInput);

    // List: thumbnail + title + tracks per row, click to toggle selection
    const list = document.createElement('div');
    list.className = 'ytm-editor-list';

    if (!pagePlaylists.length) {
      const empty = document.createElement('div');
      empty.className = 'ytm-editor-empty';
      empty.textContent = 'No playlists found. Open your library and try again.';
      list.appendChild(empty);
    } else {
      const selectedUrls = new Set((folder.playlists || []).filter((fp) => fp && fp.url).map((fp) => fp.url));
      for (const playlist of pagePlaylists) {
        const row = document.createElement('div');
        row.className = 'row';
        row.dataset.url = playlist.url;
        row.dataset.originalTitle = existingTitles.get(playlist.url) || playlist.title;
        row.dataset.thumbnail = playlist.thumbnail || '';
        if (selectedUrls.has(playlist.url)) row.classList.add('selected');

        const thumb = document.createElement('div');
        thumb.className = 'ytm-editor-thumb';
        if (playlist.thumbnail) {
          const img = document.createElement('img');
          img.src = playlist.thumbnail;
          img.alt = '';
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          thumb.appendChild(img);
        }

        const info = document.createElement('div');
        info.className = 'ytm-editor-info';

        const titleText = document.createElement('div');
        titleText.className = 'ytm-editor-row-title';
        titleText.textContent = row.dataset.originalTitle;

        const tracksText = document.createElement('div');
        tracksText.className = 'ytm-editor-row-tracks';
        tracksText.textContent = (playlist.tracks != null) ? (playlist.tracks + (playlist.tracks === 1 ? ' track' : ' tracks')) : 'Playlist';

        info.appendChild(titleText);
        info.appendChild(tracksText);

        const check = document.createElement('div');
        check.className = 'ytm-editor-check';
        check.setAttribute('aria-hidden', 'true');
        check.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor"/></svg>';

        row.appendChild(thumb);
        row.appendChild(info);
        row.appendChild(check);

        row.addEventListener('click', () => {
          row.classList.toggle('selected');
        });

        list.appendChild(row);
      }
    }
    editor.appendChild(header);
    editor.appendChild(list);

    // Footer: cancel + save buttons
    const actions = document.createElement('div');
    actions.className = 'ytm-editor-actions';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';

    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'primary';
    save.textContent = isNewFolder ? 'Create' : 'Save';

    actions.appendChild(cancel);
    actions.appendChild(save);
    editor.appendChild(actions);

    document.body.appendChild(backdrop);
    document.body.appendChild(editor);

    // The editor lives on the home page now, so closing just removes the
    // modal — no navigation needed.
    const close = () => {
      closeFolderEditor();
    };

    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      close();
    });
    cancel.addEventListener('click', (ev) => {
      ev.stopPropagation();
      close();
    });
    backdrop.addEventListener('click', close);
    document.addEventListener('keydown', function onEsc(e) {
      if (e.key === 'Escape') {
        document.removeEventListener('keydown', onEsc);
        close();
      }
    });

    save.addEventListener('click', (ev) => {
      ev.stopPropagation();
      // Build a set of URLs that are currently selected in the editor
      const checkedUrls = new Set();
      const checkedInfo = new Map(); // url -> { title, thumbnail, originalPlaylist }
      Array.from(list.querySelectorAll('.row')).forEach((row) => {
        if (!row.classList.contains('selected')) return;
        const url = row.dataset.url;
        const title = row.dataset.originalTitle || '';
        const thumbnail = row.dataset.thumbnail || '';
        checkedUrls.add(url);
        // Find the original playlist object (with id field) from the existing
        // folder so we preserve any extra fields when re-saving
        const original = (folder.playlists || []).find((p) => p && p.url === url);
        checkedInfo.set(url, { title, thumbnail, original });
      });

      // Preserve the existing manual sort order: walk the folder's current
      // playlists in order and include any that are still selected. Then
      // append newly-selected playlists (not previously in the folder) at
      // the end, in the order they appear in the editor list.
      const selected = [];
      const seen = new Set();
      (folder.playlists || []).forEach((pl) => {
        if (!pl || !pl.url) return;
        if (!checkedUrls.has(pl.url)) return;
        if (seen.has(pl.url)) return;
        const info = checkedInfo.get(pl.url);
        const out = info && info.original ? Object.assign({}, info.original) : { url: pl.url };
        if (info && info.title) out.title = info.title;
        // Persist the thumbnail URL so the folder detail page can render
        // it on any page (home/library) without re-scanning the DOM for
        // an anchor that may not be present where the user opened the folder.
        if (info && info.thumbnail) out.thumbnail = info.thumbnail;
        // Fall back to the title stored on the existing playlist if available
        if (!out.title && pl.title) out.title = pl.title;
        selected.push(out);
        seen.add(pl.url);
      });
      // Append newly-selected playlists that weren't previously in the folder
      Array.from(list.querySelectorAll('.row')).forEach((row) => {
        if (!row.classList.contains('selected')) return;
        const url = row.dataset.url;
        if (seen.has(url)) return;
        const title = row.dataset.originalTitle || '';
        const thumbnail = row.dataset.thumbnail || '';
        selected.push({ url, title, thumbnail });
        seen.add(url);
      });

      const newFolderName = cleanText(folderNameInput.value) || folder.name || 'Untitled folder';
      if (!newFolderName) {
        window.alert('Folder name cannot be empty.');
        return;
      }

      if (!selected.length) {
        window.alert('Select at least one playlist to save.');
        return;
      }

      chrome.storage.local.get(STORAGE_KEY, (res2) => {
        const folders2 = Array.isArray(res2[STORAGE_KEY]) ? res2[STORAGE_KEY] : [];
        if (isNewFolder) {
          // For a brand new folder there's no existing order to preserve —
          // use the order the user checked them in.
          folders2.push({ name: newFolderName, playlists: selected });
        } else {
          if (!folders2[index]) return;
          folders2[index].name = newFolderName;
          // Preserve the existing folder's manual sort order: walk its
          // current playlists and keep any that are still selected, then
          // append newly-selected ones at the end. This way the user's
          // drag-and-drop order survives a subsequent edit.
          const existing = Array.isArray(folders2[index].playlists) ? folders2[index].playlists : [];
          const checked = new Set(selected.map((p) => p && p.url).filter(Boolean));
          const merged = [];
          const seen = new Set();
          existing.forEach((pl) => {
            if (!pl || !pl.url) return;
            if (!checked.has(pl.url)) return;
            if (seen.has(pl.url)) return;
            merged.push(pl);
            seen.add(pl.url);
          });
          // Append any newly-selected ones that weren't previously in the folder
          selected.forEach((pl) => {
            if (!pl || !pl.url) return;
            if (seen.has(pl.url)) return;
            merged.push(pl);
            seen.add(pl.url);
          });
          folders2[index].playlists = merged;
        }
        chrome.storage.local.set({ [STORAGE_KEY]: folders2 }, () => {
          close();
          renderFolderPanel(folders2);
          annotatePlaylists(folders2);
        });
      });
    });

    // Focus the name input
    setTimeout(() => folderNameInput.focus(), 50);
  });
}

function closeFolderEditor() {
  const editor = document.querySelector('.ytm-folder-editor');
  const backdrop = document.querySelector('.ytm-editor-backdrop');
  if (editor) editor.remove();
  if (backdrop) backdrop.remove();
}

function refreshView() {
  try {
    console.debug('refreshView', { href: location.href, path: location.pathname, hash: location.hash, isHome: isHomePage() });
  } catch (e) {
    // ignore
  }

  if (!isHomePage()) {
    removePanelAndBadges();
    return;
  }

  chrome.storage.local.get([STORAGE_KEY, HIDDEN_KEY], (result) => {
    const hidden = !!(result && result[HIDDEN_KEY]);
    const folders = Array.isArray(result && result[STORAGE_KEY]) ? result[STORAGE_KEY] : [];

    if (hidden) {
      removePanelAndBadges();
      ensureShowButton();
      updateShowButtonText(false);
      return;
    }

    renderFolderPanel(folders);
    annotatePlaylists(folders);
    ensureShowButton();
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'GET_PLAYLISTS') {
    sendResponse(extractPlaylists());
    return true;
  }
  if (message && message.type === 'ENSURE_PLAYLISTS_FILTER') {
    // Used by the popup after navigating to the library page — click the
    // Playlists tab and scroll the list to load all playlists so the
    // subsequent scan picks up the full library.
    (async () => {
      try {
        ensurePlaylistsFilter();
        await waitForPlaylists(6000);
        await ensureAllPlaylistsLoaded(6000);
        sendResponse({ ok: true });
      } catch (e) {
        try { sendResponse({ ok: true }); } catch (e2) {}
      }
    })();
    return true;
  }
  if (message && message.type === 'REFRESH_FOLDERS') {
    refreshView();
    sendResponse({ ok: true });
    return true;
  }
  return false;
});

// Keep the native "From your library" hidden whenever our panel is visible
watchNativeShelves();

// Pause the YouTube Music video so nothing keeps playing after a refresh.
// The player bar is also hidden via CSS, but stopping the audio is a belt-and-
// suspenders move in case the user unhides the bar later or YT Music starts
// playback through another route.
function pauseYouTubeMusicPlayback() {
  try {
    const videos = document.querySelectorAll('video');
    videos.forEach((v) => {
      try {
        if (!v.paused) v.pause();
        // Also mute as a safety net so even if pause is overridden, no audio plays
        try { v.muted = true; } catch (e) {}
      } catch (e) {
        // ignore
      }
    });
    // Try the YT Music player API as well (some controls are SPA-driven)
    const playerBar = document.querySelector('ytmusic-player-bar');
    if (playerBar) {
      const api = playerBar.playerApi_ || playerBar.playerApi || playerBar.api;
      if (api && typeof api.pauseVideo === 'function') {
        try { api.pauseVideo(); } catch (e) {}
      }
    }
  } catch (e) {
    // ignore
  }
}

// Run once on initial load to kill any auto-played video from the refresh.
// (User-initiated play is handled by the 'play' event listener further down.)
function scheduleInitialPause() {
  pauseYouTubeMusicPlayback();
  setTimeout(pauseYouTubeMusicPlayback, 300);
  setTimeout(pauseYouTubeMusicPlayback, 1000);
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', scheduleInitialPause);
} else {
  scheduleInitialPause();
}
window.addEventListener('load', scheduleInitialPause);

// Suppress the player bar until the user explicitly plays a song. We do
// this by toggling a body class (ytm-hide-player) which the CSS uses to
// hide the player bar/page.
//
// The ONLY way the bar becomes visible is via a 'play' event on a <video>
// element that fires more than SUPPRESSION_WINDOW_MS after page load. This
// distinguishes a real user-initiated play (clicking a song, pressing play)
// from YouTube Music's auto-resume that fires on refresh. We deliberately
// do NOT unlock on generic click/keydown — only on an actual video play.
const SUPPRESSION_WINDOW_MS = 2000;

let pageLoadTime = Date.now();

function activatePlayerSuppression() {
  try { document.body.classList.add('ytm-hide-player'); } catch (e) {}
}

function deactivatePlayerSuppression() {
  try { document.body.classList.remove('ytm-hide-player'); } catch (e) {}
}

// Activate suppression on page load
activatePlayerSuppression();
pageLoadTime = Date.now();

// The only thing that unlocks the player bar: a 'play' event on a <video>
// that happens after the suppression window. This means:
//   - YT Music's auto-resume on refresh (fires < 2s) → paused, bar stays hidden
//   - User clicks a song / hits play (fires > 2s) → bar appears
document.addEventListener('play', (e) => {
  const t = e.target;
  if (!t || t.tagName !== 'VIDEO') return;
  const elapsed = Date.now() - pageLoadTime;
  if (elapsed < SUPPRESSION_WINDOW_MS) {
    // Auto-play from refresh — pause and keep suppression on
    try { t.pause(); } catch (err) {}
    try { t.muted = true; } catch (err) {}
  } else {
    // User-initiated play — let the player bar appear
    deactivatePlayerSuppression();
  }
}, true);

(function watchNavigation() {
  const _push = history.pushState;
  history.pushState = function () {
    const res = _push.apply(this, arguments);
    setTimeout(refreshView, 250);
    setTimeout(() => {
      try { ensureShowButton(); } catch (e) {}
    }, 600);
    return res;
  };

  const _replace = history.replaceState;
  history.replaceState = function () {
    const res = _replace.apply(this, arguments);
    setTimeout(refreshView, 250);
    setTimeout(() => {
      try { ensureShowButton(); } catch (e) {}
    }, 600);
    return res;
  };

  window.addEventListener('popstate', () => {
    setTimeout(refreshView, 100);
    setTimeout(refreshView, 400);
  });

  // YT Music uses hash-based routing, so hashchange is the most reliable
  // signal that the user navigated to a different tab (including back to Home).
  window.addEventListener('hashchange', () => {
    setTimeout(refreshView, 100);
    setTimeout(refreshView, 400);
  });
})();

// Poll extractPlaylists() until it returns results or a deadline passes.
// Used after clicking the Playlists tab so we don't open the editor before
// the filtered playlist list has rendered into the DOM.
function waitForPlaylists(deadlineMs) {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      let found = [];
      try { found = extractPlaylists() || []; } catch (e) { found = []; }
      if (found.length > 0) {
        resolve(found);
        return;
      }
      if (Date.now() - start >= deadlineMs) {
        resolve(found);
        return;
      }
      setTimeout(tick, 200);
    };
    tick();
  });
}

// Pre-warm the browser's image cache for the playlist thumbnails that
// will appear in the detail grid. We do this by creating offscreen
// <img> elements and assigning their src — the browser starts fetching
// immediately. When the real cards are inserted into the DOM a moment
// later, the images are already cached and render instantly.
//
// We deliberately do NOT await the loads here — the cards should render
// immediately with their placeholder backgrounds, then the cached
// images pop in as they finish. The 2-second cap is a safety net so
// we don't keep the page busy if the network is slow.
function preloadPlaylistImages(playlists, maxMs) {
  if (!playlists || !playlists.length) return;
  const deadline = Date.now() + (maxMs || 2000);
  // Cap how many we preload so a 1000-playlist library doesn't hammer
  // the network. The grid shows the same first N, so this is enough.
  const MAX = 80;
  const items = playlists.slice(0, MAX);
  for (const pl of items) {
    if (Date.now() >= deadline) break;
    const url = findPlaylistImage(pl.url);
    if (!url) continue;
    try {
      const pre = new Image();
      pre.decoding = 'async';
      pre.referrerPolicy = 'no-referrer';
      pre.src = url;
    } catch (e) {
      // ignore
    }
  }
}
// Scroll through the library page progressively, extracting playlists at
// each pass. YT Music virtualizes the list — at any given moment only the
// rows in (or near) the viewport have their <img> elements rendered with a
// real `src`. By extracting across multiple scroll positions and merging,
// we capture a thumbnail for every playlist rather than missing the rows
// that aren't in the DOM at the final scroll-top.
//
// Returns the merged, de-duplicated array (in first-seen order).
async function ensureAllPlaylistsLoaded(maxMs) {
  const deadline = Date.now() + (maxMs || 5000);
  let lastCount = 0;
  let stableRounds = 0;
  // Merged across passes: url -> playlist object (most-complete wins).
  const merged = new Map();
  // Original DOM order: track the first-seen URL of each playlist so the
  // returned array preserves the library's display order.
  const order = [];

  function mergePass(passResults) {
    for (const pl of passResults) {
      if (!pl || !pl.url) continue;
      const existing = merged.get(pl.url);
      if (!existing) {
        merged.set(pl.url, pl);
        order.push(pl.url);
      } else {
        // Backfill fields the earlier pass missed (especially thumbnail).
        if (!existing.thumbnail && pl.thumbnail) existing.thumbnail = pl.thumbnail;
        if (!existing.tracks && pl.tracks != null) existing.tracks = pl.tracks;
        if (!existing.title && pl.title) existing.title = pl.title;
      }
    }
  }

  // Try clicking a "Show more" button first if it exists
  try {
    const moreBtn = Array.from(document.querySelectorAll('button, yt-button-renderer, tp-yt-paper-button'))
      .find((b) => {
        const t = (b.textContent || '').trim().toLowerCase();
        return t === 'show more' || t === 'load more' || t.includes('show more');
      });
    if (moreBtn) { try { moreBtn.click(); } catch (e) {} }
  } catch (e) {}

  while (Date.now() < deadline) {
    // Scroll the main content area and the page itself to trigger lazy load
    try {
      const scrollers = [
        document.scrollingElement,
        document.documentElement,
        document.body,
        document.querySelector('ytmusic-app-layout'),
        document.querySelector('ytmusic-app-layout > *'),
        document.querySelector('ytmusic-browse-response'),
        document.querySelector('#primary-content'),
        document.querySelector('#contents'),
        document.querySelector('ytmusic-section-list-renderer'),
        document.querySelector('ytmusic-shelf-renderer')
      ].filter(Boolean);
      // Also pick up any element that currently has a vertical scrollbar
      try {
        document.querySelectorAll('*').forEach((el) => {
          try {
            if (el && el.scrollHeight > el.clientHeight + 4 && el.clientHeight > 100) {
              scrollers.push(el);
            }
          } catch (e) {}
        });
      } catch (e) {}
      for (const el of scrollers) {
        try { el.scrollTop = el.scrollHeight; } catch (e) {}
      }
      try {
        window.scrollTo(0, document.body.scrollHeight);
      } catch (e) {}
    } catch (e) {}

    await new Promise((resolve) => setTimeout(resolve, 400));

    // Extract at this scroll position and merge
    try { mergePass(extractPlaylists() || []); } catch (e) {}

    if (merged.size === lastCount) {
      stableRounds++;
      // 3 stable rounds (~1.2s of idle waiting) is enough to be sure the
      // list isn't still loading — beyond that we're just burning time.
      if (stableRounds >= 3) break;
    } else {
      stableRounds = 0;
      lastCount = merged.size;
    }
  }

  // Final backfill pass: scroll back to the top once more, then re-extract.
  // This catches the top-of-page playlists whose thumbnails weren't in the
  // DOM during the bottom-up scroll. (Their anchors persist but their
  // <img> elements get virtualized back in when the page scrolls up.)
  try {
    for (const el of [
      document.scrollingElement,
      document.documentElement,
      document.body,
      document.querySelector('ytmusic-app-layout'),
      document.querySelector('#primary-content')
    ]) {
      try { if (el) el.scrollTop = 0; } catch (e) {}
    }
    window.scrollTo(0, 0);
  } catch (e) {}
  // Give the scroll a moment to settle
  await new Promise((resolve) => setTimeout(resolve, 400));

  // First-pass top-of-page extract — covers the cheap case where every
  // row's <img> has already materialised.
  try { mergePass(extractPlaylists() || []); } catch (e) {}

  // Coverage check: if every merged playlist already has a thumbnail we
  // can skip the expensive per-anchor scrollIntoView pass entirely.
  let missingCount = 0;
  for (const pl of merged.values()) {
    if (!pl || !pl.thumbnail) { missingCount++; }
  }

  if (missingCount > 0) {
    // Targeted per-anchor scrollIntoView: only scroll the anchors that
    // correspond to playlists still missing a thumbnail, so a 200-item
    // library with 4 missing thumbnails costs ~320ms instead of ~16s.
    try {
      // Build set of URLs we still need to capture
      const missingUrls = new Set();
      for (const [url, pl] of merged.entries()) {
        if (!pl.thumbnail) missingUrls.add(url);
      }
      // Build (anchor, url) pairs in DOM order; track the normalized URL
      // so we can match against missingUrls. Note: extractPlaylists() keys
      // its merged map with `normalizePlaylistHref(normalizeUrl(href))` —
      // we MUST apply the same transform here, otherwise the key never
      // matches and the targeted scroll never fires for those rows.
      const pairs = [];
      const seenAnchors = new Set();
      const anchors = document.querySelectorAll('a[href*="/playlist"], a[href*="list="]');
      anchors.forEach((a) => {
        if (!a || seenAnchors.has(a)) return;
        seenAnchors.add(a);
        try {
          const href = a.getAttribute('href') || '';
          if (!href) return;
          const norm = normalizePlaylistHref(normalizeUrl(href));
          if (!norm) return;
          pairs.push({ anchor: a, url: norm });
        } catch (e) {}
      });
      // Scroll each missing anchor in turn
      let scrolled = 0;
      for (const { anchor, url } of pairs) {
        if (!missingUrls.has(url)) continue;
        try {
          if (typeof anchor.scrollIntoView === 'function') {
            anchor.scrollIntoView({ block: 'center', behavior: 'instant' });
          }
        } catch (e) {}
        scrolled++;
        // 80ms: lazy observer fires + paint cycle for src to populate
        await new Promise((resolve) => setTimeout(resolve, 80));
        if (scrolled >= 60) break; // hard cap so huge libraries can't stall
      }
      // Settle, then re-extract one more time with the targeted rows in viewport
      await new Promise((resolve) => setTimeout(resolve, 250));
      try { mergePass(extractPlaylists() || []); } catch (e) {}

      // Second targeted pass if anything is still missing (e.g. an anchor
      // whose URL didn't normalize to a key we recognised). Cheap — runs
      // at most once and only over what's still missing.
      let stillMissing = 0;
      for (const pl of merged.values()) if (!pl.thumbnail) stillMissing++;
      if (stillMissing > 0 && scrolled < 60) {
        try {
          for (const { anchor, url } of pairs) {
            const pl = merged.get(url);
            if (!pl || pl.thumbnail) continue;
            if (missingUrls.has(url)) continue; // already tried
            try {
              if (typeof anchor.scrollIntoView === 'function') {
                anchor.scrollIntoView({ block: 'center', behavior: 'instant' });
              }
            } catch (e) {}
            scrolled++;
            await new Promise((resolve) => setTimeout(resolve, 80));
            if (scrolled >= 60) break;
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
          try { mergePass(extractPlaylists() || []); } catch (e) {}
        } catch (e) {}
      }
    } catch (e) {}
  }

  // Build the result in first-seen (library display) order
  const result = [];
  for (const url of order) {
    const pl = merged.get(url);
    if (pl) result.push(pl);
  }
  return result;
}

// Click the "Playlists" filter tab in the library page. YouTube Music's URL
// parameter (?filter=playlists) is not always honored on direct navigation,
// so we activate the filter by clicking the tab element directly. This works
// regardless of how YT Music implements its routing.
function ensurePlaylistsFilter() {
  try {
    // Check if Playlists is already the active tab — if so, no work needed
    const active = document.querySelector(
      'ytmusic-pivot-bar-item-renderer[aria-selected="true"], ' +
      'tp-yt-paper-tab[aria-selected="true"], ' +
      'ytmusic-chip-cloud-chip-renderer[aria-selected="true"]'
    );
    if (active) {
      const activeText = (active.textContent || '').trim().toLowerCase();
      if (activeText === 'playlists') return true;
    }

    // Try the pivot-bar-item renderers first (newer YT Music layout)
    const pivots = document.querySelectorAll('ytmusic-pivot-bar-item-renderer, tp-yt-paper-tab');
    for (const el of pivots) {
      const text = (el.textContent || '').trim().toLowerCase();
      if (text === 'playlists') {
        try { el.click(); } catch (e) {}
        return true;
      }
    }

    // Try chip-cloud chips (older layout)
    const chips = document.querySelectorAll('ytmusic-chip-cloud-chip-renderer');
    for (const el of chips) {
      const text = (el.textContent || '').trim().toLowerCase();
      if (text === 'playlists') {
        try { el.click(); } catch (e) {}
        return true;
      }
    }

    // Try any anchor that links to the playlists filter
    const links = document.querySelectorAll('a[href*="filter=playlists"]');
    for (const el of links) {
      try { el.click(); } catch (e) {}
      return true;
    }
  } catch (e) {
    // ignore
  }
  return false;
}

// Resume the round-trip folder editor. Called on every page load.
// Reads EDITOR_PENDING_KEY and dispatches based on stage:
//   stage === 'fetch' on library -> runEditorFetchAndReturnHome(index)
//   stage === 'show' on home     -> buildAndShowEditor(panel, index, playlists)
// Anything else is cleared and ignored. The key is removed as soon as it's
// read so duplicate load events can't double-fire and stale payloads don't
// linger.
function processPendingEditor() {
  let raw;
  try { raw = sessionStorage.getItem(EDITOR_PENDING_KEY); } catch (e) { return; }
  if (!raw) return;
  try { sessionStorage.removeItem(EDITOR_PENDING_KEY); } catch (e) {}
  let parsed;
  try { parsed = JSON.parse(raw); } catch (e) { return; }
  if (!parsed || typeof parsed.index !== 'number') return;
  if (parsed.stage !== 'fetch' && parsed.stage !== 'show') return;

  if (parsed.stage === 'fetch' && isOnLibraryPageNow()) {
    // Just landed on library from home — wait briefly for DOM, then fetch.
    setTimeout(() => {
      try { runEditorFetchAndReturnHome(parsed.index); } catch (e) {}
    }, 600);
    return;
  }

  if (parsed.stage === 'show' && isHomePage()) {
    // Just landed on home from library — open the editor with the playlists
    // the library-side fetch handed us. The folder panel is installed by
    // refreshView() on load; poll briefly so we don't race it.
    setTimeout(() => {
      (async () => {
        try {
          let panel = null;
          for (let i = 0; i < 30 && !panel; i++) {
            panel = document.getElementById('ytm-playlist-folder-panel');
            if (!panel) await new Promise((r) => setTimeout(r, 100));
          }
          if (!panel) panel = document.body;
          buildAndShowEditor(panel, parsed.index, parsed.playlists || []);
        } catch (e) {
          // ignore
        }
      })();
    }, 0);
    return;
  }

  // Stage/page mismatch (e.g. user navigated manually mid-round-trip).
  // Key is already cleared; nothing else to do.
}

(function observeHomeDom() {
  try {
    let timer = null;
    const onMaybeHome = () => {
      if (timer) clearTimeout(timer);
      // First pass: short delay to catch fast transitions
      timer = setTimeout(() => {
        try { refreshView(); } catch (e) {}
        try { ensureShowButton(); } catch (e) {}
      }, 80);
      // Second pass: longer delay to catch slower DOM rebuilds
      setTimeout(() => {
        try { refreshView(); } catch (e) {}
        try { ensureShowButton(); } catch (e) {}
      }, 400);
    };

    const homeSelectors = 'ytmusic-home, ytmusic-home-page, ytmusic-section-list-renderer[aria-label="Home"], ytmusic-shelf-renderer, ytmusic-chip-cloud-renderer, ytmusic-mood-and-genre-categories-renderer';
    function nodeContainsHome(n) {
      try {
        if (!n) return false;
        if (n.nodeType !== 1) return false;
        if (n.matches && n.matches(homeSelectors)) return true;
        if (n.querySelector && n.querySelector(homeSelectors)) return true;
      } catch (e) {}
      return false;
    }

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes && mutation.addedNodes.length) {
          for (const n of mutation.addedNodes) {
            if (nodeContainsHome(n)) { onMaybeHome(); return; }
          }
        }
        // Also check for removed non-home containers (sign we left a sub-page)
        if (mutation.removedNodes && mutation.removedNodes.length) {
          for (const n of mutation.removedNodes) {
            if (n.nodeType === 1 && (n.matches && (n.matches('ytmusic-app-layout > ytmusic-player-page') || n.matches('ytmusic-browse')))) {
              onMaybeHome();
              return;
            }
          }
        }
      }
    });

    observer.observe(document.documentElement || document.body, { childList: true, subtree: true });
  } catch (e) {
    // ignore
  }
})();

window.addEventListener('load', refreshView);
window.addEventListener('DOMContentLoaded', refreshView);
window.addEventListener('load', processPendingEditor);
window.addEventListener('DOMContentLoaded', processPendingEditor);

function startHomeGuard() {
  let wasHome = isHomePage();
  // Run indefinitely (every 1s) so we catch home transitions even long after
  // the initial load. The cost is tiny — just an isHomePage() check.
  const id = setInterval(() => {
    try {
      const home = isHomePage();
      if (home && !wasHome) {
        // We just transitioned to home — make sure the panel is rendered
        try { refreshView(); } catch (e) {}
        try { ensureShowButton(); } catch (e) {}
      } else if (!home && wasHome) {
        // We just left home — clean up
        const existing = document.getElementById('ytm-playlist-folder-panel');
        if (existing) {
          removePanelAndBadges();
        }
        removeShowButton();
      } else if (home) {
        // Still on home — if the panel is missing, try to render it
        const existing = document.getElementById('ytm-playlist-folder-panel');
        if (!existing) {
          try { refreshView(); } catch (e) {}
        }
      }
      wasHome = home;
    } catch (e) {
      // ignore
    }
  }, 1000);
}

startHomeGuard();