let playlists = [];
let selectedIds = new Set();

const folderNameInput = document.getElementById('folderName');
const playlistList = document.getElementById('playlistList');
const statusBox = document.getElementById('status');

document.getElementById('scanButton').addEventListener('click', scanPlaylists);
document.getElementById('refreshButton').addEventListener('click', scanPlaylists);
document.getElementById('saveButton').addEventListener('click', saveFolder);

function setStatus(message) {
  statusBox.textContent = message;
}

function renderPlaylists() {
  if (!playlists.length) {
    playlistList.innerHTML = '<div class="playlist-item">No playlists found in your library.</div>';
    return;
  }

  playlistList.innerHTML = playlists
    .map((playlist) => {
      const checked = selectedIds.has(playlist.id) ? 'checked' : '';
      return `
        <label class="playlist-item">
          <input type="checkbox" data-id="${playlist.id}" ${checked} />
          <span>${playlist.title}</span>
        </label>
      `;
    })
    .join('');

  playlistList.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener('change', (event) => {
      const id = event.target.getAttribute('data-id');
      if (event.target.checked) {
        selectedIds.add(id);
      } else {
        selectedIds.delete(id);
      }
    });
  });
}

// Use the Playlists filter so the library opens with the "Playlists" tab
// already selected — that's the source we want to scan from.
const LIBRARY_URL = 'https://music.youtube.com/library?filter=playlists';

function isOnLibraryPage(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (!u.hostname.includes('music.youtube.com')) return false;
    return u.pathname.toLowerCase().startsWith('/library');
  } catch (e) {
    return false;
  }
}

function waitForTabComplete(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('timeout'));
    }, timeoutMs);
    function listener(updatedTabId, changeInfo) {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function scanPlaylists() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    setStatus('No active tab found.');
    return;
  }

  if (!tab.url?.includes('music.youtube.com')) {
    setStatus('Open YouTube Music first, then scan again.');
    return;
  }

  // If not on the library page, navigate there first. The library page lists
  // all of the user's playlists, so it's the right source for scanning.
  if (!isOnLibraryPage(tab.url)) {
    setStatus('Opening your library...');
    try {
      await chrome.tabs.update(tab.id, { url: LIBRARY_URL });
    } catch (e) {
      setStatus('Could not navigate to the library page.');
      return;
    }
    try {
      await waitForTabComplete(tab.id, 15000);
    } catch (e) {
      setStatus('The library page is taking too long to load. Try again.');
      return;
    }
    // Give the content script a moment to attach after navigation
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }

  // Ask the content script to click the "Playlists" tab so we only scan
  // playlists (not albums/artists/etc.). The URL query parameter alone
  // isn't always honored by YT Music, so this is a reliable fallback.
  await new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id, { type: 'ENSURE_PLAYLISTS_FILTER' }, () => {
      // Ignore errors — the scan below has its own retries
      resolve();
    });
  });
  // Give the tab click a moment to update the DOM
  await new Promise((resolve) => setTimeout(resolve, 800));

  setStatus('Loading your playlists...');
  function tryGetPlaylists(retriesLeft) {
    chrome.tabs.sendMessage(tab.id, { type: 'GET_PLAYLISTS' }, (response) => {
      const runtimeError = chrome.runtime.lastError;
      if (runtimeError || !response) {
        if (retriesLeft > 0) {
          setStatus('Waiting for page to respond...');
          setTimeout(() => tryGetPlaylists(retriesLeft - 1), 800);
        } else {
          setStatus('The page did not respond yet. Reload the tab and try again.');
        }
        return;
      }

      playlists = Array.isArray(response) ? response : [];
      selectedIds = new Set();
      renderPlaylists();
      setStatus(playlists.length ? `${playlists.length} playlists detected.` : 'No playlists were found in your library.');
    });
  }

  tryGetPlaylists(10);
}

function saveFolder() {
  const folderName = folderNameInput.value.trim();
  if (!folderName) {
    setStatus('Choose a folder name first.');
    return;
  }

  const selectedPlaylists = playlists.filter((playlist) => selectedIds.has(playlist.id));
  if (!selectedPlaylists.length) {
    setStatus('Select at least one playlist.');
    return;
  }

  chrome.storage.local.get('playlistFolders', (result) => {
    const folders = Array.isArray(result.playlistFolders) ? result.playlistFolders : [];
    folders.push({ name: folderName, playlists: selectedPlaylists });

    chrome.storage.local.set({ playlistFolders: folders }, () => {
      setStatus(`Saved "${folderName}" with ${selectedPlaylists.length} playlist(s).`);
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const activeTab = tabs[0];
        if (activeTab?.id) {
          chrome.tabs.sendMessage(activeTab.id, { type: 'REFRESH_FOLDERS' });
        }
      });
    });
  });
}

window.addEventListener('DOMContentLoaded', scanPlaylists);
