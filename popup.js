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
    playlistList.innerHTML = '<div class="playlist-item">No playlists found on this page.</div>';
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

  setStatus('Scanning the page for playlists...');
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
      setStatus(playlists.length ? `${playlists.length} playlists detected.` : 'No playlists were found on this page.');
    });
  }

  tryGetPlaylists(8);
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
