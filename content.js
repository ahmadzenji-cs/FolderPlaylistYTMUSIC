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
}

function looksLikePlaylistLink(node) {
  try {
    const hrefRaw = node.getAttribute ? (node.getAttribute('href') || '') : '';
    const dataHrefRaw = node.getAttribute ? (node.getAttribute('data-url') || '') : '';
    const href = (hrefRaw + '').toLowerCase();
    const dataHref = (dataHrefRaw + '').toLowerCase();
    const textAttr = node.getAttribute ? (node.getAttribute('aria-label') || node.getAttribute('title') || '') : '';
    const text = (getText(node) || textAttr || '').toLowerCase();
    return href.includes('/playlist') || href.includes('list=') || dataHref.includes('/playlist') || dataHref.includes('list=') || text.includes('playlist');
  } catch (e) {
    return false;
  }
}

function extractPlaylists() {
  const results = [];
  const seen = new Set();

  const nodes = Array.from(document.querySelectorAll('a[href], [data-url], [data-playlist-id]'));
  for (const node of nodes) {
    if (!looksLikePlaylistLink(node)) continue;
    const href = node.getAttribute('href') || node.getAttribute('data-url') || '';
    const url = normalizeUrl(href || '');
    if (!url || url.includes('watch') || seen.has(url)) continue;
    const title = (node.getAttribute('aria-label') || node.getAttribute('title') || getText(node) || 'Untitled playlist').trim();
    if (!title) continue;
    seen.add(url);
    results.push({ id: url, title, url });
  }

  if (!results.length) {
    const all = Array.from(document.querySelectorAll('*'));
    for (const node of all) {
      try {
        if (looksLikePlaylistLink(node)) {
          const href = node.getAttribute && (node.getAttribute('href') || node.getAttribute('data-url') || '') || '';
          const url = normalizeUrl(href || '');
          if (!url || url.includes('watch') || seen.has(url)) continue;
          const title = (node.getAttribute && (node.getAttribute('aria-label') || node.getAttribute('title')) || getText(node) || '').trim();
          if (!title) continue;
          seen.add(url);
          results.push({ id: url, title, url });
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
    #ytm-playlist-folder-panel{margin:16px 0 24px;padding:12px;border-radius:12px}
    .ytm-folder-card{background:linear-gradient(180deg,rgba(8,10,15,0.9),rgba(11,15,23,0.9));border:1px solid rgba(255,255,255,0.04);border-radius:12px;padding:10px 12px;margin-bottom:10px;box-shadow:0 6px 18px rgba(0,0,0,0.35);display:flex;flex-direction:column;overflow:visible}
    .ytm-folder-header{display:flex;align-items:center;gap:8px;margin-bottom:8px;cursor:pointer}
    .ytm-folder-title{font-size:11px;letter-spacing:1px;color:#93c5fd;text-transform:uppercase;font-weight:700}
    .ytm-playlist-rows{display:flex;flex-direction:column;gap:8px;overflow:hidden;transition:max-height 240ms ease}
    .ytm-playlist-entry{display:flex;align-items:center;gap:10px;padding:8px 6px;border-radius:10px;background:rgba(0,0,0,0.12);cursor:pointer}
    .ytm-playlist-entry:hover{background:rgba(255,255,255,0.03);transform:translateY(-1px)}
    .ytm-playlist-thumb{width:36px;height:36px;border-radius:50%;background:linear-gradient(180deg,#111827,#0b1220);display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:13px;flex:0 0 36px;overflow:hidden}
    .ytm-playlist-thumb img{width:100%;height:100%;object-fit:cover;display:block}
    .ytm-playlist-meta{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0}
    .ytm-playlist-title{font-size:13px;color:#e6eef8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ytm-playlist-dot{width:8px;height:8px;background:#ef4444;border-radius:50%;flex:0 0 8px}
    .ytm-edit-btn{background:transparent;border:1px solid rgba(255,255,255,0.04);color:#cbd5e1;padding:4px 6px;border-radius:6px;cursor:pointer;font-size:12px}
    .ytm-edit-btn:hover{background:rgba(255,255,255,0.03)}
    .ytm-folder-editor{margin-top:8px;padding:8px;border-radius:8px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.03)}
    .ytm-folder-editor .row{display:flex;align-items:center;gap:8px;padding:6px;border-radius:6px}
    .ytm-editor-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:8px}
    .ytm-folder-card .ytm-playlist-rows{max-height:2000px}
    .ytm-folder-card.collapsed .ytm-playlist-rows{max-height:0}
    .ytm-folder-header .ytm-caret{margin-left:8px;transition:transform 180ms ease;display:inline-block}
    .ytm-folder-card.collapsed .ytm-folder-header .ytm-caret{transform:rotate(-90deg)}
    @media (max-width:420px){.ytm-playlist-thumb{width:30px;height:30px}.ytm-playlist-title{font-size:12px}}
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
      btn.className = 'ytm-edit-btn';
      btn.type = 'button';
      btn.style.position = 'fixed';
      btn.style.top = '80px';
      btn.style.right = '12px';
      btn.style.zIndex = '999999';
      btn.style.padding = '8px 10px';
      btn.style.borderRadius = '10px';
      btn.style.background = 'rgba(11,15,23,0.9)';
      btn.style.color = '#cbd5e1';
      btn.style.boxShadow = '0 6px 18px rgba(0,0,0,0.35)';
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
  for (const folder of folders) {
    for (const playlist of folder.playlists || []) {
      folderMap.set(playlist.url, folder.name);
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

  if (!folders || !folders.length) return;

  const panel = document.createElement('section');
  panel.id = 'ytm-playlist-folder-panel';

  const html = folders.map((folder, idx) => {
    const items = (folder.playlists || []).map((pl) => `
      <div class="ytm-playlist-entry">
        <div class="ytm-playlist-thumb" data-url="${pl.url}"></div>
        <div class="ytm-playlist-meta"><div class="ytm-playlist-title">${pl.title}</div></div>
        <div class="ytm-playlist-dot" aria-hidden="true"></div>
      </div>`).join('');

    return `
      <div class="ytm-folder-card" data-index="${idx}">
        <div class="ytm-folder-header">
          <div class="ytm-folder-title">${folder.name}</div>
          <div style="margin-left:auto;display:flex;gap:6px;align-items:center">
            <button class="ytm-edit-btn" type="button" aria-label="Edit folder" title="Edit folder">?</button>
            <button class="ytm-delete-btn ytm-edit-btn" type="button" aria-label="Delete folder" title="Delete folder">??</button>
            <span class="ytm-caret">?</span>
          </div>
        </div>
        <div class="ytm-playlist-rows">${items}</div>
      </div>`;
  }).join('');

  panel.innerHTML = html;

  const target = document.querySelector('ytmusic-section-list-renderer, ytmusic-shelf-renderer, #contents, main');
  if (target && target.parentElement) {
    target.parentElement.insertBefore(panel, target);
  } else {
    document.body.prepend(panel);
  }

  panel.querySelectorAll('.ytm-playlist-thumb').forEach((thumb) => {
    const url = thumb.getAttribute('data-url') || '';
    if (!url) return;

    const link = Array.from(document.querySelectorAll('a[href]')).find((anchor) => {
      const h = anchor.getAttribute('href') || '';
      return h && (h.includes(url) || url.includes(h) || (h.includes('list=') && url.includes('list=')));
    });

    if (link) {
      const img = link.querySelector('img');
      if (img && img.src) {
        const image = document.createElement('img');
        image.src = img.src;
        thumb.appendChild(image);
        return;
      }
      const bg = window.getComputedStyle(link).backgroundImage;
      const match = /url\(["']?(.*?)['"]?\)/.exec(bg || '');
      if (match && match[1]) {
        const image = document.createElement('img');
        image.src = match[1];
        thumb.appendChild(image);
        return;
      }
    }

    const parent = thumb.parentElement || null;
    const titleNode = parent ? parent.querySelector('.ytm-playlist-title') : null;
    const title = (titleNode && titleNode.textContent) || '';
    thumb.textContent = title.trim().charAt(0).toUpperCase();
  });

  panel.querySelectorAll('.ytm-playlist-entry').forEach((entry) => {
    entry.addEventListener('click', (e) => {
      const targetEl = e.target;
      if (targetEl && (targetEl.tagName === 'A' || (targetEl.closest && targetEl.closest('a')))) return;
      const thumb = entry.querySelector('.ytm-playlist-thumb');
      const url = (thumb && thumb.getAttribute && thumb.getAttribute('data-url')) || '';
      if (!url) return;
      try {
        window.location.href = normalizeUrl(url);
      } catch (err) {
        window.location.href = url;
      }
    });
  });

  panel.querySelectorAll('.ytm-folder-card').forEach((card) => {
    const header = card.querySelector('.ytm-folder-header');
    const rows = card.querySelector('.ytm-playlist-rows');
    if (!header || !rows) return;

    rows.style.maxHeight = rows.scrollHeight + 'px';
    header.addEventListener('click', (e) => {
      if (e.target && (e.target.tagName === 'A' || (e.target.closest && e.target.closest('a')))) return;
      if (e.target && (e.target.closest && (e.target.closest('.ytm-edit-btn') || e.target.closest('.ytm-delete-btn')))) return;
      card.classList.toggle('collapsed');
      rows.style.maxHeight = card.classList.contains('collapsed') ? '0' : rows.scrollHeight + 'px';
    });
  });

  panel.querySelectorAll('.ytm-edit-btn[aria-label="Edit folder"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const card = btn.closest('.ytm-folder-card');
      if (!card) return;
      const idx = parseInt(card.getAttribute('data-index') || '-1', 10);
      openFolderEditor(card, idx);
    });
  });

  panel.querySelectorAll('.ytm-delete-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const card = btn.closest('.ytm-folder-card');
      if (!card) return;
      const idx = parseInt(card.getAttribute('data-index') || '-1', 10);
      if (idx < 0) return;

      const folderTitle = (card.querySelector('.ytm-folder-title') && card.querySelector('.ytm-folder-title').textContent) || '';
      const ok = window.confirm('Delete folder "' + folderTitle + '"?');
      if (!ok) return;

      chrome.storage.local.get(STORAGE_KEY, (res) => {
        const folders = Array.isArray(res && res[STORAGE_KEY]) ? res[STORAGE_KEY] : [];
        if (idx >= 0 && idx < folders.length) {
          folders.splice(idx, 1);
          chrome.storage.local.set({ [STORAGE_KEY]: folders }, () => {
            refreshView();
          });
        }
      });
    });
  });
}

function openFolderEditor(card, index) {
  const existing = card.querySelector('.ytm-folder-editor');
  if (existing) {
    existing.remove();
    return;
  }

  chrome.storage.local.get(STORAGE_KEY, (result) => {
    const folders = Array.isArray(result[STORAGE_KEY]) ? result[STORAGE_KEY] : [];
    const folder = folders[index];
    if (!folder) return;

    const pagePlaylists = extractPlaylists();

    const editor = document.createElement('div');
    editor.className = 'ytm-folder-editor';

    const list = document.createElement('div');
    for (const playlist of pagePlaylists) {
      const row = document.createElement('label');
      row.className = 'row';
      row.style.cursor = 'pointer';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = playlist.url;
      checkbox.checked = (folder.playlists || []).some((fp) => fp.url === playlist.url);

      const title = document.createElement('span');
      title.textContent = playlist.title;
      title.style.flex = '1';

      row.appendChild(checkbox);
      row.appendChild(title);
      list.appendChild(row);
    }

    const actions = document.createElement('div');
    actions.className = 'ytm-editor-actions';

    const cancel = document.createElement('button');
    cancel.textContent = 'Cancel';
    cancel.className = 'ytm-edit-btn';
    cancel.type = 'button';

    const save = document.createElement('button');
    save.textContent = 'Save';
    save.className = 'ytm-edit-btn';
    save.type = 'button';

    actions.appendChild(cancel);
    actions.appendChild(save);

    editor.appendChild(list);
    editor.appendChild(actions);
    card.appendChild(editor);

    cancel.addEventListener('click', (ev) => {
      ev.stopPropagation();
      editor.remove();
    });

    save.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const checked = Array.from(list.querySelectorAll('input[type="checkbox"]')).filter((input) => input.checked).map((input) => input.value);
      const selected = pagePlaylists.filter((playlist) => checked.includes(playlist.url));

      chrome.storage.local.get(STORAGE_KEY, (res2) => {
        const folders2 = Array.isArray(res2[STORAGE_KEY]) ? res2[STORAGE_KEY] : [];
        if (!folders2[index]) return;
        folders2[index].playlists = selected;
        chrome.storage.local.set({ [STORAGE_KEY]: folders2 }, () => {
          renderFolderPanel(folders2);
          annotatePlaylists(folders2);
        });
      });
    });
  });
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
  if (message && message.type === 'REFRESH_FOLDERS') {
    refreshView();
    sendResponse({ ok: true });
    return true;
  }
  return false;
});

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

  window.addEventListener('popstate', () => setTimeout(refreshView, 250));
})();

(function observeHomeDom() {
  try {
    let timer = null;
    const onMaybeHome = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (isHomePage() || document.querySelector('ytmusic-home, ytmusic-home-page, ytmusic-section-list-renderer[aria-label="Home"]')) {
          try { refreshView(); } catch (e) {}
          try { ensureShowButton(); } catch (e) {}
        }
      }, 250);
    };

    const homeSelectors = 'ytmusic-home, ytmusic-home-page, ytmusic-section-list-renderer[aria-label="Home"], ytmusic-shelf-renderer';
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
      }
    });

    observer.observe(document.documentElement || document.body, { childList: true, subtree: true });
  } catch (e) {
    // ignore
  }
})();

window.addEventListener('load', refreshView);
window.addEventListener('DOMContentLoaded', refreshView);

function startHomeGuard() {
  let checks = 0;
  const maxChecks = 60;
  const id = setInterval(() => {
    try {
      const home = isHomePage();
      if (!home) {
        const existing = document.getElementById('ytm-playlist-folder-panel');
        if (existing) {
          removePanelAndBadges();
        }
        removeShowButton();
      }
    } catch (e) {
      // ignore
    }
    checks += 1;
    if (checks >= maxChecks) clearInterval(id);
  }, 500);
}

startHomeGuard();