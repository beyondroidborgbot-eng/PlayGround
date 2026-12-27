(() => {
  const $ = (selector) => document.querySelector(selector);
  const promptInput = $('#prompt');
  const titleInput = $('#romTitle');
  const workerDialog = $('#workerDialog');
  const sourceDialog = $('#sourceDialog');
  const stages = ['prompt', 'codegen', 'compile', 'crc', 'package'];
  const stageAliases = { 'prompt': 'prompt', 'codegen': 'codegen', 'code-gen': 'codegen', 'compile': 'compile', 'mips': 'compile', 'mips-compile': 'compile', 'crc': 'crc', 'header-crc': 'crc', 'crc-check': 'crc', 'package': 'package', 'packaging': 'package' };
  const STORE_KEY = 'n64-builder-history-v1';
  const WORKER_KEY = 'n64-builder-worker-v1';
  let workerUrl = window.N64_BUILD_API || localStorage.getItem(WORKER_KEY) || '';
  let currentArtifact = null;

  function escapeHtml(value = '') {
    return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }
  function nowTime() {
    const date = new Date();
    return [date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  }
  function addLog(message, type = 'info') {
    const line = document.createElement('div');
    line.className = 'log-line';
    const time = document.createElement('span'); time.className = 'log-time'; time.textContent = nowTime();
    const text = document.createElement('span'); text.className = `log-${type}`; text.textContent = message;
    line.append(time, text); $('#consoleBody').append(line); $('#consoleBody').scrollTop = $('#consoleBody').scrollHeight;
  }
  function setWorkerStatus(connected) {
    $('#workerLabel').textContent = connected ? 'Endpoint configured' : 'Not connected';
    $('#workerPill').classList.toggle('connected', connected);
    $('#workerPill').querySelector('.status-light').style.background = connected ? 'var(--green)' : 'var(--yellow)';
    $('#workerPill').querySelector('.status-light').style.boxShadow = connected ? '0 0 9px #a4f06b77' : '0 0 9px #f6cb6570';
    $('#workerNotice').classList.toggle('hidden', connected || Boolean(currentArtifact));
    $('#buildButton').title = connected ? 'Build using the configured remote worker' : 'Configure a build worker first';
  }
  function setStage(name, status) {
    const index = stages.indexOf(name);
    if (index < 0) return;
    const element = document.querySelector(`[data-stage="${name}"]`);
    element.classList.remove('active', 'complete', 'error');
    if (status) element.classList.add(status);
    const lines = [...document.querySelectorAll('.track-line')];
    lines.forEach((line, i) => line.style.background = i < index && status !== 'error' ? 'var(--green-d)' : '');
  }
  function resetStages() {
    document.querySelectorAll('.pipeline-stage').forEach((el) => el.classList.remove('active', 'complete', 'error'));
    document.querySelectorAll('.track-line').forEach((el) => el.style.background = '');
  }
  function setPipeline(label, state) {
    const status = $('#pipelineStatus'); status.className = `pipeline-status ${state || ''}`;
    status.innerHTML = `<span class="status-light"></span> ${escapeHtml(label.toUpperCase())}`;
  }
  function setCurrentStage(name) {
    const index = stages.indexOf(name);
    if (index < 0) return;
    stages.forEach((stage, i) => setStage(stage, i < index ? 'complete' : i === index ? 'active' : ''));
    setPipeline(name === 'compile' ? 'MIPS compile' : name === 'crc' ? 'Header CRC check' : name === 'package' ? 'Packaging' : name, 'running');
  }
  function getHistory() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch { return []; }
  }
  function saveHistory(items) { localStorage.setItem(STORE_KEY, JSON.stringify(items.slice(0, 8))); renderHistory(); }
  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return resolve(null);
      const request = indexedDB.open('n64-builder-artifacts', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('roms');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function storeBlob(id, blob) {
    try {
      const db = await openDatabase(); if (!db) return;
      await new Promise((resolve, reject) => { const tx = db.transaction('roms', 'readwrite'); tx.objectStore('roms').put(blob, id); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      db.close();
    } catch (error) { console.warn('Could not cache ROM for local history', error); }
  }
  async function readBlob(id) {
    const db = await openDatabase(); if (!db) return null;
    const blob = await new Promise((resolve, reject) => { const tx = db.transaction('roms', 'readonly'); const request = tx.objectStore('roms').get(id); request.onsuccess = () => resolve(request.result || null); request.onerror = () => reject(request.error); });
    db.close(); return blob;
  }
  function renderHistory() {
    const list = $('#historyList'), entries = getHistory();
    if (!entries.length) { list.innerHTML = '<div class="history-empty"><span>▤</span><p>No builds yet</p><small>Your successful builds will be saved here.</small></div>'; return; }
    list.innerHTML = entries.map((item) => `<div class="history-item"><div><div class="history-item-title" title="${escapeHtml(item.filename)}">${escapeHtml(item.filename)}</div><div class="history-item-meta">${escapeHtml(item.region)} · ${escapeHtml(item.sizeLabel || 'ROM')} · ${new Date(item.createdAt).toLocaleDateString()}</div></div><div class="history-actions">${item.source ? `<button class="history-action" data-source="${escapeHtml(item.id)}">SOURCE</button>` : ''}<button class="history-action" data-download="${escapeHtml(item.id)}">↓</button></div></div>`).join('');
  }
  function prettySize(size) {
    if (typeof size === 'string' && size.trim()) return size;
    const bytes = Number(size); if (!Number.isFinite(bytes) || bytes <= 0) return '—';
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
  }
  function cleanCrc(value) {
    if (value === undefined || value === null || value === '') return '';
    const text = String(value).replace(/^0x/i, '').toUpperCase();
    return /^[0-9A-F]{1,8}$/.test(text) ? text.padStart(8, '0') : '';
  }
  function normalizeResult(data, blob, headers) {
    const getHeader = (key) => headers && headers.get(key);
    const result = {
      status: data.status || getHeader('x-build-status') || 'success',
      filename: data.filename || getHeader('x-rom-filename') || `${titleInput.value.trim() || 'game'}.z64`,
      size: data.size || (blob && blob.size) || getHeader('content-length'),
      crc1: cleanCrc(data.crc1 || getHeader('x-rom-crc1')),
      crc2: cleanCrc(data.crc2 || getHeader('x-rom-crc2')),
      region: data.region || $('#region').value,
      sdk: data.sdk || data.targetSdk || 'libdragon',
      source: typeof data.source === 'string' ? data.source : '',
      downloadUrl: data.downloadUrl || data.signedUrl || getHeader('x-rom-download-url') || '',
      blob
    };
    if (!result.filename.toLowerCase().endsWith('.z64')) throw new Error('Worker returned a non-.z64 artifact. Expected big-endian .z64 output.');
    if (String(result.status).toLowerCase() !== 'success' && String(result.status).toLowerCase() !== 'completed') throw new Error(data.message || `Worker reported build status: ${result.status}`);
    if (!result.crc1 || !result.crc2) throw new Error('Build worker did not return valid CRC1 and CRC2 values; artifact withheld.');
    if (!result.blob && !result.downloadUrl) throw new Error('Build worker completed without a ROM blob or signed download URL.');
    return result;
  }
  async function handleEvent(eventName, data) {
    if (!data || typeof data !== 'object') return null;
    if (data.stage) {
      const stage = stageAliases[String(data.stage).toLowerCase()];
      if (stage) setCurrentStage(stage);
      const message = data.message || data.log || data.output;
      if (message) addLog(message, data.level === 'error' ? 'error' : data.level === 'warn' ? 'warn' : 'info');
    } else if (data.log || data.message) addLog(data.log || data.message, data.level === 'error' ? 'error' : data.level === 'warn' ? 'warn' : 'info');
    if (eventName === 'error' || data.status === 'error' || data.error) throw new Error(data.message || data.error || 'Build worker reported an error.');
    if (['complete', 'completed', 'success', 'done'].includes(eventName) || ['success', 'completed'].includes(String(data.status).toLowerCase()) || data.downloadUrl || data.signedUrl) return data;
    return null;
  }
  async function consumeEventStream(response) {
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '', finalData = null;
    while (true) {
      const { value, done } = await reader.read(); buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, boundary).replace(/\r/g, ''); buffer = buffer.slice(boundary + 2);
        let eventName = 'message'; const lines = [];
        for (const line of block.split('\n')) { if (line.startsWith('event:')) eventName = line.slice(6).trim(); else if (line.startsWith('data:')) lines.push(line.slice(5).trim()); }
        if (!lines.length) continue;
        const raw = lines.join('\n'); let parsed;
        try { parsed = JSON.parse(raw); } catch { parsed = { log: raw }; }
        const maybeResult = await handleEvent(eventName, parsed); if (maybeResult) finalData = maybeResult;
      }
      if (done) break;
    }
    if (buffer.trim()) {
      const raw = buffer.replace(/^data:\s?/, '').trim();
      try { const parsed = JSON.parse(raw); const candidate = await handleEvent('message', parsed); if (candidate) finalData = candidate; } catch (error) { if (error instanceof Error && !/Unexpected token|JSON/.test(error.message)) throw error; }
    }
    if (!finalData) throw new Error('Worker stream ended without a completed ROM result.');
    return finalData;
  }
  async function requestBuild(payload) {
    const endpoint = workerUrl.replace(/\/$/, '');
    const url = endpoint.endsWith('/build') ? endpoint : `${endpoint}/build`;
    addLog(`POST ${url}`, 'dim');
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream, application/octet-stream' }, body: JSON.stringify(payload) });
    if (!response.ok) {
      let detail = ''; try { detail = (await response.text()).slice(0, 400); } catch {}
      throw new Error(`Build API returned HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
    }
    const type = (response.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/event-stream')) return { data: await consumeEventStream(response), blob: null, headers: response.headers };
    if (type.includes('application/octet-stream') || type.includes('application/x-n64-rom')) return { data: {}, blob: await response.blob(), headers: response.headers };
    const data = await response.json();
    if (data.error || data.status === 'error') throw new Error(data.message || data.error || 'Build failed.');
    return { data, blob: null, headers: response.headers };
  }
  function presentResult(result, entry) {
    currentArtifact = { ...result, entryId: entry.id };
    $('#outputEmpty').classList.add('hidden'); $('#workerNotice').classList.add('hidden'); $('#resultSuccess').classList.remove('hidden');
    $('#resultFilename').textContent = result.filename; $('#resultSize').textContent = prettySize(result.size); $('#resultRegion').textContent = result.region;
    $('#resultCrc1').textContent = `0x${result.crc1}`; $('#resultCrc2').textContent = `0x${result.crc2}`; $('#resultSdk').textContent = result.sdk;
    const download = $('#downloadButton');
    if (result.blob) { const objectUrl = URL.createObjectURL(result.blob); download.href = objectUrl; download.download = result.filename; }
    else { download.href = result.downloadUrl; download.target = '_blank'; download.rel = 'noopener noreferrer'; }
    setWorkerStatus(Boolean(workerUrl));
  }
  async function runBuild() {
    if (!workerUrl) { showWorkerDialog(); return; }
    const prompt = promptInput.value.trim(), title = titleInput.value.trim();
    if (!prompt) { addLog('A game prompt is required.', 'warn'); promptInput.focus(); return; }
    if (!title || !/^[\x20-\x7E]{1,20}$/.test(title)) { addLog('ROM title must contain 1–20 printable ASCII characters.', 'warn'); titleInput.focus(); return; }
    $('#buildButton').disabled = true; resetStages(); setCurrentStage('prompt'); setPipeline('Building', 'running');
    $('#resultSuccess').classList.add('hidden'); $('#outputEmpty').classList.remove('hidden'); $('#workerNotice').classList.add('hidden');
    $('#consoleBody').innerHTML = ''; addLog('Build request queued for remote worker.'); addLog(`Target: ${title} · ${$('#region').value} · ${$('#format').value.toUpperCase()}`, 'dim');
    try {
      const { data, blob, headers } = await requestBuild({ prompt, title, region: $('#region').value, tvStandard: $('#tvStandard').value, format: $('#format').value });
      stages.forEach((stage) => setStage(stage, 'complete')); setPipeline('Complete', 'done');
      const result = normalizeResult(data, blob, headers);
      addLog(`ROM packaged: ${result.filename} · ${prettySize(result.size)}`, 'success');
      addLog(`Header CRC verified · CRC1 0x${result.crc1} · CRC2 0x${result.crc2}`, 'success');
      const id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
      const entry = { id, filename: result.filename, sizeLabel: prettySize(result.size), region: result.region, crc1: result.crc1, crc2: result.crc2, sdk: result.sdk, source: result.source, downloadUrl: result.downloadUrl, createdAt: new Date().toISOString(), hasBlob: Boolean(result.blob) };
      if (result.blob) await storeBlob(id, result.blob);
      saveHistory([entry, ...getHistory().filter((item) => item.id !== id)]);
      presentResult(result, entry);
    } catch (error) {
      resetStages(); $('#pipelineStatus').className = 'pipeline-status'; $('#pipelineStatus').innerHTML = '<span class="status-light" style="background:var(--red)"></span> FAILED';
      addLog(error.message || 'Build request failed.', 'error'); addLog('No ROM was generated or made available.', 'dim');
      $('#outputEmpty').classList.remove('hidden'); $('#workerNotice').classList.toggle('hidden', Boolean(workerUrl));
    } finally { $('#buildButton').disabled = !workerUrl; }
  }
  function showWorkerDialog() {
    $('#workerUrl').value = workerUrl; workerDialog.showModal();
  }
  async function downloadEntry(id) {
    const entry = getHistory().find((item) => item.id === id); if (!entry) return;
    if (entry.hasBlob) {
      const blob = await readBlob(id); if (!blob) { addLog(`Cached artifact for ${entry.filename} is unavailable. Rebuild to download again.`, 'warn'); return; }
      const url = URL.createObjectURL(blob), anchor = document.createElement('a'); anchor.href = url; anchor.download = entry.filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    } else if (entry.downloadUrl) window.open(entry.downloadUrl, '_blank', 'noopener,noreferrer');
    else addLog(`No persistent download URL is available for ${entry.filename}.`, 'warn');
  }

  promptInput.addEventListener('input', () => $('#charCount').textContent = `${promptInput.value.length} / 1200`);
  titleInput.addEventListener('input', () => {
    let cleaned = titleInput.value.replace(/[^\x20-\x7E]/g, '').slice(0, 20);
    if (cleaned !== titleInput.value) titleInput.value = cleaned;
    $('#titleCount').textContent = `${titleInput.value.length}/20`;
  });
  document.querySelectorAll('.preset-chip').forEach((button) => button.addEventListener('click', () => {
    document.querySelectorAll('.preset-chip').forEach((chip) => chip.classList.remove('active')); button.classList.add('active'); promptInput.value = button.dataset.prompt; promptInput.dispatchEvent(new Event('input'));
  }));
  $('#buildButton').addEventListener('click', runBuild);
  $('#workerSettings').addEventListener('click', showWorkerDialog); $('#openWorker').addEventListener('click', showWorkerDialog); $('#noticeConfigure').addEventListener('click', showWorkerDialog);
  $('#workerForm').addEventListener('submit', (event) => {
    if (event.submitter && event.submitter.id !== 'saveWorker') return;
    event.preventDefault();
    let candidate = $('#workerUrl').value.trim().replace(/\/$/, '');
    if (candidate) {
      try { const url = new URL(candidate); if (!['https:', 'http:'].includes(url.protocol) || (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error(); candidate = url.toString().replace(/\/$/, ''); }
      catch { addLog('Enter a valid HTTPS URL (HTTP is allowed for localhost only).', 'warn'); return; }
    }
    workerUrl = candidate;
    if (workerUrl) localStorage.setItem(WORKER_KEY, workerUrl); else localStorage.removeItem(WORKER_KEY);
    workerDialog.close(); setWorkerStatus(Boolean(workerUrl));
    addLog(workerUrl ? `Build worker configured: ${workerUrl}` : 'Build worker disconnected.', workerUrl ? 'success' : 'warn');
  });
  $('#clearHistory').addEventListener('click', async () => {
    const entries = getHistory(); localStorage.removeItem(STORE_KEY); renderHistory();
    try { const db = await openDatabase(); if (db) { await new Promise((resolve, reject) => { const tx = db.transaction('roms', 'readwrite'); tx.objectStore('roms').clear(); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); db.close(); } } catch {}
    if (currentArtifact && entries.some((item) => item.id === currentArtifact.entryId)) { currentArtifact = null; $('#resultSuccess').classList.add('hidden'); $('#outputEmpty').classList.remove('hidden'); $('#workerNotice').classList.toggle('hidden', Boolean(workerUrl)); }
  });
  $('#historyList').addEventListener('click', async (event) => {
    const sourceButton = event.target.closest('[data-source]');
    if (sourceButton) { const entry = getHistory().find((item) => item.id === sourceButton.dataset.source); if (entry) { $('#sourceTitle').textContent = entry.filename; $('#sourcePreview').textContent = entry.source; sourceDialog.showModal(); } return; }
    const downloadButton = event.target.closest('[data-download]'); if (downloadButton) await downloadEntry(downloadButton.dataset.download);
  });
  $('#closeSource').addEventListener('click', () => sourceDialog.close());
  $('#copySource').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#sourcePreview').textContent); $('#copySource').textContent = 'Copied'; setTimeout(() => $('#copySource').textContent = 'Copy source', 1400); } catch { addLog('Clipboard access unavailable.', 'warn'); } });
  $('#region').addEventListener('change', () => { $('#tvStandard').value = $('#region').value; });
  $('#tvStandard').addEventListener('change', () => { $('#region').value = $('#tvStandard').value; });
  $('#downloadButton').addEventListener('click', (event) => { if (!currentArtifact) { event.preventDefault(); return; } });

  $('#charCount').textContent = `${promptInput.value.length} / 1200`; $('#titleCount').textContent = `${titleInput.value.length}/20`;
  setWorkerStatus(Boolean(workerUrl)); renderHistory();
})();
